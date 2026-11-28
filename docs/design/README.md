# 设计文档

- `../../DESIGN.md`：设计变量、组件与交互取舍
- `deviations.md`：实现与设计稿的有意偏离，没登记的差异都算缺陷
- `COMPONENTS.md`：原型元素到 shadcn 组件的对照
- `mockups/extension`：静态 HTML 设计稿，只表达视觉与交互

## UI 任务模板

任何界面改动按固定三步走，原型与代码在同一个 PR：

1. 改原型与文档：先改 `mockups/extension`，再改 `DESIGN.md`；与设计稿有意不一致的写进 `deviations.md`（批准人和原因）。
2. 改代码：控件一律用 shadcn 组件，按 `COMPONENTS.md` 映射，不照抄设计稿的 HTML 标记；缺的组件用 `npx shadcn@latest add` 加。
3. 对照验证：跑 `npm run test:design`，并自己读 375 和 1280、浅色和深色的截图，抽查 WebKit 或 Firefox；结果填进 PR 模板的「界面改动」一节。

提交前 `npm run lint` 会拦住手写原生控件和 `<svg>`；Claude Code 收工时的 Stop 钩子（`.claude/hooks/frontend-stop.mjs`）会在改过 `web/` 前端文件后自动打开页面截图并查报错。

## 托管网站中文初稿

`mockups/web/ux.html` 汇集页面地图、用户与管理员路径及状态链接。此为待评审交互设计稿，沿用插件视觉；不接真实账号。`mockups/web/INVENTORY.md` 记录事实边界，`REVIEW.md` 记录验证与未覆盖项。共享的插件原型资源只读，网站增量只放在 `web/` 目录。走查命令：在原型目录提供静态服务后运行 `node scripts/design/check-web-prototype.mjs`；公网地址可用 `PROTOTYPE_URL` 指定。无障碍检查运行 `node scripts/design/check-web-accessibility.mjs`。
