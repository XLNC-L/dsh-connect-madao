/**
 * 退避与重投的小工具。
 *
 * 外部接口失败时按指数退避，并限制日志频率；不提供 provider 配置写入的重试。
 * DSH 的 ConfigEditor 在 HMR 事务里调用会抛 `HMR transactions cannot be nested`，
 * 而事务上下文会沿 Promise/timer 继续传播；在同一上下文里重试无法跳出事务。
 * 码道现在通过 pi-ai 的运行时 provider 接口注册路由，不写 profile。
 *
 *   1. **外部接口失败退避**：额度接口是网关侧的，用户连点「刷新」不该转化成
 *      连点网关。失败后按 30s → 60s → … → 5min 退避，只在第 1 次和每 10 次
 *      打一行日志 —— 否则一个持续失败的接口能把日志刷成一片，真正有用的
 *      那几行反而被埋掉。
 *
 * @module dsh-connect-madao/retry
 */

/** 指数退避，封顶可配。attempt 从 1 开始。 */
export function backoffDelayMs(attempt: number, baseMs: number, maxMs: number): number {
  const n = Math.max(1, Math.min(attempt, 12))
  return Math.min(maxMs, Math.max(baseMs, baseMs * 2 ** (n - 1)))
}

/**
 * 只在「第一次失败」和「每 N 次」时放行日志。
 *
 * @param failures 当前连续失败次数（含这一次）
 * @param every 每多少次额外记一条
 */
export function shouldLogFailure(failures: number, every = 10): boolean {
  return failures === 1 || failures % every === 0
}
