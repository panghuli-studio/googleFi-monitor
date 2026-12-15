# Android release pipeline

Use the existing Fastlane 2.242.0 lockfile with Gradle, JDK 21, Capacitor 9 and Android SDK/build tools 37. The app package is `tech.panghuli.googlefimonitor`; the owner selected a US$5.99 paid download. Play pricing and legal account setup are independent of binary upload.

## One-time setup

Run `PLAY_CLOUD_PROJECT=<explicit project> mobile/scripts/configure-android-ci.sh` with the owner's authenticated Google Cloud and GitHub CLIs. It enables the publishing/identity APIs, creates one release service account and a workload identity provider restricted to this repository's numeric owner/repository IDs and `main` or `feat/android-release`. It stores only non-secret provider/account identifiers as GitHub variables. No long-lived Google service account key is generated. Remove the feature-branch condition after release acceptance.

Grant the service account app-scoped Google Play access for this app only: view app information, manage testing releases, production releases and store presence. While the app is still a draft, also grant the app-scoped `CAN_MANAGE_DRAFT_APPS` (Edit and delete draft apps); this is separate from store-presence access and includes draft deletion, so obtain explicit approval before granting it. Do not grant account-wide administrator or financial permissions. Initial app creation, policy/signing/export attestations and potentially the first bundle bootstrap require Play Console; subsequent updates use the pipeline. Account-holder declarations and production eligibility remain platform gates.

Run `python3 mobile/scripts/provision-android-signing.py` once with JDK and `gh`. It creates a 3072-bit RSA PKCS12 upload identity valid for 10,000 days, verifies the existing key on reruns and uploads encrypted GitHub secrets. It never overwrites an existing upload identity. Back up the private `.scratch/android-signing` directory securely; never commit it. Play App Signing retains the distribution signing key; this local key authorizes uploads.

## Pipeline

`.github/workflows/android-release.yml` is the publishing entry point:

```sh
gh workflow run android-release.yml --ref main -f stage=status -f track=internal
gh workflow run android-release.yml --ref main -f stage=diagnose
gh workflow run android-release.yml --ref main -f stage=build -f version=1.0.0 -f version_code=1
gh workflow run android-release.yml --ref main -f stage=internal -f version=1.0.0 -f version_code=2 -f track=internal
gh workflow run android-release.yml --ref main -f stage=promote -f version=1.0.0 -f version_code=2 -f track=internal -f production_approved=true
```

Every artifact build or release requires an explicit three-part version and monotonically increasing version code. `build` creates signed AAB/APK artifacts without calling Play. `internal` builds, verifies and uploads the exact AAB through Fastlane Supply; `promote` selects the tested version code without rebuilding. Google credentials use GitHub OIDC and temporary workload identity; signing material is restored with private permissions into the runner temporary directory and removed afterward. PR jobs never publish.

`prepare-android-store.mjs` regenerates the Capacitor project, selects the formal package, updates the activity package/name/icons, and references the tracked signing Gradle configuration. It embeds no customer URL or password. The shared Gradle initialization script pins build tools 37 for Capacitor library modules as well as the app, avoiding an implicit download of the plugin default toolchain. Preview and store builds for both platforms generate launcher icons from `mobile/assets/app-icon.svg`; no build path retains Capacitor template icons. `verify-android-store.mjs` uses checksum-pinned official bundletool 1.18.3, jarsigner, keytool, aapt2 and apksigner to validate package/version/code, target SDK, non-debuggable release APK, both signatures and the selected upload certificate. The receipts include artifact SHA256 and the build commit.

Store copy lives in `mobile/fastlane/android-metadata/{en-US,zh-CN}`. Screenshot/image upload is disabled until genuine approved captures are supplied. Fastlane performs authentication and upload; the small Google SDK adapter adds `ERROR_IF_IN_REVIEW` because the current Supply version does not expose this atomic guard. The pipeline refuses Google's default cancellation of an active review and refuses silently leaving changes unsent for review.

## Acceptance

The `diagnose` stage creates an edit, validates it and commits it with the same atomic review guard as publishing. Its default `diagnose_scope=none` changes no data. `track` writes the current internal track back unchanged; `en-US` and `zh-CN` submit only that language's intended repository listing. It uploads no artifact. It logs the failed phase and structured Google error fields, then deletes only its own uncommitted edit. This isolates permissions for individual operations from build, signing and upload failures; it is an explicit troubleshooting action, not a read-only status query. Even `none` can invalidate another edit transaction: creating an edit invalidates an existing edit for the same identity, and committing invalidates other edits for the app. The workflow concurrency group only serializes this repository's release runs; avoid simultaneous Play Console or external publisher edits when running diagnostics. See [Google Play edit transactions](https://developers.google.com/android-publisher/edits).

Adaptive icon foregrounds use Android's native `InsetDrawable` at 16.7%, matching the foreground padding generated by Ionic's official assets tool. Without this padding, `AdaptiveIconDrawable` expands the iOS square artwork and clips its ring. The shared export test measures the visible mark against the iOS export, rather than checking PNG dimensions alone.

For installed preview acceptance, run `ANDROID_SERIAL=<device> JAVA_HOME=<JDK 21> node mobile/scripts/test-icons-device.mjs`. This builds an Android framework instrumentation probe with the existing SDK/debug signing key, draws the installed app's real `AdaptiveIconDrawable`, checks the white ring diameter, and removes the temporary test runner. It does not remove or reset the app. On the Samsung S26 the old mark occupied 98.1% of the icon width; with the native inset it occupies 67.6%, within the 1.5 percentage point tolerance of the iOS export's 68.5%.

`@capacitor/assets` 4.0.0 (MIT, Node >=20.9, no peer dependencies) was inspected as the official generator candidate. Its full-control foreground path still generates legacy-density bitmaps (48dp instead of 108dp; upstream issue #655), while logo mode also generates unrelated splash resources. This fix keeps the existing `@resvg/resvg-js` renderer and uses the platform's `InsetDrawable` directly; it adds no alternate image pipeline or dependency.

Run `npm --prefix mobile run test:android-release` with the locked Ruby bundle. Tests cover invalid version identity, the atomic review guard, Ruby syntax and both lanes against the actual locked Supply option schema. Release labels use Supply’s `version_name` option; unsupported options fail locally before a cloud upload is attempted. Also run the project lint/type checks/tests/build. A successful configuration test or local signed AAB is not live pipeline acceptance.

Live acceptance requires a real GitHub Actions run, exact AAB identity/signature receipts, a Google Play receipt for the exact version code and track, and installation through the testing channel. Report lifecycle states separately: a draft, a version waiting for review, an active internal release and a public production release are different outcomes. The current Play Console account requires at least 12 opted-in closed testers continuously for 14 days before applying for production access; internal testing does not satisfy that gate. Therefore immediate public production launch is not available; do not simulate testers or describe an internal release as publicly listed.

## Commit permission diagnosis

For a draft app, store-presence permission alone did not allow committing listing changes. A no-op edit and a write of the unchanged internal track both committed successfully under the same workload identity; an English listing update failed `edits.validate` with HTTP 403 `PERMISSION_DENIED`. Granting only app-scoped `CAN_MANAGE_DRAFT_APPS` changed the identical listing validation and commit to success. No administrator, financial or account-wide access was added.

Live comparisons: [track succeeds](https://github.com/panghuli-studio/googleFi-monitor/actions/runs/47877496693), [listing denied](https://github.com/panghuli-studio/googleFi-monitor/actions/runs/47877508699), [same listing succeeds after the grant](https://github.com/panghuli-studio/googleFi-monitor/actions/runs/47878477594), [Chinese listing succeeds](https://github.com/panghuli-studio/googleFi-monitor/actions/runs/47878487982). This is an API authorization failure, not a policy-review rejection or the closed-testing eligibility gate.
