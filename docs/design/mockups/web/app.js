// 托管网站登录后的界面。概览、联系人、提醒记录直接用插件原型（host:web），这里只覆盖网站独有的部分：
// 顶栏账号菜单、基本设置（机器人二选一、已连接的插件）、成员页（管理员）、插件连接确认页。
// options.js 的全局函数在这里被替换；它注册的 hashchange / proto:state 监听仍指向旧 render，所以下面再注册一次新的。
const hic = HIC;
S.set({ host: "web", hosting: "on", ...hostedState({ role: "member", bot: "official", env: "prod", exts: "2", pairreq: "ok", data: "ready", plat: "ok" }) });
const ME = "me@example.com";
const OFFICIAL_BOT = "googlefi_monitor_bot";
const MEMBERS = [
  { email: "me@example.com", env: true, admin: true },
  { email: "alice@example.com" },
  { email: "bob.long.name.for.testing@example.org" }
];
let EXTS = [
  { id: "x1", name: "MacBook Air · Chrome", sync: 1 },
  { id: "x2", name: "Windows 台式机 · Chrome", sync: 26 }
];
let addingMember = false, memberErr = "", memberDraft = "";
// 插件已经没有基本设置页，原型的路由表跟着少了 settings；网站还要这一页，这里自己接
const myRoutes = ["hosting", "settings", "admin", "admin-settings", "admin-status", "pair"];
const myRoute = () => { const r = location.hash.replace("#/", ""); return myRoutes.includes(r) ? r : null; };
const curRoute = () => myRoute() ?? route();
const isAdmin = () => S.get("role") === "admin";

window.shell = function (body) {
  const r = curRoute();
  const platformArea = isAdmin() && r.startsWith("admin");
  const nav = platformArea ? ["admin", "admin-settings", "admin-status"] : [...navRoutes, "hosting", "settings"];
  const acct = `<span class="menuwrap"><button class="avatar" data-act="menu" aria-haspopup="menu" aria-expanded="false" aria-label="${t("hd.me")}：${ME}" data-tip-id="hd_account">M</button><div class="menupanel" role="menu" hidden><div class="menuhead">${ME}</div><div class="menusep" role="separator"></div>${isAdmin() ? `<a role="menuitem" href="${platformArea ? "#/usage" : "#/admin"}">${t(platformArea ? "web.platform.users" : "web.platform.area")}</a>` : ""}<button role="menuitem" data-act="logout">${hic("logout")}<span>${t("hd.logout")}</span></button></div></span>`;
  const env = (S.get("env") === "test" ? `<span class="envtag" data-tip-id="hd_env">${t("hd.env.test")}</span>` : "") + (platformArea ? `<span class="adminbadge">${ic("shieldcheck")}${t("web.platform.area")}</span>` : "");
  return `<header class="page-head row between"><div class="row"><span class="brand-icon" aria-hidden="true"><svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="7"/><path d="M12 2a10 10 0 0 1 10 10"/></svg></span><strong class="brandname" style="font-size:var(--t-lg);white-space:nowrap">${t("app")}</strong>${env}</div><div class="row">${themeMenu()}${acct}</div></header>
  <div class="layout"><nav class="nav" aria-label="主导航">${nav.map((k) => `<a class="tab" href="#/${k}" ${r === k ? 'aria-current="page"' : ""}>${t("nav." + k)}${needsAttention(k) ? `<span class="dot" role="img" aria-label="${t("set.status.fixed")}"></span>` : ""}</a>`).join("")}${platformArea ? "" : `<a class="tab" href="#/faq" ${r === "faq" ? 'aria-current="page"' : ""}>${t("nav.faq")}</a>`}</nav><main class="main" id="main">${body}</main></div>`;
};

/* ---------- 基本设置 ---------- */
function botSection() {
  const mode = S.get("bot");
  const seg = `<div class="seg" role="radiogroup" aria-label="${t("hd.bot.title")}">${["official", "custom"].map((m) => `<button role="radio" aria-checked="${mode === m}" data-act="bot-mode" data-v="${m}">${t("hd.bot." + m)}</button>`).join("")}</div>`;
  let body;
  if (mode === "official") body = `<span class="btn tgstate ok" style="width:fit-content" role="img" aria-label="@${OFFICIAL_BOT}，${t("tg.ok")}" data-tip-id="tg_ok">${ic("send")}<span>@${OFFICIAL_BOT}</span></span>`;
  else { const st = tgState(); body = `<div class="row between" style="flex-wrap:wrap"><button class="btn tgstate ${tgTone()}" data-act="tg-open" aria-label="${tgName()}，${tgLabel()}" data-tip-id="tg_${st}">${ic("send")}<span>${tgName()}</span></button>${st === "ok" ? ibtn("swap", t("tg.settings"), "tg-settings") : ""}</div>`; }
  return `<section class="group stack"><div class="row between" style="flex-wrap:wrap"><h2>${t("hd.bot.title")}</h2>${seg}</div>${body}</section>`;
}
function extSection() {
  const n = S.get("exts") === "0" ? 0 : EXTS.length;
  const list = n ? `<ul class="objlist">${EXTS.map((x) => `<li><span class="muted" style="display:inline-flex" aria-hidden="true">${hic("chrome")}</span><span class="who">${esc(x.name)}</span><span class="metas"><span class="meta" role="img" data-tip-id="hd_ext_sync" data-tip-v="${t("ago.min", { n: x.sync })}" aria-label="${t("hd.ext.seen", { t: t("ago.min", { n: x.sync }) })}">${ic("clock")}${t("ago.min", { n: x.sync })}</span></span><span class="ops"><button class="btn icon ghost" data-act="unpair" data-k="${x.id}" aria-label="${t("hd.ext.unpair.go")} ${esc(x.name)}" data-tip-id="hd_ext_unpair">${ic("unplug")}</button></span></li>`).join("")}</ul>` : `<p class="muted">${t("hd.ext.none")}</p>`;
  return `<section class="group stack"><h2>${t("hd.ext.title")}</h2>${list}</section>`;
}
// 自动更新间隔按账号设在概览的账号行上，基本设置不再放（用户 2026-11-27）
window.settings = () => `<h1 class="vh">${t("set.title")}</h1>${botSection()}`;
const hostingPage = () => `<h1 class="vh">${t("nav.hosting")}</h1>${extSection()}`;

/* ---------- 成员（管理员） ---------- */
function adminPage() {
  if (!isAdmin()) return `<h1 class="vh">${t("nav.admin")}</h1><section class="group"><h2>${t("web.denied")}</h2><a class="btn" href="#/usage">${t("web.home")}</a></section>`;
  const rows = MEMBERS.map((m) => {
    const self = m.email === ME;
    const op = m.env
      ? `<span class="meta" role="img" aria-label="${TIPS.items.hd_m_env.tip}" data-tip-id="hd_m_env">${ic("lock")}</span>`
      : self ? `<button class="btn icon ghost dis" aria-disabled="true" aria-label="${TIPS.items.hd_m_self.tip}" data-tip-id="hd_m_self">${ic("trash")}</button>`
      : `<button class="btn icon ghost" data-act="del-member" data-k="${esc(m.email)}" aria-label="${t("hd.admin.del.go")} ${esc(m.email)}" data-tip-id="hd_m_del">${ic("trash")}</button>`;
    const role = m.admin ? `<span class="badge brand">${ic("key")}${t("web.role.admin")}</span>` : `<span class="badge">${t("web.role.member")}</span>`;
    return `<li><span class="av" aria-hidden="true">${esc(m.email[0].toUpperCase())}</span><span class="who">${esc(m.email)}</span><span class="metas">${role}</span><span class="ops">${op}</span></li>`;
  }).join("");
  const head = `<div class="row between" style="flex-wrap:wrap"><div class="row"><h2>${t("nav.admin")}</h2><span class="badge" aria-label="${t("web.admin.count", { n: MEMBERS.length })}">${MEMBERS.length} / 500</span></div>${addingMember ? "" : `<button class="btn" data-act="add-member-start">${ic("plus")}<span>${t("hd.admin.add")}</span></button>`}</div>`;
  const add = addingMember
    ? `<form class="row" data-act="add-member" novalidate style="gap:var(--s1)"><label class="sr" for="me-in">${t("hd.admin.email")}</label><input id="me-in" class="inp grow" type="email" autocomplete="off" placeholder="name@example.com" value="${esc(memberDraft)}" ${memberErr ? 'aria-invalid="true" aria-describedby="me-e"' : ""}><button class="btn icon ghost" aria-label="${t("save")}">${ic("check")}</button><button type="button" class="btn icon ghost" data-act="add-member-cancel" aria-label="${t("cancel")}">${ic("x")}</button></form>${memberErr ? `<p class="err sm row" id="me-e" role="alert" style="color:var(--bad);gap:var(--s1)">${ic("alert")}${memberErr}</p>` : ""}`
    : "";
  return `<h1 class="vh">${t("nav.admin")}</h1><section class="group stack" aria-label="${t("nav.admin")}">${head}${add}<ul class="objlist">${rows}</ul></section>`;
}

function platformSettingsPage() {
 if (!isAdmin()) return adminPage();
 const test = S.get("env") === "test";
 const origin = test ? "https://googlefi.tail1eafd1.ts.net" : "https://googlefi.panghuli.tech";
 const groups = [
  ["web.pset.platform", [["web.platform.origin", origin], ["web.platform.environment", t(test ? "web.platform.test" : "web.platform.prod")]]],
  ["web.pset.login", [["web.platform.access", t("web.platform.allowlist")], ["web.pset.callback", origin + "/api/auth/callback/google"], ["web.pset.session", t("web.pset.session.v")]]],
  ["web.pset.notify", [["web.platform.bot", "@" + OFFICIAL_BOT]]]
 ];
 return `<h1 class="vh">${t("nav.admin-settings")}</h1>${groups.map(([h, rows]) => `<section class="group stack"><h2>${t(h)}</h2><dl class="platform-config">${rows.map(([label, value]) => `<div><dt>${t(label)}</dt><dd>${esc(value)}</dd></div>`).join("")}</dl></section>`).join("")}<p class="sm muted row" style="gap:var(--s2)">${ic("lock")}${t("web.platform.config")}</p>`;
}
function platformStatusPage() {
 if (!isAdmin()) return adminPage();
 const plat = S.get("plat");
 const st = { api: plat === "down" ? "bad" : "ok", db: "ok", telegram: plat === "degraded" ? "warn" : "ok" };
 const lab = { ok: ["check", "web.platform.ok"], warn: ["alert", "web.platform.warn"], bad: ["x", "web.platform.bad"] };
 const allOk = Object.values(st).every((v) => v === "ok");
 const items = Object.entries(st).map(([k, v]) => `<li><span>${t("web.platform." + k)}</span><span class="badge ${v}">${ic(lab[v][0])}${t(lab[v][1])}</span></li>`).join("");
 return `<h1 class="vh">${t("nav.admin-status")}</h1><section class="group stack"><div class="row between"><div class="row"><h2>${t("nav.admin-status")}</h2><span class="badge ${allOk ? "ok" : "warn"}">${t(allOk ? "web.platform.allok" : "web.platform.somebad")}</span></div><div class="row"><span class="sm muted">${t("web.platform.checked")}</span><button class="btn icon ghost" data-act="plat-refresh" aria-label="${t("web.platform.recheck")}" data-tip-id="generic_refresh">${ic("refresh")}</button></div></div><ul class="platform-components">${items}</ul></section>`;
}

/* ---------- 插件连接确认（插件打开 /pair?code=…） ---------- */
function pairPage() {
  if (["approved", "denied"].includes(S.get("pairreq"))) return `<section class="group stack paircard"><h1>${t("web.pair." + S.get("pairreq"))}</h1><a class="btn" href="#/hosting">${t("web.pair.back")}</a></section>`;
  if (S.get("pairreq") === "expired") return `<h1 class="vh">${t("hd.pair.title")}</h1><section class="group stack paircard"><p class="lmsg warn" role="status"><span class="ic">${ic("alert")}</span><span class="grow">${t("hd.pair.expired")}</span></p></section>`;
  return `<section class="group stack paircard"><h1 style="font-size:var(--t-lg)">${t("hd.pair.title")}</h1><div class="row" style="gap:var(--s3)"><span class="muted" style="display:inline-flex" aria-hidden="true">${hic("chrome")}</span><b>MacBook Air · Chrome</b></div><div class="stack" style="gap:var(--s1)"><span class="sm muted">${t("hd.pair.code")}</span><span class="code">K7M2</span></div><p class="muted">${t("web.pair.safe")}</p><div class="row" style="justify-content:flex-end"><button class="btn" data-act="pair-no">${t("hd.pair.no")}</button><button class="btn primary" data-act="pair-yes">${t("hd.pair.yes")}</button></div></section>`;
}

/* ---------- 网页版登录 Fi：首次没有数据时，加号直接打开远程浏览器 ---------- */
window.addAccount = () => loginDialog();
const baseUsage = usage;
window.usage = () => (!hasData() && S.get("setup") === "fresh"
  ? `<h1 class="vh">${t("usage.title")}</h1><section class="group empty stack" style="align-items:center"><h2>${t("usage.empty.t")}</h2><button class="btn primary" data-act="add-acct">${ic("login")}${t("hd.fi.login")}</button></section>`
  : baseUsage());
window.loginDialog = function () {
  const first = !hasData();
  const d = openDialog(`<form method="dialog" class="stack"><h2>${t("login.dlg.t")}</h2><div class="remote" role="img" aria-label="${t("web.fi.remote")}">${ic("shieldcheck")}<strong>${t("web.fi.remote")}</strong><p class="sm muted">${t("web.fi.explain")}</p></div><div class="row" style="justify-content:flex-end"><button class="btn icon" value="cancel" aria-label="${t("cancel")}">${ic("x")}</button><button class="btn icon primary" value="ok" aria-label="${t("web.fi.done")}">${ic("check")}</button></div></form>`);
  d.querySelector("form").addEventListener("submit", (e) => {
    if (e.submitter?.value !== "ok") return;
    setTimeout(() => {
      if (first) { S.set({ setup: "scanning" }); setTimeout(() => S.set({ setup: S.get("bot") === "official" ? "tg" : "token" }), 1500); }
      else { S.set({ accts: "2" }); toastMsg(t("login.dlg.ok")); }
    }, 0);
  });
};

/* ---------- 渲染 ---------- */
// 网站本身就是托管平台，没有开关；概览页头左侧放「托管中」状态，和插件概览的托管开关同一位置（用户 2026-11-27）
function overviewHosting() {
  labelAddAccount();
  const bar = app.querySelector("#main > .row.between"); if (!bar) return;
  const n = S.get("exts") === "0" ? 0 : EXTS.length;
  (bar.querySelector(".hleft") ?? bar).insertAdjacentHTML("afterbegin", `<div class="row hostquick"><a class="sitebtn sm ok" href="#/hosting" data-tip-id="hd_web_hosting" aria-label="${t("hd.hosting.on")}，${t("hd.hosting.exts", { n })}">${ic("server")}<span class="host">${t("hd.hosting.on")}</span><span class="muted" style="font-weight:400">· ${t("hd.hosting.exts", { n })}</span></a></div>`);
}
const baseRender = render;
window.render = function () {
  const r = myRoute();
  if (S.get("data") === "empty" && ["contacts", "events"].includes(curRoute())) {
    app.innerHTML = shell(`<section class="group stack"><h1>${t("web.empty." + curRoute())}</h1>${curRoute() === "contacts" ? `<button class="btn primary" data-act="add">${ic("plus")}${t("web.add.contact")}</button>` : ""}</section>`); return;
  }
  if (!["ready", "empty"].includes(S.get("data")) && r !== "pair") {
    const loading = S.get("data") === "loading";
    app.innerHTML = shell(`<section class="group stack" role="${loading ? "status" : "alert"}"><h1>${t(loading ? "web.loading" : "web.error")}</h1>${loading ? '<span class="spin"></span>' : `<button class="btn" data-act="web-retry">${ic("refresh")}${t("web.retry")}</button>`}</section>`); return;
  }
  if (!r) { baseRender(); if (route() === "usage") overviewHosting(); if (S.get("bot") === "official") app.querySelectorAll(".tgstate span").forEach((el) => { if (el.textContent.startsWith("@")) el.textContent = "@" + OFFICIAL_BOT; }); return; }
  app.innerHTML = shell({ hosting: hostingPage, settings: () => settings(), admin: adminPage, "admin-settings": platformSettingsPage, "admin-status": platformStatusPage, pair: pairPage }[r]());
  document.title = `${t({ hosting: "nav.hosting", settings: "nav.settings", admin: "nav.admin", "admin-settings": "nav.admin-settings", "admin-status": "nav.admin-status", pair: "hd.pair.title" }[r])} · ${t("app")}`;
  if (r === "admin" && addingMember) app.querySelector("#me-in")?.focus();
};
window.addEventListener("hashchange", () => window.render());
matchMedia("(max-width: 760px)").addEventListener("change", () => window.render());
document.addEventListener("proto:state", () => window.render());

function confirmDialog(title, body, go, onOk, cls = "danger") {
  const d = openDialog(`<form method="dialog" class="stack"><h2>${title}</h2><p class="muted">${body}</p><div class="row" style="justify-content:flex-end"><button class="btn" value="cancel" autofocus>${t("cancel")}</button><button class="btn ${cls}" value="ok">${go}</button></div></form>`);
  d.querySelector("form").addEventListener("submit", (e) => { if (e.submitter?.value === "ok") setTimeout(onOk, 0); });
}
app.addEventListener("click", (e) => {
  const el = e.target.closest("[data-act]"); if (!el || el.getAttribute("aria-disabled") === "true") return;
  const a = el.dataset.act;
  if (a === "web-retry") S.set({ data: "ready" });
  else if (a === "logout") { closeMenus(); location.href = `site.html?set=theme:${S.get("theme")}`; }
  else if (a === "bot-mode") {
    const to = el.dataset.v; if (to === S.get("bot")) return;
    confirmDialog(t("hd.bot.switch.t", { to: t("hd.bot." + to) }), t("hd.bot.switch.b"), t("hd.bot.switch.go"), () => S.set({ bot: to, setup: to === "custom" ? "token" : "tg" }), "primary");
  }
  else if (a === "plat-refresh") { toastMsg(t("web.platform.rechecked")); window.render(); }
  else if (a === "unpair") { const x = EXTS.find((v) => v.id === el.dataset.k); confirmDialog(t("hd.ext.unpair.t", { name: esc(x.name) }), t("hd.ext.unpair.b"), t("hd.ext.unpair.go"), () => { EXTS = EXTS.filter((v) => v !== x); if (!EXTS.length) S.set({ exts: "0" }); else window.render(); }); }
  else if (a === "add-member-start") { addingMember = true; memberErr = ""; memberDraft = ""; window.render(); }
  else if (a === "add-member-cancel") { addingMember = false; memberErr = ""; window.render(); }
  else if (a === "del-member") { const m = el.dataset.k; confirmDialog(t("hd.admin.del.t", { email: esc(m) }), t("hd.admin.del.b"), t("hd.admin.del.go"), () => { MEMBERS.splice(MEMBERS.findIndex((x) => x.email === m), 1); window.render(); }); }
  else if (a === "pair-yes") { EXTS = [{ id: "x" + Date.now(), name: "MacBook Air · Chrome", sync: 0 }, ...EXTS.filter((x) => x.name !== "MacBook Air · Chrome")]; S.set({ exts: "2" }); S.set({ pairreq: "approved" }); }
  else if (a === "pair-no") S.set({ pairreq: "denied" });
});
app.addEventListener("submit", (e) => {
  if (e.target.dataset.act !== "add-member") return;
  const v = e.target.querySelector("input").value.trim().toLowerCase();
  memberDraft = v;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) memberErr = t("hd.admin.bad");
  else if (MEMBERS.some((m) => m.email === v)) memberErr = t("hd.admin.dup");
  else { MEMBERS.push({ email: v }); addingMember = false; memberErr = ""; toastMsg(t("hd.admin.added", { email: v })); }
  window.render();
});

addControls([
  ["role", "当前用户", [["admin", "管理员"], ["member", "普通成员"]]],
  ["bot", "机器人", [["official", "官方机器人"], ["custom", "我的机器人"]]],
  ["exts", "已连接插件", [["2", "2 个"], ["0", "没有"]]],
  ["pairreq", "插件连接请求", [["ok", "有效"], ["expired", "已过期"], ["approved", "已批准"], ["denied", "已拒绝"]]],
  ["data", t("web.state"), [["ready", t("web.state.ready")], ["empty", t("web.state.empty")], ["loading", t("web.state.loading")], ["error", t("web.state.error")]]],
  ["env", "环境", [["prod", "正式"], ["test", "测试"]]],
  ["plat", "平台组件", [["ok", "全部可用"], ["degraded", "通知服务异常"], ["down", "平台服务不可用"]]]
], ["host", "hosting", "clip"]);
const pairLink = document.createElement("a"); pairLink.href = "#/pair"; pairLink.textContent = "打开插件连接确认页"; pairLink.style.color = "inherit";
document.getElementById("ctl")?.insertBefore(pairLink, document.querySelector("#ctl span.muted"));
window.render();

const websiteTgHtml = tgHtml;
window.tgHtml = () => (tgState() === "none" || replacing) && S.get("bot") === "custom" ? `<div class="stack"><h2>${t("tg.dlg")}</h2><form class="stack" data-act="web-token" novalidate><label for="web-token">${t("web.token")}</label><input id="web-token" class="inp" type="password" autocomplete="off" aria-describedby="web-token-hint"><p class="muted sm" id="web-token-hint">${t("web.token.tip")}</p><p class="err" role="alert" hidden></p><button class="btn primary">${t("web.token.save")}</button></form></div>` : websiteTgHtml();
document.addEventListener("submit", (e) => {
 if (e.target.dataset.act !== "web-token") return;
 e.preventDefault();
 const input=e.target.querySelector("input"), error=e.target.querySelector("[role=alert]");
 if (!/^\d+:[A-Za-z0-9_-]{20,}$/.test(input.value.trim())) { error.textContent=t("web.token.bad"); error.hidden=false; input.setAttribute("aria-invalid","true"); input.focus(); return; }
 input.value=""; const button=e.target.querySelector("button"); button.disabled=true; button.textContent=t("web.token.busy");
 setTimeout(() => { e.target.closest("dialog")?.close(); S.set({setup:"tg"}); toastMsg(t("web.bot.ready")); }, 650);
});

const demo = document.createElement("aside"); demo.className="demo-strip"; demo.innerHTML=`<span>${t("web.demo")}</span><a href="ux.html">${t("web.notes")}</a>`; document.body.append(demo);

window.dcDialog = () => openDialog(`<form method="dialog" class="stack"><h2>${t("web.not.launched")}</h2><button class="btn" value="cancel">${t("close")}</button></form>`);

document.addEventListener("keydown", (event) => {
 const panel=document.querySelector(".menupanel:not([hidden])"); if(!panel)return;
 const trigger=panel.previousElementSibling;
 if(event.key==="Escape"){closeMenus();trigger?.focus();return;}
 if(!["ArrowDown","ArrowUp","Home","End"].includes(event.key))return;
 event.preventDefault();
 const items=[...panel.querySelectorAll("button:not(:disabled), a[href]")];
 const index=items.indexOf(document.activeElement);
 const next=event.key==="Home"?0:event.key==="End"?items.length-1:(index+(event.key==="ArrowUp"?-1:1)+items.length)%items.length;
 items[next]?.focus();
}, true);
