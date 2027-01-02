import { optionLabel, questionTypes } from './question-format.js'
import { imageLabel, imageParts } from './question-images.js'

// 图片引用仅在当前小题的草稿内有效，避免跨题粘贴时把同编号的图弄混。
export function questionDraft(question) {
  const { type, title, options, answers, children, personal, imageUrls, imageSizes } = question
  const scope = imageUrls?.length && Math.random().toString(36).slice(2)
  const images = (imageUrls || []).map((src, i) => ({
    src, size: imageSizes?.[i], tag: '\uFFFC' + scope + ':' + i + '\uFFFC',
  }))
  const text = value => imageParts(value, imageUrls).map(part =>
    part.src ? images[imageUrls.indexOf(part.src)].tag : part.text
  ).join('')
  return {
    type, title: text(title), options: options.map(text), personal, images,
    answers: answers.length ? answers.map(text) : [''],
    children: children.map(questionDraft),
  }
}

export function draftParts(value, images) {
  return value.split(/(\uFFFC\w+:\d+\uFFFC)/).filter(Boolean).map(text => {
    const index = images.findIndex(image => image.tag === text)
    return index < 0 ? text : index
  })
}

function letterPositions(answer, count) {
  if (count > 26 || !/^[a-zA-Z,，、\s]+$/.test(answer)) return null
  const letters = [...answer.toUpperCase().replace(/[,，、\s]/g, '')]
  const positions = letters.map(letter => letter.charCodeAt(0) - 65)
  return positions.length && positions.every(i => i < count) ? positions : null
}

// MOOC 和智慧职教常把选项原文作为答案。只联动唯一匹配的选项，自填解释保持原样。
export function textAnswerIndices(draft, index) {
  const value = draft.options[index]
  if (!value || draft.options.indexOf(value) !== draft.options.lastIndexOf(value) ||
      letterPositions(value, draft.options.length)) return []
  return draft.answers.flatMap((answer, i) => answer === value ? [i] : [])
}

export function removeOption(draft, index) {
  const count = draft.options.length
  const linked = textAnswerIndices(draft, index)
  draft.options.splice(index, 1)
  if (!['single_choice', 'multiple_choice', 'true_false'].includes(draft.type)) return
  draft.answers = draft.answers.flatMap((answer, i) => {
    if (linked.includes(i)) return []
    const positions = letterPositions(answer, count)
    if (!positions || positions.every(position => position < index)) return [answer]
    const remaining = positions.filter(position => position !== index)
    return remaining.length ? [remaining.map(pos => optionLabel(pos > index ? pos - 1 : pos)).join('')] : []
  })
  if (!draft.answers.length) draft.answers.push('')
}

export function finishQuestion(draft, label = '') {
  const { type, personal, children } = draft
  if (!draft.title.trim()) throw new Error(label + '请填写题干')
  const blank = draft.options.findIndex(option => !option.trim())
  if (blank !== -1) throw new Error(label + '请填写或删除选项 ' + optionLabel(blank))
  // 只保留仍在题目中使用的图片。移除前面的图后，本地图编号与公式尺寸仍要一一对应。
  const fields = [draft.title, ...draft.options, ...draft.answers]
  const used = draft.images.filter(image => fields.some(text => text.includes(image.tag)))
  function restore(value) {
    return used.reduce((text, image, i) =>
      text.replaceAll(image.tag, () => imageLabel(image.src, i)), value.trim())
  }
  const answers = children.length ? [] : draft.answers.map(restore)
  return {
    type, typeName: questionTypes[type] || '题目', title: restore(draft.title),
    options: draft.options.map(restore), answers: answers.some(Boolean) ? answers : [], personal,
    children: children.map((child, i) => finishQuestion(child, '第 ' + (i + 1) + ' 小题，')),
    ...(used.length ? { imageUrls: used.map(image => image.src) } : {}),
    ...(used.some(image => image.size) ? { imageSizes: used.map(image => image.size || null) } : {}),
  }
}
