# Usage Monitor for Google Fi™

English | [简体中文](README.zh-CN.md)

Track data usage per SIM on a Google Fi plan and get Telegram alerts before a line hits its limit. Useful if you manage a plan with data-only SIMs shared with family or other people.

It runs entirely on hardware you control: as a Chrome extension, optionally paired with your own server that keeps collecting while Chrome is closed. There is no hosted service and no data is sent to the developer.

> [!IMPORTANT]
> This project is not affiliated with Google. Google Fi is a trademark of Google LLC.

## Features

- Usage per SIM for the current billing cycle, cycle dates and a daily chart; up to 5 Fi accounts
- A data limit and warning threshold per SIM, each notified once per cycle
- Telegram alerts through your own bot; contacts join with one-time invite links and can ask `/usage`
- Alert history: thresholds, limits, sign-in problems, collection failures, new cycles
- Chrome extension: toolbar popup, settings page, desktop notifications, light and dark themes
- Self-hosted server (optional): web page with the same layout as the extension, scheduled collection, `/healthz` and Prometheus `/metrics`

Reaching a limit only sends alerts; automatic disconnection is not implemented. You can manually disconnect a data-only SIM after explicit confirmation. Main lines cannot be disconnected. The user interface is currently Chinese only.

## How it works

```mermaid
flowchart LR
    Ext["Chrome extension"]
    Server["Your server (optional)<br/>web page, SQLite, headless Firefox"]
    Fi["fi.google.com/account"]
    TG["Telegram Bot API"]

    Ext -- "local mode: reads the account page" --> Fi
    Ext -- "local mode: your bot" --> TG
    Ext -- "paired: read-only snapshot" --> Server
    Server -- "scheduled collection" --> Fi
    Server -- "your bot" --> TG
```

| | Extension only | Extension + your server |
|---|---|---|
| Who reads Google Fi | Your Chrome, with its own Google session | The server, with a session you create on it |
| Runs while Chrome is closed | No | Yes |
| Where data lives | The extension's local database | SQLite on your server |
| Setup | Load the extension | Deploy the server, then pair the extension |

Each collection loads `https://fi.google.com/account` once per account and parses that one page; nothing is clicked or submitted.

## Quick start: self-hosted server

Requires Docker with Compose.

<!-- CI runs these steps through scripts/selfhost-smoke.sh; change the script together with this section. -->
```bash
git clone https://github.com/panghuli-studio/googleFi-monitor.git
cd googleFi-monitor
docker compose up -d --build --wait
docker compose exec googlefi-monitor cat /data/admin-password
```

Open <http://localhost:8080> and sign in with that password. The page then walks you through signing in to Google Fi in a browser that runs on the server.

To reach it from other machines, put it behind HTTPS (reverse proxy or tunnel, with WebSocket upgrade allowed) and set `PUBLIC_URL` to that address. Plain `http` is accepted only for localhost, LAN and tailnet addresses.

### Configuration

| Variable | Default | Purpose |
|---|---|---|
| `PUBLIC_URL` | `http://localhost:<port>` | Address you open in the browser; writes from other origins are rejected |
| `ADMIN_PASSWORD` | generated | 10–128 characters. If unset, one is written to `DATA_DIR/admin-password` |
| `DATA_DIR` | `/data` | SQLite database, sessions and the generated password |
| `LISTEN_ADDR` | `0.0.0.0:8080` in the image | Listen address |
| `METRICS_ADDR` | unset | Serve `/healthz` and `/metrics` only on this address |
| `AUTH_SECRET` | generated | Session signing secret, at least 32 characters |

Backups, upgrades, monitoring and the other commands are in [docs/operations.md](docs/operations.md).

## Chrome extension

Requires Node.js 26 and Chrome 144 or newer.

```bash
npm ci && npm --prefix web ci
npm run build:extension:production
```

Open `chrome://extensions`, enable developer mode and load `extension/dist/production/chrome-mv3`.

- **Local mode** needs only your Google Fi sign-in in Chrome, plus a bot token from [@BotFather](https://t.me/BotFather) for Telegram alerts.
- **With your server**: turn on 「托管」 on the overview page, enter the server address, allow access to that host, then confirm the four-digit code on the server's page. The server needs a Telegram bot configured first.

## Security

Read this before deploying a server.

- The Google session saved on your server is a normal web sign-in. It can access **your whole Google account**, not only Google Fi. Protect the host, the data volume and its backups as you would a password.
- The database also holds your Telegram bot token.
- There is one administrator password and no second factor. Sign-in is rate limited; behind a reverse proxy the limit is shared by all clients.
- Prefer keeping the server on a private network or tailnet.

Report vulnerabilities privately through [GitHub security advisories](https://github.com/panghuli-studio/googleFi-monitor/security/advisories/new), not in public issues.

## Limitations

- Google Fi has no public usage API. The account page is parsed, so a page change can break collection; it then reports an error instead of writing zeros.
- Fi's own figures lag by roughly a day.

## Development

Server: Node.js 26 running TypeScript directly, Hono, better-sqlite3, grammY, Playwright, Better Auth. Web: Next.js static export, Tailwind, shadcn (Base UI). Extension: WXT, React, sql.js.

```bash
npm ci && npm --prefix web ci
npx playwright install firefox
npm --prefix web run build
DATA_DIR=./data node server/src/cli.ts serve

npm run lint && npm run typecheck && npm test && npm run build   # before committing
```

| Path | Contents |
|---|---|
| `server/` | Collection, parsing, rules, notifications, HTTP API, tests |
| `web/` | Web page; its components are shared with the extension |
| `extension/` | Chrome extension |
| `docs/` | Documentation, see [docs/README.md](docs/README.md) |
| `deploy/` | Grafana dashboard and Kubernetes examples |

## Contributing

Bug reports and ideas are welcome through the [issue forms](https://github.com/panghuli-studio/googleFi-monitor/issues/new/choose). Never include cookies, passwords, bot tokens, phone numbers or SIM identifiers. Code and comments are written in English; see [AGENTS.md](AGENTS.md) for conventions.

## License

Source-available under the [PolyForm Noncommercial License 1.0.0](LICENSE): free to use, modify and share for noncommercial purposes, keeping the license and the `Required Notice` line. Commercial use needs separate permission from the author. This is not an OSI-approved open source license.
