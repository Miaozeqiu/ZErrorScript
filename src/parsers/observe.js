import { imageAttributes } from './content.js'

// 只在题目区域变化时安排解析。排除侧栏和插入原题的按钮、解析面板。
const containers = '.questionLi, .question-item, .typeDiv, .TiMu, .u-questionItem, .subjectDet'
const ownUI = '#zerror-window-root, [data-zerror-question], #zerror-question-parser-styles, .ze-menu[id^="ze-choice-"]'
const imageLayout = ['width', 'height', 'data-tex', 'data-latex']
const has = (node, selector) => node.nodeType === 1 && (node.matches(selector) || node.querySelector(selector))

export function observeQuestions(onChange) {
  const documents = new Set()
  const observer = new MutationObserver(records => {
    let changed = false
    let framesChanged = false
    for (const record of records) {
      const target = record.target.nodeType === 1 ? record.target : record.target.parentElement
      if (!target || target.closest(ownUI)) continue
      if (imageLayout.includes(record.attributeName) && target.localName !== 'img') continue
      if (record.type === 'childList') {
        const inside = target.closest(containers)
        for (const node of [...record.addedNodes, ...record.removedNodes]) {
          if (node.matches?.(ownUI)) continue
          if (inside || has(node, containers)) changed = true
          if (has(node, 'iframe')) framesChanged = true
        }
      } else if (record.type === 'attributes' && record.attributeName === 'class') {
        // 鼠标悬停、动效等样式变化不应触发反复查重。
        const before = record.oldValue?.split(/\s+/).includes('check_answer') || false
        if (target.closest('.questionLi') && target.classList.contains('check_answer') !== before) changed = true
      } else if (target.closest(containers)) {
        changed = true
      }
    }
    if (framesChanged) bindDocuments()
    if (changed) onChange()
  })

  function contentLoaded({ target }) {
    if (target.localName === 'iframe') bindDocuments()
    // 响应式题图的 currentSrc 可能在首次解析后才确定。
    if (target.localName === 'img' && target.matches('img[srcset], picture > img') &&
        target.closest(containers) && !target.closest(ownUI)) onChange()
  }

  function bindDocuments() {
    const current = new Set()
    function visit(doc) {
      if (!doc || current.has(doc)) return
      current.add(doc)
      for (const frame of doc.querySelectorAll('iframe')) {
        // 跨域文档的 contentDocument 为 null。富文本编辑器不是试卷页。
        if (!frame.closest(containers)) visit(frame.contentDocument)
      }
    }
    visit(document)
    if (current.size === documents.size && [...current].every(doc => documents.has(doc))) return
    const shouldRefresh = [...documents, ...current].some(doc =>
      documents.has(doc) !== current.has(doc) && doc.querySelector(containers))
    disconnect()
    for (const doc of current) {
      documents.add(doc)
      doc.addEventListener('load', contentLoaded, true)
      observer.observe(doc, {
        childList: true, characterData: true, subtree: true, attributes: true, attributeOldValue: true,
        attributeFilter: ['hidden', 'aria-hidden', 'class', ...imageAttributes, ...imageLayout],
      })
    }
    if (shouldRefresh) onChange()
  }

  function disconnect() {
    observer.disconnect()
    for (const doc of documents) doc.removeEventListener('load', contentLoaded, true)
    documents.clear()
  }

  bindDocuments()
  return { documents, disconnect }
}
