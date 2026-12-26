import assert from 'node:assert/strict'
import test from 'node:test'

import {
  PROVIDER_ROW_ID,
  PROVIDER_ROW_NAME,
  PROVIDER_ROUTE,
  bridgeBaseUrl,
  buildMadaoProviderRowProfile,
  syncMadaoProviderRow,
} from '../src/provider-profile.ts'

type Row = { entry: { options: { id: string; name?: string; config: Record<string, any> } }; inherited: Record<string, any>; inserted?: boolean }

function models() {
  return [
    { fullId: 'madao-plugin.acc_a.glm-5.3', displayName: 'GLM-5.3-madao1', context: 1000, maxOutput: 100, supportsImages: false, strengths: [], ratio: '0.79x' },
  ]
}

function fixture(rows: Row[] = [], withRowApi = true) {
  const editor: any = {
    configuration: () => rows.map((r) => ({ ...r })),
    async edit(entry: any, change: any) {
      const row = rows.find((r) => r.entry === entry) ?? rows.find((r) => r.entry.options.id === entry.options.id)
      if (!row) throw new Error('entry not found')
      row.entry.options.config = change(structuredClone(row.entry.options.config), structuredClone(row.inherited))
    },
  }
  if (withRowApi) {
    editor.insert = async (row: any) => {
      if (rows.some((r) => r.entry.options.id === row.id)) throw new Error('already exists')
      rows.push({ entry: { options: { id: row.id, name: row.name, config: structuredClone(row.config) } }, inherited: {}, inserted: true })
    }
    editor.editRow = async (entry: any, change: any) => {
      const row = rows.find((r) => r.entry.options.id === entry.options.id)
      if (!row) throw new Error('entry not found')
      row.entry.options.config = change(structuredClone(row.entry.options.config), structuredClone(row.inherited))
    }
    editor.remove = async (entry: any) => {
      const i = rows.findIndex((r) => r.entry.options.id === entry.options.id)
      if (i < 0) throw new Error('entry not found')
      rows.splice(i, 1)
    }
  }
  return { editor, rows, ctx: { get: () => editor } }
}

const bridge = { host: '127.0.0.1', port: 8765, apiKey: 'bridge-local' }

test('provider 行 profile：route/provider 字段、显示名、稳定 id', () => {
  const p = buildMadaoProviderRowProfile(models(), bridge)
  assert.equal(p.models[0].id, 'madao-plugin.acc_a.glm-5.3')
  assert.equal(p.models[0].name, 'GLM-5.3-madao1')
  assert.equal(p.baseURL, 'http://127.0.0.1:8765/v1')
  assert.deepEqual((p as any).compat, { promptCacheKeyMode: 'enabled' })
  assert.equal(bridgeBaseUrl('0.0.0.0', 9876), 'http://127.0.0.1:9876/v1')
  assert.equal(bridgeBaseUrl('192.168.1.5', 9876), 'http://192.168.1.5:9876/v1')
})

test('0.3+/0.4：插入、更新、空目录删除 provider 行', async () => {
  const f = fixture()
  const r1 = await syncMadaoProviderRow(f.ctx, models(), bridge)
  assert.equal(r1.mechanism, 'row')
  assert.equal(r1.updated, true)
  assert.equal(f.rows.length, 1)
  const row = f.rows[0]
  assert.equal(row.entry.options.id, PROVIDER_ROW_ID)
  assert.equal(row.entry.options.name, PROVIDER_ROW_NAME)
  assert.equal(row.entry.options.config.provider, PROVIDER_ROUTE)
  assert.deepEqual(row.entry.options.config.compat, { promptCacheKeyMode: 'enabled' })
  assert.equal(row.entry.options.config.models[0].name, 'GLM-5.3-madao1')
  assert.equal((await syncMadaoProviderRow(f.ctx, models(), bridge)).updated, false)
  const r2 = await syncMadaoProviderRow(f.ctx, [{ ...models()[0], displayName: 'GLM-5.3-renamed' }], bridge)
  assert.equal(r2.updated, true)
  assert.equal(f.rows[0].entry.options.config.models[0].name, 'GLM-5.3-renamed')
  const r3 = await syncMadaoProviderRow(f.ctx, [], bridge)
  assert.equal(r3.updated, true)
  assert.equal(f.rows.length, 0)
})

test('0.2.2 无行 API：回退写 llm-pi-ai.providers[madao-plugin]', async () => {
  const f = fixture([{ entry: { options: { id: 'llm-pi-ai', config: { providers: {} } } }, inherited: {} }], false)
  const r = await syncMadaoProviderRow(f.ctx, models(), bridge)
  assert.equal(r.mechanism, 'providers')
  assert.equal(r.updated, true)
  assert.equal(f.rows[0].entry.options.config.providers['madao-plugin'].models[0].name, 'GLM-5.3-madao1')
  // 空目录只删本插件管理的 route
  await syncMadaoProviderRow(f.ctx, [], bridge)
  assert.equal(f.rows[0].entry.options.config.providers['madao-plugin'], undefined)
})

test('其它插件已声明同名路由时不覆盖', async () => {
  const f = fixture([
    { entry: { options: { id: 'other-row', name: PROVIDER_ROW_NAME, config: { provider: PROVIDER_ROUTE } } }, inherited: {} },
  ])
  const r = await syncMadaoProviderRow(f.ctx, models(), bridge)
  assert.equal(r.conflict, true)
  assert.equal(r.updated, false)
  assert.equal(f.rows.length, 1)
})

test('旧 providers.madao 路由保持不动，新路由写入 madao-plugin', async () => {
  const f = fixture([{ entry: { options: { id: 'llm-pi-ai', config: { providers: { madao: { baseURL: 'https://user.invalid/v1' } } } } }, inherited: {} }], false)
  const r = await syncMadaoProviderRow(f.ctx, models(), bridge)
  assert.equal(r.conflict, false)
  assert.equal(f.rows[0].entry.options.config.providers.madao.baseURL, 'https://user.invalid/v1')
  assert.ok(f.rows[0].entry.options.config.providers['madao-plugin'])
})
