const $ = (id) => document.getElementById(id);
const fmt = (t) => new Date(t).toLocaleString("zh-CN", { hour12: false });

async function render() {
  const { runs = [], periodMinutes = 1, authuser = 0 } = await chrome.storage.local.get(["runs", "periodMinutes", "authuser"]);
  $("authuser").value = authuser;
  $("period").value = periodMinutes;
  const alarmRuns = runs.filter((r) => r.trigger === "alarm");
  const gaps = alarmRuns.slice(1).map((r, i) => Math.round((r.startedAt - alarmRuns[i].startedAt) / 1000));
  $("summary").textContent =
    `共 ${runs.length} 次，成功 ${runs.filter((r) => r.ok).length}；定时触发间隔(秒)：${gaps.slice(-10).join(", ") || "—"}`;
  $("t").innerHTML =
    "<tr><th>时间</th><th>触发</th><th>结果</th></tr>" +
    runs.slice(-15).reverse().map((r) => {
      const detail = r.ok
        ? `${r.cards.length} 张卡：` + r.cards.map((c) => `${c.role === "main" ? "主" : "副"}…${c.id} ${c.displayText ?? c.usageBytes}`).join("；")
        : `<span class="bad">${r.error ?? ""} (HTTP ${r.status ?? "-"})</span>`;
      return `<tr><td>${fmt(r.startedAt)}</td><td>${r.trigger} u${r.authuser ?? "?"}</td><td>${detail}</td></tr>`;
    }).join("");
}

$("run").onclick = async () => { $("run").disabled = true; await chrome.runtime.sendMessage("collect"); $("run").disabled = false; render(); };
$("clear").onclick = async () => { await chrome.storage.local.set({ runs: [] }); render(); };
$("dl").onclick = async () => {
  const { lastHtml } = await chrome.storage.local.get("lastHtml");
  if (!lastHtml) return alert("还没有抓到页面，先点「立即采集」");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([lastHtml], { type: "text/html" }));
  a.download = "fi-account-raw.html";
  a.click();
};
$("setAu").onclick = async () => { await chrome.runtime.sendMessage({ setAuthuser: Number($("authuser").value) }); render(); };
$("dlNetwork").onclick = async () => {
  const stored = await chrome.storage.local.get(null);
  const responses = Object.entries(stored).filter(([key]) => key.startsWith("fiResponse:")).map(([, value]) => value);
  if (!responses.length) return alert("请在 Fi 页面打开开发者工具后重新加载页面，再下载响应");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([JSON.stringify(responses)], { type: "application/json" }));
  a.download = "fi-network-raw.json";
  a.click();
};
$("set").onclick = async () => { await chrome.runtime.sendMessage({ setPeriod: Number($("period").value) }); render(); };
render();
