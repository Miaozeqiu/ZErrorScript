import css from './ui.css?inline'
import { canRestoreOptionImages, needsUpload } from './chaoxing/import.js'
import { hasLocalImage, imageParts } from '../utils/question-images.js'

const styleId = 'zerror-question-parser-styles'

// 题目可能在同源 iframe 内，控件和样式都要用题目所在的文档创建。
function injectStyles(doc) {
  if (doc.getElementById(styleId)) return
  const style = doc.createElement('style')
  style.id = styleId
  style.textContent = css
  doc.head.appendChild(style)
}

// 重新解析时先移除上次的标记和面板，避免读取按钮文案或沿用旧试卷的事件。
export function clearQuestionUI(root) {
  root.querySelectorAll('[data-zerror-question]').forEach(node => node.remove())
}

function element(doc, tag, className, text) {
  const node = doc.createElement(tag)
  node.className = className
  if (text != null) node.textContent = text
  return node
}

function createPanel(doc, data, prefix, personal) {
  const panel = element(doc, 'div', `${prefix}-panel zerror-note`)
  panel.dataset.zerrorQuestion = 'panel'

  // 仅创建图片和文本节点，不插入站点 HTML。
  function appendQuestion(question, index) {
    function appendContent(container, value) {
      for (const part of imageParts(value, question.imageUrls, question.imageSizes)) {
        if (!part.src) container.append(part.text)
        else {
          const image = element(doc, 'img', 'zerror-note__image')
          image.alt = '题目图片'
          if (part.size?.height) image.style.maxHeight = part.size.height + 'px'
          if (part.size?.width) image.style.maxWidth = 'min(100%, ' + part.size.width + 'px)'
          image.referrerPolicy = 'no-referrer'
          image.src = part.src
          container.append(image)
        }
      }
    }
    const section = element(doc, 'div', 'zerror-note__question')
    const heading = element(doc, 'div', 'zerror-note__heading')
    const label = index == null ? '题干' : `第 ${index + 1} 小题`
    heading.append(element(doc, 'span', 'zerror-note__label', label))
    appendContent(heading, question.title)
    section.append(heading)
    if (question.options?.length) {
      const list = element(doc, 'ol', `${prefix}-options zerror-note__options`)
      question.options.forEach(text => {
        const item = element(doc, 'li', 'zerror-note__option')
        appendContent(item, text)
        list.append(item)
      })
      section.append(list)
    }
    panel.append(section)
    if (question.children?.length) {
      question.children.forEach(appendQuestion)
      return
    }
    const row = element(doc, 'div', 'zerror-note__answers')
    row.append(element(doc, 'span', 'zerror-note__label', personal ? '我的作答' : '答案'))
    if (!question.answer || question.answer === '未找到答案') {
      row.append(element(doc, 'span', 'zerror-note__empty', personal ? '未作答' : '暂无答案'))
    } else {
      String(question.answer).split('###').forEach(text => {
        const chip = element(doc, 'span', `${prefix}-answer zerror-note__chip`)
        appendContent(chip, text)
        row.append(chip)
      })
    }
    section.append(row)
  }

  appendQuestion(data)
  return panel
}

function createButton(title, prefix, role) {
  const button = element(title.ownerDocument, 'button', `${prefix}-${role} zerror-question-action`)
  button.type = 'button'
  button.dataset.zerrorQuestion = role
  title.append(button)
  return button
}

const labels = {
  ready: '加入试卷',
  update: '更新答案',
  pending: '添加中…',
  success: '已添加',
  updated: '已更新',
  duplicate: '已在试卷中',
  local: '仅本地导出',
  failed: '添加失败，重试',
}

// 单题和批量操作共用同一颗按钮，重新解析后不保留题目节点。
const actions = new WeakMap()
const origins = new WeakMap()
export function setQuestionState(question, state) {
  actions.get(question)?.(state)
}

// 原题节点仅用于当前页面的交互，不进入清单、导出或上传数据。
export function attachReturnHandle(question, index, { start, end, putBack }) {
  const title = origins.get(question)
  if (!title?.isConnected) return
  injectStyles(title.ownerDocument)
  const button = createButton(title, 'zerror', 'return')
  button.textContent = '拖回清单'
  button.title = '拖到两题之间，或点击放回原位'
  button.setAttribute('aria-label', '将本页第 ' + (index + 1) + ' 题放回清单')
  button.draggable = true
  // 站点可能复制包含手柄的题干再重绘，记住改动之前的拖动属性。
  const original = title.getAttribute('data-ze-returnable') ?? title.getAttribute('draggable') ?? 'unset'
  title.draggable = true
  title.setAttribute('data-ze-returnable', original)
  function onStart(event) {
    if (event.target !== title && event.target !== button) return
    start(event, button)
  }
  function onClick(event) {
    event.stopPropagation()
    putBack()
  }
  button.addEventListener('click', onClick)
  title.addEventListener('dragstart', onStart)
  title.addEventListener('dragend', end)
  return () => {
    button.removeEventListener('click', onClick)
    button.remove()
    title.removeEventListener('dragstart', onStart)
    title.removeEventListener('dragend', end)
    title.removeAttribute('data-ze-returnable')
    if (original === 'unset') title.removeAttribute('draggable')
    else title.setAttribute('draggable', original)
  }
}

export function renderQuestion(title, data, context, addQuestionToExam, {
  prefix = 'zerror-xxt-parser',
  readCurrent,
  insertPanel = panel => title.after(panel),
} = {}) {
  if (!title || context.isCurrent?.() === false) return
  origins.set(data, title)
  if (context.previewOnly) return
  const doc = title.ownerDocument
  injectStyles(doc)
  const marker = createButton(title, prefix, 'marker')
  const label = readCurrent ? '查看作答' : '查看解析'
  marker.textContent = label
  marker.setAttribute('aria-expanded', 'false')
  let panel
  marker.addEventListener('click', event => {
    event.stopPropagation()
    if (panel) {
      panel.remove()
      panel = null
    } else {
      panel = createPanel(doc, readCurrent?.() || data, prefix, !!readCurrent)
      insertPanel(panel)
    }
    marker.textContent = panel ? '收起' : label
    marker.setAttribute('aria-expanded', String(!!panel))
  })

  if (!context.token || !context.courseId || !context.folderId) return
  const button = createButton(title, prefix, 'btn')
  button.setAttribute('aria-live', 'polite')
  function setState(state) {
    button.dataset.state = state
    button.textContent = state === 'update' && canRestoreOptionImages(data, previous) ? '更新题目' : labels[state]
    button.disabled = !['ready', 'update', 'failed'].includes(state)
  }
  actions.set(data, setState)
  const findExisting = question => context.existingQuestions?.find(item => item.Content === question.title)
  const previous = findExisting(data)
  setState(hasLocalImage(data) ? 'local' : !previous ? 'ready' : needsUpload(data, previous, true) ? 'update' : 'duplicate')
  // 点到按钮可能同时让课程搜索失焦。一次按压只能取消搜索，不能顺带写入原试卷。
  let blockedPress = false
  button.addEventListener('pointerdown', () => { blockedPress = context.busy?.() })
  button.addEventListener('click', async event => {
    event.stopPropagation()
    if (event.detail && blockedPress) return
    if (button.disabled || context.isCurrent?.() === false || context.busy?.()) return
    setState('pending')
    context.onSingle?.(true)
    try {
      const current = readCurrent ? readCurrent() : data
      if (!current) return setState('failed')
      const result = await addQuestionToExam(current, context)
      // 部分站点在上传函数内已写入缓存。
      if (result === 'success' && context.existingQuestions && !findExisting(current)) {
        context.existingQuestions.push({ Content: current.title, Answer: current.answer })
      }
      setState(['success', 'updated', 'duplicate'].includes(result) ? result : 'failed')
      if (button.disabled) context.onAdded?.(data, current)
    } catch {
      setState('failed')
    } finally {
      context.onSingle?.(false)
    }
  })
}
