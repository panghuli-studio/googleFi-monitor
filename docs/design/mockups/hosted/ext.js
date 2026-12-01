// Reworked hosting card on the extension options page: when on, the server address is the main button (opens the hosted site), next to "Change server".
// When off, the card has only a title and a switch; the explanation and privacy consequences live in the turn-on dialog, not on the page.
// The extension is a single-user backend. With hosting on, its UI calls the server's API instead: the server collects, and edits in the extension are written to the server, the same as editing on the site.
// When the server is unreachable or the connection was removed, only the last data is shown and editing is disabled (user decision 2026-11-27: no edits offline).
// Standalone (not hosted) alerts use the user's own bot: the connection dialog takes a pasted token instead of a server address and pairing code.
const hic = HIC;
I["tg.none"] = I["tg.none.web"];
I_EN["tg.none"] = I_EN["tg.none.web"];
const baseTgHtml = tgHtml;
window.tgHtml = () => baseTgHtml().replace(/<form class="stack" data-tg="relay"[\s\S]*?<\/form>/, () => {
  const state = tokState === "verifying" ? `<div class="row" role="status"><span class="spin"></span><p>${t("set.s3.verifying")}</p></div>` : "";
  return `<div class="stack" style="gap:var(--s3)"><div class="row" style="flex-wrap:wrap"><button class="btn primary" data-tg="paste" ${tokState === "idle" ? "" : "disabled"}>${ic("clipboard")}${t("set.s3.paste")}</button><a class="btn" href="https://t.me/BotFather" target="_blank" rel="noopener">${t("set.s3.openbf")} ↗</a></div><p class="muted sm">${t("set.s3.howto")}</p>${state}</div>`;
});
S.set({ host: "ext", bot: "custom", ...hostedState({ hosting: "off", hb: "ok", conn: "ok" }) });
let serverUrl = S.get("hosting") === "on" ? "https://fi.example.net" : "";
const serverHost = () => (serverUrl || "https://fi.example.net").replace(/^https?:\/\//, "");
// Same rule as the server's PUBLIC_URL: public addresses need https; http is allowed only for localhost, private networks and tailnet.
const serverUrlOk = (v) => {
  let u; try { u = new URL(v); } catch { return false; }
  if (u.protocol === "https:") return true;
  return u.protocol === "http:" && /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|[^.]+$|.+\.(local|ts\.net)$)/.test(u.hostname);
};
const siteUrl = (hash = "") => `../extension/options.html?set=host:web,theme:${S.get("theme")}${hash}`;
const hosted = () => S.get("hosting") === "on";
const SITE = {
  ok: { cls: "ok", tip: "hd_site_ok", icon: "server" },
  login: { cls: "warn", tip: "hd_site_login", icon: "shieldalert" },
  offline: { cls: "bad", tip: "hd_site_off", icon: "alert" },
  gone: { cls: "bad", tip: "hd_site_gone", icon: "alert" }
};

// The extension has no hosting page (user, 2026-11-27): switch, server address, sync time and change-server are in the overview header; connected extensions are managed only on the site.
window.hostingCard = () => "";
window.shell = function (body) {
  const r = route();
  const nav = [...navRoutes, "faq"];
  return `<header class="page-head row between"><div class="row"><span class="brand-icon" aria-hidden="true">◉</span><strong style="font-size:var(--t-lg)">${t("app")}</strong><span class="muted sm">0.1.0</span></div><div class="row hbtns"><span class="muted sm hide-sm">${t("demo")}</span>${langMenu()}${themeMenu()}</div></header>
  <div class="layout"><nav class="nav" aria-label="${t("nav.main")}">${nav.map((k) => `<a class="tab" href="#/${k}" ${r === k ? 'aria-current="page"' : ""}>${t("nav." + k)}${k !== "faq" && k !== "hosting" && needsAttention(k) ? `<span class="dot" role="img" aria-label="${t("set.status.fixed")}"></span>` : ""}</a>`).join("")}</nav><main class="main" id="main">${body}</main></div>`;
};

/* Turn on / change: enter the server address → Chrome grants access to it → confirm on the server's page → done. */
function connectDialog() {
  const title = hosted() ? t("hd.host.change") : t("hd.host.on.t");
  const d = openDialog(`<form method="dialog" class="stack" novalidate><h2>${title}</h2><div class="field"><label class="sm" for="bu">${t("hd.host.url")}</label><input id="bu" class="inp" type="url" inputmode="url" autocomplete="url" spellcheck="false" placeholder="https://" value="${esc(serverUrl)}" style="width:100%" aria-describedby="bu-e"></div><p class="err sm row" id="bu-e" role="alert" style="color:var(--bad);gap:var(--s1)" hidden>${ic("alert")}<span></span></p><p class="muted sm">${t("hd.host.cost")}</p><div class="row" style="justify-content:flex-end"><button class="btn" value="cancel" formnovalidate>${t("cancel")}</button><button class="btn primary" value="ok">${t("hd.host.connect")}</button></div></form>`);
  const url = d.querySelector("#bu"), err = d.querySelector("#bu-e");
  const fail = (key) => { err.querySelector("span").textContent = t(key); err.hidden = false; url.setAttribute("aria-invalid", "true"); url.focus(); };
  url.addEventListener("input", () => { err.hidden = true; url.removeAttribute("aria-invalid"); });
  d.querySelector("form").addEventListener("submit", (e) => {
    if (e.submitter?.value !== "ok") return;
    e.preventDefault();
    const value = url.value.trim().replace(/\/+$/, "");
    if (!serverUrlOk(value)) return fail("hd.host.urlBad");
    const conn = S.get("conn");
    if (conn !== "ok") return fail("hd.host." + conn);
    d.querySelector("form").innerHTML = `<h2>${title}</h2><div class="stack" style="gap:var(--s1)"><span class="sm muted">${t("hd.pair.code")}</span><span class="code">K7M2</span></div><p class="row muted" role="status" style="gap:var(--s2)"><span class="spin"></span>${t("hd.host.waiting")}</p><div class="row between"><a class="link" href="${siteUrl("#/pair")}" target="_blank" rel="noopener">${t("hd.host.reopen")}</a><button class="btn" value="cancel">${t("cancel")}</button></div>`;
    const timer = setTimeout(() => { serverUrl = value; d.close(); S.set({ hosting: "on", hb: "ok" }); toastMsg(t("hd.host.ok")); }, 2600);
    d.addEventListener("close", () => clearTimeout(timer), { once: true });
  });
}
function offDialog() {
  const d = openDialog(`<form method="dialog" class="stack"><h2>${t("hd.host.off.t")}</h2><p class="muted">${t("hd.host.off.b")}</p><div class="row" style="justify-content:flex-end"><button class="btn" value="cancel" autofocus>${t("cancel")}</button><button class="btn primary" value="ok">${t("hd.host.off.go")}</button></div></form>`);
  d.querySelector("form").addEventListener("submit", (e) => { if (e.submitter?.value === "ok") setTimeout(() => S.set({ hosting: "off" }), 0); });
}

// Hosting switch on the left of the overview header: state at a glance and one-click toggle; followed by the server address when on (user, 2026-11-27).
function overviewHostSwitch() {
  const bar = app.querySelector("#main > .row.between"); if (!bar) return;
  bar.querySelector('.meta[data-tip-id="hosted"]')?.remove();
  const on = hosted(), s = SITE[S.get("hb")], host = serverHost(), gone = S.get("hb") === "gone";
  const off = S.get("hb") === "offline", when = off ? t("ago.min", { n: 47 }) : t("ago.now");
  const tip = { ok: "hd_site_ok", login: "hd_site_login", offline: "hd_site_off", gone: "hd_site_gone" }[S.get("hb")];
  const site = on ? `<a class="sitebtn sm ${s.cls}" ${gone ? 'href="#" data-act="hd-change"' : `href="${siteUrl()}" target="_blank" rel="noopener"`} aria-label="${tipOf(tip).tip.replace("{n}", when)}${t("p.k")}${host}" data-tip-id="${tip}" data-tip-v="${when}">${ic(s.icon)}<span class="host">${esc(host)}</span>${gone ? "" : hic("external")}</a><button class="btn icon ghost i32" data-act="hd-change" aria-label="${t("hd.host.change")}" data-tip-id="hd_change">${ic("swap")}</button>` : "";
  (bar.querySelector(".hleft") ?? bar).insertAdjacentHTML("afterbegin", `<div class="row hostquick"><button type="button" role="switch" class="sw" id="hq" data-act="hd-switch" aria-checked="${on}" aria-labelledby="hq-l" data-tip-id="${on ? "host_sw_on" : "host_sw_off"}"><i></i></button><label id="hq-l" for="hq" class="sm">${t("hd.host.title")}</label>${site}</div>`);
}
const EDIT = '[data-act="toggle-alert"], [data-act="edit-card"], [data-act="rename-start"], [data-act="toggle-rec"], [data-act="dc"], [data-act="add-acct"], [data-act="add-tg"], [data-act="add"], [data-act="edit-contact-full"], [data-act="del"], [data-act="invite"], [data-act="test"], [data-act="confirm-me"], [data-act="tg-open"], [data-act="tg-settings"], [data-act="notify-switch"], [data-act="update"], [data-act="restore"], [data-act="rescan"], .menuwrap > [data-act="menu"]:not(.themebtn):not(.langbtn)';
function lockEdits() {
  const when = t("ago.min", { n: 47 });
  app.querySelector("#main")?.insertAdjacentHTML("afterbegin", `<div class="strip bad" role="alert"><span class="ico" data-tip-id="ico_alert" aria-hidden="true">!</span><span class="grow"><b>${t("hd.offline.t")}</b> · ${t("hd.sync.at", { t: when })}</span></div>`);
  app.querySelectorAll(".badge a.link, .addrow .btn").forEach((a) => { a.setAttribute("aria-disabled", "true"); a.dataset.tipId = "hd_locked"; a.classList.add("dis"); a.removeAttribute("href"); });
  app.querySelectorAll(EDIT).forEach((b) => { b.setAttribute("aria-disabled", "true"); b.dataset.tipId = "hd_locked"; b.classList.add("dis"); });
  app.querySelectorAll('select[data-act="set-contact"], form[data-act="save-iv"] :is(input, select, button)').forEach((c) => { c.disabled = true; c.title = ""; });
}
const baseRender = render;
window.render = function () {
  baseRender();
  if (route() === "usage") overviewHostSwitch();
  if (hosted() && ["offline", "gone"].includes(S.get("hb"))) lockEdits();
};
document.addEventListener("proto:state", () => window.render());
window.addEventListener("hashchange", () => window.render());
matchMedia("(max-width: 760px)").addEventListener("change", () => window.render());

app.addEventListener("click", (e) => {
  const el = e.target.closest("[data-act]"); if (!el) return;
  const a = el.dataset.act;
  if (a === "hd-switch") hosted() ? offDialog() : connectDialog();
  else if (a === "hd-change") { e.preventDefault(); connectDialog(); }
});

addControls([
  ["hb", "服务器状态（托管开启时）", [["ok", "正常"], ["login", "服务器的 Fi 登录失效"], ["offline", "服务器连不上"], ["gone", "连接被网站解除"]]],
  ["conn", "点连接后的结果", [["ok", "成功"], ["unreachable", "连不上"], ["denied", "拒绝授权"], ["notServer", "不是本项目服务器"]]]
], ["host"]);
location.hash ||= "#/usage";
window.render();
