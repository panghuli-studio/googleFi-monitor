# 托管网站设计稿

> [!WARNING]
> 已过期：官方托管网站的设计稿，不再实现。现行设计稿是 `../extension/`、`../hosted/ext.html` 和 `../selfhost/`。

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

管理员区域独立为 `#/admin`（白名单）、`#/admin-settings`（平台设置）。没有卡片、Fi 登录、用量和用户采集状态；账号菜单提供返回用户空间入口。

## 2026-11-27 重做：登录页与管理端

视觉沿用插件体系，不另出方向；重做的是版面和信息结构。

- 登录页：先单独的「安全验证」卡片，通过后进入品牌卡片（环境标记、Google 登录、状态提示）；页脚只有「源码与自建」「隐私政策」。`env:test` 显示测试环境标记。
- 管理端：顶栏出现「平台管理」身份条；白名单显示人数与 500 人上限、角色徽标；白名单每人可填昵称和 Telegram ID，可编辑；平台设置里会话时长可改，平台地址、环境、回跳地址、官方机器人只读（来自部署配置，回跳地址和平台地址可复制）。运行状态不放在网站里，用 Prometheus 看。
- 新增直达状态：`env:prod|test`（登录页与后台）。
- 平台设置里的回跳地址、会话 7 天与 30 天，取自 `docs/platform-auth.md`；昵称、Telegram ID 和会话时长可编辑是设计提案，后端尚无对应接口，Telegram ID 的用途待确认。
- 网站和插件一样没有「基本设置」页：官方 / 自配机器人选择沿用概览页头「通知」开关的「开启通知」弹窗（官方 / 我的机器人）。
