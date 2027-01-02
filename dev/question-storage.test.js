import assert from 'node:assert/strict'
import test from 'node:test'
import { effectScope, nextTick, shallowRef } from 'vue'
import { useQuestionList } from '../src/components/useQuestionList.js'
import { questionListKey } from '../src/components/useSharedQuestions.js'
import { exportQuestion } from '../src/utils/question-format.js'
import { needsUpload } from '../src/parsers/chaoxing/import.js'

const question = title => ({ title, type: 'fill_blank', answer: '1' })
const record = (id, titles, action = 'replace', parent = '') => JSON.stringify({
  id, parent, action, items: titles.map(title => exportQuestion(question(title))),
})

function sandbox(t, initial = null) {
  let raw = initial
  let listener
  let writes = 0
  let full = false
  const win = new EventTarget()
  const doc = new EventTarget()
  const api = {
    window: win, document: doc,
    GM_getValue(key) { assert.equal(key, questionListKey); return raw },
    GM_setValue(key, next) {
      assert.equal(key, questionListKey)
      if (full) throw new Error('storage full')
      const old = raw
      raw = next
      writes++
      listener(key, old, next, false)
    },
    GM_addValueChangeListener(key, callback) {
      assert.equal(key, questionListKey)
      listener = callback
      return 0
    },
    GM_removeValueChangeListener(id) { assert.equal(id, 0); listener = null },
  }
  Object.assign(globalThis, api)
  const scope = effectScope()
  const paused = shallowRef(false)
  const result = shallowRef(null)
  const list = scope.run(() => useQuestionList(result, paused))
  t.after(() => {
    scope.stop()
    for (const key of Object.keys(api)) delete globalThis[key]
    assert.equal(listener, null)
  })
  return {
    list, paused,
    async parse(title) { result.value = { questions: [typeof title === 'string' ? question(title) : title] }; await nextTick() },
    titles: () => list.items.map(item => item.title),
    set full(value) { full = value },
    get writes() { return writes },
    get raw() { return raw },
    change(next, notify = true) {
      const old = raw
      raw = next
      if (notify) listener(questionListKey, old, next, true)
    },
  }
}

test('删除、拖回只写一次，保存失败或其他页改变清单时不误删、不覆盖', async t => {
  const s = sandbox(t, record('a', ['甲', '乙']))
  await s.parse('乙')
  const original = s.list.items
  s.full = true
  assert.equal(s.list.remove(original, 1), false)
  assert.equal(s.list.items, original)
  assert.equal(s.list.returnable.length, 0)
  assert.equal(s.list.undo, null)
  s.full = false
  s.change(record('b', ['乙', '甲'], 'move'), false)
  assert.equal(s.list.remove(original, 1), false)
  assert.deepEqual(s.titles(), ['乙', '甲'])
  assert.equal(s.list.remove(s.list.items, 0), true)
  const deleted = s.raw
  assert.doesNotMatch(deleted, /乙/)
  assert.equal(s.writes, 1)
  const entry = s.list.returnable[0]
  s.full = true
  assert.equal(s.list.putBack(s.list.items, entry, 1), null)
  assert.deepEqual(s.titles(), ['甲'])
  s.full = false
  s.change(record('c', ['甲', '丙']), false)
  assert.equal(s.list.putBack(s.list.items, entry, 1), null)
  assert.deepEqual(s.titles(), ['甲', '丙'])
  assert.equal(s.list.undo, null)
  s.change(deleted)
  assert.equal(s.list.added, 0)
  assert.equal(s.list.returnable.length, 1)
  assert.equal(s.list.putBack(s.list.items, s.list.returnable[0], 1), 1)
  assert.deepEqual(s.titles(), ['甲', '乙'])
  assert.equal(s.writes, 2)
  assert.equal(JSON.parse(s.raw).removed, undefined)
})

test('同一版本并发追加取并集，延迟通知、焦点恢复和清空不会回写旧题', async t => {
  const s = sandbox(t)
  await s.parse('甲')
  s.list.decide('append')
  const local = JSON.parse(s.raw)
  s.change(record('z', ['乙'], 'append', local.parent))
  assert.deepEqual(s.titles(), ['甲', '乙'])
  assert.equal(s.writes, 2)
  assert.equal(JSON.parse(s.raw).action, 'merge')
  window.dispatchEvent(new Event('focus'))
  assert.equal(s.writes, 2)
  s.change(record('c', [], 'clear'), false)
  document.dispatchEvent(new Event('visibilitychange'))
  assert.deepEqual(s.titles(), [])
  assert.equal(s.list.added, 0)
  assert.equal(s.list.returnable.length, 1)
  assert.equal(s.writes, 2)
})

test('其他站点清空时，未加入过的原题不显示放回入口', async t => {
  const s = sandbox(t, record('a', ['甲']))
  await s.parse('乙')
  s.change(record('b', [], 'clear'))
  assert.equal(s.list.added, 0)
  assert.equal(s.list.returnable.length, 0)
  assert.equal(s.list.canAddPage, true)
  s.change(record('c', ['甲'], 'restore'))
  assert.equal(s.list.added, 1)
})

test('旧页面不会清空或撤销其他页刚保存的题目，追加先合并最新值', async t => {
  const s = sandbox(t, record('1', ['甲']))
  await s.parse('丙')
  s.change(record('2', ['甲', '乙'], 'append', '1'), false)
  s.list.decide('append')
  assert.deepEqual(s.titles(), ['甲', '乙', '丙'])
  assert.ok(s.list.undo)
  s.change(record('3', ['丁']), false)
  s.list.restore()
  assert.deepEqual(s.titles(), ['丁'])
  assert.equal(s.list.undo, null)
  s.change(record('4', ['戊']), false)
  s.list.decide('clear')
  assert.deepEqual(s.titles(), ['戊'])
  assert.equal(s.writes, 1)
})

test('上传中只处理本次确认的快照，结束后立即显示其他页面最新一次修改', async t => {
  const s = sandbox(t, record('1', ['甲']))
  s.paused.value = true
  await nextTick()
  s.change(record('2', ['乙']))
  s.change(record('3', ['丙']))
  assert.deepEqual(s.titles(), ['甲'])
  s.paused.value = false
  await nextTick()
  assert.deepEqual(s.titles(), ['丙'])
  assert.equal(s.writes, 0)
})

test('修改与排序同步到其他标签页，刷新后仍认得原题，新答案版本仍可加入', async t => {
  const s = sandbox(t, record('start', ['甲', '乙']))
  await s.parse('甲')
  s.list.edit(s.list.items, 0, exportQuestion(question('改写的甲')))
  s.list.move(s.list.items, 0, 1)
  s.list.edit(s.list.items, 1, exportQuestion(question('定稿的甲')))
  assert.deepEqual(s.titles(), ['乙', '定稿的甲'])
  assert.equal(s.list.added, 0)
  const saved = JSON.parse(s.raw)
  assert.equal(saved.items[1].sourceId.length, 32)
  s.change(record('clear', [], 'clear'))
  s.change(JSON.stringify({ ...saved, id: 'reload' }))
  assert.deepEqual(s.titles(), ['乙', '定稿的甲'])
  assert.equal(s.list.available, 0)
  assert.equal(s.list.uploadItems[1].title, '定稿的甲')
  await s.parse({ ...question('甲'), answer: '2' })
  assert.equal(s.list.added, 1)
  assert.equal(s.writes, 3)
})

test('编辑时其他页改了顺序或追加新题可继续保存，原题被改或清空后不能覆盖', t => {
  const s = sandbox(t, record('start', ['甲', '乙']))
  const opened = s.list.items
  const changed = exportQuestion(question('改写的甲'))
  s.change(record('moved', ['乙', '丙', '甲'], 'move'), false)
  assert.deepEqual(s.list.edit(opened, 0, changed), { index: 2 })
  assert.deepEqual(s.titles(), ['乙', '丙', '改写的甲'])
  s.list.restore()
  assert.deepEqual(s.titles(), ['乙', '丙', '甲'])
  const next = s.list.items
  s.change(record('another', ['乙', '丙', '另一份修改'], 'edit'), false)
  assert.match(s.list.edit(next, 2, changed).error, /已被修改/)
  assert.deepEqual(s.titles(), ['乙', '丙', '另一份修改'])
  assert.match(s.list.move(next, 2, 1).error, /清单已更新/)
  s.change(record('clear', [], 'clear'))
  assert.match(s.list.edit(next, 2, changed).error, /移除/)
  assert.equal(s.writes, 2)
  assert.deepEqual(s.titles(), [])
})

test('保存失败和上传期间都不会应用未写入的顺序或编辑，重试后只写一次', t => {
  const s = sandbox(t, record('start', ['甲', '乙']))
  const snapshot = s.list.items
  const changed = exportQuestion(question('改写的甲'))
  s.full = true
  assert.match(s.list.move(snapshot, 0, 1).error, /保存失败/)
  assert.match(s.list.edit(snapshot, 0, changed).error, /保存失败/)
  s.full = false
  s.paused.value = true
  assert.ok(s.list.edit(snapshot, 0, changed).error)
  assert.ok(s.list.move(snapshot, 1, 0).error)
  assert.equal(s.list.undo, null)
  assert.equal(s.list.items, snapshot)
  assert.equal(s.writes, 0)
  s.paused.value = false
  s.list.edit(snapshot, 0, changed)
  assert.equal(s.writes, 1)
  assert.equal(s.list.syncError, '')
  assert.deepEqual(s.titles(), ['改写的甲', '乙'])
})

test('跨站读取保留原图地址且恢复上传字段，拒绝无关或不可用于图片的地址', async t => {
  const src = 'https://img.invalid/fig/?size=2&key=a,b'
  const image = { ...question('观察 ' + src), options: [src], answer: src, imageUrls: [src] }
  const snapshot = (id, q) => JSON.stringify({ id, items: [exportQuestion(q)] })
  const s = sandbox(t, snapshot('1', image))
  await s.parse('下一页')
  assert.deepEqual(s.list.uploadItems[0], { ...image, children: [] })
  assert.equal(s.list.readFailed, false)
  s.change(snapshot('2', { ...image, imageUrls: ['https://other.invalid/'] }))
  assert.equal(s.list.readFailed, true)
  s.change(snapshot('3', { ...image, title: '[本地图1]', imageUrls: ['javascript:void(0)'] }))
  assert.equal(s.list.readFailed, true)
  assert.equal(s.list.items[0].title, image.title)
})

test('旧清单只还原学习平台的常见图片，保留原题和普通链接，不回写存储', t => {
  const url = 'https://p.ananas.chaoxing.com/star3/origin/fig'
  const text = '观察' + url + '可知'
  const s = sandbox(t, record('old', [text, 'https://img.invalid/fig.svg', 'https://mooc1.chaoxing.com/course']))
  assert.equal(s.list.items[0].title, text)
  assert.deepEqual(s.list.items[0].imageUrls, [url])
  assert.equal(s.list.items[1].imageUrls, undefined)
  assert.equal(s.list.items[2].imageUrls, undefined)
  assert.equal(s.writes, 0)
  const next = JSON.parse(record('new', [text]))
  s.change(JSON.stringify({ ...next, schema: 2 }))
  assert.equal(s.list.items[0].imageUrls, undefined)
})

test('旧清单的内嵌图与临时地址不混入上传正文', t => {
  const data = 'data:image/png;base64,AA=='
  const temporary = 'blob:https://p.ananas.chaoxing.com/aa-bb-cc'
  const item = { ...question('下图' + data), options: [temporary], answer: temporary }
  const s = sandbox(t, JSON.stringify({ id: 'legacy', items: [exportQuestion(item)] }))
  const q = s.list.uploadItems[0]
  assert.equal(q.title, '下图[本地图1]')
  assert.deepEqual(q.options, ['[本地图2]'])
  assert.equal(q.answer, '[本地图2]')
  assert.deepEqual(q.imageUrls, [data, temporary])
  assert.equal(needsUpload(q, undefined, true), false)
})

test('损坏的值和写入失败都不会丢失现有清单或把未保存的题标为已加入', async t => {
  const s = sandbox(t, record('1', ['甲']))
  await s.parse('乙')
  s.full = true
  s.list.decide('append')
  assert.match(s.list.syncError, /保存失败/)
  assert.deepEqual(s.titles(), ['甲'])
  assert.equal(s.list.added, 1)
  s.full = false
  s.change('invalid')
  s.list.decide('clear')
  assert.equal(s.list.readFailed, true)
  assert.deepEqual(s.titles(), ['甲'])
  assert.equal(s.writes, 0)
  s.change(record('1', ['甲']))
  assert.equal(s.list.syncError, '')
  s.list.decide('append')
  assert.deepEqual(s.titles(), ['甲', '乙'])
})

test('共享清单回读公式排版属性，尺寸差异不重复加入，上传保留网址', async t => {
  const src = 'https://mooc1.chaoxing.com/ananas/latex/p/42?key=abc'
  const item = { ...question('若 ' + src + ' ，求 x。'), imageUrls: [src], imageSizes: [{ height: 24 }] }
  const snapshot = { schema: 2, id: 'formulas', items: [exportQuestion(item)] }
  const s = sandbox(t, JSON.stringify(snapshot))
  assert.deepEqual(s.list.items[0].imageSizes, [{ height: 24 }])
  assert.equal(s.list.uploadItems[0].title, item.title)
  const incoming = { ...item, imageSizes: [{ width: 70 }] }
  await s.parse(incoming)
  assert.equal(s.list.added, 0)
  assert.equal(s.list.items.length, 1)
  s.change(JSON.stringify({ ...snapshot, id: 'invalid', items: [{ ...snapshot.items[0], imageSizes: [{ width: '100vw' }] }] }))
  assert.equal(s.list.items[0].imageSizes, undefined)
  assert.equal(s.list.items[0].title, item.title)
})
