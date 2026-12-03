# Shared card tariff and allowance proposal

The monthly pricing and allowance design was approved by the owner. Follow-up layout changes are under review. Open `card-pricing.html?set=theme:dark,lang:zh`.

- The usage meter is 160 CSS pixels wide on desktop and 144 on narrow screens, subject to available space. Usage and percentage remain visible.
- Tariff is an optional monthly USD amount per card, displayed as `$30/月`. Zero displays as `$0/月`; only the amount is editable. It is never inferred from GB allowance, and changing either value does not change the other.
- There is no visible tariff column heading or dashed editing underline. Accessible column names, hover color and keyboard focus remain available.
- Click the displayed GB allowance or tariff to edit. Enter or blur saves; Escape cancels. A nonpositive allowance keeps the editor open with an error. The meter and percentage reflect the new allowance. An empty tariff returns to its unset action.
- The static prototype retains edits in memory only. No real card configuration or notification thresholds are changed.
- Implementation shares card presentation and field editors across website and extension, with mode-specific read/write permissions and transport adapters. The hosted snapshot contract must carry the tariff field so read-only hosted cards use the same presentation. Remote sample/configuration storage remains separate from local records.
- Planned regression coverage: independent per-card values; tariff unchanged after allowance edits; numeric validation; persistence after restart; hosted snapshot round trip; the shared layout in website/local/hosted modes.
- Monthly amounts, allowances and editor drafts are independent of locale. Locale changes only translate labels and status messages. Prototype render events resolve the current renderer instead of retaining a pre-enhancement function reference; rendering cannot commit a draft through a blur handler.

## Locale regression

Run `npm run test:card-pricing-prototype` (also included in the browser CI job). Before the fix, switching language removed all seven fee editors. The regression now passes in Chromium and WebKit at 375/1280 pixels and in light/dark themes: saved values, in-progress drafts, invalid-input messages, zero fees, cancellation and editing survive Chinese/English round trips. Validation state stores translation keys, not rendered messages.

## Prototype review

Checked in Chromium and WebKit at 375 and 1280 pixels, light and dark, locally and through the temporary preview URL. Document width equals viewport width. Meter widths are 144 and 160 pixels respectively, with an 8-pixel gap below the values. The tariff heading is accessible but visually hidden, and editable values have no underline. Enter, Escape, allowance validation and independent tariff retention pass. Monthly amounts and removal of headings/underlines were rechecked in Chromium at both widths and themes. Real persistence, hosting transport and manual assistive-technology testing are not covered by this static prototype.

## Overview actions

Card editing retains allowance, warning threshold and automatic-disconnect settings. Contact association has a single overview entry point. Card removal appears at the end of each secondary-card overview row, opens the existing confirmation, and is absent from the edit dialog. Main-card removal remains unavailable. Removal is separate from the connection toggle beside the allowance.

Association colors describe completion: green for an associated contact regardless of recognition source, amber for a recognized candidate awaiting association, neutral for no candidate or association. Red is reserved for errors. Recognition source is descriptive text rather than a second color dimension.

## Alignment review

Card names and association controls share a flex alignment context. Adjacent notification/connection controls retain 36-pixel targets with no additional gap. The percentage follows the meter with an 8-pixel gap rather than aligning to the wider usage column. Geometry assertions cover vertical centers, action gaps and meter/percentage distance in both locale regression engines. The temporary preview was checked in Chromium, WebKit and Firefox at 375/1280 pixels in both themes with no page errors or horizontal overflow.

The normal usage block is 50 CSS pixels high (previously 64.8): the meter has no extra top margin and its percentage uses a compact 14-pixel line box. Interactive targets remain 36 pixels. A geometry regression prevents the extra vertical gap from returning.

## Period and next-cycle payment

Account progress uses the same thin 10-pixel meter as the card rows: used/total GB and muted billing dates/days remaining on the same line above, and percentage beside the meter. This information no longer requires a tooltip. A separate accounting control between the monthly fee and card removal manually toggles whether next-cycle payment was received; it is independent of current usage and contact association. The prototype only stores this state in memory. Production records must be keyed by card and billing cycle, retaining historical payments rather than carrying a paid flag into every future cycle.

Usage alerts default to enabled. The associated Telegram user must be able to query and change alerts for their own cards through the bot; main-card administrators may manage cards in their accounts. Bot and overview updates must use the same persisted setting. Bot command handling and real payment persistence are not implemented by this static prototype.

Contact rows open their editor on double-click or Enter while row-focused, without pencil actions. Child actions retain their own behavior. Chinese and English FAQs cover contact colors, association, row editing, independent monthly USD fees, next-cycle payment tracking, card removal, visible account-period details and planned bot alert commands. Unreleased bot commands and prototype-only persistence are explicitly identified.
