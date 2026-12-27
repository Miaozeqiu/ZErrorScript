import assert from 'node:assert/strict'
import { generateKeyPairSync, sign, webcrypto } from 'node:crypto'
import { runInNewContext } from 'node:vm'
import test from 'node:test'
import { startLoader } from './loader.js'

const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' })
const origin = 'http://127.0.0.1:5197'

function bundle(id, code) {
  const signature = sign('sha256', Buffer.from(code), { key: privateKey, dsaEncoding: 'ieee-p1363' })
  return { id, code, signature: signature.toString('base64') }
}

// 模拟脚本猫的异步回调，停止在下一次长轮询或重试，不发真实请求。
function boot(cached) {
  const calls = []
  const state = { cached, calls, attempts: 0, events: [] }
  let next
  const wait = () => new Promise(resolve => { next = resolve })
  const sandbox = {
    crypto: webcrypto, atob, TextEncoder, URL, window: { addEventListener() {} }, unsafeWindow: state,
    console: { info() {}, warn() {}, error() {} },
    GM_setValue: (_, value) => { state.cached = value },
    GM_getValue: () => state.cached,
    GM_deleteValue() {}, GM_addValueChangeListener() {}, GM_removeValueChangeListener() {},
    GM_xmlhttpRequest: opts => { calls.push(opts); next?.() },
    setTimeout() { state.attempts++; next() },
  }
  const args = [origin, publicKey.export({ format: 'jwk' }), ['campuses.zerror.cc']]
  runInNewContext(`(${startLoader})(...${JSON.stringify(args)})`, sandbox)
  state.respond = async data => {
    const done = wait()
    const request = calls.at(-1)
    if (data) request.onload({ status: 200, responseText: JSON.stringify(data) })
    else request.onerror()
    await done
  }
  return state
}

test('热替换先卸载旧实例，同一版本不重复执行', async () => {
  const state = boot()
  const first = bundle('a', "unsafeWindow.events.push('a'); __zerrorOnDispose(() => unsafeWindow.events.push('dispose'))")
  const second = bundle('b', "unsafeWindow.events.push('b')")
  await state.respond(first)
  await state.respond(first)
  await state.respond(second)
  assert.deepEqual(state.events, ['a', 'dispose', 'b'])
  assert.equal(state.calls.at(-1).url, origin + '/bundle?since=b')
  assert.equal(state.cached.id, 'b')
})

test('拒绝无效签名，断线时只运行已验证的缓存', async () => {
  const cached = bundle('a', "unsafeWindow.events.push('cached')")
  const state = boot(cached)
  await state.respond({ ...cached, code: "unsafeWindow.events.push('invalid')" })
  assert.deepEqual(state.events, ['cached'])
  assert.equal(state.attempts, 1)
  const offline = boot(cached)
  await offline.respond()
  assert.deepEqual(offline.events, ['cached'])
  const corrupt = boot({ ...cached, code: "unsafeWindow.events.push('tampered')" })
  await corrupt.respond()
  assert.deepEqual(corrupt.events, [])
})

test('新实例启动异常时恢复旧构建，业务请求无法访问开发端口', async () => {
  const state = boot()
  await state.respond(bundle('good', `
    GM_xmlhttpRequest({url: '${origin}/bundle', onerror: () => unsafeWindow.events.push('blocked')})
    __zerrorOnDispose(() => unsafeWindow.events.push('dispose'))
  `))
  await state.respond(bundle('bad', "throw Error('startup failed')"))
  assert.deepEqual(state.events, ['blocked', 'dispose', 'blocked'])
  assert.equal(state.cached.id, 'good')
  assert.equal(state.calls.length, 2)
})
