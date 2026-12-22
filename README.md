<!-- studio-header:start -->
<div align="center">

<a href="https://github.com/panghuli-studio"><img src="https://avatars.githubusercontent.com/u/314172019?v=4" alt="googleFi-monitor" width="88" height="88"></a>

# googleFi-monitor

**Chrome extension that tracks Google Fi data usage per SIM and sends Telegram alerts before a line hits its limit; optional self-hosted server.**

<a href="#overview">Overview</a> · <a href="#quick-start">Quick start</a> · <a href="#development">Development</a> · <a href="https://github.com/panghuli-studio/googleFi-monitor/issues">Issues</a> · <a href="#support">Support</a>

<a href="https://github.com/panghuli-studio/googleFi-monitor/actions/workflows/ci.yml"><img src="https://github.com/panghuli-studio/googleFi-monitor/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI"></a>

</div>
<!-- studio-header:end -->

<a id="overview"></a>

## Overview

[![Watch the narrated English demo on YouTube](docs/store/assets/video-cover.png)](https://youtu.be/khT-ZRafuGU)

Watch the 80-second demo with narration and captions in [English](https://youtu.be/khT-ZRafuGU) or [中文](https://youtu.be/n1QvuEastGM).

[Screenshot archive: website, Chrome extension, iOS and Android](docs/screenshots/README.md). Store-submitted assets are identified separately from current demo captures.

![Overview: usage per SIM with limits and contacts](docs/store/assets/en/overview.png)

![Alert history](docs/store/assets/en/events.png)

> [!IMPORTANT]
> This project is not affiliated with Google. Google Fi is a trademark of Google LLC.

## Capabilities

| Capability | In Chrome | With your own server |
|---|---|---|
| Accounts and readings | Discover up to five signed-in Fi accounts; group SIMs by account; choose each account's collection interval | Collect on the server while Chrome is closed; keep separate Google sessions per account |
| Usage | Per-SIM limits and warning thresholds, billing cycles and daily trends | The same readings in the extension and server dashboard |
| Contacts and accounting | Link SIMs to contacts; open Telegram chats; copy optional WeChat handles; edit USD monthly fees and manually track next-cycle payments | Manage server contacts, invitations, SIM settings and alert history from the paired extension |
| Telegram | Your own bot sends threshold alerts; contacts can query `/usage` and `/daily`, mute usage alerts and opt into `/remind` payment reminders | Main contacts can manage SIMs within their accounts, compose a broadcast and confirm its recipient count before sending |
| Disconnect | Confirmed manual disconnect for data-only SIMs | Optional automatic disconnect after a fresh at-limit reading, plus confirmed manual and bot actions; main SIMs are always protected |
| Display and privacy | Chinese/English, light/dark themes; data stays in your browser | Data stays on the server you operate; the developer receives none |

Payment status is a manual record, not a payment service. Automatic disconnect is a **server-only, per-SIM opt-in**: one persisted attempt per billing cycle, with verification before and after; an unknown outcome is never retried. `/usage` uses text progress bars; `/daily` groups readings by billing cycle. Details: [Telegram and collection architecture](docs/architecture.md), [disconnect verification](docs/disconnect-testing.md).

<a id="using-it"></a>
<a id="quick-start"></a>

## Quick start

### Install

[Install Usage Monitor for Google Fi™ from the Chrome Web Store](https://chromewebstore.google.com/detail/usage-monitor-for-google/oamlgbandmlhnepfjennbkakemkpoimk). Requires Chrome 144 or newer.

For development or a local build, see [Build the extension](#build-the-extension).

### Get started

1. Sign in to Google Fi in Chrome. In the extension popup, choose to connect Google Fi and pick your account on the Fi site; the extension finds your SIMs on its own. Up to 5 Fi accounts.
2. On the overview page, set a data limit, a warning threshold and a contact for each SIM. Each one alerts once per billing cycle.
3. Optional, Telegram alerts: turn on the notifications switch and enter a bot token from [@BotFather](https://t.me/BotFather). Contacts join through one-time invite links and can ask `/usage` or `/daily`.
4. Optional, keep collecting while Chrome is closed: [run your own server](#quick-start-self-hosted-server), then turn on the hosting switch on the overview page, enter its address, allow access to that host and confirm the four-digit code on the server's page.

Good to know:

- The extension collects while Chrome is running; the Fi page and the settings page can stay closed.
- The server automatically disconnects opted-in data-only SIMs after a fresh at-limit reading and verifies the result. Each SIM gets at most one automatic attempt per billing cycle; unknown outcomes are never resent. Local extension monitoring still only alerts at the limit. Confirmed manual disconnect is also available; main lines cannot be disconnected.
- Google Fi has no public usage API, so the account page is parsed. A page change can break collection; it then reports an error instead of writing zeros. Fi's own figures lag by roughly a day.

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

- **Extension only**: your Chrome loads `https://fi.google.com/account` once per account with the Google sign-in it already has, parses that one page and stores the result in the extension's local database. Nothing is clicked or submitted.
- **With your server**: the server does the same with a headless Firefox and a Google session you create on it, stores data in SQLite, and keeps running while Chrome is closed. The extension stops collecting, displays the server snapshot and uses its paired connection to manage supported server settings and contacts.

Details: [docs/architecture.md](docs/architecture.md).

PR checks, full regression and release acceptance: [docs/ci.md](docs/ci.md).

The public website at <https://googlefi.panghuli.tech> is maintained in [site/](site/README.md) in this repository.

## Privacy

**The developer runs no server and does not receive, store or view any of your data.**

- Data stays in your browser (IndexedDB) and, if you run one, on your own server. The raw account page is parsed and not saved.
- The extension uses the Google sign-in already in Chrome. It does not read, export or save your Google password or cookies.
- Requests go only to Google Fi (your own account page), Telegram (only after you turn on alerts; messages contain SIM names and usage) and the server address you enter (only after you turn on hosting and confirm on the server).
- No ads, analytics, profiling or tracking. Data is not sold.
- Uninstalling the extension deletes its data. On a server, usage history and alerts are cleaned up after 12 months; deleting the data directory removes the rest.

If you run a server, the Google session saved on it is a normal web sign-in that can access **your whole Google account**, not only Google Fi. Protect the host, the data volume and its backups as you would a password; the database also holds your Telegram bot token. There is one administrator password and no second factor, so prefer a private network or tailnet.

Full policy: <https://googlefi.panghuli.tech/privacy> ([source](docs/store/privacy.md)).

<a id="for-developers"></a>
<a id="development"></a>

## Development

Server: Node.js 26 running TypeScript directly, Hono, better-sqlite3, grammY, Playwright, Better Auth. Web: Next.js static export, Tailwind, shadcn (Base UI). Extension: WXT, React, sql.js. Conventions are in [AGENTS.md](AGENTS.md); all docs are indexed in [docs/README.md](docs/README.md).

### Local development

```bash
npm ci && npm --prefix web ci && npm --prefix site ci
npx playwright install firefox
npm --prefix web run build
DATA_DIR=./data node server/src/cli.ts serve

npm run lint && npm run typecheck && npm test && npm run build   # before committing
```

### Build the extension

Requires Node.js 26 and Chrome 144 or newer.

```bash
npm ci && npm --prefix web ci && npm --prefix site ci
npm run build:extension:production
```

Open `chrome://extensions`, enable developer mode and load `extension/dist/production/chrome-mv3`. Test builds, local data and browser tests: [extension/README.md](extension/README.md), [docs/extension-ui.md](docs/extension-ui.md).

### Quick start: self-hosted server

Requires Docker with Compose.

<!-- The manual Self-host workflow runs scripts/selfhost-smoke.sh; change it together with this section. -->
```bash
git clone https://github.com/panghuli-studio/googleFi-monitor.git
cd googleFi-monitor
docker compose up -d --build --wait
docker compose exec googlefi-monitor cat /data/admin-password
```

Open <http://localhost:8080> and sign in with that password. The page then walks you through signing in to Google Fi in a browser that runs on the server.

To reach it from other machines, put it behind HTTPS (reverse proxy or tunnel, with WebSocket upgrade allowed) and set `PUBLIC_URL` to that address. Plain `http` is accepted only for localhost, LAN and tailnet addresses. Environment variables, backups, upgrades and monitoring: [docs/operations.md](docs/operations.md).

### Repository layout

| Path | Contents |
|---|---|
| `server/` | Collection, parsing, rules, notifications, HTTP API, tests |
| `web/` | Web page; its components are shared with the extension |
| `extension/` | Chrome extension |
| `site/` | Public landing page, privacy page, build and publication scripts |
| `docs/` | Documentation |
| `deploy/` | Grafana dashboard and Kubernetes examples |

### Contributing

Bug reports and ideas go through the [issue forms](https://github.com/panghuli-studio/googleFi-monitor/issues/new/choose). Never include cookies, passwords, bot tokens, phone numbers or SIM identifiers. Report vulnerabilities privately through [GitHub security advisories](https://github.com/panghuli-studio/googleFi-monitor/security/advisories/new).

<a id="support"></a>

## Support

The extension is free and every feature is available to everyone. If it saves you a surprise overage, you can [buy me a coffee on Ko-fi](https://ko-fi.com/phenix3443).

<!-- studio-support:start -->
<div align="center">

<a href="https://github.com/sponsors/panghuli-studio"><img src="https://img.shields.io/badge/GitHub-Sponsors-30363d?style=for-the-badge&amp;logo=githubsponsors&amp;logoColor=EA4AAA" alt="GitHub Sponsors" height="28"></a>
<a href="https://paypal.me/phenix3443"><img src="https://img.shields.io/badge/PayPal-00457C?style=for-the-badge&amp;logo=paypal&amp;logoColor=white" alt="PayPal" height="28"></a>
<a href="https://panghuli-studio.github.io/.github/sponsor/?open=wechat"><img src="https://img.shields.io/badge/WeChat-07C160?style=for-the-badge&amp;logo=wechat&amp;logoColor=white" alt="WeChat Pay" height="28"></a>
<a href="https://panghuli-studio.github.io/.github/sponsor/?open=alipay"><img src="https://img.shields.io/badge/Alipay-1677FF?style=for-the-badge&amp;logo=alipay&amp;logoColor=white" alt="Alipay" height="28"></a>

</div>
<!-- studio-support:end -->

## License

[PolyForm Noncommercial License 1.0.0](LICENSE): free for noncommercial use, keeping the license and the `Required Notice` line; commercial use needs separate permission. Not an OSI-approved open source license.

Android publishing: [release pipeline](docs/android-release.md).
