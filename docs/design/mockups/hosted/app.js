// 托管网站登录后的界面。概览、联系人、提醒记录直接用插件原型（host:web），这里只覆盖网站独有的部分：
// 顶栏账号菜单、基本设置（机器人二选一、已连接的插件）、成员页（管理员）、插件连接确认页。
// options.js 的全局函数在这里被替换；它注册的 hashchange / proto:state 监听仍指向旧 render，所以下面再注册一次新的。
const hic = HIC;
S.set({ host: "web", hosting: "on", ...hostedState({ role: "admin", bot: "official", env: "prod", exts: "2", pairreq: "ok" }) });
const ME = "me@example.com";
const OFFICIAL_BOT = "googlefi_monitor_bot";
const MEMBERS = [
  { email: "me@example.com", env: true, admin: true, fi: "ok", cards: 5, last: 2, bot: "官方机器人" },
  { email: "alice@example.com", fi: "bad", cards: 3, last: 180, bot: "官方机器人" },
  { email: "bob.long.name.for.testing@example.org", fi: "none", cards: 0, last: null, bot: "我的机器人" }
];
let EXTS = [
  { id: "x1", name: "MacBook Air · Chrome", sync: 1 },
  { id: "x2", name: "Windows 台式机 · Chrome", sync: 26 }
];
let addingMember = false, memberErr = "", memberDraft = "";
const myRoutes = ["hosting", "admin", "pair"];
const myRoute = () => { const r = location.hash.replace("#/", ""); return myRoutes.includes(r) ? r : null; };
const curRoute = () => myRoute() ?? route();
const isAdmin = () => S.get("role") === "admin";

window.shell = function (body) {
  const r = curRoute();
  const nav = [...navRoutes.slice(0, 3), "hosting", ...navRoutes.slice(3), ...(isAdmin() ? ["admin"] : [])];
  const acct = `<span class="menuwrap"><button class="avatar" data-act="menu" aria-haspopup="menu" aria-expanded="false" aria-label="${t("hd.me")}：${ME}" data-tip-id="hd_account">M</button><div class="menupanel" role="menu" hidden><div class="menuhead">${ME}</div><div class="menusep" role="separator"></div><button role="menuitem" data-act="logout">${hic("logout")}<span>${t("hd.logout")}</span></button></div></span>`;
  const env = S.get("env") === "test" ? `<span class="envtag" data-tip-id="hd_env">${t("hd.env.test")}</span>` : "";
  return `<header class="page-head row between"><div class="row"><span class="brand-icon" aria-hidden="true">◉</span><strong class="brandname" style="font-size:var(--t-lg);white-space:nowrap">${t("app")}</strong>${env}</div><div class="row">${themeMenu()}${acct}</div></header>
  <div class="layout"><nav class="nav" aria-label="主导航">${nav.map((k) => `<a class="tab" href="#/${k}" ${r === k ? 'aria-current="page"' : ""}>${t("nav." + k)}${needsAttention(k) ? `<span class="dot" role="img" aria-label="${t("set.status.fixed")}"></span>` : ""}</a>`).join("")}<a class="tab" href="#/faq" ${r === "faq" ? 'aria-current="page"' : ""}>${t("nav.faq")}</a></nav><main class="main" id="main">${body}</main></div>`;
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
function ivSection() {
  return `<section class="group stack"><h2>${t("set.collect")}</h2><form class="stack ivform" data-act="save-iv" novalidate style="gap:var(--s3)"><div class="ivgrid"><div class="field"><label for="iv" class="sr">${t("set.collect.label")}</label><input id="iv" class="num" type="number" min="1" step="any" value="${esc(ivValue)}" ${ivError ? 'aria-invalid="true" aria-describedby="iv-e"' : ""}></div><div class="field"><label for="iu" class="sr">${t("set.collect.unit")}</label><select id="iu" data-act="iv-unit"><option value="minute" ${ivUnit === "minute" ? "selected" : ""}>${t("unit.minute")}</option><option value="hour" ${ivUnit === "hour" ? "selected" : ""}>${t("unit.hour")}</option></select></div><button class="btn primary">${t("set.save")}</button></div>${ivError ? `<p class="err sm" id="iv-e" role="alert" style="color:var(--bad)">${ivError}</p>` : ""}</form></section>`;
}
window.settings = () => `<h1 class="vh">${t("set.title")}</h1>${botSection()}${ivSection()}`;
const hostingPage = () => `<h1 class="vh">${t("nav.hosting")}</h1>${extSection()}`;

/* ---------- 成员（管理员） ---------- */
const lastText = (m) => (m.last == null ? "—" : m.last < 60 ? t("ago.min", { n: m.last }) : `${Math.round(m.last / 60)} 小时前`);
function adminPage() {
  if (!isAdmin()) return `<h1 class="vh">${t("nav.admin")}</h1><section class="group"><p class="muted">404</p></section>`;
  const rows = MEMBERS.map((m) => {
    const self = m.email === ME;
    const fiTip = { ok: "hd_m_ok", bad: "hd_m_bad", none: "hd_m_none" }[m.fi];
    const fi = `<span class="meta ${m.fi === "ok" ? "st-ok" : "st-warn"}" role="img" aria-label="${TIPS.items[fiTip].tip}" data-tip-id="${fiTip}">${ic(m.fi === "ok" ? "shieldcheck" : "shieldalert")}</span>`;
    const op = m.env
      ? `<span class="meta" role="img" aria-label="${TIPS.items.hd_m_env.tip}" data-tip-id="hd_m_env">${ic("lock")}</span>`
      : self ? `<button class="btn icon ghost dis" aria-disabled="true" aria-label="${TIPS.items.hd_m_self.tip}" data-tip-id="hd_m_self">${ic("trash")}</button>`
      : `<button class="btn icon ghost" data-act="del-member" data-k="${esc(m.email)}" aria-label="${t("hd.admin.del.go")} ${esc(m.email)}" data-tip-id="hd_m_del">${ic("trash")}</button>`;
    return `<li><span class="who"><span class="row" style="gap:var(--s1);display:inline-flex;max-width:100%"><span style="overflow:hidden;text-overflow:ellipsis">${esc(m.email)}</span>${m.admin ? `<span class="keyicon" role="img" aria-label="${TIPS.items.hd_m_admin.tip}" data-tip-id="hd_m_admin">${ic("key")}</span>` : ""}</span></span><span class="metas">${fi}<span class="meta" role="img" data-tip-id="hd_m_cards" data-tip-v="${m.cards}" aria-label="${m.cards} 张卡">${ic("sim")}${m.cards}</span><span class="meta hs" role="img" data-tip-id="hd_m_last" data-tip-v="${lastText(m)}" aria-label="${t("host.last", { n: lastText(m) })}">${ic("clock")}${lastText(m)}</span></span><span class="ops">${op}</span></li>`;
  }).join("");
  const add = addingMember
    ? `<form class="row" data-act="add-member" novalidate style="gap:var(--s1);padding-top:var(--s3)"><label class="sr" for="me-in">${t("hd.admin.email")}</label><input id="me-in" class="inp grow" type="email" autocomplete="off" placeholder="name@example.com" value="${esc(memberDraft)}" ${memberErr ? 'aria-invalid="true" aria-describedby="me-e"' : ""}><button class="btn icon ghost" aria-label="${t("save")}">${ic("check")}</button><button type="button" class="btn icon ghost" data-act="add-member-cancel" aria-label="${t("cancel")}">${ic("x")}</button></form>${memberErr ? `<p class="err sm row" id="me-e" role="alert" style="color:var(--bad);gap:var(--s1)">${ic("alert")}${memberErr}</p>` : ""}`
    : `<div class="addrow"><button class="btn icon" data-act="add-member-start" aria-label="${t("hd.admin.add")}" data-tip-id="add">${ic("plus")}</button></div>`;
  return `<h1 class="vh">${t("hd.admin.title")}</h1><section class="group stack" aria-label="${t("hd.admin.title")}" style="gap:0"><ul class="objlist">${rows}</ul>${add}</section>`;
}

/* ---------- 插件连接确认（插件打开 /pair?code=…） ---------- */
function pairPage() {
  if (S.get("pairreq") === "expired") return `<h1 class="vh">${t("hd.pair.title")}</h1><section class="group stack paircard"><p class="lmsg warn" role="status"><span class="ic">${ic("alert")}</span><span class="grow">${t("hd.pair.expired")}</span></p></section>`;
  return `<section class="group stack paircard"><h1 style="font-size:var(--t-lg)">${t("hd.pair.title")}</h1><div class="row" style="gap:var(--s3)"><span class="muted" style="display:inline-flex" aria-hidden="true">${hic("chrome")}</span><b>MacBook Air · Chrome</b></div><div class="stack" style="gap:var(--s1)"><span class="sm muted">${t("hd.pair.code")}</span><span class="code">K7M2</span></div><p class="muted">${t("hd.pair.b")}</p><div class="row" style="justify-content:flex-end"><button class="btn" data-act="pair-no">${t("hd.pair.no")}</button><button class="btn primary" data-act="pair-yes">${t("hd.pair.yes")}</button></div></section>`;
}

/* ---------- 网页版登录 Fi：首次没有数据时，加号直接打开远程浏览器 ---------- */
window.addAccount = () => loginDialog();
const baseUsage = usage;
window.usage = () => (!hasData() && S.get("setup") === "fresh"
  ? `<h1 class="vh">${t("usage.title")}</h1><section class="group empty stack" style="align-items:center"><h2>${t("usage.empty.t")}</h2><button class="btn primary" data-act="add-acct">${ic("login")}${t("hd.fi.login")}</button></section>`
  : baseUsage());
window.loginDialog = function () {
  const first = !hasData();
  const d = openDialog(`<form method="dialog" class="stack"><h2>${t("login.dlg.t")}</h2><div class="remote" role="img" aria-label="${t("login.dlg.screen")}">${t("login.dlg.screen")}</div><div class="row" style="justify-content:flex-end"><button class="btn icon" value="cancel" aria-label="${t("cancel")}">${ic("x")}</button><button class="btn icon primary" value="ok" aria-label="${t("login.dlg.done")}">${ic("check")}</button></div></form>`);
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
  bar.insertAdjacentHTML("afterbegin", `<div class="row hostquick"><a class="sitebtn sm ok" href="#/hosting" data-tip-id="hd_web_hosting" aria-label="${t("hd.hosting.on")}，${t("hd.hosting.exts", { n })}">${ic("server")}<span class="host">${t("hd.hosting.on")}</span><span class="muted" style="font-weight:400">· ${t("hd.hosting.exts", { n })}</span></a></div>`);
}
const baseRender = render;
window.render = function () {
  const r = myRoute();
  if (!r) { baseRender(); if (route() === "usage") overviewHosting(); return; }
  app.innerHTML = shell({ hosting: hostingPage, admin: adminPage, pair: pairPage }[r]());
  document.title = `${t({ hosting: "nav.hosting", admin: "nav.admin", pair: "hd.pair.title" }[r])} · ${t("app")}`;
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
  if (a === "logout") { closeMenus(); location.href = `site.html?set=theme:${S.get("theme")}`; }
  else if (a === "bot-mode") {
    const to = el.dataset.v; if (to === S.get("bot")) return;
    confirmDialog(t("hd.bot.switch.t", { to: t("hd.bot." + to) }), t("hd.bot.switch.b"), t("hd.bot.switch.go"), () => S.set({ bot: to, setup: to === "custom" ? "token" : "tg" }), "primary");
  }
  else if (a === "unpair") { const x = EXTS.find((v) => v.id === el.dataset.k); confirmDialog(t("hd.ext.unpair.t", { name: esc(x.name) }), t("hd.ext.unpair.b"), t("hd.ext.unpair.go"), () => { EXTS = EXTS.filter((v) => v !== x); if (!EXTS.length) S.set({ exts: "0" }); else window.render(); }); }
  else if (a === "add-member-start") { addingMember = true; memberErr = ""; memberDraft = ""; window.render(); }
  else if (a === "add-member-cancel") { addingMember = false; memberErr = ""; window.render(); }
  else if (a === "del-member") { const m = el.dataset.k; confirmDialog(t("hd.admin.del.t", { email: esc(m) }), t("hd.admin.del.b"), t("hd.admin.del.go"), () => { MEMBERS.splice(MEMBERS.findIndex((x) => x.email === m), 1); window.render(); }); }
  else if (a === "pair-yes") { EXTS = [{ id: "x" + Date.now(), name: "MacBook Air · Chrome", sync: 0 }, ...EXTS.filter((x) => x.name !== "MacBook Air · Chrome")]; S.set({ exts: "2" }); location.hash = "#/hosting"; toastMsg(t("hd.pair.done")); }
  else if (a === "pair-no") location.hash = "#/usage";
});
app.addEventListener("submit", (e) => {
  if (e.target.dataset.act !== "add-member") return;
  const v = e.target.querySelector("input").value.trim().toLowerCase();
  memberDraft = v;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) memberErr = t("hd.admin.bad");
  else if (MEMBERS.some((m) => m.email === v)) memberErr = t("hd.admin.dup");
  else { MEMBERS.push({ email: v, fi: "none", cards: 0, last: null }); addingMember = false; memberErr = ""; toastMsg(t("hd.admin.added", { email: v })); }
  window.render();
});

addControls([
  ["role", "当前用户", [["admin", "管理员"], ["member", "普通成员"]]],
  ["bot", "机器人", [["official", "官方机器人"], ["custom", "我的机器人"]]],
  ["exts", "已连接插件", [["2", "2 个"], ["0", "没有"]]],
  ["pairreq", "插件连接请求", [["ok", "有效"], ["expired", "已过期"]]],
  ["env", "环境", [["prod", "正式"], ["test", "测试"]]]
], ["host", "hosting", "clip"]);
const pairLink = document.createElement("a"); pairLink.href = "#/pair"; pairLink.textContent = "打开插件连接确认页"; pairLink.style.color = "inherit";
document.getElementById("ctl")?.insertBefore(pairLink, document.querySelector("#ctl span.muted"));
window.render();
