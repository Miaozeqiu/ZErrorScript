import assert from 'node:assert/strict'
import test, { before } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { JSDOM, VirtualConsole } from 'jsdom'
import { build } from 'vite'
import { exportQuestion } from '../src/utils/question-format.js'
import { questionListKey } from '../src/components/useSharedQuestions.js'

let code
before(async () => {
  const [bundle] = await build({
    root: fileURLToPath(new URL('../', import.meta.url)),
    mode: 'loader',
    logLevel: 'silent',
    define: { 'import.meta.env.VITE_ZERROR_LOCAL_BANK': 'false' },
    build: { write: false },
  })
  code = bundle.output.find(chunk => chunk.isEntry).code
})

test('ZE Script 沿用原命名空间，题库新站只启用题图接口，不显示学习侧栏', async t => {
  const header = code.split('// ==/UserScript==')[0]
  assert.match(header, /^\/\/ @name\s+ZE Script - 学习通，Mooc，智慧职教网课题目导出与分享$/m)
  assert.match(header, /^\/\/ @namespace\s+http:\/\/tampermonkey\.net\/$/m)
  assert.match(header, /^\/\/ @homepageURL\s+https:\/\/tiku\.zerrorai\.com\/$/m)
  assert.match(header, /^\/\/ @match\s+https:\/\/tiku\.zerrorai\.com\/\*$/m)
  assert.match(header, /^\/\/ @connect\s+tiku\.zerrorai\.com$/m)
  assert.doesNotMatch(header, /tiku\.zerror\.cc|\*\.zerror(?:ai)?\./)
  const { window } = new JSDOM('<main></main>', {
    url: 'https://tiku.zerrorai.com/course/2', runScripts: 'outside-only',
  })
  t.after(() => window.close())
  let dispose
  window.unsafeWindow = window
  window.__zerrorOnDispose = cleanup => { dispose = cleanup }
  window.eval(code)
  await delay(0)
  assert.equal(typeof window.ZErrorScript?.request, 'function')
  assert.equal(window.document.getElementById('zerror-window-root'), null)
  dispose()
  assert.equal(window.ZErrorScript, undefined)
})

const courses = [
  { ID: 2, Name: '基础几何', folder_count: 2, question_count: 3 },
  { ID: 3, Name: '古典文学', folder_count: 1, question_count: 1 },
]
const tags = [
  { id: 1, name: '学习通', domains: '["chaoxing.com"]' },
  { id: 5, name: 'Mooc', domains: ['icourse163.org'] },
  { id: 4, name: '智慧职教', domains: ['zyk.icve.com.cn'] },
]
const folders = [
  { ID: 21, Name: '平面图形', question_count: 1, TagID: 1, tag_name: '学习通' },
  { ID: 22, Name: '立体图形', question_count: 2, tag_name: '学习通' },
]
const mixedFolders = [
  ...folders,
  { ID: 23, Name: '圆锥曲线', question_count: 1, TagID: 5, tag_name: 'Mooc' },
  { ID: 24, Name: '空间向量', question_count: 1, TagID: 4, tag_name: '智慧职教' },
  { ID: 25, Name: '期末总复习', question_count: 1 },
  { ID: 26, Name: '往年练习', question_count: 1, TagID: 1, tag_name: '学习通', IsArchived: true },
]
const reading = {
  ID: 42, Type: 'reading', Content: '长方形长六厘米、宽四厘米。', Options: '[]', Answer: '',
  children: [
    { ID: 43, Type: 'single_choice', Content: '面积是多少平方厘米？', Options: '["二十四","十"]', Answer: 'A' },
    { ID: 44, Type: 'fill_blank', Content: '依次填写长和宽。', Options: '[]', Answer: '6###4' },
  ],
}

async function setup(t, status, catalog = courses, url = 'https://mooc1.chaoxing.com/space/index') {
  const { window } = new JSDOM('<main></main>', {
    url,
    runScripts: 'outside-only',
    virtualConsole: new VirtualConsole(),
  })
  const { document } = window
  const token = 'mock-campus-session'
  const existing = JSON.stringify({
    id: 'initial',
    items: [exportQuestion({ type: 'fill_blank', title: '原来的清单题目', answer: '1' })],
  })
  const storage = new Map([
    ['zaizhexue_token', token],
    ['zaizhexue_user', JSON.stringify({ nickname: '测试用户' })],
    [questionListKey, existing],
  ])
  const routes = new Map([
    ['/user/campus', { campus: { ID: 1, Name: '示例大学' }, status, enrollment_year: 2025 }],
    ['/tags', tags],
    ['/campus/1/courses', catalog],
    ['/courses/2', { id: 2, name: '基础几何', folders, folder_count: 2, question_count: 3 }],
    ['/folders/21/questions', [reading]],
  ])
  const calls = []
  const opened = []
  const blocked = []
  const listeners = new Map()
  let listenerId = 0
  let dispose
  const by = selector => document.querySelector(selector)
  const all = selector => [...document.querySelectorAll(selector)]
  async function until(predicate) {
    const deadline = Date.now() + 4000
    while (!predicate()) {
      assert.deepEqual(blocked, [])
      if (Date.now() > deadline) assert.fail('校园题库等待超时 ' + by('.ze-page')?.textContent)
      await delay(10)
    }
  }
  t.after(() => {
    dispose?.()
    window.close()
    assert.deepEqual(blocked, [])
    assert.equal(storage.get(questionListKey), existing)
  })
  Object.assign(window, {
    unsafeWindow: window,
    open: (...args) => opened.push(args),
    __zerrorOnDispose: cleanup => { dispose = cleanup },
    GM_getValue: (name, fallback) => storage.get(name) ?? fallback,
    GM_setValue: name => blocked.push(['写入', name]),
    GM_deleteValue: name => blocked.push(['删除', name]),
    GM_addValueChangeListener(name, callback) {
      listeners.set(++listenerId, { name, callback })
      return listenerId
    },
    GM_removeValueChangeListener: id => listeners.delete(id),
    GM_xmlhttpRequest: () => blocked.push('跨域请求'),
    async fetch(input, init = {}) {
      const { origin, pathname, search } = new URL(input)
      const method = init.method || 'GET'
      const authenticated = new Headers(init.headers).get('Authorization') === storage.get('zaizhexue_token')
      if (origin !== 'https://campuses.zerror.cc' || method !== 'GET' || !routes.has(pathname) ||
          (pathname !== '/tags' && !authenticated)) {
        blocked.push([method, pathname])
        return new Response(null, { status: 403 })
      }
      if (pathname !== '/tags') calls.push(pathname + search)
      return Response.json(await routes.get(pathname))
    },
  })
  window.eval(code)
  await until(() => by('.ze-preview-title')?.textContent === '原来的清单题目')
  by('.ze-nav [aria-label="校园题库"]').click()
  return {
    by, all, until, calls, routes, opened,
    switchAccount(nextToken, campus) {
      routes.set('/user/campus', campus)
      const key = 'zaizhexue_token'
      const previous = storage.get(key)
      storage.set(key, nextToken)
      for (const { name, callback } of listeners.values()) {
        if (name === key) callback(key, previous, nextToken, true)
      }
    },
    search(text) {
      const input = by('.ze-library-search input')
      input.value = text
      input.dispatchEvent(new window.Event('input', { bubbles: true }))
    },
  }
}

test('校园课程使用原图和题库封面，空值或加载失败时仍能正常浏览', async t => {
  const original = 'https://example.org/coursecover/sample.png'
  const { by, all, until } = await setup(t, 'verified', [
    { ...courses[0], Image: original },
    { ...courses[1], image: '/images/literature.webp' },
    { ID: 4, Name: '课程四', Image: '' },
    { ID: 5, Name: '课程五', Image: 'uuid.webp' },
    { ID: 6, Name: '课程六', Image: 'javascript:void(0)' },
    { ID: 7, Name: '课程七', Image: 'cover.png' },
  ])
  await until(() => all('.ze-library-course').length === 6)
  const images = all('.ze-library-course img')
  assert.deepEqual(images.map(img => img.src), [
    original, 'https://backend.zerrorai.com/campus-api/images/literature.webp',
    'https://backend.zerrorai.com/campus-api/images/cover.png',
  ])
  assert.ok(images.every(img => img.getAttribute('referrerpolicy') === 'no-referrer'))
  images[1].dispatchEvent(new images[1].ownerDocument.defaultView.Event('error'))
  await until(() => all('.ze-library-course img').length === 2)
  assert.match(all('.ze-library-course')[1].textContent, /古典文学/)
  images[0].click()
  await until(() => by('.ze-library-paper'))
  assert.equal(by('.ze-library-head img')?.src, original)
  assert.equal(by('.ze-library-paper img'), null)
})

test('校园题库按需读取课程、试卷和材料题，搜索和返回保持共享清单不变', async t => {
  const { by, all, until, calls, search } = await setup(t, 'verified')
  const courseRows = () => all('.ze-library-course')
  const paperRows = () => all('.ze-library-paper')
  await until(() => courseRows().length === 2)
  assert.match(by('.ze-page').textContent, /示例大学/)
  assert.ok(courseRows().some(item => item.textContent.includes('古典文学')))
  search('几何')
  await until(() => courseRows().length === 1)
  assert.match(courseRows()[0].textContent, /基础几何/)
  assert.deepEqual(calls, ['/user/campus', '/campus/1/courses'])

  courseRows()[0].click()
  await until(() => paperRows().length === 2)
  assert.ok(paperRows().some(item => item.textContent.includes('立体图形')))
  search('平面')
  await until(() => paperRows().length === 1)
  assert.match(paperRows()[0].textContent, /平面图形/)
  assert.deepEqual(calls, ['/user/campus', '/campus/1/courses', '/courses/2?tag_id=1'])

  paperRows()[0].click()
  await until(() => by('.ze-library .ze-preview-item'))
  assert.equal(all('.ze-library .ze-preview-item').length, 1)
  assert.equal(by('.ze-library .ze-question-more, .ze-library .ze-question-sort'), null)
  assert.deepEqual(all('.ze-library .ze-preview-title').map(el => el.textContent),
    [reading.Content, ...reading.children.map(child => child.Content)])
  const detail = by('.ze-library .ze-preview-item').textContent.replace(/\s/g, '')
  assert.match(detail, /二十四.*十.*答案A/)
  assert.match(detail, /第1空6.*第2空4/)
  assert.doesNotMatch(detail, /###/)
  search('依次填写')
  await until(() => by('.ze-library-search input').value === '依次填写')
  assert.equal(all('.ze-library .ze-preview-title').length, 3)
  search('没有这道题')
  await until(() => by('.ze-library .ze-hint')?.textContent.includes('没有找到相关题目'))
  assert.deepEqual(calls, ['/user/campus', '/campus/1/courses', '/courses/2?tag_id=1', '/folders/21/questions'])
  assert.equal(by('.ze-upload-open, .ze-export, .ze-export-merge'), null)

  by('.ze-library-back').click()
  await until(() => paperRows().length)
  assert.equal(by('.ze-library .ze-preview-item'), null)
  by('.ze-library-back').click()
  await until(() => courseRows().length)
  by('.ze-nav [aria-label="题目清单"]').click()
  await until(() => by('.ze-preview-title')?.textContent === '原来的清单题目')
  assert.equal(all('.ze-preview-item').length, 1)
  assert.match(by('.ze-export').textContent, /1\s*题/)
})

for (const [url, query, expected] of [
  ['https://mooc1.chaoxing.com/', '?tag_id=1', ['平面图形', '立体图形']],
  ['https://www.icourse163.org/', '?tag_id=5', ['圆锥曲线']],
  ['https://zyk.icve.com.cn/', '?tag_id=4', ['空间向量']],
  ['http://127.0.0.1:5198/preview/', '', ['平面图形', '立体图形', '圆锥曲线', '空间向量', '期末总复习', '未分类题目']],
]) {
  test(new URL(url).hostname + ' 按当前平台筛选试卷，隐藏归档卷', async t => {
    const { by, all, until, routes, calls, search } = await setup(t, 'verified', courses, url)
    routes.set('/courses/2', { folders: mixedFolders, question_count: 8 })
    await until(() => by('.ze-library-course'))
    by('.ze-library-course').click()
    await until(() => by('.ze-library-paper'))
    const names = () => all('.ze-library-paper strong').map(item => item.textContent)
    assert.deepEqual(names(), expected)
    assert.ok(by('.ze-library-search input[aria-label="搜索试卷"]'))
    const hidden = mixedFolders.find(folder => !folder.IsArchived && !expected.includes(folder.Name))
    search(hidden?.Name || '往年练习')
    await until(() => !by('.ze-library-paper'))
    search(expected[0])
    await until(() => by('.ze-library-paper'))
    assert.deepEqual(names(), [expected[0]])
    assert.deepEqual(calls, ['/user/campus', '/campus/1/courses', '/courses/2' + query])
  })
}

test('没有匹配的作业时明确提示平台名称，仍能返回课程列表', async t => {
  const { by, all, until, routes } = await setup(t, 'verified')
  routes.set('/courses/3', { folders: [
    { ID: 31, Name: '诗经选读', question_count: 1, TagID: 5, tag_name: 'Mooc' },
  ], question_count: 1 })
  await until(() => all('.ze-library-course').length === 2)
  all('.ze-library-course')[1].click()
  await until(() => by('.ze-library-paper') || by('.ze-library .ze-hint')?.textContent.includes('暂无'))
  assert.match(by('.ze-library').textContent, /暂无学习通作业/)
  assert.equal(by('.ze-library-paper'), null)
  by('.ze-library-back[aria-label="返回课程列表"]').click()
  await until(() => all('.ze-library-course').length === 2)
})

test('平台过滤后按更新时间区分同名试卷，搜索和详情保留平台内序号', async t => {
  const { by, all, until, routes, search } = await setup(t, 'verified')
  const same = { Name: '期末测验', question_count: 1, UpdatedAt: '2026-10-18T10:00:00+08:00', TagID: 1, tag_name: '学习通' }
  routes.set('/courses/2', { folders: [
    { ...same, ID: 22, UpdatedAt: '2026-09-02T10:00:00+08:00' },
    { ...same, ID: 21 }, { ...same, ID: 23 },
    { ...same, ID: 24, TagID: 5, tag_name: 'Mooc' },
    { ...same, ID: 25, Name: '期中测验' },
  ] })
  await until(() => by('.ze-library-course'))
  by('.ze-library-course').click()
  await until(() => by('.ze-library-paper'))
  assert.equal(all('.ze-library-paper').length, 4)
  search('期末')
  await until(() => all('.ze-library-paper').length === 3)
  const papers = all('.ze-library-paper')
  assert.match(papers[0].textContent, /同名卷 1\/3 · 2026-10-18 更新/)
  assert.match(papers[1].textContent, /同名卷 2\/3 · 2026-10-18 更新/)
  assert.match(papers[2].textContent, /同名卷 3\/3 · 2026-09-02 更新/)
  papers[0].click()
  await until(() => by('.ze-library .ze-preview-item'))
  assert.match(by('.ze-library-heading').textContent, /同名卷 1\/3/)
})

test('校园尚未认证时保留认证入口，不读取课程、试卷和题目', async t => {
  const { by, until, calls, opened } = await setup(t, 'unverified')
  await until(() => by('.ze-page')?.textContent.includes('去认证'))
  assert.equal(by('.ze-library-course, .ze-library-paper, .ze-preview-item'), null)
  by('.ze-page .ze-action').click()
  assert.deepEqual(opened, [['https://tiku.zerrorai.com/dashboard?section=studentCertification', '_blank', 'noopener']])
  assert.deepEqual(calls, ['/user/campus'])
})

test('未绑定校园时从侧栏直达新版校园题库', async t => {
  const { by, until, opened, switchAccount } = await setup(t, 'unverified')
  await until(() => by('.ze-page')?.textContent.includes('去认证'))
  switchAccount('unbound', { campus: null })
  await until(() => by('.ze-page')?.textContent.includes('去绑定'))
  by('.ze-page .ze-action').click()
  assert.deepEqual(opened, [['https://tiku.zerrorai.com/campus', '_blank', 'noopener']])
})

test('跨标签切换账号立即隐藏旧题库，迟到的试卷与校园响应不会覆盖新账号', async t => {
  const { by, until, calls, routes, switchAccount } = await setup(t, 'verified')
  await until(() => by('.ze-library-course'))
  by('.ze-library-course').click()
  await until(() => by('.ze-library-paper'))
  let sendOldQuestions, sendPendingCampus
  routes.set('/folders/21/questions', new Promise(resolve => { sendOldQuestions = resolve }))
  by('.ze-library-paper').click()
  await until(() => calls.includes('/folders/21/questions'))
  assert.match(by('.ze-library').textContent, /平面图形/)

  switchAccount('pending-session', new Promise(resolve => { sendPendingCampus = resolve }))
  await delay(0)
  assert.equal(by('.ze-library'), null)
  assert.doesNotMatch(by('.ze-page').textContent, /示例大学|基础几何|平面图形/)
  assert.equal(calls.at(-1), '/user/campus')

  switchAccount('unverified-session', { campus: { ID: 3, Name: '新校园' }, status: 'unverified' })
  await until(() => by('.ze-page')?.textContent.includes('去认证'))
  // 即使请求已取消，也让模拟响应送达，验证页面忽略过期数据。
  sendOldQuestions([reading])
  sendPendingCampus({ campus: { ID: 1, Name: '示例大学' }, status: 'verified' })
  await delay(0)
  assert.equal(by('.ze-library, .ze-preview-item'), null)
  assert.match(by('.ze-page').textContent, /新校园.*去认证/)
  assert.deepEqual(calls, [
    '/user/campus', '/campus/1/courses', '/courses/2?tag_id=1', '/folders/21/questions',
    '/user/campus', '/user/campus',
  ])

  by('.ze-nav [aria-label="题目清单"]').click()
  await until(() => by('.ze-preview-title')?.textContent === '原来的清单题目')
  assert.match(by('.ze-export').textContent, /1\s*题/)
})

test('浏览校园试卷可直接查看题干、选项和小题答案中的平台图片，保留签名参数，不改动清单', async t => {
  const { by, all, until, routes } = await setup(t, 'verified')
  const material = 'https://p.ananas.chaoxing.com/star3/origin/q?key=x%2By&size=2'
  const option = 'https://mooc1.chaoxing.com/work/fig.jpg?v=3'
  const answer = 'https://mooc1.chaoxing.com/ananas/latex/p/1?formula=2%2B3'
  routes.set('/folders/21/questions', [{
    ...reading, Content: '看图 ' + material,
    children: [
      { ...reading.children[0], Options: JSON.stringify([option, '参考 https://example.invalid/p.png']) },
      { ...reading.children[1], Answer: answer + '###4' },
    ],
  }])
  await until(() => by('.ze-library-course'))
  by('.ze-library-course').click()
  await until(() => by('.ze-library-paper'))
  by('.ze-library-paper').click()
  await until(() => by('.ze-library .ze-preview-item'))
  const content = by('.ze-library .ze-preview-item')
  const images = all('.ze-library .ze-image-preview img')
  assert.deepEqual(images.map(img => img.src), [material, option, answer])
  assert.ok(content.textContent.includes('https://example.invalid/p.png'))
  assert.ok(!content.textContent.includes('chaoxing.com'))
  assert.equal(by('.ze-image-loading'), null)
})
