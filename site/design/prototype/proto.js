// Replace with the YouTube video IDs once the promo videos are uploaded. Until then the cover stays
// and nothing is requested from YouTube. A language without its own video falls back to zh.
const YOUTUBE_IDS = { zh: "YOUTUBE_ID_ZH", en: null };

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
    lang = choice === "auto" ? browserLang() : choice;
    const copy = window.COPY[lang];
    root.lang = lang === "zh" ? "zh-CN" : "en";
    document.title = copy.title;
    document.querySelector('meta[name="description"]').content = copy.description;
    for (const el of document.querySelectorAll("[data-i18n]")) el.textContent = copy[el.dataset.i18n] ?? "";
    for (const el of document.querySelectorAll("[data-i18n-label]")) el.setAttribute("aria-label", copy[el.dataset.i18nLabel]);
    for (const el of document.querySelectorAll("[data-i18n-alt]")) el.alt = copy[el.dataset.i18nAlt];
    for (const el of document.querySelectorAll("[data-tip]")) el.title = copy[el.dataset.tip];
    for (const input of document.querySelectorAll('input[name="lang"]')) input.checked = input.value === choice;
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

  // Click to load: no request goes to YouTube until the visitor presses play.
  const video = document.getElementById("video");
  video.querySelector(".video-cover").addEventListener("click", () => {
    const id = YOUTUBE_IDS[lang] || YOUTUBE_IDS.zh;
    if (!id || id.startsWith("YOUTUBE_ID")) {
      if (!video.querySelector(".video-missing")) {
        const note = document.createElement("p");
        note.className = "video-missing";
        note.setAttribute("role", "status");
        note.textContent = window.COPY[lang].videoMissing;
        video.append(note);
      }
      return;
    }
    const frame = document.createElement("iframe");
    frame.src = `https://www.youtube-nocookie.com/embed/${encodeURIComponent(id)}?autoplay=1&rel=0&hl=${lang === "en" ? "en" : "zh"}`;
    frame.title = window.COPY[lang].videoTitle;
    frame.allow = "autoplay; encrypted-media; picture-in-picture; fullscreen";
    frame.referrerPolicy = "strict-origin-when-cross-origin";
    video.replaceChildren(frame);
    frame.focus();
  });

  apply();
})();
