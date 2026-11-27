/* global console, document, getComputedStyle, localStorage */
import assert from "node:assert/strict";
import { mkdir, readFile } from "node:fs/promises";
import { URL } from "node:url";
import { join, resolve, extname } from "node:path";
import { createServer } from "node:http";
import { chromium, firefox } from "playwright";
import { buildState } from "../src/api-core.ts";
import { BrowserMonitor } from "../../extension/src/service.ts";
import { openPortableDb } from "../../extension/src/database.ts";
import { configuredDb, fakeFetcher, FIXTURE } from "./helpers.ts";
import { currentVersion, loadConfig, saveConfig, bindAccount } from "../src/store.ts";

const source = configuredDb();
const db = await openPortableDb();
saveConfig(db, loadConfig(source), currentVersion(db)); source.close();
bindAccount(db, "100000000001");
const svc = new BrowserMonitor(db, { async persist() {}, async alarm() {}, async clearAlarm() {}, async openFi() {} }, { fetcher: fakeFetcher([FIXTURE]) });
await svc.collectNow();
const state = buildState(svc); db.close();
state.telegram = { ...state.telegram, configured: false, enabled: false, transport: "direct" };
state.accounts = [state.accounts.find((account) => account.cardIds.length) ?? state.accounts[0]];
state.accounts[0].collectIntervalMinutes = 120;
state.accounts[0].cycle = {start:state.now-86400,end:state.now+86400};
state.accounts[0].daily = ["11/23","11/24","11/25","11/26"].map((day,index) => ({day,...Object.fromEntries(state.accounts[0].cardIds.map((id) => [id,15+index]))}));
const output = resolve(".scratch/approved-ui"); await mkdir(output, { recursive: true });
const root = resolve("extension/dist/chrome-mv3");
const server = createServer(async (req, res) => {
  try {
    const path = resolve(root, `.${new URL(req.url, "http://localhost").pathname}`);
    if (!path.startsWith(`${root}/`)) { res.writeHead(404).end(); return; }
    const bytes = await readFile(path);
    res.setHeader("Content-Type", { ".js": "text/javascript", ".css": "text/css", ".html": "text/html" }[extname(path)] ?? "application/octet-stream");
    res.end(bytes);
  } catch { res.writeHead(404).end(); }
});
await new Promise((done) => server.listen(0, "127.0.0.1", done));
const origin = `http://127.0.0.1:${server.address().port}`;
try {
  for (const [name, engine] of [["chromium", chromium], ["firefox", firefox]]) {
    const browser = await engine.launch({headless:true, ...(name === "chromium" ? { channel:"chromium" } : {})});
    try {
      for (const width of [375, 1280]) for (const theme of ["light", "dark"]) {
        const page = await browser.newPage({ viewport: { width, height: 1000 } });
        const errors = []; page.on("pageerror", (error) => errors.push(error.message));
        await page.addInitScript(({state,theme}) => {
          localStorage.setItem("googlefi-theme", theme);
          globalThis.requests = [];
          globalThis.browser = { runtime: { id:"approved-ui-test", sendMessage: async (request) => {
            globalThis.requests.push(request);
            if (request.method === "PUT" && request.path.startsWith("/api/accounts/")) { state.accounts[0].collectIntervalMinutes = request.body.collectIntervalMinutes; return {status:200,data:{ok:true}}; }
            if (request.path === "/api/state") return {status:200,data:state};
            if (request.path === "/api/browser/status") return {status:200,data:{telegramError:null}};
            return {status:501,data:{error:"test fixture: unavailable action"}};
          } } };
          globalThis.chrome = globalThis.browser;
        }, {state,theme});
        await page.goto(`${origin}/options.html`);
        await page.getByRole("tab", {name:"常见问题",exact:true}).waitFor();
        assert.deepEqual(await page.getByRole("tab").allTextContents(), ["概览","联系人","提醒记录","常见问题"]);
        const faq = await page.getByRole("tab", {name:"常见问题",exact:true}).boundingBox();
        const nav = await page.getByRole("tablist").boundingBox();
        console.log("nav",width,JSON.stringify({faq,nav}));
        assert.ok(faq.x + faq.width <= nav.x + nav.width + 1, `FAQ must fit at ${width}`);
        assert.equal(await page.getByText("上次更新", {exact:true}).count(), 0);
        await page.getByRole("button", {name:"添加 Fi 账号",exact:true}).waitFor();
        assert.equal(await page.getByRole("button", {name:"自动更新间隔"}).first().innerText(), "2h");
        await page.getByRole("button", {name:"自动更新间隔"}).first().click();
        await page.getByRole("menuitemradio").first().waitFor();
        assert.deepEqual(await page.getByRole("menuitemradio").allTextContents(), ["关闭","15min","30min","1h","6h"]);
        await page.keyboard.press("Escape");
        await page.locator("[data-slot=dropdown-menu-content]").waitFor({state:"detached"});
        const interval = page.getByRole("button", {name:"自动更新间隔"}).first();
        for (const label of ["关闭", "15min", "15min", "30min", "1h", "6h", "关闭"]) {
          await interval.click();
          await page.getByRole("menuitemradio", {name:label,exact:true}).click();
          await page.locator("[data-slot=dropdown-menu-content]").waitFor({state:"detached"});
          await page.waitForFunction((label) => document.querySelector('button[aria-label^="自动更新间隔"]')?.textContent === (label === "关闭" ? "" : label), label);
          assert.equal(await interval.evaluate((el) => { const probe = document.createElement("span"); probe.style.color = "var(--ok)"; el.append(probe); const green = getComputedStyle(probe).color; probe.remove(); return getComputedStyle(el).color === green; }), label !== "关闭");
        }
        await interval.focus();
        await page.keyboard.press("ArrowDown");
        await page.getByRole("menuitemradio", {name:"15min",exact:true}).focus();
        await page.keyboard.press("Enter");
        await page.locator("[data-slot=dropdown-menu-content]").waitFor({state:"detached"});
        await page.waitForFunction(() => document.querySelector('button[aria-label^="自动更新间隔"]')?.textContent === "15min");
        await page.mouse.move(0,0);
        await page.getByTestId("daily-chart").waitFor();
        await page.getByTestId("daily-chart").locator("text").first().waitFor();
        const gb = page.getByTestId("daily-chart").locator("text").filter({hasText:"GB"});
        assert.equal(await gb.locator("tspan").count(),1,"GB 与数值不得分行");
        const label = await gb.boundingBox();
        const chart = await page.getByTestId("daily-chart").boundingBox();
        console.log("GB bounds",name,width,JSON.stringify({label,chart}));
        assert.ok(label.x >= chart.x - 1 && label.x + label.width <= chart.x + chart.width + 1,"GB 刻度完整位于图表内");
        await page.screenshot({path:join(output,`${name}-${width}-${theme}.png`),fullPage:true,animations:"disabled"});
        await page.getByRole("switch", {name:"托管",exact:true}).click();
        const dialog = page.getByRole("dialog");
        await dialog.waitFor();
        if (width === 1280 && theme === "light") await page.screenshot({path:join(output,`${name}-hosting-dialog.png`),animations:"disabled"});
        await dialog.getByRole("radio", {name:/自建后台/}).check();
        await dialog.getByRole("textbox", {name:"后台地址"}).fill("https://self.example");
        assert.equal(await dialog.getByRole("button", {name:"连接",exact:true}).isDisabled(), true);
        await page.keyboard.press("Escape");
        await page.getByRole("switch", {name:"通知",exact:true}).click();
        assert.equal(await dialog.getByRole("radio", {name:/官方机器人/}).isDisabled(),true);
        await dialog.getByLabel("机器人 token").waitFor();
        if (width === 1280 && theme === "light") await page.screenshot({path:join(output,`${name}-notification-dialog.png`),animations:"disabled"});
        await dialog.getByLabel("机器人 token").fill("123456:sample-token-only");
        await page.keyboard.press("Escape");
        await page.getByRole("switch", {name:"通知",exact:true}).click();
        assert.equal(await dialog.getByLabel("机器人 token").inputValue(), "");
        await page.keyboard.press("Escape");
        assert.deepEqual(errors,[]);
        await page.close();
        console.log(`${name} ${width}px ${theme}: 导航、真实间隔、后台选择、通知、密钥清除通过`);
      }
      const popup = await browser.newPage();
      await popup.addInitScript(({state}) => { globalThis.browser = { runtime: { id:"approved-ui-test", sendMessage: async () => ({status:200,data:state}) }, tabs:{query:async()=>[]} };globalThis.chrome=globalThis.browser; }, {state});
      await popup.goto(`${origin}/popup.html`);
      await popup.locator(".brand-icon").waitFor();
      const size = await popup.locator(".brand-icon").evaluate((el) => ({width:getComputedStyle(el).width,height:getComputedStyle(el).height}));
      assert.deepEqual(size, {width:"32px",height:"32px"});
      console.log(`${name} popup brand: ${JSON.stringify(size)}`);
      await popup.close();
    } finally { await browser.close(); }
  }
} finally { server.close(); }
