import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { request as httpsRequest } from "node:https";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createDemoServer, DEMO_PASSWORD } from "./demo-server.mjs";
import { CYCLE_START } from "../server/test/helpers.ts";

test("the native preview uses real auth and persists card settings without external actions", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: (CYCLE_START + 86400) * 1000 });
  const socket = createServer(); socket.listen(0, "127.0.0.1");
  await new Promise((done) => socket.once("listening", done));
  const port = socket.address().port;
  await new Promise((done) => socket.close(done));
  const dataDir = await mkdtemp(join(tmpdir(), "fi-mobile-test-"));
  const origin = `http://localhost:${port}`;
  let demo = await createDemoServer({ dataDir, staticRoot: "../web/out", port });
  let cookie = "";
  const request = (path, method = "GET", body) => fetch(`${origin}${path}`, { method, headers: { origin, cookie, "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const login = async () => {
    const response = await request("/auth/login", "POST", { password: DEMO_PASSWORD });
    assert.equal(response.status, 200);
    cookie = response.headers.getSetCookie().map((value) => value.split(";")[0]).join("; ");
  };
  try {
    assert.equal((await request("/api/state")).status, 401);
    await login();
    let state = await (await request("/api/state")).json();
    assert.equal(state.accounts.length, 2); assert.equal(state.cards.length, 8);
    const response = await request("/api/cards/data_a/settings", "PUT", { baseVersion: state.configVersion, settings: { limitGb: 20, monthlyFeeCents: 3050 } });
    assert.equal(response.status, 200);
    state = await (await request("/api/state")).json();
    const payment = state.cards.find((value) => value.id === "data_a").nextCyclePayment;
    assert.equal((await request("/api/cards/data_a/payment", "PUT", { baseVersion: state.configVersion, cycleStart: payment.cycleStart, received: true })).status, 200);
    const contactKey = state.contacts[0].key;
    assert.equal((await request(`/api/contacts/${contactKey}`, "PUT", { name: "Demo contact", telegramUsername: "demo_contact" })).status, 200);
    // The native card editor saves the whole business configuration.
    const exported = await (await request("/api/config/export")).json();
    exported.config.cards.find((value) => value.id === "data_b").limitGb = 15;
    assert.equal((await request("/api/config", "PUT", { baseVersion: exported.version, config: exported.config })).status, 200);
    for (const path of ["/api/telegram/token", "/api/config", "/api/login/start", "/api/cards/data_a/disconnect", "/api/contacts/c1/invite"]) assert.equal((await request(path, "POST", {})).status, 409, path);
    await demo.stop();
    demo = await createDemoServer({ dataDir, staticRoot: "../web/out", port });
    await login(); state = await (await request("/api/state")).json();
    const card = state.cards.find((value) => value.id === "data_a");
    assert.equal(card.limitGb, 20); assert.equal(card.monthlyFeeCents, 3050);
    assert.equal(state.cards.find((value) => value.id === "data_b").limitGb, 15);
    assert.equal(card.nextCyclePayment.received, true);
    assert.equal(state.contacts.find((value) => value.key === contactKey).name, "Demo contact");
    assert.equal(state.contacts.find((value) => value.key === contactKey).telegramUsername, "demo_contact");
    assert.equal(state.cards.find((value) => value.id === "data_a_second").monthlyFeeCents, 3000);
  } finally { await demo.stop(); await rm(dataDir, { recursive: true, force: true }); }
});


test("the review demo supports an HTTPS proxy origin without exposing provider actions", async () => {
  const socket = createServer(); socket.listen(0, "127.0.0.1");
  await new Promise((done) => socket.once("listening", done));
  const port = socket.address().port;
  await new Promise((done) => socket.close(done));
  const dataDir = await mkdtemp(join(tmpdir(), "fi-review-test-"));
  const publicUrl = "https://demo.example.test";
  const demo = await createDemoServer({ dataDir, staticRoot: "../web/out", port, hostname: "0.0.0.0", publicUrl });
  try {
    const response = await fetch(`http://localhost:${port}/auth/login`, { method: "POST", headers: { origin: publicUrl, host: "demo.example.test", "content-type": "application/json" }, body: JSON.stringify({ password: DEMO_PASSWORD }) });
    assert.equal(response.status, 200);
    const cookies = response.headers.getSetCookie();
    assert.ok(cookies.some((cookie) => /; Secure/i.test(cookie)));
    const cookie = cookies.map((value) => value.split(";")[0]).join("; ");
    const headers = { origin: publicUrl, host: "demo.example.test", cookie, "content-type": "application/json" };
    const state = await (await fetch(`http://localhost:${port}/api/state`, { headers })).json();
    assert.equal(state.accounts.length, 2);
    assert.equal(state.cards.length, 8);
    for (const path of ["/api/login/start", "/api/telegram/token", "/api/cards/data_a/disconnect", "/api/contacts/c1/invite"]) {
      assert.equal((await fetch(`http://localhost:${port}${path}`, { method: "POST", headers, body: "{}" })).status, 409, path);
    }
  } finally { await demo.stop(); await rm(dataDir, { recursive: true, force: true }); }
});

test("serves https when tls is given", async () => {
  const socket = createServer(); socket.listen(0, "127.0.0.1");
  await new Promise((done) => socket.once("listening", done));
  const port = socket.address().port;
  await new Promise((done) => socket.close(done));
  const dataDir = await mkdtemp(join(tmpdir(), "fi-tls-test-"));
  execFileSync("openssl", ["req", "-x509", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:prime256v1", "-nodes", "-days", "1", "-subj", "/CN=localhost", "-addext", "subjectAltName=DNS:localhost", "-keyout", join(dataDir, "key.pem"), "-out", join(dataDir, "cert.pem")], { stdio: "ignore" });
  const tls = { key: await readFile(join(dataDir, "key.pem")), cert: await readFile(join(dataDir, "cert.pem")) };
  const demo = await createDemoServer({ dataDir: join(dataDir, "data"), staticRoot: "../web/out", port, tls });
  try {
    const body = JSON.stringify({ password: DEMO_PASSWORD });
    const response = await new Promise((done, fail) => {
      const req = httpsRequest({ hostname: "localhost", port, path: "/auth/login", method: "POST", ca: tls.cert, headers: { origin: `https://localhost:${port}`, "content-type": "application/json", "content-length": Buffer.byteLength(body) } }, done);
      req.on("error", fail);
      req.end(body);
    });
    response.resume();
    assert.equal(response.statusCode, 200);
    assert.ok(response.headers["set-cookie"].some((cookie) => /; Secure/i.test(cookie)));
  } finally { await demo.stop(); await rm(dataDir, { recursive: true, force: true }); }
});
