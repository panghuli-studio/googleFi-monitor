// Chinese UI copy. Every key here must exist in en.ts; the Messages type enforces it at type-check time.
// Language names (language.zh / language.en) are written in their own language in both catalogs so people can find theirs from either UI.
const zh = {
  language: {
    label: "语言",
    auto: "跟随浏览器",
    zh: "中文",
    en: "English",
  },
  environment: {
    test: "测试环境",
  },
  tips: {
    notify_on: {
      tip: "通知已开启，点击关闭",
      desc: "用量达到阈值时通过 Telegram 通知联系人",
    },
    notify_off: {
      tip: "通知已关闭，点击开启",
      desc: "开启后填写自己的机器人 token",
    },
    th_smartphone: {
      tip: "卡",
      desc: "每一行是一张 Fi 卡，点卡名可改限额与提醒",
    },
    th_gauge: {
      tip: "用量",
      desc: "本账期已用流量，竖线是提醒阈值",
    },
    th_user: {
      tip: "联系人",
      desc: "这张卡的提醒发给谁",
    },
    th_wrench: {
      tip: "操作",
      desc: "这一列放告警开关和连接状态",
    },
    th_sim: {
      tip: "负责的卡",
      desc: "联系人负责的卡，点击跳到概览",
    },
    pend: {
      tip: "等待对方点开始",
      desc: "邀请已发出，等对方在 Telegram 点开始",
    },
    main: {
      tip: "主卡",
      desc: "账号的主卡，不能断开",
    },
    rec_ok: {
      tip: "已识别",
      desc: "卡名含 tg-用户名，已匹配到联系人",
    },
    rec_add: {
      tip: "添加联系人",
      desc: "卡名含 tg-用户名但还不在联系人里，点击添加",
    },
    login_ok: {
      tip: "登录正常",
      desc: "Google 登录状态，点开可重新登录",
    },
    login_bad: {
      tip: "登录失效",
      desc: "需要重新登录 Google Fi",
    },
    rec_on: {
      tip: "识别：已开启",
      desc: "从卡名识别联系人，点击开关",
    },
    rec_off: {
      tip: "识别：已关闭",
      desc: "从卡名识别联系人，点击开关",
    },
    update: {
      tip: "立即更新",
      desc: "马上读取一次最新用量",
    },
    add_acct: {
      tip: "添加账号",
      desc: "添加另一个 Fi 账号（最多 5 个）",
    },
    theme_system: {
      tip: "外观：跟随系统",
      desc: "浅色、深色或跟随系统",
    },
    theme_light: {
      tip: "外观：浅色",
      desc: "浅色、深色或跟随系统",
    },
    theme_dark: {
      tip: "外观：深色",
      desc: "浅色、深色或跟随系统",
    },
    lang_auto: {
      tip: "语言：跟随浏览器",
      desc: "跟随浏览器、中文或 English",
    },
    lang_zh: {
      tip: "语言：中文",
      desc: "跟随浏览器、中文或 English",
    },
    lang_en: {
      tip: "语言：English",
      desc: "跟随浏览器、中文或 English",
    },
    alert_on: {
      tip: "告警已开启，点击关闭",
      desc: "这张卡会发提醒，点击关闭",
    },
    alert_off: {
      tip: "告警已关闭，点击开启",
      desc: "这张卡不再发提醒，点击开启",
    },
    conn_on: {
      tip: "已连接，点击断开",
      desc: "副卡已连接，点击断开",
    },
    conn_off: {
      tip: "已断开",
      desc: "这张卡已断开",
    },
    unavail: {
      tip: "无法更新",
      desc: "这张卡读不到用量",
    },
    fold_open: {
      tip: "折叠",
      desc: "展开或折叠这个账号的卡表",
    },
    fold_shut: {
      tip: "展开",
      desc: "展开或折叠这个账号的卡表",
    },
    acct: {
      tip: "账号",
      desc: "账号的颜色标记",
    },
    rename: {
      tip: "重命名",
      desc: "改账号名称和套餐流量",
    },
    edit_nick: {
      tip: "编辑昵称",
      desc: "只能改昵称",
    },
    edit_tg: {
      tip: "编辑用户名",
      desc: "手动填写 Telegram 用户名",
    },
    tg_verified: {
      tip: "已验证，不可改",
      desc: "对方点开始时由机器人记录的用户名",
    },
    add_contact: {
      tip: "添加联系人",
      desc: "添加联系人，随后生成邀请链接",
    },
    period_bar: {
      tip: "周期用量",
      desc: "本周期已用占套餐流量，未设置套餐时按各卡限额之和计算，颜色由绿到黄到红，竖线是提醒阈值；悬停看数值和周期日期",
    },
    regen_link: {
      tip: "重新生成链接",
      desc: "重新生成 Telegram 确认链接",
    },
    acct_del: {
      tip: "删除账号",
      desc: "删除账号和它的卡、历史；会先确认",
    },
    del_main: {
      tip: "主卡联系人，先给主卡换联系人",
      desc: "主卡联系人不能直接删除",
    },
    del: {
      tip: "删除",
      desc: "删除，不可撤销的会再确认",
    },
    tg_none: {
      tip: "未连接，点击设置",
      desc: "灰色：还没连接 Telegram",
    },
    tg_pending: {
      tip: "待确认，点击设置",
      desc: "黄色：等你在 Telegram 里确认",
    },
    tg_ok: {
      tip: "已连接，点击测试",
      desc: "绿色：已连接，点击发测试消息",
    },
    tg_error: {
      tip: "连不上，点击设置",
      desc: "红色：Telegram 连不上",
    },
    tg_settings: {
      tip: "连接设置",
      desc: "更换机器人或重新连接",
    },
    ev_ok: {
      tip: "已恢复",
      desc: "异常已解除",
    },
    ev_cycle: {
      tip: "新账期",
      desc: "账期切换，所有卡用量归零",
    },
    ev_warn: {
      tip: "提醒",
      desc: "达到提醒阈值或限额",
    },
    ev_bad: {
      tip: "异常",
      desc: "登录失效、采集失败等",
    },
    sev_warn: {
      tip: "接近限额",
      desc: "用量达到提醒阈值",
    },
    sev_bad: {
      tip: "已达限额",
      desc: "用量达到限额",
    },
    ico_alert: {
      tip: "提醒",
      desc: "需要处理的异常",
    },
    ico_info: {
      tip: "提示",
      desc: "一般提示",
    },
    open_overview: {
      tip: "打开概览",
      desc: "在新标签页打开完整设置",
    },
    chart_acct: {
      tip: "账号",
      desc: "切换图表的账号",
    },
    chart_card: {
      tip: "卡",
      desc: "只看某一张卡，或看全部",
    },
    faq: {
      tip: "常见问题",
      desc: "图标说明与常见问题",
    },
    copy: {
      tip: "复制",
      desc: "复制到剪贴板",
    },
    close: {
      tip: "关闭",
      desc: "关闭或取消",
    },
    save: {
      tip: "保存",
      desc: "保存并生效",
    },
    undo: {
      tip: "撤销",
      desc: "撤销或恢复",
    },
    paste: {
      tip: "粘贴",
      desc: "读取剪贴板",
    },
    test: {
      tip: "发测试消息",
      desc: "向这位联系人发一条测试消息",
    },
    add: {
      tip: "添加",
      desc: "添加",
    },
    edit: {
      tip: "编辑",
      desc: "编辑",
    },
    confirm_me: {
      tip: "确认本人身份",
      desc: "去基本设置在 Telegram 里确认",
    },
    restore: {
      tip: "恢复",
      desc: "恢复已删除的卡",
    },
    disc: {
      tip: "断开连接",
      desc: "断开这张副卡（待实现）",
    },
    generic_refresh: {
      tip: "刷新",
      desc: "刷新",
    },
    hosted: {
      tip: "托管中",
      desc: "数据来自服务器，本机不再采集",
    },
    host_faq: {
      tip: "了解托管",
      desc: "托管的说明",
    },
    host_sw_on: {
      tip: "托管已开启，点击关闭",
      desc: "开启后由服务器代替浏览器采集",
    },
    host_sw_off: {
      tip: "托管已关闭，点击开启",
      desc: "开启后由服务器代替浏览器采集",
    },
    host_sw_need: {
      tip: "先连接后台",
      desc: "插件要先连接后台才能开启托管",
    },
    host_login_ok: {
      tip: "服务器登录正常",
      desc: "服务器上的 Google 登录状态",
    },
    host_login_bad: {
      tip: "登录失效，点击登录",
      desc: "需要在服务器上重新登录 Google",
    },
    host_last: {
      tip: "最近采集 {{n}}",
      desc: "服务器最近一次成功采集的时间",
    },
    host_clients: {
      tip: "已配对插件 {{n}} 个",
      desc: "已和这台服务器配对的插件数量",
    },
    scan_cards: {
      tip: "扫描卡片",
      desc: "扫描账号下的新卡",
    },
    login_done: {
      tip: "登录完成",
      desc: "在远程浏览器里登录后点这里",
    },
    empty_contacts: {
      tip: "还没有联系人",
      desc: "联系人列表是空的",
    },
    alert_off_ro: {
      tip: "告警已关闭",
      desc: "这张卡已关闭告警",
    },
    go_add: {
      tip: "去添加联系人",
      desc: "去联系人页添加",
    },
    copied: {
      tip: "已复制",
      desc: "已复制到剪贴板",
    },
    send_invite: {
      tip: "在 Telegram 里发给对方",
      desc: "打开和对方的聊天并填好邀请链接，由你按发送",
    },
    verify: {
      tip: "保存并验证",
      desc: "保存机器人 token 并验证",
    },
    swap_bot: {
      tip: "更换机器人",
      desc: "换一个 Telegram 机器人",
    },
    no_contact: {
      tip: "提醒发不出去",
      desc: "有卡没指定联系人，提醒发不出去",
    },
    tg_manual: {
      tip: "手动填写，未验证",
      desc: "手动填写的用户名，未经机器人验证",
    },
    tg_name: {
      tip: "来自卡名，未验证",
      desc: "从卡名识别的用户名，未经机器人验证",
    },
    tg_invite: {
      tip: "点击发送邀请",
      desc: "向这位联系人发送 Telegram 邀请",
    },
    tg_reinvite: {
      tip: "点击重新邀请",
      desc: "邀请还没人点开始，重新发一次",
    },
    hd_ext_unpair: {
      tip: "断开连接",
      desc: "断开这个插件，它回到本机模式",
    },
    server_signout: {
      tip: "退出登录",
      desc: "退出这台服务器的管理页",
    },
    hd_change: {
      tip: "更换服务器",
      desc: "连接另一台服务器",
    },
    tg_confirm_me: {
      tip: "去确认本人身份",
      desc: "去基本设置在 Telegram 里确认",
    },
  },
  faq: {
    alert: {
      q: "关闭告警会怎样？",
      a: "这张卡不再发提醒：不发 Telegram，不进顶部提醒条，提醒记录也不记。登录失效、采集失败这类账号级异常不受影响。",
    },
    rec: {
      q: "识别联系人怎么识别？",
      a: "卡名含 tg-用户名 时，自动匹配或添加同名联系人。卡名在 Google Fi 里改，这里不能改。",
    },
    unknown: {
      q: "为什么联系人是「未知」？",
      a: "这张卡还没指定联系人，提醒发不出去。在下拉里选一个，或点识别小人添加。",
    },
    delay: {
      q: "流量为什么有延迟？",
      a: "Google Fi 的数据约延迟一天，最近两天还会变。更勤地更新不会更及时。",
    },
    period: {
      q: "账期是什么？",
      a: "Fi 按账期结算，到期用量归零。周期日期和剩余天数在周期用量进度条的提示里。",
    },
    stats: {
      q: "周期用量进度条是什么意思？",
      a: "本周期该账号已用流量占套餐流量的比例；未设置套餐时按各卡限额之和计算，颜色由绿到黄到红，竖线是提醒阈值。悬停或点按可看已用/限额和周期日期、剩余天数。",
    },
    tgcolor: {
      q: "Telegram 的颜色是什么意思？",
      a: "绿：已连接。黄：等你在 Telegram 确认，或等联系人点开始。灰：未连接。红：连不上。",
    },
    hosting: {
      q: "什么是托管？",
      a: "托管是让你自己部署的服务器定时采集，Chrome 关着也照常更新。在插件里填服务器地址，并在打开的网页上确认。插件只显示服务器数据，本机停止采集；离线时保留缓存，关闭托管可恢复本机采集。服务器会保存你的 Google 登录态，它能访问整个 Google 账号，请保护好这台服务器和它的数据。",
    },
    hostone: {
      q: "为什么同一账号只能一个采集端？",
      a: "两端各自采集会重复通知、数据口径不一致，还可能互相影响登录。插件托管模式尚未上线，目前不要让插件和服务器同时采集同一账号。",
    },
    hostpriv: {
      q: "用别人的服务器要注意什么？",
      a: "用量摘要和联系人昵称会发到该服务器，托管时它还保管 Google 登录态。建议自建，或只连接信任的服务器。",
    },
    lang: {
      q: "Telegram 提醒用什么语言？",
      a: "和界面用同一种语言。选「跟随浏览器」时，浏览器是中文就用中文，其他一律英文。",
    },
    delmain: {
      q: "为什么有的联系人不能删？",
      a: "主卡联系人同时是管理员。先在概览把主卡的联系人换成别人，再删除原来的联系人。",
    },
    tgsrc: {
      q: "手动填写和已验证的用户名有什么区别？",
      a: "已验证：对方点开始时由机器人记录。手动填写：未验证，只作备注，接通后以机器人记录为准。",
    },
    more: "了解更多",
    icons: "图标说明",
    col: {
      icon: "图标",
      name: "名称",
      desc: "说明",
    },
    questions: "常见问题",
  },
  nav: {
    label: "监控设置导航",
    attention: "需要处理",
    overview: "概览",
    contacts: "联系人",
    events: "提醒记录",
    faq: "常见问题",
  },
  toast: {
    collectFailed: "采集失败：{{error}}",
    collected_one: "采集完成，读到 {{count}} 张卡",
    collected_other: "采集完成，读到 {{count}} 张卡",
  },
  page: {
    loadTimeout: "加载超时",
    pending: {
      body: "还没有填写 Telegram bot token，通知会一直保留到填写后再发送。",
      title_one: "有 {{count}} 条通知待发送",
      title_other: "有 {{count}} 条通知待发送",
    },
    unreachable: "无法连接服务",
  },
  common: {
    retry: "重试",
    loading: "正在加载",
    editName: "编辑 {{name}}",
    cancel: "取消",
    save: "保存",
    deleteConfirm: "删除 {{name}}？",
    listSeparator: "；",
  },
  login: {
    tagline: "Google Fi 用量提醒",
    checkFailed: "无法检查登录状态",
    checking: "正在检查登录状态",
    failed: "登录失败",
    limited: "尝试次数过多，请 1 分钟后再试",
    password: "管理员密码",
    wrong: "密码错误",
    submit: "登录",
    hint: "密码在部署时设定，忘记了请到服务器上查看。",
    signOutFailed: "退出失败，请重试",
  },
  account: {
    renameLabel: "重命名 {{name}}",
    planInvalid: "套餐流量需为 1–10000 的整数",
    name: "账号名称",
    plan: "套餐流量",
    loginBad: "登录已失效",
    loginOk: "已登录",
    relogin: "重新登录",
    autoLogin: "失效时自动登录",
    recognized: "已识别，在联系人列表里",
    recognizedNew: "识别到 {{tg}}，不在联系人列表，点击添加",
    restored: "已恢复，下次采集会重新加入",
    removed_one: "已删除 {{count}} 张：",
    removed_other: "已删除 {{count}} 张：",
    restoreLabel: "恢复 {{name}}",
    deleteLabel: "删除账号 {{name}}",
    deleteBody: "它的卡、用量历史和提醒记录会一起删除，不能恢复。联系人保留。",
    delete: "删除账号",
    detectOn: "识别联系人：已开启",
    detectOff: "识别联系人：已关闭",
  },
  pair: {
    approved: "插件已连接",
    denied: "已拒绝这次连接",
    back: "回到概览",
    title: "连接 Chrome 插件？",
    gone: "连接请求已过期，请在插件里重新开启托管",
    codeLabel: "插件上显示的代码",
    codeAria: "代码 {{code}}",
    check: "请核对插件显示的代码，只确认你本人发起的连接。",
    deny: "拒绝",
    approve: "连接",
  },
  api: {
    httpError: "请求失败（HTTP {{status}}）",
  },
  ago: {
    never: "从未",
    now: "刚刚",
    minutes_one: "{{count}} 分钟前",
    minutes_other: "{{count}} 分钟前",
    hours_one: "{{count}} 小时前",
    hours_other: "{{count}} 小时前",
    days_one: "{{count}} 天前",
    days_other: "{{count}} 天前",
  },
  hosted: {
    syncFailed: "同步失败",
    label: "托管状态",
    title: "服务器托管中",
    synced: "本机不再采集。最近同步：{{time}}",
    error: "{{error}}。以下为上次同步缓存。",
    notReady: "服务器尚未就绪：{{missing}}",
    loginExpired: "服务器 Google 登录已失效，请在网页版重新登录。",
    syncing: "同步中…",
    sync: "同步用量",
    openWeb: "打开网页版",
    noCache: "暂无托管缓存，请同步或关闭托管以查看本机数据。",
    noCards: "服务器还没有卡片，请在网页版完成设置。",
    account: "账号 {{n}}",
    collected: "采集：{{ago}}",
    lastFailed: "最近采集失败",
    stale: "数据已过期",
  },
}

type Catalog<T> = { [K in keyof T]: T[K] extends string ? string : Catalog<T[K]> }
export type Messages = Catalog<typeof zh>

export default zh
