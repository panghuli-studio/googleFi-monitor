# Usage Monitor for Google Fi™

[English](README.md) | 简体中文

逐卡统计 Google Fi 套餐的流量，在某张卡到达限额前用 Telegram 提醒。适合套餐里有 data-only SIM（副卡）分给家人或他人使用、需要替他们盯流量的计划管理员。

全部运行在你自己控制的设备上：一个 Chrome 扩展，可选搭配你自建的服务器，让 Chrome 关着时也能继续采集。没有官方托管服务，开发者不接收任何数据。

> [!IMPORTANT]
> 本项目与 Google 无任何关联。Google Fi 是 Google LLC 的商标。

## 功能

- 逐卡显示本账期用量、账期起止和每日用量图；最多 5 个 Fi 账号
- 每张卡设置限额和提醒阈值，每个账期各提醒一次
- 通过你自己的 Telegram 机器人通知；联系人用一次性邀请链接接通，可用 `/usage` 查询
- 提醒记录：阈值、限额、登录失效、采集异常、新账期
- Chrome 扩展：工具栏弹窗、设置页、桌面通知、深浅主题
- 自建服务器（可选）：与扩展布局一致的网页、定时采集、`/healthz` 与 Prometheus `/metrics`

达到限额只发送提醒，自动断开尚未上线。支持二次确认后手动断开指定副卡，主卡不可断开。界面目前只有中文。

## 工作方式

```mermaid
flowchart LR
    Ext["Chrome 扩展"]
    Server["你的服务器（可选）<br/>网页、SQLite、无头 Firefox"]
    Fi["fi.google.com/account"]
    TG["Telegram Bot API"]

    Ext -- "本机模式：读取账户页" --> Fi
    Ext -- "本机模式：你的机器人" --> TG
    Ext -- "配对后：只读快照" --> Server
    Server -- "定时采集" --> Fi
    Server -- "你的机器人" --> TG
```

| | 只用扩展 | 扩展 + 自建服务器 |
|---|---|---|
| 谁读取 Google Fi | 你的 Chrome，用它自己的 Google 登录态 | 服务器，用你在服务器上登录的会话 |
| Chrome 关闭后还采集吗 | 否 | 是 |
| 数据在哪 | 扩展的本机数据库 | 服务器上的 SQLite |
| 安装步骤 | 加载扩展 | 部署服务器，再配对扩展 |

每次采集对每个账号只打开一次 `https://fi.google.com/account` 并解析这一个页面，不点击、不提交。

## 快速开始：自建服务器

需要带 Compose 的 Docker。

<!-- CI 通过 scripts/selfhost-smoke.sh 执行这些步骤；改这一节时同步改脚本。 -->
```bash
git clone https://github.com/panghuli-studio/googleFi-monitor.git
cd googleFi-monitor
docker compose up -d --build --wait
docker compose exec googlefi-monitor cat /data/admin-password
```

打开 <http://localhost:8080>，用上面查到的密码登录。页面随后引导你在服务器内的浏览器里登录 Google Fi。

要从其他设备访问，请放在 HTTPS 之后（反向代理或隧道，需放行 WebSocket 升级），并把 `PUBLIC_URL` 设为该地址。`http` 只接受本机、内网和 tailnet 地址。

### 配置项

| 变量 | 默认 | 作用 |
|---|---|---|
| `PUBLIC_URL` | `http://localhost:<端口>` | 浏览器访问用的地址；其他来源的写请求会被拒绝 |
| `ADMIN_PASSWORD` | 自动生成 | 10–128 个字符。不设置时生成到 `DATA_DIR/admin-password` |
| `DATA_DIR` | `/data` | SQLite 数据库、会话和生成的密码 |
| `LISTEN_ADDR` | 镜像内为 `0.0.0.0:8080` | 监听地址 |
| `METRICS_ADDR` | 未设置 | 设置后 `/healthz` 与 `/metrics` 只在该地址提供 |
| `AUTH_SECRET` | 自动生成 | 会话签名密钥，至少 32 个字符 |

备份、升级、监控和其他命令见 [docs/operations.md](docs/operations.md)。

## Chrome 扩展

需要 Node.js 26 与 Chrome 144 或更新版本。

```bash
npm ci && npm --prefix web ci
npm run build:extension:production
```

打开 `chrome://extensions`，开启开发者模式，加载 `extension/dist/production/chrome-mv3`。

- **本机模式**：只需在 Chrome 里登录 Google Fi；Telegram 提醒再填一个从 [@BotFather](https://t.me/BotFather) 获得的机器人 token。
- **连接自建服务器**：在概览页打开「托管」，填服务器地址，允许访问该主机，再在服务器网页上核对 4 位代码并确认。服务器须先配置好 Telegram 机器人。

## 安全

部署服务器前请先读完。

- 服务器上保存的 Google 会话是一次普通的网页登录，能访问**你的整个 Google 账号**，不只是 Google Fi。请像保护密码一样保护这台主机、数据卷和备份。
- 数据库里还有你的 Telegram 机器人 token。
- 只有一个管理员密码，没有二次验证。登录有限速；经反向代理时所有客户端共用额度。
- 尽量只放在内网或 tailnet 里。

安全漏洞请通过 [GitHub 安全公告](https://github.com/panghuli-studio/googleFi-monitor/security/advisories/new)私下报告，不要开公开 issue。

## 局限

- Google Fi 没有公开的用量接口，本项目解析账户页面。页面改版会导致采集失败，这时会报错，不会写入 0。
- Fi 自身的数据大约延迟一天。

## 开发

服务端：Node.js 26 直接运行 TypeScript，Hono、better-sqlite3、grammY、Playwright、Better Auth。网页：Next.js 静态导出、Tailwind、shadcn（Base UI）。扩展：WXT、React、sql.js。

```bash
npm ci && npm --prefix web ci
npx playwright install firefox
npm --prefix web run build
DATA_DIR=./data node server/src/cli.ts serve

npm run lint && npm run typecheck && npm test && npm run build   # 提交前
```

| 目录 | 内容 |
|---|---|
| `server/` | 采集、解析、规则、通知、HTTP 接口和测试 |
| `web/` | 网页；组件与扩展共用 |
| `extension/` | Chrome 扩展 |
| `docs/` | 文档，见 [docs/README.md](docs/README.md) |
| `deploy/` | Grafana 看板和 Kubernetes 示例 |

## 参与

欢迎通过 [issue 表单](https://github.com/panghuli-studio/googleFi-monitor/issues/new/choose)反馈问题和建议。请勿附带 Cookie、密码、机器人 token、手机号或 SIM 标识。代码和注释用英文，约定见 [AGENTS.md](AGENTS.md)。

## 许可

源码公开，采用 [PolyForm Noncommercial License 1.0.0](LICENSE)：非商业用途可自由使用、修改和分享，须保留协议和 `Required Notice` 行；商业使用需另行取得作者许可。它不是 OSI 认定的开源协议。
