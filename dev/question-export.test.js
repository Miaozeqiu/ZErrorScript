import assert from 'node:assert/strict'
import test from 'node:test'
import { effectScope, nextTick, shallowRef } from 'vue'
import { useQuestionList } from '../src/components/useQuestionList.js'
import { exportQuestion } from '../src/utils/question-format.js'
import { appendQuestions, makeExport } from '../src/utils/question-export.js'

const material = exportQuestion({
  id: 'private-id', type: 'reading', title: '阅读材料', account: 'user-id', element: {},
  children: [
    { title: '选项', type: 'single_choice', options: ['第一项', '第二项'], answer: 'B' },
    { title: '填空', type: 'fill_blank', answer: '0######3.14' },
  ],
})
const empty = exportQuestion({ title: '简答', type: 'short_answer', answer: '未找到答案' })
const personal = exportQuestion({ title: '简答', type: 'short_answer', answer: '我的内容' }, true)

test('清空后可立即导入本页或撤销，同页重绘不自动恢复，换页后先询问', async t => {
  const scope = effectScope()
  t.after(() => scope.stop())
  const result = shallowRef(null)
  const list = scope.run(() => useQuestionList(result))
  const page = { questions: [{ title: '原题', type: 'fill_blank', answer: '3' }] }
  result.value = page
  await nextTick()
  list.decide('append')
  list.decide('clear')
  result.value = structuredClone(page)
  await nextTick()
  assert.equal(list.added, 0)
  assert.equal(list.pageCount, 1)
  assert.equal(list.canAddPage, true)
  assert.ok(list.undo)
  assert.deepEqual(list.items, [])
  assert.deepEqual(list.uploadItems, [])
  list.restore()
  assert.equal(list.items[0].title, '原题')
  assert.equal(list.canAddPage, false)
  list.decide('clear')
  list.decide('use-page')
  assert.equal(list.items.length, 1)
  assert.equal(list.items[0].title, '原题')
  assert.equal(list.undo, null)
  list.decide('clear')
  result.value = { questions: [{ title: '另一题', type: 'fill_blank', answer: '5' }] }
  await nextTick()
  assert.equal(list.added, 1)
  assert.equal(list.canAddPage, false)
  assert.equal(list.undo, null)
  assert.deepEqual(list.items, [])
  assert.deepEqual(list.uploadItems, [])
})

test('跨页追加材料题时保留填空顺序和作答类型，排除旧页上下文', async t => {
  const scope = effectScope()
  t.after(() => scope.stop())
  const result = shallowRef(null)
  const list = scope.run(() => useQuestionList(result))
  result.value = { personal: true, questions: [{
    title: '材料', type: 'reading', element: {}, id: 'old-id',
    children: [{ title: '数字', type: 'fill_blank', answer: '0######3.14' }],
  }] }
  await nextTick()
  list.decide('append')
  const second = { title: '下一题', type: 'true_false', answer: '对' }
  result.value = { questions: [second] }
  await nextTick()
  assert.equal(list.uploadItems.length, 1)
  assert.equal(list.uploadItems[0].children[0].answer, '0######3.14')
  assert.doesNotMatch(JSON.stringify(list.uploadItems), /old-id|element/)
  list.decide('append')
  assert.deepEqual(list.items.map(item => item.personal), [true, false])
  assert.equal(list.items[0].children[0].personal, true)
  assert.equal(list.uploadItems[1], second)
})

test('补齐材料小题的答案不询问，标准答案发生变化时询问并保留原版本', async t => {
  const scope = effectScope()
  t.after(() => scope.stop())
  const result = shallowRef(null)
  const list = scope.run(() => useQuestionList(result))
  async function parse(answer) {
    result.value = { questions: [{
      title: '阅读材料', type: 'reading',
      children: [{ title: '选项', type: 'single_choice', options: ['甲', '乙'], answer }],
    }] }
    await nextTick()
  }
  await parse('')
  assert.equal(list.items.length, 0)
  assert.equal(list.added, 1)
  list.decide('append')
  await parse('A')
  assert.equal(list.added, 0)
  assert.deepEqual(list.items[0].children[0].answers, ['A'])
  await parse('B')
  assert.equal(list.added, 1)
  assert.deepEqual(list.items[0].children[0].answers, ['A'])
  list.decide('append')
  assert.deepEqual(list.items.map(q => q.children[0].answers), [['A'], ['B']])
  assert.equal(list.added, 0)
})

test('JSON 保留题目层级和空位，排除网页节点、编号及账号字段', async () => {
  const blob = makeExport([material, empty, personal], 'json')
  const json = await blob.text()
  assert.doesNotMatch(json, /private-id|user-id|element|未找到答案/)
  const { questions } = JSON.parse(json)
  assert.deepEqual(questions[0].children[1].answers, ['0', '', '3.14'])
  assert.deepEqual(questions[1].answers, [])
  assert.equal(questions[2].personal, true)
})

test('两道只有临时图片的题使用相同标记时，仍分别确认并追加', async t => {
  const scope = effectScope()
  t.after(() => scope.stop())
  const result = shallowRef(null)
  const list = scope.run(() => useQuestionList(result))
  for (const id of ['a', 'b']) {
    result.value = { questions: [{ title: '[本地图1]', imageUrls: ['blob:https://img.invalid/' + id] }] }
    await nextTick()
    assert.equal(list.added, 1)
    list.decide('append')
  }
  assert.deepEqual(list.items.map(q => q.imageUrls[0]), ['blob:https://img.invalid/a', 'blob:https://img.invalid/b'])
})

test('TXT 中文编码、选择题、多个填空和个人作答与预览一致', async () => {
  const blob = makeExport([material, empty, personal], 'txt')
  assert.deepEqual([...new Uint8Array(await blob.slice(0, 3).arrayBuffer())], [239, 187, 191])
  const text = await blob.text()
  assert.match(text, /1\.1\. 【单选题】选项[\s\S]+B\. 第二项[\s\S]+答案  B/)
  assert.match(text, /1\.2\. 【填空题】填空[\s\S]+第 1 空  0[\s\S]+第 2 空  未填写[\s\S]+第 3 空  3.14/)
  assert.match(text, /暂无答案[\s\S]+我的作答  我的内容/)
  assert.doesNotMatch(text, /###|未找到答案/)
})

test('追加清单保留顺序，不重复加入相同题目，不覆盖答案不同的题或个人作答', () => {
  const changed = structuredClone(material)
  changed.children[0].answers = ['A']
  const source = [material, empty]
  const incoming = [structuredClone(material), changed, changed, { ...empty, personal: true }]
  const result = appendQuestions(source, incoming)
  assert.deepEqual(result, [material, empty, changed, { ...empty, personal: true }])
  assert.equal(source.length, 2)
  assert.deepEqual(appendQuestions(result, incoming), result)
  assert.throws(() => makeExport([], 'txt'))
})
