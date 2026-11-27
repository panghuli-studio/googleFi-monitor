// 插件设置页的托管卡片重做：开启后后台地址就是主按钮（点开即托管网站），旁边一个「更换后台」。
// 关闭时卡片只有标题和开关；说明与隐私后果放进开启时的确认框，不常驻在页面上。
// 插件本身是单用户后台。开启托管后，插件界面改为直接调托管平台的同一套接口：由平台采集，插件里的改动直接写到平台，和网站上改是同一件事。
// 平台连不上或连接被解除时只显示最后一次的数据，编辑控件全部置灰（用户 2026-11-27 决定：离线不能改）。
// 独立模式（不托管）的告警直接用用户自己的机器人：连接弹窗是粘贴 token，不再是「后台地址 + 配对码」。
const hic = HIC;
I["tg.none"] = I["tg.none.web"];
const baseTgHtml = tgHtml;
window.tgHtml = () => baseTgHtml().replace(/<form class="stack" data-tg="relay"[\s\S]*?<\/form>/, () => {
  const state = tokState === "verifying" ? `<div class="row" role="status"><span class="spin"></span><p>${t("set.s3.verifying")}</p></div>` : "";
  return `<div class="stack" style="gap:var(--s3)"><div class="row" style="flex-wrap:wrap"><button class="btn primary" data-tg="paste" ${tokState === "idle" ? "" : "disabled"}>${ic("clipboard")}${t("set.s3.paste")}</button><a class="btn" href="https://t.me/BotFather" target="_blank" rel="noopener">${t("set.s3.openbf")} ↗</a></div><p class="muted sm">${t("set.s3.howto")}</p>${state}</div>`;
});
S.set({ host: "ext", ...hostedState({ hosting: "off", hb: "ok", be: "official" }) });
const OFFICIAL = "googlefi.panghuli.tech";
let customUrl = "https://fi.example.net";
const backendHost = () => (S.get("be") === "official" ? OFFICIAL : customUrl.replace(/^https:\/\//, ""));
const siteUrl = (hash = "") => `app.html?set=theme:${S.get("theme")}${hash}`;
const hosted = () => S.get("hosting") === "on";
const SITE = {
  ok: { cls: "ok", tip: "hd_site_ok", icon: "server" },
  login: { cls: "warn", tip: "hd_site_login", icon: "shieldalert" },
  offline: { cls: "bad", tip: "hd_site_off", icon: "alert" },
  gone: { cls: "bad", tip: "hd_site_gone", icon: "alert" }
};

// 托管开关和卡片放在左侧独立的「托管」页，基本设置里不再出现（用户 2026-11-27）
window.hostingCard = () => "";
function hostingSection() {
  const on = hosted();
  const sw = `<button type="button" role="switch" class="sw" data-act="hd-switch" aria-checked="${on}" aria-label="${t("hd.host.title")}" data-tip-id="${on ? "host_sw_on" : "host_sw_off"}"><i></i></button>`;
  const faqLink = `<a class="btn icon ghost" href="#/faq" data-act="faq-link" data-faq="hosting" aria-label="${t("host.learn")}" data-tip-id="host_faq">${ic("circlehelp")}</a>`;
  const head = `<div class="hosthead"><h2 class="row" style="gap:var(--s2)">${ic("server")}${t("hd.host.title")}</h2>${faqLink}${sw}</div>`;
  if (!on) return `<section class="group stack" aria-label="${t("hd.host.title")}">${head}</section>`;
  const s = SITE[S.get("hb")], host = backendHost();
  const gone = S.get("hb") === "gone";
  const site = `<a class="sitebtn ${s.cls}" ${gone ? 'href="#" data-act="hd-change"' : `href="${siteUrl(S.get("hb") === "login" ? "#/usage" : "")}" target="_blank" rel="noopener"`} aria-label="${TIPS.items[s.tip].tip}：${host}" data-tip-id="${s.tip}">${ic(s.icon)}<span class="host">${esc(host)}</span>${gone ? "" : hic("external")}</a>`;
  const off = S.get("hb") === "offline", when = off ? t("ago.min", { n: 47 }) : t("ago.now");
  const sync = `<span class="meta" role="img" data-tip-id="hd_synced" data-tip-v="${when}" aria-label="${t("hd.sync.at", { t: when })}">${ic("clock")}${when}</span>`;
  return `<section class="group stack" aria-label="${t("hd.host.title")}">${head}<div class="hostline">${site}${sync}<span class="grow"></span><button class="btn icon ghost" data-act="hd-change" aria-label="${t("hd.host.change")}" data-tip-id="hd_change">${ic("swap")}</button></div></section>`;
}
// 插件和网站调同一套平台接口，所以插件的托管页也列出这个账号下连着的全部浏览器；本机那行不给断开，断开本机就是关托管
let EXTS = [
  { id: "x1", name: "MacBook Air · Chrome", sync: 0, self: true },
  { id: "x2", name: "Windows 台式机 · Chrome", sync: 26 }
];
function extList() {
  const rows = EXTS.map((x) => {
    const when = x.sync === 0 ? t("ago.now") : t("ago.min", { n: x.sync });
    const op = x.self ? "" : `<button class="btn icon ghost" data-act="ext-unpair" data-k="${x.id}" aria-label="${t("hd.ext.unpair.go")} ${esc(x.name)}" data-tip-id="hd_ext_unpair">${ic("unplug")}</button>`;
    return `<li><span class="muted" style="display:inline-flex" aria-hidden="true">${hic("chrome")}</span><span class="who">${esc(x.name)}</span>${x.self ? `<span class="badge" style="flex:none">${t("hd.ext.self")}</span>` : ""}<span class="metas"><span class="meta" role="img" data-tip-id="hd_ext_sync" data-tip-v="${when}" aria-label="${t("hd.ext.seen", { t: when })}">${ic("clock")}${when}</span></span><span class="ops">${op}</span></li>`;
  }).join("");
  return `<section class="group stack"><h2>${t("hd.ext.title")}</h2><ul class="objlist">${rows}</ul></section>`;
}
const hostingPage = () => `<h1 class="vh">${t("nav.hosting")}</h1>${hostingSection()}${hosted() && S.get("hb") !== "gone" ? extList() : ""}`;
const onHostingPage = () => location.hash === "#/hosting";
window.shell = function (body) {
  const r = onHostingPage() ? "hosting" : route();
  const nav = [...navRoutes.slice(0, 3), "hosting", ...navRoutes.slice(3), "faq"];
  return `<header class="page-head row between"><div class="row"><span class="brand-icon" aria-hidden="true">◉</span><strong style="font-size:var(--t-lg)">${t("app")}</strong><span class="muted sm">0.1.0</span></div><div class="row"><span class="muted sm hide-sm">${t("demo")}</span>${themeMenu()}</div></header>
  <div class="layout"><nav class="nav" aria-label="主导航">${nav.map((k) => `<a class="tab" href="#/${k}" ${r === k ? 'aria-current="page"' : ""}>${t("nav." + k)}${k !== "faq" && k !== "hosting" && needsAttention(k) ? `<span class="dot" role="img" aria-label="${t("set.status.fixed")}"></span>` : ""}</a>`).join("")}</nav><main class="main" id="main">${body}</main></div>`;
};

/* 开启 / 更换：选后台 → 打开网站确认 → 自动完成 */
function connectDialog() {
  const be = S.get("be");
  const choice = `<div class="choice" role="radiogroup" aria-label="${t("hd.host.url")}">
    <label><input type="radio" name="be" value="official" ${be === "official" ? "checked" : ""}><span class="grow"><b>${t("hd.host.official")}</b><small>${OFFICIAL}</small></span></label>
    <label><input type="radio" name="be" value="custom" ${be === "custom" ? "checked" : ""}><span class="grow"><b>${t("hd.host.custom")}</b><input id="bu" class="inp" type="url" inputmode="url" autocomplete="url" placeholder="https://" value="${esc(customUrl)}" aria-label="${t("hd.host.url")}" style="width:100%;margin-top:var(--s1)" ${be === "custom" ? "" : "hidden"}></span></label></div>`;
  const d = openDialog(`<form method="dialog" class="stack" novalidate><h2>${hosted() ? t("hd.host.change") : t("hd.host.on.t")}</h2>${choice}<p class="err sm row" id="bu-e" role="alert" style="color:var(--bad);gap:var(--s1)" hidden>${ic("alert")}${t("hd.host.urlBad")}</p><p class="muted sm">${t("hd.host.cost")}</p><div class="row" style="justify-content:flex-end"><button class="btn" value="cancel" formnovalidate>${t("cancel")}</button><button class="btn primary" value="ok">${t("hd.host.connect")}</button></div></form>`);
  const url = d.querySelector("#bu");
  d.addEventListener("change", (e) => { if (e.target.name === "be") { url.hidden = e.target.value !== "custom"; d.querySelector("#bu-e").hidden = true; url.removeAttribute("aria-invalid"); if (!url.hidden) url.focus(); } });
  d.querySelector("form").addEventListener("submit", (e) => {
    if (e.submitter?.value !== "ok") return;
    e.preventDefault();
    const pick = d.querySelector("input[name=be]:checked").value;
    if (pick === "custom" && !/^https:\/\/[^\s/]+/.test(url.value.trim())) { d.querySelector("#bu-e").hidden = false; url.setAttribute("aria-invalid", "true"); url.focus(); return; }
    if (pick === "custom") customUrl = url.value.trim().replace(/\/+$/, "");
    d.querySelector("form").innerHTML = `<h2>${hosted() ? t("hd.host.change") : t("hd.host.on.t")}</h2><div class="stack" style="gap:var(--s1)"><span class="sm muted">${t("hd.pair.code")}</span><span class="code">K7M2</span></div><p class="row muted" role="status" style="gap:var(--s2)"><span class="spin"></span>${t("hd.host.waiting")}</p><div class="row between"><a class="link" href="${siteUrl("#/pair")}" target="_blank" rel="noopener">${t("hd.host.reopen")}</a><button class="btn" value="cancel">${t("cancel")}</button></div>`;
    const timer = setTimeout(() => { d.close(); S.set({ be: pick, hosting: "on", hb: "ok" }); toastMsg(t("hd.host.ok")); }, 2600);
    d.addEventListener("close", () => clearTimeout(timer), { once: true });
  });
}
function offDialog() {
  const d = openDialog(`<form method="dialog" class="stack"><h2>${t("hd.host.off.t")}</h2><p class="muted">${t("hd.host.off.b")}</p><div class="row" style="justify-content:flex-end"><button class="btn" value="cancel" autofocus>${t("cancel")}</button><button class="btn primary" value="ok">${t("hd.host.off.go")}</button></div></form>`);
  d.querySelector("form").addEventListener("submit", (e) => { if (e.submitter?.value === "ok") setTimeout(() => S.set({ hosting: "off" }), 0); });
}

// 概览页头左侧的托管开关：一眼看到开没开，直接切换；开启时跟着后台地址（用户 2026-11-27）
function overviewHostSwitch() {
  const bar = app.querySelector("#main > .row.between"); if (!bar) return;
  bar.querySelector('.meta[data-tip-id="hosted"]')?.remove();
  const on = hosted(), s = SITE[S.get("hb")], host = backendHost(), gone = S.get("hb") === "gone";
  const site = on ? `<a class="sitebtn sm ${s.cls}" ${gone ? 'href="#" data-act="hd-change"' : `href="${siteUrl()}" target="_blank" rel="noopener"`} aria-label="${TIPS.items[s.tip].tip}：${host}" data-tip-id="${s.tip}">${ic(s.icon)}<span class="host">${esc(host)}</span>${gone ? "" : hic("external")}</a>` : "";
  (bar.querySelector(".hleft") ?? bar).insertAdjacentHTML("afterbegin", `<div class="row hostquick"><button type="button" role="switch" class="sw" id="hq" data-act="hd-switch" aria-checked="${on}" aria-labelledby="hq-l" data-tip-id="${on ? "host_sw_on" : "host_sw_off"}"><i></i></button><label id="hq-l" for="hq" class="sm">${t("hd.host.title")}</label>${site}</div>`);
}
const EDIT = '[data-act="toggle-alert"], [data-act="edit-card"], [data-act="rename-start"], [data-act="toggle-rec"], [data-act="dc"], [data-act="add-acct"], [data-act="add-tg"], [data-act="add"], [data-act="edit-contact-full"], [data-act="del"], [data-act="invite"], [data-act="test"], [data-act="confirm-me"], [data-act="tg-open"], [data-act="tg-settings"], [data-act="notify-switch"], [data-act="update"], [data-act="restore"], [data-act="rescan"], [data-act="ext-unpair"], .menuwrap > [data-act="menu"]:not(.themebtn)';
function lockEdits() {
  const when = t("ago.min", { n: 47 });
  app.querySelector("#main")?.insertAdjacentHTML("afterbegin", `<div class="strip bad" role="alert"><span class="ico" data-tip-id="ico_alert" aria-hidden="true">!</span><span class="grow"><b>${t("hd.offline.t")}</b> · ${t("hd.sync.at", { t: when })}</span></div>`);
  app.querySelectorAll(".badge a.link, .addrow .btn").forEach((a) => { a.setAttribute("aria-disabled", "true"); a.dataset.tipId = "hd_locked"; a.classList.add("dis"); a.removeAttribute("href"); });
  app.querySelectorAll(EDIT).forEach((b) => { b.setAttribute("aria-disabled", "true"); b.dataset.tipId = "hd_locked"; b.classList.add("dis"); });
  app.querySelectorAll('select[data-act="set-contact"], form[data-act="save-iv"] :is(input, select, button)').forEach((c) => { c.disabled = true; c.title = ""; });
}
/* 托管时默认用官方机器人，除非在开启通知时选了自己的机器人 */
const baseRender = render;
window.render = function () {
  if (onHostingPage()) { app.innerHTML = shell(hostingPage()); document.title = `${t("nav.hosting")} · ${t("app")}`; }
  else baseRender();
  if (route() === "usage" && !onHostingPage()) { overviewHostSwitch(); labelAddAccount(); }
  if (hosted() && ["offline", "gone"].includes(S.get("hb"))) lockEdits();
  if (hosted() && S.get("bot") !== "custom") app.querySelectorAll(".tgstate span").forEach((n) => { if (n.textContent.startsWith("@")) n.textContent = "@googlefi_monitor_bot"; });
};
document.addEventListener("proto:state", () => window.render());
window.addEventListener("hashchange", () => window.render());
matchMedia("(max-width: 760px)").addEventListener("change", () => window.render());

app.addEventListener("click", (e) => {
  const el = e.target.closest("[data-act]"); if (!el) return;
  const a = el.dataset.act;
  if (a === "hd-switch") hosted() ? offDialog() : connectDialog();
  else if (a === "hd-change") { e.preventDefault(); connectDialog(); }
  else if (a === "ext-unpair" && el.getAttribute("aria-disabled") !== "true") {
    const x = EXTS.find((v) => v.id === el.dataset.k);
    const d = openDialog(`<form method="dialog" class="stack"><h2>${t("hd.ext.unpair.t", { name: esc(x.name) })}</h2><p class="muted">${t("hd.ext.unpair.b")}</p><div class="row" style="justify-content:flex-end"><button class="btn" value="cancel" autofocus>${t("cancel")}</button><button class="btn danger" value="ok">${t("hd.ext.unpair.go")}</button></div></form>`);
    d.querySelector("form").addEventListener("submit", (ev) => { if (ev.submitter?.value === "ok") setTimeout(() => { EXTS = EXTS.filter((v) => v !== x); window.render(); }, 0); });
  }
});

addControls([
  ["hb", "后台状态（托管开启时）", [["ok", "正常"], ["login", "后台 Fi 登录失效"], ["offline", "后台连不上"], ["gone", "连接被网站解除"]]],
  ["be", "连接的后台", [["official", "官方后台"], ["custom", "自建后台"]]]
], ["host"]);
location.hash ||= "#/hosting";
window.render();
