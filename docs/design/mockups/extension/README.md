# 扩展界面与流程设计稿

静态 HTML，不进构建。入口：`ux.html`（交互说明，2026-11-25 的决策记录），`popup.html`（弹窗），`options.html`（设置页），`alerts.html`（告警）。
用 `?set=setup:token,health:login,theme:dark,accts:2,host:web` 直达状态，页面角落有「原型控制」；路由用 `#/usage`、`#/contacts`、`#/events`、`#/settings`。
本地打开：`python3 -m http.server 8791 --bind 127.0.0.1`（在 `docs/design/mockups/` 下），访问 `/extension/options.html`。
示例数据为虚构，文案只在 `i18n.js`。
2026-11-26 起设计稿与当前实现对齐（2026-11-27 按 origin/main 1e9b06a 再对齐一次），改了什么见 `CHANGELOG-vs-implementation.md`；与实现仍有的差异见 `docs/design/deviations.md`。
最终设计与待确认项见 `FINAL-CHECKLIST.md`。
