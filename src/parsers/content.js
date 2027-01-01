import { mathText, scriptText } from './math-text.js'
import { formulaSource, imageLabel, imageSource, isWebImage } from '../utils/question-images.js'

export const imageAttributes = [
  'data-original', 'data-src', 'data-lazy-src', 'data-actualsrc', 'data-original-src',
  'data-url', 'data-srcset', 'srcset', 'src',
]

// 懒加载题图经常把像素占位图放在 src。相对路径应以实际题目所在的文档为准。
export function readImageSource(img, base = img.baseURI) {
  for (const attr of imageAttributes) {
    let raw = img.getAttribute(attr)
    if (!raw) continue
    if (attr.endsWith('srcset')) {
      // data-srcset 尚未应用时，currentSrc 往往仍指向占位图片。
      raw = (attr === 'srcset' && img.currentSrc) || raw.trim().split(/\s+/)[0].replace(/,$/, '')
    } else if (attr === 'src' && img.parentElement?.localName === 'picture') {
      raw = img.currentSrc || raw
    }
    const url = imageSource(raw, base)
    if (url) return url
  }
  return imageSource(img.currentSrc, base)
}

// 只读取作者明确指定的尺寸。布局中的实际像素会随窗口宽度变化，不能作为题目内容。
function imageSizeHint(img, src) {
  function pixels(name) {
    const raw = img.style[name] || img.getAttribute(name) || ''
    const match = raw.trim().toLowerCase().match(/^(\d*\.?\d+)(px|em|rem|ex|pt)?$/)
    if (!match) return 0
    return Math.round(Number(match[1]) * ({ em: 16, rem: 16, ex: 8, pt: 4 / 3 }[match[2]] || 1))
  }
  const height = pixels('height')
  const width = pixels('width')
  if (height >= 8 && height <= 56) return { height }
  if (width >= 8 && width <= 240 && !height) return { width }
  if (!formulaSource(src) && (img.matches('[data-latex], [data-tex]') ||
      /latex|equation|formula|mathquill|公式/i.test(img.className + ' ' + img.alt))) return { height: 24 }
  return null
}

// 每道题（含材料小题）各自收集图片，不复制页面 HTML 或事件处理器。
export function questionContent() {
  const sources = []
  const sizes = new Map()
  function readTree(element, omit, base) {
    if (!element) return ''
    let text = ''
    let afterImage = false
    function add(value) {
      if (!value) return
      if (afterImage && !/^\s/.test(value)) text += ' '
      text += value
      afterImage = false
    }
    function visit(node, script) {
      if (node.nodeType === 3) return add(script ? scriptText(script, node.data.trim()) : node.data)
      if (node.nodeType === 1) {
        if (node.matches('script, style, [hidden], [aria-hidden="true"], [data-zerror-question]') ||
            node.style?.display === 'none' || node.style?.visibility === 'hidden' ||
            (typeof omit === 'string' && node.matches(omit))) return
        if (node.localName === 'br') return add('\n')
        if (node.localName === 'math') return add(mathText(node))
        if (node.localName === 'sup' || node.style?.verticalAlign === 'super') script = 'sup'
        if (node.localName === 'sub' || node.style?.verticalAlign === 'sub') script = 'sub'
        if (node.localName === 'img') {
          const src = readImageSource(node, base)
          if (!src) return add(node.alt || '')
          let index = sources.indexOf(src)
          if (index === -1) index = sources.push(src) - 1
          const size = imageSizeHint(node, src)
          if (size) sizes.set(src, size)
          // 分开相邻图片和英文、数字，防止上传后文字被识别为网址的一部分。
          if (text && !/\s$/.test(text)) text += ' '
          text += imageLabel(src, index)
          afterImage = true
          return
        }
        if (node.matches('iframe.ans-insertaudio-module, iframe[module="_insertaudio"]')) {
          const label = node.getAttribute('filename') || node.getAttribute('name') || node.getAttribute('data') || '音频'
          return add(`[音频:${label}]`)
        }
      }
      for (const child of node.childNodes) visit(child, script)
    }
    visit(element)
    return text.trim()
  }

  function read(element, omit) {
    return readTree(element, omit, element?.baseURI)
  }

  function readEditor(html, doc) {
    const template = doc.createElement('template')
    template.innerHTML = html
    return readTree(template.content, null, doc.baseURI)
  }

  function finish(question) {
    if (!sources.length) return question
    // 答案解析区可能同时有解析附图，保留实际进入清单的图片。
    const fields = [question.title, ...question.options, question.answer]
    const used = sources.filter((src, i) => fields.some(text => text?.includes(imageLabel(src, i))))
    if (used.length) question.imageUrls = used
    if (used.some(src => sizes.has(src))) question.imageSizes = used.map(src => sizes.get(src) || null)
    if (used.length < sources.length && used.some(src => !isWebImage(src))) {
      const renumber = text => text.replace(/\[本地图(\d+)\]/g, (label, n) => {
        const index = used.indexOf(sources[n - 1])
        return index < 0 ? label : imageLabel(used[index], index)
      })
      question.title = renumber(question.title)
      question.options = question.options.map(renumber)
      question.answer = renumber(question.answer)
    }
    return question
  }
  return { read, readEditor, finish }
}
