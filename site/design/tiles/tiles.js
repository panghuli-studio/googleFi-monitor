// Language: stored choice "auto" | "zh" | "en"; "auto" follows navigator.languages (zh* → zh, else en),
// the same rule as the extension's language proposal. ?lang= and ?theme= override for review screenshots.
(() => {
  const params = new URLSearchParams(location.search);
  const store = {
    get() { try { return localStorage.getItem("gfm-lang") || "auto"; } catch { return "auto"; } },
    set(v) { try { localStorage.setItem("gfm-lang", v); } catch { /* private mode: choice lasts this page only */ } },
  };
  const browserLang = () => ((navigator.languages && navigator.languages[0]) || navigator.language || "en").toLowerCase().startsWith("zh") ? "zh" : "en";
  let choice = params.get("lang") || store.get();

  const theme = params.get("theme");
  if (theme === "light" || theme === "dark") document.documentElement.dataset.theme = theme;

  function apply() {
    const lang = choice === "auto" ? browserLang() : choice;
    const copy = window.COPY[lang];
    document.documentElement.lang = lang === "zh" ? "zh-CN" : "en";
    document.title = copy.title;
    for (const el of document.querySelectorAll("[data-i18n]")) {
      const v = copy[el.dataset.i18n];
      if (v !== undefined) el.textContent = v;
    }
    for (const el of document.querySelectorAll("[data-i18n-label]")) el.setAttribute("aria-label", copy[el.dataset.i18nLabel]);
    for (const input of document.querySelectorAll('input[name="lang"]')) input.checked = input.value === choice;
    document.dispatchEvent(new CustomEvent("langchange", { detail: lang }));
  }

  document.addEventListener("change", (e) => {
    if (e.target.name !== "lang") return;
    choice = e.target.value;
    store.set(choice);
    apply();
    document.getElementById("lang-menu")?.hidePopover?.();
  });
  const markScrolled = () => document.documentElement.toggleAttribute("data-scrolled", scrollY > 4);
  addEventListener("scroll", markScrolled, { passive: true });
  markScrolled();
  addEventListener("languagechange", () => choice === "auto" && apply());
  apply();
})();
