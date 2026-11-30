# 持续集成

`.github/workflows/ci.yml` 在 PR 和 main 推送时运行，`image.yml` 构建镜像。运行器按仓库可见性选择：私有时用组织的 Linux x64 自有运行器（标签 `self-hosted`、`Linux`、`X64`、`panghuli-lxd`），公开后用 GitHub 托管的 `ubuntu-latest`。公开仓库不能用自有运行器：任何人提交的 fork PR 都会在运行器上执行代码，组织设置也不允许公开仓库使用 Default 运行器组。

第一组验证 lint、类型、单测和网页/扩展构建；第二组安装 Chromium 并执行脱敏浏览器回归，不访问真实 Fi，也不发送外部消息。每组最长 30 分钟。浏览器组失败会使工作流失败，不允许通过 `continue-on-error` 忽略。

排查排队时，先检查标签、运行器在线状态及任务占用。若任务没有启动且提示 Actions 预算，应核对 `runs-on`，不要把未运行认作代码测试失败。
