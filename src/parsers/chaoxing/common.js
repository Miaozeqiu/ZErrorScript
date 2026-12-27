/**
 * 学习通解析器公共工具模块
 * 供 chapter.js / homework.js / exam_review.js / examing.js 共用
 */

// 规范化 URL（内部使用）
const normalizeUrl = (url) => {
  if (!url) return '';
  if (url.startsWith('//')) return window.location.protocol + url;
  if (url.startsWith('/')) return window.location.origin + url;
  return url;
};

// 仅使用页面向当前用户展示的题目和答案。
export function displayed(node) {
  if (!node || node.closest('[hidden], [aria-hidden="true"]')) return false
  if (node.checkVisibility) return node.checkVisibility({ visibilityProperty: true, opacityProperty: true })
  for (let parent = node; parent; parent = parent.parentElement) {
    if (parent.style.display === 'none' || parent.style.visibility === 'hidden') return false
  }
  return true
}

// 提取内容并保留图片 URL 及音频引用（支持跨文档/iframe）
export const extractContentWithImages = (element) => {
  if (!element) return '';
  const clone = element.cloneNode(true);
  const doc = element.ownerDocument || document;

  // 音频 iframe → [音频:filename]
  clone.querySelectorAll('iframe.ans-insertaudio-module, iframe[module="_insertaudio"]').forEach(iframe => {
    const filename = iframe.getAttribute('filename') || iframe.getAttribute('name') || '';
    const objectId = iframe.getAttribute('data') || '';
    const label = filename || objectId || '音频';
    iframe.parentNode.replaceChild(doc.createTextNode(`[音频:${label}]`), iframe);
  });

  // 图片 → URL 文本
  clone.querySelectorAll('img').forEach(img => {
    const src = normalizeUrl(img.getAttribute('src') || '');
    if (src) img.parentNode.replaceChild(doc.createTextNode(src), img);
  });

  return clone.innerText.trim();
};

// 数字本身可能是题干的一部分，句点后紧接数字时也不能当作题号。
export const normalizeQuestionTitle = value => value.trim()
  .replace(/[（(【]\s*(?:单选题|多选题|判断题|填空题|简答题|名词解释|论述题|计算题|阅读理解|听力题|完[形型]填空题?)(?:\s*[,，]?\s*\d+(?:\.\d+)?\s*分)?\s*[）)】]/g, '')
  .trim()
  .replace(/^\d+(?:、|[.．](?!\d))\s*(?=\S)/, '');

// 只去掉明确的选项标识，Apple、ABC、A book 等选项应保留首字母。
export const normalizeOption = value => value.trim()
  .replace(/^(?:[A-Z][.．、:：]|\[[A-Z]\]|[（(][A-Z][）)])\s*(?=\S)/, '');

export function questionType(text, fallback = 'single_choice') {
  if (/完[形型]/.test(text)) return 'cloze';
  if (text.includes('单选')) return 'single_choice';
  if (text.includes('多选')) return 'multiple_choice';
  if (text.includes('判断')) return 'true_false';
  if (text.includes('填空')) return 'fill_blank';
  if (text.includes('简答')) return 'short_answer';
  if (text.includes('论述')) return 'essay';
  if (text.includes('计算')) return 'calculation';
  if (text.includes('名词解释')) return 'definition';
  if (text.includes('听力')) return 'listening';
  if (text.includes('阅读')) return 'reading';
  return fallback;
}

// 多空用 ### 连接。保留小数、千位分隔符和纯数字答案。
export const normalizeFillBlankAnswer = (value) => {
  const raw = String(value ?? '').replace(/\u00a0/g, ' ').trim();
  const parts = raw
    .split(/\r?\n+|###/)
    .map(part => part.trim()
      .replace(/^正确答案[:：]\s*/, '')
      .replace(/^(?:[（(]\d+[）)]|\d+、|\d+[.,．，](?!\d))\s*(?=\S)/, '')
      .trim())
    .filter(Boolean);
  if (parts.length > 0) return parts.join('###');
  return raw.replace(/^正确答案[:：]\s*/, '').trim();
};

export { addQuestionToExam, hasAnswer, loadExistingQuestions, needsUpload } from './import.js';
