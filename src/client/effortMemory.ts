/**
 * 推理等级记忆（插件侧方案）。
 *
 * DSH 的模型选择器没有 per-model 的推理等级记忆：切到别的模型再切回来时，
 * 选择器提交的是目标模型的目录默认档（当前 DSH 对码道模型提交的是「未指定
 * reasoningEffort」；目录默认档若存在也可能是 off），上次显式选过的等级
 * 会被覆盖。
 *
 * 这里在客户端观察会话的 modelSelection 投影折叠：
 *   - 同一模型上的等级变化 = 用户显式选择 → 记入 localStorage（选回默认档即清除）；
 *   - 切回码道模型且当前等级是目录默认档（未指定或 off）、而记忆里有别的等级 → 回填。
 *
 * 观察依赖 DSH 客户端的 sessions / remote 服务。它们晚于本插件就绪，且访问
 * `remote.session` 属于注入受限的服务（未声明会抛
 * `cannot get property "remote.session" without inject`），因此由 index.ts
 * 用子注入等到服务可用后再创建观察器；本模块同时缓存挂载中的订阅，观察器
 * 晚到时自动补上订阅。
 */

/** 与 host 侧 provider-runtime 一致的路由键。 */
export const EFFORT_PROVIDER_ROUTE = 'madao-plugin'

const STORAGE_KEY = 'dsh-connect-madao:effortMemory'

/**
 * picker 在「点击模型」路径上提交的等级：
 * 实测 DSH 0.3.0-rc.4 对码道模型省略 reasoningEffort（provider 默认），
 * 旧版本/其它目录元数据下也可能显式提交 off。两者都视为「目录默认档」。
 */
function isDefaultEffort(effort: string | undefined): boolean {
  return effort === undefined || effort === '' || effort === 'off'
}

/** 值得记住的显式等级；默认档只用于清除记忆，不写入。 */
function isExplicitEffort(effort: string | undefined): effort is string {
  return typeof effort === 'string' && effort.length > 0 && !isDefaultEffort(effort)
}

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
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    const map: EffortMap = {}
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof value === 'string' && isExplicitEffort(value)) map[key] = value
    }
    return map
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

function readService(view: Record<string, any>, name: string): unknown {
  try {
    const direct = view[name]
    if (direct !== undefined) return direct
  } catch {
    // 未注入时属性访问会抛注入错误；退化到 ctx.get 再试。
  }
  try {
    return view.get?.(name)
  } catch {
    return undefined
  }
}

/**
 * 创建观察器。ctx 上拿不到 sessions/remote.session（旧版 DSH 或测试桩）时
 * 整个记忆功能静默降级，不影响其它面板功能。
 */
export function createEffortObserver(ctx: unknown): EffortObserver {
  const view = (ctx ?? {}) as Record<string, any>
  const sessions = readService(view, 'sessions') as any
  const remote = readService(view, 'remote') as any
  let remoteSession: any
  try {
    // 该属性访问受 inject 保护：调用方必须在已注入 remote.session 的作用域里创建本观察器。
    remoteSession = remote?.session
  } catch {
    remoteSession = undefined
  }
  const usable =
    sessions !== undefined &&
    typeof sessions.binding === 'function' &&
    typeof sessions.subagentAddress === 'function' &&
    remoteSession !== undefined &&
    typeof remoteSession.selectModel === 'function'
  if (!usable) return { observe: () => () => {} }

  const selectModel = remoteSession.selectModel.bind(remoteSession)
  const memory = loadEffortMap()
  const remember = (key: string, effort: string): void => {
    if (memory[key] === effort) return
    memory[key] = effort
    saveEffortMap(memory)
  }
  const forget = (key: string): void => {
    if (!Object.hasOwn(memory, key)) return
    delete memory[key]
    saveEffortMap(memory)
  }

  const restore = (sessionId: string, sel: SelectionLike): void => {
    const remembered = memory[sel.model as string]
    if (!isExplicitEffort(remembered) || remembered === sel.reasoningEffort) return
    void selectModel({
      sessionId,
      provider: sel.provider as string,
      model: sel.model as string,
      reasoningEffort: remembered,
    }).catch(() => {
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
      const initial = foldSelection(prev)
      // 恢复会话时若投影已经带有显式等级，先把它学下来，保证随后切走再切回可恢复。
      if (initial?.provider === EFFORT_PROVIDER_ROUTE && initial.model && isExplicitEffort(initial.reasoningEffort)) {
        remember(initial.model, initial.reasoningEffort)
      }

      const unsubscribe = face.subscribe(() => {
        const next = face.getSnapshot()
        const before = foldSelection(prev)
        const after = foldSelection(next)
        prev = next
        if (!after || after.provider !== EFFORT_PROVIDER_ROUTE || !after.model) return
        const key = after.model
        if (before && before.provider === after.provider && before.model === after.model) {
          // 同模型上的变化 = 用户显式选择；选回默认档即清除记忆。
          if (before.reasoningEffort === after.reasoningEffort) return
          if (isExplicitEffort(after.reasoningEffort)) remember(key, after.reasoningEffort)
          else forget(key)
          return
        }
        // 模型切换（或首次观察）：picker 刚提交了目标模型的目录默认档。
        if (isExplicitEffort(after.reasoningEffort)) {
          // 显式等级来自会话恢复或其它入口，直接记为最新选择，不覆盖。
          remember(key, after.reasoningEffort)
          return
        }
        try {
          if (sessions.subagentAddress(sessionId) === undefined) restore(sessionId, after)
        } catch {
          // 子会话地址读取失败：跳过回填。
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

/** 当前观察器（由 client/index.ts 在服务就绪后注入创建）。 */
let current: EffortObserver | undefined

interface Watcher {
  sessionId: string
  stop: (() => void) | undefined
}

/** 已挂载会话的订阅；观察器晚到（服务/插件重载）时自动补订阅。 */
const watchers = new Set<Watcher>()

function attach(watcher: Watcher): void {
  if (watcher.stop !== undefined) {
    try {
      watcher.stop()
    } catch {
      // 旧投影面已销毁。
    }
    watcher.stop = undefined
  }
  if (current === undefined) return
  try {
    watcher.stop = current.observe(watcher.sessionId)
  } catch {
    watcher.stop = undefined
  }
}

/** 装上观察器；服务就绪/卸载时调用。已挂载的会话会自动重新订阅。 */
export function setEffortObserver(observer: EffortObserver | undefined): void {
  if (current === observer) return
  current = observer
  for (const watcher of watchers) attach(watcher)
}

/**
 * 在插件 apply 时安装观察器。
 *
 * `remote.session` 是注入受限的服务：在未声明注入的上下文里访问会抛
 * `cannot get property "remote.session" without inject`。因此用 ctx.inject
 * 子作用域等 sessions / remote 就绪后再创建；服务缺失（旧版 DSH）时子作用域
 * 保持未激活，其它界面功能不受影响。
 */
export function installEffortObserver(ctx: unknown): void {
  const view = (ctx ?? {}) as Record<string, any>
  const setup = (scope: any): void => {
    try {
      setEffortObserver(createEffortObserver(scope))
    } catch (err) {
      console.warn('[dsh-connect-madao] effort observer unavailable:', err)
    }
    try {
      scope?.effect?.(() => () => setEffortObserver(undefined), 'dsh-connect-madao: effort observer')
    } catch {
      // 旧版上下文没有 effect：随插件卸载一起失效即可。
    }
  }
  try {
    if (typeof view.inject === 'function') {
      view.inject(['sessions', 'remote', 'remote.session'], setup)
    } else {
      setEffortObserver(createEffortObserver(view))
    }
  } catch (err) {
    console.warn('[dsh-connect-madao] effort observer unavailable:', err)
  }
}

/** ComposerChip 挂载时调用：订阅会话选择折叠，返回取消订阅函数。 */
export function observeEfforts(sessionId: string): () => void {
  const watcher: Watcher = { sessionId, stop: undefined }
  watchers.add(watcher)
  attach(watcher)
  return () => {
    if (!watchers.delete(watcher)) return
    try {
      watcher.stop?.()
    } catch {
      // 投影面已销毁。
    }
  }
}
