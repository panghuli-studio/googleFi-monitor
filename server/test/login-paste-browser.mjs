/* global console, Buffer, navigator, process */
// Pasting into the remote login screen, against a minimal VNC server played by Playwright.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { serve } from "@hono/node-server";
import { chromium } from "playwright";
import { createApp } from "../src/api.ts";
import { createMetrics } from "../src/metrics.ts";
import { Service } from "../src/service.ts";
import { ACCOUNT, configuredDb, fakeFetcher, FIXTURE } from "./helpers.ts";

const db = configuredDb();
const svc = new Service({ db, dataDir: mkdtempSync(join(tmpdir(), "fi-paste-")), fetcher: fakeFetcher([FIXTURE]), sender: { async send() {} }, telegram: false });
const server = serve({ fetch: createApp(svc, svc.login, createMetrics(db), resolve("web/out")).fetch, hostname: "127.0.0.1", port: 0 });
await new Promise((r) => server.once("listening", r));
const origin = `http://127.0.0.1:${server.address().port}`;

// A real socket, because noVNC rejects Playwright's WebSocket mock. Only small binary frames occur here.
const keys = [];
server.on("upgrade", (request, tcp) => {
  const accept = createHash("sha1").update(`${request.headers["sec-websocket-key"]}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest("base64");
  tcp.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
  let pending = Buffer.alloc(0);
  let receive = () => {};
  vnc({ send: (data) => tcp.write(Buffer.concat([Buffer.from([0x82, data.length]), data])), on: (_, handler) => { receive = handler; } }, keys);
  tcp.on("data", (chunk) => {
    pending = Buffer.concat([pending, chunk]);
    while (pending.length >= 6) {
      const short = pending[1] & 0x7f;
      const header = short === 126 ? 4 : 2;
      const length = short === 126 ? pending.readUInt16BE(2) : short;
      if (pending.length < header + 4 + length) return;
      const mask = pending.subarray(header, header + 4);
      const payload = Buffer.from(pending.subarray(header + 4, header + 4 + length), 0).map((byte, i) => byte ^ mask[i % 4]);
      if ((pending[0] & 0x0f) === 2) receive(payload);
      pending = pending.subarray(header + 4 + length);
    }
  });
  tcp.on("error", () => {});
});

/** RFB 3.8 without authentication; records every KeyEvent as [down, keysym]. */
function vnc(socket, keys) {
  let step = 0;
  let buffer = Buffer.alloc(0);
  socket.send(Buffer.from("RFB 003.008\n"));
  socket.on("message", (message) => {
    buffer = Buffer.concat([buffer, Buffer.from(message)]);
    for (;;) {
      if (step === 0 && buffer.length >= 12) { buffer = buffer.subarray(12); socket.send(Buffer.from([1, 1])); step = 1; }
      else if (step === 1 && buffer.length >= 1) { buffer = buffer.subarray(1); socket.send(Buffer.alloc(4)); step = 2; }
      else if (step === 2 && buffer.length >= 1) {
        buffer = buffer.subarray(1);
        const init = Buffer.alloc(24);
        init.writeUInt16BE(640, 0); init.writeUInt16BE(400, 2);
        Buffer.from([32, 24, 0, 1, 0, 255, 0, 255, 0, 255, 16, 8, 0]).copy(init, 4);
        socket.send(init); step = 3;
      } else if (step === 3 && buffer.length >= 8) {
        const type = buffer[0];
        const length = type === 0 ? 20 : type === 2 ? 4 + 4 * buffer.readUInt16BE(2) : type === 3 ? 10 : type === 4 ? 8 : type === 5 ? 6 : type === 6 ? 8 + Math.abs(buffer.readInt32BE(4)) : buffer.length;
        if (buffer.length < length) return;
        if (type === 4) keys.push([buffer[1], buffer.readUInt32BE(4)]);
        buffer = buffer.subarray(length);
      } else return;
    }
  });
}

const browser = await chromium.launch({ headless: true });
try {
  const context = await browser.newContext({ locale: "zh-CN", permissions: ["clipboard-read", "clipboard-write"] });
  const page = await context.newPage();
  const loginTargets = [];
  page.setDefaultTimeout(8000);
  await page.route("**/auth/status", (route) => route.fulfill({ json: { authenticated: true } }));
  await page.route("**/api/login/start", (route) => {
    loginTargets.push(route.request().postDataJSON());
    return route.fulfill({ json: { id: "paste", wsPath: "/api/login/vnc" } });
  });
  await page.route("**/api/login/status", (route) => route.fulfill({ json: { signedIn: false } }));
  await page.route("**/api/state", async (route) => {
    const state = await (await route.fetch()).json();
    await route.fulfill({ json: { ...state, accounts: [], cards: [] } });
  });
  await page.goto(origin);
  const canvas = page.getByRole("dialog").locator("canvas");
  await canvas.waitFor();
  assert.deepEqual(loginTargets.at(-1), {}, "a first sign-in may add a new account");
  await page.waitForTimeout(800);
  assert.equal(await page.getByRole("dialog").getByRole("textbox").count(), 0, "no separate text input");
  await page.evaluate(() => navigator.clipboard.writeText("a@b.cn\n"));
  await canvas.click();
  await page.keyboard.press("ControlOrMeta+KeyV");
  await page.waitForTimeout(500);
  const typed = keys.filter(([down, keysym]) => down && keysym < 0xff00).map(([, keysym]) => String.fromCodePoint(keysym)).join("");
  assert.equal(typed, "a@b.cn", "clipboard text is typed into the remote browser verbatim");
  assert.equal(keys.some(([down, keysym]) => down && keysym === 0xff0d), false, "a trailing newline from the copy does not submit the form");
  const first = keys.findIndex(([down, keysym]) => down && keysym === "a".codePointAt(0));
  const held = new Set();
  for (const [down, keysym] of keys.slice(0, first)) if (keysym >= 0xffe3) { if (down) held.add(keysym); else held.delete(keysym); }
  assert.deepEqual([...held], [], "modifier keys are released before typing");
  const before = keys.length;
  await page.keyboard.press("KeyZ");
  await page.waitForTimeout(300);
  assert.ok(keys.slice(before).some(([down, keysym]) => down && keysym === "z".codePointAt(0)), "regular keys are still forwarded");
  await page.getByRole("dialog").getByRole("button", { name: "取消", exact: true }).click();
  await page.unroute("**/api/state");
  await page.reload();
  await page.getByRole("button", { name: "添加 Fi 账号", exact: true }).waitFor();
  await page.getByRole("button", { name: "已登录", exact: true }).click();
  await page.getByRole("menuitem", { name: "重新登录", exact: true }).click();
  await canvas.waitFor();
  assert.deepEqual(loginTargets.at(-1), { accountId: ACCOUNT }, "renewal is bound to the selected account");
  await page.getByRole("dialog").getByRole("button", { name: "取消", exact: true }).click();
  await page.getByRole("button", { name: "添加 Fi 账号", exact: true }).click();
  await canvas.waitFor();
  assert.deepEqual(loginTargets.at(-1), {}, "adding an account must not inherit the prior renewal target");
  console.log("Remote login screen paste passed");
} finally {
  await browser.close();
  server.closeAllConnections();
  server.close();
  svc.stop();
  db.close();
}
process.exit(0);
