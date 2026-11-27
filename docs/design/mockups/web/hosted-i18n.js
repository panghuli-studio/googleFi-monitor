// 托管网站与插件托管卡片新增的文案、图标与提示。沿用插件原型的 t()、TIPS 和 ic()，只追加不改原有条目。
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
  "hd.site.denied": "这个 Google 账号不在白名单里，请联系管理员添加",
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
  "hd.ext.none": "还没有插件连接。在插件概览页开启「托管」，再到此处确认连接。",
  "hd.ext.seen": "最近连接 {t}",
  "hd.ext.self": "本机",
  "hd.ext.unpair.t": "断开 {name}？",
  "hd.ext.unpair.b": "这个插件将保留最后同步的数据，但不能继续修改平台数据。要用托管需在插件里重新开启。",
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
  "hd.host.official": "官方后台",
  "hd.host.custom": "自建后台",
  "hd.host.url": "后台地址",
  "hd.host.urlBad": "请填 https:// 开头的地址",
  "hd.host.cost": "开启后由后台采集用量，用量与联系人管理和这个后台双向同步：插件里的改动直接保存到后台，网站上的改动插件也能看到。后台连不上时不能修改。",
  "hd.sync.at": "同步于 {t}",
  "hd.offline.t": "后台连不上，暂时不能修改",
  "hd.host.connect": "连接",
  "hd.host.waiting": "在打开的网页里点「连接」，代码一致即可",
  "hd.host.reopen": "重新打开网页",
  "hd.host.change": "更换后台",
  "hd.host.off.t": "关闭托管？",
  "hd.host.off.b": "插件恢复本机采集，后台的数据不会删除。",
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
  hd_site_ok: { icon: "server", tip: "后台正常 · 同步于 {n}，点击打开网站", desc: "后台在线，数据来自后台" },
  hd_site_off: { icon: "server", tip: "后台连不上 · 同步于 {n}，暂时不能修改", desc: "后台连不上时显示最后一次的数据，不能修改" },
  hd_site_login: { icon: "server", tip: "后台的 Fi 登录失效，点击去登录", desc: "需要在网站上重新登录 Google Fi" },
  hd_site_gone: { icon: "server", tip: "连接已被解除，点击重新连接", desc: "后台解除了这个插件" },
  hd_change: { icon: "swap", tip: "更换后台", desc: "连接另一个托管后台" },
  hd_synced: { icon: "clock", tip: "同步于 {n}", desc: "插件与后台最近一次同步的时间" },
  hd_web_hosting: { icon: "server", tip: "由这个网站采集，点击查看已连接的插件", desc: "网站本身就是托管平台，用量由这里采集" },
  hd_locked: { icon: "server", tip: "后台连不上，暂时不能修改", desc: "后台连不上时只显示最后一次的数据，连上后才能修改" },
  hd_gh: { icon: "server", tip: "源码与自建", desc: "开源仓库，可以自己部署后台" },
  hd_chrome: { icon: "plug", tip: "安装 Chrome 插件", desc: "不用托管时，插件也能单独工作" },
  hd_ts: { icon: "shieldcheck", tip: "人机验证", desc: "先通过验证才能登录" }
});
window.TIPS.faq.push(
  { id: "official", q: "官方后台和自建后台有什么区别？", a: "开启托管后由后台采集用量，用量与联系人管理在插件和网站之间双向同步，在哪边改都一样；后台连不上时插件只能看、不能改。官方后台由开发者运营，开通后才能登录。自建后台用开源代码部署在你自己的服务器上，数据只在你那里。" },
  { id: "botchoice", q: "官方机器人和我的机器人怎么选？", a: "官方机器人不用设置，直接邀请联系人。想用自己名字的机器人时，在 BotFather 建一个，把 token 填进来。" }
);

// 原型的 ic() 只认自己的图标表，新增图标按同样的格式写在这里
window.HIC = (() => {
  const P = {
    external: ["M15 3h6v6", "M10 14 21 3", "M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"],
    logout: ["M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4", "m16 17 5-5-5-5", "M21 12H9"],
    github: ["M15 22v-4a4.8 4.8 0 0 0-1-3.5c3 0 6-2 6-5.5.08-1.25-.27-2.48-1-3.5.28-1.15.28-2.35 0-3.5 0 0-1 0-3 1.5-2.64-.5-5.36-.5-8 0C6 2 5 2 5 2c-.3 1.15-.3 2.35 0 3.5A5.403 5.403 0 0 0 4 9c0 3.5 3 5.5 6 5.5-.39.49-.68 1.05-.85 1.65-.17.6-.22 1.23-.15 1.85v4", "M9 18c-4.51 2-5-2-7-2"],
    chrome: ["M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0", "M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0", "M21.17 8H12", "M3.95 6.06 8.54 14", "M10.88 21.94 15.46 14"]
  };
  return (n) => `<svg class="i-${n}" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[n].map((d) => `<path d="${d}"/>`).join("")}</svg>`;
})();

// 原型状态补充键：?set= 里可直接写，原型控制面板里也能切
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

// 「添加另一个 Fi 账号」只有加号看不懂，改成带文字的按钮（用户 2026-11-27）
window.labelAddAccount = () => app.querySelectorAll('#main > .row.between [data-act="add-acct"]').forEach((b) => {
  b.classList.remove("icon"); b.removeAttribute("title"); b.insertAdjacentHTML("beforeend", `<span>${t("hd.acct.add")}</span>`);
});

Object.assign(I, {
 "web.demo":"交互设计稿 · 示例数据，不连接真实账号",
 "web.notes":"交互说明", "web.loading":"正在读取平台数据…", "web.error":"暂时无法读取平台数据", "web.retry":"重试",
 "web.denied":"你没有管理员权限", "web.home":"返回概览",
 "web.pair.approved":"插件已连接", "web.pair.denied":"已拒绝这次连接", "web.pair.back":"查看已连接的插件",
 "web.pair.safe":"请核对插件显示的代码，只确认你本人发起的连接。",
 "web.pair.expired":"连接请求已过期，请回到插件重新发起。",
 "web.token":"机器人 token", "web.token.tip":"仅用于原型校验，请勿填写真实密钥。", "web.token.bad":"请输入有效格式的机器人 token", "web.token.save":"连接机器人", "web.token.busy":"正在验证…",
 "web.bot.ready":"机器人已连接", "web.fi.remote":"Google Fi 登录窗口（原型占位）", "web.fi.explain":"正式版本将在这里打开隔离的浏览器。设计稿不会访问 Google，也不会保存登录凭据。",
 "web.fi.done":"模拟登录完成", "web.env":"测试环境，数据与正式环境独立",
 "web.off":"自动更新已关闭", "web.on":"自动更新已开启",
 "web.privacy":"隐私政策", "web.privacy.body":"托管平台保存独立登录的 Google Fi 会话，按用户隔离数据。通知可使用官方机器人或你的机器人。此处展示设计说明，不构成正式隐私政策。",
 "web.state":"页面数据", "web.state.ready":"正常", "web.state.loading":"加载中", "web.state.error":"读取失败"
});

Object.assign(I,{"web.empty.contacts":"还没有联系人","web.empty.events":"还没有提醒记录","web.add.contact":"添加联系人","web.state.empty":"空列表","web.not.launched":"Disconnect 尚未上线"});

Object.assign(I, {
 "nav.admin":"白名单", "nav.admin-settings":"平台设置",
 "web.platform.area":"平台管理", "web.platform.title":"托管平台", "web.platform.origin":"平台地址", "web.platform.bot":"官方机器人", "web.platform.access":"准入方式", "web.platform.allowlist":"Google 登录 · 邮箱白名单", "web.platform.config":"由部署配置管理", "web.platform.environment":"运行环境", "web.platform.prod":"正式环境", "web.platform.test":"测试环境",
 "web.platform.api":"平台服务", "web.platform.db":"数据库", "web.platform.telegram":"官方通知服务", "web.platform.ok":"可用", "web.platform.statusHint":"仅显示平台组件的运行状态。", "web.platform.users":"返回用户空间"
});

Object.assign(I, {
 "web.role.admin": "管理员", "web.role.member": "成员", "web.admin.count": "白名单 {n} 人，上限 500 人",
 "web.pset.platform": "平台", "web.pset.login": "登录", "web.pset.notify": "通知",
 "web.pset.callback": "Google 回跳地址", "web.pset.session": "会话", "web.pset.session.v": "空闲 7 天，最长 30 天",
 "web.platform.warn": "异常", "web.platform.bad": "不可用", "web.platform.allok": "全部可用", "web.platform.somebad": "有组件异常",
 "web.platform.checked": "刚刚检查", "web.platform.recheck": "重新检查", "web.platform.rechecked": "已重新检查",
 "hd.site.links": "更多", "hd.site.ok": "验证通过", "hd.site.privacy.close": "关闭"
});

Object.assign(I, {
 "web.admin.nick": "昵称", "web.admin.tg": "Telegram ID", "web.admin.tg.bad": "Telegram ID 是 5 到 15 位的数字", "web.admin.edit": "编辑",
 "web.pset.deploy": "部署", "web.pset.idle": "空闲多久退出", "web.pset.max": "最长保持登录", "web.pset.days": "天",
 "web.pset.bad": "请填大于 0 的整数", "web.pset.order": "空闲天数不能超过最长天数", "web.copy": "复制", "web.copied": "已复制", "web.saved": "已保存"
});

Object.assign(I, { "web.admin.tg.open": "在 Telegram 打开 {id} 的聊天", "web.admin.tg.copy": "复制 Telegram ID" });
Object.assign(window.TIPS.items, {
  hd_m_tg: { icon: "send", tip: "在 Telegram 打开聊天", desc: "点击调起 Telegram，打开和这个成员的聊天" },
  hd_m_tgcopy: { icon: "copy", tip: "复制 Telegram ID", desc: "复制这个成员的 Telegram ID" }
});

Object.assign(I, { "web.admin.tg.openbot": "在 Telegram 打开 {name} 的聊天" });

Object.assign(I, {
 "web.tag.all": "全部", "web.tag.filter": "按标签筛选", "web.tag.manage": "管理标签", "web.tag.add": "添加标签", "web.tag.ph": "标签，回车添加", "web.tag.ph.row": "新标签", "web.tag.removed": "已移除标签「{name}」",
 "web.tag.rm": "移除标签", "web.tag.rename": "重命名标签", "web.tag.del": "删除标签", "web.tag.count": "{n} 位成员", "web.tag.none": "还没有标签。在成员的编辑行里添加。",
 "web.tag.long": "标签最长 {n} 个字", "web.tag.dup": "已经有这个标签", "web.tag.max": "每位成员最多 {n} 个标签",
 "web.tag.del.t": "删除标签「{name}」？", "web.tag.del.b": "{n} 位成员会失去这个标签，成员本身不受影响。", "web.tag.del.go": "删除"
});
Object.assign(window.TIPS.items, {
  tag_rm: { icon: "x", tip: "移除标签", desc: "从这位成员身上移除这个标签，可撤销" },
  tag_add: { icon: "plus", tip: "添加标签", desc: "给这位成员加一个标签" },
  tag_manage: { icon: "pencil", tip: "管理标签", desc: "重命名或删除标签" },
  hd_m_tags_more: { icon: "tag", tip: "更多标签", desc: "这位成员还有其他标签，编辑查看全部" }
});
