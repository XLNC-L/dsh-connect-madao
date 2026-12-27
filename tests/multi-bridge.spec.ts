import assert from 'node:assert/strict'
import test from 'node:test'

import { decideRequest } from '../src/bridge-auth.ts'
import { createRemoteBridgeHandler } from '../src/remote-bridge.ts'

test('桥接鉴权支持动态 API Key 与宽限期旧 Key', () => {
  const headers = { authorization: 'Bearer new-key' }
  assert.equal(decideRequest('GET', '/accounts', headers, ['new-key', 'old-key']).kind, 'allow')
  assert.equal(decideRequest('GET', '/accounts', { authorization: 'Bearer old-key' }, ['new-key', 'old-key']).kind, 'allow')
  assert.equal(decideRequest('GET', '/accounts', { authorization: 'Bearer wrong' }, ['new-key', 'old-key']).kind, 'reject')
  assert.equal(decideRequest('GET', '/healthz', {}, ['new-key']).kind, 'healthz')
})

test('远程转发按运行时目标读取 host/port/apiKey', async () => {
  let target = { host: '127.0.0.1', port: 8765, apiKey: 'bridge-local' }
  const seen: Array<{ url: string; auth: string | null }> = []
  const handler = createRemoteBridgeHandler({
    getTarget: () => target,
    fetchImpl: async (url, init) => {
      seen.push({ url: String(url), auth: new Headers(init?.headers).get('authorization') })
      return Response.json({ ok: true })
    },
  })
  const req = () => new Request('http://dsh.invalid/api/madao-bridge', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ method: 'GET', path: '/accounts' }),
  })
  await handler(req())
  target = { host: '0.0.0.0', port: 9999, apiKey: 'secret' }
  await handler(req())
  assert.deepEqual(seen, [
    { url: 'http://127.0.0.1:8765/accounts', auth: 'Bearer bridge-local' },
    { url: 'http://127.0.0.1:9999/accounts', auth: 'Bearer secret' },
  ])
})

test('远程转发允许白名单路径带查询串，但仍拒绝非白名单路径', async () => {
  const urls: string[] = []
  const handler = createRemoteBridgeHandler({
    getTarget: () => ({ host: '127.0.0.1', port: 8765, apiKey: 'bridge-local' }),
    fetchImpl: async (url) => {
      urls.push(String(url))
      return Response.json({ ok: true })
    },
  })
  const call = (path: string) => handler(new Request('http://dsh.invalid/api/madao-bridge', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ method: 'GET', path }),
  }))
  const ok = await call('/accounts/models?id=acc_1')
  assert.equal(ok.status, 200)
  assert.equal(urls[0], 'http://127.0.0.1:8765/accounts/models?id=acc_1')
  const bad = await call('/not-allowed?id=acc_1')
  assert.equal(bad.status, 404)
  assert.equal(urls.length, 1)
})
