# googleFi-monitor

Google Fi 主卡与 data-only SIM 流量监控：逐卡用量、Telegram 告警、管理页面、Prometheus 指标。

- 架构与数据来源：[docs/architecture.md](docs/architecture.md)
- 运行、备份与登录维护：[docs/operations.md](docs/operations.md)
- Grafana 看板：[deploy/grafana/googlefi-monitor.json](deploy/grafana/googlefi-monitor.json)
- 本机 Chrome 扩展：[extension/README.md](extension/README.md)

```bash
npm ci && npm --prefix web ci
npm run build          # 类型检查 + 构建网页和扩展
npm test
DATA_DIR=./data node server/src/cli.ts serve   # 打开 http://127.0.0.1:8080
```
