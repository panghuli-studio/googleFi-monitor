// Made-up sample data. The main account has 5 cards (1 main card); open the second Fi account with ?set=accts:2.
// An account's plan is the plan data the user entered (GB, integer 1–10000, optional): the first account has 100, the second has none (its bar falls back to the sum of card limits).
// Covers near-limit, no reading, unknown contact, matched (card name has tg-username), and contacts that are connected / pending / not invited.
// A card's alerts field defaults to on; only Apple Watch shows the off state.
// Galaxy S21 is disconnected: hidden from the overview table and the popup, but its usage before the disconnect still counts toward the account total and cycle usage.
window.DATA = {
  accounts: [
    { id: "a1", name: "我的 Fi", plan: 100, recog: true, auto: true, autologin: false, cycle: { range: "11月20日 – 12月19日", daysLeft: 24, start: [11, 20], days: 30, elapsed: 7 } },
    { id: "a2", name: "家人 Fi", recog: true, auto: false, autologin: false, cycle: { range: "11月8日 – 12月7日", daysLeft: 12, start: [11, 8], days: 30, elapsed: 19 } }
  ],
  cards: [
    { id: "main", acct: "a1", name: "Pixel 9 tg-phenix_me", kind: "smartphone", role: "main", autoDisc: false, used: 1.25, limit: 10, warn: 90, contact: "me" },
    { id: "a", acct: "a1", name: "Galaxy A55 tg-alice_fi", kind: "smartphone", role: "data", autoDisc: true, used: 3.4, limit: 10, warn: 90, contact: "c1" },
    { id: "b", acct: "a1", name: "iPad", kind: "tablet", role: "data", autoDisc: true, used: 9.1, limit: 10, warn: 90, contact: "c2" },
    { id: "c", acct: "a1", name: "Moto G tg-mike_moto", kind: "smartphone", role: "data", autoDisc: true, used: 0, limit: 10, warn: 90, contact: null },
    { id: "d", acct: "a1", name: "Apple Watch", kind: "watch", role: "data", alerts: false, autoDisc: true, used: 2.1, limit: 10, warn: 90, contact: "c3" },
    { id: "x", acct: "a1", name: "Galaxy S21", kind: "smartphone", role: "data", disconnected: true, autoDisc: true, used: 0.6, limit: 10, warn: 90, contact: null },
    { id: "m2", acct: "a2", name: "iPhone 15", kind: "smartphone", role: "main", autoDisc: false, used: 6.8, limit: 10, warn: 90, contact: "me" },
    { id: "e", acct: "a2", name: "Pixel Watch", kind: "watch", role: "data", autoDisc: true, used: 1.2, limit: 10, warn: 90, contact: "c1" }
  ],
  removed: [],
  // New cards found by a scan; confirming adds them to that account.
  scanNew: { a1: { id: "n1", acct: "a1", name: "Galaxy Tab", kind: "tablet", role: "data", autoDisc: true, used: 0.3, limit: 10, warn: 90, contact: null } },
  // Daily usage per card (GB, 2 decimals) summing to the card's used amount; cycle length and elapsed days are in cycle, future days have no data.
  daily: {
    main: [0.12, 0.2, 0.08, 0.31, 0.18, 0.22, 0.14],
    a: [0.35, 0.62, 0.28, 0.71, 0.44, 0.55, 0.45],
    b: [1.05, 1.42, 0.88, 1.75, 1.31, 1.52, 1.17],
    c: [0, 0, 0, 0, 0, 0, 0],
    d: [0.15, 0.31, 0.22, 0.38, 0.27, 0.41, 0.36],
    x: [0.15, 0.2, 0.1, 0.15, 0, 0, 0],
    n1: [0, 0.05, 0.02, 0.08, 0.04, 0.06, 0.05],
    m2: [0.21, 0.45, 0.3, 0.52, 0.38, 0.27, 0.41, 0.33, 0.48, 0.29, 0.36, 0.44, 0.31, 0.39, 0.42, 0.28, 0.46, 0.25, 0.25],
    e: [0.04, 0.09, 0.05, 0.12, 0.07, 0.06, 0.08, 0.05, 0.1, 0.04, 0.07, 0.09, 0.06, 0.08, 0.06, 0.03, 0.04, 0.03, 0.04]
  },
  // tg is the Telegram username; tgSrc is verified (recorded by the bot on connect) or manual (typed by the user, unverified). connected means they tapped Start; pending means an invite link was sent.
  contacts: [
    { key: "me", name: "我", wechat: "fi_owner", tg: "phenix_me", tgSrc: "verified", isMain: true, connected: true, pending: false },
    { key: "c1", name: "alice_fi", wechat: "alice_wx", tg: "alice_fi", tgSrc: "verified", connected: true, pending: false },
    { key: "c2", name: "我妈", tg: null, connected: false, pending: true },
    { key: "c3", name: "小王", wechat: "xiaowang_88", tg: "xiaowang_88", tgSrc: "manual", connected: false, pending: false }
  ],
  // Logs problems (alert level or limit reached, sign-in expired, collection failed or stale, notification failed, alert undeliverable) and their recovery, plus two exceptions the user kept: cycle change and a card removed in Google Fi (info row, unplug icon). Normal usage readings are not logged.
  events: [
    { t: "今天 08:00", level: "warn", title: "iPad 达到提醒阈值", detail: "9.10 / 10 GB（91%）" },
    { t: "今天 08:00", level: "warn", title: "提醒发不出去", detail: "Moto G 联系人未知" },
    { t: "昨天 09:12", level: "ok", title: "Google 登录失效 已恢复", detail: "" },
    { t: "11月23日 02:00", level: "bad", title: "Google 登录失效", detail: "已通知你" },
    { t: "11月22日 14:00", level: "bad", title: "采集过期", detail: "超过 6 小时没有读数" },
    { t: "11月21日 20:30", level: "bad", title: "通知永久失败", detail: "我妈：Telegram 未接通" },
    { t: "11月21日 08:00", level: "ok", tipk: "cycle", icon: "unplug", tip: "conn_off", title: "Galaxy S21 已在 Google Fi 中移除", detail: "标记为已断开，不再采集" },
    { t: "11月20日 00:05", level: "ok", tipk: "cycle", title: "新账期开始（我的 Fi）", detail: "所有卡用量归零" }
  ]
};
