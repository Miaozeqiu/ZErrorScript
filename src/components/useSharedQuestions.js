import { onScopeDispose, shallowRef, watch } from 'vue'
import { appendQuestions } from '../utils/question-export.js'
import { questionTypes } from '../utils/question-format.js'
import { imageLabel, imageSource, recordImages } from '../utils/question-images.js'

export const questionListKey = 'zerror_question_list_v1'

// 旧版可能将临时地址直接拼入题干。按新格式分离，避免上传浏览器私有地址或整段图片数据。
function legacyLocalImages() {
  const urls = []
  const temporary = /data:image\/[\w+.-]+;base64,[\w+/]+=*|blob:https?:\/\/[\w.:-]+\/[a-z0-9-]+/gi
  function convert(text) {
    return text.replace(temporary, raw => {
      const src = imageSource(raw)
      if (!src) return raw
      if (!urls.includes(src)) urls.push(src)
      return imageLabel(src, urls.indexOf(src))
    })
  }
  return { urls, convert }
}

// 与 exportQuestion 使用同一组公开字段。不要把旧页面的对象、账号或试卷上下文带入新页面。
function readQuestion({ type, title, options, answers, personal, children, imageUrls, imageSizes, sourceId }, legacy) {
  const strings = values => Array.isArray(values) && values.every(value => typeof value === 'string')
  if (typeof type !== 'string' || typeof title !== 'string' || typeof personal !== 'boolean' ||
      !strings(options) || !strings(answers) || !Array.isArray(children)) throw new Error('无效题目')
  if (legacy && imageUrls == null) {
    const { urls, convert } = legacyLocalImages()
    title = convert(title)
    options = options.map(convert)
    answers = answers.map(convert)
    imageUrls = [...urls, ...recordImages([title, ...options, ...answers])]
  }
  const fields = [title, ...options, ...answers]
  if (imageUrls != null && (!strings(imageUrls) || imageUrls.some((src, i) =>
    !src || imageSource(src) !== src || !fields.some(field => field.includes(imageLabel(src, i)))
  ))) throw new Error('无效图片')
  // 尺寸只影响排版，来自旧标签的无效值不应妨碍读取原题。
  const sizes = Array.isArray(imageSizes) && imageSizes.length === imageUrls?.length
    ? imageSizes.map(size => {
        if (Number.isInteger(size?.height) && size.height >= 8 && size.height <= 56) return { height: size.height }
        if (Number.isInteger(size?.width) && size.width >= 8 && size.width <= 240) return { width: size.width }
        return null
      })
    : null
  return {
    type, typeName: Object.hasOwn(questionTypes, type) ? questionTypes[type] : '题目',
    title, options, answers, personal, children: children.map(child => readQuestion(child, legacy)),
    ...(imageUrls?.length ? { imageUrls } : {}),
    ...(sizes?.some(Boolean) ? { imageSizes: sizes } : {}),
    ...(typeof sourceId === 'string' && /^[a-f0-9]{32}$/.test(sourceId) ? { sourceId } : {}),
  }
}

function decode(raw) {
  if (raw == null) return { id: '', items: [] }
  const { id, parent, action, items, schema, removed } = JSON.parse(raw)
  if (typeof id !== 'string' || !Array.isArray(items)) throw new Error('无效清单')
  return { id, parent, action, removed, items: items.map(item => readQuestion(item, !schema)) }
}

// 只把已确认题目放进脚本管理器。网页本身的存储按域隔离，不用于共享清单。
export function useSharedQuestions({ paused, onRemote }) {
  const items = shallowRef([])
  const removed = shallowRef(new Map())
  const syncError = shallowRef('')
  const readFailed = shallowRef(false)
  const enabled = typeof GM_getValue === 'function' && typeof GM_setValue === 'function'
  let current = decode(null)
  let lastRaw = null
  let disposed = false

  function commit(next, action, positions = removed.value) {
    if (disposed) return false
    if (next === items.value && positions === removed.value) return true
    if (enabled) {
      const id = Date.now().toString(36) + '-' + Math.random().toString(36).slice(2)
      const snapshot = { schema: 2, id, parent: current.id, action, items: next }
      // 在其他站点删除后，重新打开原网页也能放回。只同步来源标记和位置，不留一份已删题目。
      if (positions.size) snapshot.removed = Object.fromEntries(positions)
      const previous = lastRaw
      try {
        lastRaw = JSON.stringify(snapshot)
        GM_setValue(questionListKey, lastRaw)
        current = snapshot
      } catch {
        lastRaw = previous
        syncError.value = '清单保存失败，请重试'
        return false
      }
    }
    syncError.value = ''
    removed.value = positions
    items.value = next
    return true
  }

  function sync() {
    if (disposed || paused?.value) return false
    if (!enabled) return true
    try {
      // 通知只负责唤醒。重新读取最新值，避免延迟到达的旧通知覆盖新清单。
      const raw = GM_getValue(questionListKey, null)
      if (readFailed.value) {
        readFailed.value = false
        syncError.value = ''
      }
      if (raw === lastRaw) return true
      const incoming = decode(raw)
      const previous = current
      current = incoming
      lastRaw = raw
      removed.value = new Map(Object.entries(incoming.removed ?? {}).filter(([id, index]) =>
        /^[a-f0-9]{32}$/.test(id) && Number.isSafeInteger(index) && index >= 0))
      items.value = incoming.items
      syncError.value = ''
      onRemote(incoming.action, previous.items)

      // 两个标签页从同一版本同时追加时，按固定顺序合并。清空、替换和撤销不能带回旧题。
      if (previous.action === 'append' && incoming.action === 'append' &&
          previous.parent === incoming.parent && previous.id !== incoming.id) {
        const [first, second] = previous.id < incoming.id ? [previous, incoming] : [incoming, previous]
        const combined = appendQuestions(first.items, second.items)
        if (JSON.stringify(combined) !== JSON.stringify(incoming.items)) return commit(combined, 'merge')
      }
      return true
    } catch {
      readFailed.value = true
      syncError.value = '清单读取失败'
      return false
    }
  }

  if (enabled) {
    let listener
    let poll
    const onVisible = () => { if (!document.hidden) sync() }
    if (typeof GM_addValueChangeListener === 'function') {
      try {
        listener = GM_addValueChangeListener(questionListKey, (_key, _old, value) => {
          if (readFailed.value || value !== lastRaw) sync()
        })
      } catch { /* 没有监听能力时，在前台定时核对。 */ }
    }
    if (listener == null) poll = setInterval(onVisible, 1000)
    window.addEventListener('pageshow', sync)
    window.addEventListener('focus', sync)
    document.addEventListener('visibilitychange', onVisible)
    if (paused) watch(paused, value => { if (!value) sync() })
    sync()
    onScopeDispose(() => {
      disposed = true
      clearInterval(poll)
      window.removeEventListener('pageshow', sync)
      window.removeEventListener('focus', sync)
      document.removeEventListener('visibilitychange', onVisible)
      if (listener != null && typeof GM_removeValueChangeListener === 'function') GM_removeValueChangeListener(listener)
    })
  }
  return { items, removed, syncError, readFailed, sync, commit }
}
