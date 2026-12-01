# Fi Monitor Spike

Local verification of Google Fi page collection, card types and usage parsing; not a complete monitoring product. Building the parser needs Node.js 26; running it needs Chrome 144 or later.

## Build and load

From the repository root:

```bash
node extension-spike/build.mjs
```

In Chrome, enable Developer mode at `chrome://extensions` and load the unpacked `extension-spike/` directory. After changing the background script or regenerating `parser.js`, reload the extension on the extensions page and close and reopen the popup.

Set the Google account index `authuser` in the popup; the browser's second account is usually `1`, but go by the actual sign-in result. 「立即采集」 (Collect now) and scheduled collection read the account page once and do not need an open Fi tab or DevTools.

## Raw samples and diagnostics

「下载最近一次页面 HTML」 (Download latest page HTML) saves the most recently received page locally, including when parsing failed. 「下载本机 Fi 数据响应」 (Download local Fi data responses) downloads Fi account responses recorded through DevTools: open DevTools on the Fi account page first, then reload or view the usage page. This response sampling is an optional diagnostic and not part of background collection.

HTML and responses may contain personal information and stay on the local machine. Anonymize them before adding them as test fixtures; never commit downloaded files directly. The generated `parser.js` is not edited by hand or committed.

## Current limits

The parser supports the old chart structure and raw daily usage records with account and device identifiers, and fails explicitly when the structure or billing period is inconsistent. The user confirmed that missing detail means no usage: when a new card explicitly shows zero and another card on the same account provides a verified billing period, it is recorded as zero for that period; non-zero gaps or a missing verifiable billing period still fail. The full extension has moved to `extension/`; this directory is for diagnostics only.

Parsing of two-card samples and the regression test for a new card without detail pass. A full live run on the current three-card account, and scheduled recovery after fully quitting and reopening Chrome, have not been tested yet. See the [extension field test notes](../docs/extension-spike-findings.md) for evidence.
