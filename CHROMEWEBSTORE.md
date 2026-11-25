# Chrome Web Store Listing — Fi Monitor Spike

Last Updated: 2026-11-25

## Store Listing

Extension Name: Fi Monitor Spike

Short Description: 本机验证 Google Fi 账户页采集和解析。

Detailed Description: 仅用于本地实测，支持定时读取 Fi 页面、显示解析结果、下载本机原始样本。打开 Fi 页面的开发者工具后，可保存 Fi 账户数据响应以检查页面运行前后的差异。已用脱敏页面验证有原始明细的卡片解析；新增卡没有明细时明确失败，不作为生产监控。

Category: Developer Tools

Single Purpose: 验证 Google Fi 账户数据能否在本机浏览器中准确读取。

Primary Language: 中文

## Graphics & Assets

未准备商店图标和截图；仅加载未打包扩展，不发布。

## Permissions Justification

| Permission | Type | Justification |
|---|---|---|
| alarms | permissions | Schedule local account-page collection to test browser background timing. |
| storage | permissions | Keep local collection settings, results and user-requested diagnostic samples for download. |
| https://fi.google.com/* | host_permissions | Read the signed-in Google Fi account page to test usage parsing. No other host access is requested. |
| devtools_page | manifest entry | Observe completed Google Fi account batchexecute responses while DevTools is open. The implementation rejects other origins and paths before reading response bodies. This is a diagnostic capability, not production collection. |

## Privacy & Data Use

账户 HTML、Fi 数据响应可能含个人信息，仅保存在本机扩展存储及用户下载文件中，不上传。响应采样不保存请求头、响应头、Cookie 或请求正文，不调用 inspectedWindow.eval。解析失败仅显示错误，不再提取或显示原始页面关键词片段。

## Privacy Policy

未发布，无公开隐私政策。

## Distribution

仅本地未打包开发版本。

## Developer Info

发布者信息尚未准备。

## Version History

| Version | Date | Changes | Status |
|---|---|---|---|
| 0.0.1 | 2026-11-25 | 本机采集和 Fi 数据响应实测工具 | Draft |

## Review Notes

实测版本最低需要 Chrome 144，以使用内置 Temporal 日期 API。已验证有原始明细的两张卡的解析；最新页面中刚激活的第三张卡尚无用量记录，整轮仍失败。完整实时采集与浏览器重启后的定时恢复尚未完成验证，不具备商店发布条件。
