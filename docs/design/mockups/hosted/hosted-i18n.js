// Copy, icons and tips added for the hosted site and the extension's hosting card. Reuses t(), TIPS and ic() from the extension prototype; only adds entries.
Object.assign(window.I, {
  "hd.site.tag": "Google Fi 用量提醒",
  "hd.site.ts": "人机验证（Turnstile）",
  "hd.gate.t": "安全验证",
  "hd.gate.wait": "正在验证，请稍候…",
  "hd.gate.fail": "验证没有通过",
  "hd.site.ts.wait": "正在验证…",
  "hd.site.ts.ok": "验证通过",
  "hd.site.ts.fail": "验证失败",
  "hd.site.google": "使用 Google 登录",
  "hd.site.denied": "这个 Google 账号还没有开通",
  "hd.site.error": "登录没有完成",
  "hd.site.expired": "登录已过期，请重新登录",
  "hd.site.unconf": "这台后台还没有配置好",
  "hd.site.ext": "安装 Chrome 插件",
  "hd.site.src": "源码与自建",
  "hd.site.switch": "换个账号",
  "hd.site.retry": "重试",

  "nav.admin": "成员",
  "nav.hosting": "托管",
  "hd.fi.login": "登录 Google Fi",
  "hd.acct.add": "添加 Fi 账号",
  "hd.hosting.on": "托管中",
  "hd.hosting.exts": "已连接 {n} 个插件",
  "hd.env.test": "测试环境",
  "hd.me": "我的账号",
  "hd.logout": "退出登录",

  "hd.bot.title": "Telegram 机器人",
  "hd.bot.official": "官方机器人",
  "hd.bot.custom": "我的机器人",
  "hd.bot.switch.t": "换成{to}？",
  "hd.bot.switch.b": "所有联系人都要重新邀请，没送出的提醒会取消。",
  "hd.bot.switch.go": "换",

  "hd.ext.title": "已连接的插件",
  "hd.ext.none": "还没有插件连接。在插件的「托管」页开启托管即可。",
  "hd.ext.seen": "最近连接 {t}",
  "hd.ext.self": "本机",
  "hd.ext.unpair.t": "断开 {name}？",
  "hd.ext.unpair.b": "这个插件会回到本机采集，要用托管需在插件里重新开启。",
  "hd.ext.unpair.go": "断开连接",

  "hd.pair.title": "连接 Chrome 插件？",
  "hd.pair.code": "插件上显示的代码",
  "hd.pair.b": "连接后由这里采集用量，用量与联系人管理和插件双向同步。",
  "hd.pair.no": "拒绝",
  "hd.pair.yes": "连接",
  "hd.pair.done": "插件已连接",
  "hd.pair.expired": "连接请求已过期，请在插件里重新开启托管",

  "hd.admin.title": "成员",
  "hd.admin.email": "邮箱",
  "hd.admin.add": "添加成员",
  "hd.admin.bad": "邮箱格式不对",
  "hd.admin.dup": "已经在名单里",
  "hd.admin.del.t": "移除 {email}？",
  "hd.admin.del.b": "对方立即退出登录，这台后台停止替他采集和发提醒。",
  "hd.admin.del.go": "移除",
  "hd.admin.added": "已添加 {email}",

  "hd.host.title": "托管",
  "hd.host.on.t": "开启托管",
  "hd.host.url": "服务器地址",
  "hd.host.urlBad": "请填 https:// 开头的地址，内网地址可以用 http://",
  "hd.host.unreachable": "连不上这个地址",
  "hd.host.denied": "需要允许访问这个地址才能连接",
  "hd.host.notServer": "这个地址不是 Google Fi Monitor 服务器，或版本过旧",
  "hd.host.cost": "开启后由这台服务器采集，插件只能查看。",
  "hd.sync.at": "同步于 {t}",
  "hd.offline.t": "服务器连不上，暂时不能修改",
  "hd.host.connect": "连接",
  "hd.host.waiting": "在打开的网页里点「连接」，代码一致即可",
  "hd.host.reopen": "重新打开网页",
  "hd.host.change": "更换服务器",
  "hd.host.off.t": "关闭托管？",
  "hd.host.off.b": "插件恢复本机采集，服务器的数据不会删除。",
  "hd.host.off.go": "关闭托管",
  "hd.host.ok": "托管已开启"
});

Object.assign(window.TIPS.items, {
  hd_account: { icon: "user", tip: "我的账号", desc: "当前登录的 Google 账号与退出" },
  hd_env: { icon: "server", tip: "测试环境", desc: "这是测试环境，数据与正式环境分开" },
  hd_ext_unpair: { icon: "unplug", tip: "断开连接", desc: "断开这个插件，它回到本机模式" },
  hd_ext_sync: { icon: "clock", tip: "最近连接 {n}", desc: "这个插件最近一次连到平台的时间" },
  hd_m_ok: { icon: "shieldcheck", tip: "Fi 登录正常", desc: "该成员的 Google Fi 登录有效" },
  hd_m_bad: { icon: "shieldalert", tip: "Fi 登录失效", desc: "该成员需要重新登录 Google Fi" },
  hd_m_none: { icon: "shieldalert", tip: "还没登录 Fi", desc: "该成员还没有登录 Google Fi" },
  hd_m_last: { icon: "clock", tip: "最近采集 {n}", desc: "最近一次成功采集的时间" },
  hd_m_env: { icon: "lock", tip: "部署时设置，不能在这里移除", desc: "部署配置里的管理员" },
  hd_m_self: { icon: "user", tip: "当前账号，不能移除", desc: "这是你自己" },
  hd_m_del: { icon: "trash", tip: "移除", desc: "移除这个成员" },
  hd_m_admin: { icon: "key", tip: "管理员", desc: "可以管理成员" },
  hd_m_cards: { icon: "sim", tip: "{n} 张卡", desc: "该成员监控的卡数" },
  hd_m_bot: { icon: "send", tip: "{n}", desc: "该成员用的机器人" },
  hd_site_ok: { icon: "server", tip: "服务器正常 · 同步于 {n}，点击打开网站", desc: "服务器在线，数据来自服务器" },
  hd_site_off: { icon: "server", tip: "服务器连不上 · 同步于 {n}，暂时不能修改", desc: "服务器连不上时显示最后一次的数据，不能修改" },
  hd_site_login: { icon: "server", tip: "服务器的 Fi 登录失效，点击去登录", desc: "需要在网站上重新登录 Google Fi" },
  hd_site_gone: { icon: "server", tip: "连接已被解除，点击重新连接", desc: "服务器解除了这个插件" },
  hd_change: { icon: "swap", tip: "更换服务器", desc: "连接另一台服务器" },
  hd_synced: { icon: "clock", tip: "同步于 {n}", desc: "插件与服务器最近一次同步的时间" },
  hd_web_hosting: { icon: "server", tip: "由这个网站采集，点击查看已连接的插件", desc: "网站本身就是托管平台，用量由这里采集" },
  hd_locked: { icon: "server", tip: "服务器连不上，暂时不能修改", desc: "服务器连不上时只显示最后一次的数据，连上后才能修改" },
  hd_gh: { icon: "server", tip: "源码与自建", desc: "开源仓库，可以自己部署后台" },
  hd_chrome: { icon: "plug", tip: "安装 Chrome 插件", desc: "不用托管时，插件也能单独工作" },
  hd_ts: { icon: "shieldcheck", tip: "人机验证", desc: "先通过验证才能登录" }
});
window.TIPS.faq.push(
  { id: "server", q: "开启托管需要什么？", a: "需要一台你自己部署的服务器。在插件里填它的地址并在网页上确认后，由它采集用量，Chrome 关着也照常采集。服务器会保存你的 Google 登录态，它能访问整个 Google 账号，请保护好这台服务器和它的数据。" }
);

// English for the entries above.
Object.assign(window.I_EN, {
  "hd.site.tag": "Google Fi usage alerts",
  "hd.site.ts": "Human check (Turnstile)",
  "hd.gate.t": "Security check",
  "hd.gate.wait": "Checking, one moment…",
  "hd.gate.fail": "The check didn't pass",
  "hd.site.ts.wait": "Checking…",
  "hd.site.ts.ok": "Passed",
  "hd.site.ts.fail": "Check failed",
  "hd.site.google": "Sign in with Google",
  "hd.site.denied": "This Google account hasn't been given access",
  "hd.site.error": "Sign-in didn't finish",
  "hd.site.expired": "Sign-in expired, sign in again",
  "hd.site.unconf": "This server isn't set up yet",
  "hd.site.ext": "Install the Chrome extension",
  "hd.site.src": "Source and self-hosting",
  "hd.site.switch": "Use another account",
  "hd.site.retry": "Retry",
  "nav.admin": "Members",
  "nav.hosting": "Hosting",
  "hd.fi.login": "Sign in to Google Fi",
  "hd.acct.add": "Add Fi account",
  "hd.hosting.on": "Hosting",
  "hd.hosting.exts": "{n} extensions connected", "hd.hosting.exts.one": "{n} extension connected",
  "hd.env.test": "Test environment",
  "hd.me": "My account",
  "hd.logout": "Sign out",
  "hd.bot.title": "Telegram bot",
  "hd.bot.official": "Official bot",
  "hd.bot.custom": "My bot",
  "hd.bot.switch.t": "Switch to {to}?",
  "hd.bot.switch.b": "Every contact must be invited again, and unsent alerts are cancelled.",
  "hd.bot.switch.go": "Switch",
  "hd.ext.title": "Connected extensions",
  "hd.ext.none": "No extensions connected. Turn on hosting from the extension's Hosting page.",
  "hd.ext.seen": "Last connected {t}",
  "hd.ext.self": "This browser",
  "hd.ext.unpair.t": "Disconnect {name}?",
  "hd.ext.unpair.b": "This extension goes back to collecting on its own; turn hosting on again in the extension to use it.",
  "hd.ext.unpair.go": "Disconnect",
  "hd.pair.title": "Connect the Chrome extension?",
  "hd.pair.code": "Code shown in the extension",
  "hd.pair.b": "This server then collects usage, and usage and contacts stay in sync with the extension both ways.",
  "hd.pair.no": "Decline",
  "hd.pair.yes": "Connect",
  "hd.pair.done": "Extension connected",
  "hd.pair.expired": "The request expired. Turn hosting on again in the extension",
  "hd.admin.title": "Members",
  "hd.admin.email": "Email",
  "hd.admin.add": "Add member",
  "hd.admin.bad": "That email doesn't look right",
  "hd.admin.dup": "Already on the list",
  "hd.admin.del.t": "Remove {email}?",
  "hd.admin.del.b": "They're signed out right away and this server stops collecting and alerting for them.",
  "hd.admin.del.go": "Remove",
  "hd.admin.added": "Added {email}",
  "hd.host.title": "Hosting",
  "hd.host.on.t": "Turn on hosting",
  "hd.host.url": "Server address",
  "hd.host.urlBad": "Use an https:// address; local network addresses may use http://",
  "hd.host.unreachable": "Can't reach this address",
  "hd.host.denied": "Allow access to this address to connect",
  "hd.host.notServer": "This isn't a Google Fi Monitor server, or it's too old",
  "hd.host.cost": "This server then collects, and the extension becomes view-only.",
  "hd.sync.at": "Synced {t}",
  "hd.offline.t": "Can't reach the server; changes are paused",
  "hd.host.connect": "Connect",
  "hd.host.waiting": "In the page that opened, click “Connect” if the code matches",
  "hd.host.reopen": "Open the page again",
  "hd.host.change": "Change server",
  "hd.host.off.t": "Turn off hosting?",
  "hd.host.off.b": "The extension collects on its own again. Server data isn't deleted.",
  "hd.host.off.go": "Turn off hosting",
  "hd.host.ok": "Hosting on"
});
Object.assign(window.TIPS_EN, {
  hd_account: ["My account", "The signed-in Google account and sign-out"],
  hd_env: ["Test environment", "This is the test environment; its data is separate from production"],
  hd_ext_unpair: ["Disconnect", "Disconnect this extension; it goes back to local mode"],
  hd_ext_sync: ["Last connected {n}", "When this extension last reached the server"],
  hd_m_ok: ["Fi sign-in OK", "This member's Google Fi sign-in is valid"],
  hd_m_bad: ["Fi sign-in expired", "This member needs to sign in to Google Fi again"],
  hd_m_none: ["Not signed in to Fi", "This member hasn't signed in to Google Fi"],
  hd_m_last: ["Last collected {n}", "When collection last succeeded"],
  hd_m_env: ["Set at deploy time, can't be removed here", "An admin from the deploy config"],
  hd_m_self: ["You, can't be removed", "This is you"],
  hd_m_del: ["Remove", "Remove this member"],
  hd_m_admin: ["Admin", "Can manage members"],
  hd_m_cards: ["{n} SIMs", "SIMs this member monitors"],
  hd_m_bot: ["{n}", "The bot this member uses"],
  hd_site_ok: ["Server OK · synced {n}, click to open the site", "The server is online and data comes from it"],
  hd_site_off: ["Can't reach the server · synced {n}, changes paused", "While unreachable, the last data is shown and can't be changed"],
  hd_site_login: ["Server's Fi sign-in expired, click to sign in", "Sign in to Google Fi again on the site"],
  hd_site_gone: ["Connection removed, click to reconnect", "The server removed this extension"],
  hd_change: ["Change server", "Connect to a different server"],
  hd_synced: ["Synced {n}", "When the extension last synced with the server"],
  hd_web_hosting: ["Collected by this site, click to see connected extensions", "The site is the hosting server; usage is collected here"],
  hd_locked: ["Can't reach the server; changes are paused", "Only the last data is shown until the server is back"],
  hd_gh: ["Source and self-hosting", "Open-source repository; you can run your own server"],
  hd_chrome: ["Install the Chrome extension", "The extension also works on its own without hosting"],
  hd_ts: ["Human check", "Pass the check before signing in"]
});
window.FAQ_EN.server = ["What do I need to turn on hosting?", "A server you run yourself. Enter its address in the extension and confirm on its web page; it then collects usage even with Chrome closed. The server keeps your Google sign-in, which can access your whole Google account, so protect the server and its data."];

// The prototype's ic() only knows its own icon table; new icons go here in the same format.
window.HIC = (() => {
  const P = {
    external: ["M15 3h6v6", "M10 14 21 3", "M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"],
    logout: ["M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4", "m16 17 5-5-5-5", "M21 12H9"],
    github: ["M15 22v-4a4.8 4.8 0 0 0-1-3.5c3 0 6-2 6-5.5.08-1.25-.27-2.48-1-3.5.28-1.15.28-2.35 0-3.5 0 0-1 0-3 1.5-2.64-.5-5.36-.5-8 0C6 2 5 2 5 2c-.3 1.15-.3 2.35 0 3.5A5.403 5.403 0 0 0 4 9c0 3.5 3 5.5 6 5.5-.39.49-.68 1.05-.85 1.65-.17.6-.22 1.23-.15 1.85v4", "M9 18c-4.51 2-5-2-7-2"],
    chrome: ["M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0", "M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0", "M21.17 8H12", "M3.95 6.06 8.54 14", "M10.88 21.94 15.46 14"]
  };
  return (n) => `<svg class="i-${n}" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[n].map((d) => `<path d="${d}"/>`).join("")}</svg>`;
})();

// Extra prototype state keys: settable via ?set= and from the prototype controls.
window.hostedState = (defaults) => {
  const q = new URLSearchParams(location.search).get("set") ?? "";
  const got = Object.fromEntries(q.split(",").filter(Boolean).map((kv) => kv.split(":")));
  return Object.fromEntries(Object.entries(defaults).map(([k, v]) => [k, got[k] ?? v]));
};
window.addControls = (rows, drop = []) => {
  const el = document.getElementById("ctl"); if (!el) return;
  drop.forEach((k) => el.querySelector(`select[data-k="${k}"]`)?.closest("label")?.remove());
  const tail = el.querySelector("span.muted");
  for (const [k, name, opts] of rows) {
    const l = document.createElement("label");
    l.innerHTML = `${name}<select data-k="${k}">${opts.map(([v, n]) => `<option value="${v}">${n}</option>`).join("")}</select>`;
    el.insertBefore(l, tail);
  }
  const sync = () => el.querySelectorAll("select").forEach((s) => { s.value = S.get(s.dataset.k); });
  document.addEventListener("proto:state", sync); sync();
};

// A bare plus didn't read as "add another Fi account", so it became a labeled button (user, 2026-11-27).
window.labelAddAccount = () => app.querySelectorAll('#main > .row.between [data-act="add-acct"]').forEach((b) => {
  b.classList.remove("icon"); b.removeAttribute("title"); b.insertAdjacentHTML("beforeend", `<span>${t("hd.acct.add")}</span>`);
});
