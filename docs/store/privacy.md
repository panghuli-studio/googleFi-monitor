# Usage Monitor for Google Fi™ Privacy Policy

Last updated: 2026-12-07

Usage Monitor for Google Fi™ includes a Chrome extension and the Fi Usage Monitor iOS client. They monitor data usage for SIMs on your Google Fi accounts. The extension works locally or with a server you deploy; the iOS client requires your HTTPS server.

**The developer does not operate a central collection service for your real Google Fi data or receive that data from the app.** The separate review demo contains fictional accounts only and never signs in to Google or sends Telegram messages.

## What data the extension handles

- Google Fi account page content: account identifier, account email when present, SIM names, device identifiers, billing period, and data usage. The raw page is processed only while parsing and is not saved.
- Settings you enter: limits, alert thresholds, contact nicknames, Telegram usernames, optional WeChat handles and chat identifiers, and your bot token.
- Optional billing records you enter: each SIM's monthly fee in USD and whether you marked its next cycle as paid. These are manual records; the extension does not process payments or request bank or payment-card details.
- When connected to your own server: the server address and pairing credentials, plus the usage snapshots, contacts, connection states and alert history the server returns.

The extension reads the account page using the Google sign-in you already have in Chrome. It does not read, export, or save your Google password or cookies.

## Where data is stored

- The extension's data is stored in your browser's local database (IndexedDB).
- If you deploy a server, its data is stored on your own machine, including the Google session obtained when you sign in through the server's browser. That session can access your entire Google account, so protect your server and its backups.

## iOS client

The iOS client stores the HTTPS server address you enter and that server's session cookies in the app's WebView storage. Your administrator password is sent only to the server you choose over HTTPS. The client displays the accounts, SIM usage, contacts, monthly fees and payment records returned by that server; edits are saved back to the same server. Google sessions and bot operations remain on your server.

The iOS client has no advertising, analytics or tracking SDK. The developer does not receive your server password, contacts, usage or billing records. App Store purchases and promotional-code redemption are handled by Apple; the app does not collect payment-card or bank details. The app's purchase price is separate from the manual SIM monthly-fee records.

Deleting the app removes its local storage but does not delete records on your server. Delete server records through its management interface or remove its data directory. Only connect the app to servers you trust.

## Who data is sent to

- Google (`fi.google.com`): to read your own account page.
- Telegram (`api.telegram.org`): only after you turn on notifications, to send alerts, receive invitations, and answer usage queries through your bot. Messages contain SIM names and usage. If a main-SIM contact composes a broadcast, the server previews the recipient count and sends that message privately to eligible linked contacts only after confirmation. Contacts can control their own usage alerts through bot commands.
- The server address you enter: only after you turn on Hosting and confirm it on the server. If you set up your own bot, turning on Hosting also sends that server your bot token, your contacts (nicknames, Telegram usernames, optional WeChat handles, chat identifiers, payment reminder choice) and each SIM's limit, threshold and contact, so your server answers your bot and your contacts don't need new invitations. Turning Hosting off asks your server to give the bot back: it returns your contacts, their chat identifiers and settings (never the token) and stops using the bot.

While Hosting is on, creating, editing, inviting or deleting a contact in the extension updates the records on your paired server. The extension caches server contacts and alert history for offline reading. These records stay separate from local-mode data; offline changes are not queued or sent later. The server does not return your bot token or Google session through these management operations.

Monthly fees and next-cycle payment markers are stored locally in local mode. Turning Hosting on transfers these SIM settings and records to your paired server; while hosted, explicit edits are saved on that server and returned in its usage snapshot. Turning Hosting off restores the server's current SIM settings and payment records to the extension.

Clicking a Telegram username opens its public t.me chat link in Telegram or a browser. Clicking a WeChat handle copies it to the device clipboard; the extension does not connect to WeChat or send it to WeChat.

There is no code for ads, analytics, profiling, or sharing data with other third parties. Data is not sold, not used for purposes unrelated to usage monitoring, and not used for creditworthiness or lending.

## Retention and deletion

Usage history and alert records are deleted automatically after 12 months (on the server). Other data is kept until you delete it: uninstalling the extension deletes the extension's data, and deleting the server's data directory deletes the server's data. Telegram messages are managed by you and your contacts in Telegram.

## Contact and policy changes

Ask questions through the project's GitHub issues, or email [googlefi@panghuli.tech](mailto:googlefi@panghuli.tech). Do not include account details, phone numbers, cookies, or tokens in public issues. Changes to this policy update the date on this page.
