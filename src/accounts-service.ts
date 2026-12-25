/**
 * 多账号运行时：按账号隔离凭证、STS、会话客户端与模型目录。
 *
 * 每个账号都有自己的 StsProvider 与 MadaoClient；一个账号换 STS 或失败
 * 只写自己的状态，不会覆盖其它账号。AK/SK 只落在每账号凭证文件中。
 */
import { randomBytes } from 'node:crypto'
import { dirname, join } from 'node:path'

import { MadaoClient } from './client.ts'
import { readCodeArtsCredential } from './codearts-auth.ts'
import { claimAllCheckins, claimCheckin, queryCheckin, type CheckinState } from './checkin.ts'
import { FALLBACK_MODELS, discoverModels, type ModelInfo } from './models.ts'
import { readModelsCache, writeModelsCache } from './models-cache.ts'
import { StsProvider } from './sts-provider.ts'
import type { Credentials } from './protocol/sign.ts'
import type { LoadResult } from './credentials.ts'
import {
  type AccountMeta,
  type AccountSecret,
  type AccountState,
  type AccountStatus,
  type AccountView,
  type CheckinMeta,
  type AccountSource,
  accountSessionId,
  accountsDir,
  addAccountMeta,
  deleteAccountSecret,
  emptyState,
  migrateLegacyState,
  nextRemark,
  newAccountId,
  normalizeState,
  readAccountSecret,
  readState,
  removeAccountMeta,
  statePath,
  updateAccountMeta,
  validateRemark,
  writeAccountSecret,
  writeStateSyncInQueue,
} from './accounts-store.ts'

interface Runtime {
  accountId: string
  sts: StsProvider | null
  client: MadaoClient | null
  loaded: LoadResult | null
  lastCreds: Credentials | null
  loadError: string | null
  loading: Promise<void> | null
  stsFailures: number
  stsRetryAt: number
  status: AccountStatus
}

export interface AccountServiceOptions {
  stateFile?: string
  env?: NodeJS.ProcessEnv
  gateway?: string
  legacyPort?: number
}

export interface AccountModel extends ModelInfo {
  fullId: string
  upstreamId: string
  accountId: string
  remark: string
  displayName: string
  baseName: string
  disabled: boolean
}

export interface AccountCreateInput {
  remark?: string
  ak?: string
  sk?: string
  enabled?: boolean
  checkin?: Partial<CheckinMeta>
}

export interface AccountUpdateInput {
  remark?: string
  enabled?: boolean
  checkin?: Partial<CheckinMeta>
  ak?: string
  sk?: string
  modelPrefs?: { disabled?: string[] }
}

function clean(v: unknown): string {
  return typeof v === 'string' ? v.trim() : ''
}

function isExpiring(expiresAt: string | undefined, marginMs = 10 * 60_000): boolean {
  if (!expiresAt) return false
  const t = Date.parse(expiresAt)
  return Number.isFinite(t) && Date.now() > t - marginMs
}

function isExpiredMs(ms: number | null | undefined): boolean {
  return typeof ms === 'number' && Date.now() > ms
}

export class AccountService {
  readonly stateFile: string
  readonly env: NodeJS.ProcessEnv
  readonly gateway?: string
  private state: AccountState = emptyState()
  private runtimes = new Map<string, Runtime>()
  private catalogs = new Map<string, ModelInfo[]>()
  private sourceErrors = new Map<string, string>()

  constructor(opts: AccountServiceOptions = {}) {
    this.env = opts.env ?? process.env
    this.stateFile = opts.stateFile ?? statePath(this.env)
    this.gateway = opts.gateway
    this.legacyPort = opts.legacyPort
  }

  private legacyPort?: number

  async init(): Promise<void> {
    const stored = await readState(this.stateFile)
    if (stored) {
      this.state = stored
      return
    }
    this.state = await migrateLegacyState({ legacyPort: this.legacyPort, env: this.env })
    await writeStateSyncInQueue(this.state, this.stateFile)
  }

  getState(): AccountState {
    return this.state
  }

  getBridge() {
    return { ...this.state.bridge }
  }

  async updateBridge(patch: Partial<AccountState['bridge']>): Promise<AccountState['bridge']> {
    this.state.bridge = { ...this.state.bridge, ...patch }
    await writeStateSyncInQueue(this.state, this.stateFile)
    return { ...this.state.bridge }
  }

  async setComposerChip(value: boolean): Promise<void> {
    this.state.composerChip = value
    await writeStateSyncInQueue(this.state, this.stateFile)
  }

  async persist(): Promise<void> {
    await writeStateSyncInQueue(this.state, this.stateFile)
  }

  private async save(): Promise<void> {
    await writeStateSyncInQueue(this.state, this.stateFile)
  }

  listAccounts(): AccountView[] {
    return Object.values(this.state.accounts).map((meta) => this.viewOf(meta))
  }

  getAccount(id: string): AccountMeta | undefined {
    return this.state.accounts[id]
  }

  private viewOf(meta: AccountMeta): AccountView {
    const rt = this.runtimes.get(meta.id)
    const status = !meta.enabled
      ? { state: 'disabled' as const, at: Date.now() }
      : (rt?.status ?? meta.lastStatus ?? { state: 'unknown' as const, at: Date.now() })
    return {
      ...meta,
      status: { ...status, ...(rt?.status?.message ? { message: rt.status.message } : {}) },
      stsExpiresAt: status.stsExpiresAt ?? null,
      models: this.catalogs.get(meta.id)?.map((m) => ({ id: m.id, name: m.name })) ?? [],
    }
  }

  private checkRemark(remark: string, ignoreId?: string): void {
    const bad = validateRemark(remark)
    if (bad) throw new Error(bad)
    const dup = Object.values(this.state.accounts).find(
      (a) => a.id !== ignoreId && a.remark.toLowerCase() === remark.toLowerCase(),
    )
    if (dup) throw new Error(`备注名已被占用：${remark}`)
  }

  async createAccount(input: AccountCreateInput): Promise<AccountMeta> {
    const remark = (input.remark ?? '').trim() || nextRemark(this.state.accounts)
    this.checkRemark(remark)
    const source: AccountSource = 'aksk'
    const ak = clean(input.ak)
    const sk = clean(input.sk)
    if (!ak || !sk) throw new Error('Access Key ID 与 Secret Access Key 都不能为空')
    const meta = addAccountMeta(this.state, {
      remark,
      source,
      enabled: input.enabled,
      checkin: input.checkin,
    })
    await writeAccountSecret(meta.id, { ak, sk }, this.env)
    this.state.accounts[meta.id] = meta
    await this.save()
    return meta
  }

  async updateAccount(id: string, input: AccountUpdateInput): Promise<AccountMeta> {
    const current = this.state.accounts[id]
    if (!current) throw new Error(`账号不存在：${id}`)
    const ak = clean(input.ak)
    const sk = clean(input.sk)
    if (ak || sk) {
      // 按确认：改 AK/SK 视作不同账号，生成新 accountId。
      if (!ak || !sk) throw new Error('替换凭证时 AK 与 SK 必须同时填写')
      const remark = (input.remark ?? current.remark).trim() || current.remark
      this.checkRemark(remark, id)
      const next = addAccountMeta(this.state, {
        remark,
        source: 'aksk',
        enabled: input.enabled ?? current.enabled,
        checkin: { ...current.checkin, ...(input.checkin ?? {}), lastRunAt: null, lastResultAt: null, lastResult: null, lastMessage: null, lastAmount: null, nextRunAt: null, cycleDate: null },
        modelPrefs: input.modelPrefs ? { disabled: input.modelPrefs.disabled ?? current.modelPrefs.disabled } : current.modelPrefs,
      })
      await writeAccountSecret(next.id, { ak, sk }, this.env)
      await deleteAccountSecret(id, this.env)
      removeAccountMeta(this.state, id)
      this.runtimes.delete(id)
      this.catalogs.delete(id)
      await this.save()
      return next
    }
    if (input.remark !== undefined) this.checkRemark(input.remark, id)
    const updated = await updateAccountMeta(id, {
      ...(input.remark !== undefined ? { remark: input.remark } : {}),
      ...(input.enabled !== undefined ? { enabled: input.enabled } : {}),
      ...(input.checkin ? { checkin: input.checkin } : {}),
      ...(input.modelPrefs ? { modelPrefs: { disabled: input.modelPrefs.disabled ?? current.modelPrefs.disabled } } : {}),
    }, this.stateFile)
    this.state.accounts[id] = updated
    await this.save()
    return updated
  }

  async deleteAccount(id: string): Promise<void> {
    if (!this.state.accounts[id]) throw new Error(`账号不存在：${id}`)
    removeAccountMeta(this.state, id)
    this.runtimes.delete(id)
    this.catalogs.delete(id)
    await deleteAccountSecret(id, this.env)
    await this.save()
  }

  async updateCheckin(id: string, patch: Partial<CheckinMeta>): Promise<void> {
    const meta = this.state.accounts[id]
    if (!meta) return
    meta.checkin = { ...meta.checkin, ...patch }
    meta.updatedAt = new Date().toISOString()
    await this.save()
  }

  async setModelPreference(id: string, upstreamId: string, enabled: boolean): Promise<void> {
    const meta = this.state.accounts[id]
    if (!meta) throw new Error(`账号不存在：${id}`)
    const disabled = new Set(meta.modelPrefs.disabled)
    if (enabled) disabled.delete(upstreamId)
    else disabled.add(upstreamId)
    meta.modelPrefs = { disabled: [...disabled] }
    await this.save()
  }

  async testAccount(id: string): Promise<{ ok: boolean; message?: string; stsExpiresAt?: number | null; models?: number }> {
    const meta = this.state.accounts[id]
    if (!meta) throw new Error(`账号不存在：${id}`)
    try {
      const client = await this.ensureClient(meta)
      const key = await client.ensureSessionKey()
      const found = await discoverModels(client)
      let models = found.models
      if (found.source === 'gateway' && found.models.length > 0) {
        await writeModelsCache(models, this.cachePath(id))
        this.catalogs.set(id, models)
      } else {
        models = await this.loadCacheOrFallback(id, meta)
      }
      this.setStatus(meta, { state: 'ok', at: Date.now(), message: `已连接（${models.length} 个模型，key ${key.keyId}）`, stsExpiresAt: this.stsExpiry(meta.id) })
      return { ok: true, message: '连接正常', stsExpiresAt: this.stsExpiry(id), models: models.length }
    } catch (e) {
      const message = String((e as Error)?.message ?? e)
      this.setStatus(meta, { state: 'error', at: Date.now(), message })
      await this.save()
      return { ok: false, message }
    }
  }

  private cachePath(id: string): string {
    return join(dirname(accountsDir(this.env)), 'models-cache', `${id}.json`)
  }

  private runtime(accountId: string): Runtime {
    let rt = this.runtimes.get(accountId)
    if (!rt) {
      rt = {
        accountId,
        sts: null,
        client: null,
        loaded: null,
        lastCreds: null,
        loadError: null,
        loading: null,
        stsFailures: 0,
        stsRetryAt: 0,
        status: { state: 'unknown', at: Date.now() },
      }
      this.runtimes.set(accountId, rt)
    }
    return rt
  }

  private setStatus(meta: AccountMeta, status: AccountStatus): void {
    meta.lastStatus = status
    this.runtime(meta.id).status = status
    void this.save().catch(() => {})
  }

  private stsExpiry(id: string): number | null {
    const sts = this.runtimes.get(id)?.sts
    if (!sts) return null
    const t = sts.expiresAtMs()
    return t
  }

  private async credentialOf(meta: AccountMeta): Promise<{
    load: LoadResult
    sts?: StsProvider
    persistSts?: (c: { ak: string; sk: string; securityToken: string; expiresAt: string }) => Promise<void>
  }> {
    if (meta.source === 'env') {
      const ak = clean(this.env.MADAO_AK)
      const sk = clean(this.env.MADAO_SK)
      if (!ak || !sk) throw new Error('环境变量 MADAO_AK/MADAO_SK 未设置')
      const token = clean(this.env.MADAO_SECURITY_TOKEN)
      return { load: { key: { ak, sk, ...(token ? { securityToken: token } : {}) }, source: 'env' } }
    }
    if (meta.source === 'codearts') {
      const borrowed = readCodeArtsCredential()
      if (!borrowed) throw new Error('码道客户端登录态不可用或已过期')
      return {
        load: {
          key: { ak: borrowed.ak, sk: borrowed.sk, securityToken: borrowed.securityToken, ...(borrowed.expiresAtMs ? { expiresAt: borrowed.expiresAtMs } : {}) },
          source: 'codearts',
          expiresAtMs: borrowed.expiresAtMs,
          path: borrowed.sourcePath,
        },
      }
    }
    const secret = await readAccountSecret(meta.id, this.env)
    if (!secret) throw new Error('凭证文件不存在或无法解密，请重新填写 AK/SK')
    if (secret.sts && !isExpiring(secret.sts.expiresAt)) {
      return {
        load: {
          key: { ak: secret.sts.ak, sk: secret.sts.sk, securityToken: secret.sts.securityToken },
          source: 'file',
          expiresAtMs: Date.parse(secret.sts.expiresAt) || null,
        },
      }
    }
    return {
      load: { key: { ak: secret.ak, sk: secret.sk }, source: 'file' },
      sts: new StsProvider({ ak: secret.ak, sk: secret.sk }),
      persistSts: async (c) => {
        const latest = await readAccountSecret(meta.id, this.env)
        if (latest) await writeAccountSecret(meta.id, { ...latest, sts: c }, this.env)
      },
    }
  }

  private async loadRuntime(meta: AccountMeta, rt: Runtime): Promise<void> {
    const { load, sts, persistSts } = await this.credentialOf(meta)
    rt.loaded = load
    rt.loadError = null
    rt.sts = sts ?? null
    if (load.key.securityToken) {
      rt.client = new MadaoClient({
        credentials: { ak: load.key.ak, sk: load.key.sk, securityToken: load.key.securityToken },
        gateway: this.gateway,
        sessionId: accountSessionId(meta.id),
      })
      rt.lastCreds = { ak: load.key.ak, sk: load.key.sk, securityToken: load.key.securityToken }
      rt.status = {
        state: load.source === 'codearts' ? 'temporary' : 'ok',
        at: Date.now(),
        ...(load.expiresAtMs ? { stsExpiresAt: load.expiresAtMs } : {}),
      }
      return
    }
    if (!sts) throw new Error('缺少 STS 供应器')
    const creds = await sts.credentials()
    rt.client = new MadaoClient({
      credentials: creds,
      gateway: this.gateway,
      sessionId: accountSessionId(meta.id),
    })
    rt.lastCreds = creds
    rt.status = { state: 'ok', at: Date.now(), stsExpiresAt: sts.expiresAtMs() ?? null }
    if (persistSts) await persistSts({ ak: creds.ak, sk: creds.sk, securityToken: creds.securityToken, expiresAt: sts.peek()?.expiresAt ?? '' }).catch(() => {})
  }

  private async ensureClient(meta: AccountMeta): Promise<MadaoClient> {
    const rt = this.runtime(meta.id)
    // 码道登录态：临时凭证过期前直接使用，过期后只能拒绝。
    if (rt.loaded?.source === 'codearts') {
      const exp = rt.loaded.expiresAtMs ?? (typeof rt.loaded.key.expiresAt === 'number' ? rt.loaded.key.expiresAt : null)
      if (isExpiredMs(exp)) {
        rt.loadError = '码道登录态的临时凭证已经过期，请打开码道客户端刷新'
        rt.status = { state: 'expired', at: Date.now(), message: rt.loadError, stsExpiresAt: exp }
        throw new Error(rt.loadError)
      }
      if (rt.client) return rt.client
    }
    // 缓存的 STS 临时凭证过期后丢弃，回退到永久 AK/SK 重新换取。
    if (rt.client && rt.loaded?.key.securityToken && isExpiredMs(rt.loaded.expiresAtMs)) {
      rt.client = null
      rt.loaded = null
      rt.lastCreds = null
    }
    if (rt.client && rt.loaded && !rt.loaded.key.securityToken && rt.sts) {
      if (Date.now() < rt.stsRetryAt) return rt.client
      try {
        const current = await rt.sts.get()
        rt.stsFailures = 0
        rt.stsRetryAt = 0
        if (rt.lastCreds !== current) {
          rt.client = new MadaoClient({
            credentials: current,
            gateway: this.gateway,
            sessionId: accountSessionId(meta.id),
          })
          rt.lastCreds = current
          rt.status = { state: 'ok', at: Date.now(), message: 'STS 已刷新', stsExpiresAt: rt.sts.expiresAtMs() ?? null }
          if (meta.source === 'aksk') {
            void readAccountSecret(meta.id, this.env).then((latest) => latest ? writeAccountSecret(meta.id, { ...latest, sts: { ak: current.ak, sk: current.sk, securityToken: current.securityToken, expiresAt: rt.sts!.peek()?.expiresAt ?? '' } }, this.env) : undefined).catch(() => {})
          }
        }
        if (rt.client) return rt.client
      } catch (e) {
        rt.stsFailures += 1
        rt.stsRetryAt = Date.now() + Math.min(60_000, 2_000 * 2 ** (Math.min(rt.stsFailures, 5) - 1))
        rt.loadError = String((e as Error)?.message ?? e)
        rt.status = { state: 'error', at: Date.now(), message: rt.loadError, stsExpiresAt: this.stsExpiry(meta.id) }
        throw new Error(rt.loadError)
      }
    }
    if (rt.client && rt.loaded) return rt.client
    if (rt.loading) {
      await rt.loading
      if (rt.client) return rt.client
      throw new Error(rt.loadError ?? '凭证未加载')
    }
    rt.loading = (async () => {
      try {
        // 已缓存的直接凭证（秘密文件里的 STS）过期时，回退成永久 AK/SK 重新换。
        try {
          await this.loadRuntime(meta, rt)
        } catch (e) {
          if (meta.source === 'aksk' && rt.loaded?.key.securityToken) {
            rt.loaded = null
            rt.client = null
            await this.loadRuntime(meta, rt)
          } else throw e
        }
      } catch (e) {
        rt.loadError = String((e as Error)?.message ?? e)
        rt.status = { state: 'error', at: Date.now(), message: rt.loadError }
        meta.lastStatus = rt.status
        throw e
      } finally {
        rt.loading = null
      }
    })()
    await rt.loading
    if (!rt.client) throw new Error(rt.loadError ?? '凭证未加载')
    return rt.client
  }

  async borrowClient(id: string): Promise<MadaoClient | null> {
    const meta = this.state.accounts[id]
    if (!meta || !meta.enabled) return null
    try {
      return await this.ensureClient(meta)
    } catch {
      return null
    }
  }

  private async loadCacheOrFallback(id: string, meta: AccountMeta): Promise<ModelInfo[]> {
    const cached = await readModelsCache(this.cachePath(id))
    if (cached.length > 0) return cached
    return meta.source === 'aksk' || meta.source === 'env' ? FALLBACK_MODELS : []
  }

  async refreshCatalog(id: string): Promise<ModelInfo[]> {
    const meta = this.state.accounts[id]
    if (!meta) return []
    if (!meta.enabled) return []
    try {
      const client = await this.ensureClient(meta)
      const found = await discoverModels(client)
      let models: ModelInfo[]
      if (found.source === 'gateway' && found.models.length > 0) {
        models = found.models
        await writeModelsCache(models, this.cachePath(id))
      } else {
        models = await this.loadCacheOrFallback(id, meta)
      }
      this.catalogs.set(id, models)
      if (rtOk(this.runtime(id))) {
        this.setStatus(meta, {
          state: this.runtime(id).loaded?.source === 'codearts' ? 'temporary' : 'ok',
          at: Date.now(),
          stsExpiresAt: this.stsExpiry(id),
        })
      }
      return models
    } catch (e) {
      const message = String((e as Error)?.message ?? e)
      meta.lastStatus = { state: 'error', at: Date.now(), message }
      this.runtime(id).status = meta.lastStatus
      // 凭证不可用/未登录时不再凭空注册兜底模型；只保留上一次成功目录（如有）。
      const models = await readModelsCache(this.cachePath(id))
      this.catalogs.set(id, models)
      return models
    }
  }

  async refreshAllCatalogs(): Promise<void> {
    const ids = Object.values(this.state.accounts).filter((a) => a.enabled).map((a) => a.id)
    await Promise.all(ids.map((id) => this.refreshCatalog(id)))
  }

  /** autoSyncModels=false 时使用内置兜底目录（不访问网关）。 */
  useFallbackCatalogs(): void {
    for (const meta of Object.values(this.state.accounts)) {
      if (!meta.enabled) continue
      this.catalogs.set(meta.id, meta.source === 'codearts' ? [] : FALLBACK_MODELS)
    }
  }

  catalog(id: string): ModelInfo[] {
    return this.catalogs.get(id) ?? []
  }

  /** 所有启用账号、用户未禁用的模型，带账号信息。 */
  allAccountModels(): AccountModel[] {
    const out: AccountModel[] = []
    for (const meta of Object.values(this.state.accounts)) {
      if (!meta.enabled) continue
      const disabled = new Set(meta.modelPrefs.disabled)
      for (const m of this.catalog(meta.id)) {
        const fullId = `madao-plugin.${meta.id}.${m.id}`
        out.push({
          ...m,
          fullId,
          upstreamId: m.id,
          accountId: meta.id,
          remark: meta.remark,
          displayName: `${m.name}-${meta.remark}`,
          baseName: m.name,
          disabled: disabled.has(m.id),
        })
      }
    }
    return out
  }

  enabledModels(): AccountModel[] {
    return this.allAccountModels().filter((m) => !m.disabled)
  }

  resolveModel(fullId: string): AccountModel | null {
    return this.allAccountModels().find((m) => m.fullId === fullId || m.displayName === fullId || (m.upstreamId === fullId && this.enabledModels().filter((x) => x.upstreamId === fullId).length === 1)) ?? null
  }

  /** 系统提示/诊断用：账号状态快照（不触发网络）。 */
  async checkin(id: string): Promise<CheckinState | null> {
    const client = await this.borrowClient(id)
    if (!client) return null
    return claimCheckin(client)
  }

  async queryCheckin(id: string): Promise<CheckinState> {
    const client = await this.borrowClient(id)
    if (!client) throw new Error('凭证未加载')
    return queryCheckin(client)
  }

  async claimAllCheckins(id: string) {
    const client = await this.borrowClient(id)
    if (!client) throw new Error('凭证未加载')
    return claimAllCheckins(client)
  }

  /** 供旧诊断函数复用的单账号运行时快照（不触发网络）。 */
  async legacyContext(id: string): Promise<Record<string, unknown> | null> {
    const meta = this.state.accounts[id]
    if (!meta) return null
    try { await this.ensureClient(meta) } catch { /* 保留错误由 legacy ctx 展示 */ }
    const rt = this.runtime(id)
    return {
      client: rt.client,
      sts: rt.sts,
      loaded: rt.loaded,
      loadError: rt.loadError,
      models: this.catalog(id),
      creditFailures: 0,
      creditRetryAt: 0,
      stsFailures: rt.stsFailures,
      stsRetryAt: rt.stsRetryAt,
      credFailures: 0,
      credRetryAt: 0,
      syncedAccount: id,
      rolesCache: undefined,
    }
  }

  async dispose(): Promise<void> {
    this.runtimes.clear()
    this.catalogs.clear()
  }

  async statusList() {
    return this.listAccounts().map((a) => ({
      id: a.id,
      remark: a.remark,
      enabled: a.enabled,
      source: a.source,
      status: a.status,
      stsExpiresAt: a.stsExpiresAt,
      lastCheckin: a.checkin,
    }))
  }
}

function rtOk(rt: Runtime): boolean {
  return rt.client !== null && rt.loadError === null
}

export type { AccountView, AccountMeta, AccountSource, CheckinMeta, AccountSecret, AccountState }
