import assert from 'node:assert/strict'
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
