## Summary

<!-- What changed and why -->

## Verification

- [ ] `npm run lint && npm run typecheck && npm test && npm run build` passes

## UI changes (if there are none, replace this section with "No UI changes" and delete the checkboxes)

- [ ] Design sources (`docs/design/mockups`, `docs/design/DESIGN.md`, `docs/design/deviations.md`) were updated before the code, or state "No design change" here:
- [ ] `npm run test:design` result (paste the tail, or confirm every difference is recorded):
- [ ] Screenshots at 375 and 1280 widths, light and dark themes, were each reviewed
- [ ] Besides Chromium, spot-checked in WebKit or Firefox: (list pages and results, or "not tested" with the reason)
- [ ] New controls all come from shadcn components (see `docs/design/COMPONENTS.md`), with no hand-written native `<button>`/`<input>`/`<select>`/`<textarea>`/`<table>`/`<label>`/`<svg>`; `eslint.ui-baseline.json` did not grow
