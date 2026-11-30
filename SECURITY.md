# Security Policy

[中文](#安全策略)

## Reporting a vulnerability

Do not open a public issue. Use **Security → Report a vulnerability** on GitHub, or email [googlefi@panghuli.tech](mailto:googlefi@panghuli.tech). Include the affected version or commit and the steps to reproduce. Never include real accounts, phone numbers, cookies or tokens.

Only the latest `main` is supported.

## What a deployment must protect

- A self-hosted server stores the Google web session created by signing in through its built-in browser. **That session can access your whole Google account**, not only Google Fi.
- Keep the server on localhost or a private network (VPN, tailnet). If it must be reachable from the internet, put it behind HTTPS and use a long, unique `ADMIN_PASSWORD`.
- Protect the data directory and its backups like a password.
- The extension keeps its database, including your Telegram bot token, in your browser profile.

## 安全策略

**报告漏洞：** 不要开公开 issue。请用 GitHub 的 **Security → Report a vulnerability**，或发邮件到 [googlefi@panghuli.tech](mailto:googlefi@panghuli.tech)。写明版本或提交号和复现步骤，不要附带真实账号、号码、Cookie 或 token。只维护最新的 `main`。

**部署时必须保护：**

- 自建服务器保存你在内置浏览器里登录得到的 Google 网页会话。**这个会话能访问你的整个 Google 账号**，不只是 Google Fi。
- 服务器只放在本机或私有网络（VPN、tailnet）。必须公网访问时，前面加 HTTPS，并用足够长且独立的 `ADMIN_PASSWORD`。
- 像保护密码一样保护数据目录和备份。
- 插件的数据库（包括 Telegram 机器人 token）保存在你的浏览器配置里。
