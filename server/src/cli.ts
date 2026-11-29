import { createAdaptorServer } from "@hono/node-server";
import { createProxyServer } from "http-proxy-3";
import { accessSync, constants, readFileSync } from "node:fs";
import { delimiter, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { Duplex } from "node:stream";
import { HostingPlatform, platformDataDirectory } from "./platform.ts";
import { purgeTenant } from "./purge-tenant.ts";
import { createPlatformAuth } from "./platform-auth.ts";
import type { PlatformProfile } from "./platform-contract.ts";
import { createApp } from "./api.ts";
import { createAuth } from "./auth.ts";
import { createOpsApp } from "./api-core.ts";
import { storageStateFromFirefoxCookies } from "./cookies.ts";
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
  if (i < 0 || !Number.isInteger(port)) throw new Error(`LISTEN_ADDR 格式应为 host:port，收到 ${addr}`);
  return { host, port };
}

function serverAuth(port: number) {
  const env = process.env;
  return createAuth({
    dataDir: DATA_DIR,
    publicUrl: env.PUBLIC_URL || `http://localhost:${port}`,
    secret: env.AUTH_SECRET || undefined,
  });
}

function resetPassword() {
  const auth = serverAuth(parseListen(LISTEN_ADDR).port);
  auth.resetPassword();
  auth.close();
  console.log("管理员密码已清除，密码会话已失效；重启服务后在日志里查看新的设置码。");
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
  proxy.on("error", (err) => console.error("VNC 代理错误", err.message));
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

  server.listen(port, host, () => console.log(`googlefi-monitor 监听 ${LISTEN_ADDR}，数据目录 ${DATA_DIR}`));
  if (opsServer && METRICS_ADDR) {
    const ops = parseListen(METRICS_ADDR);
    opsServer.listen(ops.port, ops.host, () => console.log(`/healthz 与 /metrics 监听 ${METRICS_ADDR}`));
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

async function servePlatform() {
  const profiles = JSON.parse(readFileSync(new URL("../../config/hosting-environments.json", import.meta.url), "utf8")) as Record<string, PlatformProfile>;
  const environment = process.env.HOSTING_ENVIRONMENT;
  if (environment !== "test" && environment !== "production") throw new Error("HOSTING_ENVIRONMENT 必须显式设为 test 或 production");
  const profile = profiles[environment];
  const root = process.env.PLATFORM_DATA_ROOT;
  if (!root) throw new Error("请配置 PLATFORM_DATA_ROOT，平台不会复用旧单用户 DATA_DIR");
  const dataDir = platformDataDirectory(root, profile);
  const encryptionKey = Buffer.from(process.env.DATA_ENCRYPTION_KEY ?? "", "base64");
  if (encryptionKey.length !== 32) throw new Error("请配置 32 字节 Base64 DATA_ENCRYPTION_KEY");
  const auth = await createPlatformAuth({
    dataDir, environment, baseURL: profile.origin,
    adminEmails: process.env.ADMIN_EMAILS ?? "",
    secret: process.env.SESSION_SECRET,
    googleClientId: process.env.GOOGLE_CLIENT_ID,
    googleClientSecret: process.env.GOOGLE_CLIENT_SECRET,
    turnstileSiteKey: process.env.TURNSTILE_SITE_KEY,
    turnstileSecretKey: process.env.TURNSTILE_SECRET_KEY,
  });
  const platform = new HostingPlatform({ auth, profile, dataRoot: root, encryptionKey, staticRoot: STATIC_ROOT,
    officialBotToken: process.env.OFFICIAL_BOT_TOKEN, officialBotUsername: process.env.OFFICIAL_BOT_USERNAME,
    firefoxBin: onPath("firefox-esr") ? "firefox-esr" : "firefox",
  });
  const server = createAdaptorServer({ fetch: platform.app.fetch });
  const proxy = createProxyServer({ ws: true });
  proxy.on("error", () => console.error("托管登录窗口代理失败"));
  server.on("upgrade", (req, socket: Duplex, head) => {
    void (async () => {
      const headers = new Headers();
      for (const [name, values] of Object.entries(req.headers)) for (const value of Array.isArray(values) ? values : values ? [values] : []) headers.append(name, value);
      const port = await platform.attachVnc(new Request(profile.origin + req.url, { headers }), socket);
      if (!port || socket.destroyed) { socket.destroy(); return; }
      proxy.ws(req, socket, head, { target: `ws://127.0.0.1:${port}` });
    })().catch(() => socket.destroy());
  });
  const listen = parseListen(LISTEN_ADDR);
  server.listen(listen.port, listen.host, () => console.log(`托管平台 ${environment} 监听 ${LISTEN_ADDR}`));
  const opsServer = METRICS_ADDR ? createAdaptorServer({ fetch: platform.opsApp.fetch }) : null;
  if (opsServer && METRICS_ADDR) { const address = parseListen(METRICS_ADDR); opsServer.listen(address.port, address.host); }
  await platform.start();
  const shutdown = () => { void platform.close().finally(() => { server.close(); opsServer?.close(); process.exit(0); }); };
  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);
}

async function collect() {
  const db = openDataDb(DATA_DIR);
  const svc = new Service({ db, dataDir: DATA_DIR });
  const r = await svc.collectNow();
  await svc.flush();
  console.log(r.ok ? `采集成功：${r.cards} 张卡` : `采集失败：${r.error}`);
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
  if (!file) throw new Error("用法：import-storage-state <storage-state.json | cookies.sqlite> [--no-verify]");
  const state = file.endsWith(".sqlite") ? storageStateFromFirefoxCookies(file) : parseStorageState(readFileSync(file, "utf8"));
  const db = openDataDb(DATA_DIR);
  const svc = new Service({ db, dataDir: DATA_DIR });
  if (verify) {
    const r = await svc.acceptStorageState(state);
    console.log(`登录态有效，已保存：账号 ${r.accountId.slice(0, 3)}…，${r.cards} 张卡`);
  } else {
    db.prepare("INSERT INTO settings (key, value) VALUES ('storage_state', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(
      JSON.stringify(state),
    );
    console.log(`已保存 ${state.cookies.length} 个 Cookie（未校验）`);
  }
  db.close();
}

/** Online, consistent copy of the database (includes config, login and Telegram token). */
async function backup(dest: string | undefined) {
  if (!dest) throw new Error("用法：backup <目标文件>");
  const db = openDataDb(DATA_DIR);
  await db.backup(dest);
  db.close();
  console.log(`已备份到 ${dest}`);
}

/** Prints the bot token on stdout and removes it from this server; restart the server afterwards so it stops polling. */
function exportTelegramToken() {
  const db = openDataDb(DATA_DIR);
  const token = takeTelegramToken(db);
  db.close();
  if (!token) throw new Error("服务器上没有保存 Telegram bot token");
  console.log(token);
  console.error("已从服务器移除这个 token。请重启服务，让它不再使用这个机器人，再把上面的 token 粘贴到扩展里。");
}

/** Prints what would be deleted for one platform user; deletes only with --confirm. Stop the platform and back up first. */
function purgeTenantCommand(email: string | undefined, confirm: boolean) {
  const profiles = JSON.parse(readFileSync(new URL("../../config/hosting-environments.json", import.meta.url), "utf8")) as Record<string, PlatformProfile>;
  const environment = process.env.HOSTING_ENVIRONMENT;
  if (environment !== "test" && environment !== "production") throw new Error("HOSTING_ENVIRONMENT 必须显式设为 test 或 production");
  const root = process.env.PLATFORM_DATA_ROOT;
  if (!root) throw new Error("请配置 PLATFORM_DATA_ROOT");
  if (!email) throw new Error("用法：cli.ts purge-tenant <email> [--confirm]");
  const { plan, deleted } = purgeTenant({ dataDir: platformDataDirectory(root, profiles[environment]), email, adminEmails: process.env.ADMIN_EMAILS ?? "", confirm });
  console.log(`${deleted ? "已删除" : "将删除（dry-run，加 --confirm 才执行）"}：${plan.email}`);
  console.log(`租户目录：${plan.tenantDir ?? "无"}（${plan.tenantFiles} 个文件，含租户数据库与 Google 登录 profile）`);
  console.log(`白名单：${plan.allowlist ? "有" : "无"}；成员资料：${plan.profile ? "有" : "无"}；标签 ${plan.tags} 个`);
  console.log(`登录用户 ${plan.users} 个；会话 ${plan.sessions} 个；登录账号记录 ${plan.accounts} 个`);
}

const [cmd, ...args] = process.argv.slice(2);
const commands: Record<string, () => Promise<void> | void> = {
  serve,
  "serve-platform": servePlatform,
  collect,
  status,
  backup: () => backup(args[0]),
  "export-telegram-token": exportTelegramToken,
  "reset-password": resetPassword,
  "purge-tenant": () => purgeTenantCommand(args.find((a) => !a.startsWith("--")), args.includes("--confirm")),
  "import-storage-state": () => importStorageState(args.find((a) => !a.startsWith("--")), !args.includes("--no-verify")),
};
const run = commands[cmd ?? ""];
if (!run) {
  console.error("用法：cli.ts serve-platform | serve | collect | status | backup <file> | purge-tenant <email> [--confirm] | export-telegram-token | reset-password | import-storage-state <file> [--no-verify]");
  process.exit(2);
}
Promise.resolve(run()).catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
