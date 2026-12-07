# Mobile preview

This local experiment wraps the existing `web/` static export with Capacitor 9.0.0 (MIT). It adds no separate mobile UI or business logic. The demo serves the existing authenticated Hono API and SQLite persistence with two fictional Fi accounts and eight cards, using the redacted parser fixtures.

This README covers the development preview. For production iOS packaging, cloud
signing, TestFlight and App Store publishing, use the [iOS release guide](../docs/ios-release.md).
Both platforms start with the bundled server-address page. Native push notifications
and a separate Google sign-in flow are not part of the preview. No production
credentials are copied.

## Prepare and run

Use Node.js 26, Xcode for iOS, and Java 21 plus the Android SDK for Android. From the repository root:

```sh
npm ci
npm --prefix web ci
npm --prefix mobile ci
npm run mobile:prepare
npm run mobile:demo
```

Open `http://localhost:8877`; the public demo password is `fi-monitor-demo`. This HTTP demo is browser-only; the native connection form accepts HTTPS servers. It listens only on loopback and stores local data under `.scratch/mobile-preview/`. Changing a card limit, monthly fee, or payment status uses the real API and database. Google sign-in, bot configuration, invitations, broadcasts, and disconnect actions are blocked. The collector reads fixtures, not Google Fi; no bot polling or delivery worker starts.

The demo uses plain HTTP only on the local machine. This configuration is unsuitable for a real account or a remote deployment.

## iOS simulator

```sh
npm run mobile:ios
xcrun simctl install <booted-simulator-id> .scratch/mobile-ios/Build/Products/Debug-iphonesimulator/App.app
xcrun simctl launch <booted-simulator-id> tech.panghuli.googlefimonitor.preview
```

The build disables code signing and does not require an Apple Developer membership. `contentInset: automatic` keeps the shared page below the system status area. Device installation and TestFlight require separate signing and account verification.

For a signed device preview with customer server selection:

```sh
IOS_DEVICE=1 DEVELOPMENT_TEAM=<your-team-id> npm run mobile:ios
```

This copies the shared assets. Enter the server address in the app, then use that server's login; the demo password does not apply. For iOS navigation QA only, `MOBILE_SERVER_URL=https://your-server.example` bypasses the connection form in the generated project. Build output is `.scratch/mobile-ios-device/Build/Products/Debug-iphoneos/App.app`. Automatic signing needs an authenticated Xcode account, a registered device, and an appropriate provisioning profile. The remote web view remains an evaluation build, not a store-ready delivery strategy.

For devices unsupported by the current Xcode device manager, register the device in the developer portal and generate a development profile containing that device and this Mac's existing development certificate. Set `IOS_PROVISIONING_PROFILE=/path/to/downloaded.mobileprovision` alongside the variables above. The script installs that profile into Xcode's user profile directory and selects manual signing. Never commit the profile or a private signing key.

Install and verify that build on a paired USB device using the existing `uv` tool and the PyPI `pymobiledevice3` package:

```sh
uvx --from pymobiledevice3 pymobiledevice3 apps install --udid <device-id> --developer .scratch/mobile-ios-device/Build/Products/Debug-iphoneos/App.app
uvx --from pymobiledevice3 pymobiledevice3 apps query --udid <device-id> tech.panghuli.googlefimonitor.preview
```

## Android

Install SDK platform `platforms;android-37.0` and `build-tools;37.0.0`. The preview init script selects those build tools explicitly. Set `ANDROID_HOME` if the SDK is outside `~/Library/Android/sdk`.

```sh
npm run mobile:android
adb install -r mobile/android/app/build/outputs/apk/debug/app-debug.apk
adb shell am start -n tech.panghuli.googlefimonitor.preview/.MainActivity
```

The Android app opens the same bundled server-address form. The debug APK is not a store upload.

If this network returns HTTP 403 from Maven Central, the optional Google-hosted Central mirror can be selected for this build only:

```sh
MOBILE_MAVEN_MIRROR=google npm run mobile:android
```

The init script changes only Maven Central URLs; Google Maven and TLS verification stay unchanged. See the [mirror documentation](https://storage-download.googleapis.com/maven-central/index.html), including its support limitations.

If the Gradle wrapper cannot download its distribution, `GRADLE_BINARY` can point to a separately downloaded official Gradle executable. Use the version in `mobile/android/gradle/wrapper/gradle-wrapper.properties`, download it from `services.gradle.org`, and verify its SHA-256 against the vendor's checksum before running it. Do not disable certificate validation.

The [app screenshot archive](../docs/screenshots/mobile/README.md) distinguishes submitted iOS assets from Android physical-device captures, with provenance and dimensions.

## Checks and generated files

```sh
npm --prefix mobile run check
npm --prefix mobile test
```

The tests verify authentication, account isolation, limit/fee/payment/contact persistence across a server restart, and blocking external actions. On macOS, a Swift test also checks initial-offline navigation recovery and excludes cancellation/TLS/unrelated errors from automatic recovery. Root `lint` and `test` include these checks.

### Initial network permission

An iPhone X running iOS 16.7.16 initially blocked this app's Wi-Fi access before its first network permission was granted. The device archive recorded Wi-Fi blocked at 09:36:56, a provisional navigation failure `NSURLErrorNotConnectedToInternet` (`-1009`) at 09:36:57, and Wi-Fi/cellular access granted at 09:36:58 (2026-12-05, UTC+8). Capacitor's default delegate logged the failure but left an empty view and did not restart the initial request when access changed.

The tracked wrapper preserves Capacitor's navigation delegate, exposes loading/failure states, and resumes a pending offline navigation on network availability or app activation. This consumes the pending state once; it does not add a timer, increase a timeout, retry TLS errors, or bypass network permissions. A failed first navigation can have no committed URL, so recovery explicitly loads the configured initial URL in that case. The retry button is also available for other connection failures.

The default iOS template previously had no native loading/error view. These two states use system SwiftUI `ProgressView`, `Text`, and `Button`, without duplicating the shared dashboard. Fresh-install network permission and real-device idle behavior still require device acceptance in addition to the state test.

`mobile/ios/` and `mobile/android/` are generated, ignored preview projects. Recreate them with `mobile:prepare`; Capacitor configuration and build adaptations live in tracked files. The iOS build copies the tracked entry point and page wrapper from `native/ios/` into the generated project. Debug builds keep the screen awake while the app is active and restore normal idle behavior when it becomes inactive. Release builds do not change idle behavior.


### Customer server selection

The default iOS and Android builds open the bundled `/connect.html` page, using
one shared Next.js/shadcn form. Enter an HTTPS server origin to continue to that
server's existing password login. The address is remembered in local WebView
storage; passwords are handled only by the selected server. A cold app launch
returns to the connection page with the saved address so it can be changed.
No customer server URL is embedded in the default build. `MOBILE_SERVER_URL`
remains an explicit iOS QA override and must be omitted for customer previews.
Remote navigation is allowed for customer-selected domains; only connect to a
server you trust. This preview has not been released to either app store.

Build 3 includes the connection page and an absolute start path required by
Android (a relative path is concatenated to its local hostname). Both platform build commands copy the
current exported web assets before compiling. Rebuild the web export after
changing the shared form. The iOS error recovery uses the configured start path,
including the bundled connection page.

After exporting the web app, run `npm --prefix mobile run test:connect` to check
HTTPS validation, navigation to an isolated customer-server fixture, remembered
addresses after returning to the local page, narrow-screen layout, and English
labels. The test makes no request to a real customer server.

### iPhone X UI automation

`mobile/scripts/prepare-device-ui.py --profile /path/to/development.mobileprovision`
prepares Appium WebDriverAgent 17.1.11 (Apache-2.0) using the official real-device
archive and a matching local development signing identity. It writes only under
`.scratch/mobile-device-ui/`. `--archive /path/to/runner.zip` reuses an existing
archive. The profile and private signing key must not be committed.

The official prebuilt runner targets iOS 13 and can be installed on the tested
iPhone X / iOS 16.7.16. Xcode 27's locally generated runner targets iOS 17 even
when the test bundle deployment target is overridden, and installation is
rejected on this phone. Installation of the signed prebuilt runner was verified;
its test-plan initialization still needs an unlocked-device acceptance run.
See Appium's [prebuilt runner guide](https://appium.github.io/appium-xcuitest-driver/latest/guides/run-prebuilt-wda/).

After installing the generated app using `pymobiledevice3 apps install`, start it
with `pymobiledevice3 developer dvt xcuitest tech.panghuli.googlefimonitor.uitest.xctrunner`.
Pass the intended device's `--udid` to both commands. The phone must be unlocked.
The optional runner is only a local debugging tool, not a mobile app dependency.


### Mobile hosting control

The shared overview detects the Capacitor runtime through `@capacitor/core`
9.1.0 (`getPlatform`), using the existing native bridge in the 9.0.0 preview
wrappers. iOS and Android display a read-only hosted-status badge; they never
mount the web hosting switch, its disconnect dialog or its hosting API queries.
The phone relies on the server for collection and cannot replace its sessions
with a local Chrome session. This policy is independent of language and screen
size. Browser/extension controls and the server's relay setting are unchanged.

The app loads the dashboard from the chosen server, so this shared web change
must be deployed there before it can appear in an already installed app.

After exporting the web app, `npm --prefix mobile run test:hosting` checks the
native read-only hosting policy and keeps browser hosting operable. Its 24 cases
cover iOS/Android/web, Chinese/English, 375/1280px, and Chromium/WebKit, with
isolated fictional data. The previous toolbar fails the native switch assertion;
the updated toolbar passes. Screenshots are under `.scratch/mobile-hosting-policy/`.

## App Store build preparation

The store build uses the same web UI, Capacitor 9.0.0, and tracked native wrapper.
Fastlane 2.242.0 (MIT) orchestrates Xcode's Release archive/export and App Store
Connect upload; it is a build tool, not an additional app runtime. Store preparation
uses the existing `@resvg/resvg-js` dependency to render the brand icon at 1024px.

See [iOS release automation](../docs/ios-release.md) for API authentication,
localized metadata/screenshots, explicit review submission and acceptance limits.

Install the repository's normal dependencies and the pinned Fastlane version in
`Gemfile`, then run from `mobile/`:

```sh
bundle install
DEVELOPMENT_TEAM=<your-team-id> IOS_VERSION=1.0.0 IOS_BUILD_NUMBER=1 bundle exec fastlane ios archive
```

This generates the ignored iOS project, copies current web assets, sets the store
identity `tech.panghuli.googlefimonitor` / `Fi Usage Monitor`, and exports
`.scratch/ios-store/FiUsageMonitor.ipa`. It never changes the preview configuration.
The default preview build resets the generated project using Capacitor's copy step.
The store entry point stays `/connect.html`; `MOBILE_SERVER_URL` is rejected.
Standard OS-provided HTTPS is declared exempt from encryption documentation.

For an unsigned Release compilation check only, set `IOS_STORE_UNSIGNED=1`.
That produces an archive, not an uploadable IPA. A valid distribution certificate,
matching App Store profile, registered bundle identifier, and Apple account access
are required for the signed export.

After signing, an Xcode account with App Store Connect access can upload the archive:

```sh
bundle exec fastlane ios upload_xcode
```

An app record with the matching bundle identifier must already exist in App Store Connect. Alternatively, upload the binary using API credentials supplied outside Git:

```sh
ASC_API_KEY_TYPE=team ASC_API_KEY_ID=<key-id> ASC_API_ISSUER_ID=<issuer-id> ASC_API_KEY_PATH=/protected/key.p8 IOS_VERSION=1.0.0 IOS_BUILD_NUMBER=1 bundle exec fastlane ios upload
```

An individual API key uses `ASC_API_KEY_TYPE=individual` and must omit its issuer;
a team key requires its issuer. The
upload lane uploads only the binary and does not submit for review. The metadata
files are prepared separately; before submission, verify the app record, screenshots,
privacy disclosure, availability, review contact, and an isolated review server.
Never supply a personal production server or real Fi contacts as review data.

The store package has not been uploaded or submitted merely by running an archive.


### Isolated App Review demo

The same fictional-data demo can run behind an HTTPS reverse proxy. It never starts
real Google collection or Telegram polling, and provider login, configuration,
invitations, broadcasts and SIM disconnection remain blocked. The production
image includes only the redacted helper/fixture and demo entry point needed for it.
Run the demo in a separate container with its own empty data volume, never with a
production data directory:

```sh
DEMO_LISTEN_ADDR=0.0.0.0 DEMO_PUBLIC_URL=https://demo.example.com DEMO_DATA_DIR=/data node mobile/demo-server.mjs
```

The demo listens on port 8877. The public sample password is `fi-monitor-demo`;
it protects no real account. Without these overrides, the local preview still
listens only on loopback. Reverse-proxy authentication uses the configured public
HTTPS origin and secure cookies. The demo's edits are sample data only and can
be reset by replacing its disposable volume.

The approved first release is a US$5.99 one-time paid download. There is no app
subscription or in-app purchase. Free copies use Apple's App promotional codes,
not a separate server whitelist or a custom payment-unlock mechanism.
