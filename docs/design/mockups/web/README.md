# 托管网站设计稿

本轮入口：`ux.html`（页面地图、流程、状态直达链接），登录：`site.html`，用户后台：`app.html`。

只修改本目录；复用 `../extension/` 的组件原型与脱敏示例，网站独有交互留在本目录，插件设计稿与运行包不变。设计状态不写入真实后端。

- `?set=theme:dark,role:member`：普通成员、深色模式。
- `?set=theme:light,role:admin`：管理员、浅色模式。
- `data:ready|loading|error`：全站数据状态。
- `setup:fresh|scanning|token|tg|done`：首次使用状态。
- `health:login|collect|telegram|ok`：登录失效、采集失败、通知故障。
- `pairreq:ok|approved|denied|expired`：连接确认全流程。
- `bot:official|custom`、`exts:2|0`、`env:prod|test`：通知、连接设备与环境。

功能事实和未实现部分见 `INVENTORY.md`。原型控制可切换状态，不代表后端已经支持。运行和分享记录存放在被忽略的 `.scratch/web-design/`。
