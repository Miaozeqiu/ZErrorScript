import { createApp } from 'vue'
import ImageViewer from '../src/components/ImageViewer.vue'

// 仅本地样题页复用侧栏的看图控件，学习平台保留自己的原图交互。
for (const img of document.querySelectorAll('#sample-questions img')) {
  const button = document.createElement('button')
  button.type = 'button'
  button.className = 'sample-picture'
  button.title = '点击放大'
  button.setAttribute('aria-haspopup', 'dialog')
  img.replaceWith(button)
  button.append(img)
  button.onclick = () => {
    const root = document.getElementById('zerror-window-root')
    if (!root) return
    const host = document.createElement('div')
    root.append(host)
    const viewer = createApp(ImageViewer, {
      src: img.src,
      onClose() {
        viewer.unmount()
        host.remove()
      },
    })
    viewer.mount(host)
  }
}
