import { strToU8, zipSync } from 'fflate'
import { answerLines, optionLabel } from './question-format.js'

const ns = 'http://schemas.openxmlformats.org'
const rel = ns + '/officeDocument/2006/relationships'
const sheetNs = ns + '/spreadsheetml/2006/main'
const wordNs = ns + '/wordprocessingml/2006/main'

function escapeXml(text) {
  return text.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ud800-\udfff\ufffe\uffff]/gu, '�')
    .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
}

// Word 和 Excel 共用 OPC 包结构。所有部件都在本地生成，不引用外部模板或资源。
function pack(main, styles, sheet) {
  const dir = sheet ? 'xl' : 'word'
  const file = sheet ? 'workbook.xml' : 'document.xml'
  const type = sheet ? 'spreadsheetml' : 'wordprocessingml'
  const override = (path, kind) => `<Override PartName="/${dir}/${path}" ContentType="application/vnd.openxmlformats-officedocument.${type}.${kind}+xml"/>`
  const link = (id, kind, target) => `<Relationship Id="rId${id}" Type="${rel}/${kind}" Target="${target}"/>`
  const links = items => `<Relationships xmlns="${ns}/package/2006/relationships">${items}</Relationships>`
  const parts = {
    '[Content_Types].xml': `<Types xmlns="${ns}/package/2006/content-types">
      <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
      <Default Extension="xml" ContentType="application/xml"/>
      ${override(file, sheet ? 'sheet.main' : 'document.main')}${override('styles.xml', 'styles')}
      ${sheet ? override('worksheets/sheet1.xml', 'worksheet') : ''}</Types>`,
    '_rels/.rels': links(link(1, 'officeDocument', dir + '/' + file)),
    [`${dir}/_rels/${file}.rels`]: links(link(1, 'styles', 'styles.xml') + (sheet ? link(2, 'worksheet', 'worksheets/sheet1.xml') : '')),
    [`${dir}/${file}`]: main,
    [`${dir}/styles.xml`]: styles,
  }
  if (sheet) parts['xl/worksheets/sheet1.xml'] = sheet
  const entries = {}
  for (const [path, xml] of Object.entries(parts)) {
    entries[path] = strToU8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' + xml)
  }
  return zipSync(entries, { level: 6 })
}

function* numbered(questions, prefix = '', depth = 0) {
  for (const [index, q] of questions.entries()) {
    const number = prefix + (index + 1)
    const options = q.options.map((text, i) => `${optionLabel(i)}. ${text}`)
    yield { q, number, depth, options, answers: answerLines(q) }
    if (q.children?.length) yield* numbered(q.children, number + '.', depth + 1)
  }
}

const wordStyles = `<w:styles xmlns:w="${wordNs}">
  <w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/>
    <w:pPr><w:spacing w:after="50" w:line="330" w:lineRule="auto"/></w:pPr>
    <w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="宋体"/><w:sz w:val="23"/></w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/>
    <w:pPr><w:keepNext/><w:spacing w:after="220"/><w:jc w:val="center"/></w:pPr>
    <w:rPr><w:rFonts w:eastAsia="黑体"/><w:b/><w:color w:val="000000"/><w:sz w:val="36"/></w:rPr>
  </w:style>
</w:styles>`

function run(text, format = '') {
  const t = '<w:t xml:space="preserve">'
  const body = escapeXml(text).replace(/\r\n?|\n/g, '</w:t><w:br/>' + t).replaceAll('\t', '</w:t><w:tab/>' + t)
  return `<w:r>${format ? '<w:rPr>' + format + '</w:rPr>' : ''}${t}${body}</w:t></w:r>`
}

export function createDocx(questions) {
  const body = ['<w:p><w:pPr><w:pStyle w:val="Title"/></w:pPr>' + run('试题汇编') + '</w:p>']
  for (const { q, number, depth, options, answers } of numbered(questions)) {
    const left = 420 * depth
    const header = run(`${number}. 【${q.typeName}】`, '<w:b/>') + run(q.title)
    body.push(`<w:p><w:pPr><w:keepNext/><w:spacing w:before="170"/><w:ind w:left="${left}"/></w:pPr>${header}</w:p>`)
    for (const [i, option] of options.entries()) {
      const keep = i === options.length - 1 ? '<w:keepNext/>' : ''
      body.push(`<w:p><w:pPr>${keep}<w:ind w:left="${left + 780}" w:hanging="360"/></w:pPr>${run(option)}</w:p>`)
    }
    if (answers.length) {
      const label = q.answers.length ? (q.personal ? '我的作答　' : '答案　') : ''
      const answer = run(label + answers.join('\n'), '<w:color w:val="16584B"/>')
      body.push(`<w:p><w:pPr><w:ind w:left="${left + 420}"/></w:pPr>${answer}</w:p>`)
    }
  }
  return pack(`<w:document xmlns:w="${wordNs}"><w:body>${body.join('')}<w:sectPr>
    <w:pgSz w:w="11906" w:h="16838"/>
    <w:pgMar w:top="1260" w:right="1260" w:bottom="1260" w:left="1260" w:header="720" w:footer="720" w:gutter="0"/>
  </w:sectPr></w:body></w:document>`, wordStyles)
}

const sheetStyles = `<styleSheet xmlns="${sheetNs}">
  <fonts count="2"><font><sz val="11"/><name val="Microsoft YaHei"/></font>
    <font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Microsoft YaHei"/></font></fonts>
  <fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF19554D"/><bgColor indexed="64"/></patternFill></fill></fills>
  <borders count="1"><border/></borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="2">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="center"/></xf>
  </cellXfs>
  <cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`

// Excel 每格最多 32767 个 UTF-16 单元及 253 次换行。续行保留原字符和题号。
function splitCell(text) {
  const parts = []
  let part = ''
  let breaks = 0
  for (const ch of text.replace(/\r\n?/g, '\n')) {
    if (part.length + ch.length > 32767 || (ch === '\n' && breaks === 253)) {
      parts.push(part)
      part = ''
      breaks = 0
    }
    if (ch === '\n') breaks++
    part += ch
  }
  parts.push(part)
  return parts
}

export function createXlsx(questions) {
  const items = [...numbered(questions)]
  const personal = items.some(item => item.q.personal)
  const standard = !personal || items.some(item => !item.q.personal)
  const headers = ['题号', '题型', '题干', '选项', ...(standard ? ['答案'] : []), ...(personal ? ['我的作答'] : [])]
  const widths = [10, 14, 48, 32, 26, 26]
  const columns = headers.map((_, i) => `<col min="${i + 1}" max="${i + 1}" width="${widths[i]}" customWidth="1"/>`)
  const rows = []

  function appendRow(values) {
    const index = rows.length + 1
    const cells = values.map((value, i) => {
      // 强制内联字符串，不将以 =、+ 等符号开头的题目解析成公式。
      const text = escapeXml(value).replace(/_(?=x[0-9a-f]{4}_)/gi, '_x005F_')
      return `<c r="${optionLabel(i)}${index}" t="inlineStr" s="${index === 1 ? 1 : 0}"><is><t xml:space="preserve">${text}</t></is></c>`
    })
    rows.push(`<row r="${index}"${index === 1 ? ' ht="27" customHeight="1"' : ''}>${cells.join('')}</row>`)
  }

  appendRow(headers)
  for (const { q, number, options, answers } of items) {
    const fields = [q.title, options.join('\n')]
    if (standard) fields.push(q.personal ? '' : answers.join('\n'))
    if (personal) fields.push(q.personal ? answers.join('\n') : '')
    const parts = fields.map(splitCell)
    const count = Math.max(...parts.map(p => p.length))
    for (let i = 0; i < count; i++) {
      appendRow([i ? `${number}（续 ${i + 1}）` : number, q.typeName, ...parts.map(p => p[i] ?? '')])
    }
  }
  const range = `A1:${optionLabel(headers.length - 1)}${rows.length}`
  return pack(`<workbook xmlns="${sheetNs}" xmlns:r="${rel}"><bookViews><workbookView/></bookViews>
    <sheets><sheet name="试题汇编" sheetId="1" r:id="rId2"/></sheets>
    <definedNames><definedName name="_xlnm.Print_Titles" localSheetId="0">'试题汇编'!$1:$1</definedName></definedNames></workbook>`,
    sheetStyles, `<worksheet xmlns="${sheetNs}"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><dimension ref="${range}"/>
      <sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>
      <cols>${columns.join('')}</cols><sheetData>${rows.join('')}</sheetData><autoFilter ref="${range}"/>
      <pageMargins left="0.35" right="0.35" top="0.45" bottom="0.45" header="0.2" footer="0.2"/>
      <pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"/></worksheet>`)
}
