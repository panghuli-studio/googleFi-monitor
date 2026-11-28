# 原型元素到 shadcn 组件的对照

设计稿（`docs/design/mockups/extension`）是静态 HTML，只表达视觉与交互。实现时按本表映射到 shadcn 组件，不照抄设计稿的 HTML 标记（`<button class="btn">`、`<details class="foldbox">`、手写 `<svg>` 等）。组件目录是 `web/src/components/ui/`，缺的用 `npx shadcn@latest add <名称>` 加（先在 `web/` 下执行，再检查扩展是否也用到）。

`npm run lint` 会拦截 `web/src`、`extension/src` 里 `components/ui` 之外手写的 `<button>`、`<input>`、`<select>`、`<textarea>`、`<table>`、`<label>`、`<svg>`；存量记在 `eslint.ui-baseline.json`，只许变少，见文末「检查」。

状态列写的是该控件交付前必须能看到的状态；通用的九种状态（默认、悬停、键盘聚焦、按下、选中、禁用、加载中、空、出错）里没列出的不用做。

| 原型元素 | shadcn 组件 | 何时用 | 何时不用 | 必备状态 |
|---|---|---|---|---|
| 主/次按钮（`.btn`、`.btn.primary`） | `Button`（`variant` 默认 / `secondary` / `outline`） | 提交、确认、主流程动作 | 纯导航跳转用 `Button` 的 `render={<a/>}`，不要 `onClick` 改地址；图标按钮见下一行 | 悬停、聚焦、禁用、加载中（异步动作期间禁用并保留文字） |
| 图标按钮（`.btn.icon`、`.ghost`） | `Button` `size="icon"` + `lucide-react` 图标 | 行内操作、工具栏、页头；操作按钮默认用图标 | 含义不自明的动作保留文字；不手写 `<svg>` | 必须有 `aria-label` 和 `title`；禁用、`aria-pressed`（开关型） |
| 文本输入框 | `Input`，配 `Label`、`Field` | 昵称、邀请链接（只读）、令牌（`type="password"`） | 多行文本用 `Textarea`（缺则 `shadcn add textarea`） | 聚焦、出错（`aria-invalid` + 文案）、禁用、只读 |
| 数值加单位（限额 GB、提醒百分比） | `Input type="number"` + 单位文字放在 `Field` 的描述或后缀 | 有范围的整数或小数 | 离散选项用 `Select` | 越界时出错；`min`/`max` 与服务端校验一致 |
| 下拉（采集间隔、联系人） | `Select` | 选项固定、4 个以上 | 2 到 3 个互斥选项用 `Tabs` 或单选；不手写 `<select>` | 聚焦、禁用、已选值显示 |
| 开关（自动登录、识别联系人） | `Switch`，配 `Label` | 立即生效的二选一设置 | 需要提交才生效的用 `Checkbox` | 聚焦、禁用、加载中（保存期间禁用） |
| 勾选（联系人多选） | `Checkbox`，配 `Label` | 多选列表、同意项 | 立即生效的设置用 `Switch` | 选中、半选、禁用 |
| 标签页（设置页导航） | `Tabs`（`TabsList`、`TabsTrigger`、`TabsContent`） | 同级内容切换，网址哈希同步 | 步骤流程不用标签页 | 选中、聚焦、角标（红点用 `Badge`） |
| 对话框（登录、编辑卡片、Telegram 连接） | `Dialog` | 需要填写或多步操作 | 只需确认或取消用 `AlertDialog`；不手写 `role="dialog"` | 打开焦点落入、`Esc` 关闭、关闭后焦点回到触发器、提交中禁用关闭 |
| 确认框（删除、断开） | `AlertDialog` | 破坏性或不可撤销操作，写清后果 | 可撤销的操作直接执行加 `sonner` 提示 | 默认焦点在取消；确认按钮用危险色 |
| 提示框（横幅、警示条） | `Alert` | 页面内常驻的状态：未登录、无联系人、结构错误 | 一次性结果用 `sonner` | 对应 `variant`；有操作时带 `Button` |
| 一次性提示（已复制、已保存） | `sonner`（`toast`） | 短暂的成功或失败反馈 | 需要用户处理的错误用 `Alert` | 失败原因要写出来 |
| 徽标（状态、版本、红点） | `Badge` | 短状态标签；计数红点 | 不用颜色单独传达含义，要带文字或图标 | 各状态 `variant` |
| 进度条（用量条） | `Progress`，外层业务组件 `usage-bar.tsx` | 已用占限额比例 | 无确定进度的等待用 `Skeleton` 或图标转圈 | 接近限额、达到限额的颜色加百分比文字 |
| 表格（概览卡表、联系人、事件） | `Table`（`TableHeader`、`TableRow`、`TableCell` 等） | 同构记录的多列对比 | 少于 2 列的列表用普通列表；不手写 `<table>` | 空、加载（`Skeleton` 行）、出错；数字右对齐 |
| 卡片/分组（账号分组、设置分组） | `Card`（`CardHeader`、`CardContent`） | 一块相对独立的内容 | 卡片里不再套卡片；纯排版分隔用 `Separator` | 空、加载、出错 |
| 折叠（账号块、令牌说明） | `Collapsible`（缺则 `shadcn add collapsible`） | 默认收起的次要内容 | 重要内容不折叠；多项互斥用 `Accordion` | 展开/收起、`aria-expanded`、键盘 |
| 菜单（登录、扫描、更多） | `DropdownMenu`（`DropdownMenuItem`、`DropdownMenuCheckboxItem`、`DropdownMenuSeparator`） | 一个图标收纳 2 个以上相关动作；可勾选项用 `CheckboxItem` | 单个动作直接放按钮；不手写 `role="menu"` | 聚焦、方向键、禁用项、选中 |
| 折线图（用量统计） | `components/ui/chart`（`ChartContainer`，底层 Recharts）；提示框是同样式的普通 `div`，因为要按悬停的线和键盘位置自行定位 | 多序列随时间的用量 | 不手写 `<svg>` 画图；单个数字用文字；不放图例，靠颜色加线型区分 | 空、加载、悬停折线加粗并提示被悬停的线、日期和当天各线数值，键盘左右键换日期、上下键换折线 |
| 图标提示 | `icon-tip.tsx` 的 `IconTip` / `IconButton`，底层 `Tooltip` + `Button` | 文案集中于 `lib/tips.ts`，FAQ 共用同一来源 | 保留 `aria-label`；禁用按钮用 `aria-disabled` 拦截动作，仍可聚焦查看原因 | 悬停 300ms、键盘聚焦、Esc 关闭；可进入提示内的 FAQ 链接 |
| 常见问题 | `faq-page.tsx`：`Table` + `Accordion` | 导航底部问号；图标说明和折叠问答 | `#/faq/<条目>` 展开对应条目；弹窗通过选项页打开 | 方向键与 Enter 使用组件默认键盘交互 |
| 周期用量进度条（账号头部） | 业务组件 `account-period-bar.tsx`：`Tooltip` + `usage-bar.tsx`（装饰条）；触发器是带 `role=progressbar`、`tabIndex=0` 的 div | 账号本周期已用 ÷ 账号套餐流量（`planGb`，用户填）；没填时回退为各卡限额之和；详情放 tooltip | 不在条上写数字；无本账期读数时不显示 | 悬停、键盘聚焦、触屏点按开关（再点或点外部关闭）、`aria-label` 含用量与剩余天数 |
| 账号改名弹窗（账号名旁铅笔） | 业务组件 `account-controls.tsx` 的 `AccountName`：`Dialog` + `Field`、`FieldLabel`、`Input`（账号名称；套餐流量 `type="number"`，右侧 GB 单位文字）+ `Button` 取消、保存；触发器 `Button` `ghost` `icon-lg` + lucide `Pencil` | 改账号名称和套餐流量（GB，整数 1–10000，可空） | 不用行内输入框；不写说明文字 | 聚焦落在账号名称、校验错误一行（`FieldError`，`aria-invalid`）且弹窗不关、保存中禁用、`Esc` 关闭、关闭后焦点回到铅笔；名称没改不发送 `name` |
| 卡告警开关（卡行铃铛） | 业务组件 `card-alert-toggle.tsx`：`Button`（`ghost`、`icon-lg`）+ `Tooltip`，图标 lucide `Bell` / `BellOff` | 每张卡立即生效的开关；开启为绿色铃铛，关闭为灰色划线铃铛且该卡完全静音 | 不加确认框；不放进编辑弹窗 | `aria-pressed`、`aria-label` 告警、tooltip 写当前状态、命中区 36px、保存失败回滚并提示 |
| 外观菜单（全局顶栏） | 业务组件 `appearance-menu.tsx`：`DropdownMenu` + `DropdownMenuRadioGroup`（`closeOnClick`）+ `Button` `ghost` `icon`，图标 lucide `Monitor` / `Sun` / `Moon` | 全局顶栏标题行右侧，切换颜色模式 | 不放进基本设置；不手写 `<select>` | `aria-label` 外观、当前项 `aria-checked`、键盘方向键、选后立即生效并收起 |
| 托管状态与通知（概览页头，网页版） | 业务组件 `notify-controls.tsx`：托管 chip 是 `Button`（`render` 为链接）+ `Tooltip`；通知 `Switch` + `Label`；机器人 chip 同设置页的 Telegram 按钮，只在通知开启时出现；关闭用 `AlertDialog`，开启用 `Dialog` + `RadioGroup`（官方机器人 / 我的机器人，后者展开 token `Input`） | 网站本身就是托管平台，托管 chip 只读不带开关；开关写 `PUT /api/notify`，机器人写 `PUT /api/platform/bot` | 扩展形态不渲染 | 开关聚焦、`aria-labelledby`；token 格式错或服务端拒绝时对话框内一行错误且不关闭；提交中禁用 |
| 托管页（网页版，已连接的插件） | 业务组件 `hosting-page.tsx`：`Card` 式分组内的列表；每行 Chrome 图标（lucide 的 `Icon` + 设计稿用的旧版图形）、插件名、最近连接时间（`IconTip` + `Clock`）、断开用 `IconButton`（`Unplug`）；断开用 `AlertDialog`（危险色确认） | 网站本身就是托管平台，托管 chip 指向此页；列表来自 `GET /api/telegram/relay/clients`，断开是 `DELETE /api/telegram/relay/clients/:id` | 扩展形态不渲染 | 空（说明文字）、断开中禁用、失败 toast |
| 加载占位 | `Skeleton` | 首次加载、无缓存时 | 已有缓存时保留旧数据并显示更新中 | 与真实布局同尺寸，避免跳动 |

## 通用规则

- 控件的外观用组件的 `variant`、`size` 表达；缺变体就改 `components/ui/` 里的组件，不在页面里用 `className` 覆写外观。
- 颜色只用 `web/src/app/shell.css` 里的设计变量（见 `DESIGN.md`），不写色值。
- 页面里没有设计稿对应的元素（说明段落、旧入口）不保留；设计稿没有而实现需要的，登记到 `docs/design/deviations.md`。

## 检查

- `npm run lint`：规则 `no-restricted-syntax`（标记 `[ui-guard]`）拦截上述原生元素；`web/src/components/ui/**` 不受限。
- 存量违规记在仓库根 `eslint.ui-baseline.json`（文件到违规数）：基线内的文件为警告，数量不许增加，新文件一处都不许有。
- 清理存量后运行 `npm run lint:baseline -- --update` 收紧基线（只会变少），把更新后的文件一起提交；基线清空后删除文件和相关配置。
- 例外只在确实无法用组件表达时才有，写进 `docs/design/deviations.md`，不要为通过检查加进基线。

## 公开隐私政策

`/privacy` 使用现有 Card/CardContent 排版，内容仅来源于 `docs/store/privacy.md`。以 `react-markdown` 10.1.0（MIT，React >=18；本项目 React 19.3.0）渲染，不另建组件体系、不启用 HTML 注入。无需登录，375/1280 宽度均可阅读；部署上线前核对运营者、邮箱和实际数据流。
扩展托管：`ExtensionHostingCard` 复用 `Switch`、`Dialog`、`Button`、已有配对表单；`HostedOverview` 复用 `UsageBar` 和 `DailyChart`，只读展示服务端卡片，不提供本机编辑操作。

平台登录：`PlatformGate` 复用 `Card`、`Button`、`Skeleton`、现有外观菜单和 `@marsidev/react-turnstile` 1.6.3；Google OAuth 与会话由 Better Auth 1.7.28 处理。两库均 MIT，React peer 兼容本项目 React 19.3，不引入第二套界面底座。

## 插件设置页（已认可的 hosted/ext.html）

- 导航复用 `Tabs`，常见问题使用文字 `TabsTrigger`；插件不显示基本设置或托管页。
- 概览页头由 `PluginToolbar` 复用 `Switch`、`Dialog`、Base UI `RadioGroup` / `Radio`、`Input`、`Label`、`Tooltip`。卡片单选不维护自制键盘或焦点逻辑。
- 每账号 `AccountRefresh` 复用两个相邻 `Button` 和 `DropdownMenuRadioGroup`。SIM 卡数用 outline `Button` 打开 `ScanDialog`，自动加入开关复用 `Checkbox`。
- 本轮只实现插件；网站继续原导航与原账号控件。
