# 运行与维护

## 部署形态与环境

镜像默认命令是 `serve-platform`（官方托管平台，多用户）；`serve` 是只应在受控网络内使用的单用户入口。下文「首次配置」「备份与恢复」等章节按 `serve` 写成；平台的数据在 `PLATFORM_DATA_ROOT/<环境>/` 下，每个租户一个 SQLite，备份与恢复步骤见 home-lab 的 `projects/googlefi-monitor/docs/production.md`。平台环境变量见 [deploy/platform/README.md](../deploy/platform/README.md) 和 `deploy/platform/*.env.example`，密钥不进仓库，由各环境的 Secret 注入。

| 项 | 测试环境 | 生产环境 |
|---|---|---|
| 位置 | test-node（Kubernetes context `home-lab-test`，Tailscale 内网） | prod-node 的 K3s（context `prod-node-prod`，单节点，arm64） |
| 域名 | `googlefi.tail000000.ts.net` | `googlefi.panghuli.tech` |
| 清单来源 | home-lab 仓库 `projects/googlefi-monitor/test`，Flux 从 `main` 同步 | home-lab 仓库 `projects/googlefi-monitor/production`，Flux 从 `fluxcd/prod` 同步 |
| 镜像 | `imagePullPolicy: Never`，人工导入 test-node 的 containerd | `ghcr.io/panghuli-studio/googlefi-monitor`，arm64，默认拉取策略 |
| 入口 | tailnet，ingress-nginx | Cloudflare Tunnel `home-lab-prod` → Traefik，只路由 8080，不挂 Cloudflare Access |
| 工作负载 | 待确认：home-lab 的 `production.md` 称测试清单仍是旧单用户部署，应用仓库另有平台版覆盖 `deploy/platform/test` | `serve-platform`，`HOSTING_ENVIRONMENT=production` |

生产环境只部署在 prod-node，测试环境才在 test-node，两者互不引用，生产从全新数据库开始。部署步骤、密钥来源、回滚和上线验证清单以 home-lab 的 `projects/googlefi-monitor/docs/production.md` 为准，本文不复制，也不记录任何密钥。截至 2026-11-29 该文档所在的草稿 PR（home-lab #702，分支 `feat/googlefi-production`）尚未合并：清单就绪，Deployment 副本数为 0，未部署；镜像由 `.github/workflows/image.yml` 构建 amd64 与 arm64（arm64 经 QEMU），push 到 main 时发布 `main-<短 SHA>`，打 `v*` 标签时发布对应标签；GHCR 上的包是否已发布、arm64 镜像的采集冒烟是否通过，尚未验证。

镜像 tag 不在本仓库记录，以 home-lab 清单里的 `kustomization.yaml` 为准。构建与导入镜像的做法见 home-lab 的 `projects/googlefi-monitor/docs/deployment.md`（面向测试环境，amd64，不适用于生产）。

## 环境变量（`serve`）

| 变量 | 默认 | 说明 |
|---|---|---|
| `DATA_DIR` | `/data` | SQLite（`googlefi-monitor.db`）和采集锁文件所在目录 |
| `LISTEN_ADDR` | `127.0.0.1:8080` | 监听地址；镜像内设为 `0.0.0.0:8080` |
| `METRICS_ADDR` | 未设置 | 设置后 `/healthz` 与 `/metrics` 只在这个地址提供，`LISTEN_ADDR` 上不再响应；用于让它们只在集群内可达，见「监控」。未设置时 `LISTEN_ADDR` 上的 `/metrics` 需要登录会话 |
| `PUBLIC_URL` | `http://localhost:<端口>` | 浏览器访问服务用的首页地址。写请求只接受这个来源；公网地址必须是 `https`，`http` 只允许本机、内网和 tailnet 地址 |
| `ADMIN_PASSWORD` | 自动生成 | 管理员密码，10–128 个字符。不设置时首次启动生成到 `DATA_DIR/admin-password`（权限 600） |
| `AUTH_SECRET` | 自动生成 | 会话签名密钥，至少 32 个字符；不设置时生成到 `DATA_DIR/auth-secret` |

镜像内部另设 `PLAYWRIGHT_BROWSERS_PATH=/ms-playwright`（浏览器安装位置），不用改。

## 管理员登录（`serve`）

密码在部署时确定，网页上不能设置或修改。设了 `ADMIN_PASSWORD` 就用它；没设时用 `DATA_DIR/admin-password` 里生成的那个，日志只打印文件路径（容器内查看：`kubectl exec <pod> -- cat /data/admin-password` 或 `docker exec <容器> cat /data/admin-password`）。要改密码，改环境变量或该文件后重启，旧会话全部失效。会话空闲 7 天或满 30 天失效，失效会话已打开的远程登录画面在 5 秒内断开。密码登录每分钟限 5 次，按连接来源计；经反向代理访问时所有人共用一个来源，限速是全局的。认证数据在 `DATA_DIR/auth.sqlite`，`backup` 命令不包含它。`/relay/*` 仍用配对凭据，`/healthz` 不需要登录。

## 流量更新间隔

在基本设置中填写数值并选择单位（分钟或小时）后保存，换算后须为 1–1440 的整数分钟（例如 5 小时、30 分钟、1.5 小时）；默认 1 小时，已保存的配置不变；按 Enter 也可保存。网页版和 Chrome 插件使用相同配置，内部 `intervalHours` 仍以小时保存，分钟数除以 60 后写入，无需迁移数据库。插件保存后更新定时采集计划；Chrome 关闭或设备休眠期间不会采集。 网页版已没有基本设置页，这个设置界面目前只在插件里。

## 命令

```bash
node server/src/cli.ts serve                          # 管理页面 + API + /metrics + 定时采集
node server/src/cli.ts collect                        # 手动采集一轮（与 serve 用文件锁互斥）
node server/src/cli.ts status                         # 配置是否完整、登录态、最近一轮结果
node server/src/cli.ts backup <目标文件>               # 在线备份数据库
node server/src/cli.ts import-storage-state <文件>     # 导入登录态，见下文
```

镜像的入口是 `node server/src/cli.ts`，默认参数 `serve`；在容器里执行其他命令：`kubectl exec <pod> -- node server/src/cli.ts status`。

## 端点（`serve`）

平台入口另有 `/platform/*`、`/api/auth/*`、`/relay/environment` 等，见 [platform-api.md](platform-api.md)。

| 路径 | 用途 |
|---|---|
| `/` | 管理页面 |
| `/healthz` | 存活与就绪检查，进程能响应即返回 `ok`；登录失效等业务状态不影响 |
| `/metrics` | Prometheus 指标 |
| `/api/*` | 页面使用的 JSON API；写操作要求 `Origin` 与本站一致 |
| `/api/login/vnc` | 登录时的 WebSocket，反向代理需放行 WebSocket 升级 |
| `/api/telegram/relay/pairing` | 受控管理页面生成一次性插件配对码；不可跨来源调用 |
| `/relay/*` | 插件配对及同步；配对后的请求必须携带独立客户端凭据 |
| `/api/notify` | 通知开关（`PUT {"enabled":false}`），默认开启；关闭后不再生成或发送 Telegram 提醒，联系人和设置保留；状态见 `/api/state` 的 `telegram.notify`，托管平台按用户各自生效 |
| `/api/hosting` | 管理页开关托管状态接口（`GET` 读、`PUT {"enabled":true}` 写），默认关闭；设计见 [托管功能设计](hosting.md) |
| `/relay/hosting` | 托管状态只读接口，需客户端凭据；开关关闭时返回 404 |

## 镜像与容器

- 多阶段构建：前端静态导出、带编译工具的依赖层、运行层。运行层含 Node 26、Playwright Firefox（采集）、`firefox-esr` + `xvfb` + `x11vnc` + `websockify`（页面内登录）、中文字体、`tini`。
- 以 `node` 用户（uid 1000）运行；数据卷 `/data` 需对 uid 1000 可写（Kubernetes 用 `fsGroup: 1000`）。
- `/dev/shm`：Firefox 需要较大的共享内存，Kubernetes 默认 64 MB 不够，挂一个 `emptyDir`（`medium: Memory`，1 GiB）到 `/dev/shm`；`docker run` 用 `--shm-size=1g`。
- 不需要额外的 Linux 能力，不需要特权。
- 单副本，`Recreate` 策略：SQLite 和采集锁都要求同一时间只有一个进程。
- 采集时内存峰值主要是一个无头 Firefox（推测 300–600 MB，未实测），登录时再加一个 Firefox。

```bash
docker run -d --name googlefi-monitor --shm-size=1g -p 127.0.0.1:8080:8080 -v googlefi-data:/data <镜像>
```

## 首次配置

> 本节与下一节描述 `serve` 单用户入口及其网页版。官方平台的配对由网站确认完成（插件发起请求，用户在网页核对 4 位代码），不再生成配对码，见 [platform-api.md](platform-api.md)。

Telegram 连接仅在基本设置的“连接设置”入口中以对话框打开，默认不弹出；弹窗只显示 Telegram 连接内容，不包含 Fi 账号、监控卡片或步骤计数。概览始终显示已有账号和添加入口。各账号的卡表默认展开，可手动折叠。点击卡名编辑限额、提醒阈值和联系人。已删除的卡可在概览底部恢复。Chrome 扩展旧的 `#accounts` 链接会打开概览。网页版设置机器人后，插件用后台配对码连接同一个机器人，再通过 Telegram 链接接通自己；副卡联系人仍通过邀请链接接通。配对成功只表示后台已连接；还需点“前往 Telegram 确认连接”，在完整绑定链接打开的聊天中点“开始”，确认身份后才显示已连接。主卡联系人接通后自动开始定时采集；副卡没有联系人不阻止采集，只是不给它发提醒。曾经成功采集过的后台一旦因配置未就绪而暂停，会开出“采集已暂停”事件并写明原因，恢复后自动关闭。 网页版没有基本设置页，Telegram 连接入口是概览页头的机器人 chip；插件的配对码生成入口随网页版基本设置一起移除，等待插件配对确认页补回。

卡片连接状态按钮位于概览。副卡已连接显示绿色，悬停显示红色，点击后需二次确认；当前确认仅提示“断开连接功能待实现”，不发出断开请求，也不改变卡片状态。主卡行该格留空，不显示连接按钮。

邀请链接 7 天有效、只能用一次；过期或换了 Telegram 账号时，在“联系人”页重新生成。同一个 bot token 不要同时给别的程序做 `getUpdates` 或 webhook，否则机器人收不到 `/start`。

### Chrome 扩展共用机器人

机器人 token 只在后台设置一次。插件不再粘贴相同 token，也不自行接收 Telegram 消息。

1. 在受控网络内打开后台管理页面，生成插件配对码。配对码 10 分钟有效，只能兑换一次。
2. 在插件中填写后台地址和配对码，完成连接。后台地址必须能从当前 Chrome 访问；使用 tailnet 地址时，电脑需要连接对应网络。
3. 从插件生成新的 Telegram 连接链接，打开机器人并点“开始”。后台确认聊天身份后，插件下一轮同步会显示已连接。之前仅保存在插件本机的邀请需要重新生成。
4. 副卡联系人仍通过各自的邀请链接接通。网页版已有的联系人保持独立，不会因为名称相同而自动绑定到插件。

`/usage` 把获准访问的网页版与插件用量合成一份回复，不再按来源分标签，相同内容只显示一次。Chrome 退出或网络中断后，后台只保留最后同步摘要，不会继续采集插件所在电脑的 Fi 账号；以摘要里的“数据采集于”时间为准，不要用旧数据判断为刚采集成功。

插件无法连接时先核对后台地址可达、配对码是否过期及中心连接错误。不要反复手动发送裸 `/start`：聊天绑定必须使用插件生成的完整链接。后台只运行一个接收进程，关闭旧网页标签页不等于停止另一个接收程序。

后台管理 API 的 `GET /api/telegram/relay/clients` 列出已配对客户端的名称和最后同步时间；受控管理页面可用 `DELETE /api/telegram/relay/clients/:id` 解除配对。删除后该客户端的旧凭据立即失效，其他客户端不受影响。客户端凭据丢失或电脑不再使用时应解除对应配对。

插件成功重新配对后会自动解除旧来源，防止机器人继续显示旧数据。新配对失败不会破坏现有连接；若出现“旧后台的连接尚未撤销”提示，新连接仍然可用，但需到原后台解除对应旧客户端。不要把这个提示当作旧来源已清理完成。

## 登录维护

- 失效时（页面红色提示“Google 登录失效”，管理员收到 Telegram 通知），在“设置”页点“登录 Google”，在弹出的浏览器里重新登录，点“登录完成”。
- 每轮采集都会把 Google 刷新后的 Cookie 写回数据库。不要把同一份登录态同时用在别的浏览器或另一个实例上：Google 会轮换会话 Cookie，旧副本可能随之失效。
- 预置登录态（没有图形界面时）：

  ```bash
  # 文件可以是 Playwright storageState JSON，或 Firefox 配置目录里的 cookies.sqlite（同目录的 -wal 文件一并带上）
  kubectl cp ./cookies.sqlite <pod>:/tmp/cookies.sqlite
  kubectl cp ./cookies.sqlite-wal <pod>:/tmp/cookies.sqlite-wal
  kubectl exec <pod> -- node server/src/cli.ts import-storage-state /tmp/cookies.sqlite
  kubectl exec <pod> -- rm /tmp/cookies.sqlite /tmp/cookies.sqlite-wal
  ```

  导入时会打开一次账户页校验，失效或账号与绑定不符时不保存。加 `--no-verify` 可跳过校验直接保存。

## 备份与恢复

数据库包含业务配置、去重记录、Google 登录态和 Telegram token，按凭据保管。

备份（服务运行中即可）：

```bash
kubectl exec <pod> -- node server/src/cli.ts backup /data/backup.db
kubectl cp <pod>:/data/backup.db ./googlefi-monitor-$(date +%F).db
kubectl exec <pod> -- rm /data/backup.db
```

备份文件要送到节点之外保存，同节点的副本不算备份。校验时用 `immutable=1` 打开已完成、脱离运行环境的备份文件，避免 SQLite 尝试打开原数据库的预写日志（WAL）文件。

```bash
sqlite3 "file:./googlefi-monitor-$(date +%F).db?immutable=1" 'PRAGMA integrity_check; PRAGMA user_version;'
```

恢复：

1. 停服务（Deployment 缩到 0）。
2. 把备份文件放到数据卷，命名为 `googlefi-monitor.db`，删除同目录的 `googlefi-monitor.db-wal`、`googlefi-monitor.db-shm`。
3. 启动服务，执行 `status` 确认 `ready: true`、`loginStored: true`。

恢复后已发过的通知不会重发（去重记录在库里）；停机期间的数据不补造，启动后按最近成功采集时间决定是否立即补采。

## 数据保留与清除

**自动清理。** 用量历史与提醒记录保留 12 个月（常量 `RETENTION_DAYS`，`server/src/retention.ts`）。清理挂在服务已有的每分钟维护定时器上，启动后第一次触发即执行，之后每 24 小时一次；`serve` 和平台里每个租户都适用。只删超过期限的行：`samples`、`rounds`、`main_device_usage`、`events` 及其已处理的 `outbox` 记录。每张卡最新的一条读数、每个账号最新的采集轮次（含最新成功轮次）、待发送的通知及其事件不会被删，配置、联系人、登录态等其他数据不动。清理失败只记日志（`历史数据清理失败`），不影响过期检查和采集。扩展本机数据库不在此列。

**清除某个平台用户的全部数据**（用户申请删除时，30 天内处理）。这是离线运维命令，会永久删除数据：

1. 先备份，见上一节和 home-lab 的 `production.md`。
2. 停掉平台（Deployment 副本数设 0），用临时 Pod 或同一数据卷执行命令；服务运行中不要执行。
3. 先看将删除什么（默认 dry-run，不删除）：

   ```bash
   HOSTING_ENVIRONMENT=production PLATFORM_DATA_ROOT=/data/platform ADMIN_EMAILS=... \
     node server/src/cli.ts purge-tenant user@example.com
   ```

4. 确认无误后加 `--confirm` 真正删除：该用户的租户目录（租户 SQLite 与 Google 登录 profile）、登录会话、登录账号与用户记录、白名单条目、成员资料和标签；`registry.sqlite` 中的租户登记与机器人占用一并删除。
5. `ADMIN_EMAILS` 里的管理员邮箱会被拒绝；找不到该邮箱会报错。
6. 恢复服务。移出白名单本身不会删除数据，必须单独执行本命令。

## 监控

每个环境各自对接自己的 Prometheus 和 Grafana：测试环境（Tailscale 内网的 `home-lab-test` 集群）和生产环境（prod-node 上的生产集群，公网域名 `googlefi.panghuli.tech`）互不抓取、互不共用看板。

### 暴露方式

- `/metrics` 和 `/healthz` 只应在集群内可达，不经 Ingress 或隧道。设置 `METRICS_ADDR`（例如 `[::]:9464`）后，它们只在这个端口提供，`LISTEN_ADDR` 对应的端口不再响应这两个路径；Service 增加同名 `metrics` 端口给 Prometheus，Ingress 只指向 80 端口。不设置时保持旧行为：两个路径仍在 `LISTEN_ADDR` 上。
- 每次抓取都从 SQLite 重新生成，不访问 Fi。账号级指标的 `account` 标签是账号 ID 末 4 位；没有任何指标带 Cookie、token、完整 SIM、手机号或邮箱。从未成功采集的卡不导出用量，不导出假 0。
- 计数器（`*_total`）同样从 SQLite 重建，进程重启不清零，`collect` 命令跑的轮次也计入；库里的行被清理时表现为计数器重置，`rate()` / `increase()` 能容忍。

### 指标

标签：`card_id`、`role`（卡级）；`account`（账号级）；`state`、`result`、`status`、`type`（枚举）。另有 prom-client 默认的 `process_*`、`nodejs_*`。

| 指标 | 含义 |
|---|---|
| `googlefi_usage_bytes` | 本账期最近有效用量 |
| `googlefi_limit_bytes` | 限额 |
| `googlefi_warning_ratio` | 提醒阈值比例（下线阈值就是限额本身，没有单独指标） |
| `googlefi_last_success_timestamp_seconds` | 该卡最近成功采集时间 |
| `googlefi_collection_success` | 该卡最近一轮是否成功 |
| `googlefi_cycle_start_timestamp_seconds` | 当前账期起点 |
| `googlefi_card_consecutive_failures` | 该卡连续采集失败的轮数 |
| `googlefi_card_stale` | 该卡是否超过过期时限没有成功采集 |
| `googlefi_unconfigured_cards{account}` | 该账号最近一次完整列表核验的未配置卡数 |
| `googlefi_inventory_last_success_timestamp_seconds{account}` | 该账号最近完整列表核验时间 |
| `googlefi_login_ok{account}` | 该账号登录态是否有效 |
| `googlefi_collection_last_round_ok{account}` / `_duration_seconds` / `_timestamp_seconds` | 该账号最近一轮采集的结果、耗时（整秒）、结束时间 |
| `googlefi_collection_rounds_total{account,result}` | 已结束的采集轮次，`result` 为 `ok` / `failed` |
| `googlefi_collection_duration_seconds_total{account}` | 已结束轮次的累计耗时；与上一行相除得平均时延 |
| `googlefi_config_ready` | 配置是否就绪；0 表示采集已暂停 |
| `googlefi_hosting_enabled` | 后台托管登录是否开启 |
| `googlefi_collection_interval_seconds` / `_timeout_seconds` / `googlefi_stale_after_seconds` | 配置的间隔、超时，以及过期时限 2 × 间隔 + 超时 |
| `googlefi_outbox_pending_messages` | 待发送的 Telegram 通知数（含等待重试） |
| `googlefi_outbox_oldest_due_age_seconds` | 已到发送时间仍未发出的最早一条已等待的秒数；没有积压为 0 |
| `googlefi_outbox_messages_total{status}` / `googlefi_relay_messages_total{status}` | 通知发件箱、插件中继消息按状态统计 |
| `googlefi_incidents_open{type}` | 未关闭的事件数，按事件类型 |
| `googlefi_disconnected` / `googlefi_action_state{state}` | 下线功能未上线：前者恒为 0，后者恒为 `none` |

没有登录会话或失败登录计数：服务本身没有账号体系，登录态只有 `googlefi_login_ok`。

### 告警

`deploy/kubernetes/prometheusrule.yaml` 给出规则：

| 规则 | 条件 | 级别 |
|---|---|---|
| `GoogleFiMonitorDown` | 抓取失败 5 分钟 | critical |
| `GoogleFiInventoryStale` | 某账号完整列表核验超过 `googlefi_stale_after_seconds` | warning |
| `GoogleFiLoginInvalid` | 某账号登录态失效 10 分钟 | warning |
| `GoogleFiCollectionPaused` | 配置未就绪 30 分钟 | warning |
| `GoogleFiCollectionFailing` | 某账号最近一轮失败持续 2 小时 | warning |
| `GoogleFiCardStale` | 某卡过期 10 分钟 | warning |
| `GoogleFiNotificationBacklog` | 到期通知超过 15 分钟没发出 | warning |
| `GoogleFiNotificationFailed` | 1 小时内有通知被永久拒绝 | warning |

抓取目标整个消失（Deployment 被删）时 `up` 没有序列，这些规则不会触发；是否加 `absent()` 规则取决于该环境是否一定部署了本服务。

### 各环境怎么套用

`deploy/` 是示例，不绑定任何集群：`kubectl kustomize deploy` 渲染出 ServiceMonitor、PrometheusRule 和仪表盘 ConfigMap（`grafana_dashboard: "1"`，Grafana sidecar 按这个标签加载）。`deploy/kubernetes/deployment-ops-port.yaml` 是 Deployment / Service 增加 `metrics` 端口的写法。各环境按下表调整后放进自己的 GitOps 仓库：

| 项 | 测试环境 | 生产环境 |
|---|---|---|
| Prometheus 发现 | 不要求标签，抓取所有命名空间的 ServiceMonitor、PrometheusRule | 同左 |
| 告警级别 | `severity` 改成 `info`，Alertmanager 丢弃，只在 Prometheus / Grafana 里看 | 保持 `warning` / `critical`，走既有路由 |
| 看板 | 放进 `monitoring` 命名空间，sidecar 加载 | 同左，用生产自己的 Grafana |

Grafana 看板：`deploy/grafana/googlefi-monitor.json`，数据源用变量 `datasource`，导入时选该环境的 Prometheus。面板：服务可用、采集运行、各账号登录态、完整列表核验、各卡用量占比与累计、采集成功率与时延、各卡状态、通知队列与失败、未关闭事件、进程内存 / CPU / 事件循环。

校验：`kubectl kustomize deploy` 渲染；规则用 `promtool check rules`（先取出 `spec.groups` 另存为规则文件）。

## 主卡换手机

同一绑定账号下更换主卡手机后，无需删除旧主卡或重新添加主卡。下一次成功采集会在主卡唯一且没有标识冲突时更新设备绑定，原配置及历史记录继续使用，既有的单卡采集失败和未配置主卡事件随采集恢复。主卡用量按本账期各手机已采集的读数汇总；旧手机不再可读时保留最后读数，未上报的延迟流量无法补采。配置历史可查看“设备绑定已更新”。主卡名称与其他卡片一样始终跟随 Google Fi，同步不会改变限额、提醒比例或联系人。

如果列表中出现多张主卡、账号绑定不同或旧设备仍存在，程序不会自动合并，请先核实账号及卡列表。新出现的纯流量副卡仍需扫描后配置，不会继承主卡或其他副卡的联系人和限额。

## 从独立机器人接入迁移

升级后台和扩展后，让后台成为该机器人的唯一消息接收端，并用配对码连接插件。不要把 token 从后台迁移到插件，也不要同时运行仍然直接轮询 Telegram 的旧版扩展。迁移前备份两端数据库；本地采集历史不上传，只有配对完成后的联系人摘要进入中心。

`export-telegram-token` 会导出并移除后台 token，不用于共用机器人配置。已经执行过该命令时，需要重新在后台设置机器人 token，然后再给插件配对。整个过程中不要把 token 粘贴到聊天、Issue 或日志。

## 升级与回滚

- 部署走 GitOps：改 home-lab 里的镜像 tag 再由 Flux 应用，直接给 Deployment 执行 `set image` 不是持久做法，会被覆盖。
- 同一个机器人 token 同一时刻只能有一个轮询者，否则 Telegram 返回 409；升级时先让旧进程退出，生产应使用独立于测试的官方机器人。单副本加 `Recreate` 策略即为此。
- 升级前先取得一致性备份，保存到数据卷之外并校验可打开。备份含 Google 登录态和机器人 token，只放受控位置，不提交仓库，不打印内容。
- 版本若改过数据库 schema，只退镜像不恢复升级前的备份不构成可靠回滚；回滚会丢失升级后新增的数据，故障版本的数据库副本应保留用于排查。

镜像构建、节点导入、GitOps 推送、生产数据库备份恢复和 Pod 切换按发布授权执行；本文只记录原则，不代表这些生产变更已经执行。
