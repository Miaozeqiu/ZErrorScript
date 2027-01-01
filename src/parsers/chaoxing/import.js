import { hasLocalImage, imageParts } from '../../utils/question-images.js'

const api = 'https://campuses.zerror.cc'
const pendingReads = new WeakMap()
const pendingWrites = new WeakMap()

function current(context) {
  return !context.signal?.aborted && context.isCurrent?.() !== false
}

function answerOf(data) {
  const text = String(data.answer ?? '').trim()
  return text === '未找到答案' || !text.split('###').some(value => value.trim()) ? '' : text
}

export function hasAnswer(data) {
  return data.children?.length ? data.children.some(hasAnswer) : !!answerOf(data)
}

function findQuestion(records, data) {
  return records?.find(record => record.Content === data.title)
}

// 旧版可能只保存了图片选项旁的文字。只在题型、选项顺序和原文字全部对应时补图。
export function canRestoreOptionImages(data, previous) {
  if (!data.imageUrls?.length || !data.options?.length || previous?.Type !== data.type) return false
  let saved = previous.Options
  if (typeof saved === 'string') {
    try { saved = JSON.parse(saved) } catch { return false }
  }
  if (!Array.isArray(saved) || saved.length !== data.options.length) return false
  let missing = false
  for (const [index, text] of data.options.entries()) {
    if (text === saved[index]) continue
    const parts = imageParts(text, data.imageUrls)
    if (!parts.some(part => part.src) || parts.map(part => part.text || '').join('').trim() !== saved[index]) return false
    missing = true
  }
  return missing
}

export function needsUpload(data, previous, includeEmpty = false) {
  if (hasLocalImage(data)) return false
  if (!previous) return includeEmpty || hasAnswer(data)
  if (data.children?.length) {
    // 筛选以整道材料题为单位，重试时也要补齐尚未写入的空白小题。
    const includeChildren = includeEmpty || hasAnswer(data)
    return data.children.some(child => needsUpload(child, findQuestion(previous.children, child), includeChildren))
  }
  const answer = answerOf(data)
  if (!answer) return false
  if (canRestoreOptionImages(data, previous)) return true

  // 试卷接口会把纯字母选择题答案转为大写，重新读取后仍应视为同一答案。
  if (['single_choice', 'multiple_choice', 'true_false'].includes(data.type) && /^[a-zA-Z,， ]+$/.test(answer)) {
    return answer.toUpperCase() !== previous.Answer?.toUpperCase()
  }
  return answer !== previous.Answer
}

async function request(context, path, method, body) {
  if (!current(context)) throw new Error('试卷已切换')
  const options = { method, headers: { Authorization: context.token } }
  if (context.signal) options.signal = context.signal
  if (body) {
    options.headers['Content-Type'] = 'application/json'
    options.body = JSON.stringify(body)
  }
  const response = await (context.request ?? fetch)(api + path, options)
  if (!response.ok) throw new Error('试卷请求失败')
  return response
}

async function readQuestions(context) {
  try {
    const response = await request(context, `/folders/${context.folderId}/questions`, 'GET')
    // 空试卷在后端也可能序列化为 null。
    const payload = await response.json()
    const records = payload === null ? [] : payload
    if (!Array.isArray(records) || records.some(row => typeof row?.Content !== 'string')) {
      throw new Error('试卷题目格式错误')
    }
    if (current(context)) context.existingQuestions = records
    return records
  } catch (cause) {
    const error = new Error('读取试卷失败，请重试', { cause })
    error.code = 'LOOKUP_FAILED'
    throw error
  }
}

export async function loadExistingQuestions(context = {}) {
  if (!context.token || !context.folderId || !current(context)) return []
  if (Array.isArray(context.existingQuestions)) return context.existingQuestions
  if (!pendingReads.has(context)) {
    pendingReads.set(context, readQuestions(context).finally(() => pendingReads.delete(context)))
  }
  return pendingReads.get(context)
}

async function saveQuestion(data, records, context, parentId) {
  const previous = findQuestion(records, data)
  if (!needsUpload(data, previous, true)) return 'duplicate'

  const group = !!data.children?.length
  const fields = {
    content: data.title,
    type: data.type,
    options: JSON.stringify(data.options || []),
    answer: group ? '' : answerOf(data),
  }
  const folderId = Number(context.folderId)
  let saved = previous
  if (!previous) {
    const link = parentId ? { parent_id: parentId } : { question_bank_id: folderId, add_to_top: false }
    const response = await request(context, `/courses/${context.courseId}/questions`, 'POST', { ...fields, ...link })
    const created = await response.json()
    if (!created?.ID) throw new Error('未收到题目编号')
    saved = { Content: fields.content, Answer: fields.answer, Type: fields.type, Options: fields.options, ...created }
    records.push(saved)
  } else if (!group) {
    // 更新接口会覆盖试卷归属，普通题与子题都保留当前试卷编号。
    if (!previous.ID) throw new Error('缺少题目编号')
    const update = parentId ? { answer: fields.answer } : fields
    if (parentId && canRestoreOptionImages(data, previous)) update.options = fields.options
    await request(context, `/questions/${previous.ID}`, 'PUT', {
      ...update,
      question_bank_id: folderId,
    })
    previous.Answer = fields.answer
    if (!parentId) previous.Type = fields.type
    if (update.options) previous.Options = update.options
  }

  if (group) {
    if (!saved.ID) throw new Error('缺少大题编号')
    // 每次成功后立即回填原数组，失败重试时只补齐未成功的子题。
    saved.children ??= []
    for (const child of data.children) {
      await saveQuestion(child, saved.children, context, saved.ID)
    }
  }
  return previous ? 'updated' : 'success'
}

export async function addQuestionToExam(data, context = {}) {
  const folderId = Number(context.folderId)
  // 整组一起检查，避免先写入大题才发现小题的图片仅本机可用。
  if (hasLocalImage(data)) return 'failed'
  // 非数字编号会被 JSON 序列化为 null，更新时将导致题目移出试卷。
  if (!context.token || !context.courseId || !Number.isSafeInteger(folderId) || folderId <= 0 || !current(context)) {
    return 'failed'
  }
  try {
    const records = await loadExistingQuestions(context)
    if (!current(context)) return 'failed'
    // 同一解析结果里的单题和批量按钮可能同时提交同一道题。
    if (!pendingWrites.has(records)) pendingWrites.set(records, new Map())
    const writes = pendingWrites.get(records)
    if (!writes.has(data.title)) {
      writes.set(data.title, saveQuestion(data, records, context).finally(() => writes.delete(data.title)))
    }
    return await writes.get(data.title)
  } catch {
    return 'failed'
  }
}
