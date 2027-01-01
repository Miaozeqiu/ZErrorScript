import { hasAnswer } from '../parsers/chaoxing/import.js'

export const questionTypes = {
  single_choice: '单选题', multiple_choice: '多选题', true_false: '判断题',
  fill_blank: '填空题', short_answer: '简答题', reading: '阅读理解',
  cloze: '完形填空', calculation: '计算题', listening: '听力题',
  definition: '名词解释', essay: '论述题',
}

export function optionLabel(index) {
  return index < 26 ? String.fromCharCode(65 + index) : String(index + 1)
}

export function questionAnswers(question) {
  if (question.children?.length || !hasAnswer(question)) return []
  return String(question.answer).split('###').map(value => value.trim())
}

// 导出只保留预览内容，不带入网页节点、账号或试卷标识。
export function exportQuestion(question, personal = false) {
  const type = String(question.type || 'unknown')
  return {
    type, typeName: questionTypes[type] || '题目', title: String(question.title ?? ''),
    options: (question.options || []).map(String), answers: questionAnswers(question),
    personal: !!personal, children: (question.children || []).map(child => exportQuestion(child, personal)),
    ...(question.imageUrls?.length ? { imageUrls: [...question.imageUrls] } : {}),
    ...(question.imageSizes ? { imageSizes: [...question.imageSizes] } : {}),
  }
}

export function answerLines(question) {
  if (question.children.length) return []
  if (!question.answers.length) return [question.personal ? '未作答' : '暂无答案']
  const multiple = question.type === 'fill_blank' && question.answers.length > 1
  return question.answers.map((text, i) => (multiple ? '第 ' + (i + 1) + ' 空  ' : '') + (text || '未填写'))
}
