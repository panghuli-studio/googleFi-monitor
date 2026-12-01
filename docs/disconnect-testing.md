# Manual secondary card disconnect

Clicking the plug icon on a secondary card in the overview opens a confirmation dialog with the card name; the request is sent only after confirmation. Primary cards are always refused, and automatic disconnect is still unavailable. This platform does not offer reactivation; see Google Fi's official instructions for removing a device at https://support.google.com/fi/answer/6330195 .

## Implementation and permissions

- `fi-disconnect.ts` checks the account, device uniqueness, Data-only SIM type and Active status, and extracts the credential from the matching device's confirm action on the current page.
- The observed request on the Fi site is POST `/xhr/c5eExd` with JSON `[null,null,<device action credential>]`. The `X-Fi-PageToken` header comes from `NF1pM` in that page's `WIZ_global_data`; the `xtdc2` query parameter is the cross-site request forgery (XSRF) token from `SNlM0e` on the same page, and `rt=r`. If any credential is missing nothing is sent, and values from an older page must not be reused. The RPC account selector differs from the account identity in the device list; use the matching field from the same page and do not mix them.
- The extension reuses its existing `fi.google.com` host permission and adds no permissions; the server uses the existing sign-in session through Playwright's request context. Credentials are never written to events, logs or responses.
- Mutually exclusive with collection; the account page is read once before and once after the operation. A disconnect is recorded only when the state is explicitly disconnected, or when only the target secondary card was removed from the same account and all other devices remain. An HTTP success alone does not mean the disconnect succeeded.
- Timeouts, network loss or an unverifiable result are recorded as unknown and resending is refused. Primary card returns 403, unknown card 404, unconfirmed 400. An in-progress record left over after an extension restart also blocks resending immediately, without waiting ten minutes.
- Sign-in verification and usage parsing are separate: a malformed usage structure keeps a collection error record and does not mark a verified account as signed out.

## Verification

Raw pages and network captures are kept only in a permission-restricted directory outside the repository on the local machine and are never committed. The offline failure path was confirmed: the request was blocked with ERR_INTERNET_DISCONNECTED, the page context was destroyed before reconnecting, and re-reading the Fi site confirmed the target was still Active. Real-card testing was done only on the secondary card the user designated. The old request without `xtdc2` returned HTTP 400; fixing only `rt`, or sending from the Fi origin, still returned 400. After adding the same-page XSRF token, the original extension background send path succeeded; the Fi site showed only the target secondary card removed with the other devices intact, and the extension showed it as disconnected with the success result in the alert history. No other cards were used for real-card testing.

Automated tests use fictional accounts, devices and credentials, covering identity checks, primary card refusal, confirmation, mutual exclusion, idempotency, no retry on unknown state, and no echoing of sensitive data. Production deployment and Chrome Web Store publishing are outside the scope of this local acceptance.
