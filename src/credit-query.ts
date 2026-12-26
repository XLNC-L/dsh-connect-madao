/**
 * 积分额度查询。
 *
 * 单账号（0.11.2 兼容入口）与多账号运行时共用这里的解析和退避逻辑，
 * 避免两个入口对同一份上游指标做出不同解释。
 */
import type { MadaoClient } from './client.ts'
import { chatLog } from './protocol/log.ts'
import { backoffDelayMs, shouldLogFailure } from './retry.ts'

/** 积分额度。字段取自 /snap-manager/v1/statistics/plugin 的 metrics。 */
export interface CreditInfo {
  /** 套餐总额度 */
  total: number
  used: number
  remain: number
  /** 基础包 */
  basic?: { amount: number; used: number; remain: number }
  /** 赠送包 */
  bonus?: { amount: number; used: number; remain: number }
  /** 按需付费包 */
  onDemand?: { amount: number; used: number; remain: number }
  /** 累计消耗 token */
  totalTokens?: number
  /**
   * 即将到期的积分数量（上游 package_credit_expiring_amount）。
   *
   * 体验版 / 活动赠送的积分按批次到期、过期即清零，这是唯一能提前知道
   * 「有多少积分要作废」的信号。
   */
  expiringAmount?: number
  /** 套餐周期（上游顶层 start_date / end_date，YYYY-MM-DD） */
  packageStart?: string
  packageEnd?: string
}

/** 一次额度查询的状态。每个账号必须各持有一份，不能跨账号共享。 */
export interface CreditQueryState {
  creditFailures: number
  creditRetryAt: number
  creditStale?: CreditInfo & { staleMs: number; cachedAt?: number }
}

export function pickMetric(list: any[], name: string): any | undefined {
  return list.find((m) => m?.name === name)
}

/**
 * 从汇总指标里取「即将到期」的积分。
 *
 * 上游只在 usageTotalPackageCredit / usageBonusPackageCredit 上带
 * package_credit_expiring_amount，分项指标（basic / onDemand）没有。
 * 实测两者报的是同一个值，所以取首个命中就返回，累加会翻倍。
 */
export function pickExpiring(list: any[]): number {
  for (const name of ['usageTotalPackageCredit', 'usageBonusPackageCredit']) {
    const m = pickMetric(list, name)
    if (m && m.package_credit_expiring_amount != null) {
      const n = Number(m.package_credit_expiring_amount)
      if (Number.isFinite(n) && n > 0) return n
    }
  }
  return 0
}

/** 读积分额度。失败返回 null，不影响其它诊断项。 */
export async function queryCredit(client: MadaoClient): Promise<CreditInfo | null> {
  try {
    const r = (await client.getJson('/snap-manager/v1/statistics/plugin')) as {
      metrics?: any[]
      start_date?: unknown
      end_date?: unknown
    }
    const list = r?.metrics ?? []
    const total = pickMetric(list, 'usageTotalPackageCredit')
    if (!total) return null
    const pkg = (m: any) =>
      m ? { amount: Number(m.package_credit_amount ?? 0), used: Number(m.package_credit_used ?? 0), remain: Number(m.package_credit_remain ?? 0) } : undefined
    const tokens = pickMetric(list, 'usageTokenChatMessages')
    return {
      total: Number(total.package_credit_amount ?? 0),
      used: Number(total.package_credit_used ?? 0),
      remain: Number(total.package_credit_remain ?? 0),
      basic: pkg(pickMetric(list, 'usageBasicPackageCredit')),
      bonus: pkg(pickMetric(list, 'usageBonusPackageCredit')),
      onDemand: pkg(pickMetric(list, 'usageOnDemandPackageCredit')),
      totalTokens: tokens ? Number(tokens.usage_token_num ?? 0) : undefined,
      // package_credit_expiring_amount 只在两个「汇总」指标上出现，
      // 分项指标（basic / onDemand）没有这个字段，所以取汇总那份。
      expiringAmount: pickExpiring(list),
      packageStart: typeof r?.start_date === 'string' ? r.start_date : undefined,
      packageEnd: typeof r?.end_date === 'string' ? r.end_date : undefined,
    }
  } catch {
    return null
  }
}

/** 额度接口失败后的退避上限（5 分钟）与基数（30 秒）。 */
export const CREDIT_BACKOFF_BASE_MS = 30_000
export const CREDIT_BACKOFF_MAX_MS = 5 * 60_000

/**
 * 带退避的额度读取。
 *
 * 失败按 30s→…→5min 退避，窗口内直接返回上一次的成功结果并标记
 * `staleMs`，界面就能显示上一次的余额。
 */
export async function queryCreditWithBackoff(
  client: MadaoClient,
  state: CreditQueryState,
  force = false,
): Promise<unknown> {
  const now = Date.now()
  if (!force && now < state.creditRetryAt) {
    if (state.creditStale) {
      return {
        ...state.creditStale,
        staleMs: now - (state.creditStale.cachedAt ?? now),
        creditError: `额度接口暂时不可用，这是上一次的结果（已退避 ${Math.ceil((state.creditRetryAt - now) / 1000)}s）`,
      }
    }
    return { creditError: `额度接口暂时不可用，${Math.ceil((state.creditRetryAt - now) / 1000)}s 后重试` }
  }
  const credit = await queryCredit(client)
  if (credit) {
    state.creditFailures = 0
    state.creditRetryAt = 0
    state.creditStale = { ...credit, cachedAt: Date.now(), staleMs: 0 } as CreditInfo & { staleMs: number; cachedAt: number }
    return credit
  }
  state.creditFailures += 1
  const delay = backoffDelayMs(state.creditFailures, CREDIT_BACKOFF_BASE_MS, CREDIT_BACKOFF_MAX_MS)
  state.creditRetryAt = Date.now() + delay
  if (shouldLogFailure(state.creditFailures)) {
    chatLog(`credit query failed (${state.creditFailures} 次，退避 ${Math.round(delay / 1000)}s)`)
  }
  return state.creditStale
    ? { ...state.creditStale, creditError: '额度接口暂时不可用，这是上一次的结果' }
    : { creditError: '额度接口暂时不可用' }
}
