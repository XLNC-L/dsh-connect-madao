/**
 * 积分与账号展示的格式化规则。
 *
 * 设置页保留原始数值，胶囊使用 0.11.2 的千分位格式。两套规则不能合并，
 * 否则界面上的数字会和 0.11.2 对不上。
 */
export interface PkgCredit {
  amount: number
  used: number
  remain: number
}

export interface CreditInfo {
  total: number
  used: number
  remain: number
  basic?: PkgCredit
  bonus?: PkgCredit
  onDemand?: PkgCredit
  totalTokens?: number
  expiringAmount?: number
  packageStart?: string
  packageEnd?: string
  creditError?: string
}

export interface CreditExpiry {
  level: 'urgent' | 'warn' | 'info' | 'none'
  message: string
  expiringAmount: number
  daysLeft: number | null
  dueDate: string | null
}

/** 输入框胶囊使用的格式，和 0.11.2 完全一致。 */
export function fmtCredit(n: number | undefined): string {
  if (typeof n !== 'number' || !Number.isFinite(n)) return '—'
  return n.toLocaleString('zh-CN', { maximumFractionDigits: 2 })
}

/** 设置页“当前连接”使用的格式：直接显示原始 JS 数字。 */
export function plainCredit(n: number | undefined): string {
  if (typeof n !== 'number' || !Number.isFinite(n)) return '—'
  return String(n)
}

export function expiryColor(level: CreditExpiry['level'] | undefined): string | undefined {
  if (level === 'urgent' || level === 'warn') return 'var(--dsw-alias-state-error-primary, #d1242f)'
  if (level === 'info') return 'var(--dsw-alias-state-warn-primary, #d29922)'
  return undefined
}

export const SOURCE_LABELS: Record<string, string> = {
  aksk: '永久 AK/SK',
  env: '环境变量 MADAO_AK / MADAO_SK',
  codearts: '码道客户端登录态（零配置）',
}

/** 0.11.2 来源卡片上的临时凭证提示。 */
export function temporarySourceText(expiresAtMs: number | null | undefined, now = Date.now()): string {
  if (!expiresAtMs) return '临时凭证'
  const leftMs = expiresAtMs - now
  const leftMin = Math.round(leftMs / 60_000)
  if (leftMs <= 0) return '已过期 · 打开码道客户端刷新登录态后重试'
  if (leftMs < 60_000) return `还剩 ${Math.max(0, Math.round(leftMs / 1000))}s，即将过期`
  if (leftMs <= 10 * 60_000) return `还剩 ${leftMin} 分钟 · 尽快在码道客户端刷新，或改用永久 AK/SK`
  return `临时，还剩 ${leftMin} 分钟`
}
