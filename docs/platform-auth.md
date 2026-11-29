# 平台登录与内测白名单

> [!WARNING]
> 已停用：官方托管平台于 2026-11-29 取消。本文描述仓库里尚未删除的 `serve-platform` 代码（#103 删除），不适用于自建部署。

平台使用 Better Auth 1.7.28（MIT）的 SQLite 适配、OpenID Connect（OIDC）发现和 Turnstile 插件。与现有 Node.js 26、Hono 和 better-sqlite3 共用后端底座，没有第二套会话实现。网站只允许 Google 登录，不开放密码注册。

## 配置

平台入口向 `createPlatformAuth` 传入以下配置，各环境分别保存凭据：

| 配置 | 作用 |
|---|---|
| `dataDir` | 当前环境专属数据目录；认证数据库为 `platform.sqlite` |
| `environment` | `test` 或 `production` |
| `baseURL` | 当前平台的 HTTPS 首页地址，不能带路径、账号或查询参数 |
| `adminEmails` | 初始管理员邮箱数组或逗号分隔字符串；为空时拒绝所有登录 |
| `googleClientId` / `googleClientSecret` | 对应 Google Web 应用的 OAuth 凭据，仅后端可读 |
| `secret` | 至少 32 字符的独立随机会话密钥，各环境应分别生成并保管 |
| `turnstileSiteKey` / `turnstileSecretKey` | 当前环境的验证组件公开键及后端私钥 |

入口的环境变量到参数映射以平台运行配置为准。密钥不进入扩展、网页构建或版本库；配置不齐时只返回未配置状态，不允许第一个访问者自动获得管理员权限。

Google 控制台登记精确回跳地址：

- 测试：`https://googlefi.tail000000.ts.net/api/auth/callback/google`
- 生产：`https://googlefi.panghuli.tech/api/auth/callback/google`

Turnstile 组件 action 为 `platform-login`；后端同时校验 action 与当前平台域名。组件令牌放在发起登录请求的 `x-captcha-response` 头中，失败或过期后重新获取。

## 会话与权限

会话由库签发，使用 `HttpOnly`、`Secure`、`SameSite=Lax` Cookie；名称按测试和生产环境区分，数据库也绑定环境与平台域名，启动时拒绝复用另一环境的认证库。

服务端会话默认空闲 7 天过期（有活动且达到库的每日刷新窗口时续期），从创建起最多 30 天，之后必须重新登录；两个天数由管理员在平台设置里修改（1–365 的整数，空闲天数不能超过最长天数），存放在 `platform_auth_meta`，新登录立即采用，已有会话的绝对期限立即按新值判断。平台响应层必须把 `responseHeaders(request)` 的每个 `Set-Cookie` 追加到 HTTP 响应，才能让浏览器同时得到滑动续期。退出删除服务端会话。`sessionActive(sessionId,userId)` 只读取库的真实会话、已验证邮箱和当前白名单，同时校验空闲有效期及绝对期限；托管运行层用它撤销已经建立的远程登录连接，不维护另一套会话。

用户以 Google 的稳定 `sub` 绑定账号，邮箱只用于准入。Google 邮箱必须经过验证，且每次访问业务数据和中继数据都要检查当前白名单。邮箱移出白名单时已有会话立即删除，后台采集和插件中继还须由租户运行层依据 `isAllowed(email)` 同步停用。

环境变量中的管理员始终锁定。动态白名单成员为普通用户；管理员可以增删，重复添加幂等，不能删除配置管理员或自己。白名单最多 500 名动态成员，管理端返回明确校验错误。每位成员（含配置管理员）可带昵称（最长 20 字）和 Telegram ID（5–15 位数字，可空），存放在 `platform_member_profile`，移出白名单时一并删除；另可带最多 5 个标签（每个最长 10 字，去掉前导 `#`，不能重复，按添加顺序保存），存放在 `platform_member_tag`，同样随成员删除；管理员用 `PATCH /platform/allowlist/:email` 修改（`tags` 整体替换，省略则不变），`PATCH`/`DELETE /platform/tags/:tag` 对所有成员批量改名（目标已存在返回 409）或删除标签，`GET`/`PUT /platform/settings` 读写会话天数。登录回调的拒绝原因通过 `?auth=error&error=access_denied` 区分「不在白名单」与其他失败（实测）。

Google 访问令牌、刷新令牌和 ID 令牌只参与本次身份验证，不保存到认证账号表。Google Fi 登录窗口与网站身份登录不同：Fi 会话由租户运行层独立保存，不由认证库管理。

## OIDC 校验路径

使用库的 `genericOAuth` 插件注册 Google，开启 `requireIdTokenVerification` 和默认 nonce 绑定，保留标准 `/api/auth/sign-in/social` 与 `/api/auth/callback/google` 路径。授权码、state、PKCE、nonce、签名、issuer、audience 和过期校验均由库处理。

选择这条路径的证据：对 1.7.28 原生 Google provider 的授权码回调，以测试替身返回错误 audience 的已签名 ID 令牌时仍建立了会话；该版本 provider 的 `getUserInfo` 直接解码令牌。切换 OIDC 发现模式后，同样的错误 audience、错误 issuer 和错误 nonce 均被拒绝。此项由 `server/test/platform-auth.test.ts` 回归约束，不能改为只解码令牌。

认证表 SQL 由锁定版本的 `getMigrations` 生成，随 `platform-auth-schema.ts` 版本化执行；升级认证库时重新生成并追加迁移，旧迁移保持不变。内测成员表与业务租户数据分离，平台认证模块不访问卡片、联系人或 Google Fi 会话。

## 验证边界

测试在真实 SQLite 上运行，模拟 Google 授权服务、公钥端点与 Turnstile 网络；ID 令牌使用测试 RSA 密钥签名并经过库的真实签名和声明校验。覆盖未配置、缺验证令牌、错误验证域名/action、伪造回调、错 issuer/audience/nonce、未验证邮箱、名单越权与撤销、退出、绝对过期、Cookie 续期和环境隔离。

真实 Google 客户端、真实 Turnstile 域名与真实浏览器的完整回跳，仍需部署凭据就位后在测试环境联调。测试替身通过不代表真实 Google 登录已经联调完成。
