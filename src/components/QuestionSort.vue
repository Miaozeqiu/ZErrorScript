<template>
  <section class="ze-preview ze-sort" aria-label="题目排序" @keydown="onKey">
    <div ref="bar" class="ze-preview-bar ze-sort-bar">
      <strong>拖动排序</strong>
      <button v-if="list.undo?.focus?.mode === 'sort'" type="button" class="ze-sort-undo"
        :disabled="disabled || !!drag" @click="restore">撤销</button>
      <button type="button" class="ze-sort-done" :disabled="!!drag" @click="done">完成</button>
      <span v-if="list.syncError || error" class="ze-error" role="alert">
        {{ list.syncError || error }}
        <button v-if="list.readFailed" type="button" @click="list.sync">重试</button>
      </span>
    </div>
    <div ref="rows" class="ze-sort-list" :class="{ 'is-dragging': drag }" role="list"
      :style="{ '--ze-number-width': String(titles.length).length + 'ch' }">
      <div v-for="(title, i) in titles" :key="i" class="ze-sort-row" role="listitem" tabindex="0"
        :class="{ 'is-selected': selected === i, 'is-moving': drag?.from === i }"
        :data-shift="position(i) - i || undefined" :title="drag ? undefined : title.label"
        aria-keyshortcuts="ArrowUp ArrowDown Home End" :aria-disabled="disabled || undefined"
        @focus="selected = i" @pointerdown="start($event, i)" @keydown="moveByKey($event, i)">
        <span class="ze-sort-number">{{ position(i) + 1 }}.</span>
        <span class="ze-sort-title">
          <template v-for="(part, j) in title.parts" :key="j">
            <img v-if="part.src && pictures.get(part.src)" :src="pictures.get(part.src).data"
              :alt="part.text" draggable="false" />
            <template v-else>{{ part.text }}</template>
          </template>
        </span>
        <span class="ze-sort-grip"><PanelIcon name="grip" :size="16" /></span>
      </div>
    </div>
  </section>
</template>

<script setup>
import { computed, inject, nextTick, onMounted, ref, watch } from 'vue'
import { imageParts } from '../utils/question-images.js'
import PanelIcon from './PanelIcon.js'
import { useQuestionSort } from './useQuestionSort.js'

const props = defineProps({ list: Object, entry: Object, disabled: Boolean })
const emit = defineEmits(['done'])
const { pictures } = inject('questionImages')
const rows = ref(null)
const bar = ref(null)
const error = ref('')
const selected = ref(props.entry.index)
const titles = computed(() => props.list.items.map(({ title, imageUrls, imageSizes }) => {
  // 只使用清单已缓存的题干图片。未加载时也不显示长网址或挤高行。
  const parts = imageParts(title, imageUrls, imageSizes).map(part => part.src
    ? { src: part.src, text: part.size?.height ? '【公式】' : '【题图】' }
    : { text: part.text.replace(/\s+/g, ' ') })
  return { parts, label: parts.map(part => part.text).join('') }
}))

const { drag, start, position, cancel } = useQuestionSort(props, rows, bar, move)
let view

function focusRow(index, offset) {
  const row = rows.value?.children[index]
  if (!row) return
  row.focus({ preventScroll: true })
  const rect = row.getBoundingClientRect()
  const bounds = view.getBoundingClientRect()
  const top = bar.value.getBoundingClientRect().bottom + 8
  const bottom = bounds.bottom - rect.height - 8
  const preferred = offset == null ? rect.top : bounds.top + offset
  view.scrollTop += rect.top - Math.max(top, Math.min(bottom, preferred))
}

onMounted(() => {
  view = rows.value.closest('.ze-view')
  focusRow(selected.value, props.entry.offset)
})

watch(() => props.list.items, items => {
  if (cancel()) error.value = '清单已更新，请重新拖动'
  selected.value = Math.min(selected.value, items.length - 1)
})

function move(snapshot, from, to) {
  const result = props.list.move(snapshot, from, to)
  error.value = props.list.syncError ? '' : result.error || ''
  if (!result.error) nextTick(() => focusRow(result.index))
  return !result.error
}

function restore() {
  const target = props.list.restore()
  if (target) {
    error.value = ''
    nextTick(() => focusRow(target.index))
  }
}

function done() {
  if (!drag.value) emit('done', selected.value)
}

function onKey(event) {
  if (event.key !== 'Escape') return
  event.preventDefault()
  event.stopPropagation()
  if (!cancel()) done()
}

function moveByKey(event, from) {
  if (props.disabled || drag.value || event.altKey || event.ctrlKey || event.metaKey) return
  const last = titles.value.length - 1
  const to = { ArrowUp: from - 1, ArrowDown: from + 1, Home: 0, End: last }[event.key]
  if (to == null) return
  event.preventDefault()
  event.stopPropagation()
  if (to !== from && to >= 0 && to <= last) move(props.list.items, from, to)
}
</script>
