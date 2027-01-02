import md5 from 'md5'
import { answerLines, optionLabel } from './question-format.js'
import { createDocx, createXlsx } from './office-export.js'
import { createPdf } from './pdf-export.js'

export const formats = { docx: 'Word', xlsx: 'Excel', pdf: 'PDF', txt: 'TXT', json: 'JSON' }

// 尺寸只影响排版。原题标记仅用于本机去重，不属于题目正文。
const publicField = (key, value) => key === 'sourceId' ? undefined : value
export const questionKey = question => JSON.stringify(question, (key, value) =>
  key === 'imageSizes' ? undefined : publicField(key, value))

// 手动修改后仍能认出原题，无需另存原文或大图。个人作答会随网页输入实时变化。
export const sourceId = question => md5(question.personal
  ? JSON.stringify(question, (key, value) =>
      key === 'answers' || key === 'imageSizes' ? undefined : publicField(key, value))
  : questionKey(question))

// 按完整内容比对。保留原清单顺序、不同版本的答案、材料小题和个人作答。
export function appendQuestions(saved, incoming) {
  const result = saved.slice()
  const seen = new Set(saved.map(questionKey))
  const edited = new Set(saved.map(item => item.sourceId).filter(Boolean))
  for (const question of incoming) {
    const key = questionKey(question)
    if (seen.has(key) || (edited.size && edited.has(sourceId(question)))) continue
    result.push(question)
    seen.add(key)
  }
  return result
}

function plainText(questions, prefix = '') {
  return questions.map((q, index) => {
    const number = prefix + (index + 1)
    const lines = [number + '. 【' + q.typeName + '】' + q.title]
    q.options.forEach((option, i) => lines.push('  ' + optionLabel(i) + '. ' + option))
    if (q.children.length) {
      lines.push(plainText(q.children, number + '.'))
    } else {
      const label = q.answers.length ? (q.personal ? '我的作答  ' : '答案  ') : ''
      lines.push(label + answerLines(q).join('\r\n      '))
    }
    return lines.join('\r\n')
  }).join('\r\n\r\n')
}

export function makeExport(questions, format, pictures) {
  if (!questions.length) throw new Error('没有可导出的题目')
  switch (format) {
    case 'docx': return new Blob([createDocx(questions, pictures)], {
      type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    })
    case 'xlsx': return new Blob([createXlsx(questions, pictures)], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    })
    case 'pdf': return createPdf(questions, pictures)
    case 'txt': return new Blob(['\uFEFF', plainText(questions)], { type: 'text/plain;charset=utf-8' })
    case 'json': return new Blob([JSON.stringify({ questions }, publicField, 2)], { type: 'application/json;charset=utf-8' })
    default: throw new Error('不支持的文件格式')
  }
}

export function downloadExport(blob, format, total) {
  const link = document.createElement('a')
  const stamp = new Date().toLocaleString('sv-SE').replace(/[^0-9]/g, '')
  link.download = '试题汇编-' + total + '题-' + stamp + '.' + format
  link.href = URL.createObjectURL(blob)
  try {
    link.click()
  } finally {
    // 浏览器会在 click 返回后异步读取文件。
    setTimeout(() => URL.revokeObjectURL(link.href), 30000)
  }
}
