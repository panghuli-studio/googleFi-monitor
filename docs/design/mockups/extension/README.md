# Extension UI and flow mockups

Static HTML, not part of the build. Entry points: `ux.html` (interaction notes, decision record of 2026-11-25), `popup.html` (popup), `options.html` (options page), `alerts.html` (alerts).
Open a state directly with `?set=setup:token,health:login,theme:dark,accts:2,host:web`; the corner of each page has the prototype controls. Routes: `#/usage`, `#/contacts`, `#/events`, `#/settings`.
Run locally: `python3 -m http.server 8791 --bind 127.0.0.1` (from `docs/design/mockups/`), then open `/extension/options.html`.
Sample data is made up. UI copy lives only in `i18n.js` (Chinese) and `i18n-en.js` (English, same keys). Switch language from the header language menu or with `lang:en` / `lang:zh` in `?set=` (default `auto` follows the browser).
Since 2026-11-26 the mockups match the implementation (re-aligned with origin/main 1e9b06a on 2026-11-27); what changed is in `CHANGELOG-vs-implementation.md`, remaining differences in `docs/design/deviations.md`.
Final design and open items: `FINAL-CHECKLIST.md`.
