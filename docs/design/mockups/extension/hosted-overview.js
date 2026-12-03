(() => {
  Object.assign(I, {
    "hosted.review.title": "服务器托管中",
    "hosted.review.synced": "本机不再采集。最近同步：12/3 10:50",
    "hosted.review.sync": "同步用量",
    "hosted.review.open": "打开网页版",
    "hosted.review.bot": "服务器机器人",
    "hosted.review.offline": "服务器无法连接，机器人状态暂不可核验",
    "hosted.review.none": "服务器尚未配置机器人",
    "hosted.review.syncedToast": "已同步服务器用量",
    "hosted.review.configure": "请在网页版配置服务器机器人",
    "hosted.review.auto": "自动",
    "hosted.review.autoOn": "开启自动同步",
    "hosted.review.autoOff": "关闭自动同步",
  });
  Object.assign(I_EN, {
    "hosted.review.title": "Server hosting active",
    "hosted.review.synced": "Local collection paused. Last synced: 12/3 10:50",
    "hosted.review.sync": "Sync usage",
    "hosted.review.open": "Open website",
    "hosted.review.bot": "Server bot",
    "hosted.review.offline": "Server unavailable; bot status cannot be verified",
    "hosted.review.none": "No bot configured on the server",
    "hosted.review.syncedToast": "Server usage synced",
    "hosted.review.configure": "Configure the server bot on the website",
    "hosted.review.auto": "Auto",
    "hosted.review.autoOn": "Turn on auto-sync",
    "hosted.review.autoOff": "Turn off auto-sync",
  });
  const botState = new URLSearchParams(location.search).get("bot") || "ok";
  let autoSync = new URLSearchParams(location.search).get("autosync") !== "off";
  const base = render;
  window.render = () => {
    base();
    if (route() !== "usage") return;
    const bar = app.querySelector("#main > .row.between");
    if (!bar) return;
    bar.querySelector(".notifyq")?.remove();
    const offline = botState === "offline";
    const missing = botState === "none";
    const error = botState === "error";
    const label = offline ? t("hosted.review.offline") : missing ? t("hosted.review.none") : `${t("hosted.review.bot")} @${BOT} · ${t(error ? "h.telegram.t" : "set.s3.test")}`;
    (bar.querySelector(".hleft") ?? bar).insertAdjacentHTML("beforeend", `<button class="btn tgstate hosted-bot ${offline ? "" : missing ? "warn" : error ? "bad" : "ok"}" data-hosted-bot ${offline ? "disabled" : ""} aria-label="${esc(label)}" title="${esc(label)}">${ic("send")}<span>${missing ? t("hosted.review.none") : `@${BOT}`}</span></button>`);
    bar.querySelector('[data-act="add-acct"]')?.remove();
    const sync = `<span class="updgroup"><button class="btn icon ghost" data-hosted-sync aria-label="${t("hosted.review.sync")}" title="${t("hosted.review.sync")}">${ic("refresh")}</button><span class="menuwrap"><button class="btn ghost updsel ${autoSync ? "on" : ""}" data-act="menu" aria-haspopup="menu" aria-expanded="false" aria-label="${t(autoSync ? "hosted.review.autoOff" : "hosted.review.autoOn")}">${autoSync ? `<span>${t("hosted.review.auto")}</span>` : ""}${ic("chevron")}</button><div class="menupanel" role="menu" hidden>${[true, false].map((on) => `<button role="menuitemradio" aria-checked="${autoSync === on}" data-hosted-auto="${on}">${autoSync === on ? ic("check") : ""}<span>${t(on ? "hosted.review.autoOn" : "hosted.review.autoOff")}</span></button>`).join("")}</div></span></span>`;
    bar.insertAdjacentHTML("afterend", `<section class="group stack" data-hosted-status><div class="host-status-head"><h2 class="host-status-title">${ic("server")}${t("hosted.review.title")}</h2><div class="host-status-actions">${sync}<a class="btn" href="${siteUrl()}" target="_blank" rel="noopener">${t("hosted.review.open")}</a></div></div><p class="muted sm host-status-note">${t("hosted.review.synced")}</p>${offline ? `<p class="muted sm host-status-note" role="alert">${t("hosted.review.offline")}</p>` : ""}</section>`);
  };
  app.addEventListener("click", (event) => {
    const auto = event.target.closest("[data-hosted-auto]");
    if (auto) {
      autoSync = auto.dataset.hostedAuto === "true";
      const url = new URL(location.href);
      url.searchParams.set("autosync", autoSync ? "on" : "off");
      history.replaceState(null, "", url);
      render();
    }
    if (event.target.closest("[data-hosted-sync]")) toastMsg(t("hosted.review.syncedToast"));
    if (event.target.closest("[data-hosted-bot]")) toastMsg(t(botState === "ok" ? "tg.testSent" : "hosted.review.configure"));
  });
  S.set({ hosting: "on", setup: "done", hb: "ok" });
  document.querySelector("#ctl")?.remove();
  render();
})();
