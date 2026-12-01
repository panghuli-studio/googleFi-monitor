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
    deleteName: "删除 {{name}}",
    delete: "删除",
    comma: "，",
    copy: "复制",
    enumSeparator: "、",
    close: "关闭",
    saved: "已保存",
    copied: "已复制",
    undo: "撤销",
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
    defaultFirst: "我的 Fi",
    defaultOther: "Fi 账号 {{n}}",
    collapse: "折叠 {{name}}",
    expand: "展开 {{name}}",
    scan_one: "扫描 {{name}} 的 {{count}} 张卡",
    scan_other: "扫描 {{name}} 的 {{count}} 张卡",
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
  disconnect: {
    done: "已断开 {{name}}",
    unknown: "未能确认断开结果",
    label: "断开 {{name}}",
    unavailable: "功能未接入",
    title: "断开 {{name}}？",
    body: "此卡将停止使用 Fi 服务。本平台不提供重新激活；需要恢复时请到 Google Fi 操作。",
    confirm: "确认断开",
    resultUnknown: "结果未知",
    failed: "断开失败",
  },
  card: {
    noContact: "未知",
    saved: "已保存，已用最近一次采样重新判断",
    nameSync: "名称随 Google Fi 自动同步，请在 Fi 中修改。保存其他设置后会用最近一次采样重新判断。",
    limit: "限额（GB）",
    warn: "提醒 %",
    contact: "联系人",
    pickContact: "选择联系人",
    addContactFirst: "先在“联系人”页添加",
    mainContactNote: "主卡的联系人就是管理员，同时接收登录失效、采集失败等管理通知。",
    autoDisconnect: "达到限额后自动断开",
    removeBody: "不再监控这张卡，之后的扫描也不会加回，可以在概览底部恢复。",
    barLabel: "{{name}}（{{percent}}% 时提醒）",
    alerts: "告警",
    removed: "已删除「{{name}}」",
  },
  period: {
    aria_one: "周期用量 {{used}} / {{limit}} GB，{{percent}}%，剩余 {{count}} 天",
    aria_other: "周期用量 {{used}} / {{limit}} GB，{{percent}}%，剩余 {{count}} 天",
    days_one: "{{count}} 天",
    days_other: "{{count}} 天",
  },
  events: {
    today: "今天 {{time}}",
    yesterday: "昨天 {{time}}",
    pending: "待发送 {{n}}",
    failed: "发送失败 {{n}}",
    empty: "没有异常记录",
  },
  contacts: {
    testQueued: "测试消息已提交发送",
    testSent: "测试消息已发送",
    name: "昵称",
    testLabel: "发测试消息给 {{name}}",
    confirmMe: "确认本人身份",
    inviteLabel: "邀请 {{name}}",
    viewCard: "查看 {{name}}",
    deleteMain: "删除 {{name}}（主卡联系人，先给主卡换联系人）",
    add: "添加联系人",
    cards: "负责的卡",
    noDataSims: "没有副卡",
    addSubmit: "添加并生成邀请链接",
    copyFailed: "无法复制，请手动选中链接",
    inviteBody: "把链接发给对方，对方点「开始」后自动接通。24 小时内有效，仅限一次。",
    inviteLink: "邀请链接",
    sendInTelegram: "在 Telegram 里发给 @{{username}}",
    verified: "已由 Telegram 验证",
    tgHint: "5–32 位字母、数字或下划线",
  },
  appearance: {
    label: "外观",
    system: "跟随系统",
    light: "浅色",
    dark: "深色",
  },
  overview: {
    contactFor: "联系人 {{name}}",
    needTelegram: "需先接通 Telegram",
    status: "状态",
    worst: {
      warn: "{{name}} 已用 {{percent}}%，接近限额",
      bad: "{{name}} 已用 {{percent}}%，已达限额",
    },
    allClear: "一切正常",
    noContact_one: "{{count}} 张卡联系人未知",
    noContact_other: "{{count}} 张卡联系人未知",
    goAdd: "去添加",
    empty: "还没有用量数据",
    signIn: "登录 Google Fi",
  },
  refresh: {
    label: "立即更新这个账号",
    tip: "立即更新 · 上次更新 {{ago}}",
    intervalValue: "自动更新间隔 {{value}}",
    interval: "自动更新间隔",
    off: "关闭",
  },
  scan: {
    added_one: "已添加 {{count}} 张卡，限额默认 10 GB、阈值 90% / 100%",
    added_other: "已添加 {{count}} 张卡，限额默认 10 GB、阈值 90% / 100%",
    title: "扫描结果",
    found_one: "发现 {{count}} 张新卡，确认后加入配置。",
    found_other: "发现 {{count}} 张新卡，确认后加入配置。",
    none: "没有新卡。",
    keep: "已有卡的人工设置不会改动，本次没出现的卡也不会删除。扫描不发通知。",
    col: {
      name: "Fi 上的名称",
      type: "类型",
      used: "本账期用量",
      state: "状态",
    },
    main: "主卡",
    dataOnly: "Data-only SIM",
    conflict: "类型与配置冲突",
    configured: "已配置",
    new: "新卡",
    missing: "本次未出现：{{names}}（保留在配置中）。",
    conflictNote: "有卡的类型与配置不一致，请核对后再保存。",
    auto: "自动加入新卡",
    add_one: "添加 {{count}} 张新卡",
    add_other: "添加 {{count}} 张新卡",
  },
  chart: {
    total: "全部卡合计",
    summary_one: "{{account}}，最高 {{day}} {{gb}} GB，共 {{count}} 天",
    summary_other: "{{account}}，最高 {{day}} {{gb}} GB，共 {{count}} 天",
    all: "全部卡",
    title: "用量统计",
    account: "账号",
    card: "卡",
    empty: "还没有本账期的读数",
    aria: "用量统计折线图：{{summary}}。左右键换日期，上下键换折线",
    data: "用量统计数据",
  },
  remoteLogin: {
    done: "登录成功，登录态已保存并校验通过",
    title: "登录 Google",
    starting: "正在启动浏览器",
    lost: "连接已断开",
    reading: "已登录，正在读取卡片…",
    copied: "远程浏览器里复制的文字",
    finish: "登录完成",
  },
  telegram: {
    pasteFailed: "无法读取剪贴板，请手动输入",
    linkCopied: "链接已复制",
    copyFailed: "无法复制",
    paste: "粘贴 token",
    howto: "在 BotFather 创建机器人，复制 token",
    token: "机器人 token",
    tokenBad: "token 不对",
    linkFailed: "无法生成链接",
    preparing: "正在准备链接",
    confirm: "前往 Telegram 确认",
    copyLink: "复制链接",
    tapStart: "点“开始”",
    test: "发送测试消息",
  },
  notify: {
    label: "通知",
    connectBot: "连接机器人",
    title: {
      on: "开启通知",
      off: "关闭通知",
      settings: "通知设置",
    },
    description: "配置 Telegram 通知",
    offBody: "不再发送任何 Telegram 提醒，联系人和设置都保留。",
    turnOff: "关闭通知",
    createInBotFather: "在 BotFather 创建",
    cost: "开启后，用量达到提醒阈值或限额时，通过这个机器人通知联系人。",
    turnOn: "开启",
  },
  toolbar: {
    addAccount: "添加 Fi 账号",
  },
  hosting: {
    label: "托管",
    offTitle: "关闭托管？",
    onTitle: "开启托管",
    webOffBody: "已连接的插件会停在最后一次的数据。",
    webOnBody: "在插件里打开「托管」，填这台服务器的地址，再回到这里确认。",
    unpair: "断开连接 {{name}}",
    address: "服务器地址",
    copyAddress: "复制地址",
    turnOff: "关闭托管",
  },
  meta: {
    title: "Google Fi 流量监控",
  },
}

type Catalog<T> = { [K in keyof T]: T[K] extends string ? string : Catalog<T[K]> }
export type Messages = Catalog<typeof zh>

export default zh
