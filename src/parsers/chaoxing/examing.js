/**
 * 学习通考试中页面解析器
 * 针对 https://mooc1.chaoxing.com/exam-ans/mooc2/exam/preview 页面
 * 将用户作答内容视为答案
 */

import { normalizeQuestionTitle, normalizeOption, normalizeFillBlankAnswer, questionType, loadExistingQuestions, addQuestionToExam } from './common.js';
import { clearQuestionUI, renderQuestion } from '../ui.js';

// 规范化 URL
const normalizeUrl = (url) => {
  if (!url) return '';
  if (url.startsWith('//')) return window.location.protocol + url;
  if (url.startsWith('/')) return window.location.origin + url;
  return url;
};

// 提取内容并保留图片 URL 及音频引用
const extractContentWithImages = (element) => {
  if (!element) return '';
  const clone = element.cloneNode(true);
  const doc = element.ownerDocument || document;

  // 音频 iframe → [音频:filename]
  clone.querySelectorAll('iframe.ans-insertaudio-module, iframe[module="_insertaudio"]').forEach(iframe => {
    const label = iframe.getAttribute('filename') || iframe.getAttribute('name') || iframe.getAttribute('data') || '音频';
    iframe.parentNode.replaceChild(doc.createTextNode(`[音频:${label}]`), iframe);
  });

  // 图片 → URL 文本
  clone.querySelectorAll('img').forEach(img => {
    const src = normalizeUrl(img.getAttribute('src') || '');
    if (src) img.parentNode.replaceChild(doc.createTextNode(src), img);
  });

  return clone.innerText.trim();
};

// 解析子题目（考试页 阅读理解/听力题/完形填空）
// 结构 B: .reading_answer  (.reader_answer_tit + .stem_answer .hoverDiv)
// 结构 C: .filling_answer  (.filling_num + .stem_answer .hoverDiv)
const parseSubQuestion = (subEl) => {
  try {
    let type = 'single_choice';
    let title = '未知子题';
    const options = [];

    const readerTit  = subEl.querySelector('.reader_answer_tit');
    const fillingNum = subEl.querySelector('.filling_num');

    if (readerTit) {
      const readType = readerTit.querySelector('.read_type');
      const typeText = readType?.innerText || readType?.textContent || '';
      type = questionType(typeText);

      const titClone = readerTit.cloneNode(true);
      titClone.querySelector('.read_type')?.remove();
      title = extractContentWithImages(titClone).replace(/^[（(]\d+[）)]\s*/, '').trim();

      subEl.querySelectorAll('.stem_answer .hoverDiv .answer_p').forEach(el => {
        options.push(normalizeOption(extractContentWithImages(el)));
      });

    } else if (fillingNum) {
      type = 'single_choice';
      title = (fillingNum.innerText || fillingNum.textContent || '').trim();

      subEl.querySelectorAll('.stem_answer .hoverDiv .answer_p').forEach(el => {
        options.push(normalizeOption(extractContentWithImages(el)));
      });
    }

    // 答案：取已选中项（saveSingleSelect / saveMultiSelect 会给 span 加 check_answer 类）
    let answer = '未找到答案';
    const checkedSpans = subEl.querySelectorAll('.stem_answer .check_answer[data]');
    if (checkedSpans.length > 0) {
      answer = Array.from(checkedSpans).map(s => s.getAttribute('data')).join('');
    } else {
      // 回退：尝试 hidden input（answer${parentId}${childUUID}）
      const hiddenInput = subEl.querySelector('input[type="hidden"][id^="answer"]');
      if (hiddenInput?.value) answer = hiddenInput.value;
    }

    return { title, type, options, answer };
  } catch (e) {
    console.error('解析子题失败:', e);
    return null;
  }
};

// 解析单个题目
const parseQuestion = (questionEl) => {
  try {
    const id = questionEl.getAttribute('data') || questionEl.id;

    // ── 题干 ──────────────────────────────────────────────────
    let title = '未知题目';
    const titleEl = questionEl.querySelector('.mark_name .qtContent');
    if (titleEl) {
      title = extractContentWithImages(titleEl);
    } else {
      const markName = questionEl.querySelector('.mark_name');
      if (markName) {
        const clone = markName.cloneNode(true);
        clearQuestionUI(clone);
        clone.querySelector('.colorShallow')?.remove();
        title = extractContentWithImages(clone);
      }
    }
    title = normalizeQuestionTitle(title);

    // ── 题型 ──────────────────────────────────────────────────
    // 优先用 hidden input typeName（更可靠），回退到 .colorShallow 文本
    const typeInput = questionEl.querySelector('input[name^="typeName"]');
    const typeText  = typeInput?.value || questionEl.querySelector('.mark_name .colorShallow')?.innerText || '';
    const type = questionType(typeText);

    // ── 子题检测（阅读理解/听力题/完形填空）─────────────────
    const subQuestionEls = questionEl.querySelectorAll('.reading_answer, .filling_answer');
    if (subQuestionEls.length > 0) {
      const children = [];
      subQuestionEls.forEach(subEl => {
        const subData = parseSubQuestion(subEl);
        if (subData) children.push(subData);
      });
      return { id, title, type, options: [], answer: '', children };
    }

    // ── 选项（兼容 .answerBg 与 .hoverDiv 两种结构）──────────
    const options = [];
    const optionEls = questionEl.querySelectorAll('.stem_answer .answerBg, .stem_answer .hoverDiv');
    optionEls.forEach(el => {
      const p = el.querySelector('.answer_p');
      options.push(normalizeOption(extractContentWithImages(p || el)));
    });

    // 答案 - 考试中页面，将已选/已填内容作为答案
    let answer = '未找到答案';

    if (type === 'single_choice' || type === 'multiple_choice' || type === 'true_false') {
        // 查找选中的选项
        // 单选/判断/多选: .check_answer
        const checkedEls = questionEl.querySelectorAll('.check_answer');
        if (checkedEls.length > 0) {
            const checkedValues = Array.from(checkedEls).map(el => {
                const dataVal = el.getAttribute('data'); // A, B, C...
                return dataVal || el.innerText.trim();
            });
            answer = checkedValues.join(''); // 单选/判断通常一个，多选拼接
        } else {
            // 尝试查找 hidden input answer+id
            const answerInput = questionEl.querySelector(`input[name="answer${id}"]`);
            if (answerInput && answerInput.value) {
                answer = answerInput.value;
            }
        }
    } else if (type === 'fill_blank') {
        // 填空题
        // 通常在 iframe 中，或者 .textDIV 中
        // 尝试查找 .tiankong 后的 .divText 中的内容
        const blanks = questionEl.querySelectorAll('.Answer.sub_que_div');
        const blankAnswers = [];
        
        blanks.forEach(blank => {
             const textDiv = blank.querySelector('.textDIV');
             if (textDiv) {
                 // 1. 尝试从 iframe 获取内容
                 const iframe = textDiv.querySelector('iframe');
                 if (iframe) {
                     try {
                         const doc = iframe.contentDocument || iframe.contentWindow.document;
                         if (doc && doc.body) {
                             // 提取纯文本，移除 HTML 标签
                             const text = doc.body.innerText.trim();
                             if (text) {
                                blankAnswers.push(text);
                                return;
                             }
                         }
                     } catch (e) {
                         console.warn('无法直接访问 iframe 内容，尝试其他方式');
                     }
                 }
                 
                 // 2. 尝试从 hidden input 获取 (如 answerEditor...)
                 const editorId = blank.getAttribute('dataid');
                 if (editorId) {
                     // 尝试查找相关的 input/textarea
                     // 常见的有 name="answerEditor9058629651"
                     const input = document.querySelector(`[name="answerEditor${editorId}"]`) || 
                                   document.querySelector(`[name="answer${editorId}"]`);
                     if (input && input.value) {
                         // input.value 可能是 HTML，需要提取纯文本
                         const tempDiv = document.createElement('div');
                         tempDiv.innerHTML = input.value;
                         blankAnswers.push(tempDiv.innerText.trim());
                         return;
                     }
                 }

                 // 3. 尝试直接从 .textDIV 获取 (如果不是 iframe)
                 const content = extractContentWithImages(textDiv);
                 if (content) {
                     blankAnswers.push(content);
                 } else {
                     // 如果都失败了
                     blankAnswers.push('[未填写]');
                 }
             }
        });
        if (blankAnswers.length > 0) {
            answer = blankAnswers.join('###');
        }
    } else if (type === 'short_answer') {
        // 简答题 & 论述题
        // 同填空题，通常是 UEditor
        
        // 1. 尝试从 .textDIV 中的 iframe 获取 (优先直接读取编辑器内容)
        let foundContent = false;
        const textDiv = questionEl.querySelector('.textDIV');
        if (textDiv) {
            const iframe = textDiv.querySelector('iframe');
            if (iframe) {
                try {
                    const doc = iframe.contentDocument || iframe.contentWindow.document;
                    if (doc && doc.body) {
                        const text = doc.body.innerText.trim();
                        if (text) {
                            answer = text;
                            foundContent = true;
                        }
                    }
                } catch (e) {
                    console.warn('无法直接访问简答/论述题 iframe 内容');
                }
            }
        }

        // 2. 如果没获取到，尝试查找 textarea 或 hidden input
        if (!foundContent) {
            const inputEl = questionEl.querySelector(`textarea[name="answer${id}"]`) || 
                            questionEl.querySelector(`textarea[name="answerEditor${id}"]`) ||
                            questionEl.querySelector(`input[name="answer${id}"]`) ||
                            questionEl.querySelector(`input[name="answerEditor${id}"]`);
            
            if (inputEl && inputEl.value) {
                let rawValue = inputEl.value;
                 // 可能包含 JSON 格式的 answer: [{answer: "..."}]
                 try {
                     const parsed = JSON.parse(rawValue);
                     if (Array.isArray(parsed) && parsed[0] && parsed[0].answer) {
                         rawValue = parsed[0].answer;
                     }
                 } catch {
                     // ignore JSON parse error
                 }
                 
                 // 清理 HTML
                 const tempDiv = document.createElement('div');
                 tempDiv.innerHTML = rawValue;
                 answer = tempDiv.innerText.trim();
                 foundContent = true;
            }
        }

        // 3. 最后尝试直接从 .textDIV 获取文本
        if (!foundContent && textDiv) {
             const content = extractContentWithImages(textDiv);
             if (content) answer = content;
        }
    }

    if (answer === '未找到答案') {
        // 再次尝试通用 hidden input
        const hiddenInput = questionEl.querySelector(`input[name="answer${id}"]`);
        if (hiddenInput) {
            answer = hiddenInput.value;
        }
    }

    // 对于填空题，如果获取到的是编辑器内容标记，尝试规范化
    if (type === 'fill_blank' && answer !== '未找到答案') {
        answer = normalizeFillBlankAnswer(answer)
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

// 主功能函数
export const initXXTExamingParser = async (context = {}) => {
  console.log('正在初始化学习通考试中解析器...');

  await loadExistingQuestions(context);
  if (context.isCurrent?.() === false) return { count: 0, questions: [] };

  // 获取题目列表
  // 考试中页面结构: .questionLi
  const questions = (context.doc || document).querySelectorAll('.questionLi');
  console.log(`检测到 ${questions.length} 道题目`);

  let count = 0;
  const parsedQuestions = [];

  questions.forEach(questionEl => {
    clearQuestionUI(questionEl);
    const data = parseQuestion(questionEl);
    if (!data) return;

    parsedQuestions.push(data);
    count++;

    renderQuestion(questionEl.querySelector('.mark_name'), data, context, addQuestionToExam, {
      // 展开和添加时读取最新作答。
      readCurrent: () => parseQuestion(questionEl),
    });
  });

  return { count, questions: parsedQuestions, addQuestionToExam };
};
