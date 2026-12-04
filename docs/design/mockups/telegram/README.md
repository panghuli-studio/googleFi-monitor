# Telegram /usage chart

Static mockup of the image the bot sends for `/usage`, approved by the owner on 2026-12-02. Open `index.html` for the chat preview; `usage-chart.html?demo=levels` shows the warning and over-limit colours with made-up numbers. Card names are fictional.

- One image, no caption. The header states the billing cycle, the day of the cycle and the read time once; times are in the time zone the managing browser reported, without a zone label.
- Multiple Fi accounts have separate sections using the same account names as the overview. Each account keeps its own cycles, read time, and unread SIMs; an account with no readings is still listed when another account has readings. Single-account replies keep the existing layout.
- One row per SIM, highest usage first within each account and cycle: name, `used / limit GB`, percentage, and a bar that reveals a green → yellow (at that SIM's warning threshold) → red gradient up to the value, with a tick at the threshold. No legend.
- Rendered by `server/src/usage-chart.ts` (SVG drawn with resvg, 600 px laid out at 2×, light colours of the web progress bar). The text reply keeps the same order and states the cycle once.
