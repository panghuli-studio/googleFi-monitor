// 托管网站的落地页兼登录页。未登录访问任何地址都先到这里；页面不含任何用户数据。
(() => {
  const { ic, esc } = P, hic = HIC;
  const app = document.getElementById("app");
  S.set(hostedState({ login: "init" }));
  const G = `<svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>`;

  function ts(st) {
    const map = { init: ["", "", "hd.site.ts"], verifying: ["", '<span class="spin"></span>', "hd.site.ts.wait"], failed: ["bad", ic("x"), "hd.site.ts.fail"] };
    const [cls, mark, key] = map[st] ?? ["ok", ic("check"), "hd.site.ts.ok"];
    const clickable = st === "init" || st === "failed";
    return `<div class="ts ${cls}" ${clickable ? 'role="button" tabindex="0" data-act="verify"' : 'role="status"'} aria-label="${t(key)}"><span class="box">${mark}</span><span class="grow" style="text-align:left">${t(key)}</span></div>`;
  }
  function msg(kind) {
    if (!kind) return "";
    const warn = kind === "expired";
    return `<p class="lmsg ${warn ? "warn" : ""}" role="${warn ? "status" : "alert"}"><span class="ic">${ic("alert")}</span><span class="grow">${t("hd.site." + kind)}</span></p>`;
  }
  function render() {
    const st = S.get("login");
    let body;
    if (st === "unconfigured") {
      body = `${msg("unconf")}<a class="btn" href="#" data-act="docs">${hic("github")}${t("hd.site.src")}</a>`;
    } else {
      const tsState = ["verifying", "failed"].includes(st) ? st : ["verified", "redirecting"].includes(st) ? "ok" : "init";
            const notice = { denied: "denied", error: "error", expired: "expired" }[st];
      const after = st === "denied" ? `<button class="btn" data-act="reset">${t("hd.site.switch")}</button>` : st === "error" ? `<button class="btn icon" data-act="reset" aria-label="${t("hd.site.retry")}" data-tip-id="generic_refresh">${ic("refresh")}</button>` : "";
      // 先过人机验证，通过后验证框换成 Google 登录按钮；没过之前不出现登录选项（用户 2026-11-27）
      const passed = st === "verified" || st === "redirecting";
      const login = `<button class="gbtn" data-act="google" ${st === "redirecting" ? 'disabled aria-busy="true"' : ""}>${st === "redirecting" ? '<span class="spin"></span>' : G}<span>${t("hd.site.google")}</span></button>`;
      body = `${msg(notice)}${st === "denied" || st === "error" ? after : passed ? login : ts(tsState)}`;
    }
    app.innerHTML = `<main class="landing"><div class="lcard">
      <span class="brand-icon" aria-hidden="true">◉</span>
      <div class="stack" style="gap:var(--s2)"><h1>${t("app")}</h1><p class="tag">${t("hd.site.tag")}</p></div>
      <div class="stack" style="align-items:center;justify-content:center;gap:var(--s4);width:100%;min-height:65px">${body}</div>
      <div class="lfoot"><a class="btn icon ghost" href="../extension/options.html" aria-label="${t("hd.site.ext")}" data-tip-id="hd_chrome">${hic("chrome")}</a><a class="btn icon ghost" href="#" data-act="docs" aria-label="${t("hd.site.src")}" data-tip-id="hd_gh">${hic("github")}</a></div>
    </div></main>`;
    document.title = t("app");
  }
  app.addEventListener("click", (e) => {
    const el = e.target.closest("[data-act]"); if (!el || el.disabled) return;
    const a = el.dataset.act;
    if (a === "verify") { S.set({ login: "verifying" }); setTimeout(() => { S.set({ login: "verified" }); app.querySelector(".gbtn")?.focus(); }, 1200); }
    else if (a === "google") { S.set({ login: "redirecting" }); setTimeout(() => { const r = S.get("result"); if (r === "ok") location.href = `app.html?set=theme:${S.get("theme")}`; else S.set({ login: r }); }, 1200); }
    else if (a === "reset") S.set({ login: "init" });
    else if (a === "docs") e.preventDefault();
  });
  app.addEventListener("keydown", (e) => { if ((e.key === "Enter" || e.key === " ") && e.target.dataset.act === "verify") { e.preventDefault(); e.target.click(); } });

  // 原型控制：登录页的状态，以及点「使用 Google 登录」后 Google 回来的结果
  const ctl = document.createElement("details"); ctl.id = "ctl";
  const sel = (k, name, opts) => `<label>${name}<select data-k="${k}">${opts.map(([v, n]) => `<option value="${v}">${n}</option>`).join("")}</select></label>`;
  ctl.innerHTML = `<summary>原型控制</summary>${sel("login", "登录页状态", [["init", "初始"], ["verifying", "验证中"], ["failed", "验证失败"], ["verified", "已验证"], ["redirecting", "跳转 Google 中"], ["denied", "账号未开通"], ["error", "登录失败"], ["expired", "会话过期被送回"], ["unconfigured", "后台未配置"]])}${sel("result", "Google 返回", [["ok", "成功，进入网站"], ["denied", "账号未开通"], ["error", "登录失败"]])}${sel("theme", "颜色模式", [["system", "跟随系统"], ["light", "浅色"], ["dark", "深色"]])}`;
  document.body.append(ctl);
  if (!S.get("result")) S.set({ result: "ok" });
  const sync = () => ctl.querySelectorAll("select").forEach((s) => { s.value = S.get(s.dataset.k); });
  ctl.addEventListener("change", (e) => S.set({ [e.target.dataset.k]: e.target.value }));
  document.addEventListener("proto:state", () => { sync(); render(); });
  sync(); render();
})();
