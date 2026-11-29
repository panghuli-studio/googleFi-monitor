const STATES = {
  password: "密码登录", wrong: "密码错误", limited: "尝试过多", loading: "检查中", offline: "连不上服务", home: "登录后页头",
};
const query = new URLSearchParams(location.search);
const state = query.get("state") in STATES ? query.get("state") : "password";
if (query.get("theme")) document.documentElement.dataset.theme = query.get("theme");

const msg = (text, kind = "") => `<p class="lmsg ${kind}" role="alert"><span class="ic" aria-hidden="true">⚠</span><span class="grow">${text}</span></p>`;
const field = (id, label, type, extra = "", error = "") =>
  `<div class="field"><label for="${id}">${label}</label><input id="${id}" type="${type}" ${extra} ${error ? `aria-invalid="true" aria-describedby="${id}-e"` : ""}>${error ? `<span class="err" id="${id}-e">${error}</span>` : ""}</div>`;

function body() {
  if (state === "loading") return `<p class="muted" role="status">正在检查登录状态…</p>`;
  if (state === "offline") return `${msg("无法检查登录状态")}<button type="button" class="btn">重试</button>`;
  const notice = state === "limited" ? msg("尝试次数过多，请 1 分钟后再试", "warn") : "";
  const form = `${notice}<form>${field("pw", "管理员密码", "password", 'autocomplete="current-password"', state === "wrong" ? "密码错误" : "")}
    <button type="button" class="btn primary" ${state === "limited" ? "disabled" : ""}>登录</button><p class="muted sm">密码在部署时设定，忘记了请到服务器上查看。</p></form>`;
  return form;
}

document.getElementById("app").innerHTML = state === "home"
  ? `<header class="homehead"><div class="row"><span class="brand-icon" aria-hidden="true">◉</span><strong>Google Fi Monitor</strong></div><div class="row"><button type="button" class="btn iconbtn" aria-label="外观" title="外观"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.5 1.5M17.5 17.5 19 19M19 5l-1.5 1.5M6.5 17.5 5 19"/></svg></button><button type="button" class="btn iconbtn" aria-label="退出登录" title="退出登录"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/></svg></button></div></header>`
  : `<main class="landing"><div class="lcard group"><div class="lhead"><span class="brand-icon" aria-hidden="true">◉</span><div class="titles"><h1>Google Fi Monitor</h1><p class="muted sm">Google Fi 用量提醒</p></div></div><div class="lbody">${body()}</div></div></main>`;
document.getElementById("states").innerHTML = Object.entries(STATES)
  .map(([id, name]) => `<a href="?state=${id}${query.get("theme") ? `&theme=${query.get("theme")}` : ""}" ${id === state ? 'aria-current="page"' : ""}>${name}</a>`).join("");
