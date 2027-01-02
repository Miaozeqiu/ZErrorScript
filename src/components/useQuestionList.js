import { computed, onScopeDispose, reactive, shallowRef, watch } from 'vue'
import { exportQuestion } from '../utils/question-format.js'
import { appendQuestions, questionKey, sourceId } from '../utils/question-export.js'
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

// 清空重置共享删除记录，只让当时确实在清单里的题目在本页保留放回入口。
function clearedPage(previous) {
  return { action: 'clear', positions: new Map(previous.map((item, i) => [item.sourceId || sourceId(item), i])) }
}

// batch 是本页候选题。只有用户确认的 items 才会出现在题卡、下载和批量上传中。
export function useQuestionList(result, paused) {
  const batch = shallowRef([])
  const ignored = shallowRef(null)
  const undo = shallowRef(null)
  let timer
  const { items, removed, syncError, readFailed, sync, commit } = useSharedQuestions({
    paused,
    onRemote(action, previous) {
      forgetUndo()
      // 其他页面清空后，不立即把刚清掉的题当作新题再次询问。
      if (action === 'clear' && batch.value.length) ignored.value = clearedPage(previous)
      else if (ignored.value?.action === 'clear' && action === 'restore') ignored.value = null
    },
  })
  const merged = computed(() => appendQuestions(items.value, batch.value))
  const pageQuestions = computed(() => result.value?.questions)
  // 清单会跨页保留，当前页总数只取本次解析结果，包含与清单重复的题目。
  const pageCount = computed(() => pageQuestions.value?.length ?? 0)
  const available = computed(() => !pageCount.value || items.value === batch.value
    ? 0 : merged.value.length - items.value.length)
  // 本页仍有原题时可单独拖回。普通追加只收真正的新题，不能悄悄把刚删掉的题加回来。
  const candidates = computed(() => {
    const pending = []
    const returnable = []
    if (available.value) {
      const cleared = ignored.value?.positions
      const extras = new Set(merged.value.slice(items.value.length))
      batch.value.forEach((item, index) => {
        if (!extras.has(item)) return
        const key = removed.value.size || cleared?.size ? sourceId(item) : null
        const position = removed.value.get(key) ?? cleared?.get(key)
        if (position == null) pending.push(item)
        else returnable.push({ index, position, question: pageQuestions.value[index] })
      })
    }
    return { pending, returnable }
  })
  const returnable = computed(() => candidates.value.returnable)
  const added = computed(() => ignored.value ? 0 : candidates.value.pending.length)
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

  function remember(before, message) {
    forgetUndo()
    if (!message) return
    undo.value = { ...before, message }
    timer = setTimeout(forgetUndo, 6000)
  }

  watch(result, (value, old) => {
    if (!value?.questions.length || (value.questions === old?.questions && value.personal === old.personal)) return
    const incoming = value.questions.map(question => exportQuestion(question, value.personal))
    if (JSON.stringify(batch.value) === JSON.stringify(incoming)) return
    if (isAnswerRefresh(batch.value, incoming)) {
      // 未公布的答案补上后，删除标记和撤销快照也要跟着切换到最新的原题。
      function refreshPositions(positions) {
        if (!positions?.size) return positions
        let next = positions
        batch.value.forEach((item, index) => {
          const key = sourceId(item)
          if (!positions.has(key)) return
          const updated = sourceId(incoming[index])
          if (key === updated) return
          if (next === positions) next = new Map(positions)
          next.delete(key)
          next.set(updated, positions.get(key))
        })
        return next
      }
      // 只更新已经收入清单的题。用户尚未确认的题目仍待确认。
      const updates = new Map(batch.value.map((q, i) => [questionKey(q), incoming[i]]))
      const refresh = questions => questions === batch.value ? incoming :
        questions.map(q => q.sourceId ? q : updates.get(questionKey(q)) || q)
      if (sync()) {
        const next = refresh(items.value)
        const positions = refreshPositions(removed.value)
        if (positions !== removed.value || next.some((item, i) => item !== items.value[i])) {
          commit(next, 'answers', positions)
        }
        if (undo.value) undo.value = {
          ...undo.value, items: refresh(undo.value.items), removed: refreshPositions(undo.value.removed),
        }
      }
    } else {
      forgetUndo()
      ignored.value = null
    }
    batch.value = incoming
  })

  function decide(action) {
    const displayed = items.value
    if (!sync()) return
    // 追加可以基于最新清单去重。清空或替换只能作用于用户刚看到的那一版。
    if (displayed !== items.value && action !== 'append') return
    const before = { items: items.value, ignored: ignored.value, removed: removed.value }
    let message
    if (action === 'clear' && items.value.length) {
      if (!commit([], 'clear', new Map())) return
      ignored.value = clearedPage(before.items)
      message = '已清空 ' + before.items.length + ' 题'
    } else if (action === 'use-page' && !items.value.length && pageCount.value) {
      if (!commit(merged.value, 'append', new Map())) return
      ignored.value = null
    } else if (!added.value) {
      return
    } else if (action === 'append') {
      const count = added.value
      const next = count === available.value ? merged.value : items.value.concat(candidates.value.pending)
      if (!commit(next, 'append')) return
      if (before.items.length) message = '已追加 ' + count + ' 题，共 ' + items.value.length + ' 题'
    } else if (action === 'replace') {
      if (!commit(batch.value, 'replace', new Map())) return
      message = '已替换为 ' + items.value.length + ' 题'
    } else if (action === 'ignore') {
      ignored.value = { action }
      if (before.items.length) message = '已保留原清单'
    } else return
    remember(before, message)
  }

  function remove(snapshot, index) {
    if (!sync() || snapshot !== items.value || !Number.isInteger(index) || !snapshot[index]) return false
    const next = snapshot.slice()
    const [item] = next.splice(index, 1)
    const previous = removed.value
    const positions = new Map(previous).set(item.sourceId || sourceId(item), index)
    if (!commit(next, 'remove', positions)) return false
    remember({ items: snapshot, removed: previous, ignored: ignored.value, focus: { mode: 'remove', index } },
      '已删除第 ' + (index + 1) + ' 题')
    return true
  }

  function putBack(snapshot, entry, index = Math.min(entry.position, snapshot.length)) {
    if (!sync() || snapshot !== items.value || !returnable.value.includes(entry) ||
        !Number.isInteger(index) || index < 0 || index > snapshot.length) return null
    const next = snapshot.slice()
    next.splice(index, 0, batch.value[entry.index])
    const previous = removed.value
    const positions = new Map(previous)
    positions.delete(sourceId(batch.value[entry.index]))
    if (!commit(next, 'insert', positions)) return null
    const focus = { mode: 'insert', index: Math.max(0, Math.min(index, snapshot.length - 1)) }
    remember({ items: snapshot, removed: previous, ignored: ignored.value, focus },
      '已放回第 ' + (index + 1) + ' 题')
    return index
  }

  // 位置以开始操作时看到的清单为准。拖动期间收到其它页面的改动，不能移动旧题号。
  function move(snapshot, from, to) {
    if (!sync()) return { error: syncError.value || '请稍后重试' }
    if (snapshot !== items.value) return { error: '清单已更新，请重新排序' }
    if (![from, to].every(i => Number.isInteger(i) && i >= 0 && i < snapshot.length)) {
      return { error: '请输入清单中的题号' }
    }
    if (from === to) return { index: from }
    const next = snapshot.slice()
    const [moving] = next.splice(from, 1)
    next.splice(to, 0, moving)
    if (!commit(next, 'move')) return { error: syncError.value }
    remember({ items: snapshot, ignored: ignored.value, focus: { mode: 'sort', index: from } },
      '已移到第 ' + (to + 1) + ' 题')
    return { index: to }
  }

  // 其它页面可以同时整理别的题。只有原题仍存在且唯一时，才把草稿写回新位置。
  function edit(snapshot, index, question) {
    if (!sync()) return { error: syncError.value || '请稍后重试' }
    const before = items.value
    const original = snapshot[index]
    if (!original) return { error: '这道题已被移除' }
    const key = questionKey(original)
    if (before !== snapshot) {
      const matches = before.filter(item => item.sourceId === original.sourceId && questionKey(item) === key)
      if (matches.length !== 1) return { error: '这道题已被修改或移除，请关闭后重新核对' }
      index = before.indexOf(matches[0])
    }
    const updated = questionKey(question)
    if (key === updated) return { index }
    const duplicate = before.findIndex(item => questionKey(item) === updated)
    if (duplicate >= 0) return { error: '修改后与第 ' + (duplicate + 1) + ' 题完全相同' }
    const next = before.slice()
    next[index] = { ...question, sourceId: original.sourceId || sourceId(original) }
    if (!commit(next, 'edit')) return { error: syncError.value }
    remember({ items: before, ignored: ignored.value, focus: { mode: 'edit', index } },
      '已修改第 ' + (index + 1) + ' 题')
    return { index }
  }

  function restore() {
    if (!sync() || !undo.value || !commit(undo.value.items, 'restore', undo.value.removed)) return
    ignored.value = undo.value.ignored
    const focus = undo.value.focus
    forgetUndo()
    return focus
  }

  onScopeDispose(forgetUndo)
  return reactive({
    items, pageCount, added, available, canAddPage, returnable, uploadItems, undo, decide, restore,
    move, edit, remove, putBack,
    sync, syncError, readFailed, format: 'docx',
  })
}
