# 更新日志

本项目遵循 [语义化版本](https://semver.org/lang/zh-CN/)。

本版 0.12.0–0.12.2 来自 [@xizaoqpf](https://github.com/xizaoqpf) 的
[PR #6](https://github.com/XLNC-L/dsh-connect-madao/pull/6)；
0.12.4 的状态胶囊模型可见性来自
[@kevindawn11-hash](https://github.com/kevindawn11-hash) 的
[PR #7](https://github.com/XLNC-L/dsh-connect-madao/pull/7)。

## 0.12.4 — 2026-12-30

- **状态胶囊只在选中码道模型时显示**：新增 `src/client/selectionWatch.ts`，订阅会话 `modelSelection` 投影，按与推理等级记忆相同的折叠规则（先 `next` 后 `lastUsed`）读取当前 provider。`ComposerChip` 在设置开关 `composerChip` 之外增加模型归属守卫：当前 provider 不是 `madao-plugin`（含其点分前缀）时隐藏码道余额胶囊，切回码道后重新显示；读不到模型选择时保持旧行为（照常显示）。观察器只注入 `sessions`，不访问注入受限的 `remote.session`。来自 [@kevindawn11-hash](https://github.com/kevindawn11-hash) 的 [PR #7](https://github.com/XLNC-L/dsh-connect-madao/pull/7)（关联 Issue #8）。
- **测试**：250 项单测全绿（DSH 0.3.0-rc.4 运行时 Node v24.22.3），其中 7 项为本次新增的胶囊模型可见性用例。
- **真机验收**：DSH 0.3.0-rc.4 桌面版实机验证通过——选中码道模型显示胶囊、切到 DeepSeek Account / WorkBuddy 隐藏、切回码道恢复。
- **发布说明**：0.12.3 的签到奖励显示修正当日只推送了 `main`，没有单独发布 npm / tag；0.12.4 是包含 0.12.3 + PR #7 的正式发布版本。

## 0.12.3 — 2026-12-27

- **修正签到奖励显示**：上游每日签到已从 100 积分调整为 50 积分（活动标题变为「每日签到领50积分」）。`queryCheckin` 不返回 `amount`，面板原来回退写死 `+100`，导致实际只领到 50 时仍显示「今日已签到，+100 积分已到账」。现在改为读取当日活动的 `benefitAmount`；`CONSUMED` 状态显示「积分已用完」而不是「已到账」。旧单账号面板的兜底也从 100 改为 50。

## 0.12.2 — 2026-12-27

- **多账号积分完整显示**：从 0.11.2 迁移积分获取与展示逻辑。设置页每个账号显示 `remain / total（已用 used）` 和积分到期提醒；输入框胶囊折叠态显示每个账号的剩余积分，展开态按 0.11.2 的顺序显示总额度、已用、赠送余额、基础余额。
- **多账号独立查询**：抽出共享积分查询模块，每个账号各自保存额度、失败次数、退避时间和角色缓存；一个账号失败不会覆盖其它账号，30 秒状态轮询只读缓存，不触发额度接口。
- **批量展示接口**：新增 `GET /accounts/overview`，一次返回所有账号的积分、到期提醒、角色、凭证来源期限和实时签到状态；支持 `refresh=1` 强制刷新。
- **设置页补齐**：每个账号增加凭证来源、STS 剩余时间、实时签到状态、领取全部、自动签到开关、测试结果摘要 `连接正常 · N 步全通`；模型页增加视觉能力、思考强度、模型描述和倍率说明；诊断页恢复五项状态并显示完整自检结果；关于页恢复协议、鉴权、加密和 Gateway 信息。
- **胶囊补齐**：每个账号增加完整积分块和角色列表；保持账号间独立，不做余额汇总。按确认范围不显示全局在线状态、全局标题、当前华为云账号名、首字母头像和胶囊测试的逐步结果。
- **自检**：账号测试改为 `凭证就绪 → 密钥协商 → 模型清单 → 积分额度` 四步，并保留每一步的耗时和失败详情；设置页只显示摘要，诊断页使用五项状态。
- **模型接口**：`/accounts/models` 增加 `description`，供模型名悬停展示。
- **测试**：239 项单测通过，新增多账号积分独立/失败隔离/缓存读取、自检四步和两套数字格式测试。
- **按设计不展示**：设置页不展示华为云账号名、掩码 AK、掩码 SK、`keyId`。

- **修复 provider 点一次签到/测试就消失**：路由冲突检查把任何携带 `config.provider === 'madao-plugin'` 的配置条目都当成「路由已被声明」，而 DSH 每次模型选择都会让 `agent-default-model` 把 `{provider, model, reasoningEffort}` 写进 profile——选过一次码道模型后冲突常驻，注册句柄一旦失效（piAiProviders 服务重建、目录瞬时为空释放）就永久拒绝重注册。现在只把真正携带 pi-ai profile 字段（`baseURL` / `models` / `headers` 等）的配置算作路由声明，纯选择形状一律忽略。
- **目录瞬时为空不再释放路由**：账号抖动 / IAM 限流期间模型目录会短暂清空，以前每次都直接释放注册，provider 在选择器里闪没且不自愈；现在保留注册，目录恢复后由同步更新。
- **失败自愈重试**：注册失败（服务缺失 / 目录为空 / 配置冲突）时按 30s 起步、封顶 5min 退避重试，路由恢复不再依赖用户再次点击面板。
- **同步去抖与测试端点收敛**：provider 同步加 500ms 尾沿去抖；「测试连接」只刷新被测账号目录（以前每次触发全账号刷新，签到 / 测试风暴会把目录打空，进而抖动 provider）。
- **推理等级记忆（插件侧，二次修复）**：0.12.2 首版在插件 `apply` 时直接创建观察器，但访问 `remote.session` 没有声明 cordis 注入，抛 `cannot get property "remote.session" without inject` 后被捕获，整个记忆功能退化为空操作；且回填只认 `'off'`，而 DSH 0.3.0-rc.4 的选择器切回码道模型时提交的是「省略 `reasoningEffort`」。现在改用 `ctx.inject(['sessions', 'remote', 'remote.session'], …)` 子作用域等服务就绪后再创建观察器，并缓存已挂载会话的订阅，观察器晚到时自动补订阅；默认档识别同时接受「未指定」与 `'off'`，切回码道模型时回填记忆等级。同模型上的显式等级仍记入 localStorage，选回默认档即清除。服务缺失时静默降级。
- **冲突判定双条件**：内置插件 `web-search-deepseek` 的配置自带 `baseURL` / `apiKeyEnv`
  等与 pi-ai profile 同名的通用字段，若仅按「携带 profile 字段」判定会把它误当成路由
  声明、把码道路由永久挡掉（首版收窄曾踩此坑，实测安装后模型完全不在选择器里）。
  最终规则：非 llm-pi-ai 条目必须同时满足「`provider` 指向本路由」+「携带 pi-ai
  profile 字段」才算声明；纯端点配置（web-search-deepseek）与纯选择形状
  （agent-default-model）都不误判。
- **测试**：234 项单测通过（新增冲突双条件、空目录保留、自愈与 agent-default-model
  误报用例，以及推理等级记忆的注入晚到、默认档回填、清除与子会话跳过用例）；三版 DSH
  客户端兼容测试通过。

## 0.12.1 — 2026-12-25

- **修复自动添加 provider 失败**：此前插件在 Loader 的 HMR 事务内调用 `ConfigEditor` 写 profile，DSH 的 `hmr.runExclusive()` 拒绝嵌套事务，日志反复出现 `HMR transactions cannot be nested`；同一事务上下文会沿定时器/Promise 传播，原有重试也无法成功。
- **改用运行时 provider 注册**：通过 DSH 0.3 的 `ctx.piAiProviders.register()/replace()` 注册 `madao-plugin` 路由（与其它连接插件使用 `ctx.llm.registerAdapter` 的思路一致），模型、桥接端口或 API Key 变化时只在内存中替换 profile，不修改 `cordis.patch.yml`。
- **清理事务重试**：移除启动时 ConfigEditor 自动写入、`scheduleRetry` 的 provider 写入重试，以及 `configEditor` 的必需注入；`piAiProviders` 服务晚到时自动补一次同步。
- **兼容性**：DSH 0.3.0-rc.4 已核对 `piAiProviders` 接口；缺少该接口的旧版 DSH 不再自动添加 provider，避免继续撞上 HMR 配置写事务。
- **测试**：新增运行时注册/替换/释放、服务未就绪与冲突保护测试。

## 0.12.0 — 2026-12-25

- **多账号**：仅 AK/SK 多账号；每账号独立凭证、STS、Client、会话 ID 与签到调度；环境变量/码道登录态各保留一个只读特殊账号。
- **每账号模型**：每账号完整模型目录（N×M），显示名“原名-备注名”，内部 id `madao-plugin.<accountId>.<modelId>`，改备注名不影响会话引用；每账号独立模型开关。
- **模型刷新**：模型页新增“从上游刷新模型”，重新拉取网关目录并更新缓存与 provider。
- **输出上限以上游为准**：移除 `max_tokens` 的本地 32768 封顶；网关返回多少就写多少，仅缺失/非法时使用兜底值。理由：对于 1M 上下文来说，即使单次输出 128K，DSH 实际压缩触发取的是 `min(1M - 128K - 64K, 1M * 0.8)`，实际对触发压缩的节点基本没有影响。
- **设置页**：多账号列表/编辑、桥接 IP/端口/API Key（运行中重绑定，端口占用回退并提示实际端口）、日志查看。
- **自动签到**：每账号独立 `HH:MM ± N` 随机窗口，跨零点处理，持久化计划与结果；旧全局开关不迁移，默认 `09:00 ± 02:00`、默认关闭。
- **DSH 兼容**：provider 路由改为 `madao-plugin`；0.3+/0.4 插入 `@deepseek-ai/dsh-llm-pi-ai/provider` 行，0.2.2 回退 `providers` 字典；`engines.dsh: >=0.2.2-rc.5`。
- **不自动删除旧路由**：旧 `madao` provider 路由可能由其它插件写入，本插件只写 `madao-plugin`，不触碰旧路由。
- **修复**：`user-session-id` 改为按 accountId 派生，避免多账号共享网关并发会话池。
- **界面**：输入框状态胶囊同时显示所有已设置账号状态。

## 0.11.2 — 2026-12-23

- 支持 DSH 0.3.0-rc.4 的 React 19.3.1，保留 0.2.2-rc.5 的 React 18 支持。
- 客户端改用两版共有的 `@deepseek-ai/dsh-client-ui-plugin-manager`，移除对旧版 `ui-settings-plugins` 的引用。
- 增加两版官方 SlotCore 的注册、渲染和卸载测试，覆盖设置页、导航图标、插件配置卡片和输入框胶囊。

## 0.11.1 — 2026-12-03

**仅文档修正，无代码改动。** 0.11.0 的包内 `README.md` 停留在 0.10.0 时代的描述，
其中「手动接入」一段会让照着做的人在 0.11.0 上直接撞 401，故以补丁版本重发。

### 文档

- **单测数 129 → 200**：0.10.0（tag `v0.10.0`）实跑为 129 项，0.11.0 为 200 项，
  增 71 项（新增 11 个 spec 文件 + 扩充 `remote-bridge` / `settings` 两个既有文件）。
- **接口表补全**：补上 `/diag/credit`（跳过退避强制刷新）、`/diag/test`（完整链路自检）、
  `/diag/credentials`（设置页保存账号时覆写凭证），共 10 个路由。
  并把 `/diag/account` 与 `/diag/credit`、`/diag/checkin` 与 `/diag/checkin/all` 拆行写清语义差异。
- **手动接入补鉴权说明**：明确了「base URL 指向 `http://127.0.0.1:8765/v1` 之后还要带
  API Key **`bridge-local`**」，并提醒**不要**设置自定义 `Origin` 头（会 403）。
  此前 0.11.0 引入鉴权时这处漏改，照旧文档接第三方客户端会拿到 401。
- 状态表新增「桥接访问控制」一行；补一句令牌语义说明——固定令牌
  `bridge-local` 防的是*本机浏览器里其它网页的跨源请求*，不是防本机进程。

## 0.11.0 — 2026-12-03

吸收自 **[@IosephusChen](https://github.com/IosephusChen)** 的
[PR #5](https://github.com/XLNC-L/dsh-connect-madao/pull/5)（桥接加固与四项稳定性修复），
另修一处 Windows 平台缺陷（见文末「维护者补充」）。

> ⚠️ **对自建客户端的影响**：以前直接 `curl http://127.0.0.1:8765/...` 的脚本，现在需要
> 带上 `Authorization: Bearer bridge-local`。插件自身（设置面板、状态胶囊、模型请求）
> 走同源转发或已配置的头，**无需任何改动**。

### 安全

- **拒绝浏览器来源**：带 `Origin` 的请求一律 403，不再回 `Access-Control-Allow-Origin`。
  背景：桥接只监听 `127.0.0.1` 只挡住外网，用户浏览器里的任意网页仍能跨源打到它；
  此前任何站点都能读走 `/diag/credit` 里的 AK/SK 掩码、用 `/diag/credentials` 覆写凭证。
- **除 `/healthz` 外要求 `Authorization: Bearer bridge-local`**。该值与写进 `llm-pi-ai`
  provider 的头相同，模型请求天然带它。
- **未鉴权的 `/healthz` 降级**为只回 `{ok, stage}`，不再暴露 AK/SK 掩码、STS 到期、
  模型数量、签到状态。
- 访问控制集中到 `bridge-auth.ts` 的 `decideRequest()` 纯函数，新增路由不会漏写鉴权。

### 修复

- **点「停止」不再继续烧 token**：`chatStream()` 支持 `AbortSignal`，客户端断开时中止上游。
- **上游报错后不再补 `finish:'stop'` + `[DONE]`**：避免半截回答被当成正常完成。
- **换账号清旧状态**：AK 或凭证来源变化时清空额度缓存、退避计数与自动签到上次结果。
- **模型清单落盘缓存**（`~/.config/dsh-connect-madao/models-cache.json`）：网关不可达时
  用上次成功清单，而不是退回写死的旧快照。
- **额度查询退避**（30s→…→5min）、**STS 续期退避**（2s→…→60s）。
- **provider 写入撞 HMR 事务自动重投**（2s→4s→…最多 5 次）——根治「装完/升级完模型
  不出现、重启一次才出现」（`HMR transactions cannot be nested`）。

### 维护者补充（本仓库）

- **修 Windows 上并发写设置时报 `EPERM`**：`settings.ts` 的原子替换改为
  `renameWithRetry()`，对 `EPERM`/`EACCES`/`EBUSY` 做短退避重试（1→16ms，最多 5 次），
  写盘失败时清理自己的临时文件。原实现直接 `rename`，Windows 在目标被瞬时占用时会抛
  `EPERM` —— 实测 20 次并发写有约 5 次失败，用户快速连点开关即可触发。

### 测试

单测 129 → **200 项全部通过**（含新增 `bridge-auth` / `chat-stream` / `account-and-credit`
/ `models-cache` / `retry` 等 9 组回归），并已做反向验证：去掉任一修复，对应用例变红。

## 0.10.0 — 2026-12-01

本版功能来自 **[@KaenFelix](https://github.com/KaenFelix)** 的
[PR #4](https://github.com/XLNC-L/dsh-connect-madao/pull/4)（原提交 `0.10.0`：
设置页侧栏入口、界面开关、自动签到，并修浅色模式配色）。按其正文描述的「四件事」
摘取，**未包含**该分支后续引入的 native adapter 改架（0.12+）、图片 attachment、
包名迁移等与本次无关的改动；所有源码均已重放到当前代码并以本仓库重新构建。

### 新增

- **设置页侧栏入口** —— 面板注册到 `settings.section`（`id = dsh-connect-madao`，
  `order = 55`），设置页左侧导航出现「码道连接器」一页，与其它连接器并列。
  图标走 `settings.section.icon`（同一 id）；该槽位在部分宿主版本可能缺失，
  单独 `try/catch`，缺了只退回默认齿轮，页面本身不受影响。原来的
  `plugins.bundle.config` 卡片保留，插件详情页照旧。
- **自动签到（默认关闭 + 显式开关）** —— 新增 `auto-checkin.ts`。只有用户在
  「账号 → 每日签到」下打开开关才运行，不打开一个请求都不发。
  - 每分钟 tick 比对（不联网），睡眠 / 跨天 / 手动改时间最多 60 秒自纠正；
    启动时先跑一轮，避免「10:05 关机、10:30 开机要等到明天」。
  - 两次真实请求之间至少间隔 15 分钟，避免撞签到接口频率限制。
  - 开关从关变开时立刻跑一轮，不让人等 15 分钟窗口。
  - 失败不放大：任何异常吞掉并记录；凭据没就绪时安静跳过等下一轮。
  - 复用桥接那一份客户端与 STS 续期（`borrowClient()`），不另起一套，避免两条
    链路各自换 STS 撞 IAM 频率限制。
- **`GET` / `POST /settings`** —— 两个开关（`composerChip` 胶囊显隐、`autoCheckin`）
  的读写端点，GET 顺带返回自动签到运行状态。状态落在
  `$DSH_HOME/dsh-connect-madao-state.json`（`DSH_HOME` 未设时 `~/.dsh`），权限 `0600`，
  写入走「临时文件 + rename」，逐字段回落。**走桥接而不写 DSH 插件 config**，
  因为开关要求「点一下立刻生效」，写 config 会触发插件重载把桥接与在途对话一起掀掉。
  - 客户端经 DSH 同源转发访问该端点（`/settings` 已加入 PR #2 的转发白名单），
    因此 NAS / 远程访问时同样可用。

### 修复

- **浅色模式下设置面板几乎看不清** —— 面板原先用的 `--dsh-fg` / `--dsh-border` /
  `--dsh-muted` / `--dsh-input-bg` 在当前 DSH 里并不存在，`var()` 全部回退到写死的
  暗色值，导致浅色主题下「账号」标签白字白底、说明文字浅灰、输入框一块黑。
  全部换成真实的 `--dsw-alias-*` 主题令牌；叠加 `opacity` 的文字改成语义色，
  避免对比度被二次削弱。

## 0.9.3 — 2026-12-01

本版聚焦「远程可用」与「签到链路补漏」，来自两份社区贡献：

- 远程访问与渠道合并两项修复来自 **[@IosephusChen](https://github.com/IosephusChen)**
  的 [PR #2](https://github.com/XLNC-L/dsh-connect-madao/pull/2)。
- `claimCheckin` 漏补 `confirm` 的缺陷修复思路来自
  **[@KaenFelix](https://github.com/KaenFelix)** 的
  [PR #4](https://github.com/XLNC-L/dsh-connect-madao/pull/4)。

### 修复

- **远程/ NAS 访问时设置页连不上桥接** —— 设置面板与状态胶囊原来直连浏览器所在设备的
  `127.0.0.1:8765`：在电脑上访问 NAS 上的 DSH 时该地址指向电脑自身，手机上则指向手机，
  都够不到真正跑在 NAS 上的桥接服务。现在改为经 DSH 同源转发（`connection.fetch.register`）
  把固定的账号/诊断/模型查询请求转给本地桥接；转发前确认桥接已监听，未就绪或端口被占时
  返回 503，避免把凭证发给别的进程。接口校验 JSON 与请求体大小、拒绝任意路径与重定向，
  并透传取消信号与上游错误。
- **码道模型被其它渠道配置覆盖而消失** —— 当 profile 里已有手动添加的模型来源时，
  码道模型可能不出现在选择列表。现在改由插件通过 `configEditor.configuration()/edit()`
  在运行时把码道渠道合并进现有配置，保留 ark 等其它 provider；同名用户配置存在时保留用户
  版本并提示冲突，端口变化时同步更新连接地址，模型无变化时不重复写入。插件安装包与命令行
  工具不再写入整份 provider 配置，统一交给插件同步，避免互相覆盖。
- **`claimCheckin` 在「已领未确认」时不补 `confirm`** —— 面板「领取」按钮走的
  `claimCheckin`，在活动已处于 `CLAIMED` 时只写了「已自动补 confirm」的文案却没真正
  调用接口（真正调用只发生在「刚 claim 成功」那条路径），于是状态会一直卡在 `CLAIMED`。
  现在对 `status === 'CLAIMED'` 的活动会真正发一次 `confirm`，并把对外状态推进到
  `CONFIRMED`；失败时如实停在 `CLAIMED` 并提示下轮再试，绝不假装已确认。

### 测试

- 新增 `claimCheckin` + `CLAIMED` 的回归用例两条（成功推进 / 失败不推进），
  已做 A/B 对照：修复前两条失败、修复后通过。

## 0.9.2 — 2026-11-20

本版主要来自社区贡献者 **[@vzhentian1-design](https://github.com/vzhentian1-design)** 的
[PR #1](https://github.com/XLNC-L/dsh-connect-madao/pull/1)。该 PR 基于 11-16 的 main，
之后 `server.ts` / `sse.ts` / `lib/index.js` 均已大改，无法直接合并；这里按「只移植协议
增量」的方式重放了他的四项改动，其余部分（含提交进仓库的 `lib/index.js` 构建产物）
未采用，产物由本仓库重新构建生成。原始思路与判据均来自他。

### 新增

- **`POST /v1/ops/confirm`** —— 补上漏掉的协议环节。
  上游是四态状态机 `ELIGIBLE → CLAIMED → CONFIRMED → CONSUMED`：`claim` 之后积分
  虽然已经到账，状态却停在 `CLAIMED`（"已领取"），必须再 `confirm` 一次才变
  `CONFIRMED`（"已到账"）。本仓库之前只做了 `claim`，所以网页端会一直显示「已领取」。
  - `confirm` 的 body **只认 `{campaignId}`**，多带 `channel` 会 `HTTP 400 HDN.1000
    channel : unknown exception`（实测）。
  - `confirm` **不校验状态机**：对已经 `CONFIRMED` 的活动再调用也返回 `code=0`。
    因此只对 `status === "CLAIMED"` 的活动调用，绝不随手乱发。
  - 列表里遇到 `CLAIMED` 时只补 `confirm`，不重复 `claim`。
- **多活动扫描 + `type` / `triggerEvent` 白名单** —— 之前只认死 `campaignId=34`，
  其它签到类活动全部漏领（实测曾见过 `campaignId=40`「Skill创新赛每日签到礼」
  每天 1000 分，是每日签到的十倍）。现在：
  - 判据按可靠程度：`type === 'USER_LOGIN'` → `extra.triggerEvent === 'user.login'`
    → 标题含「签到」且不含「报名 / 认证 / 注册 / 邀请」（前两者缺失时才用标题兜底）。
  - 只领 `triggerMode !== 'AUTO_GRANT'` 且 `claimable === true` 且
    `status === 'ELIGIBLE'` 的活动。
  - **不替用户报名/认证**：报名、学生认证、邀请有礼这类一次性动作一律跳过，
    宁可漏领也不误签。
  - 新增 `POST /diag/checkin/all`（面板上的「领全部」按钮）。
- **积分到期预警** —— 上游在额度接口里给了 `package_credit_expiring_amount`
  （即将到期的数量）和顶层的 `start_date` / `end_date`，之前一个字段都没读，
  用户只能等某天突然发现余额少了一大截。现在读取并算出三档提醒
  （`urgent` ≤ 2 天 / `warn` ≤ 7 天 / `info`），通过 `/diag/account` 的
  `creditExpiry` 字段暴露，面板上额度行下面直接显示。
  - 实测这两个汇总指标报的是**同一个值**（同一批积分），取首个命中即可，
    累加会把 33.54 说成 67.08。
- **`LICENSE`** —— MIT 全文。之前仓库根确实没有；`package.json` 的 `files`
  也一并补上，否则 npm 包里不会带这个文件。

### 未采用（本仓库已自行实现）

- **缓存命中透传**：PR 里的 `pickUsage` 会挑字段重组 usage，覆盖面反而比本仓库
  0.8.x 起的实现更窄 —— 本仓库在 `protocol/sse.ts` 是**整体保留**上游 usage
  （含 `prompt_tokens_details.cached_tokens`），并在 `server.ts` 里读取打日志。
- **自动签到调度器**（`src/checkin-scheduler.ts`）：每分钟轮询、开机补跑、
  每天最多 3 次重试、默认开启。本版**不包含** —— 签到仍只由用户点击触发，
  不替用户自动改账号状态。需要的话建议后续以「默认关闭 + 显式开关」的方式加。

### 内部

- `chatLog` 从 `server.ts` 抽到 `src/protocol/log.ts`（签到模块也要写同一个
  `chat.log`，两处各写一份会互相交错）。
- 签到逻辑独立成 `src/checkin.ts`，纯函数可单测，不绑在 HTTP 层；
  `server.ts` 已 1100+ 行，不再往里塞。
- `src/credit-expiry.ts` 只依赖一个极小的 `ExpiryInput` 接口，不 import `server.ts`。
- 单测 42 → **80**，新增 `tests/checkin-filter.spec.ts`（16 项）与
  `tests/credit-expiry.spec.ts`（22 项）。

## 0.9.1 — 2026-11-19

- 请求体超限返回 413 而不是 400。
- 上下文窗口改为如实上报真实值（系数 2.5 → 1.0），修掉「压缩失败」。

## 0.9.0 — 2026-11-19

- 首个正式发布版本，插件市场上架。
