/**
 * 退避工具回归测试。
 *
 * 额度接口持续失败时，日志不能被刷屏（否则真正有用的那几行被埋掉）。
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'

import { backoffDelayMs, shouldLogFailure } from '../src/retry.ts'

test('退避按指数增长并封顶', () => {
  const one = backoffDelayMs(1, 1000, 60_000)
  const two = backoffDelayMs(2, 1000, 60_000)
  const three = backoffDelayMs(3, 1000, 60_000)
  assert.equal(one, 1000)
  assert.equal(two, 2000)
  assert.equal(three, 4000)
  assert.equal(backoffDelayMs(99, 1000, 60_000), 60_000)
  // 上限始终生效：基数比上限还大时按上限走，不会出现「越退越急」。
  assert.equal(backoffDelayMs(1, 90_000, 60_000), 60_000)
  // attempt 小于 1 也按第 1 次算，不会因为传 0 得到 0 延迟。
  assert.equal(backoffDelayMs(0, 1000, 60_000), 1000)
})

test('日志只在第 1 次和每 10 次放行', () => {
  const logged = [1, 2, 9, 10, 11, 20, 30].filter((n) => shouldLogFailure(n))
  assert.deepEqual(logged, [1, 10, 20, 30])
})
