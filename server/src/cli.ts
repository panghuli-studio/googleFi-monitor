import { createAdaptorServer } from "@hono/node-server";
import { createProxyServer } from "http-proxy-3";
import { accessSync, constants, readFileSync } from "node:fs";
import { delimiter, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { Duplex } from "node:stream";
import { createApp } from "./api.ts";
import { createAuth } from "./auth.ts";
import { createOpsApp } from "./api-core.ts";
import { storageStateFromFirefoxCookies } from "./cookies.ts";
import { saveStorageState } from "./collector.ts";
import { openDataDb } from "./db.ts";
import { parseStorageState } from "./fetcher.ts";
import { createMetrics } from "./metrics.ts";
import { Service } from "./service.ts";
import { boundAccountId, configReadiness, getSetting, primaryAccount, takeTelegramToken } from "./store.ts";

const DATA_DIR = process.env.DATA_DIR || "/data";
const LISTEN_ADDR = process.env.LISTEN_ADDR || "127.0.0.1:8080";
// Set to serve /healthz and /metrics on a separate in-cluster-only port; unset keeps them on LISTEN_ADDR.
const METRICS_ADDR = process.env.METRICS_ADDR;
const STATIC_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../web/out");

function onPath(bin: string): boolean {
  return (process.env.PATH ?? "").split(delimiter).some((dir) => {
    try {
      accessSync(join(dir, bin), constants.X_OK);
      return true;
    } catch {
      return false;
    }
  });
}

function parseListen(addr: string): { host: string; port: number } {
  const i = addr.lastIndexOf(":");
  const host = addr.slice(0, i).replace(/^\[|\]$/g, "");
  const port = Number(addr.slice(i + 1));
  if (i < 0 || !Number.isInteger(port)) throw new Error(`LISTEN_ADDR must be host:port, got ${addr}`);
  return { host, port };
}

function serverAuth(port: number) {
  const env = process.env;
  return createAuth({
    dataDir: DATA_DIR,
    publicUrl: env.PUBLIC_URL || `http://localhost:${port}`,
    secret: env.AUTH_SECRET || undefined,
    password: env.ADMIN_PASSWORD || undefined,
  });
}

async function serve() {
  const db = openDataDb(DATA_DIR);
  const svc = new Service({ db, dataDir: DATA_DIR });
  svc.firefoxBin = onPath("firefox-esr") ? "firefox-esr" : "firefox";
  const metrics = createMetrics(db);
  const { host, port } = parseListen(LISTEN_ADDR);
  const auth = serverAuth(port);
  const app = createApp(svc, svc.login, metrics, STATIC_ROOT, { ops: !METRICS_ADDR, auth });
  const server = createAdaptorServer({ fetch: app.fetch });
  const opsServer = METRICS_ADDR ? createAdaptorServer({ fetch: createOpsApp(metrics).fetch }) : null;

  const proxy = createProxyServer({ ws: true });
  proxy.on("error", (err) => console.error("VNC proxy error", err.message));
  // A signed-out or expired session must lose an already open remote browser, not only new requests.
  const viewers = new Map<Duplex, Headers>();
  const recheck = setInterval(() => {
    for (const [socket, headers] of viewers) void auth.session(headers).then((found) => { if (!found) socket.destroy(); }, () => socket.destroy());
  }, 5_000);
  server.on("upgrade", (req, socket: Duplex, head) => {
    const headers = new Headers(req.headers.cookie ? { cookie: req.headers.cookie } : {});
    void auth.session(headers).then((found) => {
      const session = svc.loginSession;
      if (!found || req.url !== "/api/login/vnc" || !session || req.headers.origin !== auth.origin) {
        socket.destroy();
        return;
      }
      viewers.set(socket, headers);
      socket.once("close", () => viewers.delete(socket));
      socket.on("data", () => session.touch());
      proxy.ws(req, socket, head, { target: `ws://127.0.0.1:${session.websockifyPort}` });
    }, () => socket.destroy());
  });

  server.listen(port, host, () => console.log(`googlefi-monitor listening on ${LISTEN_ADDR}, data directory ${DATA_DIR}`));
  if (opsServer && METRICS_ADDR) {
    const ops = parseListen(METRICS_ADDR);
    opsServer.listen(ops.port, ops.host, () => console.log(`/healthz and /metrics listening on ${METRICS_ADDR}`));
  }
  svc.start();

  const shutdown = () => {
    svc.stop();
    clearInterval(recheck);
    server.close();
    opsServer?.close();
    auth.close();
    db.close();
    process.exit(0);
  };
  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);
}

async function collect() {
  const db = openDataDb(DATA_DIR);
  const svc = new Service({ db, dataDir: DATA_DIR });
  const r = await svc.collectNow();
  await svc.flush();
  console.log(r.ok ? `Collection succeeded: ${r.cards} cards` : `Collection failed: ${r.error}`);
  db.close();
  process.exitCode = r.ok ? 0 : 1;
}

function status() {
  const db = openDataDb(DATA_DIR);
  const r = configReadiness(db);
  const last = db.prepare("SELECT started_at, ok, error FROM rounds ORDER BY id DESC LIMIT 1").get() as
    | { started_at: number; ok: number; error: string | null }
    | undefined;
  console.log(
    JSON.stringify(
      {
        ready: r.ready,
        missing: r.missing,
        accountBound: Boolean(boundAccountId(db)),
        loginStored: Boolean(getSetting(db, "storage_state")),
        loginOk: primaryAccount(db)?.loginOk ?? null,
        lastRound: last ? { at: new Date(last.started_at * 1000).toISOString(), ok: last.ok === 1, error: last.error } : null,
      },
      null,
      2,
    ),
  );
  db.close();
}

/** Seeds the Google login from a Playwright storageState JSON or a Firefox cookies.sqlite, after one read-only check. */
async function importStorageState(file: string | undefined, verify: boolean) {
  if (!file) throw new Error("Usage: import-storage-state <storage-state.json | cookies.sqlite> [--no-verify]");
  const state = file.endsWith(".sqlite") ? storageStateFromFirefoxCookies(file) : parseStorageState(readFileSync(file, "utf8"));
  const db = openDataDb(DATA_DIR);
  const svc = new Service({ db, dataDir: DATA_DIR });
  if (verify) {
    const r = await svc.acceptStorageState(state);
    console.log(`Login state is valid and saved: account ${r.accountId.slice(0, 3)}…, ${r.cards} cards`);
  } else {
    saveStorageState(db, state);
    const account = primaryAccount(db);
    if (account) saveStorageState(db, state, account.id);
    console.log(`Saved ${state.cookies.length} cookies (not verified)`);
  }
  db.close();
}

/** Online, consistent copy of the database (includes config, login and Telegram token). */
async function backup(dest: string | undefined) {
  if (!dest) throw new Error("Usage: backup <destination file>");
  const db = openDataDb(DATA_DIR);
  await db.backup(dest);
  db.close();
  console.log(`Backed up to ${dest}`);
}

/** Prints the bot token on stdout and removes it from this server; restart the server afterwards so it stops polling. */
function exportTelegramToken() {
  const db = openDataDb(DATA_DIR);
  const token = takeTelegramToken(db);
  db.close();
  if (!token) throw new Error("No Telegram bot token is stored on this server");
  console.log(token);
  console.error("Removed this token from the server. Restart the service so it stops using this bot, then paste the token above into the extension.");
}

const [cmd, ...args] = process.argv.slice(2);
const commands: Record<string, () => Promise<void> | void> = {
  serve,
  collect,
  status,
  backup: () => backup(args[0]),
  "export-telegram-token": exportTelegramToken,
  "import-storage-state": () => importStorageState(args.find((a) => !a.startsWith("--")), !args.includes("--no-verify")),
};
const run = commands[cmd ?? ""];
if (!run) {
  console.error("Usage: cli.ts serve | collect | status | backup <file> | export-telegram-token | import-storage-state <file> [--no-verify]");
  process.exit(2);
}
Promise.resolve(run()).catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
