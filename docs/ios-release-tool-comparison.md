# iOS release tooling comparison

Evidence checked on 2026-12-06. Skill instructions, execution tools and hosted
build services are separate layers; the three options below are not necessarily
exclusive. No service migration or public release is authorized by this research.

## What the previous conclusion established

The existing Fastlane 2.242.0 path can authenticate to the actual App Store Connect
record, classify this project's screenshots and refuse modification of a submitted
version. That makes it a working implementation baseline. It does not establish
that it is the best of all available release workflows. The initial comparison
omitted ASC CLI and Expo's explicit native-app support and therefore did not
justify that broader claim.

## Candidates

| Option | Owner and license | Documented capabilities | Project-level evidence |
| --- | --- | --- | --- |
| ASC CLI + ASC CLI Skills | Community-maintained `rorkai/App-Store-Connect-CLI` and `app-store-connect-cli-skills`; both MIT, not Apple products | JSON-first reads; Xcode build/archive/export; signing; TestFlight upload; metadata/screenshot management; readiness validation; release staging/publishing; repository-local workflow graphs, dry runs and resume | Verified release checksum and executed 7.14.0 on this Mac. The same team key read actual version 1.0.0 as WAITING_FOR_REVIEW and build 1 as VALID. A read-only workflow passed validation and dry-run. No signed build/upload or remote write was tested. |
| Expo Skills + EAS | Expo-maintained skills/CLI, MIT; EAS cloud execution is a separate hosted service | Native iOS builds without Expo or React Native runtime, signing, upload and CI orchestration; metadata service is beta and does not currently upload screenshots | Official native-iOS instructions inspected. No EAS project was created and this Capacitor app was not built on EAS. |
| Fastlane | Fastlane community, MIT | Xcode builds, signing, TestFlight upload, localized metadata/screenshots and App Review submission | Existing signed archive/upload succeeded. Current API status, active-review refusal and screenshot display classification were tested. The new metadata/submission lanes have not performed a new release. |

## ASC CLI findings

The upstream CLI release inspected is 7.14.0, published 2026-12-06. The GitHub API
reported the project unarchived and receiving commits that day. Its repository has
a user-submitted wall of apps linking real App Store listings. These are maintenance
and reported-adoption signals, not an independent audit of production reliability.

`asc workflow` is an execution engine, not merely a prompt collection. It supports
versioned `.asc/workflow.json`, validation, preview, named outputs, conditions and
resuming eligible runs. `asc release stage --dry-run` can preview staging an explicit
build and copying metadata; `asc review submit` and `asc publish appstore` execute
submission workflows. It also documents local Xcode build/archive/export recipes.
It therefore overlaps substantially with the Fastlane code in PR #243 and must not
be dismissed as just a younger skill package.

Its canonical metadata layout is `app-info/` plus `version/<version>/` JSON files,
whereas our existing Deliver assets use locale directories of text files.
Screenshot and review-information operations also use separate command surfaces;
the metadata command alone does not cover them. Reusing ASC workflows is feasible
at the documented interface level, but must include testing that mapping rather
than merely replacing the executable name in the Fastlane commands.

Public API coverage still has boundaries. `asc validate --deep` uses a separate
Apple Account web session for checks such as App Privacy publication and agreements;
unverifiable checks are reported as such. This is not evidence that every legal,
tax or account operation can run unattended using an API key.

The CLI enables command telemetry by default. Any isolated evaluation here uses
the documented `ASC_TELEMETRY_DISABLED=1` setting. Downloaded executables must match
the publisher's release checksum; no global install, keychain registration or new
Apple API key is necessary for read-only evaluation with environment credentials.

The release executable's SHA-256 matched the published checksum. Its first
authenticated read refused the existing key's overly permissive file mode;
restricting the file to owner read/write resolved that local configuration error.
The Fastlane configuration now enforces the same restriction and has a regression
test for group/other-readable key files. Authenticated `versions list --include
build` then returned the expected version and build states without changing Apple
records. The CLI workflow validator and dry-run accepted a one-step read-only
version inspection graph. These results establish basic local/API compatibility,
not successful publication using ASC.

Sources:

- [CLI source and commands](https://github.com/rorkai/App-Store-Connect-CLI)
- [7.14.0 release](https://github.com/rorkai/App-Store-Connect-CLI/releases/tag/7.14.0)
- [Skills source](https://github.com/rorkai/app-store-connect-cli-skills)
- [Workflow skill](https://github.com/rorkai/app-store-connect-cli-skills/blob/main/skills/asc-workflow/SKILL.md)
- [Release flow skill](https://github.com/rorkai/app-store-connect-cli-skills/blob/main/skills/asc-release-flow/SKILL.md)
- [Reported app adoption](https://github.com/rorkai/App-Store-Connect-CLI/blob/main/docs/wall-of-apps.json)
- [Metadata format and scope](https://github.com/rorkai/App-Store-Connect-CLI/blob/main/website/src/content/docs/commands/metadata.mdx)

## Expo findings

The official native-iOS skill explicitly supports existing Swift/SwiftUI/UIKit
projects without adding Expo or React Native. A Capacitor-generated Xcode project
cannot be excluded solely because the app is not an Expo/RN app. Its generated
project preparation, JavaScript dependency installation and Xcode configuration
would still need validation on the selected EAS worker.

EAS Build and Workflows can handle cloud execution and credential preparation.
The service needs an Expo account/project and has plan quotas and usage costs,
independent of the CLI's MIT license. No paid service was enabled by this research.

EAS Submit uploads to App Store Connect/TestFlight; that alone is not final App
Review submission. Expo Metadata is beta, and its published capability table does
not include screenshot upload. Custom EAS steps may invoke another release tool;
that is composition of services, not proof that the default EAS release path covers
all our store operations.

Sources:

- [Official skills](https://github.com/expo/skills)
- [Native iOS release guide](https://github.com/expo/skills/blob/main/plugins/expo/skills/eas-app-stores/references/native-ios.md)
- [Build introduction](https://docs.expo.dev/build/introduction/)
- [Workflows](https://docs.expo.dev/eas/workflows/)
- [Store submission](https://docs.expo.dev/deploy/submit-to-app-stores/)
- [Metadata capabilities](https://docs.expo.dev/eas/metadata/)
- [Service pricing](https://expo.dev/pricing)

## Decision boundary

The verified baseline is still the existing Xcode/Fastlane path. A final selection
between ASC CLI and Fastlane for store operations requires equivalent read-only
and dry-run checks against this app, then controlled writes to a future editable
version. Choosing EAS for cloud builds additionally requires a project-specific
build/signing experiment. Neither the screenshot, documentation alone, stars nor
an untested YAML file establishes that compatibility.

Keep the already submitted 1.0.0 review unchanged. Do not run parallel mutations
from multiple release tools. Do not replace the app framework to choose a release
tool. PR #243 is a Fastlane baseline improvement, not evidence that this comparison
has selected a universal winner.
