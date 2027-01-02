<template>
  <textarea v-if="!images.length" v-model="value" class="ze-edit-input" :rows="rows"
    :placeholder="placeholder" :required="required" :aria-required="required" :data-empty="!value.trim() || undefined" />
  <div v-else ref="editor" class="ze-edit-input ze-edit-rich" contenteditable="true" role="textbox"
    aria-multiline="true" :aria-placeholder="placeholder" :aria-required="required" :data-empty="!value.trim() || undefined"
    @input="input" @compositionend="input" @beforeinput="beforeInput"
    @click="selectImage" @dblclick="zoom" @error.capture="imageFailed"
    @copy="copy" @cut="copy" @paste.stop.prevent="paste" @drop.stop.prevent />
</template>

<script setup>
import { computed, inject, ref, watch } from 'vue'
import { draftParts } from '../utils/question-edit.js'
import { displayPicture, formulaSource } from '../utils/question-images.js'

const props = defineProps({
  modelValue: String, images: Array, rows: Number, placeholder: String, required: Boolean,
})
const emit = defineEmits(['update:modelValue'])
const value = computed({ get: () => props.modelValue, set: text => emit('update:modelValue', text) })
const { pictures, retry } = inject('questionImages')
const show = inject('showQuestionImage')
const editor = ref(null)
const clipboardFormat = 'application/x-ze-question'

// 只创建文本节点和原题里的图片。浏览器把 img 当作一个字符，方向键、退格和撤销都能直接使用。
function nodes(text) {
  return draftParts(text, props.images).map(part => {
    if (typeof part === 'string') return document.createTextNode(part)
    const img = document.createElement('img')
    img.dataset.picture = part
    img.draggable = false
    img.referrerPolicy = 'no-referrer'
    return img
  })
}

// Enter 可生成 div，Shift+Enter 可生成 br。忽略浏览器补在空行末尾的占位 br。
function read(root) {
  let text = ''
  for (const node of root.childNodes) {
    if (node.nodeType === 3) text += node.data
    else if (node.nodeName === 'IMG') text += props.images[node.dataset.picture]?.tag || ''
    else if (node.nodeName === 'BR') {
      if (node.nextSibling) text += '\n'
    } else {
      if (node.previousSibling && /^(DIV|P)$/.test(node.nodeName)) text += '\n'
      text += read(node)
    }
  }
  return text
}

// 输入过程中不重建内容，保留光标、中文候选词与浏览器撤销历史。联动答案才需外部回填。
watch([editor, value], ([el, text]) => {
  if (!el || read(el) === text) return
  el.replaceChildren(...nodes(text))
  refreshImages()
})

// 图片可以晚于题干到达。此时只更新图片，不打断正在输入的文字。
watch(() => props.images.map(image => pictures.get(image.src)), refreshImages)

function refreshImages() {
  if (!editor.value) return
  for (const img of editor.value.querySelectorAll('img[data-picture]')) {
    const image = props.images[img.dataset.picture]
    if (!image) continue
    const size = image.size || (formulaSource(image.src) ? { height: 24 } : null)
    const picture = displayPicture(pictures.get(image.src), size)
    const src = picture?.data || (pictures.has(image.src) && image.src)
    if (!src) {
      img.removeAttribute('src')
      imageStatus(img, '加载中')
    } else if (img.getAttribute('src') !== src) {
      imageStatus(img, '')
      img.src = src
    }
    img.classList.toggle('is-inline', !!size && (!picture || picture.height <= 56))
    if (picture) img.style.setProperty('--ze-image-width', picture.width + 'px')
  }
}

function imageStatus(img, status) {
  img.classList.toggle('is-pending', !!status)
  img.alt = '题图 ' + (Number(img.dataset.picture) + 1) + (status ? ' · ' + status : '')
  img.title = status || '单击选中，双击放大'
}

function imageFailed({ target }) {
  if (target.matches('img[data-picture][src]')) imageStatus(target, '双击重试')
}

function input(event) {
  if (!event.isComposing) value.value = read(editor.value)
}

function beforeInput(event) {
  if (event.inputType?.startsWith('format')) event.preventDefault()
}

function selectImage(event) {
  if (!event.target.matches('img[data-picture]')) return
  editor.value.focus({ preventScroll: true })
  const range = document.createRange()
  range.selectNode(event.target)
  const selection = window.getSelection()
  selection.removeAllRanges()
  selection.addRange(range)
}

function zoom({ target }) {
  if (!target.matches('img[data-picture][src]')) return
  if (target.naturalWidth) show(target.src)
  else if (target.complete) retry(props.images[target.dataset.picture].src)
}

// 同一题内可跨字段剪切、粘贴。对外只复制可读文字，不把原图地址和缓存写入剪贴板。
function copy(event) {
  const selection = window.getSelection()
  if (!selection.rangeCount || selection.isCollapsed || !event.clipboardData) return
  const range = selection.getRangeAt(0)
  if (!editor.value.contains(range.commonAncestorContainer)) return
  const text = read(range.cloneContents())
  const parts = draftParts(text, props.images)
  if (parts.every(part => typeof part === 'string')) return
  event.preventDefault()
  event.clipboardData.setData('text/plain', parts.map(part => typeof part === 'string' ? part : '【图' + (part + 1) + '】').join(''))
  event.clipboardData.setData(clipboardFormat, text)
  if (event.type === 'cut') document.execCommand('delete')
}

function paste(event) {
  const text = event.clipboardData.getData(clipboardFormat)
  // 通过浏览器的编辑命令保留原生撤销。只序列化自己创建的节点，绝不使用剪贴板 HTML。
  if (text && props.images.some(image => text.includes(image.tag))) {
    const holder = document.createElement('div')
    holder.append(...nodes(text))
    document.execCommand('insertHTML', false, holder.innerHTML)
    // 即使粘贴的是选中的同一张图，浏览器也会替换节点，但草稿内容不会变化。
    refreshImages()
  } else {
    const plain = event.clipboardData.getData('text/plain')
    if (plain) document.execCommand('insertText', false, plain)
  }
}
</script>
