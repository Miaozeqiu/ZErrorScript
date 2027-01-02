<template>
  <div class="ze-preview-question">
    <div class="ze-preview-meta">
      <div class="ze-preview-label">
        <span>{{ index ? '第 ' + index + ' 小题' : '第 ' + number + ' 题' }} · {{ types[question.type] || '题目' }}</span>
        <span v-if="status">{{ status }}</span>
      </div>
      <slot name="actions" />
    </div>
    <div class="ze-preview-title"><QuestionText :text="question.title" :question="question" /></div>
    <div v-if="options.length" class="ze-preview-options" :class="{ 'is-short': shortOptions }" role="list">
      <div v-for="(option, i) in options" :key="i" role="listitem">
        <b>{{ optionLabel(i) }}.</b>
        <span><QuestionText :text="option" :question="question" /></span>
      </div>
    </div>
    <template v-if="question.children?.length">
      <QuestionContent v-for="(child, i) in question.children" :key="i" :index="i + 1" :question="child" />
    </template>
    <div v-else class="ze-preview-answer">
      <span>{{ question.personal ? '我的作答' : '答案' }}</span>
      <div v-if="question.answers.length">
        <div v-for="(answer, i) in question.answers" :key="i">
          <small v-if="question.type === 'fill_blank' && question.answers.length > 1">第 {{ i + 1 }} 空</small>
          <strong><QuestionText :text="answer || '未填写'" :question="question" /></strong>
        </div>
      </div>
      <span v-else>{{ question.personal ? '未作答' : '暂无答案' }}</span>
    </div>
  </div>
</template>

<script setup>
import { computed, inject } from 'vue'
import QuestionText from './QuestionText.vue'
import { questionTypes as types, optionLabel } from '../utils/question-format.js'

const props = defineProps({
  question: { type: Object, required: true },
  number: Number,
  index: Number,
  status: String,
})
const options = computed(() => props.question.options || [])
const { pictures } = inject('questionImages')
const shortOptions = computed(() => options.value.every(text => {
  if (text.length <= 5 && !text.includes('\n')) return true
  const picture = pictures.get(text)
  return picture && picture.width <= 120 && picture.height <= 130
}))
</script>
