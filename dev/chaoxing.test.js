import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { JSDOM, VirtualConsole } from 'jsdom'
import { build } from 'vite'
import { normalizeFillBlankAnswer, normalizeQuestionTitle } from '../src/parsers/chaoxing/common.js'

// 仅测试合成页面上直接展示的题目。用项目的 Vite 处理内联样式，不挂载主窗口或加载字体工具。
const [bundle] = await build({
  configFile: false,
  logLevel: 'silent',
  plugins: [{
    name: 'visible-questions-only',
    enforce: 'pre',
    resolveId(id) {
      if (id === '../src/main.js' || id === '../../utils/cx-decrypt.js') return '\0test-noop'
    },
    load(id) {
      if (id === '\0test-noop') return 'export function mappingRecognize() {}'
    },
  }],
  build: {
    lib: {
      entry: fileURLToPath(new URL('./fixtures/chaoxing.js', import.meta.url)),
      name: 'parsers', formats: ['iife'],
    },
    write: false,
    minify: false,
  },
})
const preview = readFileSync(new URL('../preview/index.html', import.meta.url), 'utf8')

function openPage(t, html = preview) {
  const dom = new JSDOM(html, {
    url: 'https://preview.invalid/',
    runScripts: 'outside-only',
    virtualConsole: new VirtualConsole(),
  })
  const { window } = dom
  t.after(() => window.close())
  // jsdom 无布局引擎。样例全部为可见纯文本。
  Object.defineProperty(window.HTMLElement.prototype, 'innerText', { get() { return this.textContent } })
  window.Request = Request
  window.Response = Response
  window.fetch = () => assert.fail('测试不允许访问网络')
  window.eval(bundle.output[0].code)
  const mock = window.fetch
  const writes = []
  window.fetch = async (url, init) => {
    const request = new Request(url, init)
    if (request.method !== 'GET') {
      writes.push({ method: request.method, path: new URL(request.url).pathname, body: await request.clone().json() })
    }
    return mock(request)
  }
  return { document: window.document, parsers: window.parsers, writes }
}

const destination = () => ({ token: 'preview-only', courseId: 2, folderId: 3 })
const fields = result => structuredClone(result.questions).map(({ type, title, options, answer }) =>
  [type, title, options, answer])

const homework = `
  <div class="questionLi">
    <div class="mark_name"><span class="colorShallow">多选题</span>1. 哪些是偶数？</div>
    <ul class="mark_letter"><li>A. 2</li><li>B. 3</li><li>C. 4</li></ul>
    <div class="mark_answer"><span class="rightAnswerContent">AC</span></div>
  </div>
  <div class="questionLi">
    <div class="mark_name"><span class="colorShallow">填空题</span><span class="qtContent">2、一天和一周分别有多少小时？</span></div>
    <div class="mark_fill"><span class="rightAnswerContent">（1）24</span><span class="rightAnswerContent">(2) 168</span></div>
  </div>
  <div class="questionLi">
    <div class="mark_name"><span class="colorShallow">判断题</span>3. 一天有 25 小时。</div>
    <span class="marking_dui">回答正确</span><div class="myAnswer"><span class="answerCon">错</span></div>
  </div>`

const chapter = `
  <div class="TiMu">
    <div class="Zy_TItle"><i class="TiMu_ico">单选题</i><span class="qtContent">1. 三角形有几条边？</span></div>
    <ul class="Zy_ulTop"><li>A、两条</li><li>B、三条</li></ul>
    <div class="Py_answer">正确答案：B</div>
  </div>
  <div class="TiMu">
    <div class="Zy_TItle"><i class="TiMu_ico">填空题</i>2. 两个最小的质数是？</div>
    <div class="correctAnswerBx"><div class="correctAnswer">正确答案：</div>
      <div class="correctAnswer">第一空：2</div><div class="correctAnswer">第二空：3</div>
    </div>
  </div>`

for (const [name, parser, html, expected] of [
  ['学生作业', 'homework', homework, [
    ['multiple_choice', '哪些是偶数？', ['2', '3', '4'], 'AC'],
    ['fill_blank', '一天和一周分别有多少小时？', [], '24###168'],
    ['true_false', '一天有 25 小时。', [], '错'],
  ]],
  ['章节测验', 'chapter', chapter, [
    ['single_choice', '三角形有几条边？', ['两条', '三条'], 'B'],
    ['fill_blank', '两个最小的质数是？', [], '2###3'],
  ]],
  ['随堂练习', 'exercise', preview, [
    ['single_choice', '正方形有几条边？', ['三条', '四条'], '四条'],
    ['fill_blank', '一小时有多少分钟？', [], '60'],
    ['fill_blank', '最小的两个正整数依次是？', [], '1###2'],
    ['short_answer', '请举例说明加法交换律。', [], '未找到答案'],
  ]],
]) {
  test(`${name}解析后再次解析，题干和选项不混入上次的控件`, async t => {
    const { document, parsers, writes } = openPage(t, html)
    const parse = parsers[parser]
    const first = await parse(destination())
    assert.equal(first.count, expected.length)
    assert.deepEqual(fields(first), expected)
    document.querySelector('[data-zerror-question="marker"]').click()
    assert.ok(document.querySelector('.zerror-note'))
    assert.deepEqual(fields(await parse(destination())), expected)
    assert.equal(document.querySelectorAll('.zerror-note').length, 0)
    assert.equal(document.querySelectorAll('[data-zerror-question="marker"]').length, first.count)
    assert.equal(document.querySelectorAll('[data-zerror-question="btn"]').length, first.count)
    assert.deepEqual(writes, [])
  })

  test(`${name}导入已答题，重新读取试卷并再次导入不产生写入`, async t => {
    const { parsers, writes } = openPage(t, html)
    const context = destination()
    const first = await parsers[parser](context)
    const answered = first.questions.filter(q => q.answer !== '未找到答案')
    const results = []
    for (const question of answered) results.push(await first.addQuestionToExam(question, context))
    // 预览题库已包含随堂练习的前两题，第二题的旧答案需要更新。
    const exercise = parser === 'exercise'
    assert.deepEqual(results, exercise ? ['duplicate', 'updated', 'success'] : expected.map(() => 'success'))
    assert.deepEqual(writes.map(item => item.method), exercise ? ['PUT', 'POST'] : expected.map(() => 'POST'))
    for (const { method, path, body } of writes) {
      const question = answered.find(q => q.title === body.content)
      assert.ok(question, body.content)
      assert.equal(body.type, question.type)
      assert.equal(body.answer, question.answer)
      assert.deepEqual(JSON.parse(body.options), [...question.options])
      if (method === 'PUT') {
        assert.equal(path, '/questions/2')
      } else {
        assert.equal(path, '/courses/2/questions')
        assert.equal(body.question_bank_id, 3)
      }
    }
    const saved = writes.length
    const fresh = destination()
    const second = await parsers[parser](fresh)
    assert.deepEqual(fields(second), expected)
    for (const data of second.questions.filter(q => q.answer !== '未找到答案')) {
      const stored = fresh.existingQuestions.filter(q => q.Content === data.title)
      assert.equal(stored.length, 1)
      assert.equal(stored[0].Answer, data.answer)
      assert.equal(await second.addQuestionToExam(data, fresh), 'duplicate')
    }
    assert.equal(writes.length, saved)
  })
}

test('作业填空保留答案的小数点和整数部分', async t => {
  const { parsers } = openPage(t, `
    <div class="questionLi">
      <div class="mark_name"><span class="colorShallow">填空题</span>圆周率保留两位小数</div>
      <div class="mark_fill"><span class="rightAnswerContent">3.14</span></div>
    </div>`)
  assert.equal((await parsers.homework()).questions[0].answer, '3.14')
})

test('作答页的空题在批阅页补齐四种答案，原题编号不变，再回读不重写', async t => {
  const rows = [
    ['单选题', 'single_choice', '2的平方是多少?', ['2', '3', '4', '5'], 'C'],
    ['多选题', 'multiple_choice', '以下哪些数是偶数?', ['2', '3', '4', '5'], 'AC'],
    ['填空题', 'fill_blank', '圆周率保留两位小数是____。', [], '3.14'],
    ['判断题', 'true_false', '正方形有四条边。', ['对', '错'], '对'],
  ]
  const taking = rows.map(([label, , title, options], i) => `
    <div class="questionLi"><h3 class="mark_name">${i + 1}. <span class="colorShallow">(${label})</span> ${title}</h3>
    <div class="stem_answer">${options.map((value, n) => `
      <div class="answerBg"><span class="num_option">${'ABCD'[n]}</span><div class="answer_p"><p>${value}</p></div></div>`).join('')}
    </div></div>`).join('')
  const marked = rows.map(([label, type, title, options, answer], i) => `
    <div class="questionLi"><div class="aiAreaContent">
      <h3 class="mark_name">${i + 1}. <span class="colorShallow">(${label})</span><span class="qtContent">${title}</span></h3>
      <ul class="mark_letter">${options.map((value, n) => `<li>${'ABCD'[n]}. ${value}</li>`).join('')}</ul>
      <div class="mark_answer">${type === 'fill_blank'
        ? `<dl class="mark_fill colorGreen"><dt>正确答案：</dt><dd class="rightAnswerContent">(1) ${answer}</dd></dl>`
        : `<span class="rightAnswerContent">${answer}</span>`}</div>
    </div></div>`).join('')
  const { parsers, document, writes } = openPage(t, taking)
  const before = destination()
  const empty = await parsers.homework(before)
  assert.deepEqual(fields(empty), rows.map(([, type, title, options]) => [type, title, options, '未找到答案']))
  for (const q of empty.questions) assert.equal(await empty.addQuestionToExam(q, before), 'success')
  assert.deepEqual(writes.map(w => w.body.answer), ['', '', '', ''])
  const ids = before.existingQuestions.slice(-4).map(q => q.ID)

  document.body.innerHTML = marked
  const after = destination()
  const graded = await parsers.homework(after)
  assert.deepEqual(fields(graded), rows.map(row => row.slice(1)))
  for (const q of graded.questions) assert.equal(await graded.addQuestionToExam(q, after), 'updated')
  assert.deepEqual(writes.slice(4).map(w => [w.method, w.path]), ids.map(id => ['PUT', '/questions/' + id]))
  const fresh = destination()
  const again = await parsers.homework(fresh)
  for (const q of again.questions) assert.equal(await again.addQuestionToExam(q, fresh), 'duplicate')
  assert.deepEqual(structuredClone(fresh.existingQuestions.slice(-4).map(q => [q.ID, q.Answer])),
    rows.map((row, i) => [ids[i], row[4]]))
  assert.equal(writes.length, 8)
})

test('作业只用明示的正确答案或已判对的作答，忽略隐藏题和错误作答', async t => {
  const { parsers } = openPage(t, `
    <div class="questionLi" hidden><h3 class="mark_name">隐藏题</h3></div>
    <div class="questionLi"><h3 class="mark_name">错题</h3>
      <span class="marking_cuo">错误</span><span class="stuAnswerContent">A</span>
      <div style="display:none"><span class="rightAnswerContent">C</span></div></div>
    <div class="questionLi"><h3 class="mark_name">已批对</h3>
      <span class="marking_dui">正确</span><span class="stuAnswerContent">B</span></div>
    <div class="questionLi"><h3 class="mark_name">未批阅</h3>
      <span class="stuAnswerContent">D</span>
      <div class="stem_answer"><div class="answerBg"><div class="answer_p">A. Smith</div></div></div></div>`)
  assert.deepEqual(fields(await parsers.homework()), [
    ['single_choice', '错题', [], '未找到答案'],
    ['single_choice', '已批对', [], 'B'],
    ['single_choice', '未批阅', ['A. Smith'], '未找到答案'],
  ])
})

test('题干开头的数字没有序号分隔符时应保留', async t => {
  const { parsers } = openPage(t, `
    <div class="TiMu"><div class="Zy_TItle"><span class="qtContent">2的平方是多少？</span></div></div>
    <div class="question-item"><div class="question-name">2的平方是多少？</div></div>`)
  const chapter = await parsers.chapter()
  const exercise = await parsers.exercise()
  assert.deepEqual([chapter.questions[0].title, exercise.questions[0].title], ['2的平方是多少？', '2的平方是多少？'])
})

test('数字和小数不当序号，题型和分值标签不影响公式括号', () => {
  assert.equal(normalizeQuestionTitle('2 + 3 = ?'), '2 + 3 = ?')
  assert.equal(normalizeQuestionTitle('3.14 是什么数？'), '3.14 是什么数？')
  assert.equal(normalizeQuestionTitle('1. （计算题，5.0 分）计算 (2+3) × 4'), '计算 (2+3) × 4')
  assert.equal(normalizeFillBlankAnswer('正确答案：1. 3.14\n（2）1,000\n(3) 0'), '3.14###1,000###0')
  assert.equal(normalizeFillBlankAnswer('0.125###（2）-4.25'), '0.125###-4.25')
})

test('完形或完型填空优先识别为大题，选项只去除明确标号', async t => {
  const { parsers } = openPage(t, `
    <div class="questionLi">
      <div class="mark_name"><span class="colorShallow">完型填空</span>1、填写 (x) 的值</div>
      <ul class="mark_letter"><li>A. Apple</li><li>B、Banana</li><li>C．Cherry</li></ul>
      <div class="stem_answer"><div class="answerBg"><p class="answer_p">Apple</p></div>
        <div class="answerBg"><p class="answer_p">Banana</p></div>
        <div class="answerBg"><p class="answer_p">Cherry</p></div></div>
    </div>
    <div class="TiMu">
      <div class="Zy_TItle"><i class="TiMu_ico">完型填空</i>填写 (x) 的值</div>
      <ul class="Zy_ulTop"><li>[A]Apple</li><li>（B）Banana</li><li>(C)Cherry</li></ul>
    </div>
    <div class="question-item">
      <div class="question-name"><span class="grey-text">完形填空</span>填写 (x) 的值</div>
      <ul class="question-option"><li>Apple</li><li>Banana</li><li>Cherry</li></ul>
    </div>`)
  for (const parser of ['chapter', 'homework', 'exercise', 'review', 'exam']) {
    const { questions } = await parsers[parser]()
    assert.equal(questions[0].type, 'cloze', parser)
    assert.equal(questions[0].title, '填写 (x) 的值', parser)
    assert.deepEqual([...questions[0].options], ['Apple', 'Banana', 'Cherry'], parser)
  }
})

test('章节简答保留空格和完整答案，随堂多空保留数值', async t => {
  const { parsers } = openPage(t, `
    <div class="TiMu">
      <div class="Zy_TItle"><i class="TiMu_ico">简答题</i>写出英文地名</div>
      <div class="Py_answer">正确答案： New York 我的答案：York</div>
    </div>
    <div class="question-item">
      <div class="question-name"><span class="grey-text">填空题</span>填数字</div>
      <div><span class="pn-label">正确答案：</span>
        <span class="pn-val-item"><span>(1)</span> 3.14</span>
        <span class="pn-val-item"><span>（2）</span> 0</span>
      </div>
    </div>`)
  assert.equal((await parsers.chapter()).questions[0].answer, 'New York')
  assert.equal((await parsers.exercise()).questions[0].answer, '3.14###0')
})

test('作业阅读理解保留题干和各小题的可见选项与答案', async t => {
  const { parsers } = openPage(t, `
    <div class="questionLi">
      <div class="mark_name"><span class="colorShallow">阅读理解</span>小明有两支铅笔，又买了三支。</div>
      <div class="readComprehensionQues">
        <div class="reading_answer">
          <div class="reader_answer_tit"><span class="read_type">单选题</span>(1) 一共有几支铅笔？</div>
          <div class="stem_answer"><div class="hoverDiv"><p class="answer_p">四支</p><p class="answer_p">五支</p></div></div>
          <div class="mark_answer"><span class="rightAnswerContent">五支</span></div>
        </div>
        <div class="reading_answer">
          <div class="reader_answer_tit"><span class="read_type">判断题</span>(2) 现在比原来多三支。</div>
          <div class="mark_answer"><span class="rightAnswerContent">对</span></div>
        </div>
      </div>
    </div>`)
  const result = await parsers.homework()
  assert.equal(result.count, 1)
  assert.deepEqual(fields(result), [['reading', '小明有两支铅笔，又买了三支。', [], '']])
  assert.deepEqual(fields({ questions: result.questions[0].children }), [
    ['single_choice', '一共有几支铅笔？', ['四支', '五支'], '五支'],
    ['true_false', '现在比原来多三支。', [], '对'],
  ])
})

test('随堂样题单行公式和分式按指定尺寸显示，大幅坐标图单独一行', async t => {
  const { document, parsers } = openPage(t)
  const sheet = document.getElementById('sample-questions')
  sheet.replaceChildren(document.getElementById('formula-questions').content)
  const { questions } = await parsers.exercise({ previewOnly: true })
  const [pair, power, fraction, graph] = structuredClone(questions)
  assert.deepEqual(pair.imageSizes, [{ width: 70 }, { height: 22 }])
  assert.deepEqual(power.imageSizes, [{ height: 24 }])
  assert.deepEqual(fraction.imageSizes, [{ height: 36 }])
  // height: auto 会覆盖 HTML 声明的高度，让高清分式按原图高度撑开题干。
  for (const image of sheet.querySelectorAll('img[height]')) {
    assert.notEqual(document.defaultView.getComputedStyle(image).height, 'auto')
  }
  assert.equal(graph.imageSizes, undefined)
  assert.ok(graph.title.endsWith('\nhttps://preview.invalid/figures/parabola.svg'))
})

test('随堂练习单题连续点击只写一次，刷新题目后仍显示已入卷', async t => {
  const { parsers, document, writes } = openPage(t)
  const context = destination()
  const added = new Promise(resolve => { context.onAdded = resolve })
  await parsers.exercise(context)
  const button = () => document.querySelectorAll('[data-zerror-question="btn"]')[2]
  button().click()
  button().click()
  assert.equal(button().disabled, true)
  assert.equal((await added).answer, '1###2')
  assert.equal(writes.length, 1)
  assert.equal(button().dataset.state, 'success')
  await parsers.exercise(destination())
  assert.equal(button().dataset.state, 'duplicate')
  assert.equal(button().disabled, true)
})

test('教师端作业预览按同组多个题干分隔，只读已显示的标准答案', async t => {
  const { parsers, document } = openPage(t, `
    <div class="lookTask TiMu"><div class="ZyBottom">
      <div class="typeDiv">
        <h2 class="title">一.单选题（共2 题,50分）</h2>
        <div class="stem_con">1. <span class="colorShallow"></span>2的平方是多少?</div>
        <div class="stem_answer"><div><span>A.</span><div class="answer_p">2</div></div>
          <div><span>B.</span><div class="answer_p">4</div></div></div>
        <div class="answerDiv"><div class="answer_tit">答案：<p>B</p></div><p>难度：中等</p></div>
        <div class="stem_con">2. 第二题</div>
        <div class="answerDiv" style="display:none"><div class="answer_tit"><p>A</p></div></div>
      </div>
      <div class="typeDiv"><h2 class="title">二.填空题</h2>
        <div class="stem_con">1. 小数填空</div><div class="answerDiv">
          <div class="tiankong_con"><em>(1)</em><div class="p_wid1000"><p>3.14</p></div>
          <em>(2)</em><div class="p_wid1000"><p>2.7</p></div></div><p>答案解析</p>
        </div>
      </div>
    </div></div>`)
  const expected = [
    ['single_choice', '2的平方是多少?', ['2', '4'], 'B'],
    ['single_choice', '第二题', [], '未找到答案'],
    ['fill_blank', '小数填空', [], '3.14###2.7'],
  ]
  assert.deepEqual(fields(await parsers.teacher(destination())), expected)
  document.querySelector('[data-zerror-question="marker"]').click()
  assert.deepEqual(fields(await parsers.teacher(destination())), expected)
})

test('学习通图文作业保留原位置的图片网址，上传后原样回读，忽略隐藏图和普通链接', async t => {
  const { parsers, document, writes } = openPage(t, `
    <base href="https://preview.invalid/work/">
    <section class="questionLi">
      <div class="mark_name"><span class="colorShallow">单选题</span>观察<img data-src="../plot?x=2&amp;y=3" src="/loading.gif">选图</div>
      <ul class="mark_letter"><li>A. <img data-original="//cdn.invalid/a.png"/></li><li>B. <img src="b.jpg"/></li></ul>
      <div class="rightAnswerContent"><img src="/answer.webp"><img hidden src="/secret.png"></div>
    </section>
    <section class="questionLi">
      <div class="mark_name"><span class="colorShallow">简答题</span><img data-lazy-src="graph.svg"></div>
      <div class="rightAnswerContent">参考 https://example.invalid/info</div>
    </section>`)
  const ctx = destination()
  const preview = await parsers.homework(ctx)
  const title = '观察 https://preview.invalid/plot?x=2&y=3 选图'
  const options = ['https://cdn.invalid/a.png', 'https://preview.invalid/work/b.jpg']
  const answer = 'https://preview.invalid/answer.webp'
  assert.deepEqual(fields(preview), [
    ['single_choice', title, options, answer],
    ['short_answer', 'https://preview.invalid/work/graph.svg', [], '参考 https://example.invalid/info'],
  ])
  assert.deepEqual([...preview.questions[0].imageUrls], ['https://preview.invalid/plot?x=2&y=3', ...options, answer])
  assert.deepEqual([...preview.questions[1].imageUrls], ['https://preview.invalid/work/graph.svg'])
  document.querySelector('[data-zerror-question="marker"]').click()
  assert.equal(document.querySelectorAll('.zerror-note img').length, 4)
  for (const question of preview.questions) assert.equal(await preview.addQuestionToExam(question, ctx), 'success')
  assert.equal(writes.length, 2)
  assert.doesNotMatch(JSON.stringify(writes), /secret|loading|data:image|blob:|imageUrls|<img/)
  const reread = destination()
  const next = await parsers.homework(reread)
  const saved = reread.existingQuestions.find(q => q.Content === title)
  assert.deepEqual(JSON.parse(saved.Options), options)
  assert.equal(saved.Answer, answer)
  assert.equal(await next.addQuestionToExam(next.questions[0], reread), 'duplicate')
  assert.equal(writes.length, 2)
})

test('材料和小题分别记录图片，批量导入只发送链接并保留父子关系', async t => {
  const { parsers, writes } = openPage(t, `
    <section class="questionLi">
      <div class="mark_name"><span class="colorShallow">阅读理解</span><img src="/material.png"></div>
      <div class="readComprehensionQues"><div class="reading_answer">
        <div class="reader_answer_tit"><span class="read_type">填空题</span>（1）<img src="/sub.png"></div>
        <div class="rightAnswerContent"><img src="/correct.png"></div>
      </div></div>
    </section>`)
  const ctx = destination()
  const result = await parsers.homework(ctx)
  const [q] = result.questions
  assert.deepEqual([...q.imageUrls], ['https://preview.invalid/material.png'])
  assert.deepEqual([...q.children[0].imageUrls], ['https://preview.invalid/sub.png', 'https://preview.invalid/correct.png'])
  assert.equal(await result.addQuestionToExam(q, ctx), 'success')
  assert.equal(writes.length, 2)
  assert.equal(writes[0].body.content, q.imageUrls[0])
  assert.equal(writes[1].body.answer, q.children[0].imageUrls[1])
  assert.ok(writes[1].body.parent_id)
})

test('学习通编辑器的个人作答保留公式图片和多空顺序，不复制标签及事件', async t => {
  const { parsers } = openPage(t, `
    <section class="questionLi" id="10">
      <div class="mark_name"><span class="colorShallow">计算题</span>写出公式</div>
      <textarea name="answerEditor10">&lt;p&gt;由图可知&lt;img src="formula.svg?x=1&amp;amp;y=2" onerror="invalid()"&gt;&lt;/p&gt;</textarea>
    </section>
    <section class="questionLi" id="20">
      <div class="mark_name"><span class="colorShallow">填空题</span>选图</div>
      <div class="Answer sub_que_div" dataid="1"><div class="textDIV"></div></div>
      <div class="Answer sub_que_div" dataid="2"><div class="textDIV">乙</div></div>
      <input name="answerEditor1" value="&lt;img src='/option.png'&gt;">
    </section>`)
  const result = await parsers.exam(destination())
  assert.deepEqual(fields(result), [
    ['calculation', '写出公式', [], '由图可知 https://preview.invalid/formula.svg?x=1&y=2'],
    ['fill_blank', '选图', [], 'https://preview.invalid/option.png###乙'],
  ])
  assert.deepEqual([...result.questions[0].imageUrls], ['https://preview.invalid/formula.svg?x=1&y=2'])
  assert.deepEqual([...result.questions[1].imageUrls], ['https://preview.invalid/option.png'])
})
