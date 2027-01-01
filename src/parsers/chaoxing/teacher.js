import {
  displayed, normalizeQuestionTitle, questionType, loadExistingQuestions, addQuestionToExam,
} from './common.js'
import { questionContent } from '../content.js'
import { clearQuestionUI, renderQuestion } from '../ui.js'

// 教师预览按题型分组，一个 typeDiv 内的题干、选项、答案互为兄弟节点。
function readAnswer(block, type, read) {
  if (!displayed(block)) return ''
  const nodes = type === 'fill_blank'
    ? block.querySelectorAll('.tiankong_con .p_wid1000')
    : block.querySelectorAll('.answer_tit p')
  return Array.from(nodes).filter(displayed).map(read).filter(Boolean)
    .join(type === 'fill_blank' ? '###' : '\n')
}

export async function initTeacherPreview(context = {}) {
  await loadExistingQuestions(context)
  const questions = []
  if (context.isCurrent?.() === false) return { count: 0, questions }
  for (const group of (context.doc || document).querySelectorAll('.lookTask .typeDiv')) {
    clearQuestionUI(group)
    const heading = group.querySelector(':scope > .title')?.innerText || ''
    for (const stem of group.querySelectorAll(':scope > .stem_con')) {
      if (!displayed(stem)) continue
      const { read, finish } = questionContent()
      const label = stem.querySelector('.colorShallow')?.innerText || ''
      const type = questionType(label, questionType(heading, 'short_answer'))
      const title = normalizeQuestionTitle(read(stem, '.colorShallow'))
      if (!title) continue
      const options = []
      let answer = ''
      for (let node = stem.nextElementSibling; node && !node.matches('.stem_con, .title'); node = node.nextElementSibling) {
        if (node.matches('.answerDiv')) {
          answer = readAnswer(node, type, read)
          break
        }
        if (node.matches('.stem_answer')) {
          for (const option of node.querySelectorAll('.answer_p')) {
            if (displayed(option)) options.push(read(option))
          }
        }
      }
      const data = finish({ type, title, options, answer: answer || '未找到答案' })
      questions.push(data)
      renderQuestion(stem, data, context, addQuestionToExam)
    }
  }
  return { count: questions.length, questions, addQuestionToExam }
}
