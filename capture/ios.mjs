/* global document, location, getComputedStyle, HTMLInputElement, HTMLTextAreaElement, Event */
// Runs iOS capture scenes: the simulator build of the preview app (built with MOBILE_SERVER_URL=https://localhost:8877)
// against the demo server's made-up accounts, served over HTTPS with a root CA made for this run.
//   node capture/ios.mjs --scenes ios/usage-overview,ios/card-limit --out <dir> --app <App.app>
// Writes <out>/ios/<name>.png (screenshot) or <name>.mp4 (raw recording) and <out>/ios/results.json.
// Needs Xcode, openssl and an Appium server with the XCUITest driver on APPIUM_PORT (default 4723); WDA_PATH may name
// a prebuilt WebDriverAgentRunner-Runner.app for the simulator.
import { execFileSync, spawn } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { createDemoServer, DEMO_PASSWORD } from "../mobile/demo-server.mjs";
import { loadScenes, pickScenes } from "./scenes.mjs";

const BUNDLE_ID = "tech.panghuli.googlefimonitor.preview";
const PORT = 8877;
const DEVICE = process.env.IOS_DEVICE_NAME ?? "iPhone 18 Pro";
const STEP_TIMEOUT_MS = 15_000;
const log = (message) => console.log(`[${new Date().toISOString().slice(11, 19)}] ${message}`);

/** Runs inside the WebView, so it must not use anything from this module. Returns {ok, ...}. */
export function pageAction(action) {
  const text = (el) => (el.textContent ?? "").replace(/\s+/g, " ").trim();
  const visible = (el) => {
    const box = el.getBoundingClientRect();
    return box.width > 0 && box.height > 0 && getComputedStyle(el).visibility !== "hidden";
  };
  const implicitRole = (el) => {
    if (el.tagName === "INPUT") return { checkbox: "checkbox", radio: "radio", button: "button", submit: "button" }[el.type] ?? "textbox";
    return { BUTTON: "button", A: "link", SELECT: "combobox", TEXTAREA: "textbox", H1: "heading", H2: "heading", H3: "heading" }[el.tagName] ?? null;
  };
  const accessibleName = (el) => {
    if (el.hasAttribute("aria-label")) return el.getAttribute("aria-label").trim();
    const by = el.getAttribute("aria-labelledby");
    if (by) return by.split(/\s+/).map((id) => { const ref = document.getElementById(id); return ref ? text(ref) : ""; }).join(" ").trim();
    if (el.labels?.length) return text(el.labels[0]);
    return text(el);
  };
  const all = () => [...document.querySelectorAll("body *")].filter(visible);
  const setValue = (el, value) => {
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    el.focus();
    Object.getOwnPropertyDescriptor(proto, "value").set.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  };
  switch (action.kind) {
    case "state":
      return { ok: true, login: Boolean(document.querySelector("input[name=password]")), ready: Boolean(document.querySelector("[role=tablist]")) };
    case "login": {
      const input = document.querySelector("input[name=password]");
      if (!input) return { ok: false };
      setValue(input, action.password);
      input.form.requestSubmit();
      return { ok: true };
    }
    case "click": {
      const { role, name, text: wanted } = action.target;
      const matches = all().filter((el) => (wanted !== undefined ? text(el) === wanted : (el.getAttribute("role") ?? implicitRole(el)) === role && accessibleName(el) === name));
      // For text, the innermost element; the click bubbles up to the handler.
      const el = matches.find((m) => !matches.some((other) => other !== m && m.contains(other)));
      if (!el) return { ok: false };
      el.scrollIntoView({ block: "center" });
      // HTMLElement.click() is a click with detail 0, the keyboard path: native editors that open on a double tap
      // (card values, contacts) open on it too.
      el.click();
      return { ok: true };
    }
    case "fill": {
      const label = all().find((el) => el.tagName === "LABEL" && text(el) === action.label);
      const control = label?.control ?? all().find((el) => el.getAttribute("aria-label") === action.label && /^(INPUT|TEXTAREA)$/.test(el.tagName));
      if (!control) return { ok: false };
      control.scrollIntoView({ block: "center" });
      setValue(control, action.value);
      return { ok: true };
    }
    case "waitText":
      return { ok: document.body.innerText.includes(action.text) };
    case "goto":
      if (action.target.startsWith("#")) location.hash = action.target;
      else location.assign(new URL(action.target, location.origin).href);
      return { ok: true };
    case "settle":
      document.activeElement?.blur();
      return { ok: document.readyState === "complete" };
  }
  return { ok: false, error: `unknown action ${action.kind}` };
}

async function until(browser, action, what, timeout = STEP_TIMEOUT_MS) {
  const deadline = Date.now() + timeout;
  for (;;) {
    const result = await browser.execute(pageAction, action);
    if (result?.ok) return result;
    if (Date.now() > deadline) throw new Error(`timed out after ${timeout / 1000} s waiting for ${what}`);
    await sleep(250);
  }
}

async function runStep(browser, step) {
  const [[name, value]] = Object.entries(step);
  switch (name) {
    case "click":
      return until(browser, { kind: "click", target: value }, `click ${JSON.stringify(value)}`);
    case "fill":
      return until(browser, { kind: "fill", label: value.label, value: value.value }, `field ${JSON.stringify(value.label)}`);
    case "waitText":
      return until(browser, { kind: "waitText", text: value }, `text ${JSON.stringify(value)}`);
    case "goto":
      return browser.execute(pageAction, { kind: "goto", target: value });
    case "wait":
      return sleep(value);
  }
}

const xcrun = (...args) => execFileSync("xcrun", ["simctl", ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });

async function makeCertificates(dir) {
  const openssl = (...args) => execFileSync("openssl", args, { cwd: dir, stdio: "ignore" });
  openssl("req", "-x509", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:prime256v1", "-nodes", "-days", "2", "-subj", "/CN=Fi Monitor capture CA", "-addext", "basicConstraints=critical,CA:TRUE", "-addext", "keyUsage=critical,keyCertSign,cRLSign", "-keyout", "ca.key", "-out", "ca.pem");
  openssl("req", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:prime256v1", "-nodes", "-subj", "/CN=localhost", "-keyout", "server.key", "-out", "server.csr");
  // iOS rejects server certificates without a SAN or serverAuth, or valid for more than 398 days.
  await writeFile(join(dir, "server.ext"), "subjectAltName=DNS:localhost,IP:127.0.0.1\nextendedKeyUsage=serverAuth\nbasicConstraints=CA:FALSE\n");
  openssl("x509", "-req", "-in", "server.csr", "-CA", "ca.pem", "-CAkey", "ca.key", "-CAcreateserial", "-days", "2", "-extfile", "server.ext", "-out", "server.pem");
  return { key: await readFile(join(dir, "server.key")), cert: await readFile(join(dir, "server.pem")) };
}

function findDevice() {
  const { devices } = JSON.parse(xcrun("list", "devices", "available", "-j"));
  const runtimes = Object.entries(devices).filter(([runtime]) => runtime.includes(".iOS-")).sort(([a], [b]) => b.localeCompare(a, "en", { numeric: true }));
  for (const [runtime, list] of runtimes) {
    const device = list.find((d) => d.name === DEVICE);
    if (device) return { ...device, runtime };
  }
  throw new Error(`no available simulator named ${DEVICE}; have ${runtimes.flatMap(([, list]) => list.map((d) => d.name)).join(", ")}`);
}

async function startRecording(udid, file) {
  const recorder = spawn("xcrun", ["simctl", "io", udid, "recordVideo", "--codec=h264", "--force", file], { stdio: ["ignore", "ignore", "pipe"] });
  let output = "";
  await new Promise((done, fail) => {
    recorder.stderr.on("data", (chunk) => {
      output += chunk;
      if (output.includes("Recording started")) done();
    });
    recorder.once("exit", (code) => fail(new Error(`recordVideo exited with ${code}: ${output.trim()}`)));
  });
  return async () => {
    const exited = new Promise((done) => recorder.once("exit", done));
    recorder.kill("SIGINT");
    await exited;
  };
}

async function openSession(udid) {
  const require = createRequire(new URL("../mobile/package.json", import.meta.url));
  const { remote } = await import(pathToFileURL(require.resolve("webdriverio")).href);
  const browser = await remote({
    hostname: "127.0.0.1",
    port: Number(process.env.APPIUM_PORT ?? 4723),
    logLevel: "warn",
    connectionRetryTimeout: 300_000,
    capabilities: {
      platformName: "iOS",
      "appium:automationName": "XCUITest",
      "appium:udid": udid,
      "appium:bundleId": BUNDLE_ID,
      "appium:noReset": true,
      // Otherwise the driver reboots a simulator booted without its window, which costs minutes on the CI runner.
      "appium:isHeadless": true,
      "appium:newCommandTimeout": 600,
      "appium:wdaLaunchTimeout": 240_000,
      "appium:webviewConnectTimeout": 30_000,
      // On the iOS 27 simulator Web Inspector lists the app's pages under its WebContent proxy "process-App", not under
      // the bundle id; without this the driver sees the app with an empty page list and only NATIVE_APP.
      "appium:additionalWebviewBundleIds": ["process-App"],
      "appium:fullContextList": true,
      ...(process.env.WDA_PATH ? { "appium:usePreinstalledWDA": true, "appium:prebuiltWDAPath": process.env.WDA_PATH } : {}),
    },
  });
  const deadline = Date.now() + 60_000;
  for (;;) {
    const contexts = await browser.getAppiumContexts();
    const webview = contexts.find((c) => String(c.id).startsWith("WEBVIEW"));
    if (webview) {
      await browser.switchAppiumContext(webview.id);
      log(`context ${JSON.stringify(webview)}`);
      return browser;
    }
    if (Date.now() > deadline) throw new Error(`no WebView context; contexts: ${JSON.stringify(contexts)}`);
    await sleep(1000);
  }
}

/** Loads the dashboard and signs in with the demo password; each scene has a new server, so a new session. */
async function signIn(browser) {
  await browser.execute(pageAction, { kind: "goto", target: "/" });
  await sleep(500);
  const state = await until(browser, { kind: "state" }, "the sign-in form or the dashboard", 30_000);
  if (state.ready) return;
  await until(browser, { kind: "login", password: DEMO_PASSWORD }, "the sign-in form", 30_000);
  const deadline = Date.now() + 30_000;
  while (!(await browser.execute(pageAction, { kind: "state" })).ready) {
    if (Date.now() > deadline) throw new Error("the dashboard did not open after signing in");
    await sleep(250);
  }
}

async function runScene(browser, udid, scene, dir, certs, root) {
  if (scene.lang !== "zh") throw new Error("the demo server only has zh sample data");
  const name = scene.id.split("/")[1];
  const dataDir = await mkdtemp(join(tmpdir(), "fi-capture-ios-"));
  const demo = await createDemoServer({ dataDir, staticRoot: join(root, "web/out"), port: PORT, tls: certs });
  try {
    await signIn(browser);
    await browser.execute(pageAction, { kind: "goto", target: scene.start });
    const leading = scene.steps.findIndex((step) => !("waitText" in step));
    const ready = leading === -1 ? scene.steps.length : leading;
    for (const step of scene.steps.slice(0, ready)) await runStep(browser, step);
    if (scene.kind === "screenshot") {
      for (const step of scene.steps.slice(ready)) await runStep(browser, step);
      await until(browser, { kind: "settle" }, "the page to settle");
      // Lets transitions (tab switch, sheets) finish before the frame is taken.
      await sleep(800);
      xcrun("io", udid, "screenshot", "--type=png", join(dir, `${name}.png`));
      return { files: [`ios/${name}.png`] };
    }
    await until(browser, { kind: "settle" }, "the page to settle");
    await sleep(500);
    const stop = await startRecording(udid, join(dir, `${name}.mp4`));
    try {
      const started = Date.now();
      for (const step of scene.steps.slice(ready)) await runStep(browser, step);
      const remaining = scene.duration_s * 1000 - (Date.now() - started);
      if (remaining > 0) await sleep(remaining);
    } finally {
      await stop();
    }
    return { files: [`ios/${name}.mp4`] };
  } finally {
    await demo.stop();
    await rm(dataDir, { recursive: true, force: true });
  }
}

async function main() {
  const { values } = parseArgs({ options: { scenes: { type: "string" }, out: { type: "string" }, app: { type: "string" } } });
  if (!values.scenes || !values.out || !values.app) throw new Error("usage: node capture/ios.mjs --scenes <ids> --out <dir> --app <App.app>");
  const root = resolve(import.meta.dirname, "..");
  const dir = join(resolve(values.out), "ios");
  await mkdir(dir, { recursive: true });
  const { found, unknown } = pickScenes(loadScenes(), values.scenes.split(","));
  const results = unknown.map((id) => ({ id, status: "failed", files: [], error: "unknown scene" }));
  const scenes = [];
  for (const scene of found) {
    if (scene.platform === "ios") scenes.push(scene);
    else results.push({ id: scene.id, status: "failed", files: [], error: "not an iOS scene" });
  }
  const work = await mkdtemp(join(tmpdir(), "fi-capture-certs-"));
  let browser;
  let device;
  try {
    const certs = await makeCertificates(work);
    device = findDevice();
    log(`simulator ${device.name} ${device.udid} (${device.runtime}, ${device.state})`);
    if (device.state !== "Booted") xcrun("boot", device.udid);
    xcrun("bootstatus", device.udid, "-b");
    log("simulator booted");
    xcrun("keychain", device.udid, "add-root-cert", join(work, "ca.pem"));
    xcrun("install", device.udid, resolve(values.app));
    log("app installed");
    // The app opens the server at launch, so one must be listening before the session starts the app.
    const first = await createDemoServer({ dataDir: join(work, "first"), staticRoot: join(root, "web/out"), port: PORT, tls: certs });
    first.server.on("tlsClientError", (error) => log(`demo: TLS client error ${error.message}`));
    try {
      browser = await openSession(device.udid);
    } finally {
      await first.stop();
    }
    log("session ready");
    xcrun("status_bar", device.udid, "override", "--time", "9:41", "--batteryState", "charged", "--batteryLevel", "100", "--cellularBars", "4", "--wifiBars", "3", "--dataNetwork", "wifi");
    for (const scene of scenes) {
      try {
        results.push({ id: scene.id, status: "ok", ...await runScene(browser, device.udid, scene, dir, certs, root) });
        log(`ok     ${scene.id}`);
      } catch (error) {
        results.push({ id: scene.id, status: "failed", files: [], error: String(error.message).split("\n")[0].slice(0, 500) });
        log(`failed ${scene.id}: ${error.message}`);
      }
    }
  } catch (error) {
    // A setup failure (simulator, certificates, Appium) fails every scene still without a result, with the reason.
    for (const scene of scenes) if (!results.some((r) => r.id === scene.id)) results.push({ id: scene.id, status: "failed", files: [], error: `setup: ${String(error.message).split("\n")[0].slice(0, 480)}` });
    log(`setup failed: ${error.stack}`);
    // What the simulator showed, for the uploaded raw files; not listed in results.json, so never in the artifact.
    if (device) try { xcrun("io", device.udid, "screenshot", "--type=png", join(dir, "setup-failure.png")); } catch { /* the simulator may not be booted */ }
    process.exitCode = 1;
  } finally {
    await browser?.deleteSession().catch(() => {});
    await rm(work, { recursive: true, force: true });
    await writeFile(join(dir, "results.json"), `${JSON.stringify(results, null, 2)}\n`);
  }
}

if (import.meta.main) await main();
