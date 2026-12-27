/**
 * 学习通随堂练习解析器
 * 针对 /quiz/stu/answerQuestion 页面
 */

import {
  extractContentWithImages, normalizeQuestionTitle, normalizeOption, normalizeFillBlankAnswer, questionType, loadExistingQuestions, addQuestionToExam,
} from './common.js';
import { clearQuestionUI, renderQuestion } from '../ui.js';

// 解析单个题目
const parseSuitangQuestion = (questionEl) => {
  try {
    // 题干
    const nameEl = questionEl.querySelector('.question-name');
    let title = '未知题目';
    
    if (nameEl) {
        const titleClone = nameEl.cloneNode(true);
        const typeSpan = titleClone.querySelector('.grey-text');
        if (typeSpan) typeSpan.remove();
        title = normalizeQuestionTitle(extractContentWithImages(titleClone));
    }

    const typeText = nameEl?.querySelector('.grey-text')?.innerText || nameEl?.innerText || '';
    const type = questionType(typeText, 'short_answer');

    // 选项
    const options = [];
    
    // Debug: 输出题目结构以便调试
    // console.log('Parsing Question Structure:', questionEl.innerHTML);

    // 策略 1: 常见的列表结构 (.question-option li, .mark_letter li)
    let optionEls = Array.from(questionEl.querySelectorAll('.question-option li, .mark_letter li'));
    
    // 策略 2: 查找 .question-option 下的非列表元素 (div, p, span)
    if (optionEls.length === 0) {
        const optContainer = questionEl.querySelector('.question-option');
        if (optContainer) {
             // 筛选出看起来像选项的元素
             // 优先查找 div, p
             let candidates = Array.from(optContainer.querySelectorAll('div, p'));
             // 如果没找到 div/p，尝试 span (有时选项是 span 布局)
             if (candidates.length === 0) {
                 candidates = Array.from(optContainer.querySelectorAll('span'));
             }
             
             optionEls = candidates.filter(el => {
                 // 排除空元素
                 return el.innerText && el.innerText.trim().length > 0;
             });
        }
    }

    // 策略 3: 尝试 .stem_answer 结构 (有时出现在查看答案页面)
    if (optionEls.length === 0) {
        optionEls = Array.from(questionEl.querySelectorAll('.stem_answer .answer_option'));
    }

    // 策略 4: 通用兜底 - 查找所有以 A-Z 开头并带有标点的块级元素 (排除题干部分)
    if (optionEls.length === 0) {
        // 获取题目容器下的所有可能元素，排除 question-name 内部的
        const allCandidates = Array.from(questionEl.querySelectorAll('div, p, li, dd'));
        optionEls = allCandidates.filter(el => {
             if (el.closest('.question-name, .pn-val, .pn-val-item, .mark_answer')) return false;
             const text = el.innerText.trim();
             return normalizeOption(text) !== text;
        });
    }

    // 策略 5: 最后的尝试 - 查找纯文本节点 (某些极端情况)
    // 暂时不实现，因为很难区分普通文本

    optionEls.forEach(el => {
      const optText = normalizeOption(extractContentWithImages(el));
      if (optText) options.push(optText);
    });

    // 答案
    let answer = '未找到答案';
    const correctAnsLabel = Array.from(questionEl.querySelectorAll('.pn-label')).find(el => el.innerText.includes('正确答案'));
    if (correctAnsLabel) {
      const parent = correctAnsLabel.parentNode;
      if (type === 'fill_blank') {
        // 多空填空题：正确答案在 .pn-val-list .pn-val-item 里
        const valItems = parent.querySelectorAll('.pn-val-item');
        if (valItems.length > 0) {
          answer = Array.from(valItems, item => extractContentWithImages(item)).join('###');
        } else {
          const valEl = parent.querySelector('.pn-val');
          if (valEl) answer = extractContentWithImages(valEl);
        }
      } else {
        const valEl = parent.querySelector('.pn-val');
        if (valEl) answer = extractContentWithImages(valEl);
      }
    }

    if (answer === '未找到答案') {
      const answerEl = questionEl.querySelector('.mark_answer .rightAnswerContent');
      if (answerEl) answer = extractContentWithImages(answerEl);
    }

    if (type === 'fill_blank') answer = normalizeFillBlankAnswer(answer);

    return {
      title,
      type,
      options,
      answer
    };
  } catch (error) {
    console.error('解析随堂题目失败:', error);
    return null;
  }
};

// 主功能函数
export const initXXTSuitangParser = async (context = {}) => {
  console.log('正在初始化学习通随堂练习解析器...');
  
  let doc = context.doc || document;
  let isIframeMode = false;

  // 1. 优先检查当前文档
  let questions = doc.querySelectorAll('.question-item');
  
  // 2. 如果当前文档没有，递归查找 iframe
  if (questions.length === 0) {
      isIframeMode = true;
      const findDocWithQuestions = (currentDoc) => {
          let qs = currentDoc.querySelectorAll('.question-item');
          if (qs.length > 0) return { doc: currentDoc, questions: qs };
          
          const frames = currentDoc.querySelectorAll('iframe');
          for (let i = 0; i < frames.length; i++) {
              try {
                  const frame = frames[i];
                  const frameDoc = frame.contentDocument || frame.contentWindow.document;
                  if (frameDoc && frameDoc.body && frameDoc.location.href !== 'about:blank') {
                      const result = findDocWithQuestions(frameDoc);
                      if (result) return result;
                  }
              } catch (e) {
                  // Ignore cross-origin frames
              }
          }
          return null;
      };

      const result = findDocWithQuestions(doc);
      if (result) {
          doc = result.doc;
          questions = result.questions;
      }
  }

  if (questions.length === 0) {
    console.warn('未检测到随堂题目元素 (.question-item)');
    return { count: 0, questions: [], addQuestionToExam };
  }

  await loadExistingQuestions(context);
  if (context.isCurrent?.() === false) return { count: 0, questions: [] };

  let count = 0;
  const parsedQuestions = [];
  
  questions.forEach(questionEl => {
    clearQuestionUI(questionEl);
    const data = parseSuitangQuestion(questionEl);
    if (!data) return;

    parsedQuestions.push(data);
    count++;

    renderQuestion(questionEl.querySelector('.question-name'), data, context, addQuestionToExam);
  });

  console.log(`随堂练习解析完成，共处理 ${count} 道题目`);
  return { count, questions: parsedQuestions, addQuestionToExam };
};
