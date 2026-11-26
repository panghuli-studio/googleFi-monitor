# 开发约定

- 服务端：`server/`，Node.js 26（LTS）直接运行 TypeScript（类型擦除），不经编译。只写可擦除语法（不用 `enum`、参数属性、`namespace`），相对导入带 `.ts` 后缀。`npm run typecheck` 只做类型检查。
- 前端：`web/`，Next.js 16 静态导出 + Tailwind v4 + shadcn（Base UI 底座）。界面组件一律用 shadcn 组件，缺的用 `npx shadcn add` 加，不手写；原型元素到组件的对照见 `docs/design/COMPONENTS.md`，界面改动的三步流程见 `docs/design/README.md`，`npm run lint` 会拦手写原生控件和 `<svg>`（存量基线 `eslint.ui-baseline.json` 只许变少）。改 Next 代码前先读 `web/node_modules/next/dist/docs/` 里的相关文档，见 `web/AGENTS.md`。静态导出不能开 `cacheComponents` / `partialPrefetching`。
- 通用能力用成熟库（HTTP：Hono；SQLite：better-sqlite3；指标：prom-client；Telegram：grammY；浏览器：Playwright；锁：async-mutex / proper-lockfile）。
- 测试：`node:test`，放 `server/test/`。解析器只用 `server/test/fixtures/` 里脱敏过的样本；真实账户页含个人信息，不进仓库。新增夹具前替换姓名、设备标识、SIM ID、邮箱、手机号、账号标识。
- 副卡断开（Disconnect）是受控功能：默认关闭（全局开关），仅副卡，每次需二次确认（API 要求 `confirm: true`），主卡永不可断开，没有恢复接口，每次动作写 `card_disconnect` 事件。发送断开请求的代码只能放在 `FiCardActionClient` 的实现里（`server/src/card-actions.ts`）；真实执行器 `RealFiClient` 在拿到抓取的请求格式前保持未实现，默认的 `UnavailableClient` 不发任何请求。不得猜测 Google 的内部接口。自动断开仍未上线，接口固定返回“尚未上线”。
- 采集每个账号只对 `https://fi.google.com/account` 发一次 GET（带该账号的 `authuser`），拦掉页面的其他请求；不点击、不提交表单。
- 日志和页面不输出 Cookie、bot token、完整 SIM ID、手机号。
- 提交前：`npm run lint && npm run typecheck && npm test && npm run build`。
- 注释只写“为什么”和不写就会被改错的约束。
