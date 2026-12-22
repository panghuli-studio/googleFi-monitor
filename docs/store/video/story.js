globalThis.STORE_VIDEO_STORY = {
  promo: {
    duration: 79.6, featuresAt: 35.6, endAt: 73.6,
    cues: [
      [0.1, 3.3, "几张 Fi 卡，流量用了多少？", "How much data has each Fi SIM used?"],
      [3.6, 8.2, "打开扩展，逐卡查看本账期用量。", "Open the extension to check every SIM this cycle."],
      [8.6, 12.2, "用量和限额，一眼看清。", "See usage and limits at a glance."],
      [12.6, 18.8, "自己的 Telegram 机器人，在流量快用完时提醒你。", "Your own Telegram bot alerts you before a SIM runs out of data."],
      [19.2, 26.8, "每张卡单独设置限额和提醒比例，联系人可分别管理。", "Set each SIM's limit and warning level, and manage its contact separately."],
      [27.1, 29.6, "每次提醒都有记录。", "Every alert is logged."],
      [29.9, 35.4, "连接自己的服务器，关掉 Chrome 也能继续采集。", "Your own server keeps collecting when Chrome is closed."],
    ],
  },
  review: {
    duration: 106.9, featuresAt: 62.9, endAt: 100.9,
    cues: [
      [0.1, 4.1, "Google Fi 流量监控，功能演示。", "Usage Monitor for Google Fi."],
      [4.4, 13.2, "工具栏弹窗汇总每个账号的本账期用量，接近限额的卡优先显示。", "The toolbar popup shows current-cycle usage by account, with SIMs near their limit first."],
      [13.6, 18.2, "概览显示逐卡用量、限额和提醒比例。", "Each SIM's usage, limit and warning level."],
      [18.6, 28.7, "开启 Telegram 通知，填入自己机器人的凭据。所有演示数据和凭据均为虚构。", "Enable Telegram notifications with your own bot credentials. All data and credentials shown here are fictional."],
      [29.1, 42.7, "编辑卡片，把限额改为十二 GB，提醒比例改为百分之八十。联系人在表格中单独管理。", "Edit a SIM to set a twelve-gigabyte limit and an eighty-percent warning level. Manage its contact separately in the table."],
      [43, 46.2, "统一管理联系人。", "Manage your contacts."],
      [46.5, 49.7, "提醒与登录问题都有记录。", "Alerts and sign-in issues."],
      [50.1, 62.7, "可选连接自己的服务器。在服务器网页核对配对码并确认后，扩展才显示服务器数据。", "Optionally connect your own server. Confirm the matching code on its web page before the extension shows server readings."],
    ],
  },
  features: {
    zh: [
      { title: "月费与下周期到账", body: "逐卡记录美元月费，手动标记到账。", note: "只做记账，不代收款。" },
      { title: "在 Telegram 里直接查询", body: "/usage  本账期用量\n/daily  逐日记录\n/remind  可订阅的缴费提醒", note: "主卡联系人可确认后，向所管联系人群发消息。" },
      { title: "两种模式，控制边界不同", body: "本地扩展：确认后手动断开副卡。\n自建服务器：逐卡选择超额自动断开。", note: "主卡不能断开；自动操作每账期最多尝试一次，结果未知时不重发。" },
    ],
    en: [
      { title: "Monthly fees and payment records", body: "Record each SIM's USD fee and next-cycle payment status.", note: "Manual records only. No payment processing." },
      { title: "Ask your Telegram bot", body: "/usage  Current-cycle usage\n/daily  Daily readings\n/remind  Opt-in payment reminders", note: "Main contacts can confirm broadcasts to the contacts they manage." },
      { title: "Two modes, different controls", body: "Local extension: confirmed manual disconnect.\nYour server: opt in per SIM to automatic disconnect.", note: "Data-only SIMs only. At most one automatic attempt per cycle; unknown outcomes are never resent." },
    ],
  },
  featureCues: [
    [0.3, 5.7, "新增月费记账：逐卡记录美元月费。", "Record the monthly fee in US dollars for each SIM."],
    [6, 11.8, "手动标记下个账期是否到账，不代收款。", "Mark next-cycle payments by hand. This does not collect money."],
    [12.3, 17.8, "联系人可向机器人查询用量和逐日记录。", "Contacts can ask the bot for cycle totals and daily readings."],
    [18.1, 23.8, "可订阅缴费提醒，主卡联系人确认后可群发通知。", "Opt into payment reminders. Main contacts can confirm broadcasts."],
    [24.3, 30, "本地扩展只支持确认后手动断开副卡。", "The local extension disconnects data-only SIMs only after confirmation."],
    [30.3, 37.8, "自建服务器可逐卡开启超额自动断开，主卡始终不能断开。", "Your server can automatically disconnect opted-in data-only SIMs at the limit. Main SIMs cannot be disconnected."],
  ],
  endCue: [0.2, 5.8, "在 Chrome 应用商店安装。你的数据留在你这里。", "Install from the Chrome Web Store. Your data stays with you."],
};
