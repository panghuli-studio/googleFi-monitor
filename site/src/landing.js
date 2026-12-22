// URLs are built only from these fixed values, never from page attributes or the query string.
const SHOTS = { overview: "overview", "overview-dark": "overview-dark", events: "events", "events-dark": "events-dark", hosting: "hosting", "hosting-dark": "hosting-dark" };
const LANG_PATH = { zh: "zh", en: "en" };
// Donation pages linked from the header navigation. An empty address hides that link.
const SUPPORT = { sponsors: "", kofi: "https://ko-fi.com/phenix3443" };
// The demo video is served from this site; preload="none" keeps it from downloading before play.
const VIDEO = { zh: { src: "assets/video/promo-zh.mp4", poster: "assets/video-poster-zh.webp" }, en: { src: "assets/video/promo-en.mp4", poster: "assets/video-poster-en.webp" } };

(() => {
  const root = document.documentElement;
  const params = new URLSearchParams(location.search);
  const store = {
    get() { try { return localStorage.getItem("gfm-lang") || "auto"; } catch { return "auto"; } },
    set(v) { try { localStorage.setItem("gfm-lang", v); } catch { /* storage blocked: the choice lasts for this page */ } },
  };
  // Same rule as the extension: a zh* browser language gets Chinese, anything else English.
  const browserLang = () => (((navigator.languages && navigator.languages[0]) || navigator.language || "en").toLowerCase().startsWith("zh") ? "zh" : "en");
  // /zh is the Chinese page: someone who opens it, or a search result for it, gets Chinese unless they pick otherwise here.
  let choice = params.get("lang") || (root.dataset.pageLang === "zh" ? "zh" : store.get());
  if (!["auto", "zh", "en"].includes(choice)) choice = "auto";
  let lang = "zh";

  const theme = params.get("theme");
  if (theme === "light" || theme === "dark") root.dataset.theme = theme;

  const player = document.querySelector("#video video");

  // Header and narrow-screen menu carry the same donation links; an empty address removes both copies.
  for (const link of document.querySelectorAll("a[data-support]")) {
    const href = SUPPORT[link.dataset.support];
    if (href) link.href = href;
    else link.remove();
  }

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
    for (const img of document.querySelectorAll("img[data-shot]")) {
      const shot = SHOTS[img.dataset.shot];
      if (shot) img.src = `assets/shots/${LANG_PATH[lang]}/${shot}.png`;
    }
    for (const input of document.querySelectorAll('input[name="lang"]')) input.checked = input.value === choice;
    document.querySelector("[data-video-transcript]").href = `assets/video/promo-${lang}.txt`;
    document.querySelector('[data-i18n="videoYoutube"]').href = copy.videoYoutubeUrl;
    const clip = VIDEO[LANG_PATH[lang]];
    if (!player.getAttribute("src")?.endsWith(clip.src)) {
      player.pause();
      player.poster = clip.poster;
      player.src = clip.src;
      const track = player.querySelector("track");
      track.src = `assets/video/promo-${lang}.vtt`;
      track.srclang = lang === "zh" ? "zh-CN" : "en";
      track.label = lang === "zh" ? "中文" : "English";
    }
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

  // Popovers render in the top layer, away from their buttons, so each open menu is placed under the button
  // that opened it and follows it while the window is resized or the page scrolls.
  const ui = window.FloatingUIDOM;
  for (const pop of document.querySelectorAll(".pop[popover]")) {
    let stop = null;
    pop.addEventListener("toggle", (e) => {
      stop?.();
      stop = null;
      pop.removeAttribute("data-placed");
      if (e.newState !== "open") return;
      const button = [...document.querySelectorAll(`[popovertarget="${pop.id}"]`)].find((b) => b.getClientRects().length);
      if (!ui || !button) { pop.dataset.placed = ""; return; }
      stop = ui.autoUpdate(button, pop, () => {
        ui.computePosition(button, pop, { strategy: "fixed", placement: "bottom-end", middleware: [ui.offset(8), ui.flip({ padding: 8 }), ui.shift({ padding: 8 })] })
          .then(({ x, y }) => {
            Object.assign(pop.style, { left: `${x}px`, top: `${y}px`, right: "auto", bottom: "auto" });
            pop.dataset.placed = "";
          });
      });
    });
  }

  const markScrolled = () => root.toggleAttribute("data-scrolled", scrollY > 4);
  addEventListener("scroll", markScrolled, { passive: true });
  markScrolled();

  apply();
})();
