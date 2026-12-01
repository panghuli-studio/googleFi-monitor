# Hosting design

> [!WARNING]
> Historical record: design and decisions from the official hosting period. Since 2026-11-29 there is no official hosting; for current practice see [architecture.md](architecture.md) and [operations.md](operations.md).

> Status: design and decision record, written before the official hosting platform was implemented. The multi-user platform code and API docs were deleted (#103); check the git history if needed. The extension UI is in [extension-ui.md](extension-ui.md). Descriptions below such as "the server is globally single-tenant" and "the web app has no switch UI yet" refer to `serve` at that time.

Tracks Issue #39. Goal: keep collecting without Chrome open, with an official hosting platform doing the collection; production domain and internal test backend configured separately, and the extension fixing the backend address per build environment.

Tags: [code] means confirmed by reading code; [guess] means unverified and must not be used as fact.

## 1. Current state

### Hosting capabilities the server already has [code]

| Capability | Location | Notes |
|---|---|---|
| noVNC in-page sign-in | `server/src/login.ts`, `cookies.ts` | Xvfb + Firefox + x11vnc + websockify; after sign-in reads `cookies.sqlite` into the database; saves only after verifying the account page |
| Multi-account collection | `collector.ts`, `service.ts` | Each account uses its own `authuser` and its own transaction; up to 5 accounts |
| Scheduled collection and pausing | `service.ts`, `configReadiness` in `store.ts` | No collection while configuration is not ready; readiness changes open/close the `not_ready` admin incident |
| Sign-in expired and staleness events | `events.ts` | Events such as `login`, `account_mismatch`, `stale`, notified to admins via Telegram |
| Telegram hub | `relay.ts`, `relay-protocol.ts` | The bot token stays on the server; the extension exchanges a pairing code for a separate client credential and syncs anonymized summaries; `/usage` merges usage from both sides |
| Pairing management | `api.ts` | Generate pairing codes (same-origin admin page only), list and revoke clients |

### Extension integration

Extension basic settings offer a hosting switch, off by default, reusing the official HTTPS backend of the current environment and the client credential. The server must be updated to a version with the current hosting protocol, and hosting must first be turned on in the web app.

- Turning it on first reads `/relay/hosting`, then pauses that client's Telegram summaries and queued notifications through `PUT /relay/client/hosting`. Sample history on the server is unchanged.
- If the extension uses its own bot, it then stops its local Telegram poll and hands the bot over with `PUT /relay/client/telegram`, over the same client credential: the token, the Telegram switch, the next `getUpdates` offset, contacts (name, key, chat id, connection time, Telegram username and its source, payment reminder) and each SIM's limit, threshold, alert switch and contact, matched to server SIMs by Fi device id. Contacts are not invited again and the token is not entered again. Only a client that already switched to hosting, on a server with hosting on, may call it.
- The server verifies the bot with `getMe`, acknowledges the offset with one `getUpdates` so messages the extension already answered are not answered again, writes everything in one transaction (the SIM settings as one config version) and restarts its long poll.
- Conflicts are never overwritten: a server with a different bot, a server without a bot whose contacts are still bound to a chat, or a contact key bound to a different chat answers 409 with an explanation; hosting then stays off in the extension and its own bot keeps working. Repeating the handover for the same bot only adds contacts and bindings the server lacks; it neither contacts the bot again (a second `getUpdates` would cut the server's poll off) nor overwrites settings edited on the web app.
- The server records which client handed the bot over (`telegram_token_client`). Turning hosting off in that extension first calls `DELETE /relay/client/telegram`: the server stops its long poll (grammY acknowledges every update it began handling), returns the current contacts with their chat bindings, verified usernames and payment reminders, the SIM settings and the next `getUpdates` offset, then forgets the bot, its bindings and invites. The token is never sent back; the extension still has its own copy. The extension mirrors the returned contacts and settings, resumes its own long poll from that offset, and only then leaves hosting, so no message is lost or answered twice and contacts need no new invitation. Turning hosting on again is a fresh handover.
- Only that client can take the bot back (others get 409). A bot set up on the web app, or one the server already had when the extension handed over the same token, has no such client and is never released; leaving hosting then changes nothing on the server, and the extension's own poll of the same token would conflict with it (Telegram answers 409, shown as the existing conflict message).
- If the release fails (server unreachable, or the server cannot stop its bot) the extension stays hosted and shows the error, so exactly one side keeps receiving. A 409 (the server no longer holds the bot for this client) or 401 (the credential was revoked) cannot change on retry, so the extension leaves hosting anyway.
- The extension switches its whole data source and pauses collection for all local accounts. The overview and popup show only server SIMs, usage, billing periods and collection times; the settings page can still turn hosting off. Mixing local and hosted accounts is not supported yet.
- Accounts, SIMs, contacts and alert history are all managed in the web app; the extension client credential cannot call the admin API.
- A read-only snapshot is synced every 30 seconds; the cache is stored separately in the extension database settings and not written to the local sample and configuration tables. The cache is bound to the backend address and client ID, so data from an old source is not shown after re-pairing.
- When offline, or when the server turns hosting off or revokes the credential, the last synced cache is kept, the error and time are shown, and staleness is judged against the current time; local collection is not resumed. When the user turns hosting off, the original local configuration and scheduled tasks are restored, and the next local Telegram summary sync restores that client source.
- The official platform used Google sign-in, Turnstile and an allowlist for admission, with per-user data isolation. The UI supports the official bot and user-configured bots. Test and production were deployed separately; the current changes were not deployed to the public internet.

## 2. Product shape and boundaries

### Data source rule

**A Google account has exactly one collector at a time.** Once hosting mode is on, the server collects that account; the extension no longer collects the same account, only displays it, and management actions go to the web app.

Reasons:
- The server sign-in session is isolated from the user's Chrome, so the conflict is not about cookies but about account page request frequency, duplicate notifications and data consistency: if both sides write readings, notifications and usage diverge.
- A single data source gives "data collected at" a single meaning.

Boundaries:
- Turning on hosting is a data source switch on the extension side; once on, the extension stops collection for all local accounts with no local fallback (see the decision record). Turning it off resumes local collection without deleting server data.
- The server must expose explicit "not ready / sign-in expired / paused" states, which the extension shows as is. When server collection fails or the server is offline, the extension shows only the last synced data with its "data collected at" time; it never reads Fi itself and never passes old data off as current.
- In hosting mode the extension stops local collection actions such as the `monitor:collect` alarm, scanning and sign-in checks; turning hosting off resumes them.
- Both the server and extension hosting switches default to off.
- The web app (server) has no basic settings page: the site itself is the hosting platform, and the overview header shows a 「托管中」 (Hosted) status that links to the 「托管」 (Hosting) page (list of connected extensions, which can be disconnected). `GET/PUT /api/hosting` remains on the server, but the web app has no switch UI for now. The extension provides its own hosting switch, which cannot turn on server hosting on the admin's behalf.

### How data gets back to the extension UI

| Option | Approach | Pros | Cons |
|---|---|---|---|
| 1 Remote client reads a state API (chosen) | The extension reads the hosting server's read-only state endpoint with its client credential and renders it directly | Single data source; no need to write server readings back to the local database; no two histories | Offline rendering needs a cache; needs a new endpoint and a stable protocol version |
| 2 Reuse the existing summary sync | Direction is extension → server, text summaries only | Already implemented | Wrong direction: in hosting mode the extension has no data to sync; summaries are text and cannot render cards or charts |

Option 1 was chosen. The existing summary sync serves only Telegram and is unchanged. The endpoint returns structured fields (SIMs, usage, billing period, collection time, sign-in/readiness state), not account ids, device ids, cookies or contacts. The current endpoint includes daily usage grouped by account index, billing periods, and custom account names and plan data for read-only charts; it does not include real Google account ids.

### Hosting onboarding (one-time sign-in for option A)

There is only one path to a hosted sign-in session: the server signs in to Google once in an embedded in-page browser (noVNC), without passing any cookies from the user's Chrome.

1. When hosting is first turned on, the extension asks the user to sign in to Google once in the embedded browser.
2. After sign-in, the server verifies automatically (keeping "save only after verifying the account page" [code]) and reports ready once it passes.
3. The server keeps the session from then on; its lifetime depends on Google, and the user must sign in again after it expires.
4. When sign-in expires (the server reports the `login` state), the extension asks the user to sign in again and offers the same sign-in entry.

## 3. Authentication and least privilege

- Keep the pairing code flow: the server admin page generates a one-time pairing code (10 minutes, single use), which the extension exchanges for a separate client credential [code].
- Reading hosting state uses the same client credential at `GET /relay/hosting`; the server stores only a hash of the credential [code].
- Credentials currently have no scopes: any paired client can call all of `/relay/*` [code]. Hosting data reads are read-only and the content is anonymized; a client's hosting mode writes only affect its own summaries and notifications. If more reads are opened later, credentials should get scopes (see open questions).
- The hosting state endpoint is turned on explicitly by the server admin (off by default) and returns 404 to all clients when off.
- Credentials can be revoked at any time on the server admin page; re-pairing the extension revokes the old source [code].
- The admin API (`/api/*`) is not open to extension credentials, only to a valid platform session of the corresponding user. Platform admission and per-user isolation are handled uniformly by the platform implementation.

## 4. Open-source self-hosting notes

- Official backend addresses are maintained centrally in `config/hosting-environments.json`. The test package contains only the test address, and the production package only the production address; the server environment is checked before pairing, and credentials and caches are never used across environments.
- HTTPS is required: the credential travels in the `Authorization` header. Browser extensions talking to non-local `http://` addresses are not safe; plaintext is acceptable only inside a controlled network such as a tailnet (the existing deployment).
- Reverse proxies must allow the WebSocket upgrade on `/api/login/vnc`; `/relay/*` allows CORS from the extension origin [code]; the admin pages (`/`, `/api/*`) should sit behind authentication, exposing only `/relay/*` and `/healthz` externally.
- To be documented (phase three): running the container (`--shm-size=1g`), data volume backup and restore, reverse proxy examples, first sign-in onboarding.
- Privacy notice (must be shown in the extension connection UI): when using a server hosted by someone else, usage summaries and contact nicknames are sent to that server; in hosting mode the server also holds the Google sign-in session. Self-hosting is recommended, or connect only to servers you trust.

## 5. Security model

The server holds the Google sign-in session, a high-value credential: getting the database means being able to access Google as that account. Minimizing risk:

1. The sign-in session is stored only in the server database and never returned by any API (the existing `/api/state` contains no cookies [code]); logs never output cookies (existing convention).
2. Collection sends only one GET to `https://fi.google.com/account`, blocks other requests, and never clicks or submits (existing convention).
3. The hosting state endpoint uses a field allowlist, and tests assert it contains no account, device, chat, token or cookie strings.
4. The sign-in session is isolated from the user's Chrome (option A): a server leak is not a leak of the user's everyday browser session; ideally sign in with a dedicated Google account, or at least enable two-step verification [recommendation, not a code fact].
5. Treat the database as a credential, with encrypted off-site backups (already in `operations.md`).
6. Before public release, real Google, Turnstile, allowlist, per-user data isolation and server sign-in flows must pass acceptance.

## 6. Milestones

| Phase | Contents | Changes existing behavior |
|---|---|---|
| One (this round) | Design doc; server-side read-only hosting state endpoint `GET /relay/hosting`, off by default, with the admin-side `GET/PUT /api/hosting` switch; tests | No |
| Two (integrated, pending user acceptance) | A "hosting server" section in extension settings: reuses the pairing address, shows hosting state; turning hosting on stops local collection (no local fallback); offline cache of the last synced data | Yes, must default to off |
| Three | First sign-in onboarding (one-time sign-in for option A), self-hosting docs (HTTPS, reverse proxy, access control), credential scopes | No |

## 7. Open questions (for the user to decide)

1. Should the switch live on the server admin page (this round's approach), or be turned on remotely by the extension after pairing? The former is safer, the latter more convenient.
2. Do client credentials need scopes (read-only hosting / can sync Telegram summaries)? This affects compatibility with already paired clients.
3. Daily usage and chart data are currently included; should the history range be limited later?
4. Should public hosting servers be officially supported or recommended? This affects the privacy notice wording and who bears the risk.
5. Should "multiple users sharing one hosting server" be supported (the existing Telegram hub isolates by client, but the Google sign-in session and configuration are globally single-tenant [code])? This doc assumes one server serves one person or one household. (The official platform once isolated tenants per user; that was removed with #103. The current `serve` is single-user.)

## 8. Decision record

- Option B (passing the user's Chrome sign-in session) is rejected: Google sign-in credentials cover the whole Google account, sending them off the device carries high risk and store review risk, and session rotation could sign the two sides out of each other (unverified). Decided 2026-11-26 by the project owner.
- Once hosting is on, the extension must not fall back to local collection for the same Google account (decided 2026-11-26): one collector per account at a time avoids the two sides kicking each other's sign-in sessions and duplicating data; when server collection fails or the server is offline, the extension shows only the last synced data with its time and never reads Fi itself. Implementation: in hosting mode the extension stops local collection actions such as the `monitor:collect` alarm, scanning and sign-in checks; turning hosting off resumes local collection.
- The hosting server's admin pages (web app) require sign-in (decided 2026-11-26): the entry is a landing page that first passes Cloudflare Turnstile verification and then allows only Google OAuth sign-in, with no password sign-in (applies only to the discontinued official platform; since 2026-11-29 the self-hosted `serve` uses only the admin password, without Google sign-in or Turnstile, see the [operations doc](operations.md)). The extension uses pairing credentials for `/relay/*`.
