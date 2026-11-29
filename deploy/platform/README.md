# 平台运行配置

> [!WARNING]
> 已停用：官方托管平台于 2026-11-29 取消。本文描述仓库里尚未删除的 `serve-platform` 代码（#103 删除），不适用于自建部署。

镜像默认使用 `serve-platform`。测试、生产分别参考对应的 `*.env.example`，实际秘密由各环境 Secret 注入，样例不得填真实凭据后提交。`PLATFORM_DATA_ROOT` 还会追加环境子目录，两个部署必须分别使用独立持久卷。

- 测试入口：`https://googlefi.tail1eafd1.ts.net`；Google 回跳：`https://googlefi.tail1eafd1.ts.net/api/auth/callback/google`。
- 生产入口：`https://googlefi.panghuli.tech`；Google 回跳：`https://googlefi.panghuli.tech/api/auth/callback/google`。
- `DATA_ENCRYPTION_KEY`：每环境独立的 32 字节随机 Base64 密钥。更换会使原有加密字段无法解密，必须保留安全备份并安排迁移。
- `SESSION_SECRET`：每环境独立随机值，满足认证库长度要求。
- Google OAuth 和 Turnstile 必须包含对应环境域名，缺少时认证模块拒绝登录，不能临时改用单用户裸管理入口。
- `OFFICIAL_BOT_TOKEN`、`OFFICIAL_BOT_USERNAME` 为该环境唯一的官方机器人。切换测试部署前先停旧轮询者；生产应使用另一个 bot，避免 409 冲突及用户收到测试提醒。
- 公网反向代理仅暴露应用端口 8080；9090 仅给集群内健康检查，不经公网 Tunnel。
- noVNC 的 `/api/login/vnc` 需放行 WebSocket 升级，保持同源 Cookie；不能通过另一条未认证的 VNC 路由直连内部端口。

部署前先完成真实 Google 登录、两个白名单用户的数据隔离、两类 bot 及生产域名路由验收。本次配置仅为准备文件，不会创建 DNS、部署容器或发布扩展。

`base/` 提供单副本、`Recreate` 更新策略及独立 PVC，防止滚动更新时两个 Pod 同时轮询官方 bot。`test/` 和 `production/` 是不同命名空间的 Kustomize 覆盖，分别引用本命名空间中的 `googlefi-platform-secrets`；先准备命名空间、对应 Secret 并替换已审核的镜像版本，再交给各环境的部署流水线。配置中没有实际密钥，不会自动创建资源。

预览配置（只渲染，不部署）：

```sh
kubectl kustomize deploy/platform/test
kubectl kustomize deploy/platform/production
```

域名、Cloudflare Tunnel 与 Traefik 路由在基础设施仓库单独配置；仅路由应用的 8080 端口，不把 ops 端口纳入公网入口。
