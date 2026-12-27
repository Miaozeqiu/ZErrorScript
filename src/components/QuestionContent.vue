<template>
  <div class="ze-preview-question">
    <div class="ze-preview-meta">
      <span>{{ index ? '第 ' + index + ' 小题' : '第 ' + number + ' 题' }} · {{ types[question.type] || '题目' }}</span>
      <span v-if="status">{{ status }}</span>
    </div>
    <div class="ze-preview-title">{{ question.title }}</div>
    <div v-if="options.length" class="ze-preview-options" :class="{ 'is-short': shortOptions }" role="list">
      <div v-for="(option, i) in options" :key="i" role="listitem">
        <b>{{ optionLabel(i) }}.</b>
        <span>{{ option }}</span>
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
          <strong>{{ answer || '未填写' }}</strong>
        </div>
      </div>
      <span v-else>{{ question.personal ? '未作答' : '暂无答案' }}</span>
    </div>
  </div>
</template>

<script setup>
import { computed } from 'vue'
import { questionTypes as types, optionLabel } from '../utils/question-format.js'

const props = defineProps({
  question: { type: Object, required: true },
  number: Number,
  index: Number,
  status: String,
})
const options = computed(() => props.question.options || [])
const shortOptions = computed(() => options.value.every(text => text.length <= 5 && !text.includes('\n')))
</script>
