# Telegram /usage reply

`/usage` sends plain text with Telegram preformatted entities, using the existing grammY client. No chart image is generated or uploaded. Each SIM with a reading has three lines:

```text
Data SIM A
████████████░░░░ 75%
7.50 / 10 GB
```

- The bar has 16 cells, rounded to the nearest cell and clamped to 0–100%. The numeric percentage retains values above 100%.
- Cards without a reading show the existing localized no-reading message without a bar.
- Each account keeps its own heading, billing cycles, collection time, and unread cards. Single-account replies omit the account heading. Contacts only see their authorized cards.
- Billing cycles include the day of the cycle; expired readings are labeled as the previous cycle. Times follow the saved browser time zone and language.
- `server/src/bot.ts` builds the same summary for local accounts and extension relay snapshots. Long replies are split before applying preformatted entities to each message, so names remain literal text without Markdown or HTML escaping.
- Other bot commands retain their existing text formatting.

The HTML and PNG files in this directory are historical image mockups from 2026-12-02; they no longer represent the bot reply. Card names and readings in those files are fictional.
