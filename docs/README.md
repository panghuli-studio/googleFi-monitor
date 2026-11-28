# 文档索引

项目概览、快速开始和命令见仓库根目录的 [README.md](../README.md)；开发约定见 [AGENTS.md](../AGENTS.md)。

## 架构与托管平台

| 文档 | 内容 | 状态 |
|---|---|---|
| [architecture.md](architecture.md) | 数据来源与解析、用量口径、规则、联系人与 Telegram、本机扩展 | 现行；多用户平台部分见下面三份 |
| [hosting.md](hosting.md) | 托管功能的设计推演与决策记录（2026-11-26） | 决策记录，保留；实现细节以平台文档为准 |
| [platform-api.md](platform-api.md) | `serve-platform` 的接口、租户隔离、网站确认配对、机器人选择、Google 登录窗口 | 现行 |
| [platform-auth.md](platform-auth.md) | Google 登录（OIDC）、Turnstile、白名单、会话 | 现行 |
| [extension-ui.md](extension-ui.md) | 扩展设置页的组件与接口、测试与生产包的构建隔离、对稿检查 | 现行 |

## 运行与维护

| 文档 | 内容 | 状态 |
|---|---|---|
| [operations.md](operations.md) | 环境对照（测试 test-node、生产 prod-node）、命令与端点、备份恢复、监控与告警、升级回滚原则 | 现行；生产部署细节在 home-lab 的 `projects/googlefi-monitor/docs/production.md` |
| [ci.md](ci.md) | CI 工作流与运行器 | 现行 |
| [../deploy/platform/README.md](../deploy/platform/README.md) | 平台运行配置、测试与生产 Kustomize 覆盖 | 现行 |

## 界面设计

| 文档 | 内容 |
|---|---|
| [../DESIGN.md](../DESIGN.md) | 设计变量、组件与交互取舍 |
| [design/README.md](design/README.md) | 界面改动的三步流程 |
| [design/COMPONENTS.md](design/COMPONENTS.md) | 原型元素到 shadcn 组件的对照 |
| [design/deviations.md](design/deviations.md) | 实现与设计稿的有意偏离 |
| [design/pages/platform.md](design/pages/platform.md) | 官方托管平台各页面状态与验收范围 |

设计稿目录 `design/mockups/` 是静态 HTML，只做索引，不进构建：

| 目录 | 内容 |
|---|---|
| [design/mockups/extension/](design/mockups/extension/README.md) | 扩展弹窗、设置页、告警的原型；`FINAL-CHECKLIST.md`、`CHANGELOG-vs-implementation.md` |
| [design/mockups/hosted/](design/mockups/hosted/README.md) | 托管网站与插件托管卡片原型；`ext.html` 是插件设置页的对稿基准 |
| [design/mockups/web/](design/mockups/web/README.md) | 托管网站设计稿（登录页、用户后台、管理端），`INVENTORY.md` 与 `REVIEW.md` 记录依据与自查 |

## Chrome 商店

| 文档 | 内容 |
|---|---|
| [../CHROMEWEBSTORE.md](../CHROMEWEBSTORE.md) | 商店条目、权限理由、数据使用披露、提交清单 |
| [store/privacy.md](store/privacy.md) | 隐私政策（`/privacy` 页面和镜像构建都读取这份文件，勿移动） |
| [store/reviewer-instructions.md](store/reviewer-instructions.md) | 审核员说明 |
| [store/internal-testing.md](store/internal-testing.md) | 内测安装与验收 |
| `store/assets/` | 商店截图与图标 |

## 历史记录

保留，不再更新。

| 文档 | 内容 |
|---|---|
| [extension-spike-findings.md](extension-spike-findings.md) | 2026-11-25 扩展真实账号实测，账期与原始记录结构的依据；`architecture.md` 的解析规则由此而来 |
| [records/2026-11-29-playwright-ci-failures-93.md](records/2026-11-29-playwright-ci-failures-93.md) | Issue #93 的 Playwright 失败根因证据，原始输出摘录在同名 `.log` |

## 其他

- [../extension/README.md](../extension/README.md)：扩展的构建与本机数据说明。其中配对描述（“在网页版基本设置生成一次性配对码”）早于网站确认配对，已过期，以 [extension-ui.md](extension-ui.md) 和 [platform-api.md](platform-api.md) 为准。
- [../extension-spike/README.md](../extension-spike/README.md)：早期采样工具，仅作诊断。
