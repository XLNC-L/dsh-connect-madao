import assert from 'node:assert/strict'
import test from 'node:test'

import { fmtCredit, plainCredit, temporarySourceText } from '../src/client/credit-format.ts'

test('设置页保留原始数值，胶囊使用 0.11.2 的千分位格式', () => {
  assert.equal(plainCredit(1234.567), '1234.567')
  assert.equal(fmtCredit(1234.567), '1,234.57')
  assert.equal(fmtCredit(undefined), '—')
})

test('临时凭证期限提示覆盖已过期、不足一分钟、临期与正常剩余', () => {
  const now = Date.parse('2026-11-20T10:00:00Z')
  assert.match(temporarySourceText(now - 1000, now), /已过期/)
  assert.match(temporarySourceText(now + 30_000, now), /还剩 30s/)
  assert.match(temporarySourceText(now + 5 * 60_000, now), /尽快在码道客户端刷新/)
  assert.match(temporarySourceText(now + 60 * 60_000, now), /还剩 60 分钟/)
})
