import assert from 'node:assert/strict'
import test from 'node:test'
import { effectScope, nextTick, shallowRef } from 'vue'
import { useQuestionList } from '../src/components/useQuestionList.js'
import { draftParts, finishQuestion, questionDraft, removeOption, textAnswerIndices } from '../src/utils/question-edit.js'
import { exportQuestion } from '../src/utils/question-format.js'
import { makeExport } from '../src/utils/question-export.js'
import { addQuestionToExam, loadExistingQuestions, needsUpload } from '../src/parsers/chaoxing/import.js'
import { createLocalBank } from './local-bank.js'

const single = { title: '一加一等于几？', type: 'single_choice', options: ['一', '二', '三'], answer: 'B' }
const group = { title: '阅读材料', type: 'reading', children: [
  { title: '前两个正整数', type: 'fill_blank', answer: '1###2' },
  { title: '请举例', type: 'short_answer' },
] }

async function setup(t, questions, personal = false) {
  const scope = effectScope()
  t.after(() => scope.stop())
  const result = shallowRef(null)
  const list = scope.run(() => useQuestionList(result))
  async function parse(questions) {
    result.value = { personal, questions }
    await nextTick()
  }
  await parse(questions)
  list.decide('append')
  return { list, parse }
}

test('单题删除可撤销，拖回使用原题并保留其他题的编辑、图片、材料小题和顺序', async t => {
  const image = 'https://mooc1.chaoxing.com/ananas/latex/p/a.png'
  const formula = { type: 'fill_blank', title: '求 ' + image + ' 的值', answer: '3',
    imageUrls: [image], imageSizes: [{ height: 24 }] }
  const { list } = await setup(t, [single, formula, group])
  list.edit(list.items, 0, exportQuestion({ ...single, title: '我的第一题' }))
  list.edit(list.items, 1, exportQuestion({ ...formula, title: '修改后的 ' + image }))
  const before = list.items
  assert.equal(list.remove(before, 1), true)
  assert.equal(list.added, 0)
  assert.deepEqual(list.uploadItems.map(item => item.title), ['我的第一题', group.title])
  assert.equal(list.returnable[0].question, formula)
  assert.deepEqual(list.restore(), { mode: 'remove', index: 1 })
  assert.deepEqual(list.items, before)
  assert.equal(list.returnable.length, 0)
  list.remove(list.items, 1)
  const source = list.returnable[0]
  assert.equal(list.putBack(list.items, source, 2), 2)
  assert.equal(list.putBack(list.items, source, 0), null)
  assert.deepEqual(list.items, [before[0], before[2], exportQuestion(formula)])
  assert.equal(list.uploadItems[2], formula)
  const json = await makeExport(list.items, 'json').text()
  assert.doesNotMatch(json, /sourceId|removed|修改后的/)
  assert.equal(JSON.parse(json).questions[1].children.length, 2)
  list.restore()
  assert.equal(list.returnable.length, 1)
  assert.equal(list.putBack(list.items, list.returnable[0]), 1)
  assert.deepEqual(list.items[1], exportQuestion(formula))
})

test('已删题不会混入新题提示和追加，重新解析、补齐答案时只接受最新的网页原题', async t => {
  const empty = { type: 'short_answer', title: '暂时没有答案' }
  const { list, parse } = await setup(t, [single, empty])
  list.remove(list.items, 1)
  const old = list.returnable[0]
  const answered = { ...empty, answer: '补充答案' }
  await parse([single, answered])
  assert.equal(list.putBack(list.items, old), null)
  assert.equal(list.added, 0)
  assert.equal(list.returnable[0].question, answered)
  await parse([answered, group, single])
  assert.equal(list.added, 1)
  list.decide('append')
  assert.deepEqual(list.items.map(q => q.title), [single.title, group.title])
  assert.equal(list.returnable.length, 1)
  list.putBack(list.items, list.returnable[0], 0)
  assert.deepEqual(list.items[0].answers, ['补充答案'])
  assert.equal(list.returnable.length, 0)
})

test('编辑副本不改变原题或小题，保留空位和个人作答，空题干与空选项不能保存', () => {
  const original = exportQuestion(group, true)
  const draft = questionDraft(original)
  draft.children[0].answers.splice(1, 0, '')
  draft.children[1].title = '举一个例子'
  draft.children[1].answers[0] = '  第一行\n第二行  '
  assert.deepEqual(original, exportQuestion(group, true))
  const result = finishQuestion(draft)
  assert.deepEqual(result.children[0].answers, ['1', '', '2'])
  assert.deepEqual(result.children[1].answers, ['第一行\n第二行'])
  assert.equal(result.children[1].personal, true)
  draft.children[0].answers = ['', '  ']
  assert.deepEqual(finishQuestion(draft).children[0].answers, [])
  draft.children[1].title = '   '
  assert.throws(() => finishQuestion(draft), /第 2 小题.*题干/)
  const choice = questionDraft(exportQuestion(single))
  choice.options[1] = '\t'
  assert.throws(() => finishQuestion(choice), /选项 B/)
})

test('选择题删除选项后，修正后续字母并去掉已删的答案，题型名称与新类型一致', () => {
  const draft = questionDraft(exportQuestion(single))
  draft.type = 'multiple_choice'
  draft.answers = ['A，C']
  removeOption(draft, 1)
  assert.deepEqual(draft.options, ['一', '三'])
  assert.deepEqual(draft.answers, ['AB'])
  removeOption(draft, 0)
  assert.deepEqual(draft.answers, ['A'])
  assert.equal(finishQuestion(draft).typeName, '多选题')
  removeOption(draft, 0)
  assert.deepEqual(finishQuestion(draft).answers, [])
})

test('多选题识别原文答案，只移除对应答案，不误改同名选项或自填说明', () => {
  const draft = questionDraft(exportQuestion({ ...single, type: 'multiple_choice', answer: '一###三###三是奇数' }))
  assert.deepEqual(textAnswerIndices(draft, 0), [0])
  assert.deepEqual(textAnswerIndices(draft, 2), [1])
  removeOption(draft, 2)
  assert.deepEqual(draft.answers, ['一', '三是奇数'])
  draft.options.push('一')
  assert.deepEqual(textAnswerIndices(draft, 0), [])
  removeOption(draft, 0)
  assert.deepEqual(draft.answers, ['一', '三是奇数'])
})

test('图文草稿能往返还原，删图后同步重排临时图标记和公式尺寸，纯文本链接不变成图片', () => {
  const src = 'https://img.invalid/fig.svg?k=1'
  const data = 'data:image/png;base64,AA=='
  const url = 'https://example.org/text'
  const image = { title: '【图1】保留原字样 ' + src + ' [本地图2]', type: 'calculation',
    answer: '[本地图2]', imageUrls: [src, data], imageSizes: [{ width: 80 }, { height: 36 }] }
  const original = exportQuestion(image)
  const draft = questionDraft(original)
  assert.doesNotMatch(draft.title, /https?|base64|本地图/)
  assert.deepEqual(finishQuestion(draft), original)
  draft.title = '请计算 ' + draft.images[1].tag + '，参考 ' + url
  const reduced = finishQuestion(draft)
  assert.equal(reduced.title, '请计算 [本地图1]，参考 ' + url)
  assert.deepEqual(reduced.answers, ['[本地图1]'])
  assert.deepEqual(reduced.imageUrls, [data])
  assert.deepEqual(reduced.imageSizes, [{ height: 36 }])
  assert.equal(needsUpload({ ...reduced, answer: '1' }), false)
  draft.answers = ['12']
  draft.title = '文字题'
  assert.equal(finishQuestion(draft).imageUrls, undefined)
  assert.equal(finishQuestion(draft).imageSizes, undefined)
})

test('同题可以移动和复用原图，输入的图号文字与另一题的图片不会误认成当前题图', () => {
  const imageUrls = ['https://img.invalid/a.png', 'https://img.invalid/b.png']
  const original = exportQuestion({ ...single, title: imageUrls.join('和'), imageUrls })
  const draft = questionDraft(original)
  const [a, b] = draft.images
  draft.title = '【图1】' + b.tag + a.tag
  draft.options[0] = a.tag
  assert.deepEqual(draftParts(draft.title, draft.images), ['【图1】', 1, 0])
  const other = questionDraft(original)
  assert.deepEqual(draftParts(a.tag, other.images), [a.tag])
  const edited = finishQuestion(draft)
  assert.equal(edited.title, '【图1】' + b.src + a.src)
  assert.equal(edited.options[0], a.src)
  assert.deepEqual(edited.imageUrls, imageUrls)
})

test('移动整组题，改写选项和小题后按新顺序导出、写入本机试卷并回读，原网页不变', async t => {
  const { list, parse } = await setup(t, [single, group])
  const first = list.items
  assert.deepEqual(list.move(first, 1, 0), { index: 0 })
  assert.deepEqual(list.items.map(q => q.title), [group.title, single.title])
  assert.deepEqual(list.restore(), { mode: 'sort', index: 1 })
  assert.equal(list.items, first)
  list.move(first, 0, 1)
  const material = questionDraft(list.items[0])
  material.children[0].answers = ['2', '', '4']
  material.children[1].answers = ['示例']
  list.edit(list.items, 0, finishQuestion(material))
  const choice = questionDraft(list.items[1])
  choice.title = '2 + 2 = ?'
  choice.options[2] = '四'
  choice.answers = ['C']
  list.edit(list.items, 1, finishQuestion(choice))
  assert.equal(list.added, 0)
  assert.equal(single.title, '一加一等于几？')
  assert.equal(group.children[0].answer, '1###2')
  const json = await makeExport(list.items, 'json').text()
  assert.doesNotMatch(json, /sourceId|一加一/)
  const { questions } = JSON.parse(json)
  assert.deepEqual(questions.map(q => q.title), [group.title, choice.title])
  assert.deepEqual(questions[1].options, ['一', '二', '四'])
  assert.deepEqual(questions[0].children[0].answers, ['2', '', '4'])
  const text = await makeExport(list.items, 'txt').text()
  assert.match(text, /1\. 【阅读理解】阅读材料[\s\S]*1\.2\. 【简答题】请举例[\s\S]*2\. 【单选题】2 \+ 2/)
  await parse([{ title: '新题', type: 'essay' }, single, group])
  assert.equal(list.added, 1)
  assert.equal(list.uploadItems[0].children[0].answer, '2######4')
  const context = { courseId: 2, folderId: 3, token: 'local', request: createLocalBank(2, 3) }
  for (const q of list.uploadItems) {
    assert.equal(q.sourceId, undefined)
    assert.equal(await addQuestionToExam(q, context), 'success')
  }
  const records = await loadExistingQuestions({ ...context, existingQuestions: undefined })
  assert.deepEqual(records.map(q => q.Content), [group.title, choice.title])
  assert.deepEqual(records[0].children.map(q => q.Answer), ['2######4', '示例'])
  assert.equal(records[1].Answer, 'C')
  assert.deepEqual(JSON.parse(records[1].Options), choice.options)
})

test('手动修改后的个人作答不被原网页覆盖，同批未修改的题照常刷新', async t => {
  const another = { ...single, title: '另一题' }
  const { list, parse } = await setup(t, [single, another], true)
  const first = questionDraft(list.items[0])
  first.answers = ['C']
  list.edit(list.items, 0, finishQuestion(first))
  await parse([{ ...single, answer: 'A' }, { ...another, answer: 'C' }])
  assert.equal(list.added, 0)
  assert.deepEqual(list.items.map(q => q.answers[0]), ['C', 'C'])
  assert.deepEqual(list.restore(), { mode: 'edit', index: 0 })
  assert.deepEqual(list.items.map(q => q.answers[0]), ['A', 'C'])
})

test('越界、未修改和与另一题相同的操作不会更换清单或挤掉撤销记录', async t => {
  const { list } = await setup(t, [single, group])
  list.move(list.items, 0, 1)
  const snapshot = list.items
  for (const target of [-1, 0.1, 2, NaN]) assert.ok(list.move(snapshot, 0, target).error)
  assert.deepEqual(list.move(snapshot, 0, 0), { index: 0 })
  assert.deepEqual(list.edit(snapshot, 0, finishQuestion(questionDraft(snapshot[0]))), { index: 0 })
  assert.match(list.edit(snapshot, 0, snapshot[1]).error, /第 2 题/)
  assert.equal(list.items, snapshot)
  assert.equal(list.undo.focus.mode, 'sort')
})
