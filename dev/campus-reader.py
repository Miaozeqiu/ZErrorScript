"""Local development only. Read one verified user's campus library as JSON."""

import json
import os
from pathlib import Path
import re
import sys
from contextlib import closing
from urllib.parse import parse_qsl

try:
    import psycopg2
    from dotenv import dotenv_values
except ImportError:
    sys.exit(1)


CONFIG = Path(__file__).resolve().parents[2] / "zerror-campus-bank-backend" / ".env"
ROUTES = re.compile(
    r"/user/campus|/campus/([1-9][0-9]*)/courses|/courses/([1-9][0-9]*)(/questions)?"
    r"|/folders/([1-9][0-9]*)/questions"
)


def connect(env, prefix):
    fields = ("host", "port", "name", "user", "password", "sslmode")
    options = {field: env[prefix + "_DB_" + field.upper()] for field in fields}
    options["dbname"] = options.pop("name")
    conn = psycopg2.connect(
        **options,
        connect_timeout=4,
        options="-c default_transaction_read_only=on -c statement_timeout=6000",
    )
    conn.set_session(readonly=True, isolation_level="REPEATABLE READ")
    return conn


# A user's pending edit replaces its approved course, but still reads the
# original course's material. Check both records belong to the same campus.
VISIBLE = """
WITH allowed AS (
    SELECT id, name, image, updated_at,
           CASE WHEN status = 'pending' THEN parent_id END AS original_id
    FROM courses
    WHERE campus_id = %(campus)s AND deleted_at IS NULL
      AND (status = 'approved' OR (status = 'pending' AND creator_id = %(user)s))
), visible AS (
    SELECT c.id, c.name, c.image, c.updated_at, coalesce(c.original_id, c.id) AS source_id
    FROM allowed c
    WHERE (c.original_id IS NULL OR EXISTS (SELECT 1 FROM allowed WHERE id = c.original_id))
      AND NOT EXISTS (SELECT 1 FROM allowed edit WHERE edit.original_id = c.id)
), folders AS (
    SELECT b.id, b.course_id, b.name, b.updated_at, b.tag_id
    FROM question_banks b
    WHERE b.course_id IN (SELECT source_id FROM visible)
      AND b.campus_id = %(campus)s AND b.deleted_at IS NULL AND NOT coalesce(b.is_archived, false)
      AND coalesce(b.year, '') IN ('', %(year)s)
)
"""

QUESTION_SCOPE = """
    q.campus_id = %(campus)s AND q.deleted_at IS NULL
    AND coalesce(q.enrollment_year, '') IN ('', %(year)s)
"""


def iso(timestamp):
    return timestamp.isoformat() if timestamp else None


def courses(cur, args):
    cur.execute(VISIBLE + """
        , paper_counts AS (
            SELECT course_id, count(*) AS total FROM folders GROUP BY course_id
        ), question_counts AS (
            SELECT q.course_id, count(*) AS total
            FROM questions q
            LEFT JOIN folders f ON f.id = q.question_bank_id AND f.course_id = q.course_id
            WHERE """ + QUESTION_SCOPE + """
              AND q.course_id IN (SELECT source_id FROM visible)
              AND q.parent_id IS NULL AND (q.question_bank_id IS NULL OR f.id IS NOT NULL)
            GROUP BY q.course_id
        )
        SELECT c.id, c.name, c.image, c.updated_at, coalesce(p.total, 0), coalesce(q.total, 0)
        FROM visible c
        LEFT JOIN paper_counts p ON p.course_id = c.source_id
        LEFT JOIN question_counts q ON q.course_id = c.source_id
        ORDER BY c.updated_at DESC NULLS LAST, c.id
    """, args)
    return [
        {"ID": cid, "Name": name, "Image": image or "", "UpdatedAt": iso(updated),
         "folder_count": folders, "question_count": count}
        for cid, name, image, updated, folders, count in cur
    ]


def course_details(cur, args, course):
    cur.execute(VISIBLE + """
        SELECT f.id, f.name, f.updated_at, coalesce(t.name, ''), count(q.id)
        FROM folders f
        LEFT JOIN tags t ON t.id = f.tag_id AND t.deleted_at IS NULL
        LEFT JOIN questions q ON q.question_bank_id = f.id AND q.course_id = f.course_id
          AND q.parent_id IS NULL AND """ + QUESTION_SCOPE + """
        WHERE f.course_id = %(source)s
        GROUP BY f.id, f.name, f.updated_at, t.name
        ORDER BY f.updated_at DESC NULLS LAST, f.id
    """, args)
    folders = [
        {"ID": fid, "Name": name, "UpdatedAt": iso(updated),
         "tag_name": tag, "question_count": count}
        for fid, name, updated, tag, count in cur
    ]
    cur.execute("""
        SELECT count(*) FROM questions q
        WHERE q.course_id = %(source)s AND q.question_bank_id IS NULL AND q.parent_id IS NULL
          AND """ + QUESTION_SCOPE, args)
    count = cur.fetchone()[0] + sum(folder["question_count"] for folder in folders)
    return {"id": course[0], "name": course[1], "updated_at": iso(course[2]),
            "folder_count": len(folders), "question_count": count, "folders": folders}


def questions(cur, args, pagination):
    cur.execute("""
        SELECT q.id, q.parent_id, q.type, q.content, q.options, q.answer FROM questions q
        WHERE q.course_id = %(source)s
          AND q.question_bank_id IS NOT DISTINCT FROM %(folder)s
          AND """ + QUESTION_SCOPE + """
        ORDER BY q.sort_order ASC, q.id ASC
    """, args)
    records = {}
    parents = {}
    for qid, parent, kind, content, options, answer in cur:
        if kind in ("single_choice", "multiple_choice", "true_false") and re.fullmatch(
                r"[a-zA-Z,， ]+", answer or ""):
            answer = answer.upper()
        records[qid] = {"Type": kind, "Content": content, "Options": options or "[]",
                        "Answer": answer or "", "children": []}
        parents[qid] = parent
    roots = []
    for qid, parent in parents.items():
        if parent is None:
            roots.append(records[qid])
        elif parent in records:
            records[parent]["children"].append(records[qid])
    if pagination:
        size = pagination.get("page_size", 20)
        start = (pagination.get("page", 1) - 1) * size
        return roots[start:start + size]
    return roots


def read(user, route):
    path, sep, query = route.partition("?")
    match = ROUTES.fullmatch(path)
    if not match or not re.fullmatch("[1-9][0-9]{0,18}", user):
        raise ValueError
    campus, course, unclassified, folder = match.groups()
    pagination = {}
    if sep:
        if not unclassified or not query:
            raise ValueError
        for key, value in parse_qsl(query, strict_parsing=True, max_num_fields=2):
            if key not in ("page", "page_size") or key in pagination or not re.fullmatch("[1-9][0-9]{0,8}", value):
                raise ValueError
            pagination[key] = int(value)

    env = {**dotenv_values(CONFIG), **os.environ}
    with closing(connect(env, "USER")) as conn, conn.cursor() as cur:
        cur.execute("""
            SELECT campus_id, enrollment_year FROM users
            WHERE id = %s AND status = 'verified' AND campus_id > 0
        """, (int(user),))
        binding = cur.fetchone()
    if not binding or (campus and int(campus) != binding[0]):
        raise PermissionError
    campus_id, year = binding
    args = {"user": int(user), "campus": campus_id, "year": str(year or "")}
    with closing(connect(env, "MAIN")) as conn, conn.cursor() as cur:
        cur.execute("SELECT name FROM campus WHERE id = %s AND deleted_at IS NULL", (campus_id,))
        row = cur.fetchone()
        if not row:
            raise PermissionError
        if path == "/user/campus":
            return {"campus": {"ID": campus_id, "Name": row[0]}, "status": "verified",
                    "enrollment_year": year}
        if campus:
            return courses(cur, args)
        args["folder"] = int(folder) if folder else None
        if folder:
            cur.execute(VISIBLE + "SELECT course_id FROM folders WHERE id = %(folder)s", args)
            row = cur.fetchone()
            if not row:
                raise PermissionError
            args["source"] = row[0]
        else:
            args["course"] = int(course)
            cur.execute(VISIBLE + """
                SELECT id, name, updated_at, source_id FROM visible WHERE id = %(course)s
            """, args)
            row = cur.fetchone()
            if not row:
                raise PermissionError
            args["source"] = row[3]
            if not unclassified:
                return course_details(cur, args, row)
        return questions(cur, args, pagination)


if __name__ == "__main__":
    try:
        data = read(*sys.argv[1:])
        print(json.dumps(data, ensure_ascii=False, separators=(",", ":")))
    except Exception:
        # The caller gets a generic failure, never database or configuration details.
        sys.exit(1)
