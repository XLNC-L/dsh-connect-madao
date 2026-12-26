/**
 * 多账号设置面板。
 *
 * 账号页：备注名/登录状态/STS 到期/签到计划/最近结果 + 就地编辑。
 * 界面页：输入框胶囊显隐 + 本地桥接 IP/端口/API Key。
 * 模型页：按账号分别开关模型。
 * 日志页：只读查看现有 chat.log 尾部。
 */
import { useCallback, useEffect, useMemo, useState } from 'react'

import { bridgeJson, bridgePost } from './bridge.ts'
import {
  SOURCE_LABELS,
  expiryColor,
  plainCredit,
  temporarySourceText,
  type CreditExpiry,
  type CreditInfo,
} from './credit-format.ts'
import { getSettings, loadSettings, saveSettings, subscribeSettings, type SettingsPayload } from './settings.ts'

interface AccountRow {
  id: string
  remark: string
  enabled: boolean
  source: 'aksk' | 'env' | 'codearts'
  status: { state: string; at?: number; message?: string; stsExpiresAt?: number | null }
  stsExpiresAt?: number | null
  temporary?: boolean
  expiresAtMs?: number | null
  credit?: CreditInfo
  creditExpiry?: CreditExpiry
  creditError?: string
  currentCheckin?: CheckinState
  checkinError?: string
  checkin: {
    enabled: boolean
    baseTime: string
    jitterMinutes: number
    nextRunAt?: number | null
    lastRunAt?: number | null
    lastResultAt?: number | null
    lastResult?: string | null
    lastMessage?: string | null
    lastAmount?: number | null
  }
  modelPrefs?: { disabled?: string[] }
}

interface BridgeConfig { host: string; port: number; apiKey: string }
interface ModelRow { id: string; name: string; disabled: boolean; fullId: string; displayName: string; context?: number; maxOutput?: number; ratio?: string; supportsImages?: boolean; strengths?: string[]; description?: string }

interface CheckinState {
  ok: boolean
  available: boolean
  status?: string | null
  claimable?: boolean
  pendingAmount?: number
  amount?: number
  reason?: string
}

interface TestStep {
  name: string
  ok: boolean
  detail?: string
  ms?: number
}

interface TestResult {
  ok: boolean
  message?: string
  steps: TestStep[]
}

type DiagState = 'idle' | 'run' | 'ok' | 'fail'
interface DiagResult {
  credentials: DiagState
  sts: DiagState
  handshake: DiagState
  models: DiagState
  chat: DiagState
}

const IDLE_DIAG: DiagResult = { credentials: 'idle', sts: 'idle', handshake: 'idle', models: 'idle', chat: 'idle' }
const RUNNING_DIAG: DiagResult = { credentials: 'run', sts: 'run', handshake: 'run', models: 'run', chat: 'run' }

function diagColor(s: DiagState): string {
  if (s === 'ok') return '#2ea043'
  if (s === 'fail') return '#d1242f'
  if (s === 'run') return '#b08800'
  return 'var(--dsw-alias-label-tertiary, #81858c)'
}

interface EditState {
  id?: string
  remark: string
  ak: string
  sk: string
  enabled: boolean
  checkinEnabled: boolean
  baseTime: string
  jitterMinutes: number
}

const S = {
  root: { border: '1px solid var(--dsw-alias-border-l2, rgba(0,0,0,.1))', borderRadius: 10, padding: 16, fontFamily: 'inherit', fontSize: 13, color: 'var(--dsw-alias-label-primary, #0f1115)' } as const,
  header: { display: 'flex', alignItems: 'flex-start', gap: 12, marginBottom: 14 } as const,
  logo: { width: 32, height: 32, borderRadius: 8, background: 'linear-gradient(135deg,#c7000b,#ff6a00)', flex: '0 0 auto', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#fff', fontWeight: 700, fontSize: 15 } as const,
  title: { fontSize: 15, fontWeight: 600, margin: 0 } as const,
  sub: { fontSize: 12, color: 'var(--dsw-alias-label-secondary, #61666b)', margin: '3px 0 0' } as const,
  tabs: { display: 'flex', gap: 4, borderBottom: '1px solid var(--dsw-alias-border-l2, rgba(0,0,0,.1))', marginBottom: 14, flexWrap: 'wrap' as const },
  tab: (active: boolean) => ({ padding: '7px 12px', cursor: 'pointer', background: 'transparent', border: 'none', borderBottom: active ? '2px solid #c7000b' : '2px solid transparent', color: active ? 'var(--dsw-alias-label-primary, #0f1115)' : 'var(--dsw-alias-label-secondary, #61666b)', fontWeight: active ? 600 : 400, fontSize: 13, fontFamily: 'inherit' }) as const,
  hint: { fontSize: 12, color: 'var(--dsw-alias-label-secondary, #61666b)', lineHeight: 1.6, margin: '0 0 12px' } as const,
  section: { marginTop: 14, paddingTop: 12, borderTop: '1px solid var(--dsw-alias-border-l2, rgba(0,0,0,.1))' } as const,
  sectionTitle: { fontWeight: 600, fontSize: 12, marginBottom: 8 } as const,
  table: { width: '100%', borderCollapse: 'collapse' as const, fontSize: 12 },
  th: { textAlign: 'left' as const, padding: '7px 6px', borderBottom: '1px solid var(--dsw-alias-border-l2, rgba(0,0,0,.1))', color: 'var(--dsw-alias-label-secondary, #61666b)', fontWeight: 500, whiteSpace: 'nowrap' as const },
  td: { padding: '7px 6px', borderBottom: '1px solid var(--dsw-alias-border-l2, rgba(0,0,0,.1))', verticalAlign: 'top' as const },
  input: { width: '100%', padding: '7px 9px', borderRadius: 6, border: '1px solid var(--dsw-alias-border-l2, rgba(0,0,0,.1))', background: 'var(--dsw-alias-bg-layer-2, #f4f5f7)', color: 'var(--dsw-alias-label-primary, #0f1115)', fontFamily: 'monospace', fontSize: 12, boxSizing: 'border-box' as const },
  label: { display: 'block', marginBottom: 4, fontSize: 11, color: 'var(--dsw-alias-label-secondary, #61666b)' } as const,
  row: { display: 'flex', gap: 8, alignItems: 'center', marginTop: 8, flexWrap: 'wrap' as const },
  btn: (primary: boolean) => ({ padding: '5px 10px', borderRadius: 6, cursor: 'pointer', border: primary ? 'none' : '1px solid var(--dsw-alias-border-l2, rgba(0,0,0,.1))', background: primary ? '#c7000b' : 'transparent', color: primary ? '#fff' : 'var(--dsw-alias-label-primary, #0f1115)', fontSize: 12, fontFamily: 'inherit' }) as const,
  badge: (ok: boolean, warn = false) => ({ display: 'inline-block', padding: '1px 7px', borderRadius: 10, fontSize: 11, background: ok ? 'rgba(46,160,67,.15)' : warn ? 'rgba(210,153,34,.18)' : 'rgba(209,36,47,.15)', color: ok ? '#2ea043' : warn ? '#b08800' : '#d1242f' }) as const,
  pre: { maxHeight: 360, overflow: 'auto' as const, background: 'var(--dsw-alias-bg-layer-2, #f4f5f7)', borderRadius: 6, padding: 10, fontSize: 11, fontFamily: 'monospace', whiteSpace: 'pre-wrap' as const, wordBreak: 'break-all' as const, margin: 0 },
  error: { color: 'var(--dsw-alias-state-error-primary, #d1242f)', fontSize: 12, marginTop: 8 } as const,
  notice: { color: 'var(--dsw-alias-state-success-primary, #2ea043)', fontSize: 12, marginTop: 8 } as const,
}

function fmtTime(ms: number | null | undefined): string {
  if (!ms) return '—'
  const d = new Date(ms)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

function stsText(a: AccountRow): string {
  const expires = a.stsExpiresAt ?? a.status?.stsExpiresAt ?? null
  if (!expires) return 'provided'
  const left = Math.max(0, Math.round((expires - Date.now()) / 1000))
  return `${new Date(expires).toLocaleString()} · 剩 ${left}s`
}

function checkinStatusText(c: CheckinState | undefined, error?: string): string {
  if (!c) return error ? '签到状态暂时查询不到' : '—'
  if (c.available === false) return c.reason ?? '签到状态暂时查询不到'
  if (c.status === 'CLAIMED' || c.status === 'CONFIRMED' || c.status === 'CONSUMED') {
    return `今日已签到，+${c.amount ?? 100} 积分已到账`
  }
  if (c.claimable) return `可领取 ${c.pendingAmount ?? 100} 积分`
  return '暂无可领取的签到奖励'
}

function testSummary(r: TestResult): string {
  if (r.ok) return `连接正常 · ${r.steps.length} 步全通`
  const bad = r.steps.find((s) => !s.ok)
  return `连接失败 · ${bad ? `${bad.name}${bad.detail ? `：${bad.detail}` : ''}` : (r.message ?? '未知步骤')}`
}

function creditText(credit: CreditInfo): string {
  return `${plainCredit(credit.remain)} / ${plainCredit(credit.total)}（已用 ${plainCredit(credit.used)}）`
}

function statusText(a: AccountRow): { text: string; ok: boolean; warn: boolean } {
  const s = a.status?.state
  if (!a.enabled) return { text: '已禁用', ok: false, warn: true }
  if (s === 'ok') return { text: '已登录', ok: true, warn: false }
  if (s === 'temporary') return { text: '临时登录态', ok: true, warn: true }
  if (s === 'expired') return { text: '已过期', ok: false, warn: false }
  if (s === 'error') return { text: '错误', ok: false, warn: false }
  return { text: '未验证', ok: false, warn: true }
}

function checkinText(a: AccountRow): string {
  const c = a.checkin
  const plan = `${c.baseTime} ± ${c.jitterMinutes} 分钟${c.enabled ? '' : '（关闭）'}`
  return plan
}

function lastCheckinText(a: AccountRow): string {
  const c = a.checkin
  if (!c.lastResult) return '—'
  const label: Record<string, string> = { claimed: '已领取', already: '今日已领', skip: '跳过', error: '失败' }
  return `${fmtTime(c.lastResultAt)} ${label[c.lastResult] ?? c.lastResult}${c.lastMessage ? ` · ${c.lastMessage}` : ''}`
}

function nextRemarkOf(accounts: AccountRow[]): string {
  const used = new Set(accounts.map((a) => a.remark.toLowerCase()))
  for (let i = 1; ; i++) if (!used.has(`madao${i}`)) return `madao${i}`
}

export interface PanelProps { t: (key: string, vars?: Record<string, unknown>) => string }

type Tab = 'accounts' | 'interface' | 'models' | 'logs' | 'diagnostics' | 'about'

export function CodeArtsPanel({ t }: PanelProps) {
  const [tab, setTab] = useState<Tab>('accounts')
  const [accounts, setAccounts] = useState<AccountRow[]>([])
  const [bridge, setBridge] = useState<BridgeConfig | null>(null)
  const [bridgeDraft, setBridgeDraft] = useState<BridgeConfig | null>(null)
  const [editing, setEditing] = useState<EditState | null>(null)
  const [selected, setSelected] = useState('')
  const [models, setModels] = useState<ModelRow[]>([])
  const [logs, setLogs] = useState<string[]>([])
  const [uiSettings, setUiSettings] = useState<SettingsPayload>(getSettings())
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [testResults, setTestResults] = useState<Record<string, TestResult>>({})
  const [diagByAccount, setDiagByAccount] = useState<Record<string, DiagResult>>({})

  const loadAccounts = useCallback(async (refreshDetails = false) => {
    try {
      const [r, s] = await Promise.all([
        bridgeJson<{ accounts: AccountRow[] }>('/accounts', 20_000),
        bridgeJson<{ bridge?: BridgeConfig; settings?: { composerChip?: boolean } }>('/settings', 15_000),
      ])
      let details = new Map<string, any>()
      try {
        const overview = await bridgeJson<{ accounts: any[] }>(
          `/accounts/overview?credit=1&roles=0&checkin=1${refreshDetails ? '&refresh=1' : ''}`,
          45_000,
        )
        details = new Map((overview.accounts ?? []).map((a) => [a.id, a]))
      } catch (e) {
        setError(`读取积分与签到详情失败：${String((e as Error)?.message ?? e)}`)
      }
      const list = (r.accounts ?? []).map((a) => {
        const d = details.get(a.id)
        if (!d) return a
        return {
          ...a,
          temporary: d.temporary,
          expiresAtMs: d.expiresAtMs,
          credit: d.credit,
          creditExpiry: d.creditExpiry,
          creditError: d.creditError,
          currentCheckin: d.checkin,
          checkinError: d.checkinError,
        }
      })
      setAccounts(list)
      if (s.bridge) { setBridge(s.bridge); setBridgeDraft(s.bridge) }
      if (typeof s.settings?.composerChip === 'boolean') setUiSettings((u) => ({ ...u, composerChip: s.settings!.composerChip! }))
      setSelected((cur) => (cur && list.some((a) => a.id === cur) ? cur : list[0]?.id ?? ''))
    } catch (e) {
      setError(`读取账号失败：${String((e as Error)?.message ?? e)}`)
    }
  }, [])

  const loadModels = useCallback(async (id: string) => {
    if (!id) { setModels([]); return }
    try {
      const r = await bridgeJson<{ models: ModelRow[] }>(`/accounts/models?id=${encodeURIComponent(id)}`, 20_000)
      setModels(r.models ?? [])
    } catch (e) {
      setError(`读取模型失败：${String((e as Error)?.message ?? e)}`)
    }
  }, [])

  const loadLogs = useCallback(async (id: string) => {
    try {
      const r = await bridgeJson<{ lines: string[] }>(`/logs?limit=300${id ? `&account=${encodeURIComponent(id)}` : ''}`, 15_000)
      setLogs(r.lines ?? [])
    } catch (e) {
      setError(`读取日志失败：${String((e as Error)?.message ?? e)}`)
    }
  }, [])

  useEffect(() => { void loadAccounts() }, [loadAccounts])
  useEffect(() => { if (tab === 'models') void loadModels(selected) }, [tab, selected, loadModels])
  useEffect(() => { if (tab === 'logs') void loadLogs(selected) }, [tab, selected, loadLogs])

  useEffect(() => {
    const stop = subscribeSettings((next) => setUiSettings(next))
    void loadSettings()
    return stop
  }, [])

  const run = useCallback(async (fn: () => Promise<void>) => {
    if (busy) return
    setBusy(true); setError(null); setNotice(null)
    try { await fn() } catch (e) { setError(String((e as Error)?.message ?? e)) }
    finally { setBusy(false) }
  }, [busy])

  const startCreate = () => {
    setError(null); setNotice(null)
    setEditing({ remark: nextRemarkOf(accounts), ak: '', sk: '', enabled: true, checkinEnabled: false, baseTime: '09:00', jitterMinutes: 120 })
  }

  const startEdit = (a: AccountRow) => {
    setError(null); setNotice(null)
    setEditing({ id: a.id, remark: a.remark, ak: '', sk: '', enabled: a.enabled, checkinEnabled: a.checkin.enabled, baseTime: a.checkin.baseTime, jitterMinutes: a.checkin.jitterMinutes })
  }

  const saveEditing = () => run(async () => {
    if (!editing) return
    const checkin = { enabled: editing.checkinEnabled, baseTime: editing.baseTime, jitterMinutes: Number(editing.jitterMinutes) }
    if (editing.id) {
      const r = await bridgePost<{ ok: boolean; account: AccountRow }>('/accounts/update', {
        id: editing.id, remark: editing.remark.trim(), enabled: editing.enabled, checkin,
        ...(editing.ak.trim() || editing.sk.trim() ? { ak: editing.ak.trim(), sk: editing.sk.trim() } : {}),
      }, 30_000)
      setEditing(null)
      setNotice(r.account?.id !== editing.id ? 'AK/SK 已更换：已生成新账号，旧账号的模型/会话引用失效' : '账号已保存')
    } else {
      await bridgePost('/accounts', { remark: editing.remark.trim(), ak: editing.ak.trim(), sk: editing.sk.trim(), enabled: editing.enabled, checkin }, 30_000)
      setEditing(null)
      setNotice('账号已新增')
    }
    await loadAccounts()
  })

  const toggleAccount = (a: AccountRow) => run(async () => {
    await bridgePost('/accounts/update', { id: a.id, enabled: !a.enabled }, 15_000)
    await loadAccounts()
  })

  const deleteAccount = (a: AccountRow) => run(async () => {
    if (typeof window !== 'undefined' && !window.confirm(`确认删除账号 ${a.remark}？其凭证、模型与会话引用将失效。`)) return
    await bridgePost('/accounts/delete', { id: a.id }, 15_000)
    await loadAccounts()
  })

  const testAccount = (a: AccountRow) => run(async () => {
    const r = await bridgePost<any>('/accounts/test', { id: a.id }, 90_000)
    const result: TestResult = {
      ok: r.ok === true,
      message: r.message,
      steps: Array.isArray(r.steps) ? r.steps : [],
    }
    setTestResults((prev) => ({ ...prev, [a.id]: result }))
    setNotice(`${a.remark}：${testSummary(result)}`)
    await loadAccounts()
  })

  const checkinAccount = (a: AccountRow) => run(async () => {
    const r = await bridgePost<any>('/accounts/checkin', { id: a.id }, 60_000)
    setNotice(r.claimed ? `${a.remark}：已签到` : `${a.remark}：${r.reason ?? '今日无需签到'}`)
    await loadAccounts()
  })

  const checkinAll = (a: AccountRow) => run(async () => {
    const r = await bridgePost<any>('/diag/checkin/all', { id: a.id }, 120_000)
    const got = r.claimed?.length ?? 0
    setNotice(got > 0 ? `${a.remark}：已领取 ${got} 项活动` : `${a.remark}：没有可领的活动`)
    await loadAccounts()
  })

  const toggleAutoCheckin = (a: AccountRow) => run(async () => {
    await bridgePost('/accounts/update', {
      id: a.id,
      checkin: { ...a.checkin, enabled: !a.checkin.enabled },
    }, 20_000)
    await loadAccounts()
  })

  const toggleModel = (m: ModelRow) => run(async () => {
    await bridgePost('/models/toggle', { accountId: selected, upstreamId: m.id, enabled: m.disabled }, 15_000)
    await loadModels(selected)
  })

  const refreshModels = () => run(async () => {
    const r = await bridgePost<any>('/models/refresh', {}, 120_000)
    setNotice(r.message ?? '已从上游刷新模型目录')
    await loadAccounts()
    await loadModels(selected)
  })

  const saveBridge = () => run(async () => {
    if (!bridgeDraft) return
    const r = await bridgePost<any>('/settings', { bridge: bridgeDraft }, 30_000)
    if (r.bridge?.message) setNotice(r.bridge.message)
    else setNotice(`桥接已切换到 ${r.bridge?.actualHost ?? bridgeDraft.host}:${r.bridge?.actualPort ?? bridgeDraft.port}`)
    await loadAccounts()
  })

  const toggleChip = (next: boolean) => run(async () => {
    await saveSettings({ composerChip: next })
    setUiSettings({ ...getSettings(), composerChip: next })
  })

  const runDiag = () => run(async () => {
    if (!selected) return
    const id = selected
    setDiagByAccount((prev) => ({ ...prev, [id]: RUNNING_DIAG }))
    try {
      const r = await bridgeJson<any>(`/diag/test?account=${encodeURIComponent(id)}`, 90_000)
      const steps: TestStep[] = Array.isArray(r.steps) ? r.steps : []
      const byName = (kw: string) => steps.find((s) => s.name.includes(kw))
      const map = (kw: string): DiagState => {
        const s = byName(kw)
        return s ? (s.ok ? 'ok' : 'fail') : 'fail'
      }
      setDiagByAccount((prev) => ({
        ...prev,
        [id]: {
          credentials: map('凭证'),
          sts: map('凭证'),
          handshake: map('协商'),
          models: map('模型'),
          chat: r.ok ? 'ok' : 'fail',
        },
      }))
      setNotice(r.ok ? '测试通过' : `测试失败：${r.message ?? ''}`)
    } catch (e) {
      setDiagByAccount((prev) => ({
        ...prev,
        [id]: { credentials: 'fail', sts: 'fail', handshake: 'fail', models: 'fail', chat: 'fail' },
      }))
      setNotice(`测试失败：${String((e as Error)?.message ?? e)}`)
    }
  })

  const tabBtn = (id: Tab, label: string) => (
    <button key={id} style={S.tab(tab === id)} onClick={() => setTab(id)}>{label}</button>
  )

  const currentAccount = useMemo(() => accounts.find((a) => a.id === selected), [accounts, selected])
  const diag = diagByAccount[selected] ?? IDLE_DIAG

  return (
    <div style={S.root}>
      <div style={S.header}>
        <div style={S.logo}>码</div>
        <div style={{ flex: 1 }}>
          <h3 style={S.title}>{t('meta.title')}</h3>
          <p style={S.sub}>{t('meta.desc')}</p>
        </div>
      </div>
      <div style={S.tabs}>
        {tabBtn('accounts', '账号')}
        {tabBtn('interface', '界面与桥接')}
        {tabBtn('models', '模型')}
        {tabBtn('logs', '日志')}
        {tabBtn('diagnostics', '诊断')}
        {tabBtn('about', '关于')}
      </div>
      {error && <div style={S.error}>{error}</div>}
      {notice && <div style={S.notice}>{notice}</div>}

      {tab === 'accounts' && (
        <div>
          <p style={S.hint}>多账号仅通过 AK/SK 登录；环境变量与码道登录态各最多保留一个只读特殊账号。备注名默认从 madao1 递增。</p>
          <div style={S.row}>
            <button style={S.btn(true)} onClick={startCreate} disabled={busy}>新增账号</button>
            <button style={S.btn(false)} onClick={() => void loadAccounts(true)} disabled={busy}>刷新</button>
          </div>
          <table style={{ ...S.table, marginTop: 10 }}>
            <thead>
              <tr>
                <th style={S.th}>备注名</th><th style={S.th}>登录状态</th><th style={S.th}>凭证来源</th>
                <th style={S.th}>STS</th><th style={S.th}>积分额度</th><th style={S.th}>签到</th><th style={S.th}>操作</th>
              </tr>
            </thead>
            <tbody>
              {accounts.map((a) => {
                const st = statusText(a)
                const tr = testResults[a.id]
                const sourceKey = a.source === 'aksk' ? 'file' : a.source
                return (
                  <tr key={a.id}>
                    <td style={S.td}><b>{a.remark}</b></td>
                    <td style={S.td} title={a.status?.message}>
                      <span style={S.badge(st.ok, st.warn)}>{st.text}</span>
                      {!a.enabled && <div style={{ fontSize: 10, opacity: .6 }}>已禁用</div>}
                      {tr && (
                        <div style={{ fontSize: 11, marginTop: 4, color: tr.ok ? '#2ea043' : '#d1242f' }}>
                          {testSummary(tr)}
                        </div>
                      )}
                    </td>
                    <td style={S.td}>
                      {([
                        ['env', SOURCE_LABELS.env],
                        ['file', SOURCE_LABELS.aksk],
                        ['codearts', SOURCE_LABELS.codearts],
                      ] as Array<[string, string]>).map(([key, label]) => {
                        const active = key === sourceKey
                        return (
                          <div key={key} style={{ fontSize: 11, opacity: active ? 1 : .45, marginBottom: 2 }}>
                            {label}
                            {active && <span style={{ marginLeft: 5, fontSize: 10, color: '#2ea043', fontWeight: 600 }}>当前</span>}
                            {active && key === 'codearts' && (
                              <div style={{ fontSize: 10, color: a.expiresAtMs && a.expiresAtMs <= Date.now() ? '#d1242f' : '#b08800' }}>
                                {temporarySourceText(a.expiresAtMs)}
                              </div>
                            )}
                          </div>
                        )
                      })}
                      <div style={{ fontSize: 10, opacity: .55 }}>
                        {a.temporary ? '临时凭证，过期后需刷新码道登录态' : '永久凭证，由插件自动换取并续期 STS'}
                      </div>
                    </td>
                    <td style={S.td}>{stsText(a)}</td>
                    <td style={S.td}>
                      {a.credit ? (
                        <div>{creditText(a.credit)}</div>
                      ) : (
                        <div style={{ opacity: .6 }}>{a.creditError ? '额度接口未返回，稍后刷新重试' : '—'}</div>
                      )}
                      {a.creditExpiry && (
                        <div style={{ fontSize: 11, marginTop: 3, color: expiryColor(a.creditExpiry.level) }}>
                          {a.creditExpiry.message}
                        </div>
                      )}
                    </td>
                    <td style={S.td}>
                      <div>{checkinStatusText(a.currentCheckin, a.checkinError)}</div>
                      <div style={{ fontSize: 10, opacity: .6, marginTop: 3 }}>{checkinText(a)}</div>
                      <div style={{ fontSize: 10, opacity: .6 }}>{lastCheckinText(a)}</div>
                      <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 10, marginTop: 4 }}>
                        <input type="checkbox" checked={a.checkin.enabled} onChange={() => void toggleAutoCheckin(a)} disabled={busy} />
                        自动签到
                      </label>
                    </td>
                    <td style={S.td}>
                      <div style={S.row}>
                        <button style={S.btn(false)} onClick={() => void testAccount(a)} disabled={busy}>测试</button>
                        <button style={S.btn(false)} onClick={() => void checkinAccount(a)} disabled={busy}>领取</button>
                        <button style={S.btn(false)} onClick={() => void checkinAll(a)} disabled={busy}>领全部</button>
                        <button style={S.btn(false)} onClick={() => void toggleAccount(a)} disabled={busy}>{a.enabled ? '禁用' : '启用'}</button>
                        <button style={S.btn(false)} onClick={() => startEdit(a)}>编辑</button>
                        <button style={S.btn(false)} onClick={() => void deleteAccount(a)} disabled={busy}>删除</button>
                      </div>
                    </td>
                  </tr>
                )
              })}
              {accounts.length === 0 && <tr><td style={S.td} colSpan={7}>还没有账号，点“新增账号”。</td></tr>}
            </tbody>
          </table>

          {editing && (
            <div style={S.section}>
              <div style={S.sectionTitle}>{editing.id ? `编辑 ${editing.remark}` : '新增账号'}</div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 10 }}>
                <div><label style={S.label}>备注名（英文字母/数字，1–16 位）</label><input style={S.input} value={editing.remark} onChange={(e) => setEditing({ ...editing, remark: e.target.value })} /></div>
                <div><label style={S.label}>启用</label><label><input type="checkbox" checked={editing.enabled} onChange={(e) => setEditing({ ...editing, enabled: e.target.checked })} /> 启用该账号</label></div>
                <div><label style={S.label}>Access Key ID {editing.id ? '（留空保留，填写即生成新账号）' : ''}</label><input style={S.input} value={editing.ak} onChange={(e) => setEditing({ ...editing, ak: e.target.value })} /></div>
                <div><label style={S.label}>Secret Access Key</label><input style={S.input} type="password" value={editing.sk} onChange={(e) => setEditing({ ...editing, sk: e.target.value })} /></div>
                <div><label style={S.label}>签到基准时间 HH:MM</label><input style={S.input} value={editing.baseTime} onChange={(e) => setEditing({ ...editing, baseTime: e.target.value })} /></div>
                <div><label style={S.label}>波动范围 ± 分钟（0–720）</label><input style={S.input} type="number" min={0} max={720} value={editing.jitterMinutes} onChange={(e) => setEditing({ ...editing, jitterMinutes: Number(e.target.value) })} /></div>
              </div>
              <div style={S.row}>
                <label><input type="checkbox" checked={editing.checkinEnabled} onChange={(e) => setEditing({ ...editing, checkinEnabled: e.target.checked })} /> 开启该账号自动签到</label>
              </div>
              <div style={S.row}>
                <button style={S.btn(true)} onClick={() => void saveEditing()} disabled={busy}>保存</button>
                <button style={S.btn(false)} onClick={() => setEditing(null)} disabled={busy}>取消</button>
              </div>
            </div>
          )}
        </div>
      )}

      {tab === 'interface' && (
        <div>
          <div style={S.section}>
            <div style={S.sectionTitle}>输入框状态胶囊</div>
            <div style={S.row}>
              <label><input type="checkbox" checked={uiSettings.composerChip} onChange={(e) => void toggleChip(e.target.checked)} /> 显示输入框“码道”状态胶囊（同时显示所有已设置账号）</label>
            </div>
          </div>
          <div style={S.section}>
            <div style={S.sectionTitle}>本地桥接服务</div>
            <p style={S.hint}>默认 127.0.0.1:8765。保存后立即重绑定，无需重启 DSH；若端口被占用会自动尝试下一个端口，并提示当前实际端口和修改建议。</p>
            {bridgeDraft && (
              <>
                <div style={{ display: 'grid', gridTemplateColumns: '1.5fr .7fr 1.5fr', gap: 10 }}>
                  <div><label style={S.label}>监听 IP</label><input style={S.input} value={bridgeDraft.host} onChange={(e) => setBridgeDraft({ ...bridgeDraft, host: e.target.value })} /></div>
                  <div><label style={S.label}>端口</label><input style={S.input} type="number" min={1} max={65535} value={bridgeDraft.port} onChange={(e) => setBridgeDraft({ ...bridgeDraft, port: Number(e.target.value) })} /></div>
                  <div><label style={S.label}>桥接 API Key</label><input style={S.input} value={bridgeDraft.apiKey} onChange={(e) => setBridgeDraft({ ...bridgeDraft, apiKey: e.target.value })} /></div>
                </div>
                <div style={S.row}>
                  <button style={S.btn(true)} onClick={() => void saveBridge()} disabled={busy}>保存并应用</button>
                  {bridge && <span style={{ fontSize: 11, opacity: .7 }}>当前生效：{bridge.host}:{bridge.port}</span>}
                </div>
                {bridge && bridge.host !== '127.0.0.1' && bridge.host !== '::1' && <p style={{ ...S.hint, color: '#b08800' }}>安全提示：监听非回环地址后，任何能访问该 IP 且知道 API Key 的客户端都可以调用对话与管理接口。请使用强 API Key 并限制网络可达性。</p>}
              </>
            )}
          </div>
        </div>
      )}

      {tab === 'models' && (
        <div>
          <p style={S.hint}>每个账号有各自完整模型目录（N 账号 × M 模型）；显示名为“原名-备注名”，此处按账号分别开启/关闭。当前账号共 {models.length} 个模型。</p>
          <div style={S.row}>
            <label style={S.label}>账号</label>
            <select style={{ ...S.input, width: 240 }} value={selected} onChange={(e) => setSelected(e.target.value)}>
              {accounts.map((a) => <option key={a.id} value={a.id}>{a.remark}{a.enabled ? '' : '（已禁用）'}</option>)}
            </select>
            <button style={S.btn(false)} onClick={() => void loadModels(selected)} disabled={busy}>刷新</button>
            <button style={S.btn(true)} onClick={() => void refreshModels()} disabled={busy}>从上游刷新模型</button>
          </div>
          <table style={{ ...S.table, marginTop: 10 }}>
            <thead><tr><th style={S.th}>启用</th><th style={S.th}>显示名</th><th style={S.th}>model_id</th><th style={S.th}>上下文</th><th style={S.th}>最大输出</th><th style={S.th} title="相对基准价格的消耗倍率，越低越省">倍率</th><th style={S.th} title="码道网关是否为该模型开放图片输入。注意：桥接目前只转发文本，图片会在请求构造阶段被丢弃，因此现在不能真的发图。">👁</th><th style={S.th} title="该模型在码道侧可选的思考强度。注意：网关的 chat 接口不透传强度参数（实测各种字段名与 model 变体均被忽略），因此这里的档位目前只影响 DSH 侧展示，不会改变上游行为。">思考</th></tr></thead>
            <tbody>
              {models.map((m) => (
                <tr key={m.fullId}>
                  <td style={S.td}><input type="checkbox" checked={!m.disabled} onChange={() => void toggleModel(m)} disabled={busy} /></td>
                  <td style={S.td} title={m.description ?? undefined}>{m.displayName}</td>
                  <td style={{ ...S.td, fontFamily: 'monospace', fontSize: 11 }}>{m.id}</td>
                  <td style={S.td}>{(m.context ?? 0).toLocaleString()}</td>
                  <td style={S.td}>{(m.maxOutput ?? 0).toLocaleString()}</td>
                  <td style={S.td}>{m.ratio ?? '—'}</td>
                  <td style={S.td} title={m.supportsImages ? '网关支持图片输入（桥接暂只转发文本）' : '网关不支持图片输入'}>
                    {m.supportsImages ? '👁' : <span style={{ color: 'var(--dsw-alias-label-secondary, #61666b)' }}>—</span>}
                  </td>
                  <td style={{ ...S.td, fontSize: 11, opacity: m.strengths?.length ? 1 : 0.25 }}>
                    {m.strengths?.length ? m.strengths.join(' / ') : '—'}
                  </td>
                </tr>
              ))}
              {models.length === 0 && <tr><td style={S.td} colSpan={8}>该账号暂无模型（可能未登录或尚未刷新）。</td></tr>}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'logs' && (
        <div>
          <p style={S.hint}>只读查看现有 chat.log 末尾（最多 300 行）；日志仍按原有方案写入 ~/.dsh-connect-madao/chat.log，按账号过滤。</p>
          <div style={S.row}>
            <label style={S.label}>账号</label>
            <select style={{ ...S.input, width: 240 }} value={selected} onChange={(e) => setSelected(e.target.value)}>
              <option value="">全部</option>
              {accounts.map((a) => <option key={a.id} value={a.id}>{a.remark}</option>)}
            </select>
            <button style={S.btn(false)} onClick={() => void loadLogs(selected)} disabled={busy}>刷新</button>
          </div>
          <pre style={{ ...S.pre, marginTop: 10 }}>{logs.join('\n') || '暂无日志'}</pre>
        </div>
      )}

      {tab === 'diagnostics' && (
        <div>
          <p style={S.hint}>对选中账号运行完整自检。</p>
          <div style={S.row}>
            <label style={S.label}>账号</label>
            <select style={{ ...S.input, width: 240 }} value={selected} onChange={(e) => setSelected(e.target.value)}>
              {accounts.map((a) => <option key={a.id} value={a.id}>{a.remark}</option>)}
            </select>
            <button style={S.btn(true)} onClick={() => void runDiag()} disabled={busy}>运行自检</button>
          </div>
          <div style={{ marginTop: 12 }}>
            {([
              ['credentials', '凭证'],
              ['sts', 'STS 换取'],
              ['handshake', '密钥协商'],
              ['models', '模型清单'],
              ['chat', '对话连通'],
            ] as Array<[keyof DiagResult, string]>).map(([key, label]) => (
              <div key={key} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '7px 0', borderBottom: '1px solid var(--dsw-alias-border-l2, rgba(0,0,0,.1))' }}>
                <span style={{ width: 7, height: 7, borderRadius: '50%', background: diagColor(diag[key]) }} />
                <span style={{ flex: 1 }}>{label}</span>
                <span style={{ fontSize: 11, color: 'var(--dsw-alias-label-secondary, #61666b)' }}>
                  {diag[key] === 'ok' ? '✓' : diag[key] === 'fail' ? '✗' : diag[key] === 'run' ? '…' : '—'}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'about' && (
        <div>
          <p style={S.hint}>dsh-connect-madao · 多账号/多模型版本。API Key、账号与模型设置保存在 $DSH_HOME/dsh-connect-madao/state.json；账号凭证按账号单独存储。</p>
          <div style={{ display: 'grid', gridTemplateColumns: 'auto 1fr', gap: '5px 12px', fontSize: 12 }}>
            <span style={{ opacity: .6 }}>协议</span>
            <span>OpenAI Chat Completions 兼容 · /api/v2/chat/completions</span>
            <span style={{ opacity: .6 }}>鉴权</span>
            <span>SDK-HMAC-SHA256（AK + SK + STS）</span>
            <span style={{ opacity: .6 }}>载荷加密</span>
            <span>P-256 ECDH 协商 + SM4-GCM 载荷加密</span>
            <span style={{ opacity: .6 }}>Gateway</span>
            <span style={{ fontFamily: 'monospace', fontSize: 11 }}>snap-access.cn-north-4.myhuaweicloud.com</span>
          </div>
          {currentAccount && <p style={S.hint}>当前账号：{currentAccount.remark}（{currentAccount.id}）</p>}
        </div>
      )}
    </div>
  )
}
