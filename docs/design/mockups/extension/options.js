const { hasData, contactOf, meOk, isConn, cname, cchips, cardByName, th, ic, ibtn, esc, cardBar, level, levelText, pct, healthBanner, control, flow, noContact, sorted, cards, accounts, D } = P;
const app = document.getElementById("app");
// The extension has no basic settings page: alerts moved to the overview (user, 2026-11-27).
const navRoutes = ["usage", "contacts", "events"];
const routes = [...navRoutes, "faq"];
const route = () => { const r = location.hash.replace("#/", ""); return routes.includes(r) ? r : "usage"; };
const wantsLogin = () => location.hash === "#/login";
const BOT = "my_fi_monitor_bot";
const MAX_ACCOUNTS = 5;
const isWeb = () => S.get("host") === "web";
let chartCard = "all", focusCard = null, collapsed = new Set(), chartAcct = "a1", replacing = false, tokState = "idle", tokenErr = false, tgOpen = false;
let ivValue = "1", ivUnit = "hour", ivError = "", pairing = false, scanned = new Set(), dlg = null;

/* ---------- Helpers ---------- */
const tgOf = (c) => c.name.match(/\btg-([A-Za-z0-9_]{5,32})\b/)?.[1] ?? null;
const accountName = (id) => D.accounts.find((a) => a.id === id).name;
const ago = (n) => (n === 0 ? t("ago.now") : t("ago.min", { n }));
const tgState = () => { const s = S.get("setup"), h = S.get("health"); return s === "done" ? (h === "telegram" ? "error" : "ok") : s === "tg" ? "pending" : "none"; };
const tgLabel = () => ({ none: isWeb() ? t("tg.none.web") : t("tg.none"), pending: t("tg.pending"), error: t("h.telegram.t"), ok: t("tg.ok") })[tgState()];
const tgName = () => (tgState() === "none" ? "Telegram" : `@${BOT}`);
const tgTone = () => ({ none: "", pending: "warn", error: "bad", ok: "ok" })[tgState()];
const tone = (b) => (b ? "tone-ok" : "tone-off");

const hostedLock = () => S.get("host") !== "web" && S.get("hosting") === "on";
const menu = (cls, icon, label, items, tipId, dis = false) => `<span class="menuwrap"><button class="btn icon ghost ${cls} ${dis ? "dis" : ""}" aria-haspopup="menu" aria-expanded="false" data-act="menu" aria-label="${label}" ${dis ? 'aria-disabled="true"' : ""} data-tip-id="${dis ? "hosted" : tipId}">${ic(icon)}</button><div class="menupanel" role="menu" hidden>${items}</div></span>`;
const mitem = (act, k, icon, text) => `<button role="menuitem" data-act="${act}" data-k="${k}">${ic(icon)}<span>${text}</span></button>`;
const mradio = (act, k, on, text, v) => `<button role="menuitemradio" aria-checked="${on}" data-act="${act}" data-k="${k}" data-v="${v}">${on ? ic("check") : ""}<span>${text}</span></button>`;
const msep = `<div class="menusep" role="separator"></div>`;

function loginMenu(a, bad) {
  const label = bad ? t("login.bad") : t("login.ok");
  const auto = isWeb() ? "" : msep + mradio("autologin-set", a.id, !a.autologin, `${t("login.auto")}${t("p.k")}${t("scan.off")}`, 0) + mradio("autologin-set", a.id, a.autologin, `${t("login.auto")}${t("p.k")}${t("login.on")}`, 1);
  // State is shown by icon color only, no text (user, 2026-11-27): green shield signed in, red shield expired; when expired one click signs in again instead of hiding it in a menu.
  const dis = hostedLock();
  if (bad) return `<button class="btn icon ghost tone-bad ${dis ? "dis" : ""}" data-act="relogin" data-k="${a.id}" aria-label="${label}" ${dis ? 'aria-disabled="true"' : ""} data-tip-id="${dis ? "hosted" : "login_bad"}">${ic("shieldalert")}</button>`;
  return menu("tone-ok", "shieldcheck", label, mitem("relogin", a.id, "shieldcheck", t("set.s1.redo")) + auto, "login_ok", dis);
}
// Update-now sits on each account row because accounts are collected separately (user removed the header one, 2026-11-27); the last update time is only in the tooltip.
// Modeled on Grafana's refresh picker: update now on the left, auto-update interval on the right, only the chevron when off (user, 2026-11-27).
const UPD = [["off", "", "upd.off"], ["15m", "15m", "upd.15m"], ["30m", "30m", "upd.30m"], ["1h", "1h", "upd.1h"], ["6h", "6h", "upd.6h"]];
function updBtn(a, i) {
  // Still usable when hosted: updating and interval changes are run by the server (two-way sync, user, 2026-11-27).
  const busy = S.get("busy") === "1", cur = a.upd ?? (i === 0 ? "1h" : "off"), dis = false;
  const when = t("acct.last", { t: ago(i === 0 ? 0 : 5) });
  const short = UPD.find((x) => x[0] === cur)[1];
  const items = UPD.map(([v, , k]) => `<button role="menuitemradio" aria-checked="${cur === v}" data-act="upd-set" data-k="${a.id}" data-v="${v}">${cur === v ? ic("check") : ""}<span>${t(k)}</span></button>`).join("");
  const now = `<button class="btn icon ghost" data-act="update" data-k="${a.id}" aria-label="${t("pop.update")} ${esc(a.name)}${t("p.c")}${when}" data-tip-id="acct_update" data-tip-v="${when}" ${dis ? 'aria-disabled="true"' : ""} ${busy ? "disabled" : ""}>${busy ? '<span class="spin"></span>' : ic("refresh")}</button>`;
  const pick = `<span class="menuwrap"><button class="btn ghost updsel ${cur === "off" ? "" : "on"}" aria-haspopup="menu" aria-expanded="false" data-act="menu" aria-label="${t("upd.auto")}${t("p.k")}${t(UPD.find((x) => x[0] === cur)[2])}" ${dis ? 'aria-disabled="true"' : ""} data-tip-id="${dis ? "hosted" : cur === "off" ? "upd_auto_off" : "upd_auto_on"}" data-tip-v="${t(UPD.find((x) => x[0] === cur)[2])}">${short ? `<span>${short}</span>` : ""}${ic("chevron")}</button><div class="menupanel" role="menu" hidden>${items}</div></span>`;
  return `<span class="updgroup ${dis ? "dis" : ""}">${now}${pick}</span>`;
}

const THEME_ICON = { system: "monitor", light: "sun", dark: "moon" };
function themeMenu() {
  const cur = S.get("theme"), name = t("set.theme." + cur);
  const items = ["system", "light", "dark"].map((v) => `<button role="menuitemradio" aria-checked="${cur === v}" data-act="theme-set" data-v="${v}" class="mi">${ic(THEME_ICON[v])}<span>${t("set.theme." + v)}</span>${cur === v ? ic("check").replace("<svg ", '<svg data-ck="1" ') : ""}</button>`).join("");
  return menu("tone-off themebtn", THEME_ICON[cur], t("set.appearance"), items, "theme_" + cur);
}
// Language names are shown in their own language so people can find theirs from either UI.
function langMenu() {
  const cur = S.get("lang");
  const items = ["auto", "zh", "en"].map((v) => `<button role="menuitemradio" aria-checked="${cur === v}" data-act="lang-set" data-v="${v}" class="mi noic"><span>${t("lang." + v)}</span>${cur === v ? ic("check").replace("<svg ", '<svg data-ck="1" ') : ""}</button>`).join("");
  return menu("tone-off langbtn", "languages", t("lang"), items, "lang_" + cur);
}
function recMark(c, a) {
  const h = tgOf(c);
  if (!a.recog || !h) return "";
  const ct = contactOf(c);
  if (ct && (c.role !== "main" || ct.tg === h)) return `<span class="rec ok" role="img" aria-label="${t("rec.in")}" data-tip-id="rec_ok">${ic("usercheck")}</span>`;
  if (!ct && c.role !== "main") { const l = t("rec.new", { tg: `tg-${h}` }); return `<button class="btn icon ghost rec" data-act="add-tg" data-k="${c.id}" aria-label="${l}" data-tip-id="rec_add">${ic("userplus")}</button>`; }
  return "";
}

const needsAttention = (k) => (k === "usage" ? S.get("health") === "login" || (hasData() && S.get("health") === "collect") : k === "settings" ? tgState() !== "ok" : false);
// The web shares the extension's header and navigation; sign-out is its only addition.
const LOGOUT_ICON = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/></svg>';
function shell(body) {
  const r = route();
  return `<header class="page-head row between"><div class="row"><span class="brand-icon" aria-hidden="true">◉</span><strong style="font-size:var(--t-lg)">${t("app")}</strong><span class="muted sm">0.1.0</span></div><div class="row hbtns"><span class="muted sm hide-sm">${t("demo")}</span>${langMenu()}${themeMenu()}${isWeb() ? `<button class="btn icon ghost" aria-label="${t("logout")}" title="${t("logout")}">${LOGOUT_ICON}</button>` : ""}</div></header>
  <div class="layout"><nav class="nav" aria-label="${t("nav.main")}">${[...navRoutes, "faq"].map((k) => `<a class="tab" href="#/${k}" ${r === k ? 'aria-current="page"' : ""}>${t("nav." + k)}${k !== "faq" && needsAttention(k) ? `<span class="dot" role="img" aria-label="${t("set.status.fixed")}"></span>` : ""}</a>`).join("")}</nav><main class="main" id="main">${body}</main></div>`;
}

// Both surfaces share one overview toolbar. In the extension the switch means "let my server collect";
// on the web (the server itself) it means "serve connected extensions".
const webHostSwitch = () => {
  if (!isWeb()) return "";
  const on = S.get("hosting") === "on";
  return `<div class="row hostquick"><button type="button" role="switch" class="sw" id="hq" data-web-host aria-checked="${on}" aria-labelledby="hq-l" data-tip-id="${on ? "host_sw_on" : "host_sw_off"}"><i></i></button><label id="hq-l" for="hq" class="sm">${t("set.hosting")}</label></div>`;
};
function webHostDialog() {
  if (S.get("hosting") !== "on") {
    const d = openDialog(`<form method="dialog" class="stack"><h2>${t("host.on")}</h2><p class="muted sm">${t("web.host.on.b")}</p><div class="field"><label class="sm" for="wa">${t("web.host.url")}</label><input id="wa" class="inp" readonly value="https://fi.example.net" style="width:100%"></div><button type="button" class="link sm" data-demo-pair style="width:fit-content">${t("web.host.demo")}</button><div class="row" style="justify-content:flex-end"><button class="btn" value="cancel">${t("close")}</button></div></form>`);
    d.querySelector("[data-demo-pair]").addEventListener("click", () => { d.close(); S.set({ hosting: "on" }); render(); });
    return;
  }
  const d = openDialog(`<form method="dialog" class="stack"><h2>${t("web.host.off.t")}</h2><p class="muted sm">${t("web.host.off.b")}</p>${[t("web.host.dev1"), t("web.host.dev2")].map((n) => `<div class="row between"><span>${n}</span><button type="button" class="btn sm32">${t("web.host.unpair")}</button></div>`).join("")}<div class="row" style="justify-content:flex-end"><button class="btn" value="cancel" autofocus>${t("cancel")}</button><button class="btn primary" value="ok">${t("web.host.off.go")}</button></div></form>`);
  d.querySelector("form").addEventListener("submit", (e) => { if (e.submitter?.value === "ok") setTimeout(() => { S.set({ hosting: "off" }); render(); }, 0); });
}
document.addEventListener("click", (e) => { if (e.target.closest("[data-web-host]")) webHostDialog(); });

/* ---------- Overview ---------- */
const ICON = { ok: "", warn: "▲ ", bad: "▲ " };
const unavailable = (c) => S.get("health") === "collect" && c.id === "c";

function contactCell(c) {
  const main = c.role === "main";
  const opts = [...D.contacts].sort((x, y) => Number(!!y.isMain) - Number(!!x.isMain));
  const empty = !c.contact;
  return `<select class="ctsel ${empty ? "warn" : ""}" data-act="set-contact" data-k="${c.id}" aria-label="${t("card.contact")} ${esc(c.name)}" ${empty ? `title="${t("card.nocontact")}"` : ""}>${opts.map((x) => `<option value="${x.key}" ${x.key === c.contact ? "selected" : ""} ${main && !isConn(x) ? `disabled title="${t("contact.needTg")}"` : ""}>${esc(x.name)}${main && !isConn(x) ? t("p.paren", { x: t("contact.needTg") }) : ""}</option>`).join("")}${main ? "" : `<option value="" ${empty ? "selected" : ""}>${t("card.nocontact")}</option>`}</select>`;
}
const bellBtn = (c) => {
  const on = c.alerts !== false, tip = t(on ? "card.alerts.on" : "card.alerts.off");
  return `<button class="btn icon ghost bellbtn ${on ? "tone-ok" : "off"}" data-act="toggle-alert" data-k="${c.id}" aria-pressed="${on}" aria-label="${t("card.alerts")}" data-tip-id="${on ? "alert_on" : "alert_off"}">${ic(on ? "bell" : "belloff")}</button>`;
};
function connCell(c) {
  if (c.role === "main") return "";
  return `<button class="btn icon ghost conn" data-act="dc" data-k="${c.id}" aria-label="${t("conn.go")} ${esc(c.name)}" data-tip-id="conn_on">${ic("plug")}</button>`;
}
function periodBar(a, cs) {
  const used = cs.reduce((s, c) => s + c.used, 0), limit = a.plan ?? cs.reduce((s, c) => s + c.limit, 0);
  const p = limit ? Math.round((used / limit) * 100) : 0, w = Math.min(p, 100);
  const range = `${dayLabel(a, 0)}–${dayLabel(a, a.cycle.days - 1)}`;
  const label = t("pbar.aria", { used: f2(used), limit, p, n: a.cycle.daysLeft });
  const html = `<b class="num">${f2(used)} / ${limit} GB${t("p.paren", { x: `${p}%` })}</b><span class="row ptip">${ic("calendar")}${range}<span aria-hidden="true">·</span>${ic("hourglass")}${t("acct.days", { n: a.cycle.daysLeft })}</span>`;
  return `<span class="pbar" tabindex="0" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${w}" aria-label="${esc(label)}" data-tip-id="period_bar" data-tip-click="1" data-tip-html="${esc(html)}"><span class="bar pb"><i style="width:${w}%;--warn:90%;background-size:${w > 0 ? 10000 / w : 100}% 100%"></i><b class="tick" style="left:90%" aria-hidden="true"></b></span></span>`;
}
function acctGroup(a, i) {
  const open = !collapsed.has(a.id), tid = `tbl-${a.id}`;
  const cs = sorted(a.id), loginBad = S.get("health") === "login" && i === 0;
  const busy = S.get("busy") === "1";
  const nameBlock = `<span class="row" style="gap:var(--s1)"><h2>${esc(a.name)}</h2>${ibtn("pencil", `${t("acct.rename")} ${esc(a.name)}`, "rename-start", `data-k="${a.id}"`, "ghost faint dim")}</span>`;
  const fold = `<button class="btn icon ghost" data-act="fold" data-k="${a.id}" aria-expanded="${open}" aria-controls="${tid}" aria-label="${open ? t("fold") : t("unfold")} ${esc(a.name)}" title="${open ? t("fold") : t("unfold")}"><span class="chev ${open ? "" : "shut"}">${ic("chevron")}</span></button>`;
  // The card count is clickable and rescans this account's cards (user, 2026-11-27).
  const cnt = `<button class="btn ghost meta cntbtn" data-act="rescan" data-k="${a.id}" aria-label="${t("pop.cards", { n: cs.length })}${t("p.c")}${t("scan.now")}" data-tip-id="cards_n" data-tip-v="${cs.length}">${ic("sim")}${cs.length}</button>`;
  const icons = `<div class="row hi" style="gap:var(--s1)">${loginMenu(a, loginBad)}<button class="btn icon ghost ${tone(a.recog)}" data-act="toggle-rec" data-k="${a.id}" aria-pressed="${a.recog}" aria-label="${t("rec.label")}${t("p.k")}${a.recog ? t("rec.on") : t("rec.off")}" data-tip-id="${a.recog ? "rec_on" : "rec_off"}">${ic("scanface")}</button>${updBtn(a, i)}${ibtn("trash", `${t("acct.del")} ${esc(a.name)}`, "acct-del", `data-k="${a.id}"`, "ghost")}</div>`;
  const head = `<div class="ghead ha"><div class="row hn">${fold}<span class="acct-dot dotc" role="img" data-tip-id="acct" aria-label="${esc(a.name)}" style="--acct:var(--acct-${i + 1})"></span>${nameBlock}${cnt}</div><div class="hc">${periodBar(a, cards(a.id))}</div>${icons}</div>`;
  const rows = cs.map((c) => `<tr data-card="${c.id}"><td class="nm"><button class="cardlink" data-act="edit-card" data-k="${c.id}" aria-label="${t("edit")} ${esc(c.name)}"><b>${cname(c)}</b></button>${unavailable(c) ? `<span class="warnic" role="img" aria-label="${t("card.unavail")}" data-tip-id="unavail">${ic("alert")}</span>` : ""}${recMark(c, a)}</td>
    <td><div class="row between sm num"><span>${c.used.toFixed(2)} / ${c.limit} GB</span><span class="muted">${pct(c)}%</span></div>${cardBar(c)}${unavailable(c) ? `<p class="sm muted">${t("card.unavail.why")}</p>` : ""}</td>
    <td class="hide-sm">${contactCell(c)}</td><td class="cn"><span class="cg">${bellBtn(c)}${connCell(c) || '<span class="cslot"></span>'}</span></td></tr>`).join("");
  return `<section class="group stack" aria-label="${esc(a.name)}">${head}<div id="${tid}" ${open ? "" : "hidden"} style="overflow-x:auto"><table class="table cards nohead"><thead><tr>${th("smartphone", t("th.card"), 'class="c-card"', "", true)}${th("gauge", t("th.usage"), 'class="c-use"')}${th("user", t("th.contact"), 'class="hide-sm c-ct"')}${th("wrench", t("th.actions"), 'class="c-cn" style="text-align:center"')}</tr></thead><tbody>${rows}</tbody></table></div></section>`;
}
function ignoredList() {
  const ign = D.cards.filter((c) => D.removed.includes(c.id) && accounts().some((a) => a.id === c.acct));
  if (!ign.length) return "";
  return `<p class="sm muted row" style="flex-wrap:wrap;gap:var(--s1) var(--s3)">${t("card.ignored", { n: ign.length })}${t("p.k")}${ign.map((c) => `<span class="row" style="gap:var(--s1)">${esc(c.name)}${ibtn("undo", `${t("card.restore")} ${esc(c.name)}`, "restore", `data-k="${c.id}"`)}</span>`).join("")}</p>`;
}
const DASH = ["", "7 4", "2 4", "9 4 2 4", "", "7 4"];
const f2 = (v) => v.toFixed(2);
function chartModel(a) {
  const cs = cards(a.id), n = a.cycle.elapsed, days = a.cycle.days;
  const total = Array.from({ length: n }, (_, i) => cs.reduce((s, c) => s + (D.daily[c.id]?.[i] ?? 0), 0));
  const all = [{ id: "total", name: t("chart.total"), color: "var(--fg)", width: 3, dash: "", vals: total }, ...cs.map((c) => ({ id: c.id, name: c.name, color: `var(--sim-${(D.cards.indexOf(c) % 6) + 1})`, width: 1.75, dash: DASH[D.cards.indexOf(c) % 6], vals: D.daily[c.id] ?? [] }))];
  const sel = chartCard !== "all" && cs.some((c) => c.id === chartCard) ? chartCard : "all";
  const series = sel === "all" ? all : all.filter((x) => x.id === sel).map((x) => ({ ...x, width: 2.5 }));
  const max = Math.max(0.01, ...series.flatMap((x) => x.vals));
  const step = [0.5, 1, 2, 5, 10].find((s) => max / s <= (narrow() ? 2 : 4)) ?? 10;
  const ymax = Math.ceil(max / step) * step;
  return { series, n, days, ymax, step };
}
const dayLabel = (a, i) => { const d = new Date(2026, a.cycle.start[0] - 1, a.cycle.start[1] + i); return `${d.getMonth() + 1}/${d.getDate()}`; };
const narrow = () => innerWidth <= 760;
let chartW = 640;
let CH = { w: 640, h: 224, l: 60, r: 12, t: 12, b: 28 };
const CHW = CH, CHN = CH;
const sample = (s, w = 16) => `<svg width="${w}" height="8" viewBox="0 0 ${w} 8" aria-hidden="true"><line x1="1" y1="4" x2="${w - 1}" y2="4" stroke="${s.color}" stroke-width="${s.width}" ${s.dash ? `stroke-dasharray="${s.dash}"` : ""} stroke-linecap="round"/></svg>`;
const chartGeom = (m) => { const pw = CH.w - CH.l - CH.r, ph = CH.h - CH.t - CH.b; return { pw, ph, x: (i) => CH.l + (pw * i) / (m.days - 1), y: (v) => CH.t + ph * (1 - v / m.ymax) }; };
function dailyChart(ca, accts) {
  const m = chartModel(ca), { ph, x, y } = chartGeom(m);
  const yt = Array.from({ length: Math.round(m.ymax / m.step) + 1 }, (_, i) => i * m.step);
  const xs = narrow() ? Math.ceil(m.days / 4) : 5;
  const xt = Array.from({ length: Math.ceil(m.days / xs) }, (_, i) => i * xs);
  const pts = (s) => s.vals.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
  const lines = [...m.series].reverse().map((s) => `<polyline class="ln" data-s="${s.id}" fill="none" stroke="${s.color}" style="--w:${s.width}" ${s.dash ? `stroke-dasharray="${s.dash}"` : ""} stroke-linejoin="round" stroke-linecap="round" points="${pts(s)}"/><circle cx="${x(s.vals.length - 1).toFixed(1)}" cy="${y(s.vals[s.vals.length - 1]).toFixed(1)}" r="${s.id === "total" ? 3.5 : 2.5}" fill="${s.color}" class="end" data-s="${s.id}"/>`).join("");
  const total = m.series[0].vals.reduce((s, v) => s + v, 0);
  const table = `<table class="sr"><caption>${t("usage.daily")} ${esc(ca.name)}</caption><thead><tr><th>${t("chart.date")}</th>${m.series.map((s) => `<th>${esc(s.name)}</th>`).join("")}</tr></thead><tbody>${Array.from({ length: m.n }, (_, i) => `<tr><td>${dayLabel(ca, i)}</td>${m.series.map((s) => `<td>${f2(s.vals[i])}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
  return `<section class="group stack" aria-label="${t("usage.daily")}"><div class="row between chart-head" style="flex-wrap:wrap"><h2 title="${t("usage.dailyNote")}">${t("usage.daily")}</h2><div class="row chartsel"><span class="row selwrap selbox"><span class="acct-dot" data-tip-id="chart_acct" style="--acct:var(--acct-${accts.findIndex((a) => a.id === ca.id) + 1})" aria-hidden="true">●</span><select class="ctsel" data-act="chart-acct" aria-label="${t("acct.label")}" ${accts.length < 2 ? "disabled" : ""}>${accts.map((a) => `<option value="${a.id}" ${a.id === ca.id ? "selected" : ""}>${esc(a.name)}</option>`).join("")}</select></span><span class="row selwrap selbox"><span class="selic" data-tip-id="chart_card" style="--sim:${chartCard !== "all" && cards(ca.id).some((c) => c.id === chartCard) ? `var(--sim-${(D.cards.findIndex((c) => c.id === chartCard) % 6) + 1})` : "var(--fg-2)"}" aria-hidden="true">${ic("sim")}</span><select class="ctsel" data-act="chart-card" aria-label="${t("th.card")}"><option value="all">${t("chart.all")}</option>${cards(ca.id).map((c) => `<option value="${c.id}" ${c.id === chartCard ? "selected" : ""}>${esc(c.name)}</option>`).join("")}</select></span></div></div>
  <div class="chartwrap" data-acct="${ca.id}" tabindex="0" role="group" aria-label="${t("usage.daily")} ${esc(ca.name)}${t("p.c")}${t("chart.total")} ${f2(total)} GB${t("p.s")}${t("chart.kbd")}"><svg class="chart" viewBox="0 0 ${CH.w} ${CH.h}" aria-hidden="true" style="width:100%;height:auto"><g class="grid">${yt.map((v) => `<line x1="${CH.l}" x2="${CH.w - CH.r}" y1="${y(v)}" y2="${y(v)}" stroke="var(--line)"/><text x="${CH.l - 6}" y="${y(v) + 4}" text-anchor="end" fill="var(--fg-2)" font-size="11">${f2(v)}${v === m.ymax ? " GB" : ""}</text>`).join("")}${xt.map((i) => `<text x="${x(i)}" y="${CH.h - 8}" text-anchor="middle" fill="var(--fg-2)" font-size="11">${dayLabel(ca, i)}</text>`).join("")}</g>${lines}<line class="guide" y1="${CH.t}" y2="${CH.t + ph}" stroke="var(--fg-2)" stroke-dasharray="3 3" visibility="hidden"/></svg><div class="ctip" role="status" aria-live="polite" hidden></div>${table}</div></section>`;
}
/* Hover: find the nearest date, then the line closest vertically to the pointer (about 10px hit area); keyboard uses left/right for dates and up/down for lines. */
function showTip(wrap, i, sid) {
  const svg = wrap.querySelector("svg"), tip = wrap.querySelector(".ctip"), guide = svg.querySelector(".guide");
  const a = D.accounts.find((x) => x.id === wrap.dataset.acct), m = chartModel(a), { x } = chartGeom(m);
  const r = svg.getBoundingClientRect(), gx = x(i);
  guide.setAttribute("x1", gx); guide.setAttribute("x2", gx); guide.setAttribute("visibility", "visible");
  svg.classList.add("hov");
  svg.querySelectorAll(".ln, .end").forEach((n) => n.classList.toggle("on", n.dataset.s === sid));
  const order = [m.series.find((s) => s.id === sid), ...m.series.filter((s) => s.id !== sid)];
  tip.innerHTML = `<b>${dayLabel(a, i)}</b>` + order.map((s, k) => `<div class="trow ${k === 0 ? "first" : ""}">${sample(s)}<span>${esc(s.name)}</span><span class="num">${f2(s.vals[i])} GB</span></div>`).join("");
  tip.hidden = false;
  const left = (gx / CH.w) * r.width, flip = left > r.width * 0.6;
  tip.style.left = `${flip ? left - tip.offsetWidth - 12 : left + 12}px`;
}
function hideTip(wrap) {
  const svg = wrap.querySelector("svg");
  wrap.querySelector(".ctip").hidden = true;
  svg.querySelector(".guide").setAttribute("visibility", "hidden");
  svg.classList.remove("hov");
  svg.querySelectorAll(".on").forEach((n) => n.classList.remove("on"));
}
function chartHover(e) {
  const wrap = e.target.closest(".chartwrap"); if (!wrap) return;
  const svg = wrap.querySelector("svg"), a = D.accounts.find((x) => x.id === wrap.dataset.acct), m = chartModel(a), { pw, x, y } = chartGeom(m);
  const r = svg.getBoundingClientRect(), k = CH.w / r.width;
  const px = (e.clientX - r.left) * k, py = (e.clientY - r.top) * k;
  const fi = (px - CH.l) / (pw / (m.days - 1));
  if (fi < -0.5 || fi > m.n - 0.5) { hideTip(wrap); return; }
  const i = Math.min(m.n - 1, Math.max(0, Math.round(fi)));
  let best = null, dist = 10 * k;
  for (const s of m.series) {
    const j = Math.min(m.n - 2, Math.max(0, Math.floor(fi))), t0 = Math.min(1, Math.max(0, fi - j));
    const yy = m.n === 1 ? y(s.vals[0]) : y(s.vals[j] + (s.vals[j + 1] - s.vals[j]) * t0);
    const dd = Math.abs(py - yy);
    if (dd < dist) { dist = dd; best = s.id; }
  }
  if (!best) { hideTip(wrap); return; }
  wrap.dataset.i = i; wrap.dataset.s = best;
  showTip(wrap, i, best);
}
function chartKey(e) {
  const wrap = e.target.closest(".chartwrap"); if (!wrap || !["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Escape"].includes(e.key)) return;
  e.preventDefault();
  if (e.key === "Escape") { hideTip(wrap); return; }
  const a = D.accounts.find((x) => x.id === wrap.dataset.acct), m = chartModel(a);
  let i = Number(wrap.dataset.i ?? m.n - 1), si = m.series.findIndex((s) => s.id === (wrap.dataset.s ?? "total"));
  if (e.key === "ArrowLeft") i = Math.max(0, i - 1);
  if (e.key === "ArrowRight") i = Math.min(m.n - 1, i + 1);
  if (e.key === "ArrowUp") si = (si + 1) % m.series.length;
  if (e.key === "ArrowDown") si = (si - 1 + m.series.length) % m.series.length;
  wrap.dataset.i = i; wrap.dataset.s = m.series[si].id;
  showTip(wrap, i, m.series[si].id);
}
function usage() {
  const busy = S.get("busy");
  const addBtn = `<button class="btn" data-act="add-acct" ${busy === "2" || accounts().length >= MAX_ACCOUNTS ? "disabled" : ""}>${ic("plus")}<span>${t("usage.addAcct")}</span></button>`;
  if (!hasData()) {
    const s = S.get("setup");
    const state = s === "checking" ? `<span class="row" role="status"><span class="spin"></span>${t("set.s1.checking")}</span>` : s === "waiting" ? `<span class="row" role="status"><span class="spin"></span>${t("set.s1.waiting")}</span>` : s === "scanning" ? `<span class="row" role="status"><span class="spin"></span>${t("set.s2.scanning")}</span>` : s === "failed" ? `<div class="banner" role="alert"><span aria-hidden="true">!</span><p class="grow" style="color:var(--fg)">${t("set.s1.failed")}</p></div>` : "";
    return `<div class="row between" style="justify-content:flex-end"><h1 class="vh">${t("usage.title")}</h1><div class="row hleft">${webHostSwitch()}${alertChip()}</div>${addBtn}</div><section class="group empty"><h2>${t("usage.empty.t")}</h2>${state}${["fresh", "failed"].includes(s) ? `<button class="btn primary" data-act="ext-login">${t("pop.fresh.cta")}</button>` : ""}${s === "unreadable" ? `<p>${t("pop.unreadable")}</p><button class="btn primary" data-act="redetect">${t("pop.retry")}</button>` : ""}</section>`;
  }
  const worst = sorted().find((c) => level(c) !== "ok");
  const nc = noContact();
  const accts = accounts();
  const ca = accts.find((a) => a.id === chartAcct) ?? accts[0];
  return `<div class="row between" style="flex-wrap:wrap;justify-content:flex-end"><h1 class="vh">${t("usage.title")}</h1><div class="row hleft">${webHostSwitch()}${alertChip()}</div>
    <div class="row">${hostedLock() ? `<span class="meta" role="img" data-tip-id="hosted" aria-label="${t("tip.hosted")}">${ic("server")}</span>` : ""}${busy === "2" ? `<span class="row sm muted" role="status"><span class="spin"></span>${t("acct.waiting")}</span>` : ""}${addBtn}</div></div>
  ${healthBanner()}
  ${worst || nc.length || S.get("health") === "ok" ? `<section class="group row" style="flex-wrap:wrap;gap:var(--s3)" aria-label="${t("status")}">${worst ? `<span class="badge ${level(worst)}">${ICON[level(worst)]}${t("usage.warn", { name: esc(worst.name), p: pct(worst) })}</span>` : S.get("health") === "ok" ? `<span class="badge ok">✓ ${t("usage.ok")}</span>` : ""}${nc.length ? `<span class="badge warn"><span tabindex="0" data-tip-id="no_contact">${t("usage.nocontact", { n: nc.length })}</span><a class="link badgeplus" href="#/contacts" aria-label="${t("pop.nocontact.cta")}" data-tip-id="go_add">${ic("plus")}</a></span>` : ""}</section>` : ""}
  ${accts.map((a, i) => acctGroup(a, i)).join("")}
  ${dailyChart(ca, accts)}
  ${ignoredList()}`;
}

/* ---------- Contacts ---------- */
const cardsOf = (ct) => cards().filter((x) => x.contact === ct.key).map((x) => x.name);
function contacts() {
  const rows = D.contacts.map((c) => {
    const hov = S.get("edit") === "hover";
    const ok = isConn(c), un = c.tg ? `@${esc(c.tg)}` : "—";
    const tgCell = (c.tg ? `<a class="${ok ? "tglink" : "tgplain"}" href="https://t.me/${encodeURIComponent(c.tg)}" target="_blank" rel="noreferrer" title="${t("contacts.openChat")}">${un}</a>` : ok ? "—" : "") + (!ok ? `<button class="btn icon ghost" data-act="${c.isMain ? "confirm-me" : "invite"}" data-k="${c.key}" aria-label="${c.isMain ? t("contacts.confirmMe") : t("contacts.invite")}">${c.tg ? ic("send") : "—"}</button>${c.pending ? `<span class="pend" role="img" aria-label="${t("contacts.waiting")}" data-tip-id="pend">${ic("hourglass")}</span>` : ""}` : "");
    const wxCell = c.wechat ? `<button class="linkbtn" data-act="copy-wechat" data-k="${c.key}" title="${t("contacts.copyWechat")}">${esc(c.wechat)}</button>` : "—";
    return `<tr><td>${hov ? `<span class="row" style="gap:var(--s1)"><b class="nick">${esc(c.name)}</b>${ibtn("pencil", `${t("contacts.editNick")} ${esc(c.name)}`, "edit-contact", `data-k="${c.key}"`, "ghost faint")}</span>` : `<b class="nick">${esc(c.name)}</b>`}</td><td><span class="tgcell ${hov ? "tghover" : ""}">${tgCell}${hov ? ibtn("pencil", `${t("contacts.editTg")} ${esc(c.name)}`, "edit-tg", `data-k="${c.key}"`, "ghost faint") : ""}</span>${c.wechat ? `<span class="contact-wechat-mobile muted">${t("contacts.wechat")}：${wxCell}</span>` : ""}</td><td class="hide-sm">${wxCell}</td><td class="hide-sm" style="text-align:center"><div class="cardstack">${cardsOf(c).map((n) => { const k = cardByName(n); const l = `${accountName(k.acct)} · ${k.name}`, many = accounts().length > 1, dot = many ? `<i class="acct-dot" style="--acct:var(--acct-${D.accounts.findIndex((x) => x.id === k.acct) + 1})" aria-hidden="true">●</i>` : ""; return `<button class="linkbtn" data-act="goto-card" data-k="${k.id}" aria-label="${t("contacts.viewCard")} ${esc(l)}" title="${esc(l)}">${dot}<span>${esc(k.name)}</span></button>`; }).join("")}</div></td><td style="text-align:right;white-space:nowrap">${hov ? (c.isMain ? `<button class="btn icon ghost dis" aria-disabled="true" data-tip-id="del_main" aria-label="${t("contacts.delete")} ${esc(c.name)}${t("p.paren", { x: t("tip.delmain") })}">${ic("trash")}</button>` : ibtn("trash", `${t("contacts.delete")} ${esc(c.name)}`, "del", `data-k="${c.key}"`)) : `<span class="cg">${ibtn("pencil", `${t("edit")} ${esc(c.name)}`, "edit-contact-full", `data-k="${c.key}"`)}${c.isMain ? `<button class="btn icon ghost dis" aria-disabled="true" data-tip-id="del_main" aria-label="${t("contacts.delete")} ${esc(c.name)}${t("p.paren", { x: t("tip.delmain") })}">${ic("trash")}</button>` : ibtn("trash", `${t("contacts.delete")} ${esc(c.name)}`, "del", `data-k="${c.key}"`)}</span>`}</td></tr>`;
  }).join("");
  return `<h1 class="vh">${t("contacts.title")}</h1>
  <section class="group stack ctgroup" aria-label="${t("contacts.title")}"><div style="overflow-x:auto"><table class="table"><thead><tr><th>${t("th.nick")}</th><th>Telegram</th><th class="hide-sm">${t("contacts.wechat")}</th><th class="hide-sm" style="text-align:center"><span class="thi" data-tip-id="th_sim">${ic("sim")}<span class="sr">${t("th.cards")}</span></span></th>${th("wrench", t("th.actions"), `class="${S.get("edit") === "hover" ? "c-op" : "c-cn"} c-fit" style="text-align:center"`)}</tr></thead><tbody>${rows}</tbody></table>${D.contacts.length ? "" : `<div class="empty muted" aria-hidden="true">${ic("user")}</div>`}<div class="addrow"><button class="btn icon" data-act="add" aria-label="${t("contacts.add")}" ${meOk() ? "" : 'aria-disabled="true"'} data-tip-id="${meOk() ? "add_contact" : "add_blocked"}">${ic("plus")}</button></div></div></section>`;
}

/* ---------- Alert log ---------- */
function events() {
  return `<h1 class="vh">${t("events.title")}</h1><section class="group">${D.events.length ? `<ul style="list-style:none;margin:0;padding:0">${D.events.map((e) => `<li class="row" style="padding:var(--s3) 0;border-bottom:1px solid var(--line)"><span class="badge evb ${e.tipk === "cycle" ? "cyc" : e.level}" role="img" data-tip-id="${e.tip ?? `ev_${e.tipk ?? e.level}`}">${ic(e.icon ?? (e.level === "ok" ? "check" : "alert"))}</span><div class="grow"><b>${esc(e.title)}</b>${e.detail ? `<div class="sm muted">${esc(e.detail)}</div>` : ""}</div><span class="sm muted">${esc(e.t)}</span></li>`).join("")}</ul>` : `<p class="empty muted">${t("events.empty")}</p>`}</section>`;
}

/* ---------- Basic settings ---------- */
const notifyOn = () => S.get("notify") !== "off" && tgState() !== "none";
function alertChip() {
  const on = notifyOn();
  const sw = `<button type="button" role="switch" class="sw" id="nq" data-act="notify-switch" aria-checked="${on}" aria-labelledby="nq-l" data-tip-id="${on ? "notify_on" : "notify_off"}"><i></i></button><label id="nq-l" for="nq" class="sm">${t("notify.title")}</label>`;
  const st = tgState();
  const chip = on ? `<button class="btn tgstate ${tgTone()}" data-act="tg-open" aria-label="${tgName()}${t("p.c")}${tgLabel()}${t("p.c")}${st === "ok" ? t("set.s3.test") : t("tg.settings")}" data-tip-id="tg_${st}">${ic("send")}<span>${tgName()}</span></button>` : "";
  return `<span class="row notifyq" style="gap:var(--s2)">${sw}${chip}</span>`;
}
function notifyDialog(forceNew = false) {
  const saved = tgState() !== "none" && !forceNew;
  const field = saved
    ? `<p class="row" style="gap:var(--s2)">${ic("send")}<span>@${BOT}</span></p><p class="muted sm">${t("notify.reuse")}</p>`
    : `<div class="field"><label class="sm" for="tok">${t("notify.token")}</label><input id="tok" class="inp" type="password" autocomplete="off" spellcheck="false" placeholder="123456:ABC…" style="width:100%"><a class="link sm" href="https://t.me/BotFather" target="_blank" rel="noopener">${t("notify.openbf")} ↗</a></div><p class="err sm row" id="tok-e" role="alert" style="color:var(--bad);gap:var(--s1)" hidden>${ic("alert")}${t("notify.tokenBad")}</p>`;
  const d = openDialog(`<form method="dialog" class="stack" novalidate><h2>${t("notify.on.t")}</h2>${field}<p class="muted sm">${t("notify.cost")}</p><div class="row" style="justify-content:flex-end"><button class="btn" value="cancel" formnovalidate>${t("cancel")}</button><button class="btn primary" value="ok">${t("notify.go")}</button></div></form>`);
  const tok = d.querySelector("#tok"), err = d.querySelector("#tok-e");
  d.querySelector("form").addEventListener("submit", (e) => {
    if (e.submitter?.value !== "ok") return;
    if (tok && !/^\d{5,}:[\w-]{20,}$/.test(tok.value.trim())) { e.preventDefault(); err.hidden = false; tok.setAttribute("aria-invalid", "true"); tok.focus(); return; }
    setTimeout(() => { S.set(saved ? { notify: "on" } : { notify: "on", setup: "tg", bot: "custom" }); toastMsg(t(saved ? "notify.resumed" : "notify.ok")); }, 0);
  });
}
function notifyOffDialog() {
  const d = openDialog(`<form method="dialog" class="stack"><h2>${t("notify.off.t")}</h2><p class="muted">${t("notify.off.b")}</p><div class="row" style="justify-content:flex-end"><button class="btn" value="cancel" autofocus>${t("cancel")}</button><button class="btn primary" value="ok">${t("notify.off.go")}</button></div></form>`);
  d.querySelector("form").addEventListener("submit", (e) => { if (e.submitter?.value === "ok") setTimeout(() => S.set({ notify: "off" }), 0); });
}
function settings() {
  const st = tgState();
  return `<h1 class="vh">${t("set.title")}</h1>${hostingCard()}<section class="group stack"><h2>${t("set.alerts")}</h2><div class="row between" style="padding:var(--s3) 0;flex-wrap:wrap;border-bottom:1px solid transparent"><div class="row" style="flex-wrap:wrap"><button class="btn tgstate ${tgTone()}" data-act="tg-open" aria-label="${tgName()}${t("p.c")}${tgLabel()}${t("p.c")}${st === "ok" ? t("set.s3.test") : t("tg.settings")}" data-tip-id="tg_${st}">${ic("send")}<span>${tgName()}</span></button></div><div class="row">${st === "ok" ? ibtn("swap", t("tg.settings"), "tg-settings", "", "ghost i32") : ""}</div></div></section>
  ${isWeb() ? pairingSec() : ""}`;
}
let ivSaved = { value: "1", unit: "hour" };
const hostedOn = () => S.get("hosting") === "on";
function hostingCard() {
  const web = isWeb(), on = hostedOn(), need = !web && tgState() === "none", bad = S.get("health") === "login";
  const swTip = need ? "host_sw_need" : on ? "host_sw_on" : "host_sw_off";
  const sw = `<button type="button" role="switch" class="sw ${need ? "dis" : ""}" data-act="hosting-toggle" aria-checked="${on}" ${need ? 'aria-disabled="true"' : ""} aria-label="${t("set.hosting")}" data-tip-id="${swTip}"><i></i></button>`;
  const faqLink = `<a class="helplink" href="#/faq" data-act="faq-link" data-faq="hosting" aria-label="${t("host.learn.aria")}" data-tip-id="host_faq">${ic("circlehelp")}</a>`;
  const ago2 = t("ago.min", { n: 2 });
  const rows = web && on ? `<div class="row hostrows"><a class="btn icon ghost ${bad ? "tone-bad" : "tone-ok"}" href="#/usage" data-act="host-login" aria-label="${t(bad ? "login.bad" : "login.ok")}" data-tip-id="${bad ? "host_login_bad" : "host_login_ok"}">${ic(bad ? "shieldalert" : "shieldcheck")}</a><span class="meta" data-tip-id="host_last" data-tip-v="${ago2}" role="img" aria-label="${t("host.last", { n: ago2 })}">${ic("clock")}${ago2}</span><span class="meta" data-tip-id="host_clients" data-tip-v="2" role="img" aria-label="${t("host.clients", { n: 2 })}">${ic("plug")}2</span></div>` : "";
  return `<section class="group stack" aria-label="${t("set.hosting")}"><div class="row between"><h2 class="row" style="gap:var(--s2)">${ic("server")}${t("set.hosting")}</h2><div class="row" style="gap:var(--s3)">${faqLink}${sw}</div></div>${rows}</section>`;
}
function hostConfirm() {
  const d = openDialog(`<form method="dialog" class="stack"><h2>${t("host.confirm")}</h2><div class="row" style="justify-content:flex-end"><button class="btn icon" value="cancel" aria-label="${t("cancel")}" autofocus>${ic("x")}</button><button class="btn icon primary" value="ok" aria-label="${t("host.on")}">${ic("check")}</button></div></form>`);
  d.querySelector("form").addEventListener("submit", (e) => { if (e.submitter?.value === "ok") setTimeout(() => S.set({ hosting: "on" }), 0); });
}
function pairingSec() {
  return `<section class="group stack"><h2>${t("pair.title")}</h2><p class="muted">${t("pair.lead")}</p><button class="btn sm32" style="width:fit-content" data-act="gen-pair">${pairing ? t("pair.regen") : t("pair.gen")}</button>${pairing ? `<div class="stack" style="gap:var(--s2);max-width:420px"><label class="sm muted" for="pa">${t("tg.url")}</label><input id="pa" class="inp" readonly value="https://fi.example.com"><label class="sm muted" for="pc">${t("tg.code")}</label><input id="pc" class="inp" readonly value="K7M2-XQ9F"><button class="btn" style="width:fit-content" data-act="copy-code">${t("pair.copy")}</button></div>` : ""}</section>`;
}

function faq() {
  const open = window.FAQ_OPEN; window.FAQ_OPEN = null;
  const rows = TIPS.doc.map((id) => { const x = tipOf(id); return `<tr><td class="fic">${ic(x.icon)}</td><td class="fnm">${esc(x.tip.replace("{n}", "N"))}</td><td class="muted">${esc(x.desc)}</td></tr>`; }).join("");
  const items = faqList().map((f) => `<details class="faqitem" id="faq-${f.id}" ${open === f.id ? "open" : ""}><summary>${esc(f.q)}<span class="chev">${ic("chevron")}</span></summary><p class="muted">${esc(f.a)}</p></details>`).join("");
  return `<h1 class="vh">${t("nav.faq")}</h1><section class="group stack faqsec"><h2>${t("faq.icons")}</h2><div style="overflow-x:auto"><table class="table faqtable"><thead><tr><th class="fic">${t("faq.col.icon")}</th><th>${t("faq.col.name")}</th><th>${t("faq.col.desc")}</th></tr></thead><tbody>${rows}</tbody></table></div></section><section class="group stack faqsec faqlist"><h2>${t("faq.q")}</h2><div>${items}</div></section>`;
}
function render() {
  CH = { ...(narrow() ? CHN : CHW), w: chartW };
  const r = route();
  app.innerHTML = shell({ usage, contacts, events, settings, faq }[r]());
  document.title = `${t("nav." + r)} · ${t("app")}`;
  if (tgOpen) tgDialog();
  if (r === "faq") app.querySelector(".faqitem[open]")?.scrollIntoView({ block: "center" });
  const cw = app.querySelector(".chartwrap")?.clientWidth;
  if (cw && Math.abs(cw - chartW) > 1) { chartW = cw; render(); return; }
  if (focusCard) { const row = app.querySelector(`tr[data-card="${focusCard}"]`); focusCard = null; if (row) { row.scrollIntoView({ block: "center" }); row.classList.add("flash"); } }
}

/* ---------- Toasts and dialogs ---------- */
function toastMsg(m, undo, kind) { const n = document.createElement("div"); n.className = "group row toast"; if (kind === "bad") n.classList.add("bad"); n.setAttribute("role", kind === "bad" ? "alert" : "status"); n.style.cssText = "position:fixed;left:50%;bottom:24px;transform:translateX(-50%);border:1px solid var(--line);z-index:10;padding:var(--s3) var(--s4)"; n.textContent = m; if (undo) { const b = document.createElement("button"); b.className = "btn icon ghost"; b.setAttribute("aria-label", t("card.undo")); b.title = t("card.undo"); b.innerHTML = ic("undo"); b.onclick = () => { undo(); n.remove(); }; n.append(b); } document.body.append(n); setTimeout(() => n.remove(), undo ? 5000 : 2800); }
// opts.x: close button top right (shadcn Dialog; AlertDialog has none). opts.cls: extra class. opts.stack: open on top of the current dialog (remove-card confirm over edit-card).
function openDialog(html, onClose, opts = {}) { const prev = opts.stack ? dlg : null; if (!opts.stack) dlg?.remove(); dlg = document.createElement("dialog"); if (opts.cls) dlg.className = opts.cls; dlg.innerHTML = html + (opts.x ? `<button type="button" class="btn icon ghost i32 dclose" data-close aria-label="${t("close")}">${ic("x")}</button>` : ""); document.body.append(dlg); const mine = dlg; mine.querySelector(".dclose")?.addEventListener("click", () => mine.close()); mine.addEventListener("close", () => { mine.remove(); if (dlg === mine) dlg = prev; onClose?.(); }); mine.showModal(); return mine; }
const footer = (cancel, ok, okCls = "primary", okExtra = "") => `<div class="row dfoot"><button class="btn" value="cancel" formnovalidate>${cancel}</button><button class="btn ${okCls}" value="ok" ${okExtra}>${ok}</button></div>`;

function renameDialog(a) {
  const d = openDialog(`<form method="dialog" class="stack" novalidate><h2>${t("edit")} ${esc(a.name)}</h2>
    <div class="field"><label for="an">${t("acct.name")}</label><input id="an" class="inp" maxlength="30" autocomplete="off" value="${esc(a.name)}"></div>
    <div class="field"><label for="plan">${t("acct.plan")}</label><div class="row" style="gap:var(--s1)"><input id="plan" class="inp num" style="flex:1" type="number" min="1" max="10000" step="1" inputmode="numeric" aria-describedby="plan-e" value="${a.plan ?? ""}"><span class="muted">GB</span></div><span class="err" id="plan-e" role="alert" hidden>${t("acct.planBad")}</span></div>
    ${footer(t("cancel"), t("set.save"))}</form>`, null, { cls: "w480" });
  const plan = d.querySelector("#plan");
  d.querySelector("form").addEventListener("submit", (e) => {
    if (e.submitter?.value !== "ok") return;
    const v = plan.value.trim(), n = Number(v);
    if (v && !(Number.isInteger(n) && n >= 1 && n <= 10000)) { e.preventDefault(); d.querySelector("#plan-e").hidden = false; plan.setAttribute("aria-invalid", "true"); plan.focus(); return; }
    a.name = d.querySelector("#an").value.trim() || a.name; a.plan = v ? n : null;
    setTimeout(render, 0); toastMsg(t("set.saved"));
  });
}
function editCardDialog(c) {
  const d = openDialog(`<form method="dialog" class="stack" novalidate><h2>${t("edit")} ${esc(c.name)}</h2><p class="muted sm">${t("card.nameSync")}</p>
    <div class="field"><label for="lim">${t("set.cards.limit")}</label><input id="lim" class="num" type="number" min="0" step="0.1" value="${c.limit}"><span class="err" id="lim-e" role="alert" hidden>${t("card.limitBad")}</span></div>
    <div class="field"><label for="wn">${t("set.cards.warn")}</label><input id="wn" class="num" type="number" min="1" max="100" value="${c.warn}"></div>
    <div class="row"><button type="button" role="switch" class="sw" id="ad" aria-checked="${c.autoDisc}" aria-labelledby="ad-l"><i></i></button><label id="ad-l" for="ad">${t("card.autodisc")}</label></div>
    <div class="row dfoot"><button class="btn" value="cancel" formnovalidate>${t("cancel")}</button><button class="btn primary" value="ok">${t("set.save")}</button></div></form>`, null, { x: true });
  const sw = d.querySelector("#ad");
  sw.onclick = () => sw.setAttribute("aria-checked", String(sw.getAttribute("aria-checked") !== "true"));
  d.querySelector("form").addEventListener("submit", (e) => {
    if (e.submitter?.value !== "ok") return;
    const lim = Number(d.querySelector("#lim").value);
    if (!(lim > 0) || d.querySelector("#lim").value.trim() === "") { e.preventDefault(); const er = d.querySelector("#lim-e"); er.hidden = false; d.querySelector("#lim").setAttribute("aria-invalid", "true"); d.querySelector("#lim").focus(); return; }
    c.limit = lim; c.warn = Number(d.querySelector("#wn").value); c.autoDisc = sw.getAttribute("aria-checked") === "true";
    setTimeout(render, 0); toastMsg(t("card.saved"));
  });
}
function delCardDialog(c) {
  const d = openDialog(`<form method="dialog" class="stack"><h2>${t("card.remove.t", { name: esc(c.name) })}</h2><p class="muted">${t("card.remove.b")}</p>${footer(t("cancel"), t("card.remove"), "danger")}</form>`, null, { cls: "alert", stack: true });
  d.querySelector("form").addEventListener("submit", (e) => { if (e.submitter?.value === "ok") { D.removed.push(c.id); dlg?.close(); setTimeout(render, 0); } });
}
function dcDialog(c) {
  const d = openDialog(`<form method="dialog" class="stack"><h2>${t("usage.dc.t", { name: esc(c.name) })}</h2><p class="muted">${t("usage.dc.b")}</p><div class="row dfoot"><button class="btn" value="cancel" autofocus>${t("cancel")}</button><button class="btn danger" value="ok">${t("usage.dc.go")}</button></div></form>`, null, { cls: "alert" });
  d.querySelector("form").addEventListener("submit", (e) => { if (e.submitter?.value === "ok") toastMsg(t("usage.dc.todo")); });
}
function scanDialog(a) {
  const extra = D.scanNew[a.id] && !scanned.has(a.id) ? D.scanNew[a.id] : null;
  const list = [...cards(a.id), ...(extra ? [extra] : [])];
  const d = openDialog(`<form method="dialog" class="stack"><h2>${t("scan.result")}</h2><p class="muted sm">${extra ? t("scan.found", { n: 1 }) : t("scan.none")}${t("scan.keep")}</p><div style="overflow-x:auto"><table class="table"><thead><tr><th>${t("scan.col.name")}</th><th>${t("scan.col.type")}</th><th>${t("scan.col.used")}</th><th>${t("scan.col.state")}</th></tr></thead><tbody>${list.map((c) => `<tr><td class="nm">${esc(c.name)}</td><td>${c.role === "main" ? t("scan.main") : "Data-only SIM"}</td><td class="num">${c.used.toFixed(2)} GB</td><td><span class="badge ${c === extra ? "brand" : ""}">${c === extra ? t("scan.new") : t("scan.configured")}</span></td></tr>`).join("")}</tbody></table></div><label class="row sm" style="gap:var(--s2)"><input type="checkbox" data-autoscan ${a.auto ? "checked" : ""}>${t("scan.auto")}</label><div class="row dfoot"><button class="btn" value="cancel" autofocus>${t("close")}</button>${extra ? `<button class="btn primary" value="ok">${t("scan.add", { n: 1 })}</button>` : ""}</div></form>`, null, { x: true, cls: "w672 scandlg" });
  d.querySelector("[data-autoscan]").addEventListener("change", (e) => { a.auto = e.target.checked; });
  d.querySelector("form").addEventListener("submit", (e) => { if (e.submitter?.value === "ok" && extra) { D.cards.push({ ...extra }); scanned.add(a.id); setTimeout(render, 0); toastMsg(t("scan.added", { n: 1 })); } });
}
function loginDialog() {
  const d = openDialog(`<form method="dialog" class="stack"><h2>${t("login.dlg.t")}</h2><div class="remote" role="img" aria-label="${t("login.dlg.screen")}">${t("login.dlg.screen")}</div><div class="row" style="justify-content:flex-end"><button class="btn icon" value="cancel" aria-label="${t("cancel")}">${ic("x")}</button><button class="btn icon primary" value="ok" aria-label="${t("login.dlg.done")}">${ic("check")}</button></div></form>`, null, { cls: "w896" });
  d.querySelector("form").addEventListener("submit", (e) => { if (e.submitter?.value === "ok") { setTimeout(() => { S.set({ accts: "2" }); toastMsg(t("login.dlg.ok")); }, 0); } });
}
function extLoginDialog(title = t("set.s1")) {
  const d = openDialog(`<form method="dialog" class="stack"><h2>${title}</h2><p class="muted sm">${t("ext.login.b")}</p><ol class="stack"><li>${t("ext.login.1")}</li><li>${t("ext.login.2")}</li><li>${t("ext.login.3")}</li></ol><div class="row dfoot" style="justify-content:flex-end"><button class="btn" value="cancel">${t("cancel")}</button><button class="btn primary" value="ok">${t("ext.login.go")}</button></div></form>`, null, { x: true });
  d.querySelector("form").addEventListener("submit", (e) => { if (e.submitter?.value === "ok") setTimeout(() => { if (hasData()) S.set({ health: "ok" }); else flow.startLogin(); toastMsg(t("login.opened")); }, 0); });
}
function relogin() { if (isWeb()) loginDialog(); else toastMsg(t("login.opened")); }
function addAccount() {
  if (!hasData()) { flow.startLogin(); return; }
  if (isWeb()) { loginDialog(); return; }
  acctPickDialog("checking");
}
// Fi accounts the browser is already signed in to; the extension finds them by reading each Google account's Fi page.
const SIGNED_IN = [{ acct: "a1", email: "alex.fi@example.com" }, { acct: "a2", email: "family.fi@example.com" }];
function acctPickDialog(state) {
  if (state === "none") { extLoginDialog(t("usage.addAcct")); return; }
  const added = (x) => accounts().some((a) => a.id === x.acct);
  const fresh = SIGNED_IN.filter((x) => !added(x));
  // Added accounts are only shown; the others toggle on click.
  const row = (x) => added(x)
    ? `<div class="pickrow on"><span class="sr">${t("acctadd.added")}：</span>${esc(x.email)}</div>`
    : `<button type="button" class="pickrow" aria-pressed="false" data-acct="${x.acct}">${esc(x.email)}</button>`;
  const body = state === "checking"
    ? `<p role="status" class="row muted sm" style="gap:var(--s2)"><span class="spin" aria-hidden="true"></span>${t("acctadd.checking")}</p><div class="picklist">${[0, 1].map(() => `<span class="skeleton" style="width:168px;height:36px;border-radius:999px"></span>`).join("")}</div>`
    : state === "offline"
      ? `<h2 class="sm muted pickh">${t("acctadd.found")}</h2><p role="alert" class="sm" style="color:var(--bad)">${t("acctadd.offline")}</p>`
      : `<h2 class="sm muted pickh">${t("acctadd.found")}</h2><div class="picklist" role="group" aria-label="${t("acctadd.found")}">${SIGNED_IN.map(row).join("")}</div>`;
  const foot = state === "offline"
    ? `<div class="row dfoot"><button class="btn primary" value="retry">${ic("refresh")}<span>${t("acctadd.retry")}</span></button></div>`
    : `<div class="row dfoot"><button class="btn primary" value="ok" disabled>${ic("scan")}<span>${t("acctadd.scan")}</span></button></div>`;
  // No visible title: the list heading says what this is; the dialog still has a name for screen readers.
  const d = openDialog(`<form method="dialog" class="stack" aria-label="${t("usage.addAcct")}">${body}${foot}</form>`, null, { x: true, cls: "w560" });
  d.setAttribute("aria-label", t("usage.addAcct"));
  d.querySelector("form").tabIndex = -1;
  d.querySelector("form").focus();
  const ok = d.querySelector("button[value=ok]");
  const picked = () => [...d.querySelectorAll(".pickrow[aria-pressed=true]")];
  d.querySelectorAll("button.pickrow").forEach((r) => r.addEventListener("click", () => {
    r.setAttribute("aria-pressed", String(r.getAttribute("aria-pressed") !== "true"));
    ok.disabled = !picked().length;
  }));
  d.querySelector("form").addEventListener("submit", (e) => {
    const v = e.submitter?.value;
    if (v === "retry") setTimeout(() => acctPickDialog("checking"), 0);
    if (v === "ok") {
      const x = SIGNED_IN.find((a) => a.acct === picked()[0]?.dataset.acct);
      setTimeout(() => { S.set({ accts: "2" }); if (x) toastMsg(t("acct.added", { name: x.email, n: D.cards.filter((c) => c.acct === x.acct).length })); }, 0);
    }
  });
  if (state === "checking") setTimeout(() => { if (d.open) { d.close(); acctPickDialog(fresh.length ? "found" : "all"); } }, 1400);
}
function addDialog() {
  const d = openDialog(`<form method="dialog" class="stack"><h2>${t("add.title")}</h2><div class="field"><label for="nm">${t("th.nick")}</label><input id="nm" required></div><div class="field"><label for="add-wechat">${t("contacts.wechat")}</label><input id="add-wechat" maxlength="100"></div><fieldset style="border:0;padding:0;margin:0" class="stack"><legend class="sm muted" style="padding:0">${t("add.cards")}</legend><div class="cardpick">${cards().filter((c) => c.role === "data").map((c) => `<label><input type="checkbox" name="c" value="${c.id}"><span class="row" style="gap:var(--s1)">${accounts().length > 1 ? `<span class="muted pfx">${esc(accountName(c.acct))} ·</span>` : ""}${cname(c, false)}</span></label>`).join("")}</div></fieldset>${footer(t("cancel"), t("add.submit"), "primary", "disabled")}</form>`, null, { x: true });
  const nm = d.querySelector("#nm"), ok = d.querySelector("button[value=ok]");
  nm.addEventListener("input", () => { ok.disabled = !nm.value.trim(); });
  d.querySelector("form").addEventListener("submit", (e) => {
    if (e.submitter?.value !== "ok") return;
    const c = { key: "n" + Date.now(), name: d.querySelector("#nm").value, wechat: d.querySelector("#add-wechat").value.trim() || null, tg: null, connected: false, pending: true };
    D.contacts.push(c); [...d.querySelectorAll("[name=c]:checked")].forEach((x) => { D.cards.find((k) => k.id === x.value).contact = c.key; });
    setTimeout(() => { render(); inviteDialog(c); }, 0);
  });
}
function editTgDialog(c) {
  const d = openDialog(`<form method="dialog" class="stack" novalidate><h2>${t("contacts.editTg")}</h2><div class="field"><label for="tgn">${esc(c.name)}</label><div class="row" style="gap:var(--s1)"><span class="muted" aria-hidden="true">@</span><input id="tgn" class="inp" style="flex:1" autocomplete="off" autocapitalize="off" spellcheck="false" value="${esc(c.tg ?? "")}" aria-describedby="tgn-e"></div><span class="err" id="tgn-e" role="alert" hidden>${t("contacts.tgBad")}</span></div>${footer(t("cancel"), t("set.save"))}</form>`);
  const inp = d.querySelector("#tgn");
  inp.addEventListener("input", () => { inp.value = inp.value.replace(/[@\s]/g, ""); });
  d.querySelector("form").addEventListener("submit", (e) => {
    if (e.submitter?.value !== "ok") return;
    const v = inp.value.replace(/[@\s]/g, "");
    if (v && !/^[A-Za-z0-9_]{5,32}$/.test(v)) { e.preventDefault(); d.querySelector("#tgn-e").hidden = false; inp.setAttribute("aria-invalid", "true"); inp.focus(); return; }
    c.tg = v || null; c.tgSrc = v ? "manual" : null;
    setTimeout(render, 0); toastMsg(t("set.saved"));
  });
}
function editContactFullDialog(c) {
  const verified = c.tgSrc === "verified";
  const tgField = verified
    ? `<div class="row" style="gap:var(--s1)"><span class="muted" aria-hidden="true">@</span><input id="tgn" class="inp" style="flex:1" readonly value="${esc(c.tg ?? "")}" aria-label="Telegram"><span class="meta" role="img" data-tip-id="tg_verified" aria-label="${t("tip.verified")}">${ic("lock")}</span></div>`
    : `<div class="row" style="gap:var(--s1)"><span class="muted" aria-hidden="true">@</span><input id="tgn" class="inp" style="flex:1" autocomplete="off" autocapitalize="off" spellcheck="false" value="${esc(c.tg ?? "")}" aria-label="Telegram" aria-describedby="tgn-e"></div><span class="err" id="tgn-e" role="alert" hidden>${t("contacts.tgBad")}</span>`;
  const d = openDialog(`<form method="dialog" class="stack" novalidate><h2>${t("edit")} ${esc(c.name)}</h2><div class="field"><label for="nick">${t("th.nick")}</label><input id="nick" required value="${esc(c.name)}"></div><div class="field"><label for="tgn">Telegram</label>${tgField}</div><div class="field"><label for="wechat">${t("contacts.wechat")}</label><input id="wechat" maxlength="100" value="${esc(c.wechat ?? "")}"></div>${footer(t("cancel"), t("set.save"))}</form>`, null, { x: true });
  const tg = d.querySelector("#tgn");
  if (!verified) tg.addEventListener("input", () => { tg.value = tg.value.replace(/[@\s]/g, ""); });
  d.querySelector("form").addEventListener("submit", (e) => {
    if (e.submitter?.value !== "ok") return;
    const nick = d.querySelector("#nick").value.trim(), v = tg.value.replace(/[@\s]/g, "");
    if (!nick) { e.preventDefault(); return; }
    if (!verified && v && !/^[A-Za-z0-9_]{5,32}$/.test(v)) { e.preventDefault(); d.querySelector("#tgn-e").hidden = false; tg.setAttribute("aria-invalid", "true"); tg.focus(); return; }
    c.name = nick;
    c.wechat = d.querySelector("#wechat")?.value.trim() || null;
    if (!verified) { c.tg = v || null; c.tgSrc = v ? "manual" : null; }
    setTimeout(render, 0); toastMsg(t("set.saved"));
  });
}
function editContactDialog(c) {
  const d = openDialog(`<form method="dialog" class="stack"><h2>${t("contacts.editNick")}</h2><div class="field"><label for="nick">${t("th.nick")}</label><input id="nick" required value="${esc(c.name)}"></div>${footer(t("cancel"), t("set.save"))}</form>`);
  d.querySelector("form").addEventListener("submit", (e) => { if (e.submitter?.value === "ok" && d.querySelector("#nick").value.trim()) { c.name = d.querySelector("#nick").value.trim(); setTimeout(render, 0); toastMsg(t("set.saved")); } });
}
function inviteDialog(c) {
  const link = `https://t.me/${BOT}?start=Xk3f9aQ2`;
  const d = openDialog(`<div class="stack"><h2>${t("inv.title", { name: esc(c.name) })}</h2><p class="muted">${t("inv.body")}</p><div class="row"><input class="inp" readonly value="${link}" aria-label="${t("inv.link")}" style="flex:1">${c.tg ? `<a class="btn icon" href="https://t.me/${esc(c.tg)}?text=${encodeURIComponent(link)}" target="_blank" rel="noopener" aria-label="${t("inv.send")}" title="${t("inv.send")}">${ic("send")}</a>` : `<button class="btn icon" data-copy aria-label="${t("copy")}" title="${t("copy")}">${ic("copy")}</button>`}</div></div>`, null, { x: true });
  const copyButton = d.querySelector("[data-copy]"); if (copyButton) copyButton.onclick = (e) => { e.currentTarget.innerHTML = ic("check"); e.currentTarget.title = t("copied"); };
  d.querySelector("a[href]")?.addEventListener("click", () => setTimeout(() => d.close(), 0));
  c.pending = true;
  const timer = setTimeout(() => { c.pending = false; c.connected = true; c.tg ??= "user" + c.key.slice(-4); if (dlg === d) d.close(); render(); toastMsg(`${c.name} ${t("contacts.connected")}`); }, 4000);
  d.addEventListener("close", () => clearTimeout(timer), { once: true });
}

/* ---------- Telegram connection dialog (Telegram only) ---------- */
function tgHtml() {
  const st = tgState();
  const relay = `<form class="stack" data-tg="relay" style="gap:var(--s3)"><div class="field"><label for="ru">${t("tg.url")}</label><input id="ru" type="url" autocomplete="url" placeholder="https://" required></div><div class="field"><label for="rc">${t("tg.code")}</label><input id="rc" type="password" autocomplete="off" required></div>${tokenErr ? `<p class="err row" role="alert" style="gap:var(--s1)">${ic("alert")}${t("tg.relay.bad")}</p>` : ""}<button class="btn primary" style="width:fit-content" data-relay-go disabled>${ic("plug")}${t("tg.relay.go")}</button></form>`;
  const token = () => {
    const state = tokState === "verifying" ? `<div class="row" role="status"><span class="spin"></span><p>${t("set.s3.verifying")}</p></div>` : "";
    return `<div class="stack" style="gap:var(--s3)"><div class="row" style="flex-wrap:wrap"><button class="btn primary" data-tg="paste" ${tokState === "idle" ? "" : "disabled"}>${ic("clipboard")}${t("set.s3.paste")}</button><a class="btn" href="https://t.me/BotFather" target="_blank" rel="noopener">${t("set.s3.openbf")} ↗</a></div><p class="muted sm">${t("set.s3.howto")}</p>${state}</div>`;
  };
  const pending = () => S.get("tglink") === "fail"
    ? `<div class="row" role="alert" style="gap:var(--s2)"><span class="alertic">${ic("alert")}</span><span>${t("tg.linkfail")}</span><button class="btn icon" data-tg="retry" aria-label="${t("tg.regen")}">${ic("refresh")}</button></div>`
    : `<div class="stack" style="gap:var(--s3)"><div class="row" style="flex-wrap:wrap"><a class="btn primary" data-tg="confirm" href="https://t.me/${BOT}?start=Xk3f9aQ2" target="_blank" rel="noopener">${ic("send")}${t("tg.confirm")}</a><button class="btn icon" data-tg="copy" aria-label="${t("copy")}">${ic("copy")}</button><button class="btn icon" data-tg="regen" aria-label="${t("tg.regen")}">${ic("refresh")}</button></div><p class="row muted sm" role="status" style="gap:var(--s1)">${ic("hourglass")}${t("tg.pending.wait")}</p></div>`;
  let body;
  if (st === "none" || replacing) body = isWeb() ? token() : relay;
  else if (st === "pending") body = pending();
  else body = `<p class="row" style="gap:var(--s1)"><span class="okic">${ic("check")}</span><b>@${BOT}</b>${ibtn("send", t("set.s3.test"), "test-main")}${ibtn("swap", t("set.s3.replace"), "replace-bot")}</p>`;
  return `<div class="stack"><h2>${t("tg.dlg")}</h2>${body}</div>`;
}
function tgDialog() {
  const d = openDialog(tgHtml(), () => { tgOpen = false; replacing = false; }, { x: true });
  tgOpen = true;
  d.addEventListener("click", (e) => {
    const el = e.target.closest("[data-tg],[data-act]"); if (!el) return;
    const k = el.dataset.tg, a = el.dataset.act;
    if (k === "close") d.close();
    else if (k === "paste") { tokState = "verifying"; tgDialog(); setTimeout(() => { tokState = "idle"; replacing = false; S.set({ setup: "tg" }); }, 900); }
    else if (k === "copy") toastMsg(t("tg.linkCopied"));
    else if (k === "regen") toastMsg(t("tg.regenDone"));
    else if (k === "retry") S.set({ tglink: "ok" });
    else if (k === "confirm") { e.preventDefault(); setTimeout(() => S.set({ setup: "done" }), 1500); }
    else if (a === "test-main") toastMsg(t("tg.testSent"));
    else if (a === "replace-bot") { replacing = true; tgDialog(); }
  });
  d.addEventListener("input", () => { const go = d.querySelector("[data-relay-go]"); if (go) go.disabled = !(d.querySelector("#ru").value.trim() && d.querySelector("#rc").value.trim()); });
  d.addEventListener("submit", (e) => {
    if (e.target.dataset.tg !== "relay") return;
    e.preventDefault();
    const code = d.querySelector("#rc").value;
    if (/bad/i.test(code)) { tokenErr = true; tgDialog(); return; }
    tokenErr = false; replacing = false; S.set({ setup: "tg" }); toastMsg(t("tg.relay.ok"));
  });
}

/* ---------- Events ---------- */
const closeMenus = () => document.querySelectorAll(".menupanel:not([hidden])").forEach((p) => { p.hidden = true; p.previousElementSibling?.setAttribute("aria-expanded", "false"); });
document.addEventListener("click", (e) => { if (!e.target.closest(".menuwrap")) closeMenus(); });
document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeMenus(); });
setInterval(() => { document.querySelectorAll(".scanbtn.tone-ok").forEach((b) => { b.classList.add("spin"); setTimeout(() => b.classList.remove("spin"), 900); }); }, 8000);
const acctOf = (el) => D.accounts.find((x) => x.id === el.dataset.k);
const cardOf = (el) => D.cards.find((x) => x.id === el.dataset.k);
const ctOf = (el) => D.contacts.find((x) => x.key === el.dataset.k);
app.addEventListener("click", (e) => {
  const el = e.target.closest("[data-act]"); if (!el || el.tagName === "FORM" || el.tagName === "SELECT") return;
  const a = el.dataset.act;
  if (el.getAttribute("aria-disabled") === "true") { e.preventDefault(); return; }
  if (a === "menu") { const panel = el.nextElementSibling; const willOpen = panel.hidden; closeMenus(); panel.hidden = !willOpen; el.setAttribute("aria-expanded", String(willOpen)); }
  else if (a === "hosting-toggle") { if (el.getAttribute("aria-disabled") === "true") return; if (hostedOn()) S.set({ hosting: "off" }); else if (isWeb()) S.set({ hosting: "on" }); else hostConfirm(); }
  else if (a === "host-login") { e.preventDefault(); relogin(); }
  else if (a === "faq-link") { window.FAQ_OPEN = el.dataset.faq; }
  else if (a === "theme-set") { closeMenus(); S.set({ theme: el.dataset.v }); }
  else if (a === "lang-set") { closeMenus(); S.set({ lang: el.dataset.v }); }
  else if (a === "toggle-alert") { const c = cardOf(el); c.alerts = c.alerts === false; render(); }
  else if (a === "fold") { collapsed.has(el.dataset.k) ? collapsed.delete(el.dataset.k) : collapsed.add(el.dataset.k); render(); }
  else if (a === "rename-start") renameDialog(acctOf(el));
  else if (a === "acct-del") openDialog(`<form method="dialog" class="stack"><h2>${t("acct.del.title", { name: esc(acctOf(el).name) })}</h2><p class="muted">${t("acct.del.body")}</p>${footer(t("cancel"), t("acct.del"))}</form>`);
  else if (a === "relogin") { closeMenus(); relogin(); }
  else if (a === "rescan") { closeMenus(); const acct = acctOf(el); const b = app.querySelector(".scanbtn"); b?.classList.add("spin"); setTimeout(() => { b?.classList.remove("spin"); scanDialog(acct); }, 900); }
  else if (a === "autologin-set") { acctOf(el).autologin = el.dataset.v === "1"; render(); }
  else if (a === "upd-set") { closeMenus(); acctOf(el).upd = el.dataset.v; render(); }
  else if (a === "auto-set") { acctOf(el).auto = el.dataset.v === "1"; render(); }
  else if (a === "toggle-rec") { const ac = acctOf(el); ac.recog = !ac.recog; render(); }
  else if (a === "update") {
    const h = S.get("health");
    S.set({ busy: "1" });
    setTimeout(() => { S.set({ busy: "0" }); if (h === "collect") toastMsg(t("toast.collectFail"), null, "bad"); else if (h === "login") toastMsg(t("h.login.t"), null, "bad"); else toastMsg(t("toast.collected", { n: cards().length })); }, 1200);
  }
  else if (a === "add-acct") addAccount();
  else if (a === "edit-card") editCardDialog(cardOf(el));
  else if (a === "remove-card") delCardDialog(cardOf(el));
  else if (a === "add-tg") { const c = cardOf(el), h = tgOf(c); const ct = { key: "tg" + Date.now(), name: h, tg: h, connected: false, pending: false }; D.contacts.push(ct); c.contact = ct.key; render(); toastMsg(t("rec.added", { name: h })); }
  else if (a === "dc") dcDialog(cardOf(el));
  else if (a === "restore") { D.removed = D.removed.filter((x) => x !== el.dataset.k); render(); }
  else if (a === "add") addDialog();
  else if (a === "edit-contact-full") editContactFullDialog(ctOf(el));
  else if (a === "edit-tg") editTgDialog(ctOf(el));
  else if (a === "edit-contact") editContactDialog(ctOf(el));
  else if (a === "ext-login") extLoginDialog();
  else if (a === "redetect") S.set({ setup: "checking" });
  else if (a === "invite") inviteDialog(ctOf(el));
  else if (a === "goto-card") { focusCard = el.dataset.k; location.hash = "#/usage"; }
  else if (a === "confirm-me") location.hash = "#/settings";
  else if (a === "test") toastMsg(t("tg.testSent"));
  else if (a === "del") { const gone = ctOf(el); D.cards.forEach((x) => { if (x.contact === gone.key) x.contact = null; }); D.contacts.splice(D.contacts.indexOf(gone), 1); render(); }
  else if (a === "notify-switch") { if (notifyOn()) notifyOffDialog(); else notifyDialog(); }
  else if (a === "tg-open") { if (tgState() === "ok") toastMsg(t("tg.testSent")); else tgDialog(); }
  else if (a === "tg-settings") tgDialog();
  else if (a === "gen-pair") { pairing = true; render(); }
  else if (a === "scan-cards") scanDialog(accounts()[0]);
  else if (a === "copy-code") toastMsg(t("pair.copied"));
});
app.addEventListener("submit", (e) => {
  e.preventDefault();
  const f = e.target;
  if (f.dataset.act === "save-iv") {
    const n = Number(ivValue), mins = ivUnit === "hour" ? n * 60 : n, r = Math.round(mins);
    if (!ivValue.trim() || !Number.isFinite(n) || Math.abs(mins - r) > 1e-6 || r < 1 || r > 1440) { ivError = t("iv.bad"); render(); return; }
    ivError = ""; ivSaved = r % 60 === 0 ? { value: String(r / 60), unit: "hour" } : { value: String(r), unit: "minute" }; render(); toastMsg(t("iv.saved"));
  }
});
app.addEventListener("input", (e) => { if (e.target.id === "iv") { ivValue = e.target.value; ivError = ""; } });
app.addEventListener("change", (e) => {
  const act = e.target.dataset.act;
  if (act === "set-contact") { cardOf(e.target).contact = e.target.value || null; render(); }
  else if (act === "chart-acct") { chartAcct = e.target.value; chartCard = "all"; render(); }
  else if (act === "chart-card") { chartCard = e.target.value; render(); }
  else if (act === "theme") S.set({ theme: e.target.value });
  else if (act === "iv-unit") { const n = Number(ivValue); if (ivValue.trim() && Number.isFinite(n)) ivValue = String(Number((e.target.value === "hour" ? n / 60 : n * 60).toFixed(4))); ivUnit = e.target.value; ivError = ""; render(); }
});
app.addEventListener("pointermove", chartHover);
matchMedia("(max-width: 760px)").addEventListener("change", () => render());
addEventListener("resize", () => { if (route() === "usage") render(); });
app.addEventListener("keydown", chartKey);
app.addEventListener("focusout", (e) => { const w = e.target.closest?.(".chartwrap"); if (w) hideTip(w); });
app.addEventListener("pointerleave", (e) => { const w = e.target.closest?.(".chartwrap"); if (w && document.activeElement !== w) hideTip(w); }, true);
window.addEventListener("hashchange", () => render());
document.addEventListener("proto:state", () => render());
document.addEventListener("proto:state", () => P.detect());
control(); render(); P.detect();

if (wantsLogin() && S.get("fi") === "out") extLoginDialog();
// ?add=checking|found|all|none|offline opens the Add Fi account dialog in that state.
const addState = new URLSearchParams(location.search).get("add");
if (addState === "all") S.set({ accts: "2" });
if (addState) acctPickDialog(addState);
const notifyState = new URLSearchParams(location.search).get("notify");
if (notifyState) {
  S.set({ host: "web", setup: notifyState === "saved" ? "done" : "token", notify: "off" });
  notifyDialog(notifyState !== "saved");
}

app.addEventListener("click", async (event) => {
  const button = event.target.closest('[data-act="copy-wechat"]');
  if (!button) return;
  const contact = D.contacts.find(item => item.key === button.dataset.k);
  try { await navigator.clipboard.writeText(contact.wechat); toastMsg(t("contacts.wechatCopied")); }
  catch { toastMsg(t("copy.err")); }
});
