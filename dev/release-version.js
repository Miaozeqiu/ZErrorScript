import { readFileSync } from 'node:fs'

// 与在浙学助手保持相同的补丁号规则。重跑同一次工作流沿用原版本。
const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
const run = process.argv[2]
if (!/^[1-9]\d*$/.test(run) || !/^\d+\.\d+\.\d+$/.test(version)) {
  throw new Error('发布需要三段式基础版本号和正整数运行编号')
}
const [major, minor, patch] = version.split('.')
console.log(`${major}.${minor}.${BigInt(patch) + BigInt(run) - 1n}`)
