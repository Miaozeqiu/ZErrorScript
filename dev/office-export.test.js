import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { strFromU8, unzipSync } from 'fflate'
import { JSDOM } from 'jsdom'
import { createDocx, createXlsx } from '../src/utils/office-export.js'
import { exportQuestion } from '../src/utils/question-format.js'

const { DOMParser } = new JSDOM().window
const parser = new DOMParser()

function unpack(bytes, main) {
  assert.ok(bytes instanceof Uint8Array)
  const parts = {}
  for (const [name, data] of Object.entries(unzipSync(bytes))) {
    if (name.includes('/media/')) {
      parts[name] = data
      continue
    }
    const xml = parser.parseFromString(strFromU8(data), 'application/xml')
    assert.equal(xml.querySelector('parsererror'), null, name)
    assert.equal(xml.querySelector('[TargetMode="External"]'), null)
    parts[name] = xml
  }
  assert.equal(parts['_rels/.rels'].querySelector('Relationship').getAttribute('Target'), main)
  for (const item of parts['[Content_Types].xml'].querySelectorAll('Override')) {
    assert.ok(parts[item.getAttribute('PartName').slice(1)])
  }
  const [dir, file] = main.split('/')
  for (const item of parts[`${dir}/_rels/${file}.rels`].querySelectorAll('Relationship')) {
    assert.ok(parts[dir + '/' + item.getAttribute('Target')])
  }
  return parts
}

function readSheet(questions) {
  const parts = unpack(createXlsx(questions), 'xl/workbook.xml')
  const book = parts['xl/workbook.xml']
  assert.equal(book.querySelector('sheet').getAttribute('name'), '试题汇编')
  const sheet = parts['xl/worksheets/sheet1.xml']
  assert.equal(sheet.querySelector('pageSetUpPr').getAttribute('fitToPage'), '1')
  assert.equal(sheet.querySelector('pageSetup').getAttribute('fitToWidth'), '1')
  assert.equal(sheet.querySelector('f'), null)
  assert.equal(sheet.querySelector('pane').getAttribute('state'), 'frozen')
  const rows = Array.from(sheet.querySelectorAll('row'), row => Array.from(row.children, cell => {
    assert.equal(cell.getAttribute('t'), 'inlineStr')
    return cell.textContent
  }))
  return { rows, range: sheet.querySelector('autoFilter').getAttribute('ref') }
}

const questions = [
  exportQuestion({ type: 'reading', title: '阅读材料 A < B & C', children: [
    { type: 'single_choice', title: '=1+2', options: ['<b>3</b>', '+2'], answer: 'A' },
    { type: 'fill_blank', title: '第一行\n第二行', answer: '2######4' },
  ] }),
  exportQuestion({ type: 'short_answer', title: '空题' }),
  exportQuestion({ type: 'true_false', title: '个人判断', answer: '对' }, true),
  exportQuestion({ type: 'short_answer', title: '个人空题' }, true),
]

test('Word 使用 A4，按层级保留中文题干、选项、多空与个人作答', () => {
  const doc = unpack(createDocx(questions), 'word/document.xml')['word/document.xml']
  const [size] = doc.getElementsByTagName('w:pgSz')
  assert.equal(size.getAttribute('w:w'), '11906')
  assert.equal(size.getAttribute('w:h'), '16838')
  assert.equal(doc.getElementsByTagName('w:br').length, 3)
  const lines = Array.from(doc.getElementsByTagName('w:p'), paragraph => paragraph.textContent)
  assert.deepEqual(lines, [
    '试题汇编', '1. 【阅读理解】阅读材料 A < B & C',
    '1.1. 【单选题】=1+2', 'A. <b>3</b>', 'B. +2', '答案　A',
    '1.2. 【填空题】第一行第二行', '答案　第 1 空  2第 2 空  未填写第 3 空  4',
    '2. 【简答题】空题', '暂无答案', '3. 【判断题】个人判断', '我的作答　对', '4. 【简答题】个人空题', '未作答',
  ])
})

test('Excel 冻结筛选表头，个人作答分列，公式和 HTML 保持纯文本', () => {
  const { rows, range } = readSheet(questions)
  assert.equal(range, 'A1:F7')
  assert.deepEqual(rows, [
    ['题号', '题型', '题干', '选项', '答案', '我的作答'],
    ['1', '阅读理解', '阅读材料 A < B & C', '', '', ''],
    ['1.1', '单选题', '=1+2', 'A. <b>3</b>\nB. +2', 'A', ''],
    ['1.2', '填空题', '第一行\n第二行', '', '第 1 空  2\n第 2 空  未填写\n第 3 空  4', ''],
    ['2', '简答题', '空题', '', '暂无答案', ''],
    ['3', '判断题', '个人判断', '', '', '对'],
    ['4', '简答题', '个人空题', '', '', '未作答'],
  ])
})

test('Excel 续行能拼回全部内容，不截断 Unicode 字符、换行或第 27 项', () => {
  const title = '文'.repeat(32766) + '📚末尾'
  const answer = '换行\n'.repeat(260) + '末尾'
  const options = Array.from({ length: 27 }, (_, i) => String(i))
  const { rows, range } = readSheet([exportQuestion({ type: 'short_answer', title, answer, options }, true)])
  assert.equal(range, 'A1:E3')
  assert.equal(rows[0][4], '我的作答')
  assert.equal(rows[2][0], '1（续 2）')
  assert.equal(rows[1][2] + rows[2][2], title)
  assert.equal(rows[1][4] + rows[2][4], answer)
  assert.match(rows[1][3], /Z\. 25\n27\. 26$/)
  assert.ok(rows.flat().every(text => text.length <= 32767 && text.split('\n').length <= 254))
})

const src = 'https://img.invalid/q?size=110&v=2'
const png = readFileSync(new URL('../src/assets/panel/monkey-32.png', import.meta.url))
const picture = { width: 32, height: 32, data: 'data:image/png;base64,' + png.toString('base64') }

test('Word 和 Excel 把材料、题干、选项和答案的相同图片内嵌一份，缺图保留原地址', () => {
  const missing = 'https://img.invalid/unavailable.png?x=2&y=3'
  const questions = [exportQuestion({
    title: '阅读 ' + src, type: 'reading', imageUrls: [src], children: [{
      type: 'short_answer', title: src, options: [src, missing], answer: src, imageUrls: [src, missing],
    }],
  })]
  const pictures = new Map([[src, picture]])
  const word = unpack(createDocx(questions, pictures), 'word/document.xml')
  const excel = unpack(createXlsx(questions, pictures), 'xl/workbook.xml')
  for (const [files, main, dir] of [[word, 'word/document.xml', 'word'], [excel, 'xl/worksheets/sheet1.xml', 'xl']]) {
    assert.equal(Object.keys(files).filter(f => f.includes('/media/')).length, 1)
    assert.deepEqual(Buffer.from(files[dir + '/media/image1.png']), png)
    assert.ok(files[main].documentElement.textContent.includes(missing))
    assert.ok(!files[main].documentElement.textContent.includes(src))
    const container = dir === 'word' ? files[main] : files['xl/drawings/drawing1.xml']
    assert.deepEqual(Array.from(container.getElementsByTagName('a:blip'), el => el.getAttribute('r:embed')),
      Array(4).fill('rIdImage1'))
  }
  assert.equal(excel['xl/drawings/_rels/drawing1.xml.rels'].querySelector('Relationship').getAttribute('Target'),
    '../media/image1.png')
  assert.deepEqual(Array.from(excel['xl/drawings/drawing1.xml'].getElementsByTagName('xdr:col'), el => el.textContent),
    ['2', '2', '3', '4'])
})

test('Excel 带长文本和多张图片的题目按行展开，图片不越过行底', () => {
  const answer = '逐步推导\n'.repeat(50)
  const question = exportQuestion({ title: Array(15).fill(src).join(' '), imageUrls: [src], answer: answer.trim() })
  const pictures = new Map([[src, { ...picture, width: 320, height: 560 }]])
  const files = unpack(createXlsx([question], pictures), 'xl/workbook.xml')
  const rows = [...files['xl/worksheets/sheet1.xml'].querySelectorAll('row')]
  assert.ok(rows.length > 3)
  assert.equal(rows.slice(1).map(row => row.children[4].textContent).join(''), answer.trim())
  const anchors = files['xl/drawings/drawing1.xml'].getElementsByTagName('xdr:oneCellAnchor')
  assert.equal(anchors.length, 15)
  for (const anchor of anchors) {
    const row = rows[anchor.getElementsByTagName('xdr:row')[0].textContent]
    const y = Number(anchor.getElementsByTagName('xdr:rowOff')[0].textContent)
    const height = Number(anchor.getElementsByTagName('xdr:ext')[0].getAttribute('cy'))
    const points = Number(row.getAttribute('ht'))
    assert.ok(points <= 409 && (y + height) / 12700 <= points)
  }
})

test('Word 将两张公式图按原顺序嵌在同一段，按正文宽高缩小，保留原图文件', () => {
  const first = 'https://site.invalid/eq-one', second = 'https://site.invalid/eq-two'
  const q = exportQuestion({
    title: '若 ' + first + ' 且 ' + second + ' ，求 x。', answer: '3', type: 'calculation',
    imageUrls: [first, second], imageSizes: [{ width: 77 }, { height: 24 }],
  })
  const pictures = new Map(q.imageUrls.map(url => [url, { ...picture, width: 308, height: 96 }]))
  const doc = unpack(createDocx([q], pictures), 'word/document.xml')
  const paragraph = doc['word/document.xml'].getElementsByTagName('w:p')[1]
  const content = [...paragraph.getElementsByTagName('w:r')].map(node => {
    const drawing = node.getElementsByTagName('wp:extent')[0]
    if (!drawing) return node.textContent
    assert.equal(Number(drawing.getAttribute('cx')), 77 * 9525)
    assert.equal(Number(drawing.getAttribute('cy')), 24 * 9525)
    return node.getElementsByTagName('a:blip')[0].getAttribute('r:embed')
  })
  assert.deepEqual(content, ['1. 【计算题】', '若 ', 'rIdImage1', ' 且 ', 'rIdImage2', ' ，求 x。'])
  assert.deepEqual(Buffer.from(doc['word/media/image1.png']), png)
})
