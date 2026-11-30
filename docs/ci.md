# 持续集成

`.github/workflows/ci.yml` 在 PR 和 main 推送时运行，`image.yml` 构建镜像。运行器按仓库可见性选择：私有时用组织的 Linux x64 自有运行器（标签 `self-hosted`、`Linux`、`X64`、`panghuli-lxd`），公开后用 GitHub 托管的 `ubuntu-latest`。公开仓库不能用自有运行器：任何人提交的 fork PR 都会在运行器上执行代码，组织设置也不允许公开仓库使用 Default 运行器组。

第一组验证 lint、类型、单测和网页/扩展构建；第二组安装 Chromium 并执行脱敏浏览器回归，不访问真实 Fi，也不发送外部消息。每组最长 30 分钟。浏览器组失败会使工作流失败，不允许通过 `continue-on-error` 忽略。

浏览器组在 Playwright 依赖之外，还安装安卓手机用的字体（`fonts-roboto-unhinted`、`fonts-noto-cjk`），并写入 `/etc/fonts/local.conf`，让 `system-ui` 和 `sans-serif` 先匹配 Roboto，再匹配 Noto Sans CJK SC，之后用 `fc-match` 核对。页面字体栈以 `system-ui` 开头，托管镜像默认把它解析成 DejaVu Sans；这款字体比手机字体宽得多，页头品牌名在 375 宽下会被撑出约 41px，导致多个脚本的「无横向滚动」检查失败，而苹果系统字体、Roboto、Noto Sans 下都不会溢出。375 宽的检查要用手机上的字体才有意义，所以不要删掉这一步，也不要改成放宽断言。换运行器或镜像后，若窄屏检查突然失败，先在该运行器上用 `fc-match system-ui` 核对字体。

`selfhost.yml` 按 README「Quick start: self-hosted server」从零部署一次，验证干净机器能照文档跑起来。它在全新检出上执行 `scripts/selfhost-smoke.sh`：`docker compose up -d --build --wait`（等健康检查通过），紧接着用 `docker compose exec` 读出 `/data/admin-password`，不重试，与读者照抄 README 的效果一致；然后确认 `/healthz` 200，用该密码调用 `POST /auth/login` 完成真实登录，确认首页 200、登录前 `/api/state` 401、登录后 200，最后 `docker compose down -v`；失败时输出 `docker compose logs`。全新安装没有 Fi 账号和 Telegram 机器人，不访问 Fi，也不发消息。push 到 main、手动触发（`workflow_dispatch`），以及改到 `Dockerfile`、`compose.yaml`、README、`server/**`、`web/**`、`package*.json`、该脚本或该工作流的 PR 才运行，纯文档 PR 不跑。最长 45 分钟。自有运行器会保留上一轮的构建缓存，工作流在那里先执行 `docker builder prune -af`，保证每次从头构建（基础镜像 `node` 仍可能是本地已有的）。README 的部署步骤改了，脚本要一起改。本地需要 Docker 和空闲的 8080 端口，执行 `scripts/selfhost-smoke.sh` 即可复用。

排查排队时，先检查标签、运行器在线状态及任务占用。若任务没有启动且提示 Actions 预算，应核对 `runs-on`，不要把未运行认作代码测试失败。
