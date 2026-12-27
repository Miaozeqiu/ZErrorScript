<template>
  <img v-if="src && src !== failed" :key="src" class="ze-course-cover" :src="src"
    alt="" width="88" height="50" loading="lazy" decoding="async" draggable="false"
    referrerpolicy="no-referrer" @error="failed = src" />
</template>

<script setup>
import { computed, ref } from 'vue'

const props = defineProps({ course: { type: Object, required: true } })
const failed = ref('')
const src = computed(() => {
  const image = props.course.Image || props.course.image
  if (typeof image !== 'string') return ''
  const value = image.trim()
  // 导入课程保留原图地址，题库上传的封面只保存文件名。
  if (/^https?:\/\//i.test(value)) {
    try {
      const url = new URL(value)
      if (url.username || url.password) return ''
      url.protocol = 'https:'
      return url.href
    } catch {
      return ''
    }
  }
  const file = value.replace(/^\/+/, '').replace(/^images\/+/, '')
  if (!file || file === 'uuid.webp' || /[/:\\?#]/.test(file) || /^\.+$/.test(file)) return ''
  return 'https://backend.zerrorai.com/campus-api/images/' + encodeURIComponent(file)
})
</script>
