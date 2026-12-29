/**
 * 胶囊的模型可见性（Issue #7）。
 *
 * 状态胶囊挂在输入框右侧，只反映码道自己的账号状态。此前它只受设置开关
 * (`composerChip`) 控制，与当前选中的模型无关：把模型切到 WorkBuddy / Trae
 * 或 DeepSeek 官方时，码道的账号余额仍然显示在输入框旁，与相邻插件自己的
 * 胶囊并排出现，容易被误读成"当前模型也在花码道的钱"。
 *
 * 这里把「当前模型是不是码道路由」做成纯判定 + 一个订阅器：与
 * effortMemory.ts 一样从 `modelSelection` 投影读 provider/model，服务缺失
 * 或读不到时返回 `undefined`（= 无法判断），调用方按"照旧显示"处理，
 * 保证旧版 DSH 或测试桩下不会突然把胶囊藏掉。
 */

/** 与 host 侧 provider-runtime 一致的路由键。 */
export const MADAO_PROVIDER_ROUTE = 'madao-plugin'

/**
 * 当前选择是否属于码道路由。
 *
 * @param provider - 折叠后的 provider id；`undefined` 表示还没读到选择。
 * @returns `true` 属于码道；`false` 明确属于其它 provider；`undefined` 无法判断。
 */
export function selectionIsMadao(provider: string | undefined): boolean | undefined {
  if (provider === undefined || provider === '') return undefined
  return provider === MADAO_PROVIDER_ROUTE || provider.startsWith(`${MADAO_PROVIDER_ROUTE}.`)
}

/** 从 modelSelection 投影快照里取 provider id（与 effortMemory 的折叠规则一致）。 */
export function providerOfSelection(snapshot: unknown): string | undefined {
  const root = (snapshot ?? {}) as Record<string, unknown>
  const raw = (root.next ?? root.lastUsed) as Record<string, unknown> | null | undefined
  if (!raw || typeof raw !== 'object') return undefined
  const provider = (raw as Record<string, unknown>).provider
  return typeof provider === 'string' && provider !== '' ? provider : undefined
}

/** 订阅一个会话的模型选择；`onChange` 收到最近一次 provider（可能为 undefined）。 */
export interface SelectionWatcher {
  observe(sessionId: string, onChange: (provider: string | undefined) => void): () => void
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
 * 创建选择观察器。`sessions` 不可用时返回空实现，调用方保持"照旧显示"。
 *
 * 注意：本函数只依赖 `sessions`，不碰 `remote.session`——后者是注入受限的
 * 服务，单纯读投影面不必要，避免重蹈 0.12.2 首版推理记忆的注入报错。
 */
export function createSelectionWatcher(ctx: unknown): SelectionWatcher {
  const view = (ctx ?? {}) as Record<string, any>
  const sessions = readService(view, 'sessions') as any
  if (sessions === undefined || typeof sessions.binding !== 'function') {
    return { observe: () => () => {} }
  }
  return {
    observe(sessionId: string, onChange: (provider: string | undefined) => void): () => void {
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
      const publish = (): void => {
        try {
          onChange(providerOfSelection(face.getSnapshot()))
        } catch {
          onChange(undefined)
        }
      }
      publish()
      try {
        return face.subscribe(publish) ?? (() => {})
      } catch {
        return () => {}
      }
    },
  }
}

/** 全局观察器句柄：由 index.ts 在服务就绪后装上，ComposerChip 挂载时读取。 */
let current: SelectionWatcher | undefined

const watchers = new Set<{
  sessionId: string
  onChange: (provider: string | undefined) => void
  stop: (() => void) | undefined
}>()

function attach(watcher: (typeof watchers) extends Set<infer T> ? T : never): void {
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
    watcher.stop = current.observe(watcher.sessionId, watcher.onChange)
  } catch {
    watcher.stop = undefined
  }
}

/** 装上观察器；服务就绪/卸载时调用。已挂载的胶囊会自动重新订阅。 */
export function setSelectionWatcher(watcher: SelectionWatcher | undefined): void {
  if (current === watcher) return
  current = watcher
  for (const entry of watchers) attach(entry)
}

/**
 * 在插件 apply 时安装观察器。
 *
 * `sessions` 是晚就绪的服务，因此用 ctx.inject 子作用域等待；服务缺失时
 * 子作用域不激活，胶囊退回"只看设置开关"的旧行为。
 */
export function installSelectionWatcher(ctx: unknown): void {
  const view = (ctx ?? {}) as Record<string, any>
  const setup = (scope: any): void => {
    try {
      setSelectionWatcher(createSelectionWatcher(scope))
    } catch (err) {
      console.warn('[dsh-connect-madao] model selection watcher unavailable:', err)
    }
    try {
      scope?.effect?.(() => () => setSelectionWatcher(undefined), 'dsh-connect-madao: selection watcher')
    } catch {
      // 旧版上下文没有 effect：随插件卸载一起失效即可。
    }
  }
  try {
    if (typeof view.inject === 'function') {
      view.inject(['sessions'], setup)
    } else {
      setSelectionWatcher(createSelectionWatcher(view))
    }
  } catch (err) {
    console.warn('[dsh-connect-madao] model selection watcher unavailable:', err)
  }
}

/** ComposerChip 挂载时调用：订阅本会话的模型选择，返回取消订阅函数。 */
export function observeSelection(
  sessionId: string,
  onChange: (provider: string | undefined) => void,
): () => void {
  const entry = { sessionId, onChange, stop: undefined as (() => void) | undefined }
  watchers.add(entry)
  attach(entry)
  return () => {
    if (!watchers.delete(entry)) return
    try {
      entry.stop?.()
    } catch {
      // 投影面已销毁。
    }
  }
}
