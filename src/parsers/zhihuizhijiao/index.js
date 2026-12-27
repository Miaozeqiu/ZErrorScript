
/**
 * 智慧职教 (icve.com.cn) 题目解析器
 * 用于解析题目内容、选项和答案
 */

import { clearQuestionUI, renderQuestion } from '../ui.js';
import { loadExistingQuestions, addQuestionToExam } from '../chaoxing/import.js';

// 提取文本内容
const extractContent = (element) => {
  if (!element) return '';
  return element.innerText.trim();
};

// 解析单个题目
const parseQuestion = (questionEl) => {
  try {
    const id = questionEl.id;
    if (!id) return null;

    // 1. 获取题干和题目类型
    const titleEl = questionEl.querySelector('.seeTitle');
    if (!titleEl) return null;

    let fullTitle = extractContent(titleEl);
    
    // 提取题型
    let type = 'single_choice';
    if (fullTitle.includes('多选题')) type = 'multiple_choice';
    else if (fullTitle.includes('判断题')) type = 'true_false';
    else if (fullTitle.includes('填空题')) type = 'fill_blank';
    
    // 提取满分
    let fullScore = 0;
    const scoreMatch = fullTitle.match(/[（\(](\d+)分[）\)]/);
    if (scoreMatch) {
      fullScore = parseInt(scoreMatch[1], 10);
    }

    // 清理题干：去除 "1.【判断题】（10分）" 这种前缀
    // 也可以获取 .ql-editor 的内容作为纯题干
    const qlEditor = titleEl.querySelector('.ql-editor');
    let title = '';
    if (qlEditor) {
      title = extractContent(qlEditor);
    } else {
      title = fullTitle.replace(/^\s*\d+[\.、]\s*【.*?】\s*[（\(]\d+分[）\)]\s*/, '').trim();
    }

    // 2. 获取选项
    const options = [];
    const optionEls = questionEl.querySelectorAll('.optionList .el-radio-group label, .optionList .el-checkbox-group label');
    
    optionEls.forEach(el => {
      const labelEl = el.querySelector('.el-radio__label, .el-checkbox__label');
      if (labelEl) {
        let optText = extractContent(labelEl);
        // 去除 "A. " 前缀
        optText = optText.replace(/^[A-Z]\.\s*/, '');
        options.push(optText);
      }
    });

    // 3. 获取答案
    let answer = '未找到答案';

    // 优先尝试从 .answerDet .answer 获取显式答案
    const answerDetEl = questionEl.querySelector('.answerDet .answer');
    if (answerDetEl) {
        const answerText = extractContent(answerDetEl); // 如 " B "
        const cleanAnswer = answerText.trim();
        
        // 如果答案是字母（A, B, C...），则转换为对应的选项内容
        if (/^[A-Z]+$/.test(cleanAnswer)) {
            // 处理单选/多选，假设多选可能是 "AB" 或 "A,B"
            // 目前看到的例子是单选 "B"
            const letters = cleanAnswer.split(/[,，\s]*/).filter(Boolean);
            const mappedAnswers = [];
            
            letters.forEach(letter => {
                const index = letter.charCodeAt(0) - 'A'.charCodeAt(0);
                if (index >= 0 && index < options.length) {
                    mappedAnswers.push(options[index]);
                }
            });
            
            if (mappedAnswers.length > 0) {
                 answer = mappedAnswers.join('###');
            }
        } else {
             // 如果不是字母，可能是填空题答案，直接使用
             answer = cleanAnswer;
        }
    }
    
    // 如果没有找到显式答案，再尝试通过得分判断
    if (answer === '未找到答案') {
        // 尝试获取用户得分
        let userScore = 0;
        // 查找分数标签，通常在 titleBox 下的第二个 div 的 span
        // <div class="titleBox"> ... <div><span class="el-tag ...">10</span> 分 </div> </div>
        const scoreTag = questionEl.querySelector('.titleBox .el-tag');
        if (scoreTag) {
          userScore = parseInt(extractContent(scoreTag), 10);
        }

        // 如果用户得分等于满分，则用户选择的选项就是正确答案
        if (userScore > 0 && userScore === fullScore) {
          const checkedEls = questionEl.querySelectorAll('.is-checked');
          const myAnswers = [];
          checkedEls.forEach(el => {
            // el 可能是 span.el-radio__input.is-checked 或 label.is-checked
            // 我们需要找到对应的 label 文本
            let labelParent = el.closest('label');
            if (labelParent) {
                const labelEl = labelParent.querySelector('.el-radio__label, .el-checkbox__label');
                if (labelEl) {
                    let optText = extractContent(labelEl);
                    optText = optText.replace(/^[A-Z]\.\s*/, '');
                    myAnswers.push(optText);
                }
            }
          });
          
          if (myAnswers.length > 0) {
            // 去重
            const uniqueAnswers = [...new Set(myAnswers)];
            answer = uniqueAnswers.join('###'); // 暂时用 ### 分隔多选
            if (type === 'single_choice' || type === 'true_false') {
                answer = uniqueAnswers[0];
            }
          }
        }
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

export const initZhihuiZhijiaoParser = async (context = {}) => {
  console.log('正在使用解析器: 智慧职教 (icve.com.cn)');

  if (!context.previewOnly) await loadExistingQuestions(context);
  if (context.isCurrent?.() === false) return { count: 0, questions: [] };

  const questionEls = (context.doc || document).querySelectorAll('.subjectDet');
  const questions = [];
  
  questionEls.forEach(el => {
    clearQuestionUI(el);
    const q = parseQuestion(el);
    if (!q) return;
    questions.push(q);

    const title = el.querySelector('.seeTitle');
    renderQuestion(title, q, context, addQuestionToExam, {
      prefix: 'zerror-parser',
      insertPanel: panel => (title.closest('.titleBox') || title).after(panel),
    });
  });

  return {
    count: questions.length,
    questions,
    addQuestionToExam
  };
};
