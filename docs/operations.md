# 运行与维护

## 部署

自建服务器就是 `serve` 进程：网页、接口、定时采集和 Telegram 都在里面，数据是 `DATA_DIR` 下的 SQLite。最简单的方式是仓库根目录的 `compose.yaml`：

```bash
docker compose up -d --build --wait
docker compose exec googlefi-monitor cat /data/admin-password
```

镜像默认运行 `serve`。

升级：`git pull` 后重新执行 `docker compose up -d --build`。数据库在启动时自动迁移；升级前先备份。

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

| 路径 | 用途 |
|---|---|
| `/` | 管理页面 |
| `/healthz` | 存活与就绪检查，进程能响应即返回 `ok`；登录失效等业务状态不影响 |
| `/metrics` | Prometheus 指标 |
| `/api/*` | 页面使用的 JSON API；写操作要求 `Origin` 与本站一致 |
| `/api/login/vnc` | 登录时的 WebSocket，反向代理需放行 WebSocket 升级 |
| `/api/telegram/relay/pairing` | 受控管理页面生成一次性插件配对码；不可跨来源调用 |
| `/relay/*` | 插件配对及同步；配对后的请求必须携带独立客户端凭据 |
| `/auth/status`、`/auth/login` | 管理员登录 |
| `/api/login/status` | 远程浏览器里是否已出现登录 Cookie |
| `/relay/info`、`/relay/pair/start`、`/api/pair/:id` | 插件发起连接，管理员在网页核对 4 位代码后批准 |
| `/api/notify` | 通知开关（`PUT {"enabled":false}`），默认开启；关闭后不再生成或发送 Telegram 提醒，联系人和设置保留；状态见 `/api/state` 的 `telegram.notify` |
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

1. 打开 `PUBLIC_URL`，用管理员密码登录。
2. 首次打开会弹出“登录 Google Fi”，在服务器内的浏览器里登录；成功后自动保存并读取卡片。要粘贴账号或密码，点一下画面里的输入框后按 `⌘V` / `Ctrl+V`（内容会逐字打进去）。
3. 打开概览上的“通知”开关，填写自己的 Telegram 机器人 token，按链接在 Telegram 里接通自己；副卡联系人用邀请链接接通。同一个 token 不要同时给别的程序做 `getUpdates` 或 webhook。
4. 点卡名设置限额、提醒阈值和联系人。登录并读到卡片后即开始定时采集，不需要先配置 Telegram。

### 连接 Chrome 插件

在插件概览打开“托管”，填服务器地址并允许访问；在打开的网页上核对 4 位代码并确认。服务器不需要设置机器人；没设置时托管照常工作，只是服务器不发通知。网页概览的“托管”开关可查看已连接的插件、逐个断开或整体关闭。

### 手动断开副卡

在概览点副卡的连接图标并二次确认后，会执行一次真实断开，再重新核对官方账户页；结果未知时不重复发送。主卡不能断开。断开成功后这张卡不再出现在概览和弹窗的卡列表里，数据库里的卡、联系人和历史用量保留，结果记在提醒记录。实现与验证范围见 [disconnect-testing.md](disconnect-testing.md)。


## 登录维护

- 失效时（页面红色提示“Google 登录失效”，管理员收到 Telegram 通知），网页概览的提示上点“重新登录”，在弹出的浏览器里登录，成功后自动完成。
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

**自动清理。** 用量历史与提醒记录保留 12 个月（常量 `RETENTION_DAYS`，`server/src/retention.ts`）。清理挂在服务已有的每分钟维护定时器上，启动后第一次触发即执行，之后每 24 小时一次；对服务器数据库适用。只删超过期限的行：`samples`、`rounds`、`main_device_usage`、`events` 及其已处理的 `outbox` 记录。每张卡最新的一条读数、每个账号最新的采集轮次（含最新成功轮次）、待发送的通知及其事件不会被删，配置、联系人、登录态等其他数据不动。清理失败只记日志（`历史数据清理失败`），不影响过期检查和采集。扩展本机数据库不在此列。

## 监控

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
| `googlefi_disconnected` / `googlefi_action_state{state}` | 前者表示已断开的卡：手动断开后由官网状态确认，或采集时发现卡在 Google Fi 中已断开或移除；手动动作结果见 `card_disconnect` 事件，自动断开仍未上线 |

没有管理员登录相关的指标；Google 登录态见 `googlefi_login_ok`。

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

### 套用示例清单

`deploy/` 是示例，不绑定任何集群：`kubectl kustomize deploy` 渲染出 ServiceMonitor、PrometheusRule 和仪表盘 ConfigMap（`grafana_dashboard: "1"`，Grafana sidecar 按这个标签加载）。`deploy/kubernetes/deployment-ops-port.yaml` 是 Deployment / Service 增加 `metrics` 端口的写法。按自己环境调整告警级别和命名空间。

Grafana 看板：`deploy/grafana/googlefi-monitor.json`，数据源用变量 `datasource`，导入时选该环境的 Prometheus。面板：服务可用、采集运行、各账号登录态、完整列表核验、各卡用量占比与累计、采集成功率与时延、各卡状态、通知队列与失败、未关闭事件、进程内存 / CPU / 事件循环。

校验：`kubectl kustomize deploy` 渲染；规则用 `promtool check rules`（先取出 `spec.groups` 另存为规则文件）。

## 主卡换手机

同一绑定账号下更换主卡手机后，无需删除旧主卡或重新添加主卡。下一次成功采集会在主卡唯一且没有标识冲突时更新设备绑定，原配置及历史记录继续使用，既有的单卡采集失败和未配置主卡事件随采集恢复。主卡用量按本账期各手机已采集的读数汇总；旧手机不再可读时保留最后读数，未上报的延迟流量无法补采。配置历史可查看“设备绑定已更新”。主卡名称与其他卡片一样始终跟随 Google Fi，同步不会改变限额、提醒比例或联系人。

如果列表中出现多张主卡、账号绑定不同或旧设备仍存在，程序不会自动合并，请先核实账号及卡列表。新出现的纯流量副卡仍需扫描后配置，不会继承主卡或其他副卡的联系人和限额。

## 升级与回滚

- 升级前先取得一致性备份，保存到数据卷之外并校验可打开。备份含 Google 登录态和机器人 token，只放受控位置，不提交仓库，不打印内容。
- 同一个机器人 token 同一时刻只能有一个轮询者，否则 Telegram 返回 409；升级时让旧进程先退出，不要同时运行两个实例。
- 版本若改过数据库结构，只退程序版本而不恢复升级前的备份不构成可靠回滚；故障版本的数据库副本应保留用于排查。
