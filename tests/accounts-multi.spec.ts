import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import {
  accountSessionId,
  addAccountMeta,
  emptyState,
  nextRemark,
  normalizeState,
  readAccountSecret,
  readState,
  validateRemark,
  writeAccountSecret,
  writeStateSyncInQueue,
} from '../src/accounts-store.ts'
import { AccountService } from '../src/accounts-service.ts'

test('备注名校验：1–16 位英文字母/数字，重名按大小写不敏感拦截', async () => {
  assert.equal(validateRemark('abc123'), null)
  assert.notEqual(validateRemark('abc_123'), null)
  assert.notEqual(validateRemark(''), null)
  assert.notEqual(validateRemark('a'.repeat(17)), null)
  const dir = mkdtempSync(join(tmpdir(), 'madao-acc-'))
  try {
    const stateFile = join(dir, 'state.json')
    const state = emptyState()
    addAccountMeta(state, { remark: 'madao1', source: 'aksk' })
    await writeStateSyncInQueue(state, stateFile)
    const service = new AccountService({ stateFile, env: { MADAO_ACCOUNTS_DIR: join(dir, 'accounts') } })
    await service.init()
    await assert.rejects(service.createAccount({ remark: 'MADAO1', ak: 'ak', sk: 'sk' }), /已被占用/)
    await service.createAccount({ remark: 'madao2', ak: 'ak', sk: 'sk' })
    assert.equal(service.listAccounts().length, 2)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('默认备注名从 madao1 递增并跳过已占用', () => {
  const state = emptyState()
  assert.equal(nextRemark(state.accounts), 'madao1')
  addAccountMeta(state, { remark: 'madao1', source: 'aksk' })
  addAccountMeta(state, { remark: 'madao3', source: 'aksk' })
  assert.equal(nextRemark(state.accounts), 'madao2')
  const state2 = emptyState()
  addAccountMeta(state2, { remark: 'madao2', source: 'aksk' })
  assert.equal(nextRemark(state2.accounts), 'madao1')
})

test('按账号派生 user-session-id：同账号稳定、不同账号不同、与备注无关', () => {
  const a = accountSessionId('acc_a')
  assert.equal(a, accountSessionId('acc_a'))
  assert.notEqual(a, accountSessionId('acc_b'))
  assert.match(a, /^madao-[0-9a-f]{16}$/)
})

test('v2 state 归一化：坏账号被丢弃、默认值可用', () => {
  const s = normalizeState({
    schemaVersion: 2,
    composerChip: false,
    bridge: { host: '0.0.0.0', port: 99999, apiKey: '' },
    accounts: {
      good: { remark: 'madao1', enabled: true, source: 'aksk', checkin: { baseTime: '25:00', jitterMinutes: 9999 } },
      bad: { remark: 'bad name' },
    },
  })
  assert.equal(s.composerChip, false)
  assert.equal(s.bridge.host, '0.0.0.0')
  assert.equal(s.bridge.port, 8765)
  assert.equal(s.bridge.apiKey, 'bridge-local')
  assert.ok(s.accounts.good)
  assert.equal(s.accounts.good.checkin.baseTime, '09:00')
  assert.equal(s.accounts.good.checkin.jitterMinutes, 720)
  assert.equal(s.accounts.bad, undefined)
})

test('每账号凭证文件互不覆盖，可读回并可删除', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'madao-secret-'))
  const env = { MADAO_ACCOUNTS_DIR: join(dir, 'accounts') }
  try {
    await writeAccountSecret('acc_a', { ak: 'AK-A', sk: 'SK-A' }, env)
    await writeAccountSecret('acc_b', { ak: 'AK-B', sk: 'SK-B' }, env)
    assert.equal((await readAccountSecret('acc_a', env))?.ak, 'AK-A')
    assert.equal((await readAccountSecret('acc_b', env))?.ak, 'AK-B')
    const sts = { ak: 'TMP', sk: 'TMP', securityToken: 'TOKEN', expiresAt: '2099-01-01T00:00:00.000Z' }
    await writeAccountSecret('acc_a', { ak: 'AK-A', sk: 'SK-A', sts }, env)
    assert.deepEqual((await readAccountSecret('acc_a', env))?.sts, sts)
    assert.equal((await readAccountSecret('acc_b', env))?.sts, undefined)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('改 AK/SK 生成新 accountId，旧账号与凭证被清理', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'madao-update-'))
  const env = { MADAO_ACCOUNTS_DIR: join(dir, 'accounts') }
  try {
    const stateFile = join(dir, 'state.json')
    await writeStateSyncInQueue(emptyState(), stateFile)
    const service = new AccountService({ stateFile, env })
    await service.init()
    const created = await service.createAccount({ remark: 'madao1', ak: 'AK1', sk: 'SK1' })
    const updated = await service.updateAccount(created.id, { ak: 'AK2', sk: 'SK2' })
    assert.notEqual(updated.id, created.id)
    assert.equal(service.getAccount(created.id), undefined)
    assert.equal(service.getAccount(updated.id)?.remark, 'madao1')
    assert.equal(await readAccountSecret(created.id, env), null)
    assert.equal((await readAccountSecret(updated.id, env))?.ak, 'AK2')
    const persisted = await readState(stateFile)
    assert.equal(Object.keys(persisted!.accounts).length, 1)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
