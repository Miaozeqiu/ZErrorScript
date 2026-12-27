// 主页面和子框架必须使用同一个开关，避免本机试卷仍暴露线上请求入口。
const previewBank = import.meta.env.DEV && window.location.hostname === '127.0.0.1' &&
  new URLSearchParams(window.location.search).get('bank') === 'local'
export const localBankEnabled = previewBank || import.meta.env.MODE === 'loader' &&
  import.meta.env.VITE_ZERROR_LOCAL_BANK === true && /(^|\.)chaoxing\.com$/.test(window.location.hostname)
