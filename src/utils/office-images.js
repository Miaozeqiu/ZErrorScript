import { imageSize } from './image-data.js'

const emu = px => Math.max(0, Math.round(px * 9525))
const extent = size => `cx="${emu(size.width)}" cy="${emu(size.height)}"`
const drawingNs = 'http://schemas.openxmlformats.org/drawingml/2006'
const pictureNs = drawingNs + '/picture'
const officeRel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'

// 同一图片可被多个题干、选项、答案引用。文件只写一份，每次绘制单独分配对象编号。
export function officeImages(pictures) {
  const files = new Map()
  const anchors = []
  let nextId = 0
  function pictureXml(part, size, prefix) {
    const { src, picture } = part
    if (!files.has(src)) {
      const id = files.size + 1
      const extension = picture.data.startsWith('data:image/jpeg;') ? 'jpeg' : 'png'
      const binary = atob(picture.data.split(',')[1])
      const bytes = Uint8Array.from(binary, ch => ch.charCodeAt(0))
      files.set(src, { name: `media/image${id}.${extension}`, id: 'Image' + id, bytes })
    }
    const file = files.get(src)
    const id = ++nextId
    return `<${prefix}:pic><${prefix}:nvPicPr><${prefix}:cNvPr id="${id}" name="题图 ${id}"/>
      <${prefix}:cNvPicPr><a:picLocks noChangeAspect="1"/></${prefix}:cNvPicPr></${prefix}:nvPicPr>
      <${prefix}:blipFill><a:blip r:embed="rId${file.id}"/><a:stretch><a:fillRect/></a:stretch></${prefix}:blipFill>
      <${prefix}:spPr><a:xfrm><a:off x="0" y="0"/><a:ext ${extent(size)}/></a:xfrm>
      <a:prstGeom prst="rect"><a:avLst/></a:prstGeom></${prefix}:spPr></${prefix}:pic>`
  }

  function word(part, depth) {
    const size = imageSize(part.picture, Math.max(160, 540 - 28 * depth), 610)
    const pic = pictureXml(part, size, 'pic')
    return `<w:r><w:drawing><wp:inline xmlns:wp="${drawingNs}/wordprocessingDrawing"
        xmlns:a="${drawingNs}/main" xmlns:pic="${pictureNs}" xmlns:r="${officeRel}">
      <wp:extent ${extent(size)}/><wp:docPr id="${nextId}" name="题图 ${nextId}"/>
      <wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></wp:cNvGraphicFramePr>
      <a:graphic><a:graphicData uri="${pictureNs}">${pic}</a:graphicData></a:graphic>
    </wp:inline></w:drawing></w:r>`
  }

  function anchor(part, size, col, row, x, y) {
    anchors.push(`<xdr:oneCellAnchor><xdr:from><xdr:col>${col}</xdr:col><xdr:colOff>${emu(x)}</xdr:colOff>
      <xdr:row>${row}</xdr:row><xdr:rowOff>${emu(y)}</xdr:rowOff></xdr:from>
      <xdr:ext ${extent(size)}/>${pictureXml(part, size, 'xdr')}<xdr:clientData/></xdr:oneCellAnchor>`)
  }

  function drawings() {
    return `<xdr:wsDr xmlns:xdr="${drawingNs}/spreadsheetDrawing" xmlns:a="${drawingNs}/main"
      xmlns:r="${officeRel}">${anchors.join('')}</xdr:wsDr>`
  }
  return { files, word, anchor, drawings }
}
