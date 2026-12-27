import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { readFileSync } from 'node:fs'
import { resolve } from 'path'
import { version } from './package.json'

const icon = readFileSync(resolve(__dirname, 'src/assets/panel/monkey-32.png'), 'base64')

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

export default defineConfig(({ command }) => ({
  plugins: [
    vue(),
    userscript({
      banner: `// ==UserScript==
// @name         ZError题库上传脚本
// @namespace    http://tampermonkey.net/
// @version      ${version}
// @description  ZError题库上传脚本，支持学习通，智慧职教，mooc等平台题目解析与上传
// @author       ZError
// @match        *://*.chaoxing.com/*
// @match        *://*.icourse163.org/*
// @match        *://*.zerror.cc/*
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
// @connect      tiku.zerror.cc
// @connect      api.doubanflix.com
// @connect      mooc1-api.chaoxing.com
// @connect      p.ananas.chaoxing.com
// @run-at       document-start
// @license      MIT
// @icon         data:image/png;base64,${icon}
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
