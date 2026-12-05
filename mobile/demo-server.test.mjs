import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createDemoServer, DEMO_PASSWORD } from "./demo-server.mjs";

test("the native preview uses real auth and persists card settings without external actions", async () => {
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
    for (const path of ["/api/telegram/token", "/api/config", "/api/login/start", "/api/cards/data_a/disconnect", "/api/contacts/c1/invite"]) assert.equal((await request(path, "POST", {})).status, 409, path);
    await demo.stop();
    demo = await createDemoServer({ dataDir, staticRoot: "../web/out", port });
    await login(); state = await (await request("/api/state")).json();
    const card = state.cards.find((value) => value.id === "data_a");
    assert.equal(card.limitGb, 20); assert.equal(card.monthlyFeeCents, 3050);
    assert.equal(card.nextCyclePayment.received, true);
    assert.equal(state.contacts.find((value) => value.key === contactKey).name, "Demo contact");
    assert.equal(state.contacts.find((value) => value.key === contactKey).telegramUsername, "demo_contact");
    assert.equal(state.cards.find((value) => value.id === "data_a_second").monthlyFeeCents, 3000);
  } finally { await demo.stop(); await rm(dataDir, { recursive: true, force: true }); }
});
