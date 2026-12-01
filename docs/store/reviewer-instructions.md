# Store reviewer instructions (draft)

The product monitors Google Fi data usage and sends alerts through Telegram. The extension works on its own or connected to a server the user deploys. Google Fi and Telegram are third-party services; the extension is provided by an independent developer.

## Test requirements

Reading usage requires an active Google Fi subscription. If the publisher provides a test account, it goes only in the restricted field of the store dashboard, never in the repository or public docs.

## Features

The UI is currently in Chinese; labels are quoted below with English glosses.

1. Click the toolbar icon to open the popup, then open the settings page: 概览 (Overview), 联系人 (Contacts), 提醒记录 (Alert history), 常见问题 (FAQ).
2. Local mode: follow the guide to sign in on the Google Fi site. The extension reads the account session in the current Chrome profile and shows accounts and cards. Click a card name to edit its limit and alert thresholds.
3. Notifications: in Overview, turn on 「通知」 (Notifications) and enter your own Telegram bot token.
4. Connecting to a self-hosted server (optional): in Overview, turn on 「托管」 (Hosting) and enter the server address. Chrome requests access only to that host. Check the 4-digit code on the server's web page and confirm. Once on, the extension stops local collection and only shows the server's read-only snapshot.
5. `optional_host_permissions` is declared as `https://*/*` and `http://*/*` because the user chooses the server address; none is granted at install time.
6. All scripts and the SQLite WebAssembly are bundled; there is no remote code.
7. Automatic disconnect is not released yet. Manually disconnecting a secondary card requires confirmation and really stops service on that card; primary cards have no disconnect action. Please use your own test card; cancelling the confirmation sends no request.
