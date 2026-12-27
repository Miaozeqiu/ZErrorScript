<template>
  <section class="ze-preview" aria-label="题目清单">
    <div ref="bar" class="ze-preview-bar">
      <strong>题目清单</strong>
      <span class="ze-preview-count">
        第
        <span
          v-if="questions.length > 1" class="ze-count-chip ze-locate" :class="{ 'is-dragging': drag }"
          title="左右拖动定位题目"
          role="slider" tabindex="0" aria-label="定位题目" aria-valuemin="1"
          :aria-valuemax="questions.length" :aria-valuenow="number"
          :aria-valuetext="'第 ' + number + ' 题，共 ' + questions.length + ' 题'"
          @pointerdown="start" @pointermove="move" @pointerup="finish"
          @pointercancel="cancel" @lostpointercapture="cancel" @keydown="onKey"
        >{{ number }}</span>
        <span v-else class="ze-count-chip">1</span>
        题，共 {{ questions.length }} 题
      </span>
    </div>
    <div v-if="counts" class="ze-metrics" role="status">
      <span><b>{{ counts.add }}</b>新增</span>
      <span><b>{{ counts.update }}</b>更新</span>
      <span><b>{{ counts.skip }}</b>跳过</span>
    </div>
    <div ref="list" class="ze-preview-body" role="list">
      <div
        v-for="(question, i) in questions" :key="i" class="ze-cap ze-preview-item"
        :class="{ 'is-target': (drag ? number : target) === i + 1 }" role="listitem"
      >
        <QuestionContent
          :question="question" :number="i + 1" :status="statuses[i]"
        />
      </div>
    </div>
  </section>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import QuestionContent from './QuestionContent.vue'

const props = defineProps({
  questions: { type: Array, required: true },
  counts: Object,
  statuses: { type: Array, required: true },
})

const bar = ref(null)
const list = ref(null)
const drag = ref(null)
const target = ref(null)
const reading = ref(1)
const number = computed(() => drag.value?.number ?? target.value ?? reading.value)
const clamp = value => Math.max(1, Math.min(props.questions.length, value))
let view
let jumpPosition

// 手动滚动时跟随标题下方的题卡。拖动或按键定位时，保留用户指定的题号。
function syncReading() {
  if (drag.value || view.scrollTop === jumpPosition) return
  jumpPosition = undefined
  target.value = null
  const cards = list.value.children
  if (view.scrollTop <= 0) {
    reading.value = 1
  } else if (view.scrollTop + view.clientHeight >= view.scrollHeight - 1) {
    reading.value = cards.length
  } else {
    const line = bar.value.getBoundingClientRect().bottom + 24
    let first = 0
    let last = cards.length - 1
    while (first < last) {
      const mid = Math.floor((first + last) / 2)
      if (cards[mid].getBoundingClientRect().bottom <= line) first = mid + 1
      else last = mid
    }
    reading.value = first + 1
  }
}

onMounted(() => {
  view = list.value.closest('.ze-view')
  view.addEventListener('scroll', syncReading, { passive: true })
  syncReading()
})
onBeforeUnmount(() => view?.removeEventListener('scroll', syncReading))

watch(() => props.questions, () => {
  drag.value = null
  jumpPosition = undefined
  syncReading()
}, { flush: 'post' })

function locate(value) {
  target.value = clamp(value)
  const card = list.value.children[target.value - 1]
  // 只滚动侧栏，整张题卡已可见时保留当前阅读位置。
  const bounds = view.getBoundingClientRect()
  const rect = card.getBoundingClientRect()
  const top = bounds.top + bar.value.offsetHeight + 8
  if (rect.top < top || rect.bottom > bounds.bottom - 8) {
    view.scrollTop += rect.top - top
  }
  jumpPosition = view.scrollTop
}

function start(event) {
  if (event.button !== 0 || event.isPrimary === false || drag.value) return
  event.currentTarget.setPointerCapture(event.pointerId)
  drag.value = { id: event.pointerId, x: event.clientX, start: number.value, number: number.value }
}

function move(event) {
  const state = drag.value
  if (!state || state.id !== event.pointerId) return
  const dx = event.clientX - state.x
  // 靠右的手柄到屏幕边缘空间有限，长试卷也能一次拖到末题。
  const distance = Math.min(22, 88 / (props.questions.length - 1))
  const steps = Math.round(Math.max(0, Math.abs(dx) - 3) / distance)
  state.number = clamp(state.start + Math.sign(dx) * steps)
}

function finish(event) {
  if (drag.value?.id !== event.pointerId) return
  move(event)
  const { number, x } = drag.value
  drag.value = null
  if (Math.abs(event.clientX - x) > 3) locate(number)
}

function cancel(event) {
  if (drag.value?.id === event.pointerId) drag.value = null
}

function onKey(event) {
  if (drag.value) {
    if (event.key === 'Escape') drag.value = null
    return
  }
  const next = {
    ArrowLeft: number.value - 1, ArrowRight: number.value + 1,
    ArrowDown: number.value - 1, ArrowUp: number.value + 1,
    Home: 1, End: props.questions.length,
  }[event.key]
  if (next == null) return
  event.preventDefault()
  event.stopPropagation()
  locate(next)
}
</script>
