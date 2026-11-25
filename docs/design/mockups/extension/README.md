# 扩展界面与流程设计稿

静态 HTML，不进构建。入口：`ux.html`（交互说明），`popup.html`（弹窗），`options.html`（设置页）。
用 `?set=setup:token,health:login,theme:dark` 直达状态，页面角落有「原型控制」。
本地打开：`python3 -m http.server 8791 --bind 127.0.0.1`（在 `docs/design/mockups/`），访问 `/extension/ux.html`。
示例数据为虚构，文案只在 `i18n.js`。
