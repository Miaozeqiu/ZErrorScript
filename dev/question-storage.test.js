import assert from 'node:assert/strict'
import test from 'node:test'
import { effectScope, nextTick, shallowRef } from 'vue'
import { useQuestionList } from '../src/components/useQuestionList.js'
import { questionListKey } from '../src/components/useSharedQuestions.js'
import { exportQuestion } from '../src/utils/question-format.js'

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
    async parse(title) { result.value = { questions: [question(title)] }; await nextTick() },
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
  assert.equal(s.writes, 2)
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
