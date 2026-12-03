# Main-contact broadcast proposal

Pending owner approval. `broadcast.html?state=preview&theme=dark` is a local interaction simulation with no Telegram API calls or real recipients.

- Private chat only. `/broadcast <text>` prepares a preview. No sends occur before explicit confirmation.
- Resolve the sender through verified contact bindings and existing per-account main-SIM ownership. Scope recipients to data-only SIM contacts in those accounts; never broadcast to every contact in the database.
- Deduplicate by private Telegram chat ID across cards and accounts. Skip unconnected contacts and report the skipped card count separately. A contact sees only their private message from the bot.
- Preview the complete message, owned account labels and reachable recipient count. Confirmation belongs to the draft owner, expires, and cannot enqueue the same draft twice. Revalidate ownership and recipient bindings; if the recipient set changed, require a new preview.
- Reuse grammY inline buttons, existing sender error classification and durable delivery infrastructure. Report accepted sends and failures; API acceptance is not a read receipt. Delivery recovery cannot promise exactly-once network delivery.
- The static state links cover input, preview, sending, success, partial failure, cancellation, no recipients, no permission, expiration and changed recipients. Production implementation and deployment follow approval.

## Prototype review

All ten states load without page script errors or document overflow in Chromium and WebKit at 375 and 1280 pixels, light and dark. The public preview was also checked in both engines, widths and themes; confirm and cancel simulations pass. Screenshots of the preview and representative error states were reviewed. Scoped axe checks report no violations after moving the status role to the message paragraph. Telegram delivery, actual ownership checks, queue persistence and manual screen-reader testing require the implementation; the prototype makes no Telegram requests.
