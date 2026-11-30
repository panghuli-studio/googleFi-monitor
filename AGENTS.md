# 开发约定

- 服务端：`server/`，Node.js 26（LTS）直接运行 TypeScript（类型擦除），不经编译。只写可擦除语法（不用 `enum`、参数属性、`namespace`），相对导入带 `.ts` 后缀。`npm run typecheck` 只做类型检查。
- 前端：`web/`，Next.js 16 静态导出 + Tailwind v4 + shadcn（Base UI 底座）。界面组件一律用 shadcn 组件，缺的用 `npx shadcn add` 加，不手写；原型元素到组件的对照见 `docs/design/COMPONENTS.md`，界面改动的三步流程见 `docs/design/README.md`，`npm run lint` 会拦手写原生控件和 `<svg>`（存量基线 `eslint.ui-baseline.json` 只许变少）。改 Next 代码前先读 `web/node_modules/next/dist/docs/` 里的相关文档，见 `web/AGENTS.md`。静态导出不能开 `cacheComponents` / `partialPrefetching`。
- 通用能力用成熟库（HTTP：Hono；SQLite：better-sqlite3；指标：prom-client；Telegram：grammY；浏览器：Playwright；锁：async-mutex / proper-lockfile）。
- 测试：`node:test`，放 `server/test/`。解析器只用 `server/test/fixtures/` 里脱敏过的样本；真实账户页含个人信息，不进仓库。新增夹具前替换姓名、设备标识、SIM ID、邮箱、手机号、账号标识。
- 手动 Disconnect 仅对明确确认的副卡开放：核对账号和设备身份，使用当次官网页面的动作凭据，操作前后各读取一次；结果未知不重复发送。主卡拒绝，自动断开尚未上线。
- 采集每个账号只对 `https://fi.google.com/account` 发一次 GET（带该账号的 `authuser`），拦掉页面的其他请求；普通采集不点击、不提交表单。明确确认的手动副卡断开走独立受控路径。
- 日志和页面不输出 Cookie、bot token、完整 SIM ID、手机号。
- 提交前：`npm run lint && npm run typecheck && npm test && npm run build`。
- 注释只写“为什么”和不写就会被改错的约束。
- 语言：代码和代码注释只用英文（界面给用户看的文字不受此限）；Issue、PR 与 issue 模板用中英双语。

## Chrome 扩展本地构建与验收

每次交付扩展改动，按顺序完成：

1. 在 Chrome 的 `chrome://extensions` → Usage Monitor for Google Fi™（改名前装的版本显示为旧名 Google Fi Monitor）→ 详情中读取“加载来源”，确认实际加载目录的绝对路径；工作树的 `extension/dist/chrome-mv3` 只是构建输出，不能据此推定 Chrome 正在使用它。
2. 从本次改动所在的工作树构建，命令以该工作树的 `package.json` 为准。构建输出与 Chrome 加载目录不同时，用构建同步脚本备份旧运行包、同步到已核对的加载目录，并逐文件校验一致；保留原安装 ID 和浏览器数据，不靠卸载重装更新。
3. 在扩展管理页重新加载原扩展，再打开或刷新设置页；在用户实际使用的 Chrome 中确认本次新增入口或行为已出现，并核对现有配置仍在。
4. 完成上述验证后才告知用户可以验收。独立浏览器测试通过、构建成功或版本号相同，均不能代替实际安装的验证。无法访问用户 Chrome 时，明确说明尚未验证及具体阻塞，不宣称用户已加载新版。

本地构建、同步与验收不代表授权上传商店、送审、上架或部署后台；发布仍须按用户明确授权执行。
