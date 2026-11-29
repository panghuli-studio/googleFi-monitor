const { cname, ic, ilink, esc, cardBar, total, level, levelText, healthBanner, stepsLeft, control, flow, sorted, noContact, badge, D } = P;
const root = document.getElementById("popup");
const bar = document.getElementById("toolbar");
let toast = "", checkTimer;
const OPT = "options.html";
const goto = (hash) => `${OPT}${location.search}${hash}`;
const SEVCLS = { warn: "sev-warn", bad: "sev-bad" };

function toolbar() {
  const b = badge();
  bar.innerHTML = `<span>Chrome 工具栏</span><span class="ext-icon" aria-hidden="true">◉${b ? `<span class="ext-badge ${b.cls}">${b.text}</span>` : ""}</span>`;
}
function headAction() {
  const h = S.get("health"), busy = S.get("busy") === "1";
  if (h === "login") return `<a class="btn primary compact" href="${goto("#/usage")}">${ic("shieldalert")}${t("pop.relogin")}</a>`;
  if (h === "telegram") return `<a class="btn primary compact" href="${goto("#/settings")}">${ic("send")}${t("pop.fixtg")}</a>`;
  const label = h === "collect" ? t("pop.retry") : t("pop.update");
  return `<button class="btn icon primary" data-act="update" aria-label="${label}" title="${label}" ${busy ? "disabled" : ""}>${busy ? '<span class="spin"></span>' : ic("refresh")}</button>`;
}
function head() {
  const s = S.get("setup"), h = S.get("health");
  const stale = h === "login" || h === "collect";
  const sub = S.running()
    ? (toast || (stale ? t("pop.last", { t: t("ago.hour", { n: 6 }) }) : t("pop.last", { t: t("ago.now") })))
    : s === "checking" ? t("pop.checking") : ["fresh", "failed"].includes(s) ? t("pop.sub.fresh") : t("pop.sub.setup");
  return `<header class="row between"><div class="row" style="min-width:0"><span class="brand-icon pop-brand" aria-hidden="true">◉</span><div style="min-width:0"><h1>${t("app")}</h1><p class="sm muted" role="status" aria-live="polite">${sub}</p></div></div>${S.running() ? headAction() : ""}</header>`;
}
function footer() {
  return `<footer class="popfoot"><a class="footicon" href="${goto("#/usage")}" aria-label="${t("pop.openOverview")}" title="${t("pop.openOverview")}">${ic("settings")}</a><span class="muted ver">V 0.1.0</span><a class="feedback" href="https://github.com/panghuli-studio/googleFi-monitor/issues/new/choose" target="_blank" rel="noopener">问题反馈</a></footer>`;
}
function setupView() {
  const s = S.get("setup");
  if (s === "checking") return `<section class="group stack" role="status"><div class="row"><span class="spin"></span><p>${t("pop.checking")}</p></div><div class="skeleton" style="height:14px;width:70%"></div></section>`;
  if (s === "fresh" || s === "failed") return `<section class="group stack"><h2>${t("pop.fresh.title")}</h2></section><a class="btn primary lg" href="${goto("#/settings")}">${t("pop.fresh.cta")}</a>`;
  if (s === "waiting" || s === "scanning") return `<section class="group stack" role="status"><div class="row"><span class="spin"></span><p>${s === "waiting" ? t("set.s1.waiting") : t("set.s2.scanning")}</p></div></section><a class="btn primary lg" href="${goto("#/settings")}">${t("pop.setup.cta")}</a>`;
  const done = { scanning: [1, 0, 0], token: [1, 1, 0], tg: [1, 1, 0] }[s];
  const names = [t("set.s1"), t("set.s2"), t("set.s3")];
  return `<section class="group stack"><h2>${t("pop.setup.left", { n: stepsLeft() })}</h2><ul class="stack" style="list-style:none;margin:0;padding:0;gap:var(--s2)">${names.map((n, i) => `<li class="row"><span class="badge ${done[i] ? "ok" : ""}" aria-hidden="true">${done[i] ? "✓" : i + 1}</span><span class="${done[i] ? "muted" : ""}">${n}</span></li>`).join("")}</ul></section><a class="btn primary lg" href="${goto("#/settings")}">${t("pop.setup.cta")}</a>`;
}
function alertNote(c) {
  const ct = D.contacts.find((x) => x.key === c.contact);
  if (!ct) return t("pop.alert.none");
  return P.isConn(ct) ? t("pop.alert.sent", { who: ct.name }) : t("pop.alert.pending", { who: ct.name });
}
function alertBanner() {
  const worst = sorted().find((c) => level(c) !== "ok");
  if (!worst || S.get("health") !== "ok") return "";
  const note = alertNote(worst);
  return `<div class="banner ${level(worst) === "warn" ? "warn" : ""}" role="alert"><span aria-hidden="true">▲</span><div class="grow"><b>${t("pop.alert.t", { name: esc(worst.name), p: P.pct(worst) })}</b><p class="sm">${note}</p></div></div>`;
}
function cardRows(list) {
  return list.map((c) => { const lv = level(c); const st = lv === "ok" ? "" : `，${levelText(c)} ${P.pct(c)}%`;
    return `<div class="crow ${SEVCLS[lv] ?? ""}" title="${esc(c.name)}：限额 ${c.limit} GB，${c.warn}% 提醒"><span class="cname">${lv !== "ok" ? `<span class="sevic" data-tip-id="sev_${lv}" role="img" aria-label="${levelText(c)} ${P.pct(c)}%" style="color:var(--${lv})">${ic("alert")}</span>` : ""}${cname(c, false)}${c.alerts === false ? `<span class="alertoff" role="img" aria-label="${t("card.alerts.off")}" data-tip-id="alert_off">${ic("belloff")}</span>` : ""}<span class="sr-only" style="position:absolute;left:-9999px">${st}</span></span>${cardBar(c)}<span class="cval num sm" style="${lv !== "ok" ? "font-weight:600;color:var(--" + lv + ")" : ""}">${c.used.toFixed(2)} / ${c.limit} GB</span></div>`; }).join("");
}
function strips() {
  const worst = sorted().find((c) => level(c) !== "ok");
  const nc = noContact();
  const alert = worst && S.get("health") === "ok" ? worst : null;
  if (!alert && !nc.length) return "";
  const lv = alert ? level(alert) : "warn";
  const aPart = alert ? `<span role="alert" class="apart" title="${esc(alert.name)} ${t("pop.alert.t", { name: "", p: P.pct(alert) }).trim()} · ${alertNote(alert)}"><span class="ico" data-tip-id="ico_alert" aria-hidden="true">${ic("alert")}</span>${esc(alert.name.replace(/ tg-.*/, ""))} ${P.pct(alert)}%</span>` : "";
  const nPart = nc.length ? `<a class="nclink" href="${goto("#/contacts")}" data-tip-id="no_contact"><span class="icn" aria-hidden="true">${ic("info")}</span>${t("pop.nocontact", { n: nc.length })}${ic("plus")}</a>` : "";
  return `<div class="strip ${lv === "bad" ? "bad" : ""}">${aPart}${aPart && nPart ? '<span aria-hidden="true">·</span>' : ""}${nPart}</div>`;
}
function cycleRange(a) {
  const f = (i) => { const d = new Date(2026, a.cycle.start[0] - 1, a.cycle.start[1] + i); return `${d.getMonth() + 1}/${d.getDate()}`; };
  return `${f(0)}–${f(a.cycle.days - 1)}`;
}
function runView() {
  const groups = P.accounts().map((a, i) => `<section class="group acct" style="--acct:var(--acct-${i + 1})" aria-label="${esc(a.name)}"><div class="acct-head"><span><b>${esc(a.name)}</b> <span class="sm muted">${cycleRange(a)}</span></span><span class="num"><b>${total(a.id)}</b> <span class="sm muted">GB</span></span></div>${cardRows(sorted(a.id))}</section>`).join("");
  return `${healthBanner(true)}${strips()}${groups}`;
}
function render() {
  toolbar();
  root.innerHTML = head() + (S.running() ? runView() : setupView()) + footer();
  clearTimeout(checkTimer);
  if (S.get("setup") === "checking") checkTimer = setTimeout(() => S.set({ setup: "fresh" }), 1600);
}
root.addEventListener("click", (e) => {
  if (e.target.closest("[data-act=update]")) {
    S.set({ busy: "1" });
    setTimeout(() => { toast = t("pop.updated"); S.set({ busy: "0" }); setTimeout(() => { toast = ""; render(); }, 2500); }, 1200);
  }
});
document.addEventListener("proto:state", render);
control(); render();
