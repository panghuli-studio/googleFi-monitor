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

素材位于 `docs/store/assets/`。运行 `node server/test/store-assets.mjs` 可用脱敏样本重建四张真实选项页截图，尺寸为 1280×800。复用扩展已有的 128×128 图标。

| 文件 | 内容 |
|---|---|
| overview.png | 账号及卡片概览 |
| contacts.png | 联系人管理 |
| settings.png | 基本设置 |
| faq.png | 图标说明与常见问题 |
| icon-128.png | 商店图标 |

截图中的账号与联系人均为测试样本，提交时在截图说明中注明。界面调整后重新生成并检查。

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

隐私政策草稿位于 `docs/store/privacy.md`。计划地址为 https://googlefi.panghuli.tech/privacy，用户确认网站尚未上线，该地址尚不能用于提交。草稿中的运营者和公开联系邮箱需要补齐。

## Distribution

最低 Chrome 144。商店可见性和投放区域待发布者确认。运行 `npm --workspace extension run zip`，由现有 WXT 0.21.5 生成 `extension/dist/googlefi-monitor-extension-0.1.0-chrome-production.zip`。压缩包根目录包含 manifest.json，仅包含扩展运行文件。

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
## 数据使用披露填写依据

商店的“收集或使用用户数据”选择“是”，本机处理也需要如实说明。以下按当前代码整理，提交前逐项与后台表单核对。

| 数据类别 | 使用情况及用途 |
|---|---|
| 个人身份信息 | 账号标识、联系人昵称、Telegram 用户名与 ID，用于监控分组和通知绑定 |
| 身份验证信息 | Chrome 携带 Google 会话进行读取；本机保存后台配对凭据，后台校验凭据 |
| 网站内容 | 解析 Google Fi 账户页的卡片和用量；摘要发往用户指定后台 |
| 个人通信 | 后台与 Telegram 处理邀请确认、用量查询和提醒消息 |
| 健康、财务支付、位置、一般浏览历史 | 当前功能未主动采集这些类别 |
| 用户活动 | 当前功能无广告、点击跟踪或分析服务 |

认证请求、账户页解析、后台同步及 Telegram 处理方式见隐私政策草稿。不要将“没有分析统计”填成“完全不处理用户数据”。数据不出售、不用于无关目的、不用于信用评估或借贷的三项声明，须由实际发布者核对并确认。

## 提交前剩余工作

- 登录 https://chrome.google.com/webstore/devconsole 核实发布者账号。出现注册页面时，由账号所有者完成协议、注册费用和所需身份验证。
- 补齐发布者名称、公开联系邮箱、可见性和投放区域。
- 将隐私政策补齐后发布到公开 HTTPS 地址，核实无需登录即可读取。
- 提供审核人员可执行的 Google Fi 登录与 Telegram 后台测试方式，参考 `docs/store/reviewer-instructions.md`。真实账户凭据通过商店受控审核字段交付。
- 在用户真实 Chrome 和真实 Google Fi 账号中做最终验收，确认当前 Google Fi 页面可读取，Telegram 邀请、查询、通知可用。
- 上传 ZIP、图标与截图，填写权限理由、数据披露和隐私政策链接，核对后提交审核。
- 当前版本 0.1.0 按首次上架准备。若商店已有同版本项目，先核对该项目再递增版本重建。

官方依据为 [首次发布](https://developer.chrome.com/docs/webstore/publish)、[图片要求](https://developer.chrome.com/docs/webstore/images)、[开发者注册](https://developer.chrome.com/docs/webstore/register/)及[用户数据政策](https://developer.chrome.com/docs/webstore/program-policies/user-data-faq)。审核结果由 Google 决定。

## 发布者联系信息

商店当前发布者显示名为 `panghuli-studio`。公开联系邮箱 `googlefi@panghuli.tech` 已在商店验证，Cloudflare Email Routing 转发到运营者的管理邮箱。开发者登录账号与公开邮箱独立。邮件规则名为 `Google Fi Monitor contact alias`，域名沿用既有 MX，不更换域名邮件服务。

## 本地验收期间

发布前必须完成本地验收、确认 CI 全部通过，并由发布者明确确认，之后才能上传安装包、提交审核或发布扩展与公开站点。安装包、截图、隐私政策和发布配置可提前在本地准备。

卡片告警开启时显示绿色铃铛，关闭时显示灰色划线铃铛；权限未变更。

## 扩展托管接入（本地验收）

基本设置可复用已配对后台开启托管，展示服务器的卡片、账期、每日用量及采集时间。启用后停止本机采集和本机告警，离线缓存与本机历史分开；关闭恢复本机设置。后台保管独立登录的 Google 会话，扩展不上传 Chrome Cookie。托管状态通过现有 HTTPS 可选主机权限和客户端凭据读取，没有新增权限。`alarms` 用于周期同步和恢复本机调度，`notifications` 仍仅用于本机模式。需更新托管截图及隐私披露，当前不上传、不送审、不部署。

## 官方托管与环境隔离

生产扩展连接 `https://googlefi.panghuli.tech`，测试扩展连接独立内网测试后台。构建名称、输出目录、扩展存储、配对凭据和托管缓存按环境隔离；生产运行包不包含测试后台地址。配对前核对后台环境，环境不匹配时不提交配对码或凭据。

可选主机权限由任意 HTTPS 缩小为对应环境的官方后台，用于用户主动配对后同步用量、联系人和消息状态；`https://fi.google.com/*` 仍用于本机模式只读采集。没有新增 Chrome API 权限。官方平台通过 Google 登录与白名单准入，用户数据按用户隔离，默认使用官方机器人，也可在网站设置自己的机器人。

商店仅使用 production 构建和生产素材；测试版带“测试”名称与环境标签，当前不发布。生产截图需在平台联调后重新生成。

## 插件界面验收

插件按 `docs/design/mockups/hosted/ext.html` 实现四项文字导航和概览页头设置。生产与测试包的官方后台地址及本地数据库分开，生产产物不含测试内网地址。自建 HTTPS 后台仍保留选择入口，不新增默认网站权限。网页确认托管、完整平台 API 与独立通知传输需相应后续变更完成；本草稿不能上传商店，不能声称已支持完整托管。详见 `docs/plugin-approved-ui.md`。

账号自动更新关闭时使用中性色，开启后整组刷新控件使用绿色；选择间隔后菜单立即收起。更新设置页截图，不变更权限与数据用途，当前不发布。
