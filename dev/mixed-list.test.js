import assert from 'node:assert/strict'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { JSDOM, VirtualConsole } from 'jsdom'
import { build } from 'vite'
import { createLocalBank } from './local-bank.js'

const platforms = [
  {
    name: '中国大学 MOOC', dir: 'mooc', init: 'initMoocParser',
    html: `<section class="u-questionItem">
      <div class="j-title"><span class="j-richTxt">半小时有多少分钟？</span></div>
      <span class="j-qacate">填空题</span><div class="analysisInfo"><span class="tt2">30</span></div>
    </section>`,
  },
  {
    name: '智慧职教', dir: 'zhihuizhijiao', init: 'initZhihuiZhijiaoParser',
    html: `<section class="subjectDet" id="q1">
      <div class="seeTitle">1.【填空题】（10分）半小时有多少分钟？</div>
      <div class="answerDet"><span class="answer">30</span></div>
    </section>`,
  },
]

// 学习通材料题通过共享清单进入其他网站后，仍须写入同一大题下的两个小题。
const reading = {
  title: '将时间化为分钟', type: 'reading', answer: '', options: [],
  children: [
    { title: '一小时', type: 'fill_blank', answer: '60' },
    { title: '两小时和三小时', type: 'fill_blank', answer: '120###180' },
  ],
}

for (const { name, dir, init, html } of platforms) {
  // 用 Vite 加载题旁控件的内联样式，测试只运行对应平台的解析器。
  const [bundle] = await build({
    configFile: false, logLevel: 'silent',
    build: {
      lib: {
        entry: fileURLToPath(new URL(`../src/parsers/${dir}/index.js`, import.meta.url)),
        name: 'parser', formats: ['iife'],
      },
      write: false,
    },
  })

  function page(t) {
    const { window } = new JSDOM(html, { runScripts: 'outside-only', virtualConsole: new VirtualConsole() })
    const blocked = []
    t.after(() => {
      window.close()
      assert.deepEqual(blocked, [])
    })
    Object.defineProperty(window.HTMLElement.prototype, 'innerText', { get() { return this.textContent } })
    window.fetch = async url => { blocked.push(url); throw new Error('禁止联网') }
    window.eval(bundle.output[0].code)
    return { doc: window.document, parse: window.parser[init] }
  }

  test(`${name} 预览不查重，选卷后能完整保存和回读跨站材料题`, async t => {
    const { doc, parse } = page(t)
    const bank = createLocalBank(2, 3)
    const calls = []
    const destination = () => ({
      doc, token: 'local', courseId: 2, folderId: 3,
      request(url, init) { calls.push(init.method); return bank(url, init) },
    })
    const preview = await parse({ doc, previewOnly: true, request: destination().request })
    assert.equal(preview.questions[0].title, '半小时有多少分钟？')
    assert.equal(preview.questions[0].answer, '30')
    assert.equal(doc.querySelector('[data-zerror-question]'), null)
    assert.deepEqual(calls, [])

    const context = destination()
    const result = await parse(context)
    assert.equal(doc.querySelector('[data-zerror-question="btn"]').textContent, '加入试卷')
    assert.equal(await result.addQuestionToExam(reading, context), 'success')
    assert.equal(await result.addQuestionToExam(result.questions[0], context), 'success')
    assert.deepEqual(calls, ['GET', 'POST', 'POST', 'POST', 'POST'])

    const reread = destination()
    const next = await parse(reread)
    assert.equal(doc.querySelector('[data-zerror-question="btn"]').dataset.state, 'duplicate')
    const [parent, single] = reread.existingQuestions
    assert.equal(parent.Content, reading.title)
    assert.deepEqual(parent.children.map(q => [q.Content, q.Answer]), [['一小时', '60'], ['两小时和三小时', '120###180']])
    assert.equal(single.Answer, '30')
    assert.equal(await next.addQuestionToExam(reading, reread), 'duplicate')
    assert.deepEqual(calls, ['GET', 'POST', 'POST', 'POST', 'POST', 'GET'])
  })

  test(`${name} 读取试卷失败时不开放写入，仍可只读解析`, async t => {
    const { doc, parse } = page(t)
    const calls = []
    const context = {
      doc, token: 'local', courseId: 2, folderId: 3,
      request(url, init) { calls.push(init.method); return new Response(null, { status: 503 }) },
    }
    await assert.rejects(parse(context), { code: 'LOOKUP_FAILED' })
    assert.equal(context.existingQuestions, undefined)
    const preview = await parse({ ...context, previewOnly: true })
    assert.equal(preview.count, 1)
    assert.equal(doc.querySelector('[data-zerror-question]'), null)
    assert.deepEqual(calls, ['GET'])
  })
}
