# Screenshot archive

All account names, SIMs, Telegram handles, WeChat contacts and usage values in this archive are fictional demo data. Capture uses isolated databases and browser profiles, never an existing user's browser session, Google account, production database or bot credentials. Personal desktop/home-screen images are excluded.

## Assets and submission status

| Surface | Location | Contents | Status as of 2026-12-08 |
|---|---|---|---|
| Hosted website | [web](web/) | 10 PNGs: five views each in `en-US` and `zh-CN`, 1440 × 1000 | Generated locally from source commit `2933d89`; not submitted to a store |
| Chrome extension | [store/assets](../store/assets/) | 10 PNGs: five views each in `en` and `zh`, 1280 × 800 | Regenerated candidates from source commit `2933d89`; not a remote submission receipt |
| Chrome Web Store | [store/chrome-published](../store/chrome-published/) | 10 PNGs: five listing images per language, 1280 × 800 | Downloaded from the current public listing; CDN copies of published assets |
| App Store | [store/ios](../store/ios/) | Four PNGs: iPhone and iPad overview in `en-US` and `zh-Hans` | Exact files matched to App Store Connect 1.0.0 screenshot records; upload state `COMPLETE` |
| Android preview | [mobile](mobile/) | One Samsung connection-screen capture, 1080 × 2340 | Local physical-device capture; not a Google Play listing image |

The published Chrome images and submitted iOS images preserve their original UI, even when the current source has changed. An archived submission is not evidence that the latest UI has been uploaded. Android internal-track publication does not establish that store screenshots were submitted; no Android store screenshot is claimed here.

## Browse the views

| View | Website English | Website Chinese | Chrome English candidate | Chrome Chinese candidate | Published Chrome position |
|---|---|---|---|---|---|
| Overview, light | [PNG](web/en-US/overview-light.png) | [PNG](web/zh-CN/overview-light.png) | [PNG](../store/assets/en/overview.png) | [PNG](../store/assets/zh/overview.png) | 01 |
| Overview, dark | [PNG](web/en-US/overview-dark.png) | [PNG](web/zh-CN/overview-dark.png) | [PNG](../store/assets/en/overview-dark.png) | [PNG](../store/assets/zh/overview-dark.png) | 02 |
| Contacts | [PNG](web/en-US/contacts.png) | [PNG](web/zh-CN/contacts.png) | [PNG](../store/assets/en/contacts.png) | [PNG](../store/assets/zh/contacts.png) | 03 |
| Alerts | [PNG](web/en-US/events.png) | [PNG](web/zh-CN/events.png) | [PNG](../store/assets/en/events.png) | [PNG](../store/assets/zh/events.png) | 04 |
| FAQ / pairing | [FAQ](web/en-US/faq.png) | [FAQ](web/zh-CN/faq.png) | [Pairing](../store/assets/en/hosting.png) | [Pairing](../store/assets/zh/hosting.png) | 05 (pairing) |

## Reproduce local captures

```sh
npm ci
npm --prefix web ci
npx playwright install chromium
npm run web:screenshots
npm run store:screenshots
```

Both commands share [store-sample.mjs](../../scripts/store-sample.mjs). Website capture starts a temporary loopback server and SQLite database, refuses Google collection/message delivery, blocks browser requests outside that server, and closes everything afterward. Chrome capture builds the production extension but seeds only the isolated sample database. The commands overwrite candidate folders only, never the published/review archives.

## Verify platform archives

- Chrome: [manifest](../store/chrome-published/manifest.json) records gallery positions, public source URLs, dimensions and SHA-256 for extension `oamlgbandmlhnepfjennbkakemkpoimk`. The images were retrieved from the [English listing](https://chromewebstore.google.com/detail/usage-monitor-for-google/oamlgbandmlhnepfjennbkakemkpoimk?hl=en) and [Chinese listing](https://chromewebstore.google.com/detail/usage-monitor-for-google/oamlgbandmlhnepfjennbkakemkpoimk?hl=zh-CN). CDN copies may differ from original upload bytes.
- iOS: [manifest](../store/ios/manifest.json) records Apple screenshot IDs, device classes, source MD5, local SHA-256 and dimensions. Each local MD5 matched the corresponding App Store Connect record; `COMPLETE` means screenshot delivery, not review approval.
- [Local manifest](manifest.json) records hashes and dimensions of regenerated candidates and the Android device capture. New captures must be reviewed for real names, email/phone numbers, account/SIM identifiers, passwords, bot tokens and production addresses before staging. Never capture an actual user's account for store review.

Uploading or replacing store assets remains an explicit release action; these capture commands do not upload anything.
