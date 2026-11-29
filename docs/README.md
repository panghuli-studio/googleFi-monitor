# 文档索引

项目介绍与安装见根目录的 [README](../README.md)（[中文](../README.zh-CN.md)）；开发约定见 [AGENTS.md](../AGENTS.md)。

## 现行

| 文档 | 内容 |
|---|---|
| [architecture.md](architecture.md) | 数据来源与解析、用量口径、规则、联系人与 Telegram、页面内登录、本机扩展 |
| [operations.md](operations.md) | 自建服务器：部署、配置、登录、备份恢复、监控、命令与接口 |
| [extension-ui.md](extension-ui.md) | 扩展界面与接口、连接自建服务器、测试与生产构建 |
| [../extension/README.md](../extension/README.md) | 扩展的构建、本机数据与验证 |
| [ci.md](ci.md) | CI 工作流与运行器 |
| [../DESIGN.md](../DESIGN.md)、[design/README.md](design/README.md) | 设计变量、界面改动流程 |
| [design/COMPONENTS.md](design/COMPONENTS.md)、[design/deviations.md](design/deviations.md) | 组件对照、与设计稿的有意偏离 |
| [../CHROMEWEBSTORE.md](../CHROMEWEBSTORE.md) | 商店条目、权限理由、数据披露、提交清单 |
| [store/privacy.md](store/privacy.md) | 隐私政策（网页 `/privacy` 和镜像构建读取这份文件，勿移动） |
| [store/reviewer-instructions.md](store/reviewer-instructions.md) | 商店审核说明 |

设计稿 `design/mockups/` 是静态 HTML：`extension/`（弹窗、设置页、告警、网页版主界面）、`hosted/ext.html`（插件设置页对稿基准）、`selfhost/`（网页登录、引导登录 Google Fi）。

## 历史记录与已停用内容

保留，不再更新。

| 文档 | 内容 |
|---|---|
| [hosting.md](hosting.md) | 官方托管时期的设计与决策 |
| [platform-api.md](platform-api.md)、[platform-auth.md](platform-auth.md)、[../deploy/platform/README.md](../deploy/platform/README.md) | 已停用的多用户平台，代码待删除（#103） |
| [design/pages/platform.md](design/pages/platform.md)、[design/mockups/web/](design/mockups/web/README.md) | 官方托管网站设计 |
| [store/internal-testing.md](store/internal-testing.md) | 官方平台内测说明 |
| [extension-spike-findings.md](extension-spike-findings.md)、[../extension-spike/README.md](../extension-spike/README.md) | 早期实测与采样工具 |
| [records/](records/) | 故障排查证据 |
