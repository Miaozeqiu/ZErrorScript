<template>
  <div class="ze-question-fields" :aria-label="label || '题目'" role="group">
    <div class="ze-edit-section">
      <div class="ze-edit-heading">
        <strong>{{ label || (group ? '材料' : '题干') }}</strong>
        <span class="ze-select ze-edit-type">
          <select v-model="draft.type" :aria-label="label + '题型'">
            <option v-for="([value, text]) in types" :key="value" :value="value">{{ text }}</option>
          </select>
          <PanelIcon name="down" :size="12" />
        </span>
      </div>
      <QuestionInput v-model="draft.title" :images="draft.images" :rows="2" class="ze-edit-title" :aria-label="label + '题干'"
        placeholder="请输入题干" required />
    </div>
    <div v-if="draft.options.length || choice" ref="options" class="ze-edit-section">
      <div class="ze-edit-heading">
        <strong>选项</strong>
        <button type="button" @click="add('options', options)">添加选项</button>
      </div>
      <div v-for="(_, i) in draft.options" :key="i" class="ze-edit-row">
        <b>{{ optionLabel(i) }}.</b>
        <QuestionInput v-model="draft.options[i]" :images="draft.images" :rows="1" class="ze-edit-option" placeholder="选项内容"
          @focus="linkAnswers(i)" @update:model-value="updateAnswers"
          :aria-label="label + '选项 ' + optionLabel(i)" required />
        <button type="button" :aria-label="'删除选项 ' + optionLabel(i)" title="删除选项"
          @click="removeOption(draft, i)"><PanelIcon name="clear" :size="15" /></button>
      </div>
    </div>
    <QuestionFields v-for="(child, i) in draft.children" :key="i" :draft="child" :label="'第 ' + (i + 1) + ' 小题'" />
    <div v-if="!group" ref="answers" class="ze-edit-section">
      <div class="ze-edit-heading">
        <strong>{{ answerName }}</strong>
        <button v-if="draft.type === 'fill_blank'" type="button" @click="add('answers', answers)">添加一空</button>
        <button v-else-if="draft.type === 'multiple_choice' && textAnswers" type="button"
          @click="add('answers', answers)">添加一项</button>
      </div>
      <div v-for="(_, i) in draft.answers" :key="i" class="ze-edit-row">
        <b v-if="multiple">{{ answerLabel(i) }}</b>
        <QuestionInput v-model="draft.answers[i]" :images="draft.images" :rows="choice || multiple || draft.type === 'fill_blank' ? 1 : 2"
          class="ze-edit-answer" :aria-label="label + answerLabel(i)" placeholder="可留空" />
        <button v-if="multiple" type="button" :aria-label="'删除' + answerLabel(i)" title="删除这一项"
          @click="draft.answers.splice(i, 1)"><PanelIcon name="clear" :size="15" /></button>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed, nextTick, ref } from 'vue'
import { optionLabel, questionTypes } from '../utils/question-format.js'
import { removeOption, textAnswerIndices } from '../utils/question-edit.js'
import PanelIcon from './PanelIcon.js'
import QuestionInput from './QuestionInput.vue'

const props = defineProps({ draft: Object, label: { type: String, default: '' } })
const options = ref(null)
const answers = ref(null)
const group = !!props.draft.children.length
const types = Object.entries(questionTypes).filter(([type]) =>
  ['reading', 'listening', 'cloze'].includes(type) === group || type === props.draft.type)
if (!Object.hasOwn(questionTypes, props.draft.type)) types.unshift([props.draft.type, '题目'])
const choice = computed(() => ['single_choice', 'multiple_choice', 'true_false'].includes(props.draft.type))
const answerName = props.draft.personal ? '我的作答' : '答案'
const multiple = computed(() => props.draft.answers.length > 1)
const textAnswers = multiple.value || props.draft.options.some((_, i) => textAnswerIndices(props.draft, i).length)
let linked = []

// 在开始输入时记录对应关系，用户清空选项再重新打字也保留关联。
function linkAnswers(index) {
  linked = choice.value ? textAnswerIndices(props.draft, index) : []
}

function updateAnswers(value) {
  linked.forEach(i => { props.draft.answers[i] = value })
}

function answerLabel(i) {
  if (!multiple.value) return answerName
  return '第 ' + (i + 1) + (props.draft.type === 'fill_blank' ? ' 空' : ' 项')
}

function add(field, section) {
  props.draft[field].push('')
  nextTick(() => [...section.querySelectorAll('.ze-edit-input')].at(-1)?.focus())
}
</script>
