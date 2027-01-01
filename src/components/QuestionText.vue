<template>
  <template v-for="(part, i) in parts" :key="i">
    <template v-if="!part.src">{{ part.text }}</template>
    <span v-else-if="!pictures.has(part.src) && inList(part.src)" class="ze-image-loading">图片加载中…</span>
    <button
      v-else-if="failed.get(part.src) === (pictures.get(part.src)?.data || part.src)" type="button"
      class="ze-image-retry" @click="retryImage(part.src)"
    >图片加载失败，重试</button>
    <button
      v-else type="button" class="ze-image-preview" aria-label="放大题目图片" title="点击放大"
      :class="{ 'is-inline': part.inline }"
      :style="part.width ? { maxWidth: 'min(100%, ' + part.width + 'px)' } : undefined"
      @click="show(pictures.get(part.src)?.data || part.src)"
    >
      <img :src="pictures.get(part.src)?.data || part.src" alt="题目图片" draggable="false"
        :style="part.size?.height ? { maxHeight: part.size.height + 'px' } : undefined"
        :loading="inList(part.src) ? 'eager' : 'lazy'"
        referrerpolicy="no-referrer" decoding="async" @error="failed.set(part.src, $event.target.src)" />
    </button>
  </template>
</template>

<script setup>
import { computed, inject, reactive } from 'vue'
import { displayPicture, imageParts } from '../utils/question-images.js'

const props = defineProps({ text: String, question: Object })
const { pictures, retry, inList } = inject('questionImages')
const show = inject('showQuestionImage')
const failed = reactive(new Map())
const parts = computed(() => {
  const { imageUrls, imageSizes } = props.question
  return imageParts(props.text, imageUrls, imageSizes).map(part => {
    if (!part.src) return part
    const picture = displayPicture(pictures.get(part.src), part.size)
    const inline = !!part.size && (!picture || picture.height <= 56)
    return { ...part, inline, width: picture?.width ?? part.size?.width }
  })
})

function retryImage(src) {
  failed.delete(src)
  retry(src)
}
</script>
