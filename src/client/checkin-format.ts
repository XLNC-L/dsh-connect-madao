/**
 * 签到状态展示文案（纯函数，便于单测）。
 *
 * 注意：上游每日签到奖励不是固定 100 —— 2026-12 已改为 50 积分，且
 * 未来可能再调。奖励数字必须取活动返回的 benefitAmount，不能写死。
 */

export interface CheckinCampaignSummary {
  campaignId: number
  title?: string
  benefitAmount?: number
  pendingAmount?: number
}

export interface CheckinState {
  ok: boolean
  available: boolean
  campaignId?: number
  status?: string | null
  claimable?: boolean
  pendingAmount?: number
  amount?: number
  reason?: string
  campaigns?: CheckinCampaignSummary[]
}

export function checkinStatusText(c: CheckinState | undefined, error?: string): string {
  if (!c) return error ? '签到状态暂时查询不到' : '—'
  if (c.available === false) return c.reason ?? '签到状态暂时查询不到'
  const daily = c.campaigns?.find((x) => x.campaignId === (c.campaignId ?? 34))
  const reward = c.amount ?? daily?.benefitAmount
  const benefitText = typeof reward === 'number' && Number.isFinite(reward) && reward > 0 ? `+${reward}` : ''
  if (c.status === 'CLAIMED' || c.status === 'CONFIRMED') {
    return benefitText ? `今日已签到，${benefitText} 积分已到账` : '今日已签到，积分已到账'
  }
  if (c.status === 'CONSUMED') {
    return benefitText ? `今日已签到，${benefitText} 积分已用完` : '今日已签到，积分已用完'
  }
  if (c.claimable) {
    const pending = c.pendingAmount || c.amount || daily?.benefitAmount
    return pending ? `可领取 ${pending} 积分` : '可领取签到奖励'
  }
  return '暂无可领取的签到奖励'
}
