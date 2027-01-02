<template>
  <section class="ze-preview" aria-label="题目清单">
    <div ref="bar" class="ze-preview-bar">
      <span v-if="dropIndex != null" class="ze-return-hint" role="status">松开后放到第 {{ dropIndex + 1 }} 题</span>
      <span v-else class="ze-preview-count">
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
      <button v-if="dropIndex == null" ref="sortButton" type="button" class="ze-question-sort"
        :disabled="disabled || questions.length < 2" @click="openSort">排序</button>
    </div>
    <div v-if="counts" class="ze-metrics" role="status">
      <span><b>{{ counts.add }}</b>新增</span>
      <span><b>{{ counts.update }}</b>更新</span>
      <span><b>{{ counts.skip }}</b>跳过</span>
    </div>
    <div ref="list" class="ze-preview-body" role="list">
      <div
        v-for="(question, i) in questions" :key="i" class="ze-cap ze-preview-item"
        :data-drop="dropIndex === i ? 'before' : dropIndex === questions.length && i === dropIndex - 1 ? 'after' : null"
        :class="{ 'is-target': (drag ? number : target) === i + 1 }" role="listitem"
      >
        <QuestionContent
          :question="question" :number="i + 1" :status="statuses[i]"
        >
          <template #actions>
            <div class="ze-question-tools">
              <button type="button" class="ze-question-more" :disabled="disabled"
                :aria-label="'第 ' + (i + 1) + ' 题的更多操作'" title="更多操作"
                aria-haspopup="menu" :aria-expanded="menu?.index === i" :aria-controls="menu?.index === i ? menuId : undefined"
                @click="openMenu($event, i)" @keydown.down.prevent.stop="openMenu($event, i)"
                @keydown.up.prevent.stop="openMenu($event, i)">
                <PanelIcon name="more" :size="20" />
              </button>
              <div v-if="menu?.index === i" :id="menuId" class="ze-question-menu" role="menu"
                :aria-label="'第 ' + (i + 1) + ' 题操作'" @keydown.stop="onMenuKey">
                <button type="button" class="ze-question-edit" role="menuitem" tabindex="-1"
                  aria-haspopup="dialog" @click="choose('edit', i)">编辑</button>
                <button type="button" class="ze-question-remove" role="menuitem" tabindex="-1"
                  @click="choose('remove', i)">删除</button>
              </div>
            </div>
          </template>
        </QuestionContent>
      </div>
    </div>
  </section>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import PanelIcon from './PanelIcon.js'
import QuestionContent from './QuestionContent.vue'
import { useQuestionMenu } from './useQuestionMenu.js'

const props = defineProps({
  questions: { type: Array, required: true },
  counts: Object,
  statuses: { type: Array, required: true },
  disabled: Boolean,
  dropIndex: Number,
})
const emit = defineEmits(['edit', 'remove', 'sort'])

const bar = ref(null)
const { menu, menuId, openMenu, closeMenu, onMenuKey, choose } = useQuestionMenu(props, bar, emit)
const sortButton = ref(null)
const list = ref(null)
const drag = ref(null)
const target = ref(null)
const reading = ref(1)
const number = computed(() => target.value ?? reading.value)
const clamp = value => Math.max(1, Math.min(props.questions.length, value))
const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)')
let view
let jumpPosition
let motion

function openSort() {
  const index = clamp(number.value) - 1
  const offset = list.value.children[index].getBoundingClientRect().top - view.getBoundingClientRect().top
  emit('sort', { index, offset })
}

function focusAction(mode, index, reveal, immediate = false) {
  const card = list.value.children[index]
  if (!card) return
  const button = mode === 'sort' ? sortButton.value : card.querySelector('.ze-question-more')
  button?.focus({ preventScroll: true })
  if (reveal) locate(index + 1, immediate)
}
function insertionIndex(y, elapsed = 0) {
  // 靠近清单边缘时只滚动侧栏。题卡高度不同，滚动后按实际中线重新找插入位置。
  if (elapsed) {
    const top = bar.value.getBoundingClientRect().bottom
    const bottom = view.getBoundingClientRect().bottom
    const edge = Math.min(44, (bottom - top) / 4)
    const distance = y - Math.max(top + edge, Math.min(bottom - edge, y))
    if (edge > 0 && distance) {
      stopMotion()
      view.scrollTop += Math.max(-1, Math.min(1, distance / edge)) * elapsed * .68
    }
  }
  const cards = list.value.children
  let start = 0
  let end = cards.length
  while (start < end) {
    const mid = Math.floor((start + end) / 2)
    const rect = cards[mid].getBoundingClientRect()
    if (y < rect.top + rect.height / 2) end = mid
    else start = mid + 1
  }
  return start
}

defineExpose({ focusAction, insertionIndex, closeMenu })

function setPosition(top) {
  view.scrollTop = top
  // 浏览器会按缩放比例取整，记录真正滚到的位置以识别后续的手动滚动。
  jumpPosition = view.scrollTop
}

function stopMotion() {
  if (!motion) return
  window.cancelAnimationFrame(motion.frame)
  motion = null
}

function advance(time) {
  const progress = Math.max(0, Math.min(1, (time - motion.start) / 180))
  setPosition(motion.to + (motion.from - motion.to) * (1 - progress) ** 3)
  if (progress === 1) {
    motion = null
    return
  }
  motion.last = time
  motion.frame = window.requestAnimationFrame(advance)
}

function scrollToPosition(top) {
  const from = view.scrollTop
  const to = Math.max(0, Math.min(top, view.scrollHeight - view.clientHeight))
  if (Math.abs(to - from) < 1 || reducedMotion?.matches || !window.requestAnimationFrame) {
    stopMotion()
    setPosition(to)
    return
  }
  if (motion?.to === to) return
  // 题卡换位或撤销条收起也可能触发一次滚动，不能让它在首帧前打断定位。
  jumpPosition = from
  // 连续拖动只改终点，沿用已排好的下一帧，避免高频移动让动画一直从头等起。
  const start = motion?.last ?? performance.now()
  motion = { from, to, start, last: start, frame: motion?.frame ?? window.requestAnimationFrame(advance) }
}

// 手动滚动时跟随标题下方的题卡。拖动或按键定位时，保留用户指定的题号。
function syncReading() {
  closeMenu()
  if (drag.value || view.scrollTop === jumpPosition) return
  stopMotion()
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
onBeforeUnmount(() => {
  stopMotion()
  view?.removeEventListener('scroll', syncReading)
})

watch(() => props.questions, () => {
  drag.value = null
  jumpPosition = undefined
  syncReading()
}, { flush: 'post' })

function locate(value, immediate = false) {
  target.value = clamp(value)
  const card = list.value.children[target.value - 1]
  // 按实际题卡高度对齐吸顶栏。即使目标已可见也跟随题号，只滚动侧栏。
  const top = view.getBoundingClientRect().top + bar.value.offsetHeight + 8
  const position = target.value === 1 ? 0 : view.scrollTop + card.getBoundingClientRect().top - top
  if (immediate) setPosition(Math.max(0, position))
  else scrollToPosition(position)
}

function start(event) {
  if (event.button !== 0 || event.isPrimary === false || drag.value) return
  event.currentTarget.setPointerCapture(event.pointerId)
  drag.value = {
    id: event.pointerId, x: event.clientX, start: number.value,
    previous: target.value, scrollTop: view.scrollTop,
  }
}

function move(event) {
  const state = drag.value
  if (!state || state.id !== event.pointerId) return
  const dx = event.clientX - state.x
  // 长试卷也能在有限的横向距离内拖到末题。
  const distance = Math.min(22, 88 / (props.questions.length - 1))
  const steps = Math.round(Math.max(0, Math.abs(dx) - 3) / distance)
  const next = clamp(state.start + Math.sign(dx) * steps)
  if (next !== number.value) locate(next)
}

function finish(event) {
  if (drag.value?.id !== event.pointerId) return
  // 指针可能在两次移动事件之间松开，补上最后的位置，同一题不重复滚动。
  move(event)
  drag.value = null
}

function cancel(event) {
  const state = drag.value
  if (!state || (event.pointerId != null && event.pointerId !== state.id)) return
  drag.value = null
  stopMotion()
  target.value = state.previous
  setPosition(state.scrollTop)
  if (event.currentTarget.hasPointerCapture?.(state.id)) event.currentTarget.releasePointerCapture(state.id)
}

function onKey(event) {
  if (drag.value) {
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      cancel(event)
    }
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
