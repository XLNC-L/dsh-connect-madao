import { useCallback, useEffect, useRef, useState } from 'react'

import { bridgeJson } from './bridge.ts'
import { fmtCredit, type CreditExpiry, type CreditInfo } from './credit-format.ts'
import { observeEfforts } from './effortMemory.ts'
import { observeSelection, selectionIsMadao } from './selectionWatch.ts'
import { getSettings, loadSettings, subscribeSettings } from './settings.ts'

/** 状态胶囊：同时展示所有已设置账号的状态，不再只显示单账号。 */
export interface ChipProps {
  t: (key: string) => string
  /** 会话 id（会话级 slot 由渲染器注入）；用于推理等级记忆观察。 */
  sessionId?: string
}

interface StatusAccount {
  id: string
  remark: string
  enabled: boolean
  source: string
  status: { state: string; message?: string; stsExpiresAt?: number | null }
  stsExpiresAt?: number | null
  lastCheckin?: { lastResult?: string | null; lastMessage?: string | null; lastRunAt?: number | null }
  credit?: CreditInfo
  creditExpiry?: CreditExpiry
  roles?: string[]
}

function colorOf(a: StatusAccount): string {
  if (!a.enabled) return '#81858c'
  const s = a.status?.state
  if (s === 'ok') return '#2ea043'
  if (s === 'temporary') return '#d29922'
  if (s === 'error' || s === 'expired' || s === 'missing') return '#d1242f'
  return '#d29922'
}

function stateText(a: StatusAccount): string {
  if (!a.enabled) return '已禁用'
  const s = a.status?.state
  if (s === 'ok') return '已登录'
  if (s === 'temporary') return '临时登录态'
  if (s === 'expired') return '已过期'
  if (s === 'error') return '错误'
  if (s === 'missing') return '凭证缺失'
  return '未验证'
}

function fmtTime(ms: number | null | undefined): string {
  if (!ms) return '—'
  const d = new Date(ms)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

export function ComposerChip({ t, sessionId }: ChipProps) {
  const [visible, setVisible] = useState(getSettings().composerChip)
  useEffect(() => {
    const stop = subscribeSettings((next) => setVisible(next.composerChip))
    void loadSettings()
    return stop
  }, [])

  // Issue #7：胶囊只反映码道自己的账号余额，切到别的 provider 时应隐藏。
  // `undefined` = 还读不到模型选择（旧版 DSH / 服务未就绪），按旧行为照常显示。
  const [onMadao, setOnMadao] = useState<boolean | undefined>(undefined)
  useEffect(() => {
    if (!sessionId) return
    return observeSelection(sessionId, (provider) => setOnMadao(selectionIsMadao(provider)))
  }, [sessionId])

  // 推理等级记忆：订阅本会话的模型选择折叠（切走再切回时回填上次显式选过的等级）。
  useEffect(() => {
    if (!sessionId) return
    return observeEfforts(sessionId)
  }, [sessionId])

  const [accounts, setAccounts] = useState<StatusAccount[]>([])
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const boxRef = useRef<HTMLDivElement>(null)

  const refresh = useCallback(async () => {
    try {
      const r = await bridgeJson<{ accounts: StatusAccount[] }>('/accounts/status', 20_000)
      setAccounts(r.accounts ?? [])
    } catch {
      // 桥接离线时保留上一次的值，不闪现错误界面
    }
  }, [])

  const refreshDetails = useCallback(async () => {
    try {
      const r = await bridgeJson<{ accounts: Array<StatusAccount & { id: string }> }>(
        '/accounts/overview?credit=1&roles=1&checkin=0',
        45_000,
      )
      const byId = new Map((r.accounts ?? []).map((a) => [a.id, a]))
      setAccounts((prev) => prev.map((a) => {
        const d = byId.get(a.id)
        if (!d) return a
        return { ...a, credit: d.credit, creditExpiry: d.creditExpiry, roles: d.roles }
      }))
    } catch {
      // 额度接口失败时保留已有缓存，其他账号不受影响
    }
  }, [])

  useEffect(() => {
    void refresh()
    const timer = setInterval(() => { void refresh() }, 30_000)
    return () => clearInterval(timer)
  }, [refresh])

  useEffect(() => {
    if (!open) return
    void (async () => {
      await refresh()
      await refreshDetails()
    })()
    const onDown = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [open, refresh, refreshDetails])

  const testOne = useCallback(async (id: string) => {
    setBusy(true); setMessage(null)
    try {
      const r = await bridgeJson<any>(`/diag/test?account=${encodeURIComponent(id)}`, 90_000)
      setMessage(r.ok ? '测试通过' : `测试失败：${r.message ?? ''}`)
      await refresh()
    } catch (e) {
      setMessage(`测试失败：${String((e as Error)?.message ?? e)}`)
    } finally { setBusy(false) }
  }, [refresh])

  // Issue #7：设置开关关闭，或当前模型不属于码道路由时，不渲染胶囊。
  // `onMadao === undefined` 表示读不到模型选择，此时保持旧行为（照常显示）。
  if (!visible || onMadao === false) return null

  return (
    <div ref={boxRef} style={{ position: 'relative', display: 'inline-flex' }}>
      <button style={S.chip} onClick={() => setOpen((v) => !v)} title="码道账号状态">
        {accounts.length === 0 ? (
          <><span style={S.dot('#81858c')} />{t('chip.idle')} · 未配置</>
        ) : accounts.map((a) => (
          <span key={a.id} style={S.item} title={`${a.remark}：${stateText(a)}${a.status?.message ? ` · ${a.status.message}` : ''}`}>
            <span style={S.dot(colorOf(a))} />
            <span>{a.remark}</span>
            {a.credit && <span style={S.mini}>{fmtCredit(a.credit.remain)}</span>}
          </span>
        ))}
      </button>

      {open && (
        <div style={S.pop}>
          <div style={S.head}><b>码道账号</b><span style={{ opacity: .6 }}>{accounts.length} 个已设置</span></div>
          {accounts.length === 0 && <div style={S.hint}>尚未配置账号，请在设置页“账号”中新增。</div>}
          {accounts.map((a) => (
            <div key={a.id} style={S.row}>
              <span style={S.dot(colorOf(a))} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontFamily: 'monospace', fontSize: 12 }}>{a.remark}</div>
                <div style={S.sub}>
                  {stateText(a)} · STS {a.stsExpiresAt ?? a.status?.stsExpiresAt ? fmtTime(a.stsExpiresAt ?? a.status?.stsExpiresAt) : '未换取'}
                </div>
                {a.roles?.length ? <div style={S.sub}>{a.roles.join(', ')}</div> : null}
                {a.lastCheckin?.lastResult && <div style={S.sub}>签到：{a.lastCheckin.lastResult}{a.lastCheckin.lastMessage ? ` · ${a.lastCheckin.lastMessage}` : ''}</div>}
                {a.status?.message && <div style={S.sub}>{a.status.message}</div>}

                <div style={S.credit}>
                  <div style={S.creditTitle}>积分额度</div>
                  {a.credit ? (
                    <>
                      <div style={S.big}>
                        {fmtCredit(a.credit.remain)}
                        <span style={S.bigUnit}> / {fmtCredit(a.credit.total)}</span>
                      </div>
                      <div style={S.kv}>
                        <span style={S.k}>已用</span>
                        <span style={S.mono}>{fmtCredit(a.credit.used)}</span>
                        {a.credit.bonus ? (
                          <>
                            <span style={S.k}>赠送余额</span>
                            <span style={S.mono}>{fmtCredit(a.credit.bonus.remain)}</span>
                          </>
                        ) : null}
                        {a.credit.basic ? (
                          <>
                            <span style={S.k}>基础余额</span>
                            <span style={S.mono}>{fmtCredit(a.credit.basic.remain)}</span>
                          </>
                        ) : null}
                      </div>
                    </>
                  ) : (
                    <div style={S.hint}>额度接口未返回，稍后点刷新重试</div>
                  )}
                </div>
              </div>
              <button style={S.miniBtn} disabled={busy} onClick={() => void testOne(a.id)}>测试并刷新额度</button>
            </div>
          ))}
          {message && <div style={S.msg}>{message}</div>}
          <div style={S.foot}>
            <button style={S.miniBtn} onClick={() => { void refresh(); void refreshDetails() }}>刷新状态</button>
          </div>
        </div>
      )}
    </div>
  )
}

const S = {
  chip: { display: 'inline-flex', alignItems: 'center', gap: 8, height: 28, padding: '0 9px', borderRadius: 14, border: '1px solid var(--dsw-alias-border-l2, rgba(0,0,0,.1))', background: 'transparent', color: 'var(--dsw-alias-label-primary, #0f1115)', fontSize: 12, cursor: 'pointer', maxWidth: 520, overflow: 'hidden' } as const,
  item: { display: 'inline-flex', alignItems: 'center', gap: 4, whiteSpace: 'nowrap' as const, fontFamily: 'monospace', fontSize: 11 },
  mini: { marginLeft: 2, paddingLeft: 6, borderLeft: '1px solid var(--dsw-alias-border-l2, rgba(0,0,0,.1))', fontFamily: 'monospace', fontSize: 10, color: 'var(--dsw-alias-label-secondary, #61666b)' } as const,
  dot: (c: string) => ({ width: 7, height: 7, borderRadius: '50%', background: c, flex: '0 0 auto' }) as const,
  pop: { position: 'absolute' as const, bottom: '100%', left: 0, marginBottom: 8, width: 340, maxHeight: 360, overflow: 'auto' as const, padding: 10, borderRadius: 8, border: '1px solid var(--dsw-alias-border-l2, rgba(0,0,0,.1))', background: 'var(--dsw-alias-bg-layer-2, #f4f5f7)', color: 'var(--dsw-alias-label-primary, #0f1115)', boxShadow: '0 8px 24px rgba(0,0,0,.18)', zIndex: 50 },
  head: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontWeight: 600, fontSize: 12, marginBottom: 8 } as const,
  row: { display: 'flex', gap: 8, alignItems: 'flex-start', padding: '7px 0', borderTop: '1px solid var(--dsw-alias-border-l2, rgba(0,0,0,.1))' } as const,
  sub: { fontSize: 11, color: 'var(--dsw-alias-label-secondary, #61666b)', wordBreak: 'break-all' as const },
  hint: { fontSize: 11, color: 'var(--dsw-alias-label-secondary, #61666b)', lineHeight: 1.6 },
  miniBtn: { padding: '2px 7px', borderRadius: 5, border: '1px solid var(--dsw-alias-border-l2, rgba(0,0,0,.1))', background: 'transparent', color: 'inherit', fontSize: 11, cursor: 'pointer', flex: '0 0 auto' } as const,
  msg: { fontSize: 11, marginTop: 6, color: 'var(--dsw-alias-label-secondary, #61666b)' },
  foot: { display: 'flex', justifyContent: 'flex-end', marginTop: 8 } as const,
  credit: { marginTop: 8, paddingTop: 8, borderTop: '1px solid var(--dsw-alias-border-l2, rgba(0,0,0,.1))' } as const,
  creditTitle: { fontSize: 11, fontWeight: 600, marginBottom: 4 } as const,
  big: { fontSize: 22, fontWeight: 600, fontVariantNumeric: 'tabular-nums', marginBottom: 5 } as const,
  bigUnit: { fontSize: 12, fontWeight: 400, opacity: .55 } as const,
  kv: { display: 'grid', gridTemplateColumns: 'auto 1fr', gap: '3px 10px', alignItems: 'center' } as const,
  k: { opacity: .6, fontSize: 11 } as const,
  mono: { fontFamily: 'monospace', fontSize: 11 } as const,
}
