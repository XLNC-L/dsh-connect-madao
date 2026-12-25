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

  for (const row of rows) {
    const id = row.entry.options.id
    const current = asRecord(row.entry.options.config)
    if (id !== 'llm-pi-ai') {
      if (current.provider === route) {
        return { conflict: true, message: `路由 ${route} 已被配置条目 ${id} 声明` }
      }
      continue
    }
    try {
      const inherited = asRecord(row.inherited)
      const providers = { ...providerMap(inherited.providers), ...providerMap(current.providers) }
      if (Object.hasOwn(providers, route)) {
        return { conflict: true, message: `路由 ${route} 已在 llm-pi-ai 配置中声明` }
      }
    } catch (error) {
      return {
        conflict: true,
        message: `无法检查 llm-pi-ai 的 provider 配置：${String((error as Error)?.message ?? error)}`,
      }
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

    const service = runtimeService(this.ctx)
    if (service === undefined) {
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
        return { updated: false, conflict: false, mechanism: 'none', message: '当前没有可用模型' }
      }
      this.release()
      return { updated: true, conflict: false, mechanism: 'runtime' }
    }

    if (this.registration === undefined) {
      const conflict = inspectConfiguredProviderRoute(this.ctx, this.route)
      if (conflict.conflict) {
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
    return { updated: true, conflict: false, mechanism: 'runtime' }
  }

  /** 释放运行时路由；重复调用安全，服务已销毁时忽略旧句柄抛错。 */
  dispose(): void {
    this.release()
    this.service = undefined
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
