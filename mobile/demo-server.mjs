import { serve } from "@hono/node-server";
import { Hono } from "hono";
import { existsSync, mkdirSync } from "node:fs";
import { createServer as createHttpsServer } from "node:https";
import { resolve, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createApp } from "../server/src/api.ts";
import { createAuth } from "../server/src/auth.ts";
import { UnavailableClient } from "../server/src/card-actions.ts";
import { saveStorageState } from "../server/src/collector.ts";
import { openDb } from "../server/src/db.ts";
import { createMetrics } from "../server/src/metrics.ts";
import { Service } from "../server/src/service.ts";
import { setAuthuser, setSetting } from "../server/src/store.ts";
import { writeLocale } from "../server/src/locale-store.ts";
import { ACCOUNT, configuredDb, currentCycle, FIXTURE, GiB, manualScan, variant, withUsage } from "../server/test/helpers.ts";

export const DEMO_PASSWORD = "fi-monitor-demo";
const SECOND = "200000000002";
const first = withUsage({ "device-1000000000000000001": GiB, "device-1000000000000000002": 3 * GiB, "device-1000000000000000003": 7 * GiB }, FIXTURE);
const second = variant((text) => text.replaceAll(ACCOUNT, SECOND).replaceAll("device-1000000000000000", "device-2000000000000000"), first);

/** `tls: {key, cert}` serves HTTPS, which the native app requires; the default is plain HTTP for a local browser. */
export async function createDemoServer({ dataDir, staticRoot, port = 8877, hostname = "127.0.0.1", tls, publicUrl = `${tls ? "https" : "http"}://localhost:${port}` }) {
  mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  const database = join(dataDir, "demo.db");
  if (!existsSync(database)) {
    const seed = configuredDb((config) => {
      config.cards.forEach((card, i) => { card.monthlyFeeCents = [2500, 1500, 0, 1200][i]; });
      config.cards.push(...config.cards.map((card, i) => ({ ...card, id: `${card.id}_second`, accountId: SECOND, fiDeviceId: card.fiDeviceId.replace("device-1000000000000000", "device-2000000000000000"), monthlyFeeCents: [2000, 3000, 700, 1000][i] })));
    });
    seed.prepare("UPDATE accounts SET name = ? WHERE id = ?").run("我的 Fi", ACCOUNT);
    seed.prepare("UPDATE accounts SET name = ? WHERE id = ?").run("家人 Fi", SECOND);
    setAuthuser(seed, 0, ACCOUNT); setAuthuser(seed, 1, SECOND); manualScan(seed);
    setSetting(seed, "notify_enabled", "0");
    writeLocale(seed, { preference: "zh", language: "zh" });
    await seed.backup(database); seed.close();
  }
  const db = openDb(database);
  // Collector validation requires a Google-shaped session even though this fetcher never opens a browser.
  const fixtureSession = { cookies: [{ name: "SID", value: "demo-only", domain: ".google.com", path: "/", expires: -1, httpOnly: true, secure: true, sameSite: "Lax" }], origins: [] };
  saveStorageState(db, fixtureSession);
  for (const { id } of db.prepare("SELECT id FROM accounts").all()) saveStorageState(db, fixtureSession, id);
  const svc = new Service({ db, dataDir, fetcher: async (_state, _timeout, authuser) => ({ html: currentCycle(authuser === 1 ? second : first), finalUrl: "https://fi.google.com/account", status: 200, storageState: fixtureSession }), sender: { async send() { throw new Error("External delivery is disabled in this local preview"); } }, cardActions: new UnavailableClient() });
  await svc.collectNow();
  const auth = createAuth({ dataDir, publicUrl, password: DEMO_PASSWORD, log: () => {} });
  const app = new Hono();
  // The preview must not open a real provider session or send data outside this machine. PUT /api/config is the native
  // card editor's save; it changes only limits, fees, contacts and intervals, like the routes listed here.
  app.use("*", async (c, next) => {
    if (!["GET", "HEAD"].includes(c.req.method) && !(c.req.method === "PUT" && c.req.path === "/api/config") && !/^\/(?:auth\/login|api\/(?:auth\/sign-out|locale|time-zone|collect|cards\/[^/]+\/(?:settings|payment)|accounts\/[^/]+(?:\/(?:collect|link-contacts))?|contacts(?:\/[^/]+)?))$/.test(c.req.path)) return c.json({ error: "本地演示不连接 Google 或 Telegram；可试用限额、月费、记账和联系人。" }, 409);
    await next();
  });
  app.route("/", createApp(svc, svc.login, createMetrics(db), staticRoot, { auth }));
  const server = serve({ fetch: app.fetch, hostname, port, ...(tls ? { createServer: createHttpsServer, serverOptions: tls } : {}) });
  await new Promise((done) => server.once("listening", done));
  return { server, db, async stop() { await svc.stop(); server.closeAllConnections(); await new Promise((done) => server.close(done)); auth.close(); db.close(); } };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const root = fileURLToPath(new URL("../", import.meta.url));
  const preview = await createDemoServer({ dataDir: process.env.DEMO_DATA_DIR ?? join(root, ".scratch/mobile-preview"), staticRoot: join(root, "web/out"), hostname: process.env.DEMO_LISTEN_ADDR ?? "127.0.0.1", publicUrl: process.env.DEMO_PUBLIC_URL });
  console.log(`Demo: ${process.env.DEMO_PUBLIC_URL ?? "http://localhost:8877"} (fictional accounts only)`);
  for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, async () => { await preview.stop(); process.exit(0); });
}
