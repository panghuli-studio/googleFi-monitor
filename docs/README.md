# Documentation index

See the root [README](../README.md) for the project overview and installation, and [AGENTS.md](../AGENTS.md) for development conventions.

## Current

| Document | Contents |
|---|---|
| [architecture.md](architecture.md) | Data source and parsing, usage accounting, rules, contacts and Telegram, in-page sign-in, local extension |
| [operations.md](operations.md) | Self-hosted server: deployment, configuration, sign-in, backup and restore, monitoring, commands and API |
| [extension-ui.md](extension-ui.md) | Extension UI and API, connecting to a self-hosted server, test and production builds |
| [../extension/README.md](../extension/README.md) | Extension build, local data and verification |
| [../mobile/README.md](../mobile/README.md) | Local Capacitor experiment, fictional data, native builds and limitations |
| [../site/README.md](../site/README.md) | Public landing page and privacy page: source, build, browser checks and publication |
| [ios-release.md](ios-release.md) | iOS cloud signing, TestFlight, localized metadata, review submission and approved-version publication |
| [android-release-research.md](android-release-research.md) | Google Play automation feasibility, local Android build evidence, API safety and remaining release gates |
| [ios-release-tool-comparison.md](ios-release-tool-comparison.md) | Fastlane, ASC CLI and EAS capabilities and verification boundaries |
| [ci.md](ci.md) | CI workflows and runners |
| [capture.md](capture.md) | Capture workflow: scenes, dispatch, artifact and manifest contract, PR evidence |
| [../DESIGN.md](../DESIGN.md), [design/README.md](design/README.md) | Design tokens, UI change process |
| [design/COMPONENTS.md](design/COMPONENTS.md), [design/deviations.md](design/deviations.md) | Component mapping, intentional deviations from the mockups |
| [../CHROMEWEBSTORE.md](../CHROMEWEBSTORE.md) | Store listing, permission justifications, data disclosure, submission checklist |
| [store/privacy.md](store/privacy.md) | Privacy policy (the web `/privacy` page and the image build read this file; do not move it) |
| [store/reviewer-instructions.md](store/reviewer-instructions.md) | Store review instructions |

The mockups in `design/mockups/` are static HTML: `extension/` (popup, settings page, alerts, web app main screen), `hosted/ext.html` (reference for the extension settings page), `selfhost/` (web sign-in, guided Google Fi sign-in).

## History and retired content

Kept for reference, no longer updated.

| Document | Contents |
|---|---|
| [hosting.md](hosting.md) | Design and decisions from the official hosting period |
| [extension-spike-findings.md](extension-spike-findings.md), [../extension-spike/README.md](../extension-spike/README.md) | Early field tests and sampling tool |
| [records/](records/) | Troubleshooting evidence |
