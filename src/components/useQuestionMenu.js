import { shallowRef, useId, watch } from 'vue'

export function useQuestionMenu(props, bar, emit) {
  const menu = shallowRef(null)
  const menuId = 'ze-question-menu-' + useId()

  function closeMenu() {
    menu.value = null
  }

  function openMenu(event, index) {
    if (props.disabled || props.dropIndex != null) return
    if (menu.value?.index === index && event.type === 'click') return closeMenu()
    menu.value = {
      index, snapshot: props.questions, trigger: event.currentTarget, last: event.key === 'ArrowUp',
    }
  }

  function choose(action, index) {
    const current = menu.value
    closeMenu()
    // 另一标签页可能刚刚换了题序，不把旧菜单的操作应用到新题上。
    if (props.disabled || current?.index !== index || current.snapshot !== props.questions) return
    if (action === 'edit') emit('edit', index)
    else emit('remove', current.snapshot, index)
  }

  function onMenuKey(event) {
    const { key, currentTarget: panel } = event
    if (key === 'Escape' || key === 'Tab') {
      if (key === 'Escape') event.preventDefault()
      menu.value?.trigger.focus({ preventScroll: true })
      closeMenu()
      return
    }
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(key)) return
    event.preventDefault()
    const last = key === 'End' || (key !== 'Home' && event.target === panel.firstElementChild)
    const next = last ? panel.lastElementChild : panel.firstElementChild
    next.focus({ preventScroll: true })
  }

  watch([() => props.questions, () => props.disabled, () => props.dropIndex], closeMenu)

  // 所有题卡共享一个菜单，只有打开时才监听外部点击。
  watch(menu, (current, _, onCleanup) => {
    if (!current) return
    const { trigger, last } = current
    const panel = trigger.nextElementSibling
    const rect = trigger.getBoundingClientRect()
    const below = trigger.closest('.ze-view').getBoundingClientRect().bottom - rect.bottom
    const above = rect.top - bar.value.getBoundingClientRect().bottom
    // 很矮的窗口里上下都放不下时，改在三点左侧横排，不遮住吸顶题号和底栏。
    const needed = panel.offsetHeight + 10
    if (Math.max(above, below) < needed) {
      panel.classList.add('is-beside')
      const centered = (rect.height - panel.offsetHeight) / 2
      panel.style.top = Math.max(4 - above, Math.min(centered, rect.height + below - panel.offsetHeight - 4)) + 'px'
    } else if (below < needed) panel.classList.add('is-above')
    const initial = last ? panel.lastElementChild : panel.firstElementChild
    initial.focus({ preventScroll: true })

    function outside(event) {
      if (!trigger.parentElement?.contains(event.target)) closeMenu()
    }
    document.addEventListener('pointerdown', outside, true)
    document.addEventListener('focusin', outside, true)
    window.addEventListener('resize', closeMenu)
    window.addEventListener('blur', closeMenu)
    onCleanup(() => {
      document.removeEventListener('pointerdown', outside, true)
      document.removeEventListener('focusin', outside, true)
      window.removeEventListener('resize', closeMenu)
      window.removeEventListener('blur', closeMenu)
    })
  }, { flush: 'post' })

  return { menu, menuId, openMenu, closeMenu, onMenuKey, choose }
}
