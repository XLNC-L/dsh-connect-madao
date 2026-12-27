/**
 * 推理等级记忆（src/client/effortMemory.ts）的回归测试。
 *
 * 钉死 0.12.2 首版的两个失效点：
 *   1. 观察器在未注入 remote.session 的上下文里创建会抛
 *      `cannot get property "remote.session" without inject`，必须通过
 *      ctx.inject(['sessions', 'remote', 'remote.session'], ...) 子作用域创建；
 *   2. picker 切回模型时提交的是「省略 reasoningEffort」而不是 'off'，
 *      回填不能只认 'off'。
 */

import assert from 'node:assert/strict'
import test from 'node:test'

import {
  createEffortObserver,
  installEffortObserver,
  loadEffortMap,
  observeEfforts,
  setEffortObserver,
} from '../src/client/effortMemory.ts'

const storageMap = new Map<string, string>()
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  writable: true,
  value: {
    getItem: (key: string) => storageMap.get(key) ?? null,
    setItem: (key: string, value: string) => { storageMap.set(key, value) },
    removeItem: (key: string) => { storageMap.delete(key) },
    clear: () => storageMap.clear(),
  },
})

function resetStorage(): void {
  storageMap.clear()
}

interface FakeFace {
  getSnapshot(): unknown
  subscribe(listener: () => void): () => void
  emit(snapshot: unknown): void
}

function createFace(initial: unknown): FakeFace {
  let snapshot = initial
  const listeners = new Set<() => void>()
  return {
    getSnapshot: () => snapshot,
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    emit(next: unknown) {
      snapshot = next
      for (const listener of [...listeners]) listener()
    },
  }
}

function selection(provider: string, model: string, reasoningEffort?: string) {
  const raw = { provider, model, ...reasoningEffort === undefined ? {} : { reasoningEffort } }
  return { lastUsed: raw, next: raw }
}

function fixture(options: { initial?: unknown; subagent?: boolean } = {}) {
  const face = createFace(options.initial ?? { lastUsed: null, next: null })
  const calls: Array<Record<string, unknown>> = []
  const binding = {
    session: {
      projections: {
        faceOf(key: string) {
          return key === 'modelSelection' ? face : undefined
        },
      },
    },
  }
  const sessions = {
    binding(sessionId: string) {
      return sessionId === 's1' ? binding : undefined
    },
    subagentAddress() {
      return options.subagent === true ? { mode: 'direct' } : undefined
    },
  }
  const remote = {
    session: {
      async selectModel(request: Record<string, unknown>) {
        calls.push(request)
        return { ok: true, value: undefined }
      },
    },
  }
  return { face, calls, ctx: { sessions, remote } }
}

test('同模型显式选等级会记入 localStorage，切走再切回时回填', () => {
  resetStorage()
  const f = fixture()
  const stop = createEffortObserver(f.ctx).observe('s1')

  f.face.emit(selection('madao-plugin', 'madao-plugin.acc_a.glm-5.3'))
  f.face.emit(selection('madao-plugin', 'madao-plugin.acc_a.glm-5.3', 'high'))
  assert.deepEqual(loadEffortMap(), { 'madao-plugin.acc_a.glm-5.3': 'high' })

  f.face.emit(selection('other', 'deepseek-v4'))
  f.face.emit(selection('madao-plugin', 'madao-plugin.acc_a.glm-5.3'))
  assert.equal(f.calls.length, 1)
  assert.deepEqual(f.calls[0], {
    sessionId: 's1',
    provider: 'madao-plugin',
    model: 'madao-plugin.acc_a.glm-5.3',
    reasoningEffort: 'high',
  })
  stop()
})

test('picker 显式提交未指定等级（默认档）时同样回填', () => {
  resetStorage()
  const f = fixture()
  const stop = createEffortObserver(f.ctx).observe('s1')

  f.face.emit(selection('madao-plugin', 'madao-plugin.acc_a.glm-5.3'))
  f.face.emit(selection('madao-plugin', 'madao-plugin.acc_a.glm-5.3', 'max'))
  f.face.emit(selection('other', 'deepseek-v4'))
  f.face.emit(selection('madao-plugin', 'madao-plugin.acc_a.glm-5.3'))
  assert.equal(f.calls.length, 1)
  assert.equal(f.calls[0].reasoningEffort, 'max')
  stop()
})

test('picker 提交 off 作为默认档时也回填（兼容旧目录元数据）', () => {
  resetStorage()
  const f = fixture()
  const stop = createEffortObserver(f.ctx).observe('s1')

  f.face.emit(selection('madao-plugin', 'madao-plugin.acc_a.glm-5.3'))
  f.face.emit(selection('madao-plugin', 'madao-plugin.acc_a.glm-5.3', 'low'))
  f.face.emit(selection('other', 'deepseek-v4'))
  f.face.emit(selection('madao-plugin', 'madao-plugin.acc_a.glm-5.3', 'off'))
  assert.equal(f.calls.length, 1)
  assert.equal(f.calls[0].reasoningEffort, 'low')
  stop()
})

test('两个码道模型各自记住自己的等级', () => {
  resetStorage()
  const f = fixture()
  const stop = createEffortObserver(f.ctx).observe('s1')
  const a = 'madao-plugin.acc_a.glm-5.3'
  const b = 'madao-plugin.acc_a.deepseek-v4.1'

  f.face.emit(selection('madao-plugin', a))
  f.face.emit(selection('madao-plugin', a, 'high'))
  f.face.emit(selection('madao-plugin', b))
  f.face.emit(selection('madao-plugin', b, 'low'))

  f.face.emit(selection('madao-plugin', a))
  assert.equal(f.calls.at(-1)?.model, a)
  assert.equal(f.calls.at(-1)?.reasoningEffort, 'high')
  f.face.emit(selection('madao-plugin', b))
  assert.equal(f.calls.at(-1)?.model, b)
  assert.equal(f.calls.at(-1)?.reasoningEffort, 'low')
  stop()
})

test('选回默认档清除记忆，之后切回不再回填', () => {
  resetStorage()
  const f = fixture()
  const stop = createEffortObserver(f.ctx).observe('s1')
  const a = 'madao-plugin.acc_a.glm-5.3'

  f.face.emit(selection('madao-plugin', a))
  f.face.emit(selection('madao-plugin', a, 'high'))
  f.face.emit(selection('madao-plugin', a))
  assert.deepEqual(loadEffortMap(), {})

  f.face.emit(selection('other', 'deepseek-v4'))
  f.face.emit(selection('madao-plugin', a))
  assert.equal(f.calls.length, 0)
  stop()
})

test('恢复会话时初始投影里的显式等级会被学下来', () => {
  resetStorage()
  const a = 'madao-plugin.acc_a.glm-5.3'
  const f = fixture({ initial: selection('madao-plugin', a, 'max') })
  const stop = createEffortObserver(f.ctx).observe('s1')
  assert.deepEqual(loadEffortMap(), { [a]: 'max' })

  f.face.emit(selection('other', 'deepseek-v4'))
  f.face.emit(selection('madao-plugin', a))
  assert.equal(f.calls.length, 1)
  assert.equal(f.calls[0].reasoningEffort, 'max')
  stop()
})

test('子会话不回填', () => {
  resetStorage()
  const a = 'madao-plugin.acc_a.glm-5.3'
  const f = fixture({ subagent: true })
  const stop = createEffortObserver(f.ctx).observe('s1')
  f.face.emit(selection('madao-plugin', a))
  f.face.emit(selection('madao-plugin', a, 'high'))
  f.face.emit(selection('madao-plugin', a))
  assert.equal(f.calls.length, 0)
  stop()
})

test('服务缺失时观察器静默降级，不抛错', () => {
  const observer = createEffortObserver({})
  const stop = observer.observe('s1')
  assert.equal(typeof stop, 'function')
  stop()
})

test('观察器通过子注入等待 sessions / remote 就绪，晚到也会补订阅', () => {
  resetStorage()
  const f = fixture()
  const deps: string[][] = []
  let setup: ((scope: unknown) => void) | undefined
  const ctx = {
    inject(names: string[], callback: (scope: unknown) => void) {
      deps.push(names)
      setup = callback
    },
  }
  setEffortObserver(undefined)
  installEffortObserver(ctx)
  assert.deepEqual(deps, [['sessions', 'remote', 'remote.session']])

  // 用户界面先挂载、服务后到位：观察器晚到时必须补上已有会话的订阅。
  const stopChip = observeEfforts('s1')
  assert.ok(setup)
  setup!(f.ctx)

  const a = 'madao-plugin.acc_a.glm-5.3'
  f.face.emit(selection('madao-plugin', a))
  f.face.emit(selection('madao-plugin', a, 'high'))
  f.face.emit(selection('other', 'deepseek-v4'))
  f.face.emit(selection('madao-plugin', a))
  assert.equal(f.calls.length, 1)
  assert.equal(f.calls[0].reasoningEffort, 'high')

  stopChip()
  setEffortObserver(undefined)
})
