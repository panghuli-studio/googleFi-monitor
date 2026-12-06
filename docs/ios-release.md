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
release workflow. CI can later run the same lanes on a macOS runner with an
ephemeral signing keychain and separately provisioned signing credentials. That
CI signing/upload path is not configured or verified by this change.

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
- `archive` creates a signed IPA with an explicit version and build number.
- `upload` verifies the IPA's bundle ID, version and build number before upload,
  waits for processing, and does not submit or distribute to external testers.
- `release` runs archive, upload and status. It does not submit for App Review.
- `metadata` syncs the tracked descriptions and external screenshot directory to
  an existing editable version. It does not upload a binary or submit for review.
- `submit` selects the exact valid, unexpired build, then submits for App Review.
  By default approval leaves it pending manual release. Set
  `ASC_AUTOMATIC_RELEASE=true` only when automatic public release is intended.

Create the next App Store version before `metadata` or `submit`. Both refuse
missing, submitted, approved and live versions; they do not withdraw an active
review. Uploading a new TestFlight build can remain independent of review.
The already submitted 1.0.0 release's existing automatic-release setting is not
changed by any read-only acceptance test.

## Metadata and screenshots

The repository's `mobile/fastlane/metadata/en-US` and `zh-Hans` are the source of
truth for public copy. Supply screenshots under the same locale names:

```text
screenshots/
  en-US/01-iphone.png
  en-US/02-ipad.png
  zh-Hans/01-iphone.png
  zh-Hans/02-ipad.png
```

Deliver assigns the locale from the directory and device class from actual pixel
dimensions, not from translated text or the basename. Use genuine simulator or
device captures from the isolated fictional-data server. Check the current Apple
screenshot requirements before each release; do not resize another device's UI to
pretend it was captured there. Keep screenshot binaries outside Git and supply the
path explicitly. Existing screenshots are not deleted automatically; an intentional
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

On 2026-12-06 the tracked `status` lane authenticated successfully, read version
1.0.0 as `WAITING_FOR_REVIEW` and build 1 as `VALID`. The `metadata` lane refused
that same version before calling Deliver. The installed Deliver classifier also
recognized the eight existing English/Chinese simulator screenshots as the
appropriate iPhone and iPad display types. No new binary was uploaded, review
withdrawn or store metadata changed during these acceptance checks.
