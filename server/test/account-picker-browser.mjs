/* global chrome, URL, Response, getComputedStyle, document, console */
import assert from "node:assert/strict";
import { mkdtemp, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { chromium } from "playwright";
import { runAxe } from "./axe.mjs";
import { ACCOUNT, FIXTURE, variant } from "./helpers.ts";
import { cutOffFi, settleFiCheck } from "./settle-fi.mjs";

// "Add Fi account" lists the Fi accounts signed in to the browser: added ones in green, picked ones in yellow, Scan adds the picked.
const SECOND = "200000000002";
const withEmail = (html, email) => html.replace("</head>", `<script>window.WIZ_global_data = {"oPEP7c":"${email}"};</script></head>`);
const first = withEmail(FIXTURE, "alex.fi@example.com");
const second = withEmail(variant((text) => text.replaceAll(ACCOUNT, SECOND).replaceAll("device-1000000000000000", "device-2000000000000000").replaceAll("Main Phone", "Family Phone")), "family.fi@example.com");

async function mockFi(worker, pages) {
  await worker.evaluate((pages) => {
    globalThis.fiSessionReads = [];
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async (input, init) => {
      const url = new URL(String(input));
      if (url.protocol === "chrome-extension:") return originalFetch(input, init);
      if (url.origin !== "https://fi.google.com") throw new Error("Unexpected external request in test");
      const authuser = url.searchParams.get("authuser");
      globalThis.fiSessionReads.push(authuser);
      const response = new Response(pages[authuser] ?? "", { status: 200 });
      Object.defineProperty(response, "url", { value: url.href });
      if (pages[authuser] === undefined) Object.defineProperty(response, "type", { value: "opaqueredirect" });
      return response;
    };
  }, pages);
}

const output = resolve(".scratch/account-picker");
await mkdir(output, { recursive: true });
const extension = resolve("extension/dist/chrome-mv3");
const context = await chromium.launchPersistentContext(await mkdtemp(join(tmpdir(), "googlefi-picker-test-")), {
  locale: "zh-CN", channel: "chromium", headless: true, reducedMotion: "reduce",
  args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`],
});
try {
  const worker = context.serviceWorkers()[0] ?? await context.waitForEvent("serviceworker");
  const id = new URL(worker.url()).host;
  const page = await context.newPage();
  await cutOffFi(worker);
  await page.goto(`chrome-extension://${id}/options.html`);
  await page.getByRole("heading", { name: "概览", exact: true }).waitFor();
  await settleFiCheck(page);
  // Only the first Fi account is added; the second signs in afterwards (authuser 1 is a Google account without Fi).
  await mockFi(worker, { "0": first });
  assert.deepEqual((await page.evaluate(() => chrome.runtime.sendMessage({ type: "monitor:request", path: "/api/browser/detect", method: "POST" }))).data, { connected: true });
  await mockFi(worker, { "0": first, "1": "<!doctype html><title>No Fi</title>", "2": second });

  for (const [width, height] of [[1280, 800], [375, 760]]) for (const scheme of ["dark", "light"]) {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ colorScheme: scheme });
    await page.reload();
    await page.getByRole("button", { name: "添加 Fi 账号" }).click();
    const dialog = page.getByRole("dialog", { name: "添加 Fi 账号" });
    await dialog.getByText("浏览器里已登录的 Fi 账号").waitFor();
    const added = dialog.getByText("alex.fi@example.com");
    const pick = dialog.getByRole("button", { name: "family.fi@example.com" });
    await pick.waitFor();
    assert.equal(await dialog.getByRole("button", { name: "alex.fi@example.com" }).count(), 0, "an added account is not a toggle");
    assert.match(await added.evaluate((el) => el.closest("span").textContent), /已添加/);
    const scan = dialog.getByRole("button", { name: "扫描" });
    assert.equal(await scan.isDisabled(), true);
    await pick.click();
    assert.equal(await pick.getAttribute("aria-pressed"), "true");
    assert.equal(await scan.isDisabled(), false);
    const colors = await page.evaluate(() => {
      const css = (el) => getComputedStyle(el).color;
      const root = getComputedStyle(document.documentElement);
      const pill = [...document.querySelectorAll("[role=dialog] [role=group] > *")];
      return { added: css(pill[0]), picked: css(pill[1]), ok: root.getPropertyValue("--ok").trim(), warn: root.getPropertyValue("--warn").trim() };
    });
    const hex = (rgb) => "#" + rgb.match(/\d+/g).slice(0, 3).map((n) => Number(n).toString(16).padStart(2, "0")).join("");
    assert.equal(hex(colors.added), colors.ok);
    assert.equal(hex(colors.picked), colors.warn);
    await page.mouse.move(0, 0);
    await page.screenshot({ path: join(output, `picker-${width}-${scheme}.png`) });
    if (width === 1280 && scheme === "dark") {
      await runAxe(page, "account picker");
    }
    await page.keyboard.press("Escape");
  }

  await page.setViewportSize({ width: 1280, height: 800 });
  await page.getByRole("button", { name: "添加 Fi 账号" }).click();
  const dialog = page.getByRole("dialog", { name: "添加 Fi 账号" });
  await dialog.getByRole("button", { name: "family.fi@example.com" }).click();
  await dialog.getByRole("button", { name: "扫描" }).click();
  await dialog.waitFor({ state: "hidden" });
  // The toast is raised by extension code and shown by the shared <Toaster>; both must use the same sonner copy.
  await page.locator("[data-sonner-toast]").filter({ hasText: "已加入 1 个 Fi 账号" }).waitFor();
  assert.deepEqual((await page.evaluate(() => chrome.runtime.sendMessage({ type: "monitor:request", path: "/api/state" }))).data.accounts.map((a) => a.id), [ACCOUNT, SECOND]);
  await page.getByText("Family Phone").first().waitFor();
  await page.screenshot({ path: join(output, "after-scan-1280-light.png") });

  // Everything added: nothing to pick, Scan stays disabled.
  await page.getByRole("button", { name: "添加 Fi 账号" }).click();
  await dialog.getByText("family.fi@example.com").waitFor();
  assert.equal(await dialog.getByRole("button", { name: "family.fi@example.com" }).count(), 0);
  assert.equal(await dialog.getByRole("button", { name: "扫描" }).isDisabled(), true);
  await page.keyboard.press("Escape");

  // Offline: the reason and Retry instead of an empty list.
  await cutOffFi(worker);
  await page.getByRole("button", { name: "添加 Fi 账号" }).click();
  await dialog.getByRole("alert").waitFor();
  await dialog.getByRole("button", { name: "重试" }).waitFor();
  await page.screenshot({ path: join(output, "offline-1280-light.png") });
  console.log("account picker: ok");
} finally {
  await context.close();
}
