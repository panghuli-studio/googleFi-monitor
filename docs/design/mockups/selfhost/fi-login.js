// Only three additions on top of the overview prototype: open the sign-in dialog on first use,
// put a sign-in button on the expired notice, and finish by itself once signed in.
const FI_STATES = { first: "首次打开", closed: "关掉弹窗后", expired: "打开时已失效", relogin: "重新登录", detected: "检测到已登录", done: "自动完成", failed: "画面断开" };
const fiQuery = new URLSearchParams(location.search);
const fi = fiQuery.get("fi") in FI_STATES ? fiQuery.get("fi") : "first";
const fiSet = ["theme", "lang"].map((k) => (fiQuery.get("set") ?? "").match(new RegExp(`${k}:\\w+`))?.[0]).filter(Boolean).join(",");
const empty = ["first", "closed"].includes(fi);
S.set({ host: "web", setup: empty ? "fresh" : "done", health: ["expired", "relogin"].includes(fi) ? "login" : "ok" });

const baseRender = render;
window.render = function () {
  baseRender();
  const strip = S.get("health") === "login" && app.querySelector("#main .strip.bad");
  if (strip) strip.insertAdjacentHTML("beforeend", `<button type="button" class="btn primary fi-relogin" data-fi="open">${t("fi.relogin")}</button>`);
  if (!S.running()) app.querySelector("#main .group.empty")?.insertAdjacentHTML("beforeend", `<button type="button" class="btn primary" style="width:fit-content;margin:var(--s4) auto 0" data-fi="open">${t("pop.fresh.cta")}</button>`);
};

function fiDialog(phase = "waiting") {
  const screen = phase === "failed" ? `<div class="remote" role="alert">${t("fi.lost")}</div>` : `<div class="remote" role="img" aria-label="${t("login.dlg.screen")}">${t("login.dlg.screen")}</div>`;
  const status = phase === "detected" ? `<span class="spin"></span>${t("fi.reading")}` : phase === "failed" ? "" : `${t("fi.auto")} <button type="button" class="link sm" data-fi="success">${t("fi.demo")}</button>`;
  const busy = phase === "detected" ? "disabled" : "";
  const d = openDialog(`<form method="dialog" class="stack"><div class="fi-header"><h2>${t("login.dlg.t")}</h2><div class="row fi-actions"><button class="btn icon" value="cancel" aria-label="${t("cancel")}" title="${t("cancel")}" autofocus ${busy}>${ic("x")}</button><button type="button" class="btn icon primary" data-fi="success" aria-label="${t("login.dlg.done")}" title="${t("login.dlg.done")}" ${busy || (phase === "failed" ? "disabled" : "")}>${phase === "detected" ? '<span class="spin"></span>' : ic("check")}</button></div></div>${screen}<p class="fi-status" role="status">${status}</p></form>`, null, { cls: "w896 fi-login" });
  d.setAttribute("aria-label", t("login.dlg.t"));
  d.addEventListener("click", (e) => { if (e.target.closest('[data-fi="success"]')) { d.close(); fiDetected(); } });
}
function fiDetected() {
  fiDialog("detected");
  setTimeout(() => { document.querySelector("dialog")?.close(); S.set({ setup: "done", health: "ok" }); window.render(); toastMsg(t("login.dlg.ok")); }, 1600);
}

document.addEventListener("click", (e) => {
  if (e.target.closest('[data-fi="open"]')) fiDialog();
  // The existing shield button on the account header opens the same dialog.
  else if (e.target.closest('[data-act="relogin"]')) { e.stopImmediatePropagation(); fiDialog(); }
}, true);
document.addEventListener("proto:state", () => window.render());
window.addEventListener("hashchange", () => window.render());

document.getElementById("states").innerHTML = Object.entries(FI_STATES)
  .map(([id, name]) => `<a href="?fi=${id}${fiSet ? `&set=${fiSet}` : ""}#/usage" ${id === fi ? 'aria-current="page"' : ""}>${name}</a>`).join("");
location.hash ||= "#/usage";
window.render();
if (["first", "relogin"].includes(fi)) fiDialog();
if (fi === "failed") fiDialog("failed");
if (fi === "detected") fiDialog("detected");
if (fi === "done") toastMsg(t("login.dlg.ok"));
