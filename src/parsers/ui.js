import css from './ui.css?inline'
import { needsUpload } from './chaoxing/import.js'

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

  // 站点题干、选项和答案只作为文本显示，保留多空答案的顺序。
  function appendQuestion(question, index) {
    const section = element(doc, 'div', 'zerror-note__question')
    const heading = element(doc, 'div', 'zerror-note__heading')
    const label = index == null ? '题干' : `第 ${index + 1} 小题`
    heading.append(element(doc, 'span', 'zerror-note__label', label), question.title)
    section.append(heading)
    if (question.options?.length) {
      const list = element(doc, 'ol', `${prefix}-options zerror-note__options`)
      question.options.forEach(text => list.append(element(doc, 'li', 'zerror-note__option', text)))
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
        row.append(element(doc, 'span', `${prefix}-answer zerror-note__chip`, text))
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
  failed: '添加失败，重试',
}

// 单题和批量操作共用同一颗按钮，重新解析后不保留题目节点。
const actions = new WeakMap()
export function setQuestionState(question, state) {
  actions.get(question)?.(state)
}

export function renderQuestion(title, data, context, addQuestionToExam, {
  prefix = 'zerror-xxt-parser',
  readCurrent,
  insertPanel = panel => title.after(panel),
} = {}) {
  if (!title || context.previewOnly || context.isCurrent?.() === false) return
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
    button.textContent = labels[state]
    button.disabled = !['ready', 'update', 'failed'].includes(state)
  }
  actions.set(data, setState)
  const findExisting = question => context.existingQuestions?.find(item => item.Content === question.title)
  const previous = findExisting(data)
  setState(!previous ? 'ready' : needsUpload(data, previous, true) ? 'update' : 'duplicate')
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
