import assert from 'node:assert/strict'
import test, { before } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { JSDOM, VirtualConsole } from 'jsdom'
import { build } from 'vite'
import { questionListKey } from '../src/components/useSharedQuestions.js'
import { exportQuestion } from '../src/utils/question-format.js'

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

async function setup(t) {
  const { window } = new JSDOM('<main></main>', {
    url: 'https://mooc1.chaoxing.com/space/index',
    runScripts: 'outside-only',
    virtualConsole: new VirtualConsole(),
  })
  const { document } = window
  const by = selector => document.querySelector(selector)
  const field = label => [...document.querySelectorAll('.ze-upload-dialog .ze-field-label')]
    .find(el => el.textContent === label)?.control
  const token = 'test-campus-session'
  const existing = JSON.stringify({
    id: 'before-create',
    items: [exportQuestion({ type: 'fill_blank', title: '三角形内角和是多少度？', answer: '180' })],
  })
  const storage = new Map([['zaizhexue_token', token], [questionListKey, existing]])
  const routes = new Map([
    ['/user/campus', { campus: { ID: 1, Name: '示例大学' }, status: 'verified' }],
    ['/tags', [
      { id: 5, name: 'Mooc', domains: ['icourse163.org'] },
      { id: 17, name: '学习通', domains: '["chaoxing.com"]' },
    ]],
    ['/campus/1/courses', [{ ID: 2, Name: '基础几何' }]],
    ['/courses/2', { folders: [{ ID: 21, Name: '其他平台试卷', TagID: 5, tag_name: 'Mooc' }] }],
  ])
  const blocked = []
  const creates = []
  const reads = []
  let dispose
  async function until(predicate) {
    const deadline = Date.now() + 4000
    while (!predicate()) {
      assert.deepEqual(blocked, [])
      if (Date.now() > deadline) assert.fail('等待上传弹窗超时 ' + by('.ze-upload-dialog')?.textContent)
      await delay(10)
    }
  }
  t.after(() => {
    dispose?.()
    window.close()
    assert.deepEqual(blocked, [])
    assert.equal(storage.get(questionListKey), existing)
  })
  // 让真实的课程选择菜单在没有布局引擎的 jsdom 中保持展开。
  const rect = window.HTMLElement.prototype.getBoundingClientRect
  window.HTMLElement.prototype.getBoundingClientRect = function () {
    if (this.matches('.ze-upload-body')) return new window.DOMRect(0, 0, 320, 600)
    if (this.matches('.ze-picker')) return new window.DOMRect(12, 60, 260, 40)
    return rect.call(this)
  }
  Object.assign(window, {
    unsafeWindow: window,
    ResizeObserver: class { observe() {} disconnect() {} },
    __zerrorOnDispose: callback => { dispose = callback },
    GM_getValue: (key, fallback) => storage.get(key) ?? fallback,
    GM_setValue: (key, value) => storage.set(key, value),
    GM_deleteValue: key => storage.delete(key),
    GM_addValueChangeListener: () => 0,
    GM_removeValueChangeListener() {},
    GM_xmlhttpRequest: () => blocked.push('跨域请求'),
    async fetch(input, init = {}) {
      const { origin, pathname } = new URL(input)
      const method = init.method || 'GET'
      const headers = new Headers(init.headers)
      if (origin === 'https://campuses.zerror.cc' &&
          (pathname === '/tags' || headers.get('Authorization') === token)) {
        if (method === 'GET' && routes.has(pathname)) {
          reads.push(pathname)
          return Response.json(routes.get(pathname))
        }
        if (method === 'POST' && pathname === '/courses/2/folders') {
          return new Promise(reply => creates.push({ headers, body: init.body, reply }))
        }
      }
      blocked.push([method, pathname])
      return new Response(null, { status: 403 })
    },
  })
  window.eval(code)
  await until(() => by('.ze-upload-open')?.disabled === false)
  by('.ze-upload-open').click()
  await until(() => field('课程')?.disabled === false)
  field('课程').click()
  const option = '[role="listbox"][aria-label="课程"] [role="option"]'
  await until(() => by(option))
  by(option).click()
  await until(() => reads.includes('/courses/2') && by('.ze-create-paper')?.disabled === false)
  assert.match(by('.ze-create-paper').textContent, /新建试卷/)
  assert.equal(field('试卷').value, '')
  assert.equal(field('试卷').disabled, true)
  by('.ze-create-paper').click()
  await until(() => by('.ze-paper-name'))
  assert.match(by('.ze-paper-confirm').textContent, /创建并选中/)
  function enterName(text) {
    const input = by('.ze-paper-name')
    input.value = text
    input.dispatchEvent(new window.Event('input', { bubbles: true }))
  }
  return { by, field, until, enterName, creates, reads, routes }
}

test('上传时新建试卷，空白名称不能提交，取消保留课程且不写入', async t => {
  const { by, field, until, enterName, creates } = await setup(t)
  enterName('   ')
  await delay(0)
  assert.equal(by('.ze-paper-confirm').disabled, true)
  by('.ze-paper-confirm').click()
  const input = by('.ze-paper-name')
  input.dispatchEvent(new input.ownerDocument.defaultView.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
  await delay(0)
  assert.equal(creates.length, 0)
  enterName('不需要的试卷')
  await until(() => !by('.ze-paper-confirm').disabled)
  by('.ze-paper-cancel').click()
  await until(() => !by('.ze-paper-name') && field('试卷'))
  assert.equal(field('课程').value, '基础几何')
  assert.equal(field('试卷').value, '')
  const opened = []
  const manage = by('[aria-label="添加或管理课程"]')
  manage.ownerDocument.defaultView.open = (...args) => opened.push(args)
  manage.click()
  assert.deepEqual(opened, [['https://tiku.zerrorai.com/campus', '_blank', 'noopener']])
  assert.equal(creates.length, 0)
})

test('创建试卷自动带上当前平台，防止重复提交，失败可重试，成功选中新卷并只查重', async t => {
  const { by, field, until, enterName, creates, reads, routes } = await setup(t)
  const name = '几何自测卷'
  enterName('  ' + name + '  ')
  async function submitOnce(attempt) {
    await until(() => by('.ze-paper-confirm')?.disabled === false)
    const confirm = by('.ze-paper-confirm')
    confirm.click()
    confirm.click()
    await until(() => creates.length >= attempt)
    await delay(0)
    assert.equal(creates.length, attempt)
    const { headers, body, reply } = creates[attempt - 1]
    assert.match(headers.get('Content-Type'), /application\/json/)
    assert.deepEqual(JSON.parse(body), { name, tag_id: 17 })
    return reply
  }
  const fail = await submitOnce(1)
  fail(Response.json({ error: '创建失败' }, { status: 500 }))
  await until(() => by('.ze-upload-dialog [role="alert"]'))
  assert.match(by('.ze-upload-dialog [role="alert"]').textContent, /重试/)
  assert.equal(by('.ze-paper-name').value.trim(), name)

  const succeed = await submitOnce(2)
  const paper = { ID: 73, Name: name, TagID: 17, CourseID: 2 }
  routes.get('/courses/2').folders.push(paper)
  routes.set('/folders/73/questions', [])
  succeed(Response.json(paper, { status: 201 }))
  await until(() => by('.ze-upload-dialog .ze-amber')?.disabled === false)
  assert.equal(by('.ze-paper-name'), null)
  assert.equal(field('课程').value, '基础几何')
  assert.equal(field('试卷').value, name)
  assert.deepEqual(reads.filter(path => path.endsWith('/questions')), ['/folders/73/questions'])
  assert.match(by('.ze-upload-summary').textContent, /新增\s*1\s*题/)
  assert.match(by('.ze-upload-dialog .ze-amber').textContent, /确认上传\s*1\s*题/)
  assert.equal(creates.length, 2)
})
