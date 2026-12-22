# iOS release automation

## Current implementation

This is a verified extension of the project's existing Fastlane tooling, not a
completed comparative selection. ASC CLI and Expo's native-app EAS workflow are
also credible candidates. See [release-tool comparison](ios-release-tool-comparison.md)
for their capabilities and the remaining project-level verification.

Use Fastlane 2.242.0 (MIT), the existing Xcode archive, and the official App Store
Connect API. It is a build-time dependency; Capacitor and the shared web UI do not
change. The current RubyGems release and the installed version were checked on
2026-12-06. `pilot` handles binary/TestFlight upload; `deliver` handles localized
metadata, screenshots and review submission. Do not implement a second upload
client or depend on browser sessions.

Xcode Cloud is a supported alternative for building and TestFlight distribution,
but does not remove the need to manage store metadata. Moving this generated
Capacitor project to another build service is unnecessary for the current local
release workflow. The `iOS release` GitHub Actions workflow runs the same lanes on a hosted macOS
runner with a temporary signing keychain and encrypted repository secrets.
See the CI commands below and the acceptance section for verified stages.

Sources:

- [Fastlane API authentication](https://docs.fastlane.tools/app-store-connect-api/)
- [Individual and team key parameters](https://docs.fastlane.tools/actions/app_store_connect_api_key/)
- [Deliver](https://docs.fastlane.tools/actions/deliver/)
- [Fastlane on GitHub Actions](https://docs.fastlane.tools/best-practices/continuous-integration/github/)
- [Xcode Cloud](https://developer.apple.com/documentation/xcode/configuring-your-first-xcode-cloud-workflow)

## Authentication

Supply credentials through the process environment or a private, untracked local
environment file. Never put a `.p8`, JWT, Apple password, review contact, or signing
certificate into Git, app resources, command arguments containing key contents,
or public build artifacts. Base64 is an encoding, not encryption.
The private key file must exclude group/other access (`chmod 600 /protected/AuthKey.p8`);
both the release configuration and ASC CLI refuse a permissive key file.

For local use, copy `mobile/fastlane/.env.example` to `.env.default` in the same
directory, fill in the values, and make that private file readable only by its
owner. Fastlane loads it automatically; it is ignored by Git. Do not put default
version/build numbers there, since each release must select its own identity.

```sh
export ASC_API_KEY_TYPE=team
export ASC_API_KEY_ID='<key-id>'
export ASC_API_ISSUER_ID='<issuer-id>'
export ASC_API_KEY_PATH='/protected/AuthKey.p8'
```

A team key needs its issuer ID. An individual key must instead use
`ASC_API_KEY_TYPE=individual` and omit `ASC_API_ISSUER_ID`; it cannot manage signing
certificates/profiles. Both use the same Fastlane adapter. An explicit key type
prevents accidentally treating an incompletely configured team key as individual.
The key's Apple role must allow the requested operation. Use a dedicated release
key with the required role when provisioning a new automation identity.

The existing team key was verified by reading this app and its review state via
Fastlane's Spaceship API. Using that same key without the issuer returned 401;
supplying the issuer returned the app and `WAITING_FOR_REVIEW`. This demonstrated
a configuration error, not an expired key.

Install with `bundle install` in `mobile/`, then use `bundle exec fastlane` so the
lockfile selects the tool version. Signed builds also need this Mac's distribution
certificate and profile; an API key does not replace the signing private key.

## Commands

Run from `mobile/` after exporting the credential variables:

```sh
bundle exec fastlane ios status

DEVELOPMENT_TEAM='<team-id>' IOS_VERSION=1.0.1 IOS_BUILD_NUMBER=2 \
  bundle exec fastlane ios release

IOS_VERSION=1.0.1 ASC_SCREENSHOTS_PATH='/protected/screenshots' \
  bundle exec fastlane ios metadata

IOS_VERSION=1.0.1 IOS_BUILD_NUMBER=2 bundle exec fastlane ios submit
```

- `status` reads app/build status without changing Apple records.
- `testflight_status` checks the exact version/build and the existing user's internal-testing eligibility. `testflight_invite` adds that user to the private `Owner device acceptance` group, assigns only the selected build, and reads both assignments back. These lanes reuse the locked Fastlane Spaceship client; they do not upload another build or change App Review or account roles. The group refuses additional testers and automatic access to future builds.
- `archive` creates a signed IPA with an explicit version and build number.
- `upload` verifies the IPA's bundle ID, version and build number before upload,
  waits for processing, and does not submit or distribute to external testers.
- `release` runs archive, upload and status. It does not submit for App Review.
- `metadata` syncs the tracked descriptions and external screenshot directory to
  an existing editable version. It does not upload a binary or submit for review.
- `submit` selects the exact valid, unexpired build, then submits for App Review.
  By default approval leaves it pending manual release. Set
  `ASC_AUTOMATIC_RELEASE=true` only when automatic public release is intended.

`prepare_version` can create a new store version after verifying the exact valid
build. It refuses another draft or active review instead of renaming it. Direct
`metadata` and `submit` require the intended version to exist. Both refuse missing, submitted, approved and live versions; they do not withdraw an active
review. Uploading a new TestFlight build can remain independent of review.
The already submitted 1.0.0 release's existing automatic-release setting is not
changed by any read-only acceptance test.

### Internal TestFlight invitations

Save the owner's selected email as the repository secret `TESTFLIGHT_TESTER_EMAIL`
using `gh secret set` with private stdin. Keep it out of workflow inputs, source
files and public artifacts. Select the existing version and build explicitly:

```sh
gh workflow run ios-release.yml --ref main -f stage=testflight_status -f version=1.0.0 -f build_number=7
gh workflow run ios-release.yml --ref main -f stage=testflight_invite -f version=1.0.0 -f build_number=7
```

The account must already be an eligible App Store Connect user with access to this
app. The workflow never creates an administrator or enables a public invitation
link. Re-running the invitation stage reuses existing assignments. The owner
accepts Apple's invitation in TestFlight before physical-device acceptance.

## Metadata and screenshots

The repository's `mobile/fastlane/metadata/en-US` and `zh-Hans` are the source of
truth for public copy. Supply screenshots under the same locale names:

```text
docs/store/ios/
  en-US/01-iphone.png
  en-US/02-ipad.png
  zh-Hans/01-iphone.png
  zh-Hans/02-ipad.png
```

Deliver assigns the locale from the directory and device class from actual pixel
dimensions, not from translated text or the basename. Use genuine simulator or
device captures from the isolated fictional-data server. Check the current Apple
screenshot requirements before each release; do not resize another device's UI to
pretend it was captured there. Archive reviewed screenshot binaries in
`docs/store/ios/`, with provenance and checksums in `manifest.json`; supply
`ASC_SCREENSHOTS_PATH` explicitly when uploading. The [screenshot index](screenshots/README.md)
distinguishes submitted assets from newly generated candidates. Existing screenshots
are not deleted automatically; an intentional
replacement is a separate reviewed operation. Do not enable the beta screenshot
sync option for this workflow.

Review notes and contact details remain in App Store Connect, separate from public
metadata. Verify that they are present before submitting. Legal agreements, tax
certifications and privacy declarations are not silently accepted by these lanes.

## Acceptance and boundaries

```sh
npm --prefix mobile run test:release
```

The release configuration tests cover missing team issuers, individual-key issuer
misconfiguration, missing release identities, review-state refusal, invalid and
expired builds, and Ruby syntax. CI runs these tests without Apple credentials.

Live acceptance must also run `ios status` with the intended key. Test refusal of
`ios metadata` against the submitted version before any mutation, then verify the
Apple version still has its previous state. Uploading a future build, mutating an
editable version's metadata/screenshots and actual review submission require a
new release; read-only authentication does not establish that those writes passed.

Record the actual tagged Actions run and Apple build IDs in the implementation
PR, including the original review state before and after acceptance. Cloud
upload, processing, metadata writes, submission and public availability are
separate results. See [the CI implementation PR](https://github.com/panghuli-studio/googleFi-monitor/pull/247)
for this workflow's live verification evidence.


## GitHub Actions release

Workflow: `.github/workflows/ios-release.yml`. It uses a hosted `xcode-27` runner,
Xcode 27.2, Ruby 3.4 and the locked Fastlane version. Release jobs share a single
non-cancelling concurrency group. Pull requests never run signing or publishing.

Provision credentials once from the signing Mac, with its private Fastlane env
file loaded and an authenticated `gh` CLI:

```sh
cd mobile
IOS_CERTIFICATE_ID='<existing-distribution-certificate-id>' \
  bundle exec fastlane ios configure_ci
```

The lane exports only the selected keychain identity, verifies its fingerprint,
obtains an App Store profile for this app and uploads secrets through stdin.
macOS may require the account holder to approve private-key export. It does not
create/revoke distribution certificates. Sigh does not enumerate unrelated local
identities: the explicitly selected exported certificate is verified separately.
Apple's certificate download hosts may be unavailable from a local network;
the build still needs the relevant Apple trust chain and valid signing material.

Secrets: `ASC_API_KEY_ID`, `ASC_API_ISSUER_ID`, `ASC_API_KEY_BASE64`,
`IOS_DEVELOPMENT_TEAM`, `IOS_CERTIFICATE_BASE64`, `IOS_CERTIFICATE_PASSWORD`,
`IOS_PROFILE_BASE64`, `ASC_REVIEW_DETAILS_JSON`. The last value is copied from
existing Apple review details, never committed as public metadata. Review/demo
credentials must remain current and the isolated demo service must stay available.

Local exports live under ignored `.scratch/ios-ci-secrets/` (directory `0700`,
private files `0600`). If export succeeded but later provisioning failed,
`IOS_CI_REUSE_EXPORT=1` reuses the exported identity after fingerprint verification.
For certificate renewal run without that flag on the signing Mac. Retain these
files only in protected storage; delete temporary exports after successful setup.

Read current Apple state:

```sh
gh workflow run ios-release.yml --ref main -f stage=status
```

Build and upload a new TestFlight build, without changing a review:

```sh
gh workflow run ios-release.yml --ref main \
  -f stage=testflight -f version=1.0.1 -f build_number=2
```

A pushed tag such as `ios/v1.0.1+2` triggers the same TestFlight-only path; the tag
must identify the reviewed commit. It does not submit for App Review.
The workflow validates the selected iOS SDK before building, and the uploaded IPA's
`DTSDKName` must be iOS 27 or later. This adopts the April 2027 requirement in
Apple's `ITMS-90725` warning without raising the app's deployment target. The image's
installed versions are listed in [the runner inventory](https://github.com/actions/runner-images/blob/main/images/macos/xcode-27-arm64-Readme.md).
Build numbers must increase, including across marketing versions. Rerunning a
successful upload with the same number fails before building/uploading again.
After a processing timeout, query Apple before choosing another number: upload
may have succeeded while processing remained incomplete.

For one complete release, after explicitly authorizing that version/build:

```sh
gh workflow run ios-release.yml --ref main \
  -f stage=full -f version=1.0.1 -f build_number=3 \
  -f notes_en='Describe the changes in this version.' \
  -f notes_zh='填写本次更新内容。' \
  -f automatic_release=true
```

`full` first refuses protected store versions, then runs project checks,
archive/signing, upload/processing, version preparation, review-detail sync,
localized metadata sync and review submission. `automatic_release=true` asks
Apple to publish after approval; the default is manual release after approval.
For an approved version awaiting manual publication, use `stage=publish` with
the exact version and approved build number; it refuses all other review states.
For an already uploaded valid build, use `stage=appstore` with the same version,
build and release notes; it skips rebuilding/uploading. Local equivalent:
`bundle exec fastlane ios publish_all` or `ios publish_store` with the same env.

Existing screenshots, pricing, territories, privacy declarations and legal
agreements are retained. Updating them is separate from an ordinary binary update;
the pipeline does not silently change business or legal declarations. To replace
screenshots deliberately, run the `metadata` lane with `ASC_SCREENSHOTS_PATH`.
The workflow does not accept remote screenshot URLs or execute arbitrary shell
inputs. Release notes are passed as environment values to temporary metadata.
The temporary upload root contains `en-US/` and `zh-Hans/` directly; the release
regression test executes the Fastfile copy operation and verifies both locale files
before writing release notes.

On CI, credentials are decoded to private temporary files; Fastlane creates a
temporary keychain and imports the existing certificate/profile. No signing assets
are generated on the runner. Cleanup always removes decoded credentials and the
keychain. Signed IPA artifacts are retained for seven days; private keys,
review details and the certificate export are not uploaded as artifacts.

Each status query records the source commit, Apple version/build IDs and states
in the Actions job summary. A successful Actions run proves only its selected stage. Apple review approval,
legal/tax/bank processing, demo-server uptime and signing renewal remain external
requirements. Do not withdraw an active review to test the submission path.


## Rejected-version resubmission without browser interaction

The ordinary `appstore` stage uses Fastlane. A rejected version can still belong
to a submission in `UNRESOLVED_ISSUES`, which Fastlane 2.242.0 refuses as already
in progress. Use `stage=resubmit` with the exact `review_submission_id`, version,
build number and localized notes. This stage retains the existing submission,
checks that its only item is the intended app version, selects the explicit
VALID build, resolves that rejected item and submits it again. It never cancels
an active review or modifies other review items.

Fastlane remains the release orchestrator. The resubmission commands use
[ASC CLI](https://github.com/rorkai/App-Store-Connect-CLI) 7.14.0 (MIT), downloaded
into `.scratch/` with pinned SHA-256 checksums by `mobile/scripts/asc-cli.mjs`.
This avoids global installation and reuses the existing team API key. The final
receipt requires Apple to report `WAITING_FOR_REVIEW` or `IN_REVIEW` with the
exact selected build; uploading or completing the job alone is insufficient.

Resolution Center messages are a separate capability. ASC CLI provides
`web review reply --app APP_ID --thread-id THREAD_ID --body-file FILE --confirm`
using an Apple web session rather than the public JWT API. This does not require
browser clicking, but initially authenticating that session requires the account
holder's password and two-factor verification. No browser cookies are extracted.
The CLI does not support message attachment writes; upload review attachments to
the version's App Review Information through the public API instead and reference
them in review notes and the reply. A session can expire; it must never be reported
as permanent unattended access.


For review evidence, put only the intended files in a private ignored directory,
set `ASC_REVIEW_ATTACHMENTS_PATH`, and run `bundle exec fastlane ios review_attachments`
with the explicit `IOS_VERSION`. The lane uses Fastlane's public-API uploader,
skips matching filename/checksum attachments, and requires `COMPLETE` delivery.
It does not upload that directory to a public host or as a GitHub build artifact.

For a message, first initialize the CLI's Apple web session securely:

```sh
node mobile/scripts/asc-cli.mjs web auth login
```

The password and two-factor code are entered only at the tool's secure prompt.
After the account holder has authorized the exact reply, set `ASC_CLI_PATH` to
the path returned by `node mobile/scripts/asc-cli.mjs --install`,
`ASC_REVIEW_THREAD_ID` and `ASC_REVIEW_REPLY_PATH`, then run
`bundle exec fastlane ios review_reply`. The mature CLI validates app/thread
ownership, refuses an existing unsent draft, sends once and re-reads the message.
Do not automatically retry an uncertain send. This local API entry point is
separate from cloud build jobs so Apple Account sessions and message bodies are
not copied into ordinary CI logs or credentials. Initialization and renewal of
this session have not been verified for this project; public-API resubmission and
review-attachment access do not prove the web-session login works.
