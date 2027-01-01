import { computed, onScopeDispose, reactive, shallowRef, watch } from 'vue'
import { exportQuestion } from '../utils/question-format.js'
import { appendQuestions, questionKey } from '../utils/question-export.js'
import { isWebImage } from '../utils/question-images.js'
import { useSharedQuestions } from './useSharedQuestions.js'

// 补齐空答案和编辑个人作答仍是原题。已有标准答案发生变化时保留两个版本供选择。
function isAnswerRefresh(before, after) {
  return before.length === after.length && before.every((item, i) => {
    const next = after[i]
    // 不同题目的临时图片可能共用同一个「本地图 1」标记，不能把换题误认为补录答案。
    if (item.imageUrls?.some((src, j) => !isWebImage(src) && next.imageUrls?.[j] !== src)) return false
    return item.title === next.title && item.type === next.type && item.personal === next.personal &&
      item.options.length === next.options.length && item.options.every((option, j) => option === next.options[j]) &&
      (item.personal || !item.answers.length || JSON.stringify(item.answers) === JSON.stringify(next.answers)) &&
      isAnswerRefresh(item.children, next.children)
  })
}

// 跨题组只保存题目内容。上传时恢复解析器的答案格式，不保留旧页面的节点或写入权限。
function forUpload({ title, type, options, answers, children, imageUrls }) {
  return { title, type, options, answer: answers.join('###'), children: children.map(forUpload), imageUrls }
}

// batch 是本页候选题。只有用户确认的 items 才会出现在题卡、下载和批量上传中。
export function useQuestionList(result, paused) {
  const batch = shallowRef([])
  const ignored = shallowRef(false)
  const undo = shallowRef(null)
  let timer
  const { items, syncError, readFailed, sync, commit } = useSharedQuestions({
    paused,
    onRemote(next) {
      forgetUndo()
      // 其他页面清空后，不立即把刚清掉的题当作新题再次询问。
      if (!next.length && batch.value.length) ignored.value = true
    },
  })
  const merged = computed(() => appendQuestions(items.value, batch.value))
  const pageQuestions = computed(() => result.value?.questions)
  // 清单会跨页保留，当前页总数只取本次解析结果，包含与清单重复的题目。
  const pageCount = computed(() => pageQuestions.value?.length ?? 0)
  const available = computed(() => !pageCount.value || items.value === batch.value
    ? 0 : merged.value.length - items.value.length)
  const added = computed(() => ignored.value ? 0 : available.value)
  // 清空后可立即导入当前页，撤销则恢复清空前的整份清单。
  const canAddPage = computed(() => !items.value.length && !added.value && available.value > 0)
  const uploadItems = computed(() => {
    // 当前题目沿用原对象，题旁按钮可同步显示上传进度。换页后只匹配内容完全一致的题目。
    const current = pageQuestions.value
    if (!current) return items.value.map(forUpload)
    if (items.value === batch.value) return current
    const byContent = new Map(batch.value.map((item, i) => [questionKey(item), current[i]]))
    return items.value.map(item => byContent.get(questionKey(item)) ?? forUpload(item))
  })
  function forgetUndo() {
    clearTimeout(timer)
    undo.value = null
  }

  watch(result, (value, old) => {
    if (!value?.questions.length || (value.questions === old?.questions && value.personal === old.personal)) return
    const incoming = value.questions.map(question => exportQuestion(question, value.personal))
    if (JSON.stringify(batch.value) === JSON.stringify(incoming)) return
    if (isAnswerRefresh(batch.value, incoming)) {
      // 只更新已经收入清单的题。用户尚未确认的题目仍待确认。
      const updates = new Map(batch.value.map((q, i) => [questionKey(q), incoming[i]]))
      const refresh = questions => questions === batch.value ? incoming :
        questions.map(q => updates.get(questionKey(q)) || q)
      if (sync()) {
        const next = refresh(items.value)
        const changed = next.some((item, i) => item !== items.value[i])
        if (changed) commit(next, 'answers')
        if (undo.value) undo.value = { ...undo.value, items: refresh(undo.value.items) }
      }
    } else {
      forgetUndo()
      ignored.value = false
    }
    batch.value = incoming
  })

  function decide(action) {
    const displayed = items.value
    if (!sync()) return
    // 追加可以基于最新清单去重。清空或替换只能作用于用户刚看到的那一版。
    if (displayed !== items.value && action !== 'append') return
    const before = { items: items.value, ignored: ignored.value }
    let message
    if (action === 'clear' && items.value.length) {
      if (!commit([], 'clear')) return
      ignored.value = true
      message = '已清空 ' + before.items.length + ' 题'
    } else if (action === 'use-page' && !items.value.length && pageCount.value) {
      if (!commit(merged.value, 'append')) return
      ignored.value = false
    } else if (!added.value) {
      return
    } else if (action === 'append') {
      const count = added.value
      if (!commit(merged.value, 'append')) return
      if (before.items.length) message = '已追加 ' + count + ' 题，共 ' + items.value.length + ' 题'
    } else if (action === 'replace') {
      if (!commit(batch.value, 'replace')) return
      message = '已替换为 ' + items.value.length + ' 题'
    } else if (action === 'ignore') {
      ignored.value = true
      if (before.items.length) message = '已保留原清单'
    } else return
    forgetUndo()
    if (!message) return
    undo.value = { ...before, message }
    timer = setTimeout(forgetUndo, 6000)
  }

  function restore() {
    if (!sync() || !undo.value || !commit(undo.value.items, 'restore')) return
    ignored.value = undo.value.ignored
    forgetUndo()
  }

  onScopeDispose(forgetUndo)
  return reactive({
    items, pageCount, added, available, canAddPage, uploadItems, undo, decide, restore,
    sync, syncError, readFailed, format: 'docx',
  })
}
