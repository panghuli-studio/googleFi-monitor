const query = new URLSearchParams(location.search);
const theme = query.get("theme") === "light" ? "light" : "dark";
document.documentElement.dataset.theme = theme;
const states = { compose: "输入内容", preview: "预览", sending: "发送中", sent: "完成", partial: "部分失败", cancelled: "取消", empty: "无人可接收", forbidden: "权限不足", expired: "预览过期", changed: "收件人变化" };
let current = query.get("state") in states ? query.get("state") : "preview";
let text = document.querySelector("#message").value;
let timer;
const conversation = document.querySelector("#conversation");
function bubble(sender, value, me = false) {
  const article = document.createElement("article");
  article.className = `message${me ? " me" : ""}`;
  const name = document.createElement("p"); name.className = "sender"; name.textContent = sender;
  const content = document.createElement("p"); content.textContent = value;
  article.append(name, content); conversation.append(article); return article;
}
function change(state) { clearTimeout(timer); current = state; query.set("state", state); query.set("theme", theme); history.replaceState(null, "", `?${query}`); render(); }
function render() {
  conversation.replaceChildren();
  bubble("你 · 主卡", `/broadcast ${text}`, true);
  const preview = `主卡广播\n我的 Fi、旅行 Fi\n\n${text}\n\n将发送给 3 位联系人（按 Telegram 账号去重）。\n1 张副卡尚未连接联系人，将跳过。`;
  const messages = {
    compose: "发送 /broadcast 公告内容，我会先显示收件人数，确认后发送。",
    preview,
    sending: "正在发送：1 / 3…",
    sent: "广播完成：已发送 3 人，失败 0 人。",
    partial: "广播完成：已发送 2 人，失败 1 人。\n1 位联系人无法接收消息。",
    cancelled: "已取消广播。",
    empty: "没有可接收广播的副卡联系人。请先完成联系人连接。",
    forbidden: "只有主卡联系人可以发送广播。",
    expired: "这次预览已过期。请重新发送 /broadcast 公告内容。",
    changed: "收件人已变化，请重新预览并确认后再发送。",
  };
  const reply = bubble("Fi Monitor bot", messages[current]);
  reply.lastElementChild.setAttribute("role", "status");
  if (current === "preview") {
    const actions = document.createElement("div"); actions.className = "actions";
    const confirm = document.createElement("button"); confirm.type = "button"; confirm.className = "btn primary"; confirm.textContent = "确认发送给 3 人";
    const cancel = document.createElement("button"); cancel.type = "button"; cancel.className = "btn"; cancel.textContent = "取消";
    confirm.addEventListener("click", () => { change("sending"); timer = setTimeout(() => change("sent"), 1200); });
    cancel.addEventListener("click", () => change("cancelled")); actions.append(confirm, cancel); reply.append(actions);
  }
  document.querySelector("#composer").hidden = current === "sending";
  const nav = document.querySelector("#scenarios"); nav.replaceChildren();
  for (const [id, label] of Object.entries(states)) { const link = document.createElement("a"); link.href = `?state=${id}&theme=${theme}`; link.textContent = label; if (current === id) link.setAttribute("aria-current", "page"); nav.append(link); }
}
document.querySelector("#composer").addEventListener("submit", (event) => { event.preventDefault(); const input = document.querySelector("#message"); text = input.value.trim(); if (!text) { input.setCustomValidity("请填写公告内容"); input.reportValidity(); return; } input.setCustomValidity(""); change("preview"); });
document.querySelector("#message").addEventListener("input", (event) => event.target.setCustomValidity(""));
render();
