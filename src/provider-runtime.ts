import { isDeepStrictEqual } from 'node:util'
import {
  PROVIDER_ROUTE,
  buildMadaoProviderRowProfile,
  type AccountModelLike,
  type BridgeTarget,
  type ProviderConfigEditor,
} from './provider-profile.ts'

type RawConfig = Record<string, unknown>

/** Structural subset of DSH 0.3's `ctx.piAiProviders` service. */
export interface RuntimeProviderRegistration {
  (): void
  replace(profile: RawConfig): void
}

export interface RuntimeProviderService {
  register(provider: string, profile: RawConfig): RuntimeProviderRegistration
}

export interface RuntimeProviderContext {
  get?(name: 'piAiProviders' | 'configEditor'): unknown
  piAiProviders?: RuntimeProviderService
  configEditor?: ProviderConfigEditor
}

export interface RuntimeProviderSyncResult {
  updated: boolean
  conflict: boolean
  mechanism: 'runtime' | 'none'
  message?: string
}

function asRecord(value: unknown): RawConfig {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? value as RawConfig : {}
}

function providerMap(value: unknown): RawConfig {
  const map = asRecord(value)
  if (Object.hasOwn(map, '__jsExpr')) throw new Error('providers 表达式无法自动检查')
  return map
}

function runtimeService(ctx: RuntimeProviderContext): RuntimeProviderService | undefined {
  const candidate = (ctx.get?.('piAiProviders') ?? ctx.piAiProviders) as RuntimeProviderService | undefined
  return candidate !== undefined && typeof candidate.register === 'function' ? candidate : undefined
}

/**
 * 只读检查 profile 是否已经声明同名 route。运行时注册不会写配置，但若用户或
 * 其它插件已显式声明该 route，就不要再叠加一个可能抢不过配置层的路由。
 */
export function inspectConfiguredProviderRoute(
  ctx: RuntimeProviderContext,
  route = PROVIDER_ROUTE,
): { conflict: boolean; message?: string } {
  const editor = (ctx.get?.('configEditor') ?? ctx.configEditor) as ProviderConfigEditor | undefined
  if (!editor || typeof editor.configuration !== 'function') return { conflict: false }

  let rows
  try {
    rows = editor.configuration()
  } catch (error) {
    return {
      conflict: true,
      message: `无法检查现有配置：${String((error as Error)?.message ?? error)}`,
    }
  }

  /**
   * pi-ai profile 字段：只有携带这些字段的配置才构成对路由的「声明」。
   *
   * 路由「引用」(如 agent-default-model 的 {provider, model, reasoningEffort})
   * 不携带任何 pi-ai profile 字段。把它误判为声明会让插件在用户选过一次
   * madao 模型后永久拒绝注册：agent-default-model 每次选择都会把
   * {provider: madao-plugin, ...} 写进 profile，之后每次同步都撞上假冲突。
   */
  const PROFILE_KEYS = ['baseURL', 'api', 'models', 'modelOverrides', 'displayName', 'headers', 'apiKeyEnv', 'compat']

  for (const row of rows) {
    const entry = row.entry.options
    const id = entry.id
    const config = asRecord(entry.config)
    // llm-pi-ai 的 providers 映射：inherited 与 options.config 两层都可能是声明来源。
    if (id === 'llm-pi-ai') {
      try {
        const inherited = asRecord(row.inherited)
        const providers = { ...providerMap(inherited.providers), ...providerMap(config.providers) }
        if (Object.hasOwn(providers, route)) {
          if (isJsExpr(providers[route])) {
            return {
              conflict: true,
              message: `llm-pi-ai 的 providers 映射由 JS 表达式提供，无法判断 ${route} 是否已被声明`,
            }
          }
          return {
            conflict: true,
            message: `路由 ${route} 已在 llm-pi-ai 配置中声明`,
          }
        }
      } catch (error) {
        return {
          conflict: true,
          message: `无法检查 llm-pi-ai 的 provider 配置：${String((error as Error)?.message ?? error)}`,
        }
      }
      continue
    }
    // 其余条目：只有当配置同时「指向本路由」且「携带 pi-ai profile 字段」才算声明。
    // 纯选择形状（agent-default-model：{provider, model, reasoningEffort}）没有
    // profile 字段；纯端点配置（web-search-deepseek 的 baseURL/apiKeyEnv）没有
    // provider 字段 —— 两者都不该算声明，否则内置插件会把码道路由永久挡掉。
    if (config.provider !== route) continue
    if (!Object.keys(config).some((key) => PROFILE_KEYS.includes(key))) continue
    return {
      conflict: true,
      message: `路由 ${route} 已被配置条目 ${String(id ?? entry.name ?? '?')} 声明`,
    }
  }
  return { conflict: false }
}

/**
 * 通过 DSH 0.3 的 pi-ai 运行时接口添加/替换 provider 路由。
 *
 * 路由只存在于当前运行的 LLM registry 中：插件启动时注册，卸载时自动回收，
 * 不写 profile，也不经过 ConfigEditor 的 HMR 写事务。
 */
export class MadaoRuntimeProvider {
  private registration: RuntimeProviderRegistration | undefined
  private profile: RawConfig | undefined
  private service: RuntimeProviderService | undefined
  private readonly ctx: RuntimeProviderContext
  private readonly route: string
  /** 最近一次同步参数：自愈重试复用，避免目录恢复后还要等下一次外部触发。 */
  private lastArgs: { models: AccountModelLike[]; bridge: BridgeTarget } | undefined
  private retryTimer: ReturnType<typeof setTimeout> | null = null
  private retryCount = 0

  constructor(
    ctx: RuntimeProviderContext,
    route: string = PROVIDER_ROUTE,
  ) {
    this.ctx = ctx
    this.route = route
  }

  sync(
    models: AccountModelLike[],
    bridge: BridgeTarget,
    isActive: () => boolean = () => true,
  ): RuntimeProviderSyncResult {
    if (!isActive()) return { updated: false, conflict: false, mechanism: 'none' }
    this.lastArgs = { models, bridge }

    const service = runtimeService(this.ctx)
    if (service === undefined) {
      this.scheduleRetry()
      if (this.registration !== undefined) {
        this.release()
        this.service = undefined
        return {
          updated: true,
          conflict: false,
          mechanism: 'none',
          message: 'DSH piAiProviders 服务已不可用，已释放码道路由',
        }
      }
      return {
        updated: false,
        conflict: false,
        mechanism: 'none',
        message: 'DSH piAiProviders 服务不可用',
      }
    }

    if (this.service !== service) {
      // llm-pi-ai 行可能被热重载；旧句柄属于旧 registry，不能继续 replace。
      this.release()
      this.service = service
    }

    if (models.length === 0) {
      if (this.registration === undefined) {
        // 目录瞬时为空（账号抖动/限流）不代表路由该消失：保留注册，
        // 恢复后由重试同步更新；直接释放会让选择器里的 provider 闪没。
        this.scheduleRetry()
        return { updated: false, conflict: false, mechanism: 'none', message: '当前没有可用模型' }
      }
      this.scheduleRetry()
      return { updated: false, conflict: false, mechanism: 'runtime', message: '模型目录暂为空，保留现有注册' }
    }

    if (this.registration === undefined) {
      const conflict = inspectConfiguredProviderRoute(this.ctx, this.route)
      if (conflict.conflict) {
        this.scheduleRetry()
        return {
          updated: false,
          conflict: true,
          mechanism: 'none',
          message: conflict.message,
        }
      }
    }

    const desired = buildMadaoProviderRowProfile(models, bridge)
    if (this.registration !== undefined) {
      if (isDeepStrictEqual(this.profile, desired)) {
        return { updated: false, conflict: false, mechanism: 'runtime' }
      }
      this.registration.replace(desired)
      this.profile = desired
      return { updated: true, conflict: false, mechanism: 'runtime' }
    }

    this.registration = service.register(this.route, desired)
    this.profile = desired
    this.retryCount = 0
    return { updated: true, conflict: false, mechanism: 'runtime' }
  }

  /** 释放运行时路由；重复调用安全，服务已销毁时忽略旧句柄抛错。 */
  dispose(): void {
    if (this.retryTimer !== null) {
      clearTimeout(this.retryTimer)
      this.retryTimer = null
    }
    this.release()
    this.service = undefined
  }

  /**
   * 注册失败（服务缺失/目录为空/配置冲突）时按退避重试，路由自愈不再依赖
   * 用户再次点击面板。30s 起步、封顶 5min；成功一次即清零。
   */
  private scheduleRetry(): void {
    if (this.retryTimer !== null || this.lastArgs === undefined) return
    const delay = Math.min(300_000, 30_000 * 2 ** Math.min(this.retryCount, 4))
    this.retryCount += 1
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null
      const args = this.lastArgs
      if (args === undefined || args.models.length === 0) return // 目录仍为空：等下一次外部触发，避免空转
      try {
        this.sync(args.models, args.bridge)
      } catch {
        // 同步本身不抛错；保留兜底。
      }
    }, delay)
    if (typeof this.retryTimer.unref === 'function') this.retryTimer.unref()
  }

  private release(): void {
    const registration = this.registration
    this.registration = undefined
    this.profile = undefined
    if (registration === undefined) return
    try {
      registration()
    } catch {
      // 旧 registry 已经回收时，句柄的 disposer 可能重复执行。
    }
  }
}
