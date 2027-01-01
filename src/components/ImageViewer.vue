<template>
  <dialog ref="dialog" class="ze-image-viewer" aria-label="查看题目图片"
    @close="emit('close')" @click.self="dialog.close()" @wheel.prevent.stop="wheel"
    @keydown.stop="key" @keyup.stop>
    <button type="button" class="ze-viewer-close" autofocus aria-label="关闭图片" title="关闭（Esc）" @click="dialog.close()">
      <PanelIcon name="clear" :size="22" />
    </button>
    <div ref="stage" class="ze-viewer-stage" @click.self="dialog.close()">
      <img ref="image" :src="src" alt="题目图片" :class="{ 'is-zoomed': scale > 1 }" referrerpolicy="no-referrer"
        draggable="false" @click="toggle" @pointerdown="start" @pointermove="move"
        @pointerup="end" @pointercancel="end" @lostpointercapture="end"
        :style="{ transform }" />
    </div>
    <div class="ze-viewer-tools" role="group" aria-label="图片缩放">
      <button type="button" aria-label="缩小" aria-keyshortcuts="-" title="缩小（−）" :disabled="scale <= min" @click="step(-1)">
        <PanelIcon name="minus" :size="20" />
      </button>
      <button class="ze-viewer-ratio" type="button" :aria-label="'当前缩放 ' + percent + '%，恢复全图'"
        aria-keyshortcuts="0" title="恢复全图（0）" @click="reset">{{ percent }}%</button>
      <button type="button" aria-label="放大" aria-keyshortcuts="Plus =" title="放大（+）" :disabled="scale >= max" @click="step(1)">
        <PanelIcon name="add" :size="20" />
      </button>
    </div>
  </dialog>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import PanelIcon from './PanelIcon.js'

defineProps({ src: { type: String, required: true } })
const emit = defineEmits(['close'])
const dialog = ref(null)
const stage = ref(null)
const image = ref(null)

// 100% 对应打开时的完整图片，布局负责适应窗口，变换只作用于图片。
const levels = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4, 5, 6, 8]
const min = levels[0], max = levels.at(-1)
const scale = ref(1), x = ref(0), y = ref(0)
const percent = computed(() => Math.round(scale.value * 100))
const transform = computed(() => `translate3d(${x.value * 100}%, ${y.value * 100}%, 0) scale(${scale.value})`)
const center = { x: 0, y: 0 }

// 用全图宽高的比例平移，保留同一观察点。宽图上下的留白不参与缩放边界计算。
function pan(left, top) {
  const edge = Math.max(0, (scale.value - 1) / 2)
  x.value = Math.max(-edge, Math.min(edge, left))
  y.value = Math.max(-edge, Math.min(edge, top))
}

function point(event) {
  const box = stage.value.getBoundingClientRect()
  return {
    x: (event.clientX - box.left - box.width / 2) / (image.value.clientWidth || 1),
    y: (event.clientY - box.top - box.height / 2) / (image.value.clientHeight || 1),
  }
}

// 将图中的同一点从 from 映射到 to。滚轮保持鼠标下的细节不动，点图则移到中间。
function zoom(next, from = center, to = from) {
  const value = Math.min(max, Math.max(min, next))
  const factor = value / scale.value
  scale.value = value
  pan(to.x + (x.value - from.x) * factor, to.y + (y.value - from.y) * factor)
}

function reset() {
  scale.value = 1
  x.value = y.value = 0
}

function step(direction) {
  const next = direction > 0
    ? levels.find(v => v * 100 > percent.value) ?? max
    : levels.findLast(v => v * 100 < percent.value) ?? min
  zoom(next)
}

function wheel(event) {
  if (!event.deltaY) return
  const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? stage.value.clientHeight : 1
  const delta = event.deltaY * unit * (event.ctrlKey ? 0.01 : 0.0025)
  const factor = Math.exp(-Math.max(-0.5, Math.min(0.5, delta)))
  zoom(scale.value * factor, event.target === image.value ? point(event) : center)
}

const pointers = new Map()
let moved = false

function toggle(event) {
  if (moved) return
  if (percent.value !== 100) reset()
  else zoom(2, point(event), center)
}

function start(event) {
  if (event.button !== 0 || pointers.size >= 2) return
  moved = pointers.size > 0
  pointers.set(event.pointerId, point(event))
  event.currentTarget.setPointerCapture(event.pointerId)
}

function move(event) {
  const before = pointers.get(event.pointerId)
  if (!before) return
  const after = point(event)
  const dx = after.x - before.x, dy = after.y - before.y
  if (!moved && Math.hypot(dx * image.value.clientWidth, dy * image.value.clientHeight) < 4) return
  moved = true
  if (pointers.size === 2) {
    const other = [...pointers.values()].find(p => p !== before)
    const distance = p => Math.hypot((p.x - other.x) * image.value.clientWidth, (p.y - other.y) * image.value.clientHeight)
    const midpoint = p => ({ x: (p.x + other.x) / 2, y: (p.y + other.y) / 2 })
    if (distance(before) > 0) zoom(scale.value * distance(after) / distance(before), midpoint(before), midpoint(after))
  } else {
    pan(x.value + dx, y.value + dy)
  }
  pointers.set(event.pointerId, after)
}

function end(event) {
  pointers.delete(event.pointerId)
}

function key(event) {
  if (event.altKey || event.metaKey || event.ctrlKey) return
  switch (event.key) {
    case '+': case '=': step(1); break
    case '-': step(-1); break
    case '0': reset(); break
    case 'ArrowLeft': pan(x.value + 0.08, y.value); break
    case 'ArrowRight': pan(x.value - 0.08, y.value); break
    case 'ArrowUp': pan(x.value, y.value + 0.08); break
    case 'ArrowDown': pan(x.value, y.value - 0.08); break
    default: return
  }
  event.preventDefault()
}

function dismiss(event) {
  if (event.key === 'F9') dialog.value.close()
}
onMounted(() => {
  dialog.value.showModal()
  window.addEventListener('keydown', dismiss, true)
})
onBeforeUnmount(() => {
  window.removeEventListener('keydown', dismiss, true)
  dialog.value.close()
})
</script>
