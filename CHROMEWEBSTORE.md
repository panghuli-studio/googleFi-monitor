# Chrome Web Store — Google Fi Monitor

Last Updated: 2026-11-29

本文是上架资料草稿，对应托管版：生产包连接官方托管平台 `https://googlefi.panghuli.tech`。需要发布者本人决定的事项集中在“提交前需发布者决定”一节，其余内容均已对照代码核实。

## Store Listing

Extension Name: Google Fi Monitor

Category: Productivity

Primary Language: 中文（另附英文）

Single Purpose（中文）: 监控 Google Fi 各张卡的流量用量（在本机 Chrome 中，或通过官方托管平台代为采集），并通过 Telegram 向联系人发送用量提醒。

Single Purpose (English): Monitor Google Fi data usage per SIM — locally in Chrome, or collected by the official hosted platform — and send usage alerts to contacts through Telegram.

### 中文

Short Description: 监控 Google Fi 主卡与副卡的流量，到阈值时通过 Telegram 通知；可连接官方托管平台持续采集。

Detailed Description:

Google Fi Monitor 帮你盯住 Google Fi 主卡和副卡（data-only SIM）的流量。

- 逐卡查看本账期用量、账期起止和每日用量趋势
- 为每张卡设置流量限额和提醒阈值，到达时通过 Telegram 通知对应联系人（家人或副卡使用者）
- 提醒记录：阈值、限额、登录失效和新账期开始
- 本机模式：在 Chrome 中读取你已登录的 Google Fi 账户页，使用你自己的 Telegram 机器人
- 托管模式：连接官方托管平台后，由平台代为采集并发送提醒，不开 Chrome 也持续监控；账号、联系人和提醒记录在网站统一管理，扩展显示最近同步的用量
- 支持深色和浅色主题

说明：官方托管平台目前为内测，仅限白名单内受邀用户使用 Google 账号登录。自动下线（断开 SIM）功能尚未上线，目前只发送通知。Google Fi 和 Telegram 是第三方服务，本扩展由独立开发者提供，与它们没有隶属关系。

### English

Short Description: Track Google Fi data usage per SIM, get Telegram alerts at your limits, and optionally use the official hosted platform.

Detailed Description:

Google Fi Monitor keeps an eye on the data usage of your Google Fi primary line and data-only SIMs.

- See usage for the current billing cycle, the cycle dates and the daily trend for each SIM
- Set a data limit and a warning threshold per SIM; the contact you assign (a family member or SIM user) is notified on Telegram when it is reached
- An alert log for thresholds, limits, sign-in problems and new billing cycles
- Local mode: read your Google Fi account page in the Chrome you are already signed in to, and use your own Telegram bot
- Hosted mode: connect to the official hosted platform and it collects usage and sends alerts for you, even when Chrome is closed; manage accounts, contacts and the alert log on the website, while the extension shows the latest synced usage
- Light and dark themes

Notes: the official hosted platform is currently in closed testing and is limited to allowlisted, invited users who sign in with a Google account. Automatic or manual SIM disconnect is not available yet; the extension only sends notifications. Google Fi and Telegram are third-party services; this extension is provided by an independent developer and is not affiliated with them.

## Graphics & Assets

素材位于 `docs/store/assets/`，全部为 1280×800，使用脱敏演示数据（账号、联系人、Telegram 用户名均为虚构样本，提交时在截图说明中注明）。运行 `npm --prefix web run build && npm run build:extension:production && node server/test/store-assets.mjs` 重建；脚本只访问本机模拟接口，不访问真实 Fi、Telegram 或后台。

| 文件 | 内容 | 来源 |
|---|---|---|
| overview.png | 托管中的概览：服务器卡片与用量 | 生产版扩展设置页 |
| pairing.png | 开启托管：核对码与等待网页确认 | 生产版扩展设置页 |
| contacts.png | 联系人 | 托管网站 |
| events.png | 提醒记录 | 托管网站 |
| hosting.png | 已连接的插件 | 托管网站 |
| icon-128.png | 商店图标 | 扩展图标 |
| promo-small-440x280.png | 小宣传图 440×280 | HTML 加 headless Playwright 渲染 |
| marquee-1400x560.png | 备用大宣传图 1400×560 | 同上 |

宣传图沿用炭黑与玫红的设计变量（见 `DESIGN.md`），只含产品名和一句已有功能的描述。

截图含托管网站页面，商店对截图的要求以官方说明为准，提交前核对。

## Permissions Justification

生产清单由 `extension/wxt.config.ts` 生成。已用 `npm --workspace extension run zip` 构建生产包并解压核对：`permissions` 为 `alarms`、`notifications`；`host_permissions` 为 `https://fi.google.com/*`、`https://api.telegram.org/*`；`optional_host_permissions` 只有 `https://googlefi.panghuli.tech/*`；`hosting-environment.json` 指向生产域名；名称不带“（测试）”；包内没有 sourcemap、测试文件或密钥。测试包为 `extension/dist/chrome-mv3`，名称带“测试”，不上架。

| Permission | Type | Justification |
|---|---|---|
| alarms | permissions | Schedule each account independently at its selected 15/30/60/360-minute interval (or disable automatic reads), poll the user's own Telegram bot for private invitation bindings and usage commands in local mode, and refresh the read-only usage snapshot from the official hosted platform in hosted mode, while Chrome is running. |
| notifications | permissions | Show a desktop notification when a card reaches its warning threshold or limit, or when monitoring needs attention (for example the Google sign-in expired). Each card, billing cycle and level notifies once. Used in local mode. |
| https://fi.google.com/* | host_permissions | Read the signed-in Google Fi account page to obtain the user's device list, billing cycle and usage. Requests do not change the Fi account. Used in local mode only; hosted mode stops all local reads. |
| https://api.telegram.org/* | host_permissions | In local mode, verify the user-provided bot token, receive private invitation and usage commands, send authorized usage alerts, and maintain that bot's command menus directly with Telegram. The token is stored only on the user's device and is never sent to the hosted platform. |
| https://googlefi.panghuli.tech/* | optional_host_permissions | Requested only when the user chooses to connect the official hosted platform, to pair this device (the user confirms a 4-digit code on the website) and read the hosted usage snapshot. The origin is fixed in the build; no other website access is granted. |

不申请 tabs、cookies 或下载权限。不默认获得所有网站访问权。IndexedDB 不需要 storage 权限。

首次连接 Google Fi 时，利用现有 Fi 网站权限查询已打开的账户页，取得账号序号，并携带 Chrome 管理的会话校验账户页；校验成功后复用同一份页面同步卡片和用量。已连接账号仅在其自动更新到期时读取；关闭自动更新仍可手动刷新该账号，打开弹窗不绕过间隔或关闭状态。托管模式暂停所有本机 Fi 读取并移除采集闹钟。网络异常不当作退出登录。

`extension-spike/` 是单独的诊断扩展，额外使用 storage 保存样本，并声明 devtools_page 观察指定 Fi 数据响应。诊断工具不打包进本版，不作为生产权限申请理由。

## Privacy & Data Use

本机模式：账户页仅在后台解析，不保存原始 HTML。配置、用量历史、联系人、接收进度和待发消息保存在本扩展的本机数据库中。用户提供自己的机器人 token，本机验证和保存后直接与 Telegram 通信，token 不发送到托管平台，不在界面、日志或配置导出中回显。Google 登录由 Chrome 管理，扩展不导出或保存 Cookie。

托管模式：用户在扩展中开启托管后，扩展与官方托管平台配对（用户在网站核对 4 位代码），本机停止采集，只读取平台的用量快照并在本机缓存。平台保管该用户的 Google 登录态（用户在平台的远程浏览器里自行登录）、白名单资料、卡片与用量、联系人和 Telegram 绑定、提醒记录，由平台采集并通过官方机器人或用户自配机器人发送提醒。细节、保留期限与删除方式见隐私政策。

向 Google Fi 发账户页读取请求；向 Telegram 发送获准联系人有权查看的卡片名称、用量、账期、采集时间、提醒及命令回复，并接收邀请、私聊标识和 Telegram 返回的用户名。群聊不兑换邀请，未获邀私聊不能查询用量。不使用分析、广告或追踪服务。

## Privacy Policy

隐私政策位于 `docs/store/privacy.md`，是唯一文案来源。提交用地址：https://googlefi.panghuli.tech/privacy。平台已能提供 `/privacy`（#99），生产站点部署后才生效；部署后核实无需登录即可读取，再提交。

`deploy/store-public` 是只含隐私政策的独立 Cloudflare Worker 静态站，路由同样是 `googlefi.panghuli.tech`。评估结论：保留平台自己的 `/privacy`，不部署 `deploy/store-public`。理由：生产域名已由 Cloudflare Tunnel 指向平台，同一主机名不能同时挂 Worker 自定义域和 Tunnel；平台的 `/privacy` 与站点同源、同一份文案，无需维护第二个站点。该目录保留不删，仅在平台长期无法上线又必须先公开政策时作为应急方案（需先换一个不冲突的域名）。

## Distribution

最低 Chrome 144。商店可见性和投放区域见“提交前需发布者决定”。运行 `npm --workspace extension run zip`，由 WXT 0.21.5 生成 `extension/dist/googlefi-monitor-extension-0.1.0-chrome-production.zip`，压缩包根目录包含 `manifest.json`，只有扩展运行文件（脚本、样式、页面、图标、SQLite WebAssembly、`hosting-environment.json`）。压缩包不提交进仓库；提交用的包应在最终合并提交上重新构建，并记录路径与 sha256。

## Developer Info

商店发布者显示名为 `panghuli-studio`，公开联系邮箱 `googlefi@panghuli.tech`（见“发布者联系信息”）。可见性与投放区域见“提交前需发布者决定”。

## Version History

| Version | Date | Changes | Status |
|---|---|---|---|
| 0.1.0 | 2026-11-29 | 本机监控、联系人、提醒与 Telegram；连接官方托管平台（网站确认配对、只读快照、离线缓存）；生产与测试包按环境隔离，生产包只含官方后台地址 | 本地开发，未发布 |
| 0.0.1 | 2026-11-25 | 独立采样与诊断工具 | 诊断历史版本 |

## Review Notes

扩展只执行打包的本地代码。`wasm-unsafe-eval` 仅用于运行本地 SQLite WebAssembly，不允许普通 eval、远程代码或内联脚本。无需保持 Fi 页面打开；浏览器退出、休眠或网络中断会延后本机采集，托管模式下采集由平台完成。

2026-11-26 已在独立 Chromium 中验证脱敏四卡账期切换，并在用户 Chrome 中确认真实四卡恢复采集。真实 Telegram 流程与真实官方平台联调仍需验证；采集验证不能代替该步骤。审核说明见 `docs/store/reviewer-instructions.md`。

## 数据使用披露填写依据

商店的“收集或使用用户数据”选择“是”。以下按当前代码和文档整理，提交前逐项与后台表单核对。

| 数据类别 | 是否收集 | 实际行为 |
|---|---|---|
| 个人身份信息 | 是 | 平台登录邮箱与 Google 账号标识，认证库按 Google ID 令牌记录的姓名和头像地址；管理员可为成员填写昵称、Telegram ID；联系人昵称、Telegram 用户名与聊天标识。用于准入、监控分组和通知绑定 |
| 身份验证信息 | 是 | 平台保存用户在远程浏览器中登录得到的 Google 会话（加密保存）；自配机器人的 token（加密保存）；扩展与平台之间的配对凭据（平台只存散列）。平台代码不读取、不保存 Google 密码：登录在远程浏览器里完成，平台只读取其中 google.com 的 Cookie |
| 网站内容 | 是 | 解析 Google Fi 账户页的卡片名称、设备标识、账期和用量；原始页面不保存 |
| 个人通信 | 是 | 通过 Telegram 机器人处理邀请确认、用量查询和提醒消息 |
| 位置 | 是 | 平台会话记录创建时的 IP 地址和浏览器标识，登录限流按 IP 在数据库计数；按商店表单口径 IP 地址属于位置类别（依据：better-auth 会话创建源码写入 `ipAddress`、`userAgent`，`platform-auth.ts` 未关闭 IP 记录） |
| 健康信息、财务和支付信息、网页浏览记录 | 否 | 当前功能不采集 |
| 用户活动 | 否 | 无广告、点击跟踪或分析服务 |

保留与删除（按实际行为）：用量历史与提醒记录保留 12 个月后自动清理；其余数据保留到用户被移出白名单并申请删除为止；移出白名单本身不自动删除，用户发邮件申请后 30 天内处理。

三项声明（不出售给第三方、不用于与单一用途无关的目的、不用于信用评估或借贷）：代码中只有对 Google（`accounts.google.com`、`fi.google.com`）、Telegram 和 Cloudflare Turnstile 的网络请求，没有广告、分析、画像、信用或向其他第三方提供数据的代码，因此三项均可如实勾选。不要将“没有分析统计”填成“完全不处理用户数据”。

## 提交前需发布者决定

数据保留与删除已定并已实现；可见性与地区、审核员账号在商店后台由发布者设置，下面是推荐值。

| 事项 | 状态 | 内容与原因 |
|---|---|---|
| 数据保留期限 | 已定 | 用量历史与提醒记录保留 12 个月，之后自动清理（`server/src/retention.ts`）；其余数据保留到用户被移出白名单并申请删除为止。12 个月足够对比账期趋势，又不无限累积 |
| 删除方式与时限 | 已定 | 发邮件到 googlefi@panghuli.tech 申请，30 天内处理；移出白名单本身不自动删除。运维命令 `purge-tenant`（见 `docs/operations.md`）。30 天是常见隐私法规的响应时限，邮件渠道已存在 |
| 商店可见性与地区 | 推荐，由发布者在商店后台设置 | 可见性选“不公开”（Unlisted），地区选全部地区。平台只对白名单用户开放，不公开上架可避免无关用户安装后无法使用；地区限制没有额外保护，反而可能挡住境外的受邀用户 |
| 审核员的 Google Fi 测试账号 | 推荐，由发布者在商店后台受控字段设置 | 准备一个专用 Google 账号，有 Google Fi 订阅，加入白名单，仅在受控字段提供；审核结束后移出白名单、用 `purge-tenant` 清除并更换密码。审核需要真实订阅和登录态，专用账号避免暴露个人数据 |

## 提交前剩余工作

- 登录 https://chrome.google.com/webstore/devconsole 核实发布者账号。出现注册页面时，由账号所有者完成协议、注册费用和所需身份验证。
- 决定上节的事项；生产站点部署后，核实 https://googlefi.panghuli.tech/privacy 无需登录即可读取。
- 在商店后台受控字段中提供审核员的 Google Fi 与白名单账号及说明，见 `docs/store/reviewer-instructions.md`。
- 在用户真实 Chrome 和真实 Google Fi 账号中做最终验收，确认 Fi 页面可读取、Telegram 邀请与通知可用、官方平台配对与托管可用。
- 上传 ZIP、图标与截图，填写权限理由、数据披露和隐私政策链接，核对后提交审核。
- 当前版本 0.1.0 按首次上架准备。若商店已有同版本项目，先核对该项目再递增版本重建。
- 发布前必须完成本地验收、确认 CI 全部通过，并由发布者明确确认，之后才能上传安装包、提交审核或发布扩展与公开站点。

官方依据为 [首次发布](https://developer.chrome.com/docs/webstore/publish)、[图片要求](https://developer.chrome.com/docs/webstore/images)、[开发者注册](https://developer.chrome.com/docs/webstore/register/)及[用户数据政策](https://developer.chrome.com/docs/webstore/program-policies/user-data-faq)。审核结果由 Google 决定。

## 发布者联系信息

商店当前发布者显示名为 `panghuli-studio`。公开联系邮箱 `googlefi@panghuli.tech` 已在商店验证，Cloudflare Email Routing 转发到运营者的管理邮箱。开发者登录账号与公开邮箱独立。邮件规则名为 `Google Fi Monitor contact alias`，域名沿用既有 MX，不更换域名邮件服务。

## 环境隔离

生产扩展连接 `https://googlefi.panghuli.tech`，测试扩展连接独立内网测试后台。构建名称、输出目录、扩展存储、配对凭据和托管缓存按环境隔离；生产运行包不包含测试后台地址。配对前核对后台环境，环境不匹配时不提交配对码或凭据。商店只使用 production 构建和生产素材。详见 `docs/extension-ui.md`。
