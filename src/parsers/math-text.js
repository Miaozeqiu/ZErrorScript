// 上下标失去样式后会改变题意，例如 2³ 会被误读为 23。
const scripts = {
  sup: ['0123456789+-−=()ni', '⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁻⁼⁽⁾ⁿⁱ'],
  sub: ['0123456789+-−=()aehijklmnoprstuvx', '₀₁₂₃₄₅₆₇₈₉₊₋₋₌₍₎ₐₑₕᵢⱼₖₗₘₙₒₚᵣₛₜᵤᵥₓ'],
}
export function scriptText(tag, text) {
  const [plain, raised] = scripts[tag]
  const indices = Array.from(text, ch => plain.indexOf(ch))
  if (indices.includes(-1)) return (tag === 'sup' ? '^(' : '_(') + text + ')'
  return indices.map(i => raised[i]).join('')
}

// 读取原生 MathML 或排版工具提供的等价 MathML。只选一种表示，避免将公式和源码连续输出两次。
export function mathText(math) {
  let unsupported = false
  const grouped = value => /^(?:\p{L}|\d+(?:\.\d+)?|\([^()]+\))$/u.test(value) ? value : '(' + value + ')'
  function read(node) {
    if (node.nodeType === 3) return node.data.trim()
    if (node.nodeType !== 1 || node.matches('annotation, annotation-xml, script, style, [hidden], [aria-hidden="true"]') ||
        node.style?.display === 'none' || node.style?.visibility === 'hidden') return ''
    const children = Array.from(node.childNodes, read).filter(Boolean)
    const [a, b, c] = children
    switch (node.localName) {
      case 'math': case 'mrow': case 'mstyle': case 'mpadded': case 'mi': case 'mn': case 'mo': case 'mtext':
        return children.join('')
      case 'semantics': return a || ''
      case 'mspace': return ' '
      case 'mphantom': return ''
      case 'msup': case 'msub':
        if (b) return grouped(a) + scriptText(node.localName === 'msup' ? 'sup' : 'sub', b)
        break
      case 'msubsup':
        if (c) return grouped(a) + scriptText('sub', b) + scriptText('sup', c)
        break
      case 'mfrac':
        if (b) return grouped(a) + '/' + grouped(b)
        break
      case 'msqrt': return '√(' + children.join('') + ')'
      case 'mroot':
        if (b) return scriptText('sup', b) + '√(' + a + ')'
        break
      case 'mfenced': return (node.getAttribute('open') ?? '(') + children.join(', ') + (node.getAttribute('close') ?? ')')
    }
    unsupported = true
    return children.join(' ')
  }
  const text = read(math)
  if (unsupported || !text) {
    const alternative = math.getAttribute('alttext') || math.getAttribute('aria-label') ||
      math.querySelector('semantics > annotation[encoding="application/x-tex"]')?.textContent
    if (alternative?.trim()) return alternative.trim()
  }
  return text.replaceAll('\u2062', '×').replaceAll('\u2061', '')
}
