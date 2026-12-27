/**
 * 多账号路由。由 server.ts 在存在 AccountService 时调用。
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'

import type { AccountService } from './accounts-service.ts'
import type { BridgeConfig } from './accounts-store.ts'
import { logDir } from './protocol/log.ts'
import { BODY_LIMITS, BodyTooLarge, accountInfo, chatCompletion, json, readBody } from './server.ts'

export interface MultiApiHooks {
  /** accountId 给定时只刷新该账号目录（测试端点）；否则全量刷新。 */
  onAccountsChanged?: (accountId?: string) => Promise<void> | void
  onBridgeChange?: (next: BridgeConfig) => Promise<{ ok: boolean; actualHost?: string; actualPort?: number; message?: string }>
}

async function readJson(req: IncomingMessage, max: number): Promise<any> {
  const raw = await readBody(req, max)
  if (!raw.trim()) return {}
  return JSON.parse(raw)
}

function accountIdOf(url: URL, body?: any): string | undefined {
  const fromQuery = url.searchParams.get('account') ?? url.searchParams.get('id') ?? undefined
  const fromBody = body && typeof body.accountId === 'string' ? body.accountId : body && typeof body.id === 'string' ? body.id : undefined
  return fromQuery ?? fromBody
}

function pickAccount(service: AccountService, id?: string): string | undefined {
  if (id) return id
  const first = service.listAccounts().find((a) => a.enabled)
  return first?.id
}

function maskedKey(ak: string): string {
  return ak.length <= 8 ? '***' : `${ak.slice(0, 4)}…${ak.slice(-4)}`
}

function readLogTail(limit: number, account?: string): string[] {
  let text: string
  try {
    text = readFileSync(join(logDir(), 'chat.log'), 'utf8')
  } catch {
    return []
  }
  const lines = text.split(/\r?\n/).filter(Boolean)
  const filtered = account ? lines.filter((l) => l.includes(account)) : lines
  return filtered.slice(-Math.max(1, Math.min(1000, limit)))
}

export async function multiHealthz(service: AccountService, options: { minimal?: boolean } = {}): Promise<unknown> {
  const accounts = await service.statusList()
  const ready = accounts.some((a) => a.enabled && (a.status.state === 'ok' || a.status.state === 'temporary'))
  if (options.minimal) return { ok: ready, stage: ready ? 'ready' : 'starting' }
  return { ok: ready, stage: ready ? 'ready' : 'starting', accounts }
}

export async function handleMulti(
  req: IncomingMessage,
  res: ServerResponse,
  url: URL,
  service: AccountService,
  hooks: MultiApiHooks = {},
): Promise<void> {
  const path = url.pathname
  const method = req.method ?? 'GET'

  if (method === 'GET' && path === '/settings') {
    const accounts = await service.statusList()
    return json(res, 200, {
      ok: true,
      settings: { composerChip: service.getState().composerChip, bridge: service.getBridge(), accounts: accounts.length },
      bridge: service.getBridge(),
      accounts,
    })
  }

  if (method === 'POST' && path === '/settings') {
    let payload: any
    try {
      payload = await readJson(req, BODY_LIMITS.settings)
    } catch (e) {
      return json(res, e instanceof BodyTooLarge ? 413 : 400, { error: { message: e instanceof BodyTooLarge ? (e as Error).message : '请求体不是合法 JSON' } })
    }
    const result: any = { ok: true }
    try {
      if (typeof payload.composerChip === 'boolean') await service.setComposerChip(payload.composerChip)
      if (payload.bridge && typeof payload.bridge === 'object') {
        const current = service.getBridge()
        const next: BridgeConfig = {
          host: typeof payload.bridge.host === 'string' && payload.bridge.host.trim() ? payload.bridge.host.trim() : current.host,
          port: Number.isInteger(Number(payload.bridge.port)) ? Number(payload.bridge.port) : current.port,
          apiKey: typeof payload.bridge.apiKey === 'string' && payload.bridge.apiKey.trim() ? payload.bridge.apiKey : current.apiKey,
        }
        if (next.port < 1 || next.port > 65535) return json(res, 400, { error: { message: '端口必须是 1–65535 的整数' } })
        if (hooks.onBridgeChange) {
          const r = await hooks.onBridgeChange(next)
          result.bridge = { ok: r.ok, actualHost: r.actualHost, actualPort: r.actualPort, message: r.message }
          if (!r.ok) return json(res, 409, { ok: false, error: { message: r.message ?? '桥接重绑定失败' }, ...result })
        } else {
          await service.updateBridge(next)
        }
      }
      result.settings = { composerChip: service.getState().composerChip, bridge: service.getBridge() }
      return json(res, 200, result)
    } catch (e) {
      return json(res, 500, { ok: false, error: { message: String((e as Error)?.message ?? e) } })
    }
  }

  if (method === 'GET' && path === '/accounts') {
    return json(res, 200, { ok: true, accounts: service.listAccounts() })
  }

  if (method === 'GET' && path === '/accounts/status') {
    return json(res, 200, { ok: true, accounts: await service.statusList() })
  }

  if (method === 'GET' && path === '/accounts/overview') {
    const parts = {
      credit: url.searchParams.get('credit') !== '0',
      roles: url.searchParams.get('roles') !== '0',
      checkin: url.searchParams.get('checkin') === '1',
    }
    const refresh = url.searchParams.get('refresh') === '1'
    try {
      return json(res, 200, { ok: true, accounts: await service.overview({ parts, refresh }) })
    } catch (e) {
      return json(res, 500, { ok: false, error: { message: `读取账号详情失败：${String((e as Error)?.message ?? e)}` } })
    }
  }

  if (method === 'POST' && path === '/accounts') {
    let payload: any
    try { payload = await readJson(req, BODY_LIMITS.settings) } catch { return json(res, 400, { error: { message: '请求体不是合法 JSON' } }) }
    try {
      const account = await service.createAccount({ remark: payload.remark, ak: payload.ak, sk: payload.sk, enabled: payload.enabled, checkin: payload.checkin })
      await hooks.onAccountsChanged?.()
      return json(res, 200, { ok: true, account })
    } catch (e) {
      return json(res, 400, { ok: false, error: { message: String((e as Error)?.message ?? e) } })
    }
  }

  if (method === 'POST' && path === '/accounts/update') {
    let payload: any
    try { payload = await readJson(req, BODY_LIMITS.settings) } catch { return json(res, 400, { error: { message: '请求体不是合法 JSON' } }) }
    try {
      const account = await service.updateAccount(payload.id, {
        ...(payload.remark !== undefined ? { remark: payload.remark } : {}),
        ...(payload.enabled !== undefined ? { enabled: payload.enabled === true } : {}),
        ...(payload.checkin !== undefined ? { checkin: payload.checkin } : {}),
        ...(payload.modelPrefs !== undefined ? { modelPrefs: payload.modelPrefs } : {}),
        ...(typeof payload.ak === 'string' && payload.ak.trim() ? { ak: payload.ak } : {}),
        ...(typeof payload.sk === 'string' && payload.sk.trim() ? { sk: payload.sk } : {}),
      })
      await hooks.onAccountsChanged?.()
      return json(res, 200, { ok: true, account })
    } catch (e) {
      return json(res, 400, { ok: false, error: { message: String((e as Error)?.message ?? e) } })
    }
  }

  if (method === 'POST' && path === '/accounts/delete') {
    let payload: any
    try { payload = await readJson(req, BODY_LIMITS.settings) } catch { return json(res, 400, { error: { message: '请求体不是合法 JSON' } }) }
    try {
      await service.deleteAccount(payload.id)
      await hooks.onAccountsChanged?.()
      return json(res, 200, { ok: true })
    } catch (e) {
      return json(res, 400, { ok: false, error: { message: String((e as Error)?.message ?? e) } })
    }
  }

  if (method === 'POST' && path === '/accounts/test') {
    let payload: any
    try { payload = await readJson(req, BODY_LIMITS.settings) } catch { return json(res, 400, { error: { message: '请求体不是合法 JSON' } }) }
    try {
      const r = await service.testAccount(payload.id ?? accountIdOf(url, payload))
      // 只刷新被测账号目录：全量刷新在测试连点/IAM 限流期间会把目录打空。
      await hooks.onAccountsChanged?.(payload.id ?? accountIdOf(url, payload))
      return json(res, 200, r)
    } catch (e) {
      return json(res, 400, { ok: false, error: { message: String((e as Error)?.message ?? e) } })
    }
  }

  if (method === 'POST' && path === '/accounts/checkin') {
    let payload: any = {}
    try { payload = await readJson(req, BODY_LIMITS.settings) } catch { return json(res, 400, { error: { message: '请求体不是合法 JSON' } }) }
    const id = accountIdOf(url, payload)
    try {
      if (!id) return json(res, 400, { ok: false, error: { message: '缺少账号 id' } })
      const r = await service.checkin(id)
      if (!r) return json(res, 503, { ok: false, error: { message: '凭证未加载' } })
      return json(res, 200, r)
    } catch (e) {
      return json(res, 502, { ok: false, error: { message: String((e as Error)?.message ?? e) } })
    }
  }

  if (method === 'GET' && path === '/accounts/models') {
    const id = url.searchParams.get('id') ?? url.searchParams.get('account')
    if (!id) return json(res, 400, { ok: false, error: { message: '缺少账号 id' } })
    const models = service.allAccountModels().filter((m) => m.accountId === id).map((m) => ({
      id: m.id, name: m.name, disabled: m.disabled, context: m.context, maxOutput: m.maxOutput, ratio: m.ratio,
      supportsImages: m.supportsImages, strengths: m.strengths, description: m.description,
      fullId: m.fullId, displayName: m.displayName,
    }))
    return json(res, 200, { ok: true, models })
  }

  if (method === 'POST' && path === '/models/toggle') {
    let payload: any
    try { payload = await readJson(req, BODY_LIMITS.settings) } catch { return json(res, 400, { error: { message: '请求体不是合法 JSON' } }) }
    try {
      await service.setModelPreference(payload.accountId, String(payload.upstreamId ?? payload.modelId ?? ''), payload.enabled === true)
      await hooks.onAccountsChanged?.()
      return json(res, 200, { ok: true })
    } catch (e) {
      return json(res, 400, { ok: false, error: { message: String((e as Error)?.message ?? e) } })
    }
  }

  if (method === 'POST' && path === '/models/refresh') {
    try {
      // 生产路径由宿主 hook 做「刷新目录 + 重写 provider」；没有 hook 时至少刷新目录。
      if (hooks.onAccountsChanged) await hooks.onAccountsChanged()
      else await service.refreshAllCatalogs()
      const models = service.enabledModels().map((m) => ({
        id: m.id, name: m.name, accountId: m.accountId, remark: m.remark,
        fullId: m.fullId, displayName: m.displayName,
      }))
      return json(res, 200, { ok: true, models, message: '已从上游刷新模型目录' })
    } catch (e) {
      return json(res, 502, { ok: false, error: { message: `刷新模型失败：${String((e as Error)?.message ?? e)}` } })
    }
  }

  if (method === 'GET' && path === '/logs') {
    const id = url.searchParams.get('account') ?? undefined
    const limit = Number(url.searchParams.get('limit') ?? 200)
    const accounts = service.listAccounts()
    const target = id ? accounts.find((a) => a.id === id) : undefined
    const needles = target ? [target.id, target.remark] : id ? [id] : []
    let lines = readLogTail(Number.isFinite(limit) ? limit : 200, undefined)
    if (needles.length) lines = lines.filter((l) => needles.some((n) => l.includes(n)))
    return json(res, 200, { ok: true, lines })
  }

  if (method === 'GET' && path === '/v1/models') {
    return json(res, 200, {
      object: 'list',
      data: service.enabledModels().map((m) => ({
        id: m.fullId,
        object: 'model',
        owned_by: 'huawei-codearts',
        name: m.displayName,
        context_window: m.context,
        max_output_tokens: m.maxOutput,
        supports_images: m.supportsImages,
        default_strength: m.defaultStrength,
        context: m.context,
        maxOutput: m.maxOutput,
        supportsImages: m.supportsImages,
        defaultStrength: m.defaultStrength,
        ratio: m.ratio,
        strengths: m.strengths,
        description: m.description,
        accountId: m.accountId,
        remark: m.remark,
      })),
    })
  }

  if (method === 'POST' && path === '/v1/chat/completions') {
    let body: any
    try {
      body = JSON.parse(await readBody(req, BODY_LIMITS.chat))
    } catch (e) {
      return json(res, e instanceof BodyTooLarge ? 413 : 400, { error: { message: e instanceof BodyTooLarge ? (e as Error).message : '请求体不是合法 JSON', type: 'invalid_request_error' } })
    }
    const model = service.resolveModel(String(body?.model ?? ''))
    if (!model) {
      return json(res, 400, { error: { message: `未知模型：${String(body?.model ?? '')}`, type: 'invalid_request_error' } })
    }
    if (model.disabled) {
      return json(res, 400, { error: { message: `模型已在插件设置中禁用：${model.displayName}`, type: 'model_disabled' } })
    }
    const client = await service.borrowClient(model.accountId)
    if (!client) {
      return json(res, 503, { error: { message: `账号 ${model.remark} 凭证不可用`, type: 'credentials_error' } })
    }
    body.model = model.upstreamId
    const promptKey = typeof body.prompt_cache_key === 'string' ? body.prompt_cache_key.trim() : ''
    const requestSessionId = promptKey
      ? `madao-${createHash('sha256').update(`${model.accountId}:${promptKey}`).digest('hex').slice(0, 16)}`
      : undefined
    return chatCompletion(res, req, client, body, [model], requestSessionId)
  }

  if (method === 'GET' && (path === '/diag/account' || path === '/diag/credit')) {
    const id = pickAccount(service, url.searchParams.get('account') ?? undefined)
    if (!id) return json(res, 200, { ok: false, stage: 'no_account', error: '尚未配置账号' })
    const legacy = await service.legacyContext(id) as any
    const meta = service.getAccount(id)
    const info = await accountInfo(legacy, { force: path === '/diag/credit' })
    return json(res, 200, { ...(info as any), accountId: id, remark: meta?.remark, status: meta?.lastStatus })
  }

  if ((method === 'GET' || method === 'POST') && path === '/diag/test') {
    const body = method === 'POST' ? await readJson(req, BODY_LIMITS.settings).catch(() => ({})) : {}
    const id = accountIdOf(url, body) ?? pickAccount(service)
    if (!id) return json(res, 200, { ok: false, steps: [{ name: '账号', ok: false, detail: '尚未配置账号' }] })
    const r = await service.testAccount(id)
    await hooks.onAccountsChanged?.(id)
    return json(res, 200, {
      ok: r.ok,
      steps: r.steps?.length ? r.steps : [{ name: '测试连接', ok: r.ok, detail: r.message ?? '' }],
      message: r.message,
      models: r.models,
    })
  }

  if ((method === 'GET' || method === 'POST') && path === '/diag/checkin') {
    const body = method === 'POST' ? await readJson(req, BODY_LIMITS.settings).catch(() => ({})) : {}
    const id = accountIdOf(url, body) ?? pickAccount(service)
    if (!id) return json(res, 400, { ok: false, error: { message: '尚未配置账号' } })
    try {
      if (method === 'GET') return json(res, 200, await service.queryCheckin(id))
      const r = await service.checkin(id)
      return r ? json(res, 200, r) : json(res, 503, { error: { message: '凭证未加载' } })
    } catch (e) {
      return json(res, 502, { error: { message: `签到接口调用失败：${String((e as Error)?.message ?? e)}` } })
    }
  }

  if (method === 'POST' && path === '/diag/checkin/all') {
    const body = await readJson(req, BODY_LIMITS.settings).catch(() => ({}))
    const id = accountIdOf(url, body) ?? pickAccount(service)
    if (!id) return json(res, 400, { ok: false, error: { message: '尚未配置账号' } })
    try {
      return json(res, 200, await service.claimAllCheckins(id))
    } catch (e) {
      return json(res, 502, { error: { message: `批量签到失败：${String((e as Error)?.message ?? e)}` } })
    }
  }

  return json(res, 404, { error: { message: `未知路径 ${path}`, type: 'not_found' } })
}

export { maskedKey }
