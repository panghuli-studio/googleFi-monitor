# Public website

The landing page and store privacy page live with the extension in this repository. Cloudflare Worker `googlefi-monitor-policy` serves `https://googlefi.panghuli.tech/` (English), `/zh` (Chinese) and `/privacy`, plus `robots.txt` and `sitemap.xml`.

- `src/`: bilingual landing-page HTML, copy, scripts, styles, fonts and media.
- `design/`, `PRODUCT.md`: approved prototype and product facts.
- `prepare.mjs`: generates `out/`: one landing page per language with that language's copy written into the HTML (so it reads without JavaScript and its text does not change after load), canonical and hreflang links, Open Graph tags and `SoftwareApplication` structured data; `robots.txt` and `sitemap.xml`; copies store screenshots from `docs/store/assets/`, and builds a standalone privacy page from `web/out/privacy.html`.
- `check.mjs`: checks landing and privacy pages at 375/1280, light/dark and Chinese/English, including overflow, network errors, WCAG 2.2 AA, menus and locally served video, and the search essentials: canonical and hreflang links, one `h1`, Open Graph tags, valid structured data, `robots.txt` and the sitemap listing exactly the indexable pages, internal links that resolve, and no layout shift when the page language matches the browser.
- `publish.mjs`, `wrangler.jsonc`: publish the generated static assets to the existing Worker and domain.

The primary installation link is the [published Chrome Web Store listing](https://chromewebstore.google.com/detail/usage-monitor-for-google/oamlgbandmlhnepfjennbkakemkpoimk); building from source remains available for developers.

## Build and verify

From the repository root:

```bash
npm ci
npm --prefix web ci
npm --prefix site ci
npm --prefix web run build
npm run build:site
npm run test:site
```

`npm run build` also builds the website after the web app and extension. CI installs the website dependencies, checks JavaScript syntax, and runs its browser checks.

For local preview:

```bash
python3 -m http.server 8807 --bind 127.0.0.1 --directory site/out
```

Use `?lang=zh|en&theme=light|dark` to select language and theme. The approved prototype is in `design/prototype/`; update it alongside changes to the landing page.

## Publish

After checks pass, use an operator-managed credential file with Account → Workers Scripts → Edit permission:

```bash
npm --prefix site run publish -- /absolute/path/to/protected-token-file
```

Credentials remain outside this repository in the operator's infrastructure credential storage. Do not copy them into the website or extension package. The publisher reads the file without printing it and uploads only missing assets through Cloudflare's assets API. Routes and DNS remain managed in the infrastructure repository.

After publishing, verify `/`, `/zh`, `/privacy`, `/robots.txt` and `/sitemap.xml` return 200, an unknown path returns 404, the store links are correct in both languages, and no `/cdn-cgi/` scripts are injected.

## Content

Product facts come from this repository's README and docs. Privacy copy comes only from `docs/store/privacy.md`. Screenshots contain fictional data. Video refresh instructions are in [the video source README](../docs/store/video/README.md). Captions use same-origin WebVTT tracks; each language links its verbatim transcript. Changing language switches the video, caption track and transcript together.

Videos and fonts are served locally; videos use `preload="none"` and are not downloaded until playback.

`src/landing.js` controls support links through its `SUPPORT` constant. Empty addresses hide both desktop and mobile links. The active Ko-fi link is `https://ko-fi.com/phenix3443`.
