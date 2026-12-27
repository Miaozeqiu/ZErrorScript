import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, sign } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { build } from 'vite'
import { waitForBuild } from './dev/build-poll.js'
import { startLoader } from './dev/loader.js'
import { campusPreview } from './dev/campus-preview.js'

const host = '127.0.0.1'
const port = Number(process.env.ZERROR_DEV_PORT || 5197)
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('ZERROR_DEV_PORT 端口无效')
const origin = `http://${host}:${port}`
const install = '/zerror-dev.user.js'
const localBank = process.argv.includes('--local-bank')
const campusUser = process.argv.find(arg => arg.startsWith('--campus-user='))?.slice('--campus-user='.length)
const preview = localBank && campusUser ? campusPreview(campusUser, origin) : null

// 私钥保存在工作区外，同一份本地项目重启时继续使用原密钥。
function loadKey() {
  const dir = join(homedir(), '.config', 'zerror-script')
  const path = join(dir, 'dev-key.pem')
  try {
    return createPrivateKey(readFileSync(path))
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
    mkdirSync(dir, { recursive: true, mode: 0o700 })
    const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' })
    writeFileSync(path, privateKey.export({ format: 'pem', type: 'pkcs8' }), { flag: 'wx', mode: 0o600 })
    return privateKey
  }
}

const key = loadKey()
const publicKey = createPublicKey(key).export({ format: 'jwk' })
const waiting = new Set()
let latest
let loader

function publish(code) {
  const id = createHash('sha256').update(code).digest('hex').slice(0, 16)
  if (id === latest?.id) return
  const header = code.match(/^\/\/ ==UserScript==[\s\S]*?\/\/ ==\/UserScript==/)?.[0]
  if (!header) throw new Error('构建缺少用户脚本头，保留上一次可用版本')
  const connect = Array.from(header.matchAll(/^\/\/ @connect\s+(\S+)/gm), match => match[1])
  const devHeader = header
    .replace(/^\/\/ @name\s+.*$/m, '// @name         ZError 开发加载器')
    .replace(/^\/\/ @description\s+.*$/m, '// @description  从本机加载并热更新 ZError 题库上传脚本')
    .replace('// ==/UserScript==', '// @connect      127.0.0.1\n// @updateURL    none\n// @downloadURL  none\n// ==/UserScript==')
  const args = JSON.stringify([origin, publicKey, connect])
  if (!loader) console.log(`[ZError] 首次安装开发加载器：${origin}${install}`)
  loader = `${devHeader}\n;(${startLoader})(...${args});\n`
  const signature = sign('sha256', Buffer.from(code), { key, dsaEncoding: 'ieee-p1363' }).toString('base64')
  latest = { id, body: JSON.stringify({ id, signature, code }) }
  console.log(`[ZError] ${id} 已就绪，通知 ${waiting.size} 个等待更新的页面`)
  for (const notify of waiting) notify()
}

function sendBuild(res) {
  res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' }).end(latest.body)
}

const server = createServer((req, res) => {
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('X-Content-Type-Options', 'nosniff')
  if (req.headers.host !== `${host}:${port}`) return res.writeHead(403).end()
  if (preview && req.url.startsWith('/campus-preview/')) return preview.handle(req, res)
  if (req.method !== 'GET') return res.writeHead(403).end()
  const [path, query] = req.url.split('?')
  if (!latest) return res.writeHead(503).end()
  if (path === install) {
    return res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' }).end(loader)
  }
  if (path !== '/bundle') return res.writeHead(404).end()
  if (new URLSearchParams(query).get('since') !== latest.id) {
    console.log(`[ZError] 发送构建 ${latest.id}`)
    return sendBuild(res)
  }
  waitForBuild(waiting, res, sendBuild)
})

await new Promise((resolve, reject) => {
  server.once('error', reject)
  server.listen(port, host, resolve)
})
const watcher = await build({
  mode: 'loader',
  define: {
    'import.meta.env.VITE_ZERROR_LOCAL_BANK': JSON.stringify(localBank),
    'import.meta.env.VITE_ZERROR_CAMPUS_PREVIEW': JSON.stringify(preview?.client ?? null),
  },
  build: { watch: {}, outDir: 'node_modules/.zerror-dev', emptyOutDir: false },
  plugins: [{
    name: 'zerror-live-build',
    writeBundle(_, bundle) {
      const entry = Object.values(bundle).find(chunk => chunk.type === 'chunk' && chunk.isEntry)
      if (entry) publish(entry.code)
    },
  }],
})

async function stop() {
  server.close()
  server.closeAllConnections()
  await watcher.close()
}
process.once('SIGINT', stop)
process.once('SIGTERM', stop)
