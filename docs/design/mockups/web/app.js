// 托管网站登录后的界面。概览、联系人、提醒记录直接用插件原型（host:web），这里只覆盖网站独有的部分：
// 顶栏账号菜单、基本设置（机器人二选一、已连接的插件）、成员页（管理员）、插件连接确认页。
// options.js 的全局函数在这里被替换；它注册的 hashchange / proto:state 监听仍指向旧 render，所以下面再注册一次新的。
const hic = HIC;
S.set({ host: "web", hosting: "on", ...hostedState({ role: "member", bot: "official", env: "prod", exts: "2", pairreq: "ok", data: "ready" }) });
const ME = "me@example.com";
const OFFICIAL_BOT = "googlefi_monitor_bot";
const MEMBERS = [
  { email: "me@example.com", env: true, admin: true, nick: "我", tg: "100200300", tags: [] },
  { email: "alice@example.com", nick: "Alice", tg: "200300400", tags: ["朋友", "测试", "家人"] },
  { email: "bob.long.name.for.testing@example.org", nick: "", tg: "", tags: ["测试"] }
];
let EXTS = [
  { id: "x1", name: "MacBook Air · Chrome", sync: 1 },
  { id: "x2", name: "Windows 台式机 · Chrome", sync: 26 }
];
let editing = null, memberErr = {}, memberDraft = {}, tagFilter = null, tagAdding = null, skipBlur = false;
const MAX_TAGS = 5, TAG_LEN = 10;
const allTags = () => { const n = new Map(); MEMBERS.forEach((m) => (m.tags || []).forEach((g) => n.set(g, (n.get(g) || 0) + 1))); return [...n].map(([name, count]) => ({ name, count })).sort((x, y) => y.count - x.count || x.name.localeCompare(y.name, "zh")); };
let SESS = { idle: 7, max: 30 }, sessErr = "";
// 网站和插件一样没有基本设置页；机器人选择在概览页头的机器人按钮弹窗里
const myRoutes = ["hosting", "admin", "admin-settings", "pair"];
const myRoute = () => { const r = location.hash.replace("#/", ""); return myRoutes.includes(r) ? r : null; };
const curRoute = () => myRoute() ?? route();
const isAdmin = () => S.get("role") === "admin";

window.shell = function (body) {
  const r = curRoute();
  const platformArea = isAdmin() && r.startsWith("admin");
  const nav = platformArea ? ["admin", "admin-settings"] : [...navRoutes, "hosting"];
  const acct = `<span class="menuwrap"><button class="avatar" data-act="menu" aria-haspopup="menu" aria-expanded="false" aria-label="${t("hd.me")}：${ME}" data-tip-id="hd_account">M</button><div class="menupanel" role="menu" hidden><div class="menuhead">${ME}</div><div class="menusep" role="separator"></div>${isAdmin() ? `<a role="menuitem" href="${platformArea ? "#/usage" : "#/admin"}">${t(platformArea ? "web.platform.users" : "web.platform.area")}</a>` : ""}<button role="menuitem" data-act="logout">${hic("logout")}<span>${t("hd.logout")}</span></button></div></span>`;
  const env = (S.get("env") === "test" ? `<span class="envtag" data-tip-id="hd_env">${t("hd.env.test")}</span>` : "") + (platformArea ? `<span class="adminbadge">${ic("shieldcheck")}${t("web.platform.area")}</span>` : "");
  return `<header class="page-head row between"><div class="row"><span class="brand-icon" aria-hidden="true"><svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="7"/><path d="M12 2a10 10 0 0 1 10 10"/></svg></span><strong class="brandname" style="font-size:var(--t-lg);white-space:nowrap">${t("app")}</strong>${env}</div><div class="row">${themeMenu()}${acct}</div></header>
  <div class="layout"><nav class="nav" aria-label="主导航">${nav.map((k) => `<a class="tab" href="#/${k}" ${r === k ? 'aria-current="page"' : ""}>${t("nav." + k)}${needsAttention(k) ? `<span class="dot" role="img" aria-label="${t("set.status.fixed")}"></span>` : ""}</a>`).join("")}${platformArea ? "" : `<a class="tab" href="#/faq" ${r === "faq" ? 'aria-current="page"' : ""}>${t("nav.faq")}</a>`}</nav><main class="main" id="main">${body}</main></div>`;
};

function extSection() {
  const n = S.get("exts") === "0" ? 0 : EXTS.length;
  const list = n ? `<ul class="objlist">${EXTS.map((x) => `<li><span class="muted" style="display:inline-flex" aria-hidden="true">${hic("chrome")}</span><span class="who">${esc(x.name)}</span><span class="metas"><span class="meta" role="img" data-tip-id="hd_ext_sync" data-tip-v="${t("ago.min", { n: x.sync })}" aria-label="${t("hd.ext.seen", { t: t("ago.min", { n: x.sync }) })}">${ic("clock")}${t("ago.min", { n: x.sync })}</span></span><span class="ops"><button class="btn icon ghost" data-act="unpair" data-k="${x.id}" aria-label="${t("hd.ext.unpair.go")} ${esc(x.name)}" data-tip-id="hd_ext_unpair">${ic("unplug")}</button></span></li>`).join("")}</ul>` : `<p class="muted">${t("hd.ext.none")}</p>`;
  return `<section class="group stack"><h2>${t("hd.ext.title")}</h2>${list}</section>`;
}
const hostingPage = () => `<h1 class="vh">${t("nav.hosting")}</h1>${extSection()}`;

/* ---------- 成员（管理员） ---------- */
function memberForm() {
  const isNew = editing === "new";
  const m = isNew ? null : MEMBERS.find((x) => x.email === editing);
  const v = { email: m?.email ?? memberDraft.email ?? "", nick: memberDraft.nick ?? m?.nick ?? "", tg: memberDraft.tg ?? m?.tg ?? "", tags: memberDraft.tags ?? [...(m?.tags || [])] };
  const err = (k) => (memberErr[k] ? `<p class="err sm row" id="mf-${k}-e" role="alert" style="color:var(--bad);gap:var(--s1)">${ic("alert")}${memberErr[k]}</p>` : "");
  const inv = (k) => (memberErr[k] ? 'aria-invalid="true" aria-describedby="mf-' + k + '-e"' : "");
  return `<form class="memrow" data-act="save-member" novalidate>
    <span class="av" aria-hidden="true">${esc((v.nick || v.email || "+")[0].toUpperCase())}</span>
    <div class="cell"><input id="mf-email" class="inp" type="email" autocomplete="off" aria-label="${t("hd.admin.email")}" placeholder="${t("hd.admin.email")}" value="${esc(v.email)}" ${isNew ? "" : "readonly"} ${inv("email")}>${err("email")}</div>
    <div class="cell"><input id="mf-nick" class="inp" type="text" maxlength="20" autocomplete="off" aria-label="${t("web.admin.nick")}" placeholder="${t("web.admin.nick")}" value="${esc(v.nick)}" ${inv("nick")}>${err("nick")}</div>
    <div class="cell"><div class="tagfield ${memberErr.tags ? "bad" : ""}">${v.tags.map((g) => `<span class="badge tag">${ic("tag")}${esc(g)}<button type="button" class="tagx" data-act="tag-rm" data-k="${esc(g)}" aria-label="${t("web.tag.rm")} ${esc(g)}">${ic("x")}</button></span>`).join("")}<input id="mf-tagin" class="taginp" type="text" maxlength="${TAG_LEN}" autocomplete="off" list="taglist" aria-label="${t("web.tag.add")}" placeholder="${v.tags.length ? "" : t("web.tag.ph")}" ${memberErr.tags ? 'aria-invalid="true" aria-describedby="mf-tags-e"' : ""}></div><datalist id="taglist">${allTags().filter((g) => !v.tags.includes(g.name)).map((g) => `<option value="${esc(g.name)}">`).join("")}</datalist>${err("tags")}</div>
    <div class="cell"><input id="mf-tg" class="inp" type="text" inputmode="numeric" autocomplete="off" aria-label="${t("web.admin.tg")}" placeholder="${t("web.admin.tg")}" value="${esc(v.tg)}" ${inv("tg")}>${err("tg")}</div>
    <span class="rowops"><button class="btn icon ghost" aria-label="${t("save")}" data-tip-id="save">${ic("check")}</button><button type="button" class="btn icon ghost" data-act="member-cancel" aria-label="${t("cancel")}" data-tip-id="close">${ic("x")}</button></span>
  </form>`;
}
function adminPage() {
  if (!isAdmin()) return `<h1 class="vh">${t("nav.admin")}</h1><section class="group"><h2>${t("web.denied")}</h2><a class="btn" href="#/usage">${t("web.home")}</a></section>`;
  const rows = MEMBERS.filter((m) => tagFilter === null || (m.tags || []).includes(tagFilter)).map((m) => {
    const self = m.email === ME;
    const del = m.env
      ? `<span class="meta" role="img" aria-label="${TIPS.items.hd_m_env.tip}" data-tip-id="hd_m_env">${ic("lock")}</span>`
      : self ? `<button class="btn icon ghost dis" aria-disabled="true" aria-label="${TIPS.items.hd_m_self.tip}" data-tip-id="hd_m_self">${ic("trash")}</button>`
      : `<button class="btn icon ghost" data-act="del-member" data-k="${esc(m.email)}" aria-label="${t("hd.admin.del.go")} ${esc(m.email)}" data-tip-id="hd_m_del">${ic("trash")}</button>`;
    const edit = `<button class="btn icon ghost" data-act="edit-member" data-k="${esc(m.email)}" aria-label="${t("web.admin.edit")} ${esc(m.email)}" data-tip-id="pencil">${ic("pencil")}</button>`;
    const tagList = (m.tags || []).map((g) => `<span class="badge tag">${ic("tag")}${esc(g)}<button type="button" class="tagx" data-act="row-tag-rm" data-k="${esc(m.email)}" data-t="${esc(g)}" aria-label="${t("web.tag.rm")} ${esc(g)}" data-tip-id="tag_rm">${ic("x")}</button></span>`).join("");
    const addTagCtl = tagAdding === m.email
      ? `<span class="badge tag adding"><input id="rt-in" class="taginp" type="text" maxlength="${TAG_LEN}" autocomplete="off" list="taglist" aria-label="${t("web.tag.add")}" placeholder="${t("web.tag.ph.row")}"></span><datalist id="taglist">${allTags().filter((g) => !(m.tags || []).includes(g.name)).map((g) => `<option value="${esc(g.name)}">`).join("")}</datalist>`
      : (m.tags || []).length >= MAX_TAGS ? "" : `<button type="button" class="badge tag addtag" data-act="row-tag-add" data-k="${esc(m.email)}" aria-label="${t("web.tag.add")}" data-tip-id="tag_add">${ic("plus")}</button>`;
    const role = (m.admin ? `<span class="badge brand">${ic("key")}${t("web.role.admin")}</span>` : "") + tagList + addTagCtl;
    const tg = m.tg ? `<button type="button" class="badge tglink" data-act="copy-val" data-v="${esc(m.tg)}" aria-label="${t("web.admin.tg.copy")} ${esc(m.tg)}" data-tip-id="hd_m_tgcopy">${ic("send")}<span class="num">${esc(m.tg)}</span></button>` : "";
    const name = m.nick ? `<b>${esc(m.nick)}</b><span class="sm muted"> · ${esc(m.email)}</span>` : esc(m.email);
    if (editing === m.email) return `<li class="editing">${memberForm()}</li>`;
    return `<li><span class="av" aria-hidden="true">${esc((m.nick || m.email)[0].toUpperCase())}</span><span class="who">${name}</span><span class="metas"><span class="c-role">${role}</span><span class="c-tg">${tg}</span></span><span class="ops">${edit}${del}</span></li>`;
  }).join("");
  const head = `<div class="row between" style="flex-wrap:wrap"><div class="row"><h2>${t("nav.admin")}</h2><span class="badge" aria-label="${t("web.admin.count", { n: MEMBERS.length })}">${MEMBERS.length} / 500</span></div></div>`;
  const tags = allTags();
  const bar = tags.length ? `<div class="tagbar row" role="group" aria-label="${t("web.tag.filter")}"><button class="chip" data-act="tag-filter" data-k="" aria-pressed="${tagFilter === null}">${t("web.tag.all")} <span class="num">${MEMBERS.length}</span></button>${tags.map((g) => `<button class="chip" data-act="tag-filter" data-k="${esc(g.name)}" aria-pressed="${tagFilter === g.name}">${ic("tag")}${esc(g.name)} <span class="num">${g.count}</span></button>`).join("")}<button class="btn icon ghost" data-act="tag-manage" aria-label="${t("web.tag.manage")}" data-tip-id="tag_manage">${ic("pencil")}</button></div>` : "";
  return `<h1 class="vh">${t("hd.admin.title")}</h1><section class="group stack" aria-label="${t("nav.admin")}">${head}${bar}<ul class="objlist">${rows}${editing === "new" ? `<li class="editing">${memberForm()}</li>` : editing ? "" : `<li class="addrow"><button class="btn icon ghost" data-act="add-member-start" aria-label="${t("hd.admin.add")}" data-tip-id="add">${ic("plus")}</button></li>`}</ul></section>`;
}

function platformSettingsPage() {
 if (!isAdmin()) return adminPage();
 const test = S.get("env") === "test";
 const origin = test ? "https://googlefi.tail1eafd1.ts.net" : "https://googlefi.panghuli.tech";
 const ro = (label, value, copy, href) => `<div><dt>${t(label)}</dt><dd class="row between">${href ? `<a class="tgtext" href="${esc(href)}" aria-label="${t("web.admin.tg.openbot", { name: esc(value) })}" data-tip-id="hd_m_tg">${ic("send")}<span>${esc(value)}</span></a>` : `<span>${esc(value)}</span>`}${copy ? `<button class="btn icon ghost" data-act="copy-val" data-v="${esc(value)}" aria-label="${t("web.copy")}" data-tip-id="copy">${ic("copy")}</button>` : ""}</dd></div>`;
 const num = (k, label) => `<div class="fld sess"><label for="ss-${k}">${t(label)}</label><span class="row" style="gap:var(--s2)"><input id="ss-${k}" class="inp" type="number" min="1" step="1" inputmode="numeric" data-act="sess" data-k="${k}" value="${SESS[k]}" ${sessErr ? 'aria-invalid="true" aria-describedby="ss-e"' : ""}><span class="muted">${t("web.pset.days")}</span></span></div>`;
 return `<h1 class="vh">${t("nav.admin-settings")}</h1>
  <section class="group stack"><h2>${t("web.pset.login")}</h2><div class="sessrow">${num("idle", "web.pset.idle")}${num("max", "web.pset.max")}</div>${sessErr ? `<p class="err sm row" id="ss-e" role="alert" style="color:var(--bad);gap:var(--s1)">${ic("alert")}${sessErr}</p>` : ""}</section>
  <section class="group stack"><h2>${t("web.pset.deploy")}</h2><dl class="platform-config">${ro("web.platform.origin", origin, true)}${ro("web.platform.environment", t(test ? "web.platform.test" : "web.platform.prod"))}${ro("web.pset.callback", origin + "/api/auth/callback/google", true)}${ro("web.platform.bot", "@" + OFFICIAL_BOT, true, "tg://resolve?domain=" + OFFICIAL_BOT)}</dl><p class="sm muted row" style="gap:var(--s2)">${ic("lock")}${t("web.platform.config")}</p></section>`;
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
  app.innerHTML = shell({ hosting: hostingPage, admin: adminPage, "admin-settings": platformSettingsPage, pair: pairPage }[r]());
  document.title = `${t({ hosting: "nav.hosting", admin: "nav.admin", "admin-settings": "nav.admin-settings", pair: "hd.pair.title" }[r])} · ${t("app")}`;
  if (r === "admin" && editing) app.querySelector("#mf-" + (editing === "new" ? "email" : "nick"))?.focus();
};
window.addEventListener("hashchange", () => window.render());
matchMedia("(max-width: 760px)").addEventListener("change", () => window.render());
document.addEventListener("proto:state", () => window.render());

function confirmDialog(title, body, go, onOk, cls = "danger") {
  const d = openDialog(`<form method="dialog" class="stack"><h2>${title}</h2><p class="muted">${body}</p><div class="row" style="justify-content:flex-end"><button class="btn" value="cancel" autofocus>${t("cancel")}</button><button class="btn ${cls}" value="ok">${go}</button></div></form>`);
  d.querySelector("form").addEventListener("submit", (e) => { if (e.submitter?.value === "ok") setTimeout(onOk, 0); });
}
function grabDraft() {
  const f = app.querySelector("form.memrow"); if (!f) return;
  const m = editing === "new" ? null : MEMBERS.find((x) => x.email === editing);
  memberDraft = { ...memberDraft, email: f.querySelector("#mf-email").value, nick: f.querySelector("#mf-nick").value, tg: f.querySelector("#mf-tg").value, tags: memberDraft.tags ?? [...(m?.tags || [])] };
}
function addTag(raw) {
  const name = raw.trim().replace(/^#/, ""); if (!name) return true;
  grabDraft(); memberErr = {};
  if ([...name].length > TAG_LEN) memberErr.tags = t("web.tag.long", { n: TAG_LEN });
  else if (memberDraft.tags.includes(name)) memberErr.tags = t("web.tag.dup");
  else if (memberDraft.tags.length >= MAX_TAGS) memberErr.tags = t("web.tag.max", { n: MAX_TAGS });
  else memberDraft.tags = [...memberDraft.tags, name];
  window.render(); app.querySelector("#mf-tagin")?.focus(); return !memberErr.tags;
}
function commitRowTag(raw, keepOpen) {
  const m = MEMBERS.find((x) => x.email === tagAdding); const name = raw.trim().replace(/^#/, "");
  if (!m || !name) { tagAdding = null; window.render(); return; }
  const bad = [...name].length > TAG_LEN ? t("web.tag.long", { n: TAG_LEN }) : m.tags.includes(name) ? t("web.tag.dup") : m.tags.length >= MAX_TAGS ? t("web.tag.max", { n: MAX_TAGS }) : "";
  if (bad) { toastMsg(bad, null, "bad"); } else m.tags.push(name);
  if (!keepOpen || m.tags.length >= MAX_TAGS) tagAdding = null;
  skipBlur = true; window.render(); setTimeout(() => { skipBlur = false; }, 0); app.querySelector("#rt-in")?.focus();
}
app.addEventListener("focusout", (e) => { if (e.target.id === "rt-in" && !skipBlur && tagAdding) commitRowTag(e.target.value, false); });
app.addEventListener("keydown", (e) => {
  if (e.target.id === "rt-in") {
    if (e.key === "Enter" || e.key === "," || e.key === "，") { e.preventDefault(); commitRowTag(e.target.value, true); }
    else if (e.key === "Escape") { e.preventDefault(); skipBlur = true; tagAdding = null; window.render(); setTimeout(() => { skipBlur = false; }, 0); }
    return;
  }
  if (e.target.id !== "mf-tagin") return;
  if (e.key === "Enter" || e.key === "," || e.key === "，") { e.preventDefault(); addTag(e.target.value); }
  else if (e.key === "Backspace" && !e.target.value) { grabDraft(); if (memberDraft.tags.length) { memberDraft.tags = memberDraft.tags.slice(0, -1); window.render(); app.querySelector("#mf-tagin")?.focus(); } }
});
function manageTags() {
  const body = () => { const ts = allTags(); return `<h2>${t("web.tag.manage")}</h2>${ts.length ? `<ul class="objlist tagmgr">${ts.map((g) => `<li><span class="who"><input class="inp" maxlength="${TAG_LEN}" value="${esc(g.name)}" data-old="${esc(g.name)}" aria-label="${t("web.tag.rename")} ${esc(g.name)}"></span><span class="metas sm muted">${t("web.tag.count", { n: g.count })}</span><span class="ops"><button type="button" class="btn icon ghost" data-del="${esc(g.name)}" aria-label="${t("web.tag.del")} ${esc(g.name)}" data-tip-id="del">${ic("trash")}</button></span></li>`).join("")}</ul>` : `<p class="muted">${t("web.tag.none")}</p>`}<p class="err sm row" id="tm-e" role="alert" style="color:var(--bad);gap:var(--s1)" hidden></p><div class="row" style="justify-content:flex-end"><button class="btn primary" data-close>${t("close")}</button></div>`; };
  const d = openDialog(body(), () => window.render(), { cls: "w480" });
  const paint = () => { d.innerHTML = body(); d.querySelector("[data-close]")?.addEventListener("click", () => d.close()); };
  d.querySelector("[data-close]")?.addEventListener("click", () => d.close());
  d.addEventListener("change", (e) => {
    const i = e.target.closest("input[data-old]"); if (!i) return;
    const next = i.value.trim().replace(/^#/, ""), old = i.dataset.old, err = d.querySelector("#tm-e");
    if (!next || next === old) { i.value = old; return; }
    if ([...next].length > TAG_LEN || allTags().some((g) => g.name === next)) { err.hidden = false; err.innerHTML = ic("alert") + t(allTags().some((g) => g.name === next) ? "web.tag.dup" : "web.tag.long", { n: TAG_LEN }); i.value = old; return; }
    MEMBERS.forEach((m) => { m.tags = (m.tags || []).map((g) => (g === old ? next : g)); if (tagFilter === old) tagFilter = next; }); paint();
  });
  d.addEventListener("click", (e) => {
    const b = e.target.closest("[data-del]"); if (!b) return; const g = b.dataset.del, n = allTags().find((x) => x.name === g)?.count ?? 0;
    confirmDialog(t("web.tag.del.t", { name: esc(g) }), t("web.tag.del.b", { n }), t("web.tag.del.go"), () => { MEMBERS.forEach((m) => { m.tags = (m.tags || []).filter((x) => x !== g); }); if (tagFilter === g) tagFilter = null; window.render(); }, "danger");
  });
}
app.addEventListener("click", (e) => {
  const el = e.target.closest("[data-act]"); if (!el || el.getAttribute("aria-disabled") === "true") return;
  const a = el.dataset.act;
  if (a === "web-retry") S.set({ data: "ready" });
  else if (a === "logout") { closeMenus(); location.href = `site.html?set=theme:${S.get("theme")}`; }
  else if (a === "unpair") { const x = EXTS.find((v) => v.id === el.dataset.k); confirmDialog(t("hd.ext.unpair.t", { name: esc(x.name) }), t("hd.ext.unpair.b"), t("hd.ext.unpair.go"), () => { EXTS = EXTS.filter((v) => v !== x); if (!EXTS.length) S.set({ exts: "0" }); else window.render(); }); }
  else if (a === "row-tag-rm") {
    const m = MEMBERS.find((x) => x.email === el.dataset.k), g = el.dataset.t, idx = m.tags.indexOf(g);
    m.tags.splice(idx, 1); window.render();
    toastMsg(t("web.tag.removed", { name: esc(g) }), () => { if (!m.tags.includes(g)) { m.tags.splice(Math.min(idx, m.tags.length), 0, g); window.render(); } });
  }
  else if (a === "row-tag-add") { tagAdding = el.dataset.k; window.render(); app.querySelector("#rt-in")?.focus(); }
  else if (a === "tag-filter") { tagFilter = el.dataset.k === "" ? null : (tagFilter === el.dataset.k ? null : el.dataset.k); window.render(); }
  else if (a === "tag-rm") { grabDraft(); memberDraft.tags = memberDraft.tags.filter((g) => g !== el.dataset.k); window.render(); app.querySelector("#mf-tagin")?.focus(); }
  else if (a === "tag-manage") manageTags();
  else if (a === "add-member-start") { editing = "new"; memberErr = {}; memberDraft = {}; window.render(); }
  else if (a === "edit-member") { editing = el.dataset.k; memberErr = {}; memberDraft = {}; window.render(); }
  else if (a === "member-cancel") { editing = null; memberErr = {}; memberDraft = {}; window.render(); }
  else if (a === "copy-val") { navigator.clipboard?.writeText(el.dataset.v); toastMsg(t("web.copied")); }
  else if (a === "del-member") { const m = el.dataset.k; confirmDialog(t("hd.admin.del.t", { email: esc(m) }), t("hd.admin.del.b"), t("hd.admin.del.go"), () => { MEMBERS.splice(MEMBERS.findIndex((x) => x.email === m), 1); window.render(); }); }
  else if (a === "pair-yes") { EXTS = [{ id: "x" + Date.now(), name: "MacBook Air · Chrome", sync: 0 }, ...EXTS.filter((x) => x.name !== "MacBook Air · Chrome")]; S.set({ exts: "2" }); S.set({ pairreq: "approved" }); }
  else if (a === "pair-no") S.set({ pairreq: "denied" });
});
app.addEventListener("submit", (e) => {
  if (e.target.dataset.act !== "save-member") return;
  e.preventDefault();
  const q = (id) => e.target.querySelector("#mf-" + id).value.trim();
  const isNew = editing === "new";
  const email = (isNew ? q("email") : editing).toLowerCase(), nick = q("nick"), tg = q("tg");
  const pending = e.target.querySelector("#mf-tagin").value.trim().replace(/^#/, "");
  const tags = [...(memberDraft.tags ?? [...(MEMBERS.find((m) => m.email === email)?.tags || [])])];
  if (pending) { if ([...pending].length > TAG_LEN) { memberErr.tags = t("web.tag.long", { n: TAG_LEN }); } else if (!tags.includes(pending)) { if (tags.length >= MAX_TAGS) memberErr.tags = t("web.tag.max", { n: MAX_TAGS }); else tags.push(pending); } }
  memberDraft = { email, nick, tg, tags }; memberErr = { ...memberErr };
  if (isNew && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) memberErr.email = t("hd.admin.bad");
  else if (isNew && MEMBERS.some((m) => m.email === email)) memberErr.email = t("hd.admin.dup");
  if (tg && !/^\d{5,15}$/.test(tg)) memberErr.tg = t("web.admin.tg.bad");
  if (!Object.keys(memberErr).length) {
    if (isNew) { MEMBERS.push({ email, nick, tg, tags }); toastMsg(t("hd.admin.added", { email })); }
    else Object.assign(MEMBERS.find((m) => m.email === email), { nick, tg, tags });
    editing = null; memberDraft = {};
  }
  window.render();
});
app.addEventListener("change", (e) => {
  if (e.target.dataset.act !== "sess") return;
  const next = { ...SESS, [e.target.dataset.k]: Number(e.target.value) };
  if (!Number.isInteger(next.idle) || !Number.isInteger(next.max) || next.idle < 1 || next.max < 1) sessErr = t("web.pset.bad");
  else if (next.idle > next.max) sessErr = t("web.pset.order");
  else { SESS = next; sessErr = ""; toastMsg(t("web.saved")); }
  window.render();
});

addControls([
  ["role", "当前用户", [["admin", "管理员"], ["member", "普通成员"]]],
  ["bot", "机器人", [["official", "官方机器人"], ["custom", "我的机器人"]]],
  ["exts", "已连接插件", [["2", "2 个"], ["0", "没有"]]],
  ["pairreq", "插件连接请求", [["ok", "有效"], ["expired", "已过期"], ["approved", "已批准"], ["denied", "已拒绝"]]],
  ["data", t("web.state"), [["ready", t("web.state.ready")], ["empty", t("web.state.empty")], ["loading", t("web.state.loading")], ["error", t("web.state.error")]]],
  ["env", "环境", [["prod", "正式"], ["test", "测试"]]]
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
