<template>
  <div class="ze-export-area" :class="{ 'ze-cap ze-list-empty': !list.items.length }" :aria-busy="generating">
    <div v-if="list.added" class="ze-export-merge" role="group" aria-label="新题处理">
      <p role="status" aria-atomic="true">解析到 <strong>{{ list.added }}</strong> 道新题，加入清单吗？</p>
      <div class="ze-export-choices">
        <button type="button" class="ze-export-ignore" :disabled="busy"
          @click="decide('ignore')">暂不加入</button>
        <button v-if="list.items.length" type="button" class="ze-export-replace" :disabled="busy"
          title="所有页面的清单都将替换为本页题目" @click="decide('replace')">替换为 {{ list.batch.length }} 题</button>
        <button type="button" class="ze-export-add" :disabled="busy"
          @click="decide('append')">{{ list.items.length ? '追加' : '加入 ' + list.added + ' 题' }}</button>
      </div>
    </div>
    <div v-else-if="list.undo" role="status" class="ze-export-notice">
      {{ list.undo.message }}
      <button type="button" :disabled="busy" @click="list.restore">撤销</button>
    </div>
    <p v-else-if="!list.items.length" role="status">题目清单为空</p>
    <button v-if="list.canAddPage" type="button"
      class="ze-export-use-page" :disabled="busy" @click="decide('use-page')">添加本页 {{ list.available }} 题</button>
    <div v-if="error" role="alert" class="ze-hint ze-error">{{ error }}</div>
    <div v-if="list.items.length" class="ze-export-row">
      <button type="button" class="ze-export-clear" :disabled="busy"
        title="清空所有页面共用的题目清单" @click="decide('clear')">清空</button>
      <span class="ze-export-format">
        <select v-model="list.format" aria-label="导出格式" :disabled="generating">
          <option v-for="(label, value) in formats" :key="value" :value="value">{{ label }}</option>
        </select>
        <PanelIcon name="down" :size="13" />
      </span>
      <button class="ze-cap ze-action ze-export" type="button" :disabled="busy" @click="download">
        {{ generating ? '生成中…' : '导出 ' + list.items.length + ' 题' }}
      </button>
    </div>
  </div>
</template>

<script setup>
import { computed, ref, onBeforeUnmount } from 'vue'
import PanelIcon from './PanelIcon.js'
import { downloadExport, formats, makeExport } from '../utils/question-export.js'

const props = defineProps({ list: { type: Object, required: true }, disabled: Boolean })
const generating = ref(false)
const busy = computed(() => props.disabled || generating.value)
const error = ref('')
let disposed = false

function decide(action) {
  if (busy.value) return
  error.value = ''
  props.list.decide(action)
}

async function download() {
  if (busy.value || !props.list.items.length) return
  error.value = ''
  const { items, format } = props.list
  if (!props.list.sync() || props.list.items !== items) return
  generating.value = true
  try {
    const blob = await makeExport(items, format)
    if (!disposed) downloadExport(blob, format, items.length)
  } catch {
    error.value = '导出失败，请重试或换一种格式'
  } finally {
    generating.value = false
  }
}

onBeforeUnmount(() => { disposed = true })
</script>
