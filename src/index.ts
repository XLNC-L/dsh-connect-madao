/**
 * Host plugin：多账号码道连接器。
 *
 * 启动本地 OpenAI 桥接；通过 DSH 的 pi-ai 运行时接口注册/更新
 * `madao-plugin` provider（不写 profile）；注册同源远程转发；
 * 每账号独立签到调度。
 */
import { startServer, type RunningServer } from './server.ts'
import { AccountService } from './accounts-service.ts'
import { CheckinScheduler } from './accounts-checkin.ts'
import { FALLBACK_MODELS } from './models.ts'
import { PROVIDER_ROUTE } from './provider-profile.ts'
import { MadaoRuntimeProvider } from './provider-runtime.ts'
import { registerRemoteBridge } from './remote-bridge.ts'
import { DEFAULT_CRED_PATH } from './credentials.ts'
import { appendFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { homedir } from 'node:os'

export const name = 'dsh-connect-madao'
export const inject: string[] = ['connection']

export const PROVIDER = PROVIDER_ROUTE

/** 启动诊断落盘，便于在没有 console 的宿主环境里定位问题。 */
function diag(line: string): void {
  const dir = join(homedir(), '.dsh-connect-madao')
  try {
    mkdirSync(dir, { recursive: true })
    appendFileSync(join(dir, 'host.log'), `${new Date().toISOString()} ${line}\n`, 'utf8')
  } catch {}
  try {
    console.log(`[dsh-connect-madao] ${line}`)
  } catch {}
}

export interface MadaoConfig {
  enabled?: boolean
  /** 旧单账号配置；迁移时作为 bridge.port 初值 */
  port?: number
  gateway?: string
  ak?: string
  sk?: string
  /** 是否在启动时从网关刷新目录；false 使用兜底目录（默认 true） */
  autoSyncModels?: boolean
}

interface ActualBridge { host: string; port: number; apiKey: string }

function errCode(e: unknown): string | undefined {
  return (e as { code?: string })?.code
}

function isAddrInUse(e: unknown): boolean {
  const code = errCode(e)
  return code === 'EADDRINUSE' || code === 'EACCES' || code === 'EADDRNOTAVAIL'
}

export function apply(ctx: any, config: MadaoConfig = {}): void {
  diag(`apply() called; enabled=${config.enabled} port=${config.port ?? 8765}`)
  if (config.enabled === false) {
    diag('disabled, returning')
    return
  }

  // 兼容旧配置：插件条目的 ak/sk 仍是“环境变量账号”的来源之一。
  if (config.ak && config.sk) {
    process.env.MADAO_AK = config.ak
    process.env.MADAO_SK = config.sk
  }

  const accounts = new AccountService({ gateway: config.gateway, legacyPort: config.port })
  let server: RunningServer | undefined
  let disposed = false
  let actual: ActualBridge = { host: '127.0.0.1', port: config.port ?? 8765, apiKey: 'bridge-local' }
  let scheduler: CheckinScheduler | undefined
  let graceTimer: ReturnType<typeof setTimeout> | undefined
  const runtimeProvider = new MadaoRuntimeProvider(ctx, PROVIDER_ROUTE)

  // 远程转发始终读取运行时实际 host/port/apiKey，不固定闭包端口。
  registerRemoteBridge(
    ctx,
    actual.port,
    () => !disposed && server?.server.listening === true,
    () => ({ ...actual }),
  )

  ctx.effect(
    () => async () => {
      disposed = true
      runtimeProvider.dispose()
      if (syncTimer !== null) clearTimeout(syncTimer)
      if (graceTimer) clearTimeout(graceTimer)
      try { scheduler?.dispose() } catch {}
      scheduler = undefined
      const running = server
      server = undefined
      await running?.close().catch(() => {})
      await accounts.dispose().catch(() => {})
      diag('disposed')
    },
    'dsh-connect-madao: local OpenAI bridge',
  )

  async function runProviderSync(): Promise<void> {
    if (disposed) return
    const models = accounts.enabledModels()
    try {
      const result = runtimeProvider.sync(models, { ...actual }, () => !disposed)
      if (disposed) return
      if (result.conflict) {
        diag(`provider runtime unchanged: ${result.message ?? '路由冲突'}`)
      } else if (result.updated) {
        diag(`provider runtime updated (${models.length} models${result.message ? `; ${result.message}` : ''})`)
      } else if (models.length > 0 && result.mechanism === 'none' && result.message) {
        diag(`provider runtime unavailable: ${result.message}`)
      }
    } catch (err) {
      diag(`provider runtime sync failed: ${String((err as Error)?.message ?? err)}`)
    }
  }

  /**
   * 同步去抖：测试/签到连点会各自触发一次「刷新目录 + 同步」，目录抖动
   * 风暴只保留最后一次（500ms 尾沿）。等待者都挂到同一次执行上。
   */
  let syncTimer: ReturnType<typeof setTimeout> | null = null
  let syncWaiters: Array<() => void> = []
  const providerSync = (): Promise<void> => {
    if (syncTimer !== null) {
      return new Promise<void>((resolve) => syncWaiters.push(resolve))
    }
    syncTimer = setTimeout(() => {
      syncTimer = null
      const waiters = syncWaiters
      syncWaiters = []
      void runProviderSync().finally(() => {
        for (const resolve of waiters) resolve()
      })
    }, 500)
    return new Promise<void>((resolve) => syncWaiters.push(resolve))
  }

  // pi-ai 服务可能晚于本插件挂载。只订阅服务就绪再同步，不在加载事务里写配置。
  if (typeof ctx.inject === 'function') {
    ctx.inject(['piAiProviders'], () => { void providerSync() })
  } else {
    diag('ctx.inject unavailable; runtime provider waits for startup sync')
  }

  const onAccountsChanged = async (accountId?: string): Promise<void> => {
    if (disposed) return
    if (config.autoSyncModels === false) accounts.useFallbackCatalogs()
    else if (accountId !== undefined) await accounts.refreshCatalog(accountId)
    else await accounts.refreshAllCatalogs()
    await providerSync()
  }

  /** 在指定 host/port 起一个新 bridge，供启动与运行中重绑定共用。 */
  async function startBridgeWithFallback(host: string, requestedPort: number, token: string, previousToken?: string): Promise<{
    server: RunningServer
    host: string
    port: number
    fallbackUsed: boolean
    message?: string
  }> {
    const attempts: Array<{ host: string; port: number }> = [{ host, port: requestedPort }]
    if (requestedPort > 0) {
      for (let p = requestedPort + 1; p <= Math.min(65535, requestedPort + 10); p++) attempts.push({ host, port: p })
    }
    attempts.push({ host: '127.0.0.1', port: 0 })
    let lastError: unknown
    for (let i = 0; i < attempts.length; i++) {
      const a = attempts[i]
      try {
        const started = await startServer({
          host: a.host,
          port: a.port,
          gateway: config.gateway,
          accounts,
          bridgeTokens: previousToken && previousToken !== token ? [token, previousToken] : [token],
          onAccountsChanged,
          onBridgeChange: handleBridgeChange,
        })
        return {
          server: started,
          host: a.host,
          port: started.port,
          fallbackUsed: i > 0,
          ...(i > 0 ? { message: `配置端口 ${requestedPort} 不可用，当前实际端口 ${started.port}；请修改端口` } : {}),
        }
      } catch (e) {
        lastError = e
        if (!isAddrInUse(e)) throw e
      }
    }
    throw lastError instanceof Error ? lastError : new Error('无法启动本地桥接')
  }

  /** 设置页保存桥接配置：先起新监听，再切 provider/远程目标，最后关旧监听。 */
  async function handleBridgeChange(next: { host: string; port: number; apiKey: string }): Promise<{
    ok: boolean
    actualHost?: string
    actualPort?: number
    message?: string
  }> {
    if (disposed) return { ok: false, message: '插件已卸载' }
    if (!next.host || !next.host.trim()) return { ok: false, message: '监听 IP 不能为空' }
    if (!Number.isInteger(next.port) || next.port < 1 || next.port > 65535) return { ok: false, message: '端口必须是 1–65535 的整数' }
    if (!next.apiKey || /[\r\n\x00-\x1f]/.test(next.apiKey)) return { ok: false, message: 'API Key 不能为空或包含控制字符' }
    const oldServer = server
    const oldActual = { ...actual }
    const sameEndpoint = oldServer !== undefined && next.host === oldActual.host && next.port === oldActual.port
    let started: Awaited<ReturnType<typeof startBridgeWithFallback>>
    if (sameEndpoint) {
      started = { server: oldServer, host: oldActual.host, port: oldActual.port, fallbackUsed: false }
    } else {
      try {
        started = await startBridgeWithFallback(next.host, next.port, next.apiKey, oldActual.apiKey)
      } catch (e) {
        return { ok: false, message: `新端口不可用：${String((e as Error)?.message ?? e)}` }
      }
    }
    // 先尝试让 provider 指向新地址；运行时替换是内存操作，不经过 HMR 写事务。
    actual = { host: next.host, port: started.port, apiKey: next.apiKey }
    try {
      await providerSync()
    } catch (e) {
      actual = oldActual
      if (started.server !== oldServer) await started.server.close().catch(() => {})
      return { ok: false, message: `provider 更新失败：${String((e as Error)?.message ?? e)}` }
    }
    server = started.server
    started.server.ctx.bridgeTokens = next.apiKey !== oldActual.apiKey
      ? [next.apiKey, oldActual.apiKey]
      : [next.apiKey]
    await accounts.updateBridge({ host: next.host, port: next.port, apiKey: next.apiKey })
    if (oldServer && oldServer !== started.server) {
      void oldServer.close().catch(() => {})
    }
    if (next.apiKey !== oldActual.apiKey) {
      if (graceTimer) clearTimeout(graceTimer)
      graceTimer = setTimeout(() => {
        if (server && !disposed) server.ctx.bridgeTokens = [next.apiKey]
      }, 60_000)
      if (typeof graceTimer.unref === 'function') graceTimer.unref()
    }
    diag(`bridge rebound to ${next.host}:${started.port}${started.fallbackUsed ? ` (fallback from ${next.port})` : ''}`)
    return {
      ok: true,
      actualHost: next.host,
      actualPort: started.port,
      ...(started.message ? { message: started.message } : {}),
    }
  }

  void (async () => {
    try {
      await accounts.init()
      const cfg = accounts.getBridge()
      actual = { ...cfg }
      if (disposed) return
      const started = await startBridgeWithFallback(cfg.host, cfg.port, cfg.apiKey)
      if (disposed) {
        await started.server.close()
        return
      }
      server = started.server
      actual = { host: cfg.host, port: started.port, apiKey: cfg.apiKey }
      server.ctx.bridgeTokens = [cfg.apiKey]
      // 远程 handler 的 isReady 读取 server；重新注册没必要。
      diag(`bridge ready at ${server.url}/v1 (accounts=${accounts.listAccounts().length})${started.fallbackUsed ? `; ${started.message}` : ''}`)

      if (config.autoSyncModels === false) accounts.useFallbackCatalogs()
      else await accounts.refreshAllCatalogs()
      if (disposed) return
      await providerSync()

      scheduler = new CheckinScheduler(accounts)
      scheduler.start()
      void scheduler.tick().catch(() => {})
      diag('multi-account check-in scheduler started')
    } catch (err) {
      diag(`bridge failed to start: ${String((err as Error)?.stack ?? err)}`)
    }
  })()
}

export const meta = {
  PROVIDER,
  DEFAULT_CRED_PATH,
  models: FALLBACK_MODELS,
}
