import { answerLines, optionLabel } from './question-format.js'
import { exportParts } from './question-images.js'
import { imageSize, loadImage } from './image-data.js'

// A4，以磅排版，按 180 dpi 栅格化。用本机中文字体绘制，不依赖阅读器的字体库。
const WIDTH = 595, HEIGHT = 842, SCALE = 2.5
const LEFT = 44, TOP = 80, BOTTOM = 776, LINE = 21
const BLUE = '#264969', INK = '#263744', BROWN = '#88522d'
const font = (size, weight = 400) =>
  `${weight} ${size}px "PingFang SC", "Microsoft YaHei", "Noto Sans CJK SC", sans-serif`
const body = font(11.5), bold = font(12, 600)

function wrap(ctx, text, width) {
  const result = []
  for (const paragraph of text.split(/\r\n?|\n/)) {
    let line = ''
    for (const char of paragraph) {
      if (line && ctx.measureText(line + char).width > width) {
        result.push(line)
        line = ''
      }
      line += char
    }
    result.push(line)
  }
  return result
}

// 行内小图和公式随文字换行，大图独占一行。图片按整行高度分页，不切开。
function richLines(ctx, parts, width) {
  const lines = []
  let fragments = [], cursor = 0, height = LINE
  function flush() {
    lines.push({ fragments, height })
    fragments = []
    cursor = 0
    height = LINE
  }
  for (const part of parts) {
    if (part.picture) {
      const size = imageSize(part.picture, width, 410, 0.75)
      const large = size.height > LINE * 2
      if (cursor && (large || cursor + size.width > width)) flush()
      fragments.push({ picture: part.picture, ...size, offset: cursor })
      height = Math.max(height, size.height + 5)
      cursor += size.width
      if (large) flush()
    } else {
      let buffer = ''
      function emit() {
        if (!buffer) return
        fragments.push({ text: buffer, offset: cursor })
        cursor += ctx.measureText(buffer).width
        buffer = ''
      }
      for (const ch of part.text.replace(/\r\n?/g, '\n')) {
        if (ch === '\n' || cursor + ctx.measureText(buffer + ch).width > width) {
          emit()
          flush()
          if (ch === '\n') continue
        }
        if (!cursor && !buffer && ch === ' ' && lines.length) continue
        buffer += ch
      }
      emit()
    }
  }
  if (fragments.length || !lines.length) flush()
  return lines
}

function layout(ctx, question, number, pictures, depth = 0) {
  const rows = []
  const left = LEFT + Math.min(depth, 5) * 16
  function paragraph(text, label, x, color, face, gap, continuation = false) {
    ctx.font = bold
    const start = x + (label ? ctx.measureText(label).width + 7 : 0)
    ctx.font = face
    const width = WIDTH - LEFT - start
    const parts = exportParts(text, question.imageUrls, pictures, question.imageSizes)
    const lines = parts.some(p => p.picture) ? richLines(ctx, parts, width)
      : wrap(ctx, parts.map(p => p.text).join(''), width).map(line => ({ line, height: LINE }))
    const total = lines.reduce((n, row) => n + row.height, 0)
    lines.forEach((line, i) => rows.push({
      ...line, start, color, face, x, label: i || continuation ? '' : label,
      gap: i ? 0 : gap, keep: i ? line.height : total,
    }))
  }
  const { typeName, title, options, children } = question
  paragraph((typeName ? '【' + typeName + '】' : '') + title, number, left, BLUE, bold, depth ? 7 : 13)
  options.forEach((option, i) => paragraph(option, optionLabel(i) + '.', left + 16, INK, body, i ? 0 : 2))
  const label = question.answers.length ? (question.personal ? '我的作答' : '答案') : ''
  answerLines(question).forEach((answer, i) => {
    paragraph(answer, label, left + 16, BROWN, body, i ? 0 : 4, i > 0)
  })
  children.forEach((child, i) => {
    for (const row of layout(ctx, child, `（${i + 1}）`, pictures, depth + 1)) rows.push(row)
  })
  // 一页能放下的整题一起移动。长材料题则按子题、段落、行逐级分页。
  const height = rows.reduce((sum, row) => sum + row.height + row.gap, 0) - rows[0].gap
  if (height <= BOTTOM - TOP) rows[0].keep = height
  return rows
}

function jpeg(canvas) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(blob => {
      if (blob?.type === 'image/jpeg') resolve(blob)
      else reject(new Error('无法生成 PDF 页面'))
    }, 'image/jpeg', 0.94)
  })
}

// 所有页面共用一条绘图指令，各页的 /Sheet 指向各自的 JPEG。
// 结构文本仅使用 ASCII，二进制流直接写入 Blob，交叉引用按实际字节数计算。
function pdf(images, width, height) {
  const parts = [new Blob(['%PDF-1.4\n%', new Uint8Array([255, 255, 255, 255]), '\n'])]
  const offsets = [0]
  let size = parts[0].size
  function object(...content) {
    const chunk = new Blob([offsets.length + ' 0 obj\n', ...content, '\nendobj\n'])
    offsets.push(size)
    parts.push(chunk)
    size += chunk.size
  }
  const kids = images.map((_, i) => `${4 + 2 * i} 0 R`).join(' ')
  object('<< /Type /Catalog /Pages 2 0 R >>')
  object(`<< /Type /Pages /Count ${images.length} /Kids [${kids}] /MediaBox [0 0 ${WIDTH} ${HEIGHT}] >>`)
  const command = `q ${WIDTH} 0 0 ${HEIGHT} 0 0 cm /Sheet Do Q`
  object(`<< /Length ${command.length} >>\nstream\n${command}\nendstream`)
  for (const image of images) {
    object(`<< /Type /Page /Parent 2 0 R /Contents 3 0 R /Resources << /XObject << /Sheet ${offsets.length + 1} 0 R >> >> >>`)
    object(`<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${image.size} >>\nstream\n`, image, '\nendstream')
  }
  parts.push(`xref\n0 ${offsets.length}\n0000000000 65535 f \n`)
  for (const offset of offsets.slice(1)) parts.push(String(offset).padStart(10, '0') + ' 00000 n \n')
  parts.push(`trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${size}\n%%EOF\n`)
  return new Blob(parts, { type: 'application/pdf' })
}

export async function createPdf(questions, pictures = new Map()) {
  if (!questions.length) throw new Error('没有可导出的题目')
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(WIDTH * SCALE)
  canvas.height = Math.round(HEIGHT * SCALE)
  const ctx = canvas.getContext('2d', { alpha: false })
  if (!ctx) throw new Error('当前浏览器无法生成 PDF')
  ctx.scale(canvas.width / WIDTH, canvas.height / HEIGHT)
  const images = []
  let y
  function newPage() {
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, WIDTH, HEIGHT)
    ctx.fillStyle = BLUE
    ctx.font = font(20, 700)
    ctx.fillText('试题汇编', LEFT, 50)
    ctx.fillStyle = '#cbd5df'
    ctx.fillRect(LEFT, 64, WIDTH - 2 * LEFT, 1)
    ctx.fillRect(LEFT, 790, WIDTH - 2 * LEFT, 0.75)
    ctx.fillStyle = BROWN
    ctx.fillRect(LEFT, 63, 80, 2)
    ctx.font = font(10)
    ctx.textAlign = 'right'
    ctx.fillText(`第 ${images.length + 1} 页`, WIDTH - LEFT, 809)
    ctx.textAlign = 'left'
    y = TOP
  }
  try {
    newPage()
    for (const [i, question] of questions.entries()) {
      for (const row of layout(ctx, question, `${i + 1}.`, pictures)) {
        const keep = row.keep > BOTTOM - TOP ? Math.max(row.height, 2 * LINE) : row.keep
        if (y + row.gap + keep > BOTTOM && y > TOP) {
          images.push(await jpeg(canvas))
          newPage()
        }
        if (y > TOP) y += row.gap
        ctx.fillStyle = row.color
        if (row.label) {
          ctx.font = bold
          ctx.fillText(row.label, row.x, y + 15 + (row.height - LINE) / 2)
        }
        ctx.font = row.face
        if (row.fragments) {
          for (const part of row.fragments) {
            const x = row.start + part.offset
            if (part.picture) {
              const image = await loadImage(part.picture.data)
              ctx.drawImage(image, x, y + (row.height - part.height) / 2, part.width, part.height)
            } else {
              ctx.fillText(part.text, x, y + 15 + (row.height - LINE) / 2)
            }
          }
        } else {
          ctx.fillText(row.line, row.start, y + 15)
        }
        y += row.height
      }
    }
    images.push(await jpeg(canvas))
    return pdf(images, canvas.width, canvas.height)
  } finally {
    canvas.width = canvas.height = 0
  }
}
