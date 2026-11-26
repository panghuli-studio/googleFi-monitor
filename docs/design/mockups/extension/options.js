const { cname, cchips, cardByName, th, ic, ibtn, ilink, esc, cardBar, total, level, levelText, pct, healthBanner, control, flow, noContact, sorted, cards, accounts, D } = P;
const app = document.getElementById("app");
const routes = ["usage", "accounts", "contacts", "events", "settings"];
const route = () => { const r = location.hash.replace("#/", ""); return routes.includes(r) ? r : "usage"; };
const BOT = "my_fi_monitor_bot";
const scanSplit = (a) => {
  const st = a.auto ? t("scan.state.on") : t("scan.state.off");
  return `<span class="menuwrap"><button class="btn icon ghost togg scanbtn" aria-pressed="${a.auto ? "true" : "false"}" aria-haspopup="menu" aria-expanded="false" data-act="menu" data-k="${a.id}" aria-label="${t("scan.auto")}：${st}" title="${t("scan.auto")}：${st}">${ic("refresh")}</button><div class="menupanel" role="menu" hidden><button role="menuitem" data-act="rescan" data-k="${a.id}">${ic("refresh")}<span>${t("scan.now")}</span></button><div class="menusep" role="separator"></div><button role="menuitemradio" aria-checked="${!a.auto}" data-act="auto-set" data-k="${a.id}" data-v="0">${a.auto ? "" : ic("check")}<span>${t("scan.auto")}：${t("scan.off")}</span></button><button role="menuitemradio" aria-checked="${a.auto}" data-act="auto-set" data-k="${a.id}" data-v="1">${a.auto ? ic("check") : ""}<span>${t("scan.auto")}：${t("scan.on")}</span></button></div></span>`;
};
const loginMenu = (a, bad = false) => {
  const st = bad ? t("login.bad") : t("login.ok");
  const auto = a.autologin ? t("login.state.on") : t("login.state.off");
  const label = `${st}（${t("login.auto")}：${auto}）`;
  return `<span class="menuwrap"><button class="btn icon ghost loginst ${bad ? "warnst" : "okst"}" aria-haspopup="menu" aria-expanded="false" data-act="menu" data-k="${a.id}" aria-label="${label}" title="${label}">${ic(bad ? "shieldalert" : "shieldcheck")}</button><div class="menupanel" role="menu" hidden><button role="menuitem" data-act="login" data-k="${a.id}">${ic("shieldcheck")}<span>${t("set.s1.redo")}</span></button><div class="menusep" role="separator"></div><button role="menuitemradio" aria-checked="${!a.autologin}" data-act="autologin-set" data-k="${a.id}" data-v="0">${a.autologin ? "" : ic("check")}<span>${t("login.auto")}：${t("scan.off")}</span></button><button role="menuitemradio" aria-checked="${a.autologin}" data-act="autologin-set" data-k="${a.id}" data-v="1">${a.autologin ? ic("check") : ""}<span>${t("login.auto")}：${t("login.on")}</span></button></div></span>`;
};
const tgOf = (c) => c.fiName?.match(/tg-\d+/)?.[0] ?? null;
const recState = (c) => { const tg = tgOf(c); return !tg ? null : subContacts.some((x) => x.tg === tg) ? "in" : "new"; };
const recMark = (c, a) => {
  if (!a.recog || c.role === "main") return "";
  const st = recState(c);
  if (st === "in") return `<span class="rec ok" role="img" aria-label="${t("rec.in")}" title="${t("rec.in")}">${ic("usercheck")}</span>`;
  if (st === "new") { const l = t("rec.new", { tg: tgOf(c) }); return `<button class="btn icon ghost rec" data-act="add-tg" data-k="${c.id}" aria-label="${l}" title="${l}">${ic("userplus")}</button>`; }
  return "";
};
const cardsOf = (ct) => cards().filter((x) => x.contact === ct.name).map((x) => x.name);
let openAcct = new Set(), chartAcct = "a1", tokenErr = false, tokState = "idle", sched = "6", subContacts = D.contacts.slice(), dlg = null;

const needsAttention = (k) => (k === "accounts" ? !S.running() || S.get("health") === "login" : k === "settings" ? S.get("health") === "telegram" : false);
function shell(body) {
  const r = route();
  return `<header class="page-head row between"><div class="row"><span class="brand-icon" aria-hidden="true">◉</span><strong style="font-size:var(--t-lg)">${t("app")}</strong><span class="muted sm">0.1.0</span></div><span class="muted sm hide-sm">${t("demo")}</span></header>
  <div class="layout"><nav class="nav" aria-label="主导航">${routes.map((k) => `<a class="tab" href="#/${k}" ${r === k ? 'aria-current="page"' : ""}>${t("nav." + k)}${needsAttention(k) ? `<span class="dot" role="img" aria-label="${t("set.status.fixed")}"></span>` : ""}</a>`).join("")}</nav><main class="main" id="main">${body}</main></div>`;
}
const ago = (n) => (n === 0 ? t("ago.now") : t("ago.min", { n }));

/* ---------- 概览 ---------- */
const ICON = { ok: "", warn: "▲ ", bad: "▲ " };
/* 副卡断开：只有断开，没有恢复。状态由「原型控制」的 dcs 作用在第一张可断开的副卡上，页内点击走同一套 */
const dcTarget = () => cards().find((c) => c.role !== "main" && !c.disconnected);
const dcState = (c) => c.dcLocal ?? (c === dcTarget() ? S.get("dcs") : "normal");
function dcButton(c) {
  const st = dcState(c);
  if (st === "busy") return `<button class="btn icon ghost" disabled aria-busy="true" aria-label="${t("usage.dc")}：${t("usage.dc.busy")}" title="${t("usage.dc.busy")}"><span class="spin"></span></button>`;
  const warn = st === "failed" || st === "unknown" ? `<span class="warnmark" role="img" aria-label="${t("usage.dc." + st)}" title="${t("usage.dc." + st + "Tip")}">${ic("alert")}</span>` : "";
  return `<span class="row" style="justify-content:center;gap:0">${warn}${ibtn("unplug", t("usage.dc"), "dc", `data-k="${c.id}"`, "")}</span>`;
}
function acctTable(a, dcOn) {
  return `<section class="group stack" aria-label="${esc(a.name)}"><div class="row between" style="flex-wrap:wrap"><div><h2><span class="acct-dot" style="--acct:var(--acct-${accounts().findIndex((x) => x.id === a.id) + 1})" aria-hidden="true">●</span> ${esc(a.name)}</h2><p class="sm muted">${t("usage.cycle", { range: a.cycle.range, n: a.cycle.daysLeft })}</p></div><p class="num" style="font-size:var(--t-xl);font-weight:600;line-height:1.1">${total(a.id)}<span class="muted sm" style="font-weight:400"> GB</span></p></div>
  <div style="overflow-x:auto"><table class="table"><thead><tr>${th("sim", "卡", 'style="min-width:190px"', "", true)}${th("gauge", "用量", 'style="width:34%"')}${th("user", "联系人", 'class="hide-sm"')}${th("activity", "状态")}${th("unplug", t("usage.dc"), 'style="text-align:center"')}</tr></thead><tbody>${sorted(a.id).map((c) => `<tr><td><b>${cname(c)}</b></td><td><div class="row between sm num"><span>${c.used.toFixed(2)} / ${c.limit} GB</span><span class="muted">${pct(c)}%</span></div>${cardBar(c)}</td><td class="hide-sm">${c.contact ? esc(c.contact) : `<span class="badge warn">${t("card.nocontact")}</span>`}</td><td>${c.disconnected ? `<span class="badge">${t("usage.dc.done")}</span>` : `<span class="badge ${level(c)}">${ICON[level(c)]}${levelText(c)}</span>`}</td><td style="text-align:center">${c.role === "main" ? '<span class="muted">—</span>' : dcOn && !c.disconnected && dcState(c) !== "done" ? dcButton(c) : `<button class="btn icon" disabled aria-label="${t("usage.dc")}（${c.disconnected || dcState(c) === "done" ? t("usage.dc.done") : t("usage.dc.off")}）" title="${c.disconnected || dcState(c) === "done" ? t("usage.dc.done") : t("usage.dc") + "：" + t("usage.dc.offTip")}">${ic("unplug")}</button>`}</td></tr>`).join("")}</tbody></table></div></section>`;
}
function usage() {
  if (!S.running()) return `<h1>${t("usage.title")}</h1><section class="group empty"><h2>${t("usage.empty.t")}</h2><a class="btn primary" href="#/accounts">${t("usage.empty.cta")}</a></section>`;
  const worst = sorted().find((c) => level(c) !== "ok");
  const nc = noContact();
  const dcOn = S.get("dc") === "on";
  const accts = accounts();
  const busy = S.get("busy") === "1";
  const ca = accts.find((a) => a.id === chartAcct) ?? accts[0];
  const daily = D.daily[ca.id], max = Math.max(...daily);
  return `<div class="row between" style="flex-wrap:wrap"><div><h1>${t("usage.title")}</h1><p class="muted">${accts.length > 1 ? `${accts.length} 个 Fi 账号 · ${cards().length} 张卡` : ""}</p></div>
    <div class="row"><span class="sm muted">${t("pop.last", { t: ago(0) })}</span><button class="btn icon primary" data-act="update" aria-label="${t("pop.update")}" title="${t("pop.update")}" ${busy ? "disabled" : ""}>${busy ? '<span class="spin"></span>' : ic("refresh")}</button></div></div>
  ${healthBanner()}
  <section class="group row" style="flex-wrap:wrap;gap:var(--s3)" aria-label="状态">${worst ? `<span class="badge ${level(worst)}">${ICON[level(worst)]}${t("usage.warn", { name: esc(worst.name), p: pct(worst) })}</span>` : `<span class="badge ok">✓ ${t("usage.ok")}</span>`}${nc.length ? `<span class="badge warn">${t("usage.nocontact", { n: nc.length })} · <a class="link" href="#/contacts" aria-label="${t("pop.nocontact.cta")}" title="${t("pop.nocontact.cta")}" style="display:inline-flex;vertical-align:middle">${ic("plus")}</a></span>` : ""}</section>
  ${accts.map((a) => acctTable(a, dcOn)).join("")}
  <section class="group stack"><div class="row between" style="flex-wrap:wrap"><div><h2 title="${t("usage.dailyNote")}">${t("usage.daily")}</h2></div>${accts.length > 1 ? `<select data-act="chart-acct" aria-label="账号" style="min-height:36px;border-radius:10px;border:1px solid var(--line);background:var(--surface);padding:0 8px">${accts.map((a) => `<option value="${a.id}" ${a.id === ca.id ? "selected" : ""}>${esc(a.name)}</option>`).join("")}</select>` : ""}</div><svg viewBox="0 0 400 120" role="img" aria-label="${t("usage.daily")} ${esc(ca.name)}" style="width:100%;height:auto"><defs><linearGradient id="dg" gradientUnits="userSpaceOnUse" x1="0" y1="110" x2="0" y2="10"><stop offset="0" style="stop-color:var(--bar-g)"/><stop offset=".4" style="stop-color:var(--bar-g)"/><stop offset=".75" style="stop-color:var(--bar-y)"/><stop offset="1" style="stop-color:var(--bar-r)"/></linearGradient></defs>${daily.map((v, i) => `<rect x="${i * 20 + 3}" y="${110 - (v / max) * 100}" width="14" height="${(v / max) * 100}" rx="3" fill="url(#dg)"/>`).join("")}<line x1="0" y1="110" x2="400" y2="110" stroke="var(--line)"/></svg><div class="row between sm muted"><span>${ca.cycle.range.split(" – ")[0]}</span><span>最高 ${max} GB / 天</span><span>${daily.length} 天</span></div></section>`;
}

/* ---------- 联系人 ---------- */
function contacts() {
  const meOk = S.get("setup") === "done";
  const rows = subContacts.map((c) => `<tr><td><b>${esc(c.name)}</b></td><td>${c.status === "connected" ? `<span class="badge ok">${t("contacts.connected")}</span>` : c.status === "pending" ? `<span class="badge warn" title="${t("contacts.notifyNone")}">${t("contacts.waiting")}</span>` : `<span class="badge">${t("contacts.notinvited")}</span>`}</td><td class="hide-sm">${cchips(cardsOf(c))}</td><td style="text-align:right;white-space:nowrap">${c.status === "connected" ? ibtn("send", t("contacts.test"), "test") : c.tg ? "" : ibtn("link", t("contacts.reinvite"), "invite", `data-k="${c.key}"`)}${ibtn("pencil", `${t("contacts.edit")} ${esc(c.name)}`, "edit")}${ibtn("trash", `${t("contacts.delete")} ${esc(c.name)}`, "del", `data-k="${c.key}"`)}</td></tr>`).join("");
  return `<div><h1>${t("contacts.title")}</h1></div>
  ${meOk ? "" : `<div class="strip" role="note"><span class="ico" aria-hidden="true">i</span><span class="grow">${t("contacts.noneBlocked")}</span><a class="link" href="#/accounts" aria-label="${t("contacts.me.connect")}" title="${t("contacts.me.connect")}" style="display:inline-flex">${ic("link")}</a></div>`}
  <section class="group stack"><div class="row between"><h2>${t("contacts.sub")}</h2><button class="btn icon primary" data-act="add" aria-label="${t("contacts.add")}" ${meOk ? `title="${t("contacts.add")}"` : `disabled title="${t("contacts.noneBlocked")}"`}>${ic("plus")}</button></div>
  
  ${subContacts.length ? `<div style="overflow-x:auto"><table class="table"><thead><tr>${th("user", "名称")}${th("activity", "状态")}${th("sim", "负责的卡", 'class="hide-sm"')}<th></th></tr></thead><tbody>${rows}</tbody></table></div>` : `<p class="muted">${t("contacts.none")}</p>`}</section>`;
}

/* ---------- 提醒记录 ---------- */
function events() {
  return `<div><h1>${t("events.title")}</h1></div><section class="group">${D.events.length ? `<ul style="list-style:none;margin:0;padding:0">${D.events.map((e) => `<li class="row" style="padding:var(--s3) 0;border-bottom:1px solid var(--line)"><span class="badge ${e.level}" aria-hidden="true">${e.level === "ok" ? "✓" : "!"}</span><div class="grow"><b>${esc(e.title)}</b><div class="sm muted">${esc(e.detail)}</div></div><span class="sm muted">${esc(e.t)}</span></li>`).join("")}</ul>` : `<p class="empty muted">${t("events.empty")}</p>`}</section>`;
}

/* ---------- 基本设置 ---------- */
const stepIdx = () => ({ checking: 1, fresh: 1, waiting: 1, failed: 1, scanning: 2, token: 3, tg: 3, done: 4 })[S.get("setup")];
function step(n, title, optional, body) {
  const cur = stepIdx();
  const cls = n < cur ? "done" : n === cur ? "active" : "locked";
  return `<li class="step ${cls}" ${cls === "active" ? 'aria-current="step"' : ""}><span class="mark" aria-hidden="true">${cls === "done" ? "✓" : n}</span><div class="stack" style="gap:var(--s3)"><h3 style="font-size:var(--t-base);font-weight:600">${title}${optional ? ` <span class="badge">${t("set.start.optional")}</span>` : ""}</h3>${cls === "locked" ? "" : body}</div></li>`;
}
function acctRows(withActions) {
  return accounts().map((a, i) => `<div class="row between" style="flex-wrap:wrap;padding:var(--s2) 0"><div><b>${esc(a.name)}</b></div>${withActions ? `<div class="row">${loginMenu(a, false)}${accounts().length > 1 ? ibtn("trash", `${t("acct.remove")} ${esc(a.name)}`, "rm-acct", `data-k="${a.id}"`) : ""}</div>` : ""}</div>`).join("");
}
function addAcct() {
  if (S.get("busy") === "2") return `<span class="row sm muted" role="status"><span class="spin"></span>${t("acct.waiting")}</span>`;
  return `<button class="btn icon" data-act="add-acct" aria-label="${t("acct.add")}" title="${t("acct.add")}">${ic("plus")}</button>`;
}
function s1() {
  const s = S.get("setup");
  if (stepIdx() > 1) return `${acctRows(true)}`;
  if (s === "checking") return `<div class="row" role="status"><span class="spin"></span><p>${t("set.s1.checking")}</p></div>`;
  if (s === "waiting") return `<div class="row" role="status"><span class="spin"></span><p>${t("set.s1.waiting")}</p></div><div class="row">${ibtn("refresh", t("set.s1.reopen"), "login", "", "")}${ibtn("x", t("set.s1.cancel"), "cancel-login")}</div>`;
  return `${s === "failed" ? `<div class="banner" role="alert"><span aria-hidden="true">!</span><p class="grow" style="color:var(--fg)">${t("set.s1.failed")}</p></div>` : ``}<button class="btn primary" style="width:fit-content" data-act="login">${t("set.s1.cta")} ↗</button>`;
}
function cardList() {
  const ignored = D.cards.filter((c) => D.removed.includes(c.id) && accounts().some((a) => a.id === c.acct));
  return `${accounts().map((a) => `<div class="cardpick" role="group" aria-label="${esc(a.name)}">${accounts().length > 1 ? `<div class="sm muted" style="padding:var(--s2) var(--s4)">${esc(a.name)}</div>` : ""}${cards(a.id).map((c) => `<label style="justify-content:space-between"><span class="grow"><b>${cname(c)}</b></span><button type="button" class="btn icon ghost" data-act="del-card" data-k="${c.id}" aria-label="${t("card.remove")} ${esc(c.name)}" title="${t("card.remove")}">${ic("trash")}</button></label>`).join("") || `<p class="muted sm" style="padding:var(--s3) var(--s4)">没有卡</p>`}</div>`).join("")}${ignored.length ? `<p class="sm muted">${t("card.ignored", { n: ignored.length })}：${ignored.map((c) => `${cname(c)} <button class="btn icon ghost" data-act="restore" data-k="${c.id}" aria-label="${t("card.restore")} ${esc(c.name)}" title="${t("card.restore")}">${ic("undo")}</button>`).join("；")}</p>` : ""}`;
}
function s2() {
  if (S.get("setup") === "scanning") return `<div class="row" role="status"><span class="spin"></span><p>${t("set.s1.found")}${t("set.s2.scanning")}</p></div>`;
  return `<p class="muted">${t("set.s2.auto", { n: cards().length })} ${ibtn("refresh", t("set.s2.rescan"), "rescan")}</p>${cardList()}`;
}
function s3() {
  const s = S.get("setup");
  if (stepIdx() > 3) return `<p class="muted">${t("set.s3.done", { bot: BOT })} ${ibtn("send", t("set.s3.test"), "test")}${ibtn("swap", t("set.s3.replace"), "replace-bot")}</p>`;
  if (s === "token") {
    const state = tokState === "verifying" ? `<div class="row" role="status"><span class="spin"></span><p>${t("set.s3.verifying")}</p></div>` : tokState === "ok" ? `<p role="status" style="color:var(--ok)">✓ ${t("set.s3.verified", { bot: BOT })}</p>` : "";
    const chip = S.get("clip") === "on" && tokState === "idle" ? `<div class="row between" style="padding:var(--s3);border-radius:var(--r);background:var(--surface-2)"><span class="sm">${t("set.s3.clip", { last4: "xQ9f" })}</span>${ibtn("check", t("set.s3.clipUse"), "paste-token", "", "")}</div>` : "";
    return `<p class="muted">${t("set.s3.howto")}</p><div class="row" style="flex-wrap:wrap"><button class="btn primary" data-act="paste-token" ${tokState === "idle" ? "" : "disabled"}>${ic("clipboard")}${t("set.s3.paste")}</button><a class="btn" href="https://t.me/BotFather" target="_blank" rel="noopener">${t("set.s3.openbf")} ↗</a></div>${chip}${state}
    <details ${tokenErr ? "open" : ""}><summary class="sm muted">${t("set.s3.manual")}</summary><form class="stack" data-act="save-token" style="gap:var(--s3);margin-top:var(--s3)"><div class="field"><label for="tok" class="sr-only" style="position:absolute;left:-9999px">${t("set.s3.token")}</label><input id="tok" type="password" autocomplete="off" placeholder="${t("set.s3.tokenPh")}" ${tokenErr ? 'aria-invalid="true" aria-describedby="tok-e"' : ""}>${tokenErr ? `<span class="err" id="tok-e">${t("set.s3.tokenBad")}</span>` : ""}</div><button class="btn icon primary" aria-label="${t("set.s3.save")}" title="${t("set.s3.save")}">${ic("check")}</button></form></details>`;
  }
  const wait = S.get("busy") === "1";
  return `<p class="muted">${t("set.s3.connectLead", { bot: BOT })}</p>${wait ? `<div class="row" role="status"><span class="spin"></span><p>${t("set.s3.waiting")}</p></div>` : `<button class="btn primary" style="width:fit-content" data-act="connect-tg">${t("set.s3.connect")} ↗</button>`}`;
}
function statusRow(label, badge, text, actions) {
  return `<div class="row between" style="padding:var(--s3) 0;flex-wrap:wrap;border-bottom:1px solid var(--line)"><div class="row"><b style="min-width:7em">${label}</b>${badge}<span class="muted sm">${text}</span></div><div class="row">${actions}</div></div>`;
}
function settingsParts() {
  const h = S.get("health");
  const checklist = `<section class="group stack" aria-labelledby="st"><div class="row between"><h2 id="st">${t("set.start.title")}</h2><span class="badge">${Math.min(stepIdx() - 1, 3)} / 3</span></div><ol class="steps">${step(1, t("set.s1"), false, s1())}${step(2, t("set.s2"), false, s2())}${step(3, t("set.s3"), false, s3())}</ol></section>`;
  const loginBad = h === "login", tgBad = h === "telegram";
  const inp = "min-height:32px;border-radius:8px;border:1px solid var(--line);background:var(--surface);padding:0 8px";
  const cardTable = (a) => `<div style="overflow-x:auto"><table class="table"><thead><tr>${th("sim", "卡", 'style="min-width:190px"', "", true)}${th("gauge", t("set.cards.limit"), "", "GB")}${th("bell", t("set.cards.warn"), "", "%")}${th("unplug", t("card.autodisc"), 'style="text-align:center"')}${th("user", t("set.cards.contact"))}${th("trash", t("card.remove"), 'style="text-align:center"')}</tr></thead><tbody>${cards(a.id).map((c) => `<tr><td><b>${cname(c)}</b>${recMark(c, a)}</td><td><input class="num" type="number" min="1" value="${c.limit}" aria-label="${esc(c.name)} ${t("set.cards.limit")}" style="width:72px;${inp}"></td><td><input class="num" type="number" min="1" max="100" value="${c.warn}" aria-label="${esc(c.name)} ${t("set.cards.warn")}" style="width:64px;${inp}"></td><td style="text-align:center"><button class="btn icon ghost togg warnon" aria-pressed="${c.autoDisc ? "true" : "false"}" data-act="toggle-ad" data-k="${c.id}" aria-label="${t("card.autodisc")}：${c.autoDisc ? t("rec.on") : t("rec.off")}" title="${t("card.autodisc")}：${c.autoDisc ? t("rec.on") : t("rec.off")}">${ic("unplug")}</button></td><td>${c.role === "main" ? esc(c.contact ?? "我") : `<select data-act="set-contact" data-k="${c.id}" aria-label="${esc(c.name)} ${t("set.cards.contact")}" style="${inp}"><option value="">${t("card.nocontact")}</option>${subContacts.map((x) => `<option ${x.name === c.contact ? "selected" : ""}>${esc(x.name)}</option>`).join("")}</select>`}</td><td style="text-align:center"><button class="btn icon ghost" data-act="del-card" data-k="${c.id}" aria-label="${t("card.remove")} ${esc(c.name)}" title="${t("card.remove")}">${ic("trash")}</button></td></tr>`).join("")}</tbody></table></div>`;
  const acctBlocks = accounts().map((a, i) => { const bad = loginBad && i === 0; return `<div class="stack" style="gap:var(--s2);padding:var(--s3) 0;${i ? "border-top:1px solid var(--line)" : ""}"><div class="row between" style="flex-wrap:wrap"><div class="row"><span class="acct-dot" style="--acct:var(--acct-${i + 1})" aria-hidden="true">●</span><b>${esc(a.name)}</b></div><div class="row">${loginMenu(a, bad)}<button class="btn icon ghost togg" aria-pressed="${a.recog ? "true" : "false"}" aria-label="${t("rec.label")}：${a.recog ? t("rec.on") : t("rec.off")}" title="${t("rec.label")}：${a.recog ? t("rec.on") : t("rec.off")}" data-act="toggle-rec" data-k="${a.id}">${ic("scan")}</button>${scanSplit(a)}${accounts().length > 1 ? ibtn("trash", `${t("acct.remove")} ${esc(a.name)}`, "rm-acct", `data-k="${a.id}"`) : ""}</div></div><details class="foldbox" data-acct="${a.id}" ${openAcct.has(a.id) ? "open" : ""}><summary class="fold"><span>${t("set.cards.summary", { n: cards(a.id).length })}</span><span class="chev">${ic("chevron")}</span></summary>${cardTable(a)}<button class="btn icon primary" style="margin-top:var(--s3)" data-act="save-cards" aria-label="${t("set.save")}" title="${t("set.save")}">${ic("check")}</button></details></div>`; }).join("");
  const status = `<section class="group stack" aria-label="${t("nav.accounts")}">${acctBlocks}</section>`;
  const alertSec = `<section class="group stack"><h2>${t("set.alerts")}</h2>${!S.running() ? statusRow(t("set.status.tg"), `<span class="badge">未连接</span>`, "", `${ilink("link", t("contacts.me.connect"), "#/accounts", "")}`) : statusRow(t("set.status.tg"), tgBad ? `<span class="badge bad">${t("h.telegram.t")}</span>` : `<span class="badge ok">已连接</span>`, `@${BOT}`, `${ibtn("send", t("set.s3.test"), "test")}${ibtn("swap", t("set.s3.replace"), "replace-bot")}`)}</section>`;
  const prefs = `<section class="group stack"><h2>${t("set.collect")}</h2><div class="field"><label for="iv" class="sr-only" style="position:absolute;left:-9999px">${t("set.collect")}</label><select id="iv" data-act="sched" title="${t("set.collect.note")}">${[2, 6, 12, 24].map((n) => `<option value="${n}" ${String(n) === sched ? "selected" : ""}>${t("set.collect.opt", { n })}</option>`).join("")}</select></div></section>
  <section class="group row between" style="flex-wrap:wrap"><h2>${t("set.appearance")}</h2><div class="field" style="min-width:180px"><label class="sr-only" for="th" style="position:absolute;left:-9999px">${t("set.theme")}</label><select id="th" data-act="theme">${["system", "light", "dark"].map((v) => `<option value="${v}" ${S.get("theme") === v ? "selected" : ""}>${t("set.theme." + v)}</option>`).join("")}</select></div></section>`;
  return { status, alertSec, prefs, checklist };
}
function accountsPage() {
  const x = settingsParts();
  return `<div class="row between"><h1>${t("nav.accounts")}</h1>${S.running() ? addAcct() : ""}</div>${S.running() ? x.status : x.checklist}`;
}
function settings() {
  const x = settingsParts();
  return `<h1>${t("set.title")}</h1>${x.alertSec}${x.prefs}`;
}

function render() {
  app.querySelectorAll("details[data-acct]").forEach((d) => (d.open ? openAcct.add(d.dataset.acct) : openAcct.delete(d.dataset.acct)));
  const r = route();
  app.innerHTML = shell({ usage, accounts: accountsPage, contacts, events, settings }[r]());
  document.title = `${t("nav." + r)} · ${t("app")}`;
  if (tokenErr) document.getElementById("tok")?.focus();
}
function toastMsg(m, undo) { const n = document.createElement("div"); n.className = "group row"; n.setAttribute("role", "status"); n.style.cssText = "position:fixed;left:50%;bottom:24px;transform:translateX(-50%);border:1px solid var(--line);z-index:10;padding:var(--s3) var(--s4)"; n.textContent = m; if (undo) { const b = document.createElement("button"); b.className = "btn icon ghost"; b.setAttribute("aria-label", t("card.undo")); b.title = t("card.undo"); b.innerHTML = ic("undo"); b.onclick = () => { undo(); n.remove(); }; n.append(b); } document.body.append(n); setTimeout(() => n.remove(), undo ? 5000 : 2200); }
function openDialog(html, onClose) { dlg?.remove(); dlg = document.createElement("dialog"); dlg.innerHTML = html; document.body.append(dlg); dlg.addEventListener("close", () => { dlg.remove(); onClose?.(); }); dlg.showModal(); return dlg; }

app.addEventListener("toggle", (e) => { const id = e.target.dataset?.acct; if (id) e.target.open ? openAcct.add(id) : openAcct.delete(id); }, true);
const closeMenus = () => document.querySelectorAll(".menupanel:not([hidden])").forEach((p) => { p.hidden = true; p.previousElementSibling?.setAttribute("aria-expanded", "false"); });
document.addEventListener("click", (e) => { if (!e.target.closest(".menuwrap")) closeMenus(); });
document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeMenus(); });
setInterval(() => { document.querySelectorAll(".scanbtn[aria-pressed=true]").forEach((b) => { b.classList.add("spin"); setTimeout(() => b.classList.remove("spin"), 900); }); }, 8000);
app.addEventListener("click", (e) => {
  const el = e.target.closest("[data-act]"); if (!el || el.tagName === "FORM" || el.tagName === "SELECT") return;
  const a = el.dataset.act;
  if (a === "login") flow.startLogin();
  else if (a === "cancel-login") flow.cancelLogin();
  else if (a === "menu") { const panel = el.nextElementSibling; const willOpen = panel.hidden; closeMenus(); panel.hidden = !willOpen; el.setAttribute("aria-expanded", String(willOpen)); }
  else if (a === "rescan") { closeMenus(); const b = app.querySelector(`.scanbtn[data-k="${el.dataset.k}"]`); b?.classList.add("spin"); setTimeout(() => { b?.classList.remove("spin"); toastMsg(t("scan.none")); }, 1000); }
  else if (a === "toggle-ad") { const c = D.cards.find((x) => x.id === el.dataset.k); c.autoDisc = !c.autoDisc; render(); }
  else if (a === "autologin-set") { D.accounts.find((x) => x.id === el.dataset.k).autologin = el.dataset.v === "1"; render(); }
  else if (a === "auto-set") { D.accounts.find((x) => x.id === el.dataset.k).auto = el.dataset.v === "1"; render(); }
  else if (a === "add-acct") { S.set({ busy: "2" }); setTimeout(() => { S.set({ accts: "2", busy: "0" }); toastMsg(t("acct.added", { name: "家人 Fi", n: 2 })); }, 2200); }
  else if (a === "rm-acct") { S.set({ accts: "1" }); }
  else if (a === "del-card") { const id = el.dataset.k, c = D.cards.find((x) => x.id === id); D.removed.push(id); render(); toastMsg(t("card.removed", { name: c.name }), () => { D.removed = D.removed.filter((x) => x !== id); render(); }); }
  else if (a === "restore") { D.removed = D.removed.filter((x) => x !== el.dataset.k); render(); }
  else if (a === "connect-tg") flow.connectTg();
  else if (a === "replace-bot") { S.set({ setup: "token" }); }
  else if (a === "test") toastMsg("测试消息已发送（原型：未真实发送）");
  else if (a === "update") { S.set({ busy: "1" }); setTimeout(() => { S.set({ busy: "0" }); toastMsg(t("pop.updated")); }, 1200); }
  else if (a === "add") addDialog();
  else if (a === "paste-token") pasteToken();
  else if (a === "save-cards") toastMsg(t("set.saved"));
  else if (a === "dc") dcDialog(D.cards.find((c) => c.id === el.dataset.k));
  else if (a === "add-tg") useTg(D.cards.find((x) => x.id === el.dataset.k));
  else if (a === "toggle-rec") { const ac = D.accounts.find((x) => x.id === el.dataset.k); ac.recog = !ac.recog; render(); }
  else if (a === "invite") inviteDialog(subContacts.find((c) => c.key === el.dataset.k));
  else if (a === "del") { const gone = subContacts.find((c) => c.key === el.dataset.k); D.cards.forEach((x) => { if (x.contact === gone?.name) x.contact = null; }); subContacts = subContacts.filter((c) => c.key !== el.dataset.k); render(); }
});
app.addEventListener("submit", (e) => {
  e.preventDefault();
  if (e.target.dataset.act === "save-token") { tokenErr = !flow.saveToken(document.getElementById("tok").value); if (!tokenErr) tokState = "idle"; render(); }
});
app.addEventListener("change", (e) => {
  if (e.target.dataset.act === "set-contact") { const c = D.cards.find((x) => x.id === e.target.dataset.k); c.contact = e.target.value || null; render(); return; }
  if (e.target.dataset.act === "chart-acct") { chartAcct = e.target.value; render(); }
  if (e.target.dataset.act === "theme") S.set({ theme: e.target.value });
  if (e.target.dataset.act === "sched") { sched = e.target.value; toastMsg(t("set.saved")); }
});
function pasteToken() {
  tokState = "verifying"; tokenErr = false; render();
  setTimeout(() => { tokState = "ok"; render(); setTimeout(() => { tokState = "idle"; flow.saveToken("example-not-a-real-token"); }, 800); }, 900);
}
function useTg(card) {
  const tg = tgOf(card);
  const dl = openDialog(`<form method="dialog" class="stack"><h2>${cname(card, false)} → <span class="code">${esc(tg)}</span></h2><p class="muted">${t("tg.warn")}</p><div class="row" style="justify-content:flex-end"><button class="btn" value="cancel" autofocus>${t("cancel")}</button><button class="btn primary" value="ok">${t("tg.use")}</button></div></form>`);
  dl.querySelector("form").addEventListener("submit", (e) => {
    if (e.submitter?.value !== "ok") return;
    const c = { key: "tg" + Date.now(), name: "Telegram …" + tg.slice(-4), tg, cards: [card.name], status: "pending" };
    subContacts.push(c); card.contact = c.name;
    setTimeout(render, 0);
  });
}
function dcDialog(c) {
  const d = openDialog(`<form method="dialog" class="stack"><h2>${t("usage.dc.t", { name: esc(c.name) })}</h2><p class="muted">${t("usage.dc.b")}</p><div class="row" style="justify-content:flex-end"><button class="btn" value="cancel" autofocus>${t("cancel")}</button><button class="btn danger" value="ok">${t("usage.dc.go")}</button></div></form>`);
  d.querySelector("form").addEventListener("submit", (e) => { if (e.submitter?.value === "ok") { c.dcLocal = "busy"; setTimeout(render, 0); setTimeout(() => { c.dcLocal = "done"; c.disconnected = true; render(); toastMsg(t("usage.dc.donetoast", { name: c.name })); }, 1800); } });
}
function addDialog() {
  const d = openDialog(`<form method="dialog" class="stack"><h2>${t("add.title")}</h2><div class="field"><label for="nm">${t("add.name")}</label><input id="nm" required></div><fieldset style="border:0;padding:0;margin:0" class="stack"><legend class="sm muted" style="padding:0">${t("add.cards")}</legend><div class="cardpick">${cards().filter((c) => c.role === "data").map((c) => `<label><input type="checkbox" name="c" value="${esc(c.name)}"><span>${accounts().length > 1 ? esc(D.accounts.find((a) => a.id === c.acct).name) + " · " : ""}${cname(c)}</span></label>`).join("")}</div></fieldset><div class="row" style="justify-content:flex-end"><button class="btn" value="cancel" formnovalidate>${t("cancel")}</button><button class="btn primary" value="ok">${t("add.submit")}</button></div></form>`);
  d.querySelector("form").addEventListener("submit", (e) => {
    if (e.submitter?.value !== "ok") return;
    const c = { key: "n" + Date.now(), name: d.querySelector("#nm").value, cards: [...d.querySelectorAll("[name=c]:checked")].map((x) => x.value), status: "pending" };
    subContacts.push(c); c.cards.forEach((n) => { const k = cardByName(n); if (k) k.contact = c.name; }); setTimeout(() => { render(); inviteDialog(c); }, 0);
  });
}
function inviteDialog(c) {
  const link = `https://t.me/${BOT}?start=Xk3f9aQ2`;
  const d = openDialog(`<div class="stack"><h2>${t("inv.title", { name: esc(c.name) })}</h2><p class="muted">${t("inv.body")}</p><div class="row"><input readonly value="${link}" aria-label="${t("copy")}" style="flex:1;min-height:40px;border-radius:var(--r);border:1px solid var(--line);background:var(--bg);padding:0 var(--s3)"><button class="btn icon" data-copy aria-label="${t("copy")}" title="${t("copy")}">${ic("copy")}</button></div><div class="row" role="status"><span class="spin"></span><p class="sm muted">${t("inv.waiting")}</p></div><div class="row" style="justify-content:flex-end"><button class="btn icon" data-close aria-label="${t("close")}" title="${t("close")}">${ic("x")}</button></div></div>`);
  d.querySelector("[data-copy]").onclick = (e) => { e.currentTarget.innerHTML = ic("check"); e.currentTarget.title = t("copied"); };
  d.querySelector("[data-close]").onclick = () => d.close();
  const timer = setTimeout(() => { c.status = "connected"; if (dlg === d) d.close(); render(); toastMsg(`${c.name} ${t("contacts.connected")}`); }, 4000);
  d.addEventListener("close", () => clearTimeout(timer), { once: true });
}
window.addEventListener("hashchange", render);
document.addEventListener("proto:state", render);
const dcAuto = () => { const c = dcTarget(); if (c && S.get("dcs") === "confirm" && !dlg?.open) dcDialog(c); };
document.addEventListener("proto:state", () => setTimeout(dcAuto, 0));
control(); render(); dcAuto();
