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
