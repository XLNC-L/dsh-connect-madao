# dsh-connect-madao

把华为云码道（CodeArts Agent）的模型接入 DeepSeek Harness。

自签 `SDK-HMAC-SHA256`、P-256 密钥协商、SM4-GCM 载荷加解密，对外提供 OpenAI 兼容接口，带设置面板与状态胶囊。

支持远程/NAS 部署（请求经 DSH 同源转发）、模型渠道运行时注册、可选的自动签到（默认关闭）。

## 多账号（0.12.0–0.12.4）

- 多账号仅通过 AK/SK 登录，数量不限；环境变量、码道客户端登录态各最多保留一个只读特殊账号。
- 备注名 1–16 位英文字母/数字，默认从 `madao1` 递增；每个账号独立 AK/SK、STS、会话与签到调度。
- 每个账号有各自完整模型目录（N 账号 × M 模型），模型显示名为“原名-备注名”；内部 id 为 `madao-plugin.<accountId>.<modelId>`，改备注名不影响已有会话引用。
- 模型页支持按账号开关模型，并支持“从上游刷新模型”重新拉取网关目录并更新本地缓存与 provider。
- 单次输出上限以上游网关返回的 `max_tokens` 为准，不再做本地 32768 封顶。理由：对于 1M 上下文来说，即使单次输出 128K，DSH 实际压缩触发取的是 `min(1M - 128K - 64K, 1M * 0.8)`，实际对触发压缩的节点基本没有影响。
- 设置页可修改本地桥接监听 IP、端口与 API Key（默认 `127.0.0.1:8765` / `bridge-local`）；保存后运行中重绑定，端口占用时自动回退并提示实际端口，无需重启 DSH。
- provider 路由名改为 `madao-plugin`；在提供 `piAiProviders` 的 DSH（0.3.0-rc.4 已核对）上通过运行时接口自动注册，不写 profile；旧版 DSH 缺少该接口时不自动添加。
- 不会自动删除旧的 `madao` provider 路由（它可能由其它插件写入）。如果模型选择器里出现两个「码道 CodeArts」，请删除 profile 中旧的静态 `llm-pi-ai.providers.madao` 路由，保留插件运行时注册的 `madao-plugin`；旧会话需要重新选一次模型。
- 旧会话因 provider/模型 id 变更需重新选择模型；旧全局自动签到设置不迁移，新账号默认 `09:00 ± 02:00` 且签到默认关闭。

### 积分与账号展示（0.12.2–0.12.3）

- 设置页的账号表同时显示所有账号各自的积分：`remain / total（已用 used）`，以及沿用 0.11.2 的积分到期提醒和颜色分级。账号之间不汇总、不取平均、不互相覆盖。
- 输入框状态胶囊折叠时显示每个账号格式化后的剩余积分；展开时每个账号都有一份完整积分块：`remain / total`、已用、赠送余额、基础余额。数字格式与 0.11.2 保持一致：设置页用原始值，胶囊用 `zh-CN`、最多两位小数。
- 设置页还补齐了每个账号的凭证来源与临时期限、STS 剩余时间、实时签到状态、领取与领全部、自动签到开关、测试摘要，以及模型视觉/思考能力、诊断五步和关于页固定信息。
- 0.12.3 修正签到奖励显示：奖励金额读取上游活动的 `benefitAmount`（当前活动为「每日签到领50积分」），不再写死 `+100`；`CLAIMED` / `CONFIRMED` 显示「积分已到账」，`CONSUMED` 显示「积分已用完」。签到金额、是否可领和状态以 `GET /v1/ops/delivery?channel=IDE` 为准。
- 胶囊显示每个账号的角色。按设计，设置页不展示华为云账号名、掩码 AK、掩码 SK、`keyId`；胶囊不展示全局在线状态、全局标题、当前账号名、首字母头像和逐步测试结果。
- 多账号数据通过 `GET /accounts/overview` 批量读取，每个账号独立缓存和退避；30 秒状态轮询只读缓存，不请求上游额度接口。
- 0.12.4 状态胶囊按模型显示：仅在当前选中码道路由（`madao-plugin` 及其点分前缀）时显示，切到 DeepSeek Account / Trae / WorkBuddy 等其它 provider 自动隐藏，切回码道后恢复；读不到模型选择时保持照常显示，设置里的 `composerChip` 关闭时仍始终隐藏。来自 [@kevindawn11-hash](https://github.com/kevindawn11-hash) 的 [PR #7](https://github.com/XLNC-L/dsh-connect-madao/pull/7)。

**[npm](https://www.npmjs.com/package/dsh-connect-madao) · [离线安装包](https://github.com/XLNC-L/dsh-connect-madao/releases/latest) · [安装指南](./INSTALL.md) · [常见问题](./FAQ.md) · [更新日志](./CHANGELOG.md)**

## 安装与兼容性

在 DSH 的 **插件 → 添加插件** 中输入 `dsh-connect-madao`，安装后重启 DSH。已安装的用户可以单独更新插件，保留原有宿主和设置。

以下是 0.12.2–0.12.4 的已有验证范围。0.3.0-rc.4 已实机验证运行时 provider 注册、多账号桥接、真实上游对话，以及状态胶囊的模型可见性。

| DSH 版本 | 客户端 | 已验证 |
|---|---|---|
| 0.2.2-rc.5 | React 18 | 桌面版实际对话，Web 版启动、模型注册、状态胶囊和设置接口 |
| 0.3.0-rc.4 | React 19 | 桌面版真实上游对话（`/v1/models` 返回 `madao-plugin.<accountId>.<modelId>`，非流式/流式对话 HTTP 200）、运行时 provider 注册、状态胶囊和设置接口 |
| 0.4.0-alpha.1 | React 19 | 客户端插槽/兼容测试通过；运行时 provider 注册与多账号 API 需实机复核 |

---

## 状态

| 部分 | 状态 |
|---|---|
| 协议逆向 | ✅ 全部实测确认 |
| 密码层（ECDH / SM4-GCM / 签名） | ✅ 单测通过 |
| 凭证（AK/SK → 自动换 STS） | ✅ 端到端验证 |
| OpenAI 兼容 HTTP 服务 | ✅ 流式 + 非流式均验证 |
| 福利活动（签到 / `confirm` / 多活动白名单 / 到期预警） | ✅ 单测 + 真机验证 |
| 自动签到（默认关闭 + 开关） | ✅ 真机验证（runs / 节流 / 已领判定） |
| 设置页、导航图标、插件配置卡片、输入框状态胶囊 | ✅ 两版宿主的插槽注册、静态渲染和卸载测试通过；0.12.4 胶囊按模型显示已在 DSH 0.3.0-rc.4 桌面版真机验收 |
| 单测总数 | ✅ **250 项通过**（`node --test --experimental-strip-types tests/*.spec.ts`，DSH 0.3.0-rc.4 运行时 Node v24.22.3） |
| 客户端多版本测试 | 在源码目录运行 `npm run test:compat`。测试会在临时目录安装 0.2.2-rc.5 / 0.3.0-rc.4 / 0.4.0-alpha.1 的官方 SlotCore 和对应 React，首次运行需联网。 |
| 桥接访问控制（拒绝 Origin / Bearer 令牌 / healthz 降级） | ✅ 单测 + 真机鉴权矩阵 5/5 |

**已实测打通**：`doctor` 四步全绿，HTTP 流式返回 `reasoning_content` + `content` + `[DONE]`，非流式返回完整 JSON。

---

## 快速开始

### 1. 凭证：三种来源，按需选一种

插件按下面的顺序找凭证，**找到第一个能用的就用**，不需要三种都配。

| 顺序 | 来源 | 有效期 | 怎么来 |
|---|---|---|---|
| 1 | 环境变量 `MADAO_AK` / `MADAO_SK` | 永久 | 临时测试用 |
| 2 | 设置页填的 AK/SK（或 `credentials.json`） | **永久** | 华为云控制台 → 我的凭证 → 访问密钥 |
| 3 | 码道客户端登录态 | 几小时 | **什么都不用做** |

#### 想一劳永逸 → 选第 2 种

装好插件后在设置页填一次（设置 → 插件 → 码道连接器 → 账号）。

只有 IAM 的 AK/SK 两项，**不需要填 STS**，也不需要填模型清单 ——
STS 由插件调 IAM 自动换取并按期续租；模型清单在每次启动时从网关实时拉取。

也可以直接写文件：

```json
// ~/.dsh-connect-madao/credentials.json
{ "ak": "HPUA...", "sk": "kDls..." }
```

> AK/SK 在华为云控制台 → 我的凭证 → 访问密钥创建。

#### 想零配置 → 选第 3 种

如果本机装过**国内版码道客户端**（CodeArts Agent）并且登录过，**可以什么都不填**。

插件会读码道存在这里的登录态：

```
%APPDATA%\codearts-agent\User\globalStorage\state.vscdb
```

码道已经把换好的临时三件套（AK + SK + STS）明文存在里面，插件直接借用。

**限制**：这是临时凭证，通常只有几小时。过期后打开一次码道客户端让它刷新，
再点浮层里的「测试并刷新额度」（或设置页的「测试连接」）就恢复。

临时凭证换不出新的 STS，只有永久 AK/SK 可以。所以想彻底免维护，还是选第 2 种。

> 区域说明：插件默认走国内站 `snap-access.cn-north-4.myhuaweicloud.com` 与 `iam.cn-north-4.myhuaweicloud.com`。如果本机装的是国际版码道客户端（日志里出现 `snap-access.ap-southeast-1.myhuaweicloud.com`），它的登录态与国内账号不通用，客户端提示登录失效不影响使用永久 AK/SK 的插件；请用国内版码道客户端或直接填国内 IAM AK/SK。

### 2. 重启 DSH

就这样。插件会自动：

1. 起本地桥接服务 `http://127.0.0.1:8765/v1`（端口可配，见下）
2. 从网关拉当前模型清单（含倍率、是否多模态、可选思考强度）
3. 通过 DSH 的 pi-ai 运行时接口注册 `madao-plugin` provider；模型或桥接变化时用 `replace` 更新，不写 profile

**端口冲突时换一个**：默认 8765。若该端口被别的程序占用（日志里会出现
`EADDRINUSE`、面板显示「桥接服务未就绪」），在 profile 的 `cordis.patch.yml` 末尾加：

```yaml
- id: dsh-connect-madao
  config:
    port: 8770
```

插件会按这个值起桥接，并自动把 provider 的 `baseURL` 同步过去；设置面板走同源转发，
不依赖具体端口，无需额外改动。

**不需要手写任何 YAML**，上游上新模型或调价，重启即同步。目录和桥接不变时不会重复注册；更改桥接端口或 API Key 后会更新运行时路由地址。若 profile 里已经声明同名 `madao-plugin` 路由，插件会跳过并记录冲突。旧版 `llm-pi-ai.providers.madao` 静态路由不会被插件自动删除；如菜单出现重复「码道 CodeArts」，需手动移除旧路由。

此注册使用 DSH 0.3 的 `piAiProviders.register()` / `replace()` 接口（0.3.0-rc.4 已核对），不调用 ConfigEditor，因此不会撞上 HMR 配置写事务。路由只存在于当前进程：插件停用或卸载时自动移除，DSH 重启后由插件重新注册。缺少 `piAiProviders` 的旧版 DSH 不会自动添加 provider，需要手动配置或升级 DSH。

**provider 稳定性**（0.12.2）：路由冲突只认「`provider` 指向本路由且携带 pi-ai profile 字段」的配置声明——DSH 每次模型选择写入 `agent-default-model` 的 `{provider, model, reasoningEffort}` 只是对路由的引用，内置插件的 `baseURL`/`apiKeyEnv` 等通用端点配置也不指向本路由，两者都不再被误判；账号目录瞬时为空（限流 / 刷新风暴）不会释放路由；注册失败按 30s–5min 退避自愈；「测试连接」只刷新被测账号目录，provider 同步带 500ms 去抖。

### 3. 验证

输入框右侧会出现 `● 码道` 状态胶囊，折叠时同时显示所有已配置账号及各自的剩余积分，
点开能看到每个账号的状态和完整积分块。胶囊只在当前选中码道路由时显示，切到其它
provider 会自动隐藏，切回码道后恢复。点「测试并刷新额度」会跑完整链路：
STS → 密钥协商 → 模型清单 → 额度。

命令行也能查：

```bash
node lib/bin.js doctor        # 四步自检
node lib/bin.js models        # 打印网关当前模型清单
node lib/bin.js models --write # 刷新插件条目补丁；模型目录由插件启动时通过运行时 provider 注册
```

### 远程打开 DSH 网页

设置面板和输入框状态胶囊通过 DSH 当前页面的同源 `/api/madao-bridge` 发请求，DSH 在认证后把允许的设置和诊断操作转发到宿主机上的本地桥接。远程浏览器不再访问自己机器上的 `127.0.0.1:8765`，也不需要把桥接端口开放到网络。

需要 DSH Web Host 支持 `connection.fetch.register` 的精确 API 路由，接口已按 DSH 0.2.2-rc.5 和 0.3.0-rc.4 核对。通过远程网页保存 AK/SK 前请使用可信的 HTTPS 入口，凭证保存在运行 DSH 的机器上。

### 界面、桥接与自动签到

设置页左侧导航里有一页「码道连接器」（也可从插件详情页打开）。「界面与桥接」页可以：

- **输入框状态胶囊显隐** —— 关掉后输入框右侧的「● 码道」不再出现；开启时也只在当前选中码道模型时显示。
- 修改本地桥接监听 IP、端口和 API Key；保存后运行中重绑定，端口占用时回退并提示实际端口。

自动签到按账号独立配置。在「账号」页新增或编辑账号时填写基准时间 `HH:MM` 和波动范围 `± N 分钟`，也可以直接勾选账号行内的「自动签到」。每个账号默认 `09:00 ± 02:00`、默认关闭；只有显式开启才会运行。

- 调度器每 30 秒检查一次，只在账号自己的随机窗口内执行，不联网时只做时间判断。
- 每个账号独立维护 `nextRunAt`、当前周期和上次结果，重启后沿用已落盘计划，不会重新抽时间。
- 失败后按 15 分钟间隔重试；一个账号失败不影响其它账号。
- 启动后会先跑一轮，减少「窗口内关机、开机后错过」的情况。
- 账号行显示实时可领取状态、签到计划、最近一次签到结果和积分到账提示。
- 当前国内网关每日签到活动为 `campaignId=34`「每日签到领50积分」；领取并 `confirm` 后状态为 `CONFIRMED`。余额显示来自 `GET /snap-manager/v1/statistics/plugin` 的 `package_credit_amount / package_credit_used / package_credit_remain`，签到奖励是否体现为余额增加、以及是否跨日保留，由上游记账决定；插件只如实展示网关返回值。

多账号状态、签到计划、桥接设置和胶囊开关落在 `$DSH_HOME/dsh-connect-madao/state.json`（`DSH_HOME` 未设时为 `~/.dsh`，权限 `0600`）；各账号凭证分别存放在账号凭证目录。设置通过桥接的 `GET/POST /settings` 和 `/accounts/*` 接口读写，同样走上面的同源转发。

### 4. 手动接入（不走插件）

如果不装插件，只要本地服务：

```bash
node lib/bin.js serve --port 8765
```

然后把任意 OpenAI 兼容客户端的 base URL 指向 `http://127.0.0.1:8765/v1`，
并带上 API Key **`bridge-local`**（0.11.0 起桥接要鉴权，等价于请求头
`Authorization: Bearer bridge-local`）。多数客户端把 API Key 直接拼成这个头，
填 `bridge-local` 即可；同时**不要**设置自定义 `Origin` 头，否则会被 403。

---

## 日志

`~/.dsh-connect-madao/chat.log` 只记元数据，不记消息内容。

体积控制（0.11 起）：请求行里的消息摘要按「聚合 + 头尾采样」输出，长度不随会话
条数增长；文件超过 8MB 轮转成 `chat.log.1`，最多留两份。此前只 append 不轮转，
实测一个月长到 87MB，其中 93% 是逐条列出的消息长度。

排查空响应时该看的三处：

- `chat in=...` 行：`est_tokens`（估算）、`实际发给网关`（真实 max_tokens）、
  `sysHash`（前缀指纹，变了说明上游 prompt 在变）；
- `chat done stream ...` 行：`cached=x/y`（前缀缓存命中，命中率高说明省额度）、
  末尾的 `⚠` 标记（完全空响应 / content 为空）；
- `UPSTREAM_ERROR`：上游错误码，内容审核是 `InferHub.ModelArts.81011.403`。

## 接口

除 `/healthz` 外，所有接口都要求 `Authorization: Bearer bridge-local`（与写进 provider 的那个头一致，模型请求天然带着它）。带 `Origin` 的请求一律 403：桥接只服务本机引擎，不为任何网页提供 CORS。

| 方法 | 路径 | 说明 |
|---|---|---|
| POST | `/v1/chat/completions` | 对话，支持 `stream` |
| GET | `/v1/models` | 当前桥接使用的模型清单。启动时优先查询网关，失败时依次使用本地缓存和内置清单 |
| GET | `/healthz` | 存活与阶段；**无令牌时只回 `{ok, stage}`**，不暴露凭证、额度、模型数 |
| GET | `/accounts` | 多账号配置列表（含启用状态、签到计划） |
| GET | `/accounts/status` | 所有账号的状态缓存；30 秒轮询只读这里，不访问上游 |
| GET | `/accounts/overview` | 批量展示数据：积分、到期提醒、角色、来源期限、签到；`refresh=1` 强制刷新 |
| GET | `/accounts/models` | 指定账号的模型目录 |
| POST | `/accounts` | 新增账号 |
| POST | `/accounts/update` | 更新账号、启用状态、模型偏好或签到计划 |
| POST | `/accounts/delete` | 删除账号及其凭证 |
| POST | `/accounts/test` | 对指定账号运行四步完整自检 |
| POST | `/accounts/checkin` | 领取指定账号的每日签到 |
| POST | `/models/toggle` | 按账号开关模型 |
| POST | `/models/refresh` | 从上游刷新模型目录 |
| GET | `/logs` | 读取本地 `chat.log`，可按账号过滤 |
| GET | `/diag/account` | 兼容单账号的账号信息与积分查询 |
| GET | `/diag/credit` | 兼容单账号的强制刷新额度 |
| GET / POST | `/diag/checkin` | 签到状态；POST 为签今天的到 |
| POST | `/diag/checkin/all` | 领取指定账号全部可领活动 |
| GET / POST | `/diag/test` | 完整链路自检（凭证 → 协商 → 模型 → 额度） |
| GET / POST | `/settings` | 多账号界面开关与桥接配置（`composerChip` / `bridge`） |

手动调用时需要自己加头：

```bash
curl -H 'Authorization: Bearer bridge-local' http://127.0.0.1:8765/diag/credit
```

> 令牌是固定的 `bridge-local`，写死在 `provider-profile.ts` 与 `bridge-auth.ts` 两处，值必须一致。
> 它防的是**本机浏览器里的其它网页**跨源打桥接，不是防本机进程 —— 同一台机器上能读到你 profile 的程序本来就能看到它。

---

## 结构

```
src/
  protocol/
    crypto.ts     P-256 ECDH + SHA256 派生 + SM4-GCM 加解密
    sign.ts       华为云 SDK-HMAC-SHA256（码道网关）
    huawei-sign.ts 同一签名的早期版本（IAM 换 STS 用）
    body.ts       请求体规范化（上游就是 OpenAI 形状）
    sse.ts        SSE 翻译
  sts.ts          IAM 换 STS
  sts-provider.ts STS 缓存与自动续期
  client.ts       协商缓存 + 签名 + 加密请求 + SSE 解密流
   credentials.ts  凭证加载（env / file）
   codearts-auth.ts 国内版码道客户端登录态只读借用
  checkin.ts      签到：单活动 / 领全部 / confirm / 多活动白名单
  credit-query.ts 共享积分查询、字段解析与失败退避
  credit-expiry.ts 积分到期预警（读 package_credit_expiring_amount）
  accounts-store.ts 多账号状态与每账号凭证持久化
  accounts-service.ts 每账号客户端、STS、积分/角色/签到快照与四步自检
  accounts-checkin.ts 每账号签到窗口调度
  multi-api.ts    多账号 HTTP 路由（/accounts/*、/settings）
  settings.ts     单账号兼容设置（多账号设置由 accounts-store 保存）
  auto-checkin.ts 旧单账号自动签到调度（兼容保留）
  provider-profile.ts 模型渠道 profile 构造（保留 ConfigEditor 兼容辅助函数）
  provider-runtime.ts 通过 DSH piAiProviders 运行时注册/更新 provider，不写 profile
  remote-bridge.ts 远程/同源转发（connection.fetch.register，白名单固定路由）
  bridge-auth.ts  桥接访问控制（拒绝 Origin、Bearer 令牌、healthz 最小信息）
  models-cache.ts 模型清单本地缓存（网关不可达时用上次成功的清单）
  retry.ts        指数退避（额度/STS 失败退避；不再用于 provider 配置写入）
  server.ts       OpenAI 兼容 HTTP 服务（含 /diag/*、/settings、/v1/*）
  index.ts        插件入口、多账号调度与 provider 注册
  bin.ts          CLI：serve / doctor / models
   client/
     index.ts      客户端插件入口（apply/inject/name；注册 settings.section 等槽位）
     MultiPanel.tsx 多账号设置面板（账号 / 界面与桥接 / 模型 / 日志 / 诊断 / 关于）
     Panel.tsx     旧单账号设置面板（兼容保留，未挂载）
     credit-format.ts 设置页与胶囊共用的积分格式化规则
     checkin-format.ts 签到状态文案纯函数（读取活动 benefitAmount，不写死奖励积分）
    ComposerChip.tsx 输入框状态胶囊
    selectionWatch.ts 胶囊的模型可见性（订阅会话 modelSelection 投影，只注入 sessions）
    settings.ts   客户端设置 store（订阅 + localStorage 首屏缓存）
    SectionIcon.tsx 设置页侧栏「码道」图标
lib/              构建产物
  index.js        宿主侧
  client.js       前端 bundle
  bin.js          CLI
```

---

## 实测踩过的 8 个坑

全部用真实网关验证，写下来省得重踩：

| # | 坑 | 正确做法 |
|---|---|---|
| 1 | IAM 换 STS 的认证方式 | body 用 `methods:["token"]`，不是 `hw_ak_sk` |
| 2 | 签名路径 | 签名用带尾斜杠 `/a/b/c/`，请求发 `/a/b/c` |
| 3 | payloadHash | 用**真实 body 的 SHA256**，不是 `UNSIGNED-PAYLOAD` |
| 4 | SignedHeaders | 必须与实际发送的头**一一对应**，多签少签都 401 |
| 5 | 密钥协商曲线 | 是 **P-256**（`prime256v1`），不是 X25519 |
| 6 | KDF | **裸 SHA256 截前 16 字节**，不是 HKDF |
| 7 | 加密请求体 | 是 **Base64 文本**，不是原始二进制 |
| 8 | SSE 解密 AAD | **`keyId\|chunkIndex`**，与请求的 method/path/ts 无关 |

第 5、6 条推翻了内核源码给人的印象；第 8 条尤其隐蔽——源码里写的是 `aadPrefix|index`，而实际 `aadPrefix` 就是 keyId。

---

## 功能与限制

- **思考强度已生效**（0.5.1 起）：网关认的是 **`reasoning_effort`**，不是 `strength`。
  之前一直发 `strength`，网关当未知字段忽略，所以界面上换档位毫无效果 ——
  这也是当时误判成「完全不支持」的原因。`off` 走网关的 `none`。

  档位由网关动态下发，码道 26.11.200 起从 2 个模型扩到 8 个：
  - `GLM-5.2` / `GLM-5.2-ArkTS-SPARK`：`high` / `max`（梯度小，`max` 仅比默认多约 5%）
  - `GLM-5.3` / `GLM-5.3-Flash` / `DeepSeek-V4.1-Flash`(含 1017) / `Kimi-K3`(含 3.1-Pro)：
    `low` / `high` / `max`（梯度明显：295 → 330 → 684 字）

  插件每次启动重新拉取档位列表，并通过 DSH 的 pi-ai 运行时接口更新模型目录。
- **推理等级记忆**（0.12.2 起）：DSH 的选择器切到别的模型再切回来时，会提交目标模型的目录默认档（DSH 0.3.0-rc.4 实测为省略 `reasoningEffort`，部分版本为 `off`），上次显式选过的等级被覆盖。插件现在在客户端记住每个模型上次显式选过的等级（localStorage），切回码道模型且当前为默认档时自动回填；选回默认档即清除记忆。观察器通过 `ctx.inject(['sessions', 'remote', 'remote.session'], …)` 等服务就绪后创建，DSH 服务未就绪或缺失时静默降级，不影响设置页。该记忆仅对码道路由生效。
- **工具调用（tool_calls）已支持**（0.4.1 起）：早期版本只转发 `content` 和
  `reasoning_content`，把 `tool_calls` 帧整个丢掉了。表现是 `finish_reason: "tool_calls"`
  但 `content` 为空，客户端只看到「有思考、没内容」，于是判定异常并中断 ——
  用户观感就是「莫名其妙中断」。现在按 OpenAI 标准原样透传分片
  （`id`+`name` 在第一帧，`arguments` 后续逐片累积，`index` 标识同一调用）。
- **图片输入**（0.4.0 起）支持 OpenAI 的 `image_url` 消息格式。请在模型列表选择标有 👁 的模型。音频和 `file` 类型仍会返回 `400 unsupported_content`。
- **活动签到**支持手动领取和可选的自动签到。可领取的活动、积分数量和有效期以账号页为准；0.12.3 起奖励数字按活动 `benefitAmount` 显示，不再写死 100。当前国内网关每日签到为 50 积分；若签到前余额为 `0/9000`、签到后变为 `50/9050`，表示签到已到账，跨日是否保留以网关额度为准。

- **并发上限 3 个会话**（`TM.00001041`）。网关按 `user-session-id` 头计会话数，
  早期版本没带这个头，每次请求都被算作新会话，重启几次就把名额占满。
  现已固定复用同一个会话 id（多账号按 accountId 派生），并在每次对话前后发 `heartbeat` 标
  busy/idle，让名额及时释放。万一仍撞上，等 1–2 分钟让旧会话过期。
- **IAM 换 STS 有频率限制**，短时间反复换会触发 `forbidden`，等约 1 分钟恢复。
  插件已做缓存与提前 10 分钟续期。
- **额度是实时值**：总额、已用、剩余和到期提醒均来自 `GET /snap-manager/v1/statistics/plugin` 的 `metrics[]`。体验版等套餐可能把全部额度放在 `usageBonusPackageCredit`，`usageBasicPackageCredit` 为 0；数字会随使用、套餐和活动变化，以网关返回为准，插件不缓存伪造余额。
- **DSH 的上下文估算是虚高的**：pi-ai 在发请求前会自己估算上下文，把 `tools` 的
  JSON schema 按接近 1 token/字符 算，而那是英文+JSON，真实只有 1/3 左右。
  DSH 自带几百个工具，光 tools 就可能被估成十几二十万 token —— 于是 202752 的
  GLM-5.2 被判超限，请求根本发不出去（`CONTEXT_WINDOW_EXCEEDED`），
  而实测同一请求打到网关往往远在窗口内。
  **历史演进**：早期把报给 DSH 的 `contextWindow` 放大 2.5 倍来绕过；副作用是界面把
  窗口吹得过大、DSH 自动压缩按虚高值算导致「压缩失败」。**自 0.9.1 起改为如实上报
  真实上下文窗口（系数 1.0）**，真正的保护留在桥接里，按网关给的真实窗口判断。
- **桥接自己的估算也可能偏**：没有 tokenizer，只能按字符类型粗估，实测偏差
  1.15–2.0×（内容越重复、英文越多，偏差越大）。所以闸门放在窗口的 1.2 倍，
  宁可漏拦也不误拦 —— 误拦会让模型彻底不可用，漏拦只是网关返回空内容，
  而空响应会被 `chat.log` 标记，且请求体落盘到 `last-rejected.json` 可复查。
- **网关不认 `developer` 角色**：DSH 用 OpenAI 新规范的 `developer` 角色承载系统提示，
  而码道网关只接受 `system`/`user`/`assistant`/`tool`。收到 `developer` 时它**不报错**，
  而是返回 HTTP 200 + `finish_reason: stop` + 空 `content`，DSH 只能显示
  `EMPTY_RESPONSE: returned a completed response with no content`。
  桥接已统一把它降级成 `system`（`protocol/body.ts`）。
  这也是为什么"新对话、短上下文、换哪个思考档位都失败" —— 只要带系统提示就必失败。
- **`max_tokens` 设太小会返回空 content**：码道的模型都会先输出 `reasoning_content`
  （思考过程），它和正文共享 `max_tokens` 预算。给 60 这种小值，思考就把额度吃光了，
  正文 `content` 为空，DSH 显示成 `EMPTY_RESPONSE: model 'GLM-5.2' returned a completed
  response with no content`。这不是模型坏了，把 `max_tokens` 提到几百以上即可。
- **模型名要用 model_id 或显示名，别自己拼**：网关只认 `model_id`（如 `deepseek-v4.1-flash`），
  不认显示名。DSH 界面上显示的是 `名称 · 倍率`（如 `GLM-5.2 · 0.7x`），桥接会自动还原成
  id；但如果你绕过桥接直接打网关，就必须自己用 id，否则会拿到 HTTP 200 + 空 content。

---

## 致谢

- **[@kevindawn11-hash](https://github.com/kevindawn11-hash)** —— 0.12.4 的状态胶囊模型可见性（只在选中码道模型时显示，切到其它 provider 自动隐藏），来自他的
  [PR #7](https://github.com/XLNC-L/dsh-connect-madao/pull/7)（关联 Issue #8）。
- **[@xizaoqpf](https://github.com/xizaoqpf)** —— 0.12.0–0.12.2 的多账号 AK/SK、每账号模型与自动签到计划、DSH 0.3+ 运行时 provider 注册、推理等级记忆、积分与账号展示，来自他的
  [PR #6](https://github.com/XLNC-L/dsh-connect-madao/pull/6)。
- **[@IosephusChen](https://github.com/IosephusChen)** —— 0.11.0 的桥接加固与稳定性修复
  （拒绝浏览器来源 + Bearer 鉴权、停止时中止上游、错误帧不再补收尾、换账号清状态、
  模型落盘缓存、额度/STS 退避、HMR 事务重投）来自他的
  [PR #5](https://github.com/XLNC-L/dsh-connect-madao/pull/5)；0.9.3 的两项修复来自
  [PR #2](https://github.com/XLNC-L/dsh-connect-madao/pull/2)：设置面板改走 DSH 同源转发
  （修复 NAS/远程访问时连不上本地桥接）、模型渠道经 `configEditor` 运行时合并
  （修复码道模型被其它渠道配置覆盖）。
- **[@KaenFelix](https://github.com/KaenFelix)** —— 0.10.0 的设置页侧栏入口、
  自动签到（默认关闭）、`/settings` 界面开关与浅色模式配色修复，以及 0.9.3 修复的
  `claimCheckin` 在 `CLAIMED` 状态下没真正补 `confirm` 的缺陷，均来自他的
  [PR #4](https://github.com/XLNC-L/dsh-connect-madao/pull/4)。
- **[@vzhentian1-design](https://github.com/vzhentian1-design)** —— 0.9.2 的
  `POST /v1/ops/confirm` 补全、多活动扫描 + `type`/`triggerEvent` 白名单、
  积分到期预警，以及 `LICENSE`，均来自他的
  [PR #1](https://github.com/XLNC-L/dsh-connect-madao/pull/1)。
  四态状态机 `ELIGIBLE → CLAIMED → CONFIRMED → CONSUMED` 和
  「`confirm` 只认 `{campaignId}`、多带 `channel` 会 `400 HDN.1000`」
  这两条协议事实也是他先实测出来的。

变更明细见 [CHANGELOG.md](./CHANGELOG.md)。
