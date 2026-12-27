import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import { fileURLToPath } from 'node:url'

const reader = fileURLToPath(new URL('./campus-reader.py', import.meta.url))
const venv = fileURLToPath(new URL('../../ze-admin-backend/.venv/bin/python', import.meta.url))
const route = /^\/(?:user\/campus|campus\/[1-9]\d*\/courses|courses\/[1-9]\d*(?:\/questions\?page=1&page_size=[1-9]\d*)?|folders\/[1-9]\d*\/questions)$/

// 只在明确指定预览用户时启用。固定用户由本机进程决定，网页不能选择用户或执行写入。
export function campusPreview(user, origin) {
  if (!/^[1-9]\d*$/.test(user)) throw new Error('校园预览用户编号无效')
  const key = randomBytes(32).toString('hex')
  const python = process.env.ZERROR_PREVIEW_PYTHON || (existsSync(venv) ? venv : 'python3')
  let active = 0
  function handle(req, res) {
    const from = req.headers.origin
    const path = req.url.slice('/campus-preview'.length)
    if (from !== 'https://mooc1.chaoxing.com' || !route.test(path)) return res.writeHead(403).end()
    res.setHeader('Access-Control-Allow-Origin', from)
    res.setHeader('Vary', 'Origin')
    if (req.method === 'OPTIONS') {
      res.setHeader('Access-Control-Allow-Methods', 'GET')
      res.setHeader('Access-Control-Allow-Headers', 'X-ZError-Preview')
      return res.writeHead(204).end()
    }
    if (req.method !== 'GET' || req.headers['x-zerror-preview'] !== key) return res.writeHead(403).end()
    if (active >= 4) return res.writeHead(429).end()
    active++
    const child = execFile(python, [reader, user, path], { timeout: 15000, maxBuffer: 8 * 1024 * 1024 },
      (error, data) => {
        active--
        if (res.destroyed) return
        if (error) return res.writeHead(503).end()
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' }).end(data)
      })
    res.once('close', () => { if (!res.writableEnded) child.kill() })
  }
  return { client: { origin, key }, handle }
}
