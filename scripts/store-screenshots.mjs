/* global console, document */
// Captures the Chrome Web Store screenshots from the production extension build, using made-up sample data only.
// Run `npm run store:screenshots` for both languages, or `npm run store:screenshots -- --lang en|zh` for one;
// output goes to docs/store/assets/<lang>/.
import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { LANGS, SERVER, launchSeeded } from "./store-sample.mjs";

const root = resolve(import.meta.dirname, "..");
const SIZE = { width: 1280, height: 800 };
const { values: args } = parseArgs({ options: { lang: { type: "string", default: "all" } } });
const langs = args.lang === "all" ? Object.keys(LANGS) : [args.lang];
for (const lang of langs) assert.ok(LANGS[lang], `unknown --lang ${lang}; use ${Object.keys(LANGS).join(", ")} or all`);
for (const lang of langs) await capture(lang, LANGS[lang]);

async function capture(lang, L) {
  const output = join(root, "docs/store/assets", lang);
  await mkdir(output, { recursive: true });
  const profile = await mkdtemp(join(tmpdir(), `fi-store-screenshots-${lang}-`));
  let context;
  try {
    let id;
    ({ context, id } = await launchSeeded(profile, { lang, viewport: SIZE }));
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const shot = async (name) => {
      await page.mouse.move(0, 0);
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: join(output, name) });
      console.log(`Saved ${join(output, name)}`);
    };
    const tab = (name) => page.getByRole("tab", { name, exact: true });

    await page.goto(`chrome-extension://${id}/options.html#overview`);
    await page.getByText("iPad", { exact: true }).first().waitFor();
    await page.getByText("9.12 / 10 GB").waitFor();
    await shot("overview.png");
    await page.emulateMedia({ colorScheme: "dark" });
    await shot("overview-dark.png");
    await page.emulateMedia({ colorScheme: "light" });

    await tab(L.ui.contacts).click();
    await page.getByText("lin_example").first().waitFor();
    await shot("contacts.png");

    await tab(L.ui.events).click();
    await page.getByText(L.ui.limitReached, { exact: true }).waitFor();
    await shot("events.png");

    await tab(L.ui.overview).click();
    await page.getByRole("switch", { name: L.ui.hosting, exact: true }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("heading", { name: L.ui.hostingTitle, exact: true }).waitFor();
    await dialog.getByRole("textbox", { name: L.ui.address }).fill(SERVER);
    await dialog.getByRole("button", { name: L.ui.connect, exact: true }).click();
    await dialog.getByRole("textbox", { name: L.ui.code, exact: true }).waitFor();
    assert.equal(await dialog.getByRole("textbox", { name: L.ui.code, exact: true }).inputValue(), "4821");
    await shot("hosting.png");

    assert.deepEqual(errors, [], "page has no script errors");
  } finally {
    await context?.close();
    await rm(profile, { recursive: true, force: true });
  }
}
