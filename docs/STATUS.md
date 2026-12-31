# 进度

## STATUS-167：issue 引用规范（2026-12-31）

按用户要求并参照 ComebackGooglePinyinInput 项目的既有约定，补齐 issue 相关的提交与发布说明规则。

- commit 涉及 issue 反馈的修复或功能更新时引用对应编号，例如 `Refs #N` 或 `(#N)`，不使用会自动关闭 issue 的 `Fixes` 关键字（用户明确要求关闭时除外）。
- 正式 Release 的页面正文 `docs/release-notes/v<版本>.release.md` 与完整文档 `docs/release-notes/v<版本>.md` 对应条目末尾用 `（Issue #N）` 标注，不写「详见」式链接或句内说明；同一 issue 可在多个相关条目重复标注，与 issue 无关的顺手改动不标注。
- `scripts/verify_release_notes.py` 增加 `（Issue #N）` 格式门禁，`scripts/test_verify_release_notes.py` 补充对应回归用例；规则同步写入 `AGENTS.md` 与 `RELEASE.md`。
- 按用户要求为已发布的 v0.5.36 发布说明补上 Issue #2 标注，并同步线上 Release 正文；标签、产物与构建信息保持不变。

## STATUS-166：发布 v0.5.36（2026-12-31）

按用户要求发布正式版，把 v0.5.35 之后的迭代合并进 0.5.36。

- 六处版本号从 `0.5.35.4` / `0.5.35+4` 改回正式三段式 `0.5.36`，两份 `Cargo.lock` 同步；Android `versionCode` 为 `53600`。
- 新增页面正文 `docs/release-notes/v0.5.36.release.md` 与完整文档 `docs/release-notes/v0.5.36.md`，覆盖新对话选模型、附件展示、安装向导中文化、
  扩展工具步骤、模型提示、压缩后上下文用量、用户消息纯文本、模型清单刷新、升级安装与 Android 回车键等全部改动。
- 本地通过 `verify-release.py`、发布说明门禁、发布说明门禁自测、`dotnet build SevenStation.slnx`、整套前端检查与 Android 单元测试。
- 通过 GitHub Actions 的 `Release` 工作流手动触发（`publish=true`，run `52954899367`）构建两个桌面安装包与 APK，校验后打 `v0.5.36` 标签并创建 Release；标签指向提交 `41329e2`。
- 下载发布资产复核：`SevenStationCore-Setup-0.5.36.exe`（46,159,303 字节，SHA-256 `62baf9cdca3c667899dbebeea5cba575b7d14e33584ca31baabe2b7ebc15e098`）、
  `SevenStation-Setup-0.5.36.exe`（4,011,125 字节，SHA-256 `7b36b8dcddce7b02257631e13789eed21357d55b6ab8782b79ee3f22060d908a`）、
  `SevenStation-Android-0.5.36.apk`（35,605,777 字节，SHA-256 `029b204f98e6eefab5f653bf4371c1da7d5a88ada29e58ea8fa4d4c22f55d10c`），
  同名 `.sha256` 校验通过，APK 签名证书 SHA-256 指纹与上一版一致；Release 是最新发布，无草稿、无 prerelease、资产无显示标签。

## STATUS-165：新建对话页可选模型与思考等级（2026-12-31，0.5.35.4）

Issue #2 的新需求：空白新对话页也显示模型与思考等级选择器，选好后发首条消息时一并生效。

- Core 的 `list_models` 不再要求带 `key`：没有会话时只返回缓存的模型清单、思考等级与默认值，不会为空白页启动 Pi；
  `models` 响应统一附带 `defaults`（`lastModel` / `lastThinkingLevel`，没有时回落到 Pi 默认模型）。
- `new_conversation` 支持可选的 `model` 与 `thinkingLevel`：写入新会话的模型与思考等级并同步为上一次使用设置；
  不传时仍继承上一次使用的设置。
- 前端空白新对话页也显示模型胶囊与思考等级下拉（`renderThinkingSelect()` 复用已用逻辑）；
  无会话时选择先暂存在 `app.newChat`，不发 `set_model` / `set_thinking`，`startSession()` 建会话时随
  `new_conversation` 发出。进入新对话或打开已有会话时清掉暂存；空白页的模型面板不显示刷新按钮（没有会话可向 Pi 刷新）。
- 前端连接成功或回到空白新对话时发不带 `key` 的 `list_models`，取回缓存清单与默认值；`onModels()` 收到后重画空白页头部。
- 新增 `scripts/ui-tests/new-chat-model.test.js`（暂存、首条消息带参、默认值、清理）；隔离 Core 探针验证了
  无会话 `list_models`、带模型创建会话、后续会话继承以及默认值更新。整套前端测试通过。

## STATUS-164：Issue #2 两个缺陷修复（2026-12-24，0.5.35.3）

- 提示卡片改为按槽位更新：错误卡片始终只有一张，同轮重复错误覆盖旧内容；重试开始替换错误卡片，
  重试成功或取消同时清掉错误与重试卡片；最终失败保留一张错误卡片，到下一轮用户消息真正进入对话时清除。
- `auto_retry_end` 失败不再依赖 `retry` 标记，`agent_settled` 兜底清理未收尾的重试卡片。
- `refresh_stats` 改为异步：有运行中的 Pi 会话时实时取 `get_session_stats`，把结果保存到数据库并广播给所有客户端；
  无会话或查询失败回退数据库中的旧统计。压缩后 `contextUsage.percent == null` 时前端清空旧百分比并隐藏指示器。
- 新增 `notice-cards.test.js`，扩展 `context-ring.test.js`；相关前端测试与整套前端检查通过，`dotnet build` 通过。

## STATUS-163：用户消息改为纯文本渲染（2026-12-24，0.5.35.2）

用户消息原先经 `renderMarkdown()` 渲染，成对星号被 `renderInline()` 的 `\*[^*\n]+\*` 规则当成斜体吃掉，
`S*E*` 显示成 `SE`、`a * b * c` 显示成 `a  b  c`，存储与发给模型的内容没变，但显示层静默改了用户原文。

- `app.js` 的 `userNode()` 改为 `md.textContent = refs.body`，随后调用 `decorateLinks(md)`；
  星号、`**`、反引号、标题/列表符号等全部按原文显示，尖括号不解析为标签。
- `styles.css` 给用户气泡的 `.md` 加 `white-space: pre-wrap` 保留换行与空格；URL 与绝对路径仍然可点。
- 新增 `scripts/ui-tests/user-message-plain.test.js` 锁住星号、Markdown 标记、换行、转义、链接与文件清单剥离；
  整套前端测试通过。版本号同步升到 `0.5.35.2`（Cargo / Tauri 为 `0.5.35+2`）。

## STATUS-162：每次迭代递增版本号（2026-12-24）

用户要求从现在起每次迭代都改版本号，避免同版本重打和安装问题；采用当前正式版后加第四段的开发版
`0.5.35.1`、`0.5.35.2` …，下一正式版仍为 `0.5.36`。

- 六处版本号改为 `0.5.35.1`；Cargo / Tauri 只接受 SemVer，对应为 `0.5.35+1`，两份 `Cargo.lock` 同步。
- Core 与客户端安装包直接把四段式交给 WiX / Burn；`build-installer-client.ps1` 只把 Cargo 的 `+N`
  转成 `.N`，安装包文件名、ARP 与 Bundle 版本都是 `0.5.35.1`。
- Android `androidVersion` 改为四段式，`versionCode` 由 `patch*100 + N` 推导：当前 `0.5.35.1` 为 53501，
  `0.5.36` 正式版仍为 53600，开发版覆盖旧正式版与正式版覆盖开发版都能成立。
- 重新构建两个安装包，验证 MSI ProductVersion / Bundle Version / ARP 均为 0.5.35.1；Android 单测通过。

## STATUS-161：安装器中文文案整体审查（2026-12-24）

用户反馈安装器中文文案读起来不自然，逐条审查了 Burn 本地化、两份 MSI 自定义文案、许可协议与开始菜单脚本。

- `installer/zh-cn.wxl` 改写生硬直译：成功页的“安装成功完成/布局成功完成”等改为“安装完成/本地副本创建完成”等；
  `InstallHeader` 保留“欢迎”；
  许可复选框改为“我接受许可协议中的条款”；取消确认、重启提示、文件占用、帮助文本与更新按钮同步改顺；
  补齐 `PauseAutomaticUpdatesMessage`、`SystemRestorePointMessage` 等原先缺失、会回退到英文的状态文本。
- 两份安装脚本的摘要、降级提示、Core 服务说明、WebView2 缺失提示统一改写；客户端桌面快捷方式与
  Feature 标题由 `SevenStation` 改为 `Seven Station`。
- `installer/license.rtf` 按统一命名与书面语重写，安装目录改为通用描述，去掉“中心”“接得上”等措辞。
- 顺带修复 `installer/center/payload/open-page.cmd` 的令牌路径把 `\token.txt` 写成制表符 + `oken.txt` 的问题，
  开始菜单快捷方式因此能找到 `%ProgramData%\SevenStation.Core\token.txt`；同时改顺缺少令牌时的提示。
- 重新构建 Core 与客户端安装包，提取 `thm.wxl` 与 MSI 表核对文案生效；未在真机安装。

## STATUS-160：附件只报文件身份，不再自动读成文本（2026-12-24）

用户指出浏览器里读不成文本的文件不该被拒绝发送，文件附件的本质是告诉模型有这个文件，
具体怎么处理交给模型；同时质疑无路径的 `.sha256` 文件为什么被直接解析内联。

- `addFiles()` 不再读取文件内容、不再按二进制、非 UTF-8 或 256 KB 上限拒绝：图片仍进 `images`，
  其余文件统一作为 `kind: 'file'` 附件；有路径带路径，无路径也照样进入附件并保留大小与类型。
- `composePromptMessage()` 对无路径文件只写 `- 文件名（无路径，大小 …，类型 …）`，不再内联正文。
- `splitPromptFileRefs()` 与文件胶囊支持这种只含文件信息的引用；旧对话里带「（无路径，内容如下）」与
  代码块的内联格式仍保留解析与预览，点击路径文件仍通过路径菜单调用系统打开。
- 无路径文件点开信息面板显示大小、类型与「没有本机路径，模型只会收到文件名与文件信息」，不画空预览框。
- `scripts/ui-tests/attachments-files.test.js` 与 `attachments-display.test.js` 更新断言；整套前端检查通过。

## STATUS-159：发送中附件的临时气泡与右对齐（2026-12-24）

用户截图指出发送中的临时气泡把文件附件画成了破图缩略格，随后要求图片与文件胶囊都靠右对齐。

- `submitPrompt()` 的临时气泡改用组合后的 `composed.text`，文件清单立即能被解析成文件胶囊；
  预览图片列表过滤掉 `kind === 'file'` 的附件，不再产生空的 `dataUrl` 破图。临时气泡同时保留文件路径/内容，
  发送失败重试时也不丢文件列表。
- 用户气泡内的图片缩略格与文件胶囊改为右对齐，和气泡右对齐一致。
- `scripts/ui-tests/attachments-display.test.js` 补发送中临时气泡和右对齐断言；整套前端检查通过。

## STATUS-158：无路径内联文件也收成文件胶囊（2026-12-24）

用户发来一个无路径的内联文件（正文带「（无路径，内容如下）」与代码块），上一版只解析有路径的文件清单，
这类消息仍把清单和代码块原样铺在气泡里。

- `splitPromptFileRefs()` 支持解析内联文件条目，保留文件名与代码块内容；有路径和无路径文件可混排。
- 已发送消息里的无路径文件同样显示成文件胶囊，点击打开内容预览（与输入区无路径文件一致）。
- `scripts/ui-tests/attachments-display.test.js` 补内联文件解析、混排和点击预览断言；整套前端检查通过。

## STATUS-157：附件展示按画布反馈重做（2026-12-24）

用户在画布上弃用消息 A，保留消息 B（统一缩略格 + 文件胶囊），输入区采纳 A（轻量胶囊），
并批注消息 B 里图片右对齐、文件左对齐不一致。实现按「消息 B + 输入区 A」落地，图片和文件气泡内统一左对齐：

- 用户消息图片改为 88px 方形 `object-fit: cover` 缩略格，助手图片块保持自然比例并限高 280px。
- `composePromptMessage()` 仍把文件路径拼进正文；前端 `splitPromptFileRefs()` 只解析尾部
  「需要读取这些文件：」清单并渲染为文件胶囊，内联文件内容原样留在正文，发送文本不变。
- 图片点击统一打开查看器，补关闭按钮、点背景与 Esc 关闭；用户消息图片和助手图片块都能打开。
- 输入区轻量胶囊保留：图片点击看大图，文件点击打开路径菜单（无路径文件可看内联内容），× 移除不触发其他动作。
- 新增 `scripts/ui-tests/attachments-display.test.js`；整套前端检查通过。
- 用真实 CSS 生成静态页在 Edge 无头下核对亮、暗两套布局。

## STATUS-156：分支面板删除空工作区和只读限制说明（2026-12-24）

用户在 Git 分支下拉面板指出两句冗余文案：「工作区是干净的。」与「只看不改：切分支、建分支请自己走命令。」。
「没有改动」已经说明工作区状态，面板只展示分支与改动文件，不承担切分支、建分支的操作。

- `501f538` 从 `wwwroot/app.js` 的 `renderGitPanel()` 删除两句说明，空改动时只保留「没有改动」。
- `scripts/ui-tests/git-branch.test.js` 改为断言面板不再出现这两句。
- `node scripts/ui-tests/git-branch.test.js` 与整套前端检查通过。
- 冗余记录见 `E:\Dev\Skills\docs\verbosity-log.md`（2026-12-24）。v0.5.35 已发布且标签固定，本次修复随后续版本补入发布说明。

## STATUS-155：工具调用步骤的展示适配（2026-12-24）

Pi 的 extension 工具没有在 `STEP_KINDS`、`stepSummaryText`、`toolSections` 登记，调用时显示原始工具名、
`+` 图标和 JSON 参数。补齐 7 个工具的界面展示，只改展示层，不动上游工具定义：

- `codemode` 显示 `Codemode`，摘要显示脚本调用的工具与次数（识别不到时取代码第一行），
  详情为 `调用的工具`、`代码`、`输出`。
- `subagent`「分派子任务」、`sevenstation_delegate`「交给其他对话」、`source_check`「核对来源」、
  `lsp_diagnostics`「检查代码」、`lsp_fix`「修复代码」、`get_search_content`「查看搜索结果」。
  摘要按各自输入生成，详情展开为中文短字段；不展示 `responseId` 这类内部标识。
- 新增 `scripts/ui-tests/tool-display.test.js`；整套前端检查通过。

## STATUS-154：Android 软键盘回车键跟随发送 / 换行设置（2026-12-24）

Android 客户端的输入框是普通 `textarea`，没有 `enterkeyhint`，输入法始终把它当成可换行输入，
即使设置里选的是「发送」也只显示换行键。

- `wwwroot/index.html` 的 `#input` 默认加 `enterkeyhint="send"`。
- `wwwroot/app.js` 新增 `syncEnterKeyHint()`：按 `appearance.enterKey` 写入 `enterkeyhint`
  （发送 → `send`，换行 → `enter`）；队列编辑按 Enter 保存，临时用 `send`。启动、原生设置下发
  `__SSApplyAppearance`、页面设置切换、队列编辑开始 / 结束都会同步。
- `scripts/ui-tests/enter-key.test.js` 增加软键盘动作键断言，覆盖两种模式、队列编辑与切回。

验证：`npm --prefix scripts/ui-tests test` 全部通过。已重新打包 Seven Station Core 安装包。

## STATUS-153：安装包中文化（2026-12-23）

之前 Setup EXE 的 Burn 引导界面用默认英文 `HyperlinkTheme.wxl`；MSI 内嵌的 WixUI_Minimal 对话框虽然
Package `Language="2052"`，但 `wix build` 不传 `-culture` 时仍选英文 WixUI 本地化。

- 安装向导移除字母访问键和括号提示，保留文件占用时的重启提示。
- 新增 `installer/zh-cn.wxl`（UTF-8 BOM，`Culture="zh-cn"`，64 项，键与 WiX 5.0.2
  `HyperlinkTheme.wxl` 一一对应），两份 `Bundle.wxs` 的 `bal:WixStandardBootstrapperApplication`
  加 `LocalizationFile="$(var.LocalizationFile)"`。
- `scripts/build-installer-center.ps1`、`scripts/build-installer-client.ps1` 给 Bundle 传
  `-d "LocalizationFile=$root/installer/zh-cn.wxl"`；给 MSI 的 `wix build` 加 `-culture zh-cn`，
  选用 WiX UI 扩展自带的 `WixUI_zh-CN.wxl`（按钮、向导页、ErrorDlg 均中文）。
- 许可正文 `installer/license.rtf` 原本已是中文，不需要改。
- 验证：用 `wix burn extract -oba` 解开两个 Setup EXE，`thm.wxl` 都是带 BOM 的同一份中文资源
  （64 条）；MSI 的 Control 表（WelcomeEulaDlg 等）为中文。两份安装包已重打，未在真机安装。

## STATUS-152：同版本重打 / 文件版本倒挂的升级丢组件（2026-12-23）

同 `<Version>` 的两份安装包互相覆盖（公开包用 10.0.405 的运行时，本机用 10.0.403 重打），
或者装一份带更低 FileVersion 文件的新包，会出现卸载旧产品时删掉文件、新产品又跳过这些组件：
运行时 DLL 缺失导致服务起不来超时 1603；反向甚至跳过带 `ServiceInstall` 的 `CoreExecutable`，
安装返回 0 但服务不存在。两份包本身都完整（见 `work/issue1.md`）。

**根因**：MSI 在 `CostFinalize` 按 KeyFile 的 FileVersion 判断组件是否已装，与产品 `<Version>` 无关；
组件被标为已装后跳过文件（以及同组件的 `ServiceInstall`），旧产品随后卸载又把文件删掉。

**已否决的改法**：把 `MajorUpgrade` 的 `RemoveExistingProducts` 排到 `CostInitialize` 前（临时 home 探针
确实能绕过），但 ICE27 报标准动作位置非法，属不受支持的排程，未采用。
也试过置空 File.Version：已有高版本 PE 文件仍胜过无版本文件，同样无效。

**最终改法**（`installer/center/SevenStation.Core.wxs`、`installer/client/SevenStation.wxs`）：
- 保持标准 `MajorUpgrade AllowSameVersionUpgrades`（`RemoveExistingProducts` 仍在 1401）。
- 新增 Type 51 自定义动作 `ForceOverwriteFiles`，在 `NOT REMOVE` 时把会话属性 `REINSTALLMODE` 设为 `amus`，
  排在 `CostInitialize` 前（序号 799 < 800）。`a` 强制复制所有文件、忽略 FileVersion 比较；`m/u/s` 保留原有
  注册表与快捷方式重写。Burn 5.0.2 会给 MSI 命令行传 `REINSTALLMODE=muso/vmuso`，命令行属性压过 MSI
  Property 表，所以必须用执行期自定义动作覆盖（已核对 `src/burn/engine/msiengine.cpp`）。
  同版本重打与降级都会因此重新落地全部文件与 `ServiceInstall`。
- 探针（`work/msi-probe/`，perUser MSI，高 FileVersion→低 FileVersion 同版本升级）验证：
  基线在 `CostFinalize` 报 `Disallowing installation ... higher versioned keyfile`，文件消失、退出码 0；
  加上 `ForceOverwriteFiles` 并以命令行 `REINSTALLMODE=vomus` 模拟 Burn 后，低版本文件成功覆盖、退出码 0。
  `File KeyPath=no` 的组件方案也可行，但需重写所有产物组件，未采用。

两份安装包已用现有发布产物重新打包（`scripts/build-installer-center.ps1 -SkipPublish`、
`scripts/build-installer-client.ps1 -SkipBuild`），产物在 `dist/`；`wix msi validate` 不再报 ICE27，
只剩原有的快捷方式 ICE38/43。未在真机覆盖安装（遵守生产隔离），未改 SDK 版本与六处版本号。


## STATUS-151：模型重试提示一直留到本轮结束（2026-12-22）

用户反馈「模型没有响应，正在重试」的卡片出现后一直不消失，并持续被放到对话最底端。
原因：前端只处理了 `auto_retry_start`，没处理 `auto_retry_end`；每次重试尝试又各自新推一条 notice，
而 `turnNode` 把 notice 统一排在轮末，所以重试成功后提示仍压在后续流式内容下面。

- `auto_retry_start`：同一段重试只保留一张带 `retry` 标记的 notice，后续尝试原地改文案并 `patchItem`。
- `auto_retry_end`：`success` 或 `finalError === 'Retry cancelled'`（退避期间用户中止）时移除 notice 并重绘
  （`renderThread(true)` 保持滚动锚点）；最终失败把同一张卡转成 error 级，
  文案「模型没有响应，重试 N 次后仍然失败：<finalError>」。
- `agent_settled` 兜底清掉没收尾的重试 notice。
- 新增 `scripts/ui-tests/auto-retry.test.js`，整套 `npm test` 通过。

## STATUS-150：消息里的链接识别（路径空格、网址尾随文字，2026-12-22）

用户反馈两个现象：文件夹名带空格时路径被截断；网址后没有空格时，后面的文字与标点都被吞进链接。
修复时顺带查出第三处：带引号的路径后面会多出残字（`last = start + url.length` 用了去引号后的长度）。

- **网址**：原来 `renderInline` 先用自己的正则生成 `<a>`（只排空白与括号，中文逗号、汉字全吃），
  `decorateLinks` 的 URL 正则同样把中文当合法字符。现在删掉 `renderInline` 的 URL 分支，
  统一交给 `decorateLinks`：URL 只吃 ASCII URL 字符（RFC 3986 unreserved/reserved + `%`），
  尾部句读与不成对的 `)` `]` 由 `trimUrlTail` 留在链接外，成对括号（Wikipedia 那种）保留。
- **路径空格**：匹配段允许 ` PATH_RUN` 重复，再用 `trimPathCandidate` 按空格切片：后面的片含
  `\`/`/`、带扩展名点、或是不带扩展的 ASCII 名字时并入；中文片（除非带分隔符）与另一个盘符开头的不并入。
  行内代码整节点是路径时原样收下（含中文带空格目录名）。
- `decorateLinks` 改用 `exec` 循环，`lastIndex` 跟着实际消费长度走：被剪掉的尾巴重新参与扫描，
  所以空格分隔的两个路径仍各自成链；带引号路径 `consumed = raw.length` 把引号一并吃掉。
- 新增 `scripts/ui-tests/links.test.js` 锁住上述情形；`npm test` 整套通过。

## STATUS-149：Android 内嵌 EasyTier 真机打通（secure mode，2026-12-22）

接着 STATUS-148 之后，把上一轮切换的 EasyTier 2.6.4 secure mode（b7b1820，手机端 10.77.7.67，
Core 在 Bahamut 10.77.7.77:8787）在真机上验通。先前点「测试连接」一直报
「隧道起来了，但一直连不到 Core」，app 里实例起完就退，8790 从未监听。

**根因**：`[[port_forward]]` 走 `socks5_server.run → add_tcp_port_forward`，那段
`bind::<TcpListener>()` 没传 dev，默认 `BindDev::Auto`；`127.0.0.1` 按接口表解析出 `lo`，
Android 分支于是调 `socket2.bind_device("lo")`（`SO_BINDTODEVICE`）。Android 普通 app
没有 `CAP_NET_RAW`，内核回 EPERM，这个错从 `socks5_server.run` 的 `?` 冒到 `error_msg`，
整个实例退出，监听没起来；`waitForCore` 25 秒后报「Core 不应答」。

**定位过程**（工具留在 `E:\Dev\SevenStation\work\secure-test\probe\`）：
- 在 app 进程内用 JDWP 在事件挂起的线程上调 `EasyTierJNI` 方法，干净 stop 后 `runNetworkInstance`
  仍返回 0 但 `collectNetworkInfos` 是空的；
- 用 NDK 编了个 C 探针直接 dlopen `libeasytier_ffi.so`（不走 JVM），uid 0 成功、
  `setuid(10468)` 失败，复现；
- 扫该进程 rw 内存拿到错误串 `tunnel error io error: Operation not permitted (os error 1)`；
- logcat 里那 4 条 untrusted_app 拒绝 `/sys/fs/cgroup` 的 avc 是 `available_parallelism`
  探配额（QUIC 初始化处），无害，曾把人带偏一轮。

**改法**：EasyTier `easytier/src/tunnel/common.rs` 的 `setup_socket2_ext`：Android 上
`bind_device` 失败只 `tracing::warn!`，其他平台照旧返回错。补丁已固进
`scripts/android/build-easytier-jni.ps1`（幂等）。顺手修了编译脚本另一个坑：
`BINDGEN_EXTRA_CLANG_ARGS` 里的反斜杠会被 bindgen 当转义吃掉，kcp-sys 重编时
报 `'stddef.h' file not found`，路径改为正斜杠。重编产物 `libeasytier_ffi.so` 18200056 字节。

**真机验证**（Pixel 10 Pro，debug 包覆盖安装带新 .so）：
- 设置页「测试连接」绿字「隧道已连通，Core 0.5.35.0」，日志 02:28:34
  `tunnel: up, Core 应答 10.77.7.77:8787`。
- app 内实例 `collectNetworkInfos`：10 条 peer，`secure_auth_level` 全为 3（对端
  Bahamut / Shiva / Phoenix），network_name Numeron，hostname `[Garuda] Google Pixel 10 Pro`。
- 关 Wi-Fi 走蜂窝（+ VPN tun0）：`am force-stop` 重开 →
  `network: cellular ... -> tunnel (cellular)` → `starting tunnel` → 4 秒 `tunnel: up, Core 应答`
  → `tunnel start result: ok`；WebView 经 127.0.0.1:8790 正常加载实时对话页。
- 恢复 Wi-Fi（192.168.7.67）；设备上 `/data/local/tmp/probe`（含配置与密钥）与 JDWP 转发已清。

12-03 的交接记过隧道连通（.88、旧共享密钥网络），这次在 secure mode 配置下先复现失败再修通，
没有回头查 12-03 那条为何没撞上同一个 EPERM。

## STATUS-148：刷新改为关闭空闲子进程，验证通过（2026-12-12）

右键「刷新」此前只把 `/reload` 发给被点的那一个对话，其它开着的对话继续用启动时读到的
AGENTS.md，用户看不到变化。中间还踩过两次：一次是改了源码没换热包，一次是进程内 reload 在
`--session` 恢复模式下依赖「恰好空闲」，Pi 抛 `Wait for the current response to finish`，
被 Core 的 catch 吞掉，日志照样报成功。

**现在**：`ReloadSessionsAsync` 调 `RestartIdleSessionsAsync`，关掉所有空闲会话的子进程，
下次发言时 `EnsureLive` 重新起一个，启动即读盘。用 `--session` 恢复同一份会话文件，历史照旧，
不是新建对话。与 `RollForwardPiVersionAsync` 同一套机制。0.26.1212.0047 起生效。

**证据**（不采信自述，只看能定位到时间的那一行）：

- 会话记录 `C:\Users\7inaBranford\.pi\agent\sessions\--E--Dev-Skills--\2026-11-30T15-01-51-251Z_01a22cfa-0012-73c2-8f49-bc580a9ebe56.jsonl`：
  00:38:46 那条 system 消息是旧探针，00:51:52 换成了用户盲测改的新值。
- 日志：00:51:39「关闭 2 个空闲会话的子进程」，00:51:48 起子进程，00:51:52 新系统提示落进会话。

**教训：验证「有没有生效」不能采信 agent 的自述。** agent 读不到自己的系统提示，它复述的
「我看到的值」可能来自记忆里的旧内容。这次就发生了——探针已经是新值，agent 却复述旧值，
差点被判成刷新失败。可靠证据只有两类：日志与会话记录里能定位到时间的那一行；不依赖记忆的
盲测。

## STATUS-147：界面文案按 ui-copy 判据砍掉 10 处（2026-12-09）

用户圈了 10 处冗余说明，判据是 `E:\Dev\Skills\ui-copy\SKILL.md`。清单里的位置分布在两处界面：
6 条在 Control 的内嵌页（`src/SevenStation.Control/dist/index.html`），4 条在 Core 的 `wwwroot/app.js`
（客户端页面）。清单写的是「Control 的界面」，按原句搜到哪儿改哪儿，没有扩大范围。

**删的**：状态卡的「后台服务，关掉这个窗口也照常跑」、开机自启的「系统启动时自动运行」、
局域网的「局域网里的其他设备也能连」、页脚的「关掉窗口不会停掉…右键托盘图标可退出」、
添加设备弹窗的导语、扩展计数后的「都是最新」、模型目录后的「N 小时前刷新」、
字体大小的副标题、快捷键开关的「关掉时只有停止键能停」。

**改的**：令牌存放位置的括号说明移进 info 图标（`makeTokenTip`，带 title、`role=img` 与
`aria-label`），不常驻显示。

**页脚那条当时问过用户要不要留一处**（它和状态卡是同一事实，两条都删等于「关窗不停服务」
这条信息彻底不出现）。用户 2026-12-09 定：**按已删处理，不恢复，也不给托盘加 tooltip**——
右键托盘时就看见了，属于大家都熟的行为，不需要教育用户。同一条判据已补进技能的
「默认不加的几类文字」：平台惯例（托盘退出、右键菜单、Ctrl+C、拖动滚动）不写提示。

**验收**：审计的说明类那组已空（只剩空状态、错误与必要提示）；`scripts/ui-tests` 34 项通过；
`dotnet build` 与 `cargo build` 均成功。`updates-strip.test.js` 原先断言「模型目录写着上次什么
时候取的」，随行为改成断言不带时间。

**没做的**：没加新文案（唯一新增是 tooltip 内容，是把已有的一句从常驻移到悬停）；没动布局与
控件结构，页脚那个 `<span class="spacer">` 留在原处。

## STATUS-146：服务状态机与 Control 不阻塞界面（2026-12-09）

用户报「点重启报失败、点启动才能起来」，并且「Control 无响应」。四路 reviewer 并行审查后确认，
两个问题同源：**把七种服务状态压成了一个布尔值**。

**失败的那次日志**：

```
重启：sc stop 返回 0，耗时 31 ms
重启：等服务停下 -> 已停，累计 66 ms
重启：sc start 返回 1056，累计 101 ms
```

`service_running()` 只在 `sc query` 输出里找 `RUNNING` 字，而服务正在停止时报告 `STOP_PENDING`，
不含这个字，于是「正在停」读成「已停」。紧接着 `sc start` 撞上 1056（服务对象还在），代码把它当
失败、之后只等不重发，三十秒后报错；此时服务已停稳，所以再点一次「启动」就好了。

**修法**：`ServiceState` 枚举 + `parse_state()` 按 `STATE` 后面的**数字**判断（中文 Windows 输出
「正在运行」，数字不变）。停止要等到 `STOPPED`、启动要等到 `RUNNING`，过渡态不满足任何一侧。
1056 改成「已在运行，继续等」。提权子进程不再自己抄一遍流程，复用 `start_service` /
`stop_service` / `restart`。13 个单测锁住（含「STOP_PENDING 不等于 STOPPED」与本地化标签）。

**界面卡死**：Tauri 的同步命令跑在 WebView2 窗口线程上，`control` 最坏等 45+30 秒，窗口不重绘、
不收输入，状态推送也排队进不来。同毛病的还有 `read_state`（每次起两三个子进程）、`core_api`
（20 秒读超时，页面却每 2 秒轮询）、`set_lan` / `regenerate_token` / `set_pi_dir`（内部都重启服务）、
托盘启停。全部改走 `spawn_blocking`；操作期间轮询从 3 秒缩到 500 毫秒。

**过渡态**：`Snapshot` 暴露 `operation`，状态卡显示「正在启动/停止/重启」，状态点换成中性灰环
（绿色只留给「确定在跑」），四个会停服务的控件一并置灰，失败原因留在卡片副行并标红——不再是
两秒就消失的 toast。同一时刻只允许一个操作（`begin_operation` 互斥）。

**验收**：用户重启后 `control.log` 是 `已停止，耗时 723 ms` / `已运行，总耗时 1491 ms`。
**顺带解开 21 秒之谜**：同一份日志里，装包那次停止到启动隔 22 秒，Control 重启这次只隔 0.34 秒——
那 21 秒是 Control 在误判后空转，不是 Core 收尾慢。Core 的 `ShutdownAsync` 一直是 0.68 秒。

**顺带修的两处**：便携模式原先按映像名 `taskkill`，会把 `--runner` 代理一起杀掉（之后 Pi 起不来），
改成按端口认主程序、按 PID 停并排除 `--runner`；会话收尾的 3 秒上限是假的（`WhenAny` 之后又无条件
`await dispose`），而单会话最坏 16 秒、两个就超过 30 秒，改为超时即放弃等待。

## STATUS-145：附件支持文件（2026-12-04）

以前只有图片能附加，非图片会被拒绝（「现在只能附加图片」），拖进来同样没反应。

**约束**：Pi 的 `prompt` 只有 `message` 与 `images` 两个字段，没有文件协议。所以文件不能像图片
那样作为数据块送过去。

**决定**：文件传路径，不传内容。写进正文，Pi 用自己已有的 read 工具去读——这正是「知道要读
哪个文件」的意思，也顺便不占上下文：读多少由它判断。

**路径从哪来**：浏览器出于安全不给 `File` 对象的真实路径，桌面壳能给。所以分两路——
壳里走新增的 `pick_files` 与原生拖拽（`tauri://drag-drop` 带 paths），拿不到路径时回落到
把文本内容内联（`FileReader` + 首 KB 的 NUL 探测 + UTF-8 严格解码，二进制与超 256 KB 的
明确拒绝并提示用客户端）。

**三种入口统一**：`addFiles(files, paths)` 是唯一入口，粘贴、拖拽、文件选择都走它。
附件结构加 `kind`（`image` / `file`），文件 chip 用文档图标、tooltip 显示完整路径，
同一路径重复添加会去重。

**组装抽成纯函数** `composePromptMessage(text, attachments)`：图片进 `images`，文件拼成
「需要读取这些文件：」+ 路径清单。抽出来是因为 `submitPrompt` 依赖完整 DOM，纯函数才能单测。

**壳侧注意**：Tauri 的原生拖拽会抑制浏览器的 `drop`/`dragover`，所以两条路都要接——
壳里监听 `tauri://drag-drop`，浏览器里保留 HTML5。`pick_folder` 的 `#[tauri::command]`
曾被插入新函数时挤掉，编译报 `cannot find macro __cmd__pick_folder`，已修。

`scripts/ui-tests/attachments-files.test.js` 锁住：图片成 image 附件、路径成 file 附件、
无路径读文本、二进制拒绝、渲染两种 chip、组装结果（图片进 images / 文件进正文 / 不混）。
jsdom 没有 `File.arrayBuffer` 与 `TextDecoder`，测试里补了后者、代码改用 `FileReader`。

## STATUS-144：启动页图标、系统栏着色与 EasyTier 设备名（2026-12-04）

用户在外用手机连回家，报了三个问题。前两个都是「按系统的样子做，没按应用自己的样子做」。

**启动页图标糊。** `rememberLauncherLogo()` 把 adaptive icon 画进
`120dp × density × 2` 的位图——3 倍屏要 720px，而 `ic_launcher_foreground` 最大的资源是
xxxhdpi 的 432px，放大 1.67 倍。注释里那句「渲染两倍保持清晰」把方向弄反了：渲染尺寸越大，
越要放大源图。改成 `painterResource` 直接取 mipmap，让 Android 按密度挑源图，只缩不放；
120dp 在 3 倍屏是 360px，安全。颜色按背景亮度取黑或白，与左侧栏同一套。
`rememberLauncherLogo()` 随之删除。

**状态栏图标在深色启动页上看不见。** `enableEdgeToEdge` 的自动判断只看**系统**深浅。
用户应用内设了深色、系统还是浅色，于是状态栏图标取深色，压在深色启动页上就没了
（虚拟键那边碰巧还能分辨，因为导航栏底色不同）。原来只有 `WebScreen` 里按页面背景色算
图标亮暗那段，它在网页组合之后才跑，启动页与配对页没人管。现在在 Activity 层按应用主题
显式设 `isAppearanceLightStatusBars` / `isAppearanceLightNavigationBars`，主题设置变化时重新应用；
网页加载后 `WebScreen` 那段按 `header.bg` 的判断照旧生效，它更准。

**EasyTier 设备名可以自定义。** `hostname` 原来写死 `sevenstation-android`，多台设备接同一个
网络时分不清。`TunnelConfig` 加 `name`，`hostnameOf()` 去掉引号与换行（要嵌进 TOML 字符串
字面量，带引号会把配置写坏），只有空白的输入按空处理、回落到原名。设置页在「本机虚拟 IP」
下面加输入框，框下直接写回退值——M3 的 placeholder 只在聚焦时显示，空字段看起来像没内容。
`HostnameTest` 锁住清洗与回退，13 个单测全过。

真机验证（深色主题 + 应用内深色 + 系统浅色，正是出问题的那组）：启动页 π 纯白、边缘干净，
转圈正常，状态栏与导航栏图标均为白色可见；抽屉、设置页、切会话遮罩一并截图确认。
用户改完设备名后对端可见，确认生效。

## STATUS-143：手机侧栏与设置页原生化（2026-12-03）

这轮把手机上的侧栏从网页搬到 Compose，顺带把设置页的排版按用户已有的两个项目对齐。

**侧栏原生化**。`SidebarDrawer.kt` 是新文件：312dp 宽、末端 16dp 圆角的抽屉，
`surfaceContainerLow` 底色、会话项 24dp 圆角、选中 `secondaryContainer`。列表按
今天/昨天/本周/更早分组，状态点用「转圈 / 绿点 / 灰点」，已完成那个绿是固定的
`#4fa879`——语义色不进动态取色，用户要它一眼可辨。搜索在抽屉内展开输入框，本地过滤。

**谁拥有会话**这一点没变：页面仍是主人，原生只做镜像。`HeaderState` 带上整份列表
（`conversations` / `currentId` / `total`），打开、新建、删除、改名都回传给页面，
所以确认弹窗、正在跑的那一轮、列表高亮的行为跟网页端完全一致，不会出现两份状态打架。
页面侧 `.native-shell .sidebar { display: none }`，但元素留在树里——开合状态由它持有，
`BackHandler` 也靠它。

**踩到的坑**：`__SSList` 的 rename 把侧栏列表项直接交给了 `renameConversation`，而那个
函数要的是打开会话的形状（`session.key` + `state`）。列表项只有 `id`，于是 `id` 是
`undefined`，Core 回「缺少对话标识」。现在从列表项拼一个它要的形状。

**空列表不是 bug**：用户报「左边看不到对话」时，装的 Core 还是 0.5.30，那份 `app.js`
里 `__SSList` 是 0 处。侧栏数据要走 Core，装新版才有。

**设置页排版改了三处**，对照 `E:\Dev\SevenTrip\...\TravelWalletApp.kt` 与
`E:\Dev\ComebackGooglePinyinInput\modern-settings\...\SettingsComponents.kt`：

- 去掉 `Card(surfaceContainer)` 包裹与项间分隔线。两个参照项目都是把 `ListItem` 直接
  铺在背景上、靠分组标题和留白分区；卡片容器会让可点的设置项读成只读的信息块。
- 分组标题缩进 24 → 16dp，与 `ListItem` 的内容边距对齐。
- 每行统一 `heightIn(min = 72.dp)`。单行项 56dp、两行项 72dp 混在一组里会一节高、
  一节矮。`ListItem` 在 material3 1.5.0 没有 `minHeight` 参数；原有的 `clickable`
  必须挪到 `heightIn` 之后，否则点击区只覆盖 56dp。

**深色下切会话的白闪查了三层**，前两层都不是元凶：

1. `WebView` 没设过背景色，默认白；而且 `header.bg` 上报前兜底用的是浅色常量。
2. `html` 没有背景，只有 `body` 有——WebView 的视口画布属于 `html`。
3. **`.overlay` 的底色写死 `rgba(250, 250, 251, .72)`**，72% 不透明的白。打开未缓存的
   会话会盖这层「正在打开对话…」，深色下就是一片白。改成 `--page` 的 72% 混色。

代码块复制按钮与「回到最新」pill 是同样的写死白色，一并改掉。

**多设备同步**：用户报「手机删了，电脑上还在，点进去说对话已不存在」。查 `CenterHub`：
删除、新建、改名三处都只把新列表回给发起请求的那个连接（`SendConversationList(sender)`），
其他设备永远停在旧内容上。改成 `BroadcastConversations()`。同一个坑早年从另一个方向踩过——
那个方法的注释里写着「以前只在 list/new/rename/delete 时推，所以侧栏转圈时有时无」。

页面侧补了一条：收到列表时如果当前打开的会话「原本在、现在没了」，就清空正文回空态并提示
已在另一台设备删除。判定用「原本在」，否则刚新建的对话会误伤。

**顶栏**：三点菜单从 `Popup` + 自绘行换成 `DropdownMenu` / `DropdownMenuItem`，
容器色改用 `--card` 加 6dp 投影（原来用 `--panel`，跟正文同色，深色下菜单项像飘在
正文上）。菜单里的「新建对话」和「设置」都去掉了：加号在抽屉头部，设置进了抽屉底部，
留两处就是重复入口。侧栏底部两项补上了齿轮图标，与「搜索会话」的文字对齐。

## STATUS-142：连接不再一律先等 12 秒（2026-12-03）

用户提出的优化：蜂窝下肯定不在局域网，没必要先试再切隧道；只有连上 WiFi 才值得试直连。
细化时测出一个前提错位，顺着又发现两件事。

**前提错位：有 VPN 时 `activeNetwork` 看不到真实地址。** 实测（FlClash 开着）：

| 网络 | transport | 地址 |
| --- | --- | --- |
| 119 | `WIFI\|VPN` | `172.19.0.1/30`（tun0） |
| 124 | `WIFI` | `192.168.7.167/24` |

用户说「理论上能看到真实 WiFi 地址」对了一半：VPN 的 capabilities 确实保留了 `WIFI`，
但 `LinkProperties` 给的是 tun0 的地址。所以改成遍历 `allNetworks`、剔掉 `TRANSPORT_VPN` 再取。

**第二件事：蜂窝下不能无脑走隧道。** 用户指出有设备靠 ZeroTier/EasyTier 打通到家里，
那种情况下 Core 是可达的。所以判决里「已知路由」优先于链路类型：任一接口与 Core 同 /24，
或任一接口带一条非默认路由覆盖 Core，都算能直连（默认路由 `0.0.0.0/0` 排除，否则 FlClash 全局模式下每条都判通）。

**最终判决**：没网络 → 报错；已知路由 → 直连 12 秒；蜂窝 → 隧道；跨网段 WiFi → 看设置里的新开关
（默认关，开了给 5 秒）；没配隧道时一律短试直连，不给用户一个死界面。

实现上拆成两块：`NetworkState` 负责采集（依赖 Android API），`RoutePlan` 只做判决（纯 Kotlin，
不 import 任何 android 包），九条分支由 `RoutePlanTest` 跑 JVM 单测锁住。

真机验证：家里 WiFi → `wifi 192.168.7.167 reach=same_subnet -> direct`；关掉 WiFi →
`cellular - reach=unknown -> tunnel (cellular)`，隧道启动后页面正常加载。

顺手修的：隧道分支的 `watchdogMs` 原本给了 0，隧道一起来页面就被判超时（日志里 `watchdog fired after 0ms`）。

## STATUS-141：出包搬到 GitHub Actions，只手动触发（2026-12-03）

用户要求 release 都走 Actions 构建，但不允许一推就自动跑，避免滥用构建额度。
`.github/workflows/release.yml` 因此**只挂 `workflow_dispatch`**，没有 `push`、没有 `schedule`。

结构：`verify`（十几秒，在 ubuntu 上）先校六处版本号、发布说明门禁、标签占用，任一不对在起 runner 前就失败；
然后 `desktop`（windows）与 `android`（ubuntu）并行；`publish` 可选，勾上才打标签建 Release。
输入两个：`version` 与 `publish`。

首次实跑遇到的两个问题，都已在脚本与流程里收口：

- **`android-actions/setup-android@v3` 直接撑不住**：它要装 SDK 仓库里早已没有的 legacy `tools` 包，
  `Failed to find package 'tools'` 后在 setup 阶段就挂，APK 构建根本没开始。改成用它预装的 SDK，
  `find "$ANDROID_HOME/cmdline-tools" -name sdkmanager` 定位后装 `platforms;android-37.0` 与 `build-tools;36.0.0`。
- **WiX 扩展在干净环境里不存在**：本机早就装过，runner 上 `-ext WixToolset.UI.wixext` 报 WIX0144。
  两个安装脚本开头现在幂等执行 `wix extension add -g <名字>/5.0.2`（实测已存在时退出码 0）。

同时修掉的：`tauri.conf.json` 停在 0.5.23 与 `Cargo.toml` 对不上；`gradlew` 在 git 里是 `100644`，
ubuntu runner 上必然 `Permission denied`；`versionCode` 手改容易漏，现在由 `androidVersion` 推导
（0.5.26 → 52600）；`build-android.ps1` 写死本机路径，已改成跨平台，并且会验证 `JAVA_HOME\bin\java.exe` 真存在
（这台机器的 PowerShell profile 把 `JAVA_HOME` 指向一个不存在的 `openjdk17\current`）。

**验证结果**（run 47063757906，`publish=false`）：verify / desktop / android 全绿，publish 按预期跳过。
产物：`SevenStationCore-Setup-0.5.26.exe` 44 MB、`SevenStation-Setup-0.5.26.exe` 3.9 MB、
`SevenStation-Android-0.5.26.apk` 33.9 MB（签名指纹校验通过）。

**已发布**：`v0.5.26` 于 2026-12-03T09:02Z 上线（run 47070901699，verify / desktop / android / publish 四个 job 全绿），
是当前 Latest。正文 = 发布说明 + 构建信息表，快照在 `build/release/v0.5.26.md`。

发布路上又撞一个：**`git tag -a` 在 runner 上报 `empty ident name`**——没有配置 committer 身份，annotated tag 建不了。
现在 publish 步骤里先 `git config user.name/user.email` 成 `github-actions[bot]` 再打标签。

**0.5.25 是前一版**（2026-12-02）：它已发布，不要再改它的说明，新内容一律开新版本号。

## STATUS-140：Android 0.5.25 出包（2026-12-03）

Android 客户端第一次能出可覆盖安装的 APK。这一轮解决的都是「装不上 / 装上看不到 / 装完数据没了」这类出包问题。

**签名**：release keystore 放在本机 `%USERPROFILE%\.android\signing\SevenStation\`，同时备份到 NAS 的
`\\Siren\homes\NeKo7inA\Dev\Android Signing\SevenStation\`。两处各有一份口令说明，丢了就再也签不出能覆盖更新的包。
构建脚本 `scripts/build-android.ps1` 读 `SEVENSTATION_ANDROID_KEYSTORE` / `_PASSWORD` / `_ALIAS`，没配就报错退出。

**包体积从 78 MB 降到 33.9 MB**：之前把四个 ABI 的 EasyTier JNI 全打进去了。真机是 arm64，
`abiFilters` 只留 `arm64-v8a`。要发别的架构再加，别默认全带上。

**debug 与 release 必须同签名**，否则 `adb install -r` 报 `INSTALL_FAILED_UPDATE_INCOMPATIBLE`，
手机上只能先卸载——那会把配对信息一起清掉。所以 debug 变体也用 release keystore 签，
两边装来装去都不丢数据（实测：装 release 覆盖 debug，配对、隧道配置、设置全在）。

**图标**：`roundIcon` 之前指向一个不存在的 mipmap，桌面显示成系统默认的安卓头。
现在只留自适应图标 `mipmap-anydpi/ic_launcher.xml`，`roundIcon` 与 `icon` 都指向它。

**日志导出**（关于页 → 诊断）：`AppLog` 把连接、隧道、页面加载的关��写进 `files/logs/app.log`（滚动到 200 KB 截断），
点导出走 `FileProvider` + 分享面板。踩了一个坑：`Intent.createChooser` 会丢掉内层 intent 的
`FLAG_GRANT_READ_URI_PERMISSION`，**chooser 自己也要加一次**，否则系统分享面板读不到文件。
日志里那几条 `Permission Denial: ... FileProvider ... not exported` 是分享面板想生成预览图的警告，不影响分享，别当故障。

**局域网权限**：targetSdk 37 下首次加载页面会弹「附近设备」，那是 `ACCESS_LOCAL_NETWORK`。
拒绝的话 WebView 报 `ERR_LOCAL_NETWORK_PERMISSION_MISSING`，底层表现为超时。

## STATUS-139：蜂窝下走隧道能进页面（2026-12-03）

把手机切到蜂窝数据（Core 在局域网里不可达）打开 App，验证「局域网优先、失败走隧道」这条链。
中间卡了很久，根因只有一个：

**`run_network_instance` 返回成功 ≠ 隧道能转发。** 端口那一刻已经在 listen，但到 Core 的 peer 连接
还没建起来，于是 EasyTier 接受连接后**立刻关闭**。页面看到的是 `ERR_CONNECTION_RESET`（有的路径是
`ERR_EMPTY_RESPONSE`），看起来像 WebView 或 FlClash 的问题，实际是时序。

排查时踩的坑，下次直接照着走：

- `nc` / `HttpURLConnection` 测出「端口通」**不能证明就绪**——`testTunnel` 自带 10 次 × 1 秒重试，
  我手动测的时候隧道早已建好，所以每次都是 200，把方向带偏了两小时。
- `onPageStarted` 要等网络层有响应才回调，**局域网地址不可达时它根本不触发**。看门狗必须挂在
  `loadUrl` 之后，挂在 `onPageStarted` 里等于没挂（这是 STATUS-139 顺手修掉的另一个 bug：蜂窝下
  一直转圈不停）。
- 为排除 WebView 与 EasyTier 不兼容，加过一层 Kotlin 的 TCP 转发（`LocalForwarder`）——不需要，
  已删。EasyTier 的 port_forward 连并发和 keep-alive 都正常。

本机虚拟 IP 只让用户填地址：easyTier 的解析器在没有 `/` 时按 `/32` 处理，纯 IP 合法（服务端配置就是
`ipv4 = "10.77.7.1"`）；`/32` 只描述这一台主机，所以 `configOf` 会补成 `/24`。补前缀是程序的事。

现在 `EasyTierTunnel.start` 在返回前会**轮询 `127.0.0.1:8790/api/ping`**（404 也算通，旧 Core 没这个路由），
拿到响应才算就绪。端口仍绑 loopback，不暴露到局域网。

验证：蜂窝（5G）下冷启动，页面完整加载、侧栏「已连接」、能进对话。

## STATUS-138：`.so` 按 16 KB 页对齐重编（2026-12-03）

现象：装上 App 后系统弹「16 KB」相关的兼容性警告。

原因：NDK r27 默认按 4 KB 链接，两个 EasyTier 库的 `LOAD` 段对齐都是 `0x1000`。Android 15 起有设备用
16 KB 页，这类 `.so` 在上面装不上（或跑不起来）。官方 EasyTier 的 `build.sh` 也没带这个参数，所以照抄会踩到。

改法：`RUSTFLAGS` 加 `-C link-arg=-Wl,-z,max-page-size=16384`，两个库重编（各 6~8 分钟），
`llvm-readelf -l` 的末列从 `0x1000` 变成 `0x4000`。构建脚本末尾加了校验，不对就报错。

顺带确认：APK 里五个 `.so`（含 androidx 与 ML Kit 那两个）现在全是 `0x4000`，
`zipalign -c -P 16` 报 `Verification successful`。

注意 APK 内 `.so` 的**文件偏移**对齐与加载段对齐是两件事：前者由 AGP / zipalign 管，一直是对的；
警告来自后者。

## STATUS-137：EasyTier JNI 打通，隧道接进加载链路（2026-12-02）

STATUS-135 验证了 no-tun + port_forward 的思路（本机探针），这一段把它搬进 App：

- 编了 `libeasytier_ffi.so` 与 `libeasytier_android_jni.so`（EasyTier v2.6.4，只 arm64-v8a，共 24 MB），
  一起放在 `src/SevenStation.Android/app/src/main/jniLibs/arm64-v8a/`。
- `EasyTierTunnel` 起 no-tun 实例，`[[port_forward]] 127.0.0.1:8790 → <Core 虚拟地址>`，WebView 只需连本地端口。
- 设置页「回家通道」写五个 `tunnel.*` 键；「测试连接」起隧道后连一次 Core。
- `WebScreen` 直连失败时**自动试一次隧道**，成功就改从 `127.0.0.1:8790` 加载；`NativeBridge` 的信任边界
  放宽成一组 host（配对地址 + 127.0.0.1）。离开该页时停掉实例。

**唯一改的第三方源码**是 `easytier-android-jni/src/lib.rs`，给 `unsafe extern "C"` 加
`#[link(name = "easytier_ffi")]`。不加的话编得出来，一 `loadLibrary` 就报
`cannot locate symbol "collect_network_infos"`——Rust 的 cdylib 允许留未定义符号，而 Android 的
linker 按 `RTLD_LOCAL` 加载，**先把 ffi 塞进 apk 再 loadLibrary 不够**，必须做成真正的 `DT_NEEDED`。

构建过程固化成 `scripts/android/build-easytier-jni.ps1`，踩过的坑（NDK 镜像、protoc、libclang、
`RUSTFLAGS` 里的 `-L` 必须是 Windows 路径）记在 `docs/research/easytier-build.md`。

**未验证**：真机上隧道拉起来之后能不能真的连到 `10.77.7.77:8787`。库加载这一步已通过
（不再崩），配置也写进手机了，但点「测试连接」那一下设备被拔掉，结果没看到。

## STATUS-136：Core 自己拉起执行代理（2026-12-02）

现象：不打开 Control 时，客户端显示已连接，但发消息报「执行代理没连上」；打开 Control 后再发就正常。

原因：计划任务「SevenStation Core Runner」是 `InteractiveToken` 按用户注册的，**只有登录时自动触发**，
而**只有 Control 会 `schtasks /run`**。装包会重启服务并换掉两个二进制，代理进程随之消失，于是
「升级 → 没开 Control → 代理不在」这条路上没人负责把代理拉回来（Core 只有 `/api/runner` 会去探，
探到没连也不会动手）。

改法（都在 Core 侧）：

1. `RunnerClient.KickTask()`：`schtasks /run /tn "SevenStation Core Runner"`，免提权，**15 秒节流**
   （状态接口探得很频繁，不节流会刷一堆 schtasks）；任务不存在（用户从没开过 Control）时静默失败。
2. `TryConnect()` 连不上时调用它——所以任何一次失败的探测都会顺手把代理拉起来。
3. 服务启动 8 秒后主动 kick 一次：装包重启后自动恢复，不用等用户开 Control。
4. `PiHost.Start` 在 `TryConnect()` 为空时 kick 并**最多等 3 秒重试**（6 × 500 ms），
   代理晚到一秒就不再变成一次失败的消息。

## STATUS-135：no-tun + port_forward 方案验证通过（2026-12-02）

用官方 `easytier-core 2.6.4` 在本机起了一个 **no-tun** 探针实例（加入现有的 `Numeron` 网络，
`[[port_forward]] 127.0.0.1:8790 → 10.77.7.77:8787`），验证客户端设计的核心机制：

```
GET http://127.0.0.1:8790/        → 200, 13272 bytes   （Core 首页，通路成立）
GET http://127.0.0.1:8790/api/ping → 404              （生产 Core 还是旧版，没这个路由）
```

`easytier-cli peer` 显示网络里有 4 个节点：本机探针、`10.77.7.1 Shiva`（腾讯云，557 ms）、
`10.77.7.3 Phoenix`（0.45 ms）、`10.77.7.77 Bahamut`（本机，193 ms）。

**结论**：手机端不需要 VpnService、不需要 TUN 驱动——一个本地端口 + WebView 指向 `127.0.0.1:8790`
就能把虚拟网里的 Core 映射出来。设计稿第四节、第六节的假设成立。

**两个观察**：

- 本机访问自己的虚拟 IP 也要 193 ms（EasyTier 内部转发回环），说明隧道模式有明确的每请求开销，
  「局域网优先、失败才走隧道」的策略是必要的，不是优化。
- `/api/ping` 要装新 Core 才会出现在生产上。

清理：探针配置含真实网络密钥，已删除；`work/easytier-test/` 只留官方二进制备后续测试。

## STATUS-134：设置页退出方向、打开设置前收抽屉（2026-12-02）

两处都只有原生侧要改，装 APK 即生效：

- **退出方向反了**：`AnimatedVisibility` 的 exit 用的是 `NavMotion.exit()`，那是「被覆盖页面」的行为
  （向左退 1/4 并缩小），所以退出看着像往左滑。改成 `NavMotion.popExit()`——向右退出、缩放到 0.90，
  与 `enter()` 的方向对称。
- **抽屉一直开着**：点侧栏「设置」进原生页面时，页面的抽屉还开着，退出设置后又露出来。现在
  `onOpenSettings` 在打开设置页之前先 `__SSRun('closeSidebar')`。放在原生侧而不是页面里，是因为
  页面改动要重装 Core 才生效。

## STATUS-133：设置页接上 NavMotion 动效（2026-12-02）

设置页的页面切换之前是 `when (page)` 直接替换，没有过渡。现在两处接上 `NavMotion`（参数照 PixelText
的 DEFAULT，早就放在 `NavMotion.kt` 里，只是没用）：

- **设置页打开/关闭**：WebScreen 里给 `SettingsScreen` 包 `AnimatedVisibility`，用 `NavMotion.enter()/exit()`。
- **设置页内部换页**（根页 ↔ 字体/回家通道/状态/关于）：`AnimatedContent` + `NavMotion.forward()/back()`，
  方向按 `Page` 的 ordinal 判断（子页面只会从根页进、回根页）。

弹层自带动画，不用另加。

**这一版没在真机上验证**：编译通过，但装的时候手机断开了（`adb devices` 为空）。

## STATUS-132：设置页按 Android 惯例分页（2026-12-02）

STATUS-131 把组件换成了 M3，但信息架构还是桌面端那套「卡片摊平」。这一版按正常 Android 设置页重做：

```
设置
├─ 外观   主题（弹层单选）/ 配色（弹层，带色点）/ 字体大小（子页面）
├─ 高级   回家通道 [开关]（点行进子页面）
└─ 其他   状态 ›（连接 / 地址 / Core 版本 / Agent / 最近工作区）
          关于 ›（应用版本 / 仓库 / 许可证 / 致谢）
```

- **枚举值走 `ModalBottomSheet` 单选**，不在根页摊一排按钮。
- **只读信息搬去状态页**，根页只留入口和当前值。
- **关于页写应用本身**：版本、仓库、GPL-3.0、致谢（Pi、EasyTier 可点击）。
- **弹层底色用 `surfaceContainerHigh`**：默认的 `surfaceContainerLow` 在深色下几乎和背景同色，看不出层次。
- **语义色不参与动态取色**：「已连接」固定 `#4fa879`（`StateConnected`），其余（卡片、开关、弹层）全走
  `MaterialTheme.colorScheme`。用户 2026-12-02 明确：状态色固定，常规容器色跟着壁纸。

已知待办：关于页的版本号取的是 APK 自己的 `versionName`（现在 `0.1.0`），与 Core 的 `0.5.25` 不一致，
发版前要给 Android 定一套版本策略。

## STATUS-131：设置页改成纯 Material 3（2026-12-02）

之前那版是「照页面的纸白色自己画卡片和分段条」，看着像 M3 但不是。改成完全按 M3 搭：

- `Scaffold` + `TopAppBar`，分组用 `Card`（`surfaceContainer`），主题与字号用 `FilterChip`，
  开关用 `Switch`，输入用 `OutlinedTextField`，颜色一律取 `MaterialTheme.colorScheme`（动态取色）。
- 设置页**不再取页面的调色板**：它是独立界面，有自己的 M3 身份。顶栏仍跟页面走（那是在页面之上的一层）。
- 深浅跟随 app 的「主题」设置（`system/light/dark`），不是只看系统——否则选「浅色」时页面浅了、设置页还深。

**踩到一个坑**：`SingleChoiceSegmentedButtonRow` + `SegmentedButton`（M3 1.5.0）**点了没反应**，
同样的点击在 `FilterChip` 上正常。原因没查到底（试过 `icon = {}`、`Modifier.weight(1f)`、默认 icon 都不行），
先按「能用优先」换成 `FilterChip`——同为 M3 组件，视觉一致。

## STATUS-130：设置页的「高级设置」与 Core 的探活接口（2026-12-02）

**设置页**：底部新增「高级设置」卡片，目前只有一项「回家通道（EasyTier）」，默认关闭。打开后出现
网络名、网络密钥、Core 虚拟地址、中继/对端（可空）四个字段，存本机 `SharedPreferences`
（`TunnelStore`，键前缀 `tunnel.`），不进 Core、不进配对码——这是用户自己 EasyTier 网络的东西。
网络名、密钥、Core 虚拟地址三项填齐才算可用（`TunnelConfig.usable`）。

**Core**：新增 `GET /api/ping`，无鉴权，回 `{"ok":true,"version":"0.5.25.0"}`。用途是客户端选地址时
先探一次可达性，比走 WebSocket 握手快，也能把「连不上」和「令牌错」分开。

实测边界（本机回环）：可达 222 ms（含 PowerShell 自身开销），不可达 3182 ms——**不可达的耗时由
TCP 连接超时决定，不是接口本身**，所以客户端侧超时定 1.2 秒（设计稿第四节）。

EasyTier 引擎本身还没接（JNI `.so` 未引入），现在只是把配置入口和判定接口准备好。

## STATUS-129：配对时不再让人选网段（2026-12-02）

Control 生成设备令牌时，只要 Core 监听 `0.0.0.0` 就会把每块私网网卡都列成候选。这台机器上一度有 4 个
（以太网、ZeroTier 两块、VMware 两块），用户得自己判断手机能到哪个。三处改动：

1. **过滤虚拟网卡**：VMware / Hyper-V / VirtualBox（按名称与描述匹配）不再出现；只有当机器上除了它们
   没有别的地址时，才退回去用它们（否则一台只挂隧道的机器会变成「没有候选」）。
2. **排序**：有线/无线网卡排最前，其次是其它实体网卡，然后是 ZeroTier / Tailscale / EasyTier / WireGuard
   这类隧道网卡，虚拟网卡垫底。对话框默认选中第一项，所以第一次打开就是对的。
3. **只有一个候选时不显示下拉**，直接用那个地址；**记住上次选的地址**（`localStorage['sevenstation.deviceAddress']`），
   下次生成令牌默认选中它。

改完这台机器上是：`192.168.7.230（以太网 11）` → `10.77.7.77` → 两块 ZeroTier。

这一步是为了 EasyTier 做准备：内置以后在家里走局域网直连、在外面走隧道，用户不需要知道「网段」是什么。

## STATUS-128：返回键不再依赖缓存的侧栏状态（2026-12-02）

STATUS-127 让页面把 `sidebar` 推给原生，但实测仍会「打开侧栏按返回直接退出」。
两处原因叠在一起：一是页面里的状态推送是异步的，`header` 可能还是上一帧的值；
二是装完 Core 后 app 里跑的可能仍是旧的 `app.js`（那版根本不推 `sidebar`）。

改法：不再读 `header.sidebar`。`BackHandler` 直接 `evaluateJavascript` 问页面
「抽屉开着吗」，顺手关掉，回调返回 `true` 就只消费这一次返回、否则再走网页历史或 `finish()`。
页面是这份状态的唯一所有者，原生不去缓存它。

验证：同一台手机、同一个 APK、生产 Core，点 `≡` 打开抽屉后按返回（无论是等两秒还是立刻按），
都是只收抽屉、app 不退；再按一次才退出。

## STATUS-127：侧栏开着时返回键先收侧栏；设备列表只留未移除的（2026-12-02）

**返回键**。侧栏是页面里的 DOM 状态，原生那层看不见，所以按返回直接退出了 app。现在页面在
`syncNativeHeader()` 里多推一个 `sidebar` 字段（`setSidebar()` 每次变化都推一次），原生 `BackHandler`
的顺序改成：设置页 → 侧栏（调 `__SSRun('closeSidebar')`）→ WebView 历史 → `finish()`。
真机验证：抽屉开着按返回只收抽屉、app 不退；再按一次才退出。

**设备列表**。Control 的「添加设备」原来把撤销过的设备也列出来，每台一行「已移除 · xxx」。
生产上三条记录里两条是已移除的。现在 `loadDevices()` 先 `filter(device => !device.revokedAt)`，
列表与计数都只算当前在用的。

## STATUS-126：装 Core 不会关掉旧 Control（2026-12-02）

用户装新包时发现托盘里的 Control 还在跑。安装日志里是这样：

```
CustomAction KillRunningOnInstall returned actual error code 1603 but will be translated to success due to continue marking
```

**根因**：`WixQuietExec` 用的那个 Property 值不会被展开。写在 `<Property Id="KillRunningOnInstall" Value="&quot;[System64Folder]taskkill.exe&quot; ..." />`
里的 `[System64Folder]` 一直是字面量（编译时那条 WIX1077 警告就是在说这个），CreateProcess 拿到的可执行文件路径
不存在，操作直接 1603 失败；`Return="ignore"` 又把错误吞了，于是「安装成功、进程没关」。

**修法**：改成两步——一个 `Type=51` 的属性赋值操作先把展开后的命令行写进 `KillRunningOnInstallCmd`，
再让同名的 deferred `WixQuietExec` 操作去读它。脱机验证过：赋值后日志里是
`"C:\WINDOWS\system32\taskkill.exe" /F /T /IM NoSuchProcess.exe`，操作正常执行、没有 1603。
`RemoveRunnerTask` 与 `KillRunningOnRemove` 是同一个病，一起改了。

验证办法（不碰生产、不用提权）：写一个 `Scope="perUser"` 的探针 MSI，同样调用一次指向不存在进程的 taskkill，
非提权 `msiexec /i /qn /l*v` 就能看到操作有没有真的启动。`perMachine` 的包在非提权会话里必然 1603，
拿它测什么都测不出来（第一版探针就栽在这）。

## STATUS-125：添加设备的二维码扫不出来（2026-12-02）

用户反馈 Control 里「添加设备」的二维码扫不上。截图看二维码本身是完整的：问题在**像素密度**，
150 px 里塞了 41 个模块（约 3.3 px 一个），带 64 字符令牌的 URL 就是这么密，手机正常距离对不上焦。
另外对话框内容在默认 720×626 窗口里放不下，`86vh` 撑满后要滚动。

改了三处（`dist/index.html`）：

- 二维码 150 → **200 px**（模块约 5 px），`.qr-panel` 加 `flex: none` 防止被压。
- 令牌生成后隐藏顶部那段说明，把高度让给二维码。
- `.result` 内边距收紧。

验证用离屏渲染：把 Control 的真实 CSS + 生产 Core `/api/qr` 返回的真 SVG 拼成预览页，720×626 截图，
整块内容一屏放下、模块清晰。没有动生产服务。

顺带记：Control 窗口默认 720×626、最小 620×560，对话框高度按 `86vh` 走，
往这个对话框里加内容前先按 626 算一遍。

## STATUS-124：返回键语义（2026-12-02）

已连接后主界面按返回是退出 app，不再回到配对页（用户 2026-12-02 定）。顺序：先关原生设置页，
再走 WebView 历史，都没有就 `finish()`。配对页现在只能从「重新配对」进。


## STATUS-123：三个真机反馈修复（2026-12-02）

用户报的问题，都修了。

**一、切深色会断连**。根因是 Activity 没声明 `configChanges="uiMode"`，切深浅色时整个 Activity 重建、
WebView 跟着重载：连接断开、滚动位置和输入内容全丢。补上 `uiMode|fontScale|screenSize|…` 后 Activity 不重建，
页面靠自己的 `prefers-color-scheme` 监听原地换色，连接不动、滚动位置保住。
但这样就暴露出第二层：页面换完色没告诉原生，顶栏还停在旧色。`appearance.js` 的系统切换监听里
要同时调 `syncNativeHeader()`（页面与壳的配色约定反过来也靠这行喂）。

**二、`⋯` 菜单跑到屏幕左边**。`DropdownMenu` 自己往左挪到能放下，锚点在最右侧时它只能横跨全屏。
改成 `Popup`：`Alignment.TopEnd` + 偏移 `(-12dp, 58dp)`，菜单宽度固定 248dp，上下文占用改成左键右值一行。

**三、侧栏顶部的收起行多余**。原生已经有 `≡`，Web 侧栏那行只在非壳环境有用：
`.native-shell .sidebar-head { display: none; }`。

正文与侧栏内容继续用 Web，这轮不动。


## STATUS-122：Android 设置页原生（2026-12-02）

接着顶栏，把设置页也搬到 Compose。手机上点侧栏的「设置」不再进 Web 那张卡片，而是打开原生屏。

- **存在哪**：外观（主题、配色、字体大小）是**每台设备自己的偏好**，存在 Android 侧 `SharedPreferences`
  （`AppearanceStore`，与配对信息同一个 `sevenstation` 文件），不进 Core。连接、Agent、工作区只读展示。
- **页面怎么跟上**：`appearance.js` 启动时先问 `SSNative.readAppearance()`，拿到就用，拿不到才读 localStorage。
  原生改设置 → `__SSApplyAppearance(json)` → 页面 adopt + `applyAppearance()` + `syncNativeHeader()`，
  于是页面、顶栏、设置页自身一起换色（实测点「暖砂」整屏立刻变）。
- **字号**分对话正文 / 过程区 / 界面三个区域各四档，与 Web 版同 id（`s`/`m`/`l`/`xl`）。

窗口层面的修正（一开始没做对，截图里看出来）：

- 状态栏与底部导航栏都是白条。`Box` 现在用页面 `--panel` 色铺满整窗口，两栏改用透明 scrim
  （`enableEdgeToEdge(statusBarStyle/navigationBarStyle = SystemBarStyle.auto(TRANSPARENT, TRANSPARENT))`），
  内容自己 `safeDrawingPadding()`。
- **状态栏图标颜色跟页面亮度走、不跟系统主题**：页面可以被设置页强制成浅色或深色，
  所以用 `header.bg` 的亮度算 `isAppearanceLightStatusBars` / `isAppearanceLightNavigationBars`。

真机验证：主题（跟随系统/浅色/深色）、四个配色、三个区字号都实时生效且重启后仍在；
连接显示地址与 Core 版本（0.5.25.0），Agent 显示「Pi 1.7.0」，最近工作区列出三条。
顺手把工作区路径的正斜杠统一成反斜杠，界面才会把它们做成可点链接。

遗留：侧栏仍是 Web 的（抽屉从顶栏下方展开）；模型选择、技能、扩展页也还在 Web 里。


## STATUS-121：Android 顶栏改原生（2026-12-02）

手机上顶栏一行塞了面包屑、上下文占用和四个图标，被压成 `帮…`。用户定的路线是渐进原生化：
最终全会原生，先把壳（顶栏、设置页）搬走，内容层继续用 Web。这轮先做顶栏，把双向桥跑通。

- **Web 侧**：检测 `window.SSNative`，有就加 `native-shell` 类，CSS 把 `.topbar` 藏起来；
  `syncNativeHeader()` 在 `renderHeader()` / `renderComposerState()` 里推送标题、工作区、是否工作中、
  上下文占用、主题、哪几个动作可用；`window.__SSRun(action)` 接收原生回传的动作。
- **Android 侧**：`NativeBridge.kt` 注入成 `SSNative`，`NativeTopBar.kt` 用 Compose 画顶栏，
  左边开抽屉、中间标题+工作区、右边 `⋯` 菜单（上下文、压缩、文件、终端、导出、新建对话）。

两个容易踩的点：

- **`WebView.url` 在 JavaBridge 线程读不可靠**，第一次接上去时状态一直同步不过来（顶栏恒为「新对话」）。
  改成在 `onPageStarted` 里把 host 存进 `NativeBridge`（`@Volatile`），信任判定用那份。
- **原生顶栏不能直接跟 Material 配色**：系统深色时贴浅色页面会很穿。颜色改为直接取 `styles.css` 的调色板
  （`#f7f7f9`/`#17181b`、文字 `#1a1a1d`/`#ecedf0`），菜单的 `containerColor` 与 `MenuDefaults.itemColors` 也一起覆盖。

另外 `material3` 不传递图标包，用 `Icons.Filled.*` 要显式加 `androidx.compose.material:material-icons-core`。

**颜色修正**（用户当场指出的方向错误）：第一版里顶栏浅、正文也浅，而系统是深色。根因不在顶栏：
`themes.xml` 的 parent 是固定的 `android:Theme.Material.Light`，**WebView 的 `prefers-color-scheme` 读的是应用主题、不是系统设置**，
所以页面永远认为自己是浅色，顶栏再跟过去就一起错了。修法是补 `values-night/themes.xml`（parent `android:Theme.Material.NoActionBar`），
页面默认 `theme: 'system'` 就能跟着系统走。顶栏的色也不再写死纸白，`syncNativeHeader()` 把
`--panel` / `--text` / `--text-mute` / `--border` 的 computed 值推给 Compose，换调色板也跟得上。
实测系统深色→整屏深色（顶栏与正文一致）、切浅色→整屏浅色。

真机验证：标题与工作区跟随会话变化、浅色页面配浅色顶栏、`⋯` 菜单项能驱动页面（点「新建对话」真的回到空态）、
`≡` 能打开 Web 侧栏。目前抽屉从顶栏下方展开，没有盖住顶栏，先留着。

下一步：设置页原生（手机版只留外观、连接、Agent、最近工作区），设置改存原生侧。


## STATUS-120：新建对话改走空态，客户端各自记住上次会话（2026-12-02）

用户提两条：打开客户端直接进上次那次对话，但**每个客户端记自己的，不要互相干扰**；
新建对话不要立刻弹选路径，而是直接进右侧的新对话界面，用户自己操作。两边都改了，桌面和手机共用一份前端。

- `newSession()` 不再调 `askCwd()`，改成切到空态（清 `currentKey`、窄屏收起抽屉、聚焦输入框）。
- `askCwd(onPick)` 支持回调；空态那个下拉选目录**只更新 `lastCwd`，不建会话**，真正建会话发生在发出第一条消息时。
- 上次会话记在 `localStorage['sevenstation.lastConversation']`——按设备存，桌面和手机天然不互相拉扯；
  首次拿到 `conversation_list` 时恢复一次，会话被删就不恢复。
- `isNarrow()` 与 CSS 的 860px 断点对齐，窄屏下新建/打开对话自动收起抽屉，否则抽屉盖住右侧界面。

真机验证：新建对话进空态且不弹框、选目录后停在空态且下拉更新、重启 App 直接回到上次会话。

顺手修一处：`askCwd` 的「开始」原来靠 `startSession` 内部关框，回调化之后框不关了，改成在 `askCwd` 里统一关。


## STATUS-119：Android 扫码配对真机打通（2026-12-02）

用户扫屏幕上的二维码，全链路走通了：识别 → 存配对 → 打开 WebView → 申请本地网络权限 → 页面加载 → WebSocket 鉴权通过（左下「已连接」）。
临时 Core 跑在 `work/android-test/home`、绑 `192.168.7.230:8899`；**撤掉 `adb reverse` 后仍显示已连接**，证明是 Wi-Fi 直连，不依赖 USB。

过程中挖出三个真问题，都改了：

- **Android 17（API 37）的 `ACCESS_LOCAL_NETWORK`**：targetSdk 37 的 App 必须声明并运行时申请，否则 WebView 直接报
  `net::ERR_LOCAL_NETWORK_PERMISSION_MISSING`，底层 TCP 表现为**超时**（不是拒绝），很容易误判成防火墙或服务没起。
  现在 `AndroidManifest.xml` 声明了，`WebScreen` 进入时自动申请、授权后 reload，错误页在识别到该错误时给「授权」按钮。
- **`allowBackup` 默认 true 会把配对令牌备份到云端**：`pm clear` 之后 `core.base`/`core.token` 自己回来就是证据。
  改成 `false` 并加了 `res/xml/data_extraction_rules.xml`（云备份与设备迁移都排除 sharedpref）。
- **错误态没有出口**：原来只有一行「打不开 …」，用户只能按返回键脱身。现在给「重试」和「重新配对」（后者会清掉配对记录）。

**环境侧的坑（不是产品问题，但会让人卡住）**：Windows 防火墙里有两组 `SevenStation.Core` 规则——`Allow/Private` 与 `Block/Public`，
后者是以前弹窗时点了「取消」记下的，而这块以太网被判成 **Public**，于是局域网入站全被拦。测试期间临时禁用 `Block/Public`、
加一条只放行 `192.168.7.0/24` 的入站规则；`Allow/Private` 测完已恢复启用。
另外手机开着 FlClash 的全局 VPN 时会给出 `ERR_EMPTY_RESPONSE`（代理接了连接再关掉），排查时先关 VPN。

**本机其实早就有 JDK 17**：`C:\Users\7inaBranford\scoop\apps\temurin17-jdk\current`（Temurin 17.0.20.1），`JAVA_HOME` 也配好了。
之前为了编译 Android 下载到 `work/jdk17x` 的那份（305MB）已删，`assembleDebug` 用系统 JDK 重新跑过，正常。

**真机跑完了一轮**（阶段 0 验收）：发消息 → 用户气泡立即出现 → 工作步骤 → 流式正文 → 结束，
路径渲染成可点链接，模型是 `auto / Deepseek-V4.1-Flash`。顺带抓到一处界面 bug：新建对话的工作区输入框
placeholder 写成 `'D:\work\project'`，JS 里 `\w`、`\p` 不是合法转义，反斜杠被吃掉，显示成 `D:workproject`。
已改成双反斜杠，重新构建后真机确认。

验证还剩一件：扫码必须真人拿手机对着屏幕，adb 无法模拟相机。


## STATUS-118：全仓代码注释按新标准整理（2026-12-02）

用户给了三条判据，比原来「默认不写、只用英文」更细：

- **该保留（甚至主动补充）**：业务规则与历史背景、硬件或环境约束、非直觉的技术取舍
- **必须删**：复述语法和逻辑的废话、AI 找借口/打补丁的说明（把 hack 写成道理）、过时或与代码不一致的

结果：全仓代码注释里的中文清零，2094 行 → 0，112 个文件，21 个提交（`b4fbbe5`..`785952e`）。
只剩两处英文注释里带中文示例（讲中文标点会被路径吞掉），有意保留。`docs/` 下的 Markdown 不动——那是正文。

**抓到 4 处「与代码不一致」**，其中两处是功能改了注释没跟：思考块早就有 `prefs.thinkItalic` 开关，
注释还写「不用斜体」；打包产物 0.5.17 起就是 `setup.exe`，两个打包脚本的注释还写 `.msi`。

**批量替换踩了一次坑**：导出脚本把两段不相邻的注释当成一个连续块，中间的 `let full = plain_path(...)`
跟着被删，`cargo check` 报 `cannot find value 'full'`。之后的脚本都加了防护：替换区间出现非注释行就中止。

验证：`dotnet build SevenStation.slnx`、42 个界面测试、两个 `cargo check`、guard 单测 18 条、四个 wxs 的 XML 解析全过。
**Android 那三个 Kotlin 文件没法编译验证**：这台机器只有 JDK 11，没有 AGENTS.md 里写的 temurin17，`gradlew` 起不来；
只做了 `/** */` 配对与括号平衡检查。要真验证得先装 JDK 17。

注释标准已交给另一个对话补进 `project-conventions` 技能；本地 `AGENTS.md` 的构建命令同时改成 `.slnx`。


## STATUS-117：v0.5.25 已发布（2026-12-02）

从 v0.4.1 以来第一次发版，中间 139 条提交。标签 `v0.5.25`，Release 标题就是标签，
两个 setup.exe 加各自的 .sha256 放在同一次发布里：

https://github.com/huaxianyan/SevenStation/releases/tag/v0.5.25

- 正文 = `docs/release-notes/v0.5.25.md`（32 行，门禁通过）+ `build/release/v0.5.25.md` 里的构建信息表
- 发布说明按「新功能 / 问题修复」分开写，把 0.4.1 以来的累积讲清楚了
- 覆盖升级兼容 0.4.1 及之后；数据目录不动

**下次发版照这个流程**：改版本号（Core csproj + 两个 Cargo.toml/lock）→ 写 `docs/release-notes/v<版本>.md`
→ 跑 `build-installer-center.ps1` 与 `build-installer-client.ps1`（**别加 -SkipPublish**，见 STATUS-116）
→ 生成 `build/release/v<版本>.md`（说明 + 构建信息表，注意反斜杠别被当成转义）→
`git tag -a v<版本>` 并推送 → `gh release create ... --verify-tag --title "v<版本>" --notes-file build/release/v<版本>.md`。

**拼构建信息表时踩了一次转义坑**：Python 三引号里写 `%ProgramData%\SevenStation.Core	oken.txt`，
`	` 变成制表符，表里成了 `oken.txt`。写带反斜杠的正文要么用 `chr(92)` 拼，要么写完 `grep` 检查一遍。


## STATUS-116：0.5.24 首次打包把服务装丢，已修复（2026-12-02）

用户装 0.5.24 后 Core 起不来。现象是服务根本不存在，`C:\Program Files\SevenStation Core`
里 341 个文件在、唯独没有 `SevenStation.Core.exe`。

**根因是打包方式，不是代码**。`build-installer-center.ps1` 自己 publish 时会带
`-p:FileVersion=0.<年>.<MMDD>.<HHMM>`（注释里写着 0.4.x 版本回绕的旧坑），这次用了
`-SkipPublish` 复用 `build-release.ps1` 的产物，那份 exe 带的是 csproj 的 `0.5.24.0`，
比已装的 `0.26.1201.134` 小。MSI 在 costing 阶段记：

```
Disallowing installation of component: {86036D2D-…} since the same component with higher versioned keyfile exists
```

整个 exe 组件被跳过，`ServiceInstall` 跟着不执行 → 文件不装、服务不注册。

修法：重新跑不带 `-SkipPublish` 的打包（exe 变成 `0.26.1202.0412`），用户卸载残留后重装，
服务恢复。脚本的 `-SkipPublish` 分支现在校验 exe 版本格式（`a20e6cc`）。

**排查手法**（下次直接照做）：`Get-Service` 为空 → 看安装目录里 exe 在不在 →
`%TEMP%\Seven_Station_Core_*.msi.log` 搜 `Disallowing`；用 WindowsInstaller COM 读 MSI 的
`File` 表拿 `CoreExe` 的版本，跟已装的一比就知道谁高。

**附带确认**：卸载列表里「Seven Station Core」有两条是正常的（Burn bundle + 内部 MSI 各一条），
不是装重了。


## STATUS-115：「回到最新」拉到底也不消失（2026-12-02）

用户报：过程区翻上去之后浮出的「回到最新」，即使拉到底也还在，得点一下才收。

**根因不在滚动判定本身**。先在 jsdom 里补尺寸 mock 验了一遍逻辑（翻上去显示、拉到底隐藏），
完全正确；再用 CDP 在真浏览器里跑真实 `app.js`，也对。问题在**内容不足一屏**的那条路上：

- `stuck`（用户往上翻过）按对话存在 `workScroll` 里，重画后恢复；
- 内容不足一屏时 `work-body` 没有滚动条，**`scroll` 事件永远不会触发**，
  所以 `stuck` 再也回不到 false，pill 就一直挂着——点一下才被清掉，正好对上用户描述。

修法：`syncPill()` 与首帧 `requestAnimationFrame` 都先看「实际能不能滚」
（`scrollHeight - clientHeight > 1`）；不能滚就不显示 pill，并把 `stuck` 复位、顺手存回去，
这样以后内容再变长也不会自己冒出来。

测试 `work-latest-pill.test.js`（能滚时显示/消失、不能滚时不显示、复位后不冒出来）。
真浏览器验证用 `build-scroll-probe.mjs` 生成跑真实 `app.js` 的页面 + CDP 驱动（`work/pr-panel/cdp-*.mjs`）。

**顺带记下的坑**：用 `String.prototype.replace` 拼 HTML 时，替换串里的 `$'`、`$&`、`` $` ``
会被当成替换模式解析，把代码内容破坏掉（表现为莫名其妙的 SyntaxError）。
给模板字符串做替换必须传函数：`.replace('</body>', () => html)`。


## STATUS-114：过程区「展开样式」补丁合入（2026-12-02）

外部开发者按 `docs/work-panel-collapse.md` 的交接做了过程区的一种可选呈现方式，用户收到的
`过程区展开样式.zip` 里是 patch + 完整文件 + 说明。评审后合入。

**补丁本身**（基于 `b2d22ab`，干净应用）

- `prefs.workFlat` 开关（localStorage `sevenstation.workFlat`），设置 → 外观 → 过程区，默认折叠。
- 展开样式：思考全文斜体铺开、工具内容在行头下、跑完当场收起、无外层滚动框（代码块各自限高 60vh）。
- 只加分支与新函数，折叠样式原有逻辑一行没动；测试 40 + 9 条。

**合入后补的**：统一规则「**展开的步骤不显示摘要，收起的才显示**」。
原实现让思考重复显示两遍（行头摘要 + 下面全文）。这条做在 CSS 里——
`.st-item.st-flat:not(.is-collapsed) .st-sum { display: none; }`——
思考、正在跑的步骤、以及以后新增的步骤种类都自动符合，不用逐个特判。
新增 `work-flat-summary.test.js` 守住规则与 `is-collapsed` 的切换。

**接受的取舍**：展开样式主动打破了「过程区只能有一个滚动框」这条不变量（用户 2026-12-02 确认接受）。
作用域限定 `.work.is-flat`，折叠样式不受影响。

**评审时记下的、与本补丁无关的老问题**：`work-latest`（「回到最新」）拉到底后仍不消失，
得点一下才收。用户说后面再修。

工具：`scripts/ui-tests/export-work-preview.js` 走真实渲染路径导出两种样式的静态页
（`work/pr-panel/preview-*.html`），再用 headless Edge 截图对比——审过程区这种纯前端改动时比读代码直观。


## STATUS-113：Android 阶段 0 开工——工程骨架、配对页、WebView（2026-12-02）

按 `docs/research/android-plan-2026-11.md` 的落地顺序，第 3 步「Android 阶段 0」开工。
前两步（Core 配对接口、Control 添加设备）早已完成；这次从零建 `src/SevenStation.Android/`。

**规划与实际的两处偏差（已按实际做）**

- 规划写的是配对码兑换（`/api/pair/new` + `redeem`）。实际落地的是 Control 直接 `POST /api/devices`
  拿设备令牌，二维码内容就是一条完整地址 `http://<私网>:8787/?token=<令牌>`。所以手机端不需要兑换，
  扫码/粘贴解析出 URL 直接加载。
- 规划按 Android 16 / API 36 写。主力设备已升 **Android 17 / API 37**，按规范「targetSdk 跟随主力设备」
  直接上 `compileSdk 37` / `targetSdk 37` / `minSdk 26`。

**技术基线（2026-12-02 核对）**

- AGP **9.1.1**（8.13 最多到 API 36.1，要 37 必须 9.x），Gradle **9.3.1**，build-tools 36.0.0，JDK 17。
- AGP 9 的变化：**内置 Kotlin，不再 apply `org.jetbrains.kotlin.android`**（apply 了直接报错），
  Compose 编译器插件仍要显式加；SDK 等级换成新 DSL `compileSdk { version = release(37) }`、
  `minSdk { version = release(26) }`、`targetSdk { version = release(37) }`。
- Compose BOM **2026.11.01**（material3 **1.5.0** 已稳定，`MaterialExpressiveTheme` 是公开 API；
  技能里记的「1.4.0 稳定、Expressive 还是 internal」已过时）。主题走动态取色，API 31 以下回落基线配色。
- 动效照 **PixelText** 的 `NavigationTransitions.kt`（DEFAULT 那套）：前景滑入/滑出 300ms、
  背景走 1/4 距离 + 260ms、缩放 0.96↔0.92↔0.90、淡化各 90ms（退出延后 120 / 返回延后 210）。参数在 `NavMotion.kt`。

**这一轮做完的**

- `src/SevenStation.Android/`：Gradle 工程（wrapper 入库）、`MainActivity`（两屏状态机 + AnimatedContent 转场）、
  `PairScreen`（手输地址+令牌，Material 3、edge-to-edge、imePadding）、`WebScreen`（WebView + 只放行私网地址 +
  返回键先退网页历史）、`WebTarget`（解析/校验，只认 127/10/172.16-31/192.168/localhost）、`PairStore`（SharedPreferences）。
- 真机验收（Pixel 10 Pro / Android 17）：装机启动、配对页渲染、WebView 加载 Core 页面并显示「已连接」。

**验证手法（不碰生产）**：临时 home 起 Core 监听 `127.0.0.1:8899`，`adb reverse tcp:8899 tcp:8899`
让手机 loopback 接到它——既不占 8787，也不用把 Core 绑到 0.0.0.0 暴露给局域网。

**已知待办**

1. 网页在手机上还是桌面布局（侧栏占满宽度），需要给 `wwwroot` 加窄屏适配——这是阶段 0 之后最卡体验的一项。
2. 扫码没接（按钮先禁用），规划里 ML Kit / zxing 二选一还没定。
3. 预测性返回目前只用了 `BackHandler`（保证 36+ 还能返回），手势进度驱动的转场没做。
4. `versionName` 现在是 0.1.0，规划要求跟 Core 对齐（0.5.23）；等要发版时统一。

**踩到的坑**

- `adb push /data/local/tmp/...` 在 git-bash 里被 MSYS 转成 Windows 路径，必须 `MSYS_NO_PATHCONV=1`。
- `adb shell input text` 走输入法，中文输入法会把 `127.0.0.1:8899` 变成一句拼音短语。验证 WebView 时
  改成直接写 SharedPreferences（`run-as` + `shared_prefs/sevenstation.xml`），别跟输入法较劲。
- 判断「这个 Core 是不是我起的临时实例」**不能看命令行**：`SEVENSTATION_CORE_HOME` 是环境变量，
  不出现在 CommandLine 里。可靠的是起它时拿到的 PID，或按监听端口反查 PID。


## STATUS-112：压缩卡片切到别的对话还挂着（2026-12-01）

用户报：这个对话压缩时切到谷歌拼音那个对话，压缩提示还在——看起来像那边也在压缩。

STATUS-111 只修了一半：后台对话不再**新弹**提示，但已经弹出的卡片是全局 DOM，切走还挂在屏幕上。
同一个人两天内报的其实是同一个缺陷的两面。

补的：

- `syncCompactionToasts()`：压缩卡片按 key 藏显。切换对话的两条路（缓存命中、`session_state` 落地）都调用——
  切走就藏，切回来（压缩还没结束）再显。
- 后台压缩结束时：藏着的那张直接 `remove()`（dismissToast），结果只在当前对话弹。

测试补 5 条：切走藏、切回显、后台结束收走、切回无残留。注意两个测试坑：
`openSession` 要传带 `.id` 的对话对象（`byKey` 里的会话没有 `.id`，传了会被开头守卫挡掉，现象是
currentKey 纹丝不动）；jsdom 里 `dismissToast` 依赖动画 `onfinish`，永不触发，断言前要用
`dataset.leaving` 过滤已消失的卡片。

版本 0.5.23。


## STATUS-111：扩展页从来没显示过升级提示（2026-11-30）

用户连问两次：扩展升级提醒是不是摆设、为什么扩展页从没见过提示。

查证分两层：

- **检查与判定是好的**：按 Pi 的规则（STATUS-074 抄的）本机重跑一遍——4 个 npm 全最新、
  pi-v2ex-quota 一致、pi-smart-compact 钉住跳过，**TokenEconomizer 有新版**（4a04fe4 → 747b801）。
  后端 `PiUpdates` 的判定正确，快照也确实广播到前端（`app.updates`）。
- **扩展页压根没接**：`renderExtensionsPage` 只渲染 kind / version / 「没装上」，没有「有新版」徽标、
  没有钉住说明、页头没有检查入口；侧栏橙点的 DOM 和 `renderNavUpdate()` 一直在，但从未验证过它工作。
  STATUS-076 定的「侧栏橙点 + 行内有新版」只落了主界面提示条，扩展页那半一直没做。

补的：

- `updateBySource()`：`app.updates.packages` 按 source 建索引，扩展页渲染用（两边共用同一份快照，
  不各自查）。`case 'updates'` 到达时扩展页也重画。
- 扩展页行内：「有新版 <远端提交>」徽标（`badge-update`，用 `--upd` 紫，只用于更新语义）；
  钉住的行写「钉住，不检查更新」；没有快照时页头一行说明去哪查。
- **`PiUpdates.CheckAsync` 成功路径加日志**：查完落一行「Pi 已是最新，扩展 N 个待更新（…），
  M 个查询失败（…）」。之前成功静默失败也静默，无法区分「没更新」和「没查到」——这次排查的摩擦就是它。

测试 `scripts/ui-tests/extensions-update.test.js`（无快照的说明、有新版徽标、钉住、橙点开关）。
版本 0.5.22。

**待用户定**：TokenEconomizer 要不要更（`pi update git:github.com/microsoft/TokenEconomizer`）。


## STATUS-110：别的对话压缩上下文，这边也弹「正在压缩」（2026-11-30）

用户报：一个对话压缩上下文的时候，所有的对话都能看得到。

原因：前端把压缩提示存成了**全局单例**（`app.compactionToast`），而 `compaction_start` / `compaction_end`
事件本身是带 key 的（Core 广播的 `event` 信封里有）。`onEvent` 收到 B 的压缩事件也弹同一张卡，看起来就像
「所有的对话都在压缩」。

修法：按 key 记（`app.compactionToasts[key]`）。`compaction_start` 只在 `key === app.currentKey` 时弹——
后台对话压缩不打扰；`compaction_end` 只翻当前对话的卡片、只在当前对话弹结果；点按钮那路同样按 key 记。
B 的结束事件照常 `refresh_stats`（用量确实变了），只是不弹提示。

测试 `scripts/ui-tests/compaction-toast.test.js`（5 组：后台压缩无提示、当前压缩有提示、B 的结束不动 A 的卡片、
A 结束翻卡、Pi 自动压缩也有提示）。注意 onSessionState 会把 currentKey 指到最后到的会话——测试里想让 A 是
当前对话就最后 seed A；`window.app.currentKey = …` 在测试作用域里赋的不是 app.js 内部那个绑定，别用。

版本 0.5.21。


## STATUS-109：右键对话可以「刷新」（让这个对话重读 agents / skills / prompts / 扩展）（2026-11-30）

用户问：中途改了 AGENTS.md 或某个 skill，怎么只让某个对话重新加载？——之前做不到：Pi 的 RPC 没有 reload 命令，
这些只在子进程启动时读一次，只能重启 Core。

Pi 留的口子是扩展上下文的 `ctx.reload()`（`types.d.ts:347`，「Reload extensions, skills, prompts, themes, and context files」）。
所以：

- `sevenstation-guard.js`（Core 用 `-e` 注进每个 Pi 的）注册一条 `/reload` 命令，handler 里 `await ctx.reload()`。
  只走公开钩子，不碰 Pi 的内部对象。
- Core 新命令 `reload_session`：空闲时用 RPC 的 `prompt` 发 `/reload`，等这条 prompt 的 response（30 秒）。
  走 prompt 的好处：不会来 `agent_start` / `message_end`，所以不会把 `/reload` 当用户消息存进库、也不会触发「开始工作」。
  正在跑的对话拒绝，回一条 notice。
  成功后顺手清掉这个 cwd 的 `commands:<cwd>` 缓存——命令清单（斜杠命令 + skill:xxx）是按 cwd 缓存的，
  不清的话斜杠菜单还是老清单。
- 界面：**侧栏对话项右键菜单**，两项：「刷新」「重命名对话」。改名从右上角按钮挪进来（按钮删了，标题双击改名还留着）；
  右键的不是当前对话也能改，只发 `rename_conversation`，不动界面上的标题。
  菜单复用 `.ctx-menu` 样式，Esc / 滚动 / 失焦收起。

验证：`work/check/reload-probe.ps1` + `reload-probe.mjs`（隔离 Core，`PI_CODING_AGENT_DIR` 指临时目录），
往临时 skills 目录加一个 skill，右键刷新后 `list_commands` 从 43 变 44、含 `skill:probe-skill`。PASS。
前端 `scripts/ui-tests/session-menu.test.js`（6 组）。

**范围**：`ctx.reload()` 连 prompts、themes、扩展一起重读，不只 agents/skills——用户确认过这样就行。

版本 0.5.20。


## STATUS-108：刷新模型清单只重起了当前对话，别的对话还是旧清单；主动关进程被当成崩溃（2026-11-30）

用户装 0.5.18 后：点刷新弹「Pi 运行时退出了（退出码 0）」，而且切到别的对话还是看不到新模型。

两件事都是 STATUS-107 那处改动留下的：

- **只重起了当前对话的子进程**。Pi 没有 reload 命令，每个对话各一份内存里的旧清单，别的对话切过去自然还是旧的。
  改成 `RestartIdleSessionsAsync`：把所有**空闲**会话的子进程都关掉（不重起，下次 `EnsureLive` 起读到新清单的），
  正在工作的跳过（半路掐断丢上下文，它下次发消息走 `RollForwardPiVersionAsync`）。
- **主动关的也广播 `process_exit`**。`session.Exited` 不分「Pi 自己崩的」和「我们关的」，前端就弹退出提示。
  `PiSession` 加 `ClosedByUs`，`DisposeAsync` 一开始置上，`Exited` 看到就只记日志不广播。

探针 `models-probe.mjs` 扩成两个对话：A 刷新后 B 也看到新模型，且全程没有 `process_exit`。PASS。
注意 Pi 冷启动在这台机器上要 70~80 秒，探针等待放到 3 分钟才稳。

**顺带确认**：STATUS-107 里说「子进程起了 3 秒自己退」只在探针的隔离目录里出现（临时 settings.json 没有对应的 provider），
生产日志里起子进程正常，不是问题。

版本 0.5.19。


## STATUS-107：在 magpie 里加了模型，Seven Station 刷新没反应（2026-11-30）

用户在 magpie 里配了新模型，按刷新没看到，于是去重启核心——接着就撞上 STATUS-106 那个「起不来」。

查证（证据都在 Pi 1.7.0 的源码里）：

- Pi 的 RPC 模式**没有 `reload` / `refresh` 命令**，`get_available_models` 只回 `getAvailableSnapshot()`——
  子进程启动时读进内存的那份 `models.json`（`createAgentSessionServices` 里唯一一次 `refresh`），之后**不重读、不监听文件**。
- `~/.pi/agent/models.json` 的修改时间是 **13:31:56**，用户刷新在那之前：magpie 还没把新模型写进去。
  magpie 的 `/v1/models` 现在回的 9 个与文件里一致，所以文件本身是对的，只是时间差。

两层叠加：magpie 没写 → 写了旧子进程也不知道。第二层是 Seven Station 该管的。

修法（`SendModelsAsync`）：

- `force: true` 时把**这个对话**的 Pi 子进程重起一次再问（`DisposeAsync` → `EnsureLive` → `ApplyStoredSettingsAsync`），
  别的对话不受影响；正在跑的对话上面「忙时回缓存」那一段已经拦住了，到不了这里。
- 刷完清单与刷新前一字不差时回一条 notice：「清单和上次一样。模型是在 magpie 里配的话，要等它写进 Pi 的 models.json 才会出现在这里。」
  别让人反复点。

探针 `work/check/models-refresh-probe.ps1` + `models-probe.mjs`：临时 home + 非 8787 端口 + **`PI_CODING_AGENT_DIR`
指到临时目录**（Pi 只认这个变量；`PI_AGENT_DIR` 是我们自己找安装目录用的），往临时 `models.json` 里加一个 provider
再强制刷新。结果：不强制 19 个旧的，强制后 20 个含新模型，PASS。

**顺带看到的**：探针里 Pi 子进程起了 3 秒自己退（code=0）、会话文件没生成，Core 又起了一次。生产日志里没出现过，
先记着不追——`EnsureLive` 里「起了就当成功」是个脆弱点。

版本 0.5.18（与 STATUS-106 同包）。


## STATUS-106：重启后服务起不来（2026-11-30）

用户点「重启」后服务停了起不来，手动起也不行。

证据（`.NET Runtime` 事件 1026 + `center.log`）：

- 13:33:06 收到停止，Pi 子进程 0.5 秒一个陆续退出，13:33:09 写下「Seven Station Core 停止」——
  `ShutdownAsync` 其实 3 秒就收完了。
- 13:33:36 进程才因未处理异常退出：`OperationCanceledException` 在
  `WindowsServiceLifetime.StopAsync` 里抛出。中间卡了 27 秒，正好是服务宿主默认的 30 秒停止超时。

也就是：我们自己的收尾早结束了，但宿主还在等某样东西，等到超时把整个进程当崩溃退掉。
SCM 记一次失败后不会自动拉起，用户看到的就是「起不来」。

修法（两处，都是给「等」加上限）：

- `Program.cs`：`HostOptions.ShutdownTimeout` 放宽到 2 分钟，宁可多等也别被宿主取消掉。
- `CenterHub.ShutdownAsync`：每个 Pi 会话最多等 3 秒，超时就记一行日志继续——单个 Pi 不理人时
  服务照样能退出。以前 `DisposeAsync` 里是串行等 8 秒，几个会话叠加就撞上宿主超时。

**没验证的**：真机上重启一次看 SCM 是否正常拉起。那是用户的生产环境，等他自己装 0.5.18 后点一次重启。

版本 0.5.18。


## STATUS-105：安装包改成 setup.exe，图标终于能分开（2026-11-28）

用户反馈（转发自反馈者）：Core 和客户端的安装包图标一样，装的时候分不清「刚才装的是哪个」。

查证结论：**MSI 的文件图标不受我们控制**。两个 MSI 的 `Property` 表里都有 `ARPPRODUCTICON=AppIcon`、
`Icon` 表里的 ico 也确实不同（Core 用 Control 那枚浅底、客户端用深底），但用 shell 提取两个文件的图标
逐像素比对——完全相同，都是系统那枚带光盘的默认图标。`ARPPRODUCTICON` 只影响「应用和功能」列表与安装向导。

改法：外层加一层 WiX Burn 的 `setup.exe`（`installer/center/Bundle.wxs`、`installer/client/Bundle.wxs`），
图标由 bundle 的 `IconSourceFile` 决定——Core 用浅底那枚、客户端用深底那枚，提取出来已经不同（逐像素验证过）。

- 里面的 MSI 一字未改：`UpgradeCode` 固定、`AllowSameVersionUpgrades="yes"`，所以以前用 MSI 装过的
  会被原地升级，不会并存第二份。
- `dist/` 只放 `SevenStationCore-Setup-<版本>.exe` 与 `SevenStation-Setup-<版本>.exe` 加 `.sha256`；
  MSI 退成中间产物（`work/msi/`），发布面不再有 `.msi` 和 `.wixpdb`。
- 构建脚本各加一段 Burn 输出；需要 `WixToolset.BootstrapperApplications.wixext`（已 `extension add -g`）。

**没验证的**：在本机现有 0.5.16 安装上升级的实际表现（那是用户的生产环境，按约定不动）。
配置层面兼容性成立，真机升级要用户自己装一次才能确认。

版本 0.5.17。


## STATUS-104：发完消息侧栏不回顶（2026-11-28）

用户报：侧栏往下翻着找老对话，点进去发了内容，侧栏还停在下面，得自己滚回顶部才看得见刚发的对话。

原因是 `renderSessionList()` 整段重建，但重建不会把 `scrollTop` 归零——元素还是那个元素，
浏览器留着原来的滚动位置。列表顺序已经按 `updatedAt` 把刚发的对话顶到最前，只是视线没跟着过去。

修法：`submitPrompt()` 发出去就把 `el.sessionList.scrollTop` 设为 0，并记下 `app.pendingListTop`；
`conversation_list` 重建后再按这个标记补一次（重建可能改变位置），用完就清掉。
别人触发的列表刷新不动用户的滚动位置。

测试 `scripts/ui-tests/session-list-top.test.js`（发送回顶、重建后仍在顶部、没发消息时不打扰）。版本 0.5.16。


## STATUS-103：通知可以在设置里关掉（2026-11-28）

用户要求给系统通知加个开关，不用的人可以关。

- 设置页新增「通知」卡，一行开关「完成时弹系统通知」，说明「窗口不在最前时才提醒」。
  样式复用运行时卡那套 `kv-row-toggle` + `.switch`。
- **只有桌面客户端显示这张卡**：浏览器里没有壳，压根不会弹，摆个开关是误导。
- 开关按设备存在页面 localStorage（`sevenstation.notifyDone`，默认开，只有明确存过 `0` 才算关）。
  通知本来就是这台机器的事，不跟 Core 同步到别的设备；手机打开设置页看不到它。
- `notifyWorkDone` 里先看这个偏好，关掉就不调壳。

测试 `scripts/ui-tests/notify-setting.test.js`（5 组：有壳时出现且默认开、点一下关并落盘、
关掉后不调壳、再打开恢复、没有壳时不显示）。版本 0.5.15。

**注意**：偏好存在页面 localStorage，跟着 origin 走。以后若改了 `SEVENSTATION_LISTEN` 的端口，
开关会回到默认开。


## STATUS-102：通知文案改回「说清楚哪件事」（2026-11-28）

用户看过三套文案（`work/proto-notify/notify.png`）后定：标题通用、正文只说哪个对话，不再把回答片段塞进通知。

- 标题：`工作完成`
- 正文：`「对话名」的任务已完成。`
- 对话名超 24 字截断加省略号（先保住名字）；还没起名时用「新对话」。
- 取回答正文那段代码删掉了，`notifyWorkDone` 只剩拼两行字。

测试 `scripts/ui-tests/notify-done.test.js` 扩到 6 组（含「通知里不再有回答正文」与截断）。版本 0.5.14。


## STATUS-101：点「刷新」取模型清单一直卡着（2026-11-28）

现象：模型面板点了刷新就一直停在「正在刷新…」。

原因两层：

- 点刷新时这个对话里 Pi 正在跑一轮，`get_available_models` 会排到这一轮结束才被处理，
  而 `SendAsync` 的默认超时是 120 秒。
- 超时抛的异常没人接（`_ = SendModelsAsync(...)`），前端收不到任何回应，按钮就永远不回位。

修法：

- `SendModelsAsync`：Pi 正在跑且手里有缓存时不问它，直接用缓存回，并回一条 `notice`
  说明「这一轮还在跑，清单先用上次的」；真要问时把超时收到 20 秒，失败回 `notice` + 用缓存兜底。
- 前端：点刷新起 25 秒兜底定时器，到点把按钮放回来并提示；收到 `models` 就清掉定时器。
  `onModels` 里面板开着要重画一次，按钮的忙态靠这次重画复位（`renderModelPill` 在模型少于两个时
  会主动关面板，这是原有行为，别当成 bug）。

测试 `scripts/ui-tests/model-refresh.test.js`（点刷新进忙态并带 `force: true`、回来按钮复位、重开面板正常）。
版本 0.5.13。


## STATUS-100：通知只有横幅、没有声音（2026-11-28）

用户报：通知弹出来了，但一点动静都没有。

先用同一个 AUMID 手工发一条带 `<audio src="ms-winsoundevent:Notification.Default"/>` 的 toast，
有声音——说明系统与音量都正常，是我们那条通知没点名音效。

`tauri-plugin-notification` 只在显式给了 `sound` 时才写 `<audio>`（`desktop.rs:503`），
其余情况生成的 XML 没有 audio 元素；这台机器上这种 toast 是静音弹出的。
修法：`notify_done` 里 `.sound("Default")`。`notify-rust` 会把这个名字交给
`winrt-notification` 的 `Sound::from_str`，`"Default"` 映射到 `Sound::Default`，
也就是系统通知音。

版本 0.5.12。


## STATUS-099：通知弹不出来，以及那个不属于本项目的 identifier（2026-11-28）

用户装了 0.5.10 试通知，系统里一点动静都没有。

查证：先用同一个 AUMID 手工发一条 toast，被系统丢掉——注册表
`HKCU\...\Notifications\Settings` 下根本没生成这个应用的通知项，说明 Windows 不认这个身份。
根因是 **AUMID 必须写在开始菜单快捷方式上**（`System.AppUserModel.ID`），只在
`HKCU\Software\Classes\AppUserModelId` 注册是不够的；而我们的快捷方式是一个 1031 字节的空壳 lnk。

顺带发现 `tauri.conf.json` 里的 `identifier` 是 `moe.aruru.sevenstation`——2026-11-18 搭 Tauri 壳时的占位值，
跟本项目没有关系。通知上线把它暴露到了系统设置里，用户要求改成 `com.neko7ina.sevenstation.windows`
（Control 跟着改成 `com.neko7ina.sevenstation.control.windows`）。

- 安装器 `installer/client/SevenStation.wxs`：两个快捷方式加
  `<ShortcutProperty Key="System.AppUserModel.ID" Value="com.neko7ina.sevenstation.windows" />`，
  构建后 `MsiShortcutProperty` 表里能读到这两行。
- 壳的 `notify_done` 加日志：`通知：已弹出` / `通知：窗口有焦点，不打扰` / `通知：弹出失败 …`，
  下次不弹时直接看 `%LOCALAPPDATA%\SevenStation\logs\client.log` 就能判断卡在哪一环。
- 删掉手动注册的 `moe.aruru.sevenstation` 身份。

版本 0.5.11。**注意**：identifier 变了等于换了应用身份，必须重装一次才生效。


## STATUS-098：跑完一轮弹系统通知（2026-11-28）

用户要求：客户端不在最前面、或者窗口没有焦点时，一轮工作完成要弹 Windows 通知。

- **判定放在壳里**：新命令 `notify_done` 先看 `window.is_focused()`，正看着就不打扰。页面不用猜窗口状态，
  浏览器里打开时没有壳，这条路径根本不会被调到。
- **触发点**：前端 `agent_settled` 且不是 `aborted`——自己按的停止没必要再提醒。标题是「「对话名」这一轮完成了」，
  正文取最后一条回答的前 90 字，没有正文就写「发一句话接着聊。」。
- 壳用 `tauri-plugin-notification`（v2 官方插件），命令按规矩登记了 `build.rs` 的 `AppManifest`
  与 `capabilities/center.json` 的 `allow-notify-done`。

测试 `scripts/ui-tests/notify-done.test.js`（4 组：有壳时调用、停止不提醒、没有壳时静默、无正文兜底）。版本 0.5.10。

**没做的**：点通知把窗口提到前面（插件在 Windows 上的点击回调没接，先只做提醒）；通知开关（用户没要求）。


## STATUS-097：常用名单在别的对话里选过，这边不更新（2026-11-28）

现象（用户报的）：在 Google 拼音那条对话里选了 3 个模型，那边常用是 3 个，切回 SevenStation 只看得到 2 个。

查库确认 Core 是对的：`settings.recentModels` 里就是 3 条。问题在前端各存了一份：
`session.recentModels` 挂在会话对象上，只在收到那条会话的 `models` 消息时更新，
在别的对话选模型时这边什么都收不到——同一份全局数据被缓存成了 N 份快照。

修法：

- 前端改成全局 `app.recentModels`，`onModels` 只做初次填充，`pickModel` 直接改全局。
- Core 在 `RememberRecentModel` 之后 `Broadcast` 一条 `recent_models`（不带 key，就是全局数据），
  别的对话、别的设备的面板立刻跟着换。

测试补在 `scripts/ui-tests/model-recent.test.js`（第 9 组：收到广播后名单与面板一起更新）。版本 0.5.9。


## STATUS-096：模型面板的「全部」换成「常用」（2026-11-28）

用户要求：常在三四个模型之间来回切，每次都要在一长串里找，把左栏第一项「全部」换成「常用」。
规则（用户口述）：选过的进这个名单，最新的在最上面，再选已经在名单里的就把它挪回最上面，
超过 7 个从末尾挤掉；「肯定是 Core 记」，所以桌面和手机看到的是同一份。

- **Core**：settings 里存 `recentModels`（`{"models":[{provider,id},…]}`，最多 7 个）。
  `SetModelAsync` 成功后 `RememberRecentModel`：等值的先摘掉、插到最前、截断 7。
  两处 `models` 消息都带 `recent`，前端不必多问一轮。
- **前端**：`modelState.provider` 默认 `常用`；`recentModels(entries)` 按名单取模型对象，
  当前模型不在名单里就顶上（新建对话沿用默认模型时会出现这种情况），Pi 那边删掉的模型跳过。
  常用视图平铺、不套 route 分组（顺序就是最近使用顺序），每行带 provider 前缀。
  还没有记录时回落到全部并加一行说明，不给空列表。`pickModel` 先在本地挪到最前，不等 Core 往返。
- 「全部」这个聚合项去掉了：要找别的模型就点对应 provider，或者用搜索框（搜索仍是全量）。

测试 `scripts/ui-tests/model-recent.test.js`（8 组：默认停在常用、顺序、置顶、7 个上限、
重选提权、新选插入挤掉末尾、空名单回落、名单指向已删除模型）。版本 0.5.8。


## STATUS-095：升级完 Pi，老对话也能用上新版本（2026-11-28）

现象（用户问的）：Pi 升到 1.7.0，界面提示「新开的对话就用这个版本」，那当前的对话是不是白等了。

查证：`install\current-version` 已经写成 1.7.0，但三个 Pi 子进程的命令行都还写着
`releases\1.6.1\...`——进程里加载的代码不跟着指针变。顺带确认了 Pi 的升级**不需要**退出进程：
`dist/package-manager-cli.js` 的 `pruneManagedReleases` 刻意保留「当前版本 + 正在跑升级的那个版本」，
注释写明是给还开着的会话用的，删不掉的还 `catch` 掉。

两件事：

- **懒切换**：`Live.PiVersion` 记下这个子进程起的时候 Pi 是哪个版本（`PiLocator.CurrentVersion()`
  读 `install\current-version`，npm 那种装法读不到就返回空串）。`PromptAsync` 在空闲时对一眼，
  不一致就 `RollForwardPiVersionAsync`：移出 `_live`、dispose、重新 `EnsureLive`——resume 同一个
  Pi 会话文件，历史不丢。只在空闲时做，不会把一轮半路掐断。
- **升级前先问**：原来一检测到有对话在跑就直接拒绝。现在前端看 `app.sessions` 里的 `working`，
  有在跑的就弹确认（「停下并升级」/「等它跑完」），确认后发 `{type:'upgrade_pi', stopRunning:true}`；
  Core 里 `StopAllForUpgradeAsync` 先给每个在跑的 live 发 abort（一等一收尾就会 `PersistTurnAsync`
  落库），15 秒不理人才收子进程。升级完的版本切换交给上面的懒切换。

测试 `scripts/ui-tests/upgrade-guard.test.js`（5 组）。版本 0.5.7。

**没做**：升级成功后立刻把空闲进程全掐掉（第 ② 层）。懒切换已经覆盖「不会一直用旧版」，
而立即掐进程要多一条「因升级退出」的专用文案，收益不大。


## STATUS-094：文件面板头部改版（2026-11-27）

用户报：面板头上「上一层」在左、「关闭」在最右，手滑把上一层当成关闭，结果退了一级才发现关不掉。

改成：左边一组 `[× 关闭] [↑ 上一级]`，路径在它右边；箭头从 `←` 换成 `↑`（跟资源管理器一致，
`←` 读起来像「返回」）。顺带把路径做成面包屑：按 `/` 分段，点哪段就跳到哪一级，末段加粗；
已经在工作区根时向上那颗灰掉（`.icon-btn[disabled]`）。

收缩规则：长路径时前面的段会被压到 `calc(30px * var(--fs-ui))` 下限（留着 `ma…` 这种还能认），
末段（当前目录）`flex: 0 0 auto` 不参与压缩，超长自己省略。`filesViewPath` 记面板当前显示的那条路径
（可能是文件），向上退一级从它算，不再依赖 `session.filesPath`（那只记目录）。

测试 `scripts/ui-tests/files-panel.test.js`（14 条：按钮顺序、面包屑分段、点段跳级、根目录禁用、向上发请求）。
版本 0.5.6。


## STATUS-093：还在跑的一轮，侧栏中途不转了（2026-11-27）

现象（用户先报的）：另一个对话里任务还在进行，左侧那条已经不转。之后那个会话**确实把任务跑完并给了回答**，
所以不是假状态——是「工作中」被提前放掉了。STATUS-092 修的是相反方向（已结束却还挂着）。

根因在 `CenterHub` 的 `agent_end` 分支：那里直接 `SetStreaming(live, false)`。而 Pi 的 rpc 文档写得很明确
（`docs/rpc.md`）：「`agent_end` marks the end of one low-level agent run, but retries, overflow recovery,
compaction, steering, or follow-up work can still follow. Wait for `agent_settled`」——
`agent_end` 之后重试、上下文溢出恢复、压缩、追加输入、后续工作都可能接着跑，这一段侧栏就误报「没在跑」。

修法：`agent_end` 不再放掉「忙」，一律等 `agent_settled`（Pi 不会自己继续了）。另外 `SetStreaming` 每次变化
写一行日志（`对话 xxx 开始工作` / `对话 xxx 这次工作结束`），以后再遇到「两处对不上」能直接对时间线，
不用猜。STATUS-092 加的两件（重连接上时放掉本地旧状态、列表按 `working` 校正）保留。

版本 0.5.5。

## STATUS-092：侧栏说没在跑、对话里还在转（2026-11-27）

> 这一版只治了「已结束却还挂着」（Core 重启后残留）。真正的「还在跑却不转」是 STATUS-093，那个更常见。

现象：装完 0.5.3（Core 重启过）之后，某条会话在界面上还显示「进行中」，侧栏那条却不转。

取证：旁听 WebSocket 广播，`conversation_list` 里那条 `working=false`、`status=ready`；
而它最后一条落库消息停在 Core 重启前那一刻（19:19:23），之后一个小时没有任何新消息。
`CenterHub` 的 `working` 是 `_live[id].Streaming`——那一轮确实不在了（重启杀掉了子进程）。

根因在前端：`session.streaming` 只在 `agent_start` / `message_start` 时置 true，`agent_settled` 置 false。
Core 重启时前端收不到 `agent_settled`，这个 true 就一直挂着；而 `openSession` 命中缓存时**不发**
`open_conversation`（3300 行附近），重连时也只重取 `currentKey` 这一条——切到别的会话看到的就是缓存里的假状态。
侧栏走 Core 的 `working`，对话走本地的 `streaming`，两处各说各的。

修法：

- `dropStaleStreaming()`：连接刚接上时把本地所有「正在跑」放掉（断开期间 Core 可能重启过，本地不可信）；
- `syncStreamingFromList()`：收到列表时按 Core 的 `working` 校正，Core 说在跑就认，说没跑时才降级，
  并且刚发出 8 秒内、或还有没被确认的气泡、或正在流式接收时不打回空闲。

测试 `scripts/ui-tests/streaming-sync.test.js`（7 条）。版本 0.5.4。

## STATUS-091：会话列表的时间与用量跟着动（2026-11-27）

两处「只有一轮结束才更新」的显示：

- **会话列表那一格**：原来固定写 `relativeTime(updatedAt)`，只在收到 `conversations` 时重算，
  所以工作中一直是开始前的旧时间。现在在跑的那条写「工作中」（左边本来就有转圈），
  其余每 30 秒只改文本节点（不重建列表，避免打断悬停、把滚动条弹回去）。
  测试 `scripts/ui-tests/session-time.test.js`（6 条）。
- **tokens / 上下文占比**：原来只有 `PersistTurnAsync`（一轮结束）时问 Pi `get_session_stats`。
  现在 `message_end` 与 `tool_execution_end` 之后 `AskLiveStats` 顺手要一次（3 秒节流、5 秒超时），
  失败退避 30 秒并记日志——长命令期间 Pi 没空回话是常事，不能每条消息都重试刷屏。
  落库时机不变，仍在一轮结束。
## STATUS-090：第一次点开的对话不出分支胶囊（2026-11-27）

`git_status` 只在「这条会话已在 `app.byKey` 里」那条路径问（`openSession` 的缓存分支）。
第一次点一条不在缓存里的对话走的是 `open_conversation` → `onSessionState`，那条路径没问，
所以要点开、切走、再切回来（这次命中缓存）才出现。修法：`onSessionState` 里也 `requestGitStatus()`，
20 秒节流已经挡住重复请求。测试 `scripts/ui-tests/git-first-open.test.js`（4 条）。版本 0.5.2。
## STATUS-089：git 探测在服务账户下失效（2026-11-27，装 0.5.0 后复现）

现象：装上 0.5.0 之后，界面上看不到分支胶囊。

- 装的这一版功能都在：`SevenStation.Core.exe --git-status E:/Dev/SevenStation` 在用户会话里跑能出 repo:true，
  前端也有 `branchPill`；但通过页面的 `git_status` 请求回来是 `{repo:false}`。
- 根因：Core 服务跑在 **LocalSystem**，工作区 owner 是 `BAHAMUTinaBranford`，git 2.35.2 起对
  「仓库 owner 不是自己」直接拒绝（`detected dubious ownership`），**stdout 空、原因只在 stderr**。
  旧代码只读 stdout、丢掉 stderr，于是判定「不是仓库」，日志里一条都没有（这就是为什么查不到）。
- 修：`GitProbe.RunAsync` 给 git 传 `GIT_CONFIG_*` 组的 `safe.directory=*`（只跑 rev-parse / status /
  for-each-ref，不执行仓库内容）；并且「stdout 空但 stderr 有话」时记一行日志（`not a git repository` 除外，
  那是正常情况）。
- 版本升 0.5.1 并重打两个 MSI：**同版本号重装 MSI 不会替换文件**，0.5.0 已经装过就必须换号。
## STATUS-088：Pi 一声不吭的时候，界面别假装在干活（2026-11-27）

现象：界面「工作 30620 秒」挂了 8 小时半。查库发现**那一轮实际只干了 4 分钟**：
`messages` 里 02:07 到 02:11 有正常的一轮（assistant 与 toolResult 交替），**02:11 之后到 10:37 一条消息都没有**，
而 `streaming` 一直是 true，10:37 点停止时 Core 还会「Pi 已接受，等它收尾」——等的是个不会来的收尾。

结论：不是「这一轮真跑了 8 小时」，是 **Pi 卡在某一处（多半是一个不返回的工具调用）既不结束也不退出**，
Core 没有超时兜底，界面就只剩秒数在涨。

- 前端：`dispatch` 里每个带 `key` 的消息都更新 `app.lastEventAt`。`paintWorkHint` 在 3 分钟没动静时
  改成「工作 8 小时 30 分 · 3 分没动静」，10 分钟以上再补「，可能卡住了」。
- Core：`Live.LastEventAt` 在 `RecordReceived` 里刷新；每 60 秒的 `WatchQuietSessions` 对
  「还在跑且 5 分钟没事件」的会话每 10 分钟记一条日志，便于下次拿到现场。**只记不改状态**：
  Pi 可能真的在跑长命令，替它判死会把消息丢在半路。
- 测试：`scripts/ui-tests/work-hint-quiet.test.js`（6 条）、`work-hint-stop.test.js`（5 条）。
- 顺带：按了停止之后不再往上报时长（Pi 收尾要等当前那步），改显示「正在停止 · 等 Pi 收尾」。
## STATUS-086：输入区那一行只留「模型 → 等级 → 分支」，新建对话记住上次设置（2026-11-27）

两件事：把输入卡片下面那颗工作区胶囊去掉（目录在左侧列表和上方面包屑里都看得到，重复一份没必要），
以及修掉「新建对话思考等级总是回到 low」。

- 顺序改成**模型 → 思考等级 → git 分支**（有仓库才有第三颗）。收缩只作用于分支名：
  模型 `flex: 0 0 auto`（决定这一轮花谁的钱）、等级也按内容走；分支名被压出省略号时加 120px 下限，再窄就剩图标 + 改动数。
  `pill-workspace` 的样式与监听一并删掉；选目录仍有空态按钮与新建对话两处入口。
- **思考等级回到 low 的根因**：新建对话库里 `thinking_level` 是 NULL，界面回落到等级列表第一条，
  而 Pi 对这个模型报的列表是 `["low","high","max"]`——第一条就是 low；Pi 实际跑的是它自己的默认 `high`。
  也就是说界面显示 low、实际跑 high，两边都不对。
- 修法两条：① `CaptureSettingsAsync` 顺手把模型与等级记进 `settings`（`lastModel` / `lastThinkingLevel`），
  新建对话时 `InheritLastSettings` 把它们写进新对话；② 新起的 Pi 子进程在第一次 prompt 前
  `ApplyStoredSettingsAsync` 把对话里记的模型与等级推过去（`SettingsApplied` 保证每个子进程一次）。
  第二条同时修掉「界面显示 A、Pi 实际跑 B」这个更隐蔽的问题。

## STATUS-087：长跑时间换成「小时 / 天」（2026-11-27）

「工作 30620 秒」读不出来。输入卡片下面那行改走 `formatSpent`：一分钟内写秒，再久「M 分 S 秒」，
一小时以上「H 小时 M 分」，一天以上「D 天 H 小时」（只留两级）。单步「用时」超过一分钟也走同一套，
长命令不再显示「612.4 秒」。测试 `scripts/ui-tests/spent-format.test.js`（17 条）。
## STATUS-085：看得见 git 分支（2026-11-27）

在 Pi 里开分支干活时没地方看当前在哪条分支上，所以在输入框那一行加了一颗只读的分支胶囊。

- Core 侧 `src/SevenStation.Core/Sessions/GitProbe.cs`：三条只读命令（`rev-parse --show-toplevel`、
  `status --porcelain=v2 --branch`、`for-each-ref refs/heads`），`GIT_OPTIONAL_LOCKS=0`，6 秒超时，
  同一目录 4 秒内缓存。**不做 checkout / branch / stash**，一个字都不写仓库。
  不是仓库、没装 git、超时一律当「不是仓库」，不往界面上抛错。
- 协议：客户端 `{"type":"git_status","key":...}` → Core 回 `{"type":"git_status","key":...,"data":{...}}`。
  打开会话时问一次（20 秒节流），一轮 `agent_settled` 之后再问一次，点开面板强制刷新。
- 排障开关：`SevenStation.Core.exe --git-status <目录>` 直接把快照打成 JSON，不起服务。
- 前端（`app.js` / `index.html` / `styles.css`）：胶囊显示分支名 + 改动数 + ↑领先↓落后，点开一个浮层：
  当前分支、本地分支（最多 8 条，带「3 天前」）、改动清单（最多 12 条，M/A/D/R/U 上色）、
  「只看不改」一句。面板里不带「最近三条提交」——用户 2026-11-27 定。
- 宽度不够时**先降目录、再降分支**：目录在面包屑与左侧列表里都看得到，分支只在这一处有。
  收缩全交给 flex（目录 `flex-shrink: 6`、分支 `2`、模型与被压时才加下限），挤到模型名头上时目录名直接收成一个图标。
  模型名是最后让位的（`flex: 0 0 auto`）。
- 实测（1536 宽窗口）：输入区列宽上限 760px，胶囊可用宽度只有 426px。branch `main` → 全部完整；
  `feature/pinyin-editor` + 7 处改动 → 全部完整；48 字的长分支名 → 目录变 `SevenSt…`、分支省略、模型完整。
- 测试 `scripts/ui-tests/git-branch.test.js`（24 条：显示/隐藏、改动数与领先落后、分离头指针、
  降级顺序、模型不让位、面板内容、路径中省略、相对时间）。
- 原型与实测在 `design/git-branch-proto.html`（1600 宽三方案）与 `design/git-branch-narrow-proto.html`（窄宽度降级）。

## STATUS-084：上下文圆环、折叠规则交接（2026-11-23）

- 输入框那一行加了上下文比例圆环（18px，已用部分从 12 点顺时针画，≥85% 换警示色，悬停有提示、点击弹数值）。
  数据与顶栏小字同源（`contextUsage`），顶栏保留精确值。测试 `scripts/ui-tests/context-ring.test.js`（13 条）。
  效果图 `design/shots/ctx-ring-light.png`、`ctx-ring-full.png`、`ctx-ring-dark.png`。
- 过程区的自动折叠规则**交给用户自己开发**（2026-11-23 决定），做完提 PR 合并。交接说明在
  `docs/work-panel-collapse.md`：现状与代码位置、三条互斥需求、四个候选方案、七条必须保持的不变量、
  本地验证办法、PR 边界。现在的「跑着展开、跑完收起」是约定，不是缺陷。
- 打包修好之后（MSI 现在真的带 `Agents/`），这台机器装的是 `0.26.1123.1022`，日志里已确认
  `--append-system-prompt 支持，-e/--extension 支持`。

## STATUS-083：界面纪律扩展与路径改写（2026-11-23）

0.5.0 之后连续两轮发现「提示词写了但模型不照做」：调用工具前的说明用英文、正文里的路径写成相对路径（界面上点不了）。
排查下来都是同一类问题——`--append-system-prompt` 一次性注入的长文档，跑到中途注意力就淡了，且无法事后补救。

- 新增 Pi 扩展 `src/SevenStation.Core/Agents/sevenstation-guard.js`，由 `PiHost.Compose` 用 `-e <绝对路径>` 加载：
  - `before_agent_start` 每轮补一小段界面纪律（中文含工具前说明 / 真实位置写绝对路径 / Windows 常见坑），带标记判重；
  - `message_end` 把助手正文里的相对路径按会话 cwd 改写成带盘符的绝对路径，解析后确实存在的才改，代码围栏跳过。
- 单测 `scripts/guard-tests/rewrite-paths.test.mjs`（18 条断言，纯函数，不调模型）。真机沙箱实测：
  让模型「只输出 `docs/STATUS.md`」，出来的正文与入库正文都是 `E:\Dev\SevenStation\docs\STATUS.md`；
  另一次让它复述被注入的纪律，它准确列出三条，说明注入生效。
- `PiLocator` 的 `--help` 探测改成一次读完缓存，同时判断 `--append-system-prompt` 与 `-e/--extension` 并把结论写进日志。
- 顺带修掉 `pi-guidance.md` 里两处早先写入事故：带空格的示例路径里反斜杠丢了、结尾中文段重复两遍。

## 当前主线

- 现在在做什么：0.5.0 出包。相对 0.4.1 的增量是执行代理（Pi 改由登录会话里的代理进程起）、设备配对与令牌、
  更新提示与一键升级、字号设置、路径右键菜单、过程区分段与就地展开。
- 版本号已改成 0.5.0，五处同号：`SevenStation.Core.csproj` 的 `<Version>`、Control 与 Desktop 的
  `Cargo.toml` 与 `tauri.conf.json`。
- 发布说明 `docs/release-notes/v0.5.0.md` 已过门禁（23 行）；出包后按 `build/release/v<版本>.md` 的格式补构建信息表。
- 发版前还要做：`node scripts/ui-check.mjs --cwd <目录>`（真调模型，客户端也要起来）、两个 MSI 出包、
  在干净环境真装真卸。第 4 项这台机器做不了——它是用户的生产环境。
- 发布物仍是**两个 Windows x64 安装程序**：`SevenStationCore-win-x64-0.5.0.msi`（含 Control）与
  `SevenStation-win-x64-0.5.0.msi`。都不做便携版。
- **本机装着的 v0.4.1 是用户的生产环境**（2026-11-19 起他用这两个软件干活）：测试一律用
  `SEVENSTATION_PROFILE=test` + 临时 `SEVENSTATION_CORE_HOME` + 8899 端口，详见 `AGENTS.md` 的「生产与测试隔离」。
- 2026-11-19 起用户把日常开发搬到这里来用（正式版，现在是 `v0.4.1`）。装前备份在
  `%USERPROFILE%\SevenStation-backup-20261119-1458\`；工作区都在 Seven Station Core 那台机器上，
  客户端设备的本地文件不参与。
- 已发布（2026-11-19）：Release `v0.4.0` 一个页面，装 Seven Station Core 与客户端的两个 MSI 加各自 `.sha256`；
  0.3.0 也按同一形态重做成 `v0.3.0`。标签只有版本号，一版一 Release。
- 已知阻塞：无。
- 已知限制（写进发布说明）：Seven Station Core 目前只放 Windows 包，之后会出 Linux 版；局域网限本地子网、没做 TLS；
  手机窄屏未调；数据库没有版本化迁移，只有「查列再补」这一处临时逻辑。

## STATUS-082：升级通道（2026-11-22）

接着 STATUS-081 把「升得动」补上。

- `Agents/PiUpgrader.cs`：经执行代理起 `node pi-launcher.js update --self|--extensions`，PATH 第一段
  是 Pi 自带的 node 目录（系统那个 node 20 会直接死在 `enableCompileCache`），5 分钟超时挡在中间，
  失败原因取输出最后一行。
- 升级顺序：先 Pi 再扩展；有对话正在跑就拒（它会把旧版本目录收拾掉，正在用的进程指着那边）。
  连上时若还没查过，先现查一次再决定「有没有要升级的东西」。
- 结束先说结果再重查：卡片立刻翻面，版本号随后跟上（重新查要打 npm/git，不能让用户干等网络）。
- 界面：提示条与运行时卡片上的「升级」都发 `upgrade_pi`；过程沿用 `statusToast()`——
  同一张卡片从「正在升级…+转圈」翻成「已升级」，不弹第二个。升级期间按钮按住。

验证（沙箱，`work/check` 里已清理）：假 launcher 走完「Core → 管道 → 代理 → 子进程」全程，
确认参数是 `update --extensions`、`PATH` 首段是 pi-node；失败路径回的是 launcher 自己的报错。
`scripts/ui-tests/upgrade-flow.test.js` 锁住「一张卡片翻面 / 重复点不重复发 / 失败说清还在哪个版本」。

**事故记录**：这一轮第一次试跑时，手写的临时 `settings.json` 反斜杠被吃掉了，Core 读不出来就自动探测
到了真安装，点下去等于真的执行了 `pi update --self`——本机 Pi 已从 1.5.2 升到 1.6.0。
升级本身是成功的（1.6.0 仍支持 `--mode rpc` / `--append-system-prompt` / `--session`，
旧版本目录 `1.5.2` 还在，会话没断），但这是不该发生的：验证升级先用日志里的
「找到 Pi：…」确认指向临时目录，再点。

## STATUS-081：只读更新（版本可见 + 每 6 小时查一次，2026-11-22）

只做「看得见」，还没做「升得动」。

- Core 新增 `Agents/PiUpdates.cs`：判定照 Pi 的 `checkForAvailableUpdates()`——钉住的一律跳过、
  npm 比 semver、git 拿上游分支比 `ls-remote`、任何异常都当没有更新。Pi 是哪个 npm 包从
  `install/releases/<版本>/package.json` 的 dependencies 里读，不写死包名。
- 节奏：启动后 20 秒一次，之后每 6 小时；手动「检查更新」有 10 分钟缓存，并发只打一次网络。
  新客户端连上直接拿缓存（`Join` 里补一条 `updates`）。
- 界面三处：输入框上方提示条（有新版才露，`稍后`＝本次不再提醒）、侧栏「扩展」行数字左边的紫色图标
  （只在有扩展可更新时亮）、设置页「运行时」卡片（Pi 与扩展的版本、可更新清单、检查更新）。
  提示条的「查看」先跳到运行时卡片；升级通道做好后换成「升级」。
- 紫色 `--upd`（亮 `#7357e8` / 深 `#a78bfa`）只用在更新这条线上。

验证：临时 home 起 8899（`work/check/upd-home`）跑 `node scripts/check-updates.mjs`，实测
Pi 1.5.2 → 1.6.0、TokenEconomizer 4a04fe4 → 1bfeccd、钉住的 `pi-smart-compact@v2ex-recovery`
只报提交不比远程；界面用 CDP 截图核过亮/深两套。`scripts/ui-tests/updates-strip.test.js` 锁住
「有更新才露 / 稍后只管这一次 / 没有更新不出声 / 文案不出现内部术语」。

## STATUS-080：更新图标尾巴加长（原型 v6，2026-11-22）

用户说「箭头尾巴有点短，第一眼看不出是往上的」。第一版 shaft 只有 6.35–9.65（长 3.3），
16~18px 下头几乎贴着尾根。现在改成 **5.8–10.2（长 4.4）**、头宽 2.8，墨迹中心仍精确落在圆心（0.00px）。

原型里留了三档对比（3.3 / 4.0 / **4.4** / 4.8）：4.8 顶到圆边显挤，4.0 略保守。
截图 `design/shots/updates-proto-v2-icons.png`，说明在 `docs/research/updates-2026-11.md` 6.6。

## STATUS-079：更新图标加大 + 换升级专用紫 + 侧栏图标挪到数字左边（原型 v5，2026-11-22）

三条改动：

1. **颜色**：土黄/橙换成**升级专用紫**（浅色 `#7357e8`、深色 `#a78bfa`，变量 `--upd`）。这个紫色只出现在
   「有更新」这条线上（提示条图标、侧栏徽标、设置页状态位），不挪去染按钮或导航选中。
2. **尺寸**：图标加大 —— 提示条 18px（原 15）、侧栏 16px（原 14）；形状仍选 A（圈里向上箭头）。
3. **侧栏位置**：图标放到数字**左边**，两者一起放在 `margin-left: auto` 的尾部簇里，
   所以所有行的数字仍然右对齐（`扩展  ⊕ 7`，7 的右边缘与「对话 2」「技能 18」对齐）。

截图 `design/shots/updates-proto-v2-{light,dark,icons}.png`；说明在 `docs/research/updates-2026-11.md` 6.3 / 6.6。

## STATUS-078：更新图标改成向上箭头，并按墨迹实测居中（原型 v4，2026-11-22）

用户指出两点：方向反了（有新版 = 升级 = **向上**向上箭头；向下箭头是「下载文件」），以及上一个图标
箭头没在圆圈正中。

- 四个候选全换成向上语义：A 圈里向上箭头（描边 1.4）、B 同形粗一点、C 向上箭头 + 底座、D 圈里两个尖角。
  **选 A**：语义对、小尺寸干净。
- 居中不再靠目测：原型里对每个候选的 `path` 跑 `getBBox()`，算墨迹外框中心与圆心 (8, 8) 的距离，
  四张卡片底部直接打印偏差。改完后 A/B/D 都是 **0.00px**（上一版 A 是 7.95，偏 0.05；向下那版偏得更多）。
- 「图标按墨迹 bbox 对齐容器中心」写进了 AGENTS 的界面约定。

截图 `design/shots/updates-proto-v2-{light,dark,icons}.png`，说明在 `docs/research/updates-2026-11.md` 6.6 节。

## STATUS-077：更新图标 + 失败自动退回 + 「稍后」语义（原型 v3，2026-11-22）

用户定下来的三条，原型与文档同步改了：

1. **检查间隔 6 小时照准**；
2. **不做「退回并重启 Pi」按钮**：升级流程是「装到一边 → 确认能启动 → 才切换」，起不来就丢掉新版、
   保持旧版本，用户只看到「升级没成功，还在 1.5.2」；
3. **「稍后」= 本次打开不再提醒**（只记内存，重开客户端会再提）；
4. 另外要求：光靠颜色点不够，得有个**看得出是「更新」的图标**。

图标出了四个候选（`design/shots/updates-proto-v2-icons.png`，原型里 `?only=icons` 可放大看）：
**选 A「圈里向下箭头」**——小尺寸清楚，也不和刷新/重试的循环箭头混。同一枚用在主界面提示条（15px）、
侧栏「扩展」行末（14px）、设置页状态位。

截图：`design/shots/updates-proto-v2-{light,dark,icons}.png`；设计说明在
`docs/research/updates-2026-11.md` 第六节（6.2 / 6.3 / 6.5 / 6.6）。

## STATUS-076：更新提示改为主界面可见 + 定期检查（原型 v2，2026-11-22）

用户要求两点：一是 UI 文案别说内部测试流程里的词；二是检查更新不能纯手动，查到就要在主界面提示，
点一下直接升级（Pi 本体在输入框上方，扩展在侧栏「扩展」那一行）。

- **检查节奏**：启动后 20 秒 + 每 6 小时，结果缓存；失败不提示，只在设置页写明原因；`PI_OFFLINE`/断网直接跳过。
- **主界面提示条**：输入框正上方一条，`Pi 有新版本 1.5.2 → 1.6.0 [稍后] [升级]`，点「升级」原地变进行中，
  完成后变绿并自动消失；「稍后」= 本机今天不再提。
- **侧栏**：「扩展」数字始终是装了几个，有新版多一个橙点；设置页「运行时」卡片仍是完整入口（含扩展与模型目录）。
- **文案全部改成人的说法**：`升级没成功：新版本装好了但打不开，这台电脑的 node 版本太旧。已经保持原样，还在 1.5.2。`
  这类，对照表见原型 F 区。

原型 `design/updates-proto.html` 与截图 `design/shots/updates-proto-v2-{light,dark}.png` 已更新；
设计说明在 `docs/research/updates-2026-11.md` 第六节。

## STATUS-075：版本与更新的界面原型（2026-11-22）

原型 `design/updates-proto.html`（引用真实 `styles.css`；`?theme=dark`、`?fs=xl` 可看变体），
截图 `design/shots/updates-proto-{light,dark}.png`。四块：

- **设置页「运行时」卡片**：Pi 版本 → 最新版 + 状态徽标（有新版 / 已是最新 / 检查中 / 检查失败 / 正在升级）
  + [升级 Pi][检查更新]；模型目录刷新并入同一卡片。
- **扩展页**：页头 [检查更新]；行内只多一个「有新版 <短提交>」；钉住/本地包直接写「不检查更新」。
- **进度**：沿用现有 toast 卡片，进行中 → 结果原地翻面，失败带原因；失败后给「回退并重启 Pi」卡片（只能回一步）。
- **技能页**：只加来源标签，不加版本。

待用户定的三点：升级入口是否也在侧栏提示、检查更新是否自动、要不要回退按钮。

## STATUS-074：扩展「有新版」的判定照 Pi 自己的规则（2026-11-22）

用户要求：别自己发明判定，查 Pi 怎么界定扩展有没有更新，按那个来。查到并核对了
`dist/core/package-manager.js` 的 `checkForAvailableUpdates()`：

- 只查全局 + 项目的 `packages[]`，跳过 `temporary`；**`pinned` 一律跳过**（npm 精确版本号、
  git 任何 ref —— `buildGitSource` 里 `pinned: Boolean(args.ref)`）；
- npm：`npm view <spec> version --json`，`semver.gt(最新, 已装)`；
- git：`git ls-remote origin refs/heads/<上游分支>`（来自 `@{upstream}`，非 `origin/*` 退回 `HEAD`）
  与本地 `rev-parse HEAD` 比，不同就是有新版；**用 ls-remote，不 fetch、不碰工作区**；
- `PI_OFFLINE` 时不查；任何异常都当「没有更新」。

用这套原命令在本机核了一遍：4 个 npm 全部最新；git 里只有 **TokenEconomizer 有更新**（4a04fe4 → 1bfeccd），
pi-v2ex-quota 一致，pi-smart-compact 钉住被跳过（且其上游 `origin/v2ex-recovery` 也没新提交）。
顺带修正早先的错误判断：拿默认分支 `origin/HEAD` 去比是错的，Pi 比的是当前分支的上游。

另外记下 Pi 升级时的破坏性行为：git 包是 `git reset --hard` + `git clean -fdx` + 装依赖，
**本地改动会丢**；npm 包装 `@latest`（或配置里的 spec）。

方案文档同步改在 `docs/research/updates-2026-11.md` 的「三、方案」与「四点六」两节。

## STATUS-073：隔离实跑 pi update（2026-11-22，未动产品代码）

在 `work/check/pi-home`（真实 `~/.pi/agent` 的副本，不含 sessions）上跑 `pi update --self`，标准输入接 `/dev/null`：

- 系统 node **v20** 在 PATH 上 → 失败（staging 阶段检查报 `enableCompileCache` 不存在，那是 Node ≥ 22.8 的 API）；
- 把 pi-node **v22.23.3** 放 PATH 最前 → 34 秒成功，`1.5.2 → 1.6.0`，全程无提问。

同时确认：`settings.json` / `models.json` md5 不变（1.6.0 唯一的迁移是 legacy apiKeys → `auth.json`，
本机已有 `auth.json` 故跳过）；失败不留残骸（`current-version` 不变、staging 已清）；旧版本只留一步
（升级后 1.5.1 被删）；1.6.0 的 `--append-system-prompt` / `--mode rpc` / `--session` 都在，
`get_state` 握手 `success: true`。

**最重要的一条**：升级过程用的是 **PATH 里的 node 与 npm**（`npm ci` 与 `.bin/pi.cmd`），
不是我们平时起 Pi 用的那个绝对路径 node。升级时必须把 pi-node 目录塞进 PATH 最前面。

细节与命令见 `docs/research/updates-2026-11.md` 的四点六节；日志留在 `work/check/exp-ok.log` 与
`work/check/exp-node20-fail.log`（已忽略，不进库）。

## STATUS-072：技能、扩展、Pi 自身的版本与升级（调研，2026-11-22）

用户提出：技能、扩展、Pi 本身的升级现在界面里看不到，先调研出方案。方案写在
`docs/research/updates-2026-11.md`，本轮不动代码。

关键实测：Pi 装的是 1.5.2，npm 上已经有 1.6.0；7 个扩展里 4 个 npm 全是最新，3 个 git 里
TokenEconomizer 与 pi-smart-compact 远端有新提交（后者钉在 `@v2ex-recovery`，要按钉的分支比）；
18 个技能都是本地目录、没有 `.git`，也没有版本字段 —— 技能没有「版本」这个概念。

## STATUS-071：路径链接的右键菜单换成自己的（2026-11-22，未发版）

用户反馈：在 Seven Station 里对带完整路径的文件按右键，弹的是浏览器那三项
「在新窗口中打开链接 / 将链接另存为 / 复制链接」——对文件路径没有任何意义（链接的 href 就是 `#`）。

**做法**：路径链接（`.link-path`）上的 `contextmenu` 一律 `preventDefault()`，换成页内小菜单：

| 菜单项 | 说明 |
| --- | --- |
| 打开 | 原有行为（`reveal_path`，文件给默认程序、目录开文件夹） |
| 打开所在目录 | 新壳命令 `reveal_in_explorer` → `explorer.exe /select,<路径>` |
| 复制路径 | 路径文本进剪贴板（给只收文本的聊天框） |
| 复制文件 | 新壳命令 `copy_file` → 文件本体进剪贴板，可直接粘贴 |

网址链接不动（浏览器那套对网址是有用的）。在浏览器里打开 Seven Station 时只显示「打开 / 复制路径」，
因为后两项要靠壳（剪贴板属于当前登录会话，Core 在 Session 0 里碰不到用户的剪贴板）。

**两个坑（都是这台 Windows 上的）**：

- `fs::canonicalize` 会给路径加 `\\?\` 前缀，带这个前缀进剪贴板别人读不了；落盘前必须用 `plain_path()` 去掉
  （UNC 的 `\\?\UNC\` 还原成 `\\`）。
- 子进程用 `Command::status()`（继承 stdio）调 PowerShell 会卡到超时、返回非零；换成 `.output()` 秒回。
  顺带的好处：失败时能把 stderr 带出来。

**验证**：

- jsdom：`scripts/ui-tests/path-context-menu.test.js` 14 条 —— 右键被拦下、菜单项随环境变化、
  `copy_file` / `reveal_in_explorer` 的调用参数、点别处与 Esc 收起、网址链接保留默认菜单。
- Rust：`cargo test` 3 条（复制成功、不存在的路径报错、`reveal_in_explorer` 报错）。
- 手工：同样的 PowerShell 脚本单独跑一次，剪贴板里能读到文件（`Get-Clipboard -Format FileDropList`）。

出包：`dist/SevenStationCore-win-x64-0.4.1.msi`（`d5e05144548db97b…`）、
`dist/SevenStation-win-x64-0.4.1.msi`（`8ae6009b6bf89d1b…`）——这次两端都动了，客户端也要重装。

## STATUS-070：给 Pi 注入「Windows 常见坑」（2026-11-22，未发版）

用户要求：把 Windows 上最常见、最关键的盲区提前注入给 Pi，别总结太多，要最普遍的那种（比如路径拼接）。

素材来自 `E:/Dev/AgentHistory`（machine/AGENTS.md 的跨机器规则、workspace 流水、本项目归档），挑出反复出现、
代价最大的八条写进 `Agents/pi-guidance.md` 的「Windows 上容易踩的坑」：

1. 反斜杠别经过两层转义：heredoc 喂 python 时双反斜杠会折叠成单个，`\t`／`\n`／`\U` 直接变控制字符，
   路径写坏了 `git diff` 还看不出来；必须内联时用 `chr(92)` 拼。
2. 路径一律绝对、拼接用 `Join-Path`／`Path.Combine`，带空格加引号，别假设 `/tmp` 之类一定存在。
3. 停进程只按 PID，绝不 `taskkill /IM`（按镜像名会连带杀掉用户正在用的进程，本机栽过两次）。
4. `Start-Process` 不能把 stdout 与 stderr 重定向到同一个文件。
5. 控制台是 GBK；脚本写 UTF-8，给 PowerShell 5.1 的 `.ps1` 要带 BOM。
6. 别改换行（CRLF/LF 混用会让 diff 爆成整篇差异）。
7. 改 HKLM、建计划任务、动服务要管理员，要提权就说清楚。
8. 删文件／目录失败多为句柄未放开，先找占用进程。

**验证**：让带注入的 Pi 往文件里写一行带盘符的绝对路径并自己打印十六进制——落盘是
`45 3a 5c 44 65 76 5c …`，三个反斜杠都是单个 `5c`，没有控制字符（19 秒）。

顺便记一笔：写这份 STATUS 时我自己又踩了第 1 条（python heredoc 里的反斜杠被折叠），改用 edit 工具落下才对得上。

出包：`dist/SevenStationCore-win-x64-0.4.1.msi`（`ea53da8b6518414f…`）。

## STATUS-069：让 Pi 用中文思考 / 回答（外加一个并行调用的真 bug）（2026-11-22，未发版）

用户要 Pi 在思考、过程说明、回答里都用中文，方式跟以前一样走 `--append-system-prompt` 注入
（`Agents/pi-guidance.md` 增加「说什么语言」一节）：思考也用中文；命令、代码、路径、标识符、日志与报错原文照抄；
代码注释与提交信息按仓库习惯写中文。

**实测（同一道题跑两次，一次带注入一次不带）**

| | 带注入（中文思考） | 不带（英文思考） |
| --- | --- | --- |
| 最终回答语言 | 中文 | **中文**（Pi 本来就跟着用户的语言走） |
| 思考 | 22095 字，33% 汉字 | 20672 字，2% 汉字 |
| 输出 tokens | 13477 | 7190 |
| 墙钟 | 140 秒 | 84 秒 |

复杂任务上中文思考约 2 倍输出 tokens、更慢；但那一次它还自己写了 jsdom 探针验证（cacheRead 522k vs 241k），
所以差距不全来自语言。简单任务反过来省：中文 105 tokens / 英文 151 tokens（中文更密）。
**结论：最终回答本来就会是中文，注入真正改变的是思考语言；质量没掉（两次都找到了同一个 bug，中文那次还验证了一遍）。**

**顺带修掉它找出来的真 bug**：`updateLiveTurn()` 行数不变时只刷新最后一行，所以一段里并行发几个工具、
先完成的那条不是最后一行时，它会一直显示「进行中」（转圈），直到下一次整轮重画。现在每一行都同步一遍。
`scripts/ui-tests/work-detail-keep.test.js` 加了回归：并行两条里先完成的那条（合并成 `×2` 的那行）不再转圈。

出包：`dist/SevenStationCore-win-x64-0.4.1.msi`（`b22f8f805e008ae0…`）。

## STATUS-068：工作中展开的详情被自动收起 + 上下抖动（2026-11-22，未发版）

用户一边看展开着的步骤详情，一边等新步骤，发现：**新步骤一来，展开的详情就自己收起来了**，
而且画面上下抖。

**两个原因都在「整轮重画」上**：

1. 新步骤进来时，`updateLiveTurn()` 一看行数变了就 `body.innerHTML = ''` 整组重画；
   加上任何一条能让 `patchItem()` 落到兜底的话还会整轮重画——展开的详情节点就此消失。
   详情本来只存在 DOM 里（`openStep` 握着节点引用），节点没了就等于「自动收起」。
   现在改成**只增就往后追加**，前面的行连同展开的详情一个都不动；真要重画（行数变少、
   或者整轮重画）就把展开的那一条按「段键 + 步骤 id」找回来重新挂上（`restoreOpenDetail()`）。
2. `renderThread()` 默认 `scrollToBottom(true)`：同一会话里一有事件就把人拽到底部，
   配合详情收起-展开那一跳，就是上下的抖。现在**只有原来就贴底才跟随**，换会话才强制到底
   （`app.renderedKey` 记着上次画的是哪个会话）。

**验证**：jsdom 新增 `scripts/ui-tests/work-detail-keep.test.js`——新步骤进来后原来那一行的节点没被重建、
详情仍然展开且内容不变、行数是追加的；整轮重画后详情仍在；没贴底时重画 `scrollTop` 保持 0。
10 条断言全过。

出包：`dist/SevenStationCore-win-x64-0.4.1.msi`（`bca29046ec500ffc…`）。

## STATUS-067：设置里按区域调字号（2026-11-22，未发版）

用户反馈过程区字偏小，要能自己调，而且**改字号不能夹字、漏字、截字**。

**做法**：`styles.css` 里 146 处 `font-size` 全部改写成 `calc(原值 * var(--fs-区域))`，
区域只分三个：`body`（对话正文与正文里的代码）、`work`（过程区步骤与详情）、`ui`（侧栏、输入框、设置页及其余面板）。
`appearance.js` 按设置把三个倍率写到 `<html>` 上（0.9 / 1 / 1.12 / 1.24），跟主题一起存 localStorage，
在 `<head>` 里同步应用，不会先闪一下标准字号。

设置页新增「字体大小」卡片：三行（对话正文 / 过程区 / 界面）× 四档（小 / 标准 / 大 / 特大），只影响这台设备的显示。

**不夹字的处理**：

- `.kv-row` 的标签原来写死 92px，放大后「Seven Station Core」被挤成两行；改成 `min-width: 92px` + 不换行，
  值那一列不再用省略号截断，放不下就折行。
- 卡片里的说明行与下面的内容之间补了间距。

**验证**：无头 Edge 在四档下各跑一遍，逐个查 `overflow: hidden` 且内容超出容器的元素——除会话名与
长路径这两处「本来就该省略、且带 title」的之外没有命中；对话（含展开的详情）、设置页、技能页在 特大 下截图核对正常。

出包：`dist/SevenStationCore-win-x64-0.4.1.msi`（`cd5c212a0c191b93…`）。

## STATUS-066：过程区四个滚动条（2026-11-22，未发版）

展开一条详情后，右侧挤着四个滚动条：对话、过程区、详情卡片、详情里的输出块各滚各的，
滚轮到底在滚哪个不知道。

**改法**：详情与输出块都不再自己滚，过程区里只留 `.work-body` 一个滚动框（对话本身一个）。
详情顺着内容长，超出就在过程区里滚；输出再长也不额外开框。

**验证**：无头 Edge 里展开一条 120 行输出的详情，数页面里纵向能滚的容器，
展开前 0 个、展开后只剩 `work-body` 一个。

出包：`dist/SevenStationCore-win-x64-0.4.1.msi`（`851b9f00fe0538ee…`）。

## STATUS-065：空白思考也占一行（2026-11-22，未发版）

用户点开最近一轮的「思考」行，详情是空的。

查生产库确认：那一轮里有一条 thinking 块的正文是**一个空格**（`thinking: " "`，模型自己给的就是空白）。
数据没丢，界面也就老老实实画了一行「思考」，点开自然什么都没有，还平白多算一步。

修法：`turnParts()` 里跳过 `trim()` 之后为空的 thinking 块，不画、不计数。
历史与正在跑的都用同一个判断，`thinking_start` 一开一关不会闪出一行空步骤。

出包：`dist/SevenStationCore-win-x64-0.4.1.msi`（`5eddc8ef40e8d9cf…`）。

## STATUS-064：过程区按回答分段 + 详情回到就地展开 + 草稿按会话隔离（2026-11-22，未发版）

用户在一张单子上提了四件事，这轮一起做完：回答后另起一段工作、详情回到就地展开、草稿按会话隔离、
流式更新不再整轮重画。

**一、回答之后的工作不该并回回答前那一段**

以前一轮里所有工作步骤并成一块，摆在所有正文前面。于是一轮里出现「工作 → 回答 → 又工作」时，
后面的步骤被塞进回答之前那一块，用户分不清哪些在回答前、哪些在回答后；回答多次更明显。

现在 `turnParts()` 按出现顺序返回 `segments`：工作段、正文段交替，**正文一出现就把前面的工作段封口**，
后面的工具调用开新的一段，排在正文后面。折叠状态和滚动位置按段记（键是 `turnKey#段号`）。

**二、去掉独立的过程查看弹窗**

`.sm-*` 那套（挂 body 上 fixed 的窗口）整个删掉，回到点一行就地展开（`.st-more`）：
在过程区自己的滚动框里展开，限高 `min(40vh, 300px)` 自己滚，不会把整轮撑变形；Esc 或再点一下收起，同时只开一条。

**三、跨会话草稿误发**

在 A 里打了一段话没发，切到 B 直接回车，那段话就发到 B 去了。现在 `app.drafts` 按会话存草稿，
切会话换一份；发出去就销掉。还没有会话时打的字会在会话建好时认领成它的草稿。

**四、顺带修掉整轮重建**

正在跑的一轮里，每来一条事件原来会整轮重画。现在：正文在长只换最后一个 `.md` 的内容；
步骤在长只改那一行（摘要、条数、状态）；步骤数变了只重画这一段的身子；只有结构真变了（比如回答后又有新工作）才整轮重画。

**验证**：jsdom 两个脚本（`scripts/ui-tests/turn-segments.test.js`、`session-drafts.test.js`）20 + 6 条断言全过；
临时 home 里塞了一段「工作 → 回答 → 工作 → 回答」的历史，用无头 Edge 截图确认两个工作段分列在两条正文之间，
点行就地展开正常。

出包：`dist/SevenStationCore-win-x64-0.4.1.msi`（`2f0134473f4a7efc…`）。

## STATUS-063：首次打开显示没连上 —— 任务排期要十秒（2026-11-22，未发版）

症状：装完第一次打开 Control 显示「没连上」，重启之后打开就是「已连上」。

**原因**：`schtasks /run` 只是把请求交给计划任务服务，真正拉起来要几秒到十几秒
（日志里对过：20:52:46 注册并 `/run`，代理 20:52:56 才起，20:53:08 才连上）。
界面那会儿只显示「没连上」，看着就像坏了；重启那次能连上，是因为登录触发早就把代理起好了。

**改法**：

- 界面在「刚叫过它起来」的 45 秒内显示 **正在启动…**，不再直接报没连上；没连上时 2 秒一问，连上后 5 秒。
- 除了计划任务，**再写一份 HKCU 的 Run 键**：登录那一瞬间 Run 键比计划任务快（任务要排期）。
  两个都起也没关系，第二个占不到管道会自己退出。

出包：`dist/SevenStationCore-win-x64-0.4.1.msi`（`eb3dc73ed12378ab…`）。

## STATUS-062：代理被 cmd 窗口带走了 + 状态一直显示没连上（2026-11-22，未发版）

装完 STATUS-061 的包，用户看到：重启和打开 Control 时都会弹一个 cmd 窗口，而且界面一直「没连上」。

**两个真因**：

1. **代理是被那个窗口弄死的**。`SevenStation.Core.exe` 发布出来是**控制台**子系统，计划任务在登录会话里
   拉它，自然弹一个 cmd 窗口；用户一关窗口，进程收到 CTRL_CLOSE，任务结果就是 `0xC000013A`
   （`schtasks /query /v` 里能看到，正好和 runner.log 里十秒一次的重启对上）。
2. **状态接口在骗人**。核心平时是懒连的（真要用 Pi 才连代理），`/api/runner` 只回「现在有没有连接」，
   所以没发过对话时永远是 `connected: false`，界面就一直「没连上」。

**修法**：

- 发布改成 **GUI 子系统**（`<OutputType>WinExe</OutputType>`）：不再有控制台窗口，也就没有 CTRL_CLOSE。
  服务与 runner 都不需要控制台，日志本来就写文件；用 `dotnet dll` 跑时输出照旧（那是 dotnet 宿主自己的控制台）。
- runner 里再补一刀 `FreeConsole()` 兜底。
- 任务 XML 补 `RestartOnFailure`（1 分钟后重试 3 次），真死了不用等下次登录。
- `/api/runner` 改成先主动探一次连接（`RunnerClient.Probe()`），状态页才反映真实情况。

**验证**：

- 发布出来的 `SevenStation.Core.exe` PE 子系统 = 2（GUI）。
- 沙箱里没发过任何对话，直接查 `/api/runner` 就回 `connected: true`。
- 沙箱链路照旧：`✓ 代理链路通了，Pi 回了：收到`；`cargo test --release` 9 个全过。

出包：`dist/SevenStationCore-win-x64-0.4.1.msi`（`83ff3ec66750c298…`）。

## STATUS-061：Control 与 Core 启动就要管理员（2026-11-22，未发版）

用户定：这两个东西**打开就要 UAC，不给权限就不启动**——反正开关、防火墙、服务状态全要管理员，
每次都确认一遍太烦。据此调整：

- **Seven Station Control**：`main()` 里先看权限，没有就以管理员身份重开自己然后退出；用户点「否」就到此为止。
- **Seven Station Core**：不是服务、不在沙箱里、也没有 `--elevated` 标记，就同样重开自己。
- **`--elevated` 标记**：重开时带上它，那份不再要求权限。判定权限的代码万一有毛病，也不会变成无限弹 UAC。
- **放行**：`SEVENSTATION_PROFILE=test`、`SEVENSTATION_CORE_HOME`、`SEVENSTATION_DATA_DIR` 都不拦，否则开发寸步难行。
- 启动日志里多了一句「管理员权限 True/False」，出问题先看它。

**执行代理反而不许提权**：任务 XML 里是 `InteractiveToken` + `LeastPrivilege`，代理拿到普通令牌，
Pi 也就不会继承管理员身份——不然刚统一好的「跟终端里用 pi 一样」又没了。

于是执行代理回到计划任务方案（STATUS-059）：STATUS-060 换 Run 键只是因为非提权建不了带 Principal 的任务；
现在 Control 提权了，任务建得出来，`schtasks /run` 起的又是普通权限进程，正好。

**验证**：`cargo test --release` 9 个全过（含任务 XML 必须 `LeastPrivilege`、必须 `PT0S`）；
沙箱起核心 + 代理 + 真发一句话，`✓ 代理链路通了，Pi 回了：收到`；发布出来的 dll 里确认有新代码。

出包：`dist/SevenStationCore-win-x64-0.4.1.msi`（`5181481b6aa45a2f…`）。

**注意**：Control 每次启动都会要一次管理员（已经开着一个时再点，UAC 过后会并进已有窗口）。

## STATUS-060：计划任务建不起来，改成 Run 键；重启走壳命令（2026-11-22，未发版）

用户装了 STATUS-059 的包，Control 反复重开都显示「执行代理：未注册」。查 Control 的日志：

```
执行代理没挂上：建不了执行代理的登录任务：错误: 拒绝访问。
```

**原因**：`schtasks /create /xml` 里那份 XML 带 `<Principals>`。非提权进程建这种任务会被计划任务
拒绝（我这边用 SYSTEM 测所以一路通过，正好把这条路试漏了）。

**改法**：不再用计划任务，改用 `HKCU\Software\Microsoft\Windows\CurrentVersion\Run`：

- Control 每次启动把 `"<exe>" --runner` 写进 Run 键（写自己家的键，不需要管理员也没限制），
  然后直接 spawn 一个代理。已经在跑时新起的那个会因为占不到管道自己退出，所以随手调是安全的。
- 计划任务那套「跑满三天被收掉」的毛病也跟着没了。
- 「重启」改成壳命令 `runner_restart`：`build.rs` 的 `AppManifest` 与 `capabilities/control.json`
  两处都登记了（这次没漏）。它按命令行里的 `--runner` 认人再杀——服务用的是同一个 exe 名，
  只按进程名会把用户正在用的服务一起带走。
- 核心的 `/api/runner` 收窄成 `{ connected, pipe, log }`，`/api/runner/restart` 与 `RunnerTask.cs` 删掉，
  安装包里那条 `schtasks /delete` 的卸载动作也撤了。

**验证**：

- 起一个 `--runner` 的 `SevenStation.Core.exe` 和一个不带参数的（同一个副本），跑 Control 里那条杀进程脚本：
  只有 `--runner` 那个被杀，另一个和**用户正在跑的生产服务**都还在（生产那个还回了「拒绝访问」，说明没碰到）。
- Run 键写入/读回格式对（`"<exe>" --runner`）。
- `cargo test --release` 7 个测试全过。

出包：`dist/SevenStationCore-win-x64-0.4.1.msi`（`d51120f4e9ea7e38…`）。

**遗留**：卸载后 Run 键还留着（指向不存在的 exe，Windows 会静默跳过）。要清得在卸载时按用户清 HKCU，
先记着不做。

## STATUS-059：执行代理的登录任务 + Control 里的状态与重启（2026-11-22，未发版）

STATUS-058 那三条现在都做完了，可以装。

**登录自启**：Seven Station Control 每次启动都会建一遍计划任务「SevenStation Core Runner」
（`schtasks /create /xml ... /f`，任务 XML 里是 `InteractiveToken` + 登录触发 + `ExecutionTimeLimit=PT0S`），
建完顺手 `/run`，所以装好第一次打开 Control 就生效，不用注销重登。换成 exe 路径变了的老任务也没关系，
每次都带 `/f` 重建。卸载时 MSI 自己把任务删掉（`WixQuietExec` 里调 `schtasks /delete`）。

任务必须由用户这边建：服务账户建不了「跟着某个用户登录跑」的任务。核心只负责查询状态和叫人重启。

**状态与重启**：

- 核心新接口 `GET /api/runner` → `{ connected, pipe, task, registered, account, log }`；
  `POST /api/runner/restart` → `schtasks /run`，任务没注册时回 409 并说明去哪打开。
- Control 的连接卡片多一行「执行代理」：`已连上` / `没连上` / `未注册`，下面配一句为什么，
  右边一个「重启」按钮（走已有的 `core_api`，没新增壳命令，省掉一次 ACL 登记）。

**验证**：

- 计划任务那套 XML 用真实 `schtasks /create|query|run|delete` 跑过一遍（rc 全 0，登录状态是「交互式」）。
- 沙箱核心（临时 home、8958 端口）：没连上时 `connected:false`，真发一句话后变 `true`；
  不带令牌 401；任务没注册时 `restart` 回 409 和那句提示。
- `cargo test --release` 9 个测试全过（新加 3 个锁任务 XML：必须带 `--runner`、必须 `InteractiveToken`、
  必须 `PT0S`、XML 特殊字符要转义、XML 文件要 UTF-16 带 BOM）。

出包：`dist/SevenStationCore-win-x64-0.4.1.msi`（`d6b3073a52f685ce…`）。

**还没验的**：普通（非管理员）用户建自己的登录任务这条路，以及装完之后「客户端里调工具是否跟终端一致」。
这两条只有用户那边能验。

## STATUS-058：Pi 改由用户登录会话里的执行代理来起（2026-11-22，未发版）

**为什么改**：服务跑在 Session 0 / SYSTEM，Pi 作为它的子进程也一样。用户实测在客户端里调工具
比在终端里用 Pi 慢很多、也费 token（npm/node 找不到、凭据不对、生成的文件 owner 变成 SYSTEM），
起 GUI 程序还看不见窗口。根因不是缺几个环境变量，是进程站错了会话。
用户拍板：底层要跟「用户在终端里用 Pi」完全一致；Windows 只是过渡，后面主目标是 Linux，
「没登录 / 注销就不能用」是能接受的结果。

**做法**：同一个 exe 两个角色。

- `SevenStation.Core.exe`（服务，SYSTEM）：对话库、WebSocket、托管页面，**不再直接起 Pi**。
- `SevenStation.Core.exe --runner`（登录后自启，用户会话）：只做一件事——按核心给的 exe/参数/cwd
  起进程，把 stdin/stdout/stderr 转回去。Pi 怎么用、说什么话仍然全在核心这边（Agent 边界不变）。
- 两者之间一条命名管道（`\\.\pipe\sevenstation-runner`，`SEVENSTATION_RUNNER_PIPE` 可改），
  上面跑按行 JSON、按会话 id 分帧：`start` / `line` / `eof` / `kill` ←→ `started` / `out` / `err` / `exit` / `failed`。

**判定**：`Process.GetCurrentProcess().SessionId == 0`（或账户名是 SYSTEM）就必须走代理；
连不上就明确报错（「Pi 需要在已登录的桌面会话里运行……」），**不回落成 SYSTEM 起 Pi**——
回落等于把这次要修的问题悄悄装回去。

**代码**：

- 新 `Rpc/IPiTransport.cs`、`Rpc/ProcessTransport.cs`、`Rpc/PiCommand.cs`、`Rpc/PiHost.cs`、
  `Rpc/RunnerClient.cs`（客户端 + `RunnerTransport` + 按行读写的桥）、`Runner/RunnerHost.cs`（`--runner` 那半边）。
- `Rpc/PiSession.cs` 换成吃 `IPiTransport`，其余 RPC 逻辑没动。
- 去掉 Pi 子进程的 `USERPROFILE`/`HOME` 覆盖：那套是给 Session 0 打的补丁，现在两边环境本来就对，
  再覆盖反而会把配置指错（实测指到了 systemprofile，Pi 报 `No API key found`）。
- `CoreSettings`：`PI_AGENT_DIR` 指到某个用户目录时，`Home` 以前一律写成进程自己的家（服务下就是
  systemprofile），改成从 `<家>\.pi\agent` 反推；另外把已经写错的 systemprofile 一并纠正。

**坑（血的）**：命名管道同步句柄上，挂着的阻塞读会把同一句柄上的写一起卡住——核心连上代理后
`WriteLine` 直接死等，看着像「代理没收到」。两端都必须 `PipeOptions.Asynchronous`。

**验证**：`node scripts/runner-check.mjs --port <非8787> --home <临时home> --cwd <目录>`
（临时 home、临时管道名，Pi 用 `magpie/auto/deepseek-v4.1-flash`）。

- 有代理：`✓ 代理链路通了，Pi 回了：收到`，代理日志里有 `起进程 …`。
- 没有代理：界面报「Pi 需要在已登录的桌面会话里运行……」，不回落。

**还没做（不做完这个功能不能发版）**：

1. 代理的登录自启（计划任务，当前用户、无需管理员）与卸载清理。
2. Seven Station Control 显示代理状态、能给个「重启代理」。
3. 安装包里带上这两件事——否则装上新版本的机器根本起不了 Pi。

## STATUS-057：core_api 真的连不上 —— 请求头被写成了裸 LF（2026-11-20，未发版）

补完 ACL 之后还是不行，弹窗报「Seven Station Core 回了一段看不懂的响应」。

**根因**：`core_api` 里手写的 HTTP 请求，`

` 在生成代码时被写成了**真正的换行**（字符串字面量里是裸 LF）。
于是请求头全是坏的：请求行后面直接空行，Kestrel 当成「没有 Host 头的 HTTP/1.1」回 400，
而解析那头找的又是四个换行连在一起，永远找不到 → 报「看不懂的响应」。

**修法**：

- 拼请求单独抽成 `build_request()`，用一个地方写 CRLF；`core_api` 只调它。
- 解析改成 `split_headers()`：先认 `CRLFCRLF`，退化再认 `LFLF`；`dechunk()` 同样先认 CRLF 再认 LF。
- 补 6 个单元测试锁住这些（`cargo test --release`）：请求行/头必须带 CRLF、头后要有空行、去 CRLF 后不能有裸 LF、
  chunked 单块与多块拼接。

**顺带**（用户提的）：出错时那句「读不到设备列表，先确认 Seven Station Core 在运行」是废话 ——
服务在不在运行看主界面状态卡就知道。改成直接摆原因：「读不到设备列表：<错误原文>」，顶部那行只写「读不到」。

验证：raw socket 打沙箱 Core（临时 home，只按 PID 停）确认响应是 `HTTP/1.1 200` + CRLFCRLF，
`/api/devices`、`/api/addresses`、`POST /api/devices` 都是 chunked，`/api/qr` 带 Content-Length；
两种正文都能被新解析拿到。

出包：`dist/SevenStationCore-win-x64-0.4.1.msi`（`5ac2cc3a65de9409…`）。

## STATUS-056：弹窗里「思考」不换行、Control 的 core_api 被 ACL 拦住（2026-11-20，未发版）

装完 STATUS-055 之后用户报两条：

1. **弹窗里的思考文字不换行**，一行被截在右边，还多出一条横向滚动条。
   原因：`renderStepModal()` 给思考那块用的 class 是 `.sm-code`，但样式表里只写了 `.sm-body .st-code`，
   `.sm-code` 没定义 → `<pre>` 用浏览器默认的 `white-space: pre`。
   修法：补 `.sm-code`（正文衬线换成界面字体、`white-space: pre-wrap`、`word-break: break-word`、最高 320px 自己滚）。
2. **添加设备整块不能用**，弹窗里写「读不到设备列表」，页面右下角报 `Command core_api not allowed by ACL`。
   原因：加 `core_api` 时只写了 `generate_handler!`，忘了登记 **`build.rs` 的 `AppManifest`** 与
   **`capabilities/control.json`** 的 `allow-core-api`。Tauri 2 的自定义命令要两处都登记，缺一个就在运行时被 ACL 拒掉。
   修法：两处补上；`cargo build` 后 `permissions/autogenerated/core_api.toml` 自动生成，
   `gen/schemas/capabilities.json` 里也出现了 `allow-core-api`（确认编译进去的是新能力表）。

顺带：设备列表、地址下拉、二维码生成都走同一个 `core_api`，所以这一处一漏整块功能都点不动 —— 以后新增壳命令先改这两处。

出包：`dist/SevenStationCore-win-x64-0.4.1.msi`（`37cf01d73029f15f…`，Control 在 Core 包里）。

## STATUS-055：过程区改成「点击看弹窗 + 自己滚动跟随」（2026-11-20，未发版）

用户定了原型 `work/proto-worklog.html` 的方案，一次改三件：

1. **点一行不再就地展开**，改成弹窗（`.sm-scrim` / `.sm-dlg`）：
   标题是步骤种类 + 时间，下面一行状态与用时、工作目录；正文沿用 `appendSections()` 摆命令、输出、改动；
   合并起来的那一组用 `.sm-tag` 逐条分隔。Esc 关闭，← → 翻上一条/下一条，底部也有按钮。
   弹窗挂在 `body` 上 fixed（跟文件面板一样），不受输入区裁剪影响。
2. **过程区自己滚动**：`.work-body` 限高 `min(48vh, 340px)`，`scrollbar-gutter: stable`。
   贴着底（`nearBottom()`，24 px）才跟随新步骤；用户往上翻就冻在原地，顶部渐变提示上面还有内容。
3. **不在底部时浮出「回到最新（n 条）」**：条数是翻上去之后新出现的步数，点一下回到底部并清零。

配套清理：删掉 `closeOpenItems()`、`.st-body`、`.st-group-body`、`.st-time`、`timeText()`、
`session.ui` 的 `groups`/`steps`；`uiOf()` 只剩 `work`。行尾悬停露出「详情」，让「能点」看得见。

验证（jsdom 里加载真页面 + 假会话）：

| 项 | 结果 |
| --- | --- |
| 过程区结构 | `.work-body` / `.work-latest` 都在，按钮默认隐藏 |
| 就地展开残留 | `.st-body` 0 个 |
| 点一行 | 弹窗出现，标题「思考」，状态「完成·用时 300 毫秒」 |
| 下一条 | 标题变「执行命令 ×3」，组内 3 个分隔标记 |
| Esc | 弹窗关闭 |
| 就地更新 | 内容没变时转圈节点**原样保留**；跑完变 ✓ 且转圈消失 |
| 收起 | 点标题后 `.work-scroll` 跟着隐藏 |

滚动跟随依赖真实布局，jsdom 没有布局，只能靠结构和入口验；真机上看一眼。

出包：`dist/SevenStationCore-win-x64-0.4.1.msi`（`74f17275e22d87dc…`）。

## STATUS-054：步骤上的转圈会「卡住」（2026-11-20，未发版）

用户报：最新一步的转圈动画时不时卡住。不是后端的事，也不是 CSS：**动画被重画重置了**。

原因两条，都落在过程区的增量更新上：

1. `updateLiveRow()` 每来一条事件就 `state.replaceWith(stepStateNode(entry))` —— 状态节点整个换新的，
   `.spin` 上的 `animation` 从 0° 重新开始。事件密的时候永远停在 0° 附近，看着就是不动。
2. 更狠的一条：`patchItem()` 在「这一轮开始出正文」或「换了一步」时会整轮重画，同样把动画打回原点。

改法：

- `sameState()`：状态节点内容（class / title / 文字 / 有没有在转）没变就不替换，留着老节点让它继续转。
- `spinPhase(900)`：新建转圈节点时算 `animation-delay: -<performance.now() % 900>ms`，
  把相位钉到墙上时钟。哪怕整轮被重画，新节点的角度也刚好接上，看起来是连续在转。
  侧栏的 `.session-spin` 同样处理。

出包：`dist/SevenStationCore-win-x64-0.4.1.msi`（`c7a3d71f81de3de5…`）。

## STATUS-053：对话框里冒出空灰条、空地址框（2026-11-20）

装完新版打开「添加设备」看到的两个毛病，同一个根因：**元素自己写了 `display: flex`，把 `[hidden]` 盖掉了**。

- 顶部那条空灰条 = `#deviceSummaryRow`（`.summary` 是 flex），本该在生成前隐藏。
- 空的地址下拉 = `#deviceAddressRow`（`.field-row` 是 flex），局域网没开时本该隐藏。

修法：样式里加全局兜底 `[hidden] { display: none !important; }`（这坑 AGENTS 里早写过，Control 这边漏了）。
顺手：Core 没起来时「已配对的设备」下面不再是空白，改成一行为「读不到设备列表，先确认 Seven Station Core 在运行。」

出包：`dist/SevenStationCore-win-x64-0.4.1.msi`（`01d1b0a2d71e3029…`）。

## STATUS-052：dist 只留当前版本的包（2026-11-20）

用户嫌安装时挑不清哪个是最新包。清掉 `dist/` 里的 0.4.0 三件套（msi、sha256、wixpdb），
并在两个打包脚本里加了一步：打包前把 `dist/` 里**版本号不是当前版本**的 `*-win-x64-*.msi*` 与 `.wixpdb` 删掉。
顺手补上 `wixpdb` 的覆盖删除（原来只删了 msi 与 sha256）。

验证：故意塞回 `SevenStationCore-win-x64-0.4.0.msi` 与 `SevenStation-win-x64-0.4.0.msi.sha256`，
跑一次 `build-installer-center.ps1`，两个假文件都被清掉，`dist/` 只剩 0.4.1。

## STATUS-051：点路径直接打开文件（2026-11-20，未发版）

用户要求的：路径点到文件就直接打开那个文件，别再开资源管理器把它选中。

- 桌面壳 `reveal_path`：`explorer.exe <路径>` 一句话搞定两种——目录开文件夹，文件用关联程序打开
  （原来文件走 `/select,`，只是选中）。先 `fs::metadata` 确认存在，不存在就直接报「找不到这个路径」，
  不让 explorer 自己弹框。
- Core 的兜底 `RevealPath()` 同步：`ArgumentList.Add(path)`，并删掉没用的 `isDirectory`。
- 前端链接悬停提示从「在资源管理器里打开」改成「打开这个路径」。
- 给 Pi 的说明也改口径：点路径直接打开（目录开文件夹、文件用默认程序），所以给路径要给到具体文件，
  别只给目录让人自己找。

出包：`dist/SevenStationCore-win-x64-0.4.1.msi`（`8bfe546e3fb561f0…`）、
`dist/SevenStation-win-x64-0.4.1.msi`（`91da2b0c3353a499…`）。

## STATUS-050：给 Pi 的界面说明补上「你在 Seven Station 里」（2026-11-20，未发版）

用户提的：Pi 一直以为自己在跟终端里的人对话，答话方式还是终端味。它确实不知道自己在 Seven Station 里跑。

机制本来就有：`PiSession` 启动 Pi 时用 `--append-system-prompt` 把 `Agents/pi-guidance.md` 塞进系统提示
（原来只写了「路径和网址怎么写才可点」）。这次把内容扩成三节：

- **你在哪儿、和谁说话**：Pi 是 Seven Station Core 的子进程；用户在看客户端（桌面/手机/浏览器），
  可能同时开两个客户端看同一个线程；工具调用只显示成一行步骤、输出默认折叠，所以结论要写进正文；
  没有 PTY，全屏程序、方向键、交互确认都无意义；别假设用户有键盘和大屏。
- **干活的样子**：每个命令要有明确目的（步骤摘要就是用户唯一线索），一次推进一件说得清的事。
  2026-11-20 补两条：用户可以直接贴图片/截图（当作消息里的图片给你看，不用让他再描述）；
  用户会随时插话——跑着的时候还能发消息，Core 排队等这一轮结束再交给你，也可能直接点停止打断你。
- **可点的地址与路径**：先分清「给用户照着去用的」还是「说明里提一下」——要用的（网站、服务地址、端口、目录、文件）
  一律写完整（带协议头、带端口、带盘符），客户端才认得出、才能变链接；纯说明/举例的不用刻意补全，
  但也别让半截地址看起来像要点的目标。同一个目标只写一次完整写法。

验证：本机直接起一次 Pi（`--mode rpc --append-system-prompt <新文件>`，1150 字 36 行），`get_state` 正常回
`auto/deepseek-v4.1-flash`，说明多行参数没问题。探测用的子进程按 PID 停掉，没动正式服务里的会话。

出包：`dist/SevenStationCore-win-x64-0.4.1.msi` 43.8 MB（`8b0f84568778e89d…`）。
新说明在**下一个新起的 Pi 子进程**里生效：重开对话、重启 Core、或子进程退出后再发消息都会重起子进程；
正在跑的这一轮仍是旧说明（说明是同一次子进程启动的参数，改不了已经在跑的）。

## STATUS-049：单设备令牌 + 扫码配对 + 网页版填令牌（2026-11-20，未发版）

按 Android 规划的落地顺序先做前两步（Core 侧 API、Control 的「添加设备」），顺带把网页版的令牌入口补上。

**Core**

- 新表 `devices`（`Storage/DeviceStore.cs`）：id / 名字 / 令牌 / 创建时间 / 最后在线 / 作废时间。
- 鉴权规则：`/ws` 接受**主令牌**或**任一未作废的设备令牌**；管理接口只认主令牌（设备令牌不能给自己再发一个）。
- 新接口（都要主令牌）：
  - `GET /api/addresses` —— 本机私网地址（10/8、172.16/12、192.168/16），带网卡名；
  - `GET /api/devices`、`POST /api/devices`（`{name}`）、`POST /api/devices/{id}/revoke`；
  - `GET /api/qr?data=…` —— 返回 **SVG** 二维码（QRCoder 1.6.0）。用 SVG 是为了 Control 那边不用处理二进制。
- `TokenStore` 拆出 `Provided(context)`，`Matches()` 复用。

**网页版**

- 令牌来源：地址栏 `?token=` → `localStorage`。带 `?token=` 打开时存下来并把它从地址栏抹掉（`history.replaceState`），
  免得留在浏览记录里。
- 设置页新增「访问令牌」卡片（浏览器里也有）：显示当前前 8 位、粘贴保存并重连、清除。
- 没令牌时不再装作在连：状态栏写「还没有访问令牌：去「设置」里填一个」，并自动切到设置页。
- 设置里的「访问」一行改成 本机 / 局域网，不再是写死的「只本机能连」。

**Control**

- 新增 Rust 命令 `core_api(method, path, body)`：走回环裸 HTTP + `Authorization: Bearer <token.txt>`，
  自己处理 `chunked` 兜底，不引 HTTP 客户端依赖。
- 连接卡片加一行「设备」（显示几台已配对）+ 添加设备对话框：
  名字 → 生成 → 选地址（`/api/addresses`）→ 显示可复制的地址与令牌、二维码（SVG 直接塞进 DOM）；
  下面列已配对设备，可**移除**（点了先确认一次，因为移除后那台设备要重新扫码）。
  2026-11-20 用户评这一版「不好看」，改成字段式表单（标签在上、输入框整宽）、× 关闭、
  生成后结果区在表单下面展开、设备列表带空状态与台数；顺带修好日志卡片溢出到页脚外面的问题。
  文案：不用「作废」（票据味），统一「移除」；原型里那个单独一个「改」字也删了。
  用户选定原型 **A · 生成后**（`work/proto-device.html`），据此把应用里的流程对齐：
  生成成功后表单收成一行摘要「手机 · 192.168.1.5:8787」，下面展开二维码与地址/令牌，
  主按钮由「生成令牌」换成「完成」（点它关闭并复位，下次打开又是干净的表单）。

**验证**（沙箱 Core，临时 home，只按 PID 停自己起的进程）

| 项 | 结果 |
| --- | --- |
| `/api/addresses` | 6 个私网地址（含 EasyTier 的 10.77.x、Hyper-V 的 192.168.x） |
| 创建设备 | 48 位令牌，列表只回 `8327a021…` 前缀 |
| `/api/qr` | 200，`image/svg+xml`，`:``<svg …` 开头 |
| 设备令牌连 `/ws` | ok；乱令牌 401；设备令牌调管理接口 401 |
| 移除后 | 设备令牌 401，主令牌仍然可用 |
| `/?token=<设备令牌>` | 200，页面正常 |

出包：`dist/SevenStationCore-win-x64-0.4.1.msi`（含 Control，最新 `e52e2fba…`）、`dist/SevenStation-win-x64-0.4.1.msi`（`79b55779…`）。

下一步：Android 阶段 0（Gradle 工程 + 扫码/手输 + WebView）。

## STATUS-048：过程区重排 + 展开状态不再回弹（2026-11-20，未发版）

用户报两件事：展开一条 bash 会看到两条（行头重复）；整个过程区读/写/改混在一起看着乱。原型 `work/proto-steps.html` 定稿后落地。

- **行头只画一次**：`toolCard()` 里那份 `.tool-head` 删掉，改成 `appendSections()` 只摆内容（命令 / 输出 / 改了哪几行）。
- **一行一步**：新增 `STEP_KINDS` / `STEP_ICONS`（终端、读、写、改、搜索、网页、清单、思考、兜底），
  左边图标 + 中文动词，中间一句摘要（路径只留尾巴、命令压一行），右边只有一个记号：`✓` / 转圈 / `!` / `—`；
  「完成」两个字和每行的耗时都去掉了，耗时只在展开那一步时露出。
- **同类合并**：连续同类工具折成「执行命令 ×3」，点开摊成子行，每条子行自己还能再展开。
- **手风琴**：同一块里只留一个开着的（`closeOpenItems()`）。
- **展开状态存进会话**：`session.ui = { work: Map, groups: Set, steps: Set }`；`workGroup()` 建节点时按它恢复，
  点击时回写；`onSessionState()` 重建会话时把 `previous.ui` 带过来，断线重连/重新拉状态都不回弹。
- **就地更新不再整轮重画**：`updateLiveTurn()` 匹配 `data-last-step`，展开着的那一步由 `updateLiveRow()`
  只换详情内容；合并、换种类、换步才退回整轮重画（状态在会话里，重画也还在）。
- 保留了原来「点路径在文件面板打开」的行为，移到新的摘要上；行改成可聚焦，回车/空格也能展开。

验证：把纯逻辑函数从 `app.js` 抠出来在 Node 里跑（`groupWork` / `stepSummaryText` / `stepStateNode` / `stepMeta`）——
3 条连续 bash 合并成 ×3、思考/读/改/搜索各自独立、运行中出转圈、没登记的工具回退原名 + 加号图标、种类映射 6 项全对。
视觉部分要装包后看。

出包：`dist/SevenStationCore-win-x64-0.4.1.msi` 43.7 MB（`3df37cb703bfaf13…`）。

## STATUS-047：深色模式发送键用「深底 + 亮描边」（2026-11-20，未发版）

用户报：深色下发送键的白箭头贴在浅灰底上，几乎看不见（箭头 `#ffffff`、底 `#ecedf0`，对比约 1.1:1）。
根因：`--accent` 在深色主题里是浅色 `#ecedf0`，而 `--on-accent` 只在 `:root` 里定义过 `#ffffff`，深色没覆盖。

给了三版原型（`work/proto-send-dark.html`，浅底深墨 / 深底亮描边 / 中性深灰底），用户选 **B：深底 + 亮描边**。

落地：

- 深色主题加 `--send-ring: #55595f`；`.send-btn.ready/.stop` 在 `[data-theme="dark"]` 下改成
  `background: var(--bubble)`、`color: var(--text)`、`box-shadow: inset 0 0 0 1px var(--send-ring)`。
- 深底上压暗会更看不见，悬停从 `brightness(.92)` 改成 `brightness(1.45)`。
- `.send-stop-mark` 的方块色改成 `currentColor`，深浅主题都不用另配。
- `--on-accent` 在深色下保持 `#14161a`（只剩开关旋钮用它，浅色轨道上要深色旋钮）。

出包：`dist/SevenStationCore-win-x64-0.4.1.msi` 43.7 MB（`c3af9200abb09135…`）。

## STATUS-046：正文里的地址点了不跳浏览器（2026-11-20，已修未发版）

用户报：点地址链接也不会跳浏览器，之前以为只有本地路径不行。

原因：地址是渲染成 `<a target="_blank">` 的。WebView2 里「开新窗口」要走宿主的 `NewWindowRequested`，
Tauri 壳没接这个请求，点了就什么都不发生（指针变手、看着能点，实际是空响）。本地路径没事，是因为
`.link-path` 有自己的点击处理，直接调壳的 `reveal_path`。

改法：

- 壳新增 `open_url` 命令：只认 `http://` / `https://`，用 `explorer.exe <地址>` 起系统浏览器
  （不让页面拿壳当随便起程序的入口）。登记进 `build.rs` 的 `AppManifest` 与 `capabilities/center.json`
  （`allow-open-url`）。
- 前端加 `openUrl()`，并在全局点击处理里拦截 `.md a[href]` / `.msg a[href]`：
  壳里调 `invoke('open_url')`，浏览器里退回 `window.open`，其余（`#`、锚点）不受影响。

出包：`dist/SevenStationCore-win-x64-0.4.1.msi`（`5e3f416288fb5bac…`）、
`dist/SevenStation-win-x64-0.4.1.msi`（`757101a764d1213c…`）。
**两个都要装**：开浏览器的命令在壳里，拦截逻辑在 Core 的页面上。

## STATUS-045：Pi 压缩上下文会抹掉对话历史（2026-11-20，已修未发版）

用户报：客户端里看不到在终端（TUI）里那段对话的记录。

查到的链路（全是只读证据）：

1. Pi 的会话文件有 3 条 `compaction` 记录，最后一条 `2026-11-20T02:49:24Z` = 本地 **10:49:24**。
2. Core 库里这条对话有 221 条消息，**最早一条正好是 10:49**——整段更早的历史没了。
3. 原因：每一轮结束 `PersistTurnAsync()` 拿 `get_messages` 回来，`:``SaveTurn()` 先
   `DELETE FROM messages WHERE conversation_id = $id` 再整段重插。Pi 压缩之后 `get_messages` 只回
   窗口里的消息，于是库里只剩窗口那一段，压缩点以前的全被删掉。`seq` 也跟着从 0 重新编号
   （所以早上看到的是 844，现在是 218）。
   ——顺带说明：**跟客户端还是 TUI 无关**，终端里说的话本来就只进 Pi 的会话文件，
   而库里这份是 Core 的副本；副本又被压缩重写过，所以两头都对不上。

改法（`ConversationStore`）：

- `SaveTurn()` 不再整段替换，改成 `MergeMessages()`：按「角色 + 时间戳 + toolCallId」去重后追加，
  已有的行一条都不动。压缩后 Pi 只回窗口内的消息，重复的跳过、新的接着往后排。
- 万一回来的消息比库里还早（跨了压缩点），按时间戳整段重排一次，顺序不会乱。
- `message_count` 改成写库后的真实条数，不再用 Pi 这次给的数组长度。

验证（临时控制台工程直接引用 Core 跑 `ConversationStore`，跑完删掉）：

| 步骤 | 结果 |
| --- | --- |
| 存 A,B,C | 库里 3 条 |
| 压缩后只回 C,D | 库里 4 条：A,B,C,D（C 去重、D 补上） |
| 再塞一条更早的 F | 库里 5 条：A,B,F,C,D（按时间重排） |
| `message_count` | 5 ✓ |

出包：`dist/SevenStationCore-win-x64-0.4.1.msi` 43.7 MB（`474299a30833acc4…`）。

**丢掉的那段能不能补**：能。Pi 的会话文件里全都有，按同样的去重规则并回库即可（历史时间戳更早，
走重排分支）。用户 2026-11-20 决定：不补，那段不重要。

## STATUS-044：卡住的「运行中」、停止卡 120 秒、重连后不出状态，三处一起修（2026-11-20，未发版）

按 STATUS-043 的结论动手：

- **没跑完的步骤不再假装在跑**：`CenterHub.MarkInterruptedSteps()` 在发 `session_state` 前，
  对「有 `toolCall` 没 `toolResult`」的块补 `interrupted: true`（只在没有在跑的回合上做）。
  前端 `stepRunning()` / `stepStatusText()` 统一判断，被中断的显示「已中断」、灰空心点（`.step-dot.is-aborted`），
  不再一直转「运行中」。卡片状态点也把中断当错误色。
- **重连后重新要一遍状态**：`connect()` 里 socket 打开时，如果正看着某条对话，补发一次
  `open_conversation`；以前只发 `list_conversations`，线程就停在上次断开前的样子。
- **停止不再等 120 秒**：`abort` 单独走 `AbortAsync()`，`SendAsync` 超时 5 秒；
  超时就把子进程收掉、`SetStreaming(false)`、发一条 notice 再补 `session_state`。
  `EnsureLive` 靠 `Session.IsRunning` 判断，收掉之后下次发消息会重新起子进程。
- **关闭有总时限**：`ApplicationStopping` 里 `ShutdownAsync().Wait(10s)`，超时就先退出，不陪 SCM 耗。
- 验证（沙箱 Core，临时 home + 8909 端口，只按 PID 停自己起的进程）：
  往临时库塞「一条有结果、一条没结果」的消息 → `open_conversation` 回来
  `call-done interrupted=false`、`call-open interrupted=true`，`isStreaming=false` ✓。
- 出包：`dist/SevenStationCore-win-x64-0.4.1.msi` 43.7 MB（`c0fbac0de01de2b4…`）。

**踩坑（记进 AGENTS.md）**：测试脚本里 `taskkill /F /IM SevenStation.Core.exe` 按镜像名匹配，
会把用户正在用的正式服务一起杀掉，一小时内栽了两次，用户只好退回终端用 pi。
以后只按 PID 停自己 spawn 的进程。另外 `wix extension add WixToolset.Util.wixext/5.0.2`
**不带 `-g` 会返回 0 但什么都没装**，打包就报 WIX0144。

## STATUS-043：查到「断开后状态自相矛盾 / 停止卡住 / 看着像重连失败」的链路（2026-11-20，只调查未改代码）

用户现象：Core 服务停了 → 手动启动 → 客户端「已连接」但任务状态不明 → 点「停止」一直转 →
关掉客户端重开，线框里还挂着一条「运行中」。

证据（生产日志 + 对话库，只读）：

1. `2026-11-20 10:47:00.750 对话 c-426013b16dfa 起子进程 …` 之后，下一条是
   `2026-11-20 11:01:30.975 启动（Windows 服务）`，**中间没有「停止」行**——进程是被硬杀掉/超时终结的，
   回合没走完。同一段 `01:40:08 停止` 之后还继续服务了 30 秒（`open_conversation 失败 :: InvalidOperationException:
   ExecuteReader can only be called when the store…`），说明关闭时连接没断、宿主吊着——已在 `c86fc9e` 修掉。
2. 对话库 `messages` 最后一条（seq 844）是 `{"type":"toolCall","id":"call_00_ET_8Tlf8…","name":"bash"}`，
   **没有对应的 toolResult**。
3. `app.js` 里步骤行是 `const running = entry.kind === 'tool' && !entry.block.done;`（约 1224 行），
   没有结果的 tool 块永远画成「运行中」；而侧栏转圈看的是 Core 的 `conversation.working`，
   新进程里 `_live` 是空的 → 绿点。于是同一条对话「侧栏不转、线框转」，重启 Core、重开客户端都不会变——
   这个状态在 `messages.payload` 里，不在内存里。
4. 「停止」卡住：`abort` 走 `SimpleAsync → live.Session.SendAsync(..., TimeSpan.FromSeconds(120))`
   （`CenterHub.cs:2080`），子进程不回应就干等 **120 秒**，界面上就是一直转。

关于「重装后不自动重连」：前端 `connect()` 的 `close` 处理器是无限退避重试（1s→2s→…→15s 封顶），
令牌也不会因重启而变（`read_center`：`center.json` → `token.txt`，`token.txt` 只在缺失时生成）。
所以更可能是旧 Core 关闭时吊住 30 秒占着 8787，新 Core 起不来/绑不上，页面确实连不上；
叠加第 3 条那个卡住的「运行中」，看起来就像「没重连成功」。**推测，验证方式**：升级前让 Control 先等
`sc query` 到 STOPPED 再放行安装（现在已经 45 秒），或升级后查日志里有没有新的「启动」行。

要改的话四处（还没动手）：

- 打开对话/启动 Core 时，把「有 toolCall 没 toolResult」的尾巴标成中断，界面显示「已中断」而不是「运行中」。
- `session_state`/`open_conversation` 报 `streaming=false` 时，前端把本地 `session.streaming` 清掉。
- `abort` 单独给短超时（5 秒），失败就明确提示，别跟着 120 秒通用超时转。
- 关闭流程：断 WS（已做）+ 子进程退出上限（已有 8 秒），再给整体关闭一个总时限。

## STATUS-042：服务停不下来 → 重启超时 → 服务留在停止状态（2026-11-20，未发版）

- 用户报：重新探测仍提示找不到 Pi；手动改、重新探测、失败回填，三种情况都不会把服务拉起来。
- 查到的因果链（生产日志 + `%LOCALAPPDATA%\SevenStation.Control\control.log`）：
  1. `2026-11-20 10:02:55 Seven Station Core 停止` 之后，进程**又活了 30 秒**，期间客户端还在连、还在报
     SQLite 已释放的错——宿主在等 WebSocket 收尾。
  2. `CenterHub.ShutdownAsync()` 根本不断开连接，Kestrel 关闭要等连接结束，默认超时 30 秒才强断。
  3. Control 的 `restart()` 里 `wait_for(false)` 只等 20 秒（40×500ms），超时就 `?` 直接返回，
     **`sc start` 从来没发出去**，服务就这么留在「已停止」。
  4. 服务没起来 → Core 不会重新探测 → UI 看到 `piReady=false` → 「找不到 Pi」。三个现象其实是同一个原因。
- Core 改法：`CenterConnection.Abort()`（`Interlocked` 置位 + `WebSocket.Abort()`），
  `ShutdownAsync()` 先把所有连接 Abort 掉再收尾。
- Control 改法：停止等待放宽到 90×500ms（45 秒），而且**停不下来不再提前返回**，继续 `sc start`
  让真正的错误暴露出来；启动等待 60×500ms。UI 上如果发现服务没起来，直接提示
  「服务没起来，点上面的『启动』把它拉起来」，而不是含糊地说没找到 Pi。
- 实测（沙箱服务 `SevenStationCore-Sandbox`，自己的数据目录与端口，不碰生产）：
  - 挂着客户端时 `sc stop` → **603 ms** 变 STOPPED（改之前 30 秒起步）。
  - 同一沙箱上跑 `sevenstation-control.exe --do pi ""`（清空 + 重启）→ 整段 **703 ms**，结束后服务 RUNNING，
    Core 日志 `找到 Pi：C:\Users\7inaBranford\.pi\agent`，`settings.json` 回填正确。
  - 测完已删掉沙箱服务与临时目录。
- 出包：`dist/SevenStationCore-win-x64-0.4.1.msi` 43.7 MB（`e2a11355a8e4cdf4…`）。

## STATUS-041：深色模式下一堆写死的浅色底（2026-11-20，未发版）

- 现象：深色模式下正文里的表格、代码块、行内代码亮得刺眼，表头和白底行里的浅灰字几乎看不见。
- 原因：这些样式写死了浅色值，没走主题变量——
  `.md code` `#f3f3f5`/`#e8e8ee`、`.md pre` `#f7f7f9`、`.md tbody tr:nth-child(even)` `#fbfbfc`、
  `.think` `#fbfbfc`、`.tool-body` `#fafafb`、`.table-wrap thead th` `#f7f7f9`、`.log-tail`、
  `.step-detail pre`、`.dir-where`、`.option`、`.badge-soft`、`.dir-row:hover`、`.files-row:hover`、
  `.completion-item.is-active`、`.new-thread:hover`、`.pill-select:hover`、加载转圈的边框色。
  文字色也有两处硬编码：`.md a` 的 `#2f54c9`（深色下深蓝几乎看不见）、`.conn.ok` 的 `#1f7a4d`。
- 改法：全部换成主题变量（`var(--panel)` / `var(--active)` / `var(--border-strong)` / `var(--green)` /
  `color-mix(in oklab, var(--text) 4%, transparent)` 这类）。新增 `--link` 令牌：浅色 `#2f54c9`，深色 `#7ea6ff`。
- 顺手修掉一个一直没生效的东西：`toolCard` 里状态点是按 `state ok/err/running` 这类 **class** 设的，
  样式表里却只写了 `[data-state="ok"]` 选择器，所以那个点一直是透明的。补上 `.state.ok/.err/.running`。
- 出包：`dist/SevenStationCore-win-x64-0.4.1.msi` 43.7 MB（`293df8289abe421a…`）。
- 未验证：深色主题的实际观感（截不了 WebView2 的图），需要用户看一眼。

## STATUS-040：Control 里改 Pi 目录，打一半字被清掉（2026-11-20，未发版）

- 现象：点「更改」进入输入态，输到一半输入框就不能输了，而「保存 / 取消」还杵在原地。
- 原因：Control 每 3 秒 `publish()` 一次（`main.rs` 的 poller），页面收到 `state` 就整份 `render()`，
  里面那行 `el('piDir').textContent = ...` 直接把单元格的子节点换掉——输入框连同上半截字一起没了；
  而按钮是独立元素、只切了 `hidden`，所以还留着。3 秒一次，正好是「改一半就断」。
- 改法：输入态（`el('piInput')` 存在）时不碰 Pi 那一行；`applyPiDir()` 等待期间另立 `piBusy` 标志，
  免得「正在重启…」那行每 3 秒被推送刷回「还没配」。
- 出包：`dist/SevenStationCore-win-x64-0.4.1.msi` 43.7 MB（`9a0c71f923a10d87…`）。

## STATUS-039：只认了一种 Pi 装法——npm 装法现在也认（2026-11-20，未发版）

- 用户贴的截图摊牌了：他那台 Pi 是 **npm 版**，目录是
  `C:\Users\wakab\AppData\Local\pi-node\current`（`pi` / `pi.cmd` / `pi.ps1` +
  `node_modules\@earendil-works\pi-coding-agent\dist\bundle\cli.js`），数据在 `C:\Users\wakab\.pi`。
  而 Seven Station Core 只认官方安装包那种布局（`<家>\.pi\agent\bin\pi-launcher.js`），于是判定成「没有 Pi」。
  `pi-launcher.js` 确实是 Pi 自己的一部分（本机 `<家>\.pi\agent\bin\` 里就有），只是 npm 装法没有它。
- Core 改法：
  - `PiLocator.ResolveLaunchScript()`：先找 `bin\pi-launcher.js`，没有再读
    `node_modules\@earendil-works\pi-coding-agent\package.json` 的 `bin.pi`（回退 `dist/bundle/cli.js`、`dist/cli.js`）。
    `LauncherPath`、`EnsureInstalled`、`--help` 探测、`PiSession` 起子进程全都走它。
  - `IsPiDirectory()` 取代原来写死的 `File.Exists(bin/pi-launcher.js)`，探测与校验都用它。
  - 探测位置补 `<家>\AppData\Local\pi-node\current`（每个用户档案都看）；`ResolveNode` 补「Pi 目录旁边的 node.exe」。
  - 会话目录：官方装法 `<家>\.pi\agent\sessions`，npm 装法 `<家>\.pi\sessions`，`PiLocator.SessionsDirectory()` 挑存在的那个；
    `PiSessionLibrary.Root` 与 `PiAgent` 的「会话目录」统一用它。`HomeOf()` 也能从 npm 目录反推家目录。
- Control 同步：`pi_entry()` 两种入口都认，「重新探测」「更改」不再把 npm 装法当成无效目录；
  `derive_home()` 支持 `<家>\AppData\Local\pi-node\current`。
- 实测：造一份 npm 布局（package.json + dist/bundle/cli.js）→ Core 用 `PI_AGENT_DIR` 指过去，
  `settings.json` 里 `Agents.pi.Directory` 就写成了那个目录；Control `--do pi <npm 目录>` 退出码 0，
  随便指个 `E:/tmp` 仍然退出码 4。
- 出包：`dist/SevenStationCore-win-x64-0.4.1.msi` 43.7 MB（`90bb9663c0071acc…`）。
- 未验证：真机上 npm 版 Pi 能不能正常起会话（要用户那台才能试）。

## STATUS-038：Control 改 Pi 目录的四个毛病（2026-11-20，未发版）

用户报「点了重新探测反而把已有的路径弄没了，明明就是常规的 `C:\Users\7inaBranford\.pi\agent`」。

- **这条链路本身是通的**（本机按服务账户复现整条流程）：
  `sevenstation-control.exe --do pi ""` → `settings.json` 的 `Agents.pi.Directory` 变空、`Listen` 保留；
  再起 Core → 日志 `找到 Pi：C:\Users\7inaBranford\.pi\agent`、`配置里缺的 Agent 已补上`，
  文件回填正确。用户那台当时为什么没找到，日志里没有 `找到 Pi`，复现不出来。
- 但顺着查发现四个真问题，都修了：
  1. **读完状态太早**：`invoke('set_pi_dir')` 之后立刻 `read_state`，服务还没起来就读，
     于是显示「还没配」——人会以为探测失败。改成轮询最多 15 秒，等到 `piReady` 为止。
  2. **探测失败会丢原值**：现在记住改之前的路径，探测不出来就自动填回去并告知。
  3. **写配置会抹掉整份**：`write_pi_dir` 原来读失败就从空对象开始写，能把 `Listen` 等一起抹了。
     现在「读不懂就拒绝写」（实测：坏 JSON → 退出码 4、文件一字未动）。
  4. **编辑态太脆**：`input` 的 `blur` 直接取消编辑，粘贴时一失焦刚贴的就没，回车也落空。
     去掉 blur 取消，改成显式「保存 / 取消」按钮（改变/重新探测两个按钮在编辑态隐藏），
     键盘仍然支持 Enter 保存、Esc 取消。
- 出包：`dist/SevenStationCore-win-x64-0.4.1.msi` 43.7 MB（`5166c07da24883bc…`）。

## STATUS-037：点路径没反应——服务开不出用户桌面的窗口（2026-11-20，未发版）

- 现象：装了服务版之后，正文里点可点路径，资源管理器不弹。
- 原因：`reveal_path` 由 Seven Station Core 执行，而 Core 是 Windows 服务，`Process.Start("explorer.exe")`
  落在**会话 0**，用户桌面永远不会出现窗口；`Process.Start` 不报错，所以界面既没提示也没动作。
  生产日志里没有「打开路径失败」，本机 `Get-Process explorer` 也只有会话 1 的那一个——都对得上。
- 改法：让壳去开。桌面客户端新增 `reveal_path` 命令（`src/SevenStation.Desktop/src/main.rs`），
  `build.rs` 的 `AppManifest` 与 `capabilities/center.json` 同步登记（`allow-reveal-path`，
  已确认生成在 `gen/schemas/acl-manifests.json`）。页面里 `revealPath()` 优先调壳，
  壳不认账（浏览器、手机）才退回 Core——那条路至少会回一句「找不到这个路径」。
- 连带：**这次两个包都得装**。核心逻辑在 Core 的 wwwroot，新命令在客户端壳里，缺一个都点不开。
- 出包：Core `34e3fee99838b52e…`（43.7 MB）、客户端 `afcae29c390bf0c6…`（3660 KB）。
- 未验证：真实点击是否弹出资源管理器（这台机器的会话 0 无法验证，只能由用户在桌面点一次）。

## STATUS-036：工作过程只留最新一条但能翻出来，细节改成看得懂的写法（2026-11-20，未发版）

- **翻不出已完成步骤**：`workGroup` 里 `work.slice(-1)` 是「只画最新一条」，画完就没了——展开/收起只能操作整组，
  前面完成的步骤根本不在 DOM 里。现在会全部画出来：干活时最新那条直接摆在正文，
  其余的收进「前 N 步已完成」的折子里（`work-more` / `work-earlier`），点一下就展开，再点收起。
  跑完之后整组照旧按状态折叠。
- **就地更新认错行**：`updateLiveTurn` 原来取 `.work-body .step` 的第一个，加了折子之后可能抓到折子里的旧行。
  改成只认 `.work-body` 的直接子节点、按 `data-step`（工具调用 id）比对；对不上就整轮重画，
  对上才就地改文字。
- **细节全是原始 JSON**：`toolCard` 以前把 `args` 原样 `JSON.stringify` 加整段输出倒进 `<pre>`。
  现在按工具给分段（`toolSections`）：`read` 给文件 + 行范围 + 内容，`bash` 给命令 + 输出，
  `edit/multi_edit` 给「原来 / 换成」两条（红底 / 绿底），`write` 给写入 + 内容，
  `web_search` / `fetch_content` / `grep` / `glob` 各给对应的字段，其余退回参数 JSON。
  输出超过 80 行就掐头 60、留尾 20，中间标「…省略 N 行…」；路径用 `shortenPath` 相对当前工作区显示，
  点一下能在文件面板里打开。
- 加工放在前端（`wwwroot/app.js`）而不是 Core：事件里该有的字段都有，加工只是排版；
  前端改了两端（桌面与手机共用一份 wwwroot）同时生效，也不用动库里的历史 payload。
- 验证：`shortenPath` / `trimOutput` / `toolSections` 用 node 逐类跑过（read 带 limit、read 长文件、
  bash、edit、write、未知工具出错），分段与截断都对；界面实际观感没法在这台机器上截图。
- 出包：`dist/SevenStationCore-win-x64-0.4.1.msi` 43.7 MB（`0a01ea231366fd88…`）。

## STATUS-035：追加输入改为「回合边界」送出，不再等整轮结束（2026-11-20，未发版）

- 用户报的现象属实：`DeliverQueuedAsync` 只在 `agent_settled` 里调用，也就是整轮任务彻底结束后才把
  排队的第一条送出去，剩下的还要再等一轮——一个跑五分钟的任务，追加的话要等五分钟才生效。
- 改法：在 `turn_end`（模型这一轮回答 + 它的工具调用结束）就把队首那条交给 Pi，带
  `streamingBehavior: "steer"`，Pi 会在下一次调模型前采用它。`agent_settled` 那条保留，作为兜底
  （整轮结束后还有剩的就当新一轮起点）。一次仍然只送一条。
- 停止保护：新增 `Live.StopRequested`（`abort` 时置位、`agent_settled` 清掉），按过停止就不再往 Pi 塞，
  排队的留在面板里由用户自己决定。只在 `live.Streaming` 时送，避免空闲时带 steer 出错。
- 队列仍然由 Seven Station Core 自己持有，所以「编辑」照旧可用：条目在 panel 里的时候能改，
  被回合边界送出去之后就改不了了——和 Pi TUI 里 alt+Q 的可用窗口一致。删除/清空也照旧。
- 实测（临时实例 8899，多步任务 + 中途追加）：
  `6.6s` 入队（queue_state=1）→ `9.8s` 队空（已在回合边界送出）→ `10.1s` 追加的话落地 → `16.5s` 整轮结束。
  日志里没有「送出排队消息失败」。
- 出包：`dist/SevenStationCore-win-x64-0.4.1.msi` 43.7 MB（`e35ea0b156b69a8c…`）。

## STATUS-034：Control 改 Pi 目录被 ACL 挡了 + 待发图片挪到空隙里（2026-11-19，未发版）

- **`Command set_pi_dir not allowed by ACL`**：用户点的是「重新探测」（空路径 = 清掉后让 Core 重找），
  与「更改」走的是同一条命令，ACL 一挡两个按钮都动不了。新增壳命令要登记两处，我只做了一处。
  `src/SevenStation.Control/build.rs` 的 `AppManifest::commands` 补 `"set_pi_dir"`，
  `capabilities/control.json` 的 `permissions` 补 `allow-set-pi-dir`。
  核对 `gen/schemas/acl-manifests.json` 里已经出现 `allow-set-pi-dir`，权限这次真的生成了。
  （桌面客户端那边一直是这么要求的，AGENTS.md 里也记着「新增壳命令要在 build.rs 登记」，这次漏的是能力表。）
- **粘贴图片把正文顶上去**：`.attachments` 原本是 `.composer` 里的普通流元素，多一行就把上面正文区挤下去。
  现在和提示合并成一个 `.composer-dock`（`position: absolute; bottom: 100%`，容器 `pointer-events: none`，
  只有 `.attachments` 打开点击），两者都不参与布局，正文区纹丝不动。
- **那个叉太丑**：原来是个默认样式的 `<button>×</button>`，浏览器给它画了边框。
  改成 20px 圆形按钮 + 11px 的 SVG 叉（`stroke-width 1.4`），平时只有淡淡的叉，悬停铺一层 `--border`。
  文件名超长时按 260px 封顶、省略号收尾，留 `title` 看全名；缩略图 22px 圆角 5px；
  底色从写死的 `#f7f7f9` 换成 `var(--panel)`，深色主题不会再冒出白块。
- 出包：`dist/SevenStationCore-win-x64-0.4.1.msi` 43.7 MB（`7672200fcbacbb74…`）。
- 未验证：界面观感（叉的样子、图片条浮在空隙里的实际位置）没法在这台机器上截图，需要人眼确认。

## STATUS-033：安装时自动收掉在跑的程序（2026-11-19，未发版）

- 只靠 `util:CloseApplication` 不行：它发的是关闭消息，而 Control 收到关闭请求是 `prevent_close` + 缩回托盘
  （`src/SevenStation.Control/src/main.rs:232`），进程还在、exe 继续被占着，装完还是旧程序。
  便携方式跑的 Core 更是没人管。
- 改成 taskkill：`WixQuietExec`（Util 扩展）执行
  `taskkill /F /T /IM SevenStation.Control.exe /IM SevenStation.Core.exe`（客户端包只有 `/IM SevenStation.exe`）。
  `/T` 连 Pi 子进程与 WebView2 的浏览器进程一起带走，不留孤儿。
- 装与卸各一条：`KillRunningOnInstall` 在 `InstallFiles` 前、「`KillRunningOnRemove`」在 `RemoveFiles` 前。
  服务仍然由 `ServiceControl` 先停（`StopServices`=1900 早于 3999）。
- 踩到两条 WiX 规矩：`BinaryRef` 不是元素（`WIX0005`），扩展的 CA 二进制直接用
  `BinaryRef="Wix4UtilCA_X64"` 属性引用即可；同一个 Action 在序列里只能出现一次（`WIX0091`），
  所以装/卸各建一条 CA。CA 用 `Execute="immediate"`——WixQuietExec 靠与 CA 同名的 Property 取命令，
  deferred 方式拿不到。
- 核对 MSI（`CustomAction` / `InstallExecuteSequence` 两张表）：类型 65（immediate）、
  3999 < 4000、3499 < 3500，命令串与预期一致；两个包都通过。
- 出包：Core `c26414fcf6445af…`（43.7 MB）、客户端 `58c23878860d0596…`（3660 KB）。
- 未真机验证：装的时候真的把托盘里的 Control 杀掉这件事，得在别人的机器上装一次才知道。

## STATUS-032：可点位置双管齐下——渲染器兼容 + 给 Pi 的写法约定（2026-11-19，未发版）

- 渲染器（`wwwroot/app.js` 的 `decorateLinks`）：
  - 行内代码（反引号）里的路径也做成链接；只跳过 `a` 与代码块 `pre`。模型爱把路径包进反引号，这条解决了一大半。
  - 新增引号包裹的路径：`"E:\My Files\notes.md"` 整段识别，引号本身不进链接，也不会被句末标点裁剪。
  - 裸路径不再吞中文标点（`，。；：！？、（）【】《》「」『』`），否则「E:\a\b，然后」整句都成了链接。
  - 验证（node 逐条跑）：裸路径、带空格引号路径、反引号路径、UNC、网址带句号、中文逗号结尾、无路径的普通文字，七种输入结果都对。
- 给 Pi 的写法约定：新增 `src/SevenStation.Core/Agents/pi-guidance.md`（随程序集输出），
  `PiSession.Start` 用 `--append-system-prompt <内容>` 注入。Pi 的这个参数只吃文本，所以 Core 自己读文件再传。
- 兼容兜底：`PiLocator.SupportsAppendSystemPrompt` 先跑一次 `node <agent>\bin\pi-launcher.js --help`
  看有没有这个参数（老版本遇到不认识的参数会直接退出，不能让聊天整个挂掉），结果按进程缓存。
- 实测：
  - 子进程命令行里出现 `--append-system-prompt`（父进程是测试实例）→ `injected=YES`。
  - 问「把这两个文件的完整路径发给我」，回复就是裸绝对路径 + 裸网址，没有反引号也没有相对路径。
- 出包：`dist/SevenStationCore-win-x64-0.4.1.msi` 43.7 MB，SHA-256 `a103b25e6d5d4f26679926011a17ae1730a7dbea84dd8b020fca251b8febdeac`。
- 界面观感（链接在反引号里的样子）还没人眼确认过。

## STATUS-031：服务的 Pi 探测补上用户变量与任意盘用户档案（2026-11-19，未发版）

- 用户反馈：他们机器上 `pi` 直接能跑（Pi 装在 PATH 上），Core 却报「还没有配置 Pi」。
  原因有两层，都是因为 Seven Station Core 跑在 **LocalSystem** 下：
  1. `Environment.GetEnvironmentVariable("PI_AGENT_DIR")` 只拿到**机器级**变量，用户在「环境变量」
     对话框里设的是 `HKEY_USERS\<SID>\Environment`（用户级），服务账户根本看不到。
  2. 用户档案扫描写死了 `C:\Users\*`，家目录在别的盘或自定义路径的用户直接漏掉。
- 改法（`CoreSettings`）：
  - 新增 `UserEnvironmentPiDirectories()`：遍历 `HKEY_USERS\<SID>\Environment` 读 `PI_AGENT_DIR`，
    支持 `%VAR%` 展开；hive 没挂载（用户未登录）时跳过。
  - 新增 `UserHomes()`：从 `HKLM\...\ProfileList\<SID>\ProfileImagePath` 取全部用户家目录（任意盘、任意路径），
    再补 `C:\Users\*` 兜底；跳过 `systemprofile` 与 `Default`。
  - `ProfileCandidates()` 改用 `UserHomes()`。
  - 程序集级 `[assembly: SupportedOSPlatform("windows")]`（读注册表、跑服务本来就只对 Windows 成立），
    消掉 CA1416；`Microsoft.Win32.Registry` 包引用不需要，net10.0 自带。
- 实测：把 `PI_AGENT_DIR=E:\tmp\fake-pi` 写进用户级注册表（服务账户读不到的位置），
  冷启动一个临时实例，`settings.json` 的 `Agents.pi.Directory` 就是 `E:\tmp\fake-pi`——这条路径以前必然漏。
  测完已删除该注册表值、清掉临时目录。
- 出包：`dist/SevenStationCore-win-x64-0.4.1.msi` 已含本次改动（43.7 MB）。

## STATUS-030：Seven Station Control 里能改 Pi 安装目录了（2026-11-19，未发版）

- 起因：另一个用户装完之后 `list_models` 一直报「还没有配置 Pi」。Core 的自动探测只扫
  `C:\Users\*\.pi\agent\bin\pi-launcher.js`，Pi 装在别处（或没装在系统盘家目录）就找不到。
- Control 的「连接」区加了一行 **Pi 安装目录**：显示当前配置（读 `settings.json` 的 `Agents.pi.Directory`），
  不可用会显示一行提示；「更改」就地变输入框（Enter 存、Esc 取消），「重新探测」把目录清空、重启服务让 Core 重新找。
- Rust：`Snapshot` 加 `pi_directory` / `pi_ready`；`set_pi_dir()` 先校验 `bin/pi-launcher.js` 存在，
  再走提权写配置（`--do pi <path>`）；`write_pi_dir()` 改 `Agents.pi` 只动 `Directory`/`Home`，
  `Node` 等其它键保持不变，`<用户>\.pi\agent` 这种标准位置顺手推出家目录；写完重启服务。
- 校验在提权入口里也做了一遍，绕不过去。实测三种情况都对：`E:/tmp` → 退出码 4 且配置不动；
  清空 → `Directory` 变空、`Home` 保留；设好 → `Directory`/`Home` 正确、`Node` 原样保留。
- 出包：`dist/SevenStationCore-win-x64-0.4.1.msi` 已含新版 Control。界面观感需要人眼确认。

## STATUS-029：安装包的版本倒退已修（2026-11-19，未发版）

- `scripts/build-installer-center.ps1`：FileVersion 改成 `0.<年>.<月日>.<时分>`（如 `0.26.1119.2211`）——
  四段各 ≤ 65535、随构建单调递增，且一定大于历史上的 `0.4.39632.0`。不再取模，不会回绕。
- 两个 wxs 都加了 `util:CloseApplication`（挂在 `<Package>` 下，父元素只能是 Package/Module/Fragment）：
  升级前先关掉在跑的 `SevenStation.Core.exe` / `SevenStation.exe`。两个构建脚本都加了
  `-ext WixToolset.Util.wixext`，该扩展已装到 wix 的全局扩展目录。
- 已核对（由脚本重建的两个 0.4.1 MSI）：`Wix4CloseApplication` 表里分别有
  `CloseCore → SevenStation.Core.exe`、`CloseClient → SevenStation.exe`；Core 的 exe 版本
  `0.26.1119.2211`、客户端 `0.4.1.0`。服务那侧本来就有 `Stop="both" Wait="yes"`，占用这条路是通的。
- **没发版**：`<Version>` 仍是 0.4.1，没打新标签。`dist/` 里的 0.4.1 安装包已经是打了补丁的版本，
  与线上已发布的 0.4.1 资产字节不同，下次发版直接用。
- 未验证：拿 0.4.0 真装一次再升级到现在这个包（要重装旧版本，没做）。

## STATUS-028：0.4.1 升级把 Core.exe 装丢了（2026-11-19）

- 现象：用户在自己机器上装 0.4.1 的 Core MSI，安装报成功、ARP 显示 0.4.1，但
  `C:\Program Files\SevenStation Core\SevenStation.Core.exe` 不存在、`SevenStationCore` 服务也没注册；
  Seven Station Control 起成便携模式，弹「没找到 SevenStation.Core.exe」。
- 根因（用户先停了服务，排除占用）：**FileVersion 倒退了**。构建脚本用「UTC 秒数 % 60000」当第三段，
  0.4.0 出过 `0.4.39632.0`，0.4.1 回绕成 `0.4.11411.0`。两个 MSI 里 `CoreExecutable` 组件 GUID 相同
  （`{86036D2D-…}`），Windows Installer 见到目标位置是「更高版本」就跳过替换，组件却记成已安装，
  旧的卸载再把文件删掉 —— 最后 exe 与服务注册（挂在同一组件上）一起没了。
  其余文件没事：DLL 的 AssemblyVersion 是 0.4.1（更新），`wwwroot`/`json` 无版本号按内容比对。
- 处理：`msiexec /fa {976887C6-70AC-4EE9-9EA4-2174D2F41D72} /qn` 修复安装，文件与服务都回来了，
  `127.0.0.1:8787` 返回 200。
- 待修（0.4.2）：在 MSI 里用 `util:CloseApplication` 在 InstallFiles 之前关掉正在跑的
  `SevenStation.Core.exe` / `SevenStation.exe`，并给 WiX 加 `WixToolset.Util.wixext`；
  升级前先停服务这条写进发布说明的升级注意事项。
- 影响面：所有从 0.4.0 升级的机器都会碰到（服务默认常驻），不是个例。

## STATUS-027：0.4.1 发布（2026-11-19）

- 版本号三处改到 `0.4.1`（Core csproj、两个 Cargo.toml、两个 tauri.conf.json），
  发布说明 `docs/release-notes/v0.4.1.md` 过门禁（40 行、分类、链接到 `v0.4.1` 下的 STATUS）。
- 出包：`SevenStationCore-win-x64-0.4.1.msi`（43.3 MB，SHA-256 `54f96072…df7736`）与
  `SevenStation-win-x64-0.4.1.msi`（3.2 MB，SHA-256 `b6d07af3…65e53e9a`），MSI 里 ProductVersion 都是 0.4.1。
  构建信息表在 `build/release/v0.4.1.md`，源码提交 `e77e04e`。
- `main` 与标签 `v0.4.1` 用 SSH 推；Release 由用户在自己会话里执行 `gh release create` 建好。
  核对：标题 `v0.4.1`、非草稿、四个资产（两个 MSI + 两个 .sha256）无显示标签、字节数与本地一致；
  把两个包下载回来算 SHA-256，与本地逐字节一致；正文与 `build/release/v0.4.1.md` 完全相同（40 行，含构建信息表）。
- `gh` 这次踩到：新版 gh 把 token 存进 Windows 凭据管理器，`hosts.yml` 里只剩用户名，
  所以以 SYSTEM 身份（本会话）跑 `gh` 永远 invalid；发布命令要让用户在自己的会话里跑。
- 构建环境的两个坑：`dotnet publish` 卡在还原是 MSBuild server 的问题，设
  `DOTNET_CLI_DO_NOT_USE_MSBUILD_SERVER=1` 后 48 秒过；WiX 的 UI 扩展按系统账户档案找，
  `%USERPROFILE%` 覆盖无效，扩展要复制到 `C:\Windows\system32\config\systemprofile\.wix\extensions`。
- 没做真机安装/升级测试（生产环境隔离：不许覆盖用户正在用的 0.4.0）。

## STATUS-026：进度类操作一条通知到底（2026-11-19）

- 用户定的规则：一秒钟内完不成的操作，用**同一条**通知从「进行中（转圈）」翻成结果，
  不要开始弹一条、结束再弹一条；一次性提示（如模型回退）几秒后自己消失就行。
- 压缩：点按钮先挂一条「正在压缩上下文」+ 转圈，`compaction_end` 时同一条改成「上下文已压缩」
  （3.2 秒后消失）；Pi 自动触发的压缩没点过按钮也会补上这条。120 秒没结束就改成「压缩好像没结束」。
- 停止：`requestStop()` 挂一条「正在停止」+ 转圈，`agent_settled` 回来按 `event.aborted` 翻成
  「已停止」或「本轮已结束」；15 秒没回音提示「还没停下来，可以再点一次」。进程退出也收尾。
- 实现：`statusToast()` 返回可 `update()/remove()` 的句柄，样式 `.toast.is-busy` + `.toast-spin`。
- 动画：进场往上冒（`rise`）；退场分两段——先整块淡出下沉 150ms（文字和框一起走），
  透明后再把高度收成 0（120ms，这时看不见框，只有后面的卡片平滑上移）；
  换文案时新字淡入、卡片高度按新旧差值 200ms 过渡，变长变短都不跳。
- 未验证：动画观感（需要在界面里点一次压缩或停止看那张卡片翻面与收起）。
## STATUS-025：通知挪进正文与输入框之间的留白（2026-11-19）

- 用户定的界面规则：那块留白平时没信息，瞬时的通知就该放这儿，不要浮在右下角挡内容。
- `#toasts` 从根容器挪进 `.composer`（第一个子元素），`.toasts` 改成
  `position:absolute; bottom:100%; left/right:24px`，贴住输入区上沿、只向上叠，绝对定位所以不顶动布局。
- 样式从深色药丸改成浅色卡片（边框 + 10% 底色），warning / error 用边框颜色区分；
  `pointer-events:none`，通知不吃点击。
- 未验证：观感（需要在界面里触发一条通知看一眼）。

## 待办：批三的约定（2026-11-19 用户定）

新对话沿用上次的模型与思考等级：**全局一份**（不按工作区分）、只记**手动切换**、
继承的模型不在清单里时**弹一条简短通知**（不用详细）。还没写代码。

## STATUS-024：发送状态三态与正文里的地址路径（2026-11-19）

- **发送状态**：气泡左边一个 14px 小圈，`sending` 转、送达淡出、失败变红圆底感叹号（挖空）。
  失败时点它弹小面板：取消 / 删除这条 / 重新发送（重发沿用原文与图片，圈转回去再发一次）。
  成功后不撤气泡、不闪一下——回显那条就地换成正牌消息，只把圈淡掉。失败时气泡不再描红边（用户去掉的）。
  回显条目本来就在 `session.items` 里，`turnsOf()` 会画；**别再额外补画一遍**（踩过：气泡变两条）。
  只有从 `raw` 重建 items 的地方（`onOlderMessages`）要接回还没确认的那些。
- **地址与路径可点**：`renderMarkdown()` 外面包了 `decorateLinks()`，正文里的 `http(s)://`、
  `C:\...`、`\\server\share` 会变成链接（跳过 `a`/`code`/`pre`）。网址走新窗口打开；
  绝对路径发 WS `reveal_path`，Core 用 `explorer.exe`（目录直接开、文件用 `/select,`）打开，
  打不开回 `notice` 轻提示。
- 演示开关：`SEVENSTATION_DEBUG_FAIL_PROMPT=1` 时每句话都当场失败，用来看红圈。
- 验证：`node --check` 通过、构建 0 错误、正则单测（URL/盘符/UNC/句末标点/括号）通过；
  `reveal_path` 打不存在的路径回 `notice: warning 找不到这个路径`。用户在测试实例上确认：
  首发的气泡只有一个、红圈点的面板「重新发送」「删除这条」都符合预期（重发后转圈并送达、淡出）。
## STATUS-023：发出去立刻看得见（2026-11-19）

- 问题：说完话到界面上出现自己的气泡之间要等 3~4 秒（实测），因为气泡要等 Pi 回 `message_end`
  才画出来；同时「工作中」也要等 `agent_start`。观感上就是卡住。
- 做法：`submitPrompt()` 在发送前先 `echoPrompt()` 把这句话画进对话，同时把会话标成 streaming，
  「工作 N 秒」立刻开始走；Core 确认后（真正的用户消息到达）用 `echoAt` 把回显换成正牌，不重复。
  提示失败时 `dropEchoes()` 撤掉回显，避免留一条其实没发出去的话。
- 排队的情况不回显：那时这条还没发出去，面板才是它的位置。
- 验证：`node --check` 通过、构建 0 错误；用户在测试客户端确认「气泡立现、停止键与计秒同时切换、
  没有重复的用户消息」。
## STATUS-022：三处「界面在说谎」修掉（2026-11-19）

- 侧栏「工作中」指示器时有时无：`SendConversationList` 只在 list/new/rename/delete 时推送，
  流式开始和结束都不推，客户端也不本地改 `working`。现在状态变化统一走 `SetStreaming()`，
  它会在状态真的变化时 `BroadcastConversations()` 给所有连接。
- 新对话模型显示成 GLM-5.2：新对话 `conversations.Model` 为空，客户端 `currentModel()` 兜到
  模型列表第一条（`v2ex/coder`，显示名 GLM-5.2），而实际跑的是 Pi 的默认。现在 Core 读
  `<agent>/settings.json` 的 `defaultProvider` + `defaultModel`，用缓存列表补全字段后塞进
  `state.model`，胶囊显示的就是真正在跑的模型。
- 模型缓存永不过期：`models` / `thinkingLevels` 加上 `modelsAt` 时间戳，24 小时后自动重取；
  模型面板底部加了「刷新」，发 `list_models` 带 `force: true` 当场重取。
- 验证：临时实例（8899）跑一次真实对话，实测 `state.model = magpie/auto/deepseek-v4.1-flash`、
  `conversation_list` 在开始时 `working=true`、结束时 `working=false`、`modelsAt` 落库。
  界面观感仍需人眼确认。

## STATUS-021：对话区细节与追加输入队列（2026-11-19，开发中）

- 目标：用户提的六条界面问题——自己发的消息认不出来、左侧栏「工作中」指示器不刷新、工作中
  输入卡片被提示行顶高、输入区与正文太挤、步骤刷屏、步骤行悬停时闪、往上翻被拽回底部。
- 已落地（本地提交，未出包）：
  - 用户气泡右对齐加色，三档（跟随主题 / 微信绿 / 薄荷）并入设置页「外观」卡，默认跟随主题。
  - 输入卡片常驻灰影，聚焦时叠蓝色光环，灰影保留；提示行固定预留一行；正文底留白 44 px。
  - 工作中只留最新一条步骤，上一步一完成就折进摘要行；整轮结束后收成一行「工作 N 步」。
  - 正在跑的那一轮改为就地更新步骤文字，不再整轮重建——悬停时不再闪。
  - 滚动只在离底 24 px 内才跟随（原来 90 px），`message_start` / 用户消息落地不再强制拉到底。
  - 追加输入改由 Seven Station Core 自持队列：可看、可改单条、可删单条、可清空，
    这一轮结束后依次送出（`agent_settled` 触发）。Pi 那边的队列命令只有 `clear_queue`，单条改不了。
- 验证：`dotnet build SevenStation.slnx` 0 错误；临时 home + 8899 起核心，脚本走 WebSocket 实测
  「排队两条 → 编辑一条 → 删一条 → 清空」，并确认「本轮结束送出一条、下一轮送出下一条」，
  `session_state` 里带回队列。用户在测试客户端上验过气泡、间距、阴影、步骤收纳、面板与编辑流程。
- 测试中修掉两处：`queue_state` 被错放进 `onEvent()` 导致面板不出现；按停止时未判断
  `agent_settled.aborted`，把排队内容当成下一轮送了出去。编辑改为「取回输入框」。
- 未验证：编辑到一半该条被送出/删除时的自动退出路径（用户跳过）。界面截图仍无（SYSTEM 身份起不了无头浏览器）。
- 未做：左侧栏指示器（`SendConversationList` 只在 list/new/rename/delete 时推，流式开始结束不推）、
  新对话模型的假显示（兜到列表第一条 GLM-5.2）、模型缓存永不过期、新对话继承上次的模型与思考等级。

## 已收口：图标与安装程序画面

- 图标不再是手画：`design/make-icons.py` 用 Segoe UI Semibold 的 π 按包围盒栅格化，一次产出
  Control 的 `icon.ico`/`tray.png`、客户端的深底 `icon.ico`、网页用的 `mark-light.png`/`mark-dark.png`。
- 安装程序画面：`design/make-installer-art.py` 生成 `installer/assets/banner.bmp`（493×58）与
  `dialog.bmp`（493×312），两个 wxs 用 `WixVariable` 指过去，`Icon + ARPPRODUCTICON` 给「应用和功能」配图标。
- 真跑一次向导的截图在 `design/shots/msi-wizard-real.png`：顶栏会被 493×312 的对话框底图盖住，
  页面上看不到 banner；要留顶栏得改底图尺寸，WiX 那个控件尺寸固定，塞进去会拉伸，所以这版就是没有顶栏的样子。

## STATUS-001：Pi 桌面界面能开会话并流式对话

- 做了什么：.NET 10 WPF 窗口托管 WebView2；C# 侧管 `pi --mode rpc` 子进程，一条命令一个
  相关响应、事件原样转发给页面；界面实现会话列表（按工作目录分组）、历史渲染、流式正文与
  思考块、工具卡片、扩展弹窗与状态栏、模型与思考等级切换、上下文用量与压缩。
- 验证方式（2026-11-17，真窗口 + CDP 驱动真实交互）：
  - 冷启动到 `get_state` 响应 4.4 秒，关 stdin 后 0.25 秒退出，退出码 0。
  - 新建会话、发送 prompt、首个 `text_delta` 到 `agent_settled` 全通，正文与思考块落在页面上。
  - 点击侧栏已有会话可续聊：历史 7 条消息、工具卡片 1 张（bash，105 毫秒）渲染正确。
  - 模型下拉 17 项、思考等级、上下文用量（1% · 18k/1000k）都来自真实响应。
  - 扩展状态栏能显示 Pi 扩展推的 `setStatus`，ANSI 色码已剥掉。
- 边界：图片只作为附件随文本发送，`@文件` 补全没做；终端面板没做；扩展弹窗只在
  select / confirm / input / editor 四种上验证了渲染路径，没有真实扩展触发过全流程。
- 证据：`dotnet build` 0 警告 0 错误；界面截图在当时的临时目录，未入库。

## STATUS-002：仓库定名 SevenStation 并推到公开远端

- 按用户要求把项目搬到当前工作目录，仓库名与目录同名（均为 SevenStation），
  程序集、命名空间、exe、日志与界面品牌一并改名，避免同一产品留两个名字。
- 验证：`dotnet build` 通过，`scripts/ui-check.mjs` 在改名后重跑通过；`git log` 保留原有提交。
- 记录：那次 `gdi32full.dll` 崩溃（`0xc0000409`）由用户指认为本机 MacType 注入所致，
  不是代码问题，已写进 `AGENTS.md` 的已知坑。

## STATUS-003：拆成 Seven Station Core + 客户端，多端共用一份会话

- 用户 2026-11-17 定下目标形态：一套 Seven Station Core 负责跟 Pi 打交道，PC 与手机都连这套 Seven Station Core；日后客户端再加
  host 能力，用 Seven Station Core 的 Pi 操作别的设备。原「只做 PC 端」的约束作废，见 `docs/DECISIONS.md`。
- 改了什么：新增 `src/SevenStation.Core`（ASP.NET Core，管 pi 子进程、会话扫描、`/ws`、
  托管前端）；桌面端退化成 WebView2 壳，加载 Seven Station Core 地址；`AppBridge` 变成 `CenterHub`，
  命令应答回发起连接、会话事件广播给所有连接。前端从 `chrome.webview` 桥换成 WebSocket。
- 安全：Seven Station Core 默认只监听 `127.0.0.1:8787`；`/ws` 要令牌，令牌文件在 `%LOCALAPPDATA%\SevenStation.Core\token.txt`。
- 验证（2026-11-17，真窗口 + CDP + 第二个 WebSocket 客户端）：
  - `scripts/ui-check.mjs` 通过：连接状态「已连接」、新会话、流式、收尾、侧栏刷新。
  - 第二个客户端 `list_sessions` 拿到同一份会话（1 条），`open_session` 拿到 3 条历史。
  - 桌面窗口里发一条消息，第二个客户端收到同一条 `text_delta` 与 `agent_settled`，key 一致。
  - 同一会话打开两次只产生 1 个 key，即一个子进程，满足单写者。
- 边界：局域网与 TLS 没做；手机端只验证了同一页面能被打开（未做窄屏适配）。

## STATUS-004：Seven Station Core 定名 SevenStation.Core，与客户端分家

- 用户 2026-11-17 定名：Seven Station Core 叫 SevenStation.Core（MA 既是 Main 也是 Main Agent），客户端仍是 SevenStation。
- 改了什么：`src/SevenStation.Server` → `src/SevenStation.Core`，程序集与 exe 变成 `SevenStation.Core`；
  Seven Station Core 日志写 `%LOCALAPPDATA%\SevenStation.Core\logs\center.log`，令牌文件 `%LOCALAPPDATA%\SevenStation.Core	oken.txt`；
  环境变量改为 `SEVENSTATION_LISTEN` / `SEVENSTATION_TOKEN`；客户端从 Seven Station Core 的令牌文件自动读取。
- 界面：连接状态显示成「已连接 · SevenStation.Core」；新建会话语义改为「填 Seven Station Core 机器上的目录」；
  空状态文案不再说「本机」。
- 验证：`dotnet build SevenStation.slnx` 0 警告 0 错误；`dev-run.ps1` 起 Seven Station Core 与客户端，
  health 返回真实会话根目录，界面连上后列出 170 个会话。

## STATUS-005：对话归 SevenStation.Core，客户端只读 MA 的数据

- 用户 2026-11-17 定：不再全盘使用 Pi 的会话管理。Pi 的会话目录太乱（一百多条结束未清理），
  点开旧会话要等很久、还有加载失败的。对话改成 SevenStation.Core 自己的概念，客户端只跟 MA 通讯。
  记在 `docs/DECISIONS.md` 的 D5。
- 数据：SQLite（`%LOCALAPPDATA%\SevenStation.Core\data\sevenstation.db`，`SEVENSTATION_DATA_DIR` 可覆盖），
  两张表 `conversations` / `messages`，加一张 `settings` 放模型列表这类缓存。
- 绑定：新建对话时只建一条记录；第一次发消息才起 Pi 子进程，把 Pi 的 `sessionFile` 记进
  `pi_session_file` 字段，续聊时拿它 resume。这个字段不出现在任何客户端响应里。
- 存档：每轮 `agent_settled` 后取一次 `get_messages` / `get_session_stats` / `get_state`，
  整体替换该对话的消息并更新标题、模型、思考等级、用量。
- 验证（2026-11-17，真窗口 + CDP + SQLite 直查）：
  - 新建对话 → 发消息 → 流式 → 收尾，库里落地 5 条消息（含 1 条 system）、标题取首句、
    `pi_session_file` 已写入。
  - 关掉 Seven Station Core（子进程一起没）再开，点开同一对话：109 ms 出历史，**没有**起任何 Pi 子进程。
  - 模型列表改为读缓存后，看历史的路径完全不碰 Pi。
  - 删除对话：侧栏 2 → 1，库里对应行与消息一起消失，Pi 那边文件保留。
  - `scripts/ui-check.mjs` 通过（用量 `1.1% · 11k/1000k`）。
- 顺带修：`refresh_stats` 原来回的是整份状态，收尾时会用库里未写完的副本覆盖刚流式出来的内容；
  现在只回用量。SQLite 原生库有已知高危版本，已钉 `SQLitePCLRaw.bundle_e_sqlite3` 3.0.5。
- 边界：旧的 170 条 Pi 会话不迁移，MA 从空库开始；对话不能重命名（标题自动取首句）。

## STATUS-006：对话重命名，切模型不再清空线程

- 用户 2026-11-17 要：对话要能重命名，模型选择要能用（上一轮漏了）。
- 重命名：标题旁加了铅笔按钮，双击标题也能改；库里改标题，所有连着的客户端一起更新。
- 模型/思考等级：之前改设置会回整份 `session_state`，用库里还没写完的副本把流式内容覆盖掉——
  表现为「一切模型对话就空了」。改成只回 `conversation_settings`（标题、模型、思考等级），不碰消息。
- 思考等级：换过模型后库里记的等级可能不在当前模型的可选范围，界面照实把它补成一个选项，
  不再显示成空白。
- 客户端自愈：强杀后残留的 WebView2 进程占着缓存目录会报 `0x800700AA`。现在创建环境失败会重试两次，
  仍失败则提示「先关掉旧的窗口和残留的 msedgewebview2」；`dev-run.ps1` 启动前会顺手清理这些残留。
- 验证（2026-11-17，真窗口 + CDP）：切模型后消息数保持 2、线程文本不丢，下拉显示新模型；
  重开后标题、模型 `v2ex/coder-m3`、思考等级 `medium`、消息数都对；重命名后头部与侧栏同步，消息不丢。

## STATUS-007：模型下拉按 provider 分组，标签带上路由

- 用户的困惑：终端里看到的是 `magpie/auto/deepseek-v4.1-flash`，界面只显示
  `Deepseek-V4.1-Flash · routing group`，两者对不上，也不直观。
- 原因：Pi 的模型列表同时给 `provider`、`id`、`name`，界面只用了 `name`，`id` 只藏在选项值里。
- 改法：下拉按 provider 分组（`v2ex` / `explabs` / `magpie` / `oneapi`）；标签是 `name`，
  若 `id` 带路由前缀而名字里没体现，再补 ` · 路由`（如 `· auto`）；悬停提示给完整 `provider/id`。
  分组标签本身就对应终端里那串前缀。
- 验证：17 个模型分 4 组；当前项显示 `Deepseek-V4.1-Flash · routing group · auto`，
  title 为 `magpie/auto/deepseek-v4.1-flash`。

## STATUS-008：按 pi-gui 重做布局

- 用户指出布局离 pi-gui 差太远，给了截图参照。改成它那套浅色形态，不再是深色两栏。
- 外壳：页面灰底 + 圆角窗口，侧栏独立成浅灰面板。
- 侧栏：顶部收起按钮、整行「新建对话」、导航（对话带数量 / 设置）、对话段头带筛选按钮；
  列表按日期分组（今天 / 昨天 / 本周 / 更早），每条两行：标题 + 时间，工作区 + 运行状态。
- 主区：面包屑「工作区 / 标题」+ 重命名铅笔；空态是品牌方块 + 小标签 + 大标题 + 工作区选择。
- 输入区：卡片 + 胶囊行（工作区、模型、思考等级）+ 圆形发送键；提示行只在有队列时出现。
  空态直接输入也会建对话再发出去。
- 其他：设置面板显示 Seven Station Core 地址、版本、对话库路径、连接状态；侧栏可收起（状态存本地）。
- 验证：真窗口截图（空态、对话、折叠、设置）；新建 → 选 auto 模型 → 发一句话 → 收到「收到」；
  标题在发送后即时更新到面包屑与侧栏。
- 与参考的差异：参考里的 Scheduled / Skills / Extensions 三个入口我们没有对应功能，没有摆空壳。

## STATUS-009：输入侧与常驻

这轮补的都是"用起来缺的那几块"，UI 细化留到后面。

- `@` 文件补全：Seven Station Core 自己扫工作区（不经过 Pi），选了目录会接着往下钻；只允许在工作区里找。
- `/` 命令列表：走 Pi 的 `get_commands`（扩展命令、提示词模板、技能），按工作区缓存。
- 图片可以粘贴、也能直接拖进窗口；拖的时候编辑区给个高亮。
- 代码块右上角「复制」，悬停才出现。
- 头部「导出为 Markdown」：标题、工作区、时间，用户与助手正文，工具调用一行一条。
- Seven Station Core 常驻：`scripts/start-center.ps1`（隐藏窗口、等端口真起来）、`stop-center.ps1`、
  `install-autostart.ps1`（登录自启的计划任务，支持 `-Status` / `-Remove`）。
- 内容根固定到 exe 目录：从任何位置启动都能找到 `wwwroot`，打包后双击也不会白屏。

## STATUS-010：终端面板

- 每条对话一个常驻 shell，从头部终端图标打开，面板摆在对话区与输入区之间。
- 实现走 `pwsh -Command -`：命令一行一行喂标准输入，变量与工作目录都延续，
  不需要 PTY，也不用在前端塞终端模拟器。代价写在文档里：交互式全屏程序（vim、top）用不了。
- 没有 pwsh 的机器退回系统自带 powershell；非 Windows 平台走 `bash -s`。
- 输出是广播：两台设备同时开着，看到的是同一条命令流的同一份输出；
  后来打开的设备会把已经跑出来的缓冲补上。
- 面板上有清空、结束进程、收起；输入框支持上下键翻历史，Esc 收起。
- 控制序列在服务端就剥掉了，界面只显示纯文本，不会变成乱码。

## STATUS-011：工作区文件浏览

- 头部文件夹图标打开右侧抽屉：面包屑路径、进入目录、上一层、关闭。
- 文件点开是只读预览，等宽字体；超过 512 KB 或看起来是二进制的文件直接说明原因，不去猜。
- 路径只能在会话工作区里走：`..` 或绝对路径跑出去一律当作找不到。
- 抽屉打开时正文（顶栏、对话区、终端、输入区）整体让开，不压在输入框上面。

## STATUS-012：搜索、记忆与几个日常缺口

- 搜索：标题与正文一起搜，结果里带命中的那一小段。正文存在 `messages.text` 列
  （`payload` 里的中文是 `\uXXXX` 转义的，直接 LIKE 搜不到），老库启动时补列并回填。
- 工作区记忆：用过的目录记在 Seven Station Core（最多 8 条），新建对话时直接挑；输入框会实时检查目录在不在，
  不存在就不让点「开始」。
- 快捷键：Ctrl+K 新建、Ctrl+B 侧栏、Ctrl+J 终端、Ctrl+E 文件、Ctrl+F 搜索、Esc 关弹层。
- 设置面板：Pi 装没装、会话目录、最近工作区、快捷键清单，外加「看最近日志」——
  手机上出问题先看这一屏。
- 断线兜底：Seven Station Core 没起来时，客户端不再是一页白屏，而是说明连的哪个地址、配置在哪、5 秒自动重试。
- 工具卡片里的文件路径点一下就打开文件面板；聊天里的图片点开可放大。
- 切回窗口时自动对一次会话列表与当前状态（别的设备可能改过）。

## STATUS-013：窗口记忆与图片压缩

- 客户端记住窗口大小与位置（`%LOCALAPPDATA%\SevenStation\window.json`）；
  换了显示器导致坐标跑出屏幕时只恢复尺寸，位置仍回到居中。
- 粘进来或拖进来的图片超过 1600 像素就先等比缩小再发（4000×2000 的截图从 157 KB 降到 39 KB）；
  透明图仍存 PNG，GIF 不动。

## STATUS-014：小收尾

- 设置里显示 Seven Station Core 对外地址，并标出「只本机能连」还是「局域网可连」。
- 对话滚动往上翻时出现「回到最新」，新内容不会把位置顶走。

## STATUS-015：快速检查脚本跟上界面

- `scripts/ui-check.mjs` 之前靠按钮文案判断「正在跑」，改成看 `stop` 类；
  新建会话后也不再等「线程出现」，而是等「换成新会话」——旧会话开着时线程本来就可见。
- 工作区输入框不再禁用「开始」：目录检查只给提示，真正把关的是 Seven Station Core 建对话时的校验。
  禁用来禁去会跟人抢跑道，也让自动化脚本点不动。

## STATUS-016：按原型做掉六处细节

- 侧栏的技能与扩展数量改成连上就拉一次，不用点进页面才出现。
- 对话行的删除键换成 24 像素圆角图标键，跟「几分钟前」占同一个位置：悬浮时时间淡出。
  行本身从 `<button>` 换成 `role="button"` 的 div，删除键才能落进第二行。
- 工作区胶囊的箭头从字体符号改成 12 像素图标，名字过长中间省略，箭头固定在右端不参与挤位。
- 模型面板高度写死 392 × 420：切分组、搜模型、只剩三个模型都不再跳高跳矮（原先是 403 上下浮动）。
- 图标按钮尺寸归到 26 / 22 / 28 / 32 / 24 五档，图标按边长取整像素；发送与附加键换成图标。
- 小圆点归到 8 / 12 / 16 三档。原来是 7 和 11，1.25 倍缩放下落在半个物理像素上，
  截图放大是 8×9 的带平边糊块，看着不像圆。
- 顺带修三处暗色主题下看不见的图案：停止方块与开关旋钮写死 `#fff` 压在近白底色上，改成 `--on-accent`；
  侧栏折叠键的悬浮底色也改成主题色。

## STATUS-017：状态点、进行中的历史、每步与整轮用时

- 侧栏状态点按状态上色：跑着是转圈，跑完是绿色，只有还没开始过的空对话是灰色。
  之前跑完也是灰色，看着像出了问题。
- 这一轮还在跑的时候就把内容落库：用户的话、每段模型输出、每个工具结果一产生就
  `AppendMessages` 追加，轮次结束再由 `PersistTurnAsync` 拿 Pi 的完整消息整体替换（能自愈）。
  中途切到别的对话再切回来，看到的是正在跑的内容，不再是空白。
- 每步耗时一直在 Pi 的消息里（`toolResult.durationMs`），历史渲染没往界面传，所以完成之后只剩步数；
  现在补上。整轮用时按消息自己的时间点算（用户那句话到最后一次动作），不再把各步相加当总计；
  还在跑的时候按开始到现在每秒刷新，和输入框下面的提示是同一个数。

## STATUS-018：发布口径收口（命名、许可证、死配置）

- 产物改名成 `<项目名>-<平台>-<架构>-<版本>.msi`：Seven Station Core `SevenStationCore-win-x64-<版本>.msi`，
  客户端 `SevenStation-win-x64-<版本>.msi`。两个 Release 分开建，名字与包名一致。
- 仓库加 `LICENSE`（GPLv3 全文），README 增「装起来用」「许可证」两节，「发布」一节按 MSI 重写；
  `RELEASE.md` 按两个产品的命名、门禁、`gh release create` 两条命令重写。
- 两个安装程序的许可页都换掉 WiX 自带的假文字，改用 `installer/license.rtf`（GPLv3 说明与安装会做的事），
  构建脚本用 `-d LicenseRtf=` 传进去，不再各自放一份。
- 删掉客户端 MSI 里只写不读的 `HKLM\SOFTWARE\SevenStation`（`CenterUrl`/`CenterToken`）：
  安装向导早就不问这两项了，装一次写一对空字符串，属于死配置。客户端现在只认
  `%LOCALAPPDATA%\SevenStation\center.json`、`token.txt` 与环境变量，`winreg` 依赖一并去掉。
- 修「Pi 名片里的会话目录」：写在 `~/.pi/sessions`，那里根本不存在，Pi 1.5 的会话在
  `<agent 目录>\sessions`。
- 发布说明拆成 `docs/release-notes/v0.3.0-core.md` 与 `v0.3.0-client.md`，两份都过门禁
  （`--link-pattern '/blob/[^/\s]+/'`，因为标签不带 `v` 前缀）。
- 验证：`dotnet build SevenStation.slnx` 0 错误；两个 MSI 用 `wix msi decompile` 核过
  （客户端无 Registry 表、Seven Station Core 有 `ServiceInstall`、两边许可页都是 GPL 文本）；
  两个包的 `.sha256` 与文件对应。

## STATUS-019：从 Pi / magpie 恢复会话

- 入口：侧栏「新建对话」右侧常驻一个恢复按钮（原型 A 版）。没配过令牌的新机器仍走引导页。
- 对话框（原型 P1 版）：左列表右预览。列表按工作区分组、按开始时间倒序，能搜标题或工作区；
  每行给标题、时间，已收进对话库的变灰并标「已恢复」。预览给首句、消息数、大小、时间、模型、
  工作目录和最近一条回复。
- 两栏的来源：`Pi` 直接扫 `<agent 目录>\sessions`；`magpie 命令`粘一整条
  `Set-Location -LiteralPath '…'; pi --session <id>`，Seven Station Core 解析出会话 id 再匹配，那一栏是单栏。
- 恢复的语义是**接管**不是复制：对话绑定到原来那个 Pi 会话文件（`pi_session_file`），
  消息按 `user`/`assistant`/`toolResult` 搬进对话库用于渲染，续聊时 `pi --session <文件>`
  接着原来那段跑。验证过：恢复 389 条那段，发一句「只回复两个字：继续」，原 jsonl 从 437 行涨到 438 行。
- 重复恢复直接打开已有那段（`already: true`），不会复制出第二份。
- 扫描带缓存（路径 + mtime + 大小）：197 段冷扫 236 ms，热扫 24 ms。
- 顺手加的：`.modal textarea { min-height: 140px }` 会压住更具体度更低的规则，
  命令输入框带上 `.modal` 前缀才定得住 54 px。

## 归档索引

## 当前主线

- 现在在做什么：0.5.0 出包。相对 0.4.1 的增量是执行代理（Pi 改由登录会话里的代理进程起）、设备配对与令牌、
  更新提示与一键升级、字号设置、路径右键菜单、过程区分段与就地展开。
- 版本号已改成 0.5.0，五处同号：`SevenStation.Core.csproj` 的 `<Version>`、Control 与 Desktop 的
  `Cargo.toml` 与 `tauri.conf.json`。
- 发布说明 `docs/release-notes/v0.5.0.md` 已过门禁（23 行）；出包后按 `build/release/v<版本>.md` 的格式补构建信息表。
- 发版前还要做：`node scripts/ui-check.mjs --cwd <目录>`（真调模型，客户端也要起来）、两个 MSI 出包、
  在干净环境真装真卸。第 4 项这台机器做不了——它是用户的生产环境。
- 发布物仍是**两个 Windows x64 安装程序**：`SevenStationCore-win-x64-0.5.0.msi`（含 Control）与
  `SevenStation-win-x64-0.5.0.msi`。都不做便携版。
- **本机装着的 v0.4.1 是用户的生产环境**（2026-11-19 起他用这两个软件干活）：测试一律用
  `SEVENSTATION_PROFILE=test` + 临时 `SEVENSTATION_CORE_HOME` + 8899 端口，详见 `AGENTS.md` 的「生产与测试隔离」。
- 2026-11-19 起用户把日常开发搬到这里来用（正式版，现在是 `v0.4.1`）。装前备份在
  `%USERPROFILE%\SevenStation-backup-20261119-1458\`；工作区都在 Seven Station Core 那台机器上，
  客户端设备的本地文件不参与。
- 已发布（2026-11-19）：Release `v0.4.0` 一个页面，装 Seven Station Core 与客户端的两个 MSI 加各自 `.sha256`；
  0.3.0 也按同一形态重做成 `v0.3.0`。标签只有版本号，一版一 Release。
- 已知阻塞：无。
- 已知限制（写进发布说明）：Seven Station Core 目前只放 Windows 包，之后会出 Linux 版；局域网限本地子网、没做 TLS；
  手机窄屏未调；数据库没有版本化迁移，只有「查列再补」这一处临时逻辑。

## STATUS-082：升级通道（2026-11-22）

接着 STATUS-081 把「升得动」补上。

- `Agents/PiUpgrader.cs`：经执行代理起 `node pi-launcher.js update --self|--extensions`，PATH 第一段
  是 Pi 自带的 node 目录（系统那个 node 20 会直接死在 `enableCompileCache`），5 分钟超时挡在中间，
  失败原因取输出最后一行。
- 升级顺序：先 Pi 再扩展；有对话正在跑就拒（它会把旧版本目录收拾掉，正在用的进程指着那边）。
  连上时若还没查过，先现查一次再决定「有没有要升级的东西」。
- 结束先说结果再重查：卡片立刻翻面，版本号随后跟上（重新查要打 npm/git，不能让用户干等网络）。
- 界面：提示条与运行时卡片上的「升级」都发 `upgrade_pi`；过程沿用 `statusToast()`——
  同一张卡片从「正在升级…+转圈」翻成「已升级」，不弹第二个。升级期间按钮按住。

验证（沙箱，`work/check` 里已清理）：假 launcher 走完「Core → 管道 → 代理 → 子进程」全程，
确认参数是 `update --extensions`、`PATH` 首段是 pi-node；失败路径回的是 launcher 自己的报错。
`scripts/ui-tests/upgrade-flow.test.js` 锁住「一张卡片翻面 / 重复点不重复发 / 失败说清还在哪个版本」。

**事故记录**：这一轮第一次试跑时，手写的临时 `settings.json` 反斜杠被吃掉了，Core 读不出来就自动探测
到了真安装，点下去等于真的执行了 `pi update --self`——本机 Pi 已从 1.5.2 升到 1.6.0。
升级本身是成功的（1.6.0 仍支持 `--mode rpc` / `--append-system-prompt` / `--session`，
旧版本目录 `1.5.2` 还在，会话没断），但这是不该发生的：验证升级先用日志里的
「找到 Pi：…」确认指向临时目录，再点。

## STATUS-081：只读更新（版本可见 + 每 6 小时查一次，2026-11-22）

只做「看得见」，还没做「升得动」。

- Core 新增 `Agents/PiUpdates.cs`：判定照 Pi 的 `checkForAvailableUpdates()`——钉住的一律跳过、
  npm 比 semver、git 拿上游分支比 `ls-remote`、任何异常都当没有更新。Pi 是哪个 npm 包从
  `install/releases/<版本>/package.json` 的 dependencies 里读，不写死包名。
- 节奏：启动后 20 秒一次，之后每 6 小时；手动「检查更新」有 10 分钟缓存，并发只打一次网络。
  新客户端连上直接拿缓存（`Join` 里补一条 `updates`）。
- 界面三处：输入框上方提示条（有新版才露，`稍后`＝本次不再提醒）、侧栏「扩展」行数字左边的紫色图标
  （只在有扩展可更新时亮）、设置页「运行时」卡片（Pi 与扩展的版本、可更新清单、检查更新）。
  提示条的「查看」先跳到运行时卡片；升级通道做好后换成「升级」。
- 紫色 `--upd`（亮 `#7357e8` / 深 `#a78bfa`）只用在更新这条线上。

验证：临时 home 起 8899（`work/check/upd-home`）跑 `node scripts/check-updates.mjs`，实测
Pi 1.5.2 → 1.6.0、TokenEconomizer 4a04fe4 → 1bfeccd、钉住的 `pi-smart-compact@v2ex-recovery`
只报提交不比远程；界面用 CDP 截图核过亮/深两套。`scripts/ui-tests/updates-strip.test.js` 锁住
「有更新才露 / 稍后只管这一次 / 没有更新不出声 / 文案不出现内部术语」。

## STATUS-080：更新图标尾巴加长（原型 v6，2026-11-22）

用户说「箭头尾巴有点短，第一眼看不出是往上的」。第一版 shaft 只有 6.35–9.65（长 3.3），
16~18px 下头几乎贴着尾根。现在改成 **5.8–10.2（长 4.4）**、头宽 2.8，墨迹中心仍精确落在圆心（0.00px）。

原型里留了三档对比（3.3 / 4.0 / **4.4** / 4.8）：4.8 顶到圆边显挤，4.0 略保守。
截图 `design/shots/updates-proto-v2-icons.png`，说明在 `docs/research/updates-2026-11.md` 6.6。

## STATUS-079：更新图标加大 + 换升级专用紫 + 侧栏图标挪到数字左边（原型 v5，2026-11-22）

三条改动：

1. **颜色**：土黄/橙换成**升级专用紫**（浅色 `#7357e8`、深色 `#a78bfa`，变量 `--upd`）。这个紫色只出现在
   「有更新」这条线上（提示条图标、侧栏徽标、设置页状态位），不挪去染按钮或导航选中。
2. **尺寸**：图标加大 —— 提示条 18px（原 15）、侧栏 16px（原 14）；形状仍选 A（圈里向上箭头）。
3. **侧栏位置**：图标放到数字**左边**，两者一起放在 `margin-left: auto` 的尾部簇里，
   所以所有行的数字仍然右对齐（`扩展  ⊕ 7`，7 的右边缘与「对话 2」「技能 18」对齐）。

截图 `design/shots/updates-proto-v2-{light,dark,icons}.png`；说明在 `docs/research/updates-2026-11.md` 6.3 / 6.6。

## STATUS-078：更新图标改成向上箭头，并按墨迹实测居中（原型 v4，2026-11-22）

用户指出两点：方向反了（有新版 = 升级 = **向上**向上箭头；向下箭头是「下载文件」），以及上一个图标
箭头没在圆圈正中。

- 四个候选全换成向上语义：A 圈里向上箭头（描边 1.4）、B 同形粗一点、C 向上箭头 + 底座、D 圈里两个尖角。
  **选 A**：语义对、小尺寸干净。
- 居中不再靠目测：原型里对每个候选的 `path` 跑 `getBBox()`，算墨迹外框中心与圆心 (8, 8) 的距离，
  四张卡片底部直接打印偏差。改完后 A/B/D 都是 **0.00px**（上一版 A 是 7.95，偏 0.05；向下那版偏得更多）。
- 「图标按墨迹 bbox 对齐容器中心」写进了 AGENTS 的界面约定。

截图 `design/shots/updates-proto-v2-{light,dark,icons}.png`，说明在 `docs/research/updates-2026-11.md` 6.6 节。

## STATUS-077：更新图标 + 失败自动退回 + 「稍后」语义（原型 v3，2026-11-22）

用户定下来的三条，原型与文档同步改了：

1. **检查间隔 6 小时照准**；
2. **不做「退回并重启 Pi」按钮**：升级流程是「装到一边 → 确认能启动 → 才切换」，起不来就丢掉新版、
   保持旧版本，用户只看到「升级没成功，还在 1.5.2」；
3. **「稍后」= 本次打开不再提醒**（只记内存，重开客户端会再提）；
4. 另外要求：光靠颜色点不够，得有个**看得出是「更新」的图标**。

图标出了四个候选（`design/shots/updates-proto-v2-icons.png`，原型里 `?only=icons` 可放大看）：
**选 A「圈里向下箭头」**——小尺寸清楚，也不和刷新/重试的循环箭头混。同一枚用在主界面提示条（15px）、
侧栏「扩展」行末（14px）、设置页状态位。

截图：`design/shots/updates-proto-v2-{light,dark,icons}.png`；设计说明在
`docs/research/updates-2026-11.md` 第六节（6.2 / 6.3 / 6.5 / 6.6）。

## STATUS-076：更新提示改为主界面可见 + 定期检查（原型 v2，2026-11-22）

用户要求两点：一是 UI 文案别说内部测试流程里的词；二是检查更新不能纯手动，查到就要在主界面提示，
点一下直接升级（Pi 本体在输入框上方，扩展在侧栏「扩展」那一行）。

- **检查节奏**：启动后 20 秒 + 每 6 小时，结果缓存；失败不提示，只在设置页写明原因；`PI_OFFLINE`/断网直接跳过。
- **主界面提示条**：输入框正上方一条，`Pi 有新版本 1.5.2 → 1.6.0 [稍后] [升级]`，点「升级」原地变进行中，
  完成后变绿并自动消失；「稍后」= 本机今天不再提。
- **侧栏**：「扩展」数字始终是装了几个，有新版多一个橙点；设置页「运行时」卡片仍是完整入口（含扩展与模型目录）。
- **文案全部改成人的说法**：`升级没成功：新版本装好了但打不开，这台电脑的 node 版本太旧。已经保持原样，还在 1.5.2。`
  这类，对照表见原型 F 区。

原型 `design/updates-proto.html` 与截图 `design/shots/updates-proto-v2-{light,dark}.png` 已更新；
设计说明在 `docs/research/updates-2026-11.md` 第六节。

## STATUS-075：版本与更新的界面原型（2026-11-22）

原型 `design/updates-proto.html`（引用真实 `styles.css`；`?theme=dark`、`?fs=xl` 可看变体），
截图 `design/shots/updates-proto-{light,dark}.png`。四块：

- **设置页「运行时」卡片**：Pi 版本 → 最新版 + 状态徽标（有新版 / 已是最新 / 检查中 / 检查失败 / 正在升级）
  + [升级 Pi][检查更新]；模型目录刷新并入同一卡片。
- **扩展页**：页头 [检查更新]；行内只多一个「有新版 <短提交>」；钉住/本地包直接写「不检查更新」。
- **进度**：沿用现有 toast 卡片，进行中 → 结果原地翻面，失败带原因；失败后给「回退并重启 Pi」卡片（只能回一步）。
- **技能页**：只加来源标签，不加版本。

待用户定的三点：升级入口是否也在侧栏提示、检查更新是否自动、要不要回退按钮。

## STATUS-074：扩展「有新版」的判定照 Pi 自己的规则（2026-11-22）

用户要求：别自己发明判定，查 Pi 怎么界定扩展有没有更新，按那个来。查到并核对了
`dist/core/package-manager.js` 的 `checkForAvailableUpdates()`：

- 只查全局 + 项目的 `packages[]`，跳过 `temporary`；**`pinned` 一律跳过**（npm 精确版本号、
  git 任何 ref —— `buildGitSource` 里 `pinned: Boolean(args.ref)`）；
- npm：`npm view <spec> version --json`，`semver.gt(最新, 已装)`；
- git：`git ls-remote origin refs/heads/<上游分支>`（来自 `@{upstream}`，非 `origin/*` 退回 `HEAD`）
  与本地 `rev-parse HEAD` 比，不同就是有新版；**用 ls-remote，不 fetch、不碰工作区**；
- `PI_OFFLINE` 时不查；任何异常都当「没有更新」。

用这套原命令在本机核了一遍：4 个 npm 全部最新；git 里只有 **TokenEconomizer 有更新**（4a04fe4 → 1bfeccd），
pi-v2ex-quota 一致，pi-smart-compact 钉住被跳过（且其上游 `origin/v2ex-recovery` 也没新提交）。
顺带修正早先的错误判断：拿默认分支 `origin/HEAD` 去比是错的，Pi 比的是当前分支的上游。

另外记下 Pi 升级时的破坏性行为：git 包是 `git reset --hard` + `git clean -fdx` + 装依赖，
**本地改动会丢**；npm 包装 `@latest`（或配置里的 spec）。

方案文档同步改在 `docs/research/updates-2026-11.md` 的「三、方案」与「四点六」两节。

## STATUS-073：隔离实跑 pi update（2026-11-22，未动产品代码）

在 `work/check/pi-home`（真实 `~/.pi/agent` 的副本，不含 sessions）上跑 `pi update --self`，标准输入接 `/dev/null`：

- 系统 node **v20** 在 PATH 上 → 失败（staging 阶段检查报 `enableCompileCache` 不存在，那是 Node ≥ 22.8 的 API）；
- 把 pi-node **v22.23.3** 放 PATH 最前 → 34 秒成功，`1.5.2 → 1.6.0`，全程无提问。

同时确认：`settings.json` / `models.json` md5 不变（1.6.0 唯一的迁移是 legacy apiKeys → `auth.json`，
本机已有 `auth.json` 故跳过）；失败不留残骸（`current-version` 不变、staging 已清）；旧版本只留一步
（升级后 1.5.1 被删）；1.6.0 的 `--append-system-prompt` / `--mode rpc` / `--session` 都在，
`get_state` 握手 `success: true`。

**最重要的一条**：升级过程用的是 **PATH 里的 node 与 npm**（`npm ci` 与 `.bin/pi.cmd`），
不是我们平时起 Pi 用的那个绝对路径 node。升级时必须把 pi-node 目录塞进 PATH 最前面。

细节与命令见 `docs/research/updates-2026-11.md` 的四点六节；日志留在 `work/check/exp-ok.log` 与
`work/check/exp-node20-fail.log`（已忽略，不进库）。

## STATUS-072：技能、扩展、Pi 自身的版本与升级（调研，2026-11-22）

用户提出：技能、扩展、Pi 本身的升级现在界面里看不到，先调研出方案。方案写在
`docs/research/updates-2026-11.md`，本轮不动代码。

关键实测：Pi 装的是 1.5.2，npm 上已经有 1.6.0；7 个扩展里 4 个 npm 全是最新，3 个 git 里
TokenEconomizer 与 pi-smart-compact 远端有新提交（后者钉在 `@v2ex-recovery`，要按钉的分支比）；
18 个技能都是本地目录、没有 `.git`，也没有版本字段 —— 技能没有「版本」这个概念。

## STATUS-071：路径链接的右键菜单换成自己的（2026-11-22，未发版）

用户反馈：在 Seven Station 里对带完整路径的文件按右键，弹的是浏览器那三项
「在新窗口中打开链接 / 将链接另存为 / 复制链接」——对文件路径没有任何意义（链接的 href 就是 `#`）。

**做法**：路径链接（`.link-path`）上的 `contextmenu` 一律 `preventDefault()`，换成页内小菜单：

| 菜单项 | 说明 |
| --- | --- |
| 打开 | 原有行为（`reveal_path`，文件给默认程序、目录开文件夹） |
| 打开所在目录 | 新壳命令 `reveal_in_explorer` → `explorer.exe /select,<路径>` |
| 复制路径 | 路径文本进剪贴板（给只收文本的聊天框） |
| 复制文件 | 新壳命令 `copy_file` → 文件本体进剪贴板，可直接粘贴 |

网址链接不动（浏览器那套对网址是有用的）。在浏览器里打开 Seven Station 时只显示「打开 / 复制路径」，
因为后两项要靠壳（剪贴板属于当前登录会话，Core 在 Session 0 里碰不到用户的剪贴板）。

**两个坑（都是这台 Windows 上的）**：

- `fs::canonicalize` 会给路径加 `\\?\` 前缀，带这个前缀进剪贴板别人读不了；落盘前必须用 `plain_path()` 去掉
  （UNC 的 `\\?\UNC\` 还原成 `\\`）。
- 子进程用 `Command::status()`（继承 stdio）调 PowerShell 会卡到超时、返回非零；换成 `.output()` 秒回。
  顺带的好处：失败时能把 stderr 带出来。

**验证**：

- jsdom：`scripts/ui-tests/path-context-menu.test.js` 14 条 —— 右键被拦下、菜单项随环境变化、
  `copy_file` / `reveal_in_explorer` 的调用参数、点别处与 Esc 收起、网址链接保留默认菜单。
- Rust：`cargo test` 3 条（复制成功、不存在的路径报错、`reveal_in_explorer` 报错）。
- 手工：同样的 PowerShell 脚本单独跑一次，剪贴板里能读到文件（`Get-Clipboard -Format FileDropList`）。

出包：`dist/SevenStationCore-win-x64-0.4.1.msi`（`d5e05144548db97b…`）、
`dist/SevenStation-win-x64-0.4.1.msi`（`8ae6009b6bf89d1b…`）——这次两端都动了，客户端也要重装。

## STATUS-070：给 Pi 注入「Windows 常见坑」（2026-11-22，未发版）

用户要求：把 Windows 上最常见、最关键的盲区提前注入给 Pi，别总结太多，要最普遍的那种（比如路径拼接）。

素材来自 `E:/Dev/AgentHistory`（machine/AGENTS.md 的跨机器规则、workspace 流水、本项目归档），挑出反复出现、
代价最大的八条写进 `Agents/pi-guidance.md` 的「Windows 上容易踩的坑」：

1. 反斜杠别经过两层转义：heredoc 喂 python 时双反斜杠会折叠成单个，`\t`／`\n`／`\U` 直接变控制字符，
   路径写坏了 `git diff` 还看不出来；必须内联时用 `chr(92)` 拼。
2. 路径一律绝对、拼接用 `Join-Path`／`Path.Combine`，带空格加引号，别假设 `/tmp` 之类一定存在。
3. 停进程只按 PID，绝不 `taskkill /IM`（按镜像名会连带杀掉用户正在用的进程，本机栽过两次）。
4. `Start-Process` 不能把 stdout 与 stderr 重定向到同一个文件。
5. 控制台是 GBK；脚本写 UTF-8，给 PowerShell 5.1 的 `.ps1` 要带 BOM。
6. 别改换行（CRLF/LF 混用会让 diff 爆成整篇差异）。
7. 改 HKLM、建计划任务、动服务要管理员，要提权就说清楚。
8. 删文件／目录失败多为句柄未放开，先找占用进程。

**验证**：让带注入的 Pi 往文件里写一行带盘符的绝对路径并自己打印十六进制——落盘是
`45 3a 5c 44 65 76 5c …`，三个反斜杠都是单个 `5c`，没有控制字符（19 秒）。

顺便记一笔：写这份 STATUS 时我自己又踩了第 1 条（python heredoc 里的反斜杠被折叠），改用 edit 工具落下才对得上。

出包：`dist/SevenStationCore-win-x64-0.4.1.msi`（`ea53da8b6518414f…`）。

## STATUS-069：让 Pi 用中文思考 / 回答（外加一个并行调用的真 bug）（2026-11-22，未发版）

用户要 Pi 在思考、过程说明、回答里都用中文，方式跟以前一样走 `--append-system-prompt` 注入
（`Agents/pi-guidance.md` 增加「说什么语言」一节）：思考也用中文；命令、代码、路径、标识符、日志与报错原文照抄；
代码注释与提交信息按仓库习惯写中文。

**实测（同一道题跑两次，一次带注入一次不带）**

| | 带注入（中文思考） | 不带（英文思考） |
| --- | --- | --- |
| 最终回答语言 | 中文 | **中文**（Pi 本来就跟着用户的语言走） |
| 思考 | 22095 字，33% 汉字 | 20672 字，2% 汉字 |
| 输出 tokens | 13477 | 7190 |
| 墙钟 | 140 秒 | 84 秒 |

复杂任务上中文思考约 2 倍输出 tokens、更慢；但那一次它还自己写了 jsdom 探针验证（cacheRead 522k vs 241k），
所以差距不全来自语言。简单任务反过来省：中文 105 tokens / 英文 151 tokens（中文更密）。
**结论：最终回答本来就会是中文，注入真正改变的是思考语言；质量没掉（两次都找到了同一个 bug，中文那次还验证了一遍）。**

**顺带修掉它找出来的真 bug**：`updateLiveTurn()` 行数不变时只刷新最后一行，所以一段里并行发几个工具、
先完成的那条不是最后一行时，它会一直显示「进行中」（转圈），直到下一次整轮重画。现在每一行都同步一遍。
`scripts/ui-tests/work-detail-keep.test.js` 加了回归：并行两条里先完成的那条（合并成 `×2` 的那行）不再转圈。

出包：`dist/SevenStationCore-win-x64-0.4.1.msi`（`b22f8f805e008ae0…`）。

## STATUS-068：工作中展开的详情被自动收起 + 上下抖动（2026-11-22，未发版）

用户一边看展开着的步骤详情，一边等新步骤，发现：**新步骤一来，展开的详情就自己收起来了**，
而且画面上下抖。

**两个原因都在「整轮重画」上**：

1. 新步骤进来时，`updateLiveTurn()` 一看行数变了就 `body.innerHTML = ''` 整组重画；
   加上任何一条能让 `patchItem()` 落到兜底的话还会整轮重画——展开的详情节点就此消失。
   详情本来只存在 DOM 里（`openStep` 握着节点引用），节点没了就等于「自动收起」。
   现在改成**只增就往后追加**，前面的行连同展开的详情一个都不动；真要重画（行数变少、
   或者整轮重画）就把展开的那一条按「段键 + 步骤 id」找回来重新挂上（`restoreOpenDetail()`）。
2. `renderThread()` 默认 `scrollToBottom(true)`：同一会话里一有事件就把人拽到底部，
   配合详情收起-展开那一跳，就是上下的抖。现在**只有原来就贴底才跟随**，换会话才强制到底
   （`app.renderedKey` 记着上次画的是哪个会话）。

**验证**：jsdom 新增 `scripts/ui-tests/work-detail-keep.test.js`——新步骤进来后原来那一行的节点没被重建、
详情仍然展开且内容不变、行数是追加的；整轮重画后详情仍在；没贴底时重画 `scrollTop` 保持 0。
10 条断言全过。

出包：`dist/SevenStationCore-win-x64-0.4.1.msi`（`bca29046ec500ffc…`）。

## STATUS-067：设置里按区域调字号（2026-11-22，未发版）

用户反馈过程区字偏小，要能自己调，而且**改字号不能夹字、漏字、截字**。

**做法**：`styles.css` 里 146 处 `font-size` 全部改写成 `calc(原值 * var(--fs-区域))`，
区域只分三个：`body`（对话正文与正文里的代码）、`work`（过程区步骤与详情）、`ui`（侧栏、输入框、设置页及其余面板）。
`appearance.js` 按设置把三个倍率写到 `<html>` 上（0.9 / 1 / 1.12 / 1.24），跟主题一起存 localStorage，
在 `<head>` 里同步应用，不会先闪一下标准字号。

设置页新增「字体大小」卡片：三行（对话正文 / 过程区 / 界面）× 四档（小 / 标准 / 大 / 特大），只影响这台设备的显示。

**不夹字的处理**：

- `.kv-row` 的标签原来写死 92px，放大后「Seven Station Core」被挤成两行；改成 `min-width: 92px` + 不换行，
  值那一列不再用省略号截断，放不下就折行。
- 卡片里的说明行与下面的内容之间补了间距。

**验证**：无头 Edge 在四档下各跑一遍，逐个查 `overflow: hidden` 且内容超出容器的元素——除会话名与
长路径这两处「本来就该省略、且带 title」的之外没有命中；对话（含展开的详情）、设置页、技能页在 特大 下截图核对正常。

出包：`dist/SevenStationCore-win-x64-0.4.1.msi`（`cd5c212a0c191b93…`）。

## STATUS-066：过程区四个滚动条（2026-11-22，未发版）

展开一条详情后，右侧挤着四个滚动条：对话、过程区、详情卡片、详情里的输出块各滚各的，
滚轮到底在滚哪个不知道。

**改法**：详情与输出块都不再自己滚，过程区里只留 `.work-body` 一个滚动框（对话本身一个）。
详情顺着内容长，超出就在过程区里滚；输出再长也不额外开框。

**验证**：无头 Edge 里展开一条 120 行输出的详情，数页面里纵向能滚的容器，
展开前 0 个、展开后只剩 `work-body` 一个。

出包：`dist/SevenStationCore-win-x64-0.4.1.msi`（`851b9f00fe0538ee…`）。

## STATUS-065：空白思考也占一行（2026-11-22，未发版）

用户点开最近一轮的「思考」行，详情是空的。

查生产库确认：那一轮里有一条 thinking 块的正文是**一个空格**（`thinking: " "`，模型自己给的就是空白）。
数据没丢，界面也就老老实实画了一行「思考」，点开自然什么都没有，还平白多算一步。

修法：`turnParts()` 里跳过 `trim()` 之后为空的 thinking 块，不画、不计数。
历史与正在跑的都用同一个判断，`thinking_start` 一开一关不会闪出一行空步骤。

出包：`dist/SevenStationCore-win-x64-0.4.1.msi`（`5eddc8ef40e8d9cf…`）。

## STATUS-064：过程区按回答分段 + 详情回到就地展开 + 草稿按会话隔离（2026-11-22，未发版）

用户在一张单子上提了四件事，这轮一起做完：回答后另起一段工作、详情回到就地展开、草稿按会话隔离、
流式更新不再整轮重画。

**一、回答之后的工作不该并回回答前那一段**

以前一轮里所有工作步骤并成一块，摆在所有正文前面。于是一轮里出现「工作 → 回答 → 又工作」时，
后面的步骤被塞进回答之前那一块，用户分不清哪些在回答前、哪些在回答后；回答多次更明显。

现在 `turnParts()` 按出现顺序返回 `segments`：工作段、正文段交替，**正文一出现就把前面的工作段封口**，
后面的工具调用开新的一段，排在正文后面。折叠状态和滚动位置按段记（键是 `turnKey#段号`）。

**二、去掉独立的过程查看弹窗**

`.sm-*` 那套（挂 body 上 fixed 的窗口）整个删掉，回到点一行就地展开（`.st-more`）：
在过程区自己的滚动框里展开，限高 `min(40vh, 300px)` 自己滚，不会把整轮撑变形；Esc 或再点一下收起，同时只开一条。

**三、跨会话草稿误发**

在 A 里打了一段话没发，切到 B 直接回车，那段话就发到 B 去了。现在 `app.drafts` 按会话存草稿，
切会话换一份；发出去就销掉。还没有会话时打的字会在会话建好时认领成它的草稿。

**四、顺带修掉整轮重建**

正在跑的一轮里，每来一条事件原来会整轮重画。现在：正文在长只换最后一个 `.md` 的内容；
步骤在长只改那一行（摘要、条数、状态）；步骤数变了只重画这一段的身子；只有结构真变了（比如回答后又有新工作）才整轮重画。

**验证**：jsdom 两个脚本（`scripts/ui-tests/turn-segments.test.js`、`session-drafts.test.js`）20 + 6 条断言全过；
临时 home 里塞了一段「工作 → 回答 → 工作 → 回答」的历史，用无头 Edge 截图确认两个工作段分列在两条正文之间，
点行就地展开正常。

出包：`dist/SevenStationCore-win-x64-0.4.1.msi`（`2f0134473f4a7efc…`）。

## STATUS-063：首次打开显示没连上 —— 任务排期要十秒（2026-11-22，未发版）

症状：装完第一次打开 Control 显示「没连上」，重启之后打开就是「已连上」。

**原因**：`schtasks /run` 只是把请求交给计划任务服务，真正拉起来要几秒到十几秒
（日志里对过：20:52:46 注册并 `/run`，代理 20:52:56 才起，20:53:08 才连上）。
界面那会儿只显示「没连上」，看着就像坏了；重启那次能连上，是因为登录触发早就把代理起好了。

**改法**：

- 界面在「刚叫过它起来」的 45 秒内显示 **正在启动…**，不再直接报没连上；没连上时 2 秒一问，连上后 5 秒。
- 除了计划任务，**再写一份 HKCU 的 Run 键**：登录那一瞬间 Run 键比计划任务快（任务要排期）。
  两个都起也没关系，第二个占不到管道会自己退出。

出包：`dist/SevenStationCore-win-x64-0.4.1.msi`（`eb3dc73ed12378ab…`）。

## STATUS-062：代理被 cmd 窗口带走了 + 状态一直显示没连上（2026-11-22，未发版）

装完 STATUS-061 的包，用户看到：重启和打开 Control 时都会弹一个 cmd 窗口，而且界面一直「没连上」。

**两个真因**：

1. **代理是被那个窗口弄死的**。`SevenStation.Core.exe` 发布出来是**控制台**子系统，计划任务在登录会话里
   拉它，自然弹一个 cmd 窗口；用户一关窗口，进程收到 CTRL_CLOSE，任务结果就是 `0xC000013A`
   （`schtasks /query /v` 里能看到，正好和 runner.log 里十秒一次的重启对上）。
2. **状态接口在骗人**。核心平时是懒连的（真要用 Pi 才连代理），`/api/runner` 只回「现在有没有连接」，
   所以没发过对话时永远是 `connected: false`，界面就一直「没连上」。

**修法**：

- 发布改成 **GUI 子系统**（`<OutputType>WinExe</OutputType>`）：不再有控制台窗口，也就没有 CTRL_CLOSE。
  服务与 runner 都不需要控制台，日志本来就写文件；用 `dotnet dll` 跑时输出照旧（那是 dotnet 宿主自己的控制台）。
- runner 里再补一刀 `FreeConsole()` 兜底。
- 任务 XML 补 `RestartOnFailure`（1 分钟后重试 3 次），真死了不用等下次登录。
- `/api/runner` 改成先主动探一次连接（`RunnerClient.Probe()`），状态页才反映真实情况。

**验证**：

- 发布出来的 `SevenStation.Core.exe` PE 子系统 = 2（GUI）。
- 沙箱里没发过任何对话，直接查 `/api/runner` 就回 `connected: true`。
- 沙箱链路照旧：`✓ 代理链路通了，Pi 回了：收到`；`cargo test --release` 9 个全过。

出包：`dist/SevenStationCore-win-x64-0.4.1.msi`（`83ff3ec66750c298…`）。

## STATUS-061：Control 与 Core 启动就要管理员（2026-11-22，未发版）

用户定：这两个东西**打开就要 UAC，不给权限就不启动**——反正开关、防火墙、服务状态全要管理员，
每次都确认一遍太烦。据此调整：

- **Seven Station Control**：`main()` 里先看权限，没有就以管理员身份重开自己然后退出；用户点「否」就到此为止。
- **Seven Station Core**：不是服务、不在沙箱里、也没有 `--elevated` 标记，就同样重开自己。
- **`--elevated` 标记**：重开时带上它，那份不再要求权限。判定权限的代码万一有毛病，也不会变成无限弹 UAC。
- **放行**：`SEVENSTATION_PROFILE=test`、`SEVENSTATION_CORE_HOME`、`SEVENSTATION_DATA_DIR` 都不拦，否则开发寸步难行。
- 启动日志里多了一句「管理员权限 True/False」，出问题先看它。

**执行代理反而不许提权**：任务 XML 里是 `InteractiveToken` + `LeastPrivilege`，代理拿到普通令牌，
Pi 也就不会继承管理员身份——不然刚统一好的「跟终端里用 pi 一样」又没了。

于是执行代理回到计划任务方案（STATUS-059）：STATUS-060 换 Run 键只是因为非提权建不了带 Principal 的任务；
现在 Control 提权了，任务建得出来，`schtasks /run` 起的又是普通权限进程，正好。

**验证**：`cargo test --release` 9 个全过（含任务 XML 必须 `LeastPrivilege`、必须 `PT0S`）；
沙箱起核心 + 代理 + 真发一句话，`✓ 代理链路通了，Pi 回了：收到`；发布出来的 dll 里确认有新代码。

出包：`dist/SevenStationCore-win-x64-0.4.1.msi`（`5181481b6aa45a2f…`）。

**注意**：Control 每次启动都会要一次管理员（已经开着一个时再点，UAC 过后会并进已有窗口）。

## STATUS-060：计划任务建不起来，改成 Run 键；重启走壳命令（2026-11-22，未发版）

用户装了 STATUS-059 的包，Control 反复重开都显示「执行代理：未注册」。查 Control 的日志：

```
执行代理没挂上：建不了执行代理的登录任务：错误: 拒绝访问。
```

**原因**：`schtasks /create /xml` 里那份 XML 带 `<Principals>`。非提权进程建这种任务会被计划任务
拒绝（我这边用 SYSTEM 测所以一路通过，正好把这条路试漏了）。

**改法**：不再用计划任务，改用 `HKCU\Software\Microsoft\Windows\CurrentVersion\Run`：

- Control 每次启动把 `"<exe>" --runner` 写进 Run 键（写自己家的键，不需要管理员也没限制），
  然后直接 spawn 一个代理。已经在跑时新起的那个会因为占不到管道自己退出，所以随手调是安全的。
- 计划任务那套「跑满三天被收掉」的毛病也跟着没了。
- 「重启」改成壳命令 `runner_restart`：`build.rs` 的 `AppManifest` 与 `capabilities/control.json`
  两处都登记了（这次没漏）。它按命令行里的 `--runner` 认人再杀——服务用的是同一个 exe 名，
  只按进程名会把用户正在用的服务一起带走。
- 核心的 `/api/runner` 收窄成 `{ connected, pipe, log }`，`/api/runner/restart` 与 `RunnerTask.cs` 删掉，
  安装包里那条 `schtasks /delete` 的卸载动作也撤了。

**验证**：

- 起一个 `--runner` 的 `SevenStation.Core.exe` 和一个不带参数的（同一个副本），跑 Control 里那条杀进程脚本：
  只有 `--runner` 那个被杀，另一个和**用户正在跑的生产服务**都还在（生产那个还回了「拒绝访问」，说明没碰到）。
- Run 键写入/读回格式对（`"<exe>" --runner`）。
- `cargo test --release` 7 个测试全过。

出包：`dist/SevenStationCore-win-x64-0.4.1.msi`（`d51120f4e9ea7e38…`）。

**遗留**：卸载后 Run 键还留着（指向不存在的 exe，Windows 会静默跳过）。要清得在卸载时按用户清 HKCU，
先记着不做。

## STATUS-059：执行代理的登录任务 + Control 里的状态与重启（2026-11-22，未发版）

STATUS-058 那三条现在都做完了，可以装。

**登录自启**：Seven Station Control 每次启动都会建一遍计划任务「SevenStation Core Runner」
（`schtasks /create /xml ... /f`，任务 XML 里是 `InteractiveToken` + 登录触发 + `ExecutionTimeLimit=PT0S`），
建完顺手 `/run`，所以装好第一次打开 Control 就生效，不用注销重登。换成 exe 路径变了的老任务也没关系，
每次都带 `/f` 重建。卸载时 MSI 自己把任务删掉（`WixQuietExec` 里调 `schtasks /delete`）。

任务必须由用户这边建：服务账户建不了「跟着某个用户登录跑」的任务。核心只负责查询状态和叫人重启。

**状态与重启**：

- 核心新接口 `GET /api/runner` → `{ connected, pipe, task, registered, account, log }`；
  `POST /api/runner/restart` → `schtasks /run`，任务没注册时回 409 并说明去哪打开。
- Control 的连接卡片多一行「执行代理」：`已连上` / `没连上` / `未注册`，下面配一句为什么，
  右边一个「重启」按钮（走已有的 `core_api`，没新增壳命令，省掉一次 ACL 登记）。

**验证**：

- 计划任务那套 XML 用真实 `schtasks /create|query|run|delete` 跑过一遍（rc 全 0，登录状态是「交互式」）。
- 沙箱核心（临时 home、8958 端口）：没连上时 `connected:false`，真发一句话后变 `true`；
  不带令牌 401；任务没注册时 `restart` 回 409 和那句提示。
- `cargo test --release` 9 个测试全过（新加 3 个锁任务 XML：必须带 `--runner`、必须 `InteractiveToken`、
  必须 `PT0S`、XML 特殊字符要转义、XML 文件要 UTF-16 带 BOM）。

出包：`dist/SevenStationCore-win-x64-0.4.1.msi`（`d6b3073a52f685ce…`）。

**还没验的**：普通（非管理员）用户建自己的登录任务这条路，以及装完之后「客户端里调工具是否跟终端一致」。
这两条只有用户那边能验。

## STATUS-058：Pi 改由用户登录会话里的执行代理来起（2026-11-22，未发版）

**为什么改**：服务跑在 Session 0 / SYSTEM，Pi 作为它的子进程也一样。用户实测在客户端里调工具
比在终端里用 Pi 慢很多、也费 token（npm/node 找不到、凭据不对、生成的文件 owner 变成 SYSTEM），
起 GUI 程序还看不见窗口。根因不是缺几个环境变量，是进程站错了会话。
用户拍板：底层要跟「用户在终端里用 Pi」完全一致；Windows 只是过渡，后面主目标是 Linux，
「没登录 / 注销就不能用」是能接受的结果。

**做法**：同一个 exe 两个角色。

- `SevenStation.Core.exe`（服务，SYSTEM）：对话库、WebSocket、托管页面，**不再直接起 Pi**。
- `SevenStation.Core.exe --runner`（登录后自启，用户会话）：只做一件事——按核心给的 exe/参数/cwd
  起进程，把 stdin/stdout/stderr 转回去。Pi 怎么用、说什么话仍然全在核心这边（Agent 边界不变）。
- 两者之间一条命名管道（`\\.\pipe\sevenstation-runner`，`SEVENSTATION_RUNNER_PIPE` 可改），
  上面跑按行 JSON、按会话 id 分帧：`start` / `line` / `eof` / `kill` ←→ `started` / `out` / `err` / `exit` / `failed`。

**判定**：`Process.GetCurrentProcess().SessionId == 0`（或账户名是 SYSTEM）就必须走代理；
连不上就明确报错（「Pi 需要在已登录的桌面会话里运行……」），**不回落成 SYSTEM 起 Pi**——
回落等于把这次要修的问题悄悄装回去。

**代码**：

- 新 `Rpc/IPiTransport.cs`、`Rpc/ProcessTransport.cs`、`Rpc/PiCommand.cs`、`Rpc/PiHost.cs`、
  `Rpc/RunnerClient.cs`（客户端 + `RunnerTransport` + 按行读写的桥）、`Runner/RunnerHost.cs`（`--runner` 那半边）。
- `Rpc/PiSession.cs` 换成吃 `IPiTransport`，其余 RPC 逻辑没动。
- 去掉 Pi 子进程的 `USERPROFILE`/`HOME` 覆盖：那套是给 Session 0 打的补丁，现在两边环境本来就对，
  再覆盖反而会把配置指错（实测指到了 systemprofile，Pi 报 `No API key found`）。
- `CoreSettings`：`PI_AGENT_DIR` 指到某个用户目录时，`Home` 以前一律写成进程自己的家（服务下就是
  systemprofile），改成从 `<家>\.pi\agent` 反推；另外把已经写错的 systemprofile 一并纠正。

**坑（血的）**：命名管道同步句柄上，挂着的阻塞读会把同一句柄上的写一起卡住——核心连上代理后
`WriteLine` 直接死等，看着像「代理没收到」。两端都必须 `PipeOptions.Asynchronous`。

**验证**：`node scripts/runner-check.mjs --port <非8787> --home <临时home> --cwd <目录>`
（临时 home、临时管道名，Pi 用 `magpie/auto/deepseek-v4.1-flash`）。

- 有代理：`✓ 代理链路通了，Pi 回了：收到`，代理日志里有 `起进程 …`。
- 没有代理：界面报「Pi 需要在已登录的桌面会话里运行……」，不回落。

**还没做（不做完这个功能不能发版）**：

1. 代理的登录自启（计划任务，当前用户、无需管理员）与卸载清理。
2. Seven Station Control 显示代理状态、能给个「重启代理」。
3. 安装包里带上这两件事——否则装上新版本的机器根本起不了 Pi。

## STATUS-057：core_api 真的连不上 —— 请求头被写成了裸 LF（2026-11-20，未发版）

补完 ACL 之后还是不行，弹窗报「Seven Station Core 回了一段看不懂的响应」。

**根因**：`core_api` 里手写的 HTTP 请求，`

` 在生成代码时被写成了**真正的换行**（字符串字面量里是裸 LF）。
于是请求头全是坏的：请求行后面直接空行，Kestrel 当成「没有 Host 头的 HTTP/1.1」回 400，
而解析那头找的又是四个换行连在一起，永远找不到 → 报「看不懂的响应」。

**修法**：

- 拼请求单独抽成 `build_request()`，用一个地方写 CRLF；`core_api` 只调它。
- 解析改成 `split_headers()`：先认 `CRLFCRLF`，退化再认 `LFLF`；`dechunk()` 同样先认 CRLF 再认 LF。
- 补 6 个单元测试锁住这些（`cargo test --release`）：请求行/头必须带 CRLF、头后要有空行、去 CRLF 后不能有裸 LF、
  chunked 单块与多块拼接。

**顺带**（用户提的）：出错时那句「读不到设备列表，先确认 Seven Station Core 在运行」是废话 ——
服务在不在运行看主界面状态卡就知道。改成直接摆原因：「读不到设备列表：<错误原文>」，顶部那行只写「读不到」。

验证：raw socket 打沙箱 Core（临时 home，只按 PID 停）确认响应是 `HTTP/1.1 200` + CRLFCRLF，
`/api/devices`、`/api/addresses`、`POST /api/devices` 都是 chunked，`/api/qr` 带 Content-Length；
两种正文都能被新解析拿到。

出包：`dist/SevenStationCore-win-x64-0.4.1.msi`（`5ac2cc3a65de9409…`）。

## STATUS-056：弹窗里「思考」不换行、Control 的 core_api 被 ACL 拦住（2026-11-20，未发版）

装完 STATUS-055 之后用户报两条：

1. **弹窗里的思考文字不换行**，一行被截在右边，还多出一条横向滚动条。
   原因：`renderStepModal()` 给思考那块用的 class 是 `.sm-code`，但样式表里只写了 `.sm-body .st-code`，
   `.sm-code` 没定义 → `<pre>` 用浏览器默认的 `white-space: pre`。
   修法：补 `.sm-code`（正文衬线换成界面字体、`white-space: pre-wrap`、`word-break: break-word`、最高 320px 自己滚）。
2. **添加设备整块不能用**，弹窗里写「读不到设备列表」，页面右下角报 `Command core_api not allowed by ACL`。
   原因：加 `core_api` 时只写了 `generate_handler!`，忘了登记 **`build.rs` 的 `AppManifest`** 与
   **`capabilities/control.json`** 的 `allow-core-api`。Tauri 2 的自定义命令要两处都登记，缺一个就在运行时被 ACL 拒掉。
   修法：两处补上；`cargo build` 后 `permissions/autogenerated/core_api.toml` 自动生成，
   `gen/schemas/capabilities.json` 里也出现了 `allow-core-api`（确认编译进去的是新能力表）。

顺带：设备列表、地址下拉、二维码生成都走同一个 `core_api`，所以这一处一漏整块功能都点不动 —— 以后新增壳命令先改这两处。

出包：`dist/SevenStationCore-win-x64-0.4.1.msi`（`37cf01d73029f15f…`，Control 在 Core 包里）。

## STATUS-055：过程区改成「点击看弹窗 + 自己滚动跟随」（2026-11-20，未发版）

用户定了原型 `work/proto-worklog.html` 的方案，一次改三件：

1. **点一行不再就地展开**，改成弹窗（`.sm-scrim` / `.sm-dlg`）：
   标题是步骤种类 + 时间，下面一行状态与用时、工作目录；正文沿用 `appendSections()` 摆命令、输出、改动；
   合并起来的那一组用 `.sm-tag` 逐条分隔。Esc 关闭，← → 翻上一条/下一条，底部也有按钮。
   弹窗挂在 `body` 上 fixed（跟文件面板一样），不受输入区裁剪影响。
2. **过程区自己滚动**：`.work-body` 限高 `min(48vh, 340px)`，`scrollbar-gutter: stable`。
   贴着底（`nearBottom()`，24 px）才跟随新步骤；用户往上翻就冻在原地，顶部渐变提示上面还有内容。
3. **不在底部时浮出「回到最新（n 条）」**：条数是翻上去之后新出现的步数，点一下回到底部并清零。

配套清理：删掉 `closeOpenItems()`、`.st-body`、`.st-group-body`、`.st-time`、`timeText()`、
`session.ui` 的 `groups`/`steps`；`uiOf()` 只剩 `work`。行尾悬停露出「详情」，让「能点」看得见。

验证（jsdom 里加载真页面 + 假会话）：

| 项 | 结果 |
| --- | --- |
| 过程区结构 | `.work-body` / `.work-latest` 都在，按钮默认隐藏 |
| 就地展开残留 | `.st-body` 0 个 |
| 点一行 | 弹窗出现，标题「思考」，状态「完成·用时 300 毫秒」 |
| 下一条 | 标题变「执行命令 ×3」，组内 3 个分隔标记 |
| Esc | 弹窗关闭 |
| 就地更新 | 内容没变时转圈节点**原样保留**；跑完变 ✓ 且转圈消失 |
| 收起 | 点标题后 `.work-scroll` 跟着隐藏 |

滚动跟随依赖真实布局，jsdom 没有布局，只能靠结构和入口验；真机上看一眼。

出包：`dist/SevenStationCore-win-x64-0.4.1.msi`（`74f17275e22d87dc…`）。

## STATUS-054：步骤上的转圈会「卡住」（2026-11-20，未发版）

用户报：最新一步的转圈动画时不时卡住。不是后端的事，也不是 CSS：**动画被重画重置了**。

原因两条，都落在过程区的增量更新上：

1. `updateLiveRow()` 每来一条事件就 `state.replaceWith(stepStateNode(entry))` —— 状态节点整个换新的，
   `.spin` 上的 `animation` 从 0° 重新开始。事件密的时候永远停在 0° 附近，看着就是不动。
2. 更狠的一条：`patchItem()` 在「这一轮开始出正文」或「换了一步」时会整轮重画，同样把动画打回原点。

改法：

- `sameState()`：状态节点内容（class / title / 文字 / 有没有在转）没变就不替换，留着老节点让它继续转。
- `spinPhase(900)`：新建转圈节点时算 `animation-delay: -<performance.now() % 900>ms`，
  把相位钉到墙上时钟。哪怕整轮被重画，新节点的角度也刚好接上，看起来是连续在转。
  侧栏的 `.session-spin` 同样处理。

出包：`dist/SevenStationCore-win-x64-0.4.1.msi`（`c7a3d71f81de3de5…`）。

## STATUS-053：对话框里冒出空灰条、空地址框（2026-11-20）

装完新版打开「添加设备」看到的两个毛病，同一个根因：**元素自己写了 `display: flex`，把 `[hidden]` 盖掉了**。

- 顶部那条空灰条 = `#deviceSummaryRow`（`.summary` 是 flex），本该在生成前隐藏。
- 空的地址下拉 = `#deviceAddressRow`（`.field-row` 是 flex），局域网没开时本该隐藏。

修法：样式里加全局兜底 `[hidden] { display: none !important; }`（这坑 AGENTS 里早写过，Control 这边漏了）。
顺手：Core 没起来时「已配对的设备」下面不再是空白，改成一行为「读不到设备列表，先确认 Seven Station Core 在运行。」

出包：`dist/SevenStationCore-win-x64-0.4.1.msi`（`01d1b0a2d71e3029…`）。

## STATUS-052：dist 只留当前版本的包（2026-11-20）

用户嫌安装时挑不清哪个是最新包。清掉 `dist/` 里的 0.4.0 三件套（msi、sha256、wixpdb），
并在两个打包脚本里加了一步：打包前把 `dist/` 里**版本号不是当前版本**的 `*-win-x64-*.msi*` 与 `.wixpdb` 删掉。
顺手补上 `wixpdb` 的覆盖删除（原来只删了 msi 与 sha256）。

验证：故意塞回 `SevenStationCore-win-x64-0.4.0.msi` 与 `SevenStation-win-x64-0.4.0.msi.sha256`，
跑一次 `build-installer-center.ps1`，两个假文件都被清掉，`dist/` 只剩 0.4.1。

## STATUS-051：点路径直接打开文件（2026-11-20，未发版）

用户要求的：路径点到文件就直接打开那个文件，别再开资源管理器把它选中。

- 桌面壳 `reveal_path`：`explorer.exe <路径>` 一句话搞定两种——目录开文件夹，文件用关联程序打开
  （原来文件走 `/select,`，只是选中）。先 `fs::metadata` 确认存在，不存在就直接报「找不到这个路径」，
  不让 explorer 自己弹框。
- Core 的兜底 `RevealPath()` 同步：`ArgumentList.Add(path)`，并删掉没用的 `isDirectory`。
- 前端链接悬停提示从「在资源管理器里打开」改成「打开这个路径」。
- 给 Pi 的说明也改口径：点路径直接打开（目录开文件夹、文件用默认程序），所以给路径要给到具体文件，
  别只给目录让人自己找。

出包：`dist/SevenStationCore-win-x64-0.4.1.msi`（`8bfe546e3fb561f0…`）、
`dist/SevenStation-win-x64-0.4.1.msi`（`91da2b0c3353a499…`）。

## STATUS-050：给 Pi 的界面说明补上「你在 Seven Station 里」（2026-11-20，未发版）

用户提的：Pi 一直以为自己在跟终端里的人对话，答话方式还是终端味。它确实不知道自己在 Seven Station 里跑。

机制本来就有：`PiSession` 启动 Pi 时用 `--append-system-prompt` 把 `Agents/pi-guidance.md` 塞进系统提示
（原来只写了「路径和网址怎么写才可点」）。这次把内容扩成三节：

- **你在哪儿、和谁说话**：Pi 是 Seven Station Core 的子进程；用户在看客户端（桌面/手机/浏览器），
  可能同时开两个客户端看同一个线程；工具调用只显示成一行步骤、输出默认折叠，所以结论要写进正文；
  没有 PTY，全屏程序、方向键、交互确认都无意义；别假设用户有键盘和大屏。
- **干活的样子**：每个命令要有明确目的（步骤摘要就是用户唯一线索），一次推进一件说得清的事。
  2026-11-20 补两条：用户可以直接贴图片/截图（当作消息里的图片给你看，不用让他再描述）；
  用户会随时插话——跑着的时候还能发消息，Core 排队等这一轮结束再交给你，也可能直接点停止打断你。
- **可点的地址与路径**：先分清「给用户照着去用的」还是「说明里提一下」——要用的（网站、服务地址、端口、目录、文件）
  一律写完整（带协议头、带端口、带盘符），客户端才认得出、才能变链接；纯说明/举例的不用刻意补全，
  但也别让半截地址看起来像要点的目标。同一个目标只写一次完整写法。

验证：本机直接起一次 Pi（`--mode rpc --append-system-prompt <新文件>`，1150 字 36 行），`get_state` 正常回
`auto/deepseek-v4.1-flash`，说明多行参数没问题。探测用的子进程按 PID 停掉，没动正式服务里的会话。

出包：`dist/SevenStationCore-win-x64-0.4.1.msi` 43.8 MB（`8b0f84568778e89d…`）。
新说明在**下一个新起的 Pi 子进程**里生效：重开对话、重启 Core、或子进程退出后再发消息都会重起子进程；
正在跑的这一轮仍是旧说明（说明是同一次子进程启动的参数，改不了已经在跑的）。

## STATUS-049：单设备令牌 + 扫码配对 + 网页版填令牌（2026-11-20，未发版）

按 Android 规划的落地顺序先做前两步（Core 侧 API、Control 的「添加设备」），顺带把网页版的令牌入口补上。

**Core**

- 新表 `devices`（`Storage/DeviceStore.cs`）：id / 名字 / 令牌 / 创建时间 / 最后在线 / 作废时间。
- 鉴权规则：`/ws` 接受**主令牌**或**任一未作废的设备令牌**；管理接口只认主令牌（设备令牌不能给自己再发一个）。
- 新接口（都要主令牌）：
  - `GET /api/addresses` —— 本机私网地址（10/8、172.16/12、192.168/16），带网卡名；
  - `GET /api/devices`、`POST /api/devices`（`{name}`）、`POST /api/devices/{id}/revoke`；
  - `GET /api/qr?data=…` —— 返回 **SVG** 二维码（QRCoder 1.6.0）。用 SVG 是为了 Control 那边不用处理二进制。
- `TokenStore` 拆出 `Provided(context)`，`Matches()` 复用。

**网页版**

- 令牌来源：地址栏 `?token=` → `localStorage`。带 `?token=` 打开时存下来并把它从地址栏抹掉（`history.replaceState`），
  免得留在浏览记录里。
- 设置页新增「访问令牌」卡片（浏览器里也有）：显示当前前 8 位、粘贴保存并重连、清除。
- 没令牌时不再装作在连：状态栏写「还没有访问令牌：去「设置」里填一个」，并自动切到设置页。
- 设置里的「访问」一行改成 本机 / 局域网，不再是写死的「只本机能连」。

**Control**

- 新增 Rust 命令 `core_api(method, path, body)`：走回环裸 HTTP + `Authorization: Bearer <token.txt>`，
  自己处理 `chunked` 兜底，不引 HTTP 客户端依赖。
- 连接卡片加一行「设备」（显示几台已配对）+ 添加设备对话框：
  名字 → 生成 → 选地址（`/api/addresses`）→ 显示可复制的地址与令牌、二维码（SVG 直接塞进 DOM）；
  下面列已配对设备，可**移除**（点了先确认一次，因为移除后那台设备要重新扫码）。
  2026-11-20 用户评这一版「不好看」，改成字段式表单（标签在上、输入框整宽）、× 关闭、
  生成后结果区在表单下面展开、设备列表带空状态与台数；顺带修好日志卡片溢出到页脚外面的问题。
  文案：不用「作废」（票据味），统一「移除」；原型里那个单独一个「改」字也删了。
  用户选定原型 **A · 生成后**（`work/proto-device.html`），据此把应用里的流程对齐：
  生成成功后表单收成一行摘要「手机 · 192.168.1.5:8787」，下面展开二维码与地址/令牌，
  主按钮由「生成令牌」换成「完成」（点它关闭并复位，下次打开又是干净的表单）。

**验证**（沙箱 Core，临时 home，只按 PID 停自己起的进程）

| 项 | 结果 |
| --- | --- |
| `/api/addresses` | 6 个私网地址（含 EasyTier 的 10.77.x、Hyper-V 的 192.168.x） |
| 创建设备 | 48 位令牌，列表只回 `8327a021…` 前缀 |
| `/api/qr` | 200，`image/svg+xml`，`:``<svg …` 开头 |
| 设备令牌连 `/ws` | ok；乱令牌 401；设备令牌调管理接口 401 |
| 移除后 | 设备令牌 401，主令牌仍然可用 |
| `/?token=<设备令牌>` | 200，页面正常 |

出包：`dist/SevenStationCore-win-x64-0.4.1.msi`（含 Control，最新 `e52e2fba…`）、`dist/SevenStation-win-x64-0.4.1.msi`（`79b55779…`）。

下一步：Android 阶段 0（Gradle 工程 + 扫码/手输 + WebView）。

## STATUS-048：过程区重排 + 展开状态不再回弹（2026-11-20，未发版）

用户报两件事：展开一条 bash 会看到两条（行头重复）；整个过程区读/写/改混在一起看着乱。原型 `work/proto-steps.html` 定稿后落地。

- **行头只画一次**：`toolCard()` 里那份 `.tool-head` 删掉，改成 `appendSections()` 只摆内容（命令 / 输出 / 改了哪几行）。
- **一行一步**：新增 `STEP_KINDS` / `STEP_ICONS`（终端、读、写、改、搜索、网页、清单、思考、兜底），
  左边图标 + 中文动词，中间一句摘要（路径只留尾巴、命令压一行），右边只有一个记号：`✓` / 转圈 / `!` / `—`；
  「完成」两个字和每行的耗时都去掉了，耗时只在展开那一步时露出。
- **同类合并**：连续同类工具折成「执行命令 ×3」，点开摊成子行，每条子行自己还能再展开。
- **手风琴**：同一块里只留一个开着的（`closeOpenItems()`）。
- **展开状态存进会话**：`session.ui = { work: Map, groups: Set, steps: Set }`；`workGroup()` 建节点时按它恢复，
  点击时回写；`onSessionState()` 重建会话时把 `previous.ui` 带过来，断线重连/重新拉状态都不回弹。
- **就地更新不再整轮重画**：`updateLiveTurn()` 匹配 `data-last-step`，展开着的那一步由 `updateLiveRow()`
  只换详情内容；合并、换种类、换步才退回整轮重画（状态在会话里，重画也还在）。
- 保留了原来「点路径在文件面板打开」的行为，移到新的摘要上；行改成可聚焦，回车/空格也能展开。

验证：把纯逻辑函数从 `app.js` 抠出来在 Node 里跑（`groupWork` / `stepSummaryText` / `stepStateNode` / `stepMeta`）——
3 条连续 bash 合并成 ×3、思考/读/改/搜索各自独立、运行中出转圈、没登记的工具回退原名 + 加号图标、种类映射 6 项全对。
视觉部分要装包后看。

出包：`dist/SevenStationCore-win-x64-0.4.1.msi` 43.7 MB（`3df37cb703bfaf13…`）。

## STATUS-047：深色模式发送键用「深底 + 亮描边」（2026-11-20，未发版）

用户报：深色下发送键的白箭头贴在浅灰底上，几乎看不见（箭头 `#ffffff`、底 `#ecedf0`，对比约 1.1:1）。
根因：`--accent` 在深色主题里是浅色 `#ecedf0`，而 `--on-accent` 只在 `:root` 里定义过 `#ffffff`，深色没覆盖。

给了三版原型（`work/proto-send-dark.html`，浅底深墨 / 深底亮描边 / 中性深灰底），用户选 **B：深底 + 亮描边**。

落地：

- 深色主题加 `--send-ring: #55595f`；`.send-btn.ready/.stop` 在 `[data-theme="dark"]` 下改成
  `background: var(--bubble)`、`color: var(--text)`、`box-shadow: inset 0 0 0 1px var(--send-ring)`。
- 深底上压暗会更看不见，悬停从 `brightness(.92)` 改成 `brightness(1.45)`。
- `.send-stop-mark` 的方块色改成 `currentColor`，深浅主题都不用另配。
- `--on-accent` 在深色下保持 `#14161a`（只剩开关旋钮用它，浅色轨道上要深色旋钮）。

出包：`dist/SevenStationCore-win-x64-0.4.1.msi` 43.7 MB（`c3af9200abb09135…`）。

## STATUS-046：正文里的地址点了不跳浏览器（2026-11-20，已修未发版）

用户报：点地址链接也不会跳浏览器，之前以为只有本地路径不行。

原因：地址是渲染成 `<a target="_blank">` 的。WebView2 里「开新窗口」要走宿主的 `NewWindowRequested`，
Tauri 壳没接这个请求，点了就什么都不发生（指针变手、看着能点，实际是空响）。本地路径没事，是因为
`.link-path` 有自己的点击处理，直接调壳的 `reveal_path`。

改法：

- 壳新增 `open_url` 命令：只认 `http://` / `https://`，用 `explorer.exe <地址>` 起系统浏览器
  （不让页面拿壳当随便起程序的入口）。登记进 `build.rs` 的 `AppManifest` 与 `capabilities/center.json`
  （`allow-open-url`）。
- 前端加 `openUrl()`，并在全局点击处理里拦截 `.md a[href]` / `.msg a[href]`：
  壳里调 `invoke('open_url')`，浏览器里退回 `window.open`，其余（`#`、锚点）不受影响。

出包：`dist/SevenStationCore-win-x64-0.4.1.msi`（`5e3f416288fb5bac…`）、
`dist/SevenStation-win-x64-0.4.1.msi`（`757101a764d1213c…`）。
**两个都要装**：开浏览器的命令在壳里，拦截逻辑在 Core 的页面上。

## STATUS-045：Pi 压缩上下文会抹掉对话历史（2026-11-20，已修未发版）

用户报：客户端里看不到在终端（TUI）里那段对话的记录。

查到的链路（全是只读证据）：

1. Pi 的会话文件有 3 条 `compaction` 记录，最后一条 `2026-11-20T02:49:24Z` = 本地 **10:49:24**。
2. Core 库里这条对话有 221 条消息，**最早一条正好是 10:49**——整段更早的历史没了。
3. 原因：每一轮结束 `PersistTurnAsync()` 拿 `get_messages` 回来，`:``SaveTurn()` 先
   `DELETE FROM messages WHERE conversation_id = $id` 再整段重插。Pi 压缩之后 `get_messages` 只回
   窗口里的消息，于是库里只剩窗口那一段，压缩点以前的全被删掉。`seq` 也跟着从 0 重新编号
   （所以早上看到的是 844，现在是 218）。
   ——顺带说明：**跟客户端还是 TUI 无关**，终端里说的话本来就只进 Pi 的会话文件，
   而库里这份是 Core 的副本；副本又被压缩重写过，所以两头都对不上。

改法（`ConversationStore`）：

- `SaveTurn()` 不再整段替换，改成 `MergeMessages()`：按「角色 + 时间戳 + toolCallId」去重后追加，
  已有的行一条都不动。压缩后 Pi 只回窗口内的消息，重复的跳过、新的接着往后排。
- 万一回来的消息比库里还早（跨了压缩点），按时间戳整段重排一次，顺序不会乱。
- `message_count` 改成写库后的真实条数，不再用 Pi 这次给的数组长度。

验证（临时控制台工程直接引用 Core 跑 `ConversationStore`，跑完删掉）：

| 步骤 | 结果 |
| --- | --- |
| 存 A,B,C | 库里 3 条 |
| 压缩后只回 C,D | 库里 4 条：A,B,C,D（C 去重、D 补上） |
| 再塞一条更早的 F | 库里 5 条：A,B,F,C,D（按时间重排） |
| `message_count` | 5 ✓ |

出包：`dist/SevenStationCore-win-x64-0.4.1.msi` 43.7 MB（`474299a30833acc4…`）。

**丢掉的那段能不能补**：能。Pi 的会话文件里全都有，按同样的去重规则并回库即可（历史时间戳更早，
走重排分支）。用户 2026-11-20 决定：不补，那段不重要。

## STATUS-044：卡住的「运行中」、停止卡 120 秒、重连后不出状态，三处一起修（2026-11-20，未发版）

按 STATUS-043 的结论动手：

- **没跑完的步骤不再假装在跑**：`CenterHub.MarkInterruptedSteps()` 在发 `session_state` 前，
  对「有 `toolCall` 没 `toolResult`」的块补 `interrupted: true`（只在没有在跑的回合上做）。
  前端 `stepRunning()` / `stepStatusText()` 统一判断，被中断的显示「已中断」、灰空心点（`.step-dot.is-aborted`），
  不再一直转「运行中」。卡片状态点也把中断当错误色。
- **重连后重新要一遍状态**：`connect()` 里 socket 打开时，如果正看着某条对话，补发一次
  `open_conversation`；以前只发 `list_conversations`，线程就停在上次断开前的样子。
- **停止不再等 120 秒**：`abort` 单独走 `AbortAsync()`，`SendAsync` 超时 5 秒；
  超时就把子进程收掉、`SetStreaming(false)`、发一条 notice 再补 `session_state`。
  `EnsureLive` 靠 `Session.IsRunning` 判断，收掉之后下次发消息会重新起子进程。
- **关闭有总时限**：`ApplicationStopping` 里 `ShutdownAsync().Wait(10s)`，超时就先退出，不陪 SCM 耗。
- 验证（沙箱 Core，临时 home + 8909 端口，只按 PID 停自己起的进程）：
  往临时库塞「一条有结果、一条没结果」的消息 → `open_conversation` 回来
  `call-done interrupted=false`、`call-open interrupted=true`，`isStreaming=false` ✓。
- 出包：`dist/SevenStationCore-win-x64-0.4.1.msi` 43.7 MB（`c0fbac0de01de2b4…`）。

**踩坑（记进 AGENTS.md）**：测试脚本里 `taskkill /F /IM SevenStation.Core.exe` 按镜像名匹配，
会把用户正在用的正式服务一起杀掉，一小时内栽了两次，用户只好退回终端用 pi。
以后只按 PID 停自己 spawn 的进程。另外 `wix extension add WixToolset.Util.wixext/5.0.2`
**不带 `-g` 会返回 0 但什么都没装**，打包就报 WIX0144。

## STATUS-043：查到「断开后状态自相矛盾 / 停止卡住 / 看着像重连失败」的链路（2026-11-20，只调查未改代码）

用户现象：Core 服务停了 → 手动启动 → 客户端「已连接」但任务状态不明 → 点「停止」一直转 →
关掉客户端重开，线框里还挂着一条「运行中」。

证据（生产日志 + 对话库，只读）：

1. `2026-11-20 10:47:00.750 对话 c-426013b16dfa 起子进程 …` 之后，下一条是
   `2026-11-20 11:01:30.975 启动（Windows 服务）`，**中间没有「停止」行**——进程是被硬杀掉/超时终结的，
   回合没走完。同一段 `01:40:08 停止` 之后还继续服务了 30 秒（`open_conversation 失败 :: InvalidOperationException:
   ExecuteReader can only be called when the store…`），说明关闭时连接没断、宿主吊着——已在 `c86fc9e` 修掉。
2. 对话库 `messages` 最后一条（seq 844）是 `{"type":"toolCall","id":"call_00_ET_8Tlf8…","name":"bash"}`，
   **没有对应的 toolResult**。
3. `app.js` 里步骤行是 `const running = entry.kind === 'tool' && !entry.block.done;`（约 1224 行），
   没有结果的 tool 块永远画成「运行中」；而侧栏转圈看的是 Core 的 `conversation.working`，
   新进程里 `_live` 是空的 → 绿点。于是同一条对话「侧栏不转、线框转」，重启 Core、重开客户端都不会变——
   这个状态在 `messages.payload` 里，不在内存里。
4. 「停止」卡住：`abort` 走 `SimpleAsync → live.Session.SendAsync(..., TimeSpan.FromSeconds(120))`
   （`CenterHub.cs:2080`），子进程不回应就干等 **120 秒**，界面上就是一直转。

关于「重装后不自动重连」：前端 `connect()` 的 `close` 处理器是无限退避重试（1s→2s→…→15s 封顶），
令牌也不会因重启而变（`read_center`：`center.json` → `token.txt`，`token.txt` 只在缺失时生成）。
所以更可能是旧 Core 关闭时吊住 30 秒占着 8787，新 Core 起不来/绑不上，页面确实连不上；
叠加第 3 条那个卡住的「运行中」，看起来就像「没重连成功」。**推测，验证方式**：升级前让 Control 先等
`sc query` 到 STOPPED 再放行安装（现在已经 45 秒），或升级后查日志里有没有新的「启动」行。

要改的话四处（还没动手）：

- 打开对话/启动 Core 时，把「有 toolCall 没 toolResult」的尾巴标成中断，界面显示「已中断」而不是「运行中」。
- `session_state`/`open_conversation` 报 `streaming=false` 时，前端把本地 `session.streaming` 清掉。
- `abort` 单独给短超时（5 秒），失败就明确提示，别跟着 120 秒通用超时转。
- 关闭流程：断 WS（已做）+ 子进程退出上限（已有 8 秒），再给整体关闭一个总时限。

## STATUS-042：服务停不下来 → 重启超时 → 服务留在停止状态（2026-11-20，未发版）

- 用户报：重新探测仍提示找不到 Pi；手动改、重新探测、失败回填，三种情况都不会把服务拉起来。
- 查到的因果链（生产日志 + `%LOCALAPPDATA%\SevenStation.Control\control.log`）：
  1. `2026-11-20 10:02:55 Seven Station Core 停止` 之后，进程**又活了 30 秒**，期间客户端还在连、还在报
     SQLite 已释放的错——宿主在等 WebSocket 收尾。
  2. `CenterHub.ShutdownAsync()` 根本不断开连接，Kestrel 关闭要等连接结束，默认超时 30 秒才强断。
  3. Control 的 `restart()` 里 `wait_for(false)` 只等 20 秒（40×500ms），超时就 `?` 直接返回，
     **`sc start` 从来没发出去**，服务就这么留在「已停止」。
  4. 服务没起来 → Core 不会重新探测 → UI 看到 `piReady=false` → 「找不到 Pi」。三个现象其实是同一个原因。
- Core 改法：`CenterConnection.Abort()`（`Interlocked` 置位 + `WebSocket.Abort()`），
  `ShutdownAsync()` 先把所有连接 Abort 掉再收尾。
- Control 改法：停止等待放宽到 90×500ms（45 秒），而且**停不下来不再提前返回**，继续 `sc start`
  让真正的错误暴露出来；启动等待 60×500ms。UI 上如果发现服务没起来，直接提示
  「服务没起来，点上面的『启动』把它拉起来」，而不是含糊地说没找到 Pi。
- 实测（沙箱服务 `SevenStationCore-Sandbox`，自己的数据目录与端口，不碰生产）：
  - 挂着客户端时 `sc stop` → **603 ms** 变 STOPPED（改之前 30 秒起步）。
  - 同一沙箱上跑 `sevenstation-control.exe --do pi ""`（清空 + 重启）→ 整段 **703 ms**，结束后服务 RUNNING，
    Core 日志 `找到 Pi：C:\Users\7inaBranford\.pi\agent`，`settings.json` 回填正确。
  - 测完已删掉沙箱服务与临时目录。
- 出包：`dist/SevenStationCore-win-x64-0.4.1.msi` 43.7 MB（`e2a11355a8e4cdf4…`）。

## STATUS-041：深色模式下一堆写死的浅色底（2026-11-20，未发版）

- 现象：深色模式下正文里的表格、代码块、行内代码亮得刺眼，表头和白底行里的浅灰字几乎看不见。
- 原因：这些样式写死了浅色值，没走主题变量——
  `.md code` `#f3f3f5`/`#e8e8ee`、`.md pre` `#f7f7f9`、`.md tbody tr:nth-child(even)` `#fbfbfc`、
  `.think` `#fbfbfc`、`.tool-body` `#fafafb`、`.table-wrap thead th` `#f7f7f9`、`.log-tail`、
  `.step-detail pre`、`.dir-where`、`.option`、`.badge-soft`、`.dir-row:hover`、`.files-row:hover`、
  `.completion-item.is-active`、`.new-thread:hover`、`.pill-select:hover`、加载转圈的边框色。
  文字色也有两处硬编码：`.md a` 的 `#2f54c9`（深色下深蓝几乎看不见）、`.conn.ok` 的 `#1f7a4d`。
- 改法：全部换成主题变量（`var(--panel)` / `var(--active)` / `var(--border-strong)` / `var(--green)` /
  `color-mix(in oklab, var(--text) 4%, transparent)` 这类）。新增 `--link` 令牌：浅色 `#2f54c9`，深色 `#7ea6ff`。
- 顺手修掉一个一直没生效的东西：`toolCard` 里状态点是按 `state ok/err/running` 这类 **class** 设的，
  样式表里却只写了 `[data-state="ok"]` 选择器，所以那个点一直是透明的。补上 `.state.ok/.err/.running`。
- 出包：`dist/SevenStationCore-win-x64-0.4.1.msi` 43.7 MB（`293df8289abe421a…`）。
- 未验证：深色主题的实际观感（截不了 WebView2 的图），需要用户看一眼。

## STATUS-040：Control 里改 Pi 目录，打一半字被清掉（2026-11-20，未发版）

- 现象：点「更改」进入输入态，输到一半输入框就不能输了，而「保存 / 取消」还杵在原地。
- 原因：Control 每 3 秒 `publish()` 一次（`main.rs` 的 poller），页面收到 `state` 就整份 `render()`，
  里面那行 `el('piDir').textContent = ...` 直接把单元格的子节点换掉——输入框连同上半截字一起没了；
  而按钮是独立元素、只切了 `hidden`，所以还留着。3 秒一次，正好是「改一半就断」。
- 改法：输入态（`el('piInput')` 存在）时不碰 Pi 那一行；`applyPiDir()` 等待期间另立 `piBusy` 标志，
  免得「正在重启…」那行每 3 秒被推送刷回「还没配」。
- 出包：`dist/SevenStationCore-win-x64-0.4.1.msi` 43.7 MB（`9a0c71f923a10d87…`）。

## STATUS-039：只认了一种 Pi 装法——npm 装法现在也认（2026-11-20，未发版）

- 用户贴的截图摊牌了：他那台 Pi 是 **npm 版**，目录是
  `C:\Users\wakab\AppData\Local\pi-node\current`（`pi` / `pi.cmd` / `pi.ps1` +
  `node_modules\@earendil-works\pi-coding-agent\dist\bundle\cli.js`），数据在 `C:\Users\wakab\.pi`。
  而 Seven Station Core 只认官方安装包那种布局（`<家>\.pi\agent\bin\pi-launcher.js`），于是判定成「没有 Pi」。
  `pi-launcher.js` 确实是 Pi 自己的一部分（本机 `<家>\.pi\agent\bin\` 里就有），只是 npm 装法没有它。
- Core 改法：
  - `PiLocator.ResolveLaunchScript()`：先找 `bin\pi-launcher.js`，没有再读
    `node_modules\@earendil-works\pi-coding-agent\package.json` 的 `bin.pi`（回退 `dist/bundle/cli.js`、`dist/cli.js`）。
    `LauncherPath`、`EnsureInstalled`、`--help` 探测、`PiSession` 起子进程全都走它。
  - `IsPiDirectory()` 取代原来写死的 `File.Exists(bin/pi-launcher.js)`，探测与校验都用它。
  - 探测位置补 `<家>\AppData\Local\pi-node\current`（每个用户档案都看）；`ResolveNode` 补「Pi 目录旁边的 node.exe」。
  - 会话目录：官方装法 `<家>\.pi\agent\sessions`，npm 装法 `<家>\.pi\sessions`，`PiLocator.SessionsDirectory()` 挑存在的那个；
    `PiSessionLibrary.Root` 与 `PiAgent` 的「会话目录」统一用它。`HomeOf()` 也能从 npm 目录反推家目录。
- Control 同步：`pi_entry()` 两种入口都认，「重新探测」「更改」不再把 npm 装法当成无效目录；
  `derive_home()` 支持 `<家>\AppData\Local\pi-node\current`。
- 实测：造一份 npm 布局（package.json + dist/bundle/cli.js）→ Core 用 `PI_AGENT_DIR` 指过去，
  `settings.json` 里 `Agents.pi.Directory` 就写成了那个目录；Control `--do pi <npm 目录>` 退出码 0，
  随便指个 `E:/tmp` 仍然退出码 4。
- 出包：`dist/SevenStationCore-win-x64-0.4.1.msi` 43.7 MB（`90bb9663c0071acc…`）。
- 未验证：真机上 npm 版 Pi 能不能正常起会话（要用户那台才能试）。

## STATUS-038：Control 改 Pi 目录的四个毛病（2026-11-20，未发版）

用户报「点了重新探测反而把已有的路径弄没了，明明就是常规的 `C:\Users\7inaBranford\.pi\agent`」。

- **这条链路本身是通的**（本机按服务账户复现整条流程）：
  `sevenstation-control.exe --do pi ""` → `settings.json` 的 `Agents.pi.Directory` 变空、`Listen` 保留；
  再起 Core → 日志 `找到 Pi：C:\Users\7inaBranford\.pi\agent`、`配置里缺的 Agent 已补上`，
  文件回填正确。用户那台当时为什么没找到，日志里没有 `找到 Pi`，复现不出来。
- 但顺着查发现四个真问题，都修了：
  1. **读完状态太早**：`invoke('set_pi_dir')` 之后立刻 `read_state`，服务还没起来就读，
     于是显示「还没配」——人会以为探测失败。改成轮询最多 15 秒，等到 `piReady` 为止。
  2. **探测失败会丢原值**：现在记住改之前的路径，探测不出来就自动填回去并告知。
  3. **写配置会抹掉整份**：`write_pi_dir` 原来读失败就从空对象开始写，能把 `Listen` 等一起抹了。
     现在「读不懂就拒绝写」（实测：坏 JSON → 退出码 4、文件一字未动）。
  4. **编辑态太脆**：`input` 的 `blur` 直接取消编辑，粘贴时一失焦刚贴的就没，回车也落空。
     去掉 blur 取消，改成显式「保存 / 取消」按钮（改变/重新探测两个按钮在编辑态隐藏），
     键盘仍然支持 Enter 保存、Esc 取消。
- 出包：`dist/SevenStationCore-win-x64-0.4.1.msi` 43.7 MB（`5166c07da24883bc…`）。

## STATUS-037：点路径没反应——服务开不出用户桌面的窗口（2026-11-20，未发版）

- 现象：装了服务版之后，正文里点可点路径，资源管理器不弹。
- 原因：`reveal_path` 由 Seven Station Core 执行，而 Core 是 Windows 服务，`Process.Start("explorer.exe")`
  落在**会话 0**，用户桌面永远不会出现窗口；`Process.Start` 不报错，所以界面既没提示也没动作。
  生产日志里没有「打开路径失败」，本机 `Get-Process explorer` 也只有会话 1 的那一个——都对得上。
- 改法：让壳去开。桌面客户端新增 `reveal_path` 命令（`src/SevenStation.Desktop/src/main.rs`），
  `build.rs` 的 `AppManifest` 与 `capabilities/center.json` 同步登记（`allow-reveal-path`，
  已确认生成在 `gen/schemas/acl-manifests.json`）。页面里 `revealPath()` 优先调壳，
  壳不认账（浏览器、手机）才退回 Core——那条路至少会回一句「找不到这个路径」。
- 连带：**这次两个包都得装**。核心逻辑在 Core 的 wwwroot，新命令在客户端壳里，缺一个都点不开。
- 出包：Core `34e3fee99838b52e…`（43.7 MB）、客户端 `afcae29c390bf0c6…`（3660 KB）。
- 未验证：真实点击是否弹出资源管理器（这台机器的会话 0 无法验证，只能由用户在桌面点一次）。

## STATUS-036：工作过程只留最新一条但能翻出来，细节改成看得懂的写法（2026-11-20，未发版）

- **翻不出已完成步骤**：`workGroup` 里 `work.slice(-1)` 是「只画最新一条」，画完就没了——展开/收起只能操作整组，
  前面完成的步骤根本不在 DOM 里。现在会全部画出来：干活时最新那条直接摆在正文，
  其余的收进「前 N 步已完成」的折子里（`work-more` / `work-earlier`），点一下就展开，再点收起。
  跑完之后整组照旧按状态折叠。
- **就地更新认错行**：`updateLiveTurn` 原来取 `.work-body .step` 的第一个，加了折子之后可能抓到折子里的旧行。
  改成只认 `.work-body` 的直接子节点、按 `data-step`（工具调用 id）比对；对不上就整轮重画，
  对上才就地改文字。
- **细节全是原始 JSON**：`toolCard` 以前把 `args` 原样 `JSON.stringify` 加整段输出倒进 `<pre>`。
  现在按工具给分段（`toolSections`）：`read` 给文件 + 行范围 + 内容，`bash` 给命令 + 输出，
  `edit/multi_edit` 给「原来 / 换成」两条（红底 / 绿底），`write` 给写入 + 内容，
  `web_search` / `fetch_content` / `grep` / `glob` 各给对应的字段，其余退回参数 JSON。
  输出超过 80 行就掐头 60、留尾 20，中间标「…省略 N 行…」；路径用 `shortenPath` 相对当前工作区显示，
  点一下能在文件面板里打开。
- 加工放在前端（`wwwroot/app.js`）而不是 Core：事件里该有的字段都有，加工只是排版；
  前端改了两端（桌面与手机共用一份 wwwroot）同时生效，也不用动库里的历史 payload。
- 验证：`shortenPath` / `trimOutput` / `toolSections` 用 node 逐类跑过（read 带 limit、read 长文件、
  bash、edit、write、未知工具出错），分段与截断都对；界面实际观感没法在这台机器上截图。
- 出包：`dist/SevenStationCore-win-x64-0.4.1.msi` 43.7 MB（`0a01ea231366fd88…`）。

## STATUS-035：追加输入改为「回合边界」送出，不再等整轮结束（2026-11-20，未发版）

- 用户报的现象属实：`DeliverQueuedAsync` 只在 `agent_settled` 里调用，也就是整轮任务彻底结束后才把
  排队的第一条送出去，剩下的还要再等一轮——一个跑五分钟的任务，追加的话要等五分钟才生效。
- 改法：在 `turn_end`（模型这一轮回答 + 它的工具调用结束）就把队首那条交给 Pi，带
  `streamingBehavior: "steer"`，Pi 会在下一次调模型前采用它。`agent_settled` 那条保留，作为兜底
  （整轮结束后还有剩的就当新一轮起点）。一次仍然只送一条。
- 停止保护：新增 `Live.StopRequested`（`abort` 时置位、`agent_settled` 清掉），按过停止就不再往 Pi 塞，
  排队的留在面板里由用户自己决定。只在 `live.Streaming` 时送，避免空闲时带 steer 出错。
- 队列仍然由 Seven Station Core 自己持有，所以「编辑」照旧可用：条目在 panel 里的时候能改，
  被回合边界送出去之后就改不了了——和 Pi TUI 里 alt+Q 的可用窗口一致。删除/清空也照旧。
- 实测（临时实例 8899，多步任务 + 中途追加）：
  `6.6s` 入队（queue_state=1）→ `9.8s` 队空（已在回合边界送出）→ `10.1s` 追加的话落地 → `16.5s` 整轮结束。
  日志里没有「送出排队消息失败」。
- 出包：`dist/SevenStationCore-win-x64-0.4.1.msi` 43.7 MB（`e35ea0b156b69a8c…`）。

## STATUS-034：Control 改 Pi 目录被 ACL 挡了 + 待发图片挪到空隙里（2026-11-19，未发版）

- **`Command set_pi_dir not allowed by ACL`**：用户点的是「重新探测」（空路径 = 清掉后让 Core 重找），
  与「更改」走的是同一条命令，ACL 一挡两个按钮都动不了。新增壳命令要登记两处，我只做了一处。
  `src/SevenStation.Control/build.rs` 的 `AppManifest::commands` 补 `"set_pi_dir"`，
  `capabilities/control.json` 的 `permissions` 补 `allow-set-pi-dir`。
  核对 `gen/schemas/acl-manifests.json` 里已经出现 `allow-set-pi-dir`，权限这次真的生成了。
  （桌面客户端那边一直是这么要求的，AGENTS.md 里也记着「新增壳命令要在 build.rs 登记」，这次漏的是能力表。）
- **粘贴图片把正文顶上去**：`.attachments` 原本是 `.composer` 里的普通流元素，多一行就把上面正文区挤下去。
  现在和提示合并成一个 `.composer-dock`（`position: absolute; bottom: 100%`，容器 `pointer-events: none`，
  只有 `.attachments` 打开点击），两者都不参与布局，正文区纹丝不动。
- **那个叉太丑**：原来是个默认样式的 `<button>×</button>`，浏览器给它画了边框。
  改成 20px 圆形按钮 + 11px 的 SVG 叉（`stroke-width 1.4`），平时只有淡淡的叉，悬停铺一层 `--border`。
  文件名超长时按 260px 封顶、省略号收尾，留 `title` 看全名；缩略图 22px 圆角 5px；
  底色从写死的 `#f7f7f9` 换成 `var(--panel)`，深色主题不会再冒出白块。
- 出包：`dist/SevenStationCore-win-x64-0.4.1.msi` 43.7 MB（`7672200fcbacbb74…`）。
- 未验证：界面观感（叉的样子、图片条浮在空隙里的实际位置）没法在这台机器上截图，需要人眼确认。

## STATUS-033：安装时自动收掉在跑的程序（2026-11-19，未发版）

- 只靠 `util:CloseApplication` 不行：它发的是关闭消息，而 Control 收到关闭请求是 `prevent_close` + 缩回托盘
  （`src/SevenStation.Control/src/main.rs:232`），进程还在、exe 继续被占着，装完还是旧程序。
  便携方式跑的 Core 更是没人管。
- 改成 taskkill：`WixQuietExec`（Util 扩展）执行
  `taskkill /F /T /IM SevenStation.Control.exe /IM SevenStation.Core.exe`（客户端包只有 `/IM SevenStation.exe`）。
  `/T` 连 Pi 子进程与 WebView2 的浏览器进程一起带走，不留孤儿。
- 装与卸各一条：`KillRunningOnInstall` 在 `InstallFiles` 前、「`KillRunningOnRemove`」在 `RemoveFiles` 前。
  服务仍然由 `ServiceControl` 先停（`StopServices`=1900 早于 3999）。
- 踩到两条 WiX 规矩：`BinaryRef` 不是元素（`WIX0005`），扩展的 CA 二进制直接用
  `BinaryRef="Wix4UtilCA_X64"` 属性引用即可；同一个 Action 在序列里只能出现一次（`WIX0091`），
  所以装/卸各建一条 CA。CA 用 `Execute="immediate"`——WixQuietExec 靠与 CA 同名的 Property 取命令，
  deferred 方式拿不到。
- 核对 MSI（`CustomAction` / `InstallExecuteSequence` 两张表）：类型 65（immediate）、
  3999 < 4000、3499 < 3500，命令串与预期一致；两个包都通过。
- 出包：Core `c26414fcf6445af…`（43.7 MB）、客户端 `58c23878860d0596…`（3660 KB）。
- 未真机验证：装的时候真的把托盘里的 Control 杀掉这件事，得在别人的机器上装一次才知道。

## STATUS-032：可点位置双管齐下——渲染器兼容 + 给 Pi 的写法约定（2026-11-19，未发版）

- 渲染器（`wwwroot/app.js` 的 `decorateLinks`）：
  - 行内代码（反引号）里的路径也做成链接；只跳过 `a` 与代码块 `pre`。模型爱把路径包进反引号，这条解决了一大半。
  - 新增引号包裹的路径：`"E:\My Files\notes.md"` 整段识别，引号本身不进链接，也不会被句末标点裁剪。
  - 裸路径不再吞中文标点（`，。；：！？、（）【】《》「」『』`），否则「E:\a\b，然后」整句都成了链接。
  - 验证（node 逐条跑）：裸路径、带空格引号路径、反引号路径、UNC、网址带句号、中文逗号结尾、无路径的普通文字，七种输入结果都对。
- 给 Pi 的写法约定：新增 `src/SevenStation.Core/Agents/pi-guidance.md`（随程序集输出），
  `PiSession.Start` 用 `--append-system-prompt <内容>` 注入。Pi 的这个参数只吃文本，所以 Core 自己读文件再传。
- 兼容兜底：`PiLocator.SupportsAppendSystemPrompt` 先跑一次 `node <agent>\bin\pi-launcher.js --help`
  看有没有这个参数（老版本遇到不认识的参数会直接退出，不能让聊天整个挂掉），结果按进程缓存。
- 实测：
  - 子进程命令行里出现 `--append-system-prompt`（父进程是测试实例）→ `injected=YES`。
  - 问「把这两个文件的完整路径发给我」，回复就是裸绝对路径 + 裸网址，没有反引号也没有相对路径。
- 出包：`dist/SevenStationCore-win-x64-0.4.1.msi` 43.7 MB，SHA-256 `a103b25e6d5d4f26679926011a17ae1730a7dbea84dd8b020fca251b8febdeac`。
- 界面观感（链接在反引号里的样子）还没人眼确认过。

## STATUS-031：服务的 Pi 探测补上用户变量与任意盘用户档案（2026-11-19，未发版）

- 用户反馈：他们机器上 `pi` 直接能跑（Pi 装在 PATH 上），Core 却报「还没有配置 Pi」。
  原因有两层，都是因为 Seven Station Core 跑在 **LocalSystem** 下：
  1. `Environment.GetEnvironmentVariable("PI_AGENT_DIR")` 只拿到**机器级**变量，用户在「环境变量」
     对话框里设的是 `HKEY_USERS\<SID>\Environment`（用户级），服务账户根本看不到。
  2. 用户档案扫描写死了 `C:\Users\*`，家目录在别的盘或自定义路径的用户直接漏掉。
- 改法（`CoreSettings`）：
  - 新增 `UserEnvironmentPiDirectories()`：遍历 `HKEY_USERS\<SID>\Environment` 读 `PI_AGENT_DIR`，
    支持 `%VAR%` 展开；hive 没挂载（用户未登录）时跳过。
  - 新增 `UserHomes()`：从 `HKLM\...\ProfileList\<SID>\ProfileImagePath` 取全部用户家目录（任意盘、任意路径），
    再补 `C:\Users\*` 兜底；跳过 `systemprofile` 与 `Default`。
  - `ProfileCandidates()` 改用 `UserHomes()`。
  - 程序集级 `[assembly: SupportedOSPlatform("windows")]`（读注册表、跑服务本来就只对 Windows 成立），
    消掉 CA1416；`Microsoft.Win32.Registry` 包引用不需要，net10.0 自带。
- 实测：把 `PI_AGENT_DIR=E:\tmp\fake-pi` 写进用户级注册表（服务账户读不到的位置），
  冷启动一个临时实例，`settings.json` 的 `Agents.pi.Directory` 就是 `E:\tmp\fake-pi`——这条路径以前必然漏。
  测完已删除该注册表值、清掉临时目录。
- 出包：`dist/SevenStationCore-win-x64-0.4.1.msi` 已含本次改动（43.7 MB）。

## STATUS-030：Seven Station Control 里能改 Pi 安装目录了（2026-11-19，未发版）

- 起因：另一个用户装完之后 `list_models` 一直报「还没有配置 Pi」。Core 的自动探测只扫
  `C:\Users\*\.pi\agent\bin\pi-launcher.js`，Pi 装在别处（或没装在系统盘家目录）就找不到。
- Control 的「连接」区加了一行 **Pi 安装目录**：显示当前配置（读 `settings.json` 的 `Agents.pi.Directory`），
  不可用会显示一行提示；「更改」就地变输入框（Enter 存、Esc 取消），「重新探测」把目录清空、重启服务让 Core 重新找。
- Rust：`Snapshot` 加 `pi_directory` / `pi_ready`；`set_pi_dir()` 先校验 `bin/pi-launcher.js` 存在，
  再走提权写配置（`--do pi <path>`）；`write_pi_dir()` 改 `Agents.pi` 只动 `Directory`/`Home`，
  `Node` 等其它键保持不变，`<用户>\.pi\agent` 这种标准位置顺手推出家目录；写完重启服务。
- 校验在提权入口里也做了一遍，绕不过去。实测三种情况都对：`E:/tmp` → 退出码 4 且配置不动；
  清空 → `Directory` 变空、`Home` 保留；设好 → `Directory`/`Home` 正确、`Node` 原样保留。
- 出包：`dist/SevenStationCore-win-x64-0.4.1.msi` 已含新版 Control。界面观感需要人眼确认。

## STATUS-029：安装包的版本倒退已修（2026-11-19，未发版）

- `scripts/build-installer-center.ps1`：FileVersion 改成 `0.<年>.<月日>.<时分>`（如 `0.26.1119.2211`）——
  四段各 ≤ 65535、随构建单调递增，且一定大于历史上的 `0.4.39632.0`。不再取模，不会回绕。
- 两个 wxs 都加了 `util:CloseApplication`（挂在 `<Package>` 下，父元素只能是 Package/Module/Fragment）：
  升级前先关掉在跑的 `SevenStation.Core.exe` / `SevenStation.exe`。两个构建脚本都加了
  `-ext WixToolset.Util.wixext`，该扩展已装到 wix 的全局扩展目录。
- 已核对（由脚本重建的两个 0.4.1 MSI）：`Wix4CloseApplication` 表里分别有
  `CloseCore → SevenStation.Core.exe`、`CloseClient → SevenStation.exe`；Core 的 exe 版本
  `0.26.1119.2211`、客户端 `0.4.1.0`。服务那侧本来就有 `Stop="both" Wait="yes"`，占用这条路是通的。
- **没发版**：`<Version>` 仍是 0.4.1，没打新标签。`dist/` 里的 0.4.1 安装包已经是打了补丁的版本，
  与线上已发布的 0.4.1 资产字节不同，下次发版直接用。
- 未验证：拿 0.4.0 真装一次再升级到现在这个包（要重装旧版本，没做）。

## STATUS-028：0.4.1 升级把 Core.exe 装丢了（2026-11-19）

- 现象：用户在自己机器上装 0.4.1 的 Core MSI，安装报成功、ARP 显示 0.4.1，但
  `C:\Program Files\SevenStation Core\SevenStation.Core.exe` 不存在、`SevenStationCore` 服务也没注册；
  Seven Station Control 起成便携模式，弹「没找到 SevenStation.Core.exe」。
- 根因（用户先停了服务，排除占用）：**FileVersion 倒退了**。构建脚本用「UTC 秒数 % 60000」当第三段，
  0.4.0 出过 `0.4.39632.0`，0.4.1 回绕成 `0.4.11411.0`。两个 MSI 里 `CoreExecutable` 组件 GUID 相同
  （`{86036D2D-…}`），Windows Installer 见到目标位置是「更高版本」就跳过替换，组件却记成已安装，
  旧的卸载再把文件删掉 —— 最后 exe 与服务注册（挂在同一组件上）一起没了。
  其余文件没事：DLL 的 AssemblyVersion 是 0.4.1（更新），`wwwroot`/`json` 无版本号按内容比对。
- 处理：`msiexec /fa {976887C6-70AC-4EE9-9EA4-2174D2F41D72} /qn` 修复安装，文件与服务都回来了，
  `127.0.0.1:8787` 返回 200。
- 待修（0.4.2）：在 MSI 里用 `util:CloseApplication` 在 InstallFiles 之前关掉正在跑的
  `SevenStation.Core.exe` / `SevenStation.exe`，并给 WiX 加 `WixToolset.Util.wixext`；
  升级前先停服务这条写进发布说明的升级注意事项。
- 影响面：所有从 0.4.0 升级的机器都会碰到（服务默认常驻），不是个例。

## STATUS-027：0.4.1 发布（2026-11-19）

- 版本号三处改到 `0.4.1`（Core csproj、两个 Cargo.toml、两个 tauri.conf.json），
  发布说明 `docs/release-notes/v0.4.1.md` 过门禁（40 行、分类、链接到 `v0.4.1` 下的 STATUS）。
- 出包：`SevenStationCore-win-x64-0.4.1.msi`（43.3 MB，SHA-256 `54f96072…df7736`）与
  `SevenStation-win-x64-0.4.1.msi`（3.2 MB，SHA-256 `b6d07af3…65e53e9a`），MSI 里 ProductVersion 都是 0.4.1。
  构建信息表在 `build/release/v0.4.1.md`，源码提交 `e77e04e`。
- `main` 与标签 `v0.4.1` 用 SSH 推；Release 由用户在自己会话里执行 `gh release create` 建好。
  核对：标题 `v0.4.1`、非草稿、四个资产（两个 MSI + 两个 .sha256）无显示标签、字节数与本地一致；
  把两个包下载回来算 SHA-256，与本地逐字节一致；正文与 `build/release/v0.4.1.md` 完全相同（40 行，含构建信息表）。
- `gh` 这次踩到：新版 gh 把 token 存进 Windows 凭据管理器，`hosts.yml` 里只剩用户名，
  所以以 SYSTEM 身份（本会话）跑 `gh` 永远 invalid；发布命令要让用户在自己的会话里跑。
- 构建环境的两个坑：`dotnet publish` 卡在还原是 MSBuild server 的问题，设
  `DOTNET_CLI_DO_NOT_USE_MSBUILD_SERVER=1` 后 48 秒过；WiX 的 UI 扩展按系统账户档案找，
  `%USERPROFILE%` 覆盖无效，扩展要复制到 `C:\Windows\system32\config\systemprofile\.wix\extensions`。
- 没做真机安装/升级测试（生产环境隔离：不许覆盖用户正在用的 0.4.0）。

## STATUS-026：进度类操作一条通知到底（2026-11-19）

- 用户定的规则：一秒钟内完不成的操作，用**同一条**通知从「进行中（转圈）」翻成结果，
  不要开始弹一条、结束再弹一条；一次性提示（如模型回退）几秒后自己消失就行。
- 压缩：点按钮先挂一条「正在压缩上下文」+ 转圈，`compaction_end` 时同一条改成「上下文已压缩」
  （3.2 秒后消失）；Pi 自动触发的压缩没点过按钮也会补上这条。120 秒没结束就改成「压缩好像没结束」。
- 停止：`requestStop()` 挂一条「正在停止」+ 转圈，`agent_settled` 回来按 `event.aborted` 翻成
  「已停止」或「本轮已结束」；15 秒没回音提示「还没停下来，可以再点一次」。进程退出也收尾。
- 实现：`statusToast()` 返回可 `update()/remove()` 的句柄，样式 `.toast.is-busy` + `.toast-spin`。
- 动画：进场往上冒（`rise`）；退场分两段——先整块淡出下沉 150ms（文字和框一起走），
  透明后再把高度收成 0（120ms，这时看不见框，只有后面的卡片平滑上移）；
  换文案时新字淡入、卡片高度按新旧差值 200ms 过渡，变长变短都不跳。
- 未验证：动画观感（需要在界面里点一次压缩或停止看那张卡片翻面与收起）。
## STATUS-025：通知挪进正文与输入框之间的留白（2026-11-19）

- 用户定的界面规则：那块留白平时没信息，瞬时的通知就该放这儿，不要浮在右下角挡内容。
- `#toasts` 从根容器挪进 `.composer`（第一个子元素），`.toasts` 改成
  `position:absolute; bottom:100%; left/right:24px`，贴住输入区上沿、只向上叠，绝对定位所以不顶动布局。
- 样式从深色药丸改成浅色卡片（边框 + 10% 底色），warning / error 用边框颜色区分；
  `pointer-events:none`，通知不吃点击。
- 未验证：观感（需要在界面里触发一条通知看一眼）。

## 待办：批三的约定（2026-11-19 用户定）

新对话沿用上次的模型与思考等级：**全局一份**（不按工作区分）、只记**手动切换**、
继承的模型不在清单里时**弹一条简短通知**（不用详细）。还没写代码。

## STATUS-024：发送状态三态与正文里的地址路径（2026-11-19）

- **发送状态**：气泡左边一个 14px 小圈，`sending` 转、送达淡出、失败变红圆底感叹号（挖空）。
  失败时点它弹小面板：取消 / 删除这条 / 重新发送（重发沿用原文与图片，圈转回去再发一次）。
  成功后不撤气泡、不闪一下——回显那条就地换成正牌消息，只把圈淡掉。失败时气泡不再描红边（用户去掉的）。
  回显条目本来就在 `session.items` 里，`turnsOf()` 会画；**别再额外补画一遍**（踩过：气泡变两条）。
  只有从 `raw` 重建 items 的地方（`onOlderMessages`）要接回还没确认的那些。
- **地址与路径可点**：`renderMarkdown()` 外面包了 `decorateLinks()`，正文里的 `http(s)://`、
  `C:\...`、`\\server\share` 会变成链接（跳过 `a`/`code`/`pre`）。网址走新窗口打开；
  绝对路径发 WS `reveal_path`，Core 用 `explorer.exe`（目录直接开、文件用 `/select,`）打开，
  打不开回 `notice` 轻提示。
- 演示开关：`SEVENSTATION_DEBUG_FAIL_PROMPT=1` 时每句话都当场失败，用来看红圈。
- 验证：`node --check` 通过、构建 0 错误、正则单测（URL/盘符/UNC/句末标点/括号）通过；
  `reveal_path` 打不存在的路径回 `notice: warning 找不到这个路径`。用户在测试实例上确认：
  首发的气泡只有一个、红圈点的面板「重新发送」「删除这条」都符合预期（重发后转圈并送达、淡出）。
## STATUS-023：发出去立刻看得见（2026-11-19）

- 问题：说完话到界面上出现自己的气泡之间要等 3~4 秒（实测），因为气泡要等 Pi 回 `message_end`
  才画出来；同时「工作中」也要等 `agent_start`。观感上就是卡住。
- 做法：`submitPrompt()` 在发送前先 `echoPrompt()` 把这句话画进对话，同时把会话标成 streaming，
  「工作 N 秒」立刻开始走；Core 确认后（真正的用户消息到达）用 `echoAt` 把回显换成正牌，不重复。
  提示失败时 `dropEchoes()` 撤掉回显，避免留一条其实没发出去的话。
- 排队的情况不回显：那时这条还没发出去，面板才是它的位置。
- 验证：`node --check` 通过、构建 0 错误；用户在测试客户端确认「气泡立现、停止键与计秒同时切换、
  没有重复的用户消息」。
## STATUS-022：三处「界面在说谎」修掉（2026-11-19）

- 侧栏「工作中」指示器时有时无：`SendConversationList` 只在 list/new/rename/delete 时推送，
  流式开始和结束都不推，客户端也不本地改 `working`。现在状态变化统一走 `SetStreaming()`，
  它会在状态真的变化时 `BroadcastConversations()` 给所有连接。
- 新对话模型显示成 GLM-5.2：新对话 `conversations.Model` 为空，客户端 `currentModel()` 兜到
  模型列表第一条（`v2ex/coder`，显示名 GLM-5.2），而实际跑的是 Pi 的默认。现在 Core 读
  `<agent>/settings.json` 的 `defaultProvider` + `defaultModel`，用缓存列表补全字段后塞进
  `state.model`，胶囊显示的就是真正在跑的模型。
- 模型缓存永不过期：`models` / `thinkingLevels` 加上 `modelsAt` 时间戳，24 小时后自动重取；
  模型面板底部加了「刷新」，发 `list_models` 带 `force: true` 当场重取。
- 验证：临时实例（8899）跑一次真实对话，实测 `state.model = magpie/auto/deepseek-v4.1-flash`、
  `conversation_list` 在开始时 `working=true`、结束时 `working=false`、`modelsAt` 落库。
  界面观感仍需人眼确认。

## STATUS-021：对话区细节与追加输入队列（2026-11-19，开发中）

- 目标：用户提的六条界面问题——自己发的消息认不出来、左侧栏「工作中」指示器不刷新、工作中
  输入卡片被提示行顶高、输入区与正文太挤、步骤刷屏、步骤行悬停时闪、往上翻被拽回底部。
- 已落地（本地提交，未出包）：
  - 用户气泡右对齐加色，三档（跟随主题 / 微信绿 / 薄荷）并入设置页「外观」卡，默认跟随主题。
  - 输入卡片常驻灰影，聚焦时叠蓝色光环，灰影保留；提示行固定预留一行；正文底留白 44 px。
  - 工作中只留最新一条步骤，上一步一完成就折进摘要行；整轮结束后收成一行「工作 N 步」。
  - 正在跑的那一轮改为就地更新步骤文字，不再整轮重建——悬停时不再闪。
  - 滚动只在离底 24 px 内才跟随（原来 90 px），`message_start` / 用户消息落地不再强制拉到底。
  - 追加输入改由 Seven Station Core 自持队列：可看、可改单条、可删单条、可清空，
    这一轮结束后依次送出（`agent_settled` 触发）。Pi 那边的队列命令只有 `clear_queue`，单条改不了。
- 验证：`dotnet build SevenStation.slnx` 0 错误；临时 home + 8899 起核心，脚本走 WebSocket 实测
  「排队两条 → 编辑一条 → 删一条 → 清空」，并确认「本轮结束送出一条、下一轮送出下一条」，
  `session_state` 里带回队列。用户在测试客户端上验过气泡、间距、阴影、步骤收纳、面板与编辑流程。
- 测试中修掉两处：`queue_state` 被错放进 `onEvent()` 导致面板不出现；按停止时未判断
  `agent_settled.aborted`，把排队内容当成下一轮送了出去。编辑改为「取回输入框」。
- 未验证：编辑到一半该条被送出/删除时的自动退出路径（用户跳过）。界面截图仍无（SYSTEM 身份起不了无头浏览器）。
- 未做：左侧栏指示器（`SendConversationList` 只在 list/new/rename/delete 时推，流式开始结束不推）、
  新对话模型的假显示（兜到列表第一条 GLM-5.2）、模型缓存永不过期、新对话继承上次的模型与思考等级。

## 已收口：图标与安装程序画面

- 图标不再是手画：`design/make-icons.py` 用 Segoe UI Semibold 的 π 按包围盒栅格化，一次产出
  Control 的 `icon.ico`/`tray.png`、客户端的深底 `icon.ico`、网页用的 `mark-light.png`/`mark-dark.png`。
- 安装程序画面：`design/make-installer-art.py` 生成 `installer/assets/banner.bmp`（493×58）与
  `dialog.bmp`（493×312），两个 wxs 用 `WixVariable` 指过去，`Icon + ARPPRODUCTICON` 给「应用和功能」配图标。
- 真跑一次向导的截图在 `design/shots/msi-wizard-real.png`：顶栏会被 493×312 的对话框底图盖住，
  页面上看不到 banner；要留顶栏得改底图尺寸，WiX 那个控件尺寸固定，塞进去会拉伸，所以这版就是没有顶栏的样子。

## STATUS-001：Pi 桌面界面能开会话并流式对话

- 做了什么：.NET 10 WPF 窗口托管 WebView2；C# 侧管 `pi --mode rpc` 子进程，一条命令一个
  相关响应、事件原样转发给页面；界面实现会话列表（按工作目录分组）、历史渲染、流式正文与
  思考块、工具卡片、扩展弹窗与状态栏、模型与思考等级切换、上下文用量与压缩。
- 验证方式（2026-11-17，真窗口 + CDP 驱动真实交互）：
  - 冷启动到 `get_state` 响应 4.4 秒，关 stdin 后 0.25 秒退出，退出码 0。
  - 新建会话、发送 prompt、首个 `text_delta` 到 `agent_settled` 全通，正文与思考块落在页面上。
  - 点击侧栏已有会话可续聊：历史 7 条消息、工具卡片 1 张（bash，105 毫秒）渲染正确。
  - 模型下拉 17 项、思考等级、上下文用量（1% · 18k/1000k）都来自真实响应。
  - 扩展状态栏能显示 Pi 扩展推的 `setStatus`，ANSI 色码已剥掉。
- 边界：图片只作为附件随文本发送，`@文件` 补全没做；终端面板没做；扩展弹窗只在
  select / confirm / input / editor 四种上验证了渲染路径，没有真实扩展触发过全流程。
- 证据：`dotnet build` 0 警告 0 错误；界面截图在当时的临时目录，未入库。

## STATUS-002：仓库定名 SevenStation 并推到公开远端

- 按用户要求把项目搬到当前工作目录，仓库名与目录同名（均为 SevenStation），
  程序集、命名空间、exe、日志与界面品牌一并改名，避免同一产品留两个名字。
- 验证：`dotnet build` 通过，`scripts/ui-check.mjs` 在改名后重跑通过；`git log` 保留原有提交。
- 记录：那次 `gdi32full.dll` 崩溃（`0xc0000409`）由用户指认为本机 MacType 注入所致，
  不是代码问题，已写进 `AGENTS.md` 的已知坑。

## STATUS-003：拆成 Seven Station Core + 客户端，多端共用一份会话

- 用户 2026-11-17 定下目标形态：一套 Seven Station Core 负责跟 Pi 打交道，PC 与手机都连这套 Seven Station Core；日后客户端再加
  host 能力，用 Seven Station Core 的 Pi 操作别的设备。原「只做 PC 端」的约束作废，见 `docs/DECISIONS.md`。
- 改了什么：新增 `src/SevenStation.Core`（ASP.NET Core，管 pi 子进程、会话扫描、`/ws`、
  托管前端）；桌面端退化成 WebView2 壳，加载 Seven Station Core 地址；`AppBridge` 变成 `CenterHub`，
  命令应答回发起连接、会话事件广播给所有连接。前端从 `chrome.webview` 桥换成 WebSocket。
- 安全：Seven Station Core 默认只监听 `127.0.0.1:8787`；`/ws` 要令牌，令牌文件在 `%LOCALAPPDATA%\SevenStation.Core\token.txt`。
- 验证（2026-11-17，真窗口 + CDP + 第二个 WebSocket 客户端）：
  - `scripts/ui-check.mjs` 通过：连接状态「已连接」、新会话、流式、收尾、侧栏刷新。
  - 第二个客户端 `list_sessions` 拿到同一份会话（1 条），`open_session` 拿到 3 条历史。
  - 桌面窗口里发一条消息，第二个客户端收到同一条 `text_delta` 与 `agent_settled`，key 一致。
  - 同一会话打开两次只产生 1 个 key，即一个子进程，满足单写者。
- 边界：局域网与 TLS 没做；手机端只验证了同一页面能被打开（未做窄屏适配）。

## STATUS-004：Seven Station Core 定名 SevenStation.Core，与客户端分家

- 用户 2026-11-17 定名：Seven Station Core 叫 SevenStation.Core（MA 既是 Main 也是 Main Agent），客户端仍是 SevenStation。
- 改了什么：`src/SevenStation.Server` → `src/SevenStation.Core`，程序集与 exe 变成 `SevenStation.Core`；
  Seven Station Core 日志写 `%LOCALAPPDATA%\SevenStation.Core\logs\center.log`，令牌文件 `%LOCALAPPDATA%\SevenStation.Core	oken.txt`；
  环境变量改为 `SEVENSTATION_LISTEN` / `SEVENSTATION_TOKEN`；客户端从 Seven Station Core 的令牌文件自动读取。
- 界面：连接状态显示成「已连接 · SevenStation.Core」；新建会话语义改为「填 Seven Station Core 机器上的目录」；
  空状态文案不再说「本机」。
- 验证：`dotnet build SevenStation.slnx` 0 警告 0 错误；`dev-run.ps1` 起 Seven Station Core 与客户端，
  health 返回真实会话根目录，界面连上后列出 170 个会话。

## STATUS-005：对话归 SevenStation.Core，客户端只读 MA 的数据

- 用户 2026-11-17 定：不再全盘使用 Pi 的会话管理。Pi 的会话目录太乱（一百多条结束未清理），
  点开旧会话要等很久、还有加载失败的。对话改成 SevenStation.Core 自己的概念，客户端只跟 MA 通讯。
  记在 `docs/DECISIONS.md` 的 D5。
- 数据：SQLite（`%LOCALAPPDATA%\SevenStation.Core\data\sevenstation.db`，`SEVENSTATION_DATA_DIR` 可覆盖），
  两张表 `conversations` / `messages`，加一张 `settings` 放模型列表这类缓存。
- 绑定：新建对话时只建一条记录；第一次发消息才起 Pi 子进程，把 Pi 的 `sessionFile` 记进
  `pi_session_file` 字段，续聊时拿它 resume。这个字段不出现在任何客户端响应里。
- 存档：每轮 `agent_settled` 后取一次 `get_messages` / `get_session_stats` / `get_state`，
  整体替换该对话的消息并更新标题、模型、思考等级、用量。
- 验证（2026-11-17，真窗口 + CDP + SQLite 直查）：
  - 新建对话 → 发消息 → 流式 → 收尾，库里落地 5 条消息（含 1 条 system）、标题取首句、
    `pi_session_file` 已写入。
  - 关掉 Seven Station Core（子进程一起没）再开，点开同一对话：109 ms 出历史，**没有**起任何 Pi 子进程。
  - 模型列表改为读缓存后，看历史的路径完全不碰 Pi。
  - 删除对话：侧栏 2 → 1，库里对应行与消息一起消失，Pi 那边文件保留。
  - `scripts/ui-check.mjs` 通过（用量 `1.1% · 11k/1000k`）。
- 顺带修：`refresh_stats` 原来回的是整份状态，收尾时会用库里未写完的副本覆盖刚流式出来的内容；
  现在只回用量。SQLite 原生库有已知高危版本，已钉 `SQLitePCLRaw.bundle_e_sqlite3` 3.0.5。
- 边界：旧的 170 条 Pi 会话不迁移，MA 从空库开始；对话不能重命名（标题自动取首句）。

## STATUS-006：对话重命名，切模型不再清空线程

- 用户 2026-11-17 要：对话要能重命名，模型选择要能用（上一轮漏了）。
- 重命名：标题旁加了铅笔按钮，双击标题也能改；库里改标题，所有连着的客户端一起更新。
- 模型/思考等级：之前改设置会回整份 `session_state`，用库里还没写完的副本把流式内容覆盖掉——
  表现为「一切模型对话就空了」。改成只回 `conversation_settings`（标题、模型、思考等级），不碰消息。
- 思考等级：换过模型后库里记的等级可能不在当前模型的可选范围，界面照实把它补成一个选项，
  不再显示成空白。
- 客户端自愈：强杀后残留的 WebView2 进程占着缓存目录会报 `0x800700AA`。现在创建环境失败会重试两次，
  仍失败则提示「先关掉旧的窗口和残留的 msedgewebview2」；`dev-run.ps1` 启动前会顺手清理这些残留。
- 验证（2026-11-17，真窗口 + CDP）：切模型后消息数保持 2、线程文本不丢，下拉显示新模型；
  重开后标题、模型 `v2ex/coder-m3`、思考等级 `medium`、消息数都对；重命名后头部与侧栏同步，消息不丢。

## STATUS-007：模型下拉按 provider 分组，标签带上路由

- 用户的困惑：终端里看到的是 `magpie/auto/deepseek-v4.1-flash`，界面只显示
  `Deepseek-V4.1-Flash · routing group`，两者对不上，也不直观。
- 原因：Pi 的模型列表同时给 `provider`、`id`、`name`，界面只用了 `name`，`id` 只藏在选项值里。
- 改法：下拉按 provider 分组（`v2ex` / `explabs` / `magpie` / `oneapi`）；标签是 `name`，
  若 `id` 带路由前缀而名字里没体现，再补 ` · 路由`（如 `· auto`）；悬停提示给完整 `provider/id`。
  分组标签本身就对应终端里那串前缀。
- 验证：17 个模型分 4 组；当前项显示 `Deepseek-V4.1-Flash · routing group · auto`，
  title 为 `magpie/auto/deepseek-v4.1-flash`。

## STATUS-008：按 pi-gui 重做布局

- 用户指出布局离 pi-gui 差太远，给了截图参照。改成它那套浅色形态，不再是深色两栏。
- 外壳：页面灰底 + 圆角窗口，侧栏独立成浅灰面板。
- 侧栏：顶部收起按钮、整行「新建对话」、导航（对话带数量 / 设置）、对话段头带筛选按钮；
  列表按日期分组（今天 / 昨天 / 本周 / 更早），每条两行：标题 + 时间，工作区 + 运行状态。
- 主区：面包屑「工作区 / 标题」+ 重命名铅笔；空态是品牌方块 + 小标签 + 大标题 + 工作区选择。
- 输入区：卡片 + 胶囊行（工作区、模型、思考等级）+ 圆形发送键；提示行只在有队列时出现。
  空态直接输入也会建对话再发出去。
- 其他：设置面板显示 Seven Station Core 地址、版本、对话库路径、连接状态；侧栏可收起（状态存本地）。
- 验证：真窗口截图（空态、对话、折叠、设置）；新建 → 选 auto 模型 → 发一句话 → 收到「收到」；
  标题在发送后即时更新到面包屑与侧栏。
- 与参考的差异：参考里的 Scheduled / Skills / Extensions 三个入口我们没有对应功能，没有摆空壳。

## STATUS-009：输入侧与常驻

这轮补的都是"用起来缺的那几块"，UI 细化留到后面。

- `@` 文件补全：Seven Station Core 自己扫工作区（不经过 Pi），选了目录会接着往下钻；只允许在工作区里找。
- `/` 命令列表：走 Pi 的 `get_commands`（扩展命令、提示词模板、技能），按工作区缓存。
- 图片可以粘贴、也能直接拖进窗口；拖的时候编辑区给个高亮。
- 代码块右上角「复制」，悬停才出现。
- 头部「导出为 Markdown」：标题、工作区、时间，用户与助手正文，工具调用一行一条。
- Seven Station Core 常驻：`scripts/start-center.ps1`（隐藏窗口、等端口真起来）、`stop-center.ps1`、
  `install-autostart.ps1`（登录自启的计划任务，支持 `-Status` / `-Remove`）。
- 内容根固定到 exe 目录：从任何位置启动都能找到 `wwwroot`，打包后双击也不会白屏。

## STATUS-010：终端面板

- 每条对话一个常驻 shell，从头部终端图标打开，面板摆在对话区与输入区之间。
- 实现走 `pwsh -Command -`：命令一行一行喂标准输入，变量与工作目录都延续，
  不需要 PTY，也不用在前端塞终端模拟器。代价写在文档里：交互式全屏程序（vim、top）用不了。
- 没有 pwsh 的机器退回系统自带 powershell；非 Windows 平台走 `bash -s`。
- 输出是广播：两台设备同时开着，看到的是同一条命令流的同一份输出；
  后来打开的设备会把已经跑出来的缓冲补上。
- 面板上有清空、结束进程、收起；输入框支持上下键翻历史，Esc 收起。
- 控制序列在服务端就剥掉了，界面只显示纯文本，不会变成乱码。

## STATUS-011：工作区文件浏览

- 头部文件夹图标打开右侧抽屉：面包屑路径、进入目录、上一层、关闭。
- 文件点开是只读预览，等宽字体；超过 512 KB 或看起来是二进制的文件直接说明原因，不去猜。
- 路径只能在会话工作区里走：`..` 或绝对路径跑出去一律当作找不到。
- 抽屉打开时正文（顶栏、对话区、终端、输入区）整体让开，不压在输入框上面。

## STATUS-012：搜索、记忆与几个日常缺口

- 搜索：标题与正文一起搜，结果里带命中的那一小段。正文存在 `messages.text` 列
  （`payload` 里的中文是 `\uXXXX` 转义的，直接 LIKE 搜不到），老库启动时补列并回填。
- 工作区记忆：用过的目录记在 Seven Station Core（最多 8 条），新建对话时直接挑；输入框会实时检查目录在不在，
  不存在就不让点「开始」。
- 快捷键：Ctrl+K 新建、Ctrl+B 侧栏、Ctrl+J 终端、Ctrl+E 文件、Ctrl+F 搜索、Esc 关弹层。
- 设置面板：Pi 装没装、会话目录、最近工作区、快捷键清单，外加「看最近日志」——
  手机上出问题先看这一屏。
- 断线兜底：Seven Station Core 没起来时，客户端不再是一页白屏，而是说明连的哪个地址、配置在哪、5 秒自动重试。
- 工具卡片里的文件路径点一下就打开文件面板；聊天里的图片点开可放大。
- 切回窗口时自动对一次会话列表与当前状态（别的设备可能改过）。

## STATUS-013：窗口记忆与图片压缩

- 客户端记住窗口大小与位置（`%LOCALAPPDATA%\SevenStation\window.json`）；
  换了显示器导致坐标跑出屏幕时只恢复尺寸，位置仍回到居中。
- 粘进来或拖进来的图片超过 1600 像素就先等比缩小再发（4000×2000 的截图从 157 KB 降到 39 KB）；
  透明图仍存 PNG，GIF 不动。

## STATUS-014：小收尾

- 设置里显示 Seven Station Core 对外地址，并标出「只本机能连」还是「局域网可连」。
- 对话滚动往上翻时出现「回到最新」，新内容不会把位置顶走。

## STATUS-015：快速检查脚本跟上界面

- `scripts/ui-check.mjs` 之前靠按钮文案判断「正在跑」，改成看 `stop` 类；
  新建会话后也不再等「线程出现」，而是等「换成新会话」——旧会话开着时线程本来就可见。
- 工作区输入框不再禁用「开始」：目录检查只给提示，真正把关的是 Seven Station Core 建对话时的校验。
  禁用来禁去会跟人抢跑道，也让自动化脚本点不动。

## STATUS-016：按原型做掉六处细节

- 侧栏的技能与扩展数量改成连上就拉一次，不用点进页面才出现。
- 对话行的删除键换成 24 像素圆角图标键，跟「几分钟前」占同一个位置：悬浮时时间淡出。
  行本身从 `<button>` 换成 `role="button"` 的 div，删除键才能落进第二行。
- 工作区胶囊的箭头从字体符号改成 12 像素图标，名字过长中间省略，箭头固定在右端不参与挤位。
- 模型面板高度写死 392 × 420：切分组、搜模型、只剩三个模型都不再跳高跳矮（原先是 403 上下浮动）。
- 图标按钮尺寸归到 26 / 22 / 28 / 32 / 24 五档，图标按边长取整像素；发送与附加键换成图标。
- 小圆点归到 8 / 12 / 16 三档。原来是 7 和 11，1.25 倍缩放下落在半个物理像素上，
  截图放大是 8×9 的带平边糊块，看着不像圆。
- 顺带修三处暗色主题下看不见的图案：停止方块与开关旋钮写死 `#fff` 压在近白底色上，改成 `--on-accent`；
  侧栏折叠键的悬浮底色也改成主题色。

## STATUS-017：状态点、进行中的历史、每步与整轮用时

- 侧栏状态点按状态上色：跑着是转圈，跑完是绿色，只有还没开始过的空对话是灰色。
  之前跑完也是灰色，看着像出了问题。
- 这一轮还在跑的时候就把内容落库：用户的话、每段模型输出、每个工具结果一产生就
  `AppendMessages` 追加，轮次结束再由 `PersistTurnAsync` 拿 Pi 的完整消息整体替换（能自愈）。
  中途切到别的对话再切回来，看到的是正在跑的内容，不再是空白。
- 每步耗时一直在 Pi 的消息里（`toolResult.durationMs`），历史渲染没往界面传，所以完成之后只剩步数；
  现在补上。整轮用时按消息自己的时间点算（用户那句话到最后一次动作），不再把各步相加当总计；
  还在跑的时候按开始到现在每秒刷新，和输入框下面的提示是同一个数。

## STATUS-018：发布口径收口（命名、许可证、死配置）

- 产物改名成 `<项目名>-<平台>-<架构>-<版本>.msi`：Seven Station Core `SevenStationCore-win-x64-<版本>.msi`，
  客户端 `SevenStation-win-x64-<版本>.msi`。两个 Release 分开建，名字与包名一致。
- 仓库加 `LICENSE`（GPLv3 全文），README 增「装起来用」「许可证」两节，「发布」一节按 MSI 重写；
  `RELEASE.md` 按两个产品的命名、门禁、`gh release create` 两条命令重写。
- 两个安装程序的许可页都换掉 WiX 自带的假文字，改用 `installer/license.rtf`（GPLv3 说明与安装会做的事），
  构建脚本用 `-d LicenseRtf=` 传进去，不再各自放一份。
- 删掉客户端 MSI 里只写不读的 `HKLM\SOFTWARE\SevenStation`（`CenterUrl`/`CenterToken`）：
  安装向导早就不问这两项了，装一次写一对空字符串，属于死配置。客户端现在只认
  `%LOCALAPPDATA%\SevenStation\center.json`、`token.txt` 与环境变量，`winreg` 依赖一并去掉。
- 修「Pi 名片里的会话目录」：写在 `~/.pi/sessions`，那里根本不存在，Pi 1.5 的会话在
  `<agent 目录>\sessions`。
- 发布说明拆成 `docs/release-notes/v0.3.0-core.md` 与 `v0.3.0-client.md`，两份都过门禁
  （`--link-pattern '/blob/[^/\s]+/'`，因为标签不带 `v` 前缀）。
- 验证：`dotnet build SevenStation.slnx` 0 错误；两个 MSI 用 `wix msi decompile` 核过
  （客户端无 Registry 表、Seven Station Core 有 `ServiceInstall`、两边许可页都是 GPL 文本）；
  两个包的 `.sha256` 与文件对应。

## STATUS-019：从 Pi / magpie 恢复会话

- 入口：侧栏「新建对话」右侧常驻一个恢复按钮（原型 A 版）。没配过令牌的新机器仍走引导页。
- 对话框（原型 P1 版）：左列表右预览。列表按工作区分组、按开始时间倒序，能搜标题或工作区；
  每行给标题、时间，已收进对话库的变灰并标「已恢复」。预览给首句、消息数、大小、时间、模型、
  工作目录和最近一条回复。
- 两栏的来源：`Pi` 直接扫 `<agent 目录>\sessions`；`magpie 命令`粘一整条
  `Set-Location -LiteralPath '…'; pi --session <id>`，Seven Station Core 解析出会话 id 再匹配，那一栏是单栏。
- 恢复的语义是**接管**不是复制：对话绑定到原来那个 Pi 会话文件（`pi_session_file`），
  消息按 `user`/`assistant`/`toolResult` 搬进对话库用于渲染，续聊时 `pi --session <文件>`
  接着原来那段跑。验证过：恢复 389 条那段，发一句「只回复两个字：继续」，原 jsonl 从 437 行涨到 438 行。
- 重复恢复直接打开已有那段（`already: true`），不会复制出第二份。
- 扫描带缓存（路径 + mtime + 大小）：197 段冷扫 236 ms，热扫 24 ms。
- 顺手加的：`.modal textarea { min-height: 140px }` 会压住更具体度更低的规则，
  命令输入框带上 `.modal` 前缀才定得住 54 px。

## 归档索引
