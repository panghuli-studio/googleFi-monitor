# Capture workflow

`.github/workflows/capture.yml` (`Capture`) produces screenshots and screen recordings of named scenes from made-up
sample data. superagent dispatches it to get images for blog posts; on pull requests it posts the affected scenes as
evidence. The scene manifest, the dispatch inputs, the artifact and `manifest.json` below are a contract shared with
`panghuli-studio/appbox` and superagent: change them in all three together.

## Scenes

`capture/scenes.json` is `{"version": 1, "scenes": [Scene]}`. `capture/scenes.mjs` validates it; an invalid manifest
fails the run with the offending scene id.

| Field | Meaning |
|---|---|
| `id` | `<platform>/<name>`, matching `^(ios\|extension\|web)/[a-z0-9-]+$` |
| `platform` | `ios`, `extension` or `web`; must match the id prefix |
| `kind` | `screenshot` or `recording` |
| `title` | One sentence (Chinese) describing what the scene shows |
| `start` | Start page: a hash route for `web` (`#/overview`); for `ios` a hash route of the dashboard (`#overview`) or a page of the server (`/connect.html`); an extension page for `extension` (`options.html#overview`) |
| `steps` | Optional list of steps, below |
| `duration_s` | Recordings only, 1–30; counted from when the leading `waitText` steps pass, the recording lasts this long or until the steps finish, whichever is later |
| `paths` | File globs (`node:path` `matchesGlob`) whose change on a pull request selects this scene |
| `lang` | Sample data language, default `zh` |

Steps, exactly one key each:

- `{"click": {"role": R, "name": N}}` or `{"click": {"text": T}}`: exact accessible name or exact text, first match
- `{"fill": {"label": L, "value": V}}`
- `{"waitText": T}`: waits until text containing `T` is visible
- `{"goto": "<hash or page>"}`
- `{"wait": <milliseconds, at most 5000>}`

Current platforms:

- `extension`: the production extension build in headless Chromium (`capture/extension.mjs`). Scenes use only the
  sample data in `scripts/store-sample.mjs` (shared with the store screenshots); every request outside the extension is
  answered by a stub or refused, so no image can contain a real account, number or address.
- `ios`: the preview app's simulator build (`capture/ios.mjs`) on `iPhone 18 Pro`, built with
  `MOBILE_SERVER_URL=https://localhost:8877` so it opens the demo server (`mobile/demo-server.mjs`, two made-up
  accounts) instead of the server-address page. The run makes a throwaway root CA, has the simulator trust it
  (`simctl keychain add-root-cert`) and serves the demo over HTTPS with a `localhost` certificate it signed. Each scene
  gets a fresh demo database and signs in with the public demo password; steps run as JavaScript inside the WebView
  through Appium (XCUITest driver) and WebdriverIO. A `click` is `HTMLElement.click()`, the keyboard path, so native
  editors that open on a double tap open on a single `click` step. The status bar is fixed at 9:41 with a full battery;
  screenshots use `simctl io screenshot`, recordings `simctl io recordVideo` (H.264, started once the leading
  `waitText` steps pass). The demo has only Chinese data, so iOS scenes must keep `lang` at `zh`.

To add a scene, add an entry with `paths` covering the UI files it shows, then run it locally:

```sh
npm run capture:extension -- --scenes extension/overview,extension/hosting-pairing --out .scratch/capture
node capture/assemble.mjs --raw .scratch/capture --out .scratch/out --requested extension/overview,extension/hosting-pairing --ref local --commit local --needs '{"extension":{"result":"success"}}'
```

iOS scenes need an Apple silicon Mac with Xcode 27 and an Appium server with the XCUITest driver (versions in
`capture.yml`):

```sh
MOBILE_SERVER_URL=https://localhost:8877 npm run mobile:prepare && MOBILE_SERVER_URL=https://localhost:8877 npm run mobile:ios
appium --address 127.0.0.1 --port 4723 &
node capture/ios.mjs --scenes ios/usage-overview --out .scratch/capture --app .scratch/mobile-ios/Build/Products/Debug-iphonesimulator/App.app
```

## Runs

Manual dispatch inputs: `scenes` (comma-separated ids, required) and `request` (a unique string, required). The code
captured is the branch or tag named by the dispatch call's own `ref`; there is deliberately no input to check out
another commit, since running other code in the default branch's run would let it write the default branch's Actions
cache. The run is named `capture <request>`, so a caller finds its run by `display_title` and can retry without
dispatching twice. With `"return_run_details": true` the dispatch call also answers 200 with `workflow_run_id`. Pull request runs are named `capture pr-<number>`.

Concurrency is grouped per request or per pull request (`capture-<request>` / `capture-pr-<number>`); a new push to
a pull request cancels its older run. There is no single global group: GitHub keeps only one pending run per group.

Jobs:

1. `plan` (5 min): dispatch picks the requested scenes; a pull request selects scenes whose `paths` match the diff
   against the base, plus scenes added or edited in `capture/scenes.json`. Outputs the per-platform lists and unknown ids.
   A pull request that selects nothing ends here, green.
2. `extension` (15 min): runs the extension scenes and uploads the raw files as `capture-raw-extension` (1 day).
   `ios` (25 min, `xcode-27` GitHub-hosted macOS, Xcode 27.2): builds the web export and the simulator app, installs
   Appium with the XCUITest driver and its prebuilt simulator WebDriverAgent, runs the iOS scenes and uploads
   `capture-raw-ios`. It reads no secrets.
3. `assemble` (10 min): installs ffmpeg, converts recordings and writes the artifact. Unknown scenes and scenes of a
   failed platform job are recorded as `failed`, not dropped.

## Artifact

`capture-<run_id>`, kept 7 days: `manifest.json` plus `<platform>/<name>.png` (screenshot) or
`<platform>/<name>.mp4` and `<platform>/<name>.gif` (recording).

```json
{
  "version": 1, "repo": "panghuli-studio/googleFi-monitor", "ref": "main", "commit": "<sha>",
  "run_id": 123, "run_url": "https://github.com/.../actions/runs/123", "created_at": "2026-12-07T00:00:00.000Z",
  "scenes": [
    {"id": "extension/overview", "platform": "extension", "kind": "screenshot", "title": "...", "status": "ok", "files": ["extension/overview.png"]},
    {"id": "extension/nope", "platform": "extension", "kind": null, "title": null, "status": "failed", "files": [], "error": "unknown scene"}
  ]
}
```

`ref` is the dispatched branch or tag (`github.ref_name`), or the head branch on a pull request; `commit` is the
commit actually captured. `files` lists only files present in the artifact. MP4: H.264, CRF 28, at most 1280 px wide, no audio. GIF: 10 fps at
720 px with a generated palette; over 5 MB it is redone at 8 fps and 540 px; still over, the GIF is left out and
`error` says why while `status` stays `ok`.

Platform jobs hand over `<platform>/results.json`, a list of `{id, status: "ok"|"failed", files, error?, trim_start_s?}`
with paths relative to the artifact root (`extension/overview.png`, raw recordings as `.webm` or `.mp4`).
`trim_start_s` is cut from the start of a raw recording: the extension recorder starts on a blank page, so it reports
the time until the leading `waitText` steps pass.

## Pull request evidence

For pull requests from this repository, `assemble` commits the PNG and GIF files to the orphan branch
`capture-evidence` under `pr-<number>/<run_id>/` and keeps one comment (header `capture`) on the PR with the images and
the run link. Fork pull requests run with a read-only token and get neither. The branch holds only images produced from
the sample data above; never add a scene that loads real account data.
