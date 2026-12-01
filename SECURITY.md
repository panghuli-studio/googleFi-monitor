# Security Policy

## Reporting a vulnerability

Do not open a public issue. Use **Security → Report a vulnerability** on GitHub, or email [googlefi@panghuli.tech](mailto:googlefi@panghuli.tech). Include the affected version or commit and the steps to reproduce. Never include real accounts, phone numbers, cookies or tokens.

Only the latest `main` is supported.

## What a deployment must protect

- A self-hosted server stores the Google web session created by signing in through its built-in browser. **That session can access your whole Google account**, not only Google Fi.
- Keep the server on localhost or a private network (VPN, tailnet). If it must be reachable from the internet, put it behind HTTPS and use a long, unique `ADMIN_PASSWORD`.
- Protect the data directory and its backups like a password.
- The extension keeps its database, including your Telegram bot token, in your browser profile.
