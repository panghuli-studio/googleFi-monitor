const query = new URLSearchParams(location.search);
const language = query.get("lang") === "en" ? "en" : "zh";
const words = {
  zh: { title: "连接 Chrome 插件", device: "这台 Mac 的 Chrome", details: "macOS 15 · Chrome 144 · 编号 7C2A", input: "配对码", hint: "在发起连接的插件中查看 4 位配对码。", connect: "连接", connecting: "连接中…", deny: "拒绝", wrong: "配对码不正确，请重新输入。", expired: "连接请求已过期，请从插件重新发起。", retry: "重试", failed: "连接失败，请检查网络后重试。", alias: "设备备注（可选）", aliasHint: "用来区分你的设备和不同的 Chrome。", open: "前往网站", copy: "复制配对码", copied: "已复制", copyFailed: "复制失败，请手动选中配对码复制。", code: "配对码", wait: "等待在网站输入配对码", nav: ["概览", "联系人", "提醒记录", "常见问题"], states: ["网站输入", "插件端", "错误码", "已过期", "网络失败", "连接中"] },
  en: { title: "Connect Chrome extension", device: "Chrome on this Mac", details: "macOS 15 · Chrome 144 · ID 7C2A", input: "Pairing code", hint: "Find the 4-digit code in the extension that started this connection.", connect: "Connect", connecting: "Connecting…", deny: "Reject", wrong: "Incorrect pairing code. Try again.", expired: "This request has expired. Start a new connection from the extension.", retry: "Retry", failed: "Connection failed. Check your network and try again.", alias: "Device note (optional)", aliasHint: "Identify this device and Chrome profile.", open: "Open website", copy: "Copy pairing code", copied: "Copied", copyFailed: "Copy failed. Select and copy the code manually.", code: "Pairing code", wait: "Waiting for the code to be entered on the website", nav: ["Overview", "Contacts", "Event log", "FAQ"], states: ["Website", "Extension", "Wrong code", "Expired", "Network error", "Connecting"] },
};
const w = words[language];
document.documentElement.lang = language === "en" ? "en" : "zh-CN";
document.documentElement.dataset.theme = query.get("theme") === "light" ? "light" : "dark";
const keys = ["website", "extension", "wrong", "expired", "error", "loading"];
const state = keys.find(key => key === query.get("state")) ?? "website";
let busy = state === "loading";
const main = document.getElementById("main");
const overview = `../extension/options.html?set=host:web,setup:done,theme:${document.documentElement.dataset.theme},lang:${language}#/usage`;
document.getElementById("sidebar").innerHTML = w.nav.map(text => `<a href="${overview}">${text}</a>`).join("");
document.getElementById("states").innerHTML = keys.map((key, i) => `<a href="?state=${key}&lang=${language}&theme=${document.documentElement.dataset.theme}" ${key === state ? 'aria-current="page"' : ""}>${w.states[i]}</a>`).join("") + `<a href="?state=${state}&lang=${language === "zh" ? "en" : "zh"}&theme=${document.documentElement.dataset.theme}">${language === "zh" ? "English" : "中文"}</a>`;
function render() {
  if (state === "extension") {
    main.innerHTML = `<section class="group pair-panel stack" aria-label="${w.code}"><label>${w.code}</label><div class="pair-line"><div class="code-box"><output class="code-display num">3574</output><button type="button" class="copy-button" id="copy" aria-label="${w.copy}" title="${w.copy}">${P.ic("copy")}</button></div><button type="button" class="btn primary" id="open">${w.open}</button></div><span class="sr-only" id="copy-status" role="status"></span></section>`;
    document.getElementById("copy").addEventListener("click", async () => {
      const button = document.getElementById("copy");
      try { await navigator.clipboard.writeText("3574"); button.innerHTML = P.ic("check"); button.setAttribute("aria-label", w.copied); button.title = w.copied; button.classList.add("copied"); document.getElementById("copy-status").textContent = w.copied; }
      catch { document.getElementById("copy-status").classList.remove("sr-only"); document.getElementById("copy-status").textContent = w.copyFailed; }
    });
    document.getElementById("open").addEventListener("click", () => { const next = new URL(location.href); next.searchParams.set("state", "website"); location.assign(next); });
    return;
  }
  main.innerHTML = `<section class="group pair-panel stack">${state === "expired" ? `<p role="status">${w.expired}</p>` : `<form class="stack" id="pair-form" aria-label="${w.code}" novalidate><div class="pair-heading"><label for="code">${w.input}</label><button type="button" class="dismiss-button" id="deny" aria-label="${w.deny}" title="${w.deny}" ${busy ? "disabled" : ""}>${P.ic("x")}</button></div><div class="code-entry"><input class="code" id="code" name="code" type="text" inputmode="numeric" enterkeyhint="done" autocomplete="one-time-code" autocapitalize="none" spellcheck="false" required maxlength="4" pattern="[0-9]{4}" aria-describedby="error" ${busy ? "disabled" : ""} value="${state === "wrong" ? "1234" : state === "loading" ? "3574" : ""}"><button type="submit" class="btn primary" ${busy ? 'disabled aria-busy="true"' : ""}>${busy ? w.connecting : state === "error" ? w.retry : w.connect}</button></div><p id="error" class="error" role="alert" ${["wrong", "error"].includes(state) ? "" : "hidden"}>${state === "error" ? w.failed : w.wrong}</p></form>`}</section>`;
  const input = document.getElementById("code");
  if (state === "wrong") input.setAttribute("aria-invalid", "true");
  document.getElementById("pair-form")?.addEventListener("submit", e => {
    e.preventDefault();
    if (busy) return;
    if (input.value !== "3574") { const error = document.getElementById("error"); error.textContent = w.wrong; error.hidden = false; input.setAttribute("aria-invalid", "true"); input.focus(); return; }
    busy = true;
    const submit = e.target.querySelector('[type="submit"]'); submit.textContent = w.connecting; submit.disabled = true;
    location.assign(overview);
  });
  input?.addEventListener("input", () => { input.removeAttribute("aria-invalid"); document.getElementById("error").hidden = true; });
  document.getElementById("deny")?.addEventListener("click", () => { main.innerHTML = `<section class="group pair-panel"><p role="status">${language === "zh" ? "已拒绝此连接请求" : "Connection request rejected"}</p></section>`; });
}
render();
