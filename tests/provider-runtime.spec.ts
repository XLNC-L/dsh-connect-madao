import assert from 'node:assert/strict'
import test from 'node:test'

import {
  PROVIDER_ROUTE,
  type AccountModelLike,
  type BridgeTarget,
  type ProviderConfigEditor,
} from '../src/provider-profile.ts'
import { MadaoRuntimeProvider } from '../src/provider-runtime.ts'

function models(): AccountModelLike[] {
  return [{
    fullId: 'madao-plugin.acc_a.glm-5.3',
    displayName: 'GLM-5.3-madao1',
    context: 1000,
    maxOutput: 100,
    supportsImages: false,
    strengths: ['high'],
    ratio: '0.79x',
  }]
}

const bridge: BridgeTarget = { host: '127.0.0.1', port: 8765, apiKey: 'bridge-local' }

function fixture(options: { editorRows?: any[]; editorThrows?: boolean } = {}) {
  const stats = { register: 0, replace: 0, released: 0, configReads: 0, configWrites: 0 }
  let service: any = {
    register(provider: string, profile: Record<string, unknown>) {
      stats.register++
      let live = true
      const current = { provider, profile: structuredClone(profile) }
      const handle = (() => {
        if (!live) return
        live = false
        stats.released++
        routes.delete(handle)
      }) as any
      handle.replace = (next: Record<string, unknown>) => {
        if (!live) throw new Error('registration disposed')
        stats.replace++
        current.profile = structuredClone(next)
      }
      routes.set(handle, current)
      return handle
    },
  }
  const routes = new Map<any, { provider: string; profile: any }>()
  const editor: ProviderConfigEditor = {
    configuration() {
      stats.configReads++
      if (options.editorThrows) throw new Error('config unavailable')
      return (options.editorRows ?? []).map(row => structuredClone(row))
    },
    async edit() {
      stats.configWrites++
      throw new Error('ConfigEditor must not be called from runtime registration')
    },
  }
  const ctx: any = {
    get(name: string) {
      if (name === 'piAiProviders') return service
      if (name === 'configEditor') return editor
      return undefined
    },
  }
  return {
    ctx,
    stats,
    routes,
    getService: () => service,
    setService(next: any) { service = next },
    live() { return [...routes.values()] },
  }
}

test('运行时注册 provider，不调用 ConfigEditor 写入', () => {
  const f = fixture({ editorRows: [{ entry: { options: { id: 'llm-pi-ai', config: {} } }, inherited: {} }] })
  const provider = new MadaoRuntimeProvider(f.ctx)

  const first = provider.sync(models(), bridge)
  assert.deepEqual(first, { updated: true, conflict: false, mechanism: 'runtime' })
  assert.equal(f.stats.register, 1)
  assert.equal(f.stats.configWrites, 0)
  assert.equal(f.live()[0].provider, PROVIDER_ROUTE)
  assert.equal(f.live()[0].profile.baseURL, 'http://127.0.0.1:8765/v1')
  assert.equal(f.live()[0].profile.models[0].id, 'madao-plugin.acc_a.glm-5.3')
  assert.deepEqual(f.live()[0].profile.compat, { promptCacheKeyMode: 'enabled' })
  assert.deepEqual(f.live()[0].profile.headers, { Authorization: 'Bearer bridge-local' })
})

test('模型与桥接变化使用 replace，不重复注册', () => {
  const f = fixture()
  const provider = new MadaoRuntimeProvider(f.ctx)
  provider.sync(models(), bridge)

  const unchanged = provider.sync(models(), { ...bridge })
  assert.deepEqual(unchanged, { updated: false, conflict: false, mechanism: 'runtime' })
  assert.equal(f.stats.register, 1)
  assert.equal(f.stats.replace, 0)

  const [changedModel] = models()
  provider.sync([{ ...changedModel, displayName: 'GLM-5.3-renamed' }], bridge)
  provider.sync(models(), { host: '0.0.0.0', port: 9876, apiKey: 'new-token' })
  assert.equal(f.stats.register, 1)
  assert.equal(f.stats.replace, 2)
  assert.equal(f.live()[0].profile.models[0].name, 'GLM-5.3-madao1')
  assert.equal(f.live()[0].profile.baseURL, 'http://127.0.0.1:9876/v1')
  assert.equal(f.live()[0].profile.headers.Authorization, 'Bearer new-token')
})

test('模型目录瞬时为空时保留注册，恢复后更新', () => {
  const f = fixture()
  const provider = new MadaoRuntimeProvider(f.ctx)
  provider.sync(models(), bridge)

  // 目录抖动（账号限流/刷新风暴）不应释放路由：宁可短暂展示旧模型，
  // 也不要让选择器里的 provider 闪没。
  const kept = provider.sync([], bridge)
  assert.equal(kept.updated, false)
  assert.equal(kept.mechanism, 'runtime')
  assert.equal(f.stats.released, 0)
  assert.equal(f.live().length, 1)

  // 目录恢复：同一实例继续 replace，不重新注册
  const [changedModel] = models()
  provider.sync([{ ...changedModel, displayName: 'GLM-5.3-renamed' }], bridge)
  assert.equal(f.stats.register, 1)
  assert.equal(f.stats.replace, 1)
  assert.equal(f.live()[0].profile.models[0].name, 'GLM-5.3-renamed')
})

test('piAiProviders 服务未就绪时等待，不报错也不写配置', () => {
  const f = fixture()
  const original = f.getService()
  f.setService(undefined)
  const provider = new MadaoRuntimeProvider(f.ctx)
  const result = provider.sync(models(), bridge)
  assert.equal(result.updated, false)
  assert.equal(result.conflict, false)
  assert.equal(result.mechanism, 'none')
  assert.match(result.message ?? '', /piAiProviders/)
  assert.equal(f.stats.configWrites, 0)

  f.setService(original)
  assert.equal(provider.sync(models(), bridge).updated, true)
})

test('已有其它插件声明同名路由时跳过，不覆盖用户配置', () => {
  const cases = [
    // 携带 pi-ai profile 字段 = 真正的路由声明
    [{ entry: { options: { id: 'other-row', config: { provider: PROVIDER_ROUTE, baseURL: 'https://user.invalid/v1' } } }, inherited: {} }],
    [{
      entry: { options: { id: 'llm-pi-ai', config: { providers: { [PROVIDER_ROUTE]: { baseURL: 'https://user.invalid/v1' } } } } },
      inherited: {},
    }],
    [{
      entry: { options: { id: 'llm-pi-ai', config: { providers: { __jsExpr: 'process.env.PROVIDERS' } } } },
      inherited: {},
    }],
  ]
  for (const editorRows of cases) {
    const f = fixture({ editorRows })
    const provider = new MadaoRuntimeProvider(f.ctx)
    const result = provider.sync(models(), bridge)
    assert.equal(result.updated, false)
    assert.equal(result.conflict, true)
    assert.equal(result.mechanism, 'none')
    assert.equal(f.stats.register, 0)
    assert.equal(f.stats.configWrites, 0)
  }
})

test('纯选择形状的配置条目（agent-default-model）不算路由声明', () => {
  // agent-default-model 每次模型选择都会把 {provider, model, reasoningEffort}
  // 写进 profile；把它误判为声明会让插件永久拒绝注册。
  const editorRows = [
    { entry: { options: { id: 'agent-default-model', config: { provider: PROVIDER_ROUTE, model: 'madao-plugin.acc_a.glm-5.3', reasoningEffort: 'high' } } }, inherited: {} },
    { entry: { options: { id: 'llm-pi-ai', config: {} } }, inherited: {} },
  ]
  const f = fixture({ editorRows })
  const provider = new MadaoRuntimeProvider(f.ctx)
  const result = provider.sync(models(), bridge)
  assert.deepEqual(result, { updated: true, conflict: false, mechanism: 'runtime' })
  assert.equal(f.stats.register, 1)
  assert.equal(f.stats.configWrites, 0)
})

test('内置端点配置（web-search-deepseek 形状）不算路由声明', () => {
  // 内置插件的配置自带 baseURL/apiKeyEnv 等与 pi-ai profile 同名的通用字段，
  // 但它们不指向本路由；把它们当成声明会把码道路由永久挡掉（实测踩过）。
  const editorRows = [
    {
      entry: {
        options: {
          id: 'web-search-deepseek',
          config: {
            apiKeyEnv: 'DEEPSEEK_API_KEY',
            baseURL: 'https://api.deepseek.com/anthropic',
            model: 'deepseek-v4-flash',
            apiVersion: '2023-06-01',
            maxTokens: 4096,
          },
        },
      },
      inherited: {},
    },
    { entry: { options: { id: 'llm-pi-ai', config: {} } }, inherited: {} },
  ]
  const f = fixture({ editorRows })
  const provider = new MadaoRuntimeProvider(f.ctx)
  const result = provider.sync(models(), bridge)
  assert.deepEqual(result, { updated: true, conflict: false, mechanism: 'runtime' })
  assert.equal(f.stats.register, 1)
})

test('配置冲突解除后同步自愈', () => {
  // 冲突期间注册失败；声明移除后，下一次同步（重试或外部触发）即可注册。
  const blocked = fixture({
    editorRows: [{ entry: { options: { id: 'llm-pi-ai', config: { providers: { [PROVIDER_ROUTE]: { baseURL: 'https://user.invalid/v1' } } } } }, inherited: {} }],
  })
  const provider = new MadaoRuntimeProvider(blocked.ctx)
  assert.equal(provider.sync(models(), bridge).conflict, true)
  assert.equal(blocked.stats.register, 0)

  const recovered = fixture()
  const provider2 = new MadaoRuntimeProvider(recovered.ctx)
  assert.equal(provider2.sync(models(), bridge).updated, true)
  assert.equal(recovered.stats.register, 1)
})

test('配置检查抛错时保守跳过', () => {
  const f = fixture({ editorThrows: true })
  const provider = new MadaoRuntimeProvider(f.ctx)
  const result = provider.sync(models(), bridge)
  assert.equal(result.updated, false)
  assert.equal(result.conflict, true)
  assert.match(result.message ?? '', /无法检查现有配置/)
})

test('piAiProviders 服务更换后释放旧句柄并重新注册', () => {
  const f = fixture()
  const provider = new MadaoRuntimeProvider(f.ctx)
  provider.sync(models(), bridge)

  const original = f.getService()
  let nextRegistrations = 0
  f.setService({
    register(providerName: string, profile: Record<string, unknown>) {
      nextRegistrations++
      let live = true
      const handle = (() => { live = false }) as any
      handle.replace = () => {
        if (!live) throw new Error('registration disposed')
      }
      f.routes.set(handle, { provider: providerName, profile: structuredClone(profile) })
      return handle
    },
  })
  assert.equal(provider.sync(models(), bridge).updated, true)
  assert.equal(nextRegistrations, 1)
  assert.equal(f.stats.released, 1)
  assert.notEqual(f.getService(), original)
})

test('插件卸载时释放运行时路由，重复释放安全', () => {
  const f = fixture()
  const provider = new MadaoRuntimeProvider(f.ctx)
  provider.sync(models(), bridge)
  provider.dispose()
  provider.dispose()
  assert.equal(f.stats.released, 1)
  assert.equal(f.live().length, 0)
})
