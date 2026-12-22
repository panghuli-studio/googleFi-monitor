globalThis.STORE_VIDEO_STORY = {
  promo: {
    duration: 79.6, featuresAt: 35.6, endAt: 73.6,
    cues: [
      [0.15, 12.5, "这个月，流量怎么用得这么快？打开扩展一看，原来是这台 iPad。十个 G 的额度，已经用了九个多了。只剩不到一个 G。", "Where did all our data go this month? Let's open the extension and take a look. See that iPad? It's already used over nine of its ten gigs. That's less than a gig left."],
      [12.6, 18.9, "总不能天天查吧？让 Telegram 机器人提醒我吧。", "I don't want to keep opening Chrome to check, though. So I let my Telegram bot warn me."],
      [19, 29.8, "比如，我给它十二个 G。用到八成就提醒我，这样还来得及跟家里人说一声。之前的提醒，在这儿都能查到。", "Let's give the iPad twelve gigs and get a heads-up at eighty percent. That gives us time to switch to Wi-Fi. Past alerts show up here."],
      [29.9, 35.55, "要是合上电脑呢？我自己的服务器还能接着查用量。", "And when I close my laptop? My server keeps an eye on usage."],
    ],
  },
  review: {
    duration: 106.9, featuresAt: 62.9, endAt: 100.9,
    cues: [
      [0.2, 13.35, "家里几张卡共用一个套餐，哪张快用完了？点开浏览器里的小图标，快到限额的卡就排在前面。咱们看看这台 iPad。", "When the whole family shares a Google Fi plan, who's running low on data? Click the toolbar icon and the lines closest to their limits come up first. Let's look at the iPad."],
      [13.5, 18.5, "十个 G 已经用了九个多。发现得有点晚了。", "Over nine gigs out of ten. That's cutting it close."],
      [18.6, 28.95, "想早点收到提醒，我得先连上自己的 Telegram 机器人。你看到的账号和密钥都是演示用的。", "Next time, I'd like a little more warning. So I'll connect my Telegram bot here. The accounts and keys you're seeing are just for this demo."],
      [29.1, 42.9, "那提前多久提醒合适呢？假设我给这台 iPad 十二个 G，用到八成就提醒。这样，收到消息的时候，还剩两个多 G 可以用。", "So how much warning do we need? Let's set the limit to twelve gigs and ask for an alert at eighty percent. That leaves us a little over two gigs to spare. Plenty of time to switch to Wi-Fi."],
      [43, 50, "这条消息发给谁，在这里选。想查上次什么时候提醒的，就看这儿。", "Here's who gets the message. And here's when the last alert went out."],
      [50.1, 62.85, "不过，电脑关了怎么办？我还可以接上自己的服务器。两边的配对码对上了，点一下确认。这样，关掉浏览器也能继续查用量了。", "But what happens when I shut my laptop? I can pair my own server. Once the codes match, I confirm the connection. Now the server can keep checking even when Chrome is closed."],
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
    [0.1, 11.95, "几个人分摊月费，还有件事容易忘。下个月的钱，谁已经给了？比如这张卡每月十五美元，收到钱，我就在这儿打个勾。", "When we split the bill, I always forget who's paid for next month. The iPad costs fifteen dollars a month. Once I get the money, I check it off here."],
    [12.1, 23.95, "那家里人想查用量呢？直接问刚才那个机器人就行。哪天用得多，一查就知道。怕忘了交钱，还能让它到时候提醒一声。", "What if someone asks where all that data went? They can ask the same bot and see which day it spiked. No need to send screenshots. They can even get a reminder when payment is due."],
    [24.1, 37.95, "回到那台 iPad，真用完了怎么办？在扩展里，得我点头才会断网。要是想让服务器自动断开，就单独给这张副卡开启。主卡始终不受影响。", "So what if the iPad does hit its limit? In Chrome, I have to confirm before it disconnects. Or I can set my server to do it automatically for just that SIM. My main line stays connected."],
  ],
  endCue: [0.1, 5.95, "在 Chrome 应用商店装好扩展，看看你家哪张卡用得最多。", "Get the extension from the Chrome Web Store and see who's using the most data."],
};
