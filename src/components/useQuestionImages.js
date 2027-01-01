import { onScopeDispose, shallowReactive, watch } from 'vue'
import md5 from 'md5'
import { imageSources } from '../utils/question-images.js'
import { rasterImage } from '../utils/image-data.js'

// 清单只保存图文和地址。图片单独存，下载和同步图片不会改动题目版本、撤销记录或上传计划。
const keyFor = src => 'zerror_question_image_v1_' + md5(src)
const maxStored = 16 * 1024 * 1024
const concurrency = 4

function storedImage(key, src) {
  if (!key || typeof GM_getValue !== 'function') return
  try {
    const entry = GM_getValue(key, null)
    if (entry?.src !== src || !/^data:image\/(?:png|jpeg);base64,/.test(entry.data) ||
        !Number.isInteger(entry.width) || !Number.isInteger(entry.height) ||
        entry.width < 1 || entry.height < 1 || entry.width > 2880 || entry.height > 2880) return
    return { data: entry.data, width: entry.width, height: entry.height }
  } catch { /* 读取失败时仍可按原链接加载。 */ }
}

export function useQuestionImages(items, undo) {
  const pictures = shallowReactive(new Map())
  const jobs = new Map()
  let pending = []
  let active = 0
  let storedSize = 0

  function stopListening(job) {
    if (job.listener == null) return
    try {
      if (typeof GM_removeValueChangeListener === 'function') GM_removeValueChangeListener(job.listener)
    } catch { /* 扩展重新加载时监听可能已经失效。 */ }
    job.listener = null
  }

  // 其他页有可能先收到清单，再收到源页面写入的图片。读取成功就停止监听并取消重复下载。
  function takeStored(job) {
    if (job.stored || !job.current || jobs.get(job.src) !== job) return false
    const cached = storedImage(job.key, job.src)
    if (!cached) return false
    pictures.set(job.src, cached)
    job.stored = cached.data.length
    storedSize += job.stored
    stopListening(job)
    job.controller.abort()
    job.done?.()
    return true
  }

  function save(job, picture) {
    if (!job.key || job.stored || !job.current || typeof GM_setValue !== 'function') return
    if (storedSize + picture.data.length > maxStored) return
    try {
      GM_setValue(job.key, { src: job.src, ...picture })
      job.stored = picture.data.length
      storedSize += job.stored
    } catch { /* 配额不足也不影响本页显示与导出。 */ }
  }

  function remove(job) {
    if (!job.stored) return
    storedSize -= job.stored
    job.stored = 0
    try { if (typeof GM_deleteValue === 'function') GM_deleteValue(job.key) } catch { /* 不阻塞清空 */ }
  }

  function run() {
    while (active < concurrency && pending.length) {
      const job = pending.shift()
      const { src, controller } = job
      if (controller.signal.aborted) continue
      active++
      rasterImage(src, controller.signal).catch(() => null).then(picture => {
        if (controller.signal.aborted) return
        if (takeStored(job)) return
        if (picture) {
          stopListening(job)
          save(job, picture)
        }
        pictures.set(src, picture)
      }).finally(() => {
        active--
        job.done()
        run()
      })
    }
  }

  function enqueue(src) {
    const job = { src, current: true, controller: new AbortController() }
    // data URL 已随题目保存，无需重复写入。
    if (!/^data:/i.test(src)) job.key = keyFor(src)
    jobs.set(src, job)
    if (takeStored(job)) return
    if (job.key && typeof GM_addValueChangeListener === 'function') {
      try {
        job.listener = GM_addValueChangeListener(job.key, () => takeStored(job))
      } catch { /* 仍可在导出时从缓存中读取 */ }
    }
    job.ready = new Promise(resolve => { job.done = resolve })
    pending.push(job)
  }

  function cancel(job) {
    stopListening(job)
    job.controller.abort()
    job.done?.()
    jobs.delete(job.src)
    pictures.delete(job.src)
  }

  watch([items, undo], ([list, previous]) => {
    const current = imageSources(list)
    const retained = imageSources(previous?.items || [])
    for (const [src, job] of jobs) {
      job.current = current.has(src)
      if (job.current) {
        if (pictures.get(src)) save(job, pictures.get(src))
      } else {
        remove(job)
        // 撤销窗口中仅在当前标签页内存保留，不让清空后的图片继续占用共享存储。
        if (!retained.has(src) || !pictures.get(src)) cancel(job)
      }
    }
    for (const src of current) if (!jobs.has(src)) enqueue(src)
    run()
  }, { immediate: true })

  function retry(src) {
    const job = jobs.get(src)
    if (!job?.current || !pictures.has(src)) return
    remove(job)
    cancel(job)
    enqueue(src)
    run()
  }

  async function prepare(questions) {
    const entries = [...imageSources(questions)].map(src => jobs.get(src)).filter(Boolean)
    await Promise.all(entries.map(job => job.ready))
    const ready = new Map()
    for (const job of entries) {
      const { src } = job
      if (!pictures.get(src)) takeStored(job)
      const picture = pictures.get(src)
      if (picture) ready.set(src, picture)
    }
    return ready
  }

  onScopeDispose(() => {
    pending = []
    for (const job of jobs.values()) cancel(job)
  })
  return { pictures, prepare, retry, inList: src => jobs.get(src)?.current === true }
}
