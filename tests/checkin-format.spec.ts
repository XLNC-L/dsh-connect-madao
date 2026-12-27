import { test } from 'node:test'
import assert from 'node:assert/strict'
import { checkinStatusText } from '../src/client/checkin-format.ts'

test('签到文案使用活动实际 benefitAmount（50），不写死 100', () => {
  const text = checkinStatusText({
    ok: true, available: true, campaignId: 34, status: 'CONFIRMED', claimable: false, pendingAmount: 0,
    campaigns: [{ campaignId: 34, title: '每日签到领50积分', benefitAmount: 50, pendingAmount: 0 }],
  })
  assert.equal(text, '今日已签到，+50 积分已到账')
  assert.ok(!text.includes('100'))
})

test('CONSUMED 显示已用完而不是已到账', () => {
  const text = checkinStatusText({
    ok: true, available: true, campaignId: 34, status: 'CONSUMED', claimable: false, pendingAmount: 0,
    campaigns: [{ campaignId: 34, benefitAmount: 50, pendingAmount: 0 }],
  })
  assert.equal(text, '今日已签到，+50 积分已用完')
})

test('可领取时显示 pendingAmount 或 benefitAmount', () => {
  assert.equal(checkinStatusText({
    ok: true, available: true, campaignId: 34, status: 'ELIGIBLE', claimable: true, pendingAmount: 50,
    campaigns: [{ campaignId: 34, benefitAmount: 50, pendingAmount: 50 }],
  }), '可领取 50 积分')
  assert.equal(checkinStatusText({
    ok: true, available: true, campaignId: 34, status: 'ELIGIBLE', claimable: true, pendingAmount: 0,
    campaigns: [{ campaignId: 34, benefitAmount: 50, pendingAmount: 0 }],
  }), '可领取 50 积分')
})

test('没有奖励信息时不显示错误数字', () => {
  assert.equal(checkinStatusText({ ok: true, available: true, campaignId: 34, status: 'CONFIRMED', claimable: false }), '今日已签到，积分已到账')
  assert.equal(checkinStatusText(undefined, 'boom'), '签到状态暂时查询不到')
  assert.equal(checkinStatusText(undefined), '—')
})
