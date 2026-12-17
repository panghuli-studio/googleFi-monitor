# Operations

## Deployment

The self-hosted server is the `serve` process: web pages, API, scheduled collection and Telegram all run inside it, and the data is SQLite under `DATA_DIR`. The simplest way is `compose.yaml` at the repository root:

```bash
docker compose up -d --build --wait
docker compose exec googlefi-monitor cat /data/admin-password
```

The image runs `serve` by default.

Upgrade: after `git pull`, run `docker compose up -d --build` again. The database migrates automatically on start; back it up before upgrading.

HTML entry points use `Cache-Control: no-cache` so browsers and native WebViews revalidate them after an upgrade instead of retaining references to removed JavaScript chunks. Hashed static assets retain their normal caching behavior. Clients that cached an HTML response from an older release without this header may need one refresh to replace it; cookies and saved settings do not need to be cleared.

## Environment variables (`serve`)

| Variable | Default | Description |
|---|---|---|
| `DATA_DIR` | `/data` | Directory for SQLite (`googlefi-monitor.db`) and the collection lock file |
| `LISTEN_ADDR` | `127.0.0.1:8080` | Listen address; set to `0.0.0.0:8080` in the image |
| `METRICS_ADDR` | Unset | When set, `/healthz` and `/metrics` are served only on this address and no longer respond on `LISTEN_ADDR`; used to make them reachable only inside the cluster, see "Monitoring". When unset, `/metrics` on `LISTEN_ADDR` requires a signed-in session |
| `PUBLIC_URL` | `http://localhost:<port>` | Home page URL browsers use to reach the service. Write requests are accepted only from this origin; public addresses must be `https`, and `http` is allowed only for localhost, private network and tailnet addresses |
| `ADMIN_PASSWORD` | Generated | Admin password, 10–128 characters. When unset, one is generated on first start into `DATA_DIR/admin-password` (mode 600) |
| `AUTH_SECRET` | Generated | Session signing key, at least 32 characters; when unset, generated into `DATA_DIR/auth-secret` |

The image also sets `PLAYWRIGHT_BROWSERS_PATH=/ms-playwright` (browser install location) internally; leave it as is.

## Admin sign-in (`serve`)

The password is fixed at deployment and cannot be set or changed in the web UI. If `ADMIN_PASSWORD` is set it is used; otherwise the generated one in `DATA_DIR/admin-password` is used, and the log prints only the file path (inside the container: `kubectl exec <pod> -- cat /data/admin-password` or `docker exec <container> cat /data/admin-password`). To change the password, change the environment variable or that file and restart; all old sessions become invalid. Sessions expire after 7 days idle or 30 days total, and a remote sign-in screen opened by an expired session disconnects within 5 seconds. Password sign-in is limited to 5 attempts per minute per connection source; behind a reverse proxy everyone shares one source, so the limit is global. Authentication data is in `DATA_DIR/auth.sqlite`, which the `backup` command does not include. `/relay/*` still uses pairing credentials, and `/healthz` needs no sign-in.

## Connect a browser extension

Turn on hosting in the extension and enter the server address. The extension displays a four-digit pairing code with a copy button and opens the server's confirmation page. Sign in to the server if needed, type or paste the code, then select Connect. Approval opens the overview directly. Closing the confirmation rejects the request. Codes expire after ten minutes and a request closes after five incorrect attempts; start again from the extension in either case. Server restarts also discard pending requests. This does not alter already paired clients, Google sessions, bot configuration or billing records.

## Data update interval

In basic settings, enter a value, choose a unit (minutes or hours) and save; the converted value must be an integer number of minutes from 1 to 1440 (for example 5 hours, 30 minutes, 1.5 hours). The default is 1 hour, and saved configurations are unchanged; pressing Enter also saves. The web app and the Chrome extension use the same configuration; internally `intervalHours` is still stored in hours (minutes divided by 60), so no database migration is needed. After saving, the extension updates its collection schedule; nothing is collected while Chrome is closed or the device is asleep. The web app no longer has a basic settings page, so this setting is currently only in the extension.

## Commands

```bash
node server/src/cli.ts serve                          # admin pages + API + /metrics + scheduled collection
node server/src/cli.ts collect                        # run one collection round manually (mutually exclusive with serve via the file lock)
node server/src/cli.ts status                         # configuration completeness, sign-in state, last round result
node server/src/cli.ts backup <target file>           # online database backup
node server/src/cli.ts import-storage-state <file>    # import a sign-in session, see below
```

The image entry point is `node server/src/cli.ts` with default argument `serve`; to run other commands in the container: `kubectl exec <pod> -- node server/src/cli.ts status`.

## Endpoints (`serve`)

| Path | Purpose |
|---|---|
| `/` | Admin pages |
| `/healthz` | Liveness and readiness check; returns `ok` whenever the process can respond, regardless of business state such as expired sign-in |
| `/metrics` | Prometheus metrics |
| `/api/*` | JSON API used by the pages; writes require `Origin` to match this site |
| `/api/login/vnc` | WebSocket used during sign-in; reverse proxies must allow the WebSocket upgrade |
| `/api/telegram/relay/pairing` | The controlled admin page generates a one-time extension pairing code; cannot be called cross-origin |
| `/relay/*` | Extension pairing and sync; requests after pairing must carry a separate client credential |
| `/auth/status`, `/auth/login` | Admin sign-in |
| `/api/login/status` | Whether the sign-in cookie has appeared in the remote browser |
| `/relay/info`, `/relay/pair/start`, `/api/pair/:id` | The extension starts a connection; the admin types the extension's 4-digit code on the web page |
| `/api/notify` | Notification switch (`PUT {"enabled":false}`), on by default; when off, no Telegram alerts are generated or sent, and contacts and settings are kept; state is in `telegram.notify` of `/api/state` |
| `/api/hosting` | Hosting state switch for the admin page (`GET` to read, `PUT {"enabled":true}` to write), off by default; design in [hosting design](hosting.md) |
| `/relay/hosting` | Read-only hosting state, requires a client credential; returns 404 when the switch is off |

## Image and container

- Multi-stage build: frontend static export, a dependency layer with build tools, and a runtime layer. The runtime layer has Node 26, Playwright Firefox (collection), `firefox-esr` + `xvfb` + `x11vnc` + `websockify` (in-page sign-in), Chinese fonts and `tini`.
- Runs as the `node` user (uid 1000); the `/data` volume must be writable by uid 1000 (`fsGroup: 1000` on Kubernetes).
- `/dev/shm`: Firefox needs a larger shared memory than the Kubernetes default of 64 MB, so mount an `emptyDir` (`medium: Memory`, 1 GiB) at `/dev/shm`; with `docker run` use `--shm-size=1g`.
- No extra Linux capabilities and no privileged mode needed.
- Single replica with the `Recreate` strategy: SQLite and the collection lock both require only one process at a time.
- Peak memory during collection is mainly one headless Firefox (guess: 300–600 MB, not measured), plus another Firefox during sign-in.

```bash
docker run -d --name googlefi-monitor --shm-size=1g -p 127.0.0.1:8080:8080 -v googlefi-data:/data <image>
```

## First-time setup

1. Open `PUBLIC_URL` and sign in with the admin password.
2. On first open, 「登录 Google Fi」 (Sign in to Google Fi) pops up; sign in in the browser running on the server. On success it saves and reads the SIMs automatically. To paste an account or password, click the input in the screen and press `⌘V` / `Ctrl+V` (the content is typed in character by character).
3. Turn on the 「通知」 (Notifications) switch in the overview, enter your own Telegram bot token, and follow the link to connect yourself in Telegram; data-only SIM contacts connect with invite links. Do not use the same token for `getUpdates` or a webhook in another program at the same time.
4. Click a SIM name to set its limit, alert threshold and contacts. Scheduled collection starts once you have signed in and the SIMs have been read; Telegram does not need to be configured first.

### Connecting the Chrome extension

In the extension overview, turn on 「托管」 (Hosting), enter the server address and allow access; on the web page that opens, check the 4-digit code and confirm. The server does not need a bot; without one, hosting still works, the server just sends no notifications. The 「托管」 (Hosting) switch in the web overview shows connected extensions and lets you disconnect them one by one or turn hosting off entirely.

### Manually disconnecting a data-only SIM

Clicking the connection icon on a data-only SIM in the overview and confirming performs one real disconnect, then re-checks the official account page; an unknown result is never resent. Main SIMs cannot be disconnected. After a successful disconnect the SIM no longer appears in the SIM lists of the overview and popup; the SIM, contacts and usage history are kept in the database, and the result is recorded in the alert history. Implementation and verification scope are in [disconnect-testing.md](disconnect-testing.md).

The self-hosted server's Telegram bot offers the same controlled action to the connected main-SIM contact, only for that contact's administered accounts and only in a private chat. Send `/disconnect` to list eligible data-only SIMs, or `/disconnect <SIM name or card ID>` to select one. The reply names the target and gives a `/disconnect confirm <code>` command valid for five minutes. `/disconnect cancel` clears a pending confirmation; it does not undo a request already sent. Names that match several SIMs require a card ID. Permissions and device identity are rechecked before sending, and confirmation commands can only be used once. Standalone-extension relay summaries do not enable remote SIM control.


### Payment reminders

Connected main-SIM and data-only SIM contacts can use `/remind` to see their status, `/remind on` to subscribe and `/remind off` to unsubscribe. Reminders are off by default; upgrades preserve existing choices and do not subscribe contacts automatically. Each subscribed SIM is reminded once per cycle, beginning three Pacific calendar days before the next cycle starts: for a new cycle on the 25th, the window starts on the 22nd. Turning reminders off also cancels queued reminders before delivery. A main contact's setting only affects their own linked contact records, not everyone in an account. Standalone-extension relay summaries still do not support reminders.

## Sign-in maintenance

- When sign-in expires (the page shows the red notice 「Google 登录失效」 (Google sign-in expired) and admins get a Telegram notification), click 「重新登录」 (Sign in again) on the notice in the web overview and sign in in the browser that opens; it completes automatically on success.
- Add each Fi account through Add Fi account in the web overview. Each remote sign-in is verified and stored separately; the server does not copy the Google sign-in session from Chrome. Renew an existing account through its own sign-in control so a different identity is rejected.
- Every collection round writes the cookies Google refreshed back to that account's session in the database. Adding or renewing one account does not replace another account's credentials. Do not use the same sign-in session in another browser or another instance at the same time: Google rotates session cookies and the old copy may become invalid.
- Preloading a sign-in session (without a graphical UI):

  ```bash
  # The file can be a Playwright storageState JSON or cookies.sqlite from a Firefox profile (bring the -wal file from the same directory too)
  kubectl cp ./cookies.sqlite <pod>:/tmp/cookies.sqlite
  kubectl cp ./cookies.sqlite-wal <pod>:/tmp/cookies.sqlite-wal
  kubectl exec <pod> -- node server/src/cli.ts import-storage-state /tmp/cookies.sqlite
  kubectl exec <pod> -- rm /tmp/cookies.sqlite /tmp/cookies.sqlite-wal
  ```

  Import opens the account page once to verify and saves it against the identified account, adding the account if necessary (up to five). Expired or unreadable sessions are not saved. Add `--no-verify` to skip verification and replace only the primary account's session and the legacy import setting; other accounts' sessions are kept.

## Backup and restore

The database contains business configuration, deduplication records, the Google sign-in session and the Telegram token; treat it as a credential.

Backup (works while the service is running):

```bash
kubectl exec <pod> -- node server/src/cli.ts backup /data/backup.db
kubectl cp <pod>:/data/backup.db ./googlefi-monitor-$(date +%F).db
kubectl exec <pod> -- rm /data/backup.db
```

Backup files must be stored off the node; a copy on the same node is not a backup. To verify, open the finished, detached backup file with `immutable=1` so SQLite does not try to open the original database's write-ahead log (WAL) file.

```bash
sqlite3 "file:./googlefi-monitor-$(date +%F).db?immutable=1" 'PRAGMA integrity_check; PRAGMA user_version;'
```

Restore:

1. Stop the service (scale the Deployment to 0).
2. Put the backup file on the data volume as `googlefi-monitor.db`, and delete `googlefi-monitor.db-wal` and `googlefi-monitor.db-shm` in the same directory.
3. Start the service and run `status` to confirm `ready: true` and `loginStored: true`.

After restoring, notifications already sent are not resent (deduplication records are in the database); data for the downtime is not fabricated, and after start the service decides whether to collect immediately based on the last successful collection time.

## Data retention and deletion

**Automatic cleanup.** Usage history and alert history are kept for 12 months (constant `RETENTION_DAYS`, `server/src/retention.ts`). Cleanup runs on the service's existing per-minute maintenance timer: first on the first trigger after start, then every 24 hours; it applies to the server database. Only rows past the retention period are deleted: `samples`, `rounds`, `main_device_usage`, `events` and their processed `outbox` records. The newest reading per SIM, the newest collection round per account (including the newest successful round), and pending notifications and their events are never deleted, and other data such as configuration, contacts and sign-in sessions is untouched. A cleanup failure is only logged (`History cleanup failed`) and does not affect staleness checks or collection. The extension's local database is not covered.

## Monitoring

### Exposure

- `/metrics` and `/healthz` should be reachable only inside the cluster, not through Ingress or a tunnel. With `METRICS_ADDR` set (for example `[::]:9464`), they are served only on that port and the `LISTEN_ADDR` port no longer responds on these two paths; add a `metrics` port with the same name to the Service for Prometheus, and point Ingress only at port 80. When unset, the old behavior stays: both paths remain on `LISTEN_ADDR`.
- Every scrape is regenerated from SQLite without accessing Fi. The `account` label on account-level metrics is the last 4 digits of the account ID; no metric carries cookies, tokens, full SIM IDs, phone numbers or emails. SIMs that have never been collected successfully export no usage, not a fake 0.
- Counters (`*_total`) are likewise rebuilt from SQLite, so they do not reset on process restart, and rounds run by the `collect` command are included; when rows are cleaned up in the database it looks like a counter reset, which `rate()` / `increase()` tolerate.

### Metrics

Labels: `card_id`, `role` (SIM level); `account` (account level); `state`, `result`, `status`, `type` (enums); `display_name` (card metadata only). Plus the prom-client default `process_*` and `nodejs_*`.

| Metric | Meaning |
|---|---|
| `googlefi_card_info{card_id,role,display_name,account}` | Current card name and account ID suffix (last four characters), value 1; names are separate from usage identity |
| `googlefi_usage_bytes` | Latest valid usage this billing period |
| `googlefi_limit_bytes` | Limit |
| `googlefi_warning_ratio` | Warning threshold ratio (the disconnect threshold is the limit itself, with no separate metric) |
| `googlefi_last_success_timestamp_seconds` | The SIM's last successful collection time |
| `googlefi_collection_success` | Whether the SIM's last round succeeded |
| `googlefi_cycle_start_timestamp_seconds` | Current billing period start |
| `googlefi_card_consecutive_failures` | Number of consecutive failed collection rounds for the SIM |
| `googlefi_card_stale` | Whether the SIM has gone past the staleness limit without a successful collection |
| `googlefi_unconfigured_cards{account}` | Unconfigured SIMs in the account's last complete list check |
| `googlefi_inventory_last_success_timestamp_seconds{account}` | The account's last complete list check time |
| `googlefi_login_ok{account}` | Whether the account's sign-in session is valid |
| `googlefi_collection_last_round_ok{account}` / `_duration_seconds` / `_timestamp_seconds` | Result, duration (whole seconds) and end time of the account's last collection round |
| `googlefi_collection_rounds_total{account,result}` | Finished collection rounds, `result` is `ok` / `failed` |
| `googlefi_collection_duration_seconds_total{account}` | Cumulative duration of finished rounds; divide by the previous row for average latency |
| `googlefi_config_ready` | Whether configuration is ready; 0 means collection is paused |
| `googlefi_hosting_enabled` | Whether server-hosted sign-in is on |
| `googlefi_collection_interval_seconds` / `_timeout_seconds` / `googlefi_stale_after_seconds` | Configured interval and timeout, and the staleness limit 2 × interval + timeout |
| `googlefi_outbox_pending_messages` | Pending Telegram notifications (including those waiting to retry) |
| `googlefi_outbox_oldest_due_age_seconds` | Seconds the oldest notification past its send time has been waiting; 0 when there is no backlog |
| `googlefi_outbox_messages_total{status}` / `googlefi_relay_messages_total{status}` | Notification outbox and extension relay messages by status |
| `googlefi_incidents_open{type}` | Open incidents by type |
| `googlefi_disconnected` / `googlefi_action_state{state}` | The former marks disconnected SIMs: confirmed by the official site state after a manual disconnect, or found disconnected or removed in Google Fi during collection; manual action results are in `card_disconnect` events, and server automatic disconnect uses the same verified state |

There are no admin sign-in metrics; for the Google sign-in session see `googlefi_login_ok`.

### Alerts

`deploy/kubernetes/prometheusrule.yaml` provides these rules:

| Rule | Condition | Severity |
|---|---|---|
| `GoogleFiMonitorDown` | Scrape failing for 5 minutes | critical |
| `GoogleFiInventoryStale` | An account's complete list check is older than `googlefi_stale_after_seconds` | warning |
| `GoogleFiLoginInvalid` | An account's sign-in session invalid for 10 minutes | warning |
| `GoogleFiCollectionPaused` | Configuration not ready for 30 minutes | warning |
| `GoogleFiCollectionFailing` | An account's last round failing for 2 hours | warning |
| `GoogleFiCardStale` | A SIM stale for 10 minutes | warning |
| `GoogleFiNotificationBacklog` | A due notification unsent for more than 15 minutes | warning |
| `GoogleFiNotificationFailed` | A notification permanently rejected within 1 hour | warning |

When the scrape target disappears entirely (the Deployment is deleted), `up` has no series and these rules do not fire; whether to add an `absent()` rule depends on whether this service is always deployed in that environment.

### Applying the example manifests

`deploy/` is an example not tied to any cluster: `kubectl kustomize deploy` renders a ServiceMonitor, a PrometheusRule and a dashboard ConfigMap (`grafana_dashboard: "1"`, the label the Grafana sidecar loads by). `deploy/kubernetes/deployment-ops-port.yaml` shows how to add the `metrics` port to the Deployment / Service. Adjust alert severities and namespaces to your environment.

Grafana dashboard: `deploy/grafana/googlefi-monitor.json`, with the data source as the `datasource` variable; choose that environment's Prometheus on import. Panels: Service up, Collection running, Server-hosted login, Open incidents, Process uptime, Login state by account, Since last full inventory check, Unconfigured SIMs, Usage ratio by SIM, Cycle-to-date usage and thresholds, Collection success rate (6h window), Collection latency, Collection rounds (failed), SIM status, Pending notifications, Oldest due notification age, Notification results (1h increase), Open incidents by type, Memory (RSS and heap), CPU, Event loop lag (p99).

Validation: render with `kubectl kustomize deploy`; check rules with `promtool check rules` (extract `spec.groups` into a rules file first).

## Changing the main SIM's phone

After changing the main SIM's phone under the same bound account, there is no need to delete the old main SIM or add it again. The next successful collection updates the device binding when there is a single main SIM and no id conflict; the original configuration and history keep being used, and existing single SIM collection failure and unconfigured main SIM incidents recover with collection. Main SIM usage sums the readings collected from each phone this billing period; when the old phone can no longer be read, its last reading is kept, and delayed traffic it never reported cannot be collected. The configuration history shows 「设备绑定已更新」 (Device binding updated). Like other SIMs, the main SIM name always follows Google Fi, and syncing does not change the limit, warning ratio or contacts.

If the list shows multiple main SIMs, a different account binding, or the old device still present, the program does not merge automatically; verify the account and SIM list first. New data-only data-only SIMs still need to be scanned and configured, and do not inherit contacts or limits from the main SIM or other data-only SIMs.

## Upgrade and rollback

- Before upgrading, take a consistent backup, store it outside the data volume and verify it opens. The backup contains the Google sign-in session and the bot token; keep it only in a controlled location, never commit it or print its contents.
- A bot token can have only one poller at a time, otherwise Telegram returns 409; when upgrading, let the old process exit first and never run two instances at once.
- If a version changed the database schema, rolling back only the program version without restoring the pre-upgrade backup is not a reliable rollback; keep a copy of the faulty version's database for investigation.

## CI execution

Public pull requests use standard GitHub-hosted runners. The required checks
remain lint/typecheck/test/build and browser regressions. Image PRs build amd64
without publishing; main and version tags build both amd64 and arm64 before
publishing the manifest. Each architecture is built once; CI does not upload
unused OCI archives. README/Compose startup tests run when their inputs change.

### Card dashboard identity

Card panels aggregate gauges with `max by (namespace, card_id, role)` after applying the job and card filters. Deployment labels (`pod`, `instance`, container, endpoint, service and job) do not split a card into multiple historical curves, including across the service rename. These are snapshots of one SQLite-backed installation, not additive usage counters; summing replicas would double-count usage. Select a single installation with the job filter if independent installations share a namespace and card IDs.

`googlefi_card_info` exports the configured `displayName` separately. Grafana aligns range-query end timestamps to their step. The dashboard pins names to the time picker's actual end (Unix seconds), rather than PromQL `end()`, so recently introduced metadata remains available even when the last plotted point predates it. The dashboard joins this metadata at `@ ${__to:date:seconds}` so the current name labels the entire selected time range, including samples collected before this metric existed; changing a name does not change the usage metric labels. Card panels require metadata at the selected range end: deploy the exporter before updating the dashboard and wait for a scrape. A range ending before the metadata rollout has no named card series. Names may contain personal data, so the existing internal-only metrics access restriction applies to them too.

Regression checks: `node --test server/test/metrics.test.ts server/test/grafana.test.ts`. To verify queries against a real Prometheus with deployment churn, set `PROMETHEUS_URL` (for example a local port-forward). The integration test queries 60 days at six-hour steps; it substitutes card metadata from existing limit series when the server predates this metric, while testing the dashboard's aggregation and joins in the real PromQL engine. It performs no writes.

## Automatic data-only SIM disconnect (server)

The server processes opted-in data-only SIMs after both scheduled and explicitly requested collection, under the same process and file locks as manual disconnect. The existing per-card `autoDisconnect` setting controls eligibility; main SIMs are always refused. Notification switches do not disable this control. The local extension does not run automatic disconnect; hosted extension users receive the server behavior.

Only successful samples produced by that collection, in the current billing cycle and at or above the configured limit, qualify. The executor reads Fi again before sending and validates account, device, role, status, current cycle, current limit and current opt-in. A second read must verify the target's disconnection or removal while other devices remain unchanged. Fi usage may lag by about a day, so this is not a real-time data cap.

The `auto_disconnect:<card ID>` setting records account, device and billing cycle before execution. There is at most one automatic attempt per SIM per cycle, including across restarts. A failed attempt is not retried automatically; inspect the reminder log and use confirmed manual disconnect if appropriate. Unknown or interrupted actions block resending even in a later cycle. Automatic results are recorded as `card_disconnect` events and queued separately to the card contact and account admin when notifications are enabled.

Upgrade does not process saved over-limit readings on startup. Existing over-limit cards become eligible on their next successful collection. No schema migration or new dependency is needed. Roll back by restoring the previous container image; persisted attempt records remain harmless settings.

Validation: `node --test server/test/auto-disconnect.test.ts server/test/card-disconnect.test.ts`. All fixtures and executors are synthetic; deployment verification must not disconnect a real SIM merely as a test.
