# Pairing proposal

Approved by the owner on 2026-12-03. Static demonstration only: code `3574`, no account APIs or production changes. The copy action writes only this demonstration code to the clipboard.

The extension uses a compact code field with an adjacent copy icon, followed by the website action at an 8px gap. Copy success changes the icon to a checkmark and announces the result. Copy failure stays visible and leaves manual selection available. The website uses a single input/action group with the connect action inset on its right. A top-right dismiss icon rejects the pending request. Both panels retain only the code label and essential actions. Error and expired states appear only when applicable. Successful entry opens the overview directly.

The implementation omits the code from the website response and validates typed input on the server with expiry and attempt limits. It uses shadcn InputGroup, Input, Button and Tooltip primitives and shared locale dictionaries.

Prototype state selection resolves only to one of the six predefined states. Unknown query values render the website state and never enter generated markup. A browser regression supplies an HTML injection payload and checks that no injected element is created.

Implementation checks passed 463 server tests, lint, typecheck, the full build, account-picker checks, extension browser checks, hosting browser checks and bilingual browser checks. Real server pairing passed 24 combinations of browser engine, language, viewport and theme, including wrong input, approval, direct overview navigation and rejection. In the owner's installed Chrome extension, starting a replacement while hosted, copy-success feedback and cancellation were verified; hosting remained enabled. Production approval and credential transfer were not performed for this acceptance. Real Safari/iOS, touch, screen readers and Firefox extension background execution remain unverified.

## Reference evidence

- AnyDesk Assist Onboarding Guide, page 18 (PDF page 19), April 2, 2026: Copy is located within the Your Address area; invitation/session actions follow below. https://cdn.document360.io/b94c9ac2-20ec-4c7e-b325-135b0ed113f9/Images/Documentation/AnyDesk%20Assist%20Onboarding%20Guide.pdf#page=19
- TeamViewer official Connect via ID and password screenshot: credential copying is adjacent to the credential; remote ID input and Connect form a directly adjacent group. https://www.teamviewer.com/en-us/global/support/knowledge-base/teamviewer-remote/remote-control/connect-via-id-and-password/
- RustDesk official repository Connection Manager screenshot: the remote desktop input and connection actions occupy the same task region. https://github.com/rustdesk/rustdesk#screenshots

These are inspected official screenshots, not hands-on remote-session tests or claims about every current client version. The proposal adapts their grouping to this project's existing theme; it does not copy their branding.

## Review states

`?state=website|extension|wrong|expired|error|loading&lang=zh|en&theme=dark|light`

## Verification

At the temporary HTTPS preview, states passed Chromium, WebKit and Firefox at 375/1280 widths and both themes without script errors or document overflow. Chinese wrong-code validation and Chinese/English successful navigation passed. Chromium clipboard read-back confirmed `3574` and checkmark feedback. Scoped axe checks passed six states with WCAG 2.2 AA tags. The extension measures 304 by 110.4px, with a 182 by 48px code field and 82 by 48px website action, separated by 8px. Code field, 36px copy target and website action share center y=207.4px. The website measures 304 by 116px with a 272 by 48px input/action group. Screenshots of both widths/themes were reviewed. Real Safari/iOS, touch, screen readers, real pairing and production transfers remain outside this static review.
