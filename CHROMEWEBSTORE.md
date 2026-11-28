# Chrome Web Store — Google Fi Monitor

Last Updated: 2026-11-27

## Store Listing

Extension Name: Google Fi Monitor

Short Description: 查看 Google Fi 每张卡的流量，管理联系人和 Telegram 用量提醒。

Detailed Description: 在本机查看 Google Fi 主卡与副卡的账期用量、每日趋势及采集状态。为每张卡设置流量限额和提醒阈值，邀请联系人接收 Telegram 通知，查看事件记录。弹窗快速查看，独立设置页管理全部配置，支持深浅主题。Chrome 运行时定时采集，Fi 页面无需保持打开。自动下线功能尚未上线。

Category: Productivity

Single Purpose: 本机 Google Fi 用量监控与联系人提醒。

Primary Language: 中文

## Graphics & Assets

界面已改版，需要重新制作商店截图与图标。尚未准备正式商店素材，不发布。

## Permissions Justification

生产清单位于 `extension/wxt.config.ts`，生产构建产物 `extension/dist/production/chrome-mv3/manifest.json`（`npm run build:extension:production`）；测试包为 `extension/dist/chrome-mv3`，名称带“测试”。

| Permission | Type | Justification |
|---|---|---|
| alarms | permissions | Schedule each account independently at its selected 15/30/60/360-minute interval (or disable automatic reads), and poll the user’s own Telegram bot for private invitation bindings and usage commands while Chrome is running. |
| notifications | permissions | Show a desktop notification when a card reaches its warning threshold or limit, or when monitoring needs attention (for example the Google sign-in expired). Each card, billing cycle and level notifies once. |
| https://fi.google.com/* | host_permissions | Read the signed-in Google Fi account page to obtain the user's device list, billing cycle and usage. Requests do not change the Fi account. |
| https://api.telegram.org/* | host_permissions | Verify the user-provided bot token, receive private invitation and usage commands, send authorized usage alerts, and maintain that bot’s command menus directly with Telegram. The token is stored only on the user’s device and is never sent to a hosting platform. |
| https://*/* | optional_host_permissions | Allow the user to connect their own HTTPS backend. At pairing, request access only to the exact backend origin they enter, to synchronize authorized usage summaries and contact bindings and queue reminders. No other website access is granted by default. |

不申请 tabs、cookies 或下载权限。可选 HTTPS 来源模式用于用户自建后台，连接时只申请用户输入的具体来源；不默认获得所有网站访问权。打开设置与 Fi 页面不需要读取其他标签页。IndexedDB 不需要 storage 权限。

首次连接时，利用现有 Fi 网站权限查询已打开的账户页，取得账号序号，并携带 Chrome 管理的会话校验账户页；校验成功后复用同一份页面同步卡片和用量，无需先从插件发起登录或手动扫描。遵守账号的自动扫描开关及手动删除记录。无 Fi 标签页时检查已登记账号，初次使用则检查默认账号。已连接账号仅在其自动更新到期时读取；关闭自动更新仍可手动刷新该账号，打开弹窗不绕过间隔或关闭状态。托管模式暂停所有本机 Fi 读取并移除采集闹钟。网络异常不当作退出登录，不新增权限。

`extension-spike/` 是单独的诊断扩展，额外使用 storage 保存样本，并声明 devtools_page 观察指定 Fi 数据响应。诊断工具不打包进本版，不作为生产权限申请理由。

## Privacy & Data Use

账户页仅在后台解析，不保存原始 HTML。配置、用量历史、联系人、接收进度和待发消息保存在本扩展的本机数据库中。独立模式不需要后台：用户提供自己的机器人 token，本机验证和保存后直接与 Telegram 通信。token 仅用于 Telegram 请求认证，不发送到托管平台，不在界面、日志或配置导出中回显。Google 登录由 Chrome 管理，扩展不导出或保存 Cookie。

向 Google Fi 发账户页读取请求；向 Telegram 发送获准联系人有权查看的卡片名称、用量、账期、采集时间、提醒及命令回复，并接收邀请、私聊标识和 Telegram 返回的用户名。群聊不兑换邀请，未获邀私聊不能查询用量。关闭通知保留本机联系人和 token，但停止轮询和发送；更换机器人清空旧绑定、邀请及待发消息。托管开启后，本机停止采集和机器人任务，平台使用它自己的机器人配置；用户本机 token 不上传。不使用分析、广告或追踪服务。

## Privacy Policy

隐私政策草稿位于 `docs/privacy-policy.md`，尚未公开部署。正式提交前需提供公开政策链接。

## Distribution

仅本地未打包开发版本。最低 Chrome 144。

## Developer Info

发布者信息尚未准备。

后台连接界面与配对说明需要更新商店截图。

流量更新间隔支持自定义整数分钟（范围 1–1440 分钟），设置页截图需同步更新。

Telegram 连接弹窗仅在基本设置中打开，只显示 Telegram 连接内容；未配对不隐藏账号和卡片列表。在概览管理 Fi 账号与卡片，点击卡名编辑限额、提醒和联系人。连接状态按钮显示在概览；确认断开后仅提示“断开连接功能待实现”，不请求断开接口，不更改卡片状态。主卡行不显示连接按钮。相关截图需同步更新。

## Version History

| Version | Date | Changes | Status |
|---|---|---|---|
| 0.1.0 | 2026-11-27 | 独立模式直接连接用户自己的 Telegram 机器人，支持持久化邀请、命令与通知队列；新增 api.telegram.org 精准权限； 支持新账期仅返回已上报日期，区分累计摘要与本期用量，避免已登录账号被误报校验失败； 完整本机监控、联系人、提醒、配置历史及新弹窗和设置页；在概览管理账号与卡片 | 本地开发，未发布 |
| 0.0.1 | 2026-11-25 | 独立采样与诊断工具 | 诊断历史版本 |

## Review Notes

扩展只执行打包的本地代码。`wasm-unsafe-eval` 仅用于运行本地 SQLite WebAssembly，不允许普通 eval、远程代码或内联脚本。无需保持 Fi 页面打开；浏览器退出、休眠或网络中断会延后采集。

2026-11-26 已在独立 Chromium 中验证脱敏四卡账期切换，并在用户 Chrome 中确认真实四卡恢复采集。真实 Telegram 流程仍需验证；采集验证不能代替该步骤。正式发布前仍需素材、隐私政策及审核。

本轮交互：弹窗先显示本机缓存后后台刷新；卡片名称只从 Fi 同步；账号配置回车保存后失焦；联系人与 Telegram 状态入口合并。连接状态与自动下线配置分开，断开动作要求确认，真实 Fi 断开接口未验证时不会宣称执行成功。

选项页与弹窗图标使用统一悬浮提示；FAQ 页面支持图标说明、常见问题及条目深链接。套餐流量可在账号名旁铅笔中设置，未设置则按各卡限额合计显示周期比例。未新增权限；商店素材须按本版本重新生成。

## 插件界面验收

插件按 `docs/design/mockups/hosted/ext.html` 实现四项文字导航和概览页头设置。生产与测试包的官方后台地址及本地数据库分开，生产产物不含测试内网地址。自建 HTTPS 后台仍保留选择入口，不新增默认网站权限。网页确认托管、完整平台 API 与独立通知传输需相应后续变更完成；本草稿不能上传商店，不能声称已支持完整托管。详见 `docs/plugin-approved-ui.md`。
