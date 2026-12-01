import type { Messages } from "./zh"

const en: Messages = {
  language: {
    label: "Language",
    auto: "Match browser",
    zh: "中文",
    en: "English",
  },
  environment: {
    test: "Test",
  },
  tips: {
    notify_on: {
      tip: "Notifications on, click to turn off",
      desc: "Contacts get Telegram messages when usage crosses a level",
    },
    notify_off: {
      tip: "Notifications off, click to turn on",
      desc: "Enter your own bot token to turn on",
    },
    th_smartphone: {
      tip: "SIM",
      desc: "Each row is a Fi SIM; click its name to change the limit and alert",
    },
    th_gauge: {
      tip: "Usage",
      desc: "Data used this cycle; the tick marks the alert level",
    },
    th_user: {
      tip: "Contact",
      desc: "Who gets this SIM's alerts",
    },
    th_wrench: {
      tip: "Actions",
      desc: "Alert switch and connection status",
    },
    th_sim: {
      tip: "SIMs",
      desc: "SIMs this contact is responsible for; click to jump to the overview",
    },
    pend: {
      tip: "Waiting for them to tap Start",
      desc: "Invite sent; waiting for them to tap Start in Telegram",
    },
    main: {
      tip: "Main SIM",
      desc: "The account's main SIM; it can't be disconnected",
    },
    rec_ok: {
      tip: "Matched",
      desc: "The SIM name has tg-username and matches a contact",
    },
    rec_add: {
      tip: "Add contact",
      desc: "The SIM name has tg-username but isn't in your contacts; click to add",
    },
    login_ok: {
      tip: "Sign-in OK",
      desc: "Google sign-in status; open to sign in again",
    },
    login_bad: {
      tip: "Sign-in expired",
      desc: "Sign in to Google Fi again",
    },
    rec_on: {
      tip: "Matching: on",
      desc: "Match contacts from SIM names; click to toggle",
    },
    rec_off: {
      tip: "Matching: off",
      desc: "Match contacts from SIM names; click to toggle",
    },
    update: {
      tip: "Update now",
      desc: "Read the latest usage right away",
    },
    add_acct: {
      tip: "Add account",
      desc: "Add another Fi account (up to 5)",
    },
    theme_system: {
      tip: "Appearance: match system",
      desc: "Light, dark or match system",
    },
    theme_light: {
      tip: "Appearance: light",
      desc: "Light, dark or match system",
    },
    theme_dark: {
      tip: "Appearance: dark",
      desc: "Light, dark or match system",
    },
    lang_auto: {
      tip: "Language: match browser",
      desc: "Match browser, 中文 or English",
    },
    lang_zh: {
      tip: "Language: 中文",
      desc: "Match browser, 中文 or English",
    },
    lang_en: {
      tip: "Language: English",
      desc: "Match browser, 中文 or English",
    },
    alert_on: {
      tip: "Alerts on, click to turn off",
      desc: "This SIM sends alerts; click to turn off",
    },
    alert_off: {
      tip: "Alerts off, click to turn on",
      desc: "This SIM sends no alerts; click to turn on",
    },
    conn_on: {
      tip: "Connected, click to disconnect",
      desc: "Data-only SIM is connected; click to disconnect",
    },
    conn_off: {
      tip: "Disconnected",
      desc: "This SIM is disconnected",
    },
    unavail: {
      tip: "Can't update",
      desc: "No usage could be read for this SIM",
    },
    fold_open: {
      tip: "Collapse",
      desc: "Expand or collapse this account's SIMs",
    },
    fold_shut: {
      tip: "Expand",
      desc: "Expand or collapse this account's SIMs",
    },
    acct: {
      tip: "Account",
      desc: "The account's color",
    },
    rename: {
      tip: "Rename",
      desc: "Change the account name and plan data",
    },
    edit_nick: {
      tip: "Edit name",
      desc: "Only the name can be changed",
    },
    edit_tg: {
      tip: "Edit username",
      desc: "Enter a Telegram username by hand",
    },
    tg_verified: {
      tip: "Verified, can't be changed",
      desc: "Username recorded by the bot when they tapped Start",
    },
    add_contact: {
      tip: "Add contact",
      desc: "Add a contact, then create an invite link",
    },
    period_bar: {
      tip: "Cycle usage",
      desc: "Data used this cycle against plan data (or the sum of SIM limits if no plan is set). Green to amber to red; the tick is the alert level. Hover for numbers and dates",
    },
    regen_link: {
      tip: "New link",
      desc: "Create a new Telegram confirmation link",
    },
    acct_del: {
      tip: "Delete account",
      desc: "Delete the account with its SIMs and history; asks first",
    },
    del_main: {
      tip: "Main SIM's contact. Give the main SIM another contact first",
      desc: "The main SIM's contact can't be deleted directly",
    },
    del: {
      tip: "Delete",
      desc: "Delete; anything permanent asks first",
    },
    tg_none: {
      tip: "Not connected, click to set up",
      desc: "Gray: Telegram isn't connected",
    },
    tg_pending: {
      tip: "Waiting, click to set up",
      desc: "Amber: waiting for you to confirm in Telegram",
    },
    tg_ok: {
      tip: "Connected, click to test",
      desc: "Green: connected; click to send a test message",
    },
    tg_error: {
      tip: "Unreachable, click to set up",
      desc: "Red: can't reach Telegram",
    },
    tg_settings: {
      tip: "Connection settings",
      desc: "Change the bot or reconnect",
    },
    ev_ok: {
      tip: "Resolved",
      desc: "The problem cleared",
    },
    ev_cycle: {
      tip: "New cycle",
      desc: "Billing cycle changed; all SIM usage reset",
    },
    ev_warn: {
      tip: "Alert",
      desc: "Reached the alert level or limit",
    },
    ev_bad: {
      tip: "Problem",
      desc: "Sign-in expired, update failed and the like",
    },
    sev_warn: {
      tip: "Near limit",
      desc: "Usage reached the alert level",
    },
    sev_bad: {
      tip: "Limit reached",
      desc: "Usage reached the limit",
    },
    ico_alert: {
      tip: "Alert",
      desc: "Something needs attention",
    },
    ico_info: {
      tip: "Note",
      desc: "General note",
    },
    open_overview: {
      tip: "Open overview",
      desc: "Open the full settings in a new tab",
    },
    chart_acct: {
      tip: "Account",
      desc: "Switch the chart's account",
    },
    chart_card: {
      tip: "SIM",
      desc: "Show one SIM or all",
    },
    faq: {
      tip: "FAQ",
      desc: "Icons and common questions",
    },
    copy: {
      tip: "Copy",
      desc: "Copy to clipboard",
    },
    close: {
      tip: "Close",
      desc: "Close or cancel",
    },
    save: {
      tip: "Save",
      desc: "Save and apply",
    },
    undo: {
      tip: "Undo",
      desc: "Undo or restore",
    },
    paste: {
      tip: "Paste",
      desc: "Read the clipboard",
    },
    test: {
      tip: "Send test message",
      desc: "Send this contact a test message",
    },
    add: {
      tip: "Add",
      desc: "Add",
    },
    edit: {
      tip: "Edit",
      desc: "Edit",
    },
    confirm_me: {
      tip: "Confirm it's you",
      desc: "Confirm in Telegram from Settings",
    },
    restore: {
      tip: "Restore",
      desc: "Restore a removed SIM",
    },
    disc: {
      tip: "Disconnect",
      desc: "Disconnect this data-only SIM (coming later)",
    },
    generic_refresh: {
      tip: "Refresh",
      desc: "Refresh",
    },
    hosted: {
      tip: "Hosted",
      desc: "Data comes from the server; this browser stops collecting",
    },
    host_faq: {
      tip: "About hosting",
      desc: "What hosting is",
    },
    host_sw_on: {
      tip: "Hosting on, click to turn off",
      desc: "A server collects instead of this browser",
    },
    host_sw_off: {
      tip: "Hosting off, click to turn on",
      desc: "A server collects instead of this browser",
    },
    host_sw_need: {
      tip: "Connect a server first",
      desc: "The extension needs a server before hosting can be turned on",
    },
    host_login_ok: {
      tip: "Server sign-in OK",
      desc: "Google sign-in status on the server",
    },
    host_login_bad: {
      tip: "Sign-in expired, click to sign in",
      desc: "Sign in to Google again on the server",
    },
    host_last: {
      tip: "Last collected {{n}}",
      desc: "When the server last collected successfully",
    },
    host_clients: {
      tip: "{{n}} paired extensions",
      desc: "Extensions paired with this server",
    },
    scan_cards: {
      tip: "Scan SIMs",
      desc: "Scan the account for new SIMs",
    },
    login_done: {
      tip: "Done signing in",
      desc: "Click after signing in in the remote browser",
    },
    empty_contacts: {
      tip: "No contacts yet",
      desc: "The contact list is empty",
    },
    alert_off_ro: {
      tip: "Alerts off",
      desc: "Alerts are off for this SIM",
    },
    go_add: {
      tip: "Add a contact",
      desc: "Go to Contacts to add one",
    },
    copied: {
      tip: "Copied",
      desc: "Copied to clipboard",
    },
    send_invite: {
      tip: "Send in Telegram",
      desc: "Opens a chat with them with the invite link filled in; you press send",
    },
    verify: {
      tip: "Save and verify",
      desc: "Save the bot token and verify it",
    },
    swap_bot: {
      tip: "Change bot",
      desc: "Use a different Telegram bot",
    },
    no_contact: {
      tip: "Alerts can't be delivered",
      desc: "Some SIMs have no contact, so their alerts go nowhere",
    },
    tg_manual: {
      tip: "Entered by hand, not verified",
      desc: "Username typed in by hand, not verified by the bot",
    },
    tg_name: {
      tip: "From the SIM name, not verified",
      desc: "Username taken from the SIM name, not verified by the bot",
    },
    tg_invite: {
      tip: "Click to send an invite",
      desc: "Send this contact a Telegram invite",
    },
    tg_reinvite: {
      tip: "Click to invite again",
      desc: "Nobody tapped Start yet; send the invite again",
    },
    hd_ext_unpair: {
      tip: "Disconnect",
      desc: "Disconnect this extension; it goes back to local mode",
    },
    server_signout: {
      tip: "Sign out",
      desc: "Sign out of this server's admin page",
    },
    hd_change: {
      tip: "Change server",
      desc: "Connect to a different server",
    },
    tg_confirm_me: {
      tip: "Confirm it's you",
      desc: "Confirm in Telegram from Settings",
    },
  },
  faq: {
    alert: {
      q: "What happens when I turn alerts off?",
      a: "This SIM stops sending alerts: no Telegram message, no alert bar, nothing in the alert log. Account-level problems such as an expired sign-in or a failed update still show.",
    },
    rec: {
      q: "How are contacts matched?",
      a: "When a SIM name contains tg-username, it's matched to, or added as, a contact with that name. SIM names are changed in Google Fi, not here.",
    },
    unknown: {
      q: "Why is the contact “Unknown”?",
      a: "The SIM has no contact yet, so its alerts go nowhere. Pick one from the list, or click the match icon to add one.",
    },
    delay: {
      q: "Why is usage delayed?",
      a: "Google Fi data lags about a day, and the last two days may still change. Updating more often won't make it fresher.",
    },
    period: {
      q: "What's a billing cycle?",
      a: "Fi bills by cycle and usage resets when a new one starts. The cycle dates and days left are in the cycle usage bar's tooltip.",
    },
    stats: {
      q: "What does the cycle usage bar show?",
      a: "The share of plan data this account has used this cycle, or of the sum of SIM limits if no plan is set. It goes green to amber to red, and the tick is the alert level. Hover or tap for used/limit, cycle dates and days left.",
    },
    tgcolor: {
      q: "What do the Telegram colors mean?",
      a: "Green: connected. Amber: waiting for you to confirm in Telegram, or for a contact to tap Start. Gray: not connected. Red: unreachable.",
    },
    hosting: {
      q: "What is hosting?",
      a: "Hosting lets a server you run collect usage on a schedule, so it keeps updating with Chrome closed. Enter the server address in the extension and confirm on the page that opens. The extension then only shows the server's data and stops collecting here; offline it keeps the cache, and turning hosting off resumes local collection. The server keeps your Google sign-in, which can access your whole Google account, so protect the server and its data.",
    },
    hostone: {
      q: "Why only one collector per account?",
      a: "Two collectors would send duplicate alerts, disagree on numbers and may disturb each other's sign-in. Until the extension's hosting mode ships, don't let the extension and a server collect the same account.",
    },
    hostpriv: {
      q: "What should I know before using someone else's server?",
      a: "Usage summaries and contact names go to that server, and while hosting it holds your Google sign-in. Run your own, or only connect to servers you trust.",
    },
    lang: {
      q: "Which language do Telegram alerts use?",
      a: "The same language as the interface. With “Match browser”, a Chinese browser gets Chinese and everything else gets English.",
    },
    delmain: {
      q: "Why can't some contacts be deleted?",
      a: "The main SIM's contact is also the admin. Give the main SIM a different contact in the overview, then delete the old one.",
    },
    tgsrc: {
      q: "What's the difference between entered and verified usernames?",
      a: "Verified: recorded by the bot when they tapped Start. Entered: typed by hand, not verified, kept as a note; once connected, the bot's record wins.",
    },
    more: "Learn more",
    icons: "Icons",
    col: {
      icon: "Icon",
      name: "Name",
      desc: "What it means",
    },
    questions: "Questions",
  },
  nav: {
    label: "Monitor sections",
    attention: "Needs attention",
    overview: "Overview",
    contacts: "Contacts",
    events: "Alert log",
    faq: "FAQ",
  },
  toast: {
    collectFailed: "Update failed: {{error}}",
    collected_one: "Updated, read {{count}} SIM",
    collected_other: "Updated, read {{count}} SIMs",
  },
  page: {
    loadTimeout: "Loading timed out",
    pending: {
      body: "No Telegram bot token yet; notifications are kept until you add one.",
      title_one: "{{count}} notification waiting to be sent",
      title_other: "{{count}} notifications waiting to be sent",
    },
    unreachable: "Can't reach the server",
  },
  common: {
    retry: "Retry",
    loading: "Loading",
    editName: "Edit {{name}}",
    cancel: "Cancel",
    save: "Save",
    deleteConfirm: "Delete {{name}}?",
    listSeparator: "; ",
  },
  login: {
    tagline: "Google Fi usage alerts",
    checkFailed: "Couldn't check sign-in",
    checking: "Checking sign-in",
    failed: "Sign-in failed",
    limited: "Too many attempts. Try again in 1 minute",
    password: "Admin password",
    wrong: "Wrong password",
    submit: "Sign in",
    hint: "The password is set at deploy time. If you forgot it, look it up on the server.",
    signOutFailed: "Couldn't sign out. Try again",
  },
  account: {
    renameLabel: "Rename {{name}}",
    planInvalid: "Plan data must be a whole number from 1 to 10000",
    name: "Account name",
    plan: "Plan data",
    loginBad: "Sign-in expired",
    loginOk: "Signed in",
    relogin: "Sign in again",
    autoLogin: "Sign in again automatically when expired",
    recognized: "Matched, in your contacts",
    recognizedNew: "Found {{tg}}, not in your contacts. Click to add",
    restored: "Restored; the next update adds it back",
    removed_one: "{{count}} removed:",
    removed_other: "{{count}} removed:",
    restoreLabel: "Restore {{name}}",
    deleteLabel: "Delete account {{name}}",
    deleteBody: "Its SIMs, usage history and alert log are deleted for good. Contacts are kept.",
    delete: "Delete account",
    detectOn: "Match contacts: on",
    detectOff: "Match contacts: off",
  },
  pair: {
    approved: "Extension connected",
    denied: "Connection declined",
    back: "Back to overview",
    title: "Connect the Chrome extension?",
    gone: "The request expired. Turn hosting on again in the extension",
    codeLabel: "Code shown in the extension",
    codeAria: "Code {{code}}",
    check: "Check the code the extension shows and only confirm a connection you started.",
    deny: "Decline",
    approve: "Connect",
  },
  api: {
    httpError: "Request failed (HTTP {{status}})",
  },
  ago: {
    never: "never",
    now: "just now",
    minutes_one: "{{count}} min ago",
    minutes_other: "{{count}} min ago",
    hours_one: "{{count}} hour ago",
    hours_other: "{{count}} hours ago",
    days_one: "{{count}} day ago",
    days_other: "{{count}} days ago",
  },
  hosted: {
    syncFailed: "Sync failed",
    label: "Hosting status",
    title: "Hosted by your server",
    synced: "This browser no longer collects. Last synced: {{time}}",
    error: "{{error}}. Showing the last synced copy.",
    notReady: "The server isn't ready: {{missing}}",
    loginExpired: "The server's Google sign-in expired. Sign in again on the web app.",
    syncing: "Syncing…",
    sync: "Sync usage",
    openWeb: "Open the web app",
    noCache: "Nothing synced yet. Sync, or turn hosting off to see local data.",
    noCards: "The server has no SIMs yet. Finish setup on the web app.",
    account: "Account {{n}}",
    collected: "Collected {{ago}}",
    lastFailed: "last update failed",
    stale: "data is stale",
  },
}

export default en
