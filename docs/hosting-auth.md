# 托管服务器管理页认证设计

状态：设计阶段，未实现。设计稿经用户认可后才写代码。关联 `docs/hosting.md`（托管功能）与 `docs/architecture.md`（安全一节）。

标注：【代码】读代码确认；【已读原文】抓取官方文档页面全文后核对（本文没有只依赖搜索摘要的条目）；【测量】实际跑出来的；【推测】推断，不能当事实用；【待核实】需要实测或读更多资料。

## 1. 已决定（用户，2026-11-26）

原话：「开启 cloudflare 人机认证，设置落地页（给我设计稿），然后只能通过 google oauth 登录」。

1. **环境**：测试环境放 Tailscale 内网（home-lab-test 集群）；生产环境放 mini-m4 的生产集群（home-lab 仓库 `fluxcd/prod`，经 Cloudflare Tunnel 到 Traefik 对公网），生产公网域名 `googlefi.panghuli.tech`。域名只是部署事实，代码和默认配置里不写死，见第 8 节。
2. **管理页必须登录**：访问先到落地页，先过 Cloudflare Turnstile 人机验证，再只允许 Google OAuth 登录，无口令登录。
3. **管理员名单**：部署时用环境变量 `ADMIN_EMAILS` 设置初始管理员（可多个，逗号分隔）；环境变量里的邮箱始终是管理员，界面里不能删除（防止把自己锁在外面）。其余管理员在管理页「基本设置 → 管理员」里动态增删，存数据库。邮箱统一小写；必须 `email_verified=true`；不能删除自己；至少保留一个管理员。未配置任何初始管理员邮箱时拒绝一切登录并显示「未配置」页，绝不让第一个登录的人成为管理员。
4. **会话**：7 天，有活动则续期（滑动过期）；绝对上限 30 天，到期必须重新走 Google 登录；退出即服务端失效。
5. **`/metrics` 与 `/healthz`**：只在集群内网可访问，不经公网入口（Tunnel / Traefik 路由里不暴露）；公网上若必须有 `/healthz`，只返回简单 `ok`。
6. **有意偏离 home-lab 惯例**：home-lab 现有生产服务的惯例是管理面不对公网（用户转述：例如 sub-store 只公开分享路径、管理面靠 `kubectl port-forward`；本文未读 home-lab 仓库）。本服务按用户决定把整个管理页公网化，由 Turnstile + Google OAuth 保护。取舍见第 4 节。

## 2. 现状【代码】

- `server/src/api.ts`、`api-core.ts`：`/api/*` 没有任何身份校验；写请求只比对 `Origin` 与 `Host`，且请求没带 `Origin` 时放行（`origin && …` 才拒绝）。
- 静态管理页由 `serveStatic` 直接提供，`/healthz`、`/metrics` 同样无保护。
- `/relay/*`：用配对后的客户端凭据（只存散列），默认只放扩展来源（CORS）。
- noVNC：`cli.ts` 的 `upgrade` 处理只校验路径、存在登录会话、`Origin` 同源，不校验谁在用；任何到达该端口的人可接管正在进行的 Google 登录窗口。
- `docs/architecture.md`：「网站本身没有登录，只应在 tailnet 等受控网络内访问」。公网化后这条前提不再成立。

## 3. 威胁模型

资产：数据库里的 Google 登录态（等于能以该账号访问 Google）、Telegram 机器人 token、用量与联系人数据；运行中的 Firefox 登录窗口。

| 攻击面 | 谁能到达（公网生产） | 主要威胁 | 对策（章节） |
|---|---|---|---|
| 落地页与登录发起接口 | 任何人 | 机器人批量发起登录、刷接口、探测配置 | Turnstile 服务端校验、限流、统一的拒绝提示（5.3） |
| OAuth 回调 | 任何人（只有带合法 state 的才通过） | 登录 CSRF、授权码注入、重放 | state + nonce + PKCE，绑定登录前 Cookie（5.2） |
| `/api/*` 与管理页 | 公网 | 未登录读写配置、读状态、改 token | 全部要会话；写请求要 CSRF 令牌（5.4、6） |
| `/relay/*` | 公网（扩展用） | 猜凭据、灌数据 | 沿用配对客户端凭据；加限流；不开放 Google 登录（6） |
| `/metrics`、`/healthz` | 不对公网 | 泄露卡标识后四位、账号数量等指标 | 只走集群内网（6） |
| noVNC 登录会话 | 登录后才应可达 | 未登录或他人接管 Google 登录窗口 | 会话 + 同源 + 绑定发起它的会话（6） |
| 管理员 Google 账号本身 | 取决于该账号安全 | 账号被盗即全盘失守 | 不在本服务内解决；建议管理员账号开两步验证或通行密钥【建议】 |
| 名单管理接口 | 登录后 | 越权加管理员、删到没人能进 | 环境变量管理员不可删、不能删自己、操作要确认（5.5） |

不在范围内：Google 自身被攻破；管理员主动授权恶意账号；服务器主机被入侵（见 `operations.md`）。

## 4. 与技能默认和现有惯例的取舍

**与 `frontend-build` 的 `bot-protection.md`**【已读原文，本地技能文件】：技能默认「只给自己用的后台走 Cloudflare Access，不叠人机验证」，Turnstile 用于登录、注册、评论、联系这类表单，且后端必须调 siteverify。用户明确选择内置 Google OAuth + Turnstile，因此照用户决定做；Turnstile 只保护登录页和登录发起接口，不放在 `/api/*` 上（API 已有会话，叠验证只会破坏正常使用）。

与 Cloudflare Access（可用 Google 做身份源）的差异【Access 一侧为通识，未读其官方文档，【待核实】】：

| | 内置 OAuth + Turnstile（本设计） | Cloudflare Access |
|---|---|---|
| 认证位置 | 应用内，自己维护会话与名单 | 边缘，应用只信任其断言头 |
| 自建可移植性 | 不依赖 Cloudflare，只 Turnstile 依赖它 | 必须经 Cloudflare |
| 维护成本 | 要写、测、维护认证代码 | 配置为主，几乎不写代码 |
| 风险 | 认证代码有缺陷就失守 | 源站若可绕过边缘直连则失效（需锁源站） |
| 名单 | 管理页内动态管理 | 在 Cloudflare 控制台管理 |

自建用户的可选替代（本设计不实现，仅说明）：全部放 tailnet 或 VPN 内访问；放在 Cloudflare Access 或其他反向代理认证（如 oauth2-proxy，【未读文档，待核实】）后面；这些方案下是否要给「关闭内置登录」开关，见第 12 节未决 3。

**与 home-lab 惯例的偏离**：惯例是管理面不对公网，只暴露必须公开的路径。本服务公网化管理页，新增的未认证攻击面是：落地页静态文件、`/auth/*` 三个接口、`/relay/*`。其余（含 `/api/*`、noVNC、静态管理页）都在会话之后。风险是：认证代码本身成为唯一防线，且服务保管高价值凭据。缓解：认证逻辑小而集中、全部走成熟库、配置缺失时安全失败、登录相关接口限流、`/metrics` 不上公网、管理员账号建议开两步验证。如果以后想收回到「只暴露 `/relay/*`」，只需改路由，不改应用。

## 5. 方案

### 5.1 总流程

1. 访问 `/`（无有效会话）→ 返回落地页（静态页，不含任何数据），页面启动时调 `GET /auth/status`，只返回 `{configured, authenticated}`。
2. 落地页显示 Turnstile 组件，用户通过后得到一次性令牌，「使用 Google 登录」按钮才可点。
3. `POST /auth/start { token }`：服务端调 Turnstile siteverify；通过则生成登录前状态，返回 Google 授权地址，浏览器跳转。
4. Google 回调 `GET /auth/callback?code&state`：校验、换取令牌、核对名单，通过则建会话并 302 到 `/`；失败 302 回落地页并带固定的错误码（不回显邮箱）。
5. 已登录请求带会话 Cookie；退出 `POST /auth/logout`。

### 5.2 Google OAuth 2.0 授权码流程

事实：

- 授权端点 `https://accounts.google.com/o/oauth2/v2/auth`，令牌端点 `https://oauth2.googleapis.com/token`，发现文档 `https://accounts.google.com/.well-known/openid-configuration`，公钥 `https://www.googleapis.com/oauth2/v3/certs`【已读原文】。
- `scope` 必须以 `openid` 开头；`state` 官方称「强烈建议」，回调时必须比对；`nonce` 参数表中标为必填，防重放【已读原文】。
- ID 令牌校验：验签；`iss` 为 `https://accounts.google.com` 或 `accounts.google.com`；`aud` 等于本应用客户端 ID；`exp` 未过期；用 `sub` 而不是 `email` 做用户标识。`email_verified` 文档只说「邮箱已验证时为真」，不在其校验步骤列表里，需要自己检查【已读原文】。
- 重定向地址必须与已登记的完全一致（含大小写、末尾斜杠）；必须是 HTTPS（localhost 例外）；主机不能是裸 IP（localhost 例外）；顶级域必须在公共后缀列表上；不能含用户信息、片段、通配符【已读原文】。
- 发现文档的 `code_challenge_methods_supported` 含 `plain` 与 `S256`【已读原文】。Google 的 Web 服务器应用文档没有描述 PKCE，PKCE 只在桌面应用文档里写明；PKCE 用于 Web 服务器应用（带客户端密钥）是否被接受【待核实】，实现时先用真实客户端实测，失败则只保留 state + nonce。

设计：

- 只请求 `openid email profile`；不请求 `access_type=offline`，不存 Google 的访问令牌和刷新令牌（只用一次 ID 令牌确认身份）。
- 每次登录生成 `state`、`nonce`、`code_verifier`（PKCE，S256），连同 Turnstile 通过标记存在服务端登录前记录（10 分钟过期、一次性），记录 ID 放在 `__Host-pre` Cookie（HttpOnly、Secure、SameSite=Lax、Path=/，用 `SESSION_SECRET` 做 HMAC 签名）。回调时 `state` 必须等于记录里的值，且记录取出即删。
- 回调校验顺序：Cookie 与 state 匹配 → 换取令牌（客户端密钥只在服务端）→ 验签与 `iss`/`aud`/`exp`/`nonce` → `email_verified === true` → 邮箱小写后在名单内。任何一步失败都走同一个对外提示，只在服务端日志记原因码，不记邮箱明文和令牌。
- 用成熟库完成 OIDC 细节（候选 `openid-client`、`jose`，版本与是否合栈实现前核实【待核实】），不手写 JWT 校验。
- 建议：首次登录时记录 `sub`，之后同邮箱的 `sub` 变了就拒绝（邮箱可被回收，`sub` 不变）【建议，见第 12 节次要项】。

### 5.3 Turnstile

事实【已读原文】：

- 服务端校验 `POST https://challenges.cloudflare.com/turnstile/v0/siteverify`，字段 `secret`、`response`（必填），`remoteip`、`idempotency_key`（可选）；返回 `success`、`challenge_ts`、`hostname`、`action`、`cdata`、`error-codes`。
- 令牌 300 秒过期，每个令牌只应校验一次；重复校验的检测是最终一致的（目标是拒绝 5 秒以上的重复校验至少 99%），所以不能只依赖 Cloudflare 判重；过期或已用返回 `timeout-or-duplicate`。令牌最长 2048 字符。
- 页面脚本 `https://challenges.cloudflare.com/turnstile/v0/api.js`，显式渲染加 `?render=explicit`；`turnstile.reset()` 重置；`execution`、`appearance` 可选。文档未写 Siteverify 的限流，只建议自己的接口限流。
- 测试密钥：站点密钥 `1x00000000000000000000AA`（总通过）、`2x00000000000000000000AB`（总失败）、`3x00000000000000000000FF`（强制交互）；密钥 `1x0000000000000000000000000000000AA`（总通过）、`2x…AA`（总失败）、`3x…AA`（返回 `timeout-or-duplicate`）。
- Managed 模式是 Turnstile 的组件模式之一，本次抓取的客户端渲染页没有讲各模式，按通识使用【待核实】。

设计：

- 前端用官方组件（Managed 模式），显式渲染，`action` 固定为 `login`；原型里只是同尺寸（300×65）占位。
- 服务端校验：`success === true`、`action === "login"`、`hostname` 等于配置的公开主机名、令牌长度 ≤ 2048；令牌散列记入本地表保留 10 分钟，重复令牌直接拒绝（补足 Cloudflare 的最终一致判重）。校验请求设超时，Cloudflare 不可达时登录失败并提示重试，**不放行**。
- 限流（按来源地址）作用于 `POST /auth/start` 和 `/auth/callback`；失败次数多时返回 429。来源地址取自可信的 Cloudflare 头，需在 Tunnel 与 Traefik 链路上确认怎么传【待核实】。
- 登录页上令牌被用掉（成功、被拒、网络错误）后组件必须重新验证，设计稿里「换账号」「重试登录」都回到初始状态就是这个原因。
- Turnstile 只保护落地页与 `/auth/start`；不放在 `/api/*`、`/relay/*` 上。

### 5.4 会话

- 服务端存会话（SQLite 表）：随机 256 位标识，库里只存散列；记录邮箱、创建时间、最后活动时间、用户代理摘要。Cookie 只放不透明标识，不放邮箱或声明。
- Cookie：`__Host-session`，HttpOnly、Secure、SameSite=Lax、Path=/，不设 Domain。`__Host-` 前缀要求 Secure 且 Path=/ 且不带 Domain，让浏览器强制这些属性。
- 已决定：空闲 7 天（滑动）、绝对 30 天。续期写库按最多每小时一次节流，避免每个请求写库【建议】。到期后落地页显示「登录已过期」。
- 退出：删除会话行并清 Cookie。全局失效：删除某邮箱的全部会话——删管理员时立即执行；轮换 `SESSION_SECRET` 只影响登录中途的记录，不影响已建会话，需要时清表。
- CSRF（跨站请求伪造）：SameSite=Lax 之外，非 GET 的 `/api/*` 与 `/auth/logout` 要求 `Origin` 存在且与 `Host` 一致（现状是缺失时放行，要改），并要求会话绑定的 `X-CSRF-Token` 头；令牌由 `GET /auth/me` 返回。
- `/api/*` 未登录返回 401；页面请求未登录则回落地页。

### 5.5 管理员名单

- 来源两路：环境变量 `ADMIN_EMAILS`（始终有效、界面里只读带锁）与数据库表 `admins`（界面里增删）。判断时取并集。
- 邮箱规范化：去空白、转小写，长度 ≤ 254，基本格式校验；不对 Gmail 的点号和加号做归一。
- 规则：不能删除自己；环境变量里的邮箱不能删；因环境变量至少有一个管理员，「至少保留一个」天然成立；删除某人后立即作废其全部会话。
- 未配置：`ADMIN_EMAILS` 为空、或 Google 客户端 ID/密钥缺失、或 Turnstile 站点/密钥缺失、或 `SESSION_SECRET` 缺失或过短，任一情况都进入「未配置」：`/auth/start` 与回调都拒绝，`GET /auth/status` 返回 `configured:false`，落地页显示未配置页，只指向文档，不回显缺了哪一项、不暴露任何值。绝不存在「第一个登录的人成为管理员」。
- 管理员增删写入审计日志（时间、操作者邮箱的散列、动作），不记明文邮箱到普通日志【建议】。

## 6. 路由与登录要求

| 路由 | 是否公网 | 认证 |
|---|---|---|
| `/`、`/_next/*` 等静态资源 | 是 | 落地页资源免登录；管理页本体需会话（未登录回落地页）。落地页与管理页的资源如何拆开见第 11 节 |
| `/auth/status`、`/auth/start`、`/auth/callback` | 是 | 无会话；有 Turnstile（start）与 state（callback）；限流 |
| `/auth/me`、`/auth/logout` | 是 | 需会话 |
| `/api/*` | 是 | 全部需会话；写请求要 CSRF |
| `/api/login/vnc`（WebSocket） | 是 | 需会话；`Origin` 同源；只允许发起该登录的会话接入，其他会话和未登录直接拒绝；会话失效即断开 |
| `/relay/*` | 是 | 沿用配对客户端凭据，不要求 Google 登录；加限流；配对码生成在 `/api` 下，需管理员会话 |
| `/healthz`、`/metrics` | 否 | 只在集群内网：路由层不暴露；应用层建议监听第二个仅内网端口承载这两个路径，公网端口不提供；公网若必须有健康检查，`/healthz` 只返回 `ok` |

说明：`/healthz`、`/metrics` 的路由层配置在 home-lab 仓库（Tunnel 与 Traefik），不在本仓库，本设计只给出要求，本文未读该仓库。

## 7. 测试方案

不碰真实 Google 与真实 Cloudflare。

- OAuth 回调单元测试（`node:test`，Google 令牌端点与公钥用桩）：state 缺失或不符、nonce 不符、令牌过期、`aud`/`iss` 不符、`email_verified=false`、邮箱不在名单、邮箱大小写、回调重放（记录一次性）、PKCE 校验器不符、登录前 Cookie 缺失。
- Turnstile siteverify 桩：成功、`success:false`、`action` 不符、`hostname` 不符、`timeout-or-duplicate`、本地重复令牌、超时（必须拒绝）、测试密钥的行为。
- 会话与 CSRF：缺 `Origin`、`Origin` 不符、缺或错 `X-CSRF-Token`、空闲过期、绝对过期、续期节流、退出后旧 Cookie 失效、删除管理员后其会话立即失效。
- 名单：环境变量管理员不可删、不能删自己、规范化与去重、`ADMIN_EMAILS` 为空时全部拒绝并 `configured:false`。
- 路由：`/api/*` 与 noVNC 未登录一律 401 或断开；noVNC 换一个会话接入被拒；`/metrics` 不在公网端口。
- 现有测试大量直接调用 `/api/*`，实现时要在测试辅助里统一注入会话，不能为测试加绕过开关。
- 浏览器：用 Playwright 遍历落地页各状态（`?set=state:…`），1280 与 375、浅深主题，检查截图、键盘可达、每个图标有 `aria-label` 与悬浮提示、axe 无违规；Turnstile 与 Google 在测试里用本地桩页面替换。真实环境联调单独做一次人工验收，用 Turnstile 测试密钥与测试客户端，并记录结果。

## 8. 自建部署需要配置

| 配置 | 说明 |
|---|---|
| `PUBLIC_URL` | 对外 HTTPS 地址（用于重定向地址与 Turnstile 主机名校验）。代码不带默认值 |
| `GOOGLE_OAUTH_CLIENT_ID` / `GOOGLE_OAUTH_CLIENT_SECRET` | Google Cloud 里的 OAuth 客户端；重定向地址登记为 `<PUBLIC_URL>/auth/callback` |
| `TURNSTILE_SITE_KEY` / `TURNSTILE_SECRET_KEY` | Cloudflare Turnstile 组件的站点密钥与密钥；组件主机名限定为公开域名 |
| `ADMIN_EMAILS` | 初始管理员，逗号分隔；至少一个 |
| `SESSION_SECRET` | 签名登录前 Cookie 的密钥，至少 32 字节随机 |
| `SESSION_IDLE_DAYS` / `SESSION_MAX_DAYS` | 可选，默认 7 与 30 |

开源自建：所有密钥只放环境变量或 Secret，不进仓库、日志、页面、错误信息；任何必需项缺失都安全失败（进入未配置状态，不降级到免登录）。

Google 一侧：

- 只请求 `openid`、`email`、`profile` 时，同意屏幕处于「测试」状态也不需要把用户加进测试名单，授权不会 7 天过期；其他范围才有这些限制；「测试」状态上限 100 个测试用户；未验证应用的 100 新用户上限只针对未批准的敏感或受限范围【已读原文：https://support.google.com/cloud/answer/15549945，其中「基础登录范围是否需要验证」页面未直说，【待核实】】。
- 本项目只用基础范围且不取刷新令牌，预计两种状态都可用，生产建议发布到「正式」状态以免受测试名单约束【推测】。

环境划分（用户决定）：

- 生产：`https://googlefi.panghuli.tech`，重定向地址 `https://googlefi.panghuli.tech/auth/callback`。`.tech` 是顶级域，满足「顶级域在公共后缀列表」的规则（`tech` 在 ICANN 部分，通识，未逐条核对【待核实】）。
- 测试：Tailscale 内网域名。**Google 是否接受该重定向域名【待核实】**：规则要求顶级域在公共后缀列表上，我拉取了公共后缀列表，`ts.net` 在其中（【测量】，2026-11-26，`publicsuffix.org/list/public_suffix_list.dat`，Tailscale 提交的条目）；但测试集群实际用的是不是 `*.ts.net` 域名、Google 是否另有域名所有权校验，都没验证。备选：在测试环境用 `kubectl port-forward` 配 `localhost` 重定向（localhost 是官方明确的 HTTPS 例外）。两者都需要实测。
- 测试环境的 Turnstile 用上面的测试密钥，不依赖真实站点。

## 9. 设计稿说明

静态原型在 `docs/design/mockups/extension/`（只新增文件，不改既有）。预览起法见该目录 `README.md`：在 `docs/design/mockups/` 下起静态服务，访问 `/extension/login.html?set=state:<状态>,theme:<light|dark>`。`bare:1` 隐藏原型控制和占位说明。

| 状态 | `?set=` | 内容 |
|---|---|---|
| 初始 | `state:init` | 品牌、Turnstile 占位、「使用 Google 登录」禁用，旁边锁图标提示先验证 |
| 验证中 | `state:verifying` | 组件显示进度 |
| 验证失败 | `state:failed` | 错误图标 + 重试图标按钮 |
| 已验证可登录 | `state:verified` | 组件打勾，登录按钮可用 |
| 登录跳转中 | `state:redirecting` | 按钮加载中，不可再点 |
| 不在允许名单 | `state:denied` | 图标 + 一句话 + 换账号（回到初始，因为令牌已用） |
| 登录失败 / 网络错误 | `state:error` | 图标 + 一句话 + 重试 |
| 会话过期被送回 | `state:expired` | 初始页顶部一条一句话提示 |
| 首次部署未配置 | `state:unconfigured` | 「尚未配置」+ 一句话 + 指向部署文档，不含任何敏感信息 |
| 登录后账号菜单 | `state:menu` | 应用页头右侧：头像圆点 + 邮箱缩写，点开：当前邮箱、退出 |
| 管理员小卡片 | `admin.html?set=state:env|list|adding|invalid|dup|confirm` | 见下 |

要点：

- 点「使用 Google 登录」后，控制面板里选 Google 返回结果（成功进入 `options.html`、不在名单、失败），可点通整条流程。
- 文字尽量少：不写价值说明，状态靠图标与一句话；图标都有 `aria-label` 与悬浮提示（页内自带轻量提示，键盘聚焦也出）；文案和提示都在 `login-i18n.js`、`admin-i18n.js`，图标与提示统一说明另有 FAQ 页由其他任务做。
- Google 按钮按品牌规范绘制（官方 G 标志、高度 40px、圆角 20px、14px/500），原型内嵌矢量，不加载外部资源；标签文字「使用 Google 登录」是用户给定的文案，Google 官方本地化的措辞与高度例外未核对【待核实】。
- Turnstile 占位框 300×65，与官方组件同尺寸，不使用 Cloudflare 标志。
- 账号菜单放在应用页头最右（登录后所有页面共有）；窄屏只留圆点。
- 管理员卡片放在「基本设置」，列表一行一个：头像圆点、邮箱、右侧操作。配置的管理员带锁图标（提示「由部署配置，不能在这里删除」）；自己带「当前账号」图标，删除图标置灰（提示「不能删除自己」）；其余行有垃圾桶图标。「添加管理员」是图标按钮，展开单行输入 + 保存/取消图标；格式错误与重复在输入下方用图标 + 一句话提示；删除先弹确认框（后果要写字，所以按钮用文字：取消 / 删除），说明被删者会立即退出登录。

## 10. 分阶段实现计划（估计，全是推测）

| 阶段 | 内容 | 估计 |
|---|---|---|
| 1 | 配置就绪判断、会话表与中间件、Cookie、CSRF、`/api/*` 与 noVNC 全部上锁、管理员表与接口、测试辅助注入会话 | 2 天 |
| 2 | Google OAuth（成熟库）、Turnstile 校验与限流、`/auth/*` 接口、全部单元测试 | 2 天 |
| 3 | 前端：落地页（含未配置页）、账号菜单、管理员卡片，沿用设计稿；Playwright 各状态与 axe | 2–3 天 |
| 4 | 第二监听端口承载 `/metrics`、`/healthz`；部署文档（Google 控制台、Turnstile、环境变量）；home-lab 路由与密钥清单（另仓库）；`hosting.md`、`architecture.md`、`operations.md` 同步 | 1.5 天 |
| 5 | 测试环境与生产联调（真实 Google 与 Turnstile 各一次），记录实测结论，回填第 8 节的【待核实】 | 1 天 |

阶段 1 完成前不应公网暴露任何新路由。

## 11. 实现时要注意

- 静态管理页是 Next 静态导出，落地页与管理页的资源拆分、未登录时页面如何回落地页，需要选一个做法（服务端按会话决定返回哪个入口）；设计稿不涉及，实现前出一个小方案。
- 现有「写请求只比对 Origin 与 Host」的逻辑要收紧（缺 Origin 不放行）。
- 公网下 `Host` 经过 Tunnel 与 Traefik，校验同源时用 `PUBLIC_URL` 的主机，而不是信任转发头。

## 12. 未决问题（需要用户确认，我不替用户决定）

1. 是否需要 Google 登录之外的应急访问方式？（例如 Google 账号或 Google 服务异常时，用命令行在服务器上临时生成一次性登录链接；不提供则只能改环境变量或进容器处理。）
2. 除管理员外是否需要其他角色（例如只读成员）？本设计只有管理员一种角色。
3. 次要项，实现前顺带确认：是否提供显式开关（如 `AUTH_DISABLED=1`）给已在外层有认证的自建用户关闭内置登录；默认必须是开启，且关闭时启动日志醒目提示。
4. 次要项：是否首次登录记录并绑定 Google 的 `sub`（建议是），邮箱不变但 `sub` 变化时拒绝。

## 13. 参考

- Google OpenID Connect：https://developers.google.com/identity/openid-connect/openid-connect（已读原文）
- Google Web 服务器应用 OAuth 与重定向地址规则：https://developers.google.com/identity/protocols/oauth2/web-server（已读前 100000 字符，其余未读）
- Google 桌面应用（PKCE 说明）：https://developers.google.com/identity/protocols/oauth2/native-app（已读原文）
- Google 发布状态与测试用户：https://support.google.com/cloud/answer/15549945（已读，部分小节未含）
- Turnstile 服务端校验：https://developers.cloudflare.com/turnstile/get-started/server-side-validation/（已读原文）
- Turnstile 客户端渲染：https://developers.cloudflare.com/turnstile/get-started/client-side-rendering/（已读原文）
- Turnstile 测试密钥：https://developers.cloudflare.com/turnstile/reference/testing/（已读原文）
- 公共后缀列表：https://publicsuffix.org/list/public_suffix_list.dat（已下载并检索 `ts.net`）
