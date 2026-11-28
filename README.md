# Google Fi Monitor

监控 Google Fi 主卡和 data-only SIM（副卡）的流量：按账期逐卡统计用量，到提醒阈值或限额时用 Telegram 通知对应联系人。提供两种使用方式：

- **官方托管平台**：网站加 Chrome 扩展，由平台服务器代为采集，不开 Chrome 也持续监控。生产站点 `https://googlefi.panghuli.tech`，Google 登录加白名单准入。
- **本机 Chrome 扩展**：扩展在 Chrome 里用自己的 Google 登录态读取 Fi 账户页，数据留在本机；Chrome 退出或设备休眠期间不采集。

适用于有 Google Fi 主卡和副卡的用户，尤其是需要替家人或副卡使用者盯流量的计划管理员。

当前只通知，不下线：达到限额时只发通知，程序里没有发送 Disconnect 请求的代码，“手动下线”显示“尚未上线”。

## 功能

以下均已在代码或现有文档中核实，细节见 [docs/architecture.md](docs/architecture.md)。

- 逐卡用量：主卡、副卡分别显示本账期用量、账期起止和每日用量图；最多 5 个 Google Fi 账号，每个账号单独设置采集间隔（15、30、60、360 分钟或关闭）。
- 限额与提醒：每张卡设置限额和提醒阈值，达到阈值或限额各通知一次；联系人通过一次性邀请链接接通 Telegram，可用 `/usage` 查询自己有权查看的卡。
- 提醒记录与常见问题：记录阈值、限额、登录失效、采集异常和新账期开始；内置常见问题页。
- Chrome 扩展：弹窗快速查看，设置页含概览、联系人、提醒记录、常见问题；桌面通知；深浅主题。本机模式用自己的 Telegram 机器人，托管模式连接官方平台。
- 托管平台：Google 登录、Cloudflare Turnstile 与邮箱白名单准入；每个用户独立的数据库、Google 登录会话和机器人设置；网页内 noVNC 登录 Google；官方机器人或用户自配机器人；插件经网站确认配对后同步只读快照。
- 运维：`/metrics`（Prometheus）、`/healthz`，Grafana 看板和告警规则示例在 [deploy/](deploy/)。

## 架构

```mermaid
flowchart LR
    subgraph User["用户"]
        Browser["浏览器：网站"]
        Ext["Chrome 扩展"]
    end
    subgraph Platform["托管平台 serve-platform"]
        API["Hono API + 静态网页"]
        Auth["Better Auth：Google 登录 / Turnstile / 白名单"]
        Tenant["租户运行层：每用户独立 SQLite"]
        Collect["采集：无头 Firefox"]
        Login["页面内登录：Firefox + noVNC"]
        Bot["Telegram 机器人：官方或自配"]
    end
    Fi["fi.google.com/account"]
    TG["Telegram Bot API"]

    Browser --> API
    API --> Auth
    API --> Tenant
    Tenant --> Collect --> Fi
    Tenant --> Login
    Tenant --> Bot --> TG
    Ext -- "配对后只读快照 /relay/*" --> API
    Ext -- "本机模式：读取账户页" --> Fi
    Ext -- "本机模式：自配机器人" --> TG
```

数据流：采集每个账号只对 `https://fi.google.com/account` 发一次 GET，解析后在一个 SQLite 事务里写入读数、事件和待发通知，发件箱循环再调用 Telegram。网页和 `/metrics` 只读 SQLite，不访问 Fi。托管模式下同一个 Google 账号同一时刻只有一个采集端：插件停止本机采集，只展示平台快照。设计依据见 [docs/hosting.md](docs/hosting.md)，平台接口见 [docs/platform-api.md](docs/platform-api.md)。

## 快速开始

要求 Node.js 26 或更新版本。

```bash
npm ci && npm --prefix web ci
npm --prefix web run build                     # 生成 web/out，服务端托管的静态页面
npx playwright install firefox                 # 采集用的无头 Firefox
DATA_DIR=./data node server/src/cli.ts serve   # 单用户模式，打开 http://127.0.0.1:8080
```

`serve` 是只应在受控网络内使用的单用户入口；官方平台使用 `serve-platform`，需要 Google OAuth、Turnstile、会话与加密密钥等环境配置，见 [deploy/platform/README.md](deploy/platform/README.md) 和 `deploy/platform/*.env.example`。

构建并加载扩展：`npm run build:extension`，在 `chrome://extensions` 打开开发者模式，加载 `extension/dist/chrome-mv3`（测试环境包）；生产包用 `npm run build:extension:production`，输出 `extension/dist/production/chrome-mv3`。两个环境的包使用不同的后台地址和独立数据库，细节见 [docs/extension-ui.md](docs/extension-ui.md)。

## 开发

技术栈：服务端 Node.js 26 直接运行 TypeScript（不经编译），Hono、better-sqlite3、grammY、Playwright、Better Auth；网页 Next.js 16 静态导出、Tailwind v4、shadcn（Base UI）；扩展 WXT、React 19、sql.js。完整约定见 [AGENTS.md](AGENTS.md)。

```text
server/src/        服务端：API、采集、解析、规则、通知、托管平台
server/test/       node:test 单测（*.test.ts）与 Playwright 浏览器脚本（*-browser.mjs）
web/               网站（Next.js 静态导出）
extension/         Chrome 扩展（WXT）
extension-spike/   早期采样工具，仅作诊断
config/            环境后台地址（hosting-environments.json）
deploy/            Kubernetes、Grafana 示例，平台运行配置，商店公开页
scripts/           构建同步、环境检查、lint 基线、设计检查
docs/              项目文档，索引见 docs/README.md
```

| 命令 | 作用 |
|---|---|
| `npm run lint` | ESLint（服务端、扩展、网页）和界面控件基线检查 |
| `npm run typecheck` | 服务端与扩展类型检查 |
| `npm test` | 单测（`node:test`） |
| `npm run build` | 类型检查 + 网页构建 + 扩展（测试环境）构建 |
| `npm run build:extension` / `build:extension:production` | 扩展构建，分别面向测试、生产后台 |
| `npm run serve` / `serve:platform` | 单用户模式 / 托管平台 |

提交前运行 `npm run lint && npm run typecheck && npm test && npm run build`。

## 测试

- 单测：`npm test`。解析器只用 `server/test/fixtures/` 里脱敏过的样本，真实账户页不进仓库。
- 浏览器脚本（Playwright，脱敏页面，不访问真实 Fi，不发真实消息）：`npm run test:extension`、`npm run test:design`、`npm run test:plugin-ui`，以及 `server/test/*-browser.mjs` 里的其他脚本，完整清单见 `.github/workflows/ci.yml`。
- 持续集成：`.github/workflows/ci.yml` 在 PR 和 main 推送时跑 lint / typecheck / test / build 与浏览器脚本，说明见 [docs/ci.md](docs/ci.md)。

## 部署

镜像入口是 `node server/src/cli.ts`，默认命令 `serve-platform`；镜像名 `ghcr.io/panghuli-studio/googlefi-monitor`（见 `deploy/platform/base`），由 `.github/workflows/image.yml` 构建 amd64 与 arm64。测试环境在 test-node，生产环境只部署在 prod-node 的 K3s（域名 `googlefi.panghuli.tech`），清单和部署步骤在基础设施仓库 `home-lab`。命令、端点、备份恢复、监控和环境对照见 [docs/operations.md](docs/operations.md)。

## 文档索引

完整索引见 [docs/README.md](docs/README.md)。常用：

- [docs/architecture.md](docs/architecture.md)：数据来源、解析、规则、联系人与 Telegram
- [docs/hosting.md](docs/hosting.md)、[docs/platform-api.md](docs/platform-api.md)、[docs/platform-auth.md](docs/platform-auth.md)：托管设计、平台接口、登录与白名单
- [docs/operations.md](docs/operations.md)：运行、部署、备份、监控
- [docs/design/README.md](docs/design/README.md)、[DESIGN.md](DESIGN.md)：界面设计流程与设计变量
- [CHROMEWEBSTORE.md](CHROMEWEBSTORE.md)、[docs/store/](docs/store/)：Chrome 商店上架资料

## 贡献与许可

仓库为组织私有仓库。改动走 PR：分支基于 `main`，PR 说明按 [.github/pull_request_template.md](.github/pull_request_template.md) 填写，界面改动须同步设计稿与 `docs/design/deviations.md`。仓库没有 `LICENSE` 文件，也没有 `CONTRIBUTING.md`，许可证与对外贡献政策待项目负责人确认。
