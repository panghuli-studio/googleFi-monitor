# Google Play release automation: feasibility and verification

Checked on 2026-12-07. This is an implementation assessment, not a claim that
Google Play upload or publication has been accepted. The authenticated Console
was inspected read-only. No application, Cloud resource, signing identity for
production, store listing, upload, review submission or public release was created.

## Decision and evidence boundary

A Google Play pipeline is feasible without maintaining another product UI.
Continue using the shared Next.js export in Capacitor; Android adds its own
packaging, signing, store configuration and release lifecycle. The leading path
for implementation validation is GitHub Actions + the generated Gradle wrapper +
the project's existing Fastlane installation. It is not yet an end-to-end verified
production recommendation: app creation, upload credentials, first upload and
Play installation remain prerequisites for that decision.

Local evidence:

| Check | Result and limit |
|---|---|
| Existing Google Play developer account | A personal developer account exists; contact email and phone display verified indicators. The policy page says no account issues were found. No apps are listed. Registration date, device verification and production access were not established. |
| Shared UI | The current Next.js static export built successfully and was copied into a freshly generated Capacitor 9.0.0 Android project. No product UI code was rewritten. |
| Toolchain | JDK 21.0.2, Gradle wrapper 9.8.2, AGP 9.4.1, compile/target SDK 37, minimum SDK 26. Existing build-tools selection uses `mobile/scripts/android-preview.gradle`. |
| Release packaging | `:app:bundleRelease` succeeded in approximately 33 seconds, with 79 tasks executed. Its original AAB is unsigned because no release signing configuration exists. |
| Bundle structure | Google bundletool 1.18.3 validated the signed probe and decoded the manifest; package identity, version code/name and SDK levels were read from the artifact. |
| Isolated signing probe | A copy was signed with a disposable one-day research certificate. `jarsigner -verify` accepted the signature, with expected self-signed/no-timestamp warnings. This is not a production upload key. |
| Actual package identity | The generated project uses the preview identifier and default version code/name, not the intended store identity. These must be explicit release inputs before upload. |
| Existing Google API SDK | Loaded `google-apis-androidpublisher_v3` 0.111.0 accepts `changes_in_review_behavior` on `commit_edit` and implements `list_application_track_releases`. Method availability is not authenticated Play access. |
| Current Cloud selection | The currently selected Cloud project does not list the Play Developer API among enabled services. Other projects were not exhaustively searched. This does not prove no valid configuration exists elsewhere. |

The build probe used this existing Gradle entry point from the generated Android
directory, with the local SDK path in the ignored `local.properties`:

```sh
./gradlew :app:bundleRelease --console=plain \
  --init-script ../scripts/android-preview.gradle
```

Evidence and disposable outputs are ignored under `.scratch/`. They contain no
production signing credentials and must not be uploaded as the first store build.
Android device installation and UI acceptance were not performed in this probe.

## Candidate comparison

| Candidate | Verified fit | Maintenance and remaining uncertainty |
|---|---|---|
| GitHub Actions + Gradle + Fastlane supply 2.242.0 | Reuses the existing release orchestration and standard Capacitor Gradle project. Local release bundle generation succeeded. Supply supports AAB, localized listings, images and track promotion. | MIT; existing project lockfile already includes Fastlane. A small integration is still needed for Google's current review-protection parameter. Upload permission and real internal-track delivery are unverified. |
| Gradle Play Publisher 4.1.2 | Can integrate into an Android Gradle project and supports application-default credentials. | MIT, but its tagged README explicitly says maintenance mode. This project has not tested the plugin against AGP 9.4.1/Gradle 9.8.2. It adds a second release configuration alongside Fastlane. |
| EAS Submit / EAS Workflows | Can submit an externally built AAB, so using Capacitor does not itself require a UI migration. | The CLI is MIT, but the service adds another account and credential-management path. This project's native build and submission have not been verified on EAS. No paid service was activated. |
| Direct Google API | Appropriate for specific lifecycle or safety controls omitted by the chosen tool. | Reuse the installed official SDK rather than rebuilding upload or authentication clients. A custom full publisher is unnecessary. |

Sources: [Fastlane supply](https://docs.fastlane.tools/actions/upload_to_play_store/),
[Fastlane 2.242.0 source](https://github.com/fastlane/fastlane/tree/2.242.0/supply),
[Fastlane license](https://github.com/fastlane/fastlane/blob/2.242.0/LICENSE),
[GPP 4.1.2 README and maintenance policy](https://github.com/Triple-T/gradle-play-publisher/blob/4.1.2/README.md),
[Expo Android submission](https://docs.expo.dev/submit/android/),
[EAS CLI license](https://github.com/expo/eas-cli/blob/main/LICENSE).

## Authentication, signing and least privilege

Google Cloud must enable the Play Developer API; the publishing identity must
also receive the required Play Console application/track permissions. Cloud IAM
permission alone does not grant Play publishing access. The old requirement to
link a Cloud project to the developer account no longer applies.
[Google setup](https://developers.google.com/android-publisher/getting_started).

Prefer validating GitHub OpenID Connect (OIDC) through Workload Identity
Federation (WIF), impersonating a service account granted access to the intended
Play app. Restrict the federation condition to the repository and trusted release
branch/environment. `google-github-actions/auth` can supply application-default
credentials, and the installed Fastlane source accepts `external_account` as well
as ADC. This removes the need to export a long-lived service-account private key,
provided the actual federation-to-Play chain passes a read-only test. No such
identity or trust policy was created during research.
[Google authentication action](https://github.com/google-github-actions/auth),
[Fastlane authentication implementation](https://github.com/fastlane/fastlane/blob/2.242.0/supply/lib/supply/client.rb).

An upload keystore is separate from API credentials. Play App Signing distributes
apps using the app-signing key; CI signs the bundle with the registered upload
key. Configure and back up the real upload key only after the package identity
and ownership are agreed. Store its private material in CI Secrets and restore it
into private temporary files. Do not reuse a disposable probe certificate or an
Android debug certificate.
[Android signing](https://developer.android.com/studio/publish/app-signing).

## First release and personal-account requirements

Creating the app record and completing owner declarations remain separate from
ordinary binary updates. The reviewed Console has no application record yet.
A successful account login is not proof of production publishing eligibility.

First-bundle automation needs an actual test after app creation: Google's Edits
guide and Fastlane/GPP documentation still describe a prior Console upload,
while Expo's Android Submit page, updated November 2, 2026, describes an initial
internal release from `eas submit` after the app record and service-account access
exist. These sources conflict; this assessment does not resolve the conflict by
assuming either tool path works for a fresh app. No first upload was attempted.
[Google Edits guide](https://developers.google.com/android-publisher/edits),
[Fastlane prerequisites](https://docs.fastlane.tools/actions/upload_to_play_store/),
[Expo first submission](https://docs.expo.dev/submit/android/#first-time-submission).

For personal accounts created after November 13, 2023, Google requires at least
12 testers continuously opted into closed testing for the preceding 14 days
before applying for production access. Internal testing does not replace that
requirement. The account creation date was not verified, so applicability to this
account remains conditional.
[Personal-account testing requirements](https://support.google.com/googleplay/android-developer/answer/14151465?hl=en).

Some personal-account onboarding also requires the owner to verify access to a
physical, non-rooted Android 10+ device using the Play Console app. Neither an
iPhone nor an emulator substitutes for that check. The reviewed homepage did not
show this task; that observation alone does not establish historical completion.
[Device verification](https://support.google.com/googleplay/android-developer/answer/14316361?hl=en).

If Android will also use paid download, decide this before configuring the first
release. An app already offered free cannot simply switch to paid under the same
package. Merchant/payment eligibility and prices need explicit verification;
there was no change to account type, trader status or payment settings.
[Google pricing rules](https://support.google.com/googleplay/android-developer/answer/6334373?hl=en).

## Release safety and success criteria

Use separate `status`, `build`, `internal`, `closed`, `promote` and `production`
operations, with explicit package name, version name/code, artifact checksum and
track. Promote the already tested version code rather than rebuilding it.
Serialize writes by package name; Console edits and another API edit can
invalidate an in-flight publishing edit.
[Google edit transactions](https://developers.google.com/android-publisher/edits).

The current commit API defaults to `CANCEL_IN_REVIEW_AND_SUBMIT` for
`changesInReviewBehavior`. It can cancel work already under review. Set
`ERROR_IF_IN_REVIEW` for normal updates and cover the behavior with a regression
test. Fastlane 2.242.0's `commit_current_edit!` does not pass this parameter,
although its installed Google SDK supports it. Keep the mature uploader and add
only the missing explicit integration; a read-then-write check alone is not an
atomic substitute.
[Google commit semantics](https://developers.google.com/android-publisher/api-ref/rest/v3/edits/commit),
[Installed-version Fastlane source](https://github.com/fastlane/fastlane/blob/2.242.0/supply/lib/supply/client.rb).

Do not silently convert a failed submission to “saved but not sent for review.”
Fastlane's `rescue_changes_not_sent_for_review` defaults to true; an implementation
must explicitly decide this behavior and accurately report any unsubmitted state.
[Fastlane options](https://github.com/fastlane/fastlane/blob/2.242.0/supply/lib/supply/options.rb).

After writes, query the exact release lifecycle and artifact version code.
`applications.tracks.releases.list` distinguishes draft, not sent, in review,
approved but unpublished, rejected and published. A track's `completed` label or
successful uploader exit does not alone prove public availability.
[Release lifecycle API](https://developers.google.com/android-publisher/api-ref/rest/v3/applications.tracks.releases/list).

Managed publishing adds a distinct approval-to-publication step. Its suitability
for the first release and an API equivalent for the final Console publication
operation have not been verified here; do not promise a fully unattended final
publication while enabling that setting.
[Managed publishing](https://support.google.com/googleplay/android-developer/answer/9859654?hl=en).

## Store information and platform compatibility

Version localized store descriptions, changelogs and screenshots. Separately
verify app access instructions, privacy policy, data safety, content rating,
audience, advertising and permission declarations. Data Safety already has an
API accepting the approved CSV answers; this does not establish API coverage for
all other policy forms. Real-user declarations require confirmed facts rather
than guesses from the absence of advertising.
[Data Safety API](https://developers.google.com/android-publisher/api-ref/rest/v3/applications/dataSafety).

The current published target requirement for ordinary new apps/updates is API 36;
check it again at implementation time. This probe targeted API 37. Inspect actual
native libraries for 16 KB compatibility when producing the store artifact; the
fact that the UI uses WebView does not prove that every dependency is compatible.
[Target API policy](https://support.google.com/googleplay/android-developer/answer/11926878?hl=en),
[16 KB support](https://developer.android.com/guide/practices/page-sizes).

## Implementation gates

1. Confirm the intended store package, app name, paid-download strategy and
   applicable account/device/testing requirements. Create the app only with
   explicit authorization for that external action.
2. Add reproducible store preparation, explicit versions and real upload-key
   handling to the existing Android packaging. Validate the AAB and install a
   corresponding APK on Android; check server connection, login, shared dashboard,
   contacts and the read-only hosting requirement.
3. Configure the authorized Cloud/Play identity, then verify read-only access
   before any upload. Validate first-upload behavior against the actual app.
4. Run one actual CI build, signing, internal upload, lifecycle readback and Play
   installation before calling the publishing pipeline operational.
5. Satisfy any closed-testing requirement, obtain production access, then test the
   authorized production promotion separately. Google review and user approval
   remain distinct gates.

Until these gates pass, the established result is local Android packaging and
signature feasibility plus a source-backed implementation plan, not store release
acceptance or a promise that the entire first launch needs no Console work.
