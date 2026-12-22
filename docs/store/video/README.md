# Narrated product videos

The promo and review cuts share the bilingual script and timing in `story.js`. They cover usage/limits, contacts, alert history, server pairing, USD fee records and manual next-cycle payments, Telegram queries and opt-in payment reminders, confirmed main-contact broadcasts, and local versus server disconnect controls. All captured accounts, credentials and payment values are fictional. No real Google account or Telegram delivery is used.

## Tools

Keep the existing HyperFrames 0.10.4 compositor and FFmpeg/ffprobe. Narration uses the external [edge-tts](https://github.com/rany2/edge-tts) 7.4.2 CLI (LGPLv3; its SRT helper is MIT) through an isolated `uvx` environment, requiring Python 3.9 or newer and online access to Edge speech synthesis. It is not imported or shipped in the extension or server. The family-plan walkthrough follows the iPad from its first warning to the decision at the limit. The voices are `zh-CN-XiaoyiNeural` at normal speed and `en-US-EmmaNeural` at −12%. Tool unavailability fails generation; it does not silently produce a mute video.

The official Azure Speech path requires a configured speech resource/key; HeyGen needs an authenticated client. Neither is configured for this project. The selected CLI was verified here by generating real Chinese and English audio. Preserve generated audio when approving a cut, because a future online voice model can sound different even with the same script.

## Prepare and review

From the repository root, after installing the repository's existing dependencies:

```sh
npm run build:extension:production
node scripts/store-video.mjs --lang zh
node scripts/store-video.mjs --lang en
npm run store:voice
npm run store:render -- --prepare
npx -y hyperframes@0.10.4 check docs/store/video/.preview/promo-zh --snapshots
npx -y hyperframes@0.10.4 preview docs/store/video/.preview/promo-zh --background --no-open
```

For a temporary public review tunnel, start the preview with `HYPERFRAMES_PREVIEW_ALLOWED_HOSTS=<exact-temporary-host>` set, and verify both the Studio page and project API through the public URL. The server deliberately rejects unlisted Host headers; stop and restart an existing managed preview after changing this environment variable. Do not use a wildcard.

Repeat `check` and preview for `promo-en`, `review-zh` and `review-en`. Prepared projects have their own fixed language defaults, so preview and final output use the same media. Keep the preview running during review; stop it afterward with `hyperframes preview <prepared-project> --stop`.

- `store-video.mjs --lang zh|en` records current production-extension UI into `footage/<lang>/`; it also captures the fee/payment overview. Fixed step timing must remain consistent with the two source compositions. Obsolete UI selectors fail recording.
- `store:voice -- --lang zh|en|all` synthesizes whole passages to preserve phrasing, derives sentence captions from the returned speech timestamps, verifies that each passage fits its scene, normalizes the assembled narration, and writes MP3, SRT, WebVTT and TXT under `audio/<lang>/`. It also updates the website's promo WebVTT/TXT. Cached audio and sentence timestamps are keyed by text, voice, rate and tool version.
- `store:render -- --prepare --lang zh|en|all` creates isolated `.preview/<cut>-<lang>/` projects, without encoding videos. The promo is 79.6 seconds; the review is 106.9 seconds. Narration uses one audio track and the same timed cues provide visible captions.

## Export after preview approval

```sh
npm run store:render -- --output docs/store/video/renders --site-assets
```

Omit `--site-assets` to export without replacing website candidates. Exports contain `promo-<lang>` and `review-<lang>` MP4/SRT/VTT/TXT files. `store-video.mjs --lang <lang> --render <dir>` remains a shortcut to record and render that language; use it only after preview approval. The renderer validates each prepared composition before encoding.

Probe the MP4s for video and audio streams, confirm scene duration, inspect decoded frames and the caption text, and play each language to check pronunciation and synchronization. Do not treat a successful encode as listening acceptance. Website checks also verify same-origin captions/transcripts, language matching and no automatic video download.

Building/copying files does not publish the website, replace YouTube clips or submit store assets. Keep those actions separate and verify actual public content after authorization. Archives of approved exports belong with the existing project media collection; keep generated footage/audio/render directories out of Git.
