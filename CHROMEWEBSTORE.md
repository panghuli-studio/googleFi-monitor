# Chrome Web Store — Usage Monitor for Google Fi™

Last Updated: 2026-12-01

本文是上架资料草稿，对应自建版：扩展单独使用，或连接用户自己部署的服务器。没有官方托管。需要发布者决定的事项见“提交前需发布者决定”。

## Store Listing

Extension Name: Usage Monitor for Google Fi™（Google 品牌规定不允许直接用其商标作扩展名）

Category: Productivity

Primary Language: 中文（另附英文）

Single Purpose（中文）: 监控 Google Fi 各张卡的流量用量，并通过 Telegram 向联系人发送用量提醒。

Single Purpose (English): Monitor Google Fi data usage per SIM and send usage alerts to contacts through Telegram.

### 中文

Short Description: 监控 Google Fi 主卡与副卡的流量，到阈值时用你自己的 Telegram 机器人通知；可连接自建服务器。

Detailed Description:

帮你盯住 Google Fi 主卡和副卡（data-only SIM）的流量。

- 逐卡查看本账期用量、账期起止和每日趋势
- 为每张卡设置限额和提醒阈值，到达时通过 Telegram 通知对应联系人
- 提醒记录：阈值、限额、登录失效和新账期
- 本机模式：在 Chrome 中读取你已登录的 Google Fi 账户页，数据留在本机
- 可选连接你自己部署的服务器，Chrome 关着也持续监控
- 支持深色和浅色主题

开发者不运营任何服务器，不接收你的数据。支持二次确认后手动断开指定副卡；主卡不可断开，自动断开尚未上线。本扩展与 Google 无关联；Google Fi 是 Google LLC 的商标。界面目前只有中文。

### English

Short Description: Track Google Fi data usage per SIM and get alerts through your own Telegram bot. Optionally use your own server.

Detailed Description:

Keep an eye on the data usage of your Google Fi primary line and data-only SIMs.

- Usage for the current cycle, cycle dates and daily trend for each SIM
- A data limit and warning threshold per SIM, with Telegram alerts to the assigned contact
- An alert log for thresholds, limits, sign-in problems and new cycles
- Local mode reads your Google Fi account page in the Chrome you are signed in to; data stays on your computer
- Optionally connect a server you run yourself to keep monitoring while Chrome is closed
- Light and dark themes

The developer runs no server and receives no data. Manual data-only SIM disconnection requires explicit confirmation. Main lines cannot be disconnected, and automatic disconnection is unavailable. Not affiliated with Google; Google Fi is a trademark of Google LLC. The interface is Chinese only for now.

## Graphics & Assets

素材位于 `docs/store/assets/`。截图均为 1280×800，拍自生产构建的扩展设置页，数据全部是虚构示例（不含真实账号、号码、设备、Telegram 用户或域名）。`npm run store:screenshots` 先构建生产包，再运行 `scripts/store-screenshots.mjs` 重新生成，界面改动后重跑即可。

| 文件 | 内容 |
|---|---|
| `overview.png` | 概览：逐卡用量、限额与提醒阈值、联系人、Telegram 通知已开启 |
| `overview-dark.png` | 概览的深色主题 |
| `contacts.png` | 联系人：Telegram 用户名与各自负责的卡 |
| `events.png` | 提醒记录：阈值、限额、登录失效与恢复、新账期 |
| `hosting.png` | 连接自建服务器：在服务器网页上核对 4 位代码 |

| `marquee-1400x560.png` | 大型宣传图：扩展图标、产品名 Usage Monitor for Google Fi™、一句话卖点和示意用量条 |
| `promo-small-440x280.png` | 小型宣传图：扩展图标、产品名（两行）和一句话卖点 |

图标可沿用。两张宣传图由 `npm run store:promo`（`scripts/store-promo.mjs`）用 Playwright 渲染 HTML 生成，不需要构建扩展；改名或改文案时改脚本后重跑。按 Chrome 品牌规定，产品名带 ™，图上不出现 Google 的 logo 或仿冒 Google 的视觉。脚本发现文字贴边或超出画布时报错退出；字体取系统字体（macOS 上为 PingFang SC 与系统西文字体），换系统生成时字形会略有不同，生成后逐张看图。

## Permissions Justification

生产清单由 `extension/wxt.config.ts` 生成：`permissions` 为 `alarms`、`notifications`；`host_permissions` 为 `https://fi.google.com/*`、`https://api.telegram.org/*`；`optional_host_permissions` 为 `https://*/*`、`http://*/*`；包内不含任何服务器地址（`scripts/check-extension-environments.mjs` 检查）。测试包为 `extension/dist/chrome-mv3`，名称带“测试”，不上架。

| Permission | Type | Justification |
|---|---|---|
| alarms | permissions | Schedule each account independently at its selected 15/30/60/360-minute interval (or disable automatic reads), poll the user's own Telegram bot for private invitation bindings and usage commands in local mode, and refresh the read-only usage snapshot from the user's own server in hosted mode, while Chrome is running. |
| notifications | permissions | Show a desktop notification when a card reaches its warning threshold or limit, or when monitoring needs attention (for example the Google sign-in expired). Each card, billing cycle and level notifies once. Used in local mode. |
| https://fi.google.com/* | host_permissions | Read the signed-in Google Fi account page to obtain the user's device list, billing cycle and usage. Read-only collection does not change the account. An explicitly confirmed manual data-only SIM disconnect also sends the selected device's authenticated action to Google Fi and verifies the resulting account page. Main lines are refused and automatic disconnect remains unavailable. Hosted mode stops local reads and actions. |
| https://api.telegram.org/* | host_permissions | In local mode, verify the user-provided bot token, receive private invitation and usage commands, send authorized usage alerts, and maintain that bot's command menus directly with Telegram. The token is stored only on the user's device and is never sent to the developer. |
| https://*/*, http://*/* | optional_host_permissions | Users run their own server, so its address is not known at build time. Nothing is granted at install. When the user types a server address and clicks Connect, Chrome prompts for that one host only. Plain http is accepted by the extension only for localhost, LAN and tailnet addresses. |

不申请 tabs、cookies 或下载权限。不默认获得所有网站访问权。IndexedDB 不需要 storage 权限。

首次连接 Google Fi 时，利用现有 Fi 网站权限查询已打开的账户页，取得账号序号，并携带 Chrome 管理的会话校验账户页；校验成功后复用同一份页面同步卡片和用量。状态正常的账号仅在其自动更新到期时读取，记录为登录失效或从未校验过的账号在打开弹窗或设置页时重新读取一次；全新安装且没有可用的已打开账户页时，依次试账号序号 0–4，直到读到 Fi 账号、发现未登录或网络不通；关闭自动更新仍可手动刷新该账号，打开弹窗不绕过间隔或关闭状态。托管模式暂停所有本机 Fi 读取并移除采集闹钟。网络异常不当作退出登录。

`extension-spike/` 是单独的诊断扩展，额外使用 storage 保存样本，并声明 devtools_page 观察指定 Fi 数据响应。诊断工具不打包进本版，不作为生产权限申请理由。

## Privacy & Data Use

本机模式：账户页仅在后台解析，不保存原始 HTML。配置、用量历史、联系人、接收进度和待发消息保存在本扩展的本机数据库中。用户提供自己的机器人 token，本机验证和保存后直接与 Telegram 通信，token 只保存在本机，不发送给开发者，不在界面、日志或配置导出中回显。Google 登录由 Chrome 管理，扩展不导出或保存 Cookie。

连接自建服务器：用户开启托管并在服务器网页确认后，扩展停止本机采集，只读取并缓存服务器的用量快照；数据在用户自己的服务器上，见隐私政策。

向 Google Fi 发账户页读取请求；向 Telegram 发送获准联系人有权查看的卡片名称、用量、账期、采集时间、提醒及命令回复，并接收邀请、私聊标识和 Telegram 返回的用户名。群聊不兑换邀请，未获邀私聊不能查询用量。不使用分析、广告或追踪服务。

## Privacy Policy

隐私政策位于 `docs/store/privacy.md`，是唯一文案来源。公开网址：`https://googlefi.panghuli.tech/privacy`，由 Worker `googlefi-monitor-policy` 以静态资源提供（配置见 `deploy/store-public/wrangler.jsonc`）。

更新步骤：`npm --prefix web run build`，再 `node scripts/prepare-store-public.mjs`，生成自包含的单文件 `.scratch/store-public/privacy.html`（内联裁剪后的 CSS，只保留主题脚本，约 30 KB），然后通过 Cloudflare API 的 Workers 静态资源直传（assets-upload-session → assets/upload → 更新脚本）发布 `privacy.html` 与同内容的 `index.html`。发布后核对 `/privacy` 返回 200、标题为当前产品名。

## Distribution

最低 Chrome 144。商店可见性和投放区域见“提交前需发布者决定”。运行 `npm --workspace extension run zip`，由 WXT 0.21.5 生成 `extension/dist/googlefi-monitor-extension-0.1.0-chrome-production.zip`，压缩包根目录包含 `manifest.json`，只有扩展运行文件（脚本、样式、页面、图标、SQLite WebAssembly、`hosting-environment.json`）。压缩包不提交进仓库；提交用的包应在最终合并提交上重新构建，并记录路径与 sha256。

## Developer Info

商店发布者显示名为 `panghuli-studio`，公开联系邮箱 `googlefi@panghuli.tech`（见“发布者联系信息”）。可见性与投放区域见“提交前需发布者决定”。

## Version History

| Version | Date | Changes | Status |
|---|---|---|---|
| 0.1.0 | 2026-11-29 | 本机监控、联系人、提醒与 Telegram；可连接自建服务器（网页确认配对、只读快照、离线缓存）；扩展包不含任何服务器地址 | 本地开发，未发布 |
| 0.0.1 | 2026-11-25 | 独立采样与诊断工具 | 诊断历史版本 |

## Review Notes

扩展只执行打包的本地代码。`wasm-unsafe-eval` 仅用于运行本地 SQLite WebAssembly，不允许普通 eval、远程代码或内联脚本。无需保持 Fi 页面打开；浏览器退出、休眠或网络中断会延后本机采集，连接服务器后采集由服务器完成。

2026-11-26 已在独立 Chromium 中验证脱敏四卡账期切换，并在用户 Chrome 中确认真实四卡恢复采集。真实 Telegram 流程与真实自建服务器联调仍需验证；采集验证不能代替该步骤。审核说明见 `docs/store/reviewer-instructions.md`。

## 数据使用披露填写依据

开发者不接收任何数据；下表按扩展在用户设备上的处理填写，提交前与后台表单逐项核对。

| 数据类别 | 是否处理 | 实际行为 |
|---|---|---|
| 个人身份信息 | 是 | 联系人昵称、Telegram 用户名与聊天标识，保存在本机 |
| 身份验证信息 | 是 | 用户的 Telegram 机器人 token、连接自建服务器的配对凭据，保存在本机；不读取 Google 密码或 Cookie |
| 网站内容 | 是 | 解析 Google Fi 账户页的卡片名称、设备标识、账期和用量；原始页面不保存 |
| 个人通信 | 是 | 通过用户的 Telegram 机器人处理邀请、用量查询和提醒 |
| 位置、健康、财务与支付、网页浏览记录、用户活动 | 否 | 不采集；没有分析或跟踪 |

三项声明（不出售给第三方、不用于与单一用途无关的目的、不用于信用评估或借贷）均可如实勾选。

## 提交前需发布者决定

| 事项 | 说明 |
|---|---|
| 可见性 | 建议首次提交选“不公开”（Unlisted），并关闭审核通过后自动发布 |
| 审核测试账号 | 需要有效 Google Fi 订阅；不要提供个人账号 |
| 源码公开时间 | 仓库公开前，用户拿不到自建服务器（#105） |

## 提交前剩余工作

- 在实际安装的 Chrome 中验收，含服务器地址授权弹窗。
- 用最终合并提交重新构建并打包：`npm --workspace extension run zip`。
- 登录开发者后台上传、填写权限理由与数据披露、提交审核；上传和提交由发布者本人操作。

官方依据：[发布](https://developer.chrome.com/docs/webstore/publish)、[审核流程](https://developer.chrome.com/docs/webstore/review-process)、[品牌规定](https://developer.chrome.com/docs/webstore/branding)、[用户数据政策](https://developer.chrome.com/docs/webstore/program-policies/user-data-faq)。

## 发布者联系信息

商店当前发布者显示名为 `panghuli-studio`。公开联系邮箱 `googlefi@panghuli.tech` 已在商店验证，Cloudflare Email Routing 转发到运营者的管理邮箱。开发者登录账号与公开邮箱独立。邮件规则名为 `Google Fi Monitor contact alias`，域名沿用既有 MX，不更换域名邮件服务。
