import { h } from 'vue'

// 统一使用 24 × 24 的实心剪影，缩到侧栏的 18px 时仍留出可见的间隙。
const paths = {
  external: 'M8 5q0-2 2-2h9q2 0 2 2v9a2 2 0 0 1-4 0v-4.2L6.5 20.3a2 2 0 0 1-2.8-2.8L14.2 7H10q-2 0-2-2Z',
  collapse: 'M18 4a2 2 0 0 1 4 0v16a2 2 0 0 1-4 0ZM6.4 4.2l8.2 6.3q1.6 1.5 0 3l-8.2 6.3q-2.9 1.9-2.9-1.5V5.7q0-3.4 2.9-1.5Z',
  expand: 'M14.8 3.4Q18 1.2 18 5v14q0 3.8-3.2 1.6L5.6 13.5q-1.8-1.5 0-3Z',
  down: 'M4 7h16q3 0 1.2 2.4l-7.5 8.2q-1.7 1.9-3.4 0L2.8 9.4Q1 7 4 7Z',
  clear: 'M5 8a2.1 2.1 0 0 1 3-3l4 4 4-4a2.1 2.1 0 0 1 3 3l-4 4 4 4a2.1 2.1 0 0 1-3 3l-4-4-4 4a2.1 2.1 0 0 1-3-3l4-4Z',
  add: 'M9.5 4.5a2.5 2.5 0 0 1 5 0v5h5a2.5 2.5 0 0 1 0 5h-5v5a2.5 2.5 0 0 1-5 0v-5h-5a2.5 2.5 0 0 1 0-5h5Z',
  selected: 'M2 13.4a2.4 2.4 0 0 1 3.4-3.4l4.1 4.1L18.8 4a2.4 2.4 0 0 1 3.5 3.3L11.4 19.4q-1.8 1.9-3.7 0Z',
}

export default function PanelIcon({ name, size = 18 }) {
  return h('svg', {
    class: 'ze-icon', viewBox: '0 0 24 24', width: size, height: size, 'aria-hidden': 'true',
  }, [h('path', { d: paths[name], fill: 'currentColor', stroke: 'none' })])
}
