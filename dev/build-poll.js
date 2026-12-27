// 写入大体积构建后，响应可能要等一段时间才触发 close。
// 推送、空闲超时和断开连接共用一次清理，先取消计时再发送响应。
export function waitForBuild(waiting, res, sendBuild, timeout = 20000) {
  function finish() {
    if (!waiting.delete(notify)) return false
    clearTimeout(timer)
    res.off('close', finish)
    return !res.destroyed && !res.writableEnded
  }
  function notify() {
    if (finish()) sendBuild(res)
  }
  const timer = setTimeout(() => {
    if (finish()) res.writeHead(204).end()
  }, timeout)
  waiting.add(notify)
  res.once('close', finish)
}
