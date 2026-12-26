import { isDeepStrictEqual } from 'node:util'
import type { ModelInfo } from './models.ts'

type RawConfig = Record<string, unknown>

// Structural types keep the connector independent of DSH's runtime packages.
export interface ProviderConfigEntry {
  options: { id: string; config?: unknown }
}

export interface ProviderConfigEditor {
  configuration(): Array<{ entry: ProviderConfigEntry; inherited: RawConfig }>
  edit(entry: ProviderConfigEntry, change: (current: RawConfig, inherited: RawConfig) => RawConfig): Promise<void>
}

export interface ProviderConfigContext {
  get?(name: 'configEditor'): ProviderConfigEditor | undefined
  configEditor?: ProviderConfigEditor
}

export interface ProviderSyncResult {
  updated: boolean
  conflict: boolean
}

const BRIDGE_TOKEN = 'Bearer bridge-local'

function asRecord(value: unknown): RawConfig {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? value as RawConfig : {}
}

/** Preserve raw schema expressions: an expression for the whole map cannot be merged safely. */
function providerMap(value: unknown): RawConfig {
  const map = asRecord(value)
  if (Object.hasOwn(map, '__jsExpr')) throw new Error('madao: providers expression cannot be merged automatically')
  return map
}

/** Build the pi-ai route profile for the current bridge model catalog. */
export function buildMadaoProviderProfile(models: ModelInfo[], port = 8765) {
  if (!Array.isArray(models) || models.length === 0) throw new TypeError('madao: at least one model is required')
  return {
    displayName: '码道 CodeArts',
    api: 'openai-completions',
    baseURL: `http://127.0.0.1:${port}/v1`,
    headers: { Authorization: BRIDGE_TOKEN },
    models: models.map(model => ({
      id: model.id,
      name: model.ratio ? `${model.name} · ${model.ratio}` : model.name,
      contextWindow: Number.isFinite(model.context) && model.context > 0
        ? Math.max(model.context, Math.round(model.context)) : model.context,
      maxTokens: model.maxOutput,
      input: model.supportsImages ? ['text', 'image'] : ['text'],
      reasoningEfforts: model.strengths.length > 0
        ? Object.fromEntries([['off', null], ...Array.from(new Set(['low', ...model.strengths]), level => [level, level])])
        : false,
    })),
  }
}

function isManagedRoute(profile: RawConfig): boolean {
  const match = typeof profile.baseURL === 'string' ? /^http:\/\/127\.0\.0\.1:(\d+)\/v1$/.exec(profile.baseURL) : null
  const port = match ? Number(match[1]) : 0
  return profile.displayName === '码道 CodeArts'
    && profile.api === 'openai-completions'
    && Number.isInteger(port) && port > 0 && port <= 65535
    && asRecord(profile.headers).Authorization === BRIDGE_TOKEN
}

/**
 * Merge the managed route through ConfigEditor, retaining both raw provider
 * layers and schema expressions. Never serialize effectiveConfig.providers:
 * DSH wraps it in a Volatile object containing get().
 */
export async function syncMadaoProviderConfig(
  ctx: ProviderConfigContext,
  models: ModelInfo[],
  port = 8765,
  isActive: () => boolean = () => true,
): Promise<ProviderSyncResult> {
  if (!isActive()) return { updated: false, conflict: false }
  const editor = ctx.get?.('configEditor') ?? ctx.configEditor
  if (!editor || typeof editor.configuration !== 'function' || typeof editor.edit !== 'function') {
    throw new Error('madao: DSH configEditor is unavailable')
  }
  const row = editor.configuration().find(item => item.entry.options.id === 'llm-pi-ai')
  if (!row) throw new Error('madao: active llm-pi-ai configuration entry was not found')
  const desired = buildMadaoProviderProfile(models, port)
  const plan = (current: RawConfig, inherited: RawConfig): ProviderSyncResult & { next?: RawConfig } => {
    if (!isActive()) return { updated: false, conflict: false }
    const providers = { ...providerMap(inherited.providers), ...providerMap(current.providers) }
    const existing = asRecord(providers.madao)
    if (Object.hasOwn(providers, 'madao') && !isManagedRoute(existing)) return { updated: false, conflict: true }
    const next = {
      ...current,
      providers: {
        ...providers,
        madao: { ...existing, ...desired, headers: { ...asRecord(existing.headers), ...desired.headers } },
      },
    }
    return { updated: !isDeepStrictEqual(current, next), conflict: false, next }
  }
  const initial = plan(asRecord(row.entry.options.config), row.inherited)
  if (!initial.updated) return { updated: false, conflict: initial.conflict }

  const skipped = new Error('madao: provider configuration update skipped')
  let result: ProviderSyncResult = { updated: false, conflict: false }
  try {
    await editor.edit(row.entry, (current, inherited) => {
      const planned = plan(current, inherited)
      result = { updated: planned.updated, conflict: planned.conflict }
      // Throw before ConfigEditor persists anything if another writer already
      // completed the merge, a user channel appeared, or the plugin unloaded.
      if (!planned.updated) throw skipped
      return planned.next!
    })
  } catch (error) {
    if (error !== skipped) throw error
  }
  return result
}

// ── 多账号 provider 行（0.3+）与 providers 字典回退 ─────────────

export const PROVIDER_ROUTE = 'madao-plugin'
export const PROVIDER_ROW_ID = 'dsh-connect-madao-provider'
export const PROVIDER_ROW_NAME = '@deepseek-ai/dsh-llm-pi-ai/provider'

export interface AccountModelLike {
  fullId: string
  displayName: string
  context: number
  maxOutput: number
  supportsImages: boolean
  strengths: string[]
  ratio?: string
}

export interface BridgeTarget { host: string; port: number; apiKey: string }

/** 本机/远端可访问的 bridge 根地址；0.0.0.0 / :: 映射成回环地址。 */
export function bridgeBaseUrl(host: string, port: number): string {
  let h = host || '127.0.0.1'
  if (h === '0.0.0.0') h = '127.0.0.1'
  else if (h === '::' || h === '[::]') h = '::1'
  if (h.includes(':') && !h.startsWith('[')) h = `[${h}]`
  return `http://${h}:${port}/v1`
}

export function buildMadaoProviderRowProfile(
  models: AccountModelLike[],
  bridge: BridgeTarget,
  options: { sessionAffinity?: boolean } = {},
) {
  if (!Array.isArray(models) || models.length === 0) throw new TypeError('madao: at least one model is required')
  return {
    displayName: '码道 CodeArts',
    api: 'openai-completions',
    baseURL: bridgeBaseUrl(bridge.host, bridge.port),
    headers: { Authorization: `Bearer ${bridge.apiKey}` },
    // 0.3+：让 pi-ai 把 DSH SessionId 作为 prompt_cache_key 发到桥接，
    // 桥接据此为每个 DSH 会话生成独立 user-session-id。0.2.2 没有这个开关。
    ...(options.sessionAffinity === false ? {} : { compat: { promptCacheKeyMode: 'enabled' } }),
    models: models.map(model => ({
      id: model.fullId,
      name: model.displayName,
      contextWindow: Number.isFinite(model.context) && model.context > 0 ? Math.max(model.context, Math.round(model.context)) : model.context,
      maxTokens: model.maxOutput,
      input: model.supportsImages ? ['text', 'image'] : ['text'],
      reasoningEfforts: model.strengths.length > 0
        ? Object.fromEntries([['off', null], ...Array.from(new Set(['low', ...model.strengths]), level => [level, level])])
        : false,
    })),
  }
}

interface RowEditor extends ProviderConfigEditor {
  insert?(row: { id: string; name: string; config: RawConfig }): Promise<void>
  editRow?(entry: ProviderConfigEntry, change: (current: RawConfig, inherited: RawConfig) => RawConfig): Promise<void>
  remove?(entry: ProviderConfigEntry): Promise<void>
}

function rowEntry(rows: Array<{ entry: ProviderConfigEntry; inherited: RawConfig; inserted?: boolean }>, id: string) {
  return rows.find(r => r.entry.options.id === id)
}

function rowName(entry: ProviderConfigEntry): string | undefined {
  return (entry.options as { name?: string }).name
}

/** 新路由是否是本插件管理的 profile（不要求 token 仍是 bridge-local）。 */
function isManagedRowProfile(profile: RawConfig): boolean {
  const p = asRecord(profile)
  return p.displayName === '码道 CodeArts'
    && p.api === 'openai-completions'
    && typeof p.baseURL === 'string' && /^https?:\/\/[^/]+\/v1$/.test(p.baseURL)
    && typeof asRecord(p.headers).Authorization === 'string'
}

export interface ProviderRowSyncResult {
  updated: boolean
  conflict: boolean
  mechanism: 'row' | 'providers' | 'none'
  message?: string
}

/**
 * 0.4 推荐路径：插入/更新 `@deepseek-ai/dsh-llm-pi-ai/provider` 行。
 * 0.2.2 无 insert/editRow/remove 时回退写 `providers['madao-plugin']`。
 */
export async function syncMadaoProviderRow(
  ctx: ProviderConfigContext,
  models: AccountModelLike[],
  bridge: BridgeTarget,
  isActive: () => boolean = () => true,
): Promise<ProviderRowSyncResult> {
  if (!isActive()) return { updated: false, conflict: false, mechanism: 'none' }
  const editor = (ctx.get?.('configEditor') ?? ctx.configEditor) as RowEditor | undefined
  if (!editor || typeof editor.configuration !== 'function' || typeof editor.edit !== 'function') {
    throw new Error('madao: DSH configEditor is unavailable')
  }
  const rows = editor.configuration()
  const own = rowEntry(rows, PROVIDER_ROW_ID)
  const rowSupport = typeof editor.insert === 'function' && typeof editor.editRow === 'function' && typeof editor.remove === 'function'
  const routeConflict = rows.some(r => r.entry.options.id !== PROVIDER_ROW_ID
    && asRecord(r.entry.options.config).provider === PROVIDER_ROUTE)
  if (routeConflict) return { updated: false, conflict: true, mechanism: 'none', message: `路由 ${PROVIDER_ROUTE} 已被其它插件声明` }
  if (own) {
    const cfg = asRecord(own.entry.options.config)
    if (cfg.provider !== PROVIDER_ROUTE || rowName(own.entry) !== PROVIDER_ROW_NAME) {
      return { updated: false, conflict: true, mechanism: 'none', message: `行 ${PROVIDER_ROW_ID} 已被其它插件占用` }
    }
  }

  if (models.length === 0) {
    if (own && rowSupport) {
      await editor.remove!(own.entry)
      await cleanupProvidersMapRoute(ctx, bridge, isActive)
      return { updated: true, conflict: false, mechanism: 'row' }
    }
    // 没有模型时清理旧 providers 字典条目（仅本插件管理的才删）
      const fallback = await syncProvidersMap(ctx, [], bridge, PROVIDER_ROUTE, isActive, true, false)
    return { ...fallback, mechanism: 'providers' }
  }

  const desired = buildMadaoProviderRowProfile(models, bridge, { sessionAffinity: rowSupport })
  if (rowSupport) {
    try {
      if (own) {
        if (isDeepStrictEqual(asRecord(own.entry.options.config), { provider: PROVIDER_ROUTE, ...desired })) {
          await cleanupProvidersMapRoute(ctx, bridge, isActive)
          return { updated: false, conflict: false, mechanism: 'row' }
        }
        await editor.editRow!(own.entry, (current) => ({ ...asRecord(current), provider: PROVIDER_ROUTE, ...desired }))
        await cleanupProvidersMapRoute(ctx, bridge, isActive)
        return { updated: true, conflict: false, mechanism: 'row' }
      }
      await editor.insert!({ id: PROVIDER_ROW_ID, name: PROVIDER_ROW_NAME, config: { provider: PROVIDER_ROUTE, ...desired } })
      await cleanupProvidersMapRoute(ctx, bridge, isActive)
      return { updated: true, conflict: false, mechanism: 'row' }
    } catch (e) {
      // 行机制失败（行未激活/配置校验/旧 DSH 缺方法）时，退回字典，保证模型仍可用。
      const message = String((e as Error)?.message ?? e)
      const fallback = await syncProvidersMap(ctx, models, bridge, PROVIDER_ROUTE, isActive, false, rowSupport)
      return fallback.updated || fallback.conflict
        ? { ...fallback, mechanism: 'providers', message }
        : { updated: false, conflict: false, mechanism: 'none', message }
    }
  }
  const fallback = await syncProvidersMap(ctx, models, bridge, PROVIDER_ROUTE, isActive, false, false)
  return { ...fallback, mechanism: 'providers' }
}

async function cleanupProvidersMapRoute(
  ctx: ProviderConfigContext,
  bridge: BridgeTarget,
  isActive: () => boolean,
): Promise<void> {
  try {
    await syncProvidersMap(ctx, [], bridge, PROVIDER_ROUTE, isActive, true, false)
  } catch {
    // 清理旧字典条目是尽力而为；主 provider 行已经写入。
  }
}

async function syncProvidersMap(
  ctx: ProviderConfigContext,
  models: AccountModelLike[],
  bridge: BridgeTarget,
  route: string,
  isActive: () => boolean,
  removeOnly: boolean,
  sessionAffinity: boolean,
): Promise<ProviderRowSyncResult> {
  const editor = ctx.get?.('configEditor') ?? ctx.configEditor
  if (!editor) throw new Error('madao: DSH configEditor is unavailable')
  const row = editor.configuration().find(item => item.entry.options.id === 'llm-pi-ai')
  if (!row) return { updated: false, conflict: false, mechanism: 'providers', message: 'llm-pi-ai 条目未挂载' }
  const desired = models.length ? buildMadaoProviderRowProfile(models, bridge, { sessionAffinity }) : null
  let result: ProviderRowSyncResult = { updated: false, conflict: false, mechanism: 'providers' }
  const skipped = new Error('madao: provider map update skipped')
  const plan = (current: RawConfig, inherited: RawConfig): RawConfig | null => {
    if (!isActive()) return null
    const providers = { ...providerMap(inherited.providers), ...providerMap(current.providers) }
    const existing = asRecord(providers[route])
    if (Object.hasOwn(providers, route) && !isManagedRowProfile(existing)) {
      result = { updated: false, conflict: true, mechanism: 'providers', message: `providers.${route} 不是本插件管理的路由` }
      return null
    }
    if (removeOnly || !desired) {
      if (!Object.hasOwn(providers, route)) return null
      const nextProviders = { ...providers }
      delete nextProviders[route]
      result = { updated: true, conflict: false, mechanism: 'providers' }
      return { ...current, providers: nextProviders }
    }
    const nextProviders = { ...providers, [route]: { ...existing, ...desired, headers: { ...asRecord(existing.headers), ...desired.headers } } }
    if (isDeepStrictEqual(current.providers, nextProviders)) return null
    result = { updated: true, conflict: false, mechanism: 'providers' }
    return { ...current, providers: nextProviders }
  }
  const initial = plan(asRecord(row.entry.options.config), row.inherited)
  if (!initial) return result
  try {
    await editor.edit(row.entry, (current, inherited) => {
      const next = plan(current, inherited)
      if (!next) throw skipped
      return next
    })
  } catch (e) {
    if (e !== skipped) throw e
  }
  return result
}
