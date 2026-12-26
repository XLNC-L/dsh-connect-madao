/**
 * 多账号元数据与每账号凭证的持久化。
 *
 * v2 状态放在 `$DSH_HOME/dsh-connect-madao/state.json`；旧版
 * `dsh-connect-madao-state.json` 只读，用于首次迁移且保留可回滚。
 * 凭证按账号单独成文件，放在原 CRED_DIR 下的 accounts/ 目录，
 * Windows 走 DPAPI，其它平台回退 0600 明文（与旧插件策略一致）。
 */
import { createHash, randomBytes } from 'node:crypto'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'

import { CRED_DIR, candidateCredentials } from './credentials.ts'
import { dpapiDecrypt, dpapiEncrypt } from './dpapi.ts'
import { readSettings } from './settings.ts'

export type AccountSource = 'aksk' | 'env' | 'codearts'

export interface CheckinMeta {
  enabled: boolean
  baseTime: string
  jitterMinutes: number
  nextRunAt?: number | null
  cycleDate?: string | null
  lastRunAt?: number | null
  lastResultAt?: number | null
  lastResult?: 'claimed' | 'already' | 'skip' | 'error' | null
  lastMessage?: string | null
  lastAmount?: number | null
  lastCycleDate?: string | null
}

export interface AccountStatus {
  state: 'unknown' | 'ok' | 'error' | 'expired' | 'disabled' | 'temporary' | 'missing'
  at: number
  message?: string
  stsExpiresAt?: number | null
}

export interface AccountMeta {
  id: string
  remark: string
  enabled: boolean
  source: AccountSource
  createdAt: string
  updatedAt: string
  checkin: CheckinMeta
  modelPrefs: { disabled: string[] }
  lastStatus?: AccountStatus
}

export interface AccountView extends AccountMeta {
  status: AccountStatus
  stsExpiresAt: number | null
  models: Array<{ id: string; name: string }>
}

export interface BridgeConfig {
  host: string
  port: number
  apiKey: string
}

export interface AccountState {
  schemaVersion: 2
  composerChip: boolean
  bridge: BridgeConfig
  accounts: Record<string, AccountMeta>
  legacy?: { migratedFromV1At?: string }
}

export const DEFAULT_BRIDGE: BridgeConfig = { host: '127.0.0.1', port: 8765, apiKey: 'bridge-local' }
export const REMARK_PATTERN = /^[A-Za-z0-9]{1,16}$/
export const DEFAULT_CHECKIN: CheckinMeta = { enabled: false, baseTime: '09:00', jitterMinutes: 120 }

export function statePath(env: NodeJS.ProcessEnv = process.env): string {
  const home = typeof env.DSH_HOME === 'string' && env.DSH_HOME.length > 0 ? env.DSH_HOME : join(homedir(), '.dsh')
  return join(home, 'dsh-connect-madao', 'state.json')
}

export function accountsDir(env: NodeJS.ProcessEnv = process.env): string {
  const override = env.MADAO_ACCOUNTS_DIR
  return typeof override === 'string' && override.trim() !== '' ? override.trim() : join(CRED_DIR, 'accounts')
}

export function validateRemark(value: unknown): string | null {
  if (typeof value !== 'string' || !REMARK_PATTERN.test(value)) return '备注名只能由 1–16 位英文字母和数字组成'
  return null
}

export function nextRemark(accounts: Record<string, AccountMeta>): string {
  const used = new Set(Object.values(accounts).map((a) => a.remark.toLowerCase()))
  for (let i = 1; ; i++) {
    const candidate = `madao${i}`
    if (!used.has(candidate.toLowerCase())) return candidate
  }
}

export function newAccountId(): string {
  return `acc_${randomBytes(6).toString('hex')}`
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

function normalizeCheckin(raw: unknown): CheckinMeta {
  const r = isRecord(raw) ? raw : {}
  const baseTime = typeof r.baseTime === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(r.baseTime) ? r.baseTime : DEFAULT_CHECKIN.baseTime
  const jitter = Number(r.jitterMinutes)
  return {
    enabled: r.enabled === true,
    baseTime,
    jitterMinutes: Number.isFinite(jitter) ? Math.max(0, Math.min(720, Math.round(jitter))) : DEFAULT_CHECKIN.jitterMinutes,
    ...(typeof r.nextRunAt === 'number' ? { nextRunAt: r.nextRunAt } : {}),
    ...(typeof r.cycleDate === 'string' ? { cycleDate: r.cycleDate } : {}),
    ...(typeof r.lastRunAt === 'number' ? { lastRunAt: r.lastRunAt } : {}),
    ...(typeof r.lastResultAt === 'number' ? { lastResultAt: r.lastResultAt } : {}),
    ...(typeof r.lastResult === 'string' ? { lastResult: r.lastResult as CheckinMeta['lastResult'] } : {}),
    ...(typeof r.lastMessage === 'string' ? { lastMessage: r.lastMessage } : {}),
    ...(typeof r.lastAmount === 'number' ? { lastAmount: r.lastAmount } : {}),
    ...(typeof r.lastCycleDate === 'string' ? { lastCycleDate: r.lastCycleDate } : {}),
  }
}

function normalizeMeta(raw: unknown, id: string): AccountMeta | null {
  if (!isRecord(raw)) return null
  const remark = typeof raw.remark === 'string' ? raw.remark : ''
  if (validateRemark(remark)) return null
  const source: AccountSource = raw.source === 'env' || raw.source === 'codearts' ? raw.source : 'aksk'
  const now = new Date().toISOString()
  const status: AccountStatus | undefined = isRecord(raw.lastStatus)
    ? {
        state: (['unknown', 'ok', 'error', 'expired', 'disabled', 'temporary', 'missing'] as const).includes(raw.lastStatus.state as any)
          ? (raw.lastStatus.state as AccountStatus['state'])
          : 'unknown',
        at: typeof raw.lastStatus.at === 'number' ? raw.lastStatus.at : 0,
        ...(typeof raw.lastStatus.message === 'string' ? { message: raw.lastStatus.message } : {}),
        ...(typeof raw.lastStatus.stsExpiresAt === 'number' || raw.lastStatus.stsExpiresAt === null
          ? { stsExpiresAt: raw.lastStatus.stsExpiresAt as number | null }
          : {}),
      }
    : undefined
  const disabledRaw = isRecord(raw.modelPrefs) && Array.isArray(raw.modelPrefs.disabled) ? raw.modelPrefs.disabled : []
  return {
    id,
    remark,
    enabled: raw.enabled !== false,
    source,
    createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : now,
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : now,
    checkin: normalizeCheckin(raw.checkin),
    modelPrefs: { disabled: disabledRaw.filter((x): x is string => typeof x === 'string') },
    ...(status ? { lastStatus: status } : {}),
  }
}

function normalizeBridge(raw: unknown): BridgeConfig {
  const r = isRecord(raw) ? raw : {}
  const port = Number(r.port)
  const host = typeof r.host === 'string' && r.host.trim() !== '' ? r.host.trim() : DEFAULT_BRIDGE.host
  const apiKey = typeof r.apiKey === 'string' && r.apiKey.trim() !== '' ? r.apiKey : DEFAULT_BRIDGE.apiKey
  return {
    host,
    port: Number.isInteger(port) && port >= 1 && port <= 65535 ? port : DEFAULT_BRIDGE.port,
    apiKey,
  }
}

export function normalizeState(raw: unknown): AccountState {
  const r = isRecord(raw) ? raw : {}
  const accounts: Record<string, AccountMeta> = {}
  if (isRecord(r.accounts)) {
    for (const [id, value] of Object.entries(r.accounts)) {
      const meta = normalizeMeta(value, id)
      if (meta) accounts[id] = meta
    }
  }
  return {
    schemaVersion: 2,
    composerChip: r.composerChip !== false,
    bridge: normalizeBridge(r.bridge),
    accounts,
    ...(isRecord(r.legacy) ? { legacy: r.legacy as AccountState['legacy'] } : {}),
  }
}

export function emptyState(): AccountState {
  return {
    schemaVersion: 2,
    composerChip: true,
    bridge: { ...DEFAULT_BRIDGE },
    accounts: {},
  }
}

export async function readState(path: string = statePath()): Promise<AccountState | null> {
  let text: string
  try {
    text = await readFile(path, 'utf8')
  } catch {
    return null
  }
  try {
    return normalizeState(JSON.parse(text))
  } catch {
    return null
  }
}

let stateQueue: Promise<unknown> = Promise.resolve()

async function writeStateFile(state: AccountState, path: string): Promise<void> {
  await mkdir(join(path, '..'), { recursive: true })
  const tmp = `${path}.${process.pid}.${Date.now().toString(36)}.${Math.random().toString(36).slice(2, 8)}.tmp`
  try {
    await writeFile(tmp, `${JSON.stringify(state, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 })
    for (let i = 1; ; i++) {
      try {
        await rename(tmp, path)
        break
      } catch (e) {
        const code = (e as NodeJS.ErrnoException)?.code
        const transient = code === 'EPERM' || code === 'EACCES' || code === 'EBUSY'
        if (!transient || i >= 5) throw e
        await new Promise((r) => setTimeout(r, Math.min(16, 2 ** (i - 1))))
      }
    }
  } catch (e) {
    await rm(tmp, { force: true }).catch(() => {})
    throw e
  }
}

export function writeStateSyncInQueue(state: AccountState, path: string = statePath()): Promise<void> {
  const run = stateQueue.then(() => writeStateFile(state, path))
  stateQueue = run.catch(() => undefined)
  return run
}

export function mutateState(
  mutate: (state: AccountState) => void | AccountState,
  path: string = statePath(),
): Promise<AccountState> {
  const run = stateQueue.then(async () => {
    const state = (await readState(path)) ?? emptyState()
    const next = mutate(state) ?? state
    await writeStateFile(next, path)
    return next
  })
  stateQueue = run.catch(() => undefined)
  return run
}

export async function updateAccountMeta(
  id: string,
  patch: Partial<Omit<AccountMeta, 'id' | 'createdAt' | 'updatedAt'>>,
  path: string = statePath(),
): Promise<AccountMeta> {
  let updated: AccountMeta | undefined
  await mutateState((state) => {
    const current = state.accounts[id]
    if (!current) throw new Error(`账号不存在：${id}`)
    const next: AccountMeta = {
      ...current,
      ...patch,
      checkin: patch.checkin ? { ...current.checkin, ...patch.checkin } : current.checkin,
      modelPrefs: patch.modelPrefs ? { ...current.modelPrefs, ...patch.modelPrefs } : current.modelPrefs,
      updatedAt: new Date().toISOString(),
    }
    state.accounts[id] = next
    updated = next
  }, path)
  return updated!
}

export function addAccountMeta(state: AccountState, input: {
  remark: string
  source: AccountSource
  enabled?: boolean
  checkin?: Partial<CheckinMeta>
  modelPrefs?: { disabled: string[] }
  id?: string
}): AccountMeta {
  const now = new Date().toISOString()
  const meta: AccountMeta = {
    id: input.id ?? newAccountId(),
    remark: input.remark,
    enabled: input.enabled !== false,
    source: input.source,
    createdAt: now,
    updatedAt: now,
    checkin: { ...DEFAULT_CHECKIN, ...(input.checkin ?? {}) },
    modelPrefs: { disabled: [...(input.modelPrefs?.disabled ?? [])] },
  }
  state.accounts[meta.id] = meta
  return meta
}

export function removeAccountMeta(state: AccountState, id: string): boolean {
  if (!state.accounts[id]) return false
  delete state.accounts[id]
  return true
}

// ── 每账号凭证 ──────────────────────────────────────────────

export interface AccountSecret {
  ak: string
  sk: string
  sts?: { ak: string; sk: string; securityToken: string; expiresAt: string }
}

function secretBase(id: string, env: NodeJS.ProcessEnv = process.env): string {
  return join(accountsDir(env), id)
}

export async function readAccountSecret(id: string, env: NodeJS.ProcessEnv = process.env): Promise<AccountSecret | null> {
  const base = secretBase(id, env)
  const enc = await readFile(`${base}.enc`, 'utf8').catch(() => null)
  if (enc) {
    const plain = dpapiDecrypt(enc)
    if (!plain) return null
    try {
      return normalizeSecret(JSON.parse(plain))
    } catch {
      return null
    }
  }
  const raw = await readFile(`${base}.json`, 'utf8').catch(() => null)
  if (!raw) return null
  try {
    return normalizeSecret(JSON.parse(raw))
  } catch {
    return null
  }
}

function normalizeSecret(raw: unknown): AccountSecret | null {
  if (!isRecord(raw)) return null
  const ak = typeof raw.ak === 'string' ? raw.ak.trim() : ''
  const sk = typeof raw.sk === 'string' ? raw.sk.trim() : ''
  if (!ak || !sk) return null
  const sts = isRecord(raw.sts) && typeof raw.sts.ak === 'string' && typeof raw.sts.sk === 'string' && typeof raw.sts.securityToken === 'string'
    ? {
        ak: raw.sts.ak,
        sk: raw.sts.sk,
        securityToken: raw.sts.securityToken,
        expiresAt: typeof raw.sts.expiresAt === 'string' ? raw.sts.expiresAt : '',
      }
    : undefined
  return { ak, sk, ...(sts ? { sts } : {}) }
}

export async function writeAccountSecret(id: string, secret: AccountSecret, env: NodeJS.ProcessEnv = process.env): Promise<{ encrypted: boolean; path: string }> {
  const dir = accountsDir(env)
  await mkdir(dir, { recursive: true })
  const base = secretBase(id, env)
  const payload = JSON.stringify(secret)
  const enc = dpapiEncrypt(payload)
  const target = enc ? `${base}.enc` : `${base}.json`
  const tmp = `${target}.${process.pid}.${Date.now().toString(36)}.${Math.random().toString(36).slice(2, 8)}.tmp`
  await writeFile(tmp, enc ?? `${JSON.stringify(secret, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 })
  await rename(tmp, target)
  // 另一格式的旧副本清掉，避免读回旧凭证
  const other = enc ? `${base}.json` : `${base}.enc`
  await rm(other, { force: true }).catch(() => {})
  return { encrypted: Boolean(enc), path: target }
}

export async function deleteAccountSecret(id: string, env: NodeJS.ProcessEnv = process.env): Promise<void> {
  const base = secretBase(id, env)
  await rm(`${base}.enc`, { force: true }).catch(() => {})
  await rm(`${base}.json`, { force: true }).catch(() => {})
}

/** 生成一个按账号隔离、稳定且不可猜的会话 ID（不含备注名/临时凭证）。 */
export function accountSessionId(accountId: string): string {
  return `madao-${createHash('sha256').update(accountId).digest('hex').slice(0, 16)}`
}

// ── v1 → v2 迁移 ─────────────────────────────────────────────

/**
 * 首次启动时把旧单账号配置迁成账号列表。
 *
 * 只读旧文件/环境变量/码道登录态；不删除旧凭证。旧全局 autoCheckin 不映射，
 * 新账号签到默认关闭（按需求确认）。
 */
export async function migrateLegacyState(options: { legacyPort?: number; env?: NodeJS.ProcessEnv } = {}): Promise<AccountState> {
  const env = options.env ?? process.env
  const state = emptyState()
  const legacy = await readSettings().catch(() => ({ composerChip: true, autoCheckin: false }))
  state.composerChip = legacy.composerChip !== false
  if (Number.isInteger(options.legacyPort) && options.legacyPort! > 0 && options.legacyPort! <= 65535) state.bridge.port = options.legacyPort!
  const candidates = await candidateCredentials().catch(() => [])
  const seenAk = new Set<string>()
  const ordered = [...candidates].sort((a, b) => (a.source === 'file' ? 0 : a.source === 'env' ? 1 : 2) - (b.source === 'file' ? 0 : b.source === 'env' ? 1 : 2))
  for (const c of ordered) {
    const ak = String(c.key.ak ?? '').trim()
    if (!ak || seenAk.has(ak)) continue
    if (c.source === 'file') {
      const meta = addAccountMeta(state, { remark: nextRemark(state.accounts), source: 'aksk' })
      await writeAccountSecret(meta.id, { ak, sk: c.key.sk }, env)
      seenAk.add(ak)
    } else if (c.source === 'env') {
      addAccountMeta(state, { remark: nextRemark(state.accounts), source: 'env' })
      seenAk.add(ak)
    } else if (c.source === 'codearts') {
      addAccountMeta(state, { remark: nextRemark(state.accounts), source: 'codearts' })
      seenAk.add(ak)
    }
  }
  state.legacy = { migratedFromV1At: new Date().toISOString() }
  return state
}
