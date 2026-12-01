import { spawn, type ChildProcess } from "node:child_process";
import { LocalizedError, msg } from "./i18n.ts";
import { copyFile, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { storageStateFromFirefoxCookies } from "./cookies.ts";
import type { StorageState } from "./fetcher.ts";

export const LOGIN_URL = "https://accounts.google.com/ServiceLogin?continue=" + encodeURIComponent("https://fi.google.com/account");
export const IDLE_TIMEOUT_MS = 15 * 60_000;

export interface Spawner {
  spawn(cmd: string, args: string[], env: NodeJS.ProcessEnv): ChildProcess;
}

const defaultSpawner: Spawner = {
  spawn: (cmd, args, env) => spawn(cmd, args, { env, stdio: ["ignore", cmd === "Xvfb" ? "pipe" : "ignore", "pipe"] }),
};

async function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = createServer();
    srv.once("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      srv.close(() => (typeof addr === "object" && addr ? resolve(addr.port) : reject(new LocalizedError("zh", msg("error.port")))));
    });
  });
}

async function waitForPort(port: number, timeoutMs: number) {
  const { connect } = await import("node:net");
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const ok = await new Promise<boolean>((resolve) => {
      const s = connect(port, "127.0.0.1");
      s.once("connect", () => (s.destroy(), resolve(true)));
      s.once("error", () => resolve(false));
    });
    if (ok) return;
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new LocalizedError("zh", msg("error.portNotReady", { port }));
}

function allocatedDisplay(proc: ChildProcess): Promise<string> {
  return new Promise((resolve, reject) => {
    const stdout = proc.stdout;
    if (!stdout) { reject(new LocalizedError("zh", msg("error.xvfbRead"))); return; }
    let text = "";
    const cleanup = () => { clearTimeout(timer); stdout.off("data", data); proc.off("exit", exited); proc.off("error", failed); };
    const failed = (error: Error) => { cleanup(); reject(error); };
    const exited = () => failed(new LocalizedError("zh", msg("error.xvfbExited")));
    const data = (chunk: Buffer | string) => {
      text += chunk.toString();
      if (text.length > 32) { failed(new LocalizedError("zh", msg("error.xvfbInvalid"))); return; }
      if (!text.includes("\n")) return;
      if (!/^\d+\n$/.test(text)) { failed(new LocalizedError("zh", msg("error.xvfbInvalid"))); return; }
      cleanup(); resolve(`:${Number(text.trim())}`);
    };
    const timer = setTimeout(() => failed(new LocalizedError("zh", msg("error.xvfbTimeout"))), 15_000);
    stdout.on("data", data);
    proc.once("exit", exited);
    proc.once("error", failed);
  });
}

function waitExit(p: ChildProcess, ms: number): Promise<void> {
  if (p.exitCode !== null || p.signalCode !== null) return Promise.resolve();
  return new Promise((resolve) => {
    const t = setTimeout(() => {
      p.kill("SIGKILL");
      resolve();
    }, ms);
    p.once("exit", () => {
      clearTimeout(t);
      resolve();
    });
  });
}

// Keeps the throwaway profile quiet: no first-run pages, no sync, no telemetry prompts.
const USER_JS = `
user_pref("browser.aboutwelcome.enabled", false);
user_pref("browser.startup.homepage_override.mstone", "ignore");
user_pref("browser.shell.checkDefaultBrowser", false);
user_pref("datareporting.policy.dataSubmissionEnabled", false);
user_pref("toolkit.telemetry.reportingpolicy.firstRun", false);
user_pref("browser.tabs.warnOnClose", false);
user_pref("signon.rememberSignons", false);
`;

export interface LoginSessionInfo {
  id: string;
  startedAt: number;
  websockifyPort: number;
}

/**
 * A temporary, non-automated Firefox on Xvfb exposed through x11vnc + websockify, so the user can
 * sign in to Google inside the admin page. Google often rejects sign-in from automated browsers.
 */
export class LoginSession {
  readonly id = crypto.randomUUID();
  readonly startedAt = Date.now();
  websockifyPort = 0;
  private procs: ChildProcess[] = [];
  private firefoxProc: ChildProcess | null = null;
  private profileDir = "";
  private idleTimer: NodeJS.Timeout | null = null;
  private readonly onIdle: () => void;
  private readonly spawner: Spawner;
  private readonly firefoxBin: string;

  constructor(opts: { onIdle: () => void; spawner?: Spawner; firefoxBin?: string }) {
    this.onIdle = opts.onIdle;
    this.spawner = opts.spawner ?? defaultSpawner;
    this.firefoxBin = opts.firefoxBin ?? "firefox-esr";
  }

  async start() {
    this.profileDir = await mkdtemp(join(tmpdir(), "googlefi-login-"));
    await writeFile(join(this.profileDir, "user.js"), USER_JS);
    try {
      const vncPort = await freePort();
      this.websockifyPort = await freePort();
      const baseEnv = { ...process.env, HOME: this.profileDir };
      const xvfb = this.spawner.spawn("Xvfb", ["-displayfd", "1", "-screen", "0", "1280x800x24", "-nolisten", "tcp"], baseEnv);
      this.procs.push(xvfb);
      const display = await allocatedDisplay(xvfb);
      const env = { ...baseEnv, DISPLAY: display };
      this.firefoxProc = this.spawner.spawn(this.firefoxBin, ["--no-remote", "--new-instance", "--profile", this.profileDir, LOGIN_URL], env);
      this.procs.push(this.firefoxProc);
      this.procs.push(
        this.spawner.spawn("x11vnc", ["-display", display, "-rfbport", String(vncPort), "-localhost", "-nopw", "-forever", "-shared", "-quiet"], env),
      );
      await waitForPort(vncPort, 15_000);
      this.procs.push(this.spawner.spawn("websockify", [`127.0.0.1:${this.websockifyPort}`, `127.0.0.1:${vncPort}`], env));
      await waitForPort(this.websockifyPort, 15_000);
      this.touch();
    } catch (err) {
      await this.close();
      throw err;
    }
  }

  /** Resets the 15-minute idle timer; called on every VNC frame from the browser. */
  touch() {
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.idleTimer = setTimeout(() => this.onIdle(), IDLE_TIMEOUT_MS);
  }

  /** Whether the Google login cookie has appeared. The running Firefox locks cookies.sqlite exclusively, so this reads a copy. */
  async signedIn(): Promise<boolean> {
    const peek = await mkdtemp(join(this.profileDir, "peek-"));
    try {
      for (const suffix of ["", "-wal"]) await copyFile(join(this.profileDir, `cookies.sqlite${suffix}`), join(peek, `cookies.sqlite${suffix}`)).catch(() => {});
      return storageStateFromFirefoxCookies(join(peek, "cookies.sqlite")).cookies.some((c) => c.name === "SID");
    } catch {
      // No database yet, or copied mid-write: the next poll tries again.
      return false;
    } finally {
      await rm(peek, { recursive: true, force: true });
    }
  }

  /** Stops Firefox so it flushes cookies, then reads them from the profile. */
  async finish(): Promise<StorageState> {
    if (this.firefoxProc) {
      this.firefoxProc.kill("SIGTERM");
      await waitExit(this.firefoxProc, 10_000);
    }
    const state = storageStateFromFirefoxCookies(join(this.profileDir, "cookies.sqlite"));
    if (!state.cookies.some((c) => c.name === "SID")) throw new LocalizedError("zh", msg("error.noLoginCookie"));
    return state;
  }

  async close() {
    if (this.idleTimer) clearTimeout(this.idleTimer);
    for (const p of [...this.procs].reverse()) {
      p.kill("SIGTERM");
      await waitExit(p, 5_000);
    }
    this.procs = [];
    if (this.profileDir) await rm(this.profileDir, { recursive: true, force: true });
  }

  info(): LoginSessionInfo {
    return { id: this.id, startedAt: this.startedAt, websockifyPort: this.websockifyPort };
  }
}
