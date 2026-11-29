import assert from "node:assert/strict";
import Database from "better-sqlite3";
import type { ChildProcess } from "node:child_process";
import { PassThrough } from "node:stream";
import { EventEmitter } from "node:events";
import { existsSync } from "node:fs";
import { createServer, type Server } from "node:net";
import { join } from "node:path";
import { test } from "node:test";
import { LOGIN_URL, LoginSession } from "../src/login.ts";

/** Stands in for Xvfb/Firefox/x11vnc/websockify: listens where the real tool would and records argv. */
function fakeSpawner(onFirefoxExit: (profile: string) => void) {
  const calls: { cmd: string; args: string[]; env: NodeJS.ProcessEnv }[] = [];
  const servers: Server[] = [];
  let nextDisplay = 100;
  return {
    calls,
    servers,
    spawn(cmd: string, args: string[], env: NodeJS.ProcessEnv) {
      calls.push({ cmd, args, env });
      const p = new EventEmitter() as ChildProcess & EventEmitter;
      Object.assign(p, { exitCode: null, signalCode: null, stdout: new PassThrough() });
      if (cmd === "Xvfb") setImmediate(() => p.stdout!.emit("data", `${nextDisplay++}\n`));
      const listen = (port: number) => {
        const s = createServer((c) => c.destroy()).listen(port, "127.0.0.1");
        servers.push(s);
      };
      if (cmd === "x11vnc") listen(Number(args[args.indexOf("-rfbport") + 1]));
      if (cmd === "websockify") listen(Number(args[0].split(":")[1]));
      p.kill = () => {
        if (p.exitCode !== null) return true;
        if (cmd === "firefox-esr") onFirefoxExit(args[args.indexOf("--profile") + 1]);
        Object.assign(p, { exitCode: 0 });
        setImmediate(() => p.emit("exit", 0));
        return true;
      };
      return p;
    },
  };
}

function writeCookies(profile: string, withSid: boolean) {
  const db = new Database(join(profile, "cookies.sqlite"));
  db.exec("CREATE TABLE moz_cookies (name TEXT, value TEXT, host TEXT, path TEXT, expiry INTEGER, isSecure INTEGER, isHttpOnly INTEGER, sameSite INTEGER)");
  if (withSid) db.prepare("INSERT INTO moz_cookies VALUES ('SID', 'v', '.google.com', '/', 1829756911340, 1, 1, 256)").run();
  db.close();
}

test("starts a non-automated Firefox on a virtual display and returns its Google cookies", async () => {
  let profile = "";
  const sp = fakeSpawner((p) => {
    profile = p;
    writeCookies(p, true);
  });
  const s = new LoginSession({ onIdle: () => {}, spawner: sp });
  await s.start();
  assert.deepEqual(sp.calls.map((c) => c.cmd), ["Xvfb", "firefox-esr", "x11vnc", "websockify"]);
  const ff = sp.calls[1];
  assert.ok(ff.args.includes("--no-remote") && ff.args.includes(LOGIN_URL));
  assert.ok(!ff.args.some((a) => a.includes("marionette") || a.includes("remote-debugging")));
  assert.deepEqual(sp.calls[0].args.slice(0, 2), ["-displayfd", "1"]);
  assert.equal(ff.env.DISPLAY, ":100");
  const state = await s.finish();
  assert.deepEqual(state.cookies.map((c) => c.name), ["SID"]);
  await s.close();
  assert.equal(existsSync(profile), false, "temporary profile is deleted");
  for (const srv of sp.servers) srv.close();
});

test("finishing before signing in is an error", async () => {
  const sp = fakeSpawner((p) => writeCookies(p, false));
  const s = new LoginSession({ onIdle: () => {}, spawner: sp });
  await s.start();
  await assert.rejects(() => s.finish(), /没有完成 Google 登录/);
  await s.close();
  for (const srv of sp.servers) srv.close();
});


test("parallel login windows use the displays allocated by their own X servers", async () => {
  const sp = fakeSpawner(() => {});
  const a = new LoginSession({ onIdle() {}, spawner: sp });
  const b = new LoginSession({ onIdle() {}, spawner: sp });
  try {
    await Promise.all([a.start(), b.start()]);
    const displays = sp.calls.filter((call) => call.cmd === "firefox-esr").map((call) => call.env.DISPLAY);
    assert.deepEqual(displays.sort(), [":100", ":101"]);
    assert.equal(new Set(sp.calls.filter((call) => call.cmd === "x11vnc").map((call) => call.args[1])).size, 2);
  } finally { await a.close(); await b.close(); for (const server of sp.servers) server.close(); }
});

test("an X server that exits before allocating a display cannot launch Firefox or VNC", async () => {
  const sp = fakeSpawner(() => {});
  const spawn = sp.spawn.bind(sp);
  sp.spawn = (cmd, args, env) => {
    const proc = spawn(cmd, args, env);
    if (cmd === "Xvfb") {
      proc.stdout!.removeAllListeners();
      queueMicrotask(() => { Object.assign(proc, { exitCode: 1 }); proc.emit("exit", 1); });
    }
    return proc;
  };
  const login = new LoginSession({ onIdle() {}, spawner: sp });
  await assert.rejects(login.start(), /尚未就绪/);
  assert.deepEqual(sp.calls.map((call) => call.cmd), ["Xvfb"]);
});

test("detects the login cookie while the running browser keeps its cookie database locked", { timeout: 20_000 }, async (t) => {
  let profile = "";
  const sp = fakeSpawner(() => {});
  const spawn = sp.spawn.bind(sp);
  sp.spawn = (cmd, args, env) => {
    if (cmd === "firefox-esr") profile = args[args.indexOf("--profile") + 1];
    return spawn(cmd, args, env);
  };
  const s = new LoginSession({ onIdle: () => {}, spawner: sp });
  t.after(async () => { await s.close(); for (const srv of sp.servers) srv.close(); });
  await s.start();
  assert.equal(await s.signedIn(), false, "no cookie database yet");
  const browser = new Database(join(profile, "cookies.sqlite"));
  browser.pragma("locking_mode = EXCLUSIVE");
  browser.pragma("journal_mode = WAL");
  browser.exec("CREATE TABLE moz_cookies (name TEXT, value TEXT, host TEXT, path TEXT, expiry INTEGER, isSecure INTEGER, isHttpOnly INTEGER, sameSite INTEGER)");
  assert.equal(await s.signedIn(), false);
  browser.prepare("INSERT INTO moz_cookies VALUES ('SID', 'v', '.google.com', '/', 1829756911340, 1, 1, 256)").run();
  assert.throws(() => new Database(join(profile, "cookies.sqlite"), { readonly: true, timeout: 50 }).prepare("SELECT 1 FROM moz_cookies").get(), /lock|busy/i);
  assert.equal(await s.signedIn(), true);
  browser.close();
});
