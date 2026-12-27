<template>
  <div class="ze-upload-layer" @click.self="dismiss">
    <section
      id="ze-upload-dialog" ref="dialog" class="ze-upload-dialog"
      role="dialog" aria-labelledby="ze-upload-heading" tabindex="-1"
      @keydown.capture="handleKey" @keydown.stop @keypress.stop @keyup.stop
    >
      <header class="ze-upload-header">
        <h2 id="ze-upload-heading">{{ creating ? '新建试卷' : '上传题目' }}</h2>
        <span v-if="count && !creating">清单共 {{ count }} 题</span>
        <button
          type="button" class="ze-upload-close" :aria-label="creating ? '取消新建试卷' : '关闭上传弹窗'" title="关闭"
          :disabled="uploading" @click="dismiss"
        >
          <PanelIcon name="clear" :size="16" />
        </button>
      </header>
      <div class="ze-upload-body"><slot /></div>
      <div v-if="$slots.actions" class="ze-upload-actions"><slot name="actions" /></div>
    </section>
  </div>
</template>

<script setup>
import { onMounted, ref } from 'vue'
import PanelIcon from './PanelIcon.js'

const props = defineProps({ count: Number, uploading: Boolean, creating: Boolean })
const emit = defineEmits(['close'])
const dialog = ref(null)

function dismiss() {
  if (!props.uploading) emit('close')
}

// 让组合框先处理菜单内的 Escape，第二次才关闭弹窗。
function handleKey(event) {
  if (event.isComposing || event.keyCode === 229) return
  if (event.key === 'Escape') {
    if (event.target.closest('.ze-picker.is-open')) return
    event.preventDefault()
    event.stopPropagation()
    if (!event.repeat) dismiss()
  }
  if (event.key !== 'Tab') return
  const controls = [...dialog.value.querySelectorAll('button:enabled, input:enabled')]
    .filter(el => el.tabIndex >= 0 && getComputedStyle(el).display !== 'none')
  const first = controls[0]
  const last = controls.at(-1)
  if (!first || event.target === dialog.value || event.target === (event.shiftKey ? first : last)) {
    event.preventDefault()
    const target = event.shiftKey ? last : first
    target?.focus()
  }
}

onMounted(() => dialog.value.focus({ preventScroll: true }))
</script>
