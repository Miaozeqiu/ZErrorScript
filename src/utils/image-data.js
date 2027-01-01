// 只读清单里由 <img> 产生的地址。先走浏览器的图片加载规则，
// 仅对脚本已有权限的超星图片服务使用匿名请求，不携带题库凭据。
const allowedCDN = new Set(['p.ananas.chaoxing.com', 'mooc1-api.chaoxing.com'])
const timeout = 8000
const maxSide = 2880
const maxPixels = 5_000_000

export function loadImage(src, signal) {
  return new Promise((resolve, reject) => {
    const image = new Image()
    function stop() {
      clearTimeout(timer)
      signal?.removeEventListener('abort', fail)
      image.onload = image.onerror = null
    }
    function fail() {
      stop()
      image.removeAttribute('src')
      reject(new Error('无法读取图片'))
    }
    const timer = setTimeout(fail, timeout)
    if (signal?.aborted) return fail()
    signal?.addEventListener('abort', fail, { once: true })
    image.onload = () => {
      if (!image.naturalWidth || !image.naturalHeight) return fail()
      stop()
      resolve(image)
    }
    image.onerror = fail
    image.referrerPolicy = 'no-referrer'
    if (/^https?:/.test(src)) image.crossOrigin = 'anonymous'
    image.src = src
  })
}

function loadFromCDN(url, signal) {
  return new Promise((resolve, reject) => {
    let request
    function finish(data) {
      signal.removeEventListener('abort', abort)
      clearTimeout(timer)
      if (data) resolve(data)
      else reject(new Error('图片请求失败'))
    }
    function abort() {
      finish()
      request?.abort?.()
    }
    const timer = setTimeout(abort, timeout)
    signal.addEventListener('abort', abort, { once: true })
    request = GM_xmlhttpRequest({
      method: 'GET', url, anonymous: true, timeout, responseType: 'blob',
      onload(response) {
        const blob = response.response
        // 部分图片服务使用通用二进制类型，后续仍需浏览器成功解码成图片。
        if (response.status !== 200 || !blob?.size || blob.size > 16 * 1024 * 1024 ||
            (blob.type && !/^(?:image\/|application\/octet-stream$)/i.test(blob.type))) return finish()
        finish(blob)
      },
      onerror: () => finish(), ontimeout: () => finish(), onabort: () => finish(),
    })
  })
}

async function readSource(src, signal) {
  try {
    return await loadImage(src, signal)
  } catch (error) {
    const url = new URL(src)
    if (signal.aborted || typeof GM_xmlhttpRequest !== 'function' || url.protocol !== 'https:' ||
        url.port || !allowedCDN.has(url.hostname)) throw error
    const blob = await loadFromCDN(src, signal)
    const local = URL.createObjectURL(blob)
    try { return await loadImage(local, signal) }
    finally { URL.revokeObjectURL(local) }
  }
}

// 公式和透明图优先无损保存。大图按比例缩放，限制缓存和文档中的单图开销。
// SVG、动图等也只保留绘制后的静态像素，不把页面代码带进共享存储和文档。
export async function rasterImage(src, signal) {
  const img = await readSource(src, signal)
  const w = img.naturalWidth, h = img.naturalHeight
  const scale = Math.min(1, maxSide / Math.max(w, h), Math.sqrt(maxPixels / (w * h)))
  const canvas = document.createElement('canvas')
  const width = Math.max(1, Math.round(w * scale))
  const height = Math.max(1, Math.round(h * scale))
  // 矢量题图按更高分辨率绘制，排版仍按原尺寸，放大公式和打印时更清楚。
  const vector = /(?:^data:image\/svg\+xml|\.svg(?:[?#]|$))/i.test(src)
  const density = vector ? Math.min(3, maxSide / Math.max(width, height), Math.sqrt(maxPixels / (width * height))) : 1
  canvas.width = Math.max(1, Math.round(width * density))
  canvas.height = Math.max(1, Math.round(height * density))
  try {
    const ctx = canvas.getContext('2d')
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
    let data = canvas.toDataURL('image/png')
    if (data.length > 1200 * 1024) {
      ctx.globalCompositeOperation = 'destination-over'
      ctx.fillStyle = '#fff'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      data = canvas.toDataURL('image/jpeg', 0.93)
    }
    if (!data.startsWith('data:image/')) throw new Error('图片处理失败')
    return { width, height, data }
  } finally {
    canvas.width = canvas.height = 0
  }
}

export function imageSize(image, maxWidth, maxHeight, scale = 1) {
  const factor = Math.min(scale, maxWidth / image.width, maxHeight / image.height)
  return { width: image.width * factor, height: image.height * factor }
}
