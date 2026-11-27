// 插件设置页的托管卡片重做：开启后后台地址就是主按钮（点开即托管网站），旁边一个「更换后台」。
// 关闭时卡片只有标题和开关；说明与隐私后果放进开启时的确认框，不常驻在页面上。
// 托管开启后，插件只展示后台的数据：联系人、提醒记录、告警与更新间隔都交给网站，导航里这两项直接打开网站。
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

window.hostingCard = function () {
  const on = hosted();
  const sw = `<button type="button" role="switch" class="sw" data-act="hd-switch" aria-checked="${on}" aria-label="${t("hd.host.title")}" data-tip-id="${on ? "host_sw_on" : "host_sw_off"}"><i></i></button>`;
  const faqLink = `<a class="btn icon ghost" href="#/faq" data-act="faq-link" data-faq="hosting" aria-label="${t("host.learn")}" data-tip-id="host_faq">${ic("circlehelp")}</a>`;
  const head = `<div class="hosthead"><h2 class="row" style="gap:var(--s2)">${ic("server")}${t("hd.host.title")}</h2>${faqLink}${sw}</div>`;
  if (!on) return `<section class="group stack" aria-label="${t("hd.host.title")}">${head}</section>`;
  const s = SITE[S.get("hb")], host = backendHost();
  const gone = S.get("hb") === "gone";
  const site = `<a class="sitebtn ${s.cls}" ${gone ? 'href="#" data-act="hd-change"' : `href="${siteUrl(S.get("hb") === "login" ? "#/usage" : "")}" target="_blank" rel="noopener"`} aria-label="${TIPS.items[s.tip].tip}：${host}" data-tip-id="${s.tip}">${ic(s.icon)}<span class="host">${esc(host)}</span>${gone ? "" : hic("external")}</a>`;
  const sync = S.get("hb") === "offline" ? `<span class="meta" role="img" data-tip-id="host_last" data-tip-v="${t("ago.min", { n: 47 })}" aria-label="${t("host.last", { n: t("ago.min", { n: 47 }) })}">${ic("clock")}${t("ago.min", { n: 47 })}</span>` : "";
  return `<section class="group stack" aria-label="${t("hd.host.title")}">${head}<div class="hostline">${site}${sync}<span class="grow"></span><button class="btn icon ghost" data-act="hd-change" aria-label="${t("hd.host.change")}" data-tip-id="hd_change">${ic("swap")}</button></div></section>`;
};
const baseSettings = settings;
window.settings = () => (hosted() ? `<h1 class="vh">${t("set.title")}</h1>${hostingCard()}` : baseSettings());

/* 开启 / 更换：选后台 → 打开网站确认 → 自动完成 */
function connectDialog() {
  const be = S.get("be");
  const choice = `<div class="choice" role="radiogroup" aria-label="${t("hd.host.url")}">
    <label><input type="radio" name="be" value="official" ${be === "official" ? "checked" : ""}><span class="grow"><b>${t("hd.host.official")}</b><small>${OFFICIAL}</small></span></label>
    <label><input type="radio" name="be" value="custom" ${be === "custom" ? "checked" : ""}><span class="grow"><b>${t("hd.host.custom")}</b><input id="bu" class="inp" type="url" inputmode="url" autocomplete="url" placeholder="https://" value="${esc(customUrl)}" aria-label="${t("hd.host.url")}" style="width:100%;margin-top:var(--s1)" ${be === "custom" ? "" : "hidden"}></span></label></div>`;
  const d = openDialog(`<form method="dialog" class="stack" novalidate><h2>${hosted() ? t("hd.host.change") : t("hd.host.on.t")}</h2>${choice}<p class="err sm row" id="bu-e" role="alert" style="color:var(--bad);gap:var(--s1)" hidden>${ic("alert")}${t("hd.host.urlBad")}</p><p class="muted sm">${t("hd.host.cost")}</p><div class="row" style="justify-content:flex-end"><button class="btn" value="cancel" formnovalidate>${t("cancel")}</button><button class="btn primary" value="ok">${t("hd.host.connect")}</button></div></form>`);
  const url = d.querySelector("#bu");
  d.addEventListener("change", (e) => { if (e.target.name === "be") { url.hidden = e.target.value !== "custom"; if (!url.hidden) url.focus(); } });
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

/* 托管时：联系人、提醒记录交给网站；概览只读 */
const SITE_ROUTES = ["contacts", "events"];
window.shell = function (body) {
  const r = route();
  const nav = navRoutes.map((k) => hosted() && SITE_ROUTES.includes(k)
    ? `<a class="tab" href="${siteUrl("#/" + k)}" target="_blank" rel="noopener" aria-label="${t("nav." + k)}（${t("hd.host.title")}）" data-tip-id="hd_managed">${t("nav." + k)}<span class="ext">${hic("external")}</span></a>`
    : `<a class="tab" href="#/${k}" ${r === k ? 'aria-current="page"' : ""}>${t("nav." + k)}${needsAttention(k) ? `<span class="dot" role="img" aria-label="${t("set.status.fixed")}"></span>` : ""}</a>`).join("");
  return `<header class="page-head row between"><div class="row"><span class="brand-icon" aria-hidden="true">◉</span><strong style="font-size:var(--t-lg)">${t("app")}</strong><span class="muted sm">0.1.0</span></div><div class="row"><span class="muted sm hide-sm">${t("demo")}</span>${themeMenu()}</div></header>
  <div class="layout"><nav class="nav" aria-label="主导航">${nav}<a class="tab faqlink" href="#/faq" ${r === "faq" ? 'aria-current="page"' : ""} aria-label="${t("nav.faq")}" data-tip-id="faq">${ic("circlehelp")}</a></nav><main class="main" id="main">${body}</main></div>`;
};
function readOnly() {
  if (!hosted() || route() !== "usage") return;
  app.querySelectorAll('.ctsel[data-act="set-contact"]').forEach((s) => { const span = document.createElement("span"); span.className = "sm"; span.textContent = s.selectedOptions[0]?.textContent ?? ""; s.replaceWith(span); });
  app.querySelectorAll('[data-act="toggle-alert"], [data-act="edit-card"], [data-act="rename-start"], [data-act="toggle-rec"], [data-act="dc"], [data-act="add-acct"], [data-act="add-tg"]').forEach((b) => { b.setAttribute("aria-disabled", "true"); b.dataset.tipId = "hd_ro"; b.classList.add("dis"); });
  app.querySelectorAll('[data-act="add-acct"]').forEach((b) => b.remove());
}
const baseRender = render;
window.render = function () { baseRender(); readOnly(); };
document.addEventListener("proto:state", () => window.render());
window.addEventListener("hashchange", () => window.render());
matchMedia("(max-width: 760px)").addEventListener("change", () => window.render());
// 托管时导航里的联系人、提醒记录是外链；直接用地址打开时回到概览
if (hosted() && SITE_ROUTES.includes(route())) location.hash = "#/usage";

app.addEventListener("click", (e) => {
  const el = e.target.closest("[data-act]"); if (!el) return;
  const a = el.dataset.act;
  if (a === "hd-switch") hosted() ? offDialog() : connectDialog();
  else if (a === "hd-change") { e.preventDefault(); connectDialog(); }
});

addControls([
  ["hb", "后台状态（托管开启时）", [["ok", "正常"], ["login", "后台 Fi 登录失效"], ["offline", "后台连不上"], ["gone", "连接被网站解除"]]],
  ["be", "连接的后台", [["official", "官方后台"], ["custom", "自建后台"]]]
], ["host"]);
location.hash ||= "#/settings";
window.render();
