/**
 * 多账号自动签到调度。
 *
 * 每个账号独立维护“基准 HH:MM ± N 分钟”窗口：
 *   - 随机时刻在本地时间窗口内选取，跨零点按 epoch 毫秒判断；
 *   - 计划一旦选定就持久化（nextRunAt + cycleDate），重启不重抽；
 *   - 每账号独立失败/重试，互不影响；
 *   - 台账写入现有 chatLog，不新增日志文件。
 */
import { randomInt } from 'node:crypto'

import type { AccountMeta, CheckinMeta } from './accounts-store.ts'
import type { AccountService } from './accounts-service.ts'
import { chatLog } from './protocol/log.ts'

const RETRY_MS = 15 * 60_000

function pad(n: number): string { return String(n).padStart(2, '0') }

export function localDateKey(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

export function parseLocalDate(key: string, baseTime: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key)
  const t = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(baseTime)
  if (!m || !t) return null
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(t[1]), Number(t[2]), 0, 0)
  return Number.isNaN(d.getTime()) ? null : d
}

export function windowFor(cycleDate: string, baseTime: string, jitterMinutes: number): { start: number; end: number } | null {
  const center = parseLocalDate(cycleDate, baseTime)
  if (!center) return null
  const jitter = Math.max(0, Math.min(720, Math.trunc(jitterMinutes))) * 60_000
  return { start: center.getTime() - jitter, end: center.getTime() + jitter }
}

function dateKeyOffset(now: number, offsetDays: number): string {
  const d = new Date(now)
  d.setDate(d.getDate() + offsetDays)
  return localDateKey(d)
}

function isTerminal(result: CheckinMeta['lastResult']): boolean {
  return result === 'claimed' || result === 'already' || result === 'skip'
}

export class CheckinScheduler {
  private timer: ReturnType<typeof setInterval> | null = null
  private disposed = false
  private running = new Set<string>()
  private readonly service: AccountService
  private readonly now: () => number
  private readonly choose: (start: number, end: number) => number

  constructor(
    service: AccountService,
    now: () => number = Date.now,
    choose: (start: number, end: number) => number = (start, end) => {
      const span = Math.max(0, end - start)
      return start + (span > 0 ? randomInt(0, span + 1) : 0)
    },
  ) {
    this.service = service
    this.now = now
    this.choose = choose
  }

  start(intervalMs = 30_000): void {
    if (this.timer) return
    this.timer = setInterval(() => { void this.tick().catch(() => {}) }, intervalMs)
    if (typeof this.timer.unref === 'function') this.timer.unref()
  }

  dispose(): void {
    this.disposed = true
    if (this.timer) clearInterval(this.timer)
    this.timer = null
  }

  async tick(): Promise<void> {
    if (this.disposed) return
    for (const meta of Object.values(this.service.getState().accounts)) {
      if (!meta.enabled || !meta.checkin.enabled || this.running.has(meta.id)) continue
      this.running.add(meta.id)
      try {
        await this.tickAccount(meta)
      } catch (e) {
        chatLog(`[${meta.remark}/${meta.id}] auto-checkin scheduler error: ${String((e as Error)?.message ?? e).slice(0, 160)}`)
      } finally {
        this.running.delete(meta.id)
      }
    }
  }

  /** 为账号选择一个当前/下一个周期。 */
  private plan(meta: AccountMeta, now: number): { cycleDate: string; runAt: number; start: number; end: number } | null {
    const c = meta.checkin
    const candidates: Array<{ cycleDate: string; start: number; end: number }> = []
    for (const offset of [-1, 0, 1, 2]) {
      const key = dateKeyOffset(now, offset)
      const w = windowFor(key, c.baseTime, c.jitterMinutes)
      if (w) candidates.push({ cycleDate: key, ...w })
    }
    // 当前已经在某个未完成周期窗口内：优先；否则取最近将开始的周期。
    const active = candidates
      .filter((x) => x.start <= now && now <= x.end && !(c.lastCycleDate === x.cycleDate && isTerminal(c.lastResult)))
      .sort((a, b) => a.end - b.end)
    const next = candidates
      .filter((x) => x.start > now && !(c.lastCycleDate === x.cycleDate && isTerminal(c.lastResult)))
      .sort((a, b) => a.start - b.start)
    const chosen = active[0] ?? next[0]
    if (!chosen) return null
    const from = Math.max(now, chosen.start)
    const runAt = from >= chosen.end ? chosen.end : this.choose(from, chosen.end)
    return { ...chosen, runAt }
  }

  private async tickAccount(meta: AccountMeta): Promise<void> {
    const now = this.now()
    const c = meta.checkin
    let cycleDate = c.cycleDate ?? null
    let runAt = c.nextRunAt ?? null
    let window = cycleDate ? windowFor(cycleDate, c.baseTime, c.jitterMinutes) : null

    if (!cycleDate || !runAt || !window) {
      const p = this.plan(meta, now)
      if (!p) return
      cycleDate = p.cycleDate
      runAt = p.runAt
      window = { start: p.start, end: p.end }
      await this.service.updateCheckin(meta.id, { cycleDate, nextRunAt: runAt })
    }

    // 窗口已过：记错过，清空计划，下一 tick 重新规划。
    if (now > window.end) {
      if (c.lastCycleDate !== cycleDate) {
        await this.service.updateCheckin(meta.id, {
          cycleDate: null, nextRunAt: null, lastResultAt: now,
          lastResult: 'skip', lastMessage: `已错过 ${cycleDate} 的签到窗口`,
        })
        chatLog(`[${meta.remark}/${meta.id}] auto-checkin missed cycle=${cycleDate}`)
      } else {
        await this.service.updateCheckin(meta.id, { cycleDate: null, nextRunAt: null })
      }
      return
    }

    if (now < runAt) return
    if (c.lastCycleDate === cycleDate && isTerminal(c.lastResult)) {
      await this.service.updateCheckin(meta.id, { cycleDate: null, nextRunAt: null })
      return
    }

    const state = await this.service.checkin(meta.id)
    const at = this.now()
    if (!state) {
      const retry = at + RETRY_MS <= window.end ? at + RETRY_MS : null
      await this.service.updateCheckin(meta.id, {
        cycleDate, nextRunAt: retry, lastRunAt: at, lastResultAt: at,
        lastResult: 'error', lastMessage: '桥接未就绪或凭证未加载，稍后重试',
      })
      chatLog(`[${meta.remark}/${meta.id}] auto-checkin no client cycle=${cycleDate}`)
      return
    }
    if (state.available === false) {
      await this.service.updateCheckin(meta.id, {
        cycleDate: null, nextRunAt: null, lastRunAt: at, lastResultAt: at,
        lastResult: 'skip', lastMessage: '福利列表里没有每日签到活动', lastCycleDate: cycleDate,
      })
      chatLog(`[${meta.remark}/${meta.id}] auto-checkin skip cycle=${cycleDate}`)
      return
    }
    if (state.claimed === true) {
      await this.service.updateCheckin(meta.id, {
        cycleDate: null, nextRunAt: null, lastRunAt: at, lastResultAt: at,
        lastResult: 'claimed', lastAmount: typeof state.amount === 'number' ? state.amount : null,
        lastMessage: `已自动签到，+${state.amount ?? 100} 积分`, lastCycleDate: cycleDate,
      })
      chatLog(`[${meta.remark}/${meta.id}] auto-checkin OK amount=${state.amount ?? '-'} cycle=${cycleDate}`)
      return
    }
    await this.service.updateCheckin(meta.id, {
      cycleDate: null, nextRunAt: null, lastRunAt: at, lastResultAt: at,
      lastResult: 'already', lastMessage: state.reason ?? '今日无需签到', lastCycleDate: cycleDate,
    })
    chatLog(`[${meta.remark}/${meta.id}] auto-checkin already cycle=${cycleDate}`)
  }
}
