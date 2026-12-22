# Product

<!-- impeccable:product-schema 1 -->

Source: the developer's landing-page brief (2026-12-01) and the googleFi-monitor repository (`README.md`, `docs/`, `docs/store/CHROMEWEBSTORE.md`, `docs/design/DESIGN.md`). Items marked *(inferred)* come from the brief or repository and were not confirmed in an interview.

## Platform

web

## Stack

Static HTML/CSS with a little vanilla JS, served as Worker static assets from `googlefi.panghuli.tech` next to the existing `/privacy` page. No server-side framework (developer's instruction).

## Users

People who pay for a Google Fi plan with several SIMs, usually a main line plus data-only SIMs used in tablets, hotspots or by family members, and who want to know before a SIM runs out of data. *(inferred)* Many are Chinese speakers living with or managing US Fi plans; the product interface supports Chinese and English.

## Product Purpose

A Chrome extension that tracks data usage per SIM on a Google Fi plan and alerts the person responsible through Telegram before a line reaches its limit. Optionally a self-hosted server keeps collecting while Chrome is closed.

The landing page must let a visitor understand this in one glance and know how to start (install the published extension from the Chrome Web Store; source builds remain available for developers).

## Positioning

- Per-SIM limits and per-SIM contacts: each SIM has its own limit, warning threshold and the person who gets the alert.
- Alerts go through the user's own Telegram bot; contacts join by one-time invite links and can ask `/usage`.
- The developer runs no server and does not receive, store or view any data (wording bound by `docs/store/privacy.md`).
- Source-available under PolyForm Noncommercial 1.0.0 (not OSI open source).

## Capabilities and Constraints

- Local mode reads `https://fi.google.com/account` with the Google sign-in already in Chrome; parses the page, saves nothing raw. Up to 5 Fi accounts.
- Optional self-hosted server (Docker Compose): headless Firefox, SQLite, keeps collecting when Chrome is closed; the paired extension displays server readings and manages supported server contacts, invitations, SIM settings and alert history.
- Local extension limits only alert; manual data-only SIM disconnect requires confirmation. The self-hosted server can automatically disconnect opted-in data-only SIMs after a fresh at-limit reading, with one persisted attempt per billing cycle and no resend after an unknown outcome. Main SIMs cannot be disconnected.
- No public Fi usage API: a Fi page change can break collection (it then reports an error, never zeros). Fi's own figures lag about a day.
- Per-SIM USD monthly fees and manual next-cycle payment records; no payment processing. Contacts can use optional Telegram usernames and WeChat handles.
- Telegram supports text progress bars in `/usage`, cycle-grouped `/daily`, individual alert preferences, optional `/remind` payment reminders and confirmed main-contact broadcasts.
- Collection intervals are configurable per account.
- Chrome 144 or newer.
- Not affiliated with Google; Google Fi is a trademark of Google LLC. The name must keep "Usage Monitor for Google Fi™".
- Chrome Web Store listing: https://chromewebstore.google.com/detail/usage-monitor-for-google/oamlgbandmlhnepfjennbkakemkpoimk.

## Brand Commitments

- Name: Usage Monitor for Google Fi™. Icon: magenta concentric target (`docs/store/assets/icon-128.png`).
- Product UI tokens (repository `docs/design/DESIGN.md`): primary #b91c60, accent text dark #ff82b7, dark page #11171d, dark group #1b232b.
- Store promo images: dark ground with a magenta glow in the upper right.
- Copy: plain, factual, no marketing tone; Chinese and English versions.

## Evidence on Hand

- Screenshots 1280×800 with fictional data: `overview.png`, `overview-dark.png`, `contacts.png`, `events.png`, `hosting.png`; promo images 1400×560 and 440×280.
- Bilingual promo and review source compositions: `docs/store/video/`. The narrated refresh targets 79.6 s (promo) and 106.9 s (review), with female Chinese/English speech, captions and transcripts. Final exports and publication require review; existing public video links are separate release assets.
- No user reviews, install counts, ratings, press or customers. None may be invented.

## Product Principles

- Say only what the code and the privacy policy support.
- Show the real interface instead of describing it.
- The user's data stays with the user; say so plainly and link the full policy.

## Accessibility & Inclusion

WCAG 2.2 AA. Bilingual (zh / en), defaulting to the browser language, with a switch: Match browser / 中文 / English.
