const STATES = {
  password: "密码登录", wrong: "密码错误", limited: "尝试过多", loading: "检查中", offline: "连不上服务", home: "登录后页头",
};
const query = new URLSearchParams(location.search);
// ?lang=zh|en previews a saved choice; without it the page follows the browser (zh* gets Chinese, everything else English).
const lang = ["zh", "en"].includes(query.get("lang")) ? query.get("lang") : /^zh\b/i.test(navigator.language) ? "zh" : "en";
document.documentElement.lang = lang === "en" ? "en" : "zh-CN";
const L = {
  zh: { loading: "正在检查登录状态…", offline: "无法检查登录状态", retry: "重试", limited: "尝试次数过多，请 1 分钟后再试", pw: "管理员密码", wrong: "密码错误", login: "登录", hint: "密码在部署时设定，忘记了请到服务器上查看。", tag: "Google Fi 用量提醒", lang: "语言", theme: "外观", logout: "退出登录" },
  en: { loading: "Checking sign-in…", offline: "Couldn't check sign-in", retry: "Retry", limited: "Too many attempts. Try again in 1 minute", pw: "Admin password", wrong: "Wrong password", login: "Sign in", hint: "The password is set at deploy time. If you forgot it, look it up on the server.", tag: "Google Fi usage alerts", lang: "Language", theme: "Appearance", logout: "Sign out" }
}[lang];
const state = query.get("state") in STATES ? query.get("state") : "password";
if (query.get("theme")) document.documentElement.dataset.theme = query.get("theme");

const msg = (text, kind = "") => `<p class="lmsg ${kind}" role="alert"><span class="ic" aria-hidden="true">⚠</span><span class="grow">${text}</span></p>`;
const field = (id, label, type, extra = "", error = "") =>
  `<div class="field"><label for="${id}">${label}</label><input id="${id}" type="${type}" ${extra} ${error ? `aria-invalid="true" aria-describedby="${id}-e"` : ""}>${error ? `<span class="err" id="${id}-e">${error}</span>` : ""}</div>`;

function body() {
  if (state === "loading") return `<p class="muted" role="status">${L.loading}</p>`;
  if (state === "offline") return `${msg(L.offline)}<button type="button" class="btn">${L.retry}</button>`;
  const notice = state === "limited" ? msg(L.limited, "warn") : "";
  const form = `${notice}<form>${field("pw", L.pw, "password", 'autocomplete="current-password"', state === "wrong" ? L.wrong : "")}
    <button type="button" class="btn primary" ${state === "limited" ? "disabled" : ""}>${L.login}</button><p class="muted sm">${L.hint}</p></form>`;
  return form;
}

document.getElementById("app").innerHTML = state === "home"
  ? `<header class="homehead"><div class="row"><span class="brand-icon" aria-hidden="true">◉</span><strong>Google Fi Monitor</strong></div><div class="row"><button type="button" class="btn iconbtn" aria-label="${L.lang}" title="${L.lang}"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 8 6 6"/><path d="m4 14 6-6 2-3"/><path d="M2 5h12"/><path d="M7 2h1"/><path d="m22 22-5-10-5 10"/><path d="M14 18h6"/></svg></button><button type="button" class="btn iconbtn" aria-label="${L.theme}" title="${L.theme}"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.5 1.5M17.5 17.5 19 19M19 5l-1.5 1.5M6.5 17.5 5 19"/></svg></button><button type="button" class="btn iconbtn" aria-label="${L.logout}" title="${L.logout}"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/></svg></button></div></header>`
  : `<main class="landing"><div class="lcard group"><div class="lhead"><span class="brand-icon" aria-hidden="true">◉</span><div class="titles"><h1>Google Fi Monitor</h1><p class="muted sm">${L.tag}</p></div></div><div class="lbody">${body()}</div></div></main>`;
document.getElementById("states").innerHTML = Object.entries(STATES)
  .map(([id, name]) => `<a href="?state=${id}${query.get("theme") ? `&theme=${query.get("theme")}` : ""}${query.get("lang") ? `&lang=${query.get("lang")}` : ""}" ${id === state ? 'aria-current="page"' : ""}>${name}</a>`).join("") +
  ["zh", "en"].map((l) => `<a href="?state=${state}${query.get("theme") ? `&theme=${query.get("theme")}` : ""}&lang=${l}" ${query.get("lang") === l ? 'aria-current="page"' : ""}>${l === "zh" ? "中文" : "English"}</a>`).join("");
