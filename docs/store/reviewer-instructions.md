# Store reviewer instructions

Paste the "Notes for the reviewer" block below into the developer dashboard's test instructions field.

## Notes for the reviewer

Usage Monitor for Google Fi™ shows the data usage of each SIM on a Google Fi plan and sends alerts through the user's own Telegram bot. It is made by an independent developer and is not affiliated with Google.

**Test account.** Reading usage requires an active, paid US Google Fi subscription, so we cannot provide a test account. A 67-second walkthrough of every feature, recorded with sample data, is here: https://googlefi.panghuli.tech/assets/video/review-en.mp4

**What you can check without a Fi account.** Install the extension, click the toolbar icon, and open the settings page from the popup. The tabs are Overview, Contacts, Alert log and FAQ. Without a Fi session the popup offers "Connect Google Fi", which opens fi.google.com/account in a normal tab; nothing is clicked or submitted on that page. The interface follows the browser language (English or Chinese) and can be switched from the language button at the top of the settings page.

**With a Fi account.**
1. Sign in to Google Fi in Chrome, then choose Connect Google Fi in the popup. The extension reads that one account page with the existing sign-in and lists the SIMs.
2. On Overview, set a limit, an alert level and a contact for each SIM.
3. Optional alerts: turn on Notifications and enter a bot token from @BotFather. Contacts join through one-time invite links. In Telegram they can send /usage or /daily, and data-only SIM contacts can send /remind on to get a payment reminder three days before the billing cycle ends.
4. Optional self-hosted server: turn on Hosting and enter the server address. Chrome then asks for access to that one host only; the extension shows a 4-digit code to confirm on the server's page.

**Permissions and code.**
- `optional_host_permissions` is `https://*/*` and `http://*/*` because the user types the server address; nothing is granted at install time.
- All scripts and the SQLite WebAssembly are bundled. There is no remote code; `wasm-unsafe-eval` only runs the bundled SQLite.
- Disconnecting a data-only SIM is manual, asks for confirmation and really stops service on that SIM; main SIMs cannot be disconnected. Please use your own test SIM, or cancel the confirmation, which sends no request.

Privacy policy: https://googlefi.panghuli.tech/privacy · Contact: googlefi@panghuli.tech
