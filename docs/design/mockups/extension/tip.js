// Shared icon tooltips: all text comes from TIPS in i18n.js (via tipOf), never the native title.
// Shown after ~300ms hover or on keyboard focus, closed with Esc, flips at viewport edges; touch has no hover and relies on the FAQ icon table.
(() => {
  const T = window.TIPS, ic = window.P.ic;
  const CAND = "button.btn.icon, a.btn.icon, a.link, .thi, .meta, .rec, .warnic, .alertoff, .pend, .connoff, .keyicon, .badge.evb, .selic, .ghead .acct-dot, .selwrap .acct-dot, .strip .ico, .sevic, .footicon, [data-tip-id]";
  const ACT = {
    "rename-start": "rename", "rename-cancel": "close", "update": "update", "add-acct": "add_acct", "add-tg": "rec_add", "dc": "conn_on",
    "restore": "restore", "add": "add", "edit-contact": "edit_nick", "edit-tg": "edit_tg", "edit-contact-full": "edit", "confirm-me": "confirm_me", "test": "test", "del": "del",
    "tg-settings": "tg_settings", "del-card": "del", "paste-token": "paste"
  };
  const ICON = { copy: "copy", x: "close", check: "save", undo: "undo", clipboard: "paste", send: "test", plus: "add", pencil: "edit", trash: "del", refresh: "generic_refresh", link: "confirm_me", userplus: "rec_add", usercheck: "rec_ok", settings: "open_overview", alert: "ico_alert", shieldcheck: "login_ok", shieldalert: "login_bad", unplug: "conn_off", plug: "conn_on", user: "th_user", sim: "th_sim", smartphone: "th_smartphone", gauge: "th_gauge", key: "main", keyround: "main", wrench: "th_wrench", swap: "tg_settings", circlehelp: "faq", bell: "alert_on", belloff: "alert_off", scanface: "rec_on", calendar: "period", hourglass: "left", server: "hosted", chevron: "fold_open" };
  const fill = (s, v) => s.replace("{n}", v ?? "");
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  function resolve(el) {
    if (el.dataset.tipId) return el.dataset.tipId;
    const act = el.dataset.act;
    if (act === "fold") return el.getAttribute("aria-expanded") === "true" ? "fold_open" : "fold_shut";
    if (act && ACT[act]) return ACT[act];
    if (el.dataset.tg === "copy") return "copy";
    if (el.dataset.tg === "regen" || el.dataset.tg === "retry") return "regen_link";
    if (el.dataset.tg === "close") return "close";
    if (el.hasAttribute("data-copy")) return "copy";
    if (el.hasAttribute("data-close")) return "close";
    const name = el.querySelector("svg[class^='i-']")?.getAttribute("class").slice(2);
    return name ? ICON[name] ?? null : null;
  }
  function annotate(root = document.body) {
    for (const el of root.querySelectorAll(CAND)) {
      const id = resolve(el), item = id && tipOf(id);
      if (!item) { el.dataset.tipMiss = "1"; continue; }
      delete el.dataset.tipMiss;
      const text = fill(item.tip, el.dataset.tipV);
      el.dataset.tip = text;
      if (item.faq) el.dataset.tipFaq = item.faq; else delete el.dataset.tipFaq;
      el.removeAttribute("title");
      if (!el.getAttribute("aria-label") && !el.textContent.trim()) { el.setAttribute("aria-label", text); if (!/^(BUTTON|A)$/.test(el.tagName)) el.setAttribute("role", "img"); }
    }
  }
  window.annotateTips = annotate;

  const box = document.createElement("div");
  box.className = "tipbox"; box.setAttribute("role", "tooltip"); box.hidden = true;
  document.body.append(box);
  let timer, hideTimer, cur = null, shownAt = 0;
  const hide = () => { clearTimeout(timer); clearTimeout(hideTimer); box.hidden = true; cur = null; };
  const scheduleHide = () => { clearTimeout(timer); clearTimeout(hideTimer); hideTimer = setTimeout(hide, 150); };
  function show(el) {
    clearTimeout(hideTimer);
    cur = el; shownAt = Date.now();
    const faq = el.dataset.tipFaq;
    const href = /popup\.html$/.test(location.pathname) ? `options.html${location.search}#/faq` : "#/faq";
    box.classList.toggle("rich", !!el.dataset.tipHtml);
    box.innerHTML = `${el.dataset.tipHtml ? el.dataset.tipHtml : `<span>${esc(el.dataset.tip)}</span>`}${faq ? `<a class="tiplink" href="${href}" data-faq="${faq}" aria-label="${t("faq.more")}">${ic("info")}</a>` : ""}`;
    box.hidden = false; box.style.left = "0px"; box.style.top = "0px";
    const r = el.getBoundingClientRect(), bw = box.offsetWidth, bh = box.offsetHeight;
    // The account period bar opens upwards so it does not cover the first card's usage.
    const above = el.dataset.tipId === "period_bar" && r.top - 8 - bh >= 8;
    let top = above ? r.top - 8 - bh : r.bottom + 8;
    if (!above && top + bh > innerHeight - 8) top = Math.max(8, r.top - 8 - bh);
    const left = Math.min(Math.max(8, r.left + r.width / 2 - bw / 2), innerWidth - 8 - bw);
    box.style.top = `${top}px`; box.style.left = `${left}px`;
  }
  const hostOf = (n) => (n instanceof Element ? n.closest("[data-tip]") : null);
  document.addEventListener("pointerover", (e) => {
    if (e.pointerType === "touch") return;
    const el = hostOf(e.target);
    if (el) {
      clearTimeout(hideTimer); clearTimeout(timer);
      if (cur === el && !box.hidden) return;
      timer = setTimeout(() => show(el), 300);
    } else if (e.target.closest?.(".tipbox")) clearTimeout(hideTimer);
    else if (!box.hidden || timer) scheduleHide();
  });
  document.addEventListener("focusin", (e) => { const el = hostOf(e.target); if (el && el.matches(":focus-visible")) show(el); });
  document.addEventListener("pointerdown", (e) => { if (!e.target.closest?.(".tipbox")) hide(); }, true);
  document.addEventListener("focusout", (e) => { if (hostOf(e.target)) hide(); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") hide(); });
  document.addEventListener("scroll", hide, true);
  document.addEventListener("click", (e) => {
    const h = e.target.closest?.("[data-tip-click]");
    if (h) { if (cur === h && !box.hidden) { if (Date.now() - shownAt > 150) hide(); } else show(h); return; }
    if (!e.target.closest?.(".tiplink")) hide();
  });
  box.addEventListener("click", (e) => {
    const a = e.target.closest(".tiplink"); if (!a) return;
    window.FAQ_OPEN = a.dataset.faq; hide();
    if (location.hash === "#/faq") document.dispatchEvent(new Event("proto:state"));
  });
  let queued = false;
  const run = () => { queued = false; annotate(); };
  new MutationObserver(() => { if (!queued) { queued = true; requestAnimationFrame(run); } }).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["title", "aria-expanded", "data-tip-id", "data-tip-v"] });
  annotate();
})();
