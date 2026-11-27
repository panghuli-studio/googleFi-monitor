# 托管平台接口

平台入口为 `serve-platform`，复用现有 Hono、SQLite、Service 和 grammY。`serve` 保留为受控网络的单用户工具，不用于官方平台部署。正式入口的所有 `/api/*` 都先校验会话与当前白名单，只有 `/api/auth/*` 由认证库处理。未登录的网页静态资源不包含用户数据。

## 用户与环境

- `/platform/status`：公开认证配置状态与当前会话，协议由认证模块定义。
- `/platform/me`：当前登录用户 `{id,email,admin}`，无会话返回 401。
- `/platform/allowlist`：管理员 GET 返回 `{entries}`，POST `{email}` 新增普通成员；DELETE `/platform/allowlist/:email` 删除成员。写请求要求当前环境的同源 Origin。
- `/relay/environment`：公开 `{environment:'test'|'production',label,origin}`。插件先验证此信息，再发配对码；所有其他 `/relay/*` 请求要求 `x-googlefi-environment` 与后台一致。

平台从会话的稳定用户 ID 分配随机租户标识，客户端请求不能指定管理租户。每人独立 SQLite 文件、采集锁、Google 会话和机器人设置。数据位于 `PLATFORM_DATA_ROOT/<environment>/tenants/<随机标识>`；目录带环境标记，错误挂载时拒绝启动。Google 会话和自配机器人密钥使用 AES-256-GCM 保存，按环境和租户派生密钥；AAD 绑定租户及字段。

## 配对与邀请

管理员页面的配对码和配对后插件凭据以随机租户标识加 `.` 前缀。平台按此前缀选择用户数据库，然后仍由原 relay 的一次性配对码、凭据散列进行校验。前缀只用于路由，不构成授权；更换前缀不能取得他人的数据。移出白名单立即拒绝 relay 请求。

官方机器人的邀请 `start` 参数加随机租户标识与 `_` 前缀，最长 59 个字符，低于 Telegram 的 64 字符限制。官方机器人只有一个轮询消费者，邀请绑定及 `/usage` 在每次消息处理时重新检查白名单和联系人授权。自配机器人仅轮询所属用户数据库。

## 机器人选择

`GET /api/platform/bot`：

```json
{"mode":"official","officialAvailable":true,"officialBotUsername":"example_bot","botUsername":"example_bot","configured":true}
```

`PUT /api/platform/bot` 接受 `{"mode":"official"}` 或 `{"mode":"custom","token":"..."}`。自配 token 先向 Telegram 校验，再用散列唯一占用；不允许使用平台官方 token 或其他租户已经占用的 token。更换机器人会撤销该用户原联系人绑定、未使用邀请和待发消息，用户需重新邀请；保存同一模式及同一 token 不改变绑定。接口不返回任何完整 token。

默认官方 bot 的真实凭据仅存于平台环境配置；租户库只保存内部标记。原 `/api/telegram/token` 在平台入口不可调用，避免绕过模式和占用校验。

## Google 登录窗口

每人独立 noVNC 会话。Xvfb 通过原生 `-displayfd` 分配空闲显示会话并报告就绪，Firefox 和 x11vnc 仅使用该结果；不随机选择可能冲突的显示号。运行中的登录窗口绑定发起它的应用会话 ID，同一用户的其他登录会话也不能接管。HTTP 登录管理操作和 WebSocket 升级均校验当前用户、白名单、环境 Origin 和发起会话。开始、完成和取消窗口仅接受 POST，并按租户串行执行；同会话并发开始复用一个窗口，其他会话不能替换正在启动的窗口。

平台跟踪已建立的远程连接，并直接查询 Better Auth 的真实 SQLite 会话及其过期时间。退出或删除白名单成员时先切断失效会话的远程连接，再关闭 Firefox；即使窗口操作尚未结束也先切断连接，未完成的启动在返回前再次校验身份并清理。后台每 5 秒复核会话与白名单，关闭过期窗口及连接；收到连接数据时也复核权限。白名单撤销后 API、relay、采集和发送立即拒绝，自配机器人在后台复核时停止。

## 发布前提

测试环境和生产环境使用独立数据卷、加密密钥、会话密钥、OAuth 回跳配置及 Telegram 凭据。不得让两个部署轮询同一个 bot。现有单用户数据库不会自动归属于某个新登录用户，迁移应明确所有者、先备份并单独验收。

显示会话分配依据：[Xserver 官方手册](https://manpages.debian.org/trixie/xserver-common/Xserver.1.en.html)。
