(() => {
  Object.assign(I, {
    "hosted.data.source": "服务器数据：{host}；上次同步：{when}",
    "hosted.data.refresh": "同步服务器数据",
    "hosted.data.offline": "无法连接服务器，显示上次结果；暂不能修改。",
    "hosted.data.gone": "服务器已解除连接，暂不能修改。请在概览重新连接。",
    "hosted.data.error": "读取失败，请重试。",
    "hosted.data.loading": "正在读取服务器数据",
    "hosted.data.deleteTitle": "删除 {name}？",
    "hosted.data.deleteBody": "将从服务器删除此联系人，关联卡片不再向其发送提醒。网页版和插件都会更新。",
    "hosted.data.conflict": "联系人已在另一端修改。请保留当前内容，刷新后重新编辑。",
    "hosted.data.savefail": "未能保存到服务器，当前填写内容已保留。请重试。",
    "hosted.data.emptyContacts": "暂无联系人",
    "hosted.data.recover": "重新读取服务器数据",
  });
  Object.assign(I_EN, {
    "hosted.data.source": "Server data: {host}; last synced {when}",
    "hosted.data.refresh": "Sync server data",
    "hosted.data.offline": "Server unavailable. Showing the last results; editing is paused.",
    "hosted.data.gone": "This connection was removed. Reconnect from Overview to edit.",
    "hosted.data.error": "Could not load data. Please try again.",
    "hosted.data.loading": "Loading server data",
    "hosted.data.deleteTitle": "Delete {name}?",
    "hosted.data.deleteBody": "Remove this contact from the server and stop reminders for their linked SIMs. Both the website and extension will update.",
    "hosted.data.conflict": "This contact changed in another browser. Keep your draft, refresh, then edit again.",
    "hosted.data.savefail": "Could not save to the server. Your draft is kept. Please retry.",
    "hosted.data.emptyContacts": "No contacts yet",
    "hosted.data.recover": "Reload server data",
  });
  Object.assign(TIPS.items, {
    hosted_data_source: { icon: "server", tip: "服务器数据：{n}", desc: "联系人和提醒记录来自此服务器，与网页版共用数据。" },
    hosted_data_refresh: { icon: "refresh", tip: "同步服务器数据", desc: "重新读取服务器的联系人、接通状态和提醒记录。" },
  });
  Object.assign(TIPS_EN, {
    hosted_data_source: ["Server data: {n}", "Contacts and alert history share the website's server records."],
    hosted_data_refresh: ["Sync server data", "Read the server's contacts, connections and alert history again."],
  });
  let state = new URLSearchParams(location.search).get("state") || "ok";
  const originals = { contacts, events };
  const setState = (value) => {
    state = value;
    const u = new URL(location.href); u.searchParams.set("state", value); history.replaceState(null, "", u);
    S.set({ hb: value === "offline" ? "offline" : value === "gone" ? "gone" : "ok" });
    render();
  };
  const when = () => ["offline", "gone"].includes(state) ? t("ago.min", { n: 47 }) : t("ago.now");
  const bar = () => `<div class="hosted-data-toolbar"><span class="hosted-data-source" role="img" tabindex="0" data-tip-id="hosted_data_source" data-tip-v="fi.example.net · ${when()}" aria-label="${t("hosted.data.source", { host: "fi.example.net", when: when() })}" title="${t("hosted.data.source", { host: "fi.example.net", when: when() })}">${ic("server")}<span>fi.example.net</span></span><button class="btn icon ghost" ${state === "gone" ? "disabled" : ""} data-hosted-refresh data-tip-id="hosted_data_refresh" aria-label="${t("hosted.data.refresh")}" title="${t("hosted.data.refresh")}">${ic("refresh")}</button></div>`;
  const body = (tab) => {
    const heading = `<h1 class="vh">${t(tab === "contacts" ? "contacts.title" : "events.title")}</h1>`;
    if (state === "loading") return `${heading}<section class="group" aria-busy="true"><div role="progressbar" aria-label="${t("hosted.data.loading")}"><div class="skeleton hosted-data-skeleton"></div><div class="skeleton hosted-data-skeleton"></div><div class="skeleton hosted-data-skeleton"></div></div></section>`;
    if (state === "error") return `${heading}<div class="hosted-data-message" role="alert"><p class="grow">${t("hosted.data.error")}</p></div>`;
    if (state === "empty") return tab === "contacts" ? `${heading}<section class="group stack"><p class="empty muted">${t("hosted.data.emptyContacts")}</p><div class="addrow"><button class="btn icon" data-act="add" aria-label="${t("contacts.add")}" title="${t("contacts.add")}">${ic("plus")}</button></div></section>` : `${heading}<section class="group"><p class="empty muted">${t("events.empty")}</p></section>`;
    return originals[tab]();
  };
  window.contacts = () => `<div class="hosted-data">${bar()}${body("contacts")}</div>`;
  window.events = () => `<div class="hosted-data">${bar()}${body("events")}</div>`;
  const base = render;
  window.render = () => {
    base();
    if (!["contacts", "events"].includes(route())) return;
    if (state === "gone") { const strip = app.querySelector('.strip[role="alert"]'); if (strip) strip.textContent = t("hosted.data.gone"); }
    if (state === "offline") { const strip = app.querySelector('.strip[role="alert"]'); if (strip) strip.textContent = t("hosted.data.offline"); }
  };
  const deleteDialog = (contact) => {
    const d = openDialog(`<form method="dialog" class="stack"><h2>${t("hosted.data.deleteTitle", { name: esc(contact.name) })}</h2><p class="muted">${t("hosted.data.deleteBody")}</p><div class="row dfoot"><button class="btn" value="cancel" autofocus>${t("cancel")}</button><button class="btn danger" value="ok">${t("contacts.delete")}</button></div></form>`);
    d.setAttribute("aria-label", t("hosted.data.deleteTitle", { name: contact.name }));
    d.querySelector("form").addEventListener("submit", (event) => {
      if (event.submitter?.value !== "ok") return;
      D.cards.forEach((card) => { if (card.contact === contact.key) card.contact = null; });
      D.contacts.splice(D.contacts.indexOf(contact), 1);
      setTimeout(render, 0);
    });
  };
  document.addEventListener("click", (event) => {
    const button = event.target.closest("[data-act],[data-hosted-refresh]"); if (!button) return;
    if (button.hasAttribute("data-hosted-refresh")) { setState("ok"); return; }
    if (!["contacts", "events"].includes(route())) return;
    if (["offline", "gone"].includes(state) && button.matches('[aria-disabled="true"]') && button.closest("#main")) { event.preventDefault(); event.stopImmediatePropagation(); return; }
    if (button.dataset.act === "del") {
      event.preventDefault(); event.stopImmediatePropagation();
      deleteDialog(D.contacts.find((contact) => contact.key === button.dataset.k));
    }
  }, true);
  document.addEventListener("submit", (event) => {
    if (route() !== "contacts" || !["conflict", "savefail"].includes(state) || event.submitter?.value !== "ok") return;
    event.preventDefault(); event.stopImmediatePropagation();
    const form = event.target;
    form.querySelector('[data-save-error]')?.remove();
    const p = document.createElement("p"); p.dataset.saveError = ""; p.className = "hosted-data-dialog-error"; p.setAttribute("role", "alert"); p.textContent = t(`hosted.data.${state}`);
    form.querySelector(".dfoot").before(p);
  }, true);
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") return;
    if (["offline", "gone"].includes(state) && ["Enter", " "].includes(event.key) && event.target.closest('#main [aria-disabled="true"]')) { event.preventDefault(); event.stopImmediatePropagation(); }
  }, true);
  const controls = document.createElement("details"); controls.className = "hosted-data-review";
  controls.innerHTML = `<summary>设计状态</summary><div class="group"><label for="hosted-review-state">数据状态</label><select id="hosted-review-state">${[["ok","正常"],["loading","首次加载"],["empty","没有数据"],["offline","离线缓存"],["gone","连接已解除"],["error","首次读取失败"],["conflict","保存时另一端已修改"],["savefail","保存失败"]].map(([value,label])=>`<option value="${value}">${label}</option>`).join("")}</select></div>`;
  document.body.append(controls); controls.querySelector("select").value = state;
  controls.querySelector("select").addEventListener("change", (event) => setState(event.target.value));
  document.querySelector("#ctl")?.remove();
  S.set({ hosting: "on", hb: state === "offline" ? "offline" : state === "gone" ? "gone" : "ok" });
  if (!location.hash || location.hash === "#/usage") location.hash = "#/contacts";
  render();
})();
