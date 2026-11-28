// 登录页原型：地址 ?set=state:verified,theme:dark 直达状态；页内操作也会改它。
(() => {
  const t = (k) => window.LI[k] ?? k;
  const STATES = ["init", "verifying", "failed", "verified", "redirecting", "denied", "error", "expired", "unconfigured", "menu"];
  const LABELS = { init: "初始", verifying: "人机验证中", failed: "验证失败", verified: "已验证可登录", redirecting: "登录跳转中", denied: "账号不在允许名单", error: "登录失败 / 网络错误", expired: "会话过期被送回", unconfigured: "首次部署未配置", menu: "登录后：账号菜单" };
  const DEFAULTS = { state: "init", theme: "system", result: "ok", bare: "0" };
  const S = { ...DEFAULTS, menuOpen: true };
  const q = new URLSearchParams(location.search).get("set");
  if (q) q.split(",").forEach((kv) => { const [k, v] = kv.split(":"); if (k in DEFAULTS) S[k] = v; });
  if (!STATES.includes(S.state)) S.state = "init";

  const P = {
    gauge: ["m12 14 4-4", "M3.34 19a10 10 0 1 1 17.32 0"],
    check: ["M21.801 10A10 10 0 1 1 17 3.335", "m9 11 3 3L22 4"],
    alert: ["M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20Z", "M12 8v4", "M12 16h.01"],
    retry: ["M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8", "M21 3v5h-5", "M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16", "M8 16H3v5"],
    lock: ["M5 11h14a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2Z", "M7 11V7a5 5 0 0 1 10 0v4"],
    userx: ["M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2", "M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8", "m17 8 5 5", "m22 8-5 5"],
    wifioff: ["M12 20h.01", "M8.5 16.429a5 5 0 0 1 7 0", "M5 12.859a10 10 0 0 1 5.17-2.69", "M19 12.859a10 10 0 0 0-2.007-1.523", "M2 8.82a15 15 0 0 1 4.177-2.643", "M22 8.82a15 15 0 0 0-11.288-3.764", "m2 2 20 20"],
    clock: ["M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20Z", "M12 6v6l4 2"],
    settings: ["M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z", "M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0"],
    book: ["M12 7v14", "M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z"],
    mail: ["m22 7-8.991 5.727a2 2 0 0 1-2.009 0L2 7", "M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z"],
    logout: ["M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4", "m16 17 5-5-5-5", "M21 12H9"],
    swap: ["M8 3 4 7l4 4", "M4 7h16", "m16 21 4-4-4-4", "M20 17H4"],
  };
  const svg = (n) => `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[n].map((d) => `<path d="${d}"/>`).join("")}</svg>`;
  // 单独出现的图标：自带名字、悬浮提示，并可用键盘聚焦读到提示
  const ic = (n, tip, cls = "") => `<span class="ic ${cls}" role="img" tabindex="0" aria-label="${tip}" data-tip="${tip}">${n === "spin" ? '<span class="spin"></span>' : svg(n)}</span>`;
  // 图标按钮：aria-label 与悬浮提示相同
  const ibtn = (n, tip, act, extra = "") => `<button type="button" class="btn icon ghost" data-act="${act}" aria-label="${tip}" data-tip="${tip}" ${extra}>${svg(n)}</button>`;
  const G = '<svg viewBox="0 0 48 48" aria-hidden="true" data-brand="google"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>';

  const app = document.getElementById("app");
  const live = document.getElementById("live");
  let timer, interacted = false, focusSel = null;
  const later = (ms, fn) => { clearTimeout(timer); timer = setTimeout(fn, ms); };
  const email = "demo.owner@example.com";
  const short = "de…@example.com";

  const brand = () => `<div class="lg-brand"><span class="brand-icon" aria-hidden="true">${svg("gauge")}</span><h1>${t("app")}</h1></div>`;

  const widget = () => {
    if (S.state === "verifying") return `<div class="tsw" role="group" aria-label="${t("verify.group")}">${ic("spin", t("verify.running.icon"))}<span class="lbl">${t("verify.running")}</span></div>`;
    if (S.state === "failed") return `<div class="tsw" role="group" aria-label="${t("verify.group")}">${ic("alert", t("verify.fail.icon"), "bad")}<span class="lbl">${t("verify.fail")}</span>${ibtn("retry", t("verify.retry"), "verify", 'data-focus="1"')}</div>`;
    if (["verified", "redirecting"].includes(S.state)) return `<div class="tsw" role="group" aria-label="${t("verify.group")}">${ic("check", t("verify.ok.icon"), "ok")}<span class="lbl">${t("verify.ok")}</span></div>`;
    return `<button type="button" class="tsw" data-act="verify" data-focus="1" aria-label="${t("verify.group")}：${t("verify.idle")}" data-tip="${t("verify.idle")}"><span class="box" aria-hidden="true"></span><span class="lbl">${t("verify.idle")}</span></button>`;
  };

  const gbtn = () => {
    const locked = !["verified", "redirecting"].includes(S.state);
    const busy = S.state === "redirecting";
    const lock = locked ? ic("lock", t("google.locked"), "mute") : "";
    return `<div class="lg-gwrap"><button type="button" class="gbtn" data-act="google" ${locked ? 'aria-disabled="true"' : ""} ${busy ? 'aria-busy="true"' : ""} ${S.state === "verified" ? 'data-focus="1"' : ""}>${busy ? '<span class="spin" aria-hidden="true"></span>' : G}<span>${busy ? t("google.loading") : t("google")}</span></button>${lock}</div>`;
  };

  const login = () => {
    let body;
    if (S.state === "denied") body = `<div class="lg-notice" role="alert">${ic("userx", t("denied.icon"), "bad big")}<p>${t("denied")}</p><button type="button" class="btn" data-act="reset" data-focus="1">${svg("swap")}<span>${t("denied.switch")}</span></button></div>`;
    else if (S.state === "error") body = `<div class="lg-notice" role="alert">${ic("wifioff", t("error.icon"), "bad big")}<p>${t("error")}</p><p class="muted sm">${t("error.net")}</p><button type="button" class="btn" data-act="reset" data-focus="1">${svg("retry")}<span>${t("error.retry")}</span></button></div>`;
    else body = `${S.state === "expired" ? `<div class="banner warn lg-expired" role="status">${ic("clock", t("expired.icon"), "warn")}<span class="grow">${t("expired")}</span></div>` : ""}<div class="lg-stack">${widget()}${gbtn()}</div>`;
    const notes = S.bare === "1" ? "" : `<div class="lg-note"><p>${t("note.turnstile")}</p><p>${t("note.google")}</p></div>`;
    return `<main class="lg-wrap"><section class="lg-card" aria-label="${t("app")}">${brand()}${body}</section>${notes}</main>`;
  };

  const unconfigured = () => `<main class="lg-wrap"><section class="lg-card" aria-label="${t("app")}">${brand()}<div class="lg-notice">${ic("settings", t("unconf.icon"), "warn big")}<h2 style="font-size:var(--t-base)">${t("unconf")}</h2><p class="muted">${t("unconf.body")}</p><a class="btn" href="#docs" aria-label="${t("unconf.docs.tip")}" data-tip="${t("unconf.docs.tip")}">${svg("book")}<span>${t("unconf.docs")}</span></a></div></section></main>`;

  const menu = () => `<div class="lg-app"><header class="page-head row between"><div class="row"><span class="brand-icon" aria-hidden="true">${svg("gauge")}</span><strong style="font-size:var(--t-lg)">${t("app")}</strong></div>
    <div class="lg-menuwrap"><button type="button" class="lg-avatar" data-act="menu" aria-expanded="${S.menuOpen}" aria-controls="acct-panel" aria-label="${t("account")}：${short}" data-tip="${t("account")}"><span class="lg-dot" aria-hidden="true" data-ch="D"></span><span class="em sm">${short}</span></button>
    <div class="lg-menu" id="acct-panel" ${S.menuOpen ? "" : "hidden"}><div class="who">${ic("mail", t("account.email"), "mute")}<span class="t">${email}</span></div><hr><button type="button" data-act="logout">${svg("logout")}<span>${t("logout")}</span></button></div></div></header>
    <main class="lg-ghost"><h1 class="sr">${t("app")}</h1><div class="sk s"></div><div class="sk"></div><div class="sk"></div></main></div>`;

  function render() {
    const th = S.theme;
    if (th === "system") delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = th;
    document.title = t("title");
    app.innerHTML = S.state === "menu" ? menu() : S.state === "unconfigured" ? unconfigured() : login();
    const msg = { failed: "verify.fail", verified: "verify.ok", denied: "denied", error: "error", expired: "expired", redirecting: "google.loading" }[S.state];
    live.textContent = msg ? t(msg) : "";
    if (interacted) { const el = app.querySelector("[data-focus]") ?? app.querySelector("button, a"); el?.focus(); }
    syncCtl();
    if (S.state === "menu" && !S.menuOpen) return;
  }

  function go(state, patch = {}) {
    clearTimeout(timer);
    Object.assign(S, patch, { state });
    const u = new URL(location.href);
    u.searchParams.set("set", Object.entries(S).filter(([k, v]) => k in DEFAULTS && (v !== DEFAULTS[k] || k === "state")).map(([k, v]) => `${k}:${v}`).join(","));
    history.replaceState(null, "", u);
    window.hideTip();
    render();
  }

  const act = {
    verify() { go("verifying"); later(1200, () => go("verified")); },
    google() {
      if (S.state !== "verified") return;
      go("redirecting");
      later(1600, () => {
        if (S.result === "denied") go("denied");
        else if (S.result === "error") go("error");
        else if (interacted) location.href = "options.html";
        else go("verified");
      });
    },
    reset() { go("init"); },
    menu() { S.menuOpen = !S.menuOpen; render(); app.querySelector(".lg-avatar").focus(); },
    logout() { go("init"); },
  };
  document.addEventListener("click", (e) => {
    const el = e.target.closest("[data-act]");
    if (!el) return;
    interacted = true;
    act[el.dataset.act]?.();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    window.hideTip();
    if (S.state === "menu" && S.menuOpen) { S.menuOpen = false; render(); app.querySelector(".lg-avatar").focus(); }
  });

  // 原型控制
  const side = document.createElement("aside");
  side.setAttribute("aria-label", "原型控制");
  const el = document.createElement("details");
  el.id = "ctl";
  const sel = (k, name, opts) => `<label>${name}<select data-k="${k}">${opts.map(([v, l]) => `<option value="${v}">${l}</option>`).join("")}</select></label>`;
  el.innerHTML = `<summary>原型控制</summary>` +
    sel("state", "页面状态", STATES.map((s) => [s, LABELS[s]])) +
    sel("result", "点登录后 Google 返回", [["ok", "成功，进入概览"], ["denied", "不在允许名单"], ["error", "失败或网络错误"]]) +
    sel("theme", "颜色模式", [["system", "跟随系统"], ["light", "浅色"], ["dark", "深色"]]) +
    `<span class="muted">${t("demo")}</span>`;
  side.append(el);
  function syncCtl() { el.querySelectorAll("select").forEach((s) => { s.value = S[s.dataset.k]; }); }
  el.addEventListener("change", (e) => {
    const k = e.target.dataset.k, v = e.target.value;
    interacted = false;
    if (k === "state") go(v, v === "menu" ? { menuOpen: true } : {}); else go(S.state, { [k]: v });
  });
  if (S.bare !== "1") document.body.append(side);
  render();
})();
