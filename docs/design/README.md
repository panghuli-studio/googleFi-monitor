# Design docs

- `../../DESIGN.md`: design tokens, component and interaction choices
- `deviations.md`: intentional deviations from the mockups; any unrecorded difference is a defect
- `COMPONENTS.md`: mapping from mockup elements to shadcn components
- `mockups/extension`: static HTML mockups, for visuals and interaction only

## UI task template

Every UI change follows the same three steps, with mockup and code in the same PR:

1. Update the mockup and docs: change `mockups/extension` first, then `DESIGN.md`; record intentional differences from the mockup in `deviations.md` (approver and reason).
2. Change the code: use shadcn components for every control, mapped per `COMPONENTS.md`; do not copy the mockup's HTML markup. Add missing components with `npx shadcn@latest add`.
3. Compare and verify: run `npm run test:design`, review the 375 and 1280, light and dark screenshots yourself, and spot-check WebKit or Firefox. Record the results in the 「界面改动」 (UI changes) section of the PR template.

Before committing, `npm run lint` blocks hand-written native controls and `<svg>`. When Claude Code finishes, the Stop hook (`.claude/hooks/frontend-stop.mjs`) opens the pages, takes screenshots and checks for errors if `web/` frontend files changed.
