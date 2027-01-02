import { nextTick, onBeforeUnmount, shallowRef, watch } from 'vue'

// 每行等高。拖动时让相邻行平移让位，只有松手后才修改共享清单。
export function useQuestionSort(props, rows, bar, commit) {
  const drag = shallowRef(null)
  const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)')
  let press
  let frame
  let settling

  function position(i) {
    if (!drag.value) return i
    const { from, to } = drag.value
    if (i === from) return to
    if (from < i && i <= to) return i - 1
    if (to <= i && i < from) return i + 1
    return i
  }

  function reflect() {
    const { row, from, pitch, view, snapshot, startY, y, scrollTop, minY, maxY } = press
    // 滚到边缘时仍然露出整行，包括正在变化的目标题号。
    const dy = Math.max(minY, Math.min(maxY, y)) - startY + view.scrollTop - scrollTop
    const offset = Math.max(-from * pitch, Math.min((snapshot.length - 1 - from) * pitch, dy))
    press.offset = offset
    row.style.transform = 'translateY(' + offset + 'px)'
    const to = from + Math.round(offset / pitch)
    if (to !== drag.value?.to) drag.value = { from, to }
  }

  function autoScroll(time) {
    frame = null
    const { view, speed, lastTime } = press
    if (!speed) return
    const before = view.scrollTop
    // 首帧时间戳可能早于指针事件。即使鼠标停在边缘，也必须启动下一帧。
    const elapsed = lastTime == null ? 16 : Math.min(32, time - lastTime)
    press.lastTime = time
    view.scrollTop += Math.sign(speed) * Math.max(1, Math.abs(speed) * elapsed)
    if (view.scrollTop !== before) {
      reflect()
      frame = window.requestAnimationFrame(autoScroll)
    }
  }

  function update(event) {
    if (!press || event.pointerId !== press.id) return
    if (!drag.value && Math.abs(event.clientY - press.startY) < 4) return
    press.y = event.clientY
    reflect()
    const { top, bottom, left, right } = press
    const edge = Math.min(46, (bottom - top) / 4)
    const distance = press.y - Math.max(top + edge, Math.min(bottom - edge, press.y))
    press.speed = event.clientX < left || event.clientX > right ? 0 : Math.max(-.9, Math.min(.9, distance / 50))
    if (press.speed && frame == null && window.requestAnimationFrame) {
      press.lastTime = null
      frame = window.requestAnimationFrame(autoScroll)
    }
  }

  function onScroll() {
    if (drag.value) reflect()
  }

  function end(event) {
    if (!press || event.pointerId !== press.id) return
    const { left, right } = press
    if (event.clientX < left || event.clientX > right) return cancel()
    update(event)
    const { snapshot, from, offset, pitch } = press
    const to = drag.value?.to
    cleanup()
    if (to == null) return
    if (from !== to && !commit(snapshot, from, to)) return
    // 松手时题干可能还差不到半行才对齐。让它从指针落点滑回对应行。
    const distance = offset - (to - from) * pitch
    if (Math.abs(distance) > 1 && !reducedMotion?.matches) {
      nextTick(() => {
        settling = rows.value?.children[to]?.animate?.([
          { transform: 'translateY(' + distance + 'px)' }, { transform: 'none' },
        ], { duration: 140, easing: 'cubic-bezier(.2,.75,.25,1)' })
      })
    }
  }

  function cleanup() {
    const { row, id, view } = press
    press = null
    drag.value = null
    if (frame != null) window.cancelAnimationFrame(frame)
    frame = null
    row.style.transform = ''
    row.removeEventListener('pointermove', update)
    row.removeEventListener('pointerup', end)
    row.removeEventListener('pointercancel', interrupted)
    row.removeEventListener('lostpointercapture', interrupted)
    view.removeEventListener('scroll', onScroll)
    window.removeEventListener('blur', cancel)
    window.removeEventListener('resize', cancel)
    if (row.hasPointerCapture?.(id)) row.releasePointerCapture(id)
  }

  function interrupted(event) {
    if (event.pointerId === press?.id && event.target === press.row) cancel()
  }

  function cancel() {
    if (!press) return false
    press.view.scrollTop = press.scrollTop
    cleanup()
    return true
  }

  function start(event, from) {
    if (press || props.disabled || event.button !== 0 || event.isPrimary === false) return
    // 触屏上滑动题干可正常翻页，按住题号或右侧手柄才开始排序。
    if (event.pointerType === 'touch' && !event.target.closest('.ze-sort-grip, .ze-sort-number')) return
    settling?.cancel()
    const row = event.currentTarget
    const view = rows.value.closest('.ze-view')
    const [first, second] = rows.value.children
    const pitch = second?.getBoundingClientRect().top - first.getBoundingClientRect().top
    if (!(pitch > 0)) return
    event.preventDefault()
    row.focus({ preventScroll: true })
    row.setPointerCapture(event.pointerId)
    const rect = row.getBoundingClientRect()
    const top = bar.value.getBoundingClientRect().bottom
    const { bottom, left, right } = view.getBoundingClientRect()
    press = {
      row, id: event.pointerId, startY: event.clientY, from, pitch, view, top, bottom, left, right,
      scrollTop: view.scrollTop, snapshot: props.list.items,
      minY: event.clientY + top + 6 - rect.top,
      maxY: event.clientY + bottom - 6 - rect.bottom,
    }
    row.addEventListener('pointermove', update)
    row.addEventListener('pointerup', end)
    row.addEventListener('pointercancel', interrupted)
    row.addEventListener('lostpointercapture', interrupted)
    view.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('blur', cancel)
    window.addEventListener('resize', cancel)
  }

  watch(() => props.disabled, cancel)
  onBeforeUnmount(() => {
    settling?.cancel()
    if (press) cleanup()
  })
  return { drag, start, position, cancel }
}
