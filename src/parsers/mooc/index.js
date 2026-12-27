/**
 * 中国大学MOOC (icourse163.org) 题目解析器
 * 用于解析题目内容、选项和答案
 */

import { clearQuestionUI, renderQuestion } from '../ui.js';
import { loadExistingQuestions, addQuestionToExam } from '../chaoxing/import.js';

// 规范化填空题答案
const normalizeFillBlankAnswer = (value) => {
  if (!value) return value;
  const raw = String(value).replace(/\u00a0/g, ' ').trim();
  const parts = raw
    .split(/\r?\n+/)
    .map(part => part.trim())
    .filter(Boolean)
    .map(part => part.replace(/^正确答案[:：]\s*/, '').replace(/^((?:\(?\d+\)?|（\d+）|[\d]+[\.、\s]*)+)/, ''));
  if (parts.length > 1) return parts.join('###');
  return raw.replace(/^正确答案[:：]\s*/, '').trim();
};

// 解析单个题目
const parseMoocQuestion = (questionEl) => {
  try {
    // 尝试获取 ID
    // 很多时候没有直接的 ID，可以用随机 ID 或其他属性
    let id = questionEl.id || questionEl.getAttribute('data-id') || ('mooc_' + Math.random().toString(36).substr(2, 9));
    
    // 题干
    // 通常在 .j-richTxt 中
    const titleEl = questionEl.querySelector('.j-title .j-richTxt');
    let title = titleEl ? titleEl.innerText.trim() : '未知题目';
    
    // 移除题干中可能的序号（虽然 MOOC 的序号在 .position div 中，不在 richTxt 中，但以防万一）
    title = title.replace(/^\d+[\.、\s]*/, '');

    // 题型推断
    let type = 'single_choice';
    const cateEl = questionEl.querySelector('.j-qacate');
    const cateText = cateEl ? cateEl.innerText : '';
    
    if (cateText.includes('单选')) type = 'single_choice';
    else if (cateText.includes('多选')) type = 'multiple_choice';
    else if (cateText.includes('判断')) type = 'true_false';
    else if (cateText.includes('填空')) type = 'fill_blank';
    else if (cateText.includes('简答')) type = 'short_answer';

    // 选项
    const options = [];
    const optionEls = questionEl.querySelectorAll('.choices li');
    const optionMap = {}; // 用于映射 A/B/C -> 文本内容
    
    optionEls.forEach((el, index) => {
      const posEl = el.querySelector('.optionPos');
      const cntEl = el.querySelector('.optionCnt');
      
      let letter = '';
      if (posEl) {
        letter = posEl.innerText.trim().replace('.', ''); // "A." -> "A"
      } else {
        // 如果没有 explicit pos，假设按顺序 A, B, C...
        letter = String.fromCharCode(65 + index);
      }
      
      let optText = cntEl ? cntEl.innerText.trim() : '';
      options.push(optText);
      optionMap[letter] = optText;
    });

    // 答案
    let answer = '未找到答案';
    const analysisEl = questionEl.querySelector('.analysisInfo');
    
    if (analysisEl) {
      // 获取正确答案文本，通常在 .tt2 中
      const answerSpan = analysisEl.querySelector('.tt2');
      if (answerSpan) {
        let ansRaw = answerSpan.innerText.trim(); // "B" 或 "A、C" 或 "A,C"
        
        if (type === 'single_choice' || type === 'multiple_choice' || type === 'true_false') {
          // 将字母映射回文本
          // 处理可能的分隔符
          const letters = ansRaw.split(/[\s,、]+/).filter(Boolean);
          const ansTexts = letters.map(l => optionMap[l] || l).filter(Boolean);
          
          if (ansTexts.length > 0) {
            answer = ansTexts.join('###'); // 使用 ### 连接多选答案，或者保持原样？
            // xxtParser 似乎没有显式处理多选连接符，通常是一个字符串
            // 但为了兼容，如果多个答案，最好用某种方式连接
            // 这里为了与 xxtParser 保持一致，如果 xxt 是直接取 innerText，那可能是 "A" 或 "内容"
            // 既然我们要上传到题库，题库通常存的是文本内容
            if (ansTexts.length === 1) {
              answer = ansTexts[0];
            } else {
              answer = ansTexts.join('###');
            }
          }
        } else if (type === 'fill_blank') {
          // 填空题答案可能直接就是文本
          answer = normalizeFillBlankAnswer(ansRaw);
        } else {
          answer = ansRaw;
        }
      }
    }

    // 再次确认答案是否有效
    if (answer === '未找到答案') {
      console.warn('【未找到答案】题目', title);
    }

    return {
      id,
      title,
      type,
      options,
      answer
    };
  } catch (error) {
    console.error('解析题目失败:', error);
    return null;
  }
};

export const initMoocParser = async (context = {}) => {
  console.log('正在初始化 MOOC 题目解析器...');

  if (!context.previewOnly) await loadExistingQuestions(context);
  if (context.isCurrent?.() === false) return { count: 0, questions: [] };

  // 查找所有题目容器
  // icourse163 的题目容器通常在 .u-questionItem
  const questions = (context.doc || document).querySelectorAll('.u-questionItem');
  if (questions.length === 0) {
    console.warn('未检测到 MOOC 题目元素 (.u-questionItem)');
    return { count: 0, questions: [] };
  }

  let count = 0;
  const parsedQuestions = [];
  
  questions.forEach(questionEl => {
    clearQuestionUI(questionEl);
    const data = parseMoocQuestion(questionEl);
    if (!data) return;

    parsedQuestions.push(data);
    count++;

    const title = questionEl.querySelector('.j-title');
    renderQuestion(title?.querySelector('.qaDescription') || title, data, context, addQuestionToExam, {
      prefix: 'zerror-mooc-parser',
      insertPanel(panel) {
        const choiceBox = questionEl.querySelector('.j-choicebox');
        if (choiceBox) choiceBox.before(panel);
        else questionEl.appendChild(panel);
      },
    });
  });

  console.log(`MOOC 解析完成，共处理 ${count} 道题目`);
  return { count, questions: parsedQuestions, addQuestionToExam };
};
