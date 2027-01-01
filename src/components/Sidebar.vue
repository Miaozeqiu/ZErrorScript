<template>
  <aside
    class="ze-sidebar" :aria-label="displayName"
    :data-state="!visible ? 'hidden' : collapsed ? 'collapsed' : 'expanded'"
  >
    <button
      v-if="collapsed" ref="launcher" type="button" class="ze-launcher"
      aria-label="展开侧边栏" title="展开侧边栏" aria-controls="zerror-sidebar-content"
      aria-expanded="false" @click="setCollapsed(false)"
    >
      <PanelIcon name="expand" :size="14" />
      <img :src="avatar" alt="" draggable="false" />
    </button>
    <div id="zerror-sidebar-content" class="ze-dock" :inert="collapsed || undefined">
      <div class="ze-header" :inert="$slots.overlay ? true : undefined">
        <img class="ze-avatar" :src="avatar" alt="" draggable="false" />
        <span class="ze-title" lang="en">{{ displayName }}</span>
        <small>v{{ version }}</small>
        <button
          ref="collapseButton" type="button" class="ze-collapse"
          aria-label="收起侧边栏" title="收起侧边栏" aria-controls="zerror-sidebar-content"
          aria-expanded="true" @click="setCollapsed(true)"
        >
          <PanelIcon name="collapse" :size="24" />
        </button>
      </div>
      <nav class="ze-nav" :inert="$slots.overlay ? true : undefined" :aria-label="displayName + ' 导航'">
        <div class="ze-rail" :style="{ '--ze-tabs': pages.length, '--ze-index': pages.findIndex(tab => tab.id === page) }">
          <button
            v-for="tab in pages" :key="tab.id" type="button"
            :aria-label="tab.label" :title="tab.label"
            :aria-current="tab.id === page ? 'page' : undefined"
            @click="emit('update:page', tab.id)"
          >
            <span>{{ tab.text }}</span>
          </button>
        </div>
      </nav>
      <div ref="view" class="ze-view" :inert="$slots.overlay ? true : undefined">
        <div :key="page" class="ze-page"><slot /></div>
      </div>
      <div v-if="$slots.actions" class="ze-sidebar-actions" :inert="$slots.overlay ? true : undefined"><slot name="actions" /></div>
      <slot name="overlay" />
    </div>
  </aside>
</template>

<script setup>
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import PanelIcon from './PanelIcon.js'
import avatar from '../assets/panel/monkey.jpg'
import { version } from '../../package.json'
import { getSavedWindowState, saveWindowState } from '../utils/preference.js'

const props = defineProps({ page: { type: String, required: true } })
const emit = defineEmits(['update:page', 'dismiss'])
const displayName = 'ZE Script'
const pages = [
  { id: 'upload', text: '题目', label: '题目清单' },
  { id: 'campus', text: '校园题库', label: '校园题库' },
]
const view = ref(null)
const launcher = ref(null)
const collapseButton = ref(null)
const narrow = window.matchMedia?.('(max-width: 760px)')
const collapsed = ref(narrow?.matches || getSavedWindowState())
const visible = ref(true)

watch(() => props.page, () => {
  emit('dismiss')
  view.value.scrollTop = 0
}, { flush: 'post' })

function setCollapsed(value) {
  emit('dismiss')
  collapsed.value = value
  if (!narrow?.matches) saveWindowState(value)
  nextTick(() => (value ? launcher : collapseButton).value?.focus({ preventScroll: true }))
}

// 窄屏打开时不改变桌面偏好，恢复窗口大小后沿用原来的展开状态。
function onBreakpoint() {
  emit('dismiss')
  collapsed.value = narrow.matches || getSavedWindowState()
}

function onKeydown(event) {
  if (event.key !== 'F9' || event.ctrlKey || event.metaKey || event.altKey) return
  event.preventDefault()
  if (event.repeat) return
  if (event.shiftKey) {
    visible.value = true
    setCollapsed(false)
  } else {
    emit('dismiss')
    visible.value = !visible.value
  }
}

onMounted(() => {
  narrow?.addEventListener('change', onBreakpoint)
  window.addEventListener('keydown', onKeydown, true)
})
onBeforeUnmount(() => {
  narrow?.removeEventListener('change', onBreakpoint)
  window.removeEventListener('keydown', onKeydown, true)
})
</script>
