window.__ModuleLoader__.load({
	id: "dsh-connect-madao",
	factory: (require) => {
		var module = { exports: {} };
		var exports = module.exports;
		Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });
// src/client/MultiPanel.tsx
const { useCallback, useEffect, useMemo, useState } = require("react");
// src/client/bridge.ts
var BRIDGE_ROUTE = "api/madao-bridge";
async function bridgeJson(path, timeoutMs = 8e3) {
  return request("GET", path, void 0, timeoutMs);
}
async function bridgePost(path, body, timeoutMs = 15e3) {
  return request("POST", path, body, timeoutMs);
}
async function request(method, path, body, timeoutMs) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const transportFetch = globalThis.__DSH_TRANSPORT__?.fetch ?? globalThis.fetch;
    const res = await transportFetch(BRIDGE_ROUTE, {
      method: "POST",
      mode: "same-origin",
      credentials: "same-origin",
      redirect: "error",
      signal: ctrl.signal,
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ method, path, ...body === void 0 ? {} : { body } })
    });
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new Error(`HTTP ${res.status}${text ? ` ${text.slice(0, 160)}` : ""}`);
    }
    return await res.json();
  } catch (error) {
    if (ctrl.signal.aborted) throw new Error(`Local bridge request timed out after ${timeoutMs} ms`);
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

// src/client/credit-format.ts
function fmtCredit(n) {
  if (typeof n !== "number" || !Number.isFinite(n)) return "\u2014";
  return n.toLocaleString("zh-CN", { maximumFractionDigits: 2 });
}
function plainCredit(n) {
  if (typeof n !== "number" || !Number.isFinite(n)) return "\u2014";
  return String(n);
}
function expiryColor(level) {
  if (level === "urgent" || level === "warn") return "var(--dsw-alias-state-error-primary, #d1242f)";
  if (level === "info") return "var(--dsw-alias-state-warn-primary, #d29922)";
  return void 0;
}
var SOURCE_LABELS = {
  aksk: "\u6C38\u4E45 AK/SK",
  env: "\u73AF\u5883\u53D8\u91CF MADAO_AK / MADAO_SK",
  codearts: "\u7801\u9053\u5BA2\u6237\u7AEF\u767B\u5F55\u6001\uFF08\u96F6\u914D\u7F6E\uFF09"
};
function temporarySourceText(expiresAtMs, now = Date.now()) {
  if (!expiresAtMs) return "\u4E34\u65F6\u51ED\u8BC1";
  const leftMs = expiresAtMs - now;
  const leftMin = Math.round(leftMs / 6e4);
  if (leftMs <= 0) return "\u5DF2\u8FC7\u671F \xB7 \u6253\u5F00\u7801\u9053\u5BA2\u6237\u7AEF\u5237\u65B0\u767B\u5F55\u6001\u540E\u91CD\u8BD5";
  if (leftMs < 6e4) return `\u8FD8\u5269 ${Math.max(0, Math.round(leftMs / 1e3))}s\uFF0C\u5373\u5C06\u8FC7\u671F`;
  if (leftMs <= 10 * 6e4) return `\u8FD8\u5269 ${leftMin} \u5206\u949F \xB7 \u5C3D\u5FEB\u5728\u7801\u9053\u5BA2\u6237\u7AEF\u5237\u65B0\uFF0C\u6216\u6539\u7528\u6C38\u4E45 AK/SK`;
  return `\u4E34\u65F6\uFF0C\u8FD8\u5269 ${leftMin} \u5206\u949F`;
}

// src/client/settings.ts
var CHIP_CACHE_KEY = "dsh-connect-madao:composerChip";
var AUTO_CACHE_KEY = "dsh-connect-madao:autoCheckin";
function readCachedBool(key) {
  try {
    const raw = window.localStorage.getItem(key);
    if (raw === "0") return false;
    if (raw === "1") return true;
  } catch {
  }
  return null;
}
function writeCachedBool(key, value) {
  try {
    window.localStorage.setItem(key, value ? "1" : "0");
  } catch {
  }
}
var current = {
  composerChip: readCachedBool(CHIP_CACHE_KEY) ?? true,
  autoCheckin: readCachedBool(AUTO_CACHE_KEY) ?? false
};
var autoState = null;
var listeners = /* @__PURE__ */ new Set();
function getSettings() {
  return current;
}
function subscribeSettings(listener) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
function emit(next) {
  current = next;
  writeCachedBool(CHIP_CACHE_KEY, next.composerChip);
  writeCachedBool(AUTO_CACHE_KEY, next.autoCheckin);
  for (const listener of [...listeners]) {
    try {
      listener(next);
    } catch {
    }
  }
}
function applyPayload(payload) {
  if (!payload) return;
  const next = { ...current };
  const settings = payload.settings;
  if (settings) {
    if (typeof settings.composerChip === "boolean") next.composerChip = settings.composerChip;
    if (typeof settings.autoCheckin === "boolean") next.autoCheckin = settings.autoCheckin;
  }
  if (payload.autoCheckin && typeof payload.autoCheckin === "object") {
    autoState = payload.autoCheckin;
  }
  emit(next);
}
async function loadSettings() {
  try {
    applyPayload(await bridgeJson("/settings", 8e3));
  } catch {
  }
  return current;
}
async function saveSettings(patch) {
  applyPayload(await bridgePost("/settings", patch, 15e3));
  return current;
}

// src/client/checkin-format.ts
function checkinStatusText(c, error) {
  if (!c) return error ? "\u7B7E\u5230\u72B6\u6001\u6682\u65F6\u67E5\u8BE2\u4E0D\u5230" : "\u2014";
  if (c.available === false) return c.reason ?? "\u7B7E\u5230\u72B6\u6001\u6682\u65F6\u67E5\u8BE2\u4E0D\u5230";
  const daily = c.campaigns?.find((x) => x.campaignId === (c.campaignId ?? 34));
  const reward = c.amount ?? daily?.benefitAmount;
  const benefitText = typeof reward === "number" && Number.isFinite(reward) && reward > 0 ? `+${reward}` : "";
  if (c.status === "CLAIMED" || c.status === "CONFIRMED") {
    return benefitText ? `\u4ECA\u65E5\u5DF2\u7B7E\u5230\uFF0C${benefitText} \u79EF\u5206\u5DF2\u5230\u8D26` : "\u4ECA\u65E5\u5DF2\u7B7E\u5230\uFF0C\u79EF\u5206\u5DF2\u5230\u8D26";
  }
  if (c.status === "CONSUMED") {
    return benefitText ? `\u4ECA\u65E5\u5DF2\u7B7E\u5230\uFF0C${benefitText} \u79EF\u5206\u5DF2\u7528\u5B8C` : "\u4ECA\u65E5\u5DF2\u7B7E\u5230\uFF0C\u79EF\u5206\u5DF2\u7528\u5B8C";
  }
  if (c.claimable) {
    const pending = c.pendingAmount || c.amount || daily?.benefitAmount;
    return pending ? `\u53EF\u9886\u53D6 ${pending} \u79EF\u5206` : "\u53EF\u9886\u53D6\u7B7E\u5230\u5956\u52B1";
  }
  return "\u6682\u65E0\u53EF\u9886\u53D6\u7684\u7B7E\u5230\u5956\u52B1";
}

// src/client/MultiPanel.tsx
const { Fragment, jsx, jsxs } = require("react/jsx-runtime");
var IDLE_DIAG = { credentials: "idle", sts: "idle", handshake: "idle", models: "idle", chat: "idle" };
var RUNNING_DIAG = { credentials: "run", sts: "run", handshake: "run", models: "run", chat: "run" };
function diagColor(s) {
  if (s === "ok") return "#2ea043";
  if (s === "fail") return "#d1242f";
  if (s === "run") return "#b08800";
  return "var(--dsw-alias-label-tertiary, #81858c)";
}
var S = {
  root: { border: "1px solid var(--dsw-alias-border-l2, rgba(0,0,0,.1))", borderRadius: 10, padding: 16, fontFamily: "inherit", fontSize: 13, color: "var(--dsw-alias-label-primary, #0f1115)" },
  header: { display: "flex", alignItems: "flex-start", gap: 12, marginBottom: 14 },
  logo: { width: 32, height: 32, borderRadius: 8, background: "linear-gradient(135deg,#c7000b,#ff6a00)", flex: "0 0 auto", display: "flex", alignItems: "center", justifyContent: "center", color: "#fff", fontWeight: 700, fontSize: 15 },
  title: { fontSize: 15, fontWeight: 600, margin: 0 },
  sub: { fontSize: 12, color: "var(--dsw-alias-label-secondary, #61666b)", margin: "3px 0 0" },
  tabs: { display: "flex", gap: 4, borderBottom: "1px solid var(--dsw-alias-border-l2, rgba(0,0,0,.1))", marginBottom: 14, flexWrap: "wrap" },
  tab: (active) => ({ padding: "7px 12px", cursor: "pointer", background: "transparent", border: "none", borderBottom: active ? "2px solid #c7000b" : "2px solid transparent", color: active ? "var(--dsw-alias-label-primary, #0f1115)" : "var(--dsw-alias-label-secondary, #61666b)", fontWeight: active ? 600 : 400, fontSize: 13, fontFamily: "inherit" }),
  hint: { fontSize: 12, color: "var(--dsw-alias-label-secondary, #61666b)", lineHeight: 1.6, margin: "0 0 12px" },
  section: { marginTop: 14, paddingTop: 12, borderTop: "1px solid var(--dsw-alias-border-l2, rgba(0,0,0,.1))" },
  sectionTitle: { fontWeight: 600, fontSize: 12, marginBottom: 8 },
  table: { width: "100%", borderCollapse: "collapse", fontSize: 12 },
  th: { textAlign: "left", padding: "7px 6px", borderBottom: "1px solid var(--dsw-alias-border-l2, rgba(0,0,0,.1))", color: "var(--dsw-alias-label-secondary, #61666b)", fontWeight: 500, whiteSpace: "nowrap" },
  td: { padding: "7px 6px", borderBottom: "1px solid var(--dsw-alias-border-l2, rgba(0,0,0,.1))", verticalAlign: "top" },
  input: { width: "100%", padding: "7px 9px", borderRadius: 6, border: "1px solid var(--dsw-alias-border-l2, rgba(0,0,0,.1))", background: "var(--dsw-alias-bg-layer-2, #f4f5f7)", color: "var(--dsw-alias-label-primary, #0f1115)", fontFamily: "monospace", fontSize: 12, boxSizing: "border-box" },
  label: { display: "block", marginBottom: 4, fontSize: 11, color: "var(--dsw-alias-label-secondary, #61666b)" },
  row: { display: "flex", gap: 8, alignItems: "center", marginTop: 8, flexWrap: "wrap" },
  btn: (primary) => ({ padding: "5px 10px", borderRadius: 6, cursor: "pointer", border: primary ? "none" : "1px solid var(--dsw-alias-border-l2, rgba(0,0,0,.1))", background: primary ? "#c7000b" : "transparent", color: primary ? "#fff" : "var(--dsw-alias-label-primary, #0f1115)", fontSize: 12, fontFamily: "inherit" }),
  badge: (ok, warn = false) => ({ display: "inline-block", padding: "1px 7px", borderRadius: 10, fontSize: 11, background: ok ? "rgba(46,160,67,.15)" : warn ? "rgba(210,153,34,.18)" : "rgba(209,36,47,.15)", color: ok ? "#2ea043" : warn ? "#b08800" : "#d1242f" }),
  pre: { maxHeight: 360, overflow: "auto", background: "var(--dsw-alias-bg-layer-2, #f4f5f7)", borderRadius: 6, padding: 10, fontSize: 11, fontFamily: "monospace", whiteSpace: "pre-wrap", wordBreak: "break-all", margin: 0 },
  error: { color: "var(--dsw-alias-state-error-primary, #d1242f)", fontSize: 12, marginTop: 8 },
  notice: { color: "var(--dsw-alias-state-success-primary, #2ea043)", fontSize: 12, marginTop: 8 }
};
function fmtTime(ms) {
  if (!ms) return "\u2014";
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}
function stsText(a) {
  const expires = a.stsExpiresAt ?? a.status?.stsExpiresAt ?? null;
  if (!expires) return "provided";
  const left = Math.max(0, Math.round((expires - Date.now()) / 1e3));
  return `${new Date(expires).toLocaleString()} \xB7 \u5269 ${left}s`;
}
function testSummary(r) {
  if (r.ok) return `\u8FDE\u63A5\u6B63\u5E38 \xB7 ${r.steps.length} \u6B65\u5168\u901A`;
  const bad = r.steps.find((s) => !s.ok);
  return `\u8FDE\u63A5\u5931\u8D25 \xB7 ${bad ? `${bad.name}${bad.detail ? `\uFF1A${bad.detail}` : ""}` : r.message ?? "\u672A\u77E5\u6B65\u9AA4"}`;
}
function creditText(credit) {
  return `${plainCredit(credit.remain)} / ${plainCredit(credit.total)}\uFF08\u5DF2\u7528 ${plainCredit(credit.used)}\uFF09`;
}
function statusText(a) {
  const s = a.status?.state;
  if (!a.enabled) return { text: "\u5DF2\u7981\u7528", ok: false, warn: true };
  if (s === "ok") return { text: "\u5DF2\u767B\u5F55", ok: true, warn: false };
  if (s === "temporary") return { text: "\u4E34\u65F6\u767B\u5F55\u6001", ok: true, warn: true };
  if (s === "expired") return { text: "\u5DF2\u8FC7\u671F", ok: false, warn: false };
  if (s === "error") return { text: "\u9519\u8BEF", ok: false, warn: false };
  return { text: "\u672A\u9A8C\u8BC1", ok: false, warn: true };
}
function checkinText(a) {
  const c = a.checkin;
  const plan = `${c.baseTime} \xB1 ${c.jitterMinutes} \u5206\u949F${c.enabled ? "" : "\uFF08\u5173\u95ED\uFF09"}`;
  return plan;
}
function lastCheckinText(a) {
  const c = a.checkin;
  if (!c.lastResult) return "\u2014";
  const label = { claimed: "\u5DF2\u9886\u53D6", already: "\u4ECA\u65E5\u5DF2\u9886", skip: "\u8DF3\u8FC7", error: "\u5931\u8D25" };
  return `${fmtTime(c.lastResultAt)} ${label[c.lastResult] ?? c.lastResult}${c.lastMessage ? ` \xB7 ${c.lastMessage}` : ""}`;
}
function nextRemarkOf(accounts) {
  const used = new Set(accounts.map((a) => a.remark.toLowerCase()));
  for (let i = 1; ; i++) if (!used.has(`madao${i}`)) return `madao${i}`;
}
function CodeArtsPanel({ t }) {
  const [tab, setTab] = useState("accounts");
  const [accounts, setAccounts] = useState([]);
  const [bridge, setBridge] = useState(null);
  const [bridgeDraft, setBridgeDraft] = useState(null);
  const [editing, setEditing] = useState(null);
  const [selected, setSelected] = useState("");
  const [models, setModels] = useState([]);
  const [logs, setLogs] = useState([]);
  const [uiSettings, setUiSettings] = useState(getSettings());
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);
  const [busy, setBusy] = useState(false);
  const [testResults, setTestResults] = useState({});
  const [diagByAccount, setDiagByAccount] = useState({});
  const loadAccounts = useCallback(async (refreshDetails = false) => {
    try {
      const [r, s] = await Promise.all([
        bridgeJson("/accounts", 2e4),
        bridgeJson("/settings", 15e3)
      ]);
      let details = /* @__PURE__ */ new Map();
      try {
        const overview = await bridgeJson(
          `/accounts/overview?credit=1&roles=0&checkin=1${refreshDetails ? "&refresh=1" : ""}`,
          45e3
        );
        details = new Map((overview.accounts ?? []).map((a) => [a.id, a]));
      } catch (e) {
        setError(`\u8BFB\u53D6\u79EF\u5206\u4E0E\u7B7E\u5230\u8BE6\u60C5\u5931\u8D25\uFF1A${String(e?.message ?? e)}`);
      }
      const list = (r.accounts ?? []).map((a) => {
        const d = details.get(a.id);
        if (!d) return a;
        return {
          ...a,
          temporary: d.temporary,
          expiresAtMs: d.expiresAtMs,
          credit: d.credit,
          creditExpiry: d.creditExpiry,
          creditError: d.creditError,
          currentCheckin: d.checkin,
          checkinError: d.checkinError
        };
      });
      setAccounts(list);
      if (s.bridge) {
        setBridge(s.bridge);
        setBridgeDraft(s.bridge);
      }
      if (typeof s.settings?.composerChip === "boolean") setUiSettings((u) => ({ ...u, composerChip: s.settings.composerChip }));
      setSelected((cur) => cur && list.some((a) => a.id === cur) ? cur : list[0]?.id ?? "");
    } catch (e) {
      setError(`\u8BFB\u53D6\u8D26\u53F7\u5931\u8D25\uFF1A${String(e?.message ?? e)}`);
    }
  }, []);
  const loadModels = useCallback(async (id) => {
    if (!id) {
      setModels([]);
      return;
    }
    try {
      const r = await bridgeJson(`/accounts/models?id=${encodeURIComponent(id)}`, 2e4);
      setModels(r.models ?? []);
    } catch (e) {
      setError(`\u8BFB\u53D6\u6A21\u578B\u5931\u8D25\uFF1A${String(e?.message ?? e)}`);
    }
  }, []);
  const loadLogs = useCallback(async (id) => {
    try {
      const r = await bridgeJson(`/logs?limit=300${id ? `&account=${encodeURIComponent(id)}` : ""}`, 15e3);
      setLogs(r.lines ?? []);
    } catch (e) {
      setError(`\u8BFB\u53D6\u65E5\u5FD7\u5931\u8D25\uFF1A${String(e?.message ?? e)}`);
    }
  }, []);
  useEffect(() => {
    void loadAccounts();
  }, [loadAccounts]);
  useEffect(() => {
    if (tab === "models") void loadModels(selected);
  }, [tab, selected, loadModels]);
  useEffect(() => {
    if (tab === "logs") void loadLogs(selected);
  }, [tab, selected, loadLogs]);
  useEffect(() => {
    const stop = subscribeSettings((next) => setUiSettings(next));
    void loadSettings();
    return stop;
  }, []);
  const run = useCallback(async (fn) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await fn();
    } catch (e) {
      setError(String(e?.message ?? e));
    } finally {
      setBusy(false);
    }
  }, [busy]);
  const startCreate = () => {
    setError(null);
    setNotice(null);
    setEditing({ remark: nextRemarkOf(accounts), ak: "", sk: "", enabled: true, checkinEnabled: false, baseTime: "09:00", jitterMinutes: 120 });
  };
  const startEdit = (a) => {
    setError(null);
    setNotice(null);
    setEditing({ id: a.id, remark: a.remark, ak: "", sk: "", enabled: a.enabled, checkinEnabled: a.checkin.enabled, baseTime: a.checkin.baseTime, jitterMinutes: a.checkin.jitterMinutes });
  };
  const saveEditing = () => run(async () => {
    if (!editing) return;
    const checkin = { enabled: editing.checkinEnabled, baseTime: editing.baseTime, jitterMinutes: Number(editing.jitterMinutes) };
    if (editing.id) {
      const r = await bridgePost("/accounts/update", {
        id: editing.id,
        remark: editing.remark.trim(),
        enabled: editing.enabled,
        checkin,
        ...editing.ak.trim() || editing.sk.trim() ? { ak: editing.ak.trim(), sk: editing.sk.trim() } : {}
      }, 3e4);
      setEditing(null);
      setNotice(r.account?.id !== editing.id ? "AK/SK \u5DF2\u66F4\u6362\uFF1A\u5DF2\u751F\u6210\u65B0\u8D26\u53F7\uFF0C\u65E7\u8D26\u53F7\u7684\u6A21\u578B/\u4F1A\u8BDD\u5F15\u7528\u5931\u6548" : "\u8D26\u53F7\u5DF2\u4FDD\u5B58");
    } else {
      await bridgePost("/accounts", { remark: editing.remark.trim(), ak: editing.ak.trim(), sk: editing.sk.trim(), enabled: editing.enabled, checkin }, 3e4);
      setEditing(null);
      setNotice("\u8D26\u53F7\u5DF2\u65B0\u589E");
    }
    await loadAccounts();
  });
  const toggleAccount = (a) => run(async () => {
    await bridgePost("/accounts/update", { id: a.id, enabled: !a.enabled }, 15e3);
    await loadAccounts();
  });
  const deleteAccount = (a) => run(async () => {
    if (typeof window !== "undefined" && !window.confirm(`\u786E\u8BA4\u5220\u9664\u8D26\u53F7 ${a.remark}\uFF1F\u5176\u51ED\u8BC1\u3001\u6A21\u578B\u4E0E\u4F1A\u8BDD\u5F15\u7528\u5C06\u5931\u6548\u3002`)) return;
    await bridgePost("/accounts/delete", { id: a.id }, 15e3);
    await loadAccounts();
  });
  const testAccount = (a) => run(async () => {
    const r = await bridgePost("/accounts/test", { id: a.id }, 9e4);
    const result = {
      ok: r.ok === true,
      message: r.message,
      steps: Array.isArray(r.steps) ? r.steps : []
    };
    setTestResults((prev) => ({ ...prev, [a.id]: result }));
    setNotice(`${a.remark}\uFF1A${testSummary(result)}`);
    await loadAccounts();
  });
  const checkinAccount = (a) => run(async () => {
    const r = await bridgePost("/accounts/checkin", { id: a.id }, 6e4);
    setNotice(r.claimed ? `${a.remark}\uFF1A\u5DF2\u7B7E\u5230` : `${a.remark}\uFF1A${r.reason ?? "\u4ECA\u65E5\u65E0\u9700\u7B7E\u5230"}`);
    await loadAccounts();
  });
  const checkinAll = (a) => run(async () => {
    const r = await bridgePost("/diag/checkin/all", { id: a.id }, 12e4);
    const got = r.claimed?.length ?? 0;
    setNotice(got > 0 ? `${a.remark}\uFF1A\u5DF2\u9886\u53D6 ${got} \u9879\u6D3B\u52A8` : `${a.remark}\uFF1A\u6CA1\u6709\u53EF\u9886\u7684\u6D3B\u52A8`);
    await loadAccounts();
  });
  const toggleAutoCheckin = (a) => run(async () => {
    await bridgePost("/accounts/update", {
      id: a.id,
      checkin: { ...a.checkin, enabled: !a.checkin.enabled }
    }, 2e4);
    await loadAccounts();
  });
  const toggleModel = (m) => run(async () => {
    await bridgePost("/models/toggle", { accountId: selected, upstreamId: m.id, enabled: m.disabled }, 15e3);
    await loadModels(selected);
  });
  const refreshModels = () => run(async () => {
    const r = await bridgePost("/models/refresh", {}, 12e4);
    setNotice(r.message ?? "\u5DF2\u4ECE\u4E0A\u6E38\u5237\u65B0\u6A21\u578B\u76EE\u5F55");
    await loadAccounts();
    await loadModels(selected);
  });
  const saveBridge = () => run(async () => {
    if (!bridgeDraft) return;
    const r = await bridgePost("/settings", { bridge: bridgeDraft }, 3e4);
    if (r.bridge?.message) setNotice(r.bridge.message);
    else setNotice(`\u6865\u63A5\u5DF2\u5207\u6362\u5230 ${r.bridge?.actualHost ?? bridgeDraft.host}:${r.bridge?.actualPort ?? bridgeDraft.port}`);
    await loadAccounts();
  });
  const toggleChip = (next) => run(async () => {
    await saveSettings({ composerChip: next });
    setUiSettings({ ...getSettings(), composerChip: next });
  });
  const runDiag = () => run(async () => {
    if (!selected) return;
    const id = selected;
    setDiagByAccount((prev) => ({ ...prev, [id]: RUNNING_DIAG }));
    try {
      const r = await bridgeJson(`/diag/test?account=${encodeURIComponent(id)}`, 9e4);
      const steps = Array.isArray(r.steps) ? r.steps : [];
      const byName = (kw) => steps.find((s) => s.name.includes(kw));
      const map = (kw) => {
        const s = byName(kw);
        return s ? s.ok ? "ok" : "fail" : "fail";
      };
      setDiagByAccount((prev) => ({
        ...prev,
        [id]: {
          credentials: map("\u51ED\u8BC1"),
          sts: map("\u51ED\u8BC1"),
          handshake: map("\u534F\u5546"),
          models: map("\u6A21\u578B"),
          chat: r.ok ? "ok" : "fail"
        }
      }));
      setNotice(r.ok ? "\u6D4B\u8BD5\u901A\u8FC7" : `\u6D4B\u8BD5\u5931\u8D25\uFF1A${r.message ?? ""}`);
    } catch (e) {
      setDiagByAccount((prev) => ({
        ...prev,
        [id]: { credentials: "fail", sts: "fail", handshake: "fail", models: "fail", chat: "fail" }
      }));
      setNotice(`\u6D4B\u8BD5\u5931\u8D25\uFF1A${String(e?.message ?? e)}`);
    }
  });
  const tabBtn = (id, label) => /* @__PURE__ */ jsx("button", { style: S.tab(tab === id), onClick: () => setTab(id), children: label }, id);
  const currentAccount = useMemo(() => accounts.find((a) => a.id === selected), [accounts, selected]);
  const diag = diagByAccount[selected] ?? IDLE_DIAG;
  return /* @__PURE__ */ jsxs("div", { style: S.root, children: [
    /* @__PURE__ */ jsxs("div", { style: S.header, children: [
      /* @__PURE__ */ jsx("div", { style: S.logo, children: "\u7801" }),
      /* @__PURE__ */ jsxs("div", { style: { flex: 1 }, children: [
        /* @__PURE__ */ jsx("h3", { style: S.title, children: t("meta.title") }),
        /* @__PURE__ */ jsx("p", { style: S.sub, children: t("meta.desc") })
      ] })
    ] }),
    /* @__PURE__ */ jsxs("div", { style: S.tabs, children: [
      tabBtn("accounts", "\u8D26\u53F7"),
      tabBtn("interface", "\u754C\u9762\u4E0E\u6865\u63A5"),
      tabBtn("models", "\u6A21\u578B"),
      tabBtn("logs", "\u65E5\u5FD7"),
      tabBtn("diagnostics", "\u8BCA\u65AD"),
      tabBtn("about", "\u5173\u4E8E")
    ] }),
    error && /* @__PURE__ */ jsx("div", { style: S.error, children: error }),
    notice && /* @__PURE__ */ jsx("div", { style: S.notice, children: notice }),
    tab === "accounts" && /* @__PURE__ */ jsxs("div", { children: [
      /* @__PURE__ */ jsx("p", { style: S.hint, children: "\u591A\u8D26\u53F7\u4EC5\u901A\u8FC7 AK/SK \u767B\u5F55\uFF1B\u73AF\u5883\u53D8\u91CF\u4E0E\u7801\u9053\u767B\u5F55\u6001\u5404\u6700\u591A\u4FDD\u7559\u4E00\u4E2A\u53EA\u8BFB\u7279\u6B8A\u8D26\u53F7\u3002\u5907\u6CE8\u540D\u9ED8\u8BA4\u4ECE madao1 \u9012\u589E\u3002" }),
      /* @__PURE__ */ jsxs("div", { style: S.row, children: [
        /* @__PURE__ */ jsx("button", { style: S.btn(true), onClick: startCreate, disabled: busy, children: "\u65B0\u589E\u8D26\u53F7" }),
        /* @__PURE__ */ jsx("button", { style: S.btn(false), onClick: () => void loadAccounts(true), disabled: busy, children: "\u5237\u65B0" })
      ] }),
      /* @__PURE__ */ jsxs("table", { style: { ...S.table, marginTop: 10 }, children: [
        /* @__PURE__ */ jsx("thead", { children: /* @__PURE__ */ jsxs("tr", { children: [
          /* @__PURE__ */ jsx("th", { style: S.th, children: "\u5907\u6CE8\u540D" }),
          /* @__PURE__ */ jsx("th", { style: S.th, children: "\u767B\u5F55\u72B6\u6001" }),
          /* @__PURE__ */ jsx("th", { style: S.th, children: "\u51ED\u8BC1\u6765\u6E90" }),
          /* @__PURE__ */ jsx("th", { style: S.th, children: "STS" }),
          /* @__PURE__ */ jsx("th", { style: S.th, children: "\u79EF\u5206\u989D\u5EA6" }),
          /* @__PURE__ */ jsx("th", { style: S.th, children: "\u7B7E\u5230" }),
          /* @__PURE__ */ jsx("th", { style: S.th, children: "\u64CD\u4F5C" })
        ] }) }),
        /* @__PURE__ */ jsxs("tbody", { children: [
          accounts.map((a) => {
            const st = statusText(a);
            const tr = testResults[a.id];
            const sourceKey = a.source === "aksk" ? "file" : a.source;
            return /* @__PURE__ */ jsxs("tr", { children: [
              /* @__PURE__ */ jsx("td", { style: S.td, children: /* @__PURE__ */ jsx("b", { children: a.remark }) }),
              /* @__PURE__ */ jsxs("td", { style: S.td, title: a.status?.message, children: [
                /* @__PURE__ */ jsx("span", { style: S.badge(st.ok, st.warn), children: st.text }),
                !a.enabled && /* @__PURE__ */ jsx("div", { style: { fontSize: 10, opacity: 0.6 }, children: "\u5DF2\u7981\u7528" }),
                tr && /* @__PURE__ */ jsx("div", { style: { fontSize: 11, marginTop: 4, color: tr.ok ? "#2ea043" : "#d1242f" }, children: testSummary(tr) })
              ] }),
              /* @__PURE__ */ jsxs("td", { style: S.td, children: [
                [
                  ["env", SOURCE_LABELS.env],
                  ["file", SOURCE_LABELS.aksk],
                  ["codearts", SOURCE_LABELS.codearts]
                ].map(([key, label]) => {
                  const active = key === sourceKey;
                  return /* @__PURE__ */ jsxs("div", { style: { fontSize: 11, opacity: active ? 1 : 0.45, marginBottom: 2 }, children: [
                    label,
                    active && /* @__PURE__ */ jsx("span", { style: { marginLeft: 5, fontSize: 10, color: "#2ea043", fontWeight: 600 }, children: "\u5F53\u524D" }),
                    active && key === "codearts" && /* @__PURE__ */ jsx("div", { style: { fontSize: 10, color: a.expiresAtMs && a.expiresAtMs <= Date.now() ? "#d1242f" : "#b08800" }, children: temporarySourceText(a.expiresAtMs) })
                  ] }, key);
                }),
                /* @__PURE__ */ jsx("div", { style: { fontSize: 10, opacity: 0.55 }, children: a.temporary ? "\u4E34\u65F6\u51ED\u8BC1\uFF0C\u8FC7\u671F\u540E\u9700\u5237\u65B0\u7801\u9053\u767B\u5F55\u6001" : "\u6C38\u4E45\u51ED\u8BC1\uFF0C\u7531\u63D2\u4EF6\u81EA\u52A8\u6362\u53D6\u5E76\u7EED\u671F STS" })
              ] }),
              /* @__PURE__ */ jsx("td", { style: S.td, children: stsText(a) }),
              /* @__PURE__ */ jsxs("td", { style: S.td, children: [
                a.credit ? /* @__PURE__ */ jsx("div", { children: creditText(a.credit) }) : /* @__PURE__ */ jsx("div", { style: { opacity: 0.6 }, children: a.creditError ? "\u989D\u5EA6\u63A5\u53E3\u672A\u8FD4\u56DE\uFF0C\u7A0D\u540E\u5237\u65B0\u91CD\u8BD5" : "\u2014" }),
                a.creditExpiry && /* @__PURE__ */ jsx("div", { style: { fontSize: 11, marginTop: 3, color: expiryColor(a.creditExpiry.level) }, children: a.creditExpiry.message })
              ] }),
              /* @__PURE__ */ jsxs("td", { style: S.td, children: [
                /* @__PURE__ */ jsx("div", { children: checkinStatusText(a.currentCheckin, a.checkinError) }),
                /* @__PURE__ */ jsx("div", { style: { fontSize: 10, opacity: 0.6, marginTop: 3 }, children: checkinText(a) }),
                /* @__PURE__ */ jsx("div", { style: { fontSize: 10, opacity: 0.6 }, children: lastCheckinText(a) }),
                /* @__PURE__ */ jsxs("label", { style: { display: "inline-flex", alignItems: "center", gap: 4, fontSize: 10, marginTop: 4 }, children: [
                  /* @__PURE__ */ jsx("input", { type: "checkbox", checked: a.checkin.enabled, onChange: () => void toggleAutoCheckin(a), disabled: busy }),
                  "\u81EA\u52A8\u7B7E\u5230"
                ] })
              ] }),
              /* @__PURE__ */ jsx("td", { style: S.td, children: /* @__PURE__ */ jsxs("div", { style: S.row, children: [
                /* @__PURE__ */ jsx("button", { style: S.btn(false), onClick: () => void testAccount(a), disabled: busy, children: "\u6D4B\u8BD5" }),
                /* @__PURE__ */ jsx("button", { style: S.btn(false), onClick: () => void checkinAccount(a), disabled: busy, children: "\u9886\u53D6" }),
                /* @__PURE__ */ jsx("button", { style: S.btn(false), onClick: () => void checkinAll(a), disabled: busy, children: "\u9886\u5168\u90E8" }),
                /* @__PURE__ */ jsx("button", { style: S.btn(false), onClick: () => void toggleAccount(a), disabled: busy, children: a.enabled ? "\u7981\u7528" : "\u542F\u7528" }),
                /* @__PURE__ */ jsx("button", { style: S.btn(false), onClick: () => startEdit(a), children: "\u7F16\u8F91" }),
                /* @__PURE__ */ jsx("button", { style: S.btn(false), onClick: () => void deleteAccount(a), disabled: busy, children: "\u5220\u9664" })
              ] }) })
            ] }, a.id);
          }),
          accounts.length === 0 && /* @__PURE__ */ jsx("tr", { children: /* @__PURE__ */ jsx("td", { style: S.td, colSpan: 7, children: "\u8FD8\u6CA1\u6709\u8D26\u53F7\uFF0C\u70B9\u201C\u65B0\u589E\u8D26\u53F7\u201D\u3002" }) })
        ] })
      ] }),
      editing && /* @__PURE__ */ jsxs("div", { style: S.section, children: [
        /* @__PURE__ */ jsx("div", { style: S.sectionTitle, children: editing.id ? `\u7F16\u8F91 ${editing.remark}` : "\u65B0\u589E\u8D26\u53F7" }),
        /* @__PURE__ */ jsxs("div", { style: { display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 10 }, children: [
          /* @__PURE__ */ jsxs("div", { children: [
            /* @__PURE__ */ jsx("label", { style: S.label, children: "\u5907\u6CE8\u540D\uFF08\u82F1\u6587\u5B57\u6BCD/\u6570\u5B57\uFF0C1\u201316 \u4F4D\uFF09" }),
            /* @__PURE__ */ jsx("input", { style: S.input, value: editing.remark, onChange: (e) => setEditing({ ...editing, remark: e.target.value }) })
          ] }),
          /* @__PURE__ */ jsxs("div", { children: [
            /* @__PURE__ */ jsx("label", { style: S.label, children: "\u542F\u7528" }),
            /* @__PURE__ */ jsxs("label", { children: [
              /* @__PURE__ */ jsx("input", { type: "checkbox", checked: editing.enabled, onChange: (e) => setEditing({ ...editing, enabled: e.target.checked }) }),
              " \u542F\u7528\u8BE5\u8D26\u53F7"
            ] })
          ] }),
          /* @__PURE__ */ jsxs("div", { children: [
            /* @__PURE__ */ jsxs("label", { style: S.label, children: [
              "Access Key ID ",
              editing.id ? "\uFF08\u7559\u7A7A\u4FDD\u7559\uFF0C\u586B\u5199\u5373\u751F\u6210\u65B0\u8D26\u53F7\uFF09" : ""
            ] }),
            /* @__PURE__ */ jsx("input", { style: S.input, value: editing.ak, onChange: (e) => setEditing({ ...editing, ak: e.target.value }) })
          ] }),
          /* @__PURE__ */ jsxs("div", { children: [
            /* @__PURE__ */ jsx("label", { style: S.label, children: "Secret Access Key" }),
            /* @__PURE__ */ jsx("input", { style: S.input, type: "password", value: editing.sk, onChange: (e) => setEditing({ ...editing, sk: e.target.value }) })
          ] }),
          /* @__PURE__ */ jsxs("div", { children: [
            /* @__PURE__ */ jsx("label", { style: S.label, children: "\u7B7E\u5230\u57FA\u51C6\u65F6\u95F4 HH:MM" }),
            /* @__PURE__ */ jsx("input", { style: S.input, value: editing.baseTime, onChange: (e) => setEditing({ ...editing, baseTime: e.target.value }) })
          ] }),
          /* @__PURE__ */ jsxs("div", { children: [
            /* @__PURE__ */ jsx("label", { style: S.label, children: "\u6CE2\u52A8\u8303\u56F4 \xB1 \u5206\u949F\uFF080\u2013720\uFF09" }),
            /* @__PURE__ */ jsx("input", { style: S.input, type: "number", min: 0, max: 720, value: editing.jitterMinutes, onChange: (e) => setEditing({ ...editing, jitterMinutes: Number(e.target.value) }) })
          ] })
        ] }),
        /* @__PURE__ */ jsx("div", { style: S.row, children: /* @__PURE__ */ jsxs("label", { children: [
          /* @__PURE__ */ jsx("input", { type: "checkbox", checked: editing.checkinEnabled, onChange: (e) => setEditing({ ...editing, checkinEnabled: e.target.checked }) }),
          " \u5F00\u542F\u8BE5\u8D26\u53F7\u81EA\u52A8\u7B7E\u5230"
        ] }) }),
        /* @__PURE__ */ jsxs("div", { style: S.row, children: [
          /* @__PURE__ */ jsx("button", { style: S.btn(true), onClick: () => void saveEditing(), disabled: busy, children: "\u4FDD\u5B58" }),
          /* @__PURE__ */ jsx("button", { style: S.btn(false), onClick: () => setEditing(null), disabled: busy, children: "\u53D6\u6D88" })
        ] })
      ] })
    ] }),
    tab === "interface" && /* @__PURE__ */ jsxs("div", { children: [
      /* @__PURE__ */ jsxs("div", { style: S.section, children: [
        /* @__PURE__ */ jsx("div", { style: S.sectionTitle, children: "\u8F93\u5165\u6846\u72B6\u6001\u80F6\u56CA" }),
        /* @__PURE__ */ jsx("div", { style: S.row, children: /* @__PURE__ */ jsxs("label", { children: [
          /* @__PURE__ */ jsx("input", { type: "checkbox", checked: uiSettings.composerChip, onChange: (e) => void toggleChip(e.target.checked) }),
          " \u663E\u793A\u8F93\u5165\u6846\u201C\u7801\u9053\u201D\u72B6\u6001\u80F6\u56CA\uFF08\u540C\u65F6\u663E\u793A\u6240\u6709\u5DF2\u8BBE\u7F6E\u8D26\u53F7\uFF09"
        ] }) })
      ] }),
      /* @__PURE__ */ jsxs("div", { style: S.section, children: [
        /* @__PURE__ */ jsx("div", { style: S.sectionTitle, children: "\u672C\u5730\u6865\u63A5\u670D\u52A1" }),
        /* @__PURE__ */ jsx("p", { style: S.hint, children: "\u9ED8\u8BA4 127.0.0.1:8765\u3002\u4FDD\u5B58\u540E\u7ACB\u5373\u91CD\u7ED1\u5B9A\uFF0C\u65E0\u9700\u91CD\u542F DSH\uFF1B\u82E5\u7AEF\u53E3\u88AB\u5360\u7528\u4F1A\u81EA\u52A8\u5C1D\u8BD5\u4E0B\u4E00\u4E2A\u7AEF\u53E3\uFF0C\u5E76\u63D0\u793A\u5F53\u524D\u5B9E\u9645\u7AEF\u53E3\u548C\u4FEE\u6539\u5EFA\u8BAE\u3002" }),
        bridgeDraft && /* @__PURE__ */ jsxs(Fragment, { children: [
          /* @__PURE__ */ jsxs("div", { style: { display: "grid", gridTemplateColumns: "1.5fr .7fr 1.5fr", gap: 10 }, children: [
            /* @__PURE__ */ jsxs("div", { children: [
              /* @__PURE__ */ jsx("label", { style: S.label, children: "\u76D1\u542C IP" }),
              /* @__PURE__ */ jsx("input", { style: S.input, value: bridgeDraft.host, onChange: (e) => setBridgeDraft({ ...bridgeDraft, host: e.target.value }) })
            ] }),
            /* @__PURE__ */ jsxs("div", { children: [
              /* @__PURE__ */ jsx("label", { style: S.label, children: "\u7AEF\u53E3" }),
              /* @__PURE__ */ jsx("input", { style: S.input, type: "number", min: 1, max: 65535, value: bridgeDraft.port, onChange: (e) => setBridgeDraft({ ...bridgeDraft, port: Number(e.target.value) }) })
            ] }),
            /* @__PURE__ */ jsxs("div", { children: [
              /* @__PURE__ */ jsx("label", { style: S.label, children: "\u6865\u63A5 API Key" }),
              /* @__PURE__ */ jsx("input", { style: S.input, value: bridgeDraft.apiKey, onChange: (e) => setBridgeDraft({ ...bridgeDraft, apiKey: e.target.value }) })
            ] })
          ] }),
          /* @__PURE__ */ jsxs("div", { style: S.row, children: [
            /* @__PURE__ */ jsx("button", { style: S.btn(true), onClick: () => void saveBridge(), disabled: busy, children: "\u4FDD\u5B58\u5E76\u5E94\u7528" }),
            bridge && /* @__PURE__ */ jsxs("span", { style: { fontSize: 11, opacity: 0.7 }, children: [
              "\u5F53\u524D\u751F\u6548\uFF1A",
              bridge.host,
              ":",
              bridge.port
            ] })
          ] }),
          bridge && bridge.host !== "127.0.0.1" && bridge.host !== "::1" && /* @__PURE__ */ jsx("p", { style: { ...S.hint, color: "#b08800" }, children: "\u5B89\u5168\u63D0\u793A\uFF1A\u76D1\u542C\u975E\u56DE\u73AF\u5730\u5740\u540E\uFF0C\u4EFB\u4F55\u80FD\u8BBF\u95EE\u8BE5 IP \u4E14\u77E5\u9053 API Key \u7684\u5BA2\u6237\u7AEF\u90FD\u53EF\u4EE5\u8C03\u7528\u5BF9\u8BDD\u4E0E\u7BA1\u7406\u63A5\u53E3\u3002\u8BF7\u4F7F\u7528\u5F3A API Key \u5E76\u9650\u5236\u7F51\u7EDC\u53EF\u8FBE\u6027\u3002" })
        ] })
      ] })
    ] }),
    tab === "models" && /* @__PURE__ */ jsxs("div", { children: [
      /* @__PURE__ */ jsxs("p", { style: S.hint, children: [
        "\u6BCF\u4E2A\u8D26\u53F7\u6709\u5404\u81EA\u5B8C\u6574\u6A21\u578B\u76EE\u5F55\uFF08N \u8D26\u53F7 \xD7 M \u6A21\u578B\uFF09\uFF1B\u663E\u793A\u540D\u4E3A\u201C\u539F\u540D-\u5907\u6CE8\u540D\u201D\uFF0C\u6B64\u5904\u6309\u8D26\u53F7\u5206\u522B\u5F00\u542F/\u5173\u95ED\u3002\u5F53\u524D\u8D26\u53F7\u5171 ",
        models.length,
        " \u4E2A\u6A21\u578B\u3002"
      ] }),
      /* @__PURE__ */ jsxs("div", { style: S.row, children: [
        /* @__PURE__ */ jsx("label", { style: S.label, children: "\u8D26\u53F7" }),
        /* @__PURE__ */ jsx("select", { style: { ...S.input, width: 240 }, value: selected, onChange: (e) => setSelected(e.target.value), children: accounts.map((a) => /* @__PURE__ */ jsxs("option", { value: a.id, children: [
          a.remark,
          a.enabled ? "" : "\uFF08\u5DF2\u7981\u7528\uFF09"
        ] }, a.id)) }),
        /* @__PURE__ */ jsx("button", { style: S.btn(false), onClick: () => void loadModels(selected), disabled: busy, children: "\u5237\u65B0" }),
        /* @__PURE__ */ jsx("button", { style: S.btn(true), onClick: () => void refreshModels(), disabled: busy, children: "\u4ECE\u4E0A\u6E38\u5237\u65B0\u6A21\u578B" })
      ] }),
      /* @__PURE__ */ jsxs("table", { style: { ...S.table, marginTop: 10 }, children: [
        /* @__PURE__ */ jsx("thead", { children: /* @__PURE__ */ jsxs("tr", { children: [
          /* @__PURE__ */ jsx("th", { style: S.th, children: "\u542F\u7528" }),
          /* @__PURE__ */ jsx("th", { style: S.th, children: "\u663E\u793A\u540D" }),
          /* @__PURE__ */ jsx("th", { style: S.th, children: "model_id" }),
          /* @__PURE__ */ jsx("th", { style: S.th, children: "\u4E0A\u4E0B\u6587" }),
          /* @__PURE__ */ jsx("th", { style: S.th, children: "\u6700\u5927\u8F93\u51FA" }),
          /* @__PURE__ */ jsx("th", { style: S.th, title: "\u76F8\u5BF9\u57FA\u51C6\u4EF7\u683C\u7684\u6D88\u8017\u500D\u7387\uFF0C\u8D8A\u4F4E\u8D8A\u7701", children: "\u500D\u7387" }),
          /* @__PURE__ */ jsx("th", { style: S.th, title: "\u7801\u9053\u7F51\u5173\u662F\u5426\u4E3A\u8BE5\u6A21\u578B\u5F00\u653E\u56FE\u7247\u8F93\u5165\u3002\u6CE8\u610F\uFF1A\u6865\u63A5\u76EE\u524D\u53EA\u8F6C\u53D1\u6587\u672C\uFF0C\u56FE\u7247\u4F1A\u5728\u8BF7\u6C42\u6784\u9020\u9636\u6BB5\u88AB\u4E22\u5F03\uFF0C\u56E0\u6B64\u73B0\u5728\u4E0D\u80FD\u771F\u7684\u53D1\u56FE\u3002", children: "\u{1F441}" }),
          /* @__PURE__ */ jsx("th", { style: S.th, title: "\u8BE5\u6A21\u578B\u5728\u7801\u9053\u4FA7\u53EF\u9009\u7684\u601D\u8003\u5F3A\u5EA6\u3002\u6CE8\u610F\uFF1A\u7F51\u5173\u7684 chat \u63A5\u53E3\u4E0D\u900F\u4F20\u5F3A\u5EA6\u53C2\u6570\uFF08\u5B9E\u6D4B\u5404\u79CD\u5B57\u6BB5\u540D\u4E0E model \u53D8\u4F53\u5747\u88AB\u5FFD\u7565\uFF09\uFF0C\u56E0\u6B64\u8FD9\u91CC\u7684\u6863\u4F4D\u76EE\u524D\u53EA\u5F71\u54CD DSH \u4FA7\u5C55\u793A\uFF0C\u4E0D\u4F1A\u6539\u53D8\u4E0A\u6E38\u884C\u4E3A\u3002", children: "\u601D\u8003" })
        ] }) }),
        /* @__PURE__ */ jsxs("tbody", { children: [
          models.map((m) => /* @__PURE__ */ jsxs("tr", { children: [
            /* @__PURE__ */ jsx("td", { style: S.td, children: /* @__PURE__ */ jsx("input", { type: "checkbox", checked: !m.disabled, onChange: () => void toggleModel(m), disabled: busy }) }),
            /* @__PURE__ */ jsx("td", { style: S.td, title: m.description ?? void 0, children: m.displayName }),
            /* @__PURE__ */ jsx("td", { style: { ...S.td, fontFamily: "monospace", fontSize: 11 }, children: m.id }),
            /* @__PURE__ */ jsx("td", { style: S.td, children: (m.context ?? 0).toLocaleString() }),
            /* @__PURE__ */ jsx("td", { style: S.td, children: (m.maxOutput ?? 0).toLocaleString() }),
            /* @__PURE__ */ jsx("td", { style: S.td, children: m.ratio ?? "\u2014" }),
            /* @__PURE__ */ jsx("td", { style: S.td, title: m.supportsImages ? "\u7F51\u5173\u652F\u6301\u56FE\u7247\u8F93\u5165\uFF08\u6865\u63A5\u6682\u53EA\u8F6C\u53D1\u6587\u672C\uFF09" : "\u7F51\u5173\u4E0D\u652F\u6301\u56FE\u7247\u8F93\u5165", children: m.supportsImages ? "\u{1F441}" : /* @__PURE__ */ jsx("span", { style: { color: "var(--dsw-alias-label-secondary, #61666b)" }, children: "\u2014" }) }),
            /* @__PURE__ */ jsx("td", { style: { ...S.td, fontSize: 11, opacity: m.strengths?.length ? 1 : 0.25 }, children: m.strengths?.length ? m.strengths.join(" / ") : "\u2014" })
          ] }, m.fullId)),
          models.length === 0 && /* @__PURE__ */ jsx("tr", { children: /* @__PURE__ */ jsx("td", { style: S.td, colSpan: 8, children: "\u8BE5\u8D26\u53F7\u6682\u65E0\u6A21\u578B\uFF08\u53EF\u80FD\u672A\u767B\u5F55\u6216\u5C1A\u672A\u5237\u65B0\uFF09\u3002" }) })
        ] })
      ] })
    ] }),
    tab === "logs" && /* @__PURE__ */ jsxs("div", { children: [
      /* @__PURE__ */ jsx("p", { style: S.hint, children: "\u53EA\u8BFB\u67E5\u770B\u73B0\u6709 chat.log \u672B\u5C3E\uFF08\u6700\u591A 300 \u884C\uFF09\uFF1B\u65E5\u5FD7\u4ECD\u6309\u539F\u6709\u65B9\u6848\u5199\u5165 ~/.dsh-connect-madao/chat.log\uFF0C\u6309\u8D26\u53F7\u8FC7\u6EE4\u3002" }),
      /* @__PURE__ */ jsxs("div", { style: S.row, children: [
        /* @__PURE__ */ jsx("label", { style: S.label, children: "\u8D26\u53F7" }),
        /* @__PURE__ */ jsxs("select", { style: { ...S.input, width: 240 }, value: selected, onChange: (e) => setSelected(e.target.value), children: [
          /* @__PURE__ */ jsx("option", { value: "", children: "\u5168\u90E8" }),
          accounts.map((a) => /* @__PURE__ */ jsx("option", { value: a.id, children: a.remark }, a.id))
        ] }),
        /* @__PURE__ */ jsx("button", { style: S.btn(false), onClick: () => void loadLogs(selected), disabled: busy, children: "\u5237\u65B0" })
      ] }),
      /* @__PURE__ */ jsx("pre", { style: { ...S.pre, marginTop: 10 }, children: logs.join("\n") || "\u6682\u65E0\u65E5\u5FD7" })
    ] }),
    tab === "diagnostics" && /* @__PURE__ */ jsxs("div", { children: [
      /* @__PURE__ */ jsx("p", { style: S.hint, children: "\u5BF9\u9009\u4E2D\u8D26\u53F7\u8FD0\u884C\u5B8C\u6574\u81EA\u68C0\u3002" }),
      /* @__PURE__ */ jsxs("div", { style: S.row, children: [
        /* @__PURE__ */ jsx("label", { style: S.label, children: "\u8D26\u53F7" }),
        /* @__PURE__ */ jsx("select", { style: { ...S.input, width: 240 }, value: selected, onChange: (e) => setSelected(e.target.value), children: accounts.map((a) => /* @__PURE__ */ jsx("option", { value: a.id, children: a.remark }, a.id)) }),
        /* @__PURE__ */ jsx("button", { style: S.btn(true), onClick: () => void runDiag(), disabled: busy, children: "\u8FD0\u884C\u81EA\u68C0" })
      ] }),
      /* @__PURE__ */ jsx("div", { style: { marginTop: 12 }, children: [
        ["credentials", "\u51ED\u8BC1"],
        ["sts", "STS \u6362\u53D6"],
        ["handshake", "\u5BC6\u94A5\u534F\u5546"],
        ["models", "\u6A21\u578B\u6E05\u5355"],
        ["chat", "\u5BF9\u8BDD\u8FDE\u901A"]
      ].map(([key, label]) => /* @__PURE__ */ jsxs("div", { style: { display: "flex", alignItems: "center", gap: 8, padding: "7px 0", borderBottom: "1px solid var(--dsw-alias-border-l2, rgba(0,0,0,.1))" }, children: [
        /* @__PURE__ */ jsx("span", { style: { width: 7, height: 7, borderRadius: "50%", background: diagColor(diag[key]) } }),
        /* @__PURE__ */ jsx("span", { style: { flex: 1 }, children: label }),
        /* @__PURE__ */ jsx("span", { style: { fontSize: 11, color: "var(--dsw-alias-label-secondary, #61666b)" }, children: diag[key] === "ok" ? "\u2713" : diag[key] === "fail" ? "\u2717" : diag[key] === "run" ? "\u2026" : "\u2014" })
      ] }, key)) })
    ] }),
    tab === "about" && /* @__PURE__ */ jsxs("div", { children: [
      /* @__PURE__ */ jsx("p", { style: S.hint, children: "dsh-connect-madao \xB7 \u591A\u8D26\u53F7/\u591A\u6A21\u578B\u7248\u672C\u3002API Key\u3001\u8D26\u53F7\u4E0E\u6A21\u578B\u8BBE\u7F6E\u4FDD\u5B58\u5728 $DSH_HOME/dsh-connect-madao/state.json\uFF1B\u8D26\u53F7\u51ED\u8BC1\u6309\u8D26\u53F7\u5355\u72EC\u5B58\u50A8\u3002" }),
      /* @__PURE__ */ jsxs("div", { style: { display: "grid", gridTemplateColumns: "auto 1fr", gap: "5px 12px", fontSize: 12 }, children: [
        /* @__PURE__ */ jsx("span", { style: { opacity: 0.6 }, children: "\u534F\u8BAE" }),
        /* @__PURE__ */ jsx("span", { children: "OpenAI Chat Completions \u517C\u5BB9 \xB7 /api/v2/chat/completions" }),
        /* @__PURE__ */ jsx("span", { style: { opacity: 0.6 }, children: "\u9274\u6743" }),
        /* @__PURE__ */ jsx("span", { children: "SDK-HMAC-SHA256\uFF08AK + SK + STS\uFF09" }),
        /* @__PURE__ */ jsx("span", { style: { opacity: 0.6 }, children: "\u8F7D\u8377\u52A0\u5BC6" }),
        /* @__PURE__ */ jsx("span", { children: "P-256 ECDH \u534F\u5546 + SM4-GCM \u8F7D\u8377\u52A0\u5BC6" }),
        /* @__PURE__ */ jsx("span", { style: { opacity: 0.6 }, children: "Gateway" }),
        /* @__PURE__ */ jsx("span", { style: { fontFamily: "monospace", fontSize: 11 }, children: "snap-access.cn-north-4.myhuaweicloud.com" })
      ] }),
      currentAccount && /* @__PURE__ */ jsxs("p", { style: S.hint, children: [
        "\u5F53\u524D\u8D26\u53F7\uFF1A",
        currentAccount.remark,
        "\uFF08",
        currentAccount.id,
        "\uFF09"
      ] })
    ] })
  ] });
}

// src/client/ComposerChip.tsx
const { useCallback: useCallback2, useEffect: useEffect2, useRef, useState: useState2 } = require("react");
// src/client/effortMemory.ts
var EFFORT_PROVIDER_ROUTE = "madao-plugin";
var STORAGE_KEY = "dsh-connect-madao:effortMemory";
function isDefaultEffort(effort) {
  return effort === void 0 || effort === "" || effort === "off";
}
function isExplicitEffort(effort) {
  return typeof effort === "string" && effort.length > 0 && !isDefaultEffort(effort);
}
function storage() {
  try {
    return typeof localStorage === "undefined" ? void 0 : localStorage;
  } catch {
    return void 0;
  }
}
function loadEffortMap() {
  const area = storage();
  if (!area) return {};
  try {
    const raw = area.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const map = {};
    for (const [key, value] of Object.entries(parsed)) {
      if (typeof value === "string" && isExplicitEffort(value)) map[key] = value;
    }
    return map;
  } catch {
    return {};
  }
}
function saveEffortMap(map) {
  const area = storage();
  if (!area) return;
  try {
    area.setItem(STORAGE_KEY, JSON.stringify(map));
  } catch {
  }
}
function foldSelection(snapshot) {
  const root = snapshot ?? {};
  const raw = root.next ?? root.lastUsed;
  if (!raw || typeof raw !== "object") return null;
  return {
    provider: typeof raw.provider === "string" ? raw.provider : void 0,
    model: typeof raw.model === "string" ? raw.model : void 0,
    reasoningEffort: typeof raw.reasoningEffort === "string" ? raw.reasoningEffort : void 0
  };
}
function readService(view, name2) {
  try {
    const direct = view[name2];
    if (direct !== void 0) return direct;
  } catch {
  }
  try {
    return view.get?.(name2);
  } catch {
    return void 0;
  }
}
function createEffortObserver(ctx) {
  const view = ctx ?? {};
  const sessions = readService(view, "sessions");
  const remote = readService(view, "remote");
  let remoteSession;
  try {
    remoteSession = remote?.session;
  } catch {
    remoteSession = void 0;
  }
  const usable = sessions !== void 0 && typeof sessions.binding === "function" && typeof sessions.subagentAddress === "function" && remoteSession !== void 0 && typeof remoteSession.selectModel === "function";
  if (!usable) return { observe: () => () => {
  } };
  const selectModel = remoteSession.selectModel.bind(remoteSession);
  const memory = loadEffortMap();
  const remember = (key, effort) => {
    if (memory[key] === effort) return;
    memory[key] = effort;
    saveEffortMap(memory);
  };
  const forget = (key) => {
    if (!Object.hasOwn(memory, key)) return;
    delete memory[key];
    saveEffortMap(memory);
  };
  const restore = (sessionId, sel) => {
    const remembered = memory[sel.model];
    if (!isExplicitEffort(remembered) || remembered === sel.reasoningEffort) return;
    void selectModel({
      sessionId,
      provider: sel.provider,
      model: sel.model,
      reasoningEffort: remembered
    }).catch(() => {
    });
  };
  return {
    observe(sessionId) {
      let binding;
      try {
        binding = sessions.binding(sessionId);
      } catch {
        return () => {
        };
      }
      const face = binding?.session?.projections?.faceOf?.("modelSelection");
      if (!face || typeof face.subscribe !== "function" || typeof face.getSnapshot !== "function") {
        return () => {
        };
      }
      let prev = face.getSnapshot();
      const initial = foldSelection(prev);
      if (initial?.provider === EFFORT_PROVIDER_ROUTE && initial.model && isExplicitEffort(initial.reasoningEffort)) {
        remember(initial.model, initial.reasoningEffort);
      }
      const unsubscribe = face.subscribe(() => {
        const next = face.getSnapshot();
        const before = foldSelection(prev);
        const after = foldSelection(next);
        prev = next;
        if (!after || after.provider !== EFFORT_PROVIDER_ROUTE || !after.model) return;
        const key = after.model;
        if (before && before.provider === after.provider && before.model === after.model) {
          if (before.reasoningEffort === after.reasoningEffort) return;
          if (isExplicitEffort(after.reasoningEffort)) remember(key, after.reasoningEffort);
          else forget(key);
          return;
        }
        if (isExplicitEffort(after.reasoningEffort)) {
          remember(key, after.reasoningEffort);
          return;
        }
        try {
          if (sessions.subagentAddress(sessionId) === void 0) restore(sessionId, after);
        } catch {
        }
      });
      return () => {
        try {
          unsubscribe();
        } catch {
        }
      };
    }
  };
}
var current2;
var watchers = /* @__PURE__ */ new Set();
function attach(watcher) {
  if (watcher.stop !== void 0) {
    try {
      watcher.stop();
    } catch {
    }
    watcher.stop = void 0;
  }
  if (current2 === void 0) return;
  try {
    watcher.stop = current2.observe(watcher.sessionId);
  } catch {
    watcher.stop = void 0;
  }
}
function setEffortObserver(observer) {
  if (current2 === observer) return;
  current2 = observer;
  for (const watcher of watchers) attach(watcher);
}
function installEffortObserver(ctx) {
  const view = ctx ?? {};
  const setup = (scope) => {
    try {
      setEffortObserver(createEffortObserver(scope));
    } catch (err) {
      console.warn("[dsh-connect-madao] effort observer unavailable:", err);
    }
    try {
      scope?.effect?.(() => () => setEffortObserver(void 0), "dsh-connect-madao: effort observer");
    } catch {
    }
  };
  try {
    if (typeof view.inject === "function") {
      view.inject(["sessions", "remote", "remote.session"], setup);
    } else {
      setEffortObserver(createEffortObserver(view));
    }
  } catch (err) {
    console.warn("[dsh-connect-madao] effort observer unavailable:", err);
  }
}
function observeEfforts(sessionId) {
  const watcher = { sessionId, stop: void 0 };
  watchers.add(watcher);
  attach(watcher);
  return () => {
    if (!watchers.delete(watcher)) return;
    try {
      watcher.stop?.();
    } catch {
    }
  };
}

// src/client/selectionWatch.ts
var MADAO_PROVIDER_ROUTE = "madao-plugin";
function selectionIsMadao(provider) {
  if (provider === void 0 || provider === "") return void 0;
  return provider === MADAO_PROVIDER_ROUTE || provider.startsWith(`${MADAO_PROVIDER_ROUTE}.`);
}
function providerOfSelection(snapshot) {
  const root = snapshot ?? {};
  const raw = root.next ?? root.lastUsed;
  if (!raw || typeof raw !== "object") return void 0;
  const provider = raw.provider;
  return typeof provider === "string" && provider !== "" ? provider : void 0;
}
function readService2(view, name2) {
  try {
    const direct = view[name2];
    if (direct !== void 0) return direct;
  } catch {
  }
  try {
    return view.get?.(name2);
  } catch {
    return void 0;
  }
}
function createSelectionWatcher(ctx) {
  const view = ctx ?? {};
  const sessions = readService2(view, "sessions");
  if (sessions === void 0 || typeof sessions.binding !== "function") {
    return { observe: () => () => {
    } };
  }
  return {
    observe(sessionId, onChange) {
      let binding;
      try {
        binding = sessions.binding(sessionId);
      } catch {
        return () => {
        };
      }
      const face = binding?.session?.projections?.faceOf?.("modelSelection");
      if (!face || typeof face.subscribe !== "function" || typeof face.getSnapshot !== "function") {
        return () => {
        };
      }
      const publish = () => {
        try {
          onChange(providerOfSelection(face.getSnapshot()));
        } catch {
          onChange(void 0);
        }
      };
      publish();
      try {
        return face.subscribe(publish) ?? (() => {
        });
      } catch {
        return () => {
        };
      }
    }
  };
}
var current3;
var watchers2 = /* @__PURE__ */ new Set();
function attach2(watcher) {
  if (watcher.stop !== void 0) {
    try {
      watcher.stop();
    } catch {
    }
    watcher.stop = void 0;
  }
  if (current3 === void 0) return;
  try {
    watcher.stop = current3.observe(watcher.sessionId, watcher.onChange);
  } catch {
    watcher.stop = void 0;
  }
}
function setSelectionWatcher(watcher) {
  if (current3 === watcher) return;
  current3 = watcher;
  for (const entry of watchers2) attach2(entry);
}
function installSelectionWatcher(ctx) {
  const view = ctx ?? {};
  const setup = (scope) => {
    try {
      setSelectionWatcher(createSelectionWatcher(scope));
    } catch (err) {
      console.warn("[dsh-connect-madao] model selection watcher unavailable:", err);
    }
    try {
      scope?.effect?.(() => () => setSelectionWatcher(void 0), "dsh-connect-madao: selection watcher");
    } catch {
    }
  };
  try {
    if (typeof view.inject === "function") {
      view.inject(["sessions"], setup);
    } else {
      setSelectionWatcher(createSelectionWatcher(view));
    }
  } catch (err) {
    console.warn("[dsh-connect-madao] model selection watcher unavailable:", err);
  }
}
function observeSelection(sessionId, onChange) {
  const entry = { sessionId, onChange, stop: void 0 };
  watchers2.add(entry);
  attach2(entry);
  return () => {
    if (!watchers2.delete(entry)) return;
    try {
      entry.stop?.();
    } catch {
    }
  };
}

// src/client/ComposerChip.tsx
const { Fragment: Fragment2, jsx: jsx2, jsxs: jsxs2 } = require("react/jsx-runtime");
function colorOf(a) {
  if (!a.enabled) return "#81858c";
  const s = a.status?.state;
  if (s === "ok") return "#2ea043";
  if (s === "temporary") return "#d29922";
  if (s === "error" || s === "expired" || s === "missing") return "#d1242f";
  return "#d29922";
}
function stateText(a) {
  if (!a.enabled) return "\u5DF2\u7981\u7528";
  const s = a.status?.state;
  if (s === "ok") return "\u5DF2\u767B\u5F55";
  if (s === "temporary") return "\u4E34\u65F6\u767B\u5F55\u6001";
  if (s === "expired") return "\u5DF2\u8FC7\u671F";
  if (s === "error") return "\u9519\u8BEF";
  if (s === "missing") return "\u51ED\u8BC1\u7F3A\u5931";
  return "\u672A\u9A8C\u8BC1";
}
function fmtTime2(ms) {
  if (!ms) return "\u2014";
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}
function ComposerChip({ t, sessionId }) {
  const [visible, setVisible] = useState2(getSettings().composerChip);
  useEffect2(() => {
    const stop = subscribeSettings((next) => setVisible(next.composerChip));
    void loadSettings();
    return stop;
  }, []);
  const [onMadao, setOnMadao] = useState2(void 0);
  useEffect2(() => {
    if (!sessionId) return;
    return observeSelection(sessionId, (provider) => setOnMadao(selectionIsMadao(provider)));
  }, [sessionId]);
  useEffect2(() => {
    if (!sessionId) return;
    return observeEfforts(sessionId);
  }, [sessionId]);
  const [accounts, setAccounts] = useState2([]);
  const [open, setOpen] = useState2(false);
  const [busy, setBusy] = useState2(false);
  const [message, setMessage] = useState2(null);
  const boxRef = useRef(null);
  const refresh = useCallback2(async () => {
    try {
      const r = await bridgeJson("/accounts/status", 2e4);
      setAccounts(r.accounts ?? []);
    } catch {
    }
  }, []);
  const refreshDetails = useCallback2(async () => {
    try {
      const r = await bridgeJson(
        "/accounts/overview?credit=1&roles=1&checkin=0",
        45e3
      );
      const byId = new Map((r.accounts ?? []).map((a) => [a.id, a]));
      setAccounts((prev) => prev.map((a) => {
        const d = byId.get(a.id);
        if (!d) return a;
        return { ...a, credit: d.credit, creditExpiry: d.creditExpiry, roles: d.roles };
      }));
    } catch {
    }
  }, []);
  useEffect2(() => {
    void refresh();
    const timer = setInterval(() => {
      void refresh();
    }, 3e4);
    return () => clearInterval(timer);
  }, [refresh]);
  useEffect2(() => {
    if (!open) return;
    void (async () => {
      await refresh();
      await refreshDetails();
    })();
    const onDown = (e) => {
      if (boxRef.current && !boxRef.current.contains(e.target)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open, refresh, refreshDetails]);
  const testOne = useCallback2(async (id) => {
    setBusy(true);
    setMessage(null);
    try {
      const r = await bridgeJson(`/diag/test?account=${encodeURIComponent(id)}`, 9e4);
      setMessage(r.ok ? "\u6D4B\u8BD5\u901A\u8FC7" : `\u6D4B\u8BD5\u5931\u8D25\uFF1A${r.message ?? ""}`);
      await refresh();
    } catch (e) {
      setMessage(`\u6D4B\u8BD5\u5931\u8D25\uFF1A${String(e?.message ?? e)}`);
    } finally {
      setBusy(false);
    }
  }, [refresh]);
  if (!visible || onMadao === false) return null;
  return /* @__PURE__ */ jsxs2("div", { ref: boxRef, style: { position: "relative", display: "inline-flex" }, children: [
    /* @__PURE__ */ jsx2("button", { style: S2.chip, onClick: () => setOpen((v) => !v), title: "\u7801\u9053\u8D26\u53F7\u72B6\u6001", children: accounts.length === 0 ? /* @__PURE__ */ jsxs2(Fragment2, { children: [
      /* @__PURE__ */ jsx2("span", { style: S2.dot("#81858c") }),
      t("chip.idle"),
      " \xB7 \u672A\u914D\u7F6E"
    ] }) : accounts.map((a) => /* @__PURE__ */ jsxs2("span", { style: S2.item, title: `${a.remark}\uFF1A${stateText(a)}${a.status?.message ? ` \xB7 ${a.status.message}` : ""}`, children: [
      /* @__PURE__ */ jsx2("span", { style: S2.dot(colorOf(a)) }),
      /* @__PURE__ */ jsx2("span", { children: a.remark }),
      a.credit && /* @__PURE__ */ jsx2("span", { style: S2.mini, children: fmtCredit(a.credit.remain) })
    ] }, a.id)) }),
    open && /* @__PURE__ */ jsxs2("div", { style: S2.pop, children: [
      /* @__PURE__ */ jsxs2("div", { style: S2.head, children: [
        /* @__PURE__ */ jsx2("b", { children: "\u7801\u9053\u8D26\u53F7" }),
        /* @__PURE__ */ jsxs2("span", { style: { opacity: 0.6 }, children: [
          accounts.length,
          " \u4E2A\u5DF2\u8BBE\u7F6E"
        ] })
      ] }),
      accounts.length === 0 && /* @__PURE__ */ jsx2("div", { style: S2.hint, children: "\u5C1A\u672A\u914D\u7F6E\u8D26\u53F7\uFF0C\u8BF7\u5728\u8BBE\u7F6E\u9875\u201C\u8D26\u53F7\u201D\u4E2D\u65B0\u589E\u3002" }),
      accounts.map((a) => /* @__PURE__ */ jsxs2("div", { style: S2.row, children: [
        /* @__PURE__ */ jsx2("span", { style: S2.dot(colorOf(a)) }),
        /* @__PURE__ */ jsxs2("div", { style: { flex: 1, minWidth: 0 }, children: [
          /* @__PURE__ */ jsx2("div", { style: { fontFamily: "monospace", fontSize: 12 }, children: a.remark }),
          /* @__PURE__ */ jsxs2("div", { style: S2.sub, children: [
            stateText(a),
            " \xB7 STS ",
            a.stsExpiresAt ?? a.status?.stsExpiresAt ? fmtTime2(a.stsExpiresAt ?? a.status?.stsExpiresAt) : "\u672A\u6362\u53D6"
          ] }),
          a.roles?.length ? /* @__PURE__ */ jsx2("div", { style: S2.sub, children: a.roles.join(", ") }) : null,
          a.lastCheckin?.lastResult && /* @__PURE__ */ jsxs2("div", { style: S2.sub, children: [
            "\u7B7E\u5230\uFF1A",
            a.lastCheckin.lastResult,
            a.lastCheckin.lastMessage ? ` \xB7 ${a.lastCheckin.lastMessage}` : ""
          ] }),
          a.status?.message && /* @__PURE__ */ jsx2("div", { style: S2.sub, children: a.status.message }),
          /* @__PURE__ */ jsxs2("div", { style: S2.credit, children: [
            /* @__PURE__ */ jsx2("div", { style: S2.creditTitle, children: "\u79EF\u5206\u989D\u5EA6" }),
            a.credit ? /* @__PURE__ */ jsxs2(Fragment2, { children: [
              /* @__PURE__ */ jsxs2("div", { style: S2.big, children: [
                fmtCredit(a.credit.remain),
                /* @__PURE__ */ jsxs2("span", { style: S2.bigUnit, children: [
                  " / ",
                  fmtCredit(a.credit.total)
                ] })
              ] }),
              /* @__PURE__ */ jsxs2("div", { style: S2.kv, children: [
                /* @__PURE__ */ jsx2("span", { style: S2.k, children: "\u5DF2\u7528" }),
                /* @__PURE__ */ jsx2("span", { style: S2.mono, children: fmtCredit(a.credit.used) }),
                a.credit.bonus ? /* @__PURE__ */ jsxs2(Fragment2, { children: [
                  /* @__PURE__ */ jsx2("span", { style: S2.k, children: "\u8D60\u9001\u4F59\u989D" }),
                  /* @__PURE__ */ jsx2("span", { style: S2.mono, children: fmtCredit(a.credit.bonus.remain) })
                ] }) : null,
                a.credit.basic ? /* @__PURE__ */ jsxs2(Fragment2, { children: [
                  /* @__PURE__ */ jsx2("span", { style: S2.k, children: "\u57FA\u7840\u4F59\u989D" }),
                  /* @__PURE__ */ jsx2("span", { style: S2.mono, children: fmtCredit(a.credit.basic.remain) })
                ] }) : null
              ] })
            ] }) : /* @__PURE__ */ jsx2("div", { style: S2.hint, children: "\u989D\u5EA6\u63A5\u53E3\u672A\u8FD4\u56DE\uFF0C\u7A0D\u540E\u70B9\u5237\u65B0\u91CD\u8BD5" })
          ] })
        ] }),
        /* @__PURE__ */ jsx2("button", { style: S2.miniBtn, disabled: busy, onClick: () => void testOne(a.id), children: "\u6D4B\u8BD5\u5E76\u5237\u65B0\u989D\u5EA6" })
      ] }, a.id)),
      message && /* @__PURE__ */ jsx2("div", { style: S2.msg, children: message }),
      /* @__PURE__ */ jsx2("div", { style: S2.foot, children: /* @__PURE__ */ jsx2("button", { style: S2.miniBtn, onClick: () => {
        void refresh();
        void refreshDetails();
      }, children: "\u5237\u65B0\u72B6\u6001" }) })
    ] })
  ] });
}
var S2 = {
  chip: { display: "inline-flex", alignItems: "center", gap: 8, height: 28, padding: "0 9px", borderRadius: 14, border: "1px solid var(--dsw-alias-border-l2, rgba(0,0,0,.1))", background: "transparent", color: "var(--dsw-alias-label-primary, #0f1115)", fontSize: 12, cursor: "pointer", maxWidth: 520, overflow: "hidden" },
  item: { display: "inline-flex", alignItems: "center", gap: 4, whiteSpace: "nowrap", fontFamily: "monospace", fontSize: 11 },
  mini: { marginLeft: 2, paddingLeft: 6, borderLeft: "1px solid var(--dsw-alias-border-l2, rgba(0,0,0,.1))", fontFamily: "monospace", fontSize: 10, color: "var(--dsw-alias-label-secondary, #61666b)" },
  dot: (c) => ({ width: 7, height: 7, borderRadius: "50%", background: c, flex: "0 0 auto" }),
  pop: { position: "absolute", bottom: "100%", left: 0, marginBottom: 8, width: 340, maxHeight: 360, overflow: "auto", padding: 10, borderRadius: 8, border: "1px solid var(--dsw-alias-border-l2, rgba(0,0,0,.1))", background: "var(--dsw-alias-bg-layer-2, #f4f5f7)", color: "var(--dsw-alias-label-primary, #0f1115)", boxShadow: "0 8px 24px rgba(0,0,0,.18)", zIndex: 50 },
  head: { display: "flex", justifyContent: "space-between", alignItems: "center", fontWeight: 600, fontSize: 12, marginBottom: 8 },
  row: { display: "flex", gap: 8, alignItems: "flex-start", padding: "7px 0", borderTop: "1px solid var(--dsw-alias-border-l2, rgba(0,0,0,.1))" },
  sub: { fontSize: 11, color: "var(--dsw-alias-label-secondary, #61666b)", wordBreak: "break-all" },
  hint: { fontSize: 11, color: "var(--dsw-alias-label-secondary, #61666b)", lineHeight: 1.6 },
  miniBtn: { padding: "2px 7px", borderRadius: 5, border: "1px solid var(--dsw-alias-border-l2, rgba(0,0,0,.1))", background: "transparent", color: "inherit", fontSize: 11, cursor: "pointer", flex: "0 0 auto" },
  msg: { fontSize: 11, marginTop: 6, color: "var(--dsw-alias-label-secondary, #61666b)" },
  foot: { display: "flex", justifyContent: "flex-end", marginTop: 8 },
  credit: { marginTop: 8, paddingTop: 8, borderTop: "1px solid var(--dsw-alias-border-l2, rgba(0,0,0,.1))" },
  creditTitle: { fontSize: 11, fontWeight: 600, marginBottom: 4 },
  big: { fontSize: 22, fontWeight: 600, fontVariantNumeric: "tabular-nums", marginBottom: 5 },
  bigUnit: { fontSize: 12, fontWeight: 400, opacity: 0.55 },
  kv: { display: "grid", gridTemplateColumns: "auto 1fr", gap: "3px 10px", alignItems: "center" },
  k: { opacity: 0.6, fontSize: 11 },
  mono: { fontFamily: "monospace", fontSize: 11 }
};

// src/client/SectionIcon.tsx
const { jsx: jsx3 } = require("react/jsx-runtime");
function SettingsSectionIcon(props) {
  const size = typeof props?.size === "number" ? props.size : 16;
  return jsx3("span", {
    style: {
      display: "inline-flex",
      alignItems: "center",
      justifyContent: "center",
      width: size,
      height: size,
      borderRadius: Math.max(3, Math.round(size * 0.25)),
      background: "linear-gradient(135deg,#c7000b,#ff6a00)",
      color: "#fff",
      fontSize: Math.max(9, Math.round(size * 0.68)),
      fontWeight: 700,
      lineHeight: 1,
      opacity: props?.active === false ? 0.55 : 1,
      flex: "0 0 auto"
    },
    children: "\u7801"
  });
}

// src/client/index.ts
var name = "dsh-connect-madao-client";
var inject = ["slots", "locale"];
var zh = {
  "meta.title": "\u7801\u9053\u8FDE\u63A5\u5668",
  "meta.desc": "\u628A\u534E\u4E3A\u4E91\u7801\u9053\uFF08CodeArts Agent\uFF09\u6A21\u578B\u63A5\u5165 DSH",
  "tab.account": "\u8D26\u53F7",
  "tab.interface": "\u754C\u9762",
  "tab.models": "\u6A21\u578B",
  "tab.diagnostics": "\u8BCA\u65AD",
  "tab.about": "\u5173\u4E8E",
  "account.title": "\u534E\u4E3A\u4E91\u51ED\u8BC1",
  "account.hint": "\u5982\u679C\u8FD0\u884C DSH \u7684\u673A\u5668\u4E0A\u88C5\u8FC7\u5E76\u767B\u5F55\u8FC7\u7801\u9053\u5BA2\u6237\u7AEF\uFF0C\u63D2\u4EF6\u53EF\u81EA\u52A8\u501F\u7528\u5B83\u7684\u767B\u5F55\u6001\u3002\u586B\u4E0A\u6C38\u4E45 AK/SK \u5219\u4FDD\u5B58\u5728 DSH \u5BBF\u4E3B\u673A\uFF0C\u4E4B\u540E\u65E0\u9700\u91CD\u590D\u586B\u5199\u3002",
  "account.sourceTitle": "\u51ED\u8BC1\u4ECE\u54EA\u6765",
  "account.sourceDesc": "\u63D2\u4EF6\u6309\u4E0B\u9762\u7684\u987A\u5E8F\u627E\u51ED\u8BC1\uFF0C\u627E\u5230\u7B2C\u4E00\u4E2A\u80FD\u7528\u7684\u5C31\u7528\uFF0C\u4E0D\u9700\u8981\u4E09\u79CD\u90FD\u914D\u3002",
  "account.sourceEnv": "\u73AF\u5883\u53D8\u91CF MADAO_AK / MADAO_SK",
  "account.sourceFile": "\u4E0A\u9762\u586B\u5199\u7684\u6C38\u4E45 AK/SK",
  "account.sourceCodearts": "\u7801\u9053\u5BA2\u6237\u7AEF\u767B\u5F55\u6001\uFF08\u96F6\u914D\u7F6E\uFF09",
  "account.sourceActive": "\u5F53\u524D\u751F\u6548",
  "account.sourceTemp": "\u4E34\u65F6\u51ED\u8BC1\uFF0C\u5269 {n} \u5206\u949F",
  "account.sourceExpired": "\u5DF2\u8FC7\u671F \xB7 \u6253\u5F00\u4E00\u6B21\u7801\u9053\u8BA9\u5B83\u5237\u65B0\uFF0C\u518D\u70B9\u4E0A\u65B9\u300C\u6D4B\u8BD5\u8FDE\u63A5\u300D",
  "account.sourceTempSoon": "\u5373\u5C06\u8FC7\u671F\uFF0C\u5269 {n} \u5206\u949F \xB7 \u5EFA\u8BAE\u73B0\u5728\u6253\u5F00\u7801\u9053\u5237\u65B0\uFF0C\u6216\u6539\u586B\u6C38\u4E45 AK/SK",
  "account.sourceTempSec": "\u5269 {n} \u79D2\uFF0C\u5373\u5C06\u5931\u6548",
  "account.sourceTempNote": "\u4F60\u7528\u7684\u662F\u4ECE\u7801\u9053\u767B\u5F55\u6001\u501F\u6765\u7684\u4E34\u65F6\u51ED\u8BC1\uFF0C\u51E0\u5C0F\u65F6\u540E\u4F1A\u5931\u6548\u3002\u5931\u6548\u540E\uFF1A\u6253\u5F00\u4E00\u6B21\u7801\u9053\u5BA2\u6237\u7AEF\u8BA9\u5B83\u5237\u65B0\uFF0C\u518D\u70B9\u4E0A\u9762\u7684\u300C\u6D4B\u8BD5\u8FDE\u63A5\u300D\u5373\u53EF\u6062\u590D\u3002\u60F3\u514D\u53BB\u8FD9\u4E00\u6B65\uFF0C\u5C31\u586B\u4E0A\u9762\u7684\u6C38\u4E45 AK/SK \u2014\u2014 \u53EA\u914D\u4E00\u6B21\uFF0C\u63D2\u4EF6\u4F1A\u81EA\u52A8\u6362 STS \u5E76\u7EED\u671F\uFF0C\u4E4B\u540E\u4E0D\u7528\u518D\u7BA1\u3002",
  "account.sourcePermNote": "\u5F53\u524D\u7528\u7684\u662F\u6C38\u4E45\u51ED\u8BC1\uFF0C\u63D2\u4EF6\u4F1A\u81EA\u52A8\u6362\u53D6 STS \u5E76\u5728\u8FC7\u671F\u524D\u7EED\u671F\uFF0C\u65E0\u9700\u518D\u64CD\u4F5C\u3002",
  "account.howToGetAk": "\u600E\u4E48\u62FF\u5230 AK/SK",
  "account.howToGetAkSteps": "\u534E\u4E3A\u4E91\u63A7\u5236\u53F0 \u2192 \u53F3\u4E0A\u89D2\u8D26\u53F7\u540D \u2192 \u6211\u7684\u51ED\u8BC1 \u2192 \u8BBF\u95EE\u5BC6\u94A5 \u2192 \u65B0\u589E\u8BBF\u95EE\u5BC6\u94A5\u3002\u4E0B\u8F7D\u7684 credentials.csv \u91CC Access Key Id \u548C Secret Access Key \u5C31\u5BF9\u5E94\u4E0A\u9762\u4E24\u680F\uFF08Secret \u53EA\u5728\u521B\u5EFA\u65F6\u663E\u793A\u4E00\u6B21\uFF0C\u52A1\u5FC5\u4FDD\u5B58\uFF09\u3002\u4E0D\u9700\u8981\u586B STS\u3002",
  "account.howCodeartsWorks": "\u7B2C 3 \u9879\u662F\u600E\u4E48\u5DE5\u4F5C\u7684",
  "account.howCodeartsWorksDesc": '\u672C\u673A\u88C5\u8FC7\u7801\u9053\u5BA2\u6237\u7AEF\uFF08CodeArts Agent\uFF09\u5E76\u767B\u5F55\u8FC7\u7684\u8BDD\uFF0C\u63D2\u4EF6\u4F1A\u76F4\u63A5\u8BFB\u5B83\u5B58\u5728\u672C\u5730\u7684\u767B\u5F55\u6001\uFF0C\u4F60\u4EC0\u4E48\u90FD\u4E0D\u7528\u586B\u3002\u6CE8\u610F\uFF1A\u63D2\u4EF6\u81EA\u8EAB\u6CA1\u6709\u767B\u5F55\u5165\u53E3\uFF0C\u767B\u5F55\u8FD9\u4E2A\u52A8\u4F5C\u59CB\u7EC8\u5728\u7801\u9053\u5BA2\u6237\u7AEF\u91CC\u5B8C\u6210 \u2014\u2014 \u6240\u4EE5"\u4E0D\u586B\u4E5F\u80FD\u7528"\u7684\u524D\u63D0\u662F\u90A3\u53F0\u673A\u5668\u4E0A\u7801\u9053\u5DF2\u7ECF\u767B\u5F55\u8FC7\u3002',
  "account.needBoth": "Access Key ID \u548C Secret Access Key \u90FD\u8981\u586B\u3002",
  "account.saving": "\u4FDD\u5B58\u4E2D\u2026",
  "account.saveOk": "\u5DF2\u5199\u5165\u78C1\u76D8\u5E76\u7ACB\u5373\u751F\u6548\uFF08\u6765\u6E90\uFF1A{source}\uFF09",
  "account.saveFail": "\u4FDD\u5B58\u5931\u8D25",
  "account.ak": "Access Key ID",
  "account.sk": "Secret Access Key",
  "account.save": "\u4FDD\u5B58",
  "account.saved": "\u5DF2\u4FDD\u5B58",
  "account.test": "\u6D4B\u8BD5\u8FDE\u63A5",
  "account.testing": "\u6D4B\u8BD5\u4E2D\u2026",
  "account.ok": "\u8FDE\u63A5\u6B63\u5E38",
  "account.fail": "\u8FDE\u63A5\u5931\u8D25",
  "account.masked": "\u5DF2\u751F\u6548 \xB7 \u7559\u7A7A\u4FDD\u6301\u4E0D\u53D8\uFF0C\u8F93\u5165\u5373\u8986\u76D6\u65E7\u503C",
  "account.current": "\u5F53\u524D\u8FDE\u63A5",
  "account.refresh": "\u5237\u65B0",
  "account.user": "\u534E\u4E3A\u4E91\u8D26\u53F7",
  "account.credit": "\u79EF\u5206\u989D\u5EA6",
  "account.used": "\u5DF2\u7528",
  "account.noState": "\u6865\u63A5\u670D\u52A1\u672A\u5C31\u7EEA\uFF0C\u7A0D\u540E\u5237\u65B0\u91CD\u8BD5",
  "account.checkin": "\u6BCF\u65E5\u7B7E\u5230",
  "checkin.done": "\u4ECA\u65E5\u5DF2\u7B7E\u5230\uFF0C+{n} \u79EF\u5206\u5DF2\u5230\u8D26",
  "checkin.available": "\u53EF\u9886\u53D6 {n} \u79EF\u5206",
  "checkin.idle": "\u6682\u65E0\u53EF\u9886\u53D6\u7684\u7B7E\u5230\u5956\u52B1",
  "checkin.claim": "\u9886\u53D6",
  "checkin.doing": "\u9886\u53D6\u4E2D\u2026",
  "checkin.unavailable": "\u7B7E\u5230\u72B6\u6001\u6682\u65F6\u67E5\u8BE2\u4E0D\u5230",
  "checkin.all": "\u9886\u5168\u90E8",
  "checkin.allDoing": "\u9886\u53D6\u4E2D\u2026",
  "checkin.allGot": "\u5DF2\u9886\u53D6 {n} \u9879\u6D3B\u52A8",
  "checkin.allNone": "\u6CA1\u6709\u53EF\u9886\u7684\u6D3B\u52A8",
  "checkin.expiring": "\u79EF\u5206\u5373\u5C06\u5230\u671F",
  "checkin.auto": "\u81EA\u52A8\u7B7E\u5230",
  "checkin.autoHint": "\u5F00\u542F\u540E\uFF0C\u63D2\u4EF6\u6BCF\u5206\u949F\u68C0\u67E5\u4E00\u6B21\uFF0C\u53D1\u73B0\u5F53\u5929\u53EF\u9886\u5C31\u81EA\u52A8\u9886\u53D6\uFF08\u6BCF 15 \u5206\u949F\u6700\u591A\u5C1D\u8BD5\u4E00\u6B21\uFF09\u3002\u9ED8\u8BA4\u5173\u95ED\u3002",
  "checkin.autoLast": "\u4E0A\u6B21\uFF1A",
  "checkin.autoIdle": "\u8FD8\u6CA1\u6709\u8FD0\u884C\u8FC7\uFF0C\u7A0D\u540E\u81EA\u52A8\u68C0\u67E5\u3002",
  "ui.hint": "\u8FD9\u91CC\u7684\u5F00\u5173\u70B9\u4E00\u4E0B\u5C31\u751F\u6548\uFF0C\u4E0D\u9700\u8981\u91CD\u542F DSH\u3002",
  "ui.chipSection": "\u8F93\u5165\u6846\u72B6\u6001\u80F6\u56CA",
  "ui.composerChip": "\u663E\u793A\u8F93\u5165\u6846\u300C\u7801\u9053\u300D\u72B6\u6001\u80F6\u56CA",
  "ui.composerChipHint": "\u5173\u6389\u540E\uFF0C\u8F93\u5165\u6846\u53F3\u4FA7\u90A3\u4E2A\u300C\u25CF \u7801\u9053\u300D\u5C0F\u80F6\u56CA\u4E0D\u518D\u51FA\u73B0\uFF1B\u8D26\u53F7\u4E0E\u79EF\u5206\u4ECD\u53EF\u5728\u672C\u9875\u67E5\u770B\u3002",
  "ui.saveFail": "\u4FDD\u5B58\u5931\u8D25",
  "models.title": "\u53EF\u7528\u6A21\u578B",
  "models.hint": "\u4EE5\u4E0B\u6A21\u578B\u53D6\u81EA\u7801\u9053\u7F51\u5173\uFF0C\u5171 {n} \u4E2A\u3002",
  "models.name": "\u540D\u79F0",
  "models.context": "\u4E0A\u4E0B\u6587",
  "models.output": "\u6700\u5927\u8F93\u51FA",
  "models.ratio": "\u8BA1\u8D39\u500D\u7387",
  "models.ratioHint": "\u76F8\u5BF9\u57FA\u51C6\u4EF7\u683C\u7684\u6D88\u8017\u500D\u7387\uFF0C\u8D8A\u4F4E\u8D8A\u7701",
  "models.think": "\u601D\u8003",
  "models.thinkHint": "\u8BE5\u6A21\u578B\u5728\u7801\u9053\u4FA7\u53EF\u9009\u7684\u601D\u8003\u5F3A\u5EA6\u3002\u6CE8\u610F\uFF1A\u7F51\u5173\u7684 chat \u63A5\u53E3\u4E0D\u900F\u4F20\u5F3A\u5EA6\u53C2\u6570\uFF08\u5B9E\u6D4B\u5404\u79CD\u5B57\u6BB5\u540D\u4E0E model \u53D8\u4F53\u5747\u88AB\u5FFD\u7565\uFF09\uFF0C\u56E0\u6B64\u8FD9\u91CC\u7684\u6863\u4F4D\u76EE\u524D\u53EA\u5F71\u54CD DSH \u4FA7\u5C55\u793A\uFF0C\u4E0D\u4F1A\u6539\u53D8\u4E0A\u6E38\u884C\u4E3A\u3002",
  "models.visionHint": "\u7801\u9053\u7F51\u5173\u662F\u5426\u4E3A\u8BE5\u6A21\u578B\u5F00\u653E\u56FE\u7247\u8F93\u5165\u3002\u6CE8\u610F\uFF1A\u6865\u63A5\u76EE\u524D\u53EA\u8F6C\u53D1\u6587\u672C\uFF0C\u56FE\u7247\u4F1A\u5728\u8BF7\u6C42\u6784\u9020\u9636\u6BB5\u88AB\u4E22\u5F03\uFF0C\u56E0\u6B64\u73B0\u5728\u4E0D\u80FD\u771F\u7684\u53D1\u56FE\u3002",
  "models.visionYes": "\u7F51\u5173\u652F\u6301\u56FE\u7247\u8F93\u5165\uFF08\u6865\u63A5\u6682\u53EA\u8F6C\u53D1\u6587\u672C\uFF09",
  "models.visionNo": "\u7F51\u5173\u4E0D\u652F\u6301\u56FE\u7247\u8F93\u5165",
  "diag.title": "\u8BCA\u65AD",
  "diag.run": "\u8FD0\u884C\u81EA\u68C0",
  "diag.running": "\u81EA\u68C0\u4E2D\u2026",
  "diag.credentials": "\u51ED\u8BC1",
  "diag.sts": "STS \u6362\u53D6",
  "diag.handshake": "\u5BC6\u94A5\u534F\u5546",
  "diag.models": "\u6A21\u578B\u6E05\u5355",
  "diag.chat": "\u5BF9\u8BDD\u8FDE\u901A",
  "about.title": "\u5173\u4E8E",
  "about.protocol": "\u534F\u8BAE",
  "about.auth": "\u9274\u6743",
  "about.encrypt": "\u8F7D\u8377\u52A0\u5BC6",
  "chip.ready": "\u7801\u9053",
  "chip.idle": "\u7801\u9053\xB7\u672A\u914D\u7F6E",
  "chip.busy": "\u7801\u9053\xB7\u8BF7\u6C42\u4E2D",
  "chip.account": "\u8D26\u53F7",
  "chip.online": "\u5DF2\u8FDE\u63A5",
  "chip.offline": "\u672A\u8FDE\u63A5",
  "chip.keyId": "keyId",
  "chip.role": "\u89D2\u8272",
  "chip.credit": "\u79EF\u5206\u989D\u5EA6",
  "chip.refresh": "\u5237\u65B0",
  "chip.used": "\u5DF2\u7528",
  "chip.bonus": "\u8D60\u9001\u4F59\u989D",
  "chip.basic": "\u57FA\u7840\u4F59\u989D",
  "chip.tokens": "\u7D2F\u8BA1 token",
  "chip.noCredit": "\u989D\u5EA6\u63A5\u53E3\u672A\u8FD4\u56DE\uFF0C\u7A0D\u540E\u70B9\u5237\u65B0\u91CD\u8BD5",
  "chip.testRefresh": "\u6D4B\u8BD5\u5E76\u5237\u65B0\u989D\u5EA6",
  "chip.testing": "\u68C0\u6D4B\u4E2D\u2026"
};
var en = {
  "meta.title": "CodeArts Connector",
  "meta.desc": "Bring Huawei Cloud CodeArts Agent models into DSH",
  "tab.account": "Account",
  "tab.interface": "Interface",
  "tab.models": "Models",
  "tab.diagnostics": "Diagnostics",
  "tab.about": "About",
  "account.title": "Huawei Cloud credentials",
  "account.hint": "If the CodeArts client is installed and signed in on the DSH host, the plugin can borrow its login state. Permanent AK/SK entered here are saved on the DSH host for future use.",
  "account.sourceTitle": "Where the credential comes from",
  "account.sourceDesc": "The plugin tries these in order and uses the first usable one \u2014 you do not need all three.",
  "account.sourceEnv": "Environment variables MADAO_AK / MADAO_SK",
  "account.sourceFile": "Permanent AK/SK entered above",
  "account.sourceCodearts": "CodeArts client login state (zero config)",
  "account.sourceActive": "in use",
  "account.sourceTemp": "temporary, {n} min left",
  "account.sourceExpired": "expired \xB7 open CodeArts once so it refreshes, then retry the connection test",
  "account.sourceTempSoon": "expiring in {n} min \xB7 refresh CodeArts now, or use permanent AK/SK",
  "account.sourceTempSec": "{n}s left, about to expire",
  "account.sourceTempNote": 'You are using a temporary credential borrowed from the CodeArts login state; it stops working after a few hours. To recover: open the CodeArts client once so it refreshes, then click "Test connection" above. To skip this entirely, enter permanent AK/SK above \u2014 one-time setup, and the plugin keeps exchanging and renewing STS by itself.',
  "account.sourcePermNote": "Using a permanent credential. The plugin exchanges STS automatically and renews it before expiry \u2014 nothing left to do.",
  "account.howToGetAk": "How to get AK/SK",
  "account.howToGetAkSteps": 'Huawei Cloud console \u2192 account menu (top right) \u2192 My Credentials \u2192 Access Keys \u2192 Create Access Key. In the downloaded credentials.csv, "Access Key Id" and "Secret Access Key" are the two fields above (the secret is shown only once \u2014 save it). Do not fill in STS.',
  "account.howCodeartsWorks": "How option 3 works",
  "account.howCodeartsWorksDesc": 'If the CodeArts client is installed and signed in on this machine, the plugin reads its local login state directly \u2014 nothing to fill in. Note: the plugin has no login screen of its own; signing in always happens in the CodeArts client. So "works with no setup" assumes CodeArts is already signed in on that machine.',
  "account.needBoth": "Both Access Key ID and Secret Access Key are required.",
  "account.saving": "Saving\u2026",
  "account.saveOk": "Written to disk and applied immediately (source: {source})",
  "account.saveFail": "Save failed",
  "account.ak": "Access Key ID",
  "account.sk": "Secret Access Key",
  "account.save": "Save",
  "account.saved": "Saved",
  "account.test": "Test connection",
  "account.testing": "Testing\u2026",
  "account.ok": "Connected",
  "account.fail": "Connection failed",
  "account.masked": "Active \xB7 leave blank to keep, type to replace",
  "account.current": "Current connection",
  "account.refresh": "Refresh",
  "account.user": "Huawei Cloud account",
  "account.credit": "Credits",
  "account.used": "used",
  "account.noState": "Bridge not ready, try Refresh again",
  "account.checkin": "Daily check-in",
  "checkin.done": "Checked in today, +{n} credits added",
  "checkin.available": "{n} credits available",
  "checkin.idle": "Nothing to claim right now",
  "checkin.claim": "Claim",
  "checkin.doing": "Claiming\u2026",
  "checkin.unavailable": "Check-in status unavailable",
  "checkin.all": "Claim all",
  "checkin.allDoing": "Claiming\u2026",
  "checkin.allGot": "Claimed {n} campaign(s)",
  "checkin.allNone": "Nothing to claim",
  "checkin.expiring": "Credits expiring soon",
  "checkin.auto": "Auto check-in",
  "checkin.autoHint": "When on, the plugin checks once a minute and claims the daily reward as soon as it is available (at most one attempt every 15 minutes). Off by default.",
  "checkin.autoLast": "Last: ",
  "checkin.autoIdle": "Has not run yet; it will check shortly.",
  "ui.hint": "These switches take effect immediately \u2014 no DSH restart needed.",
  "ui.chipSection": "Composer status chip",
  "ui.composerChip": "Show the CodeArts status chip in the composer",
  "ui.composerChipHint": "When off, the small \u201C\u25CF CodeArts\u201D chip beside the composer is hidden. Account and credits stay available on this page.",
  "ui.saveFail": "Save failed",
  "models.title": "Available models",
  "models.hint": "{n} models from the CodeArts gateway.",
  "models.name": "Name",
  "models.context": "Context",
  "models.output": "Max output",
  "models.ratio": "Rate",
  "models.ratioHint": "Credit multiplier vs. baseline price; lower is cheaper",
  "models.think": "Thinking",
  "models.thinkHint": "Thinking strengths offered by CodeArts. Note: the gateway chat endpoint does not forward a strength parameter (every field name and model-id variant probed was ignored), so these levels currently affect display only, not upstream behaviour.",
  "models.visionHint": "Whether the CodeArts gateway opens image input for this model. Note: the bridge forwards text only, so images are dropped when building the request.",
  "models.visionYes": "Gateway supports images (bridge forwards text only)",
  "models.visionNo": "Gateway: text only",
  "diag.title": "Diagnostics",
  "diag.run": "Run check",
  "diag.running": "Running\u2026",
  "diag.credentials": "Credentials",
  "diag.sts": "STS exchange",
  "diag.handshake": "Key exchange",
  "diag.models": "Model list",
  "diag.chat": "Chat",
  "about.title": "About",
  "about.protocol": "Protocol",
  "about.auth": "Auth",
  "about.encrypt": "Payload encryption",
  "chip.ready": "CodeArts",
  "chip.idle": "CodeArts \xB7 unset",
  "chip.busy": "CodeArts \xB7 busy",
  "chip.account": "Account",
  "chip.online": "Connected",
  "chip.offline": "Not connected",
  "chip.keyId": "keyId",
  "chip.role": "Role",
  "chip.credit": "Credits",
  "chip.refresh": "Refresh",
  "chip.used": "Used",
  "chip.bonus": "Bonus",
  "chip.basic": "Basic",
  "chip.tokens": "Total tokens",
  "chip.noCredit": "Credit endpoint unavailable, try Refresh later",
  "chip.testRefresh": "Test & refresh",
  "chip.testing": "Testing\u2026"
};
function apply(ctx) {
  const namespace = "settings.madao";
  installEffortObserver(ctx);
  installSelectionWatcher(ctx);
  try {
    ctx.effect(
      () => ctx.locale.register(namespace, { zh, en }),
      "dsh-connect-madao: settings copy"
    );
  } catch (err) {
    console.warn("[dsh-connect-madao] locale register failed:", err);
  }
  const t = ctx.locale.bind(namespace);
  const registerCard = (slotName) => {
    try {
      return ctx.slots.inject(
        slotName,
        () => ctx.slots.register(
          {
            name: slotName,
            key: "dsh-connect-madao",
            priority: 40,
            inject: () => ({ t })
          },
          CodeArtsPanel
        )
      );
    } catch (err) {
      console.error(`[dsh-connect-madao] slot "${slotName}" register failed:`, err);
      return void 0;
    }
  };
  registerCard("plugins.bundle.config");
  const SETTINGS_SECTION_ID = "dsh-connect-madao";
  try {
    ctx.slots.inject(
      "settings.section",
      () => ctx.slots.register(
        {
          name: "settings.section",
          id: SETTINGS_SECTION_ID,
          order: 55,
          label: () => t("meta.title"),
          locale: namespace,
          inject: () => ({ t, surface: "settings" })
        },
        CodeArtsPanel
      )
    );
  } catch (err) {
    console.error("[dsh-connect-madao] settings.section register failed:", err);
  }
  try {
    ctx.slots.inject(
      "settings.section.icon",
      () => ctx.slots.register(
        { name: "settings.section.icon", id: SETTINGS_SECTION_ID, locale: namespace },
        SettingsSectionIcon
      )
    );
  } catch (err) {
    console.warn("[dsh-connect-madao] settings nav icon register failed (page unaffected):", err);
  }
  try {
    ctx.slots.inject(
      "conversation.input.right",
      () => ctx.slots.register(
        {
          name: "conversation.input.right",
          id: "dsh-connect-madao-chip",
          order: 6,
          locale: namespace,
          // 会话级 slot 的注入回调首参是 sessionId（渲染器声明派生参数）。
          inject: (...args) => ({
            t,
            sessionId: typeof args[0] === "string" ? args[0] : void 0
          })
        },
        ComposerChip
      )
    );
  } catch (err) {
    console.warn("[dsh-connect-madao] composer chip register failed:", err);
  }
}
exports.apply = apply;
exports.inject = inject;
exports.name = name;
		return module.exports;
	}
});
