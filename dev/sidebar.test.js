import assert from 'node:assert/strict'
import test, { before } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { JSDOM, VirtualConsole } from 'jsdom'
import { build } from 'vite'

const listKey = 'zerror_question_list_v1'

const homework = `
  <main>
    <section class="questionLi">
      <div class="mark_name"><span class="colorShallow">单选题</span>2的平方是多少？</div>
      <ul class="mark_letter"><li>A. 2</li><li>B. 3</li><li>C. 4</li></ul>
      <div class="mark_answer"><span class="rightAnswerContent">C</span></div>
    </section>
    <section class="questionLi">
      <div class="mark_name"><span class="colorShallow">多选题</span>以下哪些数是偶数？</div>
      <ul class="mark_letter"><li>A. 2</li><li>B. 3</li><li>C. 4</li></ul>
      <div class="mark_answer"><span class="rightAnswerContent">AC</span></div>
    </section>
    <section class="questionLi">
      <div class="mark_name"><span class="colorShallow">填空题</span>圆周率保留两位小数</div>
      <div class="mark_fill"><span class="rightAnswerContent">3.14</span></div>
    </section>
    <section class="questionLi">
      <div class="mark_name"><span class="colorShallow">判断题</span>正方形有四条边。</div>
      <div class="mark_answer"><span class="rightAnswerContent">对</span></div>
    </section>
  </main>`

let code
before(async () => {
  const [bundle] = await build({
    root: fileURLToPath(new URL('../', import.meta.url)),
    mode: 'loader',
    logLevel: 'silent',
    define: { 'import.meta.env.VITE_ZERROR_LOCAL_BANK': 'true' },
    build: { write: false },
  })
  code = bundle.output.find(chunk => chunk.isEntry).code
})

test('dev:local 学习通子框架不提供请求桥，其他站点保留原接口', t => {
  const parent = new JSDOM('', { url: 'https://mooc1.chaoxing.com/' })
  t.after(() => parent.window.close())
  for (const [host, expected] of [['mooc2.chaoxing.com', 'undefined'], ['www.icourse163.org', 'function']]) {
    const frame = new JSDOM('', { url: 'https://' + host + '/', runScripts: 'outside-only' })
    frame.reconfigure({ windowTop: parent.window })
    const { window } = frame
    t.after(() => window.close())
    let dispose
    window.unsafeWindow = window
    window.__zerrorOnDispose = cleanup => { dispose = cleanup }
    window.eval(code)
    assert.equal(typeof window.ZErrorScript?.request, expected)
    assert.equal(window.document.querySelector('.ze-sidebar'), null)
    dispose()
    assert.equal(window.ZErrorScript, undefined)
  }
})

async function waitFor(document, predicate, blocked = []) {
  const end = Date.now() + 4000
  while (!predicate()) {
    assert.deepEqual(blocked, [])
    const error = document.querySelector('.ze-feedback.ze-error')
    if (error) assert.fail(error.textContent)
    if (Date.now() > end) assert.fail('侧边栏状态超时 ' + document.querySelector('.ze-sidebar')?.textContent)
    await delay(10)
  }
}

function assertNoManualControls(document) {
  assert.equal(document.querySelector('.ze-preview-jump, .ze-preview select, [aria-label="上一题"], [aria-label="下一题"]'), null)
  for (const button of document.querySelectorAll('.ze-sidebar button')) {
    assert.doesNotMatch(button.textContent, /解析当前页题目|预览当前页题目/)
  }
}

function assertEmptyList(document) {
  assert.equal(document.querySelector('.ze-preview-item, .ze-preview-count, .ze-export, .ze-upload-open, .ze-export-clear'), null)
}

async function waitForNewQuestions(document, count, blocked = []) {
  const prompt = () => document.querySelector('.ze-export-merge')
  await waitFor(document, () => prompt()?.querySelector('.ze-export-add')?.disabled === false &&
    Number(prompt().textContent.match(/(\d+)\s*道?新题/)?.[1]) === count, blocked)
}

async function addFirstBatch(document, count, blocked = []) {
  await waitForNewQuestions(document, count, blocked)
  assertEmptyList(document)
  assert.equal(document.querySelector('.ze-export-replace'), null)
  document.querySelector('.ze-export-add').click()
  await waitFor(document, () => document.querySelector('.ze-export')?.disabled === false, blocked)
  assert.equal(document.querySelector('.ze-export-merge'), null)
  assertPreviewLayout(document, count)
}

function setupExport(window, ...requestLogs) {
  const blobs = new Map()
  const downloads = []
  let serial = 0
  window.TextEncoder ??= TextEncoder
  window.Blob ??= Blob
  window.URL.createObjectURL = blob => {
    const url = 'blob:' + window.location.origin + '/export-' + ++serial
    blobs.set(url, blob)
    return url
  }
  window.URL.revokeObjectURL = url => { blobs.delete(url) }
  // 在点击时读取这条链接实际关联的文件，避免真实下载。
  window.HTMLAnchorElement.prototype.click = function () {
    downloads.push({ filename: this.download, blob: blobs.get(this.href) })
  }
  return async function checkExport() {
    const button = window.document.querySelector('.ze-export')
    assert.ok(button)
    assert.equal(button.disabled, false)
    const before = requestLogs.map(log => log.length)
    const index = downloads.length
    button.click()
    await waitFor(window.document, () => downloads.length > index)
    const { filename, blob } = downloads[index]
    assert.ok(blob instanceof window.Blob && blob.size > 0)
    assert.ok(filename.trim())
    assert.doesNotMatch(filename, /[<>:"/\\|?*\x00-\x1f]|[. ]$/)
    // 等页面的变更监听器处理完下载链接的插入和移除，确认没有触发重新查重。
    await delay(350)
    assert.equal(downloads.length, index + 1)
    assert.deepEqual(requestLogs.map(log => log.length), before)
  }
}

function assertQuestionNumber(document, total, expected) {
  const count = document.querySelector('.ze-preview-bar .ze-preview-count')
  assert.ok(count)
  const slider = count.querySelector('[role="slider"]')
  assert.equal(!!slider, total > 1)
  const current = slider ? Number(slider.getAttribute('aria-valuenow')) : 1
  assert.ok(current >= 1 && current <= total)
  if (expected !== undefined) assert.equal(current, expected)
  if (slider) assert.deepEqual(slider.textContent.match(/\d+/g), [String(current)])
  assert.equal(count.textContent.replace(/\s/g, ''), `第${current}题，共${total}题`)
}

function assertPreviewLayout(document, total) {
  const preview = document.querySelector('.ze-preview')
  assert.equal(document.querySelector('.ze-report'), null)
  assert.equal(preview.classList.contains('ze-cap'), false)
  assertQuestionNumber(document, total)
  const cards = preview.querySelectorAll('.ze-preview-item')
  assert.equal(cards.length, total)
  for (const card of cards) {
    assert.ok(card.classList.contains('ze-cap'))
    // 材料题的子题与题干共享同一张卡片。
    for (const title of card.querySelectorAll('.ze-preview-title')) assert.equal(title.closest('.ze-cap'), card)
  }
  assert.equal(document.querySelector('.ze-metrics'), preview.querySelector('.ze-metrics'))
}

const papers = {
  基础数学: ['随堂练习', '单元测验'],
  大学英语: ['词汇练习', '阅读测验'],
}

async function checkQuestionSlider(window) {
  const { document } = window
  const slider = document.querySelector('.ze-preview-count [role="slider"]')
  assert.ok(slider)
  const checkNumber = expected => assertQuestionNumber(document, 4, expected)
  const cards = [...document.querySelectorAll('.ze-preview-item')]
  const view = document.querySelector('.ze-view')
  // 模拟第四题在侧栏可视区域下方，确认拖动时只预览，松手才滚动。
  cards.forEach((card, index) => {
    card.getBoundingClientRect = () => new window.DOMRect(0, 110 + 200 * index - view.scrollTop, 260, 100)
  })
  Object.defineProperties(view, {
    clientHeight: { configurable: true, value: 600 },
    scrollHeight: { configurable: true, value: 840 },
  })
  // jsdom 没有指针捕获。移出题数区域后，事件仍由捕获它的元素接收。
  let captured
  slider.setPointerCapture = id => { captured = id }
  async function pointer(type, clientX) {
    const event = new window.MouseEvent(type, {
      bubbles: true, cancelable: true, clientX, clientY: 50,
      button: type === 'pointermove' ? -1 : 0,
      buttons: type === 'pointerdown' || type === 'pointermove' ? 1 : 0,
    })
    Object.assign(event, { pointerId: 7, pointerType: 'mouse', isPrimary: true })
    slider.dispatchEvent(event)
    if (type === 'pointerdown') assert.equal(captured, 7)
    if (type === 'pointerup' || type === 'pointercancel') captured = undefined
    await delay(0)
  }
  async function press(key, expected) {
    slider.dispatchEvent(new window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
    await delay(0)
    checkNumber(expected)
  }

  checkNumber(1)
  await pointer('pointerdown', 120)
  await pointer('pointerup', 121)
  assert.equal(document.querySelector('.ze-preview-item.is-target'), null)
  await pointer('pointerdown', 120)
  await pointer('pointermove', 210)
  checkNumber(4)
  assert.equal(view.scrollTop, 0)
  await pointer('pointerup', 210)
  assert.equal(document.querySelector('.ze-preview-item.is-target'), cards[3])
  const afterJump = view.scrollTop
  assert.ok(afterJump > 0)
  checkNumber(4)
  await pointer('pointerdown', 210)
  await pointer('pointermove', 120)
  checkNumber(1)
  await pointer('pointercancel', 120)
  checkNumber(4)
  assert.equal(view.scrollTop, afterJump)
  assert.equal(document.querySelectorAll('.ze-preview-item').length, 4)
  slider.focus()
  await press('Home', 1)
  await press('ArrowRight', 2)
  await press('End', 4)
  await press('ArrowLeft', 3)
  for (const [offset, current] of [[200, 2], [240, 4], [0, 1]]) {
    view.scrollTop = offset
    view.dispatchEvent(new window.Event('scroll'))
    await delay(0)
    checkNumber(current)
  }
}

function assertUploadClosed(document) {
  assert.equal(document.querySelector('.ze-upload-dialog, .ze-destination, .ze-field, .ze-option-row, .ze-amber, .ze-menu'), null)
}

async function openUpload(document, blocked = []) {
  assertUploadClosed(document)
  const trigger = () => document.querySelector('.ze-sidebar-actions .ze-upload-open')
  await waitFor(document, () => trigger()?.disabled === false, blocked)
  assert.equal(trigger().getAttribute('aria-label'), '上传题目')
  assert.equal(trigger().getAttribute('aria-expanded'), 'false')
  trigger().click()
  const dialog = () => document.querySelector('.ze-upload-dialog[role="dialog"]')
  await waitFor(document, dialog, blocked)
  assert.equal(trigger().getAttribute('aria-expanded'), 'true')
  assert.equal(trigger().getAttribute('aria-controls'), dialog().id)
  assert.ok(dialog().querySelector('.ze-upload-close'))
  return dialog()
}

async function closeUpload(document) {
  document.querySelector('.ze-upload-close').click()
  await waitFor(document, () => !document.querySelector('.ze-upload-dialog'))
  assertUploadClosed(document)
}

function setupChoices(window, blocked = [], writes = []) {
  const { document } = window
  // jsdom 没有布局。只给侧栏视口和输入框提供可见区域，使用真实的下拉菜单。
  const rect = window.HTMLElement.prototype.getBoundingClientRect
  window.HTMLElement.prototype.getBoundingClientRect = function () {
    if (this.matches('.ze-view, .ze-upload-body')) return new window.DOMRect(0, 0, 320, 600)
    if (this.matches('.ze-picker')) return new window.DOMRect(12, 60, 260, 40)
    return rect.call(this)
  }
  window.ResizeObserver = class { observe() {} disconnect() {} }
  // DOM 监听器保留 jsdom 的 AbortSignal，仅在进入 Node Request 时转接。
  window.Request = class extends Request {
    constructor(input, init) {
      const controller = new AbortController()
      if (init?.signal?.aborted) controller.abort()
      else init?.signal?.addEventListener('abort', () => controller.abort(), { once: true })
      super(input, { ...init, signal: controller.signal })
      if (this.method !== 'GET') writes.push(this.method)
    }
  }
  const field = label => [...document.querySelectorAll('.ze-upload-dialog .ze-field-label')].find(el => el.textContent === label)?.control
  async function select(label, name, expected) {
    await waitFor(document, () => field(label)?.disabled === false, blocked)
    field(label).click()
    const menu = () => document.querySelector('[role="listbox"][aria-label="' + label + '"]')
    await waitFor(document, menu, blocked)
    const options = [...menu().querySelectorAll('[role="option"]')]
    assert.deepEqual(options.map(option => option.textContent.trim()).sort(), [...expected].sort())
    options.find(option => option.textContent.trim() === name).click()
    await waitFor(document, () => !menu() && field(label).value === name, blocked)
  }
  return {
    async open() {
      const dialog = await openUpload(document, blocked)
      assert.equal(dialog.querySelectorAll('.ze-destination [role="combobox"]').length, 2)
      await waitFor(document, () => field('课程')?.disabled === false, blocked)
    },
    get course() { return field('课程') },
    get paper() { return field('试卷') },
    selectCourse: name => select('课程', name, Object.keys(papers)),
    selectPaper: name => select('试卷', name, papers[field('课程').value]),
  }
}

test('dev:local 课程支持搜索、清空、方向键选择、回车确认和 Escape 关闭，操作不上传', async t => {
  const { window } = new JSDOM(homework, {
    url: 'https://mooc1.chaoxing.com/work/view',
    runScripts: 'outside-only',
    virtualConsole: new VirtualConsole(),
  })
  const { document } = window
  const blocked = []
  const writes = []
  const choices = setupChoices(window, blocked, writes)
  let dispose
  t.after(() => { dispose?.(); window.close() })
  Object.defineProperty(window.HTMLElement.prototype, 'innerText', { get() { return this.textContent } })
  window.__zerrorOnDispose = fn => { dispose = fn }
  window.fetch = async url => { blocked.push(url); throw new Error('禁止联网') }
  window.eval(code)
  await addFirstBatch(document, 4, blocked)
  await choices.open()
  const input = choices.course
  const hostKeys = []
  for (const type of ['keydown', 'keypress', 'keyup']) {
    document.addEventListener(type, event => hostKeys.push(event.key))
  }
  const menu = () => document.querySelector('[role="listbox"][aria-label="课程"]')
  const openMenus = () => [...document.querySelectorAll('[role="listbox"]')].map(el => el.getAttribute('aria-label'))
  const names = () => [...menu().querySelectorAll('[role="option"]')].map(option => option.textContent.trim())
  const active = () => document.getElementById(input.getAttribute('aria-activedescendant'))?.textContent.trim()
  async function search(text) {
    input.value = text
    input.dispatchEvent(new window.Event('input', { bubbles: true }))
    await delay(0)
  }
  async function press(key, options = {}) {
    const event = new window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...options })
    input.dispatchEvent(event)
    await delay(0)
    return event
  }

  input.focus()
  await search('天文学')
  assert.deepEqual(names(), [])
  assert.match(menu().textContent, /没有匹配的课程/)
  await search('英语')
  assert.deepEqual(names(), ['大学英语'])
  document.querySelector('[aria-label="清空课程"]').click()
  await delay(0)
  assert.equal(input.value, '')
  assert.deepEqual(names(), ['基础数学', '大学英语'])
  assert.equal(input.getAttribute('aria-controls'), menu().id)
  await press('ArrowDown')
  assert.equal(active(), '基础数学')
  menu().querySelectorAll('[role="option"]')[1].dispatchEvent(new window.MouseEvent('pointermove', { bubbles: true }))
  await delay(0)
  assert.equal(active(), '基础数学')
  await press('ArrowUp')
  assert.equal(active(), '大学英语')
  // 中文输入期间，按键应交给输入法，既不提交候选课程，也不关闭下拉列表。
  assert.equal((await press('Enter', { isComposing: true })).defaultPrevented, false)
  await press('Escape', { keyCode: 229 })
  assert.equal(active(), '大学英语')
  assert.equal(input.value, '')
  assert.equal((await press('Enter')).defaultPrevented, true)
  assert.equal(input.value, '大学英语')
  assert.equal(menu(), null)
  assert.equal(document.activeElement, input)
  assert.equal((await press('Enter', { repeat: true })).defaultPrevented, true)
  assert.equal(choices.paper.disabled, false)
  input.click()
  await delay(0)
  assert.equal(menu().querySelector('[aria-selected="true"]').textContent.trim(), '大学英语')
  await press('ArrowUp')
  assert.equal(active(), '基础数学')
  await press('Escape')
  assert.equal(menu(), null)
  assert.ok(document.querySelector('.ze-upload-dialog'))
  assert.equal(input.getAttribute('aria-expanded'), 'false')
  assert.equal(input.value, '大学英语')
  assert.equal(choices.paper.value, '')
  assert.equal(document.activeElement, input)
  input.click()
  await delay(0)
  assert.equal(active(), '大学英语')
  await press('Enter')
  assert.equal(document.activeElement, input)
  assert.deepEqual(openMenus(), [])
  for (const type of ['keypress', 'keyup']) {
    input.dispatchEvent(new window.KeyboardEvent(type, { key: 'Enter', bubbles: true }))
  }
  assert.deepEqual(hostKeys, [])

  // 通过输入框和展开按钮交替打开菜单，只有当前一层可交互。
  input.click()
  await delay(0)
  assert.deepEqual(openMenus(), ['课程'])
  choices.paper.click()
  await delay(0)
  assert.deepEqual(openMenus(), ['试卷'])
  assert.equal(document.activeElement, choices.paper)
  document.querySelector('main').dispatchEvent(new window.MouseEvent('pointerdown', { bubbles: true }))
  await delay(0)
  assert.deepEqual(openMenus(), [])
  document.querySelector('[aria-label="展开课程列表"]').click()
  await delay(0)
  assert.deepEqual(openMenus(), ['课程'])
  document.querySelector('[aria-label="收起侧边栏"]').click()
  await delay(0)
  assert.deepEqual(openMenus(), [])
  assertUploadClosed(document)
  document.querySelector('[aria-label="展开侧边栏"]').click()
  await delay(0)
  await choices.open()
  assert.equal(choices.course.value, '大学英语')
  const f9 = () => window.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'F9', cancelable: true }))
  f9()
  await delay(0)
  assert.equal(document.querySelector('.ze-sidebar').dataset.state, 'hidden')
  assertUploadClosed(document)
  f9()
  await delay(0)
  assert.equal(document.querySelector('.ze-sidebar').dataset.state, 'expanded')
  assert.equal(document.querySelector('.ze-dock').lastElementChild, document.querySelector('.ze-sidebar-actions'))
  assert.doesNotMatch(document.querySelector('.ze-dock').textContent, /F9/)
  await choices.open()
  choices.paper.focus()
  await delay(0)
  assert.deepEqual(openMenus(), ['试卷'])
  document.querySelector('[aria-label="校园题库"]').click()
  await delay(0)
  assert.deepEqual(openMenus(), [])
  assertUploadClosed(document)
  assert.deepEqual(writes, [])
  assert.deepEqual(blocked, [])
})

test('dev:local 弹窗查重失败时仍能预览和导出，重试成功后才可确认上传', async t => {
  const { window } = new JSDOM(homework, {
    url: 'https://mooc1.chaoxing.com/work/view',
    runScripts: 'outside-only',
    virtualConsole: new VirtualConsole(),
  })
  const { document } = window
  const by = selector => document.querySelector(selector)
  const blocked = []
  const writes = []
  const choices = setupChoices(window, blocked, writes)
  let dispose
  t.after(() => { dispose?.(); window.close() })
  Object.defineProperty(window.HTMLElement.prototype, 'innerText', { get() { return this.textContent } })
  Object.assign(window, {
    unsafeWindow: window,
    Response: class extends Response {
      static json(data, init) {
        return Array.isArray(data) ? new Response(null, { status: 503 }) : Response.json(data, init)
      }
    },
    fetch: async url => { blocked.push(url); throw new Error('禁止联网') },
    __zerrorOnDispose: fn => { dispose = fn },
  })
  window.eval(code)
  await addFirstBatch(document, 4, blocked)
  await choices.open()
  await choices.selectCourse('基础数学')
  await choices.selectPaper('随堂练习')
  const alert = () => by('.ze-upload-dialog [role="alert"]')
  await waitFor(document, alert, blocked)
  assert.match(alert().textContent, /未能读取试卷/)
  assertPreviewLayout(document, 4)
  assert.equal(by('.ze-export').disabled, false)
  assert.equal(by('.ze-upload-actions button').disabled, true)
  assert.equal(by('.ze-metrics'), null)
  window.Response = Response
  alert().querySelector('button').click()
  await delay(10)
  await waitFor(document, () => by('.ze-upload-dialog .ze-amber')?.disabled === false, blocked)
  assert.match(by('.ze-upload-dialog .ze-amber').textContent, /4\s*题/)
  assert.deepEqual(writes, [])
  assert.deepEqual(blocked, [])
})

test('dev:local 上传弹窗内选择无答案题目，Esc 和关闭按钮均保留选卷且不写入', async t => {
  const { window } = new JSDOM(homework, {
    url: 'https://mooc1.chaoxing.com/work/view',
    runScripts: 'outside-only',
    virtualConsole: new VirtualConsole(),
  })
  const { document } = window
  const by = selector => document.querySelector(selector)
  const blocked = []
  const writes = []
  const choices = setupChoices(window, blocked, writes)
  const until = predicate => waitFor(document, predicate, blocked)
  let dispose
  t.after(() => { dispose?.(); window.close() })
  Object.defineProperty(window.HTMLElement.prototype, 'innerText', { get() { return this.textContent } })
  Object.assign(window, {
    unsafeWindow: window, Response,
    fetch: async url => { blocked.push(url); throw new Error('禁止联网') },
    __zerrorOnDispose: fn => { dispose = fn },
  })
  by('main .questionLi:last-child .mark_answer').remove()
  window.eval(code)
  await addFirstBatch(document, 4, blocked)
  await choices.open()
  assert.equal(by('.ze-amber'), null)
  await choices.selectCourse('基础数学')
  await choices.selectPaper('随堂练习')
  const confirm = () => by('.ze-upload-dialog .ze-amber')
  await until(() => confirm()?.disabled === false)
  const include = by('.ze-upload-dialog input[type="checkbox"]')
  assert.equal(include.checked, false)
  assert.match(confirm().textContent, /3\s*题/)
  include.click()
  await until(() => /4\s*题/.test(confirm().textContent))
  assertPreviewLayout(document, 4)
  assert.deepEqual(writes, [])
  include.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
  await until(() => !by('.ze-upload-dialog'))
  assertUploadClosed(document)
  assert.ok(by('.ze-preview .ze-metrics'))
  await choices.open()
  assert.equal(choices.course.value, '基础数学')
  assert.equal(choices.paper.value, '随堂练习')
  await closeUpload(document)
  assert.deepEqual(writes, [])
  assert.deepEqual(blocked, [])
})

test('dev:local 预览和全卷重复时均可导出，单题及批量保存后换课换卷独立查重且不联网', async t => {
  // outside-only 不执行原页面脚本，不加载站点资源。仅执行刚在内存中生成的开发包。
  const { window } = new JSDOM(homework, {
    url: 'https://mooc1.chaoxing.com/work/view?courseId=1&workId=2',
    runScripts: 'outside-only',
    virtualConsole: new VirtualConsole(),
  })
  t.after(() => window.close())
  const { document } = window
  const by = selector => document.querySelector(selector)
  const all = selector => [...document.querySelectorAll(selector)]
  const metrics = () => all('.ze-preview .ze-metrics b').map(el => Number(el.textContent))
  const blocked = []
  const storage = new Map([['zaizhexue_token', 'test-token'], ['zerror_window_state', { isMinimized: true }]])
  const reads = []
  const writes = []
  const checkExport = setupExport(window, reads, writes, blocked)
  const choices = setupChoices(window, blocked, writes)
  let dispose
  Object.defineProperty(window.HTMLElement.prototype, 'innerText', { get() { return this.textContent } })
  Object.assign(window, {
    unsafeWindow: window,
    GM_getValue: (key, fallback) => {
      if (key.startsWith('zaizhexue_')) blocked.push(key)
      return storage.get(key) ?? fallback
    },
    GM_setValue: (key, value) => storage.set(key, value),
    GM_deleteValue: key => storage.delete(key),
    GM_addValueChangeListener: () => 0,
    GM_removeValueChangeListener: () => {},
    GM_xmlhttpRequest: options => { blocked.push(options.url); options.onerror?.(new Error('禁止联网')) },
    fetch: async url => { blocked.push(url); throw new Error('禁止联网') },
    __zerrorOnDispose: fn => { dispose = fn },
    // 记录本机题库实际返回的快照，不替换读取、查重或写入逻辑。
    Response: class extends Response {
      static json(value, init) {
        if (Array.isArray(value)) reads.push(structuredClone(value))
        return super.json(value, init)
      }
    },
  })
  const until = predicate => waitFor(document, predicate, blocked)
  const items = () => all('.ze-preview .ze-preview-item')
  const buttons = () => all('[data-zerror-question="btn"]')
  const checkPreviewOnly = () => assert.equal(by('.ze-amber, .ze-metrics, [data-zerror-question="btn"]'), null)
  function checkPreview() {
    assertNoManualControls(document)
    assertPreviewLayout(document, 4)
    assert.deepEqual(items().map(item => item.querySelector('.ze-preview-title').textContent.trim()), [
      '2的平方是多少？', '以下哪些数是偶数？', '圆周率保留两位小数', '正方形有四条边。',
    ])
    const types = ['单选题', '多选题', '填空题', '判断题']
    items().forEach((item, i) => assert.ok(item.querySelector('.ze-preview-meta').textContent.includes(types[i])))
    assert.deepEqual(items().map(item => item.querySelector('.ze-preview-answer').textContent
      .replace(/[，、,\s]/g, '').replace(/^答案[：:]?/, '')), ['C', 'AC', '3.14', '对'])
    assert.match(items()[0].textContent, /A[.．、:：\s]*2.*B[.．、:：\s]*3.*C[.．、:：\s]*4/s)
  }

  // 收起时也会解析题目、更新待确认的数量，用户展开后再决定是否加入。
  const fourth = by('main .questionLi:last-child')
  fourth.remove()
  window.eval(code)
  await waitForNewQuestions(document, 3, blocked)
  assertEmptyList(document)
  assert.equal(window.ZErrorScript, undefined)
  assert.equal(by('.ze-sidebar').dataset.state, 'collapsed')
  checkPreviewOnly()
  assert.deepEqual(reads, [])
  fourth.querySelector('.rightAnswerContent').textContent = ''
  by('main').append(fourth)
  await waitForNewQuestions(document, 4, blocked)
  assertEmptyList(document)
  assert.equal(by('.ze-sidebar').dataset.state, 'collapsed')
  const launcherAvatar = by('.ze-launcher img').src
  assert.match(launcherAvatar, /^data:image\//)
  by('[aria-label="展开侧边栏"]').click()
  await until(() => by('.ze-sidebar').dataset.state === 'expanded')
  assert.equal(by('.ze-avatar').src, launcherAvatar)
  await addFirstBatch(document, 4, blocked)
  assert.match(items()[3].querySelector('.ze-preview-answer').textContent, /暂无答案/)
  fourth.querySelector('.rightAnswerContent').textContent = '错'
  await until(() => items().length === 4 && items()[3].querySelector('.ze-preview-answer').textContent.includes('错'))
  assertPreviewLayout(document, 4)
  assert.equal(by('.ze-export-merge'), null)
  // 补齐空答案自动更新，已确认的答案发生变化则等待选择。
  fourth.querySelector('.rightAnswerContent').textContent = '对'
  await waitForNewQuestions(document, 1, blocked)
  assert.match(items()[3].querySelector('.ze-preview-answer').textContent, /错/)
  by('.ze-export-replace').click()
  await until(() => items()[3]?.querySelector('.ze-preview-answer').textContent.includes('对'))
  checkPreview()
  checkPreviewOnly()
  assert.deepEqual(reads, [])
  assert.deepEqual(writes, [])
  assert.equal(by('.ze-page .ze-idle'), null)
  assertUploadClosed(document)
  await checkExport()
  checkPreviewOnly()
  by('[aria-label="校园题库"]').click()
  await until(() => by('[aria-label="校园题库"]').getAttribute('aria-current') === 'page')
  assert.equal(by('.ze-page button, .ze-page img, .ze-page a'), null)
  assert.deepEqual(all('.ze-nav button').map(button => button.textContent.trim()), ['题目', '校园题库'])
  assert.equal(by('.ze-rail').style.getPropertyValue('--ze-tabs'), '2')
  assert.equal(by('.ze-rail').style.getPropertyValue('--ze-index'), '1')
  assert.match(by('.ze-page').textContent, /本机试卷无需登录/)
  by('.ze-nav button[aria-label="题目清单"]').click()
  await until(() => items().length === 4)
  checkPreview()
  checkPreviewOnly()

  async function changeCourse(name) {
    const count = reads.length
    await choices.selectCourse(name)
    await until(() => items().length === 4 && !choices.paper.disabled)
    assert.equal(choices.paper.value, '')
    assert.equal(reads.length, count)
    checkPreviewOnly()
    checkPreview()
  }
  async function chooseEmptyPaper(name) {
    const count = reads.length
    await choices.selectPaper(name)
    await until(() => reads.length > count && buttons().length === 4 && by('.ze-amber')?.disabled === false)
    assert.deepEqual(reads.at(-1), [])
    assert.deepEqual(metrics(), [4, 0, 0])
    checkPreview()
  }
  await choices.open()
  assert.equal(choices.course.value, '')
  assert.equal(choices.paper.value, '')
  assert.equal(choices.paper.disabled, true)
  assert.equal(by('.ze-destination .ze-manage'), null)
  await changeCourse('基础数学')
  await chooseEmptyPaper('随堂练习')
  // 回车确认同一门课不能清空已选试卷，也不应重新查重。
  choices.course.focus()
  await until(() => choices.course.getAttribute('aria-expanded') === 'true')
  choices.course.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
  await until(() => choices.course.getAttribute('aria-expanded') === 'false')
  assert.equal(choices.paper.value, '随堂练习')
  await closeUpload(document)
  await checkQuestionSlider(window)
  assert.deepEqual(metrics(), [4, 0, 0])
  assert.deepEqual(blocked, [])
  assert.deepEqual(reads, [[]])
  assert.deepEqual(writes, [])
  assert.equal(buttons().length, 4)
  buttons()[0].click()
  await until(() => buttons()[0]?.dataset.state === 'success')
  assert.deepEqual(metrics(), [3, 0, 1])
  await choices.open()
  assert.equal(choices.course.value, '基础数学')
  assert.equal(choices.paper.value, '随堂练习')
  assert.match(by('.ze-amber').textContent, /3\s*题/)

  // 搜索期间不写入。取消后保留原试卷及已经加入的题目，不重新解析或查重。
  const savedButton = buttons()[0]
  for (const [field, query, cancel] of [
    [choices.course, '英语', 'Escape'],
    [choices.paper, '单元', 'outside'],
    [choices.paper, '', 'blur'],
    [choices.course, '英语', 'single'],
    [choices.paper, '单元', 'batch'],
  ]) {
    field.click()
    field.value = query
    field.dispatchEvent(new window.Event('input', { bubbles: true }))
    await delay(0)
    assert.equal(by('.ze-amber').disabled, true)
    assert.deepEqual(all('[role="option"]').map(option => option.textContent.trim()),
      query === '英语' ? ['大学英语'] : query ? ['单元测验'] : papers.基础数学)
    buttons()[1].click()
    by('.ze-amber').click()
    if (cancel === 'Escape') field.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    else if (cancel === 'outside') by('main').dispatchEvent(new window.MouseEvent('pointerdown', { bubbles: true }))
    else if (cancel === 'blur') field.blur()
    else {
      // 真鼠标先按下，随后搜索失焦，放开时按钮已重新启用。
      const action = cancel === 'single' ? buttons()[1] : by('.ze-amber')
      action.dispatchEvent(new window.MouseEvent('pointerdown', { bubbles: true }))
      field.blur()
      await delay(0)
      assert.equal(action.disabled, false)
      action.dispatchEvent(new window.MouseEvent('click', { bubbles: true, detail: 1 }))
    }
    await delay(0)
    assert.equal(by('[role="listbox"]'), null)
    assert.equal(choices.course.value, '基础数学')
    assert.equal(choices.paper.value, '随堂练习')
    assert.equal(buttons()[0], savedButton)
    assert.equal(by('.ze-amber').disabled, false)
    assert.deepEqual(metrics(), [3, 0, 1])
    assert.deepEqual(reads, [[]])
    assert.deepEqual(writes, ['POST'])
  }

  by('.ze-upload-dialog .ze-amber').click()
  await until(() => by('.ze-sidebar-actions .ze-feedback') && !by('.ze-upload-dialog'))
  assertUploadClosed(document)
  assert.match(by('.ze-feedback').textContent, /已保存|上传完成/)
  assert.deepEqual(buttons().map(button => button.dataset.state), Array(4).fill('success'))
  // 侧栏自身的界面变化不应触发重新查重或清掉成功提示。
  const beforeRefresh = reads.length
  by('[aria-label="校园题库"]').click()
  await until(() => !by('.ze-preview'))
  by('.ze-nav button[aria-label="题目清单"]').click()
  await until(() => items().length === 4)
  assert.match(by('.ze-feedback')?.textContent ?? '', /已保存|上传完成/)
  await choices.open()
  assert.equal(choices.course.value, '基础数学')
  assert.equal(choices.paper.value, '随堂练习')
  assert.equal(reads.length, beforeRefresh)
  checkPreview()
  by('main').outerHTML = homework
  await until(() => reads.length > beforeRefresh && items().length === 4 && buttons().length === 4 && !by('.ze-feedback'))
  checkPreview()
  assert.deepEqual(writes, Array(4).fill('POST'))
  assert.deepEqual(metrics(), [0, 0, 4])
  assert.equal(by('.ze-amber'), null)
  assert.deepEqual(buttons().map(button => button.dataset.state), Array(4).fill('duplicate'))
  const savedPaper = reads.at(-1)
  assert.deepEqual(savedPaper.map(q => [q.Content, q.Type, q.Answer]), [
    ['2的平方是多少？', 'single_choice', 'C'],
    ['以下哪些数是偶数？', 'multiple_choice', 'AC'],
    ['圆周率保留两位小数', 'fill_blank', '3.14'],
    ['正方形有四条边。', 'true_false', '对'],
  ])
  await chooseEmptyPaper('单元测验')
  by('[aria-label="清空试卷"]').click()
  await until(() => items().length === 4 && !by('.ze-metrics'))
  assert.equal(choices.course.value, '基础数学')
  assert.equal(choices.paper.value, '')
  checkPreviewOnly()
  await chooseEmptyPaper('单元测验')
  await changeCourse('大学英语')
  await chooseEmptyPaper('词汇练习')
  by('[aria-label="清空课程"]').click()
  await until(() => items().length === 4 && !by('.ze-metrics'))
  assert.equal(choices.course.value, '')
  assert.equal(choices.paper.value, '')
  assert.equal(choices.paper.disabled, true)
  checkPreviewOnly()
  await changeCourse('基础数学')
  const beforeReturn = reads.length
  await choices.selectPaper('随堂练习')
  await until(() => reads.length > beforeReturn && buttons().length === 4 && items().length === 4)
  assert.deepEqual(reads.at(-1), savedPaper)
  assert.deepEqual(metrics(), [0, 0, 4])
  assert.equal(by('.ze-amber'), null)
  await closeUpload(document)
  await checkExport()
  assert.deepEqual(metrics(), [0, 0, 4])
  assert.deepEqual(buttons().map(button => button.dataset.state), Array(4).fill('duplicate'))
  assert.deepEqual(writes, Array(4).fill('POST'))
  checkPreview()
  dispose()
  assert.equal(by('#zerror-window-root, [data-zerror-question], #zerror-question-parser-styles'), null)
  assert.deepEqual(blocked, [])
})

test('dev:local 确认后才显示题卡，清空、忽略、替换、追加和撤销同步更新题卡与导出', async t => {
  const { window } = new JSDOM(homework, {
    url: 'https://mooc1.chaoxing.com/work/view',
    runScripts: 'outside-only',
    virtualConsole: new VirtualConsole(),
  })
  const { document } = window
  const by = selector => document.querySelector(selector)
  const changes = []
  const storage = new Map()
  const blocked = []
  const writes = []
  let dispose
  t.after(() => { dispose?.(); window.close() })
  setupChoices(window, blocked, writes)
  Object.defineProperty(window.HTMLElement.prototype, 'innerText', { get() { return this.textContent } })
  Object.assign(window, {
    unsafeWindow: window, Response, TextEncoder, Blob,
    GM_getValue(name, fallback) {
      if (name.startsWith('zaizhexue_')) blocked.push(name)
      return storage.get(name) ?? fallback
    },
    GM_setValue(name, value) { changes.push([name, 'set']); storage.set(name, value) },
    GM_deleteValue(name) { changes.push([name, 'delete']); storage.delete(name) },
    GM_addValueChangeListener: () => 0,
    GM_removeValueChangeListener: () => {},
    GM_xmlhttpRequest: options => { blocked.push(options.url); options.onerror?.(new Error('禁止联网')) },
    fetch: async url => { blocked.push(url); throw new Error('禁止联网') },
    __zerrorOnDispose: fn => { dispose = fn },
  })
  const until = predicate => waitFor(document, predicate, blocked)
  const titles = () => [...document.querySelectorAll('.ze-preview-item .ze-preview-title')].map(el => el.textContent)
  const checkOutput = n => {
    assertPreviewLayout(document, n)
    assert.equal(by('.ze-export').textContent.match(/(\d+)\s*题/)?.[1], String(n))
    assert.ok(by('.ze-upload-open'))
    assert.equal(by('.ze-export-save'), null)
    assert.doesNotMatch(by('.ze-export-area').textContent, /暂存/)
  }
  const prompt = () => by('.ze-export-merge')
  async function clearOutput() {
    const clear = by('.ze-export-clear')
    assert.match(clear.textContent, /清空/)
    assert.equal(clear.disabled, false)
    clear.click()
    await until(() => by('.ze-export-use-page') && by('.ze-export-notice button'))
    assert.equal(prompt(), null)
    assertEmptyList(document)
    assert.deepEqual(titles(), [])
  }
  async function undoClear(expectedCount, pending) {
    by('.ze-export-notice button').click()
    await until(() => by('.ze-export')?.disabled === false && !by('.ze-export-use-page'))
    assert.equal(!!prompt(), pending)
    checkOutput(expectedCount)
  }
  const pageTwo = `<main>${by('main .questionLi').outerHTML}
    <section class="questionLi">
      <div class="mark_name"><span class="colorShallow">填空题</span>一周有几天？</div>
      <div class="mark_fill"><span class="rightAnswerContent">7</span></div>
    </section></main>`

  window.eval(code)
  // 首次也要确认。暂不加入后，仍可以主动将当前题组加入清单。
  await waitForNewQuestions(document, 4, blocked)
  assertEmptyList(document)
  by('.ze-export-ignore').click()
  await until(() => !prompt() && by('.ze-export-use-page'))
  assertEmptyList(document)
  assert.deepEqual(changes, [])
  by('.ze-export-use-page').click()
  await until(() => by('.ze-export')?.disabled === false)
  checkOutput(4)
  assert.equal(prompt(), null)
  const original = titles()

  by('main').outerHTML = pageTwo
  await waitForNewQuestions(document, 1, blocked)
  checkOutput(4)
  assert.deepEqual(titles(), original)
  // 清空后撤销，包括尚未确认的新题提示。
  await clearOutput()
  await undoClear(4, true)
  // 第二页只有一道新题。确认前不显示该题，确认后核对顺序，避免题数相同但内容变了。
  for (const [action, expected] of [
    ['ignore', original],
    ['replace', [original[0], '一周有几天？']],
    ['add', [...original, '一周有几天？']],
  ]) {
    await waitForNewQuestions(document, 1, blocked)
    checkOutput(4)
    assert.deepEqual(titles(), original)
    by('.ze-export-' + action).click()
    await until(() => !prompt() && by('.ze-export-notice button'))
    checkOutput(expected.length)
    assert.deepEqual(titles(), expected)
    by('.ze-export-notice button').click()
    await until(() => by('.ze-export-add')?.disabled === false)
  }

  by('.ze-export-add').click()
  await until(() => !prompt())
  checkOutput(5)
  by('[aria-label="校园题库"]').click()
  await until(() => !by('.ze-export'))
  by('.ze-nav button[aria-label="题目清单"]').click()
  await until(() => by('.ze-export')?.disabled === false)
  checkOutput(5)
  assert.equal(prompt(), null)

  // 所有题目都已在清单中时，换页不显示确认框，也不缩减清单。
  for (const html of [homework, pageTwo]) {
    by('main').outerHTML = html
    await until(() => by('.ze-export').disabled)
    await until(() => !by('.ze-export').disabled)
    assert.equal(prompt(), null)
    checkOutput(5)
  }

  // 忽略新题后，即使宿主重新渲染了相同的内容，也不重复打扰。
  const pageThree = pageTwo.replace('一周有几天？', '三加四等于多少？')
  by('main').outerHTML = pageThree
  await waitForNewQuestions(document, 1, blocked)
  assert.deepEqual(titles(), [...original, '一周有几天？'])
  by('.ze-export-ignore').click()
  await until(() => !prompt())
  await clearOutput()
  await undoClear(5, false)
  by('main').outerHTML = pageThree
  await until(() => by('.ze-export').disabled)
  await until(() => !by('.ze-export').disabled)
  assert.equal(prompt(), null)
  checkOutput(5)

  // 读取下载链接的实际 JSON，确认保留原题顺序、去重并排除忽略的题目。
  const urls = new Map()
  let downloaded
  window.URL.createObjectURL = blob => {
    const url = 'blob:' + window.location.origin + '/test-export'
    urls.set(url, blob)
    return url
  }
  window.URL.revokeObjectURL = url => urls.delete(url)
  window.HTMLAnchorElement.prototype.click = function () { downloaded = urls.get(this.href) }
  const format = by('[aria-label="导出格式"]')
  format.value = 'json'
  format.dispatchEvent(new window.Event('change', { bubbles: true }))
  by('.ze-export').click()
  await until(() => downloaded)
  const { questions } = JSON.parse(await downloaded.text())
  assert.deepEqual(questions.map(q => q.title), titles())
  assert.deepEqual(questions.map(q => q.title), [
    '2的平方是多少？', '以下哪些数是偶数？', '圆周率保留两位小数', '正方形有四条边。', '一周有几天？',
  ])
  assert.deepEqual(questions[4].answers, ['7'])
  // 清空后同一页重绘不恢复旧题，不重复弹出提示。主动加入后只导出这两道题。
  await until(() => !by('.ze-export').disabled)
  await clearOutput()
  by('main').outerHTML = pageThree
  await delay(350)
  assertEmptyList(document)
  assert.equal(prompt(), null)
  by('.ze-export-use-page').click()
  await until(() => by('.ze-export')?.disabled === false)
  checkOutput(2)
  assert.equal(prompt(), null)
  downloaded = null
  by('.ze-export').click()
  await until(() => downloaded)
  const pageExport = JSON.parse(await downloaded.text())
  assert.deepEqual(pageExport.questions.map(q => q.title), titles())
  assert.deepEqual(pageExport.questions.map(q => q.title), ['2的平方是多少？', '三加四等于多少？'])
  assert.deepEqual(changes.filter(([name]) => name !== listKey), [])
  assert.deepEqual(JSON.parse(storage.get(listKey)).items, pageExport.questions)
  assert.deepEqual(writes, [])
  assert.deepEqual(blocked, [])
})

test('dev:local 跨页追加后只查重并批量保存已确认的题卡，不上传待加入题目', async t => {
  const { window } = new JSDOM(homework, {
    url: 'https://mooc1.chaoxing.com/work/view',
    runScripts: 'outside-only',
    virtualConsole: new VirtualConsole(),
  })
  const { document } = window
  const by = selector => document.querySelector(selector)
  const blocked = []
  const writes = []
  const saved = []
  const choices = setupChoices(window, blocked, writes)
  const until = predicate => waitFor(document, predicate, blocked)
  let dispose
  t.after(() => { dispose?.(); window.close() })
  Object.defineProperty(window.HTMLElement.prototype, 'innerText', { get() { return this.textContent } })
  Object.assign(window, {
    unsafeWindow: window,
    Response: class extends Response {
      static json(data, init) {
        if (init?.status === 201) saved.push([data.Content, data.Answer])
        return super.json(data, init)
      }
    },
    fetch: async url => { blocked.push(url); throw new Error('禁止联网') },
    __zerrorOnDispose: fn => { dispose = fn },
  })
  const [first, second, pending] = document.querySelectorAll('main .questionLi')
  by('main').replaceChildren(first)
  window.eval(code)
  await addFirstBatch(document, 1, blocked)
  by('main').replaceChildren(second)
  await waitForNewQuestions(document, 1, blocked)
  by('.ze-export-add').click()
  await until(() => !by('.ze-export-merge'))
  by('main').replaceChildren(pending)
  await waitForNewQuestions(document, 1, blocked)
  assertPreviewLayout(document, 2)
  assert.match(by('.ze-export').textContent, /2\s*题/)
  assert.doesNotMatch(by('.ze-preview').textContent, /圆周率/)
  await choices.open()
  await choices.selectCourse('基础数学')
  await choices.selectPaper('随堂练习')
  await until(() => by('.ze-upload-dialog .ze-amber')?.disabled === false)
  assert.match(by('.ze-amber').textContent, /2\s*题/)
  assert.deepEqual(writes, [])
  by('.ze-amber').click()
  await until(() => by('.ze-sidebar-actions .ze-feedback') && !by('.ze-upload-dialog'))
  assert.deepEqual(writes, ['POST', 'POST'])
  assert.deepEqual(saved, [['2的平方是多少？', 'C'], ['以下哪些数是偶数？', 'AC']])
  assertPreviewLayout(document, 2)
  await waitForNewQuestions(document, 1, blocked)
  by('.ze-export-add').click()
  await until(() => !by('.ze-export-merge'))
  assertPreviewLayout(document, 3)
  await choices.open()
  await until(() => by('.ze-upload-dialog .ze-amber')?.disabled === false)
  assert.match(by('.ze-amber').textContent, /1\s*题/)
  await closeUpload(document)
  assert.deepEqual(writes, ['POST', 'POST'])
  assert.deepEqual(blocked, [])
})

test('学习通与 MOOC 共享脚本清单，跨站追加去重、替换、清空、撤销和刷新只同步已确认的题目', async t => {
  const storage = new Map()
  const listeners = new Map()
  const blocked = []
  const uploads = []
  const changes = []
  let nextId = 0
  function openPage(url, html) {
    const { window } = new JSDOM(html, { url, runScripts: 'outside-only', virtualConsole: new VirtualConsole() })
    const { document } = window
    const by = selector => document.querySelector(selector)
    const local = window.location.hostname.endsWith('.chaoxing.com')
    const choices = setupChoices(window, blocked)
    let dispose
    function close() {
      if (!dispose) return
      dispose()
      dispose = null
      window.close()
      assert.ok(![...listeners.values()].some(entry => entry.window === window))
    }
    t.after(close)
    // 模拟同一脚本的 GM 存储。写入者会收到 remote=false，其他标签页收到 remote=true。
    function write(key, value) {
      const previous = storage.get(key)
      changes.push(key)
      // 加入、追加、替换、清空和撤销各写一次，收到通知后再回写会造成循环。
      if (key !== listKey || changes.length > 5) {
        blocked.push(key)
        return
      }
      if (value === undefined) storage.delete(key)
      else storage.set(key, value)
      for (const entry of listeners.values()) {
        if (entry.key === key) queueMicrotask(() => entry.callback(key, previous, value, entry.window !== window))
      }
    }
    Object.defineProperty(window.HTMLElement.prototype, 'innerText', { get() { return this.textContent } })
    Object.assign(window, {
      unsafeWindow: window,
      GM_getValue(key, fallback) {
        if (local && key.startsWith('zaizhexue_')) blocked.push(key)
        return storage.get(key) ?? fallback
      },
      GM_setValue: write, GM_deleteValue: key => write(key, undefined),
      GM_addValueChangeListener(key, callback) {
        const id = nextId++
        listeners.set(id, { window, key, callback })
        return id
      },
      GM_removeValueChangeListener: id => listeners.delete(id),
      GM_xmlhttpRequest: options => { blocked.push(options.url); options.onerror?.(new Error('禁止联网')) },
      fetch: async (url, init) => {
        if (!local && url === 'https://campuses.zerror.cc/tags' && !init?.method) return Response.json([])
        blocked.push(url)
        throw new Error('禁止联网')
      },
      Response: class extends Response {
        static json(data, init) {
          if (init?.status === 201) uploads.push([data.Content, data.Answer])
          return super.json(data, init)
        }
      },
      __zerrorOnDispose: fn => { dispose = fn },
    })
    window.eval(code)
    const until = predicate => waitFor(document, predicate, blocked)
    const titles = () => [...document.querySelectorAll('.ze-preview-title')].map(el => el.textContent)
    return { document, by, choices, close, until, titles }
  }

  const pi = '圆周率保留两位小数'
  const week = '一周有几天？'
  const hour = '一小时有几分钟？'
  const moocQuestion = (title, answer) => `<section class="u-questionItem" data-id="private-question-id">
    <div class="j-title"><span class="j-richTxt">${title}</span></div>
    <span class="j-qacate">填空题</span><div class="analysisInfo"><span class="tt2">${answer}</span></div>
  </section>`
  const openMooc = () => openPage('https://www.icourse163.org/test?courseId=123',
    '<main>' + moocQuestion(pi, '3.14') + moocQuestion(week, '7') + '</main>')
  const cx = openPage('https://mooc1.chaoxing.com/work/view', homework)
  let mooc = openMooc()
  async function assertShared(expected) {
    for (const page of [cx, mooc]) {
      await page.until(() => page.titles().length === expected.length)
      assert.deepEqual(page.titles(), expected)
      assert.equal(page.document.defaultView.localStorage.length, 0)
      if (!expected.length) {
        assertEmptyList(page.document)
        assert.equal(page.by('.ze-export-merge'), null)
      } else {
        assertPreviewLayout(page.document, expected.length)
        assert.equal(Number(page.by('.ze-export').textContent.match(/(\d+)\s*题/)?.[1]), expected.length)
      }
    }
    const stored = storage.get(listKey)
    assert.deepEqual(stored ? JSON.parse(stored).items.map(item => item.title) : [], expected)
    assert.doesNotMatch(stored ?? '', /private-question-id|courseId|folderId|token|icourse163\.org|chaoxing\.com/)
  }
  await waitForNewQuestions(cx.document, 4, blocked)
  await waitForNewQuestions(mooc.document, 2, blocked)
  assertEmptyList(cx.document)
  assertEmptyList(mooc.document)
  assert.deepEqual(changes, [])
  assert.equal([...listeners.values()].filter(entry => entry.key === listKey).length, 2)

  await addFirstBatch(mooc.document, 2, blocked)
  await assertShared([pi, week])
  await waitForNewQuestions(cx.document, 3, blocked)
  // 学习通的另外三题尚未确认。上传只写入清单里的两题，其中一道只在 MOOC 页面存在。
  await cx.choices.open()
  await cx.choices.selectCourse('基础数学')
  await cx.choices.selectPaper('随堂练习')
  await cx.until(() => cx.by('.ze-amber')?.disabled === false)
  assert.match(cx.by('.ze-amber').textContent, /2\s*题/)
  cx.by('.ze-amber').click()
  await cx.until(() => cx.by('.ze-sidebar-actions .ze-feedback') && !cx.by('.ze-upload-dialog'))
  assert.deepEqual(uploads, [[pi, '3.14'], [week, '7']])
  assert.deepEqual(changes, [listKey])

  await waitForNewQuestions(cx.document, 3, blocked)
  cx.by('.ze-export-add').click()
  const combined = [pi, week, '2的平方是多少？', '以下哪些数是偶数？', '正方形有四条边。']
  await assertShared(combined)
  mooc.close()
  mooc = openMooc()
  await assertShared(combined)
  await mooc.until(() => mooc.by('.ze-export')?.disabled === false)
  assert.equal(mooc.by('.ze-export-merge'), null)
  assert.equal(changes.length, 2)

  mooc.by('main').innerHTML = moocQuestion(hour, '60')
  await waitForNewQuestions(mooc.document, 1, blocked)
  mooc.by('.ze-export-replace').click()
  await assertShared([hour])
  await cx.until(() => cx.by('.ze-export-clear')?.disabled === false)
  // 无题目的页面也可以使用同一份清单。只在用户打开弹窗并选好试卷后查重。
  const other = openPage('https://i.mooc.chaoxing.com/space/index', '<main></main>')
  await other.until(() => other.by('.ze-export')?.disabled === false)
  assert.deepEqual(other.titles(), [hour])
  await other.choices.open()
  await other.choices.selectCourse('基础数学')
  await other.choices.selectPaper('随堂练习')
  await other.until(() => other.by('.ze-amber')?.disabled === false)
  assert.match(other.by('.ze-amber').textContent, /1\s*题/)
  cx.by('.ze-export-clear').click()
  await assertShared([])
  await other.until(() => !other.by('.ze-upload-dialog'))
  assertEmptyList(other.document)
  assert.deepEqual(uploads, [[pi, '3.14'], [week, '7']])
  // 另一页刚才的撤销已经过时，不能覆盖更新后的清单。
  assert.equal(mooc.by('.ze-export-notice button'), null)
  await cx.until(() => cx.by('.ze-export-notice button')?.disabled === false)
  cx.by('.ze-export-notice button').click()
  await assertShared([hour])
  await other.until(() => other.titles().length === 1)
  assert.deepEqual(other.titles(), [hour])
  other.close()
  assert.equal(changes.length, 5)
  cx.close()
  mooc.close()
  assert.equal(listeners.size, 0)
  assert.deepEqual(blocked, [])
})

test('正式版未登录可预览并导出材料、多个填空和无答案题，不读取或写入试卷', async t => {
  const [bundle] = await build({
    root: fileURLToPath(new URL('../', import.meta.url)),
    mode: 'production',
    logLevel: 'silent',
    build: { write: false },
  })
  const { window } = new JSDOM(`
    <section class="questionLi">
      <div class="mark_name"><span class="colorShallow">阅读理解</span>从下列文字中找出答案</div>
      <div class="readComprehensionQues">
        <div class="reading_answer">
          <div class="reader_answer_tit"><span class="read_type">填空题</span>(1) 写出两个数</div>
          <div class="mark_fill"><span class="rightAnswerContent">（1）0</span><span class="rightAnswerContent">(2)3.14</span></div>
        </div>
        <div class="reading_answer">
          <div class="reader_answer_tit"><span class="read_type">判断题</span>(2) 这两个数相等</div>
          <div class="mark_answer"><span class="rightAnswerContent">错</span></div>
        </div>
      </div>
    </section>
    <section class="questionLi">
      <div class="mark_name"><span class="colorShallow">简答题</span>如何表示 &lt;b&gt;粗体&lt;/b&gt;？</div>
    </section>`, {
    url: 'https://mooc1.chaoxing.com/work/view',
    runScripts: 'outside-only',
    virtualConsole: new VirtualConsole(),
  })
  t.after(() => window.close())
  const by = selector => window.document.querySelector(selector)
  const calls = []
  const checkExport = setupExport(window, calls)
  Object.defineProperty(window.HTMLElement.prototype, 'innerText', { get() { return this.textContent } })
  window.fetch = async url => {
    calls.push(url)
    return Response.json([])
  }
  const script = bundle.output.find(chunk => chunk.isEntry).code
  assert.match(script, /^\/\/ @icon\s+data:image\/png;base64,iVBORw0KGgo/m)
  window.eval(script)
  await waitFor(window.document, () => by('.ze-nav button[aria-label="题目清单"]'))
  by('.ze-nav button[aria-label="题目清单"]').click()
  await addFirstBatch(window.document, 2)
  const items = () => window.document.querySelectorAll('.ze-preview .ze-preview-item')
  await waitFor(window.document, () => items().length === 2)
  assertNoManualControls(window.document)
  assertPreviewLayout(window.document, 2)
  const [reading, shortAnswer] = items()
  const body = reading.textContent
  assert.match(body, /阅读理解.*从下列文字中找出答案/)
  assert.match(body, /第 1 小题.*填空题.*写出两个数.*第 1 空0.*第 2 空3.14/)
  assert.match(body, /第 2 小题.*判断题.*这两个数相等.*错/)
  assert.doesNotMatch(body, /###|暂无答案/)
  assert.equal(shortAnswer.querySelector('.ze-preview-title').textContent, '如何表示 <b>粗体</b>？')
  assert.equal(shortAnswer.querySelector('.ze-preview-title b'), null)
  assert.match(shortAnswer.querySelector('.ze-preview-answer').textContent, /暂无答案/)
  assert.equal(by('.ze-amber, .ze-metrics, [data-zerror-question]'), null)
  assertUploadClosed(window.document)
  assert.doesNotMatch(by('.ze-page').textContent, /登录/)
  const dialog = await openUpload(window.document)
  assert.equal(dialog.querySelector('.ze-destination, .ze-amber'), null)
  assert.ok([...dialog.querySelectorAll('button')].some(button => /登录/.test(button.textContent)))
  await closeUpload(window.document)
  await checkExport()
  assert.deepEqual(calls, ['https://campuses.zerror.cc/tags'])
})

test('同源子页面延迟载入后询问是否加入，移除子页面只取消待确认提示，已加入的题卡仍可导出', async t => {
  const { window } = new JSDOM('<main></main>', {
    url: 'https://mooc1.chaoxing.com/mycourse/stu',
    runScripts: 'outside-only',
    virtualConsole: new VirtualConsole(),
  })
  t.after(() => window.close())
  const { document } = window
  let dispose
  const choices = setupChoices(window)
  Object.assign(window, {
    unsafeWindow: window, Response,
    __zerrorOnDispose: fn => { dispose = fn },
  })
  window.eval(code)
  const rows = () => document.querySelectorAll('.ze-preview-item')
  await waitFor(document, () => document.querySelector('.ze-sidebar'))
  const frame = document.createElement('iframe')
  document.querySelector('main').append(frame)
  Object.defineProperty(frame.contentWindow.HTMLElement.prototype, 'innerText', { get() { return this.textContent } })
  const inner = frame.contentDocument
  inner.body.innerHTML = homework
  await addFirstBatch(document, 4)
  assert.equal(inner.querySelector('[data-zerror-question="btn"]'), null)
  await choices.open()
  await choices.selectCourse('基础数学')
  await choices.selectPaper('随堂练习')
  await waitFor(document, () => rows().length === 4 && inner.querySelector('[data-zerror-question="marker"]'))
  await closeUpload(document)
  const marker = inner.querySelector('[data-zerror-question="marker"]')
  marker.click()
  await delay(350)
  assert.ok(inner.querySelector('.zerror-note'))
  assert.equal(inner.querySelector('[data-zerror-question="marker"]'), marker)
  inner.body.innerHTML = '<div class="question-item"><div class="question-name">新题目</div></div>'
  await waitForNewQuestions(document, 1)
  assertPreviewLayout(document, 4)
  assert.match(rows()[0].textContent, /2的平方是多少/)
  document.querySelector('.ze-export-replace').click()
  await waitFor(document, () => rows().length === 1 && rows()[0].textContent.includes('新题目'))
  assertPreviewLayout(document, 1)
  assert.equal(document.querySelector('.ze-preview-count [role="slider"]'), null)
  assert.ok(document.querySelector('.ze-export'))
  inner.querySelector('.question-name').textContent = '仅待确认的另一道题'
  await waitForNewQuestions(document, 1)
  frame.remove()
  await waitFor(document, () => !document.querySelector('.ze-export-merge') &&
    document.querySelector('.ze-export')?.disabled === false)
  assertPreviewLayout(document, 1)
  assert.match(rows()[0].textContent, /新题目/)
  assert.doesNotMatch(document.querySelector('.ze-sidebar').textContent, /仅待确认的另一道题/)
  assert.match(document.querySelector('.ze-export').textContent, /1\s*题/)
  dispose()
})
