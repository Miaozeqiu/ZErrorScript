import { bankHost } from './question-bank.js'

// 图片与文字共用原来的题干、选项和答案字段。只把解析器确实见过的图片当作图片，
// 普通网址不触发请求。临时图的内容只保存在本机，正文用短标记代替。
export const isWebImage = src => /^https?:\/\//i.test(src)

export function imageSource(value, base) {
  const raw = value?.trim()
  if (!raw || raw.startsWith('#')) return ''
  if (/^data:image\/(?:png|gif|jpe?g|webp|bmp|avif|svg\+xml)[;,]/i.test(raw)) return raw
  try {
    const url = new URL(raw, base)
    if (url.protocol === 'blob:' && /^https?:/.test(url.origin)) return url.href
    if (!isWebImage(url.href) || url.username || url.password) return ''
    // ### 是题库的多空分隔符，不能让链接中的片段截断答案。
    return url.href.replaceAll('###', '%23%23%23')
  } catch {
    return ''
  }
}

export const imageLabel = (src, index) => isWebImage(src) ? src : `[本地图${index + 1}]`

// 题库回读只有网址，仍能识别学习通的公式图。普通配图保留原图尺寸。
export const formulaSource = src => /\/ananas\/latex\/|\/(?:latex|equation|formula)(?:[./?#]|$)/i.test(src)

// 缩小的是正文中的显示尺寸。缓存和放大查看始终使用原来的高清图片。
export function displayPicture(picture, size) {
  if (!picture || !size) return picture
  const scale = Math.min(1, size.width ? size.width / picture.width : size.height / picture.height)
  return { ...picture, width: picture.width * scale, height: picture.height * scale }
}

export function imageParts(text, urls, sizes) {
  if (!urls?.length) return [{ text }]
  const parts = []
  let offset = 0
  while (offset < text.length) {
    let start = text.length
    let length = 0
    let src, size
    for (const [i, url] of urls.entries()) {
      const label = imageLabel(url, i)
      const found = text.indexOf(label, offset)
      if (found >= 0 && (found < start || (found === start && length < label.length))) {
        start = found
        length = label.length
        src = url
        size = sizes?.[i]
      }
    }
    if (start > offset) parts.push({ text: text.slice(offset, start) })
    if (!src) break
    if (!size && formulaSource(src)) size = { height: 24 }
    parts.push(size ? { src, size } : { src })
    offset = start + length
  }
  return parts
}

export function imageSources(questions) {
  const sources = new Set()
  function collect(q) {
    for (const src of q.imageUrls || []) sources.add(src)
    q.children?.forEach(collect)
  }
  questions.forEach(collect)
  return sources
}

export function hasLocalImage(q) {
  return q.imageUrls?.some(src => !isWebImage(src)) || q.children?.some(hasLocalImage) || false
}

// 题库记录和旧版清单只包含正文。可复用已确认的图片，其他网址只识别学习平台的常见图片地址。
// 不把题目中的普通链接、内网地址或任意第三方链接当作图片自动加载。
export function recordImages(fields, inList) {
  const images = new Set()
  for (const field of fields) {
    if (typeof field !== 'string') continue
    for (const raw of field.match(/(?<!blob:)https?:\/\/[^\s<>"，。；！？、（）【】\u4e00-\u9fff]+/gi) || []) {
      const src = imageSource(raw)
      if (!src || src !== raw) continue
      if (inList?.(src)) {
        images.add(src)
        continue
      }
      const { protocol, port, hostname, pathname } = new URL(src)
      if (protocol !== 'https:' || port) continue
      const site = hostname === bankHost ||
        /(^|\.)(chaoxing\.com|icourse163\.org|nosdn\.127\.net|icve\.com\.cn|zerror\.cc)$/.test(hostname)
      if (!site) continue
      if (/\.(png|jpe?g|gif|webp|bmp|avif|svg)$/i.test(pathname) ||
          hostname === 'p.ananas.chaoxing.com' || pathname.startsWith('/ananas/latex/')) images.add(src)
    }
  }
  return [...images]
}

// 下载失败时保留可复制的原地址。私有的临时地址不可用于其他设备。
export function exportParts(text, urls, pictures, sizes) {
  return imageParts(text, urls, sizes).map(part => {
    if (!part.src) return part
    const picture = displayPicture(pictures.get(part.src), part.size)
    if (picture) return { src: part.src, picture }
    return { text: isWebImage(part.src) ? part.src : '[图片不可用]' }
  })
}
