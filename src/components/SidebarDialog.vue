<template>
  <div class="ze-dialog-layer" @click.self="dismiss">
    <section
      :id="'ze-' + name + '-dialog'" ref="dialog" class="ze-dialog" :class="'ze-' + name + '-dialog'"
      role="dialog" :aria-labelledby="'ze-' + name + '-heading'" tabindex="-1"
      @keydown.capture="handleKey" @keydown.stop @keypress.stop @keyup.stop
    >
      <header class="ze-dialog-header">
        <h2 :id="'ze-' + name + '-heading'">{{ heading }}</h2>
        <span v-if="note">{{ note }}</span>
        <button
          type="button" class="ze-dialog-close" :class="'ze-' + name + '-close'" :aria-label="closeLabel" title="关闭"
          :disabled="locked" @click="dismiss"
        >
          <PanelIcon name="clear" :size="16" />
        </button>
      </header>
      <div class="ze-dialog-body" :class="'ze-' + name + '-body'"><slot /></div>
      <div v-if="$slots.actions" class="ze-dialog-actions" :class="'ze-' + name + '-actions'"><slot name="actions" /></div>
    </section>
  </div>
</template>

<script setup>
import { onMounted, ref } from 'vue'
import PanelIcon from './PanelIcon.js'

const props = defineProps({ name: String, heading: String, note: String, closeLabel: String, locked: Boolean })
const emit = defineEmits(['close'])
const dialog = ref(null)

function dismiss() {
  if (!props.locked) emit('close')
}

// 让组合框先处理菜单内的 Escape，第二次才关闭弹窗。
function handleKey(event) {
  if (event.isComposing || event.keyCode === 229) return
  if (event.key === 'Escape') {
    if (event.target.closest('.ze-picker.is-open')) return
    // 可定制的原生选单会把选项上的按键传到弹窗，先让浏览器收起菜单。
    if (window.CSS?.supports?.('selector(select:open)') && dialog.value.querySelector('select:open')) return
    event.preventDefault()
    event.stopPropagation()
    if (!event.repeat) dismiss()
  }
  if (event.key !== 'Tab') return
  const controls = [...dialog.value.querySelectorAll('button:enabled, input:enabled, textarea:enabled, [contenteditable="true"], select:enabled')]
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
