// 虚构的示例数据。主账号 5 张卡（主卡 1）；第二个 Fi 账号用 ?set=accts:2 打开。
// 含接近限额、没有读数、未设置联系人、已识别（卡名带 tg-用户名）、联系人已接通/待确认/未邀请的情形。
window.DATA = {
  accounts: [
    { id: "a1", name: "我的 Fi", recog: true, auto: true, autologin: false, cycle: { range: "11月20日 – 12月19日", daysLeft: 24 } },
    { id: "a2", name: "家人 Fi", recog: true, auto: false, autologin: false, cycle: { range: "11月8日 – 12月7日", daysLeft: 12 } }
  ],
  cards: [
    { id: "main", acct: "a1", name: "Pixel 9 tg-phenix_me", kind: "smartphone", role: "main", autoDisc: false, used: 1.25, limit: 10, warn: 90, contact: "me" },
    { id: "a", acct: "a1", name: "Galaxy A55 tg-alice_fi", kind: "smartphone", role: "data", autoDisc: true, used: 3.4, limit: 10, warn: 90, contact: "c1" },
    { id: "b", acct: "a1", name: "iPad", kind: "tablet", role: "data", autoDisc: true, used: 9.1, limit: 10, warn: 90, contact: "c2" },
    { id: "c", acct: "a1", name: "Moto G tg-mike_moto", kind: "smartphone", role: "data", autoDisc: true, used: 0, limit: 10, warn: 90, contact: null },
    { id: "d", acct: "a1", name: "Apple Watch", kind: "watch", role: "data", autoDisc: true, used: 2.1, limit: 10, warn: 90, contact: "c3" },
    { id: "m2", acct: "a2", name: "iPhone 15", kind: "smartphone", role: "main", autoDisc: false, used: 6.8, limit: 10, warn: 90, contact: "me" },
    { id: "e", acct: "a2", name: "Pixel Watch", kind: "watch", role: "data", autoDisc: true, used: 1.2, limit: 10, warn: 90, contact: "c1" }
  ],
  removed: [],
  // 扫描结果里的新卡：确认后加入对应账号
  scanNew: { a1: { id: "n1", acct: "a1", name: "Galaxy Tab", kind: "tablet", role: "data", autoDisc: true, used: 0.3, limit: 10, warn: 90, contact: null } },
  daily: {
    a1: [0.4, 0.6, 0.3, 1.1, 0.9, 0.5, 1.8, 0.7, 0.4, 1.2, 0.6, 0.9, 1.4, 0.8, 0.5, 0.7, 0.3, 0.9, 1.1, 0.6],
    a2: [0.2, 0.5, 0.9, 0.4, 0.3, 1.2, 0.6, 0.5, 0.8, 0.4, 0.7, 0.3, 0.9, 0.5, 0.6]
  },
  // tg 是 Telegram 用户名；connected 表示对方已点「开始」，pending 表示邀请链接已发出
  contacts: [
    { key: "me", name: "我", tg: "phenix_me", isMain: true, connected: true, pending: false },
    { key: "c1", name: "alice_fi", tg: "alice_fi", connected: true, pending: false },
    { key: "c2", name: "我妈", tg: null, connected: false, pending: true },
    { key: "c3", name: "小王", tg: null, connected: false, pending: false }
  ],
  events: [
    { t: "今天 08:00", level: "warn", title: "iPad 已用 91%", detail: "提醒已生成，我妈 尚未接通", ok: true },
    { t: "昨天 14:00", level: "ok", title: "Galaxy A55 已用 30%", detail: "已记录，未发送提醒", ok: true },
    { t: "11月23日 02:00", level: "bad", title: "Google Fi 登录失效", detail: "已通知你；重新登录后恢复", ok: true },
    { t: "11月20日 08:00", level: "ok", title: "新账期开始（我的 Fi）", detail: "所有卡用量归零", ok: true }
  ]
};
