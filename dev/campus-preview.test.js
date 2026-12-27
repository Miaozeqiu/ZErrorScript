import { strict as assert } from 'node:assert'
import test from 'node:test'
import { campusPreview } from './campus-preview.js'

test('本机预览只接受固定来源和只读路径，启动参数不能通过网页改写', () => {
  const origin = 'https://mooc1.chaoxing.com'
  const local = 'http://127.0.0.1:5197'
  for (const value of ['', '0', '1&user=2', '1.2']) assert.throws(() => campusPreview(value, local))
  const { client, handle } = campusPreview('1', local)
  const headers = { origin, 'x-zerror-preview': client.key }
  function check(method, path, overrides = {}) {
    const response = {
      headers: {},
      setHeader(key, value) { this.headers[key] = value },
      writeHead(status) { this.status = status; return this },
      end() {},
    }
    handle({ method, url: '/campus-preview' + path, headers: { ...headers, ...overrides } }, response)
    return response
  }
  for (const path of ['/user/campus', '/campus/1/courses', '/courses/2', '/folders/3/questions',
    '/courses/2/questions?page=1&page_size=21']) {
    const result = check('OPTIONS', path)
    assert.equal(result.status, 204)
    assert.equal(result.headers['Access-Control-Allow-Origin'], origin)
    assert.equal(result.headers['Access-Control-Allow-Methods'], 'GET')
    assert.equal(check('GET', path, { 'x-zerror-preview': '' }).status, 403)
    assert.equal(check('GET', path, { origin: 'https://example.org' }).status, 403)
    for (const method of ['PUT', 'POST', 'DELETE']) assert.equal(check(method, path).status, 403)
  }
  for (const path of ['/user/campus?user=2', '/courses/2/questions', '/users/2', '/folders/0/questions', '/tags']) {
    assert.equal(check('OPTIONS', path).status, 403)
  }
})
