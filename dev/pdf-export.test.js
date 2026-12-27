import assert from 'node:assert/strict'
import test from 'node:test'
import { createPdf } from '../src/utils/pdf-export.js'
import { exportQuestion } from '../src/utils/question-format.js'

// 记录每页的排版指令。用包含零字节、换行和高位字节的替代流检查 PDF 字节偏移。
function recordPages(t, fail = false) {
  const pages = []
  let lines = []
  const ctx = {
    scale() {}, fillRect() {},
    measureText(text) { return { width: [...text].length * 12 } },
    fillText(text, x, y) {
      if (this.textAlign !== 'right') assert.ok(x + this.measureText(text).width <= 595 - 44)
      assert.ok(y >= 0 && y < 842)
      lines.push({ text, x, y })
    },
  }
  const canvas = {
    getContext: () => ctx,
    toBlob(callback, type) {
      assert.equal(type, 'image/jpeg')
      assert.deepEqual([this.width, this.height], [1488, 2105])
      const data = Uint8Array.of(255, 216, 0, 10, 233, pages.length, 255, 217)
      pages.push({ lines, data })
      lines = []
      queueMicrotask(() => callback(fail ? null : new Blob([data], { type })))
    },
  }
  const original = globalThis.document
  let created = 0
  globalThis.document = { createElement(tag) {
    assert.equal(tag, 'canvas')
    assert.equal(++created, 1)
    return canvas
  } }
  t.after(() => {
    if (original) globalThis.document = original
    else delete globalThis.document
    assert.equal(canvas.width, 0)
    assert.equal(canvas.height, 0)
  })
  return pages
}

test('PDF 保留材料小题、填空空位和个人作答状态，答案列对齐', async t => {
  const pages = recordPages(t)
  await createPdf([
    exportQuestion({ type: 'reading', title: '材料一\n材料二', children: [
      { type: 'fill_blank', title: '请填空', answer: '甲######丙' },
      { type: 'single_choice', title: '请选择', options: ['正确', '错误'] },
    ] }),
    exportQuestion({ type: 'short_answer', title: '尚未提交' }, true),
  ])
  assert.equal(pages.length, 1)
  const { lines } = pages[0]
  const text = lines.map(row => row.text)
  assert.deepEqual(text, [
    '试题汇编', '第 1 页', '1.', '【阅读理解】材料一', '材料二',
    '（1）', '【填空题】请填空', '答案', '第 1 空  甲', '第 2 空  未填写', '第 3 空  丙',
    '（2）', '【单选题】请选择', 'A.', '正确', 'B.', '错误', '暂无答案',
    '2.', '【简答题】尚未提交', '未作答',
  ])
  assert.equal(new Set(lines.filter(row => row.text.includes(' 空 ')).map(row => row.x)).size, 1)
})

test('PDF 将放不下的短题整体移到下一页', async t => {
  const pages = recordPages(t)
  await createPdf([
    exportQuestion({ title: Array(29).fill('材料').join('\n') }),
    exportQuestion({ title: '下一题', options: ['甲', '乙', '丙'], answer: 'A' }),
  ])
  assert.equal(pages.length, 2)
  assert.equal(pages[1].lines[2].text, '2.')
  assert.equal(pages[1].lines.at(-1).text, 'A')
})

test('超长题干、选项和答案跨页不丢字，逐页核对二进制流和交叉引用表', async t => {
  const pages = recordPages(t)
  const title = '题干'.repeat(850), option = '选项'.repeat(900), answer = '答案正文'.repeat(510)
  const blob = await createPdf([exportQuestion({ type: 'single_choice', title, options: [option], answer })])
  assert.equal(blob.type, 'application/pdf')
  assert.ok(pages.length > 3)
  const body = pages.flatMap(({ lines }, i) => {
    assert.equal(lines[1].text, `第 ${i + 1} 页`)
    assert.ok(lines.slice(2).every(row => row.y > 64 && row.y < 790))
    return lines.slice(2).map(row => row.text)
  })
  assert.equal(body.join(''), '1.【单选题】' + title + 'A.' + option + '答案' + answer)
  const bytes = Buffer.from(await blob.arrayBuffer())
  const pdf = bytes.toString('latin1')
  assert.ok(pdf.startsWith('%PDF-1.4'))
  assert.ok(pdf.includes(`/Count ${pages.length} /Kids`))
  assert.ok(pdf.includes('/MediaBox [0 0 595 842]'))
  const xref = Number(/startxref\n(\d+)\n%%EOF/.exec(pdf)[1])
  const [header, count, , ...entries] = pdf.slice(xref).split('\n')
  assert.equal(header, 'xref')
  const total = 3 + pages.length * 2
  assert.equal(count, '0 ' + (total + 1))
  for (let i = 0; i < total; i++) {
    const offset = Number(entries[i].slice(0, 10))
    assert.ok(pdf.startsWith(`${i + 1} 0 obj\n`, offset))
  }
  const streams = [...pdf.matchAll(/\/DCTDecode \/Length (\d+) >>\nstream\n/g)]
  assert.equal(streams.length, pages.length)
  streams.forEach((match, i) => {
    const offset = match.index + match[0].length
    assert.deepEqual(bytes.subarray(offset, offset + Number(match[1])), Buffer.from(pages[i].data))
  })
})

test('空题集与 JPEG 编码失败时终止导出并释放画布', async t => {
  await assert.rejects(createPdf([]), /没有可导出/)
  recordPages(t, true)
  await assert.rejects(createPdf([exportQuestion({ title: '题目' })]), /无法生成 PDF 页面/)
})
