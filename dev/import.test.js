import assert from 'node:assert/strict'
import test from 'node:test'
import { createLocalBank } from './local-bank.js'
import {
  addQuestionToExam, hasAnswer, loadExistingQuestions, needsUpload,
} from '../src/parsers/chaoxing/import.js'

const question = { title: '一小时有多少分钟？', type: 'fill_blank', options: [], answer: '60' }
const missing = { ...question, title: '两小时呢？', answer: '未找到答案' }
const reading = { title: '时间换算', type: 'reading', answer: '', children: [question, missing] }
const existing = { ID: 7, Content: question.title, Answer: '30' }
const failure = () => new Response(null, { status: 403 })

// 每个测试使用独立的内存请求函数，不需要登录或访问真实题库。
function destination(reply) {
  const calls = []
  const context = {
    token: 'test', courseId: 2, folderId: '3',
    async request(url, init) {
      const call = { path: new URL(url).pathname, ...init }
      if (init.body) call.body = JSON.parse(init.body)
      calls.push(call)
      return reply(call)
    },
  }
  return { calls, context }
}

test('缺少身份或试卷时不查重、不写入', async () => {
  for (const key of ['token', 'folderId']) {
    const { calls, context } = destination(() => failure())
    delete context[key]
    assert.deepEqual(await loadExistingQuestions(context), [])
    assert.equal(await addQuestionToExam(question, context), 'failed')
    assert.equal(calls.length, 0)
  }
})

test('试卷编号无效时不提交可能移出试卷的更新', async () => {
  const { calls, context } = destination(() => failure())
  context.existingQuestions = [existing]
  context.folderId = 'invalid'
  assert.equal(await addQuestionToExam(question, context), 'failed')
  assert.equal(calls.length, 0)
})

test('空试卷只查询一次，并发查重和后续写入共享原数组', async () => {
  for (const empty of [[], null]) {
    const { calls, context } = destination(({ method }) =>
      method === 'GET' ? Response.json(empty) : Response.json({ ID: 9 }, { status: 201 }))
    const [first, second] = await Promise.all([loadExistingQuestions(context), loadExistingQuestions(context)])
    assert.deepEqual(first, [])
    assert.equal(first, second)
    assert.equal(first, context.existingQuestions)
    const results = await Promise.all([question, { ...question }].map(q => addQuestionToExam(q, context)))
    assert.deepEqual(results, ['success', 'success'])
    assert.equal(await addQuestionToExam(question, context), 'duplicate')
    assert.deepEqual(calls.map(c => c.method), ['GET', 'POST'])
    assert.deepEqual(calls[0], { method: 'GET', path: '/folders/3/questions', headers: { Authorization: 'test' } })
    assert.equal(calls[1].body.question_bank_id, 3)
    assert.equal(first.length, 1)
    assert.equal(first[0].ID, 9)
    assert.equal(first[0].Answer, '60')
  }
})

test('查询出错不能当作空试卷写入，恢复后可重新查重', async () => {
  for (const lookup of [failure, () => Response.json({}), () => Response.json([{}]), () => new Response('['), () => { throw new Error() }]) {
    const { calls, context } = destination(lookup)
    await assert.rejects(loadExistingQuestions(context), { code: 'LOOKUP_FAILED' })
    assert.equal(await addQuestionToExam(question, context), 'failed')
    assert.equal(context.existingQuestions, undefined)
    assert.deepEqual(calls.map(c => c.method), ['GET', 'GET'])
    context.request = () => Response.json([existing])
    assert.deepEqual(await loadExistingQuestions(context), [existing])
  }
})

test('空答案需明确选择加入，已有答案不会被清空', async () => {
  const { calls, context } = destination(() => Response.json({ ID: 8 }))
  context.existingQuestions = []
  for (const answer of ['', ' 未找到答案 ', '  ', '###', undefined]) {
    const item = { ...missing, answer }
    assert.equal(hasAnswer(item), false)
    assert.equal(needsUpload(item), false)
    assert.equal(needsUpload(item, undefined, true), true)
    assert.equal(needsUpload(item, existing, true), false)
  }
  assert.equal(await addQuestionToExam(missing, context), 'success')
  assert.equal(calls[0].body.answer, '')
  assert.equal(context.existingQuestions[0].Answer, '')
  assert.equal(await addQuestionToExam({ ...missing, answer: '120' }, context), 'updated')
  assert.equal(await addQuestionToExam(missing, context), 'duplicate')
  assert.equal(calls[1].path, '/questions/8')
  assert.equal(calls.length, 2)
})

test('更新保留试卷归属，换新上下文回读相同答案时不重复写入', async () => {
  const data = { ...question, type: 'single_choice', options: ['30', '60'], answer: 'b' }
  const saved = { ...existing }
  const { calls, context } = destination(({ method, body }) => {
    if (method === 'PUT') saved.Answer = body.answer.toUpperCase()
    return Response.json(method === 'GET' ? [saved] : saved)
  })
  const next = { ...context }
  assert.equal(await addQuestionToExam(data, context), 'updated')
  assert.deepEqual(calls[1].body, {
    type: 'single_choice', content: data.title, options: '["30","60"]', answer: 'b', question_bank_id: 3,
  })
  assert.equal(await addQuestionToExam(data, next), 'duplicate')
  assert.deepEqual(calls.map(c => c.method), ['GET', 'PUT', 'GET'])
})

test('旧题答案一致时只补齐缺失的选项图片，不覆盖不同的图或其他选项，重读后不重复写入', async () => {
  const url = 'https://cdn.invalid/figure.png?width=320&v=2'
  const current = { type: 'single_choice', title: '选出正确的图', answer: 'A', options: [url, '文字'], imageUrls: [url] }
  const old = { ID: 8, Content: current.title, Type: current.type, Options: '["","文字"]', Answer: current.answer }
  assert.equal(needsUpload(current, old), true)
  assert.equal(needsUpload(current, { ...old, Options: ['https://cdn.invalid/other.png', '文字'] }), false)
  assert.equal(needsUpload(current, { ...old, Options: ['', '不同文字'] }), false)
  const bank = createLocalBank(2, 3, [old, { ID: 9, Content: reading.title, children: [{ ...old, ID: 10 }] }])
  const target = () => ({ request: bank, token: 'test', courseId: 2, folderId: 3 })
  const group = { ...reading, children: [current] }
  assert.equal(await addQuestionToExam(current, target()), 'updated')
  assert.equal(await addQuestionToExam(group, target()), 'updated')
  const [saved, material] = await loadExistingQuestions(target())
  assert.deepEqual(JSON.parse(saved.Options), current.options)
  assert.deepEqual(JSON.parse(material.children[0].Options), current.options)
  assert.equal(await addQuestionToExam(current, target()), 'duplicate')
  assert.equal(await addQuestionToExam(group, target()), 'duplicate')
})

test('组合题逐个比较子题，写入失败重试时保留已成功的父题和子题', async () => {
  assert.equal(hasAnswer(reading), true)
  assert.equal(needsUpload(reading), true)
  const { calls, context } = destination(({ body }) => {
    if (body.content === reading.title) return Response.json({ ID: 50 })
    if (body.content === question.title) return Response.json({ ID: 51 })
    return calls.length === 3 ? failure() : Response.json({ ID: 52 })
  })
  context.existingQuestions = []
  assert.equal(await addQuestionToExam(reading, context), 'failed')
  const [parent] = context.existingQuestions
  assert.deepEqual(parent.children.map(child => child.ID), [51])
  assert.equal(needsUpload(reading, parent), true)
  assert.equal(needsUpload(reading, parent, true), true)
  assert.equal(await addQuestionToExam(reading, context), 'updated')
  assert.deepEqual(parent.children.map(child => child.ID), [51, 52])
  assert.equal(await addQuestionToExam(reading, context), 'duplicate')
  assert.deepEqual(calls.map(c => c.body.parent_id), [undefined, 50, 50, 50])
  assert.equal(calls[3].body.answer, '')
})

test('在本机试卷创建及更新材料题后，重新读取同一试卷仅有一份完整记录', async () => {
  const request = createLocalBank(2, 3)
  const target = () => ({ request, token: 'test', courseId: 2, folderId: 3 })
  const updated = { ...reading, children: [question, { ...missing, answer: '120' }] }
  assert.equal(await addQuestionToExam(reading, target()), 'success')
  assert.equal(await addQuestionToExam(updated, target()), 'updated')
  const next = target()
  const records = await loadExistingQuestions(next)
  assert.equal(records.length, 1)
  assert.equal(records[0].Content, reading.title)
  assert.deepEqual(records[0].children.map(child => child.Answer), ['60', '120'])
  assert.equal(await addQuestionToExam(updated, next), 'duplicate')
})

test('已有子题更新失败时保留旧答案，重试只更新该子题并保留试卷', async () => {
  const { calls, context } = destination(() => calls.length === 1 ? failure() : Response.json({ ID: 7 }))
  const parent = { ID: 6, Content: reading.title, children: [{ ...existing }] }
  const data = { ...reading, children: [question] }
  context.existingQuestions = [parent]
  assert.equal(needsUpload(data, parent), true)
  assert.equal(await addQuestionToExam(data, context), 'failed')
  assert.equal(parent.children[0].Answer, '30')
  assert.equal(await addQuestionToExam(data, context), 'updated')
  assert.equal(needsUpload(data, parent), false)
  assert.deepEqual(calls.map(c => c.path), ['/questions/7', '/questions/7'])
  assert.deepEqual(calls[1].body, { answer: '60', question_bank_id: 3 })
})

test('查重结束前切换试卷或子题写入前中止，不再向原目标写入', async () => {
  let active = true
  const lookup = destination(() => {
    active = false
    return Response.json([])
  })
  lookup.context.isCurrent = () => active
  assert.equal(await addQuestionToExam(question, lookup.context), 'failed')
  assert.deepEqual(lookup.calls.map(c => c.method), ['GET'])
  const controller = new AbortController()
  const write = destination(() => {
    controller.abort()
    return Response.json({ ID: 50 })
  })
  write.context.existingQuestions = []
  write.context.signal = controller.signal
  assert.equal(await addQuestionToExam(reading, write.context), 'failed')
  assert.equal(write.calls.length, 1)
  assert.equal(write.calls[0].signal, controller.signal)
})
