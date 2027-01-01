/**
 * 学习通考试复习（查看试卷）页面解析器
 * 针对 /exam/test/reVersionPaperMarkContentNew 页面
 * 用于解析题目内容、选项和答案（通常包含正确答案），并在页面上进行标记
 */

import {
  normalizeQuestionTitle, normalizeOption, normalizeFillBlankAnswer, questionType, loadExistingQuestions, addQuestionToExam,
} from './common.js';
import { questionContent } from '../content.js'
import { clearQuestionUI, renderQuestion } from '../ui.js';

// 解析子题目（review 页 .mark_read .mark_item 结构）
// 结构：.mark_name(.colorShallow 类型 + 直接的 <p> 题干) + ul.mark_letter li 选项
//       + .mark_answer .mark_key .colorDeep（"我的答案: X"）
//       + .mark_judge_name (.marking_dui / .marking_cuo / .marking_bandui)
const parseSubQuestion = (subEl) => {
  try {
    const { read, finish } = questionContent()
    let type = 'single_choice';
    let title = '未知子题';
    const options = [];

    const markName = subEl.querySelector('.mark_name');
    if (markName) {
      const typeText = markName.querySelector('.colorShallow')?.innerText || '';
      type = questionType(typeText);

      title = read(markName, '.colorShallow')
        .replace(/^[（(]\d+[）)]\s*/, '')   // 移除 (1) 前缀
        .trim();
    }

    subEl.querySelectorAll('ul.mark_letter li').forEach(el => {
      options.push(normalizeOption(read(el)));
    });

    // 答案：只有做对时（marking_dui）才用"我的答案"作为正确答案
    let answer = '未找到答案';
    if (subEl.querySelector('.marking_dui')) {
      // .mark_key 下的 .colorDeep span 内容如 "<i>我的答案:</i> B"
      // 先尝试去掉 <i> 标签内容，只取后面的纯文字
      const colorDeepEl = subEl.querySelector('.mark_key .colorDeep');
      if (colorDeepEl) {
        const myAns = read(colorDeepEl, 'i');
        if (myAns) {
          answer = myAns;
        } else {
          // 回退：用完整文本去掉前缀
          const fullText = read(colorDeepEl).replace(/^我的答案[:：]\s*/i, '').trim();
          if (fullText) answer = fullText;
        }
      }
    }

    return finish({ title, type, options, answer });
  } catch (e) {
    console.error('解析子题失败:', e);
    return null;
  }
};

// 解析单个题目
const parseQuestion = (questionEl) => {
  try {
    const { read, finish } = questionContent()
    const id = questionEl.id;

    // 题目类型推断
    const typeText = questionEl.querySelector('.mark_name .colorShallow')?.innerText || '';
    const type = questionType(typeText);

    // 题干
    let title = '未知题目';
    const titleEl = questionEl.querySelector('.mark_name .qtContent');
    if (titleEl) {
      title = read(titleEl);
    } else {
      const markName = questionEl.querySelector('.mark_name');
      if (markName) {
        title = read(markName, '.colorShallow');
      }
    }
    title = normalizeQuestionTitle(title);

    // 检测子题目（阅读/听力等大题）
    const subQuestionEls = questionEl.querySelectorAll('.mark_read .mark_item');
    if (subQuestionEls.length > 0) {
      const children = [];
      subQuestionEls.forEach(subEl => {
        const sub = parseSubQuestion(subEl);
        if (sub) children.push(sub);
      });
      return finish({ id, title, type, options: [], answer: '未找到答案', children });
    }

    // 选项
    const options = [];
    questionEl.querySelectorAll('.mark_letter li').forEach(el => {
      options.push(normalizeOption(read(el)));
    });

    // 答案
    let answer = '未找到答案';
    const answerEls = questionEl.querySelectorAll('.mark_answer .rightAnswerContent, .mark_fill .rightAnswerContent');
    if (type === 'fill_blank' && answerEls.length > 1) {
      const parts = Array.from(answerEls)
        .map(el => normalizeFillBlankAnswer(read(el)))
        .filter(Boolean);
      if (parts.length) answer = parts.join('###');
    }
    const answerEl = answerEls[0];
    if (answer === '未找到答案' && answerEl) {
      const txt = read(answerEl);
      if (txt) answer = txt;
    }
    if (answer === '未找到答案' && questionEl.querySelector('.marking_dui')) {
      const myAnswerEl = questionEl.querySelector('.myAnswer .answerCon');
      if (myAnswerEl) answer = read(myAnswerEl);
    }

    if (type === 'fill_blank' && answer !== '未找到答案') {
      answer = normalizeFillBlankAnswer(answer);
    }

    return finish({ id, title, type, options, answer });
  } catch (error) {
    console.error('解析题目失败:', error);
    return null;
  }
};

// 主功能函数
export const initXXTExamReviewParser = async (context = {}) => {
  console.log('正在初始化学习通试卷复习解析器...');

  await loadExistingQuestions(context);
  if (context.isCurrent?.() === false) return { count: 0, questions: [] };

  const questions = (context.doc || document).querySelectorAll('.questionLi');
  if (questions.length === 0) {
    console.warn('未检测到题目元素 (.questionLi)');
    return { count: 0, questions: [] };
  }

  let count = 0;
  const parsedQuestions = [];
  
  questions.forEach(questionEl => {
    clearQuestionUI(questionEl);
    const data = parseQuestion(questionEl);
    if (!data) return;

    // 收集题目数据
    parsedQuestions.push(data);
    count++;

    renderQuestion(questionEl.querySelector('.mark_name'), data, context, addQuestionToExam);
  });

  console.log(`解析完成，共处理 ${count} 道题目`);
  return { count, questions: parsedQuestions, addQuestionToExam };
};
