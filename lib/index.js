var __defProp = Object.defineProperty;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __esm = (fn, res, err) => function __init() {
  if (err) throw err[0];
  try {
    return fn && (res = (0, fn[__getOwnPropNames(fn)[0]])(fn = 0)), res;
  } catch (e) {
    throw err = [e], e;
  }
};
var __export = (target, all) => {
  for (var name2 in all)
    __defProp(target, name2, { get: all[name2], enumerable: true });
};

// src/models.ts
var models_exports = {};
__export(models_exports, {
  FALLBACK_MODELS: () => FALLBACK_MODELS,
  discoverModels: () => discoverModels
});
function normalizeMaxOutput(fromGateway, fallback) {
  const raw = Number(fromGateway);
  if (Number.isFinite(raw) && raw > 0) return Math.round(raw);
  const fb = Number(fallback);
  return Number.isFinite(fb) && fb > 0 ? Math.round(fb) : DEFAULT_MAX_OUTPUT;
}
async function discoverModels(client) {
  try {
    const raw = await client.getJson("/v1/model/builtin");
    const list = raw?.builtinModels ?? [];
    if (list.length === 0) return { models: FALLBACK_MODELS, source: "fallback", error: "\u7F51\u5173\u8FD4\u56DE\u7A7A\u6E05\u5355" };
    let variants = {};
    try {
      const tv = await client.postJson("/v1/model/thinking-variants", {
        model_names: list.map((m) => m.model_id)
      });
      variants = tv?.variants ?? {};
    } catch {
    }
    const models = list.filter((m) => m.model_id && m.enable !== false).map((m) => {
      const v = variants[m.model_id];
      const fb = FALLBACK_MODELS.find((f) => f.id === m.model_id);
      return {
        id: m.model_id,
        name: m.model_name || m.model_id,
        context: m.context_window ?? fb?.context ?? 0,
        // 单次输出上限以上游网关返回值为准；只有网关缺失/非法时才用兜底。
        maxOutput: normalizeMaxOutput(m.max_tokens, fb?.maxOutput),
        ratio: m.credit?.[0]?.ratio_display,
        supportsImages: m.supports_images === true,
        strengths: v?.strengths ?? [],
        defaultStrength: v?.default_strength || void 0,
        description: m.model_desc
      };
    });
    return { models, source: "gateway" };
  } catch (e) {
    return { models: FALLBACK_MODELS, source: "fallback", error: String(e?.message ?? e) };
  }
}
var DEFAULT_MAX_OUTPUT, FALLBACK_MODELS;
var init_models = __esm({
  "src/models.ts"() {
    DEFAULT_MAX_OUTPUT = 32768;
    FALLBACK_MODELS = [
      { id: "deepseek-v4.1-flash", name: "DeepSeek-V4.1-Flash", context: 1048576, maxOutput: 32768, ratio: "0.18x", supportsImages: true, strengths: [] },
      { id: "deepseek-v4.1-flash-1017", name: "DeepSeek-V4.1-Flash-1017", context: 1048576, maxOutput: 32768, ratio: "0.18x", supportsImages: true, strengths: [] },
      { id: "glm-5.3", name: "GLM-5.3", context: 1048576, maxOutput: 32768, ratio: "0.79x", supportsImages: false, strengths: [] },
      { id: "glm-5.3-flash", name: "GLM-5.3-Flash", context: 1048576, maxOutput: 32768, ratio: "0.08x", supportsImages: true, strengths: [] },
      { id: "GLM-5.2", name: "GLM-5.2", context: 202752, maxOutput: 32768, ratio: "0.7x", supportsImages: false, strengths: ["high", "max"], defaultStrength: "high" },
      { id: "glm-5.2-sft-harmony", name: "GLM-5.2-ArkTS-SPARK", context: 202752, maxOutput: 32768, ratio: "0.7x", supportsImages: false, strengths: ["high", "max"], defaultStrength: "high" },
      { id: "kimi-k3", name: "Kimi-K3", context: 1048576, maxOutput: 32768, ratio: "2.38x", supportsImages: true, strengths: [] },
      { id: "kimi-k3.1-pro", name: "Kimi-K3.1-Pro", context: 1048576, maxOutput: 32768, ratio: "1.63x", supportsImages: true, strengths: [] },
      { id: "openpangu-2.0-pro", name: "OpenPangu-2.0-Pro", context: 524288, maxOutput: 32768, ratio: "0.7x", supportsImages: false, strengths: [] },
      { id: "openpangu-2.0-flash", name: "OpenPangu-2.0-Flash", context: 524288, maxOutput: 32768, ratio: "0.32x", supportsImages: false, strengths: [] },
      { id: "speed", name: "\u667A\u901F\u6A21\u5F0F", context: 1048576, maxOutput: 32768, ratio: "0.18x", supportsImages: false, strengths: [] }
    ];
  }
});

// src/server.ts
import { createHash as createHash6 } from "node:crypto";
import { createServer } from "node:http";
import { writeFileSync } from "node:fs";
import { join as join6 } from "node:path";

// src/client.ts
import { createHash as createHash3, randomUUID } from "node:crypto";

// src/protocol/sign.ts
import { createHash, createHmac } from "node:crypto";
var SIGN_ALGO = "SDK-HMAC-SHA256";
function formatSdkDate(d = /* @__PURE__ */ new Date()) {
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}T${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}Z`;
}
function canonicalUri(pathname) {
  const encoded = pathname.split("/").map((seg) => encodeURIComponent(seg)).join("/");
  return encoded.endsWith("/") ? encoded : `${encoded}/`;
}
function canonicalHeaders(headers) {
  const lower = /* @__PURE__ */ new Map();
  for (const [k, v] of Object.entries(headers)) lower.set(k.toLowerCase(), v);
  const names = [...lower.keys()].sort((a, b) => a.localeCompare(b));
  const block = names.map((n) => `${n}:${(lower.get(n) ?? "").replace(/[\r\n]/g, " ").trim()}
`).join("");
  return { block, signed: names.join(";") };
}
function signRequest(input) {
  const { method, url, contentType, credentials } = input;
  const sdkDate = input.sdkDate ?? formatSdkDate();
  const payloadHash = input.bodyBytes ? createHash("sha256").update(input.bodyBytes).digest("hex") : createHash("sha256").update(input.body ?? "").digest("hex");
  const host = url.port && !isDefaultPort(url.protocol, url.port) ? `${url.hostname}:${url.port}` : url.hostname;
  const toSign = {
    Host: host,
    "X-Sdk-Date": sdkDate,
    "X-Security-Token": credentials.securityToken
  };
  if (contentType) toSign["Content-Type"] = contentType;
  const { block, signed } = canonicalHeaders(toSign);
  const canonicalRequest = [
    method.toUpperCase(),
    canonicalUri(url.pathname),
    url.search ? url.search.slice(1) : "",
    block,
    signed,
    payloadHash
  ].join("\n");
  const stringToSign = [
    SIGN_ALGO,
    sdkDate,
    createHash("sha256").update(canonicalRequest).digest("hex")
  ].join("\n");
  const signature = createHmac("sha256", credentials.sk).update(stringToSign).digest("hex");
  const out = {
    Host: host,
    "X-Sdk-Date": sdkDate,
    "X-Security-Token": credentials.securityToken,
    Authorization: `${SIGN_ALGO} Access=${credentials.ak}, SignedHeaders=${signed}, Signature=${signature}`
  };
  if (contentType) out["Content-Type"] = contentType;
  return out;
}
function isDefaultPort(protocol, port) {
  return protocol === "https:" && port === "443" || protocol === "http:" && port === "80";
}

// src/protocol/crypto.ts
import { createECDH, createHash as createHash2, randomBytes } from "node:crypto";

// src/protocol/sm4.ts
var SBOX = new Uint8Array([
  214,
  144,
  233,
  254,
  204,
  225,
  61,
  183,
  22,
  182,
  20,
  194,
  40,
  251,
  44,
  5,
  43,
  103,
  154,
  118,
  42,
  190,
  4,
  195,
  170,
  68,
  19,
  38,
  73,
  134,
  6,
  153,
  156,
  66,
  80,
  244,
  145,
  239,
  152,
  122,
  51,
  84,
  11,
  67,
  237,
  207,
  172,
  98,
  228,
  179,
  28,
  169,
  201,
  8,
  232,
  149,
  128,
  223,
  148,
  250,
  117,
  143,
  63,
  166,
  71,
  7,
  167,
  252,
  243,
  115,
  23,
  186,
  131,
  89,
  60,
  25,
  230,
  133,
  79,
  168,
  104,
  107,
  129,
  178,
  113,
  100,
  218,
  139,
  248,
  235,
  15,
  75,
  112,
  86,
  157,
  53,
  30,
  36,
  14,
  94,
  99,
  88,
  209,
  162,
  37,
  34,
  124,
  59,
  1,
  33,
  120,
  135,
  212,
  0,
  70,
  87,
  159,
  211,
  39,
  82,
  76,
  54,
  2,
  231,
  160,
  196,
  200,
  158,
  234,
  191,
  138,
  210,
  64,
  199,
  56,
  181,
  163,
  247,
  242,
  206,
  249,
  97,
  21,
  161,
  224,
  174,
  93,
  164,
  155,
  52,
  26,
  85,
  173,
  147,
  50,
  48,
  245,
  140,
  177,
  227,
  29,
  246,
  226,
  46,
  130,
  102,
  202,
  96,
  192,
  41,
  35,
  171,
  13,
  83,
  78,
  111,
  213,
  219,
  55,
  69,
  222,
  253,
  142,
  47,
  3,
  255,
  106,
  114,
  109,
  108,
  91,
  81,
  141,
  27,
  175,
  146,
  187,
  221,
  188,
  127,
  17,
  217,
  92,
  65,
  31,
  16,
  90,
  216,
  10,
  193,
  49,
  136,
  165,
  205,
  123,
  189,
  45,
  116,
  208,
  18,
  184,
  229,
  180,
  176,
  137,
  105,
  151,
  74,
  12,
  150,
  119,
  126,
  101,
  185,
  241,
  9,
  197,
  110,
  198,
  132,
  24,
  240,
  125,
  236,
  58,
  220,
  77,
  32,
  121,
  238,
  95,
  62,
  215,
  203,
  57,
  72
]);
var CK = new Uint32Array([
  462357,
  472066609,
  943670861,
  1415275113,
  1886879365,
  2358483617,
  2830087869,
  3301692121,
  3773296373,
  4228057617,
  404694573,
  876298825,
  1347903077,
  1819507329,
  2291111581,
  2762715833,
  3234320085,
  3705924337,
  4177462797,
  337322537,
  808926789,
  1280531041,
  1752135293,
  2223739545,
  2695343797,
  3166948049,
  3638552301,
  4110090761,
  269950501,
  741554753,
  1213159005,
  1684763257
]);
var FK = new Uint32Array([2746333894, 1453994832, 1736282519, 2993693404]);
function rotl(x, n) {
  n &= 31;
  return (x << n | x >>> 32 - n) >>> 0;
}
function tau(a) {
  return (SBOX[a >>> 24 & 255] << 24 | SBOX[a >>> 16 & 255] << 16 | SBOX[a >>> 8 & 255] << 8 | SBOX[a & 255]) >>> 0;
}
function t1(x) {
  const a = tau(x);
  return (a ^ rotl(a, 2) ^ rotl(a, 10) ^ rotl(a, 18) ^ rotl(a, 24)) >>> 0;
}
function t2(x) {
  const a = tau(x);
  return (a ^ rotl(a, 13) ^ rotl(a, 23)) >>> 0;
}
function u32be(b, off) {
  return (b[off] << 24 | b[off + 1] << 16 | b[off + 2] << 8 | b[off + 3]) >>> 0;
}
function w32be(b, off, v) {
  b[off] = v >>> 24 & 255;
  b[off + 1] = v >>> 16 & 255;
  b[off + 2] = v >>> 8 & 255;
  b[off + 3] = v & 255;
}
function expandKey(key) {
  const k = new Uint32Array(36);
  k[0] = (u32be(key, 0) ^ FK[0]) >>> 0;
  k[1] = (u32be(key, 4) ^ FK[1]) >>> 0;
  k[2] = (u32be(key, 8) ^ FK[2]) >>> 0;
  k[3] = (u32be(key, 12) ^ FK[3]) >>> 0;
  const rk = new Uint32Array(32);
  for (let i = 0; i < 32; i++) {
    k[i + 4] = (k[i] ^ t2((k[i + 1] ^ k[i + 2] ^ k[i + 3] ^ CK[i]) >>> 0)) >>> 0;
    rk[i] = k[i + 4];
  }
  return rk;
}
function sm4Block(rk, input, off, out, outOff) {
  const x = new Uint32Array(36);
  x[0] = u32be(input, off);
  x[1] = u32be(input, off + 4);
  x[2] = u32be(input, off + 8);
  x[3] = u32be(input, off + 12);
  for (let i = 0; i < 32; i++) {
    x[i + 4] = (x[i] ^ t1((x[i + 1] ^ x[i + 2] ^ x[i + 3] ^ rk[i]) >>> 0)) >>> 0;
  }
  w32be(out, outOff, x[35]);
  w32be(out, outOff + 4, x[34]);
  w32be(out, outOff + 8, x[33]);
  w32be(out, outOff + 12, x[32]);
}
function gfMul(x, y) {
  const z = new Uint8Array(16);
  const v = new Uint8Array(y);
  for (let i = 0; i < 128; i++) {
    const bit = x[i >> 3] >>> 7 - (i & 7) & 1;
    if (bit) {
      for (let j = 0; j < 16; j++) z[j] ^= v[j];
    }
    const lsb = v[15] & 1;
    for (let j = 15; j > 0; j--) {
      v[j] = (v[j] >>> 1 | (v[j - 1] & 1) << 7) & 255;
    }
    v[0] = v[0] >>> 1 & 255;
    if (lsb) v[0] ^= 225;
  }
  return z;
}
function ghashBlocks(h, data) {
  let y = new Uint8Array(16);
  const nBlocks = Math.ceil(data.length / 16);
  for (let i = 0; i < nBlocks; i++) {
    const block = new Uint8Array(16);
    const start = i * 16;
    block.set(data.subarray(start, Math.min(start + 16, data.length)));
    for (let j = 0; j < 16; j++) y[j] ^= block[j];
    y = gfMul(y, h);
  }
  return y;
}
function inc32(counter) {
  for (let i = 15; i >= 12; i--) {
    counter[i] = counter[i] + 1 & 255;
    if (counter[i] !== 0) break;
  }
}
function gctr(rk, icb, data) {
  if (data.length === 0) return new Uint8Array(0);
  const out = new Uint8Array(data.length);
  const cb = new Uint8Array(icb);
  const ks = new Uint8Array(16);
  let off = 0;
  while (off < data.length) {
    sm4Block(rk, cb, 0, ks, 0);
    const len = Math.min(16, data.length - off);
    for (let i = 0; i < len; i++) out[off + i] = data[off + i] ^ ks[i];
    off += len;
    inc32(cb);
  }
  return out;
}
function ghashInput(aad, ct) {
  const aadPad = Math.ceil(aad.length / 16) * 16;
  const ctPad = Math.ceil(ct.length / 16) * 16;
  const total = aadPad + ctPad + 16;
  const buf = new Uint8Array(total);
  buf.set(aad, 0);
  buf.set(ct, aadPad);
  const aadBits = BigInt(aad.length) * 8n;
  const ctBits = BigInt(ct.length) * 8n;
  const tail = aadPad + ctPad;
  for (let i = 0; i < 8; i++) {
    buf[tail + 7 - i] = Number(aadBits >> BigInt(8 * i) & 0xffn);
    buf[tail + 15 - i] = Number(ctBits >> BigInt(8 * i) & 0xffn);
  }
  return buf;
}
function gcmSetup(key, iv) {
  const rk = expandKey(key);
  const h = new Uint8Array(16);
  sm4Block(rk, new Uint8Array(16), 0, h, 0);
  const j0 = new Uint8Array(16);
  j0.set(iv.subarray(0, Math.min(12, iv.length)));
  j0[15] = 1;
  return { rk, h, j0 };
}
function computeTag(rk, h, j0, aad, ct) {
  const s = ghashBlocks(h, ghashInput(aad, ct));
  const ekj0 = gctr(rk, j0, new Uint8Array(16));
  const tag = new Uint8Array(16);
  for (let i = 0; i < 16; i++) tag[i] = s[i] ^ ekj0[i];
  return tag;
}
function sm4GcmEncrypt(key, iv, plaintext, aad) {
  const { rk, h, j0 } = gcmSetup(new Uint8Array(key), new Uint8Array(iv));
  const icb = new Uint8Array(j0);
  inc32(icb);
  const ct = gctr(rk, icb, new Uint8Array(plaintext));
  const tag = computeTag(rk, h, j0, new Uint8Array(aad), ct);
  return { ciphertext: Buffer.from(ct), tag: Buffer.from(tag) };
}
function sm4GcmDecrypt(key, iv, ciphertext, tag, aad) {
  const { rk, h, j0 } = gcmSetup(new Uint8Array(key), new Uint8Array(iv));
  const ct = new Uint8Array(ciphertext);
  const expected = computeTag(rk, h, j0, new Uint8Array(aad), ct);
  if (tag.length !== 16) throw new Error("SM4-GCM: tag must be 16 bytes");
  let diff = 0;
  for (let i = 0; i < 16; i++) diff |= expected[i] ^ tag[i];
  if (diff !== 0) throw new Error("SM4-GCM: authentication tag mismatch");
  const icb = new Uint8Array(j0);
  inc32(icb);
  return Buffer.from(gctr(rk, icb, ct));
}

// src/protocol/crypto.ts
var CURVE = "prime256v1";
var SM4_ALGO = "sm4-gcm";
var KEY_BYTES = 16;
var IV_BYTES = 12;
function randomIv() {
  return randomBytes(IV_BYTES);
}
function deriveSessionKey(sharedSecret) {
  return createHash2("sha256").update(sharedSecret).digest().subarray(0, KEY_BYTES);
}
function createEcdhPair() {
  const ecdh = createECDH(CURVE);
  const publicKey = ecdh.generateKeys();
  return { ecdh, publicKeyB64: publicKey.toString("base64") };
}
function completeKeyExchange(pair, serverPublicKeyB64, keyId, expiresInSec) {
  const serverPub = Buffer.from(serverPublicKeyB64, "base64");
  const shared = pair.ecdh.computeSecret(serverPub);
  return {
    keyId,
    key: deriveSessionKey(shared),
    expiresAt: Date.now() + (expiresInSec > 0 ? expiresInSec * 1e3 : 72e5)
  };
}
function encryptRequest(key, plaintext, method, pathname, timestamp = Date.now()) {
  const iv = randomIv();
  const aad = Buffer.from(`${method}|${pathname}|${timestamp}`, "utf8");
  const { ciphertext: ct, tag } = sm4GcmEncrypt(key.key, iv, plaintext, aad);
  return {
    body: Buffer.from(ct.toString("base64"), "utf8"),
    headers: {
      "Content-Type": "application/octet-stream",
      "X-Encrypt-Algo": SM4_ALGO,
      "X-Encrypt-Key-Id": key.keyId,
      "X-Encrypt-Iv": iv.toString("base64"),
      "X-Encrypt-Tag": tag.toString("base64"),
      "X-Encrypt-Ts": String(timestamp)
    }
  };
}
function decryptStreamChunk(key, block, _method, _pathname, _timestamp, chunkIndex) {
  const parts = block.split(":");
  if (parts.length !== 3) {
    throw new Error(`Invalid encrypted SSE chunk: expected 3 fields, got ${parts.length}`);
  }
  const iv = Buffer.from(parts[0], "base64");
  const tag = Buffer.from(parts[1], "base64");
  const ct = Buffer.from(parts[2], "base64");
  const aad = Buffer.from(`${key.keyId}|${chunkIndex}`, "utf8");
  const plain = sm4GcmDecrypt(key.key, iv, ct, tag, aad);
  return plain.toString("utf8");
}

// src/client.ts
var DEFAULT_GATEWAY = "https://snap-access.cn-north-4.myhuaweicloud.com";
var CHAT_PATH = "/api/v2/chat/completions";
var KEY_EXCHANGE_PATH = "/api/v1/security/key-exchange";
var MODELS_PATH = "/v1/model/builtin";
var REFRESH_MARGIN_MS = 3e5;
var DEFAULT_IDENTITY = {
  pluginName: "codemate_vscode",
  pluginVersion: "26.11.100",
  ideName: "VSCode",
  ideVersion: "26.11.100"
};
var MadaoClient = class {
  gateway;
  creds;
  fetchImpl;
  identity;
  language;
  defaultSessionId;
  sessionKey = null;
  negotiating = null;
  constructor(opts) {
    this.gateway = (opts.gateway ?? DEFAULT_GATEWAY).replace(/\/+$/, "");
    this.creds = opts.credentials;
    this.fetchImpl = opts.fetch ?? globalThis.fetch.bind(globalThis);
    this.identity = { ...DEFAULT_IDENTITY, ...opts.identity };
    this.language = opts.language ?? "zh-cn";
    this.defaultSessionId = opts.sessionId ?? `madao-${createHash3("sha256").update(opts.credentials.ak ?? "default").digest("hex").slice(0, 16)}`;
  }
  // ── 密钥协商 ────────────────────────────────────────────────
  /** 取可用会话密钥；过期或临期则重新协商。并发调用只会触发一次协商。 */
  async ensureSessionKey() {
    if (this.sessionKey && Date.now() < this.sessionKey.expiresAt - REFRESH_MARGIN_MS) {
      return this.sessionKey;
    }
    if (this.negotiating) return this.negotiating;
    this.negotiating = this.negotiate().finally(() => {
      this.negotiating = null;
    });
    return this.negotiating;
  }
  async negotiate() {
    const url = new URL(this.gateway + KEY_EXCHANGE_PATH);
    const pair = createEcdhPair();
    const body = JSON.stringify({
      clientPublicKey: pair.publicKeyB64,
      sessionId: randomHex(16),
      timestamp: Date.now()
    });
    const headers = signRequest({
      method: "POST",
      url,
      contentType: "application/json",
      body,
      credentials: this.creds
    });
    const res = await this.fetchImpl(url, {
      method: "POST",
      headers: { ...headers, "User-Agent": `codearts/${this.identity.ideVersion}` },
      body
    });
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new Error(`key-exchange failed: HTTP ${res.status} ${text.slice(0, 300)}`);
    }
    const json2 = await res.json();
    if (!json2.keyId || !json2.serverPublicKey) {
      throw new Error("key-exchange response missing keyId/serverPublicKey");
    }
    this.sessionKey = completeKeyExchange(pair, json2.serverPublicKey, json2.keyId, json2.expiresIn ?? 7200);
    return this.sessionKey;
  }
  /** 丢弃缓存密钥（凭证轮换后调用）。 */
  resetSessionKey() {
    this.sessionKey = null;
  }
  // ── chat ────────────────────────────────────────────────────
  /**
   * 发起一次加密 chat 请求，返回已解密的 SSE 文本事件流。
   *
   * @param payload 上游期望的请求体（JSON 可序列化）
   * @param extraHeaders 额外请求头
   * @param signal 取消信号。调用方在「用户点停止 / 客户端断开」时 abort，
   *   网关侧的生成会随之中断 —— 不传就等于把 token 烧到流自然结束。
   */
  async chatStream(payload, extraHeaders = {}, signal) {
    const key = await this.ensureSessionKey();
    const url = new URL(this.gateway + CHAT_PATH);
    const ts = Date.now();
    const plaintext = Buffer.from(JSON.stringify(payload), "utf8");
    const { body, headers: encHeaders } = encryptRequest(key, plaintext, "POST", CHAT_PATH, ts);
    const signed = signRequest({
      method: "POST",
      url,
      contentType: encHeaders["Content-Type"],
      bodyBytes: body,
      credentials: this.creds
    });
    const res = await this.fetchImpl(url, {
      method: "POST",
      headers: {
        ...signed,
        ...encHeaders,
        Accept: "text/event-stream",
        "X-Encrypt-Capable": "sm4-gcm",
        "User-Agent": `ai-sdk/provider-utils/4.0.21 runtime/bun/1.3.14`,
        ...this.identityHeaders(),
        // 会话与消息标识：网关据此判断"还是同一个会话"。
        // 缺了这两个头，每次请求都会被算作新会话，3 个并发名额很快耗尽
        // 并持续报 TM.00001041。调用方可通过 extraHeaders 覆盖。
        "user-session-id": this.defaultSessionId,
        "user-msg-id": randomUUID(),
        ...extraHeaders
      },
      body,
      ...signal ? { signal } : {}
    });
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new Error(`chat failed: HTTP ${res.status} ${await this.describeError(text, key)}`);
    }
    const respAlgo = res.headers.get("x-encrypt-algo");
    if (respAlgo !== "sm4-gcm") {
      return res.body;
    }
    return decryptSseStream(res.body, key, "POST", CHAT_PATH, ts);
  }
  // ── 只读接口（明文，无需加密） ──────────────────────────────
  /**
   * 会话心跳。标记当前会话 busy / idle。
   *
   * 网关按 `user-session-id` 计并发会话数（上限 3 个，超了报 TM.00001041）。
   * 对话结束标 idle 能让名额及时释放，不至于挂满两小时。
   *
   * 失败不抛错 —— 这只是优化项，不影响对话本身。
   */
  async heartbeat(status, sessionId) {
    try {
      const path = `/snap-manager/v1/chat-session/heartbeat?status=${status}`;
      const url = new URL(this.gateway + path);
      const headers = signRequest({
        method: "PUT",
        url,
        contentType: null,
        body: "",
        credentials: this.creds
      });
      const res = await this.fetchImpl(url, {
        method: "PUT",
        headers: {
          ...headers,
          "User-Agent": `codearts/${this.identity.ideVersion}`,
          "Agent-Type": "PromptCenter",
          "x-language": this.language,
          "user-session-id": sessionId ?? this.defaultSessionId
        }
      });
      return res.ok;
    } catch {
      return false;
    }
  }
  async getModels() {
    return this.getJson(MODELS_PATH);
  }
  /** 通用 GET，供额度 / 任务等只读接口复用。 */
  async getJson(path) {
    const url = new URL(this.gateway + path);
    const headers = signRequest({
      method: "GET",
      url,
      contentType: null,
      body: "",
      credentials: this.creds
    });
    const res = await this.fetchImpl(url, {
      method: "GET",
      headers: {
        ...headers,
        "User-Agent": `codearts/${this.identity.ideVersion}`,
        // 码道网关要求业务头，缺了报 TM.00001001
        "Agent-Type": "PromptCenter",
        "X-Language": "zh-cn"
      }
    });
    if (!res.ok) {
      const t = await res.text().catch(() => "");
      throw new Error(`GET ${path} failed: HTTP ${res.status} ${t.slice(0, 200)}`);
    }
    return res.json();
  }
  /**
   * 通用 POST（JSON 明文，不加密）。
   *
   * 仅用于 `/v1/model/thinking-variants` 这类元数据接口 —— 聊天走 chatStream 的加密通道。
   */
  async postJson(path, payload) {
    const url = new URL(this.gateway + path);
    const body = JSON.stringify(payload);
    const headers = signRequest({
      method: "POST",
      url,
      contentType: "application/json",
      body,
      credentials: this.creds
    });
    const res = await this.fetchImpl(url, {
      method: "POST",
      headers: {
        ...headers,
        "Content-Type": "application/json",
        "User-Agent": `codearts/${this.identity.ideVersion}`,
        "Agent-Type": "PromptCenter",
        "X-Language": "zh-cn"
      },
      body
    });
    if (!res.ok) {
      const t = await res.text().catch(() => "");
      throw new Error(`POST ${path} failed: HTTP ${res.status} ${t.slice(0, 200)}`);
    }
    return res.json();
  }
  /**
   * 尽力把错误响应解成明文。
   *
   * 网关的 4xx 响应体也是 `IV:TAG:CIPHERTEXT` 的 SM4-GCM 密文，
   * 直接打印只能看到乱码。解不出来时原样返回前 200 字符。
   */
  async describeError(raw, key) {
    const text = (raw ?? "").trim();
    if (!text) return "(\u7A7A\u54CD\u5E94\u4F53)";
    try {
      return decryptStreamChunk(key, text, "POST", CHAT_PATH, Date.now(), 0);
    } catch {
      return text.slice(0, 200);
    }
  }
  identityHeaders() {
    return {
      // 码道网关必需的业务头，缺任一都会 400
      "Agent-Type": "PromptCenter",
      "x-language": this.language,
      "plugin-name": this.identity.pluginName,
      "plugin-version": this.identity.pluginVersion,
      "ide-name": this.identity.ideName,
      "ide-version": this.identity.ideVersion
    };
  }
};
function decryptSseStream(upstream, key, method, pathname, timestamp) {
  const decoder = new TextDecoder();
  const encoder = new TextEncoder();
  let buffer = "";
  let chunkIndex = 0;
  return new ReadableStream({
    async start(controller) {
      const reader = upstream.getReader();
      try {
        for (; ; ) {
          const { done, value } = await reader.read();
          if (done) {
            const rest = buffer.trim();
            if (rest) {
              const plain = decryptStreamChunk(key, rest, method, pathname, timestamp, chunkIndex++);
              controller.enqueue(encoder.encode(plain.endsWith("\n\n") ? plain : `${plain}

`));
            }
            controller.close();
            return;
          }
          buffer += decoder.decode(value, { stream: true });
          let sep;
          while ((sep = buffer.indexOf("\n\n")) !== -1) {
            const block = buffer.slice(0, sep).trim();
            buffer = buffer.slice(sep + 2);
            if (!block) continue;
            const plain = decryptStreamChunk(key, block, method, pathname, timestamp, chunkIndex++);
            controller.enqueue(encoder.encode(plain.endsWith("\n\n") ? plain : `${plain}

`));
          }
        }
      } catch (err) {
        controller.error(err);
      }
    }
  });
}
function randomHex(bytes) {
  const b = new Uint8Array(bytes);
  globalThis.crypto.getRandomValues(b);
  return Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
}

// src/protocol/huawei-sign.ts
import { createHash as createHash4, createHmac as createHmac2 } from "node:crypto";
function huaweiSdkDate(d = /* @__PURE__ */ new Date()) {
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}T${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}Z`;
}
function signHuawei(opts) {
  const method = opts.method.toUpperCase();
  const sdkDateVal = opts.sdkDate ?? huaweiSdkDate();
  const body = opts.body ?? "";
  const payloadHash = createHash4("sha256").update(body).digest("hex");
  const headers = {
    Host: opts.host,
    "X-Sdk-Date": sdkDateVal
  };
  if (opts.contentType) headers["Content-Type"] = opts.contentType;
  if (opts.securityToken) headers["X-Security-Token"] = opts.securityToken;
  const entries = Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]).sort((a, b) => a[0].localeCompare(b[0]));
  const canonicalHeaders2 = entries.map(([k, v]) => `${k}:${v.trim()}
`).join("");
  const signedHeaders = entries.map(([k]) => k).join(";");
  const canonicalRequest = [
    method,
    opts.path,
    opts.query ?? "",
    canonicalHeaders2,
    signedHeaders,
    payloadHash
  ].join("\n");
  const stringToSign = [
    "SDK-HMAC-SHA256",
    sdkDateVal,
    createHash4("sha256").update(canonicalRequest).digest("hex")
  ].join("\n");
  const signature = createHmac2("sha256", opts.sk).update(stringToSign).digest("hex");
  return {
    ...headers,
    Authorization: `SDK-HMAC-SHA256 Access=${opts.ak}, SignedHeaders=${signedHeaders}, Signature=${signature}`
  };
}

// src/sts.ts
var IAM_HOST = "iam.cn-north-4.myhuaweicloud.com";
var IAM_REQUEST_PATH = "/v3.0/OS-CREDENTIAL/securitytokens";
var IAM_SIGN_PATH = `${IAM_REQUEST_PATH}/`;
async function getStsFromIam(ak, sk, durationSeconds = 3600) {
  const body = JSON.stringify({
    auth: {
      identity: {
        methods: ["token"],
        token: { duration_seconds: durationSeconds }
      }
    }
  });
  const headers = signHuawei({
    method: "POST",
    host: IAM_HOST,
    path: IAM_SIGN_PATH,
    contentType: "application/json;charset=utf8",
    body,
    ak,
    sk
  });
  let res;
  try {
    res = await fetch(`https://${IAM_HOST}${IAM_REQUEST_PATH}`, {
      method: "POST",
      headers,
      body,
      signal: AbortSignal.timeout(15e3)
    });
  } catch (error) {
    const cause = error.cause;
    const detail = [
      cause?.code,
      cause?.syscall && cause?.hostname ? `${cause.syscall} ${cause.hostname}` : cause?.hostname
    ].filter(Boolean).join(" / ");
    throw new Error(`IAM \u8BF7\u6C42\u53D1\u4E0D\u51FA\u53BB${detail ? `\uFF08${detail}\uFF09` : ""}\uFF1A${error?.message ?? error}`);
  }
  const text = await res.text();
  if (!res.ok) {
    throw new Error(
      `IAM \u6362 STS \u5931\u8D25: HTTP ${res.status}
${text.slice(0, 800)}`
    );
  }
  let json2;
  try {
    json2 = JSON.parse(text);
  } catch {
    throw new Error(`IAM \u8FD4\u56DE\u975E JSON: ${text.slice(0, 300)}`);
  }
  const cred = json2.credential;
  if (!cred?.access || !cred?.secret || !cred?.securitytoken) {
    throw new Error(`IAM \u54CD\u5E94\u7F3A\u5C11 credential \u5B57\u6BB5:
${text.slice(0, 800)}`);
  }
  return {
    ak: cred.access,
    sk: cred.secret,
    securityToken: cred.securitytoken,
    expiresAt: cred.expires_at ?? ""
  };
}

// src/sts-provider.ts
var REFRESH_MARGIN_MS2 = 10 * 60 * 1e3;
var StsProvider = class {
  current = null;
  pending = null;
  ak;
  sk;
  durationSeconds;
  constructor(key, durationSeconds = 3600) {
    this.ak = key.ak;
    this.sk = key.sk;
    this.durationSeconds = durationSeconds;
  }
  /** 取可用的 STS 凭证；临近过期则续期。 */
  async get() {
    if (this.current && !this.isExpiring(this.current)) return this.current;
    if (this.pending) return this.pending;
    this.pending = getStsFromIam(this.ak, this.sk, this.durationSeconds).then((c) => {
      this.current = c;
      return c;
    }).finally(() => {
      this.pending = null;
    });
    return this.pending;
  }
  /** 直接产出可签名的 Credentials。 */
  async credentials() {
    const c = await this.get();
    return { ak: c.ak, sk: c.sk, securityToken: c.securityToken };
  }
  /** 强制丢弃缓存，下次 get() 会重新交换。 */
  invalidate() {
    this.current = null;
  }
  /**
   * 只读当前缓存的凭证，不触发交换。
   *
   * 面板要展示 STS 身份时需要 securityToken 明文，
   * 但又不该为了看一眼身份就多换一次 STS（IAM 有限流）。
   */
  peek() {
    return this.current;
  }
  /** 当前 STS 的过期时间（epoch ms），无则为 null。 */
  expiresAtMs() {
    if (!this.current?.expiresAt) return null;
    const t = Date.parse(this.current.expiresAt);
    return Number.isFinite(t) ? t : null;
  }
  isExpiring(c) {
    if (!c.expiresAt) return false;
    const t = Date.parse(c.expiresAt);
    if (!Number.isFinite(t)) return false;
    return Date.now() > t - REFRESH_MARGIN_MS2;
  }
};

// src/protocol/body.ts
var DEFAULT_MAX_TOKENS = 65536;
function clampMaxTokens(requested, maxOutput) {
  const cap = typeof maxOutput === "number" && Number.isFinite(maxOutput) && maxOutput > 0 ? maxOutput : DEFAULT_MAX_TOKENS;
  const value = Number(requested);
  if (!Number.isFinite(value) || value <= 0) return cap;
  return Math.min(Math.floor(value), cap);
}
function normalizePart(raw) {
  if (!raw || typeof raw !== "object") return null;
  if (raw.type === "text" && typeof raw.text === "string") {
    return { type: "text", text: raw.text };
  }
  if (raw.type === "image_url" && raw.image_url?.url) {
    return { type: "image_url", image_url: { url: String(raw.image_url.url) } };
  }
  return null;
}
function normalizeContent(content) {
  if (typeof content === "string") return content;
  if (content === null || content === void 0) return "";
  if (!Array.isArray(content)) {
    const single = normalizePart(content);
    if (single) return single.type === "text" ? single.text : [single];
    try {
      const s = JSON.stringify(content);
      return s && s !== "{}" ? s : "";
    } catch {
      return "";
    }
  }
  const parts = [];
  for (const raw of content) {
    const p = normalizePart(raw);
    if (p) parts.push(p);
  }
  if (parts.length === 0) return "";
  if (parts.every((p) => p.type === "text")) {
    return parts.map((p) => p.text).join("");
  }
  return parts;
}
function hasUnsupportedContent(messages) {
  for (const m of messages ?? []) {
    if (!Array.isArray(m?.content)) continue;
    for (const part of m.content) {
      const t = part?.type;
      if (typeof t === "string" && t !== "text" && t !== "image_url") return t;
    }
  }
  return null;
}
function buildUpstreamBody(req, maxOutput, overrides = {}) {
  const messages = (req.messages ?? []).map((m) => ({
    // 网关不认 `developer` 角色。
    // OpenAI 新规范里 DSH 用 developer 承载系统提示，而码道网关只接受
    // system/user/assistant/tool —— 遇到 developer 会**静默返回空响应**
    // （HTTP 200、finish=stop、content 为空），上层只能看到 EMPTY_RESPONSE，
    // 完全看不出原因。这里统一降级成 system。
    role: m.role === "developer" ? "system" : m.role,
    content: normalizeContent(m.content),
    ...m.name ? { name: m.name } : {},
    ...m.tool_call_id ? { tool_call_id: m.tool_call_id } : {},
    ...m.tool_calls ? { tool_calls: m.tool_calls } : {}
  }));
  const body = {
    model: req.model,
    messages,
    max_tokens: clampMaxTokens(
      // DSH 从 0.2.x 起发的是 OpenAI 新名字 `max_completion_tokens`，
      // 老字段 `max_tokens` 往往不传。只认前者会把 32768 丢掉、退回 65536，
      // 于是明明按模型上限发的请求，实际发给网关的却是两倍。
      req.max_tokens ?? req.max_completion_tokens,
      maxOutput
    ),
    stream: true,
    // stream_options 必须转发。
    //
    // 踩过的坑：这里按白名单重建请求体，把 DSH 传来的
    // `stream_options: { include_usage: true }` 删掉了。而网关只有在
    // 带这个字段时才返回**完整** usage —— 不带就只给
    // prompt/completion/total 三个数字，不含
    // `prompt_tokens_details.cached_tokens`。
    //
    // 后果：DSH 的 Token 用量面板永远显示「缓存命中 0%、缓存读取 0」，
    // 而实际上缓存是工作的（实测同一个 2434 token 的请求，其中 2304
    // 来自缓存，约 95%），只是数字没被返回上来。
    ...req.stream_options ? { stream_options: req.stream_options } : {},
    // `store` 必须转发。
    //
    // pi-ai 在 provider 声明 supportsStore 时会发 `store: false`（openai-completions
    // 分支里写死的），含义是「网关不要保存这轮对话」。白名单重建请求体时把它丢掉，
    // 网关就按自己的默认值处理 —— 用户以为已经声明了不留存，实际可能被留存。
    // 这不是性能问题，是数据留存承诺的问题，所以原样透传。
    ..."store" in req ? { store: req.store } : {},
    ...typeof req.temperature === "number" ? { temperature: req.temperature } : {},
    ...typeof req.top_p === "number" ? { top_p: req.top_p } : {},
    ...req.stop ? { stop: req.stop } : {},
    ...req.tools ? { tools: req.tools } : {},
    ...req.tool_choice ? { tool_choice: req.tool_choice } : {},
    // 思考强度：取值来自 POST /v1/model/thinking-variants 的 strengths
    // （目前只有 GLM-5.2 / glm-5.2-sft-harmony 支持 high|max）
    // 思考强度。
    //
    // 网关认的是 **`reasoning_effort`**，不是 `strength` —— 之前一直发
    // `strength` 字段，网关当未知字段忽略，所以界面上换档位毫无效果。
    //
    // 实测（GLM-5.2，同一道题各跑 3 次取平均）：
    //   reasoning_effort=high → reasoning 1014 字
    //   不传                  → reasoning 1254 字
    //   reasoning_effort=max  → reasoning 1323 字
    // 组内波动 σ≈75，组间差异 240/69，确认字段真的生效。
    //
    // `off` 走网关的 `none`（内核里 forceReasoningNone 也是这么发的）。
    ...typeof req.strength === "string" && req.strength ? { reasoning_effort: req.strength === "off" ? "none" : req.strength } : {}
  };
  return { ...body, ...overrides };
}

// src/protocol/sse.ts
function makeChunk(id, model, delta, finishReason = null) {
  return {
    id,
    object: "chat.completion.chunk",
    created: Math.floor(Date.now() / 1e3),
    model,
    choices: [{ index: 0, delta, finish_reason: finishReason }]
  };
}
function sseLine(payload) {
  return `data: ${JSON.stringify(payload)}

`;
}
var SSE_DONE = "data: [DONE]\n\n";
function parseUpstreamEvent(data) {
  const trimmed = data.trim();
  if (!trimmed) return {};
  if (trimmed === "[DONE]") return { done: true };
  let obj;
  try {
    obj = JSON.parse(trimmed);
  } catch {
    return {};
  }
  const out = { raw: obj };
  if (typeof obj.error_code === "string" && obj.error_code) {
    return {
      raw: obj,
      error: { code: obj.error_code, message: String(obj.error_msg ?? obj.error_message ?? "") },
      done: true
    };
  }
  if (obj.error && typeof obj.error === "object" && !Array.isArray(obj.choices)) {
    return {
      raw: obj,
      error: { code: String(obj.error.code ?? obj.error.type ?? "upstream_error"), message: String(obj.error.message ?? "") },
      done: true
    };
  }
  if (Array.isArray(obj.choices)) {
    const out2 = { raw: obj };
    if (obj.usage) {
      out2.usage = { ...obj.usage };
    }
    const ch = obj.choices[0];
    if (!ch) return out2;
    const d = ch.delta ?? ch.message ?? {};
    if (typeof d.content === "string" && d.content) out2.text = d.content;
    if (typeof d.reasoning_content === "string" && d.reasoning_content) {
      out2.reasoning = d.reasoning_content;
    }
    if (typeof d.reasoning === "string" && d.reasoning) out2.reasoning = d.reasoning;
    if (Array.isArray(d.tool_calls) && d.tool_calls.length > 0) out2.toolCalls = d.tool_calls;
    if (ch.finish_reason) out2.finish = String(ch.finish_reason);
    return out2;
  }
  const type = typeof obj.type === "string" ? obj.type : "";
  if (type === "text-delta" || type === "text_delta") {
    out.text = obj.delta ?? obj.textDelta ?? obj.text ?? "";
    return out;
  }
  if (type === "reasoning" || type === "reasoning-delta") {
    out.reasoning = obj.delta ?? obj.textDelta ?? obj.text ?? "";
    return out;
  }
  if (type === "finish" || type === "finish-step") {
    out.finish = obj.finishReason ?? obj.finish_reason ?? "stop";
    if (obj.usage) {
      out.usage = {
        ...obj.usage,
        prompt_tokens: obj.usage.promptTokens ?? obj.usage.prompt_tokens ?? 0,
        completion_tokens: obj.usage.completionTokens ?? obj.usage.completion_tokens ?? 0,
        total_tokens: obj.usage.totalTokens ?? obj.usage.total_tokens ?? 0
      };
    }
    return out;
  }
  if (type === "error") {
    out.finish = "error";
    return out;
  }
  if (type === "message.part.updated") {
    const part = obj.part ?? obj.properties?.part ?? {};
    if (part.type === "text" && typeof part.text === "string") out.text = part.text;
    if (part.type === "reasoning" && typeof part.text === "string") out.reasoning = part.text;
    return out;
  }
  return out;
}

// src/credentials.ts
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { homedir as homedir2 } from "node:os";
import { join as join2 } from "node:path";

// src/codearts-auth.ts
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { homedir } from "node:os";
var ANCHOR = '"id":"huawei-cloud-authentication"';
function candidateStateDbPaths() {
  const appData = process.env.APPDATA ?? join(homedir(), "AppData", "Roaming");
  const base = [
    join(appData, "codearts-agent", "User", "globalStorage", "state.vscdb"),
    join(appData, "CodeArts Agent", "User", "globalStorage", "state.vscdb"),
    join(appData, "codearts", "User", "globalStorage", "state.vscdb")
  ];
  return base;
}
function parseFromRaw(raw, sourcePath) {
  const at = raw.indexOf(ANCHOR);
  if (at < 0) return null;
  const seg = raw.slice(at, at + 8192);
  const grab = (key) => {
    const m = new RegExp(`"${key}"\\s*:\\s*"([^"]*)"`).exec(seg);
    return m?.[1] || void 0;
  };
  const ak = grab("accessKey");
  const sk = grab("secretKey");
  const sts = grab("securityToken");
  if (!ak || !sk || !sts) return null;
  const expires = grab("expiresAt");
  const t = expires ? Date.parse(expires) : NaN;
  const account = /"account"\s*:\s*\{[^}]*"label"\s*:\s*"([^"]+)"/.exec(seg)?.[1];
  return {
    ak,
    sk,
    securityToken: sts,
    expiresAtMs: Number.isFinite(t) ? t : null,
    account,
    sourcePath
  };
}
function readCodeArtsCredential(minRemainingMs = 5 * 60 * 1e3) {
  for (const p of candidateStateDbPaths()) {
    if (!existsSync(p)) continue;
    let raw;
    try {
      raw = readFileSync(p, "utf8");
    } catch {
      continue;
    }
    const cred = parseFromRaw(raw, p);
    if (!cred) continue;
    if (cred.expiresAtMs !== null && cred.expiresAtMs - Date.now() < minRemainingMs) {
      continue;
    }
    return cred;
  }
  return null;
}

// src/dpapi.ts
import { execFileSync } from "node:child_process";
var PS_PROTECT = `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Security
$raw = [Console]::In.ReadToEnd()
$bytes = [Convert]::FromBase64String($raw)
$enc = [System.Security.Cryptography.ProtectedData]::Protect($bytes, $null, 'CurrentUser')
[Console]::Out.Write([Convert]::ToBase64String($enc))
`;
var PS_UNPROTECT = `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Security
$raw = [Console]::In.ReadToEnd()
$bytes = [Convert]::FromBase64String($raw)
$dec = [System.Security.Cryptography.ProtectedData]::Unprotect($bytes, $null, 'CurrentUser')
[Console]::Out.Write([Convert]::ToBase64String($dec))
`;
function run(script, inputB64) {
  try {
    const out = execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script], {
      input: inputB64,
      encoding: "utf8",
      timeout: 15e3,
      windowsHide: true
    });
    const trimmed = out.trim();
    return trimmed || null;
  } catch {
    return null;
  }
}
function dpapiEncrypt(plaintext) {
  if (process.platform !== "win32") return null;
  const b64 = Buffer.from(plaintext, "utf8").toString("base64");
  const enc = run(PS_PROTECT, b64);
  if (!enc) return null;
  try {
    const back = dpapiDecrypt(enc);
    if (back !== plaintext) return null;
    return enc;
  } catch {
    return null;
  }
}
function dpapiDecrypt(cipherB64) {
  if (process.platform !== "win32") return null;
  const out = run(PS_UNPROTECT, cipherB64.trim());
  if (!out) return null;
  try {
    return Buffer.from(out, "base64").toString("utf8");
  } catch {
    return null;
  }
}

// src/credentials.ts
var CRED_DIR = join2(process.env.APPDATA || join2(homedir2(), ".config"), "dsh-connect-madao");
var DEFAULT_CRED_PATH = join2(CRED_DIR, "credentials.json");
var CRED_ENC_PATH = join2(CRED_DIR, "credentials.enc");
var LEGACY_CRED_PATH = join2(homedir2(), ".dsh-connect-madao", "credentials.json");
var CredentialError = class extends Error {
  constructor(message) {
    super(message);
    this.name = "CredentialError";
  }
};
function fromEnv() {
  const ak = process.env.MADAO_AK?.trim();
  const sk = process.env.MADAO_SK?.trim();
  if (!ak || !sk) return null;
  const token = process.env.MADAO_SECURITY_TOKEN?.trim();
  return { ak, sk, ...token ? { securityToken: token } : {} };
}
function parseStored(parsed, where) {
  const ak = parsed.ak ?? parsed.accessKeyId ?? parsed.access_key_id ?? parsed["Access Key Id"];
  const sk = parsed.sk ?? parsed.secretAccessKey ?? parsed.secret_access_key ?? parsed["Secret Access Key"];
  const securityToken = parsed.securityToken ?? parsed.security_token ?? parsed.securitytoken ?? parsed.token;
  if (!ak || !sk) {
    throw new CredentialError(`${where} \u7F3A\u5C11 ak / sk`);
  }
  return {
    ak: String(ak).trim(),
    sk: String(sk).trim(),
    ...securityToken ? { securityToken: String(securityToken) } : {},
    expiresAt: parsed.expiresAt,
    region: parsed.region,
    account: parsed.account
  };
}
async function fromEncryptedFile() {
  let cipher;
  try {
    cipher = await readFile(CRED_ENC_PATH, "utf8");
  } catch {
    return null;
  }
  const plain = dpapiDecrypt(cipher);
  if (!plain) return null;
  try {
    return parseStored(JSON.parse(plain), CRED_ENC_PATH);
  } catch {
    return null;
  }
}
async function fromFile(path) {
  let raw;
  try {
    raw = await readFile(path, "utf8");
  } catch {
    return null;
  }
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new CredentialError(`${path} \u4E0D\u662F\u5408\u6CD5 JSON`);
  }
  return parseStored(parsed, path);
}
async function saveCredentials(key) {
  const payload = JSON.stringify({ ak: key.ak, sk: key.sk }, null, 2);
  await mkdir(CRED_DIR, { recursive: true });
  const enc = dpapiEncrypt(payload);
  if (enc) {
    await writeFile(CRED_ENC_PATH, enc, "utf8");
    try {
      await rename(DEFAULT_CRED_PATH, `${DEFAULT_CRED_PATH}.bak`);
    } catch {
    }
    return { encrypted: true, path: CRED_ENC_PATH };
  }
  await writeFile(DEFAULT_CRED_PATH, payload, "utf8");
  return { encrypted: false, path: DEFAULT_CRED_PATH };
}
async function migratePlaintextToEncrypted() {
  try {
    const already = await readFile(CRED_ENC_PATH, "utf8").catch(() => null);
    if (already) return false;
    const plain = await fromFile(DEFAULT_CRED_PATH);
    if (!plain) return false;
    const r = await saveCredentials({ ak: plain.ak, sk: plain.sk });
    return r.encrypted;
  } catch {
    return false;
  }
}
async function candidateCredentials(path = DEFAULT_CRED_PATH) {
  const out = [];
  const env = fromEnv();
  if (env) out.push({ key: env, source: "env", label: "\u73AF\u5883\u53D8\u91CF MADAO_AK/MADAO_SK" });
  const encrypted = await fromEncryptedFile();
  if (encrypted) {
    out.push({ key: encrypted, source: "file", path: CRED_ENC_PATH, label: `\u52A0\u5BC6\u51ED\u8BC1 ${CRED_ENC_PATH}` });
  }
  const file = await fromFile(path);
  if (file) out.push({ key: file, source: "file", path, label: `\u51ED\u8BC1\u6587\u4EF6 ${path}\uFF08\u660E\u6587\uFF09` });
  if (path !== LEGACY_CRED_PATH) {
    const legacy = await fromFile(LEGACY_CRED_PATH);
    if (legacy) {
      out.push({ key: legacy, source: "file", path: LEGACY_CRED_PATH, label: `\u51ED\u8BC1\u6587\u4EF6 ${LEGACY_CRED_PATH}\uFF08\u65E7\u8DEF\u5F84\uFF09` });
    }
  }
  const borrowed = readCodeArtsCredential();
  if (borrowed) {
    out.push({
      key: {
        ak: borrowed.ak,
        sk: borrowed.sk,
        securityToken: borrowed.securityToken,
        account: borrowed.account,
        ...borrowed.expiresAtMs ? { expiresAt: borrowed.expiresAtMs } : {}
      },
      source: "codearts",
      path: borrowed.sourcePath,
      expiresAtMs: borrowed.expiresAtMs,
      label: `\u7801\u9053\u5BA2\u6237\u7AEF\u767B\u5F55\u6001\uFF08${borrowed.account ?? "\u672A\u77E5\u8D26\u53F7"}\uFF09`
    });
  }
  return out;
}
async function loadCredentials(path = DEFAULT_CRED_PATH) {
  const env = fromEnv();
  if (env) return { key: env, source: "env" };
  const encrypted = await fromEncryptedFile();
  if (encrypted) return { key: encrypted, source: "file", path: CRED_ENC_PATH };
  const file = await fromFile(path);
  if (file) return { key: file, source: "file", path };
  if (path !== LEGACY_CRED_PATH) {
    const legacy = await fromFile(LEGACY_CRED_PATH);
    if (legacy) return { key: legacy, source: "file", path: LEGACY_CRED_PATH };
  }
  const borrowed = readCodeArtsCredential();
  if (borrowed) {
    return {
      key: {
        ak: borrowed.ak,
        sk: borrowed.sk,
        securityToken: borrowed.securityToken,
        account: borrowed.account,
        ...borrowed.expiresAtMs ? { expiresAt: borrowed.expiresAtMs } : {}
      },
      source: "codearts",
      path: borrowed.sourcePath,
      expiresAtMs: borrowed.expiresAtMs
    };
  }
  throw new CredentialError(
    [
      "\u672A\u627E\u5230\u7801\u9053\u51ED\u8BC1\u3002\u4EFB\u9009\u5176\u4E00\uFF1A",
      "  A) \u73AF\u5883\u53D8\u91CF MADAO_AK / MADAO_SK",
      `  B) \u5199\u5165 ${path}\uFF1A{"ak":"...","sk":"..."}`,
      "  C) \u6253\u5F00\u4E00\u6B21\u7801\u9053\u5BA2\u6237\u7AEF\u5E76\u786E\u8BA4\u5DF2\u767B\u5F55 \u2014\u2014 \u63D2\u4EF6\u4F1A\u81EA\u52A8\u501F\u7528\u5B83\u7684\u4E34\u65F6\u51ED\u8BC1",
      "ak/sk \u4E3A\u534E\u4E3A\u4E91 IAM \u8BBF\u95EE\u5BC6\u94A5\uFF08\u63A7\u5236\u53F0 \u2192 \u6211\u7684\u51ED\u8BC1 \u2192 \u8BBF\u95EE\u5BC6\u94A5\uFF09\u3002",
      "STS \u4E34\u65F6\u4EE4\u724C\u4F1A\u5728\u8FD0\u884C\u65F6\u81EA\u52A8\u6362\u53D6\uFF0C\u65E0\u9700\u624B\u586B\u3002"
    ].join("\n")
  );
}
function maskKey(ak, sk) {
  const m = (s) => s.length <= 8 ? "***" : `${s.slice(0, 4)}\u2026${s.slice(-4)}`;
  return { ak: m(ak), sk: m(sk) };
}

// src/server.ts
init_models();

// src/identity.ts
function findJsonEnd(raw, start) {
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < raw.length; i++) {
    const ch = raw[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === "{") depth++;
    else if (ch === "}") {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}
function parseStsIdentity(securityToken) {
  if (!securityToken) return {};
  try {
    const raw = Buffer.from(securityToken, "base64").toString("utf8");
    const start = raw.indexOf("{");
    if (start < 0) return {};
    const end = findJsonEnd(raw, start);
    if (end < 0) return {};
    const obj = JSON.parse(raw.slice(start, end + 1));
    const user = obj?.user ?? {};
    return {
      accountName: user?.name ?? user?.domain?.name,
      domainId: user?.domain?.id,
      userId: user?.id,
      userType: typeof user?.user_type === "number" ? user.user_type : void 0
    };
  } catch {
    return {};
  }
}

// src/credit-expiry.ts
var WARN_DAYS = 7;
var URGENT_DAYS = 2;
function evaluateExpiry(credit, now = /* @__PURE__ */ new Date()) {
  if (!credit) return { level: "none", message: "", expiringAmount: 0, daysLeft: null, dueDate: null };
  const expiring = Number(credit.expiringAmount ?? 0);
  if (!Number.isFinite(expiring) || Math.round(expiring) <= 0) {
    return { level: "none", message: "", expiringAmount: 0, daysLeft: null, dueDate: null };
  }
  const due = parseDate(credit.packageEnd);
  const daysLeft = due ? Math.round((due.getTime() - startOfDay(now).getTime()) / 864e5) : null;
  let level = "info";
  if (daysLeft != null) {
    if (daysLeft <= URGENT_DAYS) level = "urgent";
    else if (daysLeft <= WARN_DAYS) level = "warn";
  } else {
    level = "info";
  }
  const amount = formatAmount(expiring);
  const when = daysLeft == null ? "\u5373\u5C06\u5230\u671F" : daysLeft <= 0 ? "\u5DF2\u5230\u671F" : `\u8FD8\u6709 ${daysLeft} \u5929\u5230\u671F\uFF08${credit.packageEnd}\uFF09`;
  return {
    level,
    expiringAmount: expiring,
    daysLeft,
    dueDate: credit.packageEnd ?? null,
    message: `${amount} \u79EF\u5206${when}\uFF0C\u8FC7\u671F\u5373\u6E05\u96F6`
  };
}
function startOfDay(d) {
  const x = new Date(d.getTime());
  x.setHours(0, 0, 0, 0);
  return x;
}
function parseDate(s) {
  if (!s) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:$|[T\s])/.exec(String(s).trim());
  if (!m) return null;
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const d = new Date(Number(m[1]), month - 1, day);
  return Number.isNaN(d.getTime()) ? null : d;
}
function formatAmount(n) {
  return Math.round(n).toLocaleString("zh-CN");
}

// src/protocol/log.ts
import { appendFileSync, mkdirSync, renameSync, statSync, unlinkSync } from "node:fs";
import { homedir as homedir3 } from "node:os";
import { join as join3 } from "node:path";
function logDir() {
  const override = process.env.MADAO_LOG_DIR;
  if (typeof override === "string" && override.trim() !== "") return override.trim();
  return join3(homedir3(), ".dsh-connect-madao");
}
var MAX_LOG_BYTES = 8 * 1024 * 1024;
var SAMPLE_MESSAGES = 8;
function summarizeMessages(messages) {
  if (!Array.isArray(messages) || messages.length === 0) return "-";
  const lengthOf = (m) => {
    const c = m?.content;
    if (typeof c === "string") return String(c.length);
    if (Array.isArray(c)) return `arr${c.length}`;
    return typeof c;
  };
  const counts = /* @__PURE__ */ new Map();
  for (const m of messages) {
    const role = String(m?.role ?? "?");
    counts.set(role, (counts.get(role) ?? 0) + 1);
  }
  const roleSummary = [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([role, n]) => `${role}${n}`).join(",");
  const brief = (m) => `${String(m?.role ?? "?")}:${lengthOf(m)}`;
  const head = messages.slice(0, SAMPLE_MESSAGES / 2).map(brief);
  const tail = messages.length > SAMPLE_MESSAGES ? messages.slice(-SAMPLE_MESSAGES / 2).map(brief) : [];
  return `${messages.length}\u6761[${roleSummary}]` + (head.length > 0 ? ` \u5934:${head.join(",")}` : "") + (tail.length > 0 ? ` \u5C3E:${tail.join(",")}` : "");
}
var STAT_EVERY = 200;
var writesSinceStat = 0;
function rotateIfNeeded(file) {
  writesSinceStat += 1;
  if (writesSinceStat < STAT_EVERY) return;
  writesSinceStat = 0;
  try {
    if (statSync(file).size < MAX_LOG_BYTES) return;
    const previous = `${file}.1`;
    try {
      unlinkSync(previous);
    } catch {
    }
    renameSync(file, previous);
  } catch {
  }
}
function chatLog(line) {
  try {
    const dir = logDir();
    mkdirSync(dir, { recursive: true });
    const file = join3(dir, "chat.log");
    rotateIfNeeded(file);
    appendFileSync(file, `${(/* @__PURE__ */ new Date()).toISOString()} ${line}
`, "utf8");
  } catch {
  }
}

// src/retry.ts
function backoffDelayMs(attempt, baseMs, maxMs) {
  const n = Math.max(1, Math.min(attempt, 12));
  return Math.min(maxMs, Math.max(baseMs, baseMs * 2 ** (n - 1)));
}
function shouldLogFailure(failures, every = 10) {
  return failures === 1 || failures % every === 0;
}

// src/credit-query.ts
function pickMetric(list, name2) {
  return list.find((m) => m?.name === name2);
}
function pickExpiring(list) {
  for (const name2 of ["usageTotalPackageCredit", "usageBonusPackageCredit"]) {
    const m = pickMetric(list, name2);
    if (m && m.package_credit_expiring_amount != null) {
      const n = Number(m.package_credit_expiring_amount);
      if (Number.isFinite(n) && n > 0) return n;
    }
  }
  return 0;
}
async function queryCredit(client) {
  try {
    const r = await client.getJson("/snap-manager/v1/statistics/plugin");
    const list = r?.metrics ?? [];
    const total = pickMetric(list, "usageTotalPackageCredit");
    if (!total) return null;
    const pkg = (m) => m ? { amount: Number(m.package_credit_amount ?? 0), used: Number(m.package_credit_used ?? 0), remain: Number(m.package_credit_remain ?? 0) } : void 0;
    const tokens = pickMetric(list, "usageTokenChatMessages");
    return {
      total: Number(total.package_credit_amount ?? 0),
      used: Number(total.package_credit_used ?? 0),
      remain: Number(total.package_credit_remain ?? 0),
      basic: pkg(pickMetric(list, "usageBasicPackageCredit")),
      bonus: pkg(pickMetric(list, "usageBonusPackageCredit")),
      onDemand: pkg(pickMetric(list, "usageOnDemandPackageCredit")),
      totalTokens: tokens ? Number(tokens.usage_token_num ?? 0) : void 0,
      // package_credit_expiring_amount 只在两个「汇总」指标上出现，
      // 分项指标（basic / onDemand）没有这个字段，所以取汇总那份。
      expiringAmount: pickExpiring(list),
      packageStart: typeof r?.start_date === "string" ? r.start_date : void 0,
      packageEnd: typeof r?.end_date === "string" ? r.end_date : void 0
    };
  } catch {
    return null;
  }
}
var CREDIT_BACKOFF_BASE_MS = 3e4;
var CREDIT_BACKOFF_MAX_MS = 5 * 6e4;
async function queryCreditWithBackoff(client, state, force = false) {
  const now = Date.now();
  if (!force && now < state.creditRetryAt) {
    if (state.creditStale) {
      return {
        ...state.creditStale,
        staleMs: now - (state.creditStale.cachedAt ?? now),
        creditError: `\u989D\u5EA6\u63A5\u53E3\u6682\u65F6\u4E0D\u53EF\u7528\uFF0C\u8FD9\u662F\u4E0A\u4E00\u6B21\u7684\u7ED3\u679C\uFF08\u5DF2\u9000\u907F ${Math.ceil((state.creditRetryAt - now) / 1e3)}s\uFF09`
      };
    }
    return { creditError: `\u989D\u5EA6\u63A5\u53E3\u6682\u65F6\u4E0D\u53EF\u7528\uFF0C${Math.ceil((state.creditRetryAt - now) / 1e3)}s \u540E\u91CD\u8BD5` };
  }
  const credit = await queryCredit(client);
  if (credit) {
    state.creditFailures = 0;
    state.creditRetryAt = 0;
    state.creditStale = { ...credit, cachedAt: Date.now(), staleMs: 0 };
    return credit;
  }
  state.creditFailures += 1;
  const delay = backoffDelayMs(state.creditFailures, CREDIT_BACKOFF_BASE_MS, CREDIT_BACKOFF_MAX_MS);
  state.creditRetryAt = Date.now() + delay;
  if (shouldLogFailure(state.creditFailures)) {
    chatLog(`credit query failed (${state.creditFailures} \u6B21\uFF0C\u9000\u907F ${Math.round(delay / 1e3)}s)`);
  }
  return state.creditStale ? { ...state.creditStale, creditError: "\u989D\u5EA6\u63A5\u53E3\u6682\u65F6\u4E0D\u53EF\u7528\uFF0C\u8FD9\u662F\u4E0A\u4E00\u6B21\u7684\u7ED3\u679C" } : { creditError: "\u989D\u5EA6\u63A5\u53E3\u6682\u65F6\u4E0D\u53EF\u7528" };
}

// src/checkin.ts
import { randomUUID as randomUUID2 } from "node:crypto";
var DAILY_CHECKIN_CAMPAIGN = 34;
function isCheckinCampaign(it) {
  if (!it) return false;
  const type = String(it?.type ?? "").toUpperCase();
  const event = String(it?.extra?.triggerEvent ?? "").toLowerCase();
  const title = String(it?.title ?? "");
  if (type === "USER_LOGIN") return true;
  if (event === "user.login") return true;
  return /签到/.test(title) && !/报名|认证|注册|邀请/.test(title);
}
function viewOf(it) {
  return {
    campaignId: Number(it?.campaignId),
    title: String(it?.title ?? `campaign=${it?.campaignId}`),
    type: it?.type ?? null,
    triggerEvent: it?.extra?.triggerEvent ?? null,
    triggerMode: it?.extra?.triggerMode ?? null,
    status: it?.status ?? null,
    claimable: it?.claimable === true,
    pendingAmount: Number(it?.pendingTotalAmount ?? 0),
    benefitAmount: Number(it?.benefitAmount ?? 0),
    benefitUnit: String(it?.benefitUnit ?? "CREDIT"),
    expireAt: it?.expireAt ?? null
  };
}
async function fetchCampaigns(client) {
  const d = await client.getJson("/v1/ops/delivery?channel=IDE");
  const items = d?.data?.items;
  return Array.isArray(items) ? items : [];
}
async function queryCheckin(client) {
  const items = await fetchCampaigns(client);
  const campaigns = items.map(viewOf);
  const daily = items.find((x) => Number(x?.campaignId) === DAILY_CHECKIN_CAMPAIGN);
  if (!daily) {
    return {
      ok: true,
      available: false,
      reason: "\u7F51\u5173\u7684\u798F\u5229\u5217\u8868\u91CC\u6CA1\u6709\u6BCF\u65E5\u7B7E\u5230\u6D3B\u52A8\uFF08campaignId=34\uFF09",
      campaigns
    };
  }
  const v = viewOf(daily);
  return {
    ok: true,
    available: true,
    campaignId: v.campaignId,
    title: v.title,
    status: v.status,
    claimable: v.claimable,
    pendingAmount: v.pendingAmount,
    unit: v.benefitUnit,
    expireAt: v.expireAt,
    campaigns
  };
}
async function claimCheckin(client) {
  const state = await queryCheckin(client);
  if (!state.available) return state;
  if (!state.claimable || state.status !== "ELIGIBLE") {
    const confirmed = state.status === "CLAIMED" ? await confirmClaim(client, DAILY_CHECKIN_CAMPAIGN) : false;
    const nextStatus = confirmed ? "CONFIRMED" : state.status;
    const why = state.status === "CONSUMED" ? "\u4ECA\u65E5\u5DF2\u9886\u53D6\uFF08\u79EF\u5206\u5DF2\u7528\u5B8C\uFF09" : state.status === "CONFIRMED" ? "\u4ECA\u65E5\u5DF2\u9886\u53D6\uFF08\u5DF2\u5230\u8D26\uFF09" : state.status === "CLAIMED" ? confirmed ? "\u4ECA\u65E5\u5DF2\u9886\u53D6\uFF08\u5F85\u786E\u8BA4\uFF0C\u5DF2\u8865\u786E\u8BA4\uFF09" : "\u4ECA\u65E5\u5DF2\u9886\u53D6\uFF08\u5F85\u786E\u8BA4\uFF0C\u8865\u786E\u8BA4\u5931\u8D25\uFF0C\u4E0B\u8F6E\u518D\u8BD5\uFF09" : "\u5F53\u524D\u4E0D\u53EF\u9886\u53D6";
    return {
      ...state,
      claimed: false,
      status: nextStatus,
      reason: `${why}\uFF08status=${nextStatus ?? "null"}\uFF09`
    };
  }
  const r = await client.postJson("/v1/ops/claim", {
    campaignId: DAILY_CHECKIN_CAMPAIGN,
    idempotentKey: randomUUID2(),
    channel: "IDE"
  });
  const claimed = r?.code === 0;
  chatLog(
    `checkin ${claimed ? "OK" : "FAIL"} campaign=${DAILY_CHECKIN_CAMPAIGN} ${JSON.stringify(r?.data ?? r).slice(0, 200)}`
  );
  if (claimed) await confirmClaim(client, DAILY_CHECKIN_CAMPAIGN);
  return {
    ...state,
    claimed,
    status: r?.data?.status ?? (claimed ? "CLAIMED" : state.status),
    amount: r?.data?.totalAmount ?? state.pendingAmount,
    claimedAt: r?.data?.claimedAt ?? null,
    ...claimed ? {} : { reason: String(r?.message ?? "\u9886\u53D6\u5931\u8D25") }
  };
}
async function confirmClaim(client, campaignId) {
  try {
    const r = await client.postJson("/v1/ops/confirm", { campaignId });
    const ok = r?.code === 0;
    chatLog(`confirm ${ok ? "OK" : "FAIL"} campaign=${campaignId} ${JSON.stringify(r?.data ?? r).slice(0, 160)}`);
    return ok;
  } catch (e) {
    chatLog(`confirm ERROR campaign=${campaignId} ${String(e?.message ?? e).slice(0, 160)}`);
    return false;
  }
}
async function claimAllCheckins(client) {
  const items = await fetchCampaigns(client);
  const campaigns = items.map(viewOf);
  const claimed = [];
  const skipped = [];
  for (const it of items) {
    const id = Number(it?.campaignId);
    const title = String(it?.title ?? `campaign=${id}`);
    const mode = it?.extra?.triggerMode;
    if (!Number.isFinite(id)) continue;
    if (mode === "AUTO_GRANT") {
      skipped.push({ campaignId: id, title, reason: "\u81EA\u52A8\u53D1\u653E\uFF0C\u65E0\u9700\u9886\u53D6" });
      continue;
    }
    if (it?.status === "CLAIMED") {
      const done = await confirmClaim(client, id);
      skipped.push({
        campaignId: id,
        title,
        reason: done ? "\u5DF2\u8865\u786E\u8BA4\uFF08\u6B64\u524D\u5DF2\u9886\u672A\u786E\u8BA4\uFF09" : "\u8865\u786E\u8BA4\u5931\u8D25\uFF0C\u4E0B\u8F6E\u518D\u8BD5"
      });
      continue;
    }
    if (!isCheckinCampaign(it)) {
      skipped.push({
        campaignId: id,
        title,
        reason: `\u975E\u7B7E\u5230\u7C7B\u6D3B\u52A8\uFF0C\u8DF3\u8FC7\u81EA\u52A8\u9886\u53D6\uFF08type=${it?.type ?? "-"}, event=${it?.extra?.triggerEvent ?? "-"}\uFF09`
      });
      continue;
    }
    if (!it?.claimable || it?.status !== "ELIGIBLE") {
      skipped.push({
        campaignId: id,
        title,
        reason: `\u5F53\u524D\u4E0D\u53EF\u9886\uFF08status=${it?.status ?? "null"}, claimable=${it?.claimable}\uFF09`
      });
      continue;
    }
    try {
      const r = await client.postJson("/v1/ops/claim", {
        campaignId: id,
        idempotentKey: randomUUID2(),
        channel: "IDE"
      });
      const ok = r?.code === 0;
      chatLog(`claimAll ${ok ? "OK" : "FAIL"} campaign=${id} ${JSON.stringify(r?.data ?? r).slice(0, 160)}`);
      if (ok) {
        const confirmed = await confirmClaim(client, id);
        claimed.push({
          campaignId: id,
          title,
          amount: Number(r?.data?.totalAmount ?? it?.pendingTotalAmount ?? it?.benefitAmount ?? 0),
          confirmed
        });
      } else {
        skipped.push({
          campaignId: id,
          title,
          reason: `${String(r?.message ?? "\u9886\u53D6\u5931\u8D25")}\uFF08code=${r?.code ?? "-"}\uFF09`
        });
      }
    } catch (e) {
      skipped.push({ campaignId: id, title, reason: String(e?.message ?? e) });
    }
  }
  return { ok: true, claimed, skipped, campaigns };
}

// src/settings.ts
import { mkdir as mkdir2, readFile as readFile2, rename as rename2, rm, writeFile as writeFile2 } from "node:fs/promises";
import { homedir as homedir4 } from "node:os";
import { join as join4 } from "node:path";
var SETTINGS_FILENAME = "dsh-connect-madao-state.json";
var DEFAULT_SETTINGS = Object.freeze({
  schemaVersion: 1,
  composerChip: true,
  autoCheckin: false
});
function settingsPath(env = process.env) {
  const home = typeof env.DSH_HOME === "string" && env.DSH_HOME.length > 0 ? env.DSH_HOME : join4(homedir4(), ".dsh");
  return join4(home, SETTINGS_FILENAME);
}
function normalizeSettings(raw) {
  if (typeof raw !== "object" || raw === null) return { ...DEFAULT_SETTINGS };
  const record = raw;
  return {
    schemaVersion: 1,
    composerChip: typeof record.composerChip === "boolean" ? record.composerChip : DEFAULT_SETTINGS.composerChip,
    autoCheckin: typeof record.autoCheckin === "boolean" ? record.autoCheckin : DEFAULT_SETTINGS.autoCheckin
  };
}
async function readSettings(env = process.env) {
  let text;
  try {
    text = await readFile2(settingsPath(env), "utf8");
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
  try {
    return normalizeSettings(JSON.parse(text));
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}
async function renameWithRetry(from, to, attempts = 5) {
  for (let i = 1; ; i++) {
    try {
      await rename2(from, to);
      return;
    } catch (e) {
      const code = e?.code;
      const transient = code === "EPERM" || code === "EACCES" || code === "EBUSY";
      if (!transient || i >= attempts) throw e;
      await new Promise((r) => setTimeout(r, Math.min(16, 2 ** (i - 1))));
    }
  }
}
async function writeSettings(next, env = process.env) {
  const target = settingsPath(env);
  await mkdir2(join4(target, ".."), { recursive: true });
  const tmp = `${target}.${process.pid}.${Date.now().toString(36)}.${Math.random().toString(36).slice(2, 8)}.tmp`;
  try {
    await writeFile2(tmp, `${JSON.stringify(next, null, 2)}
`, { encoding: "utf8", mode: 384 });
    await renameWithRetry(tmp, target);
  } catch (e) {
    await rm(tmp, { force: true }).catch(() => {
    });
    throw e;
  }
  return next;
}
var settingsQueue = Promise.resolve();
function patchSettings(patch, env = process.env) {
  const run2 = settingsQueue.then(async () => {
    const current = await readSettings(env);
    const next = normalizeSettings({ ...current, ...patch });
    await writeSettings(next, env);
    chatLog(`settings updated: composerChip=${next.composerChip} autoCheckin=${next.autoCheckin}`);
    return next;
  });
  settingsQueue = run2.catch(() => void 0);
  return run2;
}

// src/bridge-auth.ts
var BRIDGE_TOKEN = "bridge-local";
var BRIDGE_AUTH_HEADER = `Bearer ${BRIDGE_TOKEN}`;
function decideRequest(method, pathname, headers, tokens = BRIDGE_TOKEN) {
  const hasOrigin = typeof headers.origin === "string" && headers.origin.length > 0;
  const allowed = typeof tokens === "string" ? [tokens] : [...tokens];
  const authorized = allowed.some((token) => headers.authorization === `Bearer ${token}`);
  if (hasOrigin) {
    return { kind: "reject", status: 403, message: "\u6D4F\u89C8\u5668\u6765\u6E90\u4E0D\u5141\u8BB8\u8BBF\u95EE\u672C\u673A\u6865", type: "forbidden_origin" };
  }
  if (method === "OPTIONS") return { kind: "preflight" };
  if (method === "GET" && pathname === "/healthz") return { kind: "healthz", minimal: !authorized };
  if (!authorized) {
    return { kind: "reject", status: 401, message: `\u9700\u8981 Authorization: Bearer ${allowed[0] ?? BRIDGE_TOKEN}`, type: "unauthorized" };
  }
  return { kind: "allow" };
}

// src/multi-api.ts
import { readFileSync as readFileSync2 } from "node:fs";
import { join as join5 } from "node:path";
import { createHash as createHash5 } from "node:crypto";
async function readJson(req, max) {
  const raw = await readBody(req, max);
  if (!raw.trim()) return {};
  return JSON.parse(raw);
}
function accountIdOf(url, body) {
  const fromQuery = url.searchParams.get("account") ?? url.searchParams.get("id") ?? void 0;
  const fromBody = body && typeof body.accountId === "string" ? body.accountId : body && typeof body.id === "string" ? body.id : void 0;
  return fromQuery ?? fromBody;
}
function pickAccount(service, id) {
  if (id) return id;
  const first = service.listAccounts().find((a) => a.enabled);
  return first?.id;
}
function readLogTail(limit, account) {
  let text;
  try {
    text = readFileSync2(join5(logDir(), "chat.log"), "utf8");
  } catch {
    return [];
  }
  const lines = text.split(/\r?\n/).filter(Boolean);
  const filtered = account ? lines.filter((l) => l.includes(account)) : lines;
  return filtered.slice(-Math.max(1, Math.min(1e3, limit)));
}
async function multiHealthz(service, options = {}) {
  const accounts = await service.statusList();
  const ready = accounts.some((a) => a.enabled && (a.status.state === "ok" || a.status.state === "temporary"));
  if (options.minimal) return { ok: ready, stage: ready ? "ready" : "starting" };
  return { ok: ready, stage: ready ? "ready" : "starting", accounts };
}
async function handleMulti(req, res, url, service, hooks = {}) {
  const path = url.pathname;
  const method = req.method ?? "GET";
  if (method === "GET" && path === "/settings") {
    const accounts = await service.statusList();
    return json(res, 200, {
      ok: true,
      settings: { composerChip: service.getState().composerChip, bridge: service.getBridge(), accounts: accounts.length },
      bridge: service.getBridge(),
      accounts
    });
  }
  if (method === "POST" && path === "/settings") {
    let payload;
    try {
      payload = await readJson(req, BODY_LIMITS.settings);
    } catch (e) {
      return json(res, e instanceof BodyTooLarge ? 413 : 400, { error: { message: e instanceof BodyTooLarge ? e.message : "\u8BF7\u6C42\u4F53\u4E0D\u662F\u5408\u6CD5 JSON" } });
    }
    const result = { ok: true };
    try {
      if (typeof payload.composerChip === "boolean") await service.setComposerChip(payload.composerChip);
      if (payload.bridge && typeof payload.bridge === "object") {
        const current = service.getBridge();
        const next = {
          host: typeof payload.bridge.host === "string" && payload.bridge.host.trim() ? payload.bridge.host.trim() : current.host,
          port: Number.isInteger(Number(payload.bridge.port)) ? Number(payload.bridge.port) : current.port,
          apiKey: typeof payload.bridge.apiKey === "string" && payload.bridge.apiKey.trim() ? payload.bridge.apiKey : current.apiKey
        };
        if (next.port < 1 || next.port > 65535) return json(res, 400, { error: { message: "\u7AEF\u53E3\u5FC5\u987B\u662F 1\u201365535 \u7684\u6574\u6570" } });
        if (hooks.onBridgeChange) {
          const r = await hooks.onBridgeChange(next);
          result.bridge = { ok: r.ok, actualHost: r.actualHost, actualPort: r.actualPort, message: r.message };
          if (!r.ok) return json(res, 409, { ok: false, error: { message: r.message ?? "\u6865\u63A5\u91CD\u7ED1\u5B9A\u5931\u8D25" }, ...result });
        } else {
          await service.updateBridge(next);
        }
      }
      result.settings = { composerChip: service.getState().composerChip, bridge: service.getBridge() };
      return json(res, 200, result);
    } catch (e) {
      return json(res, 500, { ok: false, error: { message: String(e?.message ?? e) } });
    }
  }
  if (method === "GET" && path === "/accounts") {
    return json(res, 200, { ok: true, accounts: service.listAccounts() });
  }
  if (method === "GET" && path === "/accounts/status") {
    return json(res, 200, { ok: true, accounts: await service.statusList() });
  }
  if (method === "GET" && path === "/accounts/overview") {
    const parts = {
      credit: url.searchParams.get("credit") !== "0",
      roles: url.searchParams.get("roles") !== "0",
      checkin: url.searchParams.get("checkin") === "1"
    };
    const refresh = url.searchParams.get("refresh") === "1";
    try {
      return json(res, 200, { ok: true, accounts: await service.overview({ parts, refresh }) });
    } catch (e) {
      return json(res, 500, { ok: false, error: { message: `\u8BFB\u53D6\u8D26\u53F7\u8BE6\u60C5\u5931\u8D25\uFF1A${String(e?.message ?? e)}` } });
    }
  }
  if (method === "POST" && path === "/accounts") {
    let payload;
    try {
      payload = await readJson(req, BODY_LIMITS.settings);
    } catch {
      return json(res, 400, { error: { message: "\u8BF7\u6C42\u4F53\u4E0D\u662F\u5408\u6CD5 JSON" } });
    }
    try {
      const account = await service.createAccount({ remark: payload.remark, ak: payload.ak, sk: payload.sk, enabled: payload.enabled, checkin: payload.checkin });
      await hooks.onAccountsChanged?.();
      return json(res, 200, { ok: true, account });
    } catch (e) {
      return json(res, 400, { ok: false, error: { message: String(e?.message ?? e) } });
    }
  }
  if (method === "POST" && path === "/accounts/update") {
    let payload;
    try {
      payload = await readJson(req, BODY_LIMITS.settings);
    } catch {
      return json(res, 400, { error: { message: "\u8BF7\u6C42\u4F53\u4E0D\u662F\u5408\u6CD5 JSON" } });
    }
    try {
      const account = await service.updateAccount(payload.id, {
        ...payload.remark !== void 0 ? { remark: payload.remark } : {},
        ...payload.enabled !== void 0 ? { enabled: payload.enabled === true } : {},
        ...payload.checkin !== void 0 ? { checkin: payload.checkin } : {},
        ...payload.modelPrefs !== void 0 ? { modelPrefs: payload.modelPrefs } : {},
        ...typeof payload.ak === "string" && payload.ak.trim() ? { ak: payload.ak } : {},
        ...typeof payload.sk === "string" && payload.sk.trim() ? { sk: payload.sk } : {}
      });
      await hooks.onAccountsChanged?.();
      return json(res, 200, { ok: true, account });
    } catch (e) {
      return json(res, 400, { ok: false, error: { message: String(e?.message ?? e) } });
    }
  }
  if (method === "POST" && path === "/accounts/delete") {
    let payload;
    try {
      payload = await readJson(req, BODY_LIMITS.settings);
    } catch {
      return json(res, 400, { error: { message: "\u8BF7\u6C42\u4F53\u4E0D\u662F\u5408\u6CD5 JSON" } });
    }
    try {
      await service.deleteAccount(payload.id);
      await hooks.onAccountsChanged?.();
      return json(res, 200, { ok: true });
    } catch (e) {
      return json(res, 400, { ok: false, error: { message: String(e?.message ?? e) } });
    }
  }
  if (method === "POST" && path === "/accounts/test") {
    let payload;
    try {
      payload = await readJson(req, BODY_LIMITS.settings);
    } catch {
      return json(res, 400, { error: { message: "\u8BF7\u6C42\u4F53\u4E0D\u662F\u5408\u6CD5 JSON" } });
    }
    try {
      const r = await service.testAccount(payload.id ?? accountIdOf(url, payload));
      await hooks.onAccountsChanged?.(payload.id ?? accountIdOf(url, payload));
      return json(res, 200, r);
    } catch (e) {
      return json(res, 400, { ok: false, error: { message: String(e?.message ?? e) } });
    }
  }
  if (method === "POST" && path === "/accounts/checkin") {
    let payload = {};
    try {
      payload = await readJson(req, BODY_LIMITS.settings);
    } catch {
      return json(res, 400, { error: { message: "\u8BF7\u6C42\u4F53\u4E0D\u662F\u5408\u6CD5 JSON" } });
    }
    const id = accountIdOf(url, payload);
    try {
      if (!id) return json(res, 400, { ok: false, error: { message: "\u7F3A\u5C11\u8D26\u53F7 id" } });
      const r = await service.checkin(id);
      if (!r) return json(res, 503, { ok: false, error: { message: "\u51ED\u8BC1\u672A\u52A0\u8F7D" } });
      return json(res, 200, r);
    } catch (e) {
      return json(res, 502, { ok: false, error: { message: String(e?.message ?? e) } });
    }
  }
  if (method === "GET" && path === "/accounts/models") {
    const id = url.searchParams.get("id") ?? url.searchParams.get("account");
    if (!id) return json(res, 400, { ok: false, error: { message: "\u7F3A\u5C11\u8D26\u53F7 id" } });
    const models = service.allAccountModels().filter((m) => m.accountId === id).map((m) => ({
      id: m.id,
      name: m.name,
      disabled: m.disabled,
      context: m.context,
      maxOutput: m.maxOutput,
      ratio: m.ratio,
      supportsImages: m.supportsImages,
      strengths: m.strengths,
      description: m.description,
      fullId: m.fullId,
      displayName: m.displayName
    }));
    return json(res, 200, { ok: true, models });
  }
  if (method === "POST" && path === "/models/toggle") {
    let payload;
    try {
      payload = await readJson(req, BODY_LIMITS.settings);
    } catch {
      return json(res, 400, { error: { message: "\u8BF7\u6C42\u4F53\u4E0D\u662F\u5408\u6CD5 JSON" } });
    }
    try {
      await service.setModelPreference(payload.accountId, String(payload.upstreamId ?? payload.modelId ?? ""), payload.enabled === true);
      await hooks.onAccountsChanged?.();
      return json(res, 200, { ok: true });
    } catch (e) {
      return json(res, 400, { ok: false, error: { message: String(e?.message ?? e) } });
    }
  }
  if (method === "POST" && path === "/models/refresh") {
    try {
      if (hooks.onAccountsChanged) await hooks.onAccountsChanged();
      else await service.refreshAllCatalogs();
      const models = service.enabledModels().map((m) => ({
        id: m.id,
        name: m.name,
        accountId: m.accountId,
        remark: m.remark,
        fullId: m.fullId,
        displayName: m.displayName
      }));
      return json(res, 200, { ok: true, models, message: "\u5DF2\u4ECE\u4E0A\u6E38\u5237\u65B0\u6A21\u578B\u76EE\u5F55" });
    } catch (e) {
      return json(res, 502, { ok: false, error: { message: `\u5237\u65B0\u6A21\u578B\u5931\u8D25\uFF1A${String(e?.message ?? e)}` } });
    }
  }
  if (method === "GET" && path === "/logs") {
    const id = url.searchParams.get("account") ?? void 0;
    const limit = Number(url.searchParams.get("limit") ?? 200);
    const accounts = service.listAccounts();
    const target = id ? accounts.find((a) => a.id === id) : void 0;
    const needles = target ? [target.id, target.remark] : id ? [id] : [];
    let lines = readLogTail(Number.isFinite(limit) ? limit : 200, void 0);
    if (needles.length) lines = lines.filter((l) => needles.some((n) => l.includes(n)));
    return json(res, 200, { ok: true, lines });
  }
  if (method === "GET" && path === "/v1/models") {
    return json(res, 200, {
      object: "list",
      data: service.enabledModels().map((m) => ({
        id: m.fullId,
        object: "model",
        owned_by: "huawei-codearts",
        name: m.displayName,
        context_window: m.context,
        max_output_tokens: m.maxOutput,
        supports_images: m.supportsImages,
        default_strength: m.defaultStrength,
        context: m.context,
        maxOutput: m.maxOutput,
        supportsImages: m.supportsImages,
        defaultStrength: m.defaultStrength,
        ratio: m.ratio,
        strengths: m.strengths,
        description: m.description,
        accountId: m.accountId,
        remark: m.remark
      }))
    });
  }
  if (method === "POST" && path === "/v1/chat/completions") {
    let body;
    try {
      body = JSON.parse(await readBody(req, BODY_LIMITS.chat));
    } catch (e) {
      return json(res, e instanceof BodyTooLarge ? 413 : 400, { error: { message: e instanceof BodyTooLarge ? e.message : "\u8BF7\u6C42\u4F53\u4E0D\u662F\u5408\u6CD5 JSON", type: "invalid_request_error" } });
    }
    const model = service.resolveModel(String(body?.model ?? ""));
    if (!model) {
      return json(res, 400, { error: { message: `\u672A\u77E5\u6A21\u578B\uFF1A${String(body?.model ?? "")}`, type: "invalid_request_error" } });
    }
    if (model.disabled) {
      return json(res, 400, { error: { message: `\u6A21\u578B\u5DF2\u5728\u63D2\u4EF6\u8BBE\u7F6E\u4E2D\u7981\u7528\uFF1A${model.displayName}`, type: "model_disabled" } });
    }
    const client = await service.borrowClient(model.accountId);
    if (!client) {
      return json(res, 503, { error: { message: `\u8D26\u53F7 ${model.remark} \u51ED\u8BC1\u4E0D\u53EF\u7528`, type: "credentials_error" } });
    }
    body.model = model.upstreamId;
    const promptKey = typeof body.prompt_cache_key === "string" ? body.prompt_cache_key.trim() : "";
    const requestSessionId = promptKey ? `madao-${createHash5("sha256").update(`${model.accountId}:${promptKey}`).digest("hex").slice(0, 16)}` : void 0;
    return chatCompletion(res, req, client, body, [model], requestSessionId);
  }
  if (method === "GET" && (path === "/diag/account" || path === "/diag/credit")) {
    const id = pickAccount(service, url.searchParams.get("account") ?? void 0);
    if (!id) return json(res, 200, { ok: false, stage: "no_account", error: "\u5C1A\u672A\u914D\u7F6E\u8D26\u53F7" });
    const legacy = await service.legacyContext(id);
    const meta2 = service.getAccount(id);
    const info = await accountInfo(legacy, { force: path === "/diag/credit" });
    return json(res, 200, { ...info, accountId: id, remark: meta2?.remark, status: meta2?.lastStatus });
  }
  if ((method === "GET" || method === "POST") && path === "/diag/test") {
    const body = method === "POST" ? await readJson(req, BODY_LIMITS.settings).catch(() => ({})) : {};
    const id = accountIdOf(url, body) ?? pickAccount(service);
    if (!id) return json(res, 200, { ok: false, steps: [{ name: "\u8D26\u53F7", ok: false, detail: "\u5C1A\u672A\u914D\u7F6E\u8D26\u53F7" }] });
    const r = await service.testAccount(id);
    await hooks.onAccountsChanged?.(id);
    return json(res, 200, {
      ok: r.ok,
      steps: r.steps?.length ? r.steps : [{ name: "\u6D4B\u8BD5\u8FDE\u63A5", ok: r.ok, detail: r.message ?? "" }],
      message: r.message,
      models: r.models
    });
  }
  if ((method === "GET" || method === "POST") && path === "/diag/checkin") {
    const body = method === "POST" ? await readJson(req, BODY_LIMITS.settings).catch(() => ({})) : {};
    const id = accountIdOf(url, body) ?? pickAccount(service);
    if (!id) return json(res, 400, { ok: false, error: { message: "\u5C1A\u672A\u914D\u7F6E\u8D26\u53F7" } });
    try {
      if (method === "GET") return json(res, 200, await service.queryCheckin(id));
      const r = await service.checkin(id);
      return r ? json(res, 200, r) : json(res, 503, { error: { message: "\u51ED\u8BC1\u672A\u52A0\u8F7D" } });
    } catch (e) {
      return json(res, 502, { error: { message: `\u7B7E\u5230\u63A5\u53E3\u8C03\u7528\u5931\u8D25\uFF1A${String(e?.message ?? e)}` } });
    }
  }
  if (method === "POST" && path === "/diag/checkin/all") {
    const body = await readJson(req, BODY_LIMITS.settings).catch(() => ({}));
    const id = accountIdOf(url, body) ?? pickAccount(service);
    if (!id) return json(res, 400, { ok: false, error: { message: "\u5C1A\u672A\u914D\u7F6E\u8D26\u53F7" } });
    try {
      return json(res, 200, await service.claimAllCheckins(id));
    } catch (e) {
      return json(res, 502, { error: { message: `\u6279\u91CF\u7B7E\u5230\u5931\u8D25\uFF1A${String(e?.message ?? e)}` } });
    }
  }
  return json(res, 404, { error: { message: `\u672A\u77E5\u8DEF\u5F84 ${path}`, type: "not_found" } });
}

// src/server.ts
function accountFingerprint(loaded) {
  const ak = String(loaded.key.ak ?? "").slice(0, 8);
  return `${loaded.source}:${ak}`;
}
function resetAccountState(ctx, loaded) {
  const next = accountFingerprint(loaded);
  const previous = ctx.syncedAccount;
  ctx.syncedAccount = next;
  if (previous === void 0 || previous === next) return;
  ctx.creditFailures = 0;
  ctx.creditRetryAt = 0;
  ctx.creditStale = void 0;
  ctx.stsFailures = 0;
  ctx.stsRetryAt = 0;
  ctx.rolesCache = void 0;
  ctx.autoCheckin?.resetAccount();
  chatLog(`account changed (${previous} \u2192 ${next})\uFF1A\u5DF2\u6E05\u7A7A\u989D\u5EA6/\u7B7E\u5230\u7F13\u5B58`);
}
async function ensureFreshClient(ctx) {
  if (!ctx.loaded) {
    if (Date.now() < ctx.credRetryAt) return;
    if (ctx.credLoading) {
      await ctx.credLoading;
      return;
    }
    ctx.credFailures += 1;
    const loading = (ctx.credLoader ?? loadClientInto)(ctx).finally(() => {
      ctx.credLoading = void 0;
    });
    ctx.credLoading = loading;
    await loading;
    if (ctx.loaded) {
      ctx.credFailures = 0;
      ctx.credRetryAt = 0;
      chatLog("credentials: \u91CD\u8BD5\u6210\u529F\uFF0C\u6865\u63A5\u5DF2\u6062\u590D");
    } else {
      const delay = backoffDelayMs(ctx.credFailures, CREDIT_BACKOFF_BASE_MS, CREDIT_BACKOFF_MAX_MS);
      ctx.credRetryAt = Date.now() + delay;
      if (shouldLogFailure(ctx.credFailures)) {
        chatLog(`credentials: \u91CD\u8BD5\u5931\u8D25\uFF08\u7B2C ${ctx.credFailures} \u6B21\uFF0C\u9000\u907F ${Math.round(delay / 1e3)}s\uFF09`);
      }
    }
    return;
  }
  resetAccountState(ctx, ctx.loaded);
  if (!ctx.sts) return;
  if (ctx.loaded.key.securityToken) return;
  if (Date.now() < ctx.stsRetryAt) return;
  try {
    const creds = await ctx.sts.get();
    ctx.stsFailures = 0;
    ctx.stsRetryAt = 0;
    if (ctx.lastCreds !== creds) {
      ctx.client = new MadaoClient({ credentials: creds });
      ctx.lastCreds = creds;
      chatLog("client rebuilt with refreshed STS");
    }
  } catch (e) {
    ctx.stsFailures += 1;
    const delay = backoffDelayMs(ctx.stsFailures, 2e3, 6e4);
    ctx.stsRetryAt = Date.now() + delay;
    if (shouldLogFailure(ctx.stsFailures)) {
      chatLog(
        `STS refresh failed (${ctx.stsFailures} \u6B21\uFF0C\u9000\u907F ${Math.round(delay / 1e3)}s)\uFF1A${String(e?.message ?? e).slice(0, 160)}`
      );
    }
  }
}
async function loadClientInto(ctx, opts = {}) {
  try {
    if (await migratePlaintextToEncrypted()) {
      chatLog("credentials: \u5DF2\u628A\u660E\u6587\u51ED\u8BC1\u8FC1\u79FB\u4E3A DPAPI \u52A0\u5BC6");
    }
    const candidates = await candidateCredentials(opts.credentialPath);
    if (candidates.length === 0) {
      throw new Error("\u672A\u627E\u5230\u4EFB\u4F55\u53EF\u7528\u51ED\u8BC1\u6765\u6E90\uFF08\u73AF\u5883\u53D8\u91CF / \u51ED\u8BC1\u6587\u4EF6 / \u7801\u9053\u767B\u5F55\u6001\uFF09");
    }
    const failures = [];
    for (const c of candidates) {
      try {
        if (c.key.securityToken) {
          const probe = new MadaoClient({
            credentials: { ak: c.key.ak, sk: c.key.sk, securityToken: c.key.securityToken },
            gateway: opts.gateway
          });
          await probe.ensureSessionKey();
          ctx.loaded = c;
          ctx.client = probe;
          ctx.loadError = null;
          chatLog(`credentials: \u91C7\u7528 ${c.label}\uFF08\u4E09\u4EF6\u5957\uFF09`);
          return;
        }
        const sts = new StsProvider({ ak: c.key.ak, sk: c.key.sk });
        const creds = await sts.credentials();
        ctx.loaded = c;
        ctx.sts = sts;
        ctx.client = new MadaoClient({ credentials: creds, gateway: opts.gateway });
        ctx.lastCreds = creds;
        ctx.loadError = null;
        chatLog(`credentials: \u91C7\u7528 ${c.label}\uFF08\u5DF2\u6362 STS\uFF09`);
        return;
      } catch (e) {
        const msg = String(e?.message ?? e).slice(0, 200);
        failures.push(`${c.label} \u2192 ${msg}`);
        chatLog(`credentials: \u8DF3\u8FC7 ${c.label}\uFF08${msg}\uFF09`);
      }
    }
    throw new Error(`\u6240\u6709\u51ED\u8BC1\u6765\u6E90\u90FD\u4E0D\u53EF\u7528\uFF1A
${failures.map((f) => `  ${f}`).join("\n")}`);
  } catch (err) {
    if (!ctx.client) {
      ctx.loaded = null;
    }
    ctx.loadError = err instanceof Error ? err.message : String(err);
  }
}
async function startServer(opts = {}) {
  const port = opts.port ?? 8765;
  const host = opts.host ?? "127.0.0.1";
  const ctx = {
    client: null,
    sts: null,
    loaded: null,
    loadError: null,
    models: opts.models ?? FALLBACK_MODELS,
    creditFailures: 0,
    creditRetryAt: 0,
    stsFailures: 0,
    stsRetryAt: 0,
    credFailures: 0,
    credRetryAt: 0,
    ...opts.accounts ? { accounts: opts.accounts } : {},
    ...opts.bridgeTokens ? { bridgeTokens: opts.bridgeTokens } : {},
    ...opts.onAccountsChanged ? { onAccountsChanged: opts.onAccountsChanged } : {},
    ...opts.onBridgeChange ? { onBridgeChange: opts.onBridgeChange } : {}
  };
  if (!opts.accounts) await loadClientInto(ctx, opts);
  const server = createServer((req, res) => {
    handle(req, res, ctx).catch((err) => {
      if (!res.headersSent) {
        res.writeHead(500, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: { message: String(err?.message ?? err), type: "internal_error" } }));
        return;
      }
      try {
        res.end();
      } catch {
      }
    });
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, host, () => resolve());
  });
  const addr = server.address();
  const actualPort = typeof addr === "object" && addr ? addr.port : port;
  return {
    server,
    port: actualPort,
    url: `http://${host}:${actualPort}`,
    close: () => new Promise((resolve, reject) => server.close((e) => e ? reject(e) : resolve())),
    ctx
  };
}
async function handle(req, res, ctx) {
  const url = new URL(req.url ?? "/", `http://${req.headers.host ?? "127.0.0.1"}`);
  const decision = decideRequest(req.method, url.pathname, {
    ...typeof req.headers.origin === "string" ? { origin: req.headers.origin } : {},
    ...typeof req.headers.authorization === "string" ? { authorization: req.headers.authorization } : {}
  }, ctx.bridgeTokens ?? void 0);
  if (decision.kind === "reject") {
    return json(res, decision.status, { error: { message: decision.message, type: decision.type } });
  }
  if (decision.kind === "preflight") {
    res.writeHead(204);
    res.end();
    return;
  }
  if (decision.kind === "healthz") {
    return json(res, 200, ctx.accounts ? await multiHealthz(ctx.accounts, { minimal: decision.minimal }) : await healthz(ctx, { minimal: decision.minimal }));
  }
  if (ctx.accounts) {
    return handleMulti(req, res, url, ctx.accounts, {
      ...ctx.onAccountsChanged ? { onAccountsChanged: ctx.onAccountsChanged } : {},
      ...ctx.onBridgeChange ? { onBridgeChange: ctx.onBridgeChange } : {}
    });
  }
  if (url.pathname === "/settings" && (req.method === "GET" || req.method === "POST")) {
    if (req.method === "GET") {
      const settings = await readSettings();
      return json(res, 200, {
        ok: true,
        settings,
        autoCheckin: ctx.autoCheckin ? ctx.autoCheckin.state() : null
      });
    }
    let payload = {};
    try {
      payload = JSON.parse(await readBody(req, BODY_LIMITS.settings));
    } catch (err) {
      if (err instanceof BodyTooLarge) {
        return json(res, 413, { error: { message: err.message, type: "request_too_large" } });
      }
      return json(res, 400, { error: { message: "\u8BF7\u6C42\u4F53\u4E0D\u662F\u5408\u6CD5 JSON" } });
    }
    const patch = {};
    if (typeof payload.composerChip === "boolean") patch.composerChip = payload.composerChip;
    if (typeof payload.autoCheckin === "boolean") patch.autoCheckin = payload.autoCheckin;
    if (Object.keys(patch).length === 0) {
      return json(res, 400, { error: { message: "\u6CA1\u6709\u53EF\u66F4\u65B0\u7684\u5B57\u6BB5" } });
    }
    try {
      const settings = await patchSettings(patch);
      if (ctx.autoCheckin) {
        try {
          await ctx.autoCheckin.tick();
        } catch {
        }
      }
      return json(res, 200, {
        ok: true,
        settings,
        autoCheckin: ctx.autoCheckin ? ctx.autoCheckin.state() : null
      });
    } catch (e) {
      return json(res, 500, { error: { message: `\u4FDD\u5B58\u8BBE\u7F6E\u5931\u8D25\uFF1A${String(e?.message ?? e)}` } });
    }
  }
  if (req.method === "GET" && (url.pathname === "/diag/account" || url.pathname === "/diag/credit")) {
    return json(res, 200, await accountInfo(ctx, { force: url.pathname === "/diag/credit" }));
  }
  if ((req.method === "POST" || req.method === "GET") && url.pathname === "/diag/test") {
    return json(res, 200, await runSelfTest(ctx));
  }
  if (url.pathname === "/diag/checkin" && (req.method === "GET" || req.method === "POST")) {
    await ensureFreshClient(ctx);
    if (!ctx.client) {
      return json(res, 503, { error: { message: ctx.loadError ?? "\u51ED\u8BC1\u672A\u52A0\u8F7D", type: "credentials_error" } });
    }
    try {
      const state = req.method === "GET" ? await queryCheckin(ctx.client) : await claimCheckin(ctx.client);
      return json(res, 200, state);
    } catch (e) {
      chatLog(`checkin ERROR ${String(e?.message ?? e).slice(0, 200)}`);
      return json(res, 502, {
        error: { message: `\u7B7E\u5230\u63A5\u53E3\u8C03\u7528\u5931\u8D25\uFF1A${String(e?.message ?? e)}`, type: "checkin_error" }
      });
    }
  }
  if (req.method === "POST" && url.pathname === "/diag/checkin/all") {
    await ensureFreshClient(ctx);
    if (!ctx.client) {
      return json(res, 503, { error: { message: ctx.loadError ?? "\u51ED\u8BC1\u672A\u52A0\u8F7D", type: "credentials_error" } });
    }
    try {
      return json(res, 200, await claimAllCheckins(ctx.client));
    } catch (e) {
      chatLog(`checkin/all ERROR ${String(e?.message ?? e).slice(0, 200)}`);
      return json(res, 502, {
        error: { message: `\u6279\u91CF\u7B7E\u5230\u5931\u8D25\uFF1A${String(e?.message ?? e)}`, type: "checkin_error" }
      });
    }
  }
  if (req.method === "POST" && url.pathname === "/diag/credentials") {
    let payload = {};
    try {
      payload = JSON.parse(await readBody(req, BODY_LIMITS.credentials));
    } catch (err) {
      if (err instanceof BodyTooLarge) {
        return json(res, 413, { error: { message: err.message, type: "request_too_large" } });
      }
      return json(res, 400, { error: { message: "\u8BF7\u6C42\u4F53\u4E0D\u662F\u5408\u6CD5 JSON" } });
    }
    const ak = String(payload.ak ?? "").trim();
    const sk = String(payload.sk ?? "").trim();
    if (!ak || !sk) {
      return json(res, 400, { error: { message: "Access Key ID \u4E0E Secret Access Key \u90FD\u4E0D\u80FD\u4E3A\u7A7A" } });
    }
    let saved;
    try {
      saved = await saveCredentials({ ak, sk });
      chatLog(
        `credentials saved via panel \u2192 ${saved.path} (${saved.encrypted ? "DPAPI \u52A0\u5BC6" : "\u26A0 \u660E\u6587\uFF0CDPAPI \u4E0D\u53EF\u7528"}, ak=${ak.slice(0, 4)}\u2026)`
      );
    } catch (e) {
      return json(res, 500, {
        error: {
          message: `\u4FDD\u5B58\u51ED\u8BC1\u5931\u8D25\uFF1A${String(e?.message ?? e)}
\u53EF\u6539\u7528\u73AF\u5883\u53D8\u91CF MADAO_AK / MADAO_SK\u3002`
        }
      });
    }
    try {
      const reloaded = await loadCredentials();
      resetAccountState(ctx, reloaded);
      ctx.loaded = reloaded;
      ctx.loadError = null;
      if (reloaded.key.securityToken) {
        ctx.client = new MadaoClient({
          credentials: {
            ak: reloaded.key.ak,
            sk: reloaded.key.sk,
            securityToken: reloaded.key.securityToken
          }
        });
        ctx.sts = null;
      } else {
        const sts = new StsProvider({ ak: reloaded.key.ak, sk: reloaded.key.sk });
        const creds = await sts.credentials();
        ctx.sts = sts;
        ctx.client = new MadaoClient({ credentials: creds });
        ctx.lastCreds = creds;
      }
      chatLog(`credentials reloaded after save (source=${reloaded.source})`);
    } catch (e) {
      return json(res, 200, {
        ok: true,
        warning: `\u5DF2\u5199\u5165\uFF0C\u4F46\u7ACB\u5373\u52A0\u8F7D\u5931\u8D25\uFF08\u91CD\u542F DSH \u540E\u751F\u6548\uFF09\uFF1A${String(e?.message ?? e)}`
      });
    }
    return json(res, 200, { ok: true, source: ctx.loaded?.source });
  }
  if (req.method === "GET" && url.pathname === "/v1/models") {
    return json(res, 200, {
      object: "list",
      data: ctx.models.map((m) => ({
        id: m.id,
        object: "model",
        owned_by: "huawei-codearts",
        name: m.name,
        // 下划线是 OpenAI 生态的惯例，驼峰给前端面板用。
        // 之前只给了下划线，而面板读 m.context / m.maxOutput / m.supportsImages，
        // 结果三列全是 undefined —— `m.context.toLocaleString()` 直接抛错，
        // 模型 tab 一打开就崩。
        context_window: m.context,
        max_output_tokens: m.maxOutput,
        supports_images: m.supportsImages,
        default_strength: m.defaultStrength,
        context: m.context,
        maxOutput: m.maxOutput,
        supportsImages: m.supportsImages,
        defaultStrength: m.defaultStrength,
        ratio: m.ratio,
        strengths: m.strengths,
        description: m.description
      }))
    });
  }
  if (req.method === "POST" && url.pathname === "/v1/chat/completions") {
    await ensureFreshClient(ctx);
    if (!ctx.client) {
      return json(res, 503, { error: { message: ctx.loadError ?? "\u51ED\u8BC1\u672A\u52A0\u8F7D", type: "credentials_error" } });
    }
    if (ctx.loaded?.source === "codearts") {
      const exp = typeof ctx.loaded.key.expiresAt === "number" ? ctx.loaded.key.expiresAt : ctx.loaded.expiresAtMs;
      if (typeof exp === "number" && Date.now() > exp) {
        const mins = Math.max(1, Math.round((Date.now() - exp) / 6e4));
        chatLog(`chat REJECT codearts credential expired ${mins}min ago`);
        return json(res, 401, {
          error: {
            message: `\u7801\u9053\u767B\u5F55\u6001\u7684\u4E34\u65F6\u51ED\u8BC1\u5DF2\u7ECF\u8FC7\u671F\uFF08\u8FC7\u671F\u7EA6 ${mins} \u5206\u949F\uFF09\u3002
\u8FD9\u4E0D\u662F\u6A21\u578B\u6545\u969C\uFF1A\u4E34\u65F6\u51ED\u8BC1\u53EA\u6709\u51E0\u5C0F\u65F6\u5BFF\u547D\uFF0C\u63D2\u4EF6\u65E0\u6CD5\u66FF\u4F60\u7EED\u671F\u3002
\u6062\u590D\u529E\u6CD5\uFF1A\u6253\u5F00\u4E00\u6B21\u7801\u9053\u5BA2\u6237\u7AEF\u8BA9\u5B83\u5237\u65B0\u767B\u5F55\u6001 \u2192 \u56DE\u5230\u8FD9\u91CC\u70B9\u300C\u6D4B\u8BD5\u8FDE\u63A5\u300D\u3002
\u60F3\u4E00\u52B3\u6C38\u9038\uFF0C\u5C31\u5728\u8D26\u53F7\u9875\u586B\u6C38\u4E45 AK/SK\uFF08\u63D2\u4EF6\u4F1A\u81EA\u52A8\u6362 STS \u5E76\u7EED\u671F\uFF09\u3002`,
            type: "credentials_expired"
          }
        });
      }
    }
    let body;
    try {
      body = JSON.parse(await readBody(req, BODY_LIMITS.chat));
    } catch (err) {
      if (err instanceof BodyTooLarge) {
        return json(res, 413, {
          error: { message: err.message, type: "request_too_large" }
          // 连接里还有没读完的字节，不关掉会被当成下次请求的开头。
        });
      }
      return json(res, 400, { error: { message: "\u8BF7\u6C42\u4F53\u4E0D\u662F\u5408\u6CD5 JSON", type: "invalid_request_error" } });
    }
    return chatCompletion(res, req, ctx.client, body, ctx.models);
  }
  json(res, 404, { error: { message: `\u672A\u77E5\u8DEF\u5F84 ${url.pathname}`, type: "not_found" } });
}
var IMAGE_TOKEN_ESTIMATE = 1500;
function estimateTokens(value) {
  let cjk = 0;
  let other = 0;
  let images = 0;
  const text = JSON.stringify(value ?? "", (_k, v) => {
    if (typeof v === "string" && v.startsWith("data:image/")) {
      images++;
      return "__IMG__";
    }
    return v;
  });
  for (const ch of text) {
    const c = ch.codePointAt(0) ?? 0;
    if (c >= 19968 && c <= 40959 || c >= 13312 && c <= 19903 || c >= 63744 && c <= 64255 || c >= 12288 && c <= 12351 || c >= 65280 && c <= 65519) {
      cjk++;
    } else {
      other++;
    }
  }
  return Math.ceil(cjk / 2.5 + other / 5) + images * IMAGE_TOKEN_ESTIMATE;
}
function resolveModelId(input, models) {
  const raw = String(input ?? "").trim();
  if (!raw) return null;
  const low = raw.toLowerCase();
  const byId = models.find((m) => m.id.toLowerCase() === low);
  if (byId) return byId.id;
  const shown = (m) => m.ratio ? `${m.name} \xB7 ${m.ratio}` : m.name;
  const byShown = models.find((m) => shown(m) === raw || m.name === raw);
  if (byShown) return byShown.id;
  const byShownCi = models.find((m) => shown(m).toLowerCase() === low || m.name.toLowerCase() === low);
  if (byShownCi) return byShownCi.id;
  const stripped = raw.split("\xB7")[0].trim();
  if (stripped && stripped !== raw) {
    const s = stripped.toLowerCase();
    const byStrip = models.find((m) => m.id.toLowerCase() === s || m.name.toLowerCase() === s);
    if (byStrip) return byStrip.id;
  }
  return null;
}
function normalizeRequest(body, models) {
  const out = { ...body };
  const resolved = resolveModelId(String(body.model ?? ""), models);
  out.model = resolved ?? "";
  const effort = body.strength ?? body.reasoning_effort;
  if (typeof effort === "string" && effort) out.strength = effort;
  return out;
}
async function chatCompletion(res, req, client, rawBody, ctxModels, sessionId) {
  const unsupported = hasUnsupportedContent(rawBody.messages);
  if (unsupported) {
    return json(res, 400, {
      error: {
        message: `\u4E0D\u652F\u6301\u7684\u5185\u5BB9\u7C7B\u578B\uFF1A${unsupported}\u3002\u6865\u63A5\u76EE\u524D\u8F6C\u53D1 text \u4E0E image_url\uFF08\u56FE\u7247\uFF09\uFF0C\u5176\u4ED6\u7C7B\u578B\uFF08\u97F3\u9891\u3001file \u7B49\uFF09\u7F51\u5173\u4E0D\u8BA4\u3002`,
        type: "unsupported_content"
      }
    });
  }
  const body = normalizeRequest(rawBody, ctxModels);
  const wantStream = body.stream !== false;
  const id = `chatcmpl-${Date.now().toString(36)}`;
  const model = body.model;
  if (!model) {
    const requestId = String(rawBody.model ?? "");
    chatLog(`chat REJECT unknown model ${JSON.stringify(requestId)}`);
    return json(res, 400, {
      error: {
        message: `\u672A\u77E5\u6A21\u578B\uFF1A${JSON.stringify(requestId)}
\u53EF\u7528\u6A21\u578B\uFF08model_id \u6216\u754C\u9762\u4E0A\u7684\u663E\u793A\u540D\u90FD\u53EF\uFF09\uFF1A
` + ctxModels.map((m) => `  ${m.id}${m.ratio ? `\uFF08\u663E\u793A\u540D ${m.name} \xB7 ${m.ratio}\uFF09` : ""}`).join("\n"),
        type: "model_not_found"
      }
    });
  }
  const info = ctxModels.find((m) => m.id === model);
  const upstreamBody = buildUpstreamBody(body, info?.maxOutput);
  const estMessages = estimateTokens(rawBody.messages);
  const toolCount = Array.isArray(rawBody.tools) ? rawBody.tools.length : 0;
  const estTools = toolCount > 0 ? estimateTokens(rawBody.tools) : 0;
  const estTokens = estMessages + estTools;
  const BODY_LIMIT_BYTES = 9.5 * 1024 * 1024;
  let bodyBytes = 0;
  try {
    bodyBytes = Buffer.byteLength(JSON.stringify(upstreamBody), "utf8");
  } catch {
    bodyBytes = 0;
  }
  if (bodyBytes > BODY_LIMIT_BYTES) {
    const mb = (bodyBytes / 1024 / 1024).toFixed(2);
    const toolCountForMsg = Array.isArray(rawBody.tools) ? rawBody.tools.length : 0;
    const msgCount = Array.isArray(rawBody.messages) ? rawBody.messages.length : 0;
    chatLog(`chat REJECT body ${mb}MB (msgs ${msgCount} + tools ${toolCountForMsg}) > 9.5MB for ${model}`);
    const smaller = ctxModels.filter((m) => m.context <= 262144).slice(0, 4).map((m) => `${m.name}\uFF08${m.context}\uFF09`);
    return json(res, 413, {
      error: {
        message: `\u5F53\u524D\u4F1A\u8BDD\u7684\u8BF7\u6C42\u4F53 ${mb} MB\uFF0C\u8D85\u8FC7\u7801\u9053\u7F51\u5173\u7EA6 10 MB \u7684\u5355\u6B21\u4E0A\u9650\u3002
\u8FD9\u4E0D\u662F\u914D\u7F6E\u95EE\u9898\uFF0C\u7F51\u5173\u4F1A\u8FD4\u56DE\u300C\u53C2\u6570\u65E0\u6548\u300D\u800C\u4E0D\u8BF4\u662F\u4F53\u79EF\u8D85\u4E86\u3002

\u600E\u4E48\u89E3\u51B3\uFF08\u4EFB\u9009\u5176\u4E00\uFF09\uFF1A
  1. \u5F00\u65B0\u4F1A\u8BDD\uFF0C\u628A\u9700\u8981\u5EF6\u7EED\u7684\u7ED3\u8BBA\u590D\u5236\u8FC7\u53BB \u2014\u2014 \u6700\u76F4\u63A5
  2. \u6362\u6210\u7A97\u53E3\u66F4\u5C0F\u7684\u6A21\u578B\uFF0C\u8BA9 DSH \u66F4\u65E9\u538B\u7F29\u5386\u53F2` + (smaller.length ? `\uFF1A${smaller.join("\u3001")}` : "") + `
  3. \u68C0\u67E5\u4F1A\u8BDD\u91CC\u6709\u6CA1\u6709\u5927\u56FE\u7247\uFF0C\u5B83\u4EEC\u7684 base64 \u5360\u4F53\u79EF\u6700\u591A

\u5F53\u524D\uFF1A${msgCount} \u6761\u6D88\u606F + ${toolCountForMsg} \u4E2A\u5DE5\u5177\u5B9A\u4E49`,
        type: "request_too_large"
      }
    });
  }
  if (info && info.context > 0) {
    const RESERVED_FOR_OUTPUT = 4096;
    const realInputLimit = Math.max(1, info.context - RESERVED_FOR_OUTPUT);
    const limit = Math.floor(realInputLimit * 1.2);
    if (estTokens > limit) {
      const bigger = ctxModels.filter((m) => m.context - RESERVED_FOR_OUTPUT > estTokens).sort((a, b) => a.context - b.context).slice(0, 4).map((m) => `${m.name}\uFF08${m.context - RESERVED_FOR_OUTPUT}\uFF09`);
      chatLog(
        `chat REJECT context ${estTokens} (msgs ${estMessages} + tools ${estTools}/${toolCount}) > ${limit} for ${model}`
      );
      try {
        writeFileSync(join6(logDir(), "last-rejected.json"), JSON.stringify(rawBody), "utf8");
        chatLog("chat REJECT \u8BF7\u6C42\u4F53\u5DF2\u5B58\u81F3 ~/.dsh-connect-madao/last-rejected.json");
      } catch {
      }
      const toolsAloneExceed = estTools > limit;
      return json(res, 400, {
        error: {
          message: `\u4E0A\u4E0B\u6587\u8D85\u51FA\u300C${info.name}\u300D\u7684\u7A97\u53E3 ${info.context}\uFF08\u53EF\u7528\u7EA6 ${limit}\uFF09\uFF1A
  \u5DE5\u5177\u5B9A\u4E49 ${estTools}\uFF08${toolCount} \u4E2A\uFF09
  \u5BF9\u8BDD\u4E0E\u7CFB\u7EDF\u63D0\u793A ${estMessages}
  \u5408\u8BA1 ${estTokens} tokens
` + (toolsAloneExceed ? `
\u6CE8\u610F\uFF1A\u5149\u5DE5\u5177\u5B9A\u4E49\u5C31\u8D85\u8FC7\u4E86\u8BE5\u6A21\u578B\u6574\u4E2A\u7A97\u53E3\uFF0C\u6240\u4EE5\u54EA\u6015\u65B0\u5F00\u4F1A\u8BDD\u3001\u53EA\u53D1\u4E00\u4E2A\u5B57\u4E5F\u88C5\u4E0D\u4E0B\u3002
\u8FD9\u4E0D\u662F\u5BF9\u8BDD\u5386\u53F2\u592A\u957F\uFF0C\u538B\u7F29\u4F1A\u8BDD\u6CA1\u6709\u7528 \u2014\u2014 \u9700\u8981\u6362\u7A97\u53E3\u66F4\u5927\u7684\u6A21\u578B\uFF0C\u6216\u8005\u7981\u7528\u4E00\u4E9B\u63D2\u4EF6/MCP \u670D\u52A1\u5668\u6765\u51CF\u5C11\u5DE5\u5177\u6570\u91CF\u3002
` : `
\u53EF\u4EE5\u538B\u7F29\u4F1A\u8BDD\u3001\u5F00\u65B0\u5BF9\u8BDD\uFF0C\u6216\u6362\u7A97\u53E3\u66F4\u5927\u7684\u6A21\u578B\u3002
`) + (bigger.length ? `\u7A97\u53E3\u591F\u7528\u7684\u6A21\u578B\uFF1A${bigger.join("\u3001")}` : `\u8BF7\u51CF\u5C11\u5DE5\u5177\u6570\u91CF\u6216\u6362\u66F4\u5927\u7684\u6A21\u578B\u3002`),
          type: "context_length_exceeded"
        }
      });
    }
  }
  const rb = rawBody;
  const msgBrief = summarizeMessages(rb.messages);
  const prefixMsg = (rb.messages ?? []).find((m) => m.role === "system" || m.role === "developer");
  const sysHash = prefixMsg ? createHash6("sha256").update(typeof prefixMsg.content === "string" ? prefixMsg.content : JSON.stringify(prefixMsg.content)).digest("hex").slice(0, 8) : "none";
  chatLog(
    `chat in=${JSON.stringify(String(rawBody.model ?? ""))} \u2192 out=${JSON.stringify(model)} strength=${JSON.stringify(body.strength ?? null)} max_tokens=${rb.max_tokens ?? "\u672A\u4F20"} max_completion_tokens=${rb.max_completion_tokens ?? "\u672A\u4F20"} \u2192 \u5B9E\u9645\u53D1\u7ED9\u7F51\u5173=${upstreamBody.max_tokens} stream=${wantStream} est_tokens=${estTokens} msgs=${msgBrief} tools=${Array.isArray(rb.tools) ? rb.tools.length : 0} sysHash=${sysHash} \u9876\u5C42\u5B57\u6BB5=${Object.keys(rb).join("|")}`
  );
  const userSessionId = typeof sessionId === "string" && sessionId.trim() ? sessionId.trim() : void 0;
  void client.heartbeat("busy", userSessionId);
  const markIdle = () => {
    void client.heartbeat("idle", userSessionId);
  };
  const upstreamAbort = new AbortController();
  let clientGone = false;
  const onClientClose = () => {
    if (!res.writableEnded) {
      clientGone = true;
      upstreamAbort.abort();
    }
  };
  req.on("close", onClientClose);
  let up;
  try {
    up = await client.chatStream(upstreamBody, userSessionId ? { "user-session-id": userSessionId } : {}, upstreamAbort.signal);
  } catch (err) {
    req.off("close", onClientClose);
    markIdle();
    if (upstreamAbort.signal.aborted) {
      chatLog(`chat aborted before upstream stream model=${model}`);
      if (!res.headersSent) res.end();
      return;
    }
    throw err;
  }
  const reader = up.getReader();
  const decoder = new TextDecoder();
  const releaseUpstream = async () => {
    req.off("close", onClientClose);
    try {
      await reader.cancel();
    } catch {
    }
  };
  async function* events() {
    let buf = "";
    for (; ; ) {
      const { done, value } = await reader.read();
      if (done) {
        if (buf.trim()) {
          for (const line of buf.split("\n")) {
            if (line.startsWith("data:")) yield parseUpstreamEvent(line.slice(5));
          }
        }
        return;
      }
      buf += decoder.decode(value, { stream: true });
      let sep;
      while ((sep = buf.indexOf("\n\n")) !== -1) {
        const block = buf.slice(0, sep);
        buf = buf.slice(sep + 2);
        for (const line of block.split("\n")) {
          if (line.startsWith("data:")) yield parseUpstreamEvent(line.slice(5));
        }
      }
    }
  }
  if (!wantStream) {
    let text = "";
    let reasoning = "";
    let finish2 = null;
    let usage2;
    const mergedCalls = [];
    for await (const ev of events()) {
      if (ev.reasoning) reasoning += ev.reasoning;
      if (ev.text) text += ev.text;
      if (ev.toolCalls) {
        for (const tc of ev.toolCalls) {
          const idx = typeof tc?.index === "number" ? tc.index : mergedCalls.length;
          const cur = mergedCalls[idx] ?? { id: "", type: "function", function: { name: "", arguments: "" } };
          if (tc.id) cur.id = tc.id;
          if (tc.type) cur.type = tc.type;
          if (tc.function?.name) cur.function.name += tc.function.name;
          if (tc.function?.arguments) cur.function.arguments += tc.function.arguments;
          mergedCalls[idx] = cur;
        }
      }
      if (ev.error) {
        chatLog(`chat UPSTREAM_ERROR model=${model} code=${ev.error.code} msg=${ev.error.message.slice(0, 200)}`);
        await releaseUpstream();
        markIdle();
        return json(res, 400, {
          error: { message: `${ev.error.message}\uFF08${ev.error.code}\uFF09`, type: "upstream_error", code: ev.error.code }
        });
      }
      if (ev.finish) finish2 = ev.finish;
      if (ev.usage) usage2 = ev.usage;
    }
    await releaseUpstream();
    chatLog(
      `chat done model=${model} content_len=${text.length} reasoning_len=${reasoning.length} tool_calls=${mergedCalls.length} cached=${usage2?.prompt_tokens_details?.cached_tokens ?? 0}/${usage2?.prompt_tokens ?? 0} finish=${finish2 ?? "stop"}` + (text.length === 0 && mergedCalls.length === 0 ? "  \u26A0 content \u4E3A\u7A7A\u4E14\u65E0\u5DE5\u5177\u8C03\u7528" : "")
    );
    markIdle();
    return json(res, 200, {
      id,
      object: "chat.completion",
      created: Math.floor(Date.now() / 1e3),
      model,
      choices: [
        {
          index: 0,
          message: {
            role: "assistant",
            content: text,
            ...reasoning ? { reasoning_content: reasoning } : {},
            ...mergedCalls.length > 0 ? { tool_calls: mergedCalls.filter(Boolean) } : {}
          },
          finish_reason: finish2 ?? "stop"
        }
      ],
      ...usage2 ? { usage: usage2 } : {}
    });
  }
  res.writeHead(200, {
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-cache, no-store, max-age=0, must-revalidate",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no"
  });
  res.write(sseLine(makeChunk(id, model, { role: "assistant" })));
  let finish = null;
  let usage;
  let contentChars = 0;
  let reasoningChars = 0;
  let textEvents = 0;
  let reasoningEvents = 0;
  let toolCallEvents = 0;
  let upstreamErrorMessage = "";
  const writable = () => !clientGone && !res.writableEnded;
  try {
    for await (const ev of events()) {
      if (!writable()) break;
      if (ev.reasoning) {
        reasoningChars += ev.reasoning.length;
        reasoningEvents++;
        res.write(sseLine(makeChunk(id, model, { reasoning_content: ev.reasoning })));
      }
      if (ev.text) {
        contentChars += ev.text.length;
        textEvents++;
        res.write(sseLine(makeChunk(id, model, { content: ev.text })));
      }
      if (ev.toolCalls) {
        toolCallEvents++;
        res.write(sseLine(makeChunk(id, model, { tool_calls: ev.toolCalls })));
      }
      if (ev.error) {
        chatLog(`chat stream UPSTREAM_ERROR model=${model} code=${ev.error.code} msg=${ev.error.message.slice(0, 200)}`);
        res.write(
          sseLine({
            error: { message: `${ev.error.message}\uFF08${ev.error.code}\uFF09`, type: "upstream_error", code: ev.error.code }
          })
        );
        upstreamErrorMessage = ev.error.message;
        break;
      }
      if (ev.finish) finish = ev.finish;
      if (ev.usage) usage = ev.usage;
    }
  } catch (err) {
    if (!upstreamAbort.signal.aborted && writable()) {
      res.write(sseLine({ error: { message: String(err?.message ?? err), type: "upstream_error" } }));
    }
    chatLog(`chat stream ERROR model=${model} ${String(err?.message ?? err).slice(0, 160)}`);
  }
  await releaseUpstream();
  if (clientGone) {
    chatLog(`chat stream CLIENT_GONE model=${model} content=${contentChars}(${textEvents}\u6BB5) \u2014 \u4E0A\u6E38\u5DF2\u53D6\u6D88`);
    markIdle();
    return;
  }
  if (upstreamErrorMessage) {
    chatLog(
      `chat stream FAILED model=${model} content=${contentChars}(${textEvents}\u6BB5) \u2014 \u9519\u8BEF\u5E27\u540E\u4E0D\u518D\u8865 finish/DONE`
    );
    res.end();
    markIdle();
    return;
  }
  if (usage) {
    res.write(sseLine({ id, object: "chat.completion.chunk", created: Math.floor(Date.now() / 1e3), model, choices: [], usage }));
  }
  res.write(sseLine(makeChunk(id, model, {}, finish ?? "stop")));
  res.write(SSE_DONE);
  res.end();
  chatLog(
    `chat done stream model=${model} finish=${finish ?? "stop"} content=${contentChars}(${textEvents}\u6BB5) reasoning=${reasoningChars}(${reasoningEvents}\u6BB5) tool_calls=${toolCallEvents}\u5E27 cached=${usage?.prompt_tokens_details?.cached_tokens ?? 0}/${usage?.prompt_tokens ?? 0}` + // 有工具调用时 content 为空是正常的（模型在调工具，不是产文本），不能报"空响应"
    (contentChars === 0 && toolCallEvents === 0 ? reasoningChars === 0 ? "  \u26A0 \u5B8C\u5168\u7A7A\u54CD\u5E94" : "  \u26A0 content \u4E3A\u7A7A" : "")
  );
  markIdle();
}
async function healthz(ctx, options = {}) {
  if (!ctx.loaded || !ctx.client) {
    const stage = ctx.loadError ? "credentials" : "starting";
    return options.minimal ? { ok: false, stage } : { ok: false, stage, error: ctx.loadError };
  }
  if (options.minimal) {
    return { ok: true, stage: "ready" };
  }
  const masked = maskKey(ctx.loaded.key.ak, ctx.loaded.key.sk);
  try {
    const key = await ctx.client.ensureSessionKey();
    const stsExpiry = ctx.sts?.expiresAtMs() ?? null;
    return {
      ok: true,
      stage: "ready",
      credentials: { source: ctx.loaded.source, ...masked },
      sts: stsExpiry ? { expiresAt: new Date(stsExpiry).toISOString() } : "provided",
      sessionKey: { keyId: key.keyId, ttlSec: Math.round((key.expiresAt - Date.now()) / 1e3) },
      models: ctx.models.length
    };
  } catch (err) {
    return {
      ok: false,
      stage: "handshake",
      error: String(err?.message ?? err),
      credentials: { source: ctx.loaded.source, ...masked }
    };
  }
}
var ROLES_CACHE_MS = 10 * 6e4;
async function queryCreditThrottled(ctx, client, force = false) {
  return queryCreditWithBackoff(client, ctx, force);
}
async function accountInfo(ctx, options = {}) {
  if (!ctx.loaded || !ctx.client) {
    return { ok: false, stage: "credentials", error: ctx.loadError };
  }
  const masked = maskKey(ctx.loaded.key.ak, ctx.loaded.key.sk);
  let token = ctx.loaded.key.securityToken ?? ctx.sts?.peek()?.securityToken;
  if (!token && ctx.sts) {
    try {
      token = (await ctx.sts.get()).securityToken;
    } catch {
    }
  }
  const identity = parseStsIdentity(token);
  const borrowedExpiry = ctx.loaded.source === "codearts" ? typeof ctx.loaded.key.expiresAt === "number" ? ctx.loaded.key.expiresAt : ctx.loaded.expiresAtMs ?? null : null;
  const base = {
    ak: masked.ak,
    sk: masked.sk,
    source: ctx.loaded.source,
    account: identity.accountName,
    userId: identity.userId,
    /** 码道登录态借来的临时凭证到期时间（epoch ms）；永久 AK/SK 为 null */
    expiresAtMs: borrowedExpiry,
    /** 是否为临时凭证 —— 面板据此显示过期提示 */
    temporary: ctx.loaded.source === "codearts"
  };
  try {
    const key = await ctx.client.ensureSessionKey();
    const stsExpiry = ctx.sts?.expiresAtMs() ?? null;
    base.sts = stsExpiry ? { expiresAt: new Date(stsExpiry).toISOString(), ttlSec: Math.round((stsExpiry - Date.now()) / 1e3) } : "provided";
    base.sessionKey = { keyId: key.keyId, ttlSec: Math.round((key.expiresAt - Date.now()) / 1e3) };
    const credit = await queryCreditThrottled(ctx, ctx.client, options.force === true);
    if (credit) {
      base.credit = credit;
      if (typeof credit.remain === "number") {
        const notice = evaluateExpiry(credit);
        if (notice.level !== "none") base.creditExpiry = notice;
      }
    }
    const accountKey = accountFingerprint(ctx.loaded);
    const cached = ctx.rolesCache;
    if (cached && cached.account === accountKey && Date.now() - cached.at < ROLES_CACHE_MS) {
      base.roles = cached.roles;
    } else {
      try {
        const roles = await ctx.client.getJson("/snap-manager/v1/member/roles");
        const list = roles?.enterprise_roles ?? [];
        ctx.rolesCache = { roles: list, at: Date.now(), account: accountKey };
        base.roles = list;
      } catch {
        if (cached) base.roles = cached.roles;
      }
    }
    return { ok: true, stage: "ready", ...base };
  } catch (err) {
    return { ok: false, stage: "handshake", error: String(err?.message ?? err), ...base };
  }
}
async function runSelfTest(ctx) {
  if (!ctx.loaded) {
    await loadClientInto(ctx);
  }
  if (!ctx.loaded) return { ok: false, steps: [{ name: "\u51ED\u8BC1", ok: false, detail: ctx.loadError ?? "\u672A\u52A0\u8F7D" }] };
  const steps = [];
  const step = async (name2, fn) => {
    const t0 = Date.now();
    try {
      const detail = await fn();
      steps.push({ name: name2, ok: true, detail: detail || void 0, ms: Date.now() - t0 });
      return true;
    } catch (e) {
      steps.push({ name: name2, ok: false, detail: String(e?.message ?? e).slice(0, 200), ms: Date.now() - t0 });
      return false;
    }
  };
  const stsOk = await step("\u51ED\u8BC1\u5C31\u7EEA", async () => {
    let reloaded = null;
    try {
      reloaded = await loadCredentials();
    } catch {
    }
    if (reloaded) {
      resetAccountState(ctx, reloaded);
      ctx.loaded = reloaded;
      ctx.loadError = null;
      if (!reloaded.key.securityToken && !ctx.sts) {
        try {
          ctx.sts = new StsProvider({ ak: reloaded.key.ak, sk: reloaded.key.sk });
        } catch {
        }
      }
    }
    const l = ctx.loaded;
    if (!l) throw new Error(ctx.loadError ?? "\u672A\u52A0\u8F7D");
    if (l.key.securityToken) {
      const left = typeof l.key.expiresAt === "number" ? Math.round((l.key.expiresAt - Date.now()) / 6e4) : null;
      const from = l.source === "codearts" ? "\u7801\u9053\u767B\u5F55\u6001" : l.source;
      return `${from} \xB7 \u4E34\u65F6\u51ED\u8BC1${left !== null ? `\uFF0C\u5269 ${left} \u5206\u949F` : ""}`;
    }
    const sts = new StsProvider({ ak: l.key.ak, sk: l.key.sk });
    const creds = await sts.credentials();
    ctx.sts = sts;
    ctx.client = new MadaoClient({ credentials: creds });
    return `\u6C38\u4E45 AK/SK \xB7 \u5DF2\u6362 STS\uFF0C\u6709\u6548\u81F3 ${new Date(sts.expiresAtMs() ?? 0).toLocaleTimeString()}`;
  });
  if (!stsOk) return { ok: false, steps };
  await step("\u5BC6\u94A5\u534F\u5546", async () => {
    ctx.client.resetSessionKey();
    const k = await ctx.client.ensureSessionKey();
    return `keyId ${k.keyId.slice(0, 8)} \xB7 TTL ${Math.round((k.expiresAt - Date.now()) / 1e3)}s`;
  });
  await step("\u6A21\u578B\u6E05\u5355", async () => {
    const { discoverModels: discoverModels2 } = await Promise.resolve().then(() => (init_models(), models_exports));
    const found = await discoverModels2(ctx.client);
    if (found.source === "gateway") {
      ctx.models = found.models;
      return `${found.models.length} \u4E2A\u6A21\u578B`;
    }
    throw new Error(found.error ?? "\u7F51\u5173\u672A\u8FD4\u56DE\u6E05\u5355");
  });
  await step("\u79EF\u5206\u989D\u5EA6", async () => {
    const c = await queryCredit(ctx.client);
    if (!c) throw new Error("\u989D\u5EA6\u63A5\u53E3\u65E0\u8FD4\u56DE");
    return `\u5269\u4F59 ${c.remain} / \u5171 ${c.total}`;
  });
  const ok = steps.every((s) => s.ok);
  return { ok, steps };
}
var BodyTooLarge = class extends Error {
  // 不用 TS 参数属性（`constructor(readonly limit)`）：Node 的
  // `--experimental-strip-types` 是 strip-only 模式，不支持语法糖。
  limit;
  constructor(limit) {
    super(`\u8BF7\u6C42\u4F53\u8D85\u8FC7\u4E0A\u9650 ${Math.round(limit / 1024)}KB`);
    this.name = "BodyTooLarge";
    this.limit = limit;
  }
};
var BODY_LIMITS = {
  chat: 12 * 1024 * 1024,
  settings: 64 * 1024,
  credentials: 8 * 1024
};
function readBody(req, maxBytes) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let settled = false;
    const fail = (error) => {
      if (settled) return;
      settled = true;
      reject(error);
    };
    req.on("data", (c) => {
      if (settled) return;
      size += c.length;
      if (size > maxBytes) {
        req.pause();
        fail(new BodyTooLarge(maxBytes));
        return;
      }
      chunks.push(Buffer.from(c));
    });
    req.on("end", () => {
      if (settled) return;
      settled = true;
      resolve(Buffer.concat(chunks).toString("utf8"));
    });
    req.on("error", (error) => fail(error instanceof Error ? error : new Error(String(error))));
  });
}
function json(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body),
    // 413 意味着请求体没读完：连接必须关掉，否则残留字节会被当成下一个请求。
    ...status === 413 ? { Connection: "close" } : {}
  });
  res.end(body);
}

// src/accounts-service.ts
import { dirname as dirname2, join as join9 } from "node:path";
init_models();

// src/models-cache.ts
import { mkdir as mkdir3, readFile as readFile3, rename as rename3, unlink, writeFile as writeFile3 } from "node:fs/promises";
import { homedir as homedir5 } from "node:os";
import { join as join7 } from "node:path";
var CACHE_DIR = join7(process.env.APPDATA || join7(homedir5(), ".config"), "dsh-connect-madao");
var MODELS_CACHE_PATH = join7(CACHE_DIR, "models-cache.json");
var CACHE_VERSION = 1;
function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function normalizeModel(raw) {
  if (!isRecord(raw)) return null;
  const id = typeof raw.id === "string" ? raw.id.trim() : "";
  if (id === "") return null;
  const context = Number(raw.context);
  const maxOutput = Number(raw.maxOutput);
  const strengths = Array.isArray(raw.strengths) ? raw.strengths.filter((s) => typeof s === "string") : [];
  return {
    id,
    name: typeof raw.name === "string" && raw.name !== "" ? raw.name : id,
    context: Number.isFinite(context) && context > 0 ? context : 0,
    // 以上游返回为准；缓存只做合法性检查，不再做上限收敛。
    maxOutput: Number.isFinite(maxOutput) && maxOutput > 0 ? Math.round(maxOutput) : 32768,
    ...typeof raw.ratio === "string" ? { ratio: raw.ratio } : {},
    supportsImages: raw.supportsImages === true,
    strengths,
    ...typeof raw.defaultStrength === "string" ? { defaultStrength: raw.defaultStrength } : {},
    ...typeof raw.description === "string" ? { description: raw.description } : {}
  };
}
async function readModelsCache(path = MODELS_CACHE_PATH) {
  let text;
  try {
    text = await readFile3(path, "utf8");
  } catch {
    return [];
  }
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    return [];
  }
  if (!isRecord(parsed) || parsed.version !== CACHE_VERSION || !Array.isArray(parsed.models)) return [];
  const models = parsed.models.map(normalizeModel).filter((m) => m !== null);
  return models;
}
async function writeModelsCache(models, path = MODELS_CACHE_PATH) {
  if (!Array.isArray(models) || models.length === 0) return false;
  const payload = { version: CACHE_VERSION, syncedAt: Date.now(), models };
  const tmp = `${path}.${process.pid}.${Date.now()}.tmp`;
  try {
    await mkdir3(join7(path, ".."), { recursive: true });
    await writeFile3(tmp, `${JSON.stringify(payload, null, 2)}
`, { encoding: "utf8", mode: 384 });
    await rename3(tmp, path);
    return true;
  } catch {
    try {
      await unlink(tmp);
    } catch {
    }
    return false;
  }
}

// src/accounts-store.ts
import { createHash as createHash7, randomBytes as randomBytes2 } from "node:crypto";
import { mkdir as mkdir4, readFile as readFile4, rename as rename4, rm as rm2, writeFile as writeFile4 } from "node:fs/promises";
import { homedir as homedir6 } from "node:os";
import { join as join8 } from "node:path";
var DEFAULT_BRIDGE = { host: "127.0.0.1", port: 8765, apiKey: "bridge-local" };
var REMARK_PATTERN = /^[A-Za-z0-9]{1,16}$/;
var DEFAULT_CHECKIN = { enabled: false, baseTime: "09:00", jitterMinutes: 120 };
function statePath(env = process.env) {
  const home = typeof env.DSH_HOME === "string" && env.DSH_HOME.length > 0 ? env.DSH_HOME : join8(homedir6(), ".dsh");
  return join8(home, "dsh-connect-madao", "state.json");
}
function accountsDir(env = process.env) {
  const override = env.MADAO_ACCOUNTS_DIR;
  return typeof override === "string" && override.trim() !== "" ? override.trim() : join8(CRED_DIR, "accounts");
}
function validateRemark(value) {
  if (typeof value !== "string" || !REMARK_PATTERN.test(value)) return "\u5907\u6CE8\u540D\u53EA\u80FD\u7531 1\u201316 \u4F4D\u82F1\u6587\u5B57\u6BCD\u548C\u6570\u5B57\u7EC4\u6210";
  return null;
}
function nextRemark(accounts) {
  const used = new Set(Object.values(accounts).map((a) => a.remark.toLowerCase()));
  for (let i = 1; ; i++) {
    const candidate = `madao${i}`;
    if (!used.has(candidate.toLowerCase())) return candidate;
  }
}
function newAccountId() {
  return `acc_${randomBytes2(6).toString("hex")}`;
}
function isRecord2(v) {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}
function normalizeCheckin(raw) {
  const r = isRecord2(raw) ? raw : {};
  const baseTime = typeof r.baseTime === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(r.baseTime) ? r.baseTime : DEFAULT_CHECKIN.baseTime;
  const jitter = Number(r.jitterMinutes);
  return {
    enabled: r.enabled === true,
    baseTime,
    jitterMinutes: Number.isFinite(jitter) ? Math.max(0, Math.min(720, Math.round(jitter))) : DEFAULT_CHECKIN.jitterMinutes,
    ...typeof r.nextRunAt === "number" ? { nextRunAt: r.nextRunAt } : {},
    ...typeof r.cycleDate === "string" ? { cycleDate: r.cycleDate } : {},
    ...typeof r.lastRunAt === "number" ? { lastRunAt: r.lastRunAt } : {},
    ...typeof r.lastResultAt === "number" ? { lastResultAt: r.lastResultAt } : {},
    ...typeof r.lastResult === "string" ? { lastResult: r.lastResult } : {},
    ...typeof r.lastMessage === "string" ? { lastMessage: r.lastMessage } : {},
    ...typeof r.lastAmount === "number" ? { lastAmount: r.lastAmount } : {},
    ...typeof r.lastCycleDate === "string" ? { lastCycleDate: r.lastCycleDate } : {}
  };
}
function normalizeMeta(raw, id) {
  if (!isRecord2(raw)) return null;
  const remark = typeof raw.remark === "string" ? raw.remark : "";
  if (validateRemark(remark)) return null;
  const source = raw.source === "env" || raw.source === "codearts" ? raw.source : "aksk";
  const now = (/* @__PURE__ */ new Date()).toISOString();
  const status = isRecord2(raw.lastStatus) ? {
    state: ["unknown", "ok", "error", "expired", "disabled", "temporary", "missing"].includes(raw.lastStatus.state) ? raw.lastStatus.state : "unknown",
    at: typeof raw.lastStatus.at === "number" ? raw.lastStatus.at : 0,
    ...typeof raw.lastStatus.message === "string" ? { message: raw.lastStatus.message } : {},
    ...typeof raw.lastStatus.stsExpiresAt === "number" || raw.lastStatus.stsExpiresAt === null ? { stsExpiresAt: raw.lastStatus.stsExpiresAt } : {}
  } : void 0;
  const disabledRaw = isRecord2(raw.modelPrefs) && Array.isArray(raw.modelPrefs.disabled) ? raw.modelPrefs.disabled : [];
  return {
    id,
    remark,
    enabled: raw.enabled !== false,
    source,
    createdAt: typeof raw.createdAt === "string" ? raw.createdAt : now,
    updatedAt: typeof raw.updatedAt === "string" ? raw.updatedAt : now,
    checkin: normalizeCheckin(raw.checkin),
    modelPrefs: { disabled: disabledRaw.filter((x) => typeof x === "string") },
    ...status ? { lastStatus: status } : {}
  };
}
function normalizeBridge(raw) {
  const r = isRecord2(raw) ? raw : {};
  const port = Number(r.port);
  const host = typeof r.host === "string" && r.host.trim() !== "" ? r.host.trim() : DEFAULT_BRIDGE.host;
  const apiKey = typeof r.apiKey === "string" && r.apiKey.trim() !== "" ? r.apiKey : DEFAULT_BRIDGE.apiKey;
  return {
    host,
    port: Number.isInteger(port) && port >= 1 && port <= 65535 ? port : DEFAULT_BRIDGE.port,
    apiKey
  };
}
function normalizeState(raw) {
  const r = isRecord2(raw) ? raw : {};
  const accounts = {};
  if (isRecord2(r.accounts)) {
    for (const [id, value] of Object.entries(r.accounts)) {
      const meta2 = normalizeMeta(value, id);
      if (meta2) accounts[id] = meta2;
    }
  }
  return {
    schemaVersion: 2,
    composerChip: r.composerChip !== false,
    bridge: normalizeBridge(r.bridge),
    accounts,
    ...isRecord2(r.legacy) ? { legacy: r.legacy } : {}
  };
}
function emptyState() {
  return {
    schemaVersion: 2,
    composerChip: true,
    bridge: { ...DEFAULT_BRIDGE },
    accounts: {}
  };
}
async function readState(path = statePath()) {
  let text;
  try {
    text = await readFile4(path, "utf8");
  } catch {
    return null;
  }
  try {
    return normalizeState(JSON.parse(text));
  } catch {
    return null;
  }
}
var stateQueue = Promise.resolve();
async function writeStateFile(state, path) {
  await mkdir4(join8(path, ".."), { recursive: true });
  const tmp = `${path}.${process.pid}.${Date.now().toString(36)}.${Math.random().toString(36).slice(2, 8)}.tmp`;
  try {
    await writeFile4(tmp, `${JSON.stringify(state, null, 2)}
`, { encoding: "utf8", mode: 384 });
    for (let i = 1; ; i++) {
      try {
        await rename4(tmp, path);
        break;
      } catch (e) {
        const code = e?.code;
        const transient = code === "EPERM" || code === "EACCES" || code === "EBUSY";
        if (!transient || i >= 5) throw e;
        await new Promise((r) => setTimeout(r, Math.min(16, 2 ** (i - 1))));
      }
    }
  } catch (e) {
    await rm2(tmp, { force: true }).catch(() => {
    });
    throw e;
  }
}
function writeStateSyncInQueue(state, path = statePath()) {
  const run2 = stateQueue.then(() => writeStateFile(state, path));
  stateQueue = run2.catch(() => void 0);
  return run2;
}
function mutateState(mutate, path = statePath()) {
  const run2 = stateQueue.then(async () => {
    const state = await readState(path) ?? emptyState();
    const next = mutate(state) ?? state;
    await writeStateFile(next, path);
    return next;
  });
  stateQueue = run2.catch(() => void 0);
  return run2;
}
async function updateAccountMeta(id, patch, path = statePath()) {
  let updated;
  await mutateState((state) => {
    const current = state.accounts[id];
    if (!current) throw new Error(`\u8D26\u53F7\u4E0D\u5B58\u5728\uFF1A${id}`);
    const next = {
      ...current,
      ...patch,
      checkin: patch.checkin ? { ...current.checkin, ...patch.checkin } : current.checkin,
      modelPrefs: patch.modelPrefs ? { ...current.modelPrefs, ...patch.modelPrefs } : current.modelPrefs,
      updatedAt: (/* @__PURE__ */ new Date()).toISOString()
    };
    state.accounts[id] = next;
    updated = next;
  }, path);
  return updated;
}
function addAccountMeta(state, input) {
  const now = (/* @__PURE__ */ new Date()).toISOString();
  const meta2 = {
    id: input.id ?? newAccountId(),
    remark: input.remark,
    enabled: input.enabled !== false,
    source: input.source,
    createdAt: now,
    updatedAt: now,
    checkin: { ...DEFAULT_CHECKIN, ...input.checkin ?? {} },
    modelPrefs: { disabled: [...input.modelPrefs?.disabled ?? []] }
  };
  state.accounts[meta2.id] = meta2;
  return meta2;
}
function removeAccountMeta(state, id) {
  if (!state.accounts[id]) return false;
  delete state.accounts[id];
  return true;
}
function secretBase(id, env = process.env) {
  return join8(accountsDir(env), id);
}
async function readAccountSecret(id, env = process.env) {
  const base = secretBase(id, env);
  const enc = await readFile4(`${base}.enc`, "utf8").catch(() => null);
  if (enc) {
    const plain = dpapiDecrypt(enc);
    if (!plain) return null;
    try {
      return normalizeSecret(JSON.parse(plain));
    } catch {
      return null;
    }
  }
  const raw = await readFile4(`${base}.json`, "utf8").catch(() => null);
  if (!raw) return null;
  try {
    return normalizeSecret(JSON.parse(raw));
  } catch {
    return null;
  }
}
function normalizeSecret(raw) {
  if (!isRecord2(raw)) return null;
  const ak = typeof raw.ak === "string" ? raw.ak.trim() : "";
  const sk = typeof raw.sk === "string" ? raw.sk.trim() : "";
  if (!ak || !sk) return null;
  const sts = isRecord2(raw.sts) && typeof raw.sts.ak === "string" && typeof raw.sts.sk === "string" && typeof raw.sts.securityToken === "string" ? {
    ak: raw.sts.ak,
    sk: raw.sts.sk,
    securityToken: raw.sts.securityToken,
    expiresAt: typeof raw.sts.expiresAt === "string" ? raw.sts.expiresAt : ""
  } : void 0;
  return { ak, sk, ...sts ? { sts } : {} };
}
async function writeAccountSecret(id, secret, env = process.env) {
  const dir = accountsDir(env);
  await mkdir4(dir, { recursive: true });
  const base = secretBase(id, env);
  const payload = JSON.stringify(secret);
  const enc = dpapiEncrypt(payload);
  const target = enc ? `${base}.enc` : `${base}.json`;
  const tmp = `${target}.${process.pid}.${Date.now().toString(36)}.${Math.random().toString(36).slice(2, 8)}.tmp`;
  await writeFile4(tmp, enc ?? `${JSON.stringify(secret, null, 2)}
`, { encoding: "utf8", mode: 384 });
  await rename4(tmp, target);
  const other = enc ? `${base}.json` : `${base}.enc`;
  await rm2(other, { force: true }).catch(() => {
  });
  return { encrypted: Boolean(enc), path: target };
}
async function deleteAccountSecret(id, env = process.env) {
  const base = secretBase(id, env);
  await rm2(`${base}.enc`, { force: true }).catch(() => {
  });
  await rm2(`${base}.json`, { force: true }).catch(() => {
  });
}
function accountSessionId(accountId) {
  return `madao-${createHash7("sha256").update(accountId).digest("hex").slice(0, 16)}`;
}
async function migrateLegacyState(options = {}) {
  const env = options.env ?? process.env;
  const state = emptyState();
  const legacy = await readSettings().catch(() => ({ composerChip: true, autoCheckin: false }));
  state.composerChip = legacy.composerChip !== false;
  if (Number.isInteger(options.legacyPort) && options.legacyPort > 0 && options.legacyPort <= 65535) state.bridge.port = options.legacyPort;
  const candidates = await candidateCredentials().catch(() => []);
  const seenAk = /* @__PURE__ */ new Set();
  const ordered = [...candidates].sort((a, b) => (a.source === "file" ? 0 : a.source === "env" ? 1 : 2) - (b.source === "file" ? 0 : b.source === "env" ? 1 : 2));
  for (const c of ordered) {
    const ak = String(c.key.ak ?? "").trim();
    if (!ak || seenAk.has(ak)) continue;
    if (c.source === "file") {
      const meta2 = addAccountMeta(state, { remark: nextRemark(state.accounts), source: "aksk" });
      await writeAccountSecret(meta2.id, { ak, sk: c.key.sk }, env);
      seenAk.add(ak);
    } else if (c.source === "env") {
      addAccountMeta(state, { remark: nextRemark(state.accounts), source: "env" });
      seenAk.add(ak);
    } else if (c.source === "codearts") {
      addAccountMeta(state, { remark: nextRemark(state.accounts), source: "codearts" });
      seenAk.add(ak);
    }
  }
  state.legacy = { migratedFromV1At: (/* @__PURE__ */ new Date()).toISOString() };
  return state;
}

// src/accounts-service.ts
function clean(v) {
  return typeof v === "string" ? v.trim() : "";
}
function isExpiring(expiresAt, marginMs = 10 * 6e4) {
  if (!expiresAt) return false;
  const t = Date.parse(expiresAt);
  return Number.isFinite(t) && Date.now() > t - marginMs;
}
function isExpiredMs(ms) {
  return typeof ms === "number" && Date.now() > ms;
}
var AccountService = class {
  stateFile;
  env;
  gateway;
  state = emptyState();
  runtimes = /* @__PURE__ */ new Map();
  catalogs = /* @__PURE__ */ new Map();
  sourceErrors = /* @__PURE__ */ new Map();
  constructor(opts = {}) {
    this.env = opts.env ?? process.env;
    this.stateFile = opts.stateFile ?? statePath(this.env);
    this.gateway = opts.gateway;
    this.legacyPort = opts.legacyPort;
  }
  legacyPort;
  async init() {
    const stored = await readState(this.stateFile);
    if (stored) {
      this.state = stored;
      return;
    }
    this.state = await migrateLegacyState({ legacyPort: this.legacyPort, env: this.env });
    await writeStateSyncInQueue(this.state, this.stateFile);
  }
  getState() {
    return this.state;
  }
  getBridge() {
    return { ...this.state.bridge };
  }
  async updateBridge(patch) {
    this.state.bridge = { ...this.state.bridge, ...patch };
    await writeStateSyncInQueue(this.state, this.stateFile);
    return { ...this.state.bridge };
  }
  async setComposerChip(value) {
    this.state.composerChip = value;
    await writeStateSyncInQueue(this.state, this.stateFile);
  }
  async persist() {
    await writeStateSyncInQueue(this.state, this.stateFile);
  }
  async save() {
    await writeStateSyncInQueue(this.state, this.stateFile);
  }
  listAccounts() {
    return Object.values(this.state.accounts).map((meta2) => this.viewOf(meta2));
  }
  getAccount(id) {
    return this.state.accounts[id];
  }
  viewOf(meta2) {
    const rt = this.runtimes.get(meta2.id);
    const status = !meta2.enabled ? { state: "disabled", at: Date.now() } : rt?.status ?? meta2.lastStatus ?? { state: "unknown", at: Date.now() };
    return {
      ...meta2,
      status: { ...status, ...rt?.status?.message ? { message: rt.status.message } : {} },
      stsExpiresAt: status.stsExpiresAt ?? null,
      models: this.catalogs.get(meta2.id)?.map((m) => ({ id: m.id, name: m.name })) ?? []
    };
  }
  checkRemark(remark, ignoreId) {
    const bad = validateRemark(remark);
    if (bad) throw new Error(bad);
    const dup = Object.values(this.state.accounts).find(
      (a) => a.id !== ignoreId && a.remark.toLowerCase() === remark.toLowerCase()
    );
    if (dup) throw new Error(`\u5907\u6CE8\u540D\u5DF2\u88AB\u5360\u7528\uFF1A${remark}`);
  }
  async createAccount(input) {
    const remark = (input.remark ?? "").trim() || nextRemark(this.state.accounts);
    this.checkRemark(remark);
    const source = "aksk";
    const ak = clean(input.ak);
    const sk = clean(input.sk);
    if (!ak || !sk) throw new Error("Access Key ID \u4E0E Secret Access Key \u90FD\u4E0D\u80FD\u4E3A\u7A7A");
    const meta2 = addAccountMeta(this.state, {
      remark,
      source,
      enabled: input.enabled,
      checkin: input.checkin
    });
    await writeAccountSecret(meta2.id, { ak, sk }, this.env);
    this.state.accounts[meta2.id] = meta2;
    await this.save();
    return meta2;
  }
  async updateAccount(id, input) {
    const current = this.state.accounts[id];
    if (!current) throw new Error(`\u8D26\u53F7\u4E0D\u5B58\u5728\uFF1A${id}`);
    const ak = clean(input.ak);
    const sk = clean(input.sk);
    if (ak || sk) {
      if (!ak || !sk) throw new Error("\u66FF\u6362\u51ED\u8BC1\u65F6 AK \u4E0E SK \u5FC5\u987B\u540C\u65F6\u586B\u5199");
      const remark = (input.remark ?? current.remark).trim() || current.remark;
      this.checkRemark(remark, id);
      const next = addAccountMeta(this.state, {
        remark,
        source: "aksk",
        enabled: input.enabled ?? current.enabled,
        checkin: { ...current.checkin, ...input.checkin ?? {}, lastRunAt: null, lastResultAt: null, lastResult: null, lastMessage: null, lastAmount: null, nextRunAt: null, cycleDate: null },
        modelPrefs: input.modelPrefs ? { disabled: input.modelPrefs.disabled ?? current.modelPrefs.disabled } : current.modelPrefs
      });
      await writeAccountSecret(next.id, { ak, sk }, this.env);
      await deleteAccountSecret(id, this.env);
      removeAccountMeta(this.state, id);
      this.runtimes.delete(id);
      this.catalogs.delete(id);
      await this.save();
      return next;
    }
    if (input.remark !== void 0) this.checkRemark(input.remark, id);
    const updated = await updateAccountMeta(id, {
      ...input.remark !== void 0 ? { remark: input.remark } : {},
      ...input.enabled !== void 0 ? { enabled: input.enabled } : {},
      ...input.checkin ? { checkin: input.checkin } : {},
      ...input.modelPrefs ? { modelPrefs: { disabled: input.modelPrefs.disabled ?? current.modelPrefs.disabled } } : {}
    }, this.stateFile);
    this.state.accounts[id] = updated;
    await this.save();
    return updated;
  }
  async deleteAccount(id) {
    if (!this.state.accounts[id]) throw new Error(`\u8D26\u53F7\u4E0D\u5B58\u5728\uFF1A${id}`);
    removeAccountMeta(this.state, id);
    this.runtimes.delete(id);
    this.catalogs.delete(id);
    await deleteAccountSecret(id, this.env);
    await this.save();
  }
  async updateCheckin(id, patch) {
    const meta2 = this.state.accounts[id];
    if (!meta2) return;
    meta2.checkin = { ...meta2.checkin, ...patch };
    meta2.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
    await this.save();
  }
  async setModelPreference(id, upstreamId, enabled) {
    const meta2 = this.state.accounts[id];
    if (!meta2) throw new Error(`\u8D26\u53F7\u4E0D\u5B58\u5728\uFF1A${id}`);
    const disabled = new Set(meta2.modelPrefs.disabled);
    if (enabled) disabled.delete(upstreamId);
    else disabled.add(upstreamId);
    meta2.modelPrefs = { disabled: [...disabled] };
    await this.save();
  }
  async testAccount(id) {
    const meta2 = this.state.accounts[id];
    if (!meta2) throw new Error(`\u8D26\u53F7\u4E0D\u5B58\u5728\uFF1A${id}`);
    const steps = [];
    const step = async (name2, fn) => {
      const t0 = Date.now();
      try {
        const detail = await fn();
        steps.push({ name: name2, ok: true, ...detail ? { detail } : {}, ms: Date.now() - t0 });
        return true;
      } catch (e) {
        steps.push({ name: name2, ok: false, detail: String(e?.message ?? e).slice(0, 200), ms: Date.now() - t0 });
        return false;
      }
    };
    let client = null;
    let modelsCount = 0;
    try {
      const credentialOk = await step("\u51ED\u8BC1\u5C31\u7EEA", async () => {
        client = await this.ensureClient(meta2);
        const loaded = this.runtime(id).loaded;
        if (loaded?.key.securityToken) {
          const left = typeof loaded.key.expiresAt === "number" ? Math.round((loaded.key.expiresAt - Date.now()) / 6e4) : null;
          const from = loaded.source === "codearts" ? "\u7801\u9053\u767B\u5F55\u6001" : loaded.source;
          return `${from} \xB7 \u4E34\u65F6\u51ED\u8BC1${left !== null ? `\uFF0C\u5269 ${left} \u5206\u949F` : ""}`;
        }
        const expires = this.stsExpiry(id);
        return `\u6C38\u4E45 AK/SK \xB7 \u5DF2\u6362 STS${expires ? `\uFF0C\u6709\u6548\u81F3 ${new Date(expires).toLocaleTimeString()}` : ""}`;
      });
      if (!credentialOk || !client) return this.testFailed(meta2, steps);
      const keyOk = await step("\u5BC6\u94A5\u534F\u5546", async () => {
        client.resetSessionKey();
        await client.ensureSessionKey();
        return "\u4F1A\u8BDD\u5BC6\u94A5\u5DF2\u534F\u5546";
      });
      if (!keyOk) return this.testFailed(meta2, steps);
      const modelsOk = await step("\u6A21\u578B\u6E05\u5355", async () => {
        const found = await discoverModels(client);
        if (found.source !== "gateway" || found.models.length === 0) {
          throw new Error(found.error ?? "\u7F51\u5173\u672A\u8FD4\u56DE\u6E05\u5355");
        }
        modelsCount = found.models.length;
        await writeModelsCache(found.models, this.cachePath(id));
        this.catalogs.set(id, found.models);
        return `${found.models.length} \u4E2A\u6A21\u578B`;
      });
      if (!modelsOk) return this.testFailed(meta2, steps);
      const creditOk = await step("\u79EF\u5206\u989D\u5EA6", async () => {
        await this.readCreditFor(meta2, true);
        const credit = this.runtime(id).credit;
        if (!credit || typeof credit.remain !== "number") {
          throw new Error(this.runtime(id).creditError ?? "\u989D\u5EA6\u63A5\u53E3\u65E0\u8FD4\u56DE");
        }
        return `\u5269\u4F59 ${credit.remain} / \u5171 ${credit.total}`;
      });
      if (!creditOk) return this.testFailed(meta2, steps);
      this.setStatus(meta2, {
        state: "ok",
        at: Date.now(),
        message: `\u5DF2\u8FDE\u63A5\uFF08${modelsCount} \u4E2A\u6A21\u578B\uFF09`,
        stsExpiresAt: this.stsExpiry(meta2.id)
      });
      return {
        ok: true,
        message: "\u8FDE\u63A5\u6B63\u5E38",
        stsExpiresAt: this.stsExpiry(id),
        models: modelsCount,
        steps
      };
    } catch (e) {
      const message = String(e?.message ?? e);
      this.setStatus(meta2, { state: "error", at: Date.now(), message });
      await this.save();
      return { ok: false, message, steps };
    }
  }
  async testFailed(meta2, steps) {
    const bad = steps.find((s) => !s.ok);
    const message = bad?.detail ?? "\u6D4B\u8BD5\u5931\u8D25";
    this.setStatus(meta2, { state: "error", at: Date.now(), message });
    await this.save();
    return { ok: false, message, steps };
  }
  cachePath(id) {
    return join9(dirname2(accountsDir(this.env)), "models-cache", `${id}.json`);
  }
  runtime(accountId) {
    let rt = this.runtimes.get(accountId);
    if (!rt) {
      rt = {
        accountId,
        sts: null,
        client: null,
        loaded: null,
        lastCreds: null,
        loadError: null,
        loading: null,
        stsFailures: 0,
        stsRetryAt: 0,
        status: { state: "unknown", at: Date.now() },
        creditFailures: 0,
        creditRetryAt: 0
      };
      this.runtimes.set(accountId, rt);
    }
    return rt;
  }
  setStatus(meta2, status) {
    meta2.lastStatus = status;
    this.runtime(meta2.id).status = status;
    void this.save().catch(() => {
    });
  }
  stsExpiry(id) {
    const sts = this.runtimes.get(id)?.sts;
    if (!sts) return null;
    const t = sts.expiresAtMs();
    return t;
  }
  async credentialOf(meta2) {
    if (meta2.source === "env") {
      const ak = clean(this.env.MADAO_AK);
      const sk = clean(this.env.MADAO_SK);
      if (!ak || !sk) throw new Error("\u73AF\u5883\u53D8\u91CF MADAO_AK/MADAO_SK \u672A\u8BBE\u7F6E");
      const token = clean(this.env.MADAO_SECURITY_TOKEN);
      return { load: { key: { ak, sk, ...token ? { securityToken: token } : {} }, source: "env" } };
    }
    if (meta2.source === "codearts") {
      const borrowed = readCodeArtsCredential();
      if (!borrowed) throw new Error("\u7801\u9053\u5BA2\u6237\u7AEF\u767B\u5F55\u6001\u4E0D\u53EF\u7528\u6216\u5DF2\u8FC7\u671F");
      return {
        load: {
          key: { ak: borrowed.ak, sk: borrowed.sk, securityToken: borrowed.securityToken, ...borrowed.expiresAtMs ? { expiresAt: borrowed.expiresAtMs } : {} },
          source: "codearts",
          expiresAtMs: borrowed.expiresAtMs,
          path: borrowed.sourcePath
        }
      };
    }
    const secret = await readAccountSecret(meta2.id, this.env);
    if (!secret) throw new Error("\u51ED\u8BC1\u6587\u4EF6\u4E0D\u5B58\u5728\u6216\u65E0\u6CD5\u89E3\u5BC6\uFF0C\u8BF7\u91CD\u65B0\u586B\u5199 AK/SK");
    if (secret.sts && !isExpiring(secret.sts.expiresAt)) {
      return {
        load: {
          key: { ak: secret.sts.ak, sk: secret.sts.sk, securityToken: secret.sts.securityToken },
          source: "file",
          expiresAtMs: Date.parse(secret.sts.expiresAt) || null
        }
      };
    }
    return {
      load: { key: { ak: secret.ak, sk: secret.sk }, source: "file" },
      sts: new StsProvider({ ak: secret.ak, sk: secret.sk }),
      persistSts: async (c) => {
        const latest = await readAccountSecret(meta2.id, this.env);
        if (latest) await writeAccountSecret(meta2.id, { ...latest, sts: c }, this.env);
      }
    };
  }
  async loadRuntime(meta2, rt) {
    const { load, sts, persistSts } = await this.credentialOf(meta2);
    rt.loaded = load;
    rt.loadError = null;
    rt.sts = sts ?? null;
    if (load.key.securityToken) {
      rt.client = new MadaoClient({
        credentials: { ak: load.key.ak, sk: load.key.sk, securityToken: load.key.securityToken },
        gateway: this.gateway,
        sessionId: accountSessionId(meta2.id)
      });
      rt.lastCreds = { ak: load.key.ak, sk: load.key.sk, securityToken: load.key.securityToken };
      rt.status = {
        state: load.source === "codearts" ? "temporary" : "ok",
        at: Date.now(),
        ...load.expiresAtMs ? { stsExpiresAt: load.expiresAtMs } : {}
      };
      return;
    }
    if (!sts) throw new Error("\u7F3A\u5C11 STS \u4F9B\u5E94\u5668");
    const creds = await sts.credentials();
    rt.client = new MadaoClient({
      credentials: creds,
      gateway: this.gateway,
      sessionId: accountSessionId(meta2.id)
    });
    rt.lastCreds = creds;
    rt.status = { state: "ok", at: Date.now(), stsExpiresAt: sts.expiresAtMs() ?? null };
    if (persistSts) await persistSts({ ak: creds.ak, sk: creds.sk, securityToken: creds.securityToken, expiresAt: sts.peek()?.expiresAt ?? "" }).catch(() => {
    });
  }
  async ensureClient(meta2) {
    const rt = this.runtime(meta2.id);
    if (rt.loaded?.source === "codearts") {
      const exp = rt.loaded.expiresAtMs ?? (typeof rt.loaded.key.expiresAt === "number" ? rt.loaded.key.expiresAt : null);
      if (isExpiredMs(exp)) {
        rt.loadError = "\u7801\u9053\u767B\u5F55\u6001\u7684\u4E34\u65F6\u51ED\u8BC1\u5DF2\u7ECF\u8FC7\u671F\uFF0C\u8BF7\u6253\u5F00\u7801\u9053\u5BA2\u6237\u7AEF\u5237\u65B0";
        rt.status = { state: "expired", at: Date.now(), message: rt.loadError, stsExpiresAt: exp };
        throw new Error(rt.loadError);
      }
      if (rt.client) return rt.client;
    }
    if (rt.client && rt.loaded?.key.securityToken && isExpiredMs(rt.loaded.expiresAtMs)) {
      rt.client = null;
      rt.loaded = null;
      rt.lastCreds = null;
    }
    if (rt.client && rt.loaded && !rt.loaded.key.securityToken && rt.sts) {
      if (Date.now() < rt.stsRetryAt) return rt.client;
      try {
        const current = await rt.sts.get();
        rt.stsFailures = 0;
        rt.stsRetryAt = 0;
        if (rt.lastCreds !== current) {
          rt.client = new MadaoClient({
            credentials: current,
            gateway: this.gateway,
            sessionId: accountSessionId(meta2.id)
          });
          rt.lastCreds = current;
          rt.status = { state: "ok", at: Date.now(), message: "STS \u5DF2\u5237\u65B0", stsExpiresAt: rt.sts.expiresAtMs() ?? null };
          if (meta2.source === "aksk") {
            void readAccountSecret(meta2.id, this.env).then((latest) => latest ? writeAccountSecret(meta2.id, { ...latest, sts: { ak: current.ak, sk: current.sk, securityToken: current.securityToken, expiresAt: rt.sts.peek()?.expiresAt ?? "" } }, this.env) : void 0).catch(() => {
            });
          }
        }
        if (rt.client) return rt.client;
      } catch (e) {
        rt.stsFailures += 1;
        rt.stsRetryAt = Date.now() + Math.min(6e4, 2e3 * 2 ** (Math.min(rt.stsFailures, 5) - 1));
        rt.loadError = String(e?.message ?? e);
        rt.status = { state: "error", at: Date.now(), message: rt.loadError, stsExpiresAt: this.stsExpiry(meta2.id) };
        throw new Error(rt.loadError);
      }
    }
    if (rt.client && rt.loaded) return rt.client;
    if (rt.loading) {
      await rt.loading;
      if (rt.client) return rt.client;
      throw new Error(rt.loadError ?? "\u51ED\u8BC1\u672A\u52A0\u8F7D");
    }
    rt.loading = (async () => {
      try {
        try {
          await this.loadRuntime(meta2, rt);
        } catch (e) {
          if (meta2.source === "aksk" && rt.loaded?.key.securityToken) {
            rt.loaded = null;
            rt.client = null;
            await this.loadRuntime(meta2, rt);
          } else throw e;
        }
      } catch (e) {
        rt.loadError = String(e?.message ?? e);
        rt.status = { state: "error", at: Date.now(), message: rt.loadError };
        meta2.lastStatus = rt.status;
        throw e;
      } finally {
        rt.loading = null;
      }
    })();
    await rt.loading;
    if (!rt.client) throw new Error(rt.loadError ?? "\u51ED\u8BC1\u672A\u52A0\u8F7D");
    return rt.client;
  }
  async borrowClient(id) {
    const meta2 = this.state.accounts[id];
    if (!meta2 || !meta2.enabled) return null;
    try {
      return await this.ensureClient(meta2);
    } catch {
      return null;
    }
  }
  async loadCacheOrFallback(id, meta2) {
    const cached = await readModelsCache(this.cachePath(id));
    if (cached.length > 0) return cached;
    return meta2.source === "aksk" || meta2.source === "env" ? FALLBACK_MODELS : [];
  }
  async refreshCatalog(id) {
    const meta2 = this.state.accounts[id];
    if (!meta2) return [];
    if (!meta2.enabled) return [];
    try {
      const client = await this.ensureClient(meta2);
      const found = await discoverModels(client);
      let models;
      if (found.source === "gateway" && found.models.length > 0) {
        models = found.models;
        await writeModelsCache(models, this.cachePath(id));
      } else {
        models = await this.loadCacheOrFallback(id, meta2);
      }
      this.catalogs.set(id, models);
      if (rtOk(this.runtime(id))) {
        this.setStatus(meta2, {
          state: this.runtime(id).loaded?.source === "codearts" ? "temporary" : "ok",
          at: Date.now(),
          stsExpiresAt: this.stsExpiry(id)
        });
      }
      return models;
    } catch (e) {
      const message = String(e?.message ?? e);
      meta2.lastStatus = { state: "error", at: Date.now(), message };
      this.runtime(id).status = meta2.lastStatus;
      const models = await readModelsCache(this.cachePath(id));
      this.catalogs.set(id, models);
      return models;
    }
  }
  async refreshAllCatalogs() {
    const ids = Object.values(this.state.accounts).filter((a) => a.enabled).map((a) => a.id);
    await Promise.all(ids.map((id) => this.refreshCatalog(id)));
  }
  /** autoSyncModels=false 时使用内置兜底目录（不访问网关）。 */
  useFallbackCatalogs() {
    for (const meta2 of Object.values(this.state.accounts)) {
      if (!meta2.enabled) continue;
      this.catalogs.set(meta2.id, meta2.source === "codearts" ? [] : FALLBACK_MODELS);
    }
  }
  catalog(id) {
    return this.catalogs.get(id) ?? [];
  }
  /** 所有启用账号、用户未禁用的模型，带账号信息。 */
  allAccountModels() {
    const out = [];
    for (const meta2 of Object.values(this.state.accounts)) {
      if (!meta2.enabled) continue;
      const disabled = new Set(meta2.modelPrefs.disabled);
      for (const m of this.catalog(meta2.id)) {
        const fullId = `madao-plugin.${meta2.id}.${m.id}`;
        out.push({
          ...m,
          fullId,
          upstreamId: m.id,
          accountId: meta2.id,
          remark: meta2.remark,
          displayName: `${m.name}-${meta2.remark}`,
          baseName: m.name,
          disabled: disabled.has(m.id)
        });
      }
    }
    return out;
  }
  enabledModels() {
    return this.allAccountModels().filter((m) => !m.disabled);
  }
  resolveModel(fullId) {
    return this.allAccountModels().find((m) => m.fullId === fullId || m.displayName === fullId || m.upstreamId === fullId && this.enabledModels().filter((x) => x.upstreamId === fullId).length === 1) ?? null;
  }
  /** 系统提示/诊断用：账号状态快照（不触发网络）。 */
  async checkin(id) {
    const client = await this.borrowClient(id);
    if (!client) return null;
    const r = await claimCheckin(client);
    this.runtime(id).checkin = r;
    this.runtime(id).checkinAt = Date.now();
    this.runtime(id).checkinError = void 0;
    return r;
  }
  async queryCheckin(id) {
    const client = await this.borrowClient(id);
    if (!client) throw new Error("\u51ED\u8BC1\u672A\u52A0\u8F7D");
    const r = await queryCheckin(client);
    this.runtime(id).checkin = r;
    this.runtime(id).checkinAt = Date.now();
    this.runtime(id).checkinError = void 0;
    return r;
  }
  async claimAllCheckins(id) {
    const client = await this.borrowClient(id);
    if (!client) throw new Error("\u51ED\u8BC1\u672A\u52A0\u8F7D");
    const r = await claimAllCheckins(client);
    this.runtime(id).checkinAt = Date.now();
    this.runtime(id).checkinError = void 0;
    return r;
  }
  /** 供旧诊断函数复用的单账号运行时快照（不触发网络）。 */
  async legacyContext(id) {
    const meta2 = this.state.accounts[id];
    if (!meta2) return null;
    try {
      await this.ensureClient(meta2);
    } catch {
    }
    const rt = this.runtime(id);
    return {
      client: rt.client,
      sts: rt.sts,
      loaded: rt.loaded,
      loadError: rt.loadError,
      models: this.catalog(id),
      creditFailures: 0,
      creditRetryAt: 0,
      stsFailures: rt.stsFailures,
      stsRetryAt: rt.stsRetryAt,
      credFailures: 0,
      credRetryAt: 0,
      syncedAccount: id,
      rolesCache: void 0
    };
  }
  async readCreditFor(meta2, force) {
    const rt = this.runtime(meta2.id);
    if (!meta2.enabled) return;
    try {
      const client = await this.ensureClient(meta2);
      const result = await queryCreditWithBackoff(client, rt, force);
      if (typeof result?.remain === "number") {
        rt.credit = result;
        rt.creditError = typeof result.creditError === "string" ? result.creditError : void 0;
        const notice = evaluateExpiry(result);
        rt.creditExpiry = notice.level === "none" ? void 0 : notice;
      } else {
        rt.creditError = result?.creditError ?? "\u989D\u5EA6\u63A5\u53E3\u672A\u8FD4\u56DE";
      }
    } catch (e) {
      rt.creditError = String(e?.message ?? e);
    }
  }
  async readRolesFor(meta2, force) {
    const rt = this.runtime(meta2.id);
    if (!meta2.enabled) return;
    if (!force && rt.rolesAt && Date.now() - rt.rolesAt < 10 * 6e4) return;
    try {
      const client = await this.ensureClient(meta2);
      const r = await client.getJson("/snap-manager/v1/member/roles");
      rt.roles = Array.isArray(r?.enterprise_roles) ? r.enterprise_roles.filter((x) => typeof x === "string") : [];
      rt.rolesAt = Date.now();
      rt.rolesError = void 0;
    } catch (e) {
      rt.rolesError = String(e?.message ?? e);
    }
  }
  async readCheckinFor(meta2) {
    const rt = this.runtime(meta2.id);
    if (!meta2.enabled) return;
    try {
      const client = await this.ensureClient(meta2);
      rt.checkin = await queryCheckin(client);
      rt.checkinAt = Date.now();
      rt.checkinError = void 0;
    } catch (e) {
      rt.checkin = void 0;
      rt.checkinError = String(e?.message ?? e);
    }
  }
  /**
   * 多账号展示快照。
   *
   * 与 0.11.2 的单账号接口不同，这里一次返回所有账号，每个账号各自查询、
   * 各自失败、各自缓存。状态轮询不会调用本方法；面板加载/展开/显式刷新才用。
   */
  async overview(options = {}) {
    const parts = { credit: true, roles: true, checkin: false, ...options.parts };
    const force = options.refresh === true;
    return Promise.all(Object.values(this.state.accounts).map(async (meta2) => {
      const rt = this.runtime(meta2.id);
      const base = this.viewOf(meta2);
      const jobs = [];
      if (parts.credit) jobs.push(this.readCreditFor(meta2, force));
      if (parts.roles) jobs.push(this.readRolesFor(meta2, force));
      if (parts.checkin) jobs.push(this.readCheckinFor(meta2));
      await Promise.all(jobs);
      const temporary = meta2.source === "codearts";
      const loadedExpiry = temporary ? rt.loaded?.expiresAtMs ?? (typeof rt.loaded?.key.expiresAt === "number" ? rt.loaded.key.expiresAt : null) : null;
      return {
        id: base.id,
        remark: base.remark,
        enabled: base.enabled,
        source: base.source,
        status: base.status,
        stsExpiresAt: base.stsExpiresAt,
        temporary,
        expiresAtMs: loadedExpiry ?? (temporary ? base.stsExpiresAt ?? null : null),
        ...rt.credit ? { credit: rt.credit } : {},
        ...rt.creditExpiry ? { creditExpiry: rt.creditExpiry } : {},
        ...rt.creditError ? { creditError: rt.creditError } : {},
        ...rt.roles ? { roles: rt.roles } : {},
        ...rt.rolesError ? { rolesError: rt.rolesError } : {},
        ...rt.checkin ? { checkin: rt.checkin } : {},
        ...rt.checkinError ? { checkinError: rt.checkinError } : {}
      };
    }));
  }
  async dispose() {
    this.runtimes.clear();
    this.catalogs.clear();
  }
  async statusList() {
    return this.listAccounts().map((a) => {
      const rt = this.runtimes.get(a.id);
      return {
        id: a.id,
        remark: a.remark,
        enabled: a.enabled,
        source: a.source,
        status: a.status,
        stsExpiresAt: a.stsExpiresAt,
        lastCheckin: a.checkin,
        // 只返回缓存，绝不在 30 秒状态轮询里访问上游。
        ...rt?.credit ? { credit: rt.credit } : {},
        ...rt?.creditExpiry ? { creditExpiry: rt.creditExpiry } : {},
        ...rt?.roles ? { roles: rt.roles } : {},
        ...rt?.checkin ? { checkin: rt.checkin } : {}
      };
    });
  }
};
function rtOk(rt) {
  return rt.client !== null && rt.loadError === null;
}

// src/accounts-checkin.ts
import { randomInt } from "node:crypto";
var RETRY_MS = 15 * 6e4;
function pad(n) {
  return String(n).padStart(2, "0");
}
function localDateKey(d) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
function parseLocalDate(key, baseTime) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key);
  const t = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(baseTime);
  if (!m || !t) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(t[1]), Number(t[2]), 0, 0);
  return Number.isNaN(d.getTime()) ? null : d;
}
function windowFor(cycleDate, baseTime, jitterMinutes) {
  const center = parseLocalDate(cycleDate, baseTime);
  if (!center) return null;
  const jitter = Math.max(0, Math.min(720, Math.trunc(jitterMinutes))) * 6e4;
  return { start: center.getTime() - jitter, end: center.getTime() + jitter };
}
function dateKeyOffset(now, offsetDays) {
  const d = new Date(now);
  d.setDate(d.getDate() + offsetDays);
  return localDateKey(d);
}
function isTerminal(result) {
  return result === "claimed" || result === "already" || result === "skip";
}
var CheckinScheduler = class {
  timer = null;
  disposed = false;
  running = /* @__PURE__ */ new Set();
  service;
  now;
  choose;
  constructor(service, now = Date.now, choose = (start, end) => {
    const span = Math.max(0, end - start);
    return start + (span > 0 ? randomInt(0, span + 1) : 0);
  }) {
    this.service = service;
    this.now = now;
    this.choose = choose;
  }
  start(intervalMs = 3e4) {
    if (this.timer) return;
    this.timer = setInterval(() => {
      void this.tick().catch(() => {
      });
    }, intervalMs);
    if (typeof this.timer.unref === "function") this.timer.unref();
  }
  dispose() {
    this.disposed = true;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }
  async tick() {
    if (this.disposed) return;
    for (const meta2 of Object.values(this.service.getState().accounts)) {
      if (!meta2.enabled || !meta2.checkin.enabled || this.running.has(meta2.id)) continue;
      this.running.add(meta2.id);
      try {
        await this.tickAccount(meta2);
      } catch (e) {
        chatLog(`[${meta2.remark}/${meta2.id}] auto-checkin scheduler error: ${String(e?.message ?? e).slice(0, 160)}`);
      } finally {
        this.running.delete(meta2.id);
      }
    }
  }
  /** 为账号选择一个当前/下一个周期。 */
  plan(meta2, now) {
    const c = meta2.checkin;
    const candidates = [];
    for (const offset of [-1, 0, 1, 2]) {
      const key = dateKeyOffset(now, offset);
      const w = windowFor(key, c.baseTime, c.jitterMinutes);
      if (w) candidates.push({ cycleDate: key, ...w });
    }
    const active = candidates.filter((x) => x.start <= now && now <= x.end && !(c.lastCycleDate === x.cycleDate && isTerminal(c.lastResult))).sort((a, b) => a.end - b.end);
    const next = candidates.filter((x) => x.start > now && !(c.lastCycleDate === x.cycleDate && isTerminal(c.lastResult))).sort((a, b) => a.start - b.start);
    const chosen = active[0] ?? next[0];
    if (!chosen) return null;
    const from = Math.max(now, chosen.start);
    const runAt = from >= chosen.end ? chosen.end : this.choose(from, chosen.end);
    return { ...chosen, runAt };
  }
  async tickAccount(meta2) {
    const now = this.now();
    const c = meta2.checkin;
    let cycleDate = c.cycleDate ?? null;
    let runAt = c.nextRunAt ?? null;
    let window = cycleDate ? windowFor(cycleDate, c.baseTime, c.jitterMinutes) : null;
    if (!cycleDate || !runAt || !window) {
      const p = this.plan(meta2, now);
      if (!p) return;
      cycleDate = p.cycleDate;
      runAt = p.runAt;
      window = { start: p.start, end: p.end };
      await this.service.updateCheckin(meta2.id, { cycleDate, nextRunAt: runAt });
    }
    if (now > window.end) {
      if (c.lastCycleDate !== cycleDate) {
        await this.service.updateCheckin(meta2.id, {
          cycleDate: null,
          nextRunAt: null,
          lastResultAt: now,
          lastResult: "skip",
          lastMessage: `\u5DF2\u9519\u8FC7 ${cycleDate} \u7684\u7B7E\u5230\u7A97\u53E3`
        });
        chatLog(`[${meta2.remark}/${meta2.id}] auto-checkin missed cycle=${cycleDate}`);
      } else {
        await this.service.updateCheckin(meta2.id, { cycleDate: null, nextRunAt: null });
      }
      return;
    }
    if (now < runAt) return;
    if (c.lastCycleDate === cycleDate && isTerminal(c.lastResult)) {
      await this.service.updateCheckin(meta2.id, { cycleDate: null, nextRunAt: null });
      return;
    }
    const state = await this.service.checkin(meta2.id);
    const at = this.now();
    if (!state) {
      const retry = at + RETRY_MS <= window.end ? at + RETRY_MS : null;
      await this.service.updateCheckin(meta2.id, {
        cycleDate,
        nextRunAt: retry,
        lastRunAt: at,
        lastResultAt: at,
        lastResult: "error",
        lastMessage: "\u6865\u63A5\u672A\u5C31\u7EEA\u6216\u51ED\u8BC1\u672A\u52A0\u8F7D\uFF0C\u7A0D\u540E\u91CD\u8BD5"
      });
      chatLog(`[${meta2.remark}/${meta2.id}] auto-checkin no client cycle=${cycleDate}`);
      return;
    }
    if (state.available === false) {
      await this.service.updateCheckin(meta2.id, {
        cycleDate: null,
        nextRunAt: null,
        lastRunAt: at,
        lastResultAt: at,
        lastResult: "skip",
        lastMessage: "\u798F\u5229\u5217\u8868\u91CC\u6CA1\u6709\u6BCF\u65E5\u7B7E\u5230\u6D3B\u52A8",
        lastCycleDate: cycleDate
      });
      chatLog(`[${meta2.remark}/${meta2.id}] auto-checkin skip cycle=${cycleDate}`);
      return;
    }
    if (state.claimed === true) {
      await this.service.updateCheckin(meta2.id, {
        cycleDate: null,
        nextRunAt: null,
        lastRunAt: at,
        lastResultAt: at,
        lastResult: "claimed",
        lastAmount: typeof state.amount === "number" ? state.amount : null,
        lastMessage: `\u5DF2\u81EA\u52A8\u7B7E\u5230\uFF0C+${state.amount ?? 100} \u79EF\u5206`,
        lastCycleDate: cycleDate
      });
      chatLog(`[${meta2.remark}/${meta2.id}] auto-checkin OK amount=${state.amount ?? "-"} cycle=${cycleDate}`);
      return;
    }
    await this.service.updateCheckin(meta2.id, {
      cycleDate: null,
      nextRunAt: null,
      lastRunAt: at,
      lastResultAt: at,
      lastResult: "already",
      lastMessage: state.reason ?? "\u4ECA\u65E5\u65E0\u9700\u7B7E\u5230",
      lastCycleDate: cycleDate
    });
    chatLog(`[${meta2.remark}/${meta2.id}] auto-checkin already cycle=${cycleDate}`);
  }
};

// src/index.ts
init_models();

// src/provider-profile.ts
var PROVIDER_ROUTE = "madao-plugin";
function bridgeBaseUrl(host, port) {
  let h = host || "127.0.0.1";
  if (h === "0.0.0.0") h = "127.0.0.1";
  else if (h === "::" || h === "[::]") h = "::1";
  if (h.includes(":") && !h.startsWith("[")) h = `[${h}]`;
  return `http://${h}:${port}/v1`;
}
function buildMadaoProviderRowProfile(models, bridge, options = {}) {
  if (!Array.isArray(models) || models.length === 0) throw new TypeError("madao: at least one model is required");
  return {
    displayName: "\u7801\u9053 CodeArts",
    api: "openai-completions",
    baseURL: bridgeBaseUrl(bridge.host, bridge.port),
    headers: { Authorization: `Bearer ${bridge.apiKey}` },
    // 0.3+：让 pi-ai 把 DSH SessionId 作为 prompt_cache_key 发到桥接，
    // 桥接据此为每个 DSH 会话生成独立 user-session-id。0.2.2 没有这个开关。
    ...options.sessionAffinity === false ? {} : { compat: { promptCacheKeyMode: "enabled" } },
    models: models.map((model) => ({
      id: model.fullId,
      name: model.displayName,
      contextWindow: Number.isFinite(model.context) && model.context > 0 ? Math.max(model.context, Math.round(model.context)) : model.context,
      maxTokens: model.maxOutput,
      input: model.supportsImages ? ["text", "image"] : ["text"],
      reasoningEfforts: model.strengths.length > 0 ? Object.fromEntries([["off", null], ...Array.from(/* @__PURE__ */ new Set(["low", ...model.strengths]), (level) => [level, level])]) : false
    }))
  };
}

// src/provider-runtime.ts
import { isDeepStrictEqual } from "node:util";
function asRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? value : {};
}
function providerMap(value) {
  const map = asRecord(value);
  if (Object.hasOwn(map, "__jsExpr")) throw new Error("providers \u8868\u8FBE\u5F0F\u65E0\u6CD5\u81EA\u52A8\u68C0\u67E5");
  return map;
}
function runtimeService(ctx) {
  const candidate = ctx.get?.("piAiProviders") ?? ctx.piAiProviders;
  return candidate !== void 0 && typeof candidate.register === "function" ? candidate : void 0;
}
function inspectConfiguredProviderRoute(ctx, route = PROVIDER_ROUTE) {
  const editor = ctx.get?.("configEditor") ?? ctx.configEditor;
  if (!editor || typeof editor.configuration !== "function") return { conflict: false };
  let rows;
  try {
    rows = editor.configuration();
  } catch (error) {
    return {
      conflict: true,
      message: `\u65E0\u6CD5\u68C0\u67E5\u73B0\u6709\u914D\u7F6E\uFF1A${String(error?.message ?? error)}`
    };
  }
  const PROFILE_KEYS = ["baseURL", "api", "models", "modelOverrides", "displayName", "headers", "apiKeyEnv", "compat"];
  for (const row of rows) {
    const entry = row.entry.options;
    const id = entry.id;
    const config = asRecord(entry.config);
    if (id === "llm-pi-ai") {
      try {
        const inherited = asRecord(row.inherited);
        const providers = { ...providerMap(inherited.providers), ...providerMap(config.providers) };
        if (Object.hasOwn(providers, route)) {
          if (isJsExpr(providers[route])) {
            return {
              conflict: true,
              message: `llm-pi-ai \u7684 providers \u6620\u5C04\u7531 JS \u8868\u8FBE\u5F0F\u63D0\u4F9B\uFF0C\u65E0\u6CD5\u5224\u65AD ${route} \u662F\u5426\u5DF2\u88AB\u58F0\u660E`
            };
          }
          return {
            conflict: true,
            message: `\u8DEF\u7531 ${route} \u5DF2\u5728 llm-pi-ai \u914D\u7F6E\u4E2D\u58F0\u660E`
          };
        }
      } catch (error) {
        return {
          conflict: true,
          message: `\u65E0\u6CD5\u68C0\u67E5 llm-pi-ai \u7684 provider \u914D\u7F6E\uFF1A${String(error?.message ?? error)}`
        };
      }
      continue;
    }
    if (config.provider !== route) continue;
    if (!Object.keys(config).some((key) => PROFILE_KEYS.includes(key))) continue;
    return {
      conflict: true,
      message: `\u8DEF\u7531 ${route} \u5DF2\u88AB\u914D\u7F6E\u6761\u76EE ${String(id ?? entry.name ?? "?")} \u58F0\u660E`
    };
  }
  return { conflict: false };
}
var MadaoRuntimeProvider = class {
  registration;
  profile;
  service;
  ctx;
  route;
  /** 最近一次同步参数：自愈重试复用，避免目录恢复后还要等下一次外部触发。 */
  lastArgs;
  retryTimer = null;
  retryCount = 0;
  constructor(ctx, route = PROVIDER_ROUTE) {
    this.ctx = ctx;
    this.route = route;
  }
  sync(models, bridge, isActive = () => true) {
    if (!isActive()) return { updated: false, conflict: false, mechanism: "none" };
    this.lastArgs = { models, bridge };
    const service = runtimeService(this.ctx);
    if (service === void 0) {
      this.scheduleRetry();
      if (this.registration !== void 0) {
        this.release();
        this.service = void 0;
        return {
          updated: true,
          conflict: false,
          mechanism: "none",
          message: "DSH piAiProviders \u670D\u52A1\u5DF2\u4E0D\u53EF\u7528\uFF0C\u5DF2\u91CA\u653E\u7801\u9053\u8DEF\u7531"
        };
      }
      return {
        updated: false,
        conflict: false,
        mechanism: "none",
        message: "DSH piAiProviders \u670D\u52A1\u4E0D\u53EF\u7528"
      };
    }
    if (this.service !== service) {
      this.release();
      this.service = service;
    }
    if (models.length === 0) {
      if (this.registration === void 0) {
        this.scheduleRetry();
        return { updated: false, conflict: false, mechanism: "none", message: "\u5F53\u524D\u6CA1\u6709\u53EF\u7528\u6A21\u578B" };
      }
      this.scheduleRetry();
      return { updated: false, conflict: false, mechanism: "runtime", message: "\u6A21\u578B\u76EE\u5F55\u6682\u4E3A\u7A7A\uFF0C\u4FDD\u7559\u73B0\u6709\u6CE8\u518C" };
    }
    if (this.registration === void 0) {
      const conflict = inspectConfiguredProviderRoute(this.ctx, this.route);
      if (conflict.conflict) {
        this.scheduleRetry();
        return {
          updated: false,
          conflict: true,
          mechanism: "none",
          message: conflict.message
        };
      }
    }
    const desired = buildMadaoProviderRowProfile(models, bridge);
    if (this.registration !== void 0) {
      if (isDeepStrictEqual(this.profile, desired)) {
        return { updated: false, conflict: false, mechanism: "runtime" };
      }
      this.registration.replace(desired);
      this.profile = desired;
      return { updated: true, conflict: false, mechanism: "runtime" };
    }
    this.registration = service.register(this.route, desired);
    this.profile = desired;
    this.retryCount = 0;
    return { updated: true, conflict: false, mechanism: "runtime" };
  }
  /** 释放运行时路由；重复调用安全，服务已销毁时忽略旧句柄抛错。 */
  dispose() {
    if (this.retryTimer !== null) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
    this.release();
    this.service = void 0;
  }
  /**
   * 注册失败（服务缺失/目录为空/配置冲突）时按退避重试，路由自愈不再依赖
   * 用户再次点击面板。30s 起步、封顶 5min；成功一次即清零。
   */
  scheduleRetry() {
    if (this.retryTimer !== null || this.lastArgs === void 0) return;
    const delay = Math.min(3e5, 3e4 * 2 ** Math.min(this.retryCount, 4));
    this.retryCount += 1;
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      const args = this.lastArgs;
      if (args === void 0 || args.models.length === 0) return;
      try {
        this.sync(args.models, args.bridge);
      } catch {
      }
    }, delay);
    if (typeof this.retryTimer.unref === "function") this.retryTimer.unref();
  }
  release() {
    const registration = this.registration;
    this.registration = void 0;
    this.profile = void 0;
    if (registration === void 0) return;
    try {
      registration();
    } catch {
    }
  }
};

// src/remote-bridge.ts
var MAX_REQUEST_BYTES = 64 * 1024;
var MAX_RESPONSE_BYTES = 1024 * 1024;
var ROUTE = "/api/madao-bridge";
var ALLOWED = /* @__PURE__ */ new Set([
  "GET /healthz",
  "GET /diag/account",
  "GET /diag/credit",
  "GET /diag/checkin",
  "GET /diag/test",
  "GET /v1/models",
  "GET /settings",
  "GET /accounts",
  "GET /accounts/status",
  "GET /accounts/overview",
  "GET /accounts/models",
  "GET /logs",
  "POST /accounts",
  "POST /accounts/update",
  "POST /accounts/delete",
  "POST /accounts/test",
  "POST /accounts/checkin",
  "POST /models/toggle",
  "POST /models/refresh",
  "POST /diag/checkin",
  "POST /diag/checkin/all",
  "POST /diag/credentials",
  "POST /diag/test",
  "POST /settings"
]);
function jsonError(message, status) {
  return Response.json({ error: { message } }, { status, headers: { "cache-control": "no-store" } });
}
function isRecord3(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function isJson(headers) {
  return headers.get("content-type")?.split(";", 1)[0]?.trim().toLowerCase() === "application/json";
}
var BodyTooLarge2 = class extends Error {
};
async function readJsonText(message, maxBytes) {
  if (Number(message.headers.get("content-length")) > maxBytes) throw new BodyTooLarge2();
  if (message.body === null) return "";
  const reader = message.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let bytes = 0;
  let text = "";
  try {
    for (; ; ) {
      const { done, value } = await reader.read();
      if (done) return text + decoder.decode();
      bytes += value.byteLength;
      if (bytes > maxBytes) throw new BodyTooLarge2();
      text += decoder.decode(value, { stream: true });
    }
  } finally {
    reader.releaseLock();
  }
}
function createRemoteBridgeHandler({ port = 8765, fetchImpl = globalThis.fetch, isReady = () => true, getTarget } = {}) {
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new RangeError("invalid local bridge port");
  const fallback = { host: "127.0.0.1", port, apiKey: "bridge-local" };
  const target = () => getTarget?.() ?? fallback;
  return async (request) => {
    if (request.method !== "POST") return jsonError("method not allowed", 405);
    if (!isReady()) return jsonError("local bridge is not ready", 503);
    if (!isJson(request.headers)) return jsonError("content type must be application/json", 415);
    let payload;
    try {
      payload = JSON.parse(await readJsonText(request, MAX_REQUEST_BYTES));
    } catch (error) {
      return error instanceof BodyTooLarge2 ? jsonError("request body too large", 413) : jsonError("request body is not valid JSON", 400);
    }
    if (!isRecord3(payload)) return jsonError("request body must be a JSON object", 400);
    const { method, path, body } = payload;
    let allowedPath;
    if (typeof path === "string" && path.startsWith("/") && !path.includes("\\") && !path.includes("#") && !path.split(/[?#]/, 1)[0].split("/").includes("..")) {
      try {
        const parsed = new URL(path, "http://bridge.invalid");
        if (parsed.origin === "http://bridge.invalid") allowedPath = parsed.pathname;
      } catch {
      }
    }
    if (method !== "GET" && method !== "POST" || allowedPath === void 0 || !ALLOWED.has(`${method} ${allowedPath}`)) {
      return jsonError("bridge operation is not allowed", 404);
    }
    if (method === "GET" && body !== void 0 || body !== void 0 && !isRecord3(body)) {
      return jsonError("bridge body must be a JSON object for POST and omitted for GET", 400);
    }
    if (!isReady()) return jsonError("local bridge is not ready", 503);
    let upstream;
    try {
      request.signal.throwIfAborted();
      const t = target();
      let host = t.host || "127.0.0.1";
      if (host === "0.0.0.0") host = "127.0.0.1";
      else if (host === "::" || host === "[::]") host = "::1";
      if (host.includes(":") && !host.startsWith("[")) host = `[${host}]`;
      upstream = await fetchImpl(`http://${host}:${t.port}${path}`, {
        method,
        headers: {
          accept: "application/json",
          // 桥接现在要求桥接令牌（本机其它进程不能白读额度/改凭证）。
          // 转发器是唯一被授权的同源通道，所以由它统一带上 —— 前端不需要知道令牌。
          authorization: `Bearer ${t.apiKey}`,
          ...method === "POST" ? { "content-type": "application/json" } : {}
        },
        ...method === "POST" ? { body: JSON.stringify(body ?? {}) } : {},
        // Refuse redirects rather than forwarding outside the fixed origin (including 307/308 with a body).
        redirect: "error",
        signal: request.signal
      });
      if (upstream.status >= 300 && upstream.status < 400) return jsonError("local bridge redirect refused", 502);
      if (!isJson(upstream.headers)) return jsonError("local bridge did not return JSON", 502);
      const text = await readJsonText(upstream, MAX_RESPONSE_BYTES);
      JSON.parse(text);
      return new Response(text, {
        status: upstream.status,
        headers: {
          "cache-control": "no-store",
          "content-type": "application/json; charset=utf-8",
          "x-content-type-options": "nosniff"
        }
      });
    } catch (error) {
      if (request.signal.aborted) return jsonError("local bridge request aborted", 502);
      return error instanceof BodyTooLarge2 ? jsonError("local bridge response too large", 502) : jsonError("local bridge unavailable or returned invalid JSON", 502);
    } finally {
      if (upstream?.body && !upstream.body.locked) void upstream.body.cancel().catch(() => {
      });
    }
  };
}
function registerRemoteBridge(ctx, port = 8765, isReady, getTarget) {
  return ctx.connection.fetch.register({
    path: ROUTE,
    methods: ["POST"],
    // Enforce this route's small byte cap before the carrier buffers the request.
    requestBody: "streaming",
    fetch: createRemoteBridgeHandler({ port, isReady, getTarget })
  });
}

// src/index.ts
import { appendFileSync as appendFileSync2, mkdirSync as mkdirSync2 } from "node:fs";
import { join as join10 } from "node:path";
import { homedir as homedir7 } from "node:os";
var name = "dsh-connect-madao";
var inject = ["connection"];
var PROVIDER = PROVIDER_ROUTE;
function diag(line) {
  const dir = join10(homedir7(), ".dsh-connect-madao");
  try {
    mkdirSync2(dir, { recursive: true });
    appendFileSync2(join10(dir, "host.log"), `${(/* @__PURE__ */ new Date()).toISOString()} ${line}
`, "utf8");
  } catch {
  }
  try {
    console.log(`[dsh-connect-madao] ${line}`);
  } catch {
  }
}
function errCode(e) {
  return e?.code;
}
function isAddrInUse(e) {
  const code = errCode(e);
  return code === "EADDRINUSE" || code === "EACCES" || code === "EADDRNOTAVAIL";
}
function apply(ctx, config = {}) {
  diag(`apply() called; enabled=${config.enabled} port=${config.port ?? 8765}`);
  if (config.enabled === false) {
    diag("disabled, returning");
    return;
  }
  if (config.ak && config.sk) {
    process.env.MADAO_AK = config.ak;
    process.env.MADAO_SK = config.sk;
  }
  const accounts = new AccountService({ gateway: config.gateway, legacyPort: config.port });
  let server;
  let disposed = false;
  let actual = { host: "127.0.0.1", port: config.port ?? 8765, apiKey: "bridge-local" };
  let scheduler;
  let graceTimer;
  const runtimeProvider = new MadaoRuntimeProvider(ctx, PROVIDER_ROUTE);
  registerRemoteBridge(
    ctx,
    actual.port,
    () => !disposed && server?.server.listening === true,
    () => ({ ...actual })
  );
  ctx.effect(
    () => async () => {
      disposed = true;
      runtimeProvider.dispose();
      if (syncTimer !== null) clearTimeout(syncTimer);
      if (graceTimer) clearTimeout(graceTimer);
      try {
        scheduler?.dispose();
      } catch {
      }
      scheduler = void 0;
      const running = server;
      server = void 0;
      await running?.close().catch(() => {
      });
      await accounts.dispose().catch(() => {
      });
      diag("disposed");
    },
    "dsh-connect-madao: local OpenAI bridge"
  );
  async function runProviderSync() {
    if (disposed) return;
    const models = accounts.enabledModels();
    try {
      const result = runtimeProvider.sync(models, { ...actual }, () => !disposed);
      if (disposed) return;
      if (result.conflict) {
        diag(`provider runtime unchanged: ${result.message ?? "\u8DEF\u7531\u51B2\u7A81"}`);
      } else if (result.updated) {
        diag(`provider runtime updated (${models.length} models${result.message ? `; ${result.message}` : ""})`);
      } else if (models.length > 0 && result.mechanism === "none" && result.message) {
        diag(`provider runtime unavailable: ${result.message}`);
      }
    } catch (err) {
      diag(`provider runtime sync failed: ${String(err?.message ?? err)}`);
    }
  }
  let syncTimer = null;
  let syncWaiters = [];
  const providerSync = () => {
    if (syncTimer !== null) {
      return new Promise((resolve) => syncWaiters.push(resolve));
    }
    syncTimer = setTimeout(() => {
      syncTimer = null;
      const waiters = syncWaiters;
      syncWaiters = [];
      void runProviderSync().finally(() => {
        for (const resolve of waiters) resolve();
      });
    }, 500);
    return new Promise((resolve) => syncWaiters.push(resolve));
  };
  if (typeof ctx.inject === "function") {
    ctx.inject(["piAiProviders"], () => {
      void providerSync();
    });
  } else {
    diag("ctx.inject unavailable; runtime provider waits for startup sync");
  }
  const onAccountsChanged = async (accountId) => {
    if (disposed) return;
    if (config.autoSyncModels === false) accounts.useFallbackCatalogs();
    else if (accountId !== void 0) await accounts.refreshCatalog(accountId);
    else await accounts.refreshAllCatalogs();
    await providerSync();
  };
  async function startBridgeWithFallback(host, requestedPort, token, previousToken) {
    const attempts = [{ host, port: requestedPort }];
    if (requestedPort > 0) {
      for (let p = requestedPort + 1; p <= Math.min(65535, requestedPort + 10); p++) attempts.push({ host, port: p });
    }
    attempts.push({ host: "127.0.0.1", port: 0 });
    let lastError;
    for (let i = 0; i < attempts.length; i++) {
      const a = attempts[i];
      try {
        const started = await startServer({
          host: a.host,
          port: a.port,
          gateway: config.gateway,
          accounts,
          bridgeTokens: previousToken && previousToken !== token ? [token, previousToken] : [token],
          onAccountsChanged,
          onBridgeChange: handleBridgeChange
        });
        return {
          server: started,
          host: a.host,
          port: started.port,
          fallbackUsed: i > 0,
          ...i > 0 ? { message: `\u914D\u7F6E\u7AEF\u53E3 ${requestedPort} \u4E0D\u53EF\u7528\uFF0C\u5F53\u524D\u5B9E\u9645\u7AEF\u53E3 ${started.port}\uFF1B\u8BF7\u4FEE\u6539\u7AEF\u53E3` } : {}
        };
      } catch (e) {
        lastError = e;
        if (!isAddrInUse(e)) throw e;
      }
    }
    throw lastError instanceof Error ? lastError : new Error("\u65E0\u6CD5\u542F\u52A8\u672C\u5730\u6865\u63A5");
  }
  async function handleBridgeChange(next) {
    if (disposed) return { ok: false, message: "\u63D2\u4EF6\u5DF2\u5378\u8F7D" };
    if (!next.host || !next.host.trim()) return { ok: false, message: "\u76D1\u542C IP \u4E0D\u80FD\u4E3A\u7A7A" };
    if (!Number.isInteger(next.port) || next.port < 1 || next.port > 65535) return { ok: false, message: "\u7AEF\u53E3\u5FC5\u987B\u662F 1\u201365535 \u7684\u6574\u6570" };
    if (!next.apiKey || /[\r\n\x00-\x1f]/.test(next.apiKey)) return { ok: false, message: "API Key \u4E0D\u80FD\u4E3A\u7A7A\u6216\u5305\u542B\u63A7\u5236\u5B57\u7B26" };
    const oldServer = server;
    const oldActual = { ...actual };
    const sameEndpoint = oldServer !== void 0 && next.host === oldActual.host && next.port === oldActual.port;
    let started;
    if (sameEndpoint) {
      started = { server: oldServer, host: oldActual.host, port: oldActual.port, fallbackUsed: false };
    } else {
      try {
        started = await startBridgeWithFallback(next.host, next.port, next.apiKey, oldActual.apiKey);
      } catch (e) {
        return { ok: false, message: `\u65B0\u7AEF\u53E3\u4E0D\u53EF\u7528\uFF1A${String(e?.message ?? e)}` };
      }
    }
    actual = { host: next.host, port: started.port, apiKey: next.apiKey };
    try {
      await providerSync();
    } catch (e) {
      actual = oldActual;
      if (started.server !== oldServer) await started.server.close().catch(() => {
      });
      return { ok: false, message: `provider \u66F4\u65B0\u5931\u8D25\uFF1A${String(e?.message ?? e)}` };
    }
    server = started.server;
    started.server.ctx.bridgeTokens = next.apiKey !== oldActual.apiKey ? [next.apiKey, oldActual.apiKey] : [next.apiKey];
    await accounts.updateBridge({ host: next.host, port: next.port, apiKey: next.apiKey });
    if (oldServer && oldServer !== started.server) {
      void oldServer.close().catch(() => {
      });
    }
    if (next.apiKey !== oldActual.apiKey) {
      if (graceTimer) clearTimeout(graceTimer);
      graceTimer = setTimeout(() => {
        if (server && !disposed) server.ctx.bridgeTokens = [next.apiKey];
      }, 6e4);
      if (typeof graceTimer.unref === "function") graceTimer.unref();
    }
    diag(`bridge rebound to ${next.host}:${started.port}${started.fallbackUsed ? ` (fallback from ${next.port})` : ""}`);
    return {
      ok: true,
      actualHost: next.host,
      actualPort: started.port,
      ...started.message ? { message: started.message } : {}
    };
  }
  void (async () => {
    try {
      await accounts.init();
      const cfg = accounts.getBridge();
      actual = { ...cfg };
      if (disposed) return;
      const started = await startBridgeWithFallback(cfg.host, cfg.port, cfg.apiKey);
      if (disposed) {
        await started.server.close();
        return;
      }
      server = started.server;
      actual = { host: cfg.host, port: started.port, apiKey: cfg.apiKey };
      server.ctx.bridgeTokens = [cfg.apiKey];
      diag(`bridge ready at ${server.url}/v1 (accounts=${accounts.listAccounts().length})${started.fallbackUsed ? `; ${started.message}` : ""}`);
      if (config.autoSyncModels === false) accounts.useFallbackCatalogs();
      else await accounts.refreshAllCatalogs();
      if (disposed) return;
      await providerSync();
      scheduler = new CheckinScheduler(accounts);
      scheduler.start();
      void scheduler.tick().catch(() => {
      });
      diag("multi-account check-in scheduler started");
    } catch (err) {
      diag(`bridge failed to start: ${String(err?.stack ?? err)}`);
    }
  })();
}
var meta = {
  PROVIDER,
  DEFAULT_CRED_PATH,
  models: FALLBACK_MODELS
};
export {
  PROVIDER,
  apply,
  inject,
  meta,
  name
};
