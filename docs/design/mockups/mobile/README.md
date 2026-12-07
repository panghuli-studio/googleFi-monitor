# Mobile layout proposal

Status: pending owner review. Scope: one layout shared by iOS and Android, retaining the current visual palette. All data is fictional. Business edits live only in memory and reset on reload; theme/language/preview state use a prototype-specific session key.

## Capability inventory

| Capability | Existing source | Prototype |
|---|---|---|
| Multiple Fi accounts, account summaries, cards | `web/src/components/overview.tsx`, `account-header.tsx`, `account-period-bar.tsx` | Two accounts, seven SIMs, account edit/sync menu |
| Card allowance, fee, alert and connection controls | `card-table.tsx`, `card-number-field.tsx`, `card-alert-toggle.tsx`, `card-connection-status.tsx` | Compact rows; independent allowance/fee inputs; alerts toggle; disconnect confirmation simulation |
| Cycle-scoped payment | `card-table.tsx` PaymentToggle | Toggle paid/unpaid without sending requests |
| Telegram contact association | `card-contact-picker.tsx` | Green linked, amber candidate, neutral unset; association sheet |
| Contacts and WeChat | `contacts-tab.tsx` and contact edit components | Mobile rows and edit sheet |
| Events and settings | Existing events, language, appearance and notification controls | Alerts list, appearance/language settings and notifications sheet |
| Customer server and login | `web/src/app/connect`, existing login | Simulated navigation only; no request or real credentials |
| Hosting policy | Native hosting policy test and shared toolbar | Read-only hosting badge; no hosting switch |

## Design decisions under review

- Bottom navigation replaces the horizontally scrolling desktop sidebar on mobile.
- Header uses the short app name; version and appearance controls move to Settings.
- Infrequent account actions move into the account menu. Refresh stays visible.
- SIM row: name/contact/fee/payment, followed by usage/alerts/connection/more, then a thin meter.
- Delete is directly visible on each secondary SIM row in the overview; no SIM ellipsis menu. Primary SIMs have no disconnect or delete action.
- Double-tapping opens all existing-record editing: SIM name/allowance/fee, contact association, contact row, account editing and the explicit edit-menu entry. A single pointer tap never opens these editors. Keyboard Enter activation remains available.
- Bottom sheets keep native dialog focus, Escape dismissal and return focus. Production will use the shared shadcn components; native controls here are prototype-only.
- No new fonts, icon family or component framework: system typography and Lucide icons from the existing dependency.

## Preview routes

- `index.html#/overview`
- `index.html#/contacts`
- `index.html#/events`
- `index.html#/settings`
- `index.html#/connect` -> `#/login` -> `#/overview`
- `?lang=en&theme=light&data=sample`; `data=empty|loading|error`.
- `ux.html`: Chinese walkthrough and prototype boundaries.

## Verification

Local browser checks cover 240 page combinations: Chromium, WebKit and Firefox, widths 360/375/390/430/1280, light/dark, Chinese/English and four main routes. No horizontal overflow, unnamed controls or product controls below 44px height / 36px width were found after correction. Main icon controls are 44x44px. At 375px: app bar 56px, page title region 64px, account header 118.69px, SIM row 117.39px. The installed Android page measured 167px per SIM row; this is a comparison of the measured example states, not a universal density claim.

Interactions verified in all three engines: fee/limit edit, contact association, payment and alert toggles, contact WeChat edit, switching language without resetting those edits, canceling a menu, empty/loading/error states, and the simulated connect/login path.

Public-preview verification: 48 main-route checks passed across Chromium, WebKit and Firefox, at 375px and 1280px in both themes; no script errors, failed HTTP resources or horizontal overflow were observed. The public preview edit sheet measured 341x434.55px at 375px viewport width, with 48px+ input heights and working Escape dismissal.

## Boundaries

- This is a visual prototype, not a shipped app, migration or network/auth implementation.
- Safe-area padding uses `env(safe-area-inset-*)`; soft keyboard, operating-system text scaling, screen readers, real iOS Safari and native gesture/back behavior still require device acceptance after implementation.
- Trend chart presentation, real Google sign-in, bot delivery, collecting usage and persistence are not simulated. The existing trend feature must be retained during implementation.
- All contact/usage/pricing data is fictional. No server credentials, bot tokens or production account data are included.

## Self-review

| Location | Finding | Adjustment | Result |
|---|---|---|---|
| Mobile header | Installed Android title wraps; measured header 89px | Short app title, version/settings removed from header | Prototype header 56px |
| SIM rows | Installed example 167px per row | Name/contact/fee/payment share a row; one usage/actions row | Prototype 117.39px at 375px |
| Allowance controls | Initial prototype targets measured 31.81x44px for short values | Minimum 44px width | Rechecked, no undersized product controls |
| Prototype controls | Floating helper could cover a SIM's action | Mobile: move to Settings; desktop: outside preview frame | No overlay on product actions |
| English billing line | Empty translation fell back to its key | Nullish fallback retains intentional empty strings | No `remaining24 days` artifact |
| Light-theme icons | Initial inherited dark palette | Set light semantic account/SIM colors | Reviewed light and dark screenshots |

Phone check: prototype loaded in Chrome on the connected Samsung through IDEA-Office. This verifies that preview path and appearance only; it does not verify the future native implementation or real iOS behavior.

Owner feedback, 2026-12-07: require double-tap to open editors to prevent accidental edits. Discrete actions such as payment and alert toggles retain single-tap behavior.

Owner feedback: remove per-SIM ellipsis menus and show Delete directly. Editing existing records still requires double-tap.
