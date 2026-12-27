<template>
  <div class="ze-cap ze-field">
    <label class="ze-field-label" :for="id">{{ label }}</label>
    <button
      v-if="!hideManage" type="button" class="ze-manage"
      :title="'添加或管理' + label"
      :aria-label="'添加或管理' + label"
      @click="close(); emit('manage')"
    >
      <PanelIcon name="add" :size="20" />
    </button>
    <div ref="picker" class="ze-picker" :class="{ 'is-open': open, 'is-disabled': disabled }">
      <input
        :id="id"
        ref="input"
        v-model="query"
        class="ze-input"
        role="combobox"
        autocomplete="off"
        aria-autocomplete="list"
        :aria-expanded="open"
        :aria-controls="open ? listId : undefined"
        :aria-activedescendant="open && active >= 0 ? optionId(active) : undefined"
        :title="selectedName || undefined"
        :placeholder="placeholder"
        :disabled="disabled"
        @focus="show"
        @click="show"
        @blur="close"
        @keydown.stop="onKeydown"
        @keypress.stop
        @keyup.stop
      />
      <button
        v-if="(query || selectedName) && !disabled"
        type="button" class="ze-clear"
        :aria-label="'清空' + label"
        @mousedown.prevent
        @click="clear"
      >
        <PanelIcon name="clear" :size="14" />
      </button>
      <button
        type="button" class="ze-chevron" tabindex="-1"
        :aria-label="(open ? '收起' : '展开') + label + '列表'"
        :disabled="disabled"
        @mousedown.prevent
        @click="toggle"
      >
        <PanelIcon name="down" :size="14" />
      </button>
    </div>
    <Teleport to="body">
      <div
        v-if="open"
        :id="listId" ref="menu" class="ze-menu"
        role="listbox" :aria-label="label"
        @mousedown.prevent
      >
        <div
          v-for="(option, index) in filtered"
          :id="optionId(index)" :key="option.ID"
          class="ze-option" :class="{ 'is-active': active === index }"
          role="option" :aria-selected="isSelected(option)" :title="option.Name"
          @click="choose(option)"
        >
          <span>{{ option.Name }}</span>
          <PanelIcon v-if="isSelected(option)" name="selected" :size="15" />
        </div>
        <div v-if="!filtered.length" class="ze-empty" role="status">没有匹配的{{ label }}</div>
      </div>
    </Teleport>
  </div>
</template>

<script setup>
import { computed, nextTick, ref, useId, watch } from 'vue'
import PanelIcon from './PanelIcon.js'

const props = defineProps({
  label: { type: String, required: true },
  options: { type: Array, required: true },
  disabled: Boolean,
  hideManage: Boolean,
  placeholder: String,
  selectedId: [String, Number],
})
const emit = defineEmits(['clear', 'select', 'manage'])
const id = 'ze-choice-' + useId()
const listId = id + '-list'
const optionId = index => listId + '-' + index
const isSelected = option => String(option.ID) === String(props.selectedId)
const picker = ref(null)
const input = ref(null)
const menu = ref(null)
const open = ref(false)
const active = ref(-1)
const selectedName = computed(() => props.options.find(isSelected)?.Name || '')
// null 表示尚未输入，手动删空文字也只是搜索，只有清空按钮会取消选择。
const draft = ref(null)
const filtered = computed(() => {
  const keyword = draft.value?.trim().toLowerCase()
  return keyword ? props.options.filter(item => item.Name?.toLowerCase().includes(keyword)) : props.options
})
const query = computed({
  get: () => draft.value ?? selectedName.value,
  set(value) {
    draft.value = value
    show()
  },
})

function show() {
  if (props.disabled || open.value) return
  active.value = filtered.value.findIndex(isSelected)
  open.value = true
  // 焦点始终留在当前组合框，切换字段时由上一个输入框的 blur 关闭菜单。
  input.value.focus({ preventScroll: true })
}

function close() {
  draft.value = null
  open.value = false
  active.value = -1
}

function toggle() {
  if (open.value) return close()
  show()
}

function clear() {
  draft.value = null
  if (selectedName.value) emit('clear')
  show()
}

function choose(option) {
  if (!open.value || !option || props.disabled) return
  close()
  if (!isSelected(option)) emit('select', option)
}

function revealActive() {
  const list = menu.value
  const item = list?.children[active.value]
  if (!item) return
  if (item.offsetTop < list.scrollTop) list.scrollTop = item.offsetTop
  const bottom = item.offsetTop + item.offsetHeight
  if (bottom > list.scrollTop + list.clientHeight) list.scrollTop = bottom - list.clientHeight
}

function onKeydown(event) {
  if (event.isComposing || event.keyCode === 229) return
  if (event.key === 'Escape' && open.value) {
    event.preventDefault()
    close()
  } else if (event.key === 'Enter') {
    // 选中后继续按住回车也不能提交宿主页面表单。
    event.preventDefault()
    if (open.value && !event.repeat) choose(filtered.value[Math.max(active.value, 0)])
  } else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
    event.preventDefault()
    show()
    const count = filtered.value.length
    if (!count) return
    const step = event.key === 'ArrowDown' ? 1 : -1
    const start = active.value < 0 && step < 0 ? count : active.value
    active.value = (start + step + count) % count
    nextTick(revealActive)
  }
}

function position() {
  if (!menu.value || !picker.value) return
  const rect = picker.value.getBoundingClientRect()
  const view = picker.value.closest('.ze-upload-body, .ze-view')?.getBoundingClientRect()
  if (view && (rect.bottom <= view.top || rect.top >= view.bottom)) return close()
  const viewport = window.visualViewport
  const left = (viewport?.offsetLeft ?? 0) + 8
  const top = (viewport?.offsetTop ?? 0) + 8
  const width = Math.max(0, (viewport?.width ?? window.innerWidth) - 16)
  const height = Math.max(0, (viewport?.height ?? window.innerHeight) - 16)
  if (!rect.width || rect.bottom < top || rect.top > top + height) return close()

  const gap = 8
  const above = rect.top - top - gap
  const below = top + height - rect.bottom - gap
  const upwards = below < 200 && above > below
  const menuWidth = Math.min(width, Math.max(160, rect.width))
  const style = menu.value.style
  style.transformOrigin = upwards ? 'bottom' : 'top'
  style.width = menuWidth + 'px'
  style.left = Math.max(left, Math.min(rect.left, left + width - menuWidth)) + 'px'
  style.maxHeight = Math.max(0, Math.min(240, upwards ? above : below)) + 'px'
  style.top = (upwards ? rect.top - gap - menu.value.offsetHeight : rect.bottom + gap) + 'px'
}

watch(() => props.disabled, disabled => { if (disabled) close() })
watch([filtered, () => props.selectedId], () => {
  if (!open.value) return
  active.value = filtered.value.findIndex(isSelected)
  position()
  revealActive()
}, { flush: 'post' })

watch(open, (visible, _, onCleanup) => {
  if (!visible) return
  position()
  revealActive()
  const controller = new AbortController()
  const { signal } = controller
  const observer = new ResizeObserver(position)
  observer.observe(picker.value)
  observer.observe(menu.value)
  const dialog = picker.value.closest('.ze-upload-dialog')
  if (dialog) observer.observe(dialog)
  // 下拉列表挂在 body，滑入过程中打开时需在侧栏停稳后重新对齐。
  const dock = picker.value.closest('.ze-dock')
  dock?.addEventListener('transitionend', event => {
    if (event.target === dock && event.propertyName === 'transform') position()
  }, { signal })
  window.addEventListener('resize', position, { signal })
  window.addEventListener('scroll', position, { signal, capture: true })
  window.visualViewport?.addEventListener('resize', position, { signal })
  window.visualViewport?.addEventListener('scroll', position, { signal })
  // 先让题旁和批量按钮记录按下时的禁用状态，再丢弃搜索词。
  document.addEventListener('pointerdown', event => {
    if (!picker.value?.contains(event.target) && !menu.value?.contains(event.target)) close()
  }, { signal })
  onCleanup(() => {
    controller.abort()
    observer.disconnect()
  })
}, { flush: 'post' })

defineExpose({ close, searching: computed(() => draft.value !== null) })
</script>
