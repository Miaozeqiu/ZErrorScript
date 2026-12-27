import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import test from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { waitForBuild } from './build-poll.js'

test('热更新抢先响应、连接断开和空闲超时只会完成各自的长轮询一次', async () => {
  const waiting = new Set()
  const responses = []
  function connect(name) {
    const res = new EventEmitter()
    res.writeHead = status => {
      responses.push([name, status])
      return { end() {} } // 故意不发 close，模拟响应仍在传输
    }
    waitForBuild(waiting, res, target => target.writeHead(200).end(), 0)
    return res
  }
  connect('a')
  connect('b').emit('close')
  connect('c')
  for (const notify of waiting) notify()
  const idle = connect('d')
  await delay(10)
  assert.deepEqual(responses, [['a', 200], ['c', 200], ['d', 204]])
  assert.equal(waiting.size, 0)
  assert.equal(idle.listenerCount('close'), 0)
})
