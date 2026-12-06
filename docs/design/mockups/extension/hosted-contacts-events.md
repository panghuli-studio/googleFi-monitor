# Hosted contacts and alert history

Entry: [hosted-contacts-events.html](hosted-contacts-events.html). This is an interactive design proposal with fictional data, not a connection to a server. Approved by the owner on 2026-12-02 when requesting implementation and deployment.

The extension uses the same server contacts and history as the website while hosting is enabled. Contacts support add, rename, username editing where allowed, invite, test and confirmed deletion. Existing connected contacts remain connected; the main contact cannot be deleted and verified usernames cannot be overwritten manually. The server remains the authoritative store. Local-mode contacts and events are not mixed into hosted responses.

Alert history is read-only and uses the website's event layout, occurrence time, details and delivery information. Both pages identify the server and allow refresh. The normal state adds no explanatory paragraph.

## Open a state

Use `?set=hosting:on,setup:done,theme:light,lang:zh&state=ok#/contacts` or `#/events`. Change `theme` to `dark`, `lang` to `en`. The bottom-left design control switches data states; it is not part of the product UI.

| `state` | Contacts | Alert history |
|---|---|---|
| `ok` | Server contacts, connection states and enabled operations | Server event list |
| `loading` | First-read skeleton | First-read skeleton |
| `empty` | No contacts, add action remains available subject to existing bot/main-contact prerequisites | No events |
| `error` | No cached data; read failure with retry | Same |
| `offline` | Last cached contacts, stale notice and disabled mutations | Last cached events and stale notice |
| `gone` | Cached rows, revoked-connection notice and disabled mutations | Cached events and revoked-connection notice |
| `conflict` | Edit a contact and save: retain the draft and show the conflicting-edit message | Not applicable |
| `savefail` | Add or edit and save: retain the draft and show the failed-save message | Not applicable |

The prototype simulates recovery when Refresh is pressed and simulates invite acceptance after four seconds. In the implementation, neither action may claim success without a server response. Do not automatically replay a failed create, invite or delete. Show server validation errors in the open form and keep the user's values. A revoked pairing requires reconnecting through Overview rather than retrying a mutation.

## Implementation contract

- Reuse the existing shared contact and event components and shadcn controls documented in `../../COMPONENTS.md`.
- Provide explicitly scoped contact-management and event-reading operations over the paired connection. Do not forward arbitrary administrator API calls or copy an administrator session into the extension. Keep existing authentication for the website.
- Fetch on page entry, periodically while visible, after successful writes, and while invitation acceptance is pending. Refresh keeps the current rows; a successful mutation reflects the server result. Concurrent edits must not silently overwrite newer server state.
- Cache data by paired server URL and client identity. Switching server or revoking a pairing must not expose the old server's contacts or events as the new server's data.
- Server events stay on the server. Deleting a contact does not erase alert history. Turning off hosting restores local-mode data through the existing transition.

## Validation

The design was checked in headless Chromium, Firefox and WebKit at 375 and 1280 CSS pixels, in light and dark themes. All six page states on both routes were opened (144 combinations); none produced page errors, horizontal overflow or visible buttons smaller than 36 × 36 CSS pixels.

In Chromium and Firefox, each width/theme also exercised rename, add/invite, delete confirmation, initial Cancel focus, Escape, deletion, failed-save draft retention, conflict draft retention, offline mutation blocking and retry (8 interaction scenarios, each with these operations).

Real screen readers, real Safari/iOS, physical touch and the actual Chrome toolbar popup were not tested. The prototype has no real server synchronization and is not evidence of the implementation's correctness.

## Design review

| Position | Finding | Resolution | Status |
|---|---|---|---|
| Contact rows, 375 / 1280 | Table headings and first-row cell origins must align | Measured x coordinates: 375 `[32, 107.328125, 255]`; 1280 `[384, 521.609375, 756.4375, 1056]`, identical for headings and cells | Verified |
| Contact operations, both widths | Shared mockup SIM links were shorter than the target requirement | Minimum visible button width and height are both 36 CSS pixels | Fixed and measured |
| Error state | Header and banner repeated the same refresh operation | Keep a single refresh action in the shared toolbar | Fixed |
| Offline / revoked connection | Cached rows must remain identifiable and mutations must not activate | Disabled controls and guarded activation; revoked refresh is disabled | Fixed; offline pointer and keyboard guards checked |
| Alert titles, dark theme | Keep primary titles on the primary text token | Explicit `var(--fg)` for titles; reviewed dark screenshots | Fixed |
| New server and refresh icons | Keyboard users need the same explanations as hover users | Reuse the shared tooltip system; measured missing-tooltip count is zero | Verified |

Contact card links and card assignment choices include only cards that are not disconnected, matching Overview. Keep historical card records for past usage and payments.

Contacts include an optional WeChat ID after Telegram. Add/edit accepts up to 100 characters, trims surrounding whitespace, and supports clearing the value. The desktop table has a separate column; narrow screens place the ID below Telegram. Hosted writes and reads use the same field.

Approved on 2026-12-07. Telegram usernames open `https://t.me/<username>`; browser/OS settings control handing off to the installed app. Clicking a WeChat ID copies it with success feedback. No messages are sent by these clicks.
