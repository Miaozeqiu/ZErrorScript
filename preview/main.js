import { createLocalCatalog } from '../dev/local-bank.js'

// 每次打开预览都使用独立的内存数据，先注册模拟接口再加载脚本入口。
const previewQr = new URLSearchParams(location.search).get('login') === 'qr'
const storage = new Map(previewQr ? [] : [
  ['zaizhexue_token', 'preview-only'],
  ['zaizhexue_user', JSON.stringify({ nickname: '预览用户' })],
])
window.GM_getValue = (key, fallback) => storage.get(key) ?? fallback
window.GM_setValue = (key, value) => storage.set(key, value)
window.GM_deleteValue = key => storage.delete(key)
window.GM_addValueChangeListener = () => 0
window.GM_removeValueChangeListener = () => {}
window.GM_xmlhttpRequest = options => options.onerror?.(new Error('本地预览已停用外部请求'))
window.unsafeWindow = window
window.open = () => null

if (new URLSearchParams(location.search).has('formulas')) {
  document.querySelector('main p').textContent = '点击公式或第 4 题的坐标图可放大。点「加入 6 题」可在侧栏预览。'
  document.getElementById('sample-questions').replaceChildren(document.getElementById('formula-questions').content)
} else if (new URLSearchParams(location.search).has('images')) {
  document.querySelector('main p').textContent = '点「加入 3 题」，点击题图放大，导出后检查题干、选项和答案里的图片。'
  document.getElementById('sample-questions').replaceChildren(document.getElementById('image-questions').content)
} else if (new URLSearchParams(location.search).get('bank') === 'local') {
  document.querySelector('main p').textContent = '先点「加入 4 题」，再换到第二组。两组有 1 道重复题，追加 2 道新题后清单里共 6 题。'
  const switcher = document.getElementById('switch-sample')
  const sheet = document.getElementById('sample-questions')
  const first = sheet.cloneNode(true)
  const second = document.getElementById('more-questions').content
  let showingSecond = false
  switcher.hidden = false
  switcher.onclick = () => {
    showingSecond = !showingSecond
    sheet.replaceChildren(...(showingSecond ? second : first).cloneNode(true).childNodes)
    switcher.textContent = showingSecond ? '换回第一组题' : '换到第二组题'
  }
} else if (previewQr) {
  document.querySelector('main p').textContent = '仅预览公众号二维码，无需登录或发送验证码。'
}

// 覆盖答案相同、答案有变、新题和未作答四种情况。
const sample = [
  { ID: 1, Type: 'single_choice', Content: '正方形有几条边？', Options: ['三条', '四条'], Answer: '四条' },
  { ID: 2, Type: 'fill_blank', Content: '一小时有多少分钟？', Answer: '30' },
]
const exampleCourse = { ID: 2, Name: '基础数学', folders: [{ ID: 3, Name: '随堂练习' }] }
const catalog = createLocalCatalog([exampleCourse], new Map([[3, sample]]))
const records = new Map([
  ['/user/campus', { status: 'verified', campus: { ID: 1, Name: '示例校园' } }],
  ['/campus/1/courses', [exampleCourse]],
  ['/courses/2', exampleCourse],
  ['/tags', []],
])

const localFetch = window.fetch.bind(window)
window.fetch = async (input, init) => {
  const request = new Request(input, init)
  const { origin, pathname } = new URL(request.url)
  // 保留 Vite 热更新的同源重连探测。
  if (origin === location.origin && request.method === 'GET' && request.headers.get('Accept') === 'text/x-vite-ping') {
    return localFetch(request)
  }
  if (previewQr && origin === 'https://app.zaizhexue.top' && request.method === 'POST') {
    if (pathname === '/trigger_login') return Response.json({ verification_code: '仅供预览' })
    if (pathname === '/polling') return Response.json({ logged_in: false })
  }
  if (origin === 'https://campuses.zerror.cc' && !request.signal.aborted) {
    if (request.method === 'GET' && records.has(pathname)) {
      return Response.json(records.get(pathname))
    }
    const data = ['POST', 'PUT'].includes(request.method) ? await request.clone().json().catch(() => null) : null
    if (request.method === 'POST' && pathname === '/courses/2/folders') {
      if (typeof data?.name !== 'string' || !data.name.trim()) {
        return Response.json({ error: '请输入试卷名称' }, { status: 400 })
      }
      const folder = catalog.createFolder(2, data.name, data.tag_id)
      return Response.json(folder, { status: 201 })
    }
    const folderId = request.method === 'GET'
      ? pathname.match(/^\/folders\/(\d+)\/questions$/)?.[1]
      : data?.parent_id ? catalog.parentFolder(data.parent_id) : data?.question_bank_id
    const bank = catalog.getBank(2, folderId)
    if (bank) return bank(request)
  }
  return Response.json({ error: '本地预览不支持此操作' }, { status: 403 })
}

import('../src/main.js')
