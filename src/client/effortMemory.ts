/**
 * 推理等级记忆（插件侧方案）。
 *
 * DSH 的模型选择器没有 per-model 的推理等级记忆：切到别的模型再切回来时，
 * 选择器提交的是目标模型的目录默认档（插件路由未设 profile.reasoning，
 * pi-ai 为 madao 模型广播的默认档是 'off'），上次显式选过的等级被覆盖。
 *
 * 这里在客户端观察会话的 modelSelection 投影折叠：
 *   - 同一模型上的等级变化 = 用户显式选择 → 记入 localStorage（选回默认档即清除）；
 *   - 切回 madao 模型且当前等级恰是 picker 提交的默认档、而记忆里有别的等级 → 回填。
 *
 * 回填经 remote.session.selectModel 提交，与选择器同一入口；观察器对自身引发的
 * 等级变化只会重复记录同一个值，不会回环。子会话（subagent）跳过。
 */

/** 与 host 侧 provider-runtime 一致的路由键。 */
export const EFFORT_PROVIDER_ROUTE = 'madao-plugin'

const STORAGE_KEY = 'dsh-connect-madao:effortMemory'

/**
 * picker 在「点击模型」路径上提交的等级 = 该模型的目录默认档。
 * 插件路由未设 profile.reasoning 时，pi-ai 目录为 madao 模型广播的默认档是 'off'
 * （impliedReasoningLevel：模型支持 off 就取 off）。若日后给路由设置 profile.reasoning，
 * 这里需与 provider-runtime 的路由配置同步更新。
 */
const PICKER_DEFAULT_EFFORT = 'off'

export type EffortMap = Record<string, string>

function storage(): Storage | undefined {
  try {
    return typeof localStorage === 'undefined' ? undefined : localStorage
  } catch {
    return undefined
  }
}

/** 读取记忆表；不可用（隐私模式/测试环境）时降级为空表。 */
export function loadEffortMap(): EffortMap {
  const area = storage()
  if (!area) return {}
  try {
    const raw = area.getItem(STORAGE_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw)
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as EffortMap : {}
  } catch {
    return {}
  }
}

/** 写入记忆表；失败静默（记忆是锦上添花，不该抛错）。 */
export function saveEffortMap(map: EffortMap): void {
  const area = storage()
  if (!area) return
  try {
    area.setItem(STORAGE_KEY, JSON.stringify(map))
  } catch {
    // 容量满/隐私模式：放弃本次写入。
  }
}

interface SelectionLike {
  provider?: string
  model?: string
  reasoningEffort?: string
}

/** modelSelection 投影折叠 → 一次选择的 {provider, model, reasoningEffort}。 */
function foldSelection(snapshot: unknown): SelectionLike | null {
  const root = (snapshot ?? {}) as Record<string, unknown>
  const raw = (root.next ?? root.lastUsed) as Record<string, unknown> | null | undefined
  if (!raw || typeof raw !== 'object') return null
  return {
    provider: typeof raw.provider === 'string' ? raw.provider : undefined,
    model: typeof raw.model === 'string' ? raw.model : undefined,
    reasoningEffort: typeof raw.reasoningEffort === 'string' ? raw.reasoningEffort : undefined,
  }
}

export interface EffortObserver {
  /** 订阅一个会话的选择折叠；返回取消订阅函数。服务缺失时返回空操作。 */
  observe(sessionId: string): () => void
}

/**
 * 创建观察器。ctx 上拿不到 sessions/remote（如旧版 DSH 或测试桩）时
 * 整个记忆功能静默降级，不影响其它面板功能。
 */
export function createEffortObserver(ctx: unknown): EffortObserver {
  const view = (ctx ?? {}) as Record<string, any>
  const sessions = view.get?.('sessions') ?? view.sessions
  const remote = view.get?.('remote') ?? view.remote
  const usable =
    sessions !== undefined &&
    typeof sessions.binding === 'function' &&
    typeof sessions.subagentAddress === 'function' &&
    remote?.session !== undefined &&
    typeof remote.session.selectModel === 'function'
  if (!usable) return { observe: () => () => {} }

  const memory = loadEffortMap()

  const restore = (sessionId: string, sel: SelectionLike): void => {
    const remembered = memory[sel.model as string]
    if (!remembered || remembered === PICKER_DEFAULT_EFFORT) return
    void remote.session
      .selectModel({
        sessionId,
        provider: sel.provider as string,
        model: sel.model as string,
        reasoningEffort: remembered,
      })
      .catch(() => {
        // 回填失败不致命：下一次选择变化（切走再切回）会再试。
      })
  }

  return {
    observe(sessionId: string): () => void {
      let binding: any
      try {
        binding = sessions.binding(sessionId)
      } catch {
        return () => {}
      }
      const face = binding?.session?.projections?.faceOf?.('modelSelection')
      if (!face || typeof face.subscribe !== 'function' || typeof face.getSnapshot !== 'function') {
        return () => {}
      }
      let prev = face.getSnapshot()
      const unsubscribe = face.subscribe(() => {
        const next = face.getSnapshot()
        const before = foldSelection(prev)
        const after = foldSelection(next)
        prev = next
        if (!after || after.provider !== EFFORT_PROVIDER_ROUTE || !after.model) return
        const key = after.model
        if (before && before.provider === after.provider && before.model === after.model) {
          // 同模型上的等级变化 = 用户显式选择；选回默认档即清除记忆。
          if (after.reasoningEffort && after.reasoningEffort !== PICKER_DEFAULT_EFFORT) {
            memory[key] = after.reasoningEffort
          } else {
            delete memory[key]
          }
          saveEffortMap(memory)
          return
        }
        if (after.reasoningEffort === PICKER_DEFAULT_EFFORT) {
          // 模型切换（或首次观察）：picker 刚提交了目录默认档；记忆里有别的等级就回填。
          try {
            if (sessions.subagentAddress(sessionId) === undefined) restore(sessionId, after)
          } catch {
            // 子会话地址读取失败：跳过回填。
          }
          return
        }
        if (before === null) {
          // 会话恢复后首次观察到的非默认等级：记下来，切走再切回即可恢复。
          memory[key] = after.reasoningEffort as string
          saveEffortMap(memory)
        }
      })
      return () => {
        try {
          unsubscribe()
        } catch {
          // 投影面已销毁。
        }
      }
    },
  }
}

/** 当前观察器（由 client/index.ts 在 apply 时注入 ctx 创建）。 */
let current: EffortObserver | undefined

/** 装上观察器；apply(ctx) 时调用一次。 */
export function setEffortObserver(observer: EffortObserver | undefined): void {
  current = observer
}

/** ComposerChip 挂载时调用：订阅会话选择折叠，返回取消订阅函数。 */
export function observeEfforts(sessionId: string): () => void {
  return current?.observe(sessionId) ?? (() => {})
}
