# 首版验证报告

## 2026-12-14 · CI 会话发现测试路径

- GitHub 截图中的失败位于会话互通专项的首次原生会话发现断言，期望 1 条、实际 0 条。未获取该次 runner 的完整临时路径，不能断言该次失败一定源于目录别名。本地隔离 junction 实验已复现同一失败，证明原始临时路径与桌面真实项目路径不同会导致该问题。
- 修改会话互通、界面和沉浸式专项的临时根目录，先执行 `realpath` 再创建原生会话。保留原生 JSONL 不变、CLI/桌面互读、外部改写保护、并发互斥及恢复检查。会话互通新增路径一致性断言及目录诊断信息。界面专项同时修正已过时的 Agent 文件名断言，保存 `interface-agent` 后检查 `interface-agent.md`。
- 使用临时 HOME、agentDir、userData、中文/空格项目目录和离线 Provider。旧脚本在别名 TEMP 下于原第 99 行复现 `0 !== 1` 并退出 1；修复后普通 TEMP 和别名 TEMP 分别通过 6 组会话互通专项。别名 TEMP 下另通过 6 组界面和 10 组沉浸式专项，页面异常均为 0。
- 已通过 `npm run lint`、`npm run typecheck`、`npm test`（20 项）、`npm run build` 和 `npm run test:integration`（12 组）。专项入口为 `npm run test:session-interop`、`npm run test:interface`、`npm run test:immersion`。别名实验将子进程的 TEMP/TMP 指向临时 junction，在相同条件下对比旧/新脚本。检查摘要和目录信息见 [session-interop-paths.json](evidence/session-interop-paths.json)，完整本地复现脚本、报告和截图在 `test-results/ci-session-paths`。
- 此次只改测试夹具及文档，复用已安装依赖，没有修改生产路径处理、重新打包或执行安装/卸载。未重跑远端 GitHub Actions，商业模型及此前安装、恢复与压力验证限制继续保留。

## 2026-11-23 · 代码区中文字体

- 共用 `--font-mono` 在西文等宽字体之后显式列出 Noto Sans SC 与微软雅黑 UI，保留英文等宽，改善中文回退；未下载或打包额外字体，具体字体按系统安装情况选择。
- 临时 HOME、agentDir、userData、项目与原生离线会话中对比实际 Electron 字体。修改前代码块、行内代码、Monaco 文件预览和 Diff 的中文均使用 NSimSun；修改后这四处中文均为 Noto Sans SC，英文仍为 Cascadia Mono，无宋体回退。英文 `i`、`W`、`0`、空格的宽度分别与修改前一致。
- 源码与最终打包程序的深浅主题与 Diff 截图已复核，页面错误为 0。Monaco 高亮会替换 token DOM，证据脚本仅在测量字体时重取当前绘制节点。复现脚本、前后结果和截图位于本地 `test-results/cjk-monospace`。
- 源码构建及最终打包 SDK、SQLite、真实 PowerShell PTY 探针通过，22 个构建文件与源码产物一致。本轮仅修改字体 CSS，不重复无关全量测试。本机已有安装，采用直接运行打包程序验证，未安装或卸载。
- 安装包为 `release/Pi Agent Desktop Setup 0.1.17.exe`，132,578,165 bytes，NotSigned，SHA-256 为 `6f92807dd4c956b89dabc13bf33a1bc02b1b5a73f15d1aebf1d301afb2445963`。`release/SHA256SUMS.txt` 已更新，旧产物归档至 `release/archive/0.1.17-before-cjk-monospace-2026-11-23`。最终程序在独立 resumed staging 验证后原样移到 `release/win-unpacked`，包内文档为打包时快照，本报告为最终结果。欢迎与空对话的文案未修改。

## 2026-11-19 · 独立 Pi 欢迎标记

- 仅调整欢迎区 CSS，移除背景光晕、圆环和装饰点；图形从 27px 放大为 44px，小高度窗口为 36px，页眉标记仍为 25px。
- 源码构建及源码/打包版临时离线 Electron 检查通过。880×600、1280×800、1440×900 的深浅主题均完整显示；检查实际图形尺寸、backgroundImage 为 none、两个伪元素 content 为 none，页眉标记尺寸不变。随机问候、陪伴文案、减少动画偏好、字体与终端检查均通过，页面错误为 0。证据位于本地 `test-results/welcome-pi`。
- 打包 SDK、SQLite 和真实 PowerShell PTY 探针通过，22 个构建文件与源码匹配。本轮只调整 CSS，未重复无关全量测试。已有安装保留，本次采用直接运行打包程序验证。
- 安装包为 `release/Pi Agent Desktop Setup 0.1.17.exe`，132,577,428 bytes，NotSigned，SHA-256 为 `82b0a9a88e14de360a6ba9160a593274379903d26f91fec70853d5682fa3636c`。校验清单已更新，旧产物位于 `release/archive/0.1.17-before-welcome-pi-2026-11-19`；验证后的程序原样移至 `release/win-unpacked`。包内文档为打包时快照，本报告为最终结果。

## 2026-11-19 · 欢迎区的陪伴元素

- 欢迎与空对话保留自动随机问候，使用 Pi 标记、暖色光晕、细圆环和一句陪伴文案组成完整的居中空状态，不提供选择问候的控件。原字体与 350 字重保持不变。
- lint、typecheck 和源码构建通过。使用临时 HOME、agentDir、userData 和项目的离线 Electron，验证所有随机候选、九个时间边界、状态更新不更换、新空对话重新选择、装饰隐藏于辅助技术、无交互选择入口，以及真实 PowerShell 启动和输出。
- 源码与最终打包程序的 880×600、1280×800、1440×900 深浅主题截图已复核，组合完整位于消息区域内，无溢出。淡入只执行一次，减少动画偏好时 animation 为 none，实际字体为 Noto Serif SC、字重为 350，页面错误为 0。结果、脚本及截图位于本地 `test-results/welcome-scene`。
- 最终打包程序的 SDK、SQLite 和真实 PowerShell PTY 探针通过，22 个构建文件与源码产物一致。本轮只修改欢迎区展示，未重复已通过的全部迁移和恢复测试；已有安装保留，采用直接运行打包程序验证。
- 安装包为 `release/Pi Agent Desktop Setup 0.1.17.exe`，132,576,774 bytes，NotSigned，SHA-256 为 `264ea2bfb2e88e1ea0828dc0efa24b716c0c3c438216bb416f1ffe85abf98ca5`，同步更新 `release/SHA256SUMS.txt`。验证后将 staging 程序原样移至 `release/win-unpacked`，旧产物归档到 `release/archive/0.1.17-before-welcome-scene-2026-11-19`。包内文档为打包时快照，本报告为最终结果。

## 2026-11-19 · 随机问候与较细字重

- 欢迎区增加六句通用问候，与当前时段问候随机选择；空对话有六句简短表达。只在挂载时选句，普通状态更新保持稳定，切换空对话重新选择。
- 两处问候仍使用 Noto Serif SC，字号不变，字重从 550 降至 350。源码与打包窗口逐项验证所有候选、九个时间边界、主题切换/草稿编辑时不更换，以及新对话重新选择；Chromium 实际字体和计算字重均符合预期。深浅主题截图已复核，页面错误为 0。
- lint、typecheck、20 项单测和构建通过。较细字重的最终打包通过 12 组桌面集成，以及 SDK、SQLite、真实 PowerShell PTY 探针。最终窗口、集成、运行探针和产物结果位于本地 `test-results/random-greetings-light`，初次随机逻辑验证位于 `test-results/random-greetings`。
- 本机检测到已有 Pi Agent Desktop 0.1.17 安装，验证采用直接运行打包程序，未覆盖现有安装或执行卸载。
- 最终安装包为 `release/Pi Agent Desktop Setup 0.1.17.exe`，132,575,580 bytes，NotSigned，SHA-256 为 `53e6c65ddeadae752920871670aea6ddc3cc24f5eebfb880b7949d592b55537a`。校验清单为 `release/SHA256SUMS.txt`。验证后将 staging 程序原样移到 `release/win-unpacked`，22 个构建文件与源码构建匹配。旧版同名安装包与中间随机问候包保留在 `release/archive`，包内文档为打包时快照，本报告为最终结果。

## 2026-11-19 · 温和的空状态

- lint、typecheck、20 项单测、12 组桌面集成和源码构建通过。仅修改 Renderer 空状态和终端展示。集成结果位于本地 `test-results/warm-greetings/integration.json`。
- 临时 HOME、agentDir、userData 和项目中启动真实 Electron，使用离线 Provider。分别检查本地 00、04、05、11、12、17、18、22、23 点的问候；欢迎区和空对话均只有一个标题，Chromium 实际字体均为 Noto Serif SC。深浅主题截图已复核。
- 终端空状态只有一个新建按钮，实际点击启动 PowerShell 并收到测试命令输出，已有终端的工具栏正常显示，页面错误为 0。复现脚本、结果及截图位于本地 `test-results/warm-greetings`。
- 本次未重新打包或安装，现有安装包仍是上一批产物。

## 2026-11-18 · 思考内容字体

- 临时项目、Agent 目录和离线会话验证思考正文。Chromium 返回的实际字体为 Noto Serif SC，页面错误为 0，已检查深浅主题。源码构建及 lint 通过，证据位于本地 `test-results/thinking-serif`。
- 直接运行打包程序验证深浅主题与思考字体，页面错误为 0，SDK、SQLite 和 PowerShell PTY 探针通过。包内 22 个构建文件与当前源码构建一致。
- 安装包位于 `release/Pi Agent Desktop Setup 0.1.17.exe`，132,574,713 bytes，未签名，SHA-256 为 `df643161ba3e888fe597419027c0f65ad53629efbe230a08ef43e976f3b492c2`。本机已有安装，本次验证范围为直接运行打包程序。

## 2026-11-17 · 衬线字体与 Windows 打包

- 用临时项目和离线会话启动源码构建，检查深浅主题。Chromium 返回的实际字体为 Agent 正文和回复标题的 Noto Serif SC，仪表盘标题和对话列表的苹方，以及代码块的 Cascadia Mono 和中文回退字体 NSimSun。页面错误为 0。预览位于本地 `test-results/serif-preview`。
- 直接运行打包程序复验深浅主题与字体，7 组仪表盘专项、12 组桌面集成和 SDK、SQLite、PowerShell PTY 探针通过。检测到本机已有安装，本次验证范围为直接运行打包程序。
- 该批 Windows x64 安装包已归档为 `release/archive/Pi Agent Desktop Setup 0.1.17 (2026-11-17 serif).exe`，132,574,261 bytes，未签名，SHA-256 为 `1419d23bc7229aed2bb6c2eb453d57ab1cca59ba76bc534d57855f06b8ca8ac8`。

## 2026-11-17 · 仪表盘与界面字体

- 真实 Electron 窗口验证展开时的进度条、完整 token 数和百分比在仪表盘内同一行，收起后只显示进度条和百分比。两种状态下点击区域一致，覆盖四种窗口尺寸和深浅主题。
- 通过浏览器字符宽度测量，验证消息输入用比例字体，Markdown 代码块、实际 Monaco 文件预览和 xterm 终端使用等宽字体。源码的 10 组界面专项和 7 组仪表盘专项均通过，页面错误为 0。证据位于本地 `test-results/dashboard-fonts`。
- 直接运行打包程序复验 10 组界面专项、7 组仪表盘专项和 12 组集成，SDK、SQLite 和 PowerShell PTY 探针通过。此前两次源码集成因测试窗口关闭中断，完整集成结果采用最终打包版。
- 该批安装包已归档为 `release/archive/Pi Agent Desktop Setup 0.1.17 (2026-11-17 dashboard fonts).exe`，大小 132,573,590 bytes，未签名，SHA-256 为 `72b39173d851979a2cbeb8f9c8f8aa015f8f7d988371591f30bc3e74b02a48fe`。验证范围为直接运行打包程序。

## 2026-11-17 · 工作区布局与项目导航

- 真实 Electron 窗口验证四条分隔线在偏心按下时无跳动，拖动位移误差小于 1 CSS 像素。页面重载后恢复分栏，最小窗口可以访问全部面板，文件预览高度达到下限后可用方向键调回。
- 同一屏幕坐标可展开和收起仪表盘，验证了过渡帧、上下文数字、资源采样和输出速度。项目组在活动、非活动及搜索时均可展开和收起，按各自的索引显示对话。选择对话才切换工作区。
- 专项使用临时 Agent 目录、项目与应用数据，走真实 SDK 和离线 Provider。证据位于本地 `test-results/workspace-layout`。
- 直接运行打包程序复验 9 组界面专项和 7 组仪表盘专项，页面错误为 0。并行验证的一轮在既有思考流滚动断言处失败，单独复跑通过。SDK、SQLite 和 PowerShell PTY 运行探针通过。
- 安装包大小为 132,573,114 bytes，未签名，SHA-256 为 `3771b95c68cbdd693b26b5e1efd16ef97e8f54b1d2730eb2e7ea71cc0dac715c`。验证范围为直接运行打包程序。

## 2026-11-09 · 0.1.17 Agent 管理与默认模型

Agent 管理专项在源码版和打包版各通过 10 组，页面错误为 0。覆盖全局与项目配置互移、同名和外部改写冲突、描述写回、系统提示词空行和焦点描边。

离线集成复现了旧版激活空模型 Agent 时从默认 `faux-2` 跳回基线 `faux-1`。修复后，源码版和打包版各通过 12 组集成，覆盖省略和留空、显式模型优先、实际回复模型、会话重开和失败回滚。另通过 20 项单测、M0、adapter 和 7 组桌面专项。验证证据位于本地 `test-results/agent-management` 和 `test-results/default-model`。

该批 Windows x64 安装包已归档为 `release/archive/Pi Agent Desktop Setup 0.1.17 (2026-11-09 default model).exe`。比对确认其中 22 个编译文件和 26 个迁移文件与当时的源码构建一致。安装包未签名，大小 132,584,621 bytes，SHA-256 为 `b168645b9b3cc3099922aeb4f3ed3aac04f71e94767d8caa39319712b33de963`。验收范围为直接运行打包程序。

## 0.1.16：Strata 本机模型上下文同步（2026-11-05）

对运行中的 Strata 只读查询确认同一个模型的 `/v1/models`、`/props` 和 `/health` 报告 180,224，Pi 的静态窗口为 32,768。应用专项使用临时 HOME/agentDir/userData、独立回环模拟接口和测试专用凭据，实际 SDK 走 OpenAI 兼容的流式请求。未向用户的 Strata 发送生成请求。

已通过 npm ci、lint/typecheck、19 项单测、M0/迁移、adapter、11 组 integration 及源码构建。专项初次使用了 `options.set` 不接受的测试参数，移除后通过窗口、预设、生成请求及无效元数据场景。见 `evidence/local-model-context*.json`。

最终源码版和直接运行打包 exe 的 6 组专项均通过，pageErrors=[]。实测 180,224 → 65,536 的空闲切换，98,304 窗口用于下一轮模拟流式生成，畸形值和重定向不生效，首次请求返回 503 时使用配置的 32,768，显式覆盖维持 24,576。测试检查模型配置文件字节不变，探测无认证头，生成保留测试认证和头。使用 SDK 的可取消启动阶段查询，慢速查询期间暂停不会产生生成请求。打包版真实 SDK/SQLite/PowerShell PTY 探针通过。

`npm run package:win` 生成 Windows x64 安装包 `Pi Agent Desktop Setup 0.1.16.exe`，132,580,176 bytes、NotSigned，SHA-256 `173079d0690c84513183733cb6eae1b91cde2576858efd99ebc3d9e13538e65b`。22 个构建文件与打包内容哈希一致。见 `evidence/local-model-context-artifact.json`。本次直接运行打包程序验证，安装升级和卸载未执行。

## 0.1.15：文件自动保存与缺失草稿恢复（2026-11-05）

新增 `npm run test:editor-autosave`，使用临时 HOME、agentDir、userData 和项目。真实 Monaco 输入无需 Ctrl+S 即落盘，UTF-8 BOM 和 CRLF 保留；离线 Agent 持有 cwd 任务期间保留草稿，取消任务后自动重试；并发保存保留较新的草稿。外部文件变更需显式确认才能覆盖。文件删除后原路径保持缺失，重启能打开草稿，包括上次布局中没有记录的草稿。目录移走后可预览草稿并确认移除项目，终端保护仍生效，重新添加同一目录可找回草稿。

6 组专项通过，pageErrors=[]，见 `evidence/editor-autosave.json`。11 组 integration 结果见 `evidence/editor-autosave-integration.json`。npm ci、lint/typecheck、19 项单测、源码构建已通过。专项首次精确定位包含子按钮的提示时超时，改用按钮和提示容器定位。另一次页面刷新与首次加载竞争，改为完整退出重启。关闭只读 Diff 曾触发 Monaco 边栏的延迟回调，现关闭该菜单。

最终源码和直接运行打包 exe 的 6 项专项均通过，pageErrors=[]。打包专项见 `evidence/editor-autosave-packaged.json`，真实 SDK/SQLite/PowerShell PTY 探针见 `evidence/editor-autosave-packaged-runtime.json`。故意指向临时缺失页面的离线测试记录错误并以状态 1 退出，见 `evidence/editor-autosave-startup-error.json`。

`npm run package:win` 生成 `release/Pi Agent Desktop Setup 0.1.15.exe`，132,577,218 bytes、NotSigned，SHA-256 `0f7a273aa73e4bdeb5835e9788a421a03cea9148dbc7ac268f221b4ff5b9fe3c`。22 个 `out/` 文件与包内对应文件的 SHA-256 一致。见 `evidence/editor-autosave-artifact.json`。现有安装保留，本次验证范围为直接运行打包程序。

## 0.1.14：终端右键复制/粘贴（2026-11-04）

复制成功后清除原选区；无选区右键粘贴仅在终端容器触发。剪贴板读取经 live-terminal、恢复和 cwd 输入策略校验；xterm.paste 处理换行与 bracketed-paste，onData 再经原输入校验。终端/选区版本与可见性检查拒绝迟到结果，单次 65524 字符上限不截断。

已通过 lint/typecheck、19 unit、源码 build、11 组 integration、完整 E2E（真实 PTY/键盘/Ctrl+C、Monaco、Agent 表单、六种主题尺寸与重启）与 7 组终端专项，pageErrors=[]；证据为 terminal-actions.json / terminal-actions-integration.json / terminal-actions-e2e.json 和相应截图，保留历史证据。沿用本会话已 npm ci 安装的依赖，未改依赖版本。自动测试仍使用临时 HOME/agentDir/userData/项目与离线 Provider，不用用户认证。

专项覆盖复制后高亮/选区按钮清除、同一范围重复框选、深浅主题中文/多行原生 CRLF、发送选区到草稿、无选区右键仅向当前终端粘贴、终端外右键不改草稿、多行/空/超长剪贴板、参数和已关闭终端拒绝、shell 退出后复制、普通 Agent 保留终端输入及 Git 运行期间拒绝创建终端。xterm 5.5 的同范围选区通知遗漏通过鼠标松开后的公开 API 同步修正。首次创建会话时曾遇到 Target page closed；后续迭代修正测试通知等待、自动换行/滚动定位与 Git 门控的前置条件，最终完整 7 组通过，不将先前失败计为通过。

另捕获 net.py 启动的真实父进程链，确认是 Vite 网络盘探测的 net use 同名命令冲突。用户明确要求保留原构建方式，临时包装已撤回；按用户授权删除安装目录脚本，保留匹配的源码副本和临时备份。原 dev/build 字符串、系统 PATH 与文件关联未变；系统 net.exe 调用、原 build 与 unit 结束正常。此环境处置不计为应用权限或真实模型验收。未安装/卸载，既有登记、商业 Provider、完整恢复/压力限制保留。

最终 package:win 完成；直接运行打包 exe 的同组 7 项鼠标/剪贴板/终端专项全部通过，pageErrors=[]，见 terminal-actions-packaged.json。terminal-actions-packaged-runtime.json 的真实 SDK/SQLite/PowerShell PTY/工具结果与 settled 探针通过。48 个 out/迁移源码分发文件 SHA、包内版本和 10 项生产依赖一致，见 terminal-actions-distribution.json / terminal-actions-dependencies.json。

安装包 `release/Pi Agent Desktop Setup 0.1.14.exe` 为 132,574,430 bytes、NotSigned，SHA-256 `b0078190cd001276f77fc8a79d58515768d41b5c239e75d651bcd754fa322f18`；产物及锁文件信息见 terminal-actions-artifact.json，release/SHA256SUMS.txt 已追加校验。仅直接运行打包 exe，未安装/卸载；包内文档为打包时快照，当前报告及新证据为最终结果。net-command-conflict.json 保存实际进程链、授权删除、保留源码与最终命令解析结果。

## 0.1.13：终端右键复制（2026-11-03）

新增 `npm run test:terminal-copy`，实际 Electron 窗口中通过左键拖选 xterm 输出，再右键复制，直接读取 Windows 系统剪贴板断言。5 组验证 ASCII、中文、多行及 Windows CRLF，深浅主题，选区保留与发送到草稿，后续 PowerShell 输入不受影响，无选区及另一终端不覆盖剪贴板，空/非文本/额外字段/超长 IPC 参数拒绝，以及 shell 退出后的输出仍能复制。全部测试使用临时 HOME/agentDir/userData/项目和离线 Provider，源码证据为 terminal-copy.json，pageErrors=[]；未读取用户认证。首次多行测试按 LF 断言失败，实际 xterm Windows 选区为 CRLF，已按平台断言并完整复跑通过。

已通过 lint/typecheck、19 unit、build、11 组 integration 和完整 E2E。后者包含真实 PTY 输入/回显/Ctrl+C、Monaco 保存、Agent 表单、六种深浅主题尺寸与重启，pageErrors=[]。证据为 terminal-copy-integration.json / terminal-copy-e2e.json 与对应截图，原有证据保留。沿用本会话已执行 npm ci 的固定依赖与 SQLite ABI，未改依赖版本。unit exit 0，关闭时再次出现已知 Vite close timeout 提示；不据此声称测试进程清理问题已修复。未安装/卸载，不更改既有登记；商业 Provider、完整恢复/压力矩阵本轮不重复验收。

package:win 与最终直接运行打包 exe 的 5 组同类专项全部通过，pageErrors=[]，见 terminal-copy-packaged.json。terminal-copy-packaged-runtime.json 验证真实 SDK/SQLite/PowerShell PTY、工具结果及 settled。48 个 out/迁移分发文件逐项 SHA、包内版本和 10 项生产依赖匹配，见 terminal-copy-distribution.json / terminal-copy-dependencies.json。

交付 `release/Pi Agent Desktop Setup 0.1.13.exe`，132,571,886 bytes、NotSigned，SHA-256 `03bb7c0f1dd8e4a0ac21cdea062fdbd51dd1b673f5af67a97ade99e7ae17d9fe`；产物/锁文件哈希见 terminal-copy-artifact.json，清单已追加至 release/SHA256SUMS.txt。仅直接运行打包程序，不等同安装/卸载验收；包内文档为打包时快照，当前报告为最终记录。

## 0.1.12：MCP 配置持久化与 IDA 状态（2026-11-03）

新增 `npm run test:ida-compat`，真实 Electron + 离线 Pi SDK，所有配置/认证目录与项目均为临时目录。6 组专项验证：缺失服务警告定位源文件且扩展工具仍可用；设置取消不可用条目并真实写回全局 Profile；重启保持旧权限快照且提示源文件变化，显式重新加载后应用新定义；项目级 Profile 的同类写回及激活；模拟官方 IDA 的 mounted-once 组件在 requestRender 后更新、页面刷新恢复、失败文本、清除与 dispose；未知组件不执行，已知组件失败仍可调用工具。保留未知 YAML、提示词和扩展清单；mcp-cache.json 的旧服务不会被导入。证据为 ida-compat.json，pageErrors=[]。

已通过 npm ci、lint/typecheck、19 unit、M0（29 MCP/34 提示词/47 隔离及真实 SDK）、adapter、build、11 组 integration 和 6 组 interface。两项 unit 验证合并刷新、ANSI/输出上限、迟到回调与清理/渲染异常。专项开发时修正了临时目录创建顺序、缺失项取消后定位和多行 widget 文本定位；原 workspace 专项启动时曾在项目恢复前打开设置，已加可操作状态/目录项就绪等待，最终复跑结果另记。失败输出不算验收通过。

未用用户凭据、未运行用户扩展或连接真实 IDA；实际 MCP 连接仍由授权扩展管理。真实 IDA/server/Python/uv 环境和商业 Provider 联调未覆盖。未安装/卸载，不更改旧登记；完整 SIGKILL 与长期压力矩阵本轮未重跑。不沿用旧安装版证据。

源码 9 组 workspace-improvements、4 组 agent-status 最终复跑全部通过，pageErrors=[]，包含六种深浅主题尺寸；结果与截图另存 ida-compat-workspace-improvements* / ida-compat-agent-status*。19 unit 首次退出前 Vite 报关闭超时（exit 0），使用 default + hanging-process reporter 复跑完整 19 项，正常退出且无残留报告。已目视复核 IDA ready 的源码/打包截图，失败路径的诊断不混作正常状态展示。

最终直接运行 `release/win-unpacked/Pi Agent Desktop.exe`：6 组 IDA 专项、11 组 integration，以及真实 SQLite/PowerShell PTY/utilityProcess SDK 工具调用与 settled 探针全部通过。证据为 ida-compat-packaged.json / ida-compat-packaged-integration.json / ida-compat-packaged-runtime.json；6 组专项的 pageErrors=[]。48 个分发文件逐项 SHA 与当前 out/迁移源码相同，包内版本与 10 项生产依赖匹配，见 ida-compat-distribution.json / ida-compat-dependencies.json。

安装包 `release/Pi Agent Desktop Setup 0.1.12.exe` 为 132,570,740 bytes、NotSigned，SHA-256 `d4d443b97dba1e4e768d6f2a66e8496dfbc2ab315d8d9ee5dfbb32884c236bd3`；锁文件与产物信息见 ida-compat-artifact.json，校验清单追加至 release/SHA256SUMS.txt。本次没有执行安装/卸载，既有安装登记限制保留。包内文档为打包时快照，最终结果以当前报告及新证据为准。

## 0.1.11 Agent、文件右键与滚动条（2026-11-03）

新增 `npm run test:workspace-improvements`，全部数据位于临时 HOME/agentDir/userData/项目，使用真实 Electron 和离线 Pi SDK。专项验证 Agent 两列双向独立滚动、仅正文编辑且 YAML/未知字段不变、源文件新窗口与 HTML 转义/无 preload、默认 Agent 和默认 Pi 跨重启、手动切换不被默认覆盖、清除默认项、根/文件夹创建和文件/目录重命名、打开的子文件在重命名后仍可通过 Monaco 保存、真实系统剪贴板、重名/非法名称/越界 junction/脏缓冲/终端/运行任务阻断，以及六种主题尺寸、菜单键盘和布局。原生、Monaco 与真实 PowerShell PTY 的滚动条尺寸和深浅主题另有实际窗口断言与截图；Explorer 集成仅拦截系统打开接口验证参数，不自动留下 Explorer 窗口。

已通过 npm ci、lint/typecheck、17 unit、源码 build、11 组 integration、6 组 interface。新增专项与截图见 `workspace-improvements.json`；原集成和界面结果另存为 `workspace-improvements-integration.json` / `workspace-improvements-interface.json`，不覆盖历史证据。视觉复核发现展开目录重命名后的旧子树会误报 ENOENT，已增加请求生命周期/版本保护并对已消失的子目录等待父层刷新；专项同时断言不存在操作错误提示。

新增专项源码与最终直接打包 exe 各 9 组通过，pageErrors=[]，已目视检查六种主题尺寸、菜单、Agent 和滚动条截图。打包 11 组 integration，以及真实 SDK/SQLite/PowerShell PTY 探针通过，报告为 `workspace-improvements-packaged.json` / `workspace-improvements-packaged-integration.json` / `workspace-improvements-packaged-runtime.json`。48 个 out/迁移分发文件逐项哈希、包内版本与 10 项生产依赖匹配，记录在 `workspace-improvements-artifact.json`。

交付 `release/Pi Agent Desktop Setup 0.1.11.exe`，132,566,873 bytes，NotSigned，SHA-256 `d991be324e5f999b587f3e47b25a2c26cce60b4d3d74b47bc64cb4e8b0e6e65a`，另附 `release/SHA256SUMS.txt`。未安装/卸载，不改旧登记；未重跑完整 SIGKILL、长期压力矩阵或商业 Provider，不把这些已有范围限制计为本版通过。包内文档是打包时快照，当前报告和后生成的证据为最终结果。

## 0.1.10 沉浸式聊天与动画（2026-10-31）

新增 `npm run test:immersion`，在临时 HOME/agentDir/userData/项目中通过真实 Electron、离线 SDK 和测试扩展验证：原生折叠双向中间帧、右侧悬停箭头/键盘操作、真实 write 工具参数无 JSON 外壳且换行/代码转义不变、仪表盘/项目列表平滑展开与收起、仪表盘展开箭头向下、三个原生菜单的 Escape/键盘选择、真实 thinking 分片自动跟随/手动上翻/恢复跟随、六种深浅主题尺寸和减少动画偏好。报告为 `immersion.json`，直接打包执行使用 `immersion-packaged.json`；没有读取用户凭据或执行用户提供的网络探测样例。

已通过 npm ci、lint/typecheck、17 unit（含新增参数保真边界）、build、11 组 integration、6 组 interface、7 组 dashboard 和上述 6 组 immersion，pageErrors=[]。集成/界面/仪表盘使用 `immersion-integration.json` / `immersion-interface.json` / `immersion-dashboard.json` 保留旧证据。仪表盘内容为收起动画保留隐藏 DOM，原回归相应改为验证可见内容并等待过渡结束，不降低默认紧凑高度/百分比/暂停/指导/重启断言。本轮未改 SDK/权限/恢复逻辑，不重复全部迁移、SIGKILL 和压力矩阵，不声称商业模型或安装/卸载已验证。

最终 `release/win-unpacked/Pi Agent Desktop.exe` 的 6 组 immersion 与 7 组 dashboard 全部通过，pageErrors=[]；SDK/SQLite/真实 PowerShell PTY/utilityProcess 探针通过。48 个 out/迁移 Profile 分发文件与工作区逐项哈希一致，包内版本和生产依赖一致。NSIS 0.1.10 为 132,561,326 bytes、NotSigned，SHA-256 `9b110a910a21745cd78e54b9424f8bb323bf76a77cd6b813d9a71f8a7f4cf779`；报告为 `immersion-packaged.json` / `immersion-dashboard-packaged.json` / `immersion-packaged-runtime.json` / `immersion-artifact.json`，校验清单追加至 release/SHA256SUMS.txt。仅直接运行打包 exe，没有安装/卸载；包内文档保留打包时状态，当前报告及新证据为最终记录。

## 0.1.9 折叠仪表盘（2026-10-30）

本轮仅调整 Renderer 仪表盘展示与资源轮询生命周期。`test:dashboard` 增加默认收起高度不超过 32px、仅进度/百分比、键盘 Enter/空格与点击切换、展开完整内容、两种状态百分比一致，以及四种窗口尺寸×两种主题的展开/收起布局。新增证据使用 dashboard-collapsible*，保留 0.1.8 的旧报告/截图。已通过 lint/typecheck、源码 build、7 组 dashboard 和 6 组 interface 专项，均 pageErrors=[]；后者使用 PI_DESKTOP_EVIDENCE_PREFIX=interface-collapsible 写新报告，并验证设置、Agent、上下文和重启。首次 UI 脚本因“模型”模糊定位同时匹配进度条而失败，已改为精确定位后重跑通过。打包结果待执行后登记；本轮未更改 SDK/权限/恢复边界，不重复无关全量测试。

最终打包 exe 的 7 组 dashboard 专项与 SDK/SQLite/实际 PowerShell PTY 探针通过，pageErrors=[]，包含展开/收起两种状态的 18 张截图。48 个分发代码/资源与当前构建哈希一致。NSIS 0.1.9 为 132,558,754 bytes、NotSigned，SHA-256 `a5d480688f9fe58c5422bd6bf0b3e12e596955d1a4f02d523e676387fdcc4d92`；新报告为 dashboard-collapsible-packaged.json / dashboard-collapsible-packaged-runtime.json / dashboard-collapsible-distribution.json / dashboard-collapsible-artifact.json，校验清单已追加。没有安装/卸载，也未重跑无关 SDK/权限/恢复/压力全量检查；保留历史覆盖限制。包内文档为构建时状态，当前报告为最终记录。

## 0.1.8 运行仪表盘验收（2026-10-30）

新增 `npm run test:dashboard` 在独立临时 HOME、agentDir、userData 和项目中启动真实 Electron/离线 SDK；专用 `PI_DESKTOP_OFFLINE_TOKEN_RATE=60` 仅为 faux Provider 设置分片速率。检查 typed 资源 API/非法参数/Renderer 隔离、空草稿下暂停仍可用、无独立停止按钮、真实取消与草稿保留、原生分片估算和成功结束后 Provider 输出 tokens 一致、373123-token 模型完整数值/百分比、六种主题尺寸及 880×600 紧凑窗口无溢出。报告为 evidence/dashboard.json，打包执行为 dashboard-packaged.json。

已通过 npm ci、lint/typecheck、14 unit、源码 build、M0/迁移、adapter 和 11 组桌面 integration，以及上述源码六组专项（含工作中 Enter 指导）。GPU 首轮并发运行发生冷启动超时，增加异步等待上限并缩短失败退避后，源码复验已读取真实 GPU 占用，pageErrors=[]。不可用 GPU 不冒充 0；上下文仍为 SDK 原生估计，流式 token/s 的 ≈ 表示按字符估算，成功结束后才用 Provider 输出计量校正。未测试商业 Provider、完整 Windows GPU 驱动矩阵、真实安装/卸载或长期压力，本轮不沿用历史安装成功结论。

最终直接运行 `release/win-unpacked/Pi Agent Desktop.exe`，六组 dashboard 专项全部通过，pageErrors=[]；打包 SDK/SQLite/实际 PowerShell PTY 探针通过。`dashboard-distribution.json` 核对 48 个分发代码/资源与当前 out/迁移源码哈希一致。0.1.8 NSIS 为 132,557,053 bytes、NotSigned，SHA-256 `473e5518716fdf9cc884bb0a208d687f8a7e1f5e01de74fec0acf0b6b8642001`；校验清单追加到 release/SHA256SUMS.txt。报告为 dashboard-packaged.json / dashboard-packaged-runtime.json / dashboard-artifact.json。包内文档保留构建时状态，当前报告为最终验收记录。没有安装/卸载，不修改旧版登记；未重跑完整 SIGKILL 恢复或长期压力。接手时已修改的旧 evidence 在测试后原样恢复，新结果使用 dashboard-* 命名。

## 0.1.7 界面与上下文验收（2026-10-24）

`npm run test:interface` 使用临时 HOME、agentDir、userData 和项目，离线真实 SDK 与实际 Electron 窗口，报告写入 `evidence/interface.json`（打包程序为 `interface-packaged.json`）。覆盖原生菜单/Alt、无项目设置入口、思考及真实 read 调用/结果无卡片、独立折叠即时应用/手动展开、Agent 草稿跨栏目保留/保存/激活及聊天区同步、373123-token 非标准模型窗口与进度数值一致、非法偏好拒绝、六种尺寸主题的聊天/设置布局，以及重启后偏好与恢复模型的窗口一致。

已执行 npm ci、lint/typecheck、12 unit、M0（迁移与 SDK/MCP/租约）、adapter、11 组 integration 和完整 E2E。Adapter 另外与 SDK getContextUsage 直接对比，并验证压缩后的未知用量不会冒充 0。上下文展示是 Pi 原生估计；Profile 最终请求过滤、真实商业 Provider 计量未进行商业认证测试。新包只生成并直接运行验证，不自动安装/卸载，不沿用旧安装结论；最终包大小/SHA 与专项结果在后续证据中登记。

最终结果：源码与打包程序的 6 组 interface 专项全部通过，均 pageErrors=[]，包含六组聊天截图、六组设置截图及 Agent 保存界面。打包程序 11 组 integration 与 SQLite/PTY/独立 SDK Host 探针通过。`interface-artifact.json` 确认 48 个分发代码/资源文件与当前工作区逐项哈希一致。NSIS 0.1.7 为 132,552,196 bytes，NotSigned，SHA-256 `87ace8c136b7cf89e5cd2634a8e11b86d193ac6873caf04a6373b0db51f80526`，校验清单位于 release/SHA256SUMS.txt。包内文档为构建时状态，当前报告与新证据为最终结果。未安装/卸载；本轮未重跑完整 SIGKILL 故障恢复或长期压力场景，不借用历史证据宣称这些检查已重新执行。

## 0.1.6 新增验收（2026-10-23）

新增 `npm run test:session-interop` 使用临时 HOME/agentDir/userData/项目、离线 Provider、真实 Pi SessionManager/AgentSession 和 PowerShell。`session-interop.json` 记录六组检查、实际 exe、临时根和截图：原生格式只读发现与桌面追加、外部新增重新打开及发送前拒绝、不同目录并行与同目录互斥、工作中指导和终端写文件、工具目标/设置迁移与重启、六种尺寸主题，以及旧 JSONL 同步原文件不变/删除去重。原生端由同版本公开 SessionManager 读写，未使用真实商业认证或人工驱动全局 CLI 的交互选择器。

12 unit、M0/迁移、adapter、11 组 integration、完整 E2E、desktop-updates、四阶段真实 SIGKILL recovery、Host/PTY lifecycle 已执行通过。完整 UI 初次暴露了启动迟到响应清空草稿的问题，修复后实际窗口发送、Monaco、PTY、树、设置内 Agent 表单和六尺寸/重启通过。旧空会话专项首次因旧 sessions 父目录未创建失败，补齐父目录后 10 项全部通过；优化专项和最终源码互通专项也通过，不沿用历史安装结论。

最终交付：0.1.6，132,548,265 bytes，NotSigned，SHA-256 `421a3a95761c7e1c3887cc1a1c9c765139f612d2cf9b50faf642033353d22012`。`session-interop-packaged.json` 的 6 组专项与 `session-interop-packaged-integration.json` 的 11 组集成均直接运行 release/win-unpacked/Pi Agent Desktop.exe，通过并保留实际路径/临时根。48 个 out/迁移 Profile 文件逐项哈希匹配，SDK/SQLite/PTY 打包探针通过；见 session-interop-artifact.json / packaged-runtime.json。文件显示检查在独立临时 Git 仓库中验证隐藏与 ignored 过滤，并确认重启后可见；初次打包专项因 Git 状态后缀改变按钮可访问名导致定位失败，改为稳定的路径属性后保留原断言重跑通过。没有执行本版安装/卸载，不修改或覆盖历史 installer.json 的结论；包内文档为构建时状态，最终结果以此报告与最新证据为准。

边界：只有不同真实 cwd 的 Agent 并行。同目录写任务继续互斥；Git 同步开启及版本变更期间仍拒绝终端输入。普通非 Git Agent 与终端共享文件，用户需避免编辑同一文件。原生 CLI 不遵守桌面租约，同一 JSONL 两端只能顺序使用；指纹是检测，无法阻止外部并发写入。首轮目录发现和主动同步会扫描会话，尚未测量超大原生会话目录的性能分位数。安装/卸载、商业模型和全部 Windows 故障限制继续保留。

## 0.1.5：Agent 兼容、缺省能力、默认模型与项目侧栏（2026-10-23）

- 根因已定位：pi-subagents 0.78.0 的 SubagentFleetStatus.setContext 在 hasUI 时注册 onTerminalInput，不受 RPC widget 分支保护。旧桌面将该非交互注册抛为 TUI 错误，SDK onError 再使激活失败；随后终端 fleet widget 工厂也会触发相同问题。现按 RPC 返回空取消订阅，终端专用 widget/页眉/页脚不执行，仅保留警告；交互 custom 仍明确拒绝。扩展 notify 单独传递 notice，不再伪装成阻断错误。
- MCP 初始化失败/超时、配置缺失或服务禁用，仅关闭失败连接并省略其工具，其他选中服务和 Agent 继续生效；初始化限时 8 秒，实际工具仍保留 30 秒请求超时。非法配置、歧义名称和信任错误仍阻断。启动服务后重新激活 Agent 重连。
- 按本轮用户要求，四类能力缺省均不限制，显式 [] 均禁用；加载选择、策略、提示词和执行门控同步，表单全部勾选。取消单项会将其余能力具体写回；不修改用户已有 Profile 文件，保存和激活仍分开。
- 模型下拉可将当前模型设为默认或清除，默认项带 ★。每次应用启动后，对话首次正常打开应用默认模型；本次启动中的手动模型/Agent 切换和事务恢复沿用各自选择。默认模型不可用时警告并保留可用模型。
- 新建项目表单支持名称和工作目录，选择/取消目录走 typed API；项目侧栏可展开对话，项目旁新建对话/删除，保留搜索、归档、重命名及文件树。修复启动恢复的迟到项目选择覆盖用户新选择，以及删除其他项目误切换当前项目。删除继续保留 JSONL、Git、journal 与脏缓冲保护。
- 已完成源码静态检查、11 unit、M0/迁移（29 MCP、34 提示词、47 隔离及真实 SDK）、adapter、11 组 integration、优化/删除、原状态专项、完整 e2e。新增 desktop-updates 专项验证终端监听、MCP 部分失败、缺省/空权限、真实默认模型重启覆盖、多项目及六种主题尺寸；实际安装的 pi-subagents/pi-mcp-adapter 仅在隔离 HOME/agentDir 和离线 Provider 下加载，不使用用户认证。最终重跑和产物证据以本节后续记录为准。
- 补充验收：10 项 profile-recovery、四阶段真实 SIGKILL 重启/脏缓冲阻断/自动补偿/幂等，以及 Host/PTY 生命周期回归通过。恢复驱动首次因 SIGKILL 的 signalCode 与 Playwright 已释放 dispatcher 发生等待/句柄错误；改为提前保存测试子进程句柄并识别已退出进程后，保留原断言重跑通过。界面回归首次引用已移除的项目下拉/工具栏，已改为项目分组与现有工具栏定位；权限语义变化对应的原迁移 fixture 现显式写出空数组。
- 最终 0.1.5 安装包已生成：132,542,341 bytes、NotSigned，SHA-256 `b2d573db611a6e1ffe7bbbd8e2947956896fc0648f5c4070f6c7e8c53d0a2cfa`。全部 48 个 out/迁移 Profile 分发文件与工作区哈希一致；打包 SDK/SQLite/PTY 探针与全部 8 项 desktop-updates 专项通过，源码专项最终重跑和 11 组 integration 同样通过，pageErrors=[]。报告为 desktop-updates.json / desktop-updates-packaged.json / desktop-updates-artifact.json；未安装/卸载。包内文档为打包时状态，后续验收以这些报告为准。
- 本轮仍未验证商业 Provider、真实第三方后台子任务和完整用户项目环境；不自动安装/卸载，不清理 0.1.2 旧登记。

## 0.1.4 桌面原生工作状态（2026-10-23）

后续实际使用反馈：Pentest 切换仍出现 TUI 自定义组件不支持及重试打开对话提示，尚未解决。以下隔离测试结果仅适用于所测 fixture 和打包程序路径，不是用户真实配置兼容性通过的证据；按用户要求暂不继续排查或修改。

`npm run test:agent-status` 使用临时 agentDir/项目/数据目录与离线真实 SDK，不加载用户扩展、不使用用户凭据。测试 fixture 重现 pi-subagents 0.78.0 的 `rpc → 结构化 widget / 非 rpc → TUI factory` 分支，证明切换到 Pentest fixture 后选中的 custom 工具仍可实际执行。只读源码确认 zen-tui/pi-zenbar 在 mode≠tui 时跳过自定义页脚，并发现所选扩展在 json 模式尝试组件的路径；这仍不足以确认用户实际报错的完整来源。

专项覆盖真实 SDK thinking/text/toolwait/tools/continuing/idle 事件进入 IPC、工具延时执行时的实际 UI、失败及取消清理、跨项目隔离、陈旧 generation 拒绝；RPC widget 转成可读文本，并验证刷新后恢复及 live widget 与状态更新的交错。六种尺寸主题没有页面溢出，输入框保持可见，pageErrors=[]，截图以 agent-status-* 命名。首次专项发现刷新重用 Host 后未重发 widget，已增加快照缓存；修复后复跑通过。并行工具、SDK settled 边界与协议畸形数据另由 3 个 unit 验证，全部 unit 合计 11 项。

本轮已通过 npm ci、lint/typecheck、11 unit、M0/迁移、adapter、11 组桌面 integration、原优化专项、10 项 profile-recovery、完整 e2e 和最终原生状态专项；九张状态/主题截图见 agent-status.json，pageErrors=[]。工作状态来自 SDK，未以扩展文案伪造工具执行，也没有为兼容关闭权限门控。商业 Provider 和真实第三方后台任务未联调，任意交互 TUI 组件仍不受支持。按用户要求只生成安装包，安装/卸载不执行；最终产物信息及打包程序验证随后记录。以下各版本保留历史结果。

最终产物 `release/Pi Agent Desktop Setup 0.1.4.exe` 为 132,535,844 bytes、NotSigned，SHA-256 `350deadfeec80c284bcdf0d66e58709b0beab8abe90d7280b11d2f8fbe559837`。`agent-status-artifact.json` 记录安装包、锁文件及打包验证结果；Main/Host/preload 哈希匹配当前 out。`packaged-runtime.json` 的 SDK/SQLite/PTY 探针，以及 `agent-status-packaged.json` 的全部 4 项状态/RPC widget/真实工具/取消/隔离/六种主题尺寸 UI 专项通过，pageErrors=[]。这仅为直接启动打包 exe 的隔离测试，不是安装验收；遵照用户要求，未安装、卸载或清理原有登记。包内文档为打包时状态。

## 0.1.3 切换、权限提示、下拉与删除（2026-10-23）

真实 Electron 专项 `npm run test:optimization` 使用临时 agentDir、项目、数据目录与离线 Provider，不读取用户凭据。`optimization-baseline.json` 记录修改前四次切换 1462/1429/1420/1429ms，最终源码为 1200/1179/1191/1132ms，打包 exe 为 1198/1162/1196/1200ms。源码中位数由 1429ms 降至 1185ms，约缩短 17%。这是同机样本，不代表商业 Provider、复杂扩展/MCP 或所有目录规模。

专项已验证嵌套技能发现和显式激活、未知技能不替换 Host 且 JSONL 字节不变、文本 widget 真正显示、组件 widget 明确拒绝并恢复源 Agent、取消授权不启动 MCP、确认信任后才连接并激活；项目/模型/Agent 下拉在深浅主题的选项对比度均 ≥4.5:1。删除覆盖实际确认/取消、归档对话及草稿提示、任务/PTY/脏缓冲/未完成 journal 阻断、原生历史字节保护、journal 保留、重启不重现、目录重加及失效目录删除。冷启动打开与删除并发时，待初始化 Host 会退出，不复活已删除记录。源码和打包 exe 的 8 项专项均通过，见 optimization.json / optimization-packaged.json。

本轮已执行 npm ci、lint/typecheck、8 个 unit、M0（含全部迁移测试）、adapter、11 组桌面 integration、10 项 profile-recovery、六种尺寸主题 e2e、四阶段 SIGKILL recovery。首次 integration 的整条消息 JSON 包含 `v2` 断言失败，未修改该断言，复跑完整 11 组通过；保留该次失败事实，不把一次复跑等同于穷尽竞态。

新版本安装/卸载尚未验证；旧版 0.1.2 的全用户登记和 1223 限制继续保留。后续打包程序的探针/专项只能证明相应 exe，不等价于安装/卸载验收。完整运行边界和未覆盖矩阵继续适用。

最终产物：`release/Pi Agent Desktop Setup 0.1.3.exe`，132,531,051 bytes，NotSigned，SHA-256 `28644a2505cdae9ce599cf3fba51329e85b899be86ad9fffe0501d4c847c0a21`。`optimization-artifact.json` 记录实际产物与锁文件哈希；Main/Host/preload 与当前 out 校验一致。`packaged-runtime.json` 验证该版本 SDK/SQLite/PTY，`optimization-packaged.json` 的 8 项专项及 `optimization-packaged-e2e.json` 的完整界面/六种主题尺寸/Monaco/PTY/重启均通过，pageErrors=[]。首次打包仍在执行时启动的 e2e 在 page.reload 超时，保留该失败事实；清理其测试进程后单独复跑完整通过，没有改断言。历史 installed-e2e.json 保持原安装版报告，新的 win-unpacked 结果另存，避免把直接运行混作安装验收。包内文档为打包时状态。

## 0.1.2 针对真实遗留数据的修复

本次补上上一版未覆盖的生产形态：conversation 索引与 profile journal 的 sourceFile 已经漂移到不同的缺失路径。只读检查用户数据库确认该对话没有 run journal 或搜索正文；测试重新构造隔离样本，不向用户配置发模型请求、不把用户会话当测试数据。

普通 UI 打开该样本即可自动迁移，验证原索引/日志备份、源 Agent 生效、旧 journal 补偿以及页面中不存在恢复中心。专项同时覆盖无 journal 的旧空索引、非法源配置后保留计划并跨重启继续、durable/imported 文件缺失拒绝空重建、新对话不被无关的历史文件缺失阻断、真实历史缺节点时原字节不变。四阶段 SIGKILL 测试改为验证“脏草稿仍阻断，处理后正常打开自动补偿”，不再依赖手动恢复页面。

0.1.1 及以下结论保留为历史证据；新版本交付结果见本轮 artifact、installer 和专项报告。

本轮实际通过：8 个单元、11 组源码和 11 组安装版桌面集成、10 项源码和安装版迁移专项、六组尺寸主题 UI（pageErrors=[]）、四阶段 SIGKILL 后的脏缓冲保护/自动补偿，以及 lifecycle、M0/迁移、adapter。安装版专项包含畸形计划策略拒绝默认 Pi、找回原文件取代空迁移并跨重启重开。测试均使用临时 agentDir 与离线 Provider。

安装产物为 0.1.2，132,525,942 bytes，NotSigned；SHA-256 `a383f873fde0b94b9d5ac1916d97938f4b1e0b999b036f38a10f668987697f0d`。SDK/SQLite/PTY 探针、安装入口哈希与安装版功能均通过，**卸载验证未通过**。NSIS 实际采用全用户模式，卸载的管理员确认返回 1223；临时安装目录 `Pi 安装与卸载 验证 Pig0sB/应用 路径` 和对应登记仍保留，不能清除登记掩盖未完成的卸载。

同时修正验收脚本：识别 DisplayName 版本后缀，安装/卸载显式 /currentuser，使用安装目录外的卸载器副本同步等待。由于现存全用户登记须先获得管理员确认清理，修订后的全套安装/卸载尚未重跑。installer.json 明确记录 uninstallSucceeded=false，不能沿用 0.1.1 的卸载成功结论。本轮可直接运行 release/win-unpacked/Pi Agent Desktop.exe 使用已验证的应用功能。当前目录报告为打包后验收结果，包内文档为打包时状态。

## 0.1.1 针对性修复验证（2026-10-22）

根因：Pi 1.2 的 SessionManager 在首条 user/assistant 消息前不创建 JSONL，旧版关闭 Host 后，日志中的内存 sourceLeaf 已不可达；恢复时 `branch(sourceLeaf)` 报 `Entry … not found`。本次仅只读核对用户提供的源路径不存在，没有把用户数据当测试目录或读取其认证。

| 范围 | 本轮证据 |
| --- | --- |
| 新会话持久化/切换失败补偿/旧版空会话恢复 | `npm run test:profile-recovery`；profile-recovery.json，涵盖首消息前 A→B→A、原生节点/身份、失败回滚、实际 UI 二次确认与取消、journal 备份、计划中断后修复配置再恢复、幂等及原历史字节不变 |
| 配置发现延迟 | 同组专项报告记录并发 profiles.list 的样本耗时，并断言查询前后 Host PID 不增加；单机样本不代表所有资源规模的性能保证 |
| 页面视觉/响应反馈 | 六个实际尺寸主题截图；工具栏顶部/高度一致且输入区不溢出，Monaco、PTY、Ctrl+C、搜索、Agent 表单及重启仍通过 |
| 回归边界 | lint/typecheck、8 个 unit、M0/迁移、adapter、11 组 integration、四阶段 SIGKILL recovery、lifecycle；仍使用临时 agentDir 与离线 Provider |
| 交付产物 | 版本 0.1.1，Windows 图标含 16/32/48/64/128/256 尺寸，保留未签名发行；最新 artifact.json/installer.json 和 installed-* 记录实际 exe 与测试结果 |

最终安装验证通过：installer.json 记录 installedBundlesMatch、installedProfileRecovery、installedIntegration、installedUI、uninstallSucceeded、dataRetained 均为 true。installed-profile-recovery.json 含 6 项检查，查询样本 7/7/6ms；installed-e2e.json 记录工具栏对齐且 pageErrors=[]。测试安装已卸载；用户原会话/配置没有被自动修改。当前安装包 `release/Pi Agent Desktop Setup 0.1.1.exe` 为 132,523,319 bytes、NotSigned，SHA-256：`f6c53232802d494a995ef9d90cd8519ca3ac4fff85b0736eebc0ee341f1ddf3e`。归档原生程序中已提取核对新应用图标。安装包内文档为打包时状态，本段与 evidence 为随后完成的实际安装验收结果。

源文件缺失无法区分“旧版未落盘”与“文件后来被删除”，所以只提供明确确认的空会话重建。曾有历史时必须先找回备份。已有源文件缺节点或源策略非法时保留阻断，不以空重建绕过。以下 0.1.0 历史验收及其未覆盖范围继续保留；本轮未重复性能大样本与商业模型/全新 Windows/长期压力矩阵。

## 0.1.0 首版历史验收

2026-10-22，Windows x64，系统 Node 22.23.2 / npm 10.9.8 / Git 2.55.0.windows.4；应用 Electron 42.11.18 / Node 24.19.0 / Pi 1.2.0。机器为 i5-12450H、12 逻辑处理器、约 15.7 GiB RAM。固定依赖见 package-lock.json。

17:44 最终验收完成：8 个单元测试、11 组源码桌面集成、11 组安装版集成、迁移 SDK/隔离回归、四阶段 SIGKILL 恢复、六组实际主题/尺寸 UI、安装/卸载均通过。当前安装包 132,498,522 bytes，Authenticode=NotSigned，SHA-256 为 e154da4a65ccbb3bb4d9b98f28532cb798c4784fcf20af3cb38339754e558cc7。installer.json 记录相同 SHA，并验证安装入口与当前构建哈希一致；SHA256SUMS.txt 随 release 提供。安装测试已经卸载临时程序，项目与测试数据保留，没有为用户留下默认安装。

底层是项目依赖中的真实 Pi SDK、Agent loop、SessionManager 和 Runtime。自动测试通过官方 faux provider 接口生成可重复的离线响应，真实执行工具及 request hook；不读取用户认证、不访问付费模型。全部项目、agentDir、会话、Git 仓库、安装目录均为临时专用目录。源代码和测试迁移副本保留上游 MIT 许可；相邻插件和全局 Pi 未作修改。

## 首版需求与证据

| 需求           | 实现与实际验证                                                                                                                               | 证据                                                                                  |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| R01 桌面运行   | Electron 窗口、单实例、关闭时停止并释放任务/Host/PTY；开发构建和安装程序分别验证                                                             | e2e.json、lifecycle.json；安装结果另见 installer.json                                 |
| R02 项目管理   | 目录选择、规范化去重、最近项目；目录失效明确报错，重新定位与每会话显式绑定，保留原 JSONL cwd header                                          | integration.json 的 R02 场景                                                          |
| R03 对话管理   | 项目内多对话、新建/命名/搜索/归档恢复、独立草稿；导入先复制原文件，Pi 正文仍为唯一来源                                                       | integration.json、e2e.json、performance.json 的原始文件不变断言                       |
| R04 真实聊天   | Pi 流式事件、真实 read/write、工具结果、错误后重试、停止至 settled；重复 requestId 不追加第二条用户消息                                      | m0-sdk.json、integration.json；最终 request 捕获在 adapter 测试临时根                 |
| R05 运行选项   | Agent/可用模型/思考强度、真实生效工具和系统提示词；选项经 SDK 应用，切换 Host 后重新订阅；运行租约覆盖轮后检查点                             | m0-sdk.json、adapter-profile.json、integration.json；付费 Provider 模型菜单未人工联调 |
| R06 对话树     | 由 Pi 原生 entry ID/parentId/label 生成回合视图；预览、定位、轮后导航、问题前重试、分支、标签、Runtime fork；旧分支保留                      | 迁移 tree fixtures、m0-sdk.json、integration.json、e2e.json、performance.json         |
| R07 Git 同步   | 显式启用、应用分支、独立 index/commit-tree、初始/轮前/轮后/中断点、节点/双节点 Diff、预览 revision；恢复日志与补偿，重启阻断未完成操作       | unit.log、integration.json、recovery.json；四个持久化阶段均真实 SIGKILL 后恢复        |
| R08 Agent 管理 | Profile YAML/提示词编辑、显式四类白名单、保存/校验与激活分开；受控加载、最终请求过滤与独立工具执行门控、shared/private/compaction、Host 重建 | evidence-m0.log、adapter-profile.json、integration.json、agents.png                   |
| R09 文件工作区 | 按层文件树、Monaco/Worker、文本/图片/二进制分流、版本保存、BOM/CRLF、外部修改和脏草稿、磁盘/检查点 Diff、路径行号跳转                        | integration.json、e2e.json；自动化实际编辑并读取磁盘断言                              |
| R10 真实终端   | node-pty + PowerShell + xterm，多个标签、输入、resize、选择输出入草稿；实测输出标记、运行循环、Ctrl+C 后继续执行                             | e2e.json、lifecycle.json、packaged-runtime.json                                       |
| R11 持久化     | SQLite WAL/FULL 索引/设置/草稿/布局、原生 JSONL；重启重建会话状态、Host 崩溃重开、generation/revision、写租约/外部指纹、恢复中心             | e2e.json、lifecycle.json、integration.json、recovery.json、evidence-m0.log            |
| R12 可交付性   | 锁定依赖、检查命令、Windows CI 定义、NSIS x64、文档/许可、安装版 SDK/SQLite/PTY/Monaco 与流程验证                                            | 命令记录与 JSON 见下；安装结果以 installer.json/installed-\*.json 为准                |

此矩阵区分已实现功能与验证覆盖。没有把整个计划的 T01–T35 矩阵或所有 Windows 环境写成“全部通过”。安装验证报告在实际安装、集成、UI、卸载结束后生成；缺少 installer.json 时不能据本文推断安装已通过。

安装版还验证了对话重命名/归档恢复和界面搜索。最后修复 SDK setModel/setThinkingLevel 自身写入 JSONL 被误判为外部改写的问题；模型/思考选择可在真实 SDK 持久化并随原生树导航保留。空闲 Host 回收同时检查 Main 任务租约，避免 SDK 已 settled、Git 轮后事务仍在执行时回收进程。安装包内文档为打包时状态，交付目录中的本报告与 evidence 包含随后执行的最终安装结论。

## 可复现检查

| 命令                             | 验证范围                                                                                                                                                         | 记录                                                                                                          |
| -------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| npm ci                           | 精确依赖，下载 Electron，SQLite 单独 ABI 重建                                                                                                                    | evidence-npm-ci.log                                                                                           |
| npm run lint / typecheck         | authored 代码的静态检查；迁移源码另由原测试覆盖                                                                                                                  | evidence-lint.log、evidence-typecheck.log                                                                     |
| npm test                         | 8 个测试：全部迁移树边界 fixture、1,000 轮纯函数、扁平传输；真实 Git 新增/修改/删除/二进制/ignored/hooks、暂存拒绝、嵌套/父仓库、共享 common-dir 锁、filter 拒绝 | evidence-unit.log                                                                                             |
| npm run test:m0                  | 29 个 MCP 域、34 个提示词、47 个隔离场景；上游真实 SDK shared/private/compaction/late hook；实际桌面 SDK 与 mock MCP、会话租约和外部改写                         | evidence-m0.log、m0-sdk.json、m0-mcp.json                                                                     |
| node scripts/adapter.mjs         | 捕获最终 Provider 请求，A→B→A、不可变激活快照、压缩、非法/缺失配置、实际选中 MCP/扩展工具与未选资源、冻结 Provider 拒绝                                          | evidence-adapter.log、adapter-profile.json                                                                    |
| npm run build                    | main/preload/host、Monaco Worker、renderer 分块、第三方许可文本                                                                                                  | evidence-build.log                                                                                            |
| npm run test:integration         | 真实 Electron 受限 API，项目/多对话/SDK 工具/文件/树/Git/Profile/串行并行/cwd 重绑/联合恢复/Host 异常与旧版本拒绝                                                | evidence-integration.log、integration.json                                                                    |
| npm run test:e2e                 | 窗口点击发送、Monaco 编辑保存、实际 PTY 输出与 Ctrl+C、树预览、显式空权限表单、六个尺寸主题、重启布局/历史                                                       | evidence-e2e.log、e2e.json、screenshots/                                                                      |
| node scripts/recovery.mjs        | 在 backup_durable、files_switched、session_switched、metadata_committed 处 SIGKILL；每次重启检查 journal、禁止发送、恢复源文件/历史、重复恢复幂等                | evidence-recovery.log、recovery.json                                                                          |
| node scripts/lifecycle.mjs       | 8 会话轮换、最多 4 个空闲 Host、实际终止 Host 后重开、旧 revision 拒绝；退出后检查所属 Host/PowerShell PID 已结束                                                | evidence-lifecycle.log、lifecycle.json                                                                        |
| node scripts/performance.mjs     | 通过 SDK 生成并导入 10,000 entry / 1,000 轮（含 8,000 metadata），原文件不变；图形/定位/列表/300 条消息窗口                                                      | evidence-performance.log、performance.json                                                                    |
| npm run package:win              | unsigned Windows x64 NSIS；应用自有 Pi，不引用全局目录                                                                                                           | evidence-package.log、release/                                                                                |
| node scripts/installer-smoke.mjs | 拒绝已有用户安装；当前非提权 token 安装到临时中文/空格路径；安装版 SDK/SQLite/PTY、完整 integration 和 UI；卸载并保留项目/测试数据                               | evidence-installer.log、installer.json、installed-integration.json、installed-e2e.json、packaged-runtime.json |

路径未写前缀的 JSON 均位于 docs/evidence，日志位于 docs。临时测试根写入各报告，便于检查实际 JSONL、Provider payload 和 Git 对象；测试不自动删除这些证据。

## 兼容性修复与恢复边界

- Pi 1.2 Provider 接收 TranscriptContext。迁移层通过公开 getCurrentSystemPrompt/getCurrentTools/normalizeContext 适配，保持最终请求和工具执行两道门控。
- SDK 的 tools 白名单会删掉 custom tool registry，不能以此实现 Profile 权限。桌面仅加载选定资源，再用 Profile 策略限制真实可用 schema、提示词和执行；选中 MCP/扩展的实际执行测试防止“全关掉便宣称隔离通过”。
- 原生树在进程间采用扁平 entry/parentId/label 传输，避免 Electron 对 1,000 轮深树的克隆限制。显示还原关系，事实仍为 Pi SessionManager。线性 metadata 后缀迭代处理，避免 8,000 条记录的递归栈溢出。
- 恢复是 Git、JSONL、SQLite 之间有日志和补偿的工作流，不是跨系统原子提交。应用先持久备份，未完成 journal 阻断写入。不会 reset --hard、clean、删除分支或静默覆盖脏编辑。
- 同 cwd 不排队抢跑；明确报告已有任务。Git common-dir 短事务锁采用非阻塞拒绝，不在持有 cwd 租约时等待另一事务，因此不形成相反顺序的等待链。外部 Git/CLI 不服从应用锁。

## 实际限制和未覆盖验收

1. 只交付 Windows x64、自带 Pi 1.2.0；未签名、asar:false，没有自动更新和外部 Pi 安装路径切换。Windows 可能显示未知发布者。Git 仍需在系统可执行路径中。
2. 全部模型自动测试离线，真实运行 Pi loop 和工具；没有使用用户凭据测试商业 Provider/OAuth/计费。正常启动使用用户已有 Pi 认证，可能仍需其完成登录与模型设置。
3. Host 为隔离生命周期和受控加载的边界，不是 OS 安全沙箱。用户授权的 shell/扩展和应用外进程具有各自文件/网络权限；文件指纹检测外部会话改写，不能阻止外部程序写入。
4. 自定义 TUI 组件不兼容；支持 select/confirm/input/notify。MCP 仅直接工具，暂不支持交互 OAuth、!command 凭据解析、codemode/search/deferred 网关。未验证所有第三方扩展/模型 SDK 组合。
5. Git 同步拒绝子目录项目、子模块、嵌套仓库、sparse/index 特殊标志、用户暂存改动和文件 filter 属性（含 LFS）。ignored 文件不进入快照；已有跟踪文件即使后来 ignored 仍受 Git 跟踪。当前项目中被忽略的 Profile 若不在目标快照，预检查可能拒绝回退，保持 fail closed，需用户先处理配置位置/缺失。没有单独的“返回原开发分支”按钮；关闭同步会保留当前应用分支，已有原分支指针仍保留，可在处理当前修改后通过 Git 手动切换。
6. 还未独立覆盖 Git 缺失/unsafe ownership/元数据损坏、Windows 文件锁/大小写/符号链接/极长路径的全部故障矩阵，也未做多 worktree 并行长时间压力测试。已有真实 common-dir 互斥用例不等于穷尽外部竞态。
7. 1,000 轮与 10,000 entry 是单次指定样本（8,000 条为 metadata），没有测量 5,000 轮纯问答或无限深分叉。performance.json 记录本机时间和内存，是样本值，不是 P50/P95。空闲 Host 约 210–220 MiB/个；上限 4，运行中的任务不被为满足上限而中断。
8. 聊天区只发送/显示最近 300 条消息，旧记录可从树预览；当前没有独立的历史分页滚动。文件超过 2 MiB、二进制或不适合 UTF-8 的文件只读。终端 scrollback 与推送缓冲有界，关闭终端后不恢复旧 shell 进程。
9. SQLite 启动备份和迁移实现存在，但未执行全部损坏数据库/迁移失败故障注入；没有自动扫描磁盘恢复丢失索引的完整向导，可通过导入原生会话建立索引。未做长期 watcher/订阅增长曲线测试。
10. 安装测试验证的是本机中文账户下当前非提权 token，并非全新 Windows 虚拟机或新建独立标准账户。CI 文件已提供，未宣称远程 GitHub Actions 已执行。输入法组合态有代码保护，未进行真实中文 IME 人工键入验收。

SIGKILL 验证进程强制退出后的恢复，不等价于断电、磁盘损坏或整机崩溃验证；这些环境仍未测试。

这些限制仍属于首版验收边界，没有用静态页面、模拟 Agent 循环、放开权限、仅开发启动或跳过安装来代替相应验证。
