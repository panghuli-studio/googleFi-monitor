// 虚构的示例数据。两个 Fi 账号，账期不同；含接近限额、没有读数、没有联系人的情形。
window.DATA = {
  accounts: [
    { id: "a1", name: "我的 Fi", recog: true, auto: true, autologin: false, cycle: { range: "11月20日 – 12月19日", daysLeft: 24 } },
    { id: "a2", name: "家人 Fi", recog: false, auto: false, autologin: false, cycle: { range: "11月8日 – 12月7日", daysLeft: 12 } }
  ],
  cards: [
    { id: "main", acct: "a1", name: "Pixel 9", kind: "smartphone", role: "main", autoDisc: false, used: 1.25, limit: 10, warn: 90, contact: "我" },
    { id: "a", acct: "a1", name: "Galaxy A55", kind: "smartphone", fiName: "Galaxy A55 tg-48210377", role: "data", autoDisc: true, used: 3.4, limit: 10, warn: 90, contact: "联系人 1" },
    { id: "b", acct: "a1", name: "iPad", kind: "tablet", role: "data", autoDisc: true, used: 9.1, limit: 10, warn: 90, contact: "联系人 2（我妈）" },
    { id: "c", acct: "a1", name: "Moto G", kind: "smartphone", fiName: "Moto G tg-90177342", role: "data", autoDisc: true, used: 0, limit: 10, warn: 90, contact: null },
    { id: "m2", acct: "a2", name: "iPhone 15", kind: "smartphone", role: "main", autoDisc: false, used: 6.8, limit: 10, warn: 90, contact: "我" },
    { id: "d", acct: "a2", name: "Apple Watch", kind: "watch", role: "data", autoDisc: true, used: 2.1, limit: 10, warn: 90, contact: "联系人 1" }
  ],
  removed: [],
  daily: {
    a1: [0.4, 0.6, 0.3, 1.1, 0.9, 0.5, 1.8, 0.7, 0.4, 1.2, 0.6, 0.9, 1.4, 0.8, 0.5, 0.7, 0.3, 0.9, 1.1, 0.6],
    a2: [0.2, 0.5, 0.9, 0.4, 0.3, 1.2, 0.6, 0.5, 0.8, 0.4, 0.7, 0.3, 0.9, 0.5, 0.6]
  },
  contacts: [
    { key: "c1", name: "联系人 1", tg: "tg-48210377", cards: ["Galaxy A55", "Apple Watch"], status: "connected" },
    { key: "c2", name: "联系人 2（我妈）", cards: ["iPad"], status: "pending" }
  ],
  events: [
    { t: "今天 08:00", level: "warn", title: "iPad 已用 91%", detail: "提醒已生成，联系人 2 尚未接通", ok: true },
    { t: "昨天 14:00", level: "ok", title: "Galaxy A55 已用 30%", detail: "已记录，未发送提醒", ok: true },
    { t: "11月23日 02:00", level: "bad", title: "Google Fi 登录失效", detail: "已通知你；重新登录后恢复", ok: true },
    { t: "11月20日 08:00", level: "ok", title: "新账期开始（我的 Fi）", detail: "所有卡用量归零", ok: true }
  ]
};
