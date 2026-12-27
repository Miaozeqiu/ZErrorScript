/**
 * 学习通作业页面解析器
 * 用于解析题目内容、选项和答案，并在页面上进行标记
 */

import {
  displayed, extractContentWithImages, normalizeQuestionTitle, normalizeOption, normalizeFillBlankAnswer, questionType, loadExistingQuestions, addQuestionToExam,
} from './common.js';
import { clearQuestionUI, renderQuestion } from '../ui.js';

// 新版作业详情用 stuAnswerContent 展示个人作答，不能直接当成标准答案。
// 只有页面标明回答正确且没有标准答案时，才能用已批对的作答补全。
function readAnswer(root, type) {
  const texts = selector => Array.from(root.querySelectorAll(selector))
    .filter(displayed).map(extractContentWithImages).filter(Boolean)
  let values = texts('.rightAnswerContent')
  if (!values.length) values = texts('dl.mark_fill.colorGreen dd')
  if (!values.length && displayed(root.querySelector('.marking_dui')) && !displayed(root.querySelector('.marking_cuo'))) {
    values = texts('.stuAnswerContent')
    if (!values.length) values = texts('.myAnswer .answerCon, .mark_fill.colorDeep .answer_span')
  }
  if (type === 'fill_blank') return values.map(normalizeFillBlankAnswer).filter(Boolean).join('###') || '未找到答案'
  return values[0] || '未找到答案'
}

// 解析子题目（小题）
// 兼容四种结构：
//   A. 章节页  .readCompreHensionItem  (i.index + ul.choice li)
//   B. 作业页  .reading_answer         (听力/阅读理解，.reader_answer_tit + .stem_answer .hoverDiv)
//   C. 作业页  .filling_answer         (完型填空，.filling_num + .stem_answer .hoverDiv)
//   D. 作业页  .mark_read .mark_item   (听力题子题，.mark_name.workTextWrap + dl.mark_fill.colorGreen dd)
const parseSubQuestion = (subEl) => {
  try {
    let type = 'single_choice';
    let title = '未知子题';
    const options = [];

    const indexEl    = subEl.querySelector('i.index');           // A
    const readerTit  = subEl.querySelector('.reader_answer_tit'); // B
    const fillingNum = subEl.querySelector('.filling_num');       // C
    // D: .mark_item 直接含 .mark_name.workTextWrap 的听力子题结构
    const markNameWorkText = subEl.querySelector('.mark_name.workTextWrap');
    const isMarkItem = !indexEl && !readerTit && !fillingNum && markNameWorkText;

    if (indexEl) {
      // ── A. 章节页结构 ──────────────────────────────────────
      const indexText = indexEl.innerText || indexEl.textContent || '';
      type = questionType(indexText);

      const clearDiv = subEl.querySelector('.clear');
      if (clearDiv) {
        const contentEl = clearDiv.querySelector('.clearfix');
        if (contentEl) title = extractContentWithImages(contentEl).trim();
      }

      subEl.querySelectorAll('ul.choice li, .Zy_ulTop.choice li').forEach(el => {
        const spans = el.querySelectorAll('span.fl');
        if (spans.length >= 2) {
          options.push(extractContentWithImages(spans[1]).trim());
        } else {
          options.push(normalizeOption(extractContentWithImages(el)));
        }
      });

    } else if (readerTit) {
      // ── B. 作业页 听力/阅读理解结构 ───────────────────────
      const readType = readerTit.querySelector('.read_type');
      const typeText = readType?.innerText || readType?.textContent || '';
      type = questionType(typeText);

      // 题干：克隆标题元素，移除类型标签后取文本
      const titClone = readerTit.cloneNode(true);
      titClone.querySelector('.read_type')?.remove();
      title = extractContentWithImages(titClone).replace(/^[（(]\d+[）)]\s*/, '').trim();

      // 选项：.stem_answer 内每个 .hoverDiv 的 .answer_p
      subEl.querySelectorAll('.stem_answer .hoverDiv .answer_p').forEach(el => {
        options.push(normalizeOption(extractContentWithImages(el)));
      });

    } else if (fillingNum) {
      // ── C. 作业页 完型填空结构（每空固定为单选）────────────
      type = 'single_choice';
      title = (fillingNum.innerText || fillingNum.textContent || '').trim();

      subEl.querySelectorAll('.stem_answer .hoverDiv .answer_p').forEach(el => {
        options.push(normalizeOption(extractContentWithImages(el)));
      });
    } else if (isMarkItem) {
      // ── D. 作业页 听力题子题结构（.mark_read .mark_item）──────
      const typeText = markNameWorkText.querySelector('.colorShallow')?.innerText || '';
      type = questionType(typeText);

      const titleClone = markNameWorkText.cloneNode(true);
      titleClone.querySelector('.colorShallow')?.remove();
      title = extractContentWithImages(titleClone).replace(/^[（(]\d+[）)]\s*/, '').trim();

      subEl.querySelectorAll('.mark_letter li, .stem_answer .hoverDiv .answer_p').forEach(el => {
        const optionText = normalizeOption(extractContentWithImages(el));
        if (optionText) options.push(optionText);
      });
    }

    const answer = readAnswer(subEl, type);
    return { title, type, options, answer };
  } catch (error) {
    console.error('解析子题失败:', error);
    return null;
  }
};

// 解析单个题目
const parseQuestion = (questionEl) => {
  try {
    const id = questionEl.id;
    const heading = questionEl.querySelector('.mark_name');
    if (!heading) return null;
    const type = questionType(heading.querySelector('.colorShallow')?.innerText || '');
    // 作答页直接写在标题中，批阅页把题干单独放在 qtContent 中。
    const content = heading.querySelector('.qtContent') || heading;
    const clone = content.cloneNode(true);
    clone.querySelector('.colorShallow')?.remove();
    const title = normalizeQuestionTitle(extractContentWithImages(clone));
    if (!title) return null;

    // 检查是否有子题目
    // 章节: .readCompreHensionItem | 作业听力/阅读: .reading_answer | 作业完型: .filling_answer | 作业听力子题: .mark_read .mark_item
    const subQuestionEls = questionEl.querySelectorAll(
      '.readCompreHensionItem, .readComprehensionQues .reading_answer, .clozeTextQues .filling_answer, .mark_read .mark_item'
    );
    if (subQuestionEls.length > 0) {
      const children = [];
      subQuestionEls.forEach(subEl => {
        if (!displayed(subEl)) return;
        const subData = parseSubQuestion(subEl);
        if (subData) children.push(subData);
      });
      return { id, title, type, options: [], answer: '', children };
    }

    // 批阅页把 A. 等标号写进 li，作答页的标号在选项文本之外。
    const labeled = Array.from(questionEl.querySelectorAll('.mark_letter li')).filter(displayed);
    const options = labeled.length
      ? labeled.map(el => normalizeOption(extractContentWithImages(el)))
      : Array.from(questionEl.querySelectorAll('.stem_answer .answerBg .answer_p'))
          .filter(displayed).map(extractContentWithImages);

    return { id, title, type, options, answer: readAnswer(questionEl, type) };
  } catch (error) {
    console.error('解析题目失败:', error);
    return null;
  }
};

// 主功能函数
export const initXXTParser = async (context = {}) => {
  console.log('正在初始化学习通题目解析器...');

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
    if (!displayed(questionEl)) return;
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
