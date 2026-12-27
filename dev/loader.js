// 这个函数随安装包写入脚本猫，不能依赖外部模块或页面上的全局 GM 接口。
export function startLoader(origin, publicKey, connect) {
  const cacheKey = 'zerror.dev.lastBuild'
  const algorithm = { name: 'ECDSA', namedCurve: 'P-256' }
  let current
  let dispose
  let pending
  let stopped = false

  // 业务脚本（包括网页请求桥）不能使用加载器新增的本机连接权限。
  function request(options) {
    const url = new URL(options.url)
    if (url.protocol !== 'https:' || !connect.includes(url.hostname)) {
      options.onerror?.(new Error('请求域名不在脚本授权范围内'))
      return
    }
    return GM_xmlhttpRequest({ ...options, url: url.href })
  }

  function run(execute) {
    execute(window, unsafeWindow, request, GM_getValue, GM_setValue, GM_deleteValue,
      GM_addValueChangeListener, GM_removeValueChangeListener, cleanup => { dispose = cleanup })
  }

  async function apply(build) {
    if (!build || stopped || build.id === current?.id) return
    const key = await crypto.subtle.importKey('jwk', publicKey, algorithm, false, ['verify'])
    const valid = await crypto.subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' }, key,
      Uint8Array.from(atob(build.signature), char => char.charCodeAt(0)),
      new TextEncoder().encode(build.code),
    )
    if (!valid) throw new Error('本机构建签名校验失败')
    if (stopped) return

    // 先校验、编译成功，再卸载旧实例。只把需要的 API 作为局部参数传入。
    const execute = new Function('window', 'unsafeWindow', 'GM_xmlhttpRequest',
      'GM_getValue', 'GM_setValue', 'GM_deleteValue', 'GM_addValueChangeListener',
      'GM_removeValueChangeListener', '__zerrorOnDispose', build.code + '\n//# sourceURL=ZError.dev.js')
    dispose?.()
    dispose = undefined
    try {
      run(execute)
    } catch (error) {
      dispose?.()
      if (current) run(current.execute)
      throw error
    }
    current = { id: build.id, execute }
    if (GM_getValue(cacheKey)?.id !== build.id) GM_setValue(cacheKey, build)
    console.info('[ZError] 已加载本机构建', build.id)
  }

  function nextBuild() {
    return new Promise((resolve, reject) => {
      const fail = () => reject(new Error('本地开发服务未连接'))
      pending = GM_xmlhttpRequest({
        method: 'GET', url: origin + '/bundle?since=' + (current?.id || ''),
        anonymous: true, timeout: 25000,
        onload(response) {
          if (response.status === 204) return resolve()
          if (response.status !== 200) return fail()
          try { resolve(JSON.parse(response.responseText)) } catch (error) { reject(error) }
        },
        onabort: fail, onerror: fail, ontimeout: fail,
      })
    })
  }

  async function watch() {
    let retry = 1000
    while (!stopped) {
      try {
        await apply(await nextBuild())
        retry = 1000
      } catch (error) {
        if (stopped) break
        if (retry === 1000) console.warn('[ZError]', error.message)
        if (!current) {
          try { await apply(GM_getValue(cacheKey)) } catch (e) { console.error('[ZError]', e) }
        }
        await new Promise(resolve => setTimeout(resolve, retry))
        retry = Math.min(retry * 2, 30000)
      }
    }
  }

  if (!crypto.subtle) {
    console.warn('[ZError] 开发加载器需要 HTTPS 页面来验证构建签名')
    return
  }
  window.addEventListener('pagehide', event => {
    if (event.persisted) return
    stopped = true
    pending?.abort?.()
  }, { once: true })
  watch()
}
