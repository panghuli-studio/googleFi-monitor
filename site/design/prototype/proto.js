(() => {
  const root = document.documentElement;
  const params = new URLSearchParams(location.search);
  const store = {
    get() { try { return localStorage.getItem("gfm-lang") || "auto"; } catch { return "auto"; } },
    set(v) { try { localStorage.setItem("gfm-lang", v); } catch { /* storage blocked: the choice lasts for this page */ } },
  };
  // Same rule as the extension: a zh* browser language gets Chinese, anything else English.
  const browserLang = () => (((navigator.languages && navigator.languages[0]) || navigator.language || "en").toLowerCase().startsWith("zh") ? "zh" : "en");
  let choice = params.get("lang") || store.get();
  let lang = "zh";

  const theme = params.get("theme");
  if (theme === "light" || theme === "dark") root.dataset.theme = theme;

  function apply() {
    lang = choice === "zh" ? "zh" : choice === "en" ? "en" : browserLang();
    const copy = window.COPY[lang];
    root.lang = lang === "zh" ? "zh-CN" : "en";
    document.title = copy.title;
    document.querySelector('meta[name="description"]').content = copy.description;
    for (const el of document.querySelectorAll("[data-i18n]")) el.textContent = copy[el.dataset.i18n] ?? "";
    for (const el of document.querySelectorAll("[data-i18n-label]")) el.setAttribute("aria-label", copy[el.dataset.i18nLabel]);
    for (const el of document.querySelectorAll("[data-i18n-alt]")) el.alt = copy[el.dataset.i18nAlt];
    for (const el of document.querySelectorAll("[data-tip]")) el.title = copy[el.dataset.tip];
    for (const input of document.querySelectorAll('input[name="lang"]')) input.checked = input.value === choice;
    const player = document.querySelector("#video video");
    player.pause();
    player.src = `../../src/assets/video/promo-${lang}.mp4`;
    player.poster = `../../src/assets/video-poster-${lang}.webp`;
    const track = player.querySelector("track");
    track.src = `../../src/assets/video/promo-${lang}.vtt`;
    track.srclang = lang === "zh" ? "zh-CN" : "en";
    track.label = lang === "zh" ? "中文" : "English";
    document.querySelector("[data-video-transcript]").href = `../../src/assets/video/promo-${lang}.txt`;
  }

  document.addEventListener("change", (e) => {
    if (e.target.name !== "lang") return;
    choice = e.target.value;
    store.set(choice);
    apply();
    document.getElementById("lang-menu").hidePopover();
  });
  addEventListener("languagechange", () => choice === "auto" && apply());

  for (const a of document.querySelectorAll("#nav-menu a")) a.addEventListener("click", () => document.getElementById("nav-menu").hidePopover());

  const markScrolled = () => root.toggleAttribute("data-scrolled", scrollY > 4);
  addEventListener("scroll", markScrolled, { passive: true });
  markScrolled();


  apply();
})();
