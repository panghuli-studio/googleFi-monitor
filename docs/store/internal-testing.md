# 扩展内测

> [!WARNING]
> 已过期：面向官方托管平台的内测说明。扩展构建与自建服务器的用法见仓库根目录 README。

本轮使用未打包扩展与现有后台。测试者需要 Chrome 144 或更新版本、有效 Google Fi 订阅和已登录的 Chrome 会话。Telegram 提醒还需要可从测试者电脑访问的 HTTPS 后台。

## 安装

测试包与生产包分别安装：测试包为 `extension/dist/chrome-mv3`，名称带“测试”；生产包为 `extension/dist/production/chrome-mv3`。Chrome 以不同加载路径分配不同安装 ID，扩展内部还按环境使用独立数据库键。禁止通过覆盖同一安装目录切换环境。已有生产安装可运行 `npm run build:extension:production:local -- <生产加载目录绝对路径>` 更新；同步脚本遇到环境不匹配会拒绝覆盖。

1. 开发者执行 `npm ci`、`npm --prefix web ci` 和 `npm run build:extension`。
2. 将 `extension/dist/chrome-mv3/` 整个目录交给测试者。
3. 测试者访问 `chrome://extensions`，打开开发者模式，选择“加载已解压的扩展程序”，选中该目录。
4. 每次更新覆盖同一环境的目录，并在扩展管理页面点击重新加载。扩展内数据按安装保存，卸载前先确认数据处理需求。

### 已安装扩展的更新目录

先在 `chrome://extensions` 的扩展详情中核对“加载来源”，不要把工作树的构建目录当成 Chrome 当前目录。不同工作树即使版本号相同，也可能是不同构建。

如果 Chrome 加载的是另一个目录，从已验证构建所在的工作树执行：

```sh
npm run build:extension:local -- /Chrome实际加载的绝对目录
```

命令先从当前工作树构建，再核对扩展名称、备份旧运行包、复制构建并逐文件校验；不操作浏览器数据库或安装 ID。随后重新加载原扩展并刷新设置页，亲眼确认新入口出现。无需卸载重装。

商店 ZIP 可解压成目录后按同样步骤加载。它是运行包，未包含真实 Google 会话、生产数据库或测试样本数据。

## 内网后台

后台地址须从测试者 Chrome 可达，并通过扩展的 HTTPS 校验。加入后台所在的 Tailscale 网络后，使用该网络里的 HTTPS 域名。只可访问内网的地址适用于内测，正式商店隐私政策应有无需登录即可访问的公开地址。

测试者用受邀的 Google 账号登录测试后台网站，在网站里选择官方机器人或自己的机器人；再在扩展概览页头打开托管开关并点击「连接」，在自动打开的网页核对 4 位代码并确认。

官方平台按用户隔离数据，各测试者只能看到自己的卡片与联系人；未加入白名单的邮箱无法登录。

## 验收记录

每次记录 Chrome 版本、扩展版本、测试时间和结果。反馈放目标代码仓库的 Issue，截图先脱敏。

- 首次未登录提示、官网登录返回、账号和卡片自动识别。
- 弹窗显示缓存，刷新成功后更新时间，离线时保留旧读数并明确失败。
- 概览查看用量、折叠账号、修改限额及提醒比例，刷新后核对保存结果。
- 自定义采集间隔（1–1440 整数分钟）保存并生效。
- 账号编辑中设置套餐流量，确认周期比例；清空后回退为各卡限额合计。
- FAQ、键盘提示和条目深链接可用。
- 联系人添加和昵称编辑，副卡可分配给主卡联系人。
- 网站确认配对、邀请确认、Telegram 查询及阈值提醒；托管开启后扩展显示服务器数据，关闭后恢复本机采集。
- Chrome 重启后本机数据恢复，深浅主题、窄屏和键盘操作可用。
- 确认断开操作的占位提示与当前能力一致。

真实 Google Fi 读取和 Telegram 发消息需使用测试者明确同意的账号与接收人。将失败现象、时间、页面提示写进 Issue，凭据留在各自受控环境。

## 公开隐私政策发布

`docs/store/privacy.md` 是唯一文案来源，`web/src/app/privacy/page.tsx` 构建为 `/privacy` 静态页面（导出文件是 `privacy.html`）。平台 `serve-platform` 已同时提供 `/privacy` 与 `/privacy.html`（#99）。提交用地址与 `deploy/store-public` 的取舍见 `CHROMEWEBSTORE.md`，下面的独立发布目录只作应急。生成独立发布目录：

```sh
npm --prefix web run build
node scripts/prepare-store-public.mjs
```

`deploy/store-public/wrangler.jsonc` 准备了仅含政策和样式资源的独立静态站点，拟用 `googlefi.panghuli.tech`。发布前需要项目负责人确认正文和域名；不得把完整管理站点或服务端 API 放入这份公开发布目录。该站点不提供后台管理能力，正式托管登录上线时再迁移域名。

公开联系邮箱使用 `googlefi@panghuli.tech`，由域名既有 Cloudflare Email Routing 转发到运营者管理邮箱；已收到转发的商店验证邮件并完成验证。

## 两个构建

```sh
npm run build:extension
npm run build:extension:production
node scripts/check-extension-environments.mjs
```

前者用于现有内网测试后台；后者用于官方托管生产域名。官方配对表单只允许输入配对码，后台地址随构建固定；服务器返回的环境不匹配时配对停止。原有未分环境数据库仅在测试后台地址匹配时迁移至测试存储，生产安装始终使用独立存储。

平台验收先用两个白名单用户分别登录、连接各自 Fi 和 Telegram，确认互相不可见；分别在网站确认连接同环境插件。官方机器人与自配机器人各验证一次，切换后重新绑定联系人。真实 Google、Turnstile 和 Telegram 联调需要环境凭据和用户本人参与。
