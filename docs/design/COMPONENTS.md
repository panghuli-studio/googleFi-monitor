# Mapping mockup elements to shadcn components

The mockups (`docs/design/mockups/extension`) are static HTML for visuals and interaction only. Map them to shadcn components using this table; do not copy the mockup HTML markup (`<button class="btn">`, `<details class="foldbox">`, hand-written `<svg>` and so on). Components live in `web/src/components/ui/`; add missing ones with `npx shadcn@latest add <name>` (run it in `web/` first, then check whether the extension uses it too).

`npm run lint` blocks hand-written `<button>`, `<input>`, `<select>`, `<textarea>`, `<table>`, `<label>` and `<svg>` in `web/src` and `extension/src` outside `components/ui`. Existing violations are recorded in `eslint.ui-baseline.json` and may only decrease; see "Checks" at the end.

The states column lists the states a control must show before delivery; of the nine common states (default, hover, keyboard focus, pressed, selected, disabled, loading, empty, error), those not listed are not required.

| Mockup element | shadcn component | When to use | When not to use | Required states |
|---|---|---|---|---|
| Primary/secondary buttons (`.btn`, `.btn.primary`) | `Button` (`variant` default / `secondary` / `outline`) | Submit, confirm, main flow actions | For pure navigation use an anchor styled with `buttonVariants`; do not render anchors through `Button`, whose native button checks and behavior do not apply to links; icon buttons are on the next row | Hover, focus, disabled, loading (disabled during async actions, keeping its text) |
| Icon buttons (`.btn.icon`, `.ghost`) | `Button` `size="icon"` + `lucide-react` icon | Inline actions, toolbars, headers; action buttons default to icons | Keep text for actions whose meaning is not obvious; no hand-written `<svg>` | Must have `aria-label` and `title`; disabled, `aria-pressed` (toggle type) |
| Text inputs | `Input` with `Label`, `Field` | Nickname, invite link (read-only), token (`type="password"`) | Multi-line text uses `Textarea` (`shadcn add textarea` if missing) | Focus, error (`aria-invalid` + message), disabled, read-only |
| Number with unit (limit in GB, alert percentage) | `Input type="number"` + unit text in the `Field` description or suffix | Integers or decimals with a range | Discrete options use `Select` | Error when out of range; `min`/`max` match server validation |
| Dropdowns (collection interval, contacts) | `Select` | Fixed options, 4 or more | 2 to 3 mutually exclusive options use `Tabs` or radios; no hand-written `<select>` | Focus, disabled, selected value shown |
| Switches (auto sign-in, contact detection) | `Switch` with `Label` | Two-way settings that apply immediately | Settings that apply on submit use `Checkbox` | Focus, disabled, loading (disabled while saving) |
| Checkboxes (multi-select contacts) | `Checkbox` with `Label` | Multi-select lists, consent items | Settings that apply immediately use `Switch` | Checked, indeterminate, disabled |
| Tabs (settings page navigation) | `Tabs` (`TabsList`, `TabsTrigger`, `TabsContent`) | Switching sibling content, synced with the URL hash | Not for step-by-step flows | Selected, focus, badge (red dot uses `Badge`) |
| Dialogs (sign-in, edit SIM, Telegram connection) | `Dialog` | Forms or multi-step operations | Plain confirm/cancel uses `AlertDialog`; no hand-written `role="dialog"` | Focus moves in on open, `Esc` closes, focus returns to the trigger on close, closing disabled while submitting |
| Confirmations (delete, disconnect) | `AlertDialog` | Destructive or irreversible actions, stating the consequence | Reversible actions run directly with a `sonner` toast | Default focus on Cancel; confirm button uses the destructive color |
| Notices (banners, warning bars) | `Alert` | Persistent in-page states: signed out, no contacts, structure error | One-off results use `sonner` | Matching `variant`; includes a `Button` when there is an action |
| One-off toasts (copied, saved) | `sonner` (`toast`) | Brief success or failure feedback | Errors the user must act on use `Alert` | Failure reasons must be stated |
| Badges (status, version, red dot) | `Badge` | Short status labels; count dots | Never convey meaning by color alone; add text or an icon | `variant` per state |
| Progress bar (usage bar) | `Progress`, wrapped by the business component `usage-bar.tsx` | Used share of the limit | Indeterminate waits use `Skeleton` or a spinning icon | Colors for near-limit and at-limit plus percentage text |
| Tables (overview SIM table, contacts, events) | `Table` (`TableHeader`, `TableRow`, `TableCell` etc.) | Comparing uniform records across columns | Lists with fewer than 2 columns use a plain list; no hand-written `<table>` | Empty, loading (`Skeleton` rows), error; numbers right-aligned |
| Cards/groups (account groups, settings groups) | `Card` (`CardHeader`, `CardContent`) | A relatively independent block of content | No cards inside cards; pure visual separation uses `Separator` | Empty, loading, error |
| Collapsibles (account block, token help) | `Collapsible` (`shadcn add collapsible` if missing) | Secondary content collapsed by default | Do not collapse important content; mutually exclusive items use `Accordion` | Expanded/collapsed, `aria-expanded`, keyboard |
| Menus (sign-in, scan, more) | `DropdownMenu` (`DropdownMenuItem`, `DropdownMenuCheckboxItem`, `DropdownMenuSeparator`) | One icon holding 2 or more related actions; checkable items use `CheckboxItem` | A single action goes directly on a button; no hand-written `role="menu"` | Focus, arrow keys, disabled items, checked |
| Line chart (usage statistics) | `components/ui/chart` (`ChartContainer`, Recharts underneath); the tooltip is a plain `div` in the same style because it positions itself by the hovered line and keyboard position | Multi-series usage over time | No hand-drawn `<svg>` charts; single numbers use text; no legend, series are distinguished by color plus line style | Empty, loading, hovered line thickens and the tooltip shows that line, the date and each line's value for the day; left/right keys change the date, up/down keys change the line |
| Icon tooltips | `IconTip` / `IconButton` in `icon-tip.tsx`, built on `Tooltip` + `Button` | Icons and FAQ links are in `lib/tips.ts`; the wording is in `locales/{zh,en}.ts` under `tips.<id>` and `faq.<id>`, shared with the FAQ | Keep `aria-label`; disabled buttons use `aria-disabled` to block the action while staying focusable to show the reason | 300ms hover delay, keyboard focus, Esc closes; the FAQ link inside the tooltip is reachable |
| FAQ | `faq-page.tsx`: `Table` + `Accordion` | Question mark at the bottom of the navigation; icon reference and collapsible Q&A | `#/faq/<entry>` expands that entry; the popup opens it through the options page | Arrow keys and Enter use the components' default keyboard behavior |
| Period usage bar (account header) | Business component `account-period-bar.tsx` + `usage-bar.tsx`; values, dates and days remaining are visible above a thin meter | Account usage this period ÷ account plan data (`planGb`, entered by the user); falls back to the sum of SIM limits when unset; details remain visible | Hidden when there are no readings this period | `aria-label` includes usage and days left; metadata stays visible without hover |
| Account rename dialog (pencil next to the account name) | `AccountName` in the business component `account-controls.tsx`: `Dialog` + `Field`, `FieldLabel`, `Input` (account name; plan data `type="number"` with GB unit text on the right) + `Button` Cancel, Save; trigger `Button` `ghost` `icon-lg` + lucide `Pencil` | Changing the account name and plan data (GB, integer 1–10000, optional) | No inline inputs; no explanatory text | Focus on the account name, one-line validation error (`FieldError`, `aria-invalid`) without closing the dialog, disabled while saving, `Esc` closes, focus returns to the pencil on close; `name` is not sent if unchanged |
| Add Fi account picker (overview toolbar) | Business component `extension/src/account-picker.tsx`: `Dialog` (title visually hidden) + `Toggle` `outline` pills + `Skeleton` + `Button` with lucide `Scan`; `Tooltip` for the account limit | Picking which Fi accounts signed in to the browser to add; added ones are green, picked ones yellow; falls back to the sign-in dialog when none are found | No checkboxes, avatars, SIM summaries or "sign in to another account" link | Loading skeleton, network error with Retry, `aria-pressed` on pills, already-added pills announce "Added", pills beyond the 5-account limit are disabled with the reason in a tooltip, Scan disabled until something is picked and while adding |
| SIM alert toggle (bell on SIM rows) | Business component `card-alert-toggle.tsx`: `Button` (`ghost`, `icon-lg`) + `Tooltip`, lucide `Bell` / `BellOff` icons | Per-SIM switch that applies immediately; on is a green bell, off is a grey struck-through bell and the SIM is fully muted | No confirmation dialog; not in the edit dialog | `aria-pressed`, `aria-label` for alerts, tooltip states the current state, 36px hit area, rolls back with a message if saving fails |
| Appearance menu (global header) | Business component `appearance-menu.tsx`: `DropdownMenu` + `DropdownMenuRadioGroup` (`closeOnClick`) + `Button` `ghost` `icon`, lucide `Monitor` / `Sun` / `Moon` icons | Right side of the global header title row, switches the color mode | Not in basic settings; no hand-written `<select>` | `aria-label` for appearance, `aria-checked` on the current item, arrow keys, applies immediately and closes on select |
| Language menu (global header) | Business component `language-menu.tsx`: `DropdownMenu` + `DropdownMenuRadioGroup` (`closeOnClick`) + `IconButton` `icon`, lucide `Languages`; `LanguageControl` wires it to `lib/i18n.ts` | Left of Appearance in the global header of the web app and the extension options page | Not in the popup; language names stay in their own language in both catalogs | `aria-label` from the catalog, tooltip per state (`lang_auto` / `lang_zh` / `lang_en`), `aria-checked` on the current item, switches the page at once and saves |
| Loading placeholder | `Skeleton` | First load with no cache | With a cache, keep the old data and show updating | Same size as the real layout to avoid shifts |

## General rules

- Express a control's look through the component's `variant` and `size`; if a variant is missing, change the component in `components/ui/` instead of overriding its look with `className` in a page.
- Use only the design tokens in `web/src/app/shell.css` (see `DESIGN.md`) for color; no literal color values.
- Do not keep page elements that have no counterpart in the mockups (explanatory paragraphs, old entry points); anything the implementation needs that the mockups lack is recorded in `docs/design/deviations.md`.

## Checks

- `npm run lint`: the `no-restricted-syntax` rule (tagged `[ui-guard]`) blocks the native elements above; `web/src/components/ui/**` is exempt.
- Existing violations are recorded in `eslint.ui-baseline.json` at the repository root (file to violation count): files in the baseline produce warnings and their counts may not increase; new files may have none.
- After cleaning up existing violations, run `npm run lint:baseline -- --update` to tighten the baseline (it only shrinks) and commit the updated file; once the baseline is empty, delete the file and its configuration.
- Exceptions exist only when a component truly cannot express something; record them in `docs/design/deviations.md` rather than adding them to the baseline to pass the check.

## Public privacy policy

`/privacy` uses the existing Card/CardContent layout, and its content comes only from `docs/store/privacy.md`. It is rendered with `react-markdown` 10.1.0 (MIT, React >=18; this project uses React 19.3.0), without a separate component system and without HTML injection. No sign-in required, readable at 375 and 1280 widths; verify the operator, email and actual data flows before deploying.
Extension hosting: `ExtensionHostingCard` reuses `Switch`, `Dialog`, `Button` and the existing pairing form; `HostedOverview` reuses `UsageBar` and `DailyChart` to show server SIMs read-only, with no local editing actions.

## Extension settings page (approved hosted/ext.html)

- Navigation reuses `Tabs`; FAQ uses a text `TabsTrigger`. The extension shows no basic settings or hosting page.
- The overview header is `PluginToolbar`, reusing `Switch`, `Dialog`, Base UI `RadioGroup` / `Radio`, `Input`, `Label` and `Tooltip`. Radio cards do not maintain custom keyboard or focus logic.
- The per-account `AccountRefresh` reuses two adjacent `Button`s and `DropdownMenuRadioGroup`. The SIM count is an outline `Button` that opens `ScanDialog`; the auto-add switch reuses `Checkbox`.
- This round implements only the extension; the website keeps its original navigation and account controls.


## Hosted contacts and alert history (approved 2026-12-02)

| Element | Existing component | Behavior |
|---|---|---|
| Contact rows and operations | `ContactsTab`, Table, IconButton, Tooltip | Use server contacts; preserve existing main-contact and verified-username restrictions |
| Add / edit / invite | Dialog, Field, Input, Button, Sonner | Submit to server; preserve drafts on failure; refresh bindings while invitation is pending |
| Delete confirmation | AlertDialog, Button | Confirm server deletion; cancel receives initial focus |
| History rows | `EventsTab`, IconTip | Server events and delivery status, same layout as the website |
| Server source and refresh | Tooltip, IconButton, lucide Server / RefreshCw | Identify source, refresh both cached rows and status |
| Loading / failure / cache | Skeleton, existing error banner, Button | No-cache error offers retry; stale cache remains readable with editing disabled |

Shared card presentation: `card-table.tsx`, `card-number-field.tsx` and `card-contact-picker.tsx` use Table, Button, Input, Select, Tooltip and AlertDialog. Website and extension local overviews reuse AccountGroup; hosted options reuse the same card table with mode-specific permissions. Monthly USD fees are integer cents; payments are separate, cycle-scoped records.

## Pairing code controls

The approved compact pairing panels use shadcn `InputGroup`, `InputGroupInput` and `InputGroupAddon` with the existing `Button`, `Field` and tooltip controls. The extension groups its read-only code and copy icon beside the website action; the website insets Connect within the input group and uses a top-right rejection icon. Hidden dialog titles retain accessible names. Copy success replaces the icon with Check and announces the result. No second component system or clipboard manifest permission is introduced. Reference: `mockups/selfhost/pair-device-code.md`.

## Native mobile hosting status

In Capacitor iOS and Android, the overview toolbar uses the existing shadcn
`Badge` (`secondary`) with a lucide `Server` icon and the localized text
“服务器托管” / “Server hosted”. It is read-only, has `role="status"`, and does
not mount `HostSwitch` or its disconnect dialog. The native runtime is detected
with Capacitor's platform API, independent of locale, theme and viewport width.
Browser and extension hosting controls keep their existing behavior. This follows
the owner's explicit mobile-only requirement: phone clients rely on the hosted
server instead of obtaining browser sessions themselves.

## Approved native mobile layout

The iOS and Android shell uses shared shadcn Tabs, Button, Dialog, Select and existing language/appearance/notification controls. `useNativeClient` uses Capacitor platform detection, independent of language and viewport. Website and extension layouts remain separate adapters of the shared business components.

Native bottom navigation has Overview, Contacts, Alerts and Settings. The short header shows only the app name and read-only hosting status. Account metadata stays above a thin usage bar. Native SIM rows rearrange the same CardTable controls into name/contact/fee/payment and usage/actions lines. Delete stays directly visible for eligible secondary SIMs. Existing-record editors require double-tap, with keyboard activation retained. Native dialogs use the existing Base UI focus handling and a bottom-sheet presentation with safe-area padding and scrollable content. No second component framework is added.

Card editing uses the existing versioned config API and preserves unrelated values. Monthly fees remain integer cents; contacts, allowance and cycle-scoped payment persistence remain owned by existing server APIs. Contact rows expose WeChat on phones and open on double-tap. Native settings never mount the hosting switch.
