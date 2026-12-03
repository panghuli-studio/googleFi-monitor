# Hosted overview proposal

Design source: `hosted-overview.html`. This proposal requires approval before implementation.

- Place the sync control and Open website at the right of the Server hosting active heading. Use the existing account-refresh control's split layout: the refresh icon syncs once, and the dropdown turns auto-sync on or off. Show Auto in green when enabled; omit the label when disabled. Keep the existing sync cadence; this proposal does not add an interval setting. Wrap the actions below the heading when the viewport cannot fit them on one row. Keep the last-sync text below.
- Keep the server bot chip beside the server connection in the overview toolbar. Its identity and connection state must come from the server, not the extension's local bot configuration. The normal chip sends a test through the existing hosted management route; missing configuration and errors lead to server configuration. An unavailable server disables the cached bot chip.
- When enabling notifications for an already configured bot, show the saved bot's name instead of an empty token input. Only initial configuration or explicit replacement requests a token.

## Preview states

| State | URL |
|---|---|
| Hosted overview | `hosted-overview.html?set=lang:zh,theme:dark` |
| Bot not configured | `hosted-overview.html?bot=none&set=lang:zh,theme:dark` |
| Bot error | `hosted-overview.html?bot=error&set=lang:zh,theme:dark` |
| Server unavailable | `hosted-overview.html?bot=offline&set=lang:zh,theme:dark` |
| Auto-sync disabled | `hosted-overview.html?autosync=off&set=lang:zh,theme:dark` |
| Enable saved bot | `options.html?notify=saved&set=lang:zh,theme:dark` |
| Configure a new bot | `options.html?notify=new&set=lang:zh,theme:dark` |

Use `theme:light` for the light theme and `lang:en` for English. All names and readings are example data. Buttons simulate their actions without contacting Telegram or a hosting server. Account rows retain the existing mockup and are outside this layout proposal.

## Review measurements

At 1280px, the heading center is y=221px and the action group center is y=221px. At 375px, actions wrap below the heading and end at x=251px. Neither viewport has horizontal document overflow; both themes were rendered and reviewed. The saved-bot dialog contains zero token inputs; the initial-configuration dialog contains one. This review covers prototype layout and state display, not live server management.
