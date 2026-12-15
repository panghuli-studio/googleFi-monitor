# Mobile screenshots

## iOS review assets

The [iOS archive](../../store/ios/) contains four exact App Store Connect 1.0.0 screenshot assets: iPhone (1206 × 2622) and iPad (2064 × 2752), each in English and Simplified Chinese. They show an isolated fictional-data environment, not a user's account. Apple screenshot record MD5 values match the local files; provenance and hashes are in the [manifest](../../store/ios/manifest.json).

These preserve the submitted UI and are not newly captured screenshots of the latest source. Screenshot delivery state `COMPLETE` does not mean review approval.

## Android physical-device capture

[android-connect.png](android-connect.png) was captured from Samsung S26, Android 17, on 2026-12-08 (UTC+08:00), at 1080 × 2340. It shows Fi Monitor Preview 1.0/code 1 with only the public fictional demo-server address; no account session or password is shown. It is an unmodified device screenshot, not a Google Play store submission.

The preview build number differs from the store version. The installed Android source includes the icon fix in [PR #266](https://github.com/panghuli-studio/googleFi-monitor/pull/266). A connection-screen capture alone does not verify overview, contact or editing flows.

![Android preview connection screen](android-connect.png)

See the [cross-platform index](../README.md) for website and Chrome assets, reproduction commands and submission status.
