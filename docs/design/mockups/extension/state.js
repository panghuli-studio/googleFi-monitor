// Prototype state: ?set=setup:tg,health:login opens a state directly; in-page actions update it too.
(() => {
  const DEFAULTS = { setup: "done", health: "ok", fi: "in", checked: "0", theme: "system", busy: "0", clip: "on", accts: "1", host: "ext", hosting: "off", edit: "col", tglink: "ok", lang: "auto" };
  const state = { ...DEFAULTS };
  const q = new URLSearchParams(location.search).get("set");
  if (q) q.split(",").forEach((kv) => { const [k, v] = kv.split(":"); if (k in DEFAULTS) state[k] = v; });
  const apply = () => {
    document.documentElement.dataset.theme = state.theme === "system" ? "" : state.theme;
    if (state.theme === "system") delete document.documentElement.dataset.theme;
    document.documentElement.lang = window.LANG?.() === "en" ? "en" : "zh-CN";
    window.localizeData?.();
  };
  window.S = {
    get: (k) => state[k],
    all: () => ({ ...state }),
    running: () => ["token", "tg", "done"].includes(state.setup),
    set(patch) {
      if ("health" in patch || "fi" in patch) state.checked = "0";
      Object.assign(state, patch);
      apply();
      const u = new URL(location.href);
      u.searchParams.set("set", Object.entries(state).filter(([k, v]) => k !== "checked" && (v !== DEFAULTS[k] || k === "setup")).map(([k, v]) => `${k}:${v}`).join(","));
      history.replaceState(null, "", u);
      document.dispatchEvent(new Event("proto:state"));
    }
  };
  apply();
})();
