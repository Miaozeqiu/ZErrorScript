import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { readFileSync } from 'node:fs'
import { resolve } from 'path'
import { version } from './package.json'
import { bankHost, bankOrigin } from './src/utils/question-bank.js'

const icon = readFileSync(resolve(__dirname, 'src/assets/panel/monkey-32.png'), 'base64')
// 更名后仍使用脚本猫的原条目 5270 作为更新来源。
const scriptName = 'ZE Script - 学习通，Mooc，智慧职教网课题目导出与分享'
const installURL = `https://scriptcat.org/scripts/code/5270/${encodeURIComponent(scriptName)}.user.js`

// 在转译完成后写入脚本头，避免 esbuild 删除 @match、@grant 等注释。
function userscript({ banner }) {
  return {
    name: 'userscript-header',
    generateBundle(_, bundle) {
      for (const chunk of Object.values(bundle)) {
        if (chunk.type === 'chunk' && chunk.isEntry) {
          chunk.code = banner + '\n' + chunk.code
        }
      }
    }
  }
}

export default defineConfig(({ command, mode }) => ({
  plugins: [
    vue(),
    userscript({
      banner: `// ==UserScript==
// @name         ${scriptName}
// @namespace    http://tampermonkey.net/
// @version      ${version}
// @description  跨页整理学习通、中国大学 MOOC 和智慧职教的题目，自动去重并预览题图与公式。可导出 Word、Excel、PDF、TXT、JSON，也可批量上传到 ZError 校园题库。
// @author       ZError
// @homepageURL  ${bankOrigin}/
// @supportURL   https://github.com/Miaozeqiu/ZErrorScript/issues
// @match        *://*.chaoxing.com/*
// @match        *://*.icourse163.org/*
// @match        ${bankOrigin}/*
// @match        *://*.zyk.icve.com.cn/*
// @grant        GM_xmlhttpRequest
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_deleteValue
// @grant        GM_addValueChangeListener
// @grant        GM_removeValueChangeListener
// @grant        unsafeWindow
// @connect      scriptcat.org
// @connect      app.zaizhexue.top
// @connect      campuses.zerror.cc
// @connect      ${bankHost}
// @connect      api.doubanflix.com
// @connect      mooc1-api.chaoxing.com
// @connect      p.ananas.chaoxing.com
// @run-at       document-start
// @license      MIT
// @icon         data:image/png;base64,${icon}${mode === 'loader' ? '' : `
// @downloadURL  ${installURL}
// @updateURL    ${installURL}`}
// ==/UserScript==`
    })
  ],
  build: {
    minify: false, // 禁用压缩以增加代码可读性
    lib: {
      entry: resolve(__dirname, 'src/main.js'),
      name: 'BilibiliTampermonkey',
      fileName: 'bilibili-window',
      formats: ['iife']
    },
    rollupOptions: {
      output: {
        entryFileNames: 'bilibili-window.user.js'
      }
    },
    outDir: 'dist',
    emptyOutDir: true
  },
  server: { cors: false },
  define: command === 'build' ? {
    'process.env.NODE_ENV': JSON.stringify(process.env.NODE_ENV || 'production')
  } : {}
}))
