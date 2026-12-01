# Manually disconnecting a secondary card

Reuses the existing green plug icon in the overview and the shadcn AlertDialog; the page layout system is unchanged.

- No master switch: the plug on a secondary card opens the confirmation dialog directly, and confirming is the only UI step before the request is sent.
- Primary cards show no action. Clicking the plug on a secondary card opens a confirmation dialog with the card name; initial focus is on Cancel.
- Confirmation text: this card will stop using Fi service; this platform does not offer reactivation. To restore it, use Google Fi.
- While running, the plug shows a spinner and is disabled. On success the card is removed from the overview card table and the popup, a 「已断开 卡名」 (Disconnected <card name>) toast appears, and the result is recorded in the alert history.
- On failure the connected state is kept and an error is shown; an unknown result shows a warning and does not allow resending. The specific reason for failure or unknown results stays in the icon tooltip, and the alert history keeps every operation result.
- Success is shown only after re-reading the Fi site confirms the state change. An HTTP success does not mean the card is disconnected.
- Automatic disconnect is not wired in, and the availability of the existing auto-disconnect switch is unchanged.

The state mockup is `../mockups/extension/disconnect.html`; components follow the confirmation dialog, switch and tooltip mappings in COMPONENTS.md.
