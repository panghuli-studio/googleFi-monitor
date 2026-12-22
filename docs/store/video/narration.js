const videoLang = window.__hyperframes.getVariables().lang ?? "zh";
const videoRoot = document.querySelector("[data-composition-id]");
const videoCut = videoRoot.dataset.compositionId;
const videoStory = window.STORE_VIDEO_STORY[videoCut];
videoRoot.dataset.duration = String(videoStory.duration);

for (const cue of window.STORE_VIDEO_CAPTIONS[videoLang][videoCut]) {
  const caption = document.createElement("div");
  caption.className = "clip narration-caption";
  Object.assign(caption.dataset, { start: String(cue.start), duration: String(cue.end - cue.start), trackIndex: "7" });
  const text = document.createElement("p");
  text.textContent = cue.text;
  caption.append(text);
  videoRoot.append(caption);
}

for (const [i, feature] of window.STORE_VIDEO_STORY.features[videoLang].entries()) {
  const section = document.createElement("section");
  section.className = "clip feature-scene";
  section.dataset.hold = "true";
  Object.assign(section.dataset, { start: String(videoStory.featuresAt + i * 12), duration: String(i === 2 ? 14 : 12), trackIndex: "5" });
  for (const [tag, key] of [["h2", "title"], ["p", "body"], ["p", "note"]]) {
    const el = document.createElement(tag);
    el.className = `feature-${key}`;
    el.textContent = feature[key];
    section.append(el);
  }
  if (i === 0) {
    section.classList.add("feature-fees");
    const image = document.createElement("img");
    image.src = `footage/${videoLang}/fees.png`;
    image.alt = "";
    section.append(image);
  }
  videoRoot.append(section);
}

const endCard = document.querySelector(videoCut === "promo" ? "#end" : "#end-card");
endCard.dataset.start = String(videoStory.endAt);
endCard.dataset.duration = "6";
