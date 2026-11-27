// 托管网站的落地页兼登录页。未登录访问任何地址都先到这里；页面不含任何用户数据。
(() => {
  const { ic, esc } = P, hic = HIC;
  const app = document.getElementById("app");
  const explicit = /login:/.test(location.search);
  S.set(hostedState({ login: "verifying", env: "prod" }));
  const G = `<svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>`;

  // 两段式（用户 2026-11-27，参照 Cloudflare 的安全验证页）：先单独一张「安全验证」卡片，自动验证、不用点；
  // 通过后才进入登录页，品牌和 Google 登录此时才出现。只支持 Google 登录，页面上不放别的图标，免得被当成其他登录方式（用户 2026-11-27）。
  let timer;
  const startVerify = () => { clearTimeout(timer); S.set({ login: "verifying" }); timer = setTimeout(() => { S.set({ login: "verified" }); app.querySelector(".gbtn")?.focus(); }, 1500); };
  function msg(kind) {
    if (!kind) return "";
    const warn = kind === "expired";
    return `<p class="lmsg ${warn ? "warn" : ""}" role="${warn ? "status" : "alert"}"><span class="ic">${ic("alert")}</span><span class="grow">${t("hd.site." + kind)}</span></p>`;
  }
  function gate(st) {
    const failed = st === "failed";
    const status = failed
      ? `<p class="lmsg" role="alert"><span class="ic">${ic("alert")}</span><span class="grow">${t("hd.gate.fail")}</span><button class="btn icon ghost" data-act="retry" aria-label="${t("hd.site.retry")}" data-tip-id="generic_refresh">${ic("refresh")}</button></p>`
      : "";
    const widget = `<div class="ts ${failed ? "bad" : ""}" role="img" aria-label="${t("hd.site.ts")}" data-tip-id="hd_ts"><span class="box" ${failed ? "" : 'role="status" aria-label="' + t("hd.gate.wait") + '"'}>${failed ? ic("x") : '<span class="spin"></span>'}</span><span class="grow" style="text-align:left">${t("hd.site.ts")}</span></div>`;
    return `<main class="landing"><div class="gate"><span class="brand-icon" aria-hidden="true">◉</span><h1>${t("hd.gate.t")}</h1>${status}${widget}${S.get("env") === "test" ? `<div class="envrow">${envTag()}</div>` : ""}</div></main>`;
  }
  const envTag = () => (S.get("env") === "test" ? `<span class="envtag" data-tip-id="hd_env">${t("hd.env.test")}</span>` : "");
  function landing(st) {
    let body;
    if (st === "unconfigured") body = `${msg("unconf")}<a class="btn" href="#" data-act="docs">${hic("github")}${t("hd.site.src")}</a>`;
    else if (st === "denied") body = `${msg("denied")}<button class="btn" data-act="retry">${t("hd.site.switch")}</button>`;
    else if (st === "error") body = `${msg("error")}<button class="btn" data-act="retry">${ic("refresh")}${t("hd.site.retry")}</button>`;
    else body = `${st === "expired" ? msg("expired") : ""}<button class="gbtn" data-act="google" ${st === "redirecting" ? 'disabled aria-busy="true"' : ""}>${st === "redirecting" ? '<span class="spin"></span>' : G}<span>${t("hd.site.google")}</span></button>`;
    const foot = `<nav class="lfoot" aria-label="${t("hd.site.links")}"><a href="#" data-act="docs">${hic("github")}${t("hd.site.src")}</a><a href="#" data-act="privacy">${t("web.privacy")}</a></nav>`;
    return `<main class="landing"><div class="lcard group">
      <div class="lhead"><span class="brand-icon" aria-hidden="true">◉</span><div class="titles"><h1>${t("app")}</h1><p class="tag sm">${t("hd.site.tag")}</p></div>${envTag()}</div>
      <div class="lbody">${body}</div>
    </div>${foot}</main>`;
  }
  function render() {
    const st = S.get("login");
    app.innerHTML = ["verifying", "failed"].includes(st) ? gate(st) : landing(st);
    document.title = ["verifying", "failed"].includes(st) ? `${t("hd.gate.t")} · ${t("app")}` : t("app");
  }
  app.addEventListener("click", (e) => {
    const el = e.target.closest("[data-act]"); if (!el || el.disabled) return;
    const a = el.dataset.act;
    if (a === "retry") startVerify();
    else if (a === "google") { S.set({ login: "redirecting" }); setTimeout(() => { const r = S.get("result"); if (r === "ok") location.href = `app.html?set=theme:${S.get("theme")}`; else S.set({ login: r }); }, 1200); }
    else if (a === "docs") { e.preventDefault(); location.href="ux.html"; }
    else if (a === "privacy") { e.preventDefault(); openDialog(`<form method="dialog" class="stack"><h2>${t("web.privacy")}</h2><p class="muted">${t("web.privacy.body")}</p><div class="row" style="justify-content:flex-end"><button class="btn" value="cancel" autofocus>${t("hd.site.privacy.close")}</button></div></form>`); }
  });

  // 原型控制：登录页的状态，以及点「使用 Google 登录」后 Google 回来的结果
  const ctl = document.createElement("details"); ctl.id = "ctl";
  const sel = (k, name, opts) => `<label>${name}<select data-k="${k}">${opts.map(([v, n]) => `<option value="${v}">${n}</option>`).join("")}</select></label>`;
  ctl.innerHTML = `<summary>原型控制</summary>${sel("login", "登录页状态", [["verifying", "安全验证中"], ["failed", "安全验证失败"], ["verified", "已验证，可登录"], ["redirecting", "跳转 Google 中"], ["denied", "账号未开通"], ["error", "登录失败"], ["expired", "会话过期被送回"], ["unconfigured", "后台未配置"]])}${sel("result", "Google 返回", [["ok", "成功，进入网站"], ["denied", "账号未开通"], ["error", "登录失败"]])}${sel("env", "环境", [["prod", "正式"], ["test", "测试"]])}${sel("theme", "颜色模式", [["system", "跟随系统"], ["light", "浅色"], ["dark", "深色"]])}`;
  document.body.append(ctl);
  if (!S.get("result")) S.set({ result: "ok" });
  const sync = () => ctl.querySelectorAll("select").forEach((s) => { s.value = S.get(s.dataset.k); });
  ctl.addEventListener("change", (e) => { clearTimeout(timer); S.set({ [e.target.dataset.k]: e.target.value }); });
  document.addEventListener("proto:state", () => { sync(); render(); });
  sync(); render();
  // 直接打开页面时自动开始验证；从原型控制或地址参数指定的其他状态不自动跳
  if (S.get("login") === "verifying" && !explicit) startVerify();
})();

const demo = document.createElement("aside"); demo.className="demo-strip"; demo.innerHTML=`<span>${t("web.demo")}</span><a href="ux.html">${t("web.notes")}</a>`; document.body.append(demo);
