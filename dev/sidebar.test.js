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
  const bar = preview.querySelector('.ze-preview-bar')
  assert.equal(bar.firstElementChild, bar.querySelector('.ze-preview-count'))
  assert.doesNotMatch(bar.textContent, /题目清单/)
  assert.equal(preview.querySelectorAll('.ze-question-sort').length, 1)
  assert.equal(bar.lastElementChild, preview.querySelector('.ze-question-sort'))
  assert.equal(bar.lastElementChild.textContent, '排序')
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

function setupQuestionSlider(window) {
  const { document } = window
  const slider = document.querySelector('.ze-preview-count [role="slider"]')
  assert.ok(slider)
  const checkNumber = expected => assertQuestionNumber(document, 4, expected)
  const cards = [...document.querySelectorAll('.ze-preview-item')]
  const view = document.querySelector('.ze-view')
  // 第二题初始已完整可见，第三、四题在下方。模拟浏览器在内容末尾限制滚动距离。
  const bar = document.querySelector('.ze-preview-bar')
  Object.defineProperty(bar, 'offsetHeight', { value: 40 })
  bar.getBoundingClientRect = () => new window.DOMRect(0, 100, 260, 40)
  view.getBoundingClientRect = () => new window.DOMRect(0, 100, 260, 420)
  cards.forEach((card, index) => {
    card.getBoundingClientRect = () => new window.DOMRect(0, 210 + 200 * index - view.scrollTop, 260, 100)
  })
  let top = 0, scrollWrites = 0
  Object.defineProperties(view, {
    clientHeight: { configurable: true, value: 420 },
    scrollHeight: { configurable: true, value: 840 },
    scrollTop: {
      configurable: true,
      get: () => top,
      set(value) {
        top = Math.min(view.scrollHeight - view.clientHeight, Math.max(0, value))
        scrollWrites++
      },
    },
  })
  // jsdom 没有指针捕获。移出题数区域后，事件仍由捕获它的元素接收。
  let captured
  slider.setPointerCapture = id => { captured = id }
  slider.hasPointerCapture = id => captured === id
  slider.releasePointerCapture = () => { captured = undefined }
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

  return { slider, view, cards, bar, pointer, press, checkNumber, writes: () => scrollWrites, capture: () => captured }
}

async function checkQuestionSlider(window) {
  const { document } = window
  const { slider, view, cards, bar, pointer, press, checkNumber, writes, capture } = setupQuestionSlider(window)
  checkNumber(1)
  await pointer('pointerdown', 120)
  await pointer('pointerup', 121)
  assert.equal(document.querySelector('.ze-preview-item.is-target'), null)
  assert.equal(writes(), 0)
  await pointer('pointerdown', 120)
  await pointer('pointermove', 145)
  checkNumber(2)
  assert.equal(cards[1].getBoundingClientRect().top, bar.getBoundingClientRect().bottom + 8)
  assert.equal(document.querySelector('.ze-preview-item.is-target'), cards[1])
  await pointer('pointermove', 146)
  assert.equal(writes(), 1)
  await pointer('pointermove', 210)
  checkNumber(4)
  assert.equal(view.scrollTop, 420)
  assert.equal(document.querySelector('.ze-preview-item.is-target'), cards[3])
  await pointer('pointerup', 210)
  assert.equal(writes(), 2)
  assert.equal(document.querySelector('.ze-preview-item.is-target'), cards[3])
  const afterJump = view.scrollTop
  assert.ok(afterJump > 0)
  checkNumber(4)
  await pointer('pointerdown', 210)
  await pointer('pointermove', 120)
  checkNumber(1)
  assert.equal(view.scrollTop, 0)
  await pointer('pointercancel', 120)
  checkNumber(4)
  assert.equal(view.scrollTop, afterJump)
  assert.equal(document.querySelectorAll('.ze-preview-item').length, 4)
  slider.focus()
  await press('Home', 1)
  await press('ArrowRight', 2)
  await press('End', 4)
  await press('ArrowLeft', 3)
  view.dispatchEvent(new window.Event('scroll'))
  await delay(0)
  checkNumber(3)
  for (const [offset, current] of [[200, 2], [420, 4], [0, 1], [191, 2]]) {
    view.scrollTop = offset
    view.dispatchEvent(new window.Event('scroll'))
    await delay(0)
    checkNumber(current)
  }
  // 取消时还原手动滚动到的具体位置，松手及后续滚动事件不能再次跳转。
  await pointer('pointerdown', 120)
  await pointer('pointermove', 210)
  checkNumber(4)
  await press('Escape', 2)
  assert.equal(capture(), undefined)
  await pointer('pointerup', 210)
  view.dispatchEvent(new window.Event('scroll'))
  await delay(0)
  checkNumber(2)
  assert.equal(view.scrollTop, 191)
  assert.equal(document.querySelector('.ze-preview-item.is-target'), null)
  await pointer('pointerdown', 120)
  await pointer('pointerup', 95)
  checkNumber(1)
  assert.equal(view.scrollTop, 0)
  delete view.scrollTop
  delete view.getBoundingClientRect
}

test('题号定位逐帧跟随，反向拖动、手动滚动、取消和切页都不会被旧动画拉回', async t => {
  const { window } = new JSDOM(homework, {
    url: 'https://mooc1.chaoxing.com/work/view?courseId=1&workId=2',
    runScripts: 'outside-only', virtualConsole: new VirtualConsole(),
  })
  const { document } = window
  let dispose
  t.after(() => { dispose?.(); window.close() })
  window.__zerrorOnDispose = fn => { dispose = fn }
  const preference = { matches: false }
  window.matchMedia = query => query.includes('reduced-motion') ? preference : {
    matches: false, addEventListener() {}, removeEventListener() {},
  }
  window.eval(code)
  await addFirstBatch(document, 4)
  const { view, cards, bar, pointer, press, checkNumber } = setupQuestionSlider(window)
  // 用同一时钟推进动画，检查松手后的中间帧不会把所选题号改成途经的题号。
  let time = 0, serial = 0
  const frames = new Map()
  window.performance.now = () => time
  window.requestAnimationFrame = cb => { frames.set(++serial, cb); return serial }
  window.cancelAnimationFrame = id => frames.delete(id)
  function frame(elapsed) {
    assert.equal(frames.size, 1)
    const [[id, cb]] = frames
    frames.delete(id)
    cb(time += elapsed)
    view.dispatchEvent(new window.Event('scroll'))
    return view.scrollTop
  }
  await pointer('pointerdown', 120)
  await pointer('pointermove', 145)
  await pointer('pointermove', 210)
  checkNumber(4)
  const middle = frame(60)
  assert.ok(middle > 0 && middle < 420)
  await pointer('pointermove', 145)
  checkNumber(2)
  assert.equal(view.scrollTop, middle)
  await pointer('pointerup', 145)
  const reverse = frame(30)
  assert.ok(reverse < middle && reverse > 262)
  checkNumber(2)
  frame(180)
  assert.equal(frames.size, 0)
  assert.equal(cards[1].getBoundingClientRect().top, bar.getBoundingClientRect().bottom + 8)
  checkNumber(2)

  await pointer('pointerdown', 120)
  await pointer('pointermove', 210)
  assert.ok(frame(40) > 262)
  await press('Escape', 2)
  assert.equal(frames.size, 0)
  assert.equal(view.scrollTop, 262)
  await press('End', 4)
  frame(40)
  checkNumber(4)
  view.scrollTop = 0
  view.dispatchEvent(new window.Event('scroll'))
  await delay(0)
  assert.equal(frames.size, 0)
  checkNumber(1)

  preference.matches = true
  await press('End', 4)
  assert.equal(view.scrollTop, 420)
  assert.equal(frames.size, 0)
  preference.matches = false
  await press('Home', 1)
  assert.ok(frame(30) > 0)
  document.querySelector('.ze-nav button[aria-label="校园题库"]').click()
  await waitFor(document, () => !document.querySelector('.ze-preview'))
  assert.equal(frames.size, 0)
  assert.equal(view.scrollTop, 0)
})

async function chooseQuestionAction(document, number, action) {
  const trigger = document.querySelectorAll('.ze-question-more')[number - 1]
  trigger.click()
  await delay(0)
  const menu = document.getElementById(trigger.getAttribute('aria-controls'))
  assert.equal(menu.getAttribute('aria-label'), '第 ' + number + ' 题操作')
  menu.querySelector('.ze-question-' + action).click()
  await delay(0)
  assert.equal(document.querySelector('.ze-question-menu'), null)
}

test('从题型右侧的更多菜单编辑题目，取消与校验不写入，保存后可撤销', async t => {
  const { window } = new JSDOM(homework, {
    url: 'https://mooc1.chaoxing.com/work/view',
    runScripts: 'outside-only', virtualConsole: new VirtualConsole(),
  })
  const { document } = window
  const by = selector => document.querySelector(selector)
  const writes = []
  let dispose
  t.after(() => { dispose?.(); window.close() })
  Object.defineProperty(window.HTMLElement.prototype, 'innerText', { get() { return this.textContent } })
  window.__zerrorOnDispose = fn => { dispose = fn }
  window.GM_getValue = () => writes.at(-1)
  window.GM_setValue = (_, raw) => writes.push(raw)
  window.eval(code)
  await addFirstBatch(document, 4)
  const more = by('.ze-preview-meta .ze-question-more')
  assert.equal(document.querySelectorAll('.ze-preview-meta button').length, 4)
  assert.equal(by('.ze-question-edit, .ze-question-remove'), null)
  assert.equal(more.parentElement, by('.ze-preview-meta').lastElementChild)
  assert.equal(more.getAttribute('aria-label'), '第 1 题的更多操作')
  assert.equal(more.getAttribute('aria-haspopup'), 'menu')
  assert.equal(more.getAttribute('aria-expanded'), 'false')
  assert.equal(more.textContent.trim(), '')
  assert.ok(more.querySelector('svg[aria-hidden="true"] path[fill="currentColor"][stroke="none"]'))
  async function click(button) { button.click(); await delay(0) }
  function fill(field, value) {
    field.value = value
    field.dispatchEvent(new window.Event(field.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }))
  }
  await chooseQuestionAction(document, 1, 'edit')
  const title = by('.ze-edit-title')
  assert.equal(document.activeElement, title)
  assert.equal(title.value, '2的平方是多少？')
  assert.equal(by('.ze-dialog [aria-label="选项 C"]').value, '4')
  assert.ok(by('.ze-view').hasAttribute('inert'))
  fill(title, '丢弃的草稿')
  title.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  await delay(0)
  assert.equal(by('.ze-dialog'), null)
  assert.equal(document.activeElement, more)
  assert.equal(by('.ze-preview-title').textContent, '2的平方是多少？')
  await chooseQuestionAction(document, 1, 'edit')
  fill(by('.ze-edit-title'), ' ')
  await click(by('.ze-question-save'))
  assert.match(by('.ze-question-dialog [role="alert"]').textContent, /题干/)
  assert.equal(writes.length, 1)
  fill(by('.ze-edit-title'), '选出 <b>偶数</b>')
  fill(by('.ze-edit-type select'), 'multiple_choice')
  await click(by('.ze-edit-heading button'))
  assert.equal(document.activeElement, by('[aria-label="选项 D"]'))
  fill(by('[aria-label="选项 D"]'), '6')
  fill(by('.ze-edit-answer'), 'ACD')
  await click(by('.ze-question-save'))
  assert.equal(by('.ze-question-dialog, .ze-export-merge'), null)
  assert.equal(writes.length, 2)
  assert.match(by('.ze-preview-meta').textContent, /多选题/)
  assert.equal(by('.ze-preview-title').textContent, '选出 <b>偶数</b>')
  assert.equal(by('.ze-preview-title b'), null)
  assert.equal(by('.ze-preview-answer strong').textContent, 'ACD')
  assert.equal(by('main .mark_name').textContent, '单选题2的平方是多少？')
  assert.deepEqual(JSON.parse(writes[1]).items[0].options, ['2', '3', '4', '6'])
  await click(by('.ze-export-notice button'))
  assert.equal(writes.length, 3)
  assert.equal(by('.ze-preview-title').textContent, '2的平方是多少？')
  assert.equal(document.activeElement, more)
  // 站点有时直接使用选项文字作为答案，清空并重输该选项仍保持关联。
  await chooseQuestionAction(document, 1, 'edit')
  fill(by('.ze-edit-answer'), '4')
  const option = by('[aria-label="选项 C"]')
  option.focus()
  fill(option, '')
  fill(option, '四')
  await delay(0)
  assert.equal(by('.ze-edit-answer').value, '四')
  option.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true }))
  await delay(0)
  assert.equal(by('.ze-question-dialog'), null)
  assert.equal(by('.ze-preview-answer strong').textContent, '四')
})

async function openSortList(t) {
  const { window } = new JSDOM(homework, {
    url: 'https://mooc1.chaoxing.com/work/view',
    runScripts: 'outside-only', virtualConsole: new VirtualConsole(),
  })
  const { document } = window
  const by = selector => document.querySelector(selector)
  const writes = []
  let dispose, current, listener
  t.after(() => { dispose?.(); window.close() })
  Object.defineProperty(window.HTMLElement.prototype, 'innerText', { get() { return this.textContent } })
  window.__zerrorOnDispose = fn => { dispose = fn }
  window.GM_getValue = (key, fallback) => key === listKey ? current : fallback
  window.GM_setValue = (key, raw) => {
    assert.equal(key, listKey)
    current = raw
    writes.push(JSON.parse(raw))
  }
  window.GM_addValueChangeListener = (key, fn) => {
    if (key === listKey) listener = fn
    return 0
  }
  window.eval(code)
  await addFirstBatch(document, 4)
  const { view, checkNumber } = setupQuestionSlider(window)
  const titles = (selector = '.ze-sort-title') => [...document.querySelectorAll(selector)].map(el => el.textContent)
  const original = titles('.ze-preview-title')
  async function click(button) { button.click(); await delay(0) }
  await click(by('.ze-preview-bar .ze-question-sort'))
  const rows = [...document.querySelectorAll('.ze-sort-row')]
  by('.ze-sort-bar').getBoundingClientRect = () => new window.DOMRect(0, 100, 260, 44)
  let captured
  rows.forEach((row, index) => {
    row.getBoundingClientRect = () => new window.DOMRect(0, 152 + 52 * index - view.scrollTop, 260, 44)
    row.setPointerCapture = id => { captured = id }
    row.hasPointerCapture = id => captured === id
    row.releasePointerCapture = () => { captured = null }
  })
  function pointer(type, y, row = rows[0], x = 140) {
    const event = new window.MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y })
    row.dispatchEvent(Object.assign(event, { pointerId: 2, isPrimary: true }))
  }
  async function key(key) {
    document.activeElement.dispatchEvent(new window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
    await delay(0)
  }
  async function remote(items) {
    const previous = current
    current = JSON.stringify({ schema: 2, id: 'other', items })
    listener(listKey, previous, current, true)
    await delay(0)
  }
  return { window, document, by, view, titles, original, rows, writes, pointer, click, key, checkNumber, remote }
}

test('每题只有一个三点按钮，菜单互斥，键盘、点击外部、滚动与跨页更新均可收起', async t => {
  const { window, document, by, view, writes, click, key, remote } = await openSortList(t)
  await click(by('.ze-sort-done'))
  const [first, second] = document.querySelectorAll('.ze-question-more')
  const menu = () => by('.ze-question-menu[role="menu"]')
  await click(first)
  assert.equal(first.getAttribute('aria-expanded'), 'true')
  assert.equal(menu().id, first.getAttribute('aria-controls'))
  assert.deepEqual([...menu().querySelectorAll('[role="menuitem"]')].map(b => b.textContent), ['编辑', '删除'])
  assert.equal(document.activeElement, by('.ze-question-edit'))
  await key('ArrowDown')
  assert.equal(document.activeElement, by('.ze-question-remove'))
  await key('Escape')
  assert.equal(menu(), null)
  assert.equal(document.activeElement, first)
  await key('ArrowUp')
  assert.equal(document.activeElement, by('.ze-question-remove'))
  await key('Home')
  assert.equal(document.activeElement, by('.ze-question-edit'))
  await click(second)
  assert.equal(document.querySelectorAll('.ze-question-menu').length, 1)
  assert.equal(first.getAttribute('aria-expanded'), 'false')
  assert.equal(second.getAttribute('aria-expanded'), 'true')
  await click(second)
  assert.equal(menu(), null)
  await click(second)
  by('main').dispatchEvent(new window.MouseEvent('pointerdown', { bubbles: true }))
  await delay(0)
  assert.equal(menu(), null)
  await click(first)
  view.dispatchEvent(new window.Event('scroll'))
  await delay(0)
  assert.equal(menu(), null)
  await click(first)
  const stale = by('.ze-question-remove')
  await remote(writes[0].items.slice().reverse())
  assert.equal(menu(), null)
  await click(stale)
  assert.equal(writes.length, 1)
  assert.equal(by('.ze-preview-title').textContent, writes[0].items[3].title)
})

test('删除单题后仅其原题可拖回，取消不写入，松手按插入线排序，末题删除后仍可撤销', async t => {
  const { window, document, by, writes, click, titles, original } = await openSortList(t)
  await click(by('.ze-sort-done'))
  const source = by('.questionLi:nth-child(2) .mark_name')
  const handle = () => by('[data-zerror-question="return"]')
  const current = () => titles('.ze-preview-title')
  const undo = () => click(by('.ze-export-notice button'))
  assert.equal(handle(), null)
  await chooseQuestionAction(document, 2, 'remove')
  assert.deepEqual(current(), [original[0], original[2], original[3]])
  assert.equal(by('.ze-export-merge'), null)
  assert.match(by('.ze-export').textContent, /3 题/)
  assert.equal(handle().parentElement, source)
  assert.equal(handle().draggable, true)
  assert.equal(source.draggable, true)
  assert.equal(document.querySelectorAll('[data-ze-returnable]').length, 1)
  assert.equal(writes.length, 2)
  const data = new Map()
  const dataTransfer = {
    get types() { return [...data.keys()] },
    setData: (key, value) => data.set(key, value), getData: key => data.get(key),
  }
  function fire(target, type, y = 0) {
    const event = new window.MouseEvent(type, { clientY: y, bubbles: true, cancelable: true })
    target.dispatchEvent(Object.assign(event, { dataTransfer }))
    return event.defaultPrevented
  }
  const sidebar = by('.ze-sidebar')
  const cards = [...document.querySelectorAll('.ze-preview-item')]
  cards.forEach((card, i) => { card.getBoundingClientRect = () => new window.DOMRect(0, i * 100, 260, 90) })
  assert.equal(fire(sidebar, 'dragover'), false)
  fire(handle(), 'dragstart')
  assert.doesNotMatch(JSON.stringify([...data]), /偶数|AC/)
  assert.equal(fire(sidebar, 'dragover', 20), true)
  await delay(0)
  assert.ok(by('.ze-preview-item:first-child[data-drop="before"]'))
  fire(handle(), 'dragend')
  await delay(0)
  assert.equal(by('[data-drop]'), null)
  assert.equal(fire(sidebar, 'drop'), false)
  assert.equal(writes.length, 2)
  fire(source, 'dragstart')
  fire(sidebar, 'dragover', 195)
  await delay(0)
  assert.ok(by('.ze-preview-item:nth-child(3)[data-drop="before"]'))
  assert.match(by('.ze-return-hint').textContent, /第 3 题/)
  assert.equal(fire(sidebar, 'drop', 195), true)
  await delay(0)
  assert.equal(writes.length, 3)
  assert.deepEqual(current(), [original[0], original[2], original[1], original[3]])
  assert.equal(handle(), null)
  assert.equal(source.hasAttribute('draggable'), false)
  await undo()
  await click(handle())
  assert.deepEqual(current(), original)
  for (let i = 0; i < 4; i++) await chooseQuestionAction(document, 1, 'remove')
  assertEmptyList(document)
  assert.equal(document.activeElement, by('.ze-export-notice button'))
  assert.equal(document.querySelectorAll('[data-zerror-question="return"]').length, 4)
  await undo()
  assert.deepEqual(current(), [original[3]])
  await chooseQuestionAction(document, 1, 'remove')
  fire(handle(), 'dragstart')
  assert.equal(fire(sidebar, 'dragover'), true)
  await delay(0)
  assert.match(by('.ze-return-hint').textContent, /加入清单/)
  fire(sidebar, 'drop')
  await delay(0)
  assert.deepEqual(current(), [original[0]])
})

test('顶部排序按钮从当前题进入，完成后恢复题号和按钮焦点，只有一题时禁用', async t => {
  const { document, by, writes, click, checkNumber, remote, key } = await openSortList(t)
  await click(by('.ze-sort-done'))
  assertPreviewLayout(document, 4)
  by('.ze-locate').focus()
  await key('End')
  await key('ArrowLeft')
  checkNumber(3)
  await click(by('.ze-question-sort'))
  assert.equal(document.activeElement, by('.ze-sort-row.is-selected'))
  assert.equal(by('.ze-sort-row.is-selected .ze-sort-number').textContent, '3.')
  await click(by('.ze-sort-done'))
  checkNumber(3)
  assert.equal(document.activeElement, by('.ze-preview-bar .ze-question-sort'))
  await remote(writes[0].items.slice(0, 1))
  assertPreviewLayout(document, 1)
  assert.equal(by('.ze-question-sort').disabled, true)
  assert.equal(by('.ze-question-more').disabled, false)
  await click(by('.ze-question-sort'))
  assert.equal(by('.ze-sort-list'), null)
  assert.equal(writes.length, 1)
})

test('单行排序只显示题干，拖动时动态让位，松手保存一次，可连续拖放、撤销并回到题卡', async t => {
  const { document, by, titles, original, rows, writes, pointer, click, checkNumber } = await openSortList(t)
  assert.deepEqual(titles(), original)
  assert.equal(by('.ze-preview-item, .ze-dialog, .ze-metrics, .ze-export, .ze-upload-open'), null)
  assert.equal(by('.ze-preview-meta, .ze-preview-options, .ze-preview-answer, .ze-question-more, .ze-question-sort'), null)
  assert.equal(document.activeElement, rows[0])
  pointer('pointerdown', 174)
  pointer('pointermove', 177)
  await delay(0)
  assert.equal(by('.is-moving'), null)
  pointer('pointermove', 278)
  await delay(0)
  assert.equal(by('.is-moving'), rows[0])
  assert.equal(rows[1].dataset.shift, '-1')
  assert.deepEqual(titles('.ze-sort-number'), ['3.', '1.', '2.', '4.'])
  assert.deepEqual(titles(), original)
  assert.equal(writes.length, 1)
  pointer('pointerup', 330)
  await delay(0)
  const moved = [...original.slice(1), original[0]]
  assert.deepEqual(titles(), moved)
  assert.deepEqual(writes[1].items.map(q => q.title), moved)
  assert.equal(writes.length, 2)
  assert.equal(by('.is-moving, [data-shift]'), null)
  assert.equal(document.activeElement, rows[3])
  pointer('pointerdown', 330, rows[3])
  pointer('pointerup', 226, rows[3])
  await delay(0)
  assert.deepEqual(titles(), [original[1], original[0], ...original.slice(2)])
  await click(by('.ze-sort-undo'))
  assert.deepEqual(titles(), moved)
  assert.equal(document.activeElement, rows[3])
  await click(by('.ze-sort-done'))
  assertPreviewLayout(document, 4)
  assert.deepEqual(titles('.ze-preview-title'), moved)
  checkNumber(4)
  assert.equal(document.activeElement, by('.ze-preview-bar .ze-question-sort'))
  assert.equal(writes.length, 4)
  assert.ok(by('.ze-export') && by('.ze-upload-open'))
})

test('排序压平题干换行，图片链接、选项和材料小题不占额外一行，退出后恢复原题', async t => {
  const { by, titles, writes, remote, click } = await openSortList(t)
  const src = 'https://p.ananas.chaoxing.com/ananas/latex/example.png'
  const [first, second, third] = writes[0].items
  const title = '第一行\n第二行\t' + src
  await remote([{ ...first, title, imageUrls: [src] }, { ...second, title: '材料题干', children: [third] }])
  assert.deepEqual(titles(), ['第一行 第二行 【公式】', '材料题干'])
  assert.equal(by('.ze-sort-row').title, '第一行 第二行 【公式】')
  assert.doesNotMatch(by('.ze-sort-list').textContent, /https:|圆周率|暂无答案/)
  await click(by('.ze-sort-done'))
  assert.match(by('.ze-preview-title').textContent, /第一行\n第二行/)
  assert.equal(titles('.ze-preview-title')[2], third.title)
  assert.equal(writes.length, 1)
})

test('排序时停在边缘继续滚动，取消、移出侧栏、外部更新都不会写入过期顺序', async t => {
  const { window, by, view, titles, original, rows, writes, pointer, key, remote } = await openSortList(t)
  let frame
  window.requestAnimationFrame = cb => { frame = cb; return 1 }
  window.cancelAnimationFrame = () => { frame = null }
  pointer('pointerdown', 174)
  pointer('pointermove', 517)
  frame(0)
  const after = view.scrollTop
  frame(16)
  assert.ok(after > 0 && view.scrollTop > after)
  await key('Escape')
  assert.equal(frame, null)
  assert.equal(view.scrollTop, 0)
  assert.deepEqual(titles(), original)
  pointer('pointerdown', 174)
  pointer('pointermove', 278)
  pointer('pointerup', 278, rows[0], -20)
  pointer('pointerdown', 174)
  pointer('pointermove', 278)
  pointer('pointercancel', 278)
  await delay(0)
  assert.deepEqual(titles(), original)
  assert.equal(by('.is-moving'), null)
  pointer('pointerdown', 174)
  pointer('pointermove', 278)
  await remote([...writes[0].items].reverse())
  pointer('pointerup', 278)
  await delay(0)
  assert.equal(by('.is-moving'), null)
  assert.deepEqual(titles(), [...original].reverse())
  assert.equal(writes.length, 1)
  assert.match(by('.ze-sort [role="alert"]').textContent, /清单已更新/)
  await remote([])
  assert.equal(by('.ze-sort'), null)
  assertEmptyList(window.document)
})

test('排序键盘操作同步题号，首尾不越界，退出后撤销定位回原题', async t => {
  const { by, titles, original, rows, writes, key, click, checkNumber } = await openSortList(t)
  await key('ArrowUp')
  await key('Home')
  assert.equal(writes.length, 1)
  await key('ArrowDown')
  assert.deepEqual(titles(), [original[1], original[0], ...original.slice(2)])
  assert.equal(by('.is-selected'), rows[1])
  await key('End')
  await key('ArrowDown')
  assert.equal(writes.length, 3)
  await key('Escape')
  checkNumber(4)
  await click(by('.ze-export-notice button'))
  checkNumber(2)
  assert.deepEqual(titles('.ze-preview-title'), [original[1], original[0], ...original.slice(2)])
})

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
  assert.equal(by('.ze-title').textContent, 'ZE Script')
  assert.equal(by('.ze-sidebar').getAttribute('aria-label'), 'ZE Script')
  assert.equal(by('.ze-nav').getAttribute('aria-label'), 'ZE Script 导航')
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
    assert.equal(by('.ze-page-count, .ze-export-use-page'), null)
    assert.equal(by('.ze-export').textContent.match(/(\d+)\s*题/)?.[1], String(n))
    assert.ok(by('.ze-upload-open'))
    assert.equal(by('.ze-export-save'), null)
    assert.doesNotMatch(by('.ze-export-area').textContent, /暂存/)
  }
  const prompt = () => by('.ze-export-merge')
  function checkPageImport() {
    const count = document.querySelectorAll('main .questionLi').length
    assert.equal(by('.ze-page-count')?.textContent.replace(/\s/g, ''), `本页共${count}题`)
    const button = by('.ze-export-use-page')
    assert.equal(button?.disabled, false)
    assert.match(button.textContent, /导入本页/)
  }
  async function importPage(expected) {
    by('.ze-export-use-page').click()
    await until(() => by('.ze-export')?.disabled === false)
    checkOutput(expected.length)
    assert.deepEqual(titles(), expected)
    assert.equal(by('.ze-export-notice, .ze-export-merge'), null)
  }
  async function clearOutput() {
    const clear = by('.ze-export-clear')
    assert.match(clear.textContent, /清空/)
    assert.equal(clear.disabled, false)
    clear.click()
    await until(() => !by('.ze-export') && by('.ze-export-notice button'))
    checkPageImport()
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
  checkPageImport()
  assertEmptyList(document)
  assert.deepEqual(changes, [])
  by('.ze-export-use-page').click()
  await until(() => by('.ze-export')?.disabled === false)
  checkOutput(4)
  assert.equal(prompt(), null)
  const original = titles()

  // 清单恰好是本页 4 题，撤销倒计时内也可以直接重新导入。
  await clearOutput()
  await importPage(original)
  await clearOutput()
  await undoClear(4, false)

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
  // 原清单有 5 题。清空后立即导入只写入当前页的 2 题，撤销提示随即消失。
  await until(() => !by('.ze-export').disabled)
  const currentTitles = [original[0], '三加四等于多少？']
  await clearOutput()
  await importPage(currentTitles)
  assert.deepEqual(JSON.parse(storage.get(listKey)).items.map(q => q.title), currentTitles)

  // 仅接管此次撤销倒计时，不延长测试或改变解析的防抖时序。
  let expireUndo
  const schedule = window.setTimeout
  const timer = t.mock.method(window, 'setTimeout', (fn, ms, ...args) => {
    if (ms === 6000) expireUndo = fn
    else return schedule(fn, ms, ...args)
  })
  await clearOutput()
  timer.mock.restore()
  expireUndo()
  await until(() => !by('.ze-export-notice') && by('.ze-export-use-page'))
  checkPageImport()
  // 清空后同一页重绘不恢复旧题，不重复弹出提示。主动导入后只导出这两道题。
  by('main').outerHTML = pageThree
  await delay(350)
  assertEmptyList(document)
  assert.equal(prompt(), null)
  await importPage(currentTitles)
  downloaded = null
  by('.ze-export').click()
  await until(() => downloaded)
  const pageExport = JSON.parse(await downloaded.text())
  assert.deepEqual(pageExport.questions.map(q => q.title), titles())
  assert.deepEqual(pageExport.questions.map(q => q.title), ['2的平方是多少？', '三加四等于多少？'])
  // 宿主切换到无题页面时，清空后也不能再次导入上页的题目。
  by('main').replaceChildren()
  await until(() => by('.ze-export').disabled)
  await until(() => !by('.ze-export').disabled)
  checkOutput(2)
  by('.ze-export-clear').click()
  await until(() => by('.ze-export-notice button'))
  assert.equal(by('.ze-page-count, .ze-export-use-page'), null)
  await undoClear(2, false)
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
      // 加入、追加、删除、放回、替换、清空和撤销各写一次，收到通知后再回写会造成循环。
      if (key !== listKey || changes.length > 7) {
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

  // 在学习通删除慕课的题，原站立即可放回，重开标签仍只显示一个拖动手柄。
  await chooseQuestionAction(cx.document, 2, 'remove')
  await assertShared(combined.filter(title => title !== week))
  const handle = '[data-zerror-question="return"]'
  await mooc.until(() => mooc.by(handle))
  assert.equal(cx.by(handle), null)
  assert.equal(mooc.by('.ze-export-merge'), null)
  mooc.close()
  mooc = openMooc()
  await mooc.until(() => mooc.by(handle))
  assert.equal(mooc.document.querySelectorAll(handle).length, 1)
  assert.ok(mooc.by(handle).parentElement.textContent.includes(week))
  mooc.by(handle).click()
  await assertShared(combined)
  assert.equal(mooc.by(handle), null)
  assert.equal(changes.length, 4)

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
  assert.equal(changes.length, 7)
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
  assert.equal(reading.querySelectorAll('.ze-question-more').length, 1)
  await chooseQuestionAction(window.document, 1, 'edit')
  await waitFor(window.document, () => by('.ze-edit-answer'))
  const secondBlank = by('[aria-label="第 1 小题第 2 空"]')
  assert.equal(secondBlank.value, '3.14')
  secondBlank.value = '3.1416'
  secondBlank.dispatchEvent(new window.Event('input', { bubbles: true }))
  by('.ze-question-save').click()
  await waitFor(window.document, () => !by('.ze-question-dialog'))
  assert.match(reading.textContent, /第 2 空3\.1416.*第 2 小题/)
  assert.equal(by('.ze-export-merge'), null)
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

async function openImageViewer(t) {
  const { window } = new JSDOM('<div class="question-item"><div class="question-name">读图<img src="plot.png"></div></div>', {
    url: 'https://mooc1.chaoxing.com/quiz/stu/answerQuestion', runScripts: 'outside-only', virtualConsole: new VirtualConsole(),
  })
  const { document } = window
  const by = selector => document.querySelector(selector)
  let dispose
  t.after(() => { dispose?.(); window.close() })
  window.__zerrorOnDispose = fn => { dispose = fn }
  window.Image = class { set src(value) { if (value) queueMicrotask(() => this.onerror()) } removeAttribute() {} }
  window.HTMLDialogElement.prototype.showModal = function () { this.open = true }
  window.HTMLDialogElement.prototype.close = function () {
    if (!this.open) return
    this.open = false
    this.dispatchEvent(new window.Event('close'))
  }
  window.eval(code)
  await addFirstBatch(document, 1)
  await waitFor(document, () => by('.ze-image-preview'))
  by('.ze-image-preview').click()
  await waitFor(document, () => by('.ze-image-viewer[open]'))
  // 模拟全图 800 × 400，上下各留 100 像素。窗口中心在 (500, 350)。
  const stage = by('.ze-viewer-stage'), img = stage.querySelector('img')
  stage.getBoundingClientRect = () => new window.DOMRect(100, 50, 800, 600)
  Object.defineProperties(img, { clientWidth: { value: 800 }, clientHeight: { value: 400 } })
  img.setPointerCapture = () => {}
  function point(type, clientX, clientY, pointerId = 1) {
    const event = new window.MouseEvent(type, { clientX, clientY, bubbles: true })
    Object.assign(event, { pointerId })
    img.dispatchEvent(event)
  }
  function position() {
    const [, x, y, scale] = img.style.transform.match(/translate3d\(([^%]+)%,\s*([^%]+)%,.*scale\(([^)]+)\)/)
    return { x: Number(x) * 8, y: Number(y) * 4, scale: Number(scale) }
  }
  const ratio = by('.ze-viewer-ratio')
  const key = key => ratio.dispatchEvent(new window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
  return { by, point, position, img, ratio, key, window, document }
}

test('大图放大后定位到点击处，拖动不会误触缩小，点比例恢复全图', async t => {
  const { by, point, position, img, ratio, document } = await openImageViewer(t)
  point('click', 700, 250)
  await delay(0)
  assert.deepEqual(position(), { x: -400, y: 200, scale: 2 })
  point('pointerdown', 500, 200)
  point('pointermove', 580, 180)
  point('lostpointercapture', 580, 180)
  point('click', 580, 180)
  await delay(0)
  assert.deepEqual(position(), { x: -320, y: 180, scale: 2 })
  assert.ok(img.classList.contains('is-zoomed'))
  ratio.click()
  await delay(0)
  assert.deepEqual(position(), { x: 0, y: 0, scale: 1 })
  by('[aria-label="关闭图片"]').click()
  await waitFor(document, () => !by('.ze-image-viewer'))
})

test('加减键逐级缩放，按钮与键盘共享比例和边界', async t => {
  const { by, ratio, key, position } = await openImageViewer(t)
  const plus = by('.ze-viewer-tools [aria-label="放大"]')
  const minus = by('.ze-viewer-tools [aria-label="缩小"]')
  assert.equal(ratio.textContent, '100%')
  plus.click()
  await delay(0)
  assert.equal(ratio.textContent, '125%')
  assert.equal(key('+'), false)
  key('ArrowRight')
  await delay(0)
  assert.deepEqual(position(), { x: -64, y: 0, scale: 1.5 })
  for (let i = 0; i < 20; i++) key('=')
  await delay(0)
  assert.equal(ratio.textContent, '800%')
  assert.equal(plus.disabled, true)
  for (let i = 0; i < 20; i++) minus.click()
  await delay(0)
  assert.equal(ratio.textContent, '25%')
  assert.equal(minus.disabled, true)
  key('0')
  await delay(0)
  assert.equal(ratio.textContent, '100%')
})

test('滚轮和触控板缩放锚定宽图上的指针，阻止背景滚动', async t => {
  const { window, position, img, ratio } = await openImageViewer(t)
  for (const ctrlKey of [false, true]) {
    ratio.click()
    const wheel = new window.WheelEvent('wheel', {
      deltaY: ctrlKey ? -12 : -100, ctrlKey, clientX: 720, clientY: 275, bubbles: true, cancelable: true,
    })
    assert.equal(img.dispatchEvent(wheel), false)
    await delay(0)
    const { scale, x, y } = position()
    assert.ok(scale > 1)
    assert.ok(Math.abs(x + 220 * scale - 220) < 0.01)
    assert.ok(Math.abs(y - 75 * scale + 75) < 0.01)
  }
})

test('双指缩放后松开一指可继续平移，抬手不误触全图', async t => {
  const { point, position } = await openImageViewer(t)
  point('pointerdown', 400, 350, 1)
  point('pointerdown', 600, 350, 2)
  point('pointermove', 700, 350, 2)
  point('pointermove', 300, 350, 1)
  point('pointerup', 700, 350, 2)
  point('pointermove', 340, 370, 1)
  point('pointerup', 340, 370, 1)
  point('click', 340, 370, 1)
  await delay(0)
  const { scale, x, y } = position()
  assert.equal(scale, 2)
  assert.ok(Math.abs(x - 40) < 0.01)
  assert.ok(Math.abs(y - 20) < 0.01)
})

test('图文编辑框将原图嵌入题干、选项和答案，图片迟到不打断输入，保存后还原网址与联动答案', async t => {
  const sample = '<section class="questionLi">' +
    '<div class="mark_name"><span class="colorShallow">单选题</span>若<img src="/formula.svg" height="24">，选择图形</div>' +
    '<ul class="mark_letter"><li>A. <img src="/a.png"></li><li>B. <img src="/b.png"></li></ul>' +
    '<div class="rightAnswerContent"><img src="/b.png"></div></section>'
  const { window } = new JSDOM(sample, {
    url: 'https://mooc1.chaoxing.com/work/view', runScripts: 'outside-only', virtualConsole: new VirtualConsole(),
  })
  const { document } = window
  const by = selector => document.querySelector(selector)
  const store = new Map(), loads = []
  let dispose
  t.after(() => { dispose?.(); window.close() })
  Object.assign(window, {
    __zerrorOnDispose: fn => { dispose = fn },
    GM_getValue: (key, fallback) => store.get(key) ?? fallback,
    GM_setValue: (key, value) => store.set(key, value),
    Image: class {
      naturalWidth = 120
      naturalHeight = 48
      removeAttribute() {}
      set src(value) { loads.push(() => this.onload()) }
    },
  })
  window.HTMLCanvasElement.prototype.getContext = () => ({ drawImage() {} })
  window.HTMLCanvasElement.prototype.toDataURL = () => 'data:image/png;base64,AA=='
  window.eval(code)
  await addFirstBatch(document, 1)
  const saved = () => JSON.parse(store.get(listKey)).items[0]
  const original = saved()
  await chooseQuestionAction(document, 1, 'edit')
  await waitFor(document, () => by('.ze-edit-title img'))
  const title = by('.ze-edit-title')
  const formula = title.querySelector('img')
  assert.equal(document.activeElement, title)
  assert.equal(title.getAttribute('role'), 'textbox')
  assert.equal(by('.ze-edit-pictures'), null)
  assert.equal(document.querySelectorAll('.ze-edit-option img').length, 2)
  assert.ok(by('.ze-edit-answer img'))
  assert.doesNotMatch(by('.ze-question-fields').textContent, /【图|https:|\uFFFC/)
  // 加载前先输入一段尚未确认的中文，图片就绪后仍然使用同一文本节点。
  title.prepend('已知')
  const text = title.firstChild
  title.dispatchEvent(new window.InputEvent('input', { bubbles: true, isComposing: true }))
  for (const load of loads) load()
  await waitFor(document, () => formula.src.startsWith('data:'))
  assert.equal(title.firstChild, text)
  assert.equal(title.querySelector('img'), formula)
  assert.ok(formula.classList.contains('is-inline'))
  title.dispatchEvent(new window.CompositionEvent('compositionend', { bubbles: true }))
  formula.click()
  const selection = window.getSelection()
  assert.equal(selection.getRangeAt(0).cloneContents().querySelectorAll('img').length, 1)
  const clipboard = new Map()
  const copy = new window.Event('copy', { bubbles: true, cancelable: true })
  copy.clipboardData = { setData: (key, data) => clipboard.set(key, data) }
  title.dispatchEvent(copy)
  assert.equal(copy.defaultPrevented, true)
  assert.equal(clipboard.get('text/plain'), '【图1】')
  assert.doesNotMatch([...clipboard.values()].join(''), /https:|data:image|<img/)
  const option = by('[aria-label="选项 B"]')
  option.focus()
  option.append(' 第二幅图')
  option.dispatchEvent(new window.Event('input', { bubbles: true }))
  await delay(0)
  assert.ok(by('.ze-edit-answer img'))
  assert.match(by('.ze-edit-answer').textContent, /第二幅图/)
  by('.ze-question-save').click()
  await waitFor(document, () => !by('.ze-question-dialog'))
  const item = saved()
  assert.equal(item.title, '已知' + original.title)
  assert.deepEqual(item.imageUrls, original.imageUrls)
  assert.deepEqual(item.imageSizes, original.imageSizes)
  assert.equal(item.options[1], original.options[1] + ' 第二幅图')
  assert.deepEqual(item.answers, [item.options[1]])
  assert.doesNotMatch(store.get(listKey), /<img|\uFFFC|data:image/)
  assert.equal(document.querySelectorAll('.ze-preview-item img').length, 4)
})

test('dev:local 混合图片清单仅上传网络图题，读取失败时导出保留链接，临时图只在本机使用', async t => {
  const sample = `<main>
    <section class="questionLi">
      <div class="mark_name"><span class="colorShallow">简答题</span>网络图<img src="/image.png?key=1&amp;x=2"></div>
      <div class="rightAnswerContent">正常答案</div>
    </section>
    <section class="questionLi">
      <div class="mark_name"><span class="colorShallow">简答题</span>本地图<img src="data:image/png;base64,AA=="></div>
      <div class="rightAnswerContent">临时答案</div>
    </section>
  </main>`
  const { window } = new JSDOM(sample, {
    url: 'https://mooc1.chaoxing.com/work/view', runScripts: 'outside-only', virtualConsole: new VirtualConsole(),
  })
  const { document } = window
  const by = selector => document.querySelector(selector)
  const writes = [], blocked = [], loads = []
  const choices = setupChoices(window, blocked, writes)
  const checkExport = setupExport(window, blocked, writes)
  let dispose
  t.after(() => { dispose?.(); window.close() })
  Object.defineProperty(window.HTMLElement.prototype, 'innerText', { get() { return this.textContent } })
  Object.assign(window, {
    unsafeWindow: window, Response,
    fetch: async url => { blocked.push(url); throw new Error('禁止联网') },
    __zerrorOnDispose: fn => { dispose = fn },
    Image: class {
      naturalWidth = 80
      naturalHeight = 50
      removeAttribute() {}
      set src(value) {
        loads.push(value)
        queueMicrotask(() => value.startsWith('data:') ? this.onload() : this.onerror())
      }
    },
  })
  window.HTMLCanvasElement.prototype.getContext = () => ({ drawImage() {} })
  window.HTMLCanvasElement.prototype.toDataURL = () => 'data:image/png;base64,AA=='
  window.eval(code)
  await waitForNewQuestions(document, 2, blocked)
  assert.deepEqual(loads, [])
  await addFirstBatch(document, 2, blocked)
  await waitFor(document, () => document.querySelectorAll('.ze-image-preview img').length === 2, blocked)
  assert.deepEqual(loads, ['https://mooc1.chaoxing.com/image.png?key=1&x=2', 'data:image/png;base64,AA=='])
  await checkExport()
  assert.match(by('.ze-export-area [role="alert"]').textContent, /1 张图片未能嵌入，已保留原链接/)
  await choices.open()
  await choices.selectCourse('基础数学')
  await choices.selectPaper('随堂练习')
  const confirm = () => by('.ze-upload-dialog .ze-amber')
  await waitFor(document, () => confirm()?.disabled === false, blocked)
  assert.match(by('.ze-upload-dialog').textContent, /1 题含临时图片，上传时会跳过/)
  assert.match(confirm().textContent, /确认上传 1 题/)
  assert.deepEqual(writes, [])
  confirm().click()
  await waitFor(document, () => !by('.ze-upload-dialog'), blocked)
  assert.deepEqual(writes, ['POST'])
  assert.match(by('.ze-preview-item:first-child').textContent, /已在试卷中|已添加/)
  assert.match(by('.ze-preview-item:last-child').textContent, /仅本地导出/)
  assert.deepEqual(blocked, [])
})
