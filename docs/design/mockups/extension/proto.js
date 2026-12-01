(() => {
  const D = window.DATA;
  const pct = (c) => Math.round((c.used / c.limit) * 100);
  const level = (c) => (c.alerts === false ? "ok" : pct(c) >= 100 ? "bad" : pct(c) >= c.warn ? "warn" : "ok");
  const levelText = (c) => t("level." + level(c));
  const PATHS = {
    refresh: ["M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8", "M21 3v5h-5", "M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16", "M8 16H3v5"],
    link: ["M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71", "M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"],
    trash: ["M3 6h18", "M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6", "M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2", "M10 11v6", "M14 11v6"],
    tag: ["M12.586 2.586A2 2 0 0 0 11.172 2H4a2 2 0 0 0-2 2v7.172a2 2 0 0 0 .586 1.414l8.704 8.704a2.426 2.426 0 0 0 3.42 0l6.58-6.58a2.426 2.426 0 0 0 0-3.42z", "M7.5 7.5h.01"],
  send: ["m22 2-7 20-4-9-9-4Z", "M22 2 11 13"],
    pencil: ["M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z", "m15 5 4 4"],
    plus: ["M5 12h14", "M12 5v14"],
    chevron: ["m6 9 6 6 6-6"],
    check: ["M20 6 9 17l-5-5"],
    scan: ["M3 7V5a2 2 0 0 1 2-2h2", "M17 3h2a2 2 0 0 1 2 2v2", "M21 17v2a2 2 0 0 1-2 2h-2", "M7 21H5a2 2 0 0 1-2-2v-2", "M7 12h10"],
    usercheck: ["m16 11 2 2 4-4", "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2", "M13 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0"],
    userplus: ["M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2", "M13 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0", "M19 8v6", "M22 11h-6"],
    login: ["M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4", "m10 17 5-5-5-5", "M15 12H3"],
    lock: ["M5 11h14a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2Z", "M13 16a1 1 0 1 1-2 0 1 1 0 0 1 2 0", "M7 11V7a5 5 0 0 1 10 0v4"],
    shieldcheck: ["M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z", "m9 12 2 2 4-4"],
    shieldalert: ["M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z", "M12 8v4", "M12 16h.01"],
    smartphone: ["M7 2h10a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2Z", "M12 18h.01"],
    tablet: ["M6 2h12a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2Z", "M12 18h.01"],
    watch: ["M12 10v2.2l1.6 1", "M18 12a6 6 0 1 1-12 0 6 6 0 0 1 12 0", "m16.13 7.66-.81-4.05a2 2 0 0 0-2-1.61h-2.68a2 2 0 0 0-2 1.61l-.78 4.05", "m7.88 16.36.8 4a2 2 0 0 0 2 1.61h2.72a2 2 0 0 0 2-1.61l.81-4.05"],
    key: ["m21 2-9.6 9.6", "m15.5 7.5 3 3L22 7l-3-3", "M13 15.5a5.5 5.5 0 1 1-11 0 5.5 5.5 0 0 1 11 0"],
    sim: ["M12 14v4", "M14.172 2a2 2 0 0 1 1.414.586l3.828 3.828A2 2 0 0 1 20 7.828V20a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2z", "M8 14h8", "M10 10h4a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2h-4a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2z"],
    keyround: ["M2.586 17.414A2 2 0 0 0 2 18.828V21a1 1 0 0 0 1 1h3a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h1a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h.172a2 2 0 0 0 1.414-.586l.814-.814a6.5 6.5 0 1 0-4-4z", "M17 7.5a.5.5 0 1 1-1 0 .5.5 0 0 1 1 0"],
    scansearch: ["M3 7V5a2 2 0 0 1 2-2h2", "M17 3h2a2 2 0 0 1 2 2v2", "M21 17v2a2 2 0 0 1-2 2h-2", "M7 21H5a2 2 0 0 1-2-2v-2", "M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0", "m16 16-1.9-1.9"],
    keyboard: ["M10 8h.01", "M12 12h.01", "M14 8h.01", "M16 12h.01", "M18 8h.01", "M6 8h.01", "M7 16h10", "M8 12h.01", "M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z"],
    user: ["M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2", "M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0"],
    gauge: ["m12 14 4-4", "M3.34 19a10 10 0 1 1 17.32 0"],
    bell: ["M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9", "M10.3 21a1.94 1.94 0 0 0 3.4 0"],
    activity: ["M22 12h-2.48a2 2 0 0 0-1.93 1.46l-2.35 8.36a.25.25 0 0 1-.48 0L9.24 2.18a.25.25 0 0 0-.48 0l-2.35 8.36A2 2 0 0 1 4.49 12H2"],
    x: ["M18 6 6 18", "m6 6 12 12"],
    undo: ["M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8", "M3 3v5h5"],
    copy: ["M20 9h-9a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h9a2 2 0 0 0 2-2v-9a2 2 0 0 0-2-2Z", "M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"],
    clipboard: ["M15 2H9a1 1 0 0 0-1 1v2a1 1 0 0 0 1 1h6a1 1 0 0 0 1-1V3a1 1 0 0 0-1-1Z", "M8 4H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2h-2"],
    settings: ["M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z", "M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0"],
    swap: ["M8 3 4 7l4 4", "M4 7h16", "m16 21 4-4-4-4", "M20 17H4"],
    plug: ["M12 22v-5", "M9 8V2", "M15 8V2", "M18 8v5a4 4 0 0 1-4 4h-4a4 4 0 0 1-4-4V8Z"],
    alert: ["m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3", "M12 9v4", "M12 17h.01"],
    scanface: ["M3 7V5a2 2 0 0 1 2-2h2", "M17 3h2a2 2 0 0 1 2 2v2", "M21 17v2a2 2 0 0 1-2 2h-2", "M7 21H5a2 2 0 0 1-2-2v-2", "M8 14s1.5 2 4 2 4-2 4-2", "M9 9h.01", "M15 9h.01"],
    calendar: ["M8 2v4", "M16 2v4", "M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z", "M3 10h18"],
    hourglass: ["M5 22h14", "M5 2h14", "M17 22v-4.172a2 2 0 0 0-.586-1.414L12 12l-4.414 4.414A2 2 0 0 0 7 17.828V22", "M7 2v4.172a2 2 0 0 0 .586 1.414L12 12l4.414-4.414A2 2 0 0 0 17 6.172V2"],
    wrench: ["M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"],
    sun: ["M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0", "M12 2v2", "M12 20v2", "m4.93 4.93 1.41 1.41", "m17.66 17.66 1.41 1.41", "M2 12h2", "M20 12h2", "m6.34 17.66-1.41 1.41", "m19.07 4.93-1.41 1.41"],
    moon: ["M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"],
    languages: ["m5 8 6 6", "m4 14 6-6 2-3", "M2 5h12", "M7 2h1", "m22 22-5-10-5 10", "M14 18h6"],
    monitor: ["M4 3h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z", "M8 21h8", "M12 17v4"],
    belloff: ["M10.268 21a2 2 0 0 0 3.464 0", "M17 17H4a1 1 0 0 1-.74-1.673C4.59 13.956 6 12.499 6 8a6 6 0 0 1 .258-1.742", "m2 2 20 20", "M8.668 3.01A6 6 0 0 1 18 8c0 2.687.77 4.653 1.707 6.05"],
    server: ["M4 2h16a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2Z", "M4 14h16a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2Z", "M6 6h.01", "M6 18h.01"],
    clock: ["M12 6v6l4 2", "M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0"],
    circlehelp: ["M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0", "M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3", "M12 17h.01"],
    info: ["M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0", "M12 16v-4", "M12 8h.01"],
    search: ["m21 21-4.34-4.34", "M19 11a8 8 0 1 1-16 0 8 8 0 0 1 16 0"],
    unplug: ["m19 5 3-3", "m2 22 3-3", "M6.3 20.3a2.4 2.4 0 0 0 3.4 0L12 18l-6-6-2.3 2.3a2.4 2.4 0 0 0 0 3.4Z", "M7.5 13.5 10 11", "M10.5 16.5 13 14", "m12 6 6 6 2.3-2.3a2.4 2.4 0 0 0 0-3.4l-2.6-2.6a2.4 2.4 0 0 0-3.4 0Z"]
  };
  const ic = (n) => `<svg class="i-${n}" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${PATHS[n].map((d) => `<path d="${d}"/>`).join("")}</svg>`;
  const ibtn = (name, label, act, extra = "", cls = "ghost") => `<button class="btn icon ${cls}" data-act="${act}" ${extra} aria-label="${label}" title="${label}">${ic(name)}</button>`;
  const ilink = (name, label, href, cls = "ghost") => `<a class="btn icon ${cls}" href="${href}" aria-label="${label}" title="${label}">${ic(name)}</a>`;
  const th = (icon, label, attrs = "", unit = "", lead = false) => `<th ${attrs}><span class="thi" data-tip-id="th_${icon}">${lead ? `<span class="keyicon" aria-hidden="true" style="visibility:hidden">${ic("keyround")}</span>` : ""}${ic(icon)}${unit ? `<span aria-hidden="true">${unit}</span>` : ""}<span class="sr">${label}</span></span></th>`;
  const simN = (c) => (D.cards.indexOf(c) % 6) + 1;
  const cardByName = (n) => D.cards.find((c) => c.name === n);
  const cname = (c, slot = true) => `<span class="cardname" style="--sim:var(--sim-${simN(c)})">${c.role === "main" ? `<span class="keyicon" role="img" aria-label="${t("card.main")}" data-tip-id="main">${ic("keyround")}</span>` : slot ? `<span class="keyicon" aria-hidden="true" style="visibility:hidden">${ic("keyround")}</span>` : ""}${ic(c.kind ?? "sim")}<span class="t">${esc(c.name)}</span></span>`;
  const cchips = (names) => `<span class="chips">${names.map((n) => { const c = cardByName(n); if (!c) return esc(n); const a = D.accounts.find((x) => x.id === c.acct); return `<span class="chip">${esc(a.name)} · ${esc(c.name)}</span>`; }).join("")}</span>`;
  const contactOf = (c) => D.contacts.find((x) => x.key === c.contact) ?? null;
  const meOk = () => S.get("setup") === "done";
  const isConn = (ct) => meOk() && ct.connected;
  const hasData = () => ["token", "tg", "done"].includes(S.get("setup"));
  const vis = () => (hasData() && S.get("accts") === "2" ? ["a1", "a2"] : ["a1"]);
  const accounts = () => D.accounts.filter((a) => vis().includes(a.id));
  const cards = (acct) => D.cards.filter((c) => vis().includes(c.acct) && !D.removed.includes(c.id) && (!acct || c.acct === acct));
  const total = (acct) => cards(acct).reduce((s, c) => s + c.used, 0).toFixed(2);
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const cardBar = (c) => `<div class="bar ${level(c) === "ok" ? "" : level(c)}" role="progressbar" aria-valuenow="${Math.min(pct(c), 100)}" aria-valuemin="0" aria-valuemax="100" aria-label="${esc(c.name)}${t("p.paren", { x: t("card.warnAt", { w: c.warn }) })}"><i style="width:${Math.min(pct(c), 100)}%;--warn:${c.warn}%;background-size:${Math.min(pct(c), 100) > 0 ? 10000 / Math.min(pct(c), 100) : 100}% 100%"></i><b class="tick" style="left:${c.warn}%" aria-hidden="true"></b></div>`;
  const sev = (c) => ({ ok: 0, warn: 1, bad: 2 })[level(c)];
  const sorted = (acct) => cards(acct).filter((c) => !c.disconnected).sort((a, b) => sev(b) - sev(a) || b.used / b.limit - a.used / a.limit);
  const noContact = () => cards().filter((c) => c.role === "data" && !c.disconnected && !c.contact && c.alerts !== false);
  const badge = () => {
    const h = S.get("health");
    if (!S.running()) return S.get("setup") === "checking" ? null : { text: "!", cls: "bad" };
    if (h === "login" || h === "telegram") return { text: "!", cls: "bad" };
    const bad = cards().filter((c) => level(c) === "bad").length, warn = cards().filter((c) => level(c) === "warn").length;
    return bad ? { text: String(bad), cls: "bad" } : warn ? { text: String(warn), cls: "warn" } : null;
  };
  const health = () => S.get("health");
  // The popup shows only the title and a warning icon; the options page shows "!", title and detail (as in popup.tsx and overview.tsx).
  const healthBanner = (pop = false) => {
    const h = health();
    if (!S.running() || h === "ok" || rechecking()) return "";
    if (pop) return `<div class="strip bad" role="alert"><span class="ico" data-tip-id="ico_alert" aria-hidden="true">${ic("alert")}</span><span class="grow">${t(`inc.${h}`)}</span></div>`;
    return `<div class="strip bad" role="alert"><span class="ico" data-tip-id="ico_alert" aria-hidden="true">!</span><span class="grow"><b>${t(`inc.${h}`)}</b> · ${t(`inc.${h}.d`)}</span>${h === "login" ? `<button class="btn primary compact" data-act="ext-login">${t("pop.relogin")}</button>` : ""}</div>`;
  };
  const stepsLeft = () => ({ checking: 3, fresh: 3, waiting: 3, failed: 3, scanning: 2, token: 1, tg: 1 })[S.get("setup")] ?? 0;

  const setups = ["checking", "unreadable", "fresh", "waiting", "failed", "scanning", "token", "tg", "done"];
  const setupLabels = { unreadable: "1 已登录但没读到用量", checking: "0 正在检测登录", scanning: "2 正在扫描并加入卡", fresh: "1 未连接 Google Fi", waiting: "1 等待登录", failed: "1 登录没读到用量", token: "3 未连接后台", tg: "3 待 Telegram 确认", done: "全部完成" };
  function control() {
    const el = document.createElement("details");
    el.id = "ctl"; el.open = false;
    const sel = (key, opts) => `<label>${key[1]}<select data-k="${key[0]}">${opts.map(([v, l]) => `<option value="${v}">${l}</option>`).join("")}</select></label>`;
    el.innerHTML = `<summary>原型控制</summary>` +
      sel(["setup", "设置进度"], setups.map((s) => [s, setupLabels[s]])) +
      sel(["fi", "浏览器里的 Google Fi"], [["in", "已登录"], ["out", "未登录"], ["error", "已登录但读取失败"]]) +
      sel(["health", "运行异常"], [["ok", "无异常"], ["login", "Google 登录失效"], ["collect", "更新失败"], ["telegram", "Telegram 连不上"]]) +
      sel(["edit", "联系人编辑入口"], [["col", "操作列（默认）"], ["hover", "昵称铅笔 + 悬停显示"]]) +
      sel(["tglink", "确认链接"], [["ok", "可用"], ["fail", "生成失败"]]) +
      sel(["hosting", "托管"], [["off", "关闭"], ["on", "开启"]]) +
      sel(["host", "运行环境"], [["ext", "Chrome 插件"], ["web", "网页版"]]) +
      sel(["clip", "剪贴板里有 token"], [["on", "有"], ["off", "没有"]]) +
      sel(["accts", "Fi 账号数量"], [["1", "1 个"], ["2", "2 个"]]) +
      sel(["theme", "颜色模式"], [["system", "跟随系统"], ["light", "浅色"], ["dark", "深色"]]) +
      sel(["lang", "语言 Language"], [["auto", "跟随浏览器"], ["zh", "中文"], ["en", "English"]]) +
      `<span class="muted">${t("demo")}</span>`;
    document.body.append(el);
    const sync = () => el.querySelectorAll("select").forEach((s) => { s.value = S.get(s.dataset.k); });
    el.addEventListener("change", (e) => { S.set({ [e.target.dataset.k]: e.target.value, busy: "0" }); });
    document.addEventListener("proto:state", sync); sync();
  }

  // Simulation: the sign-in round trip and Telegram connection complete by themselves.
  let timer;
  const later = (ms, fn) => { clearTimeout(timer); timer = setTimeout(fn, ms); };
  const flow = {
    startLogin() { S.set({ setup: "waiting" }); later(2200, () => { S.set({ setup: "scanning" }); later(1800, () => S.set({ setup: "token" })); }); },
    cancelLogin() { clearTimeout(timer); S.set({ setup: "fresh" }); },
    saveToken(v) { if (!v.trim() || /bad/i.test(v)) return false; S.set({ setup: "tg", busy: "0" }); return true; },
    connectTg() { S.set({ busy: "1" }); later(2500, () => S.set({ setup: "done", busy: "0" })); },
  };
  let probe = null;
  const rechecking = () => S.running() && S.get("health") === "login" && S.get("checked") !== "1";
  const detect = () => {
    if (probe) return;
    const setup = S.get("setup"), fi = S.get("fi");
    const recheck = rechecking();
    if (setup !== "checking" && !recheck) return;
    probe = setTimeout(() => {
      probe = null;
      if (recheck) return S.set(fi === "in" ? { health: "ok" } : { checked: "1" });
      if (fi === "out") return S.set({ setup: "fresh" });
      if (fi === "error") return S.set({ setup: "unreadable" });
      S.set({ setup: "scanning" });
      probe = setTimeout(() => { probe = null; S.set({ setup: "token" }); }, 1800);
    }, 1600);
  };
  window.P = { rechecking, detect, hasData, contactOf, meOk, isConn, cname, cchips, cardByName, th, ic, ibtn, ilink, pct, level, levelText, total, esc, cardBar, sorted, noContact, badge, cards, accounts, healthBanner, stepsLeft, control, flow, D };
})();
