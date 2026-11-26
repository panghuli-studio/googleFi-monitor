# Google Fi Monitor 扩展

打开弹窗会先检查浏览器已有的 Google Fi 会话，并利用这次读取的账户页自动同步卡片和用量，无需再点扫描。遵守各账号的自动扫描开关，已手动删除的卡不会重新加入。已打开的 Fi 账户页可帮助识别非默认账号，无需重复发起登录；检查完成前显示加载状态。已知账号的 Fi 页面可以关闭，网络异常时显示重试而不误报退出登录。初次连接非默认账号时，先打开该账号的 Fi 账户页。

本机 Chrome 扩展，支持逐卡用量、每日用量图、主副卡联系人、一次性邀请、Telegram 提醒、桌面通知（每张卡、每个账期、每个级别一次，需要 `notifications` 权限）、限额与阈值、事件记录、采集间隔设置。首次配置向导保留；自动下线仍未上线。

## 构建与加载

要求 Node.js 26 与 Chrome 144 或更新版本。

```bash
npm ci
npm --prefix web ci
npm run build:extension
```

在 Chrome 扩展管理页开启开发者模式，加载 `extension/dist/chrome-mv3`（先在仓库根目录运行 `npm run build`）。后续重新构建后，在扩展管理页点击重新加载。`extension-spike/` 是早期采样工具，不能代替本目录的完整监控版本。

弹窗里的「连接 Google Fi」打开登录引导，点击前往官网后，在 Google Fi 选择自己的账号并完成登录。插件会检测账户主页，校验成功后自动返回设置页并扫描卡片，不要求用户输入账号序号。确认添加卡片后，继续配置机器人并邀请联系人。连接到未登记的账号时作为新账号添加（最多 5 个），已登记的账号只更新账号序号。

Fi 页面与设置页都可以关闭，Chrome 运行时仍按设定间隔采集；完全退出 Chrome 或设备休眠期间不采集。不要同时让服务器版本和扩展对同一个 Telegram 机器人接收更新，否则两端会争抢消息；可分别使用不同机器人。

## 本机数据

联系人、配置、用量历史、邀请、机器人密钥与待发送通知保存在扩展自己的 IndexedDB。Google 登录凭据留在 Chrome，由请求直接携带，不导出 Cookie。界面不提供配置导出。卸载扩展会删除本机扩展数据；仅重载不会删除。

外观默认跟随系统，可在基本设置中切换深浅主题。弹窗适合快速查看，设置页左侧导航提供全部管理功能。

## 验证

```bash
npm run lint
npm run typecheck
npm test
npm run test:extension
```

最后一项构建完整扩展，在独立 Chromium 配置中验证实际扩展页面、浏览器重启后的数据恢复、深浅主题、窄屏及无障碍。只使用脱敏样本，不访问真实账号或发送真实 Telegram 消息。截图保存在 `.scratch/extension-visual/`。真实用户 Chrome 登录及采集需要另行现场验证，自动检查不能替代它。

账期切换回归（独立 Chromium，脱敏四卡样本）：

```bash
npm run build:extension
node server/test/extension-rollover-browser.mjs
```

验证新账期仅上报一天、摘要包含历史用量、主卡本期无记录时仍能识别登录并自动同步，且只发一次账户页 GET。2026-11-26 已另行在用户 Chrome 验证真实四卡恢复采集。

弹窗加载回归：

```bash
npm run build:extension
node server/test/popup-refresh-browser.mjs
```

弹窗先显示本机已有用量，再后台检查登录并采集；更新期间保留卡片与上次更新时间，失败提供重试。测试将 Fi 响应保持未完成，验证卡片已经出现，不以固定延迟阈值代替行为断言。
