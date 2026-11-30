// 虚构的示例数据。主账号 5 张卡（主卡 1）；第二个 Fi 账号用 ?set=accts:2 打开。
// 账号的 plan 是用户填的套餐流量（GB，整数 1–10000，可空）：我的 Fi 填了 100，家人 Fi 没填（进度条回退为各卡限额之和）。
// 含接近限额、没有读数、联系人未知、已识别（卡名带 tg-用户名）、联系人已接通/待确认/未邀请的情形。
// 卡的 alerts 字段缺省为开；只有 Apple Watch 演示关闭态
// Galaxy S21 已断开（disconnected）：不在概览卡表和弹窗中出现，本账期断开前的用量仍计入账号合计与周期用量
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
  // 扫描结果里的新卡：确认后加入对应账号
  scanNew: { a1: { id: "n1", acct: "a1", name: "Galaxy Tab", kind: "tablet", role: "data", autoDisc: true, used: 0.3, limit: 10, warn: 90, contact: null } },
  // 每张卡每天的用量（GB，两位小数），之和等于卡的已用量；账期天数与已过天数见 cycle，未来的日子没有数据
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
  // tg 是 Telegram 用户名，tgSrc 为 verified（接通时由 bot 记录）或 manual（用户手填，未验证）；connected 表示对方已点「开始」，pending 表示邀请链接已发出
  contacts: [
    { key: "me", name: "我", tg: "phenix_me", tgSrc: "verified", isMain: true, connected: true, pending: false },
    { key: "c1", name: "alice_fi", tg: "alice_fi", tgSrc: "verified", connected: true, pending: false },
    { key: "c2", name: "我妈", tg: null, connected: false, pending: true },
    { key: "c3", name: "小王", tg: "xiaowang_88", tgSrc: "manual", connected: false, pending: false }
  ],
  // 记异常（达到提醒阈值/限额、登录失效、采集失败或过期、通知发送失败、提醒发不出去）及其「已恢复」，外加用户明确保留的例外：账期切换、卡在 Google Fi 中被移除（信息行，断开图标）；其余正常的用量记录不记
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
