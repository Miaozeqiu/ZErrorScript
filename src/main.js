import { createApp } from 'vue'
import App from './App.vue'
import css from './style.css?inline'
import { localBankEnabled } from './utils/local-mode.js'
import { bankOrigin } from './utils/question-bank.js'

let app
let root
let styleTag
let bridge
let stopFrameListener
let disposed = false

// 暴露跨域请求接口供网页使用
if (!localBankEnabled && typeof unsafeWindow !== 'undefined') {
  const extractContentType = (headers) => {
    if (!headers) return ''
    const match = /content-type:\s*([^\r\n]+)/i.exec(headers)
    return match ? match[1].trim() : ''
  }

  const arrayBufferToBase64 = (buffer) => {
    let binary = ''
    const bytes = new Uint8Array(buffer)
    for (let i = 0; i < bytes.byteLength; i += 1) {
      binary += String.fromCharCode(bytes[i])
    }
    return btoa(binary)
  }

  bridge = {
    request: (options) => {
      return new Promise((resolve, reject) => {
        GM_xmlhttpRequest({
          method: options.method || 'GET',
          url: options.url,
          headers: options.headers,
          data: options.data,
          responseType: options.responseType,
          onload: (response) => {
            const contentType = extractContentType(response.responseHeaders) || options.contentType || ''
            let base64 = ''
            if (options.responseType === 'arraybuffer') {
              if (response.response instanceof ArrayBuffer) {
                base64 = arrayBufferToBase64(response.response)
              } else if (typeof response.response === 'string') {
                base64 = response.response
              }
            }
            resolve({
              status: response.status,
              statusText: response.statusText,
              headers: response.responseHeaders,
              responseText: response.responseText,
              finalUrl: response.finalUrl,
              contentType: contentType,
              base64: base64
            })
          },
          onerror: (error) => {
            reject(error)
          },
          ontimeout: () => {
            reject(new Error('Timeout'))
          }
        })
      })
    }
  }
  unsafeWindow.ZErrorScript = bridge
}

// 跨帧通信：Iframe 检测到 activeId 后通知 Top Frame
if (!localBankEnabled && window.top !== window.self) {
  const checkActiveId = () => {
    try {
      const match = window.location.href.match(/[?&]activeId=(\d+)/i);
      if (match) {
        window.top.postMessage({
          type: 'ZERROR_ACTIVE_ID',
          activeId: match[1]
        }, '*');
      }
    } catch (e) {
      // ignore
    }
  }
  
  checkActiveId();
  // 监听 URL 变化 (针对 SPA)
  window.addEventListener('popstate', checkActiveId);
  window.addEventListener('hashchange', checkActiveId);
  // 也可以简单轮询
  const timer = setInterval(checkActiveId, 2000)
  stopFrameListener = () => {
    clearInterval(timer)
    window.removeEventListener('popstate', checkActiveId)
    window.removeEventListener('hashchange', checkActiveId)
  }
}

const mountApp = () => {
  // 题库网页只使用题图请求接口，不渲染学习平台的侧栏。
  if (window.location.origin === bankOrigin) {
    return
  }

  if (disposed || window.top !== window.self || document.getElementById('zerror-window-root')) {
    return
  }

  // document-start 注入时 head 可能还不存在，和侧边栏一起挂载。
  styleTag = document.createElement('style')
  styleTag.textContent = css
  document.head.appendChild(styleTag)

  root = document.createElement('div')
  root.id = 'zerror-window-root'
  document.body.appendChild(root)
  app = createApp(App)
  app.mount(root)
}

const dispose = () => {
  if (disposed) return
  disposed = true
  document.removeEventListener('DOMContentLoaded', mountApp)
  stopFrameListener?.()
  app?.unmount()
  root?.remove()
  styleTag?.remove()
  if (bridge && unsafeWindow.ZErrorScript === bridge) {
    delete unsafeWindow.ZErrorScript
  }
}

if (import.meta.env.MODE === 'loader') {
  __zerrorOnDispose(dispose)
}
if (import.meta.hot) {
  import.meta.hot.dispose(dispose)
  import.meta.hot.accept('./style.css?inline', updated => {
    if (styleTag && updated) styleTag.textContent = updated.default
  })
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', mountApp, { once: true })
} else {
  mountApp()
}
