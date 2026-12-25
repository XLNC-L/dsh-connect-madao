import assert from 'node:assert/strict'
import test from 'node:test'

import { CheckinScheduler, localDateKey, windowFor } from '../src/accounts-checkin.ts'
import { addAccountMeta, emptyState } from '../src/accounts-store.ts'

function meta(id: string, baseTime: string, jitterMinutes: number) {
  const state = emptyState()
  const m = addAccountMeta(state, { id, remark: `madao${id}`, source: 'aksk', checkin: { enabled: true, baseTime, jitterMinutes } })
  return m
}

test('windowFor 跨零点：00:10 ±30 => 前一天 23:40 到当天 00:40', () => {
  const w = windowFor('2026-01-02', '00:10', 30)!
  assert.equal(localDateKey(new Date(w.start)), '2026-01-01')
  assert.equal(new Date(w.start).getHours(), 23)
  assert.equal(new Date(w.start).getMinutes(), 40)
  assert.equal(new Date(w.end).getHours(), 0)
  assert.equal(new Date(w.end).getMinutes(), 40)
  assert.equal(new Date(w.end).getDate(), 2)
})

test('跨零点窗口：23:45 时可以为次日周期签到，且同一周期不会重复', async () => {
  const m = meta('a', '00:10', 30)
  const state = { accounts: { a: m } }
  let calls = 0
  const fake: any = {
    getState: () => state,
    async checkin() { calls += 1; return { available: true, claimed: true, amount: 100 } },
    async updateCheckin(id: string, patch: any) { Object.assign(state.accounts[id].checkin, patch) },
  }
  let now = new Date(2026, 0, 1, 23, 45, 0, 0).getTime()
  const s = new CheckinScheduler(fake, () => now, (start) => start)
  await s.tick()
  assert.equal(calls, 1)
  assert.equal(state.accounts.a.checkin.lastCycleDate, '2026-01-02')
  assert.equal(state.accounts.a.checkin.lastResult, 'claimed')
  await s.tick()
  assert.equal(calls, 1, '同一 cycle 不应重复签到')
})

test('账号之间互不影响：一个账号失败另一个仍会签到', async () => {
  const a = meta('a', '09:00', 0)
  const b = meta('b', '09:00', 0)
  const state = { accounts: { a, b } }
  const called: string[] = []
  const fake: any = {
    getState: () => state,
    async checkin(id: string) {
      called.push(id)
      if (id === 'a') throw new Error('A 失败')
      return { available: true, claimed: true, amount: 50 }
    },
    async updateCheckin(id: string, patch: any) { Object.assign(state.accounts[id].checkin, patch) },
  }
  const now = new Date(2026, 0, 2, 9, 0, 0, 0).getTime()
  const s = new CheckinScheduler(fake, () => now, (start) => start)
  await s.tick()
  assert.deepEqual(called, ['a', 'b'])
  assert.equal(state.accounts.b.checkin.lastResult, 'claimed')
})

test('平台随机选择仍落在窗口内', async () => {
  const m = meta('a', '09:00', 120)
  const state = { accounts: { a: m } }
  const fake: any = {
    getState: () => state,
    async checkin() { return { available: true, claimed: true, amount: 1 } },
    async updateCheckin(id: string, patch: any) { Object.assign(state.accounts[id].checkin, patch) },
  }
  // 窗口开始前：只规划，不签到
  const now = new Date(2026, 0, 2, 6, 0, 0, 0).getTime()
  const s = new CheckinScheduler(fake, () => now)
  await s.tick()
  const w = windowFor('2026-01-02', '09:00', 120)!
  assert.ok(state.accounts.a.checkin.nextRunAt! >= Math.max(now, w.start))
  assert.ok(state.accounts.a.checkin.nextRunAt! <= w.end)
})
