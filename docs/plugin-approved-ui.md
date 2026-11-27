# 插件设置页

插件界面的基准是 `docs/design/mockups/hosted/ext.html`（设计提交 `c4d6718`）与其脚本的实际交互。网站原型尚未认可，随附原型不代表网站实现范围。导航只有概览、联系人、提醒记录、常见问题；通知和托管设置使用概览页头弹窗。

## 组件与接口

复用 React 19、shadcn、Base UI 1.9.0 的 Dialog、RadioGroup、Switch、Checkbox、Menu 和 Tooltip，没有并行引入另一套组件底座。账号卡数按钮调用 `POST /api/scan {accountId}`；扫描弹窗的自动加入开关保存对应账号的 `autoScan`。扫描只展示这个账号缺失的卡片。

账号刷新使用 `POST /api/accounts/:id/collect`，间隔保存 `PUT /api/accounts/:id {collectIntervalMinutes}`。`null` 为关闭，选项是 15、30、60、360 分钟；旧库继承的其他分钟数照实显示。该字段由按账号调度变更提供，接口未接入时不发送未知请求。

独立通知使用 `telegram.transport === 'direct'` 识别能力。验证 token 后才开启通知；关闭保留 token 和联系人。具体传输由 Telegram 直连变更提供。现有确认本人入口复用真实邀请和连接状态，不伪造确认成功。

托管选择弹窗保留官方和自建 HTTPS 后台。网页四位代码确认、平台完整 API 传输、在线后台按钮与离线禁用编辑依赖托管传输变更；此变更中的连接按钮尚不可操作，不能作为托管功能验收完成。不得生成演示代码或切换虚假的已托管状态。

## 构建与隔离

| 命令 | 地址 | 输出 |
|---|---|---|
| `npm run build:extension` | `https://googlefi.tail1eafd1.ts.net` | `extension/dist/chrome-mv3` |
| `npm run build:extension:production` | `https://googlefi.panghuli.tech` | `extension/dist/production/chrome-mv3` |

地址由 WXT mode 构建时注入，生产 JavaScript 不带测试内网地址。测试清单名称带“测试”，两个目录可以同时加载。数据库分别使用 `monitor-database:test` 与 `monitor-database:production`。生产不读取旧库；仅测试可复制原库，且其旧中继地址必须等于测试后台。复制不删除原库。

## 对稿检查

`npm run test:design` 对照最新插件原型测量导航、页头、内容卡片、表格和徽章；旧“基本设置”不再作为插件页面。

`npm run test:plugin-ui` 在 Chromium 与 Firefox 各检查 375/1280px、深浅主题，验证四项导航可见、真实旧间隔显示、后台选择、通知选择、取消后 token 清除和弹窗图标。此矩阵以模拟接口验证组件契约，真实扩展后台另由 `test:extension`、账号及 FAQ 浏览器测试检查，不等于已完成用户 Chrome 安装验收。

发现的两个根因：375px 导航沿用桌面 16px 内边距，最后一项超出；现按原型窄屏 8px、13px 字号、4px 间隔。弹窗 `size-8` 被无层叠层的共享 `.brand-icon {width:40px}` 覆盖，Chromium/Firefox 均实测 40px；用弹窗限定选择器恢复 32px，避免改变设置页品牌图标。

图表的 `100.00 GB` 实测被 Recharts 在空格处分成两个 `tspan`，原因是固定 60px 轴宽不足。插件改用 Recharts 3.8.0 已提供的 `YAxis width="auto"`，由库计算刻度实际宽度，矩阵同时断言 GB 单行且边界位于图表内。网站暂不改。

原型的 `hosted/ext.html` 与其引用的 `extension/proto.css`、`i18n.js`、`data.js`、`state.js`、`proto.js`、`tip.js`、`options.js` 必须来自同一个已认可设计提交。设计对照先验证四项导航，避免混入旧版基本设置导航和可见表头。弹窗在有本机登录态时，显式“重试”走手动采集，不等待下一次自动间隔；自动打开检查仍受账号间隔控制。
