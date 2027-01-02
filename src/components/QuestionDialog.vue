<template>
  <SidebarDialog name="question" :heading="'编辑第 ' + (index + 1) + ' 题'"
    close-label="取消编辑" @close="emit('close')">
    <div ref="editor" @input="error = ''" @keydown="shortcut">
      <QuestionFields :draft="draft" />
    </div>
    <template #actions>
      <div v-if="error" class="ze-error" role="alert">{{ error }}</div>
      <div class="ze-paper-actions">
        <button type="button" class="ze-cap ze-action ze-secondary" @click="emit('close')">取消</button>
        <button type="button" class="ze-cap ze-action ze-question-save" :disabled="disabled"
          @click="save">保存修改</button>
      </div>
    </template>
  </SidebarDialog>
</template>

<script setup>
import { onMounted, ref } from 'vue'
import { finishQuestion, questionDraft } from '../utils/question-edit.js'
import SidebarDialog from './SidebarDialog.vue'
import QuestionFields from './QuestionFields.vue'

const props = defineProps({ action: Object, list: Object, disabled: Boolean })
const emit = defineEmits(['close'])
const { index, snapshot } = props.action
const draft = ref(questionDraft(snapshot[index]))
const error = ref('')
const editor = ref(null)

onMounted(() => editor.value.querySelector('.ze-edit-title').focus({ preventScroll: true }))

function shortcut(event) {
  if (event.key !== 'Enter' || !(event.metaKey || event.ctrlKey) || event.isComposing || event.keyCode === 229 || event.repeat) return
  event.preventDefault()
  save()
}

function save() {
  if (props.disabled) return
  let question
  try {
    question = finishQuestion(draft.value)
  } catch (invalid) {
    error.value = invalid.message
    const empty = editor.value.querySelector('.ze-edit-input[data-empty][aria-required="true"]')
    empty?.focus()
    return
  }
  const result = props.list.edit(snapshot, index, question)
  if (result.error) error.value = result.error
  else emit('close', result.index)
}
</script>
