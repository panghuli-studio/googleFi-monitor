# Telegram /usage chart

Static mockup of the image the bot sends for `/usage`, approved by the owner on 2026-12-02. Open `index.html` for the chat preview; `usage-chart.html?demo=levels` shows the warning and over-limit colours with made-up numbers. Card names are fictional.

- One image, no caption. The header states the billing cycle, the day of the cycle and the read time once; times are in the time zone the managing browser reported, without a zone label.
- One row per SIM, highest usage first: name, `used / limit GB`, percentage, and a bar that reveals a green → yellow (at that SIM's warning threshold) → red gradient up to the value, with a tick at the threshold. No legend.
- Rendered by `server/src/usage-chart.ts` (SVG drawn with resvg, 600 px laid out at 2×, light colours of the web progress bar). The text reply keeps the same order and states the cycle once.
