# Sign-in header action proposal

Pending owner approval. `fi-login.html?fi=first&set=theme:dark,lang:zh` previews waiting; `fi=detected` previews reading and `fi=failed` previews a disconnected screen. This changes action placement only.

The cancel and finish buttons move from the bottom right into the title row, in the same DOM order. The native dialog retains dismissal and focus behavior; names and tooltips remain available, and disabled/reading states are retained. The real remote browser and sign-in logic are outside this static proposal.

## Prototype review

Chromium and WebKit, 375/1280 pixels, light/dark: no document overflow or script errors in all three dialog states. Title and action centers are both y=152 on desktop and y=325.4375 on narrow screens; both buttons measure 36 by 36 pixels. Reviewed waiting and reading/disconnected screenshots. The public preview also passes both engines, widths and themes; scoped axe checks report no violations. Real Google login, VNC behavior and manual assistive-technology tests are not covered.
