import { ref, watch } from 'vue'
import { attachReturnHandle } from '../parsers/ui.js'

const dragType = 'application/x-zerror-question'

export function useQuestionReturn(list, preview, blocked, focusQuestion) {
  const dropIndex = ref(null)
  let drag

  function clearTarget() {
    if (drag?.frame != null) window.cancelAnimationFrame(drag.frame)
    if (drag) drag.frame = drag.lastTime = null
    dropIndex.value = null
  }

  function cancel() {
    clearTarget()
    drag = null
  }

  function insert(snapshot, entry, index) {
    if (blocked.value) return
    const inserted = list.putBack(snapshot, entry, index)
    if (inserted != null) focusQuestion({ mode: 'edit', index: inserted })
  }

  watch([() => list.returnable, blocked], ([entries, disabled], _, onCleanup) => {
    if (disabled || !entries.length) return
    const snapshot = list.items
    const detach = entries.map(entry => attachReturnHandle(entry.question, entry.index, {
      start(event, button) {
        if (!event.dataTransfer || event.defaultPrevented) return
        // 只认本次拖动的内存对象。拖出网页时不传递题干、图片或答案。
        event.dataTransfer.effectAllowed = 'copy'
        event.dataTransfer.setData(dragType, 'return')
        event.dataTransfer.setDragImage?.(button, 12, 12)
        drag = { entry, snapshot }
      },
      end: cancel,
      putBack: () => insert(snapshot, entry),
    }))
    onCleanup(() => {
      cancel()
      for (const dispose of detach) dispose?.()
    })
  }, { immediate: true })

  // 浏览器的 dragover 事件间隔较长，指针停住时也要及时更新插入线。
  function follow(time) {
    const elapsed = drag.lastTime == null ? 16 : Math.min(32, time - drag.lastTime)
    drag.lastTime = time
    dropIndex.value = preview.value.insertionIndex(drag.y, elapsed)
    drag.frame = window.requestAnimationFrame(follow)
  }

  function dragOver(event) {
    if (!drag || blocked.value || !event.dataTransfer?.types.includes(dragType)) return
    event.preventDefault()
    event.stopPropagation()
    event.dataTransfer.dropEffect = 'copy'
    drag.y = event.clientY
    dropIndex.value = preview.value?.insertionIndex(drag.y) ?? 0
    if (preview.value && drag.frame == null && window.requestAnimationFrame) {
      drag.frame = window.requestAnimationFrame(follow)
    }
  }

  function dragLeave(event) {
    if (drag && !event.currentTarget.contains(event.relatedTarget)) clearTarget()
  }

  function drop(event) {
    if (!drag || blocked.value || event.dataTransfer?.getData(dragType) !== 'return') return
    event.preventDefault()
    event.stopPropagation()
    const { entry, snapshot } = drag
    const index = preview.value?.insertionIndex(event.clientY) ?? 0
    cancel()
    insert(snapshot, entry, index)
  }

  return { dropIndex, dragOver, dragLeave, drop }
}
