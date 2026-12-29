/**
 * Issue #7：胶囊的模型可见性。
 *
 * 三个断言面：
 *   1. 纯判定 selectionIsMadao —— 码道路由 / 别家路由 / 读不到；
 *   2. providerOfSelection —— 从 modelSelection 投影快照里取 provider；
 *   3. 接线 —— ComposerChip 的渲染守卫读 onMadao，index.ts 装了订阅器。
 */

import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import {
  MADAO_PROVIDER_ROUTE,
  providerOfSelection,
  selectionIsMadao,
} from '../src/client/selectionWatch.ts'

test('selectionIsMadao：码道路由为 true', () => {
  assert.equal(selectionIsMadao(MADAO_PROVIDER_ROUTE), true)
  // 多账号形态的 id 是 `madao-plugin.<accountId>.<modelId>` 的前缀式取值，
  // 只要 provider 段仍是 madao-plugin 就算码道。
  assert.equal(selectionIsMadao('madao-plugin'), true)
})

test('selectionIsMadao：其它 provider 为 false', () => {
  assert.equal(selectionIsMadao('workbuddy'), false)
  assert.equal(selectionIsMadao('workbuddy-global'), false)
  assert.equal(selectionIsMadao('trae'), false)
  assert.equal(selectionIsMadao('deepseek-official'), false)
  assert.equal(selectionIsMadao('madao'), false, '旧路由名不应被当成码道')
})

test('selectionIsMadao：读不到选择时为 undefined（保持旧行为）', () => {
  assert.equal(selectionIsMadao(undefined), undefined)
  assert.equal(selectionIsMadao(''), undefined)
})

test('providerOfSelection：从投影快照取 provider', () => {
  assert.equal(providerOfSelection({ next: { provider: 'madao-plugin', model: 'glm-5.3' } }), 'madao-plugin')
  // 没有 next 时回退 lastUsed（与 effortMemory 的折叠规则一致）。
  assert.equal(providerOfSelection({ lastUsed: { provider: 'workbuddy' } }), 'workbuddy')
  assert.equal(providerOfSelection({ next: null }), undefined)
  assert.equal(providerOfSelection({}), undefined)
  assert.equal(providerOfSelection(undefined), undefined)
  assert.equal(providerOfSelection({ next: { provider: '' } }), undefined)
  assert.equal(providerOfSelection({ next: { provider: 42 } }), undefined)
})

test('接线：ComposerChip 的渲染守卫包含模型可见性', () => {
  const body = readFileSync(new URL('../src/client/ComposerChip.tsx', import.meta.url), 'utf8')
  assert.ok(body.includes('observeSelection'), '胶囊未订阅模型选择')
  assert.ok(body.includes('selectionIsMadao'), '胶囊未调用模型可见性判定')
  assert.ok(
    /if \(!visible \|\| onMadao === false\) return null/.test(body),
    '渲染守卫未按「设置开关 + 模型归属」共同决定',
  )
})

test('接线：index.ts 安装选择观察器', () => {
  const body = readFileSync(new URL('../src/client/index.ts', import.meta.url), 'utf8')
  assert.ok(body.includes('installSelectionWatcher'), '插件入口未安装选择观察器')
})

test('接线：观察器只注入 sessions，不碰注入受限的 remote.session', () => {
  const body = readFileSync(new URL('../src/client/selectionWatch.ts', import.meta.url), 'utf8')
  assert.ok(body.includes("view.inject(['sessions']"), '观察器应只注入 sessions')
  // 断言的是代码而非注释：把整行注释剥掉后再查。
  const code = body
    .split('\n')
    .filter((line) => !/^\s*(\/\/|\*|\/\*)/.test(line))
    .join('\n')
  assert.ok(!code.includes('remote.session'), '观察器不得访问注入受限的 remote.session')
})
