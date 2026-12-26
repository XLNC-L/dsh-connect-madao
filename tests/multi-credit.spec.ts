import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { AccountService } from '../src/accounts-service.ts'
import { addAccountMeta, emptyState } from '../src/accounts-store.ts'

function metrics(amount: number, used: number, remain: number, bonus: number, basic: number) {
  return {
    start_date: '2026-11-01',
    end_date: '2026-12-11',
    metrics: [
      {
        name: 'usageTotalPackageCredit',
        package_credit_amount: amount,
        package_credit_used: used,
        package_credit_remain: remain,
        package_credit_expiring_amount: 33.54,
      },
      {
        name: 'usageBasicPackageCredit',
        package_credit_amount: basic,
        package_credit_used: 0,
        package_credit_remain: basic,
      },
      {
        name: 'usageBonusPackageCredit',
        package_credit_amount: bonus,
        package_credit_used: 0,
        package_credit_remain: bonus,
      },
    ],
  }
}

function fakeClient(credit: any, roles: string[], fail = false) {
  return {
    async getJson(path: string) {
      if (fail) throw new Error('upstream down')
      if (path.includes('/snap-manager/v1/statistics/plugin')) return credit
      if (path.includes('/snap-manager/v1/member/roles')) return { enterprise_roles: roles }
      if (path.includes('/v1/ops/delivery')) {
        return {
          data: {
            items: [{
              campaignId: 34,
              type: 'USER_LOGIN',
              status: 'ELIGIBLE',
              claimable: true,
              pendingTotalAmount: 100,
              benefitAmount: 100,
              benefitUnit: 'CREDIT',
            }],
          },
        }
      }
      throw new Error(`unexpected path ${path}`)
    },
  }
}

test('overview 同时返回所有账号的信用、角色与签到，任一失败不影响其他账号', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'madao-overview-'))
  try {
    const state = emptyState()
    const a = addAccountMeta(state, { remark: 'madao1', source: 'aksk' })
    const b = addAccountMeta(state, { remark: 'madao2', source: 'aksk' })
    const service = new AccountService({ stateFile: join(dir, 'state.json'), env: { MADAO_ACCOUNTS_DIR: join(dir, 'accounts') } })
    ;(service as any).state = state
    const clients: Record<string, any> = {
      [a.id]: fakeClient(metrics(1000, 120, 880, 30, 850), ['admin']),
      [b.id]: fakeClient(metrics(500, 50, 450, 20, 430), ['member'], true),
    }
    ;(service as any).ensureClient = async (meta: any) => clients[meta.id]

    const list = await service.overview({ parts: { credit: true, roles: true, checkin: true } })
    const ra = list.find((x) => x.id === a.id)!
    const rb = list.find((x) => x.id === b.id)!

    assert.equal(ra.credit?.remain, 880)
    assert.equal(ra.credit?.total, 1000)
    assert.equal(ra.credit?.basic?.remain, 850)
    assert.equal(ra.credit?.bonus?.remain, 30)
    assert.deepEqual(ra.roles, ['admin'])
    assert.equal(ra.checkin?.pendingAmount, 100)
    assert.ok(ra.creditExpiry?.message.includes('过期即清零'))

    assert.equal(rb.credit, undefined)
    assert.deepEqual(rb.roles, undefined)
    assert.equal(rb.creditError, '额度接口暂时不可用')
    assert.equal(rb.enabled, true)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('statusList 只返回缓存，不因 30 秒轮询再次访问上游', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'madao-status-cache-'))
  try {
    const state = emptyState()
    const a = addAccountMeta(state, { remark: 'madao1', source: 'aksk' })
    const service = new AccountService({ stateFile: join(dir, 'state.json'), env: { MADAO_ACCOUNTS_DIR: join(dir, 'accounts') } })
    ;(service as any).state = state
    let calls = 0
    const client = fakeClient(metrics(100, 10, 90, 0, 90), ['admin'])
    const getJson = client.getJson
    client.getJson = async (path: string) => {
      calls += 1
      return getJson(path)
    }
    ;(service as any).ensureClient = async () => client

    await service.overview({ parts: { credit: true, roles: false, checkin: false } })
    const before = calls
    const status = await service.statusList()
    assert.equal(calls, before)
    assert.equal((status[0] as any).credit.remain, 90)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('账号自检返回 0.11.2 同构的四步，积分额度是其中一步', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'madao-selftest-'))
  try {
    const state = emptyState()
    const a = addAccountMeta(state, { remark: 'madao1', source: 'aksk' })
    const service = new AccountService({ stateFile: join(dir, 'state.json'), env: { MADAO_ACCOUNTS_DIR: join(dir, 'accounts') } })
    ;(service as any).state = state
    const client = {
      resetSessionKey() {},
      async ensureSessionKey() { return { keyId: 'k', expiresAt: Date.now() + 60_000 } },
      async getJson(path: string) {
        if (path.includes('/snap-manager/v1/statistics/plugin')) return metrics(100, 10, 90, 0, 90)
        if (path.includes('/v1/model/builtin')) {
          return { builtinModels: [{ model_id: 'm1', model_name: 'Model 1', context_window: 1000, max_tokens: 100, enable: true }] }
        }
        throw new Error(`unexpected path ${path}`)
      },
      async postJson() { return { variants: {} } },
    }
    ;(service as any).ensureClient = async () => client

    const r = await service.testAccount(a.id)
    assert.equal(r.ok, true)
    assert.deepEqual(r.steps?.map((s) => s.name), ['凭证就绪', '密钥协商', '模型清单', '积分额度'])
    assert.equal(r.steps?.[3].detail, '剩余 90 / 共 100')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
