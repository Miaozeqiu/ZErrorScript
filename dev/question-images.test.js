import assert from 'node:assert/strict'
import test from 'node:test'
import { JSDOM } from 'jsdom'
import { effectScope, nextTick, shallowRef } from 'vue'
import { questionContent, readImageSource } from '../src/parsers/content.js'
import { addQuestionToExam, needsUpload } from '../src/parsers/chaoxing/import.js'
import { useQuestionImages } from '../src/components/useQuestionImages.js'
import { exportParts, imageParts, imageSource, recordImages } from '../src/utils/question-images.js'

const src = 'https://img.invalid/graph.svg?a=1&b=2'
const data = 'data:image/png;base64,AA=='
const blob = 'blob:https://site.invalid/uuid'
const questions = [{ imageUrls: [src], children: [{ imageUrls: [src] }] }]

test('题库记录识别新站图片和历史题图，其他站点及普通网页链接保持文本', () => {
  const current = 'https://tiku.zerrorai.com/images/figure.png'
  const earlier = 'https://cdn.zerror.cc/images/old.jpg'
  assert.deepEqual(recordImages([current, earlier, 'https://tiku.zerrorai.com/campus',
    'https://other.zerrorai.com/figure.png', 'https://tiku.zerrorai.com.invalid/figure.png']), [current, earlier])
})

test('懒加载与富文本图片按所在页面补全，保留网址参数，普通网址保持文本', () => {
  const { document } = new JSDOM('<img src="placeholder.gif" data-srcset="../q.svg 1x, ../q2.svg 2x">',
    { url: 'https://site.invalid/dir/quiz' }).window
  const img = document.querySelector('img')
  Object.defineProperty(img, 'currentSrc', { value: img.src })
  assert.equal(readImageSource(img), 'https://site.invalid/q.svg')
  const reader = questionContent()
  const title = reader.readEditor('题<img src="./fig.png">干<br>参考 https://example.invalid/<script>脚本</script>', document)
  const q = reader.finish({ title, options: [], answer: '' })
  assert.equal(q.title, '题 https://site.invalid/dir/fig.png 干\n参考 https://example.invalid/')
  assert.deepEqual(q.imageUrls, ['https://site.invalid/dir/fig.png'])
  const small = 'https://img.invalid/graph.svg'
  assert.deepEqual(imageParts(src + ' A ' + small, [small, src]), [{ src }, { text: ' A ' }, { src: small }])
  for (const invalid of ['javascript:void(0)', 'data:text/html,abc', 'file:///local', 'https://a:b@site.invalid/', '#']) {
    assert.equal(imageSource(invalid, document.baseURI), '')
  }
})

test('临时图片只供本地预览和导出，整组材料题不会部分上传', async () => {
  const { document } = new JSDOM('<img src="' + data + '"><img src="' + blob + '">').window
  const reader = questionContent()
  reader.readEditor('<img src="' + src + '">', document)
  const title = reader.read(document.body)
  const child = reader.finish({ title, type: 'short_answer', options: [], answer: '1' })
  assert.equal(child.title, '[本地图1] [本地图2]')
  assert.deepEqual(child.imageUrls, [data, blob])
  const picture = { width: 100, height: 50, data }
  const parts = exportParts(child.title, child.imageUrls, new Map([[blob, picture]]))
  assert.deepEqual(parts, [{ text: '[图片不可用]' }, { text: ' ' }, { src: blob, picture }])
  const parent = { type: 'reading', title: '阅读材料', children: [child] }
  let requests = 0
  const context = { courseId: 2, folderId: 3, token: 'local', request() { requests++ } }
  assert.equal(needsUpload(parent, null, true), false)
  assert.equal(await addQuestionToExam(parent, context), 'failed')
  assert.equal(requests, 0)
})

// 模拟脚本管理器和图片解码，断网与跨标签事件都可控。
function setup(t) {
  const storage = new Map(), listeners = new Map()
  const requests = [], drawings = []
  const state = { offline: false, full: false, wait: false }
  const api = {
    GM_getValue: key => storage.get(key),
    GM_setValue(key, value) {
      if (state.full) throw new Error('quota')
      storage.set(key, value)
    },
    GM_deleteValue: key => storage.delete(key),
    GM_addValueChangeListener(key, callback) { listeners.set(key, callback); return key },
    GM_removeValueChangeListener: key => listeners.delete(key),
    Image: class {
      naturalWidth = 110
      naturalHeight = 40
      removeAttribute() {}
      set src(value) {
        requests.push(value)
        if (!state.wait) queueMicrotask(() => state.offline ? this.onerror?.() : this.onload?.())
      }
    },
    document: {
      createElement: () => ({
        getContext: () => ({ drawImage: (_, x, y, width, height) => drawings.push([width, height]) }),
        toDataURL: () => data,
      }),
    },
  }
  Object.assign(globalThis, api)
  const scope = effectScope()
  const items = shallowRef([]), undo = shallowRef(null)
  const cache = scope.run(() => useQuestionImages(items, undo))
  t.after(() => {
    scope.stop()
    for (const key of Object.keys(api)) delete globalThis[key]
    assert.equal(listeners.size, 0)
  })
  return { cache, scope, items, undo, state, storage, listeners, requests, drawings }
}

test('只下载已加入的图片，重复引用去重，矢量图高分辨率绘制，清空后可离线撤销', async t => {
  const { cache, items, undo, storage, requests, drawings, state } = setup(t)
  assert.equal(requests.length, 0)
  items.value = questions
  await nextTick()
  const prepared = await cache.prepare(questions)
  assert.deepEqual(requests, [src])
  assert.deepEqual(drawings, [[330, 120]])
  assert.deepEqual(prepared.get(src), { data, width: 110, height: 40 })
  assert.equal(storage.size, 1)
  state.offline = true
  undo.value = { items: questions }
  items.value = []
  await nextTick()
  assert.equal(storage.size, 0)
  items.value = questions
  undo.value = null
  await nextTick()
  assert.equal(storage.size, 1)
  assert.deepEqual(await cache.prepare(questions), prepared)
  assert.deepEqual(requests, [src])
  items.value = []
  await nextTick()
  assert.equal(cache.pictures.size, 0)
  assert.equal(storage.size, 0)
})

test('异站图片稍后同步可恢复缺图，取消尚未完成的请求也能结束导出等待', async t => {
  const { cache, items, listeners, state, storage, requests } = setup(t)
  state.offline = true
  items.value = questions
  await nextTick()
  assert.equal((await cache.prepare(questions)).size, 0)
  const [[key, change]] = listeners
  storage.set(key, { src, width: 42, height: 30, data })
  change()
  assert.equal(cache.pictures.get(src).width, 42)
  assert.equal(listeners.size, 0)
  assert.deepEqual(requests, [src])
  state.wait = true
  cache.retry(src)
  const waiting = cache.prepare(questions)
  items.value = []
  await nextTick()
  assert.equal((await waiting).size, 0)
  assert.equal(storage.size, 0)
})

test('脚本存储已满时仍能用本页图片导出，内嵌图片不重复写入', async t => {
  const { cache, items, state, storage } = setup(t)
  state.full = true
  items.value = questions
  await nextTick()
  assert.equal((await cache.prepare(questions)).size, 1)
  state.full = false
  items.value = [{ imageUrls: [data] }]
  await nextTick()
  assert.equal((await cache.prepare(items.value)).size, 1)
  assert.equal(storage.size, 0)
})

test('句中两张高清公式遵循各自声明的宽高，文字顺序不变，保留原始像素', () => {
  const { document } = new JSDOM(`
    <div>若<img src="/eq1" width="77">且<img src="/eq2" style="height:1.5em">，求 x。</div>
  `, { url: 'https://site.invalid/quiz' }).window
  const reader = questionContent()
  const title = reader.read(document.querySelector('div'))
  const question = reader.finish({ title, options: [], answer: '3' })
  assert.equal(question.title, '若 https://site.invalid/eq1 且 https://site.invalid/eq2 ，求 x。')
  assert.deepEqual(question.imageSizes, [{ width: 77 }, { height: 24 }])
  const original = { width: 308, height: 96, data }
  const pictures = new Map(question.imageUrls.map(url => [url, original]))
  const parts = exportParts(title, question.imageUrls, pictures, question.imageSizes)
  assert.deepEqual(parts.map(part => part.picture || part.text), [
    '若 ', { width: 77, height: 24, data }, ' 且 ', { width: 77, height: 24, data }, ' ，求 x。',
  ])
  assert.equal(original.width, 308)
  assert.equal(original.height, 96)
})

test('学习通公式链接在回读时按行高显示，普通示意图保持原尺寸，缺图仍可复制地址', () => {
  const formula = 'https://mooc1.chaoxing.com/ananas/latex/p/45?key=a%2Bb'
  const original = { width: 400, height: 96, data }
  const pictures = new Map([[formula, original], [src, original]])
  const parts = exportParts('展开 ' + formula + ' 看图 ' + src, [formula, src], pictures)
  assert.deepEqual(parts[1].picture, { width: 100, height: 24, data })
  assert.equal(parts[3].picture, original)
  assert.deepEqual(exportParts(formula, [formula], new Map()), [{ text: formula }])
})

test('数字、符号、嵌套文本和富文本上下标在正文中保留含义', () => {
  const { document } = new JSDOM('').window
  const reader = questionContent()
  const html = '2<sup><b>3</b></sup> + 10<sup>−2</sup>，H<sub>2</sub>O，x<span style="vertical-align:super">n+1</span>，y<sub>k</sub>'
  assert.equal(reader.readEditor(html, document), '2³ + 10⁻²，H₂O，xⁿ⁺¹，yₖ')
  assert.equal(reader.readEditor('a<sup>2x</sup> + b<sub>α</sub>', document), 'a^(2x) + b_(α)')
})

test('MathML 上下标、分式、根号保留含义，忽略重复的源码与视觉层', () => {
  const { document } = new JSDOM('').window
  const reader = questionContent()
  const html = `若<span class="katex"><span class="katex-mathml"><math><semantics>
    <mrow><msup><mi>x</mi><mn>2</mn></msup><mo>+</mo><mfrac><mn>1</mn><mn>2</mn></mfrac><mo>=</mo><mn>4</mn></mrow>
    <annotation encoding="application/x-tex">不重复导出第二种表示</annotation></semantics></math></span>
    <span class="katex-html" aria-hidden="true">重复的视觉层</span></span>，求 x。`
  assert.equal(reader.readEditor(html, document).replace(/\s+/g, ''), '若x²+1/2=4，求x。')
  const fraction = `<math><mfrac><mrow><msub><mi>x</mi><mn>1</mn></msub><mo>+</mo><mn>2</mn></mrow>
    <msqrt><mrow><mi>y</mi><mo>+</mo><mn>1</mn></mrow></msqrt></mfrac></math>`
  assert.equal(reader.readEditor(fraction, document), '(x₁+2)/(√(y+1))')
  assert.equal(reader.readEditor('<math><msup><mfrac><mn>1</mn><mn>2</mn></mfrac><mn>2</mn></msup></math>', document), '(1/2)²')
  assert.equal(reader.readEditor('<math alttext="矩阵 A"><mtable><mtr><mtd><mn>1</mn></mtd></mtr></mtable></math>', document), '矩阵 A')
})
