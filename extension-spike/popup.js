const $ = (id) => document.getElementById(id);
const fmt = (t) => new Date(t).toLocaleString("zh-CN", { hour12: false });

async function render() {
  const { runs = [], periodMinutes = 1, authuser = 0 } = await chrome.storage.local.get(["runs", "periodMinutes", "authuser"]);
  $("authuser").value = authuser;
  $("period").value = periodMinutes;
  const alarmRuns = runs.filter((r) => r.trigger === "alarm");
  const gaps = alarmRuns.slice(1).map((r, i) => Math.round((r.startedAt - alarmRuns[i].startedAt) / 1000));
  $("summary").textContent =
    `${runs.length} runs, ${runs.filter((r) => r.ok).length} ok; alarm intervals (s): ${gaps.slice(-10).join(", ") || "—"}`;
  $("t").innerHTML =
    "<tr><th>Time</th><th>Trigger</th><th>Result</th></tr>" +
    runs.slice(-15).reverse().map((r) => {
      const detail = r.ok
        ? `${r.cards.length} cards: ` + r.cards.map((c) => `${c.role === "main" ? "main" : "data"}…${c.id} ${c.displayText ?? c.usageBytes}`).join("; ")
        : `<span class="bad">${r.error ?? ""} (HTTP ${r.status ?? "-"})</span>`;
      return `<tr><td>${fmt(r.startedAt)}</td><td>${r.trigger} u${r.authuser ?? "?"}</td><td>${detail}</td></tr>`;
    }).join("");
}

$("run").onclick = async () => { $("run").disabled = true; await chrome.runtime.sendMessage("collect"); $("run").disabled = false; render(); };
$("clear").onclick = async () => { await chrome.storage.local.set({ runs: [] }); render(); };
$("dl").onclick = async () => {
  const { lastHtml } = await chrome.storage.local.get("lastHtml");
  if (!lastHtml) return alert("No page captured yet; click Collect now first");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([lastHtml], { type: "text/html" }));
  a.download = "fi-account-raw.html";
  a.click();
};
$("setAu").onclick = async () => { await chrome.runtime.sendMessage({ setAuthuser: Number($("authuser").value) }); render(); };
$("dlNetwork").onclick = async () => {
  const stored = await chrome.storage.local.get(null);
  const responses = Object.entries(stored).filter(([key]) => key.startsWith("fiResponse:")).map(([, value]) => value);
  if (!responses.length) return alert("Open DevTools on the Fi page, reload it, then download the responses");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([JSON.stringify(responses)], { type: "application/json" }));
  a.download = "fi-network-raw.json";
  a.click();
};
$("set").onclick = async () => { await chrome.runtime.sendMessage({ setPeriod: Number($("period").value) }); render(); };
render();
