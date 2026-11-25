# 运行与维护

## 环境变量

| 变量 | 默认 | 说明 |
|---|---|---|
| `DATA_DIR` | `/data` | SQLite（`googlefi-monitor.db`）和采集锁文件所在目录 |
| `LISTEN_ADDR` | `127.0.0.1:8080` | 监听地址；镜像内设为 `0.0.0.0:8080` |

没有其他配置项。镜像内部另设 `PLAYWRIGHT_BROWSERS_PATH=/ms-playwright`（浏览器安装位置），不用改。

## 命令

```bash
node server/src/cli.ts serve                          # 管理页面 + API + /metrics + 定时采集
node server/src/cli.ts collect                        # 手动采集一轮（与 serve 用文件锁互斥）
node server/src/cli.ts status                         # 配置是否完整、登录态、最近一轮结果
node server/src/cli.ts backup <目标文件>               # 在线备份数据库
node server/src/cli.ts import-storage-state <文件>     # 导入登录态，见下文
```

镜像的入口是 `node server/src/cli.ts`，默认参数 `serve`；在容器里执行其他命令：`kubectl exec <pod> -- node server/src/cli.ts status`。

## 端点

| 路径 | 用途 |
|---|---|
| `/` | 管理页面 |
| `/healthz` | 存活与就绪检查，进程能响应即返回 `ok`；登录失效等业务状态不影响 |
| `/metrics` | Prometheus 指标 |
| `/api/*` | 页面使用的 JSON API；写操作要求 `Origin` 与本站一致 |
| `/api/login/vnc` | 登录时的 WebSocket，反向代理需放行 WebSocket 升级 |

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

在管理页面按“首次配置向导”：登录 Google Fi → 扫描卡片 → 设置 Telegram bot token → 生成主卡联系人的邀请链接并在手机上点 Start → 为副卡联系人填名称、勾选关联的副卡，把生成的邀请链接发给对方。主卡联系人接通、每张卡都有联系人后自动开始定时采集。

邀请链接 7 天有效、只能用一次；过期或换了 Telegram 账号时，在“联系人”页重新生成。同一个 bot token 不要同时给别的程序做 `getUpdates` 或 webhook，否则机器人收不到 `/start`。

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

备份文件要送到节点之外保存，同节点的副本不算备份。

恢复：

1. 停服务（Deployment 缩到 0）。
2. 把备份文件放到数据卷，命名为 `googlefi-monitor.db`，删除同目录的 `googlefi-monitor.db-wal`、`googlefi-monitor.db-shm`。
3. 启动服务，执行 `status` 确认 `ready: true`、`loginStored: true`。

恢复后已发过的通知不会重发（去重记录在库里）；停机期间的数据不补造，启动后按最近成功采集时间决定是否立即补采。

## 监控

- Prometheus 抓 `/metrics`。指标见下表；标签只有 `card_id`、`role`，动作状态另有 `state`。从未成功采集的卡不导出用量，不导出假 0。
- Grafana 看板：`deploy/grafana/googlefi-monitor.json`，数据源用变量 `datasource`，导入时选 Prometheus。

| 指标 | 含义 |
|---|---|
| `googlefi_usage_bytes` | 本账期最近有效用量 |
| `googlefi_limit_bytes` | 限额 |
| `googlefi_warning_ratio` / `googlefi_action_ratio` | 阈值比例 |
| `googlefi_last_success_timestamp_seconds` | 该卡最近成功采集时间 |
| `googlefi_collection_success` | 该卡最近一轮是否成功 |
| `googlefi_cycle_start_timestamp_seconds` | 当前账期起点 |
| `googlefi_unconfigured_cards{account}` | 该账号最近一次完整列表核验的未配置卡数；`account` 是账号 ID 末 4 位 |
| `googlefi_inventory_last_success_timestamp_seconds{account}` | 该账号最近完整列表核验时间 |
| `googlefi_disconnected` | 已确认下线（当前版本恒为 0） |
| `googlefi_action_state{state}` | 下线动作状态（当前版本恒为 `none`） |
| `googlefi_login_ok{account}` | 该账号登录态是否有效 |

建议的运行告警（在 Grafana 或 Prometheus 规则里配）：抓取端点不可达；`time() - googlefi_inventory_last_success_timestamp_seconds`（每个账号各一条）超过 2 × 采集间隔 + 超时。


## 主卡换手机

同一绑定账号下更换主卡手机后，无需删除旧主卡或重新添加主卡。下一次成功采集会在主卡唯一且没有标识冲突时更新设备绑定，原配置及历史记录继续使用，既有的单卡采集失败和未配置主卡事件随采集恢复。主卡用量按本账期各手机已采集的读数汇总；旧手机不再可读时保留最后读数，未上报的延迟流量无法补采。配置历史可查看“设备绑定已更新”。页面上的主卡名称保留用户原配置。

如果列表中出现多张主卡、账号绑定不同或旧设备仍存在，程序不会自动合并，请先核实账号及卡列表。新出现的纯流量副卡仍需扫描后配置，不会继承主卡或其他副卡的联系人和限额。

## 把机器人交给扩展

机器人只给扩展用：服务器不再轮询、不再发送提醒，也不再接受 token 和邀请。同一个机器人不能被服务器和扩展同时轮询，否则互相抢更新。要把服务器上已保存的 bot token 转给扩展：

```bash
node --experimental-strip-types server/src/cli.ts export-telegram-token
```

命令把 token 打印到标准输出，并从服务器数据库里移除；随后重启服务，让它不再使用这个机器人，再把 token 粘贴到扩展设置里的「粘贴并保存」。
