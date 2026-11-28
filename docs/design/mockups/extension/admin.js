// 管理员小卡片原型：?set=state:list,theme:dark 直达。状态 env / list / adding / invalid / dup / confirm。
(() => {
  const t = (k, v = {}) => Object.entries(v).reduce((s, [a, b]) => s.replace(`{${a}}`, b), window.LA[k] ?? k);
  const STATES = ["env", "list", "adding", "invalid", "dup", "confirm"];
  const LABELS = { env: "只有部署配置的管理员", list: "多个管理员（自己不可删、配置的带锁）", adding: "添加邮箱", invalid: "格式错误", dup: "邮箱已存在", confirm: "删除确认" };
  const DEFAULTS = { state: "list", theme: "system", bare: "0" };
  const S = { ...DEFAULTS };
  const q = new URLSearchParams(location.search).get("set");
  if (q) q.split(",").forEach((kv) => { const [k, v] = kv.split(":"); if (k in DEFAULTS) S[k] = v; });
  if (!STATES.includes(S.state)) S.state = "list";

  const P = {
    gauge: ["m12 14 4-4", "M3.34 19a10 10 0 1 1 17.32 0"],
    userplus: ["M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2", "M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8", "M19 8v6", "M22 11h-6"],
    lock: ["M5 11h14a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2Z", "M7 11V7a5 5 0 0 1 10 0v4"],
    trash: ["M3 6h18", "M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6", "M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2", "M10 11v6", "M14 11v6"],
    check: ["M20 6 9 17l-5-5"],
    x: ["M18 6 6 18", "m6 6 12 12"],
    alert: ["M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20Z", "M12 8v4", "M12 16h.01"],
    usercheck: ["m16 11 2 2 4-4", "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2", "M13 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0"],
  };
  const svg = (n) => `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[n].map((d) => `<path d="${d}"/>`).join("")}</svg>`;
  const ic = (n, tip, cls = "") => `<span class="ic ${cls}" role="img" tabindex="0" aria-label="${tip}" data-tip="${tip}">${svg(n)}</span>`;
  const ibtn = (n, tip, act, extra = "", cls = "ghost") => `<button type="button" class="btn icon ${cls}" data-act="${act}" aria-label="${tip}" data-tip="${tip}" ${extra}>${svg(n)}</button>`;
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

  const OWNER = "demo.owner@example.com", ME = "me.admin@example.com", MATE = "teammate@example.com";
  let admins, me, form, target, interacted = false;
  function seed() {
    form = null; target = null;
    if (S.state === "env") { admins = [{ email: OWNER, env: true }]; me = OWNER; return; }
    admins = [{ email: OWNER, env: true }, { email: ME }, { email: MATE }]; me = ME;
    if (S.state === "adding") form = { value: "", err: "" };
    if (S.state === "invalid") form = { value: "demo.owner@", err: "format" };
    if (S.state === "dup") form = { value: MATE, err: "dup" };
    if (S.state === "confirm") target = MATE;
  }

  const row = (a) => {
    const self = a.email === me;
    const del = a.env ? ic("lock", t("env"), "mute")
      : self ? ibtn("trash", t("del.self"), "noop", 'aria-disabled="true"', "ghost delbtn")
      : ibtn("trash", t("del"), "del", `data-email="${esc(a.email)}"`, "ghost delbtn");
    return `<li class="ad-row"><span class="lg-dot" aria-hidden="true" data-ch="${esc(a.email[0].toUpperCase())}"></span><span class="em">${esc(a.email)}</span><span class="acts">${self ? ic("usercheck", t("me"), "ok") : ""}${del}</span></li>`;
  };
  const formHtml = () => {
    const err = form.err ? `<p class="err" id="ad-err" role="alert">${ic("alert", t("err.icon"), "bad")}<span>${t("err." + form.err)}</span></p>` : "";
    return `<form class="ad-form" data-form novalidate><div class="row"><label>${t("input.label")}<input type="email" name="email" inputmode="email" autocomplete="off" spellcheck="false" placeholder="${t("input.ph")}" value="${esc(form.value)}" ${form.err ? 'aria-invalid="true" aria-describedby="ad-err"' : ""}></label><span class="acts">${ibtn("check", t("save"), "save", 'type="submit"', "primary")}${ibtn("x", t("cancel"), "cancel")}</span></div>${err}</form>`;
  };

  function render() {
    if (S.theme === "system") delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = S.theme;
    document.title = t("title");
    const navs = ["usage", "contacts", "events", "settings"];
    document.getElementById("app").innerHTML = `<header class="page-head row between"><div class="row"><span class="brand-icon" aria-hidden="true">${svg("gauge")}</span><strong style="font-size:var(--t-lg)">${t("app")}</strong></div></header>
    <div class="layout"><nav class="nav" aria-label="${t("nav.label")}">${navs.map((k) => `<a class="tab" href="#/${k}" ${k === "settings" ? 'aria-current="page"' : ""}>${t("nav." + k)}</a>`).join("")}</nav>
    <main class="stack ad-main"><h1 class="sr">${t("nav.settings")}</h1><div class="ad-sk" aria-hidden="true"></div>
    <section class="group stack" aria-labelledby="ad-h"><div class="row between"><h2 id="ad-h">${t("card")}</h2>${form ? "" : ibtn("userplus", t("add"), "add", 'data-focus="1"')}</div>
    <ul class="ad-list">${admins.map(row).join("")}</ul>${form ? formHtml() : ""}</section></main></div>
    <dialog class="ad-dlg" aria-labelledby="dlg-t"><h2 id="dlg-t">${t("confirm.title")}</h2><p>${t("confirm.body", { email: esc(target ?? "") })}</p><div class="btns"><button type="button" class="btn" data-act="dlg-cancel">${t("confirm.cancel")}</button><button type="button" class="btn danger-solid" data-act="dlg-ok">${t("confirm.ok")}</button></div></dialog>`;
    const dlg = document.querySelector("dialog");
    dlg.addEventListener("close", () => { if (target) { target = null; S.state = "list"; } });
    if (target) dlg.showModal();
    else if (interacted) document.querySelector("[data-focus], input")?.focus();
    if (form && interacted) document.querySelector("input")?.focus();
    syncCtl();
  }
  function go(patch, reseed = true) {
    Object.assign(S, patch);
    if (reseed) seed();
    const u = new URL(location.href);
    u.searchParams.set("set", Object.entries(S).filter(([k, v]) => k in DEFAULTS && (v !== DEFAULTS[k] || k === "state")).map(([k, v]) => `${k}:${v}`).join(","));
    history.replaceState(null, "", u);
    window.hideTip?.();
    render();
  }
  const live = (m) => { document.getElementById("live").textContent = m; };
  document.addEventListener("click", (e) => {
    const b = e.target.closest("[data-act]");
    if (!b) return;
    interacted = true;
    const a = b.dataset.act;
    if (a === "add") { form = { value: "", err: "" }; S.state = "adding"; render(); }
    else if (a === "cancel") { form = null; S.state = "list"; render(); }
    else if (a === "del") { target = b.dataset.email; S.state = "confirm"; render(); }
    else if (a === "dlg-cancel") document.querySelector("dialog").close();
    else if (a === "dlg-ok") { admins = admins.filter((x) => x.email !== target); const d = document.querySelector("dialog"); target = null; d.close(); S.state = "list"; render(); live(t("toast.deleted")); }
  });
  document.addEventListener("submit", (e) => {
    e.preventDefault();
    interacted = true;
    const v = new FormData(e.target).get("email").trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) { form = { value: v, err: "format" }; S.state = "invalid"; }
    else if (admins.some((x) => x.email === v)) { form = { value: v, err: "dup" }; S.state = "dup"; }
    else { admins.push({ email: v }); form = null; S.state = "list"; live(t("toast.added")); }
    render();
  });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && form) { form = null; S.state = "list"; render(); } });

  const side = document.createElement("aside");
  side.setAttribute("aria-label", "原型控制");
  const el = document.createElement("details");
  el.id = "ctl";
  const sel = (k, name, opts) => `<label>${name}<select data-k="${k}">${opts.map(([v, l]) => `<option value="${v}">${l}</option>`).join("")}</select></label>`;
  el.innerHTML = `<summary>原型控制</summary>` + sel("state", "卡片状态", STATES.map((s) => [s, LABELS[s]])) + sel("theme", "颜色模式", [["system", "跟随系统"], ["light", "浅色"], ["dark", "深色"]]) + `<span class="muted">${t("demo")}</span>`;
  side.append(el);
  function syncCtl() { el.querySelectorAll("select").forEach((s) => { s.value = S[s.dataset.k]; }); }
  el.addEventListener("change", (e) => { interacted = false; go({ [e.target.dataset.k]: e.target.value }, e.target.dataset.k === "state"); });
  if (S.bare !== "1") document.body.append(side);
  seed();
  render();
})();
