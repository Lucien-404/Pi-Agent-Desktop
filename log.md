# 更新日志

## 2026-12-14 · 修复 CI 原生会话测试的路径差异

- 会话互通、界面和沉浸式专项先将临时根目录转换为真实路径，再创建 Pi 原生会话，避免 Windows 短路径或目录别名与桌面项目路径不一致。会话发现断言失败时附带原始路径、真实路径及双方会话目录，便于定位远端环境差异。
- 界面专项的 Agent 保存断言改为检查实际生成的 `interface-agent.md`。
- 本地别名 TEMP 下，旧脚本复现原第 99 行 `0 !== 1`，修复后普通/别名两种 TEMP 各通过 6 组互通专项，另通过别名环境的 6 组界面及 10 组沉浸式专项。lint、typecheck、20 项单测、构建及 12 组桌面集成通过。证据与范围见 [验证报告](docs/TEST_REPORT.md)。远端 Actions 尚未重跑，本轮未打包或安装。

## 2026-12-13 · GitHub 首页与界面展示

- 重写 README，围绕对话、文件管理与预览、集成终端、对话树与 Git 联动、自定义 Agent 展示工作方式。详细操作、配置示例与开发验证命令整理至 [使用指南](docs/USAGE.md)。
- 明确沿用 Pi 原生对话树，将对话回退与 Git 文件检查点结合。启用同步后，可在有检查点的回合预览并确认恢复，让对话上下文与工作区文件一起回退。保留同步默认关闭、仓库限制与恢复保护说明。
- 自定义 Agent 介绍覆盖 Pi 内置工具、第三方插件、Skills 和 MCP 服务，强调按配置选择加载与连接，在工具定义、插件提示词和技能说明进入模型上下文前筛选，减少无关能力对上下文的占用。保留保存与激活、能力字段省略与空列表的不同语义。
- 使用临时项目、隔离的 Agent 目录和预先编写的离线对话拍摄真实 Electron 窗口，加入工作区、对话树、Agent 管理、节点 Diff、恢复预览及文件右键菜单共 6 组深浅主题截图。图片使用 `<picture>` 和 `prefers-color-scheme` 自动选择，每处只展示当前主题对应的一张图。
- 已检查文档本地链接、章节锚点与图片引用，校验审查 Agent 配置示例，并在本地 Edge Chromium 中验证 6 组图片的浅色、深色和切回浅色共 18 次选择。截图过程无页面异常，示例项目的 4 条搜索测试在集成 PowerShell 中通过。本轮仅更新文档和展示素材，未重新执行应用全量回归、构建或打包。

## 2026-11-23 · 代码区中文字体

- 代码块、行内代码、文件预览和 Diff 的中文优先回退到 Noto Sans SC，未安装时使用微软雅黑 UI。英文继续使用现有等宽字体；正文与思考字体保持不变。终端沿用同一字体栈。
- 源码构建、源码及打包版四处实际字体验证通过：中文由 NSimSun 改为 Noto Sans SC，英文仍为 Cascadia Mono，英文字符宽度保持一致。深浅主题与 Diff 已复核，页面错误为 0；打包 SDK、SQLite、PowerShell PTY 探针通过，22 个构建文件匹配。欢迎与空对话的陪伴文案保持原样。
- Windows x64 安装包为 `release/Pi Agent Desktop Setup 0.1.17.exe`，132,578,165 bytes，未签名，校验值见 [验证报告](docs/TEST_REPORT.md)。旧同名产物已归档，未覆盖已有安装。

## 2026-11-19 · 更温和的欢迎与空对话

- 欢迎区从当前时段问候和六句通用英文问候中自动随机选一句，空对话准备六句简短表达。启动或打开空对话时选择，编辑草稿和切换主题时保持稳定，不提供问候语选择入口。
- 欢迎与空对话使用居中的 Pi、问候与一句陪伴文案。沿用 Noto Serif SC 字体和原字号，标题字重由 550 调整为 350；Pi 为 44px，小高度窗口为 36px，不带外围光晕、圆环或装饰点，页眉标记不变。
- 进入时轻微淡入一次，尊重减少动画偏好，适配小高度窗口。移除原有欢迎区操作说明和额外创建按钮，保留侧栏新建项目入口。
- 终端空状态仅显示一个新建按钮，移除冗余说明与固定底部提示，已有终端保留工具栏。
- 本轮通过 lint、typecheck、20 项单测、12 组桌面集成和构建。最终源码与打包窗口检查覆盖全部问候、时间边界、显示稳定性、实际字体、图形尺寸、三种窗口尺寸及深浅主题，页面错误为 0；打包 SDK、SQLite 和真实 PowerShell PTY 探针通过，22 个构建文件匹配。
- Windows x64 安装包为 `release/Pi Agent Desktop Setup 0.1.17.exe`，132,577,428 bytes，未签名，校验值见 [验证报告](docs/TEST_REPORT.md)。旧同名产物已归档；保留已有安装，本轮未执行安装或卸载。

## 2026-11-18 · 思考内容字体

- Agent 思考正文采用 Noto Serif SC，与回复正文使用同一套衬线字体。
- lint、源码构建和临时离线会话验证通过，已检查深浅主题的实际窗口。
- 打包版思考字体实测及 SDK、SQLite、PowerShell PTY 探针通过。
- 已生成 Windows x64 安装包，放在 `release` 根目录，旧版归档到 `release/archive`。产物校验信息见 TEST_REPORT。

## 2026-11-17 · 0.1.17 工作区交互与排版

- 消息发送按钮改用向上箭头。工作区的四条分隔线可从实际按下的位置拖动，也支持方向键微调。分栏尺寸按项目保存。
- 点击项目名只展开或收起对话列表，选择具体对话才切换工作区。各项目按自己的索引显示对话，切换时显示正确的记录。
- 仪表盘收起时只显示上下文进度条和百分比。展开后，进度条、已用 token 数 / 模型窗口和百分比在面板内同一行显示。点击原位置即可收起。
- Agent 回复正文和标题、会话标题及欢迎标题使用 Noto Serif SC。运行仪表盘和操作控件使用无衬线字体，优先使用系统苹方。文件预览、Diff、代码块和终端采用等宽字体。
- 20 项单测通过。直接运行打包程序验证了深浅主题字体、7 组仪表盘专项、12 组桌面集成及 SDK、SQLite、PowerShell PTY 探针。Windows x64 安装包放在 `release` 根目录，旧包已归档。校验信息见 [验证报告](docs/TEST_REPORT.md)。

## 2026-11-17 · 提交仓库清理

- 移除未调用的 Git 备份函数、回滚函数的多余参数，以及 Pi 适配层的空事件监听和只写不读的字段。
- 移除首版实施方案和 3 张过时的失败调试截图，精简阶段进度。旧方案和完整进度可从 Git 提交 `50efdc9` 查阅。上轮清理也释放了约 512 MiB 的本地临时打包和重复测试产物。
- 清理后的源码通过 lint、类型检查、未使用符号检查、20 项单测、SDK 适配回归、源码构建和 12 组桌面集成。详细结果见 [执行进度](docs/PROGRESS.md#仓库清理2026-11-09)。

## 2026-11-09 · 0.1.17 Agent 管理与默认模型

- Agent 管理支持新建全局或项目 Agent，也可移动已有配置。保存时检查同名配置、外部改写和未保存的文件草稿。新增描述字段，修复系统提示词输入框的焦点描边，保存时在 YAML 结束标记与正文之间留出一空行。
- 内置工具清单标明 Pi 默认启用的 `read`、`bash`、`edit`、`write`，以及同一 SDK 提供的可选工具 `find`、`grep`、`ls`、`powershell`。
- 修复切换 Agent 时空 `model` 回到旧会话模型的问题。现在优先使用 Agent 明确指定的模型，留空时继承当前可用的桌面默认模型。默认模型不可用时提示并回退到会话基线。已通过离线集成验证实际请求模型、会话重开和失败回滚。

Windows 安装包位于 `release`。构建校验和验证结果见 [执行进度](docs/PROGRESS.md)。

## 2026-11-05：0.1.16 本地模型上下文同步

Desktop 读取 Pi 已配置的本机 OpenAI 兼容模型列表，为当前模型使用 Strata 返回的实际上下文窗口。窗口在 Pi SDK 内存注册表中更新，仪表盘沿用 SDK 的用量，模型配置文件无需写回。显式窗口覆盖与已注册扩展保持优先。实际验证见 PROGRESS 和 TEST_REPORT。

## 2026-11-05：0.1.15 文件自动保存与草稿恢复

文件编辑停顿后自动保存，保留即时写入应用草稿、Ctrl+S、磁盘版本校验和同目录写入协调。新版能打开已经缺失的文件草稿，也能在移除项目时预览并保留草稿。重新添加同一目录可恢复所保留的草稿。离线专项、集成及安装包证据见 PROGRESS 和 TEST_REPORT。

## 2026-11-04：0.1.14 终端右键复制/粘贴

右键复制后清除高亮；没有选区时右键粘贴，只在终端处理。剪贴板读取绑定活跃终端并沿用恢复/任务输入门控，文本走 xterm paste 与原 PTY 输入校验，保留换行和 bracketed paste。异步回复检查终端身份、可见性和选区版本。实际验证结果与打包证据见 PROGRESS/TEST_REPORT。

用户报告 net.py 再次被 VS Code 打开，本次捕获完整父进程链，源于 Vite 构建依赖执行 net use 时命中 Python Scripts 内同名脚本。依用户要求保持项目原构建方式，撤回临时包装；确认另一份源码内容匹配后，按明确授权备份并删除 D:/Python313/Scripts/net.py。系统命令解析和原构建/单元测试已恢复正常。没有修改 PATH、文件关联或全局 Pi。

已通过 lint/typecheck、19 unit、build/package:win、11 组源码集成、完整 E2E、源码和最终打包 exe 各 7 组终端专项与打包 SDK/SQLite/实际 PTY 探针；pageErrors=[]，48 个分发文件 SHA 与 10 项生产依赖一致。NSIS 0.1.14 为 132,574,430 bytes、NotSigned，SHA-256 `b0078190cd001276f77fc8a79d58515768d41b5c239e75d651bcd754fa322f18`。源码/打包证据为 terminal-actions*，命令冲突处置见 net-command-conflict.json；历史证据保留。未安装/卸载，完整恢复/压力和商业 Provider 限制保留。

## 2026-11-03：0.1.13 终端右键复制

按要求支持左键拖选终端文字后直接右键复制。Renderer 在 capture 阶段读取真实 xterm 选区，经 typed IPC 让 Main 写入 Windows 剪贴板；非空/长度/未知字段校验沿用受限 preload 与来源检查。保留选区、发送选中输出到草稿、原键盘及 PTY 输入，不把复制变成终端输入；shell 退出后的可见输出也能复制。新增真实窗口/PowerShell/剪贴板专项，源码 5 组通过；实际完整验证与打包记录见 PROGRESS/TEST_REPORT 和 terminal-copy* 证据。未修改用户 PATH、文件关联、全局 Pi 或认证。

已通过 lint/typecheck、19 unit、build/package:win、11 组源码集成、完整 E2E、源码/打包各 5 组复制专项与打包 SDK/SQLite/实际 PTY 探针；48 个分发文件和 10 项生产依赖匹配。unit exit 0，保留已知 Vite close timeout 提示。安装包 0.1.13 为 132,571,886 bytes、NotSigned，SHA-256 `03bb7c0f1dd8e4a0ac21cdea062fdbd51dd1b673f5af67a97ade99e7ae17d9fe`。未安装/卸载，未重跑完整恢复/压力或商业 Provider；包内文档是构建时状态，当前报告为最终记录。

## 2026-11-03：0.1.12 失效 MCP 引用与 IDA 状态

排查发现 Reverse_Engineer 源定义仍保留 ida-pro-mcp，而表单仅显示发现的能力，使失效引用被隐藏。表单现保留并标注这些项供取消，保存后读回文件、提示写回与激活的区别；聊天菜单提供重新加载，沿用已有权限预检/事务/Host 重建。快照与源配置不一致会提示，不清理历史、不自动切换策略。官方 ida-mcp:status-bar 提供受限的纯文本组件桥，支持异步刷新、失败状态、清除和释放；未知终端组件行为不变。自动测试不导入用户扩展，不连接真实 IDA，不修改全局 Pi 或用户配置。实际验证/打包证据及未覆盖限制见 PROGRESS/TEST_REPORT 的 0.1.12 节。

已通过 npm ci、lint/typecheck、19 unit、M0/迁移、adapter、build/package:win，源码 6 组 IDA、11 组集成、6 组界面、9 组工作区、4 组状态专项；打包 exe 的 6 组 IDA、11 组集成与 SDK/SQLite/实际 PTY 探针通过。新证据统一使用 ida-compat-*，保留历史证据。48 个分发文件哈希和 10 项生产依赖一致。0.1.12 安装包 132,570,740 bytes、NotSigned，SHA-256 `d4d443b97dba1e4e768d6f2a66e8496dfbc2ab315d8d9ee5dfbb32884c236bd3`。未安装/卸载，未联调真实 IDA/商业模型；包内文档为构建时状态，当前报告为最终记录。

## 2026-11-03：0.1.11 Agent 设置与文件管理

按本轮要求拆分 Agent 列表/详情滚动，完整配置编辑改为系统提示词正文编辑，增加独立只读源文件窗口；聊天菜单增加默认 Agent/默认 Pi 的设置、星标和清除。文件树增加文件、文件夹和根空白的主题右键菜单，支持独占新建、不覆盖目标的重命名、路径复制与 Explorer，保留目录锁、恢复及未保存编辑保护。重命名同步更新打开的文件路径，并处理旧子树刷新造成的 ENOENT 误报。

补充要求将全部滚动条统一为细窄主题样式，涵盖设置、列表、弹窗、文本框、消息、Monaco/Diff、xterm 及源文件窗口。新增隔离离线专项与六种主题尺寸截图；实际验证结果、打包信息及范围限制以本轮 PROGRESS/TEST_REPORT 和 workspace-improvements* 证据为准。没有使用用户凭据、修改相邻插件/全局 Pi 或执行安装/卸载。

已通过 npm ci、lint/typecheck、17 unit、源码/打包各 11 组 integration、6 组源码 interface、源码/打包各 9 组新增专项（pageErrors=[]）、build/package:win 和打包 SDK/SQLite/实际 PowerShell PTY 探针。48 个分发文件哈希及 10 项生产依赖匹配。安装包 `release/Pi Agent Desktop Setup 0.1.11.exe` 为 132,566,873 bytes、NotSigned，SHA-256 `d991be324e5f999b587f3e47b25a2c26cce60b4d3d74b47bc64cb4e8b0e6e65a`。未安装/卸载，商业 Provider、完整 SIGKILL/长期压力及既有安装登记限制继续保留。

按用户要求，本次本地 Git 提交包含 0.1.11 的源码、版本号、文档、专项脚本及源码/打包验证证据与截图。沿用以上实际验证结果，本次日志整理不重复测试或打包；安装包、依赖、构建目录和原始日志继续保持忽略，不向远端推送。

## 2026-10-31：0.1.10 聊天内容与展开体验

优化思考/工具的轻量折叠入口，移除左侧三角，鼠标悬停或键盘聚焦时在右侧显示 `>`，展开后平滑旋转为向下的 `v`。工具详情去掉 JSON 外壳，按目标文件、写入内容、执行命令和修改前后内容展示，自动换行并保留 Markdown、代码中的字面转义及未知参数。

聊天、思考和工具滚动条使用低对比度细滑块、透明轨道并移除系统上下按钮。长思考自动跟随末尾，手动上翻后暂停，回到底部或重新展开后继续跟随。Agent/模型/思考菜单、项目会话列表和仪表盘均加入展开/收起动画，并适配减少动画偏好；仪表盘展开时“本机资源”旁箭头向下，资源轮询仍随展开状态启停。

新增参数保真 unit 与真实窗口/离线 SDK immersion 专项，保留 typed preload、单 writer/目录锁、原有权限和恢复语义。实际验证及交付哈希见本轮 PROGRESS/TEST_REPORT 和 immersion* 证据。本次仅在项目内修改，不使用用户凭据，不执行样例中的联网代码，不改相邻插件、全局 Pi 或现有安装登记。

已通过 npm ci、lint/typecheck、17 unit、build、11 组源码 integration、6 组 interface；源码与打包 exe 各 6 组 immersion、7 组 dashboard 通过，pageErrors=[]。打包 SDK/SQLite/实际 PTY 探针与 48 个分发文件哈希通过。0.1.10 安装包为 132,561,326 bytes、NotSigned，SHA-256 `9b110a910a21745cd78e54b9424f8bb323bf76a77cd6b813d9a71f8a7f4cf779`。未安装/卸载，未重跑商业 Provider、完整 SIGKILL 或长期压力场景。

交付文件：`release/Pi Agent Desktop Setup 0.1.10.exe`；验证报告及截图索引：`docs/evidence/immersion*.json`。本次日志补充仅整理已有实现与验收结果，未重新执行测试或打包。

## 2026-10-30：提交本轮桌面更新（0.1.6–0.1.9）

按用户要求补齐本次更新日志并提交到本地 Git。提交范围包含当前尚未提交、彼此依赖的 0.1.6–0.1.9 源码、文档、测试及验证证据：原生会话互通与运行中指导、设置和消息界面整理、发送键切换暂停，以及默认收起的 CPU/GPU/内存/token 速度与上下文仪表盘。最终界面默认仅显示上下文进度条和百分比，点击展开完整内容，支持键盘操作，收起时暂停资源轮询。

沿用各版本下已记录的实际验证结果与限制；本次仅整理日志和 Git 提交，不改应用行为，不重复功能测试或构建，不执行安装/卸载。0.1.9 安装包、node_modules、out、release 和原始日志继续由现有忽略规则排除；未提交认证、用户会话或测试临时目录，也未向远端推送。

## 2026-10-30：0.1.9 仪表盘默认折叠

按用户反馈压缩输入区上方仪表盘：默认仅显示上下文进度条与百分比，点击展开现有完整面板，点击标题或使用键盘收起。收起时暂停资源轮询；未知用量与原生上下文估计不变。更新原有界面专项以覆盖折叠布局，检查与打包结果见本轮 PROGRESS/TEST_REPORT 及 dashboard-collapsible* 证据。

已通过 lint/typecheck、源码 build、7 组源码和 7 组打包 dashboard、6 组界面/重启专项，pageErrors=[]。打包 SDK/SQLite/PTY 探针和 48 个分发文件哈希验证通过。0.1.9 NSIS 为 132,558,754 bytes、NotSigned，SHA-256 a5d480688f9fe58c5422bd6bf0b3e12e596955d1a4f02d523e676387fdcc4d92；未安装/卸载，不重复无关 SDK/恢复/压力全量测试。首次界面专项的模型定位歧义已通过精确定位修正，保留产品断言复跑通过。

## 2026-10-30：0.1.8 暂停按钮与运行仪表盘

发送键在 Agent 工作中变为暂停，复用 SDK abort 并保留草稿/输出；运行中 Enter 继续指导。输入区上方集中展示整机 CPU/GPU/内存、原生输出分片 token/s，以及完整上下文整数和占比。增加 Main 只读采样服务和 Host 输出统计，不改权限、恢复或 transcript 事实来源。GPU 不可用显示未知，实时速度带估算标记，成功结束按 Provider 用量校正。新增 dashboard 专项与计数边界 unit；实际验证和打包结果见 docs/PROGRESS.md、docs/TEST_REPORT.md 与 dashboard-* 证据。接手已有修改和历史证据保留，不使用用户认证或修改相邻插件/全局 Pi，不执行安装/卸载。

最终通过 npm ci、lint/typecheck、14 unit、M0/迁移、adapter、11 组源码集成；源码与打包 exe 各六组 dashboard 专项均通过，覆盖实际 GPU 采样、暂停/草稿、指导、流式速度/最终 Provider tokens、上下文和八种尺寸主题，pageErrors=[]。打包 SDK/SQLite/PTY 探针通过，48 个分发文件哈希一致。NSIS 132,557,053 bytes、NotSigned，SHA-256 473e5518716fdf9cc884bb0a208d687f8a7e1f5e01de74fec0acf0b6b8642001；未安装/卸载。GPU 冷启动超时由首轮 4 秒调整为异步 8 秒上限并保留失败重试，复验通过。

## 0.1.5：Agent 兼容、缺省能力、默认模型与项目侧栏（2026-10-23）

按用户要求，将本次 0.1.5 的实现、迁移适配、回归脚本、文档和验证证据一并提交到本地 Git。此次提交整理不改变应用行为，沿用本节已记录的实际验证结果；未重复构建、运行测试或执行安装/卸载。安装包、构建目录、依赖及原始日志继续保持忽略，不纳入源码提交。

- 根因已定位：pi-subagents 0.78.0 的 SubagentFleetStatus.setContext 在 hasUI 时注册 onTerminalInput，不受 RPC widget 分支保护。旧桌面将该非交互注册抛为 TUI 错误，SDK onError 再使激活失败；随后终端 fleet widget 工厂也会触发相同问题。现按 RPC 返回空取消订阅，终端专用 widget/页眉/页脚不执行，仅保留警告；交互 custom 仍明确拒绝。扩展 notify 单独传递 notice，不再伪装成阻断错误。
- MCP 初始化失败/超时、配置缺失或服务禁用，仅关闭失败连接并省略其工具，其他选中服务和 Agent 继续生效；初始化限时 8 秒，实际工具仍保留 30 秒请求超时。非法配置、歧义名称和信任错误仍阻断。启动服务后重新激活 Agent 重连。
- 按本轮用户要求，四类能力缺省均不限制，显式 [] 均禁用；加载选择、策略、提示词和执行门控同步，表单全部勾选。取消单项会将其余能力具体写回；不修改用户已有 Profile 文件，保存和激活仍分开。
- 模型下拉可将当前模型设为默认或清除，默认项带 ★。每次应用启动后，对话首次正常打开应用默认模型；本次启动中的手动模型/Agent 切换和事务恢复沿用各自选择。默认模型不可用时警告并保留可用模型。
- 新建项目表单支持名称和工作目录，选择/取消目录走 typed API；项目侧栏可展开对话，项目旁新建对话/删除，保留搜索、归档、重命名及文件树。修复启动恢复的迟到项目选择覆盖用户新选择，以及删除其他项目误切换当前项目。删除继续保留 JSONL、Git、journal 与脏缓冲保护。
- 已完成源码静态检查、11 unit、M0/迁移（29 MCP、34 提示词、47 隔离及真实 SDK）、adapter、11 组 integration、优化/删除、原状态专项、完整 e2e。新增 desktop-updates 专项验证终端监听、MCP 部分失败、缺省/空权限、真实默认模型重启覆盖、多项目及六种主题尺寸；实际安装的 pi-subagents/pi-mcp-adapter 仅在隔离 HOME/agentDir 和离线 Provider 下加载，不使用用户认证。最终重跑和产物证据以本节后续记录为准。
- 补充验收：10 项 profile-recovery、四阶段真实 SIGKILL 重启/脏缓冲阻断/自动补偿/幂等，以及 Host/PTY 生命周期回归通过。恢复驱动首次因 SIGKILL 的 signalCode 与 Playwright 已释放 dispatcher 发生等待/句柄错误；改为提前保存测试子进程句柄并识别已退出进程后，保留原断言重跑通过。界面回归首次引用已移除的项目下拉/工具栏，已改为项目分组与现有工具栏定位；权限语义变化对应的原迁移 fixture 现显式写出空数组。
- 最终 0.1.5 安装包已生成：132,542,341 bytes、NotSigned，SHA-256 `b2d573db611a6e1ffe7bbbd8e2947956896fc0648f5c4070f6c7e8c53d0a2cfa`。全部 48 个 out/迁移 Profile 分发文件与工作区哈希一致；打包 SDK/SQLite/PTY 探针与全部 8 项 desktop-updates 专项通过，源码专项最终重跑和 11 组 integration 同样通过，pageErrors=[]。报告为 desktop-updates.json / desktop-updates-packaged.json / desktop-updates-artifact.json；未安装/卸载。包内文档为打包时状态，后续验收以这些报告为准。
- 本轮仍未验证商业 Provider、真实第三方后台子任务和完整用户项目环境；不自动安装/卸载，不清理 0.1.2 旧登记。

## 2026-10-23 — 提交本轮更新，记录未解决的 TUI 报错

按用户要求，先将本轮 0.1.3–0.1.4 的实现、文档与验证证据提交为 `3ad5fbf`（`feat: improve agent switching and desktop status controls`），随后补写本条日志。更新包括 Agent 切换预检与技能装载、授权提示、下拉主题对比度、项目和对话删除入口，以及桌面原生工作状态与 RPC 文本 widget 显示。安装包保持已生成的 0.1.4，本次未重新构建或安装。

用户实际使用时仍出现“此扩展需要 TUI 自定义组件，桌面暂不支持；请取消该操作。”及“重试打开对话”。此问题尚未解决；之前通过的临时扩展 fixture 和离线打包专项只覆盖所测路径，不能据此认定真实 Pentest 配置已兼容，也未确认实际报错的完整来源。按用户要求暂不继续排查或修改相关代码，后续处理时保留这一已知问题。

本次仅进行 Git 提交和文档记录，并同步澄清 PROGRESS / TEST_REPORT 的验证边界；未重跑功能测试、修改用户配置或执行安装/卸载。

## 2026-10-23 — 0.1.4 原生工作状态与 Pentest RPC 显示

只读确认 Pentest 所选 pi-subagents 的非 RPC widget 分支是 TUI factory；桌面改用官方 RPC UI 模式。zen-tui/pi-zenbar 自身在非 TUI 跳过页脚，作为状态语义的只读参考，未复制源码或修改相邻/全局插件。工作状态根据 SDK 事件独立实现，保留实际工具注册和权限门控。输入区与底栏沿用原主题、字号和布局，显示待命、思考、回复和具体工具调用等阶段，减少动画偏好可关闭旋转。

新增状态和 widget 快照缓存与有界 RPC 文本转换，避免刷新丢失、原始 JSON 外露和迟到 Host 污染。新增 ActivityTracker、前端格式函数、3 个 unit 与真实 Electron 状态专项。npm ci、静态检查、11 unit、M0/迁移、adapter、integration、优化/删除专项和 profile-recovery 已通过；实际 UI/产物与边界见最新 TEST_REPORT。用户要求只生成安装包，未安装、卸载或清理旧登记。

最终源码完整 e2e 与原生状态专项均通过，打包 exe 同样通过 SDK/SQLite/PTY 探针和全部状态专项，pageErrors=[]；截图覆盖工作中/待命及六种尺寸主题。安装包 0.1.4 为 132,535,844 bytes、NotSigned，SHA-256 `350deadfeec80c284bcdf0d66e58709b0beab8abe90d7280b11d2f8fbe559837`，证据见 agent-status-artifact.json / agent-status-packaged.json。仅生成交付，不自动安装或卸载。

## 2026-10-23 — 0.1.3 Agent 切换、菜单与删除

修复 inline extension 初始化早于技能填充导致的 unknown skill，使用 SDK loadSkills 统一发现与装载；文本 widget 桥接到桌面，自定义组件继续拒绝。切换在现有 Host 中先做只读资源预检，失败不拆当前 writer；仅开启迁移源码转译缓存，权限仍在新 Host 中重新验证。结构化错误结果保留跨 contextBridge 的 code，授权取消保留源 Agent，确认后再信任并切换。

为全部原生下拉选项指定主题背景和正文颜色。新增项目和对话删除入口、取消/确认与草稿说明；以 deletedAt 保留诊断和历史，从活动/归档列表移除，项目文件、JSONL、Git 分支/ref 和 journal 不删除。新增真实 Electron 专项，覆盖技能、widget、MCP 授权、对比度及删除保护/重启。初轮四次离线切换从约 1.43 秒降至约 1.12 秒；完整证据与交付状态见 PROGRESS / TEST_REPORT。

最终补充冷启动打开与删除并发保护，避免待启动 Host 把 tombstone 写回活动记录；关闭 Host 后再次检查脏编辑。源码专项四次最终样本中位数 1185ms，对比基线 1429ms 约缩短 17%，打包样本 1162–1200ms。npm ci、静态检查、unit、M0/迁移、adapter、11 组 integration、10 项迁移恢复、e2e、SIGKILL recovery、lifecycle 通过。打包程序探针、8 项专项及单独复跑的完整 e2e 通过；首次 integration 的消息 v2 断言及首次并发打包时 e2e reload 曾失败，未改断言，记录见 TEST_REPORT。

0.1.3 安装包 132,531,051 bytes、NotSigned，SHA-256 `28644a2505cdae9ce599cf3fba51329e85b899be86ad9fffe0501d4c847c0a21`。没有执行新版本安装/卸载或清理旧登记，旧版限制保留。最新打包程序 UI 另存 optimization-packaged-e2e.json，保留历史 installed-e2e.json；包内文档为打包时状态。

## 2026-10-22 — 0.1.2 修复旧索引漂移，移除恢复中心

上版只覆盖了索引与 journal 同文件名的遗留样本，漏掉真实旧版重建 Host 后索引路径漂移的情况，导致重建按钮仍被后台拒绝。本次按 conversationId 关联全部操作证据，自动迁移可验证的未落盘空会话，并处理无 journal 的旧空索引；原数据先备份，计划可跨重启继续，源策略成功后再事务提交索引与补偿记录。为成功打开的会话新增 durable 标记，导入、派生、有正文/发送记录或真实历史缺失时不空重建。

按用户要求删除独立恢复中心导航、命令、弹窗与样式。正常打开和写入前自动执行必要的一致性验证与补偿，冲突就近提示并重试，保留原 journal 和文件备份，不以删除保护解决问题。新增真实索引漂移的隔离 UI 样本及反例，更新四阶段强制退出用例为自动补偿与脏缓冲保护。发布版本提升至 0.1.2；本轮源数据只读诊断，自动迁移由新版正常打开时执行。

补充验证迁移计划中的非法源策略会拒绝执行、修正配置后可跨重启继续，以及找回原会话文件后优先打开原历史并结束空会话迁移计划。本次 Git 提交同时收录 0.1.1 的视觉对齐、官方图标、按钮响应改进与 0.1.2 的针对性修复、文档和验证证据；安装包及测试临时数据不纳入源码提交。

本轮源码与安装版均通过 11 组集成和 10 项迁移专项，UI、unit、M0/迁移、adapter、SIGKILL 自动补偿与 lifecycle 通过。0.1.2 安装包为 132,525,942 bytes、未签名，SHA-256 a383f873fde0b94b9d5ac1916d97938f4b1e0b999b036f38a10f668987697f0d。卸载测试未通过：全用户登记触发管理员确认，返回 1223，临时安装与登记尚在。修正了脚本版本后缀检测、显式按当前用户安装和同步卸载方式，完整修订流程未重跑。功能可直接通过 win-unpacked 程序使用；具体保留位置及限制见 installer.json，不宣称完整卸载成功。

## 2026-10-22 — 0.1.1 页面整理、空会话 Agent 切换与恢复

对齐三栏工具栏、标签页、表单与输入区，调整深浅主题、选中态与焦点；使用 pi.dev 官方 favicon 的本地矢量与派生 Windows 图标，并记录来源。较慢操作立即显示状态并合并相同的未完成点击；项目/对话加载的迟到响应不再覆盖新选择。配置查询复用已有 Host，发现列表只导入 loader，不缓存激活权限。

修复首条消息前 Pi 将 setup entries 留在内存，而桌面重建 Host 导致 sourceLeaf 丢失的问题。在写租约下独占创建并同步原生 header，再用公开 API 重开，让模型/Agent 元数据正常追加到同一会话。缺失索引源文件不再被静默替换。旧版缺失源文件的 profile journal 经用户明确确认后可备份原日志、生成可继续的空会话恢复计划并恢复源策略；已有 JSONL 缺节点仍拒绝，不删除日志、不覆盖历史、不改相邻插件或全局 Pi。

新增 scripts/profile-recovery.mjs 与 CI 入口，验证空 A→B→A、首轮前切换失败回滚、目录查询 Host 复用、旧日志实际恢复 UI 的取消/确认、恢复计划失败后继续、重复请求幂等以及原历史字节保护。完成 npm ci、静态检查、unit、M0/迁移、adapter、桌面 integration/e2e、四阶段恢复与 lifecycle。安装包升级至 0.1.1，installer-smoke 从 package.json 读取版本；最终产物与安装验证以最新 docs/evidence 中的对应报告为准。未使用用户凭据运行测试，未自动重建用户缺失的源会话。

最终产物 `release/Pi Agent Desktop Setup 0.1.1.exe`：132,523,319 bytes，未签名，SHA-256 `f6c53232802d494a995ef9d90cd8519ca3ac4fff85b0736eebc0ee341f1ddf3e`。在非提权临时中文空格目录实际安装，入口哈希匹配，探针、11 组集成、6 项恢复专项与完整 UI 全部通过；卸载成功，测试数据保留。旧版安装包另行保留，SHA256SUMS 包含两个版本。

## 2026-10-22 — Pi Agent Desktop 首版实现与安装验收

依据 `IMPLEMENTATION_PLAN.md`，先验证真实 Pi SDK、原生模块、打包路径和能力隔离，再实现 M1–M8 的首版核心流程。完整阶段状态见 [PROGRESS](docs/PROGRESS.md)，逐项需求证据与未覆盖范围见 [TEST_REPORT](docs/TEST_REPORT.md)。本次记录不表示计划中的全部环境和压力测试已经完成。

### 实现内容

- 建立 Electron Main、受限 Preload、React Renderer、独立 Pi utility process 与公共 contracts；Renderer 不直接访问 Node、Electron 或 Pi。
- 使用应用自带的 Pi 1.2.0 SDK、真实 Agent loop、SessionManager 和 Runtime，接入流式消息、工具调用、取消、重试、模型与思考选项，不实现第二套 Agent 循环。
- 实现项目、多对话、命名、搜索、归档恢复、独立草稿、原生 JSONL 导入，以及项目路径失效后的重新定位和每会话显式 cwd 绑定。
- 实现 Monaco 文件标签、版本校验保存、外部变更比较、BOM/CRLF 保留和 Diff；接入 node-pty、PowerShell 与 xterm，支持实际输入输出、Ctrl+C 和终端标签。
- 实现原生会话树的问答回合显示、节点预览、定位、问题前重试、轮后导航、标签和派生，保留原分支。
- 实现显式开启的 Git 文件同步、检查点与恢复预览，采用应用分支、独立 index、commit-tree 和可达备份 ref；加入同 cwd 任务互斥、会话写租约、Git common-dir 短事务锁及恢复日志。
- 实现 Agent Profile 编辑、显式能力选择、校验、保存与激活分离、实际生效配置查看，以及 Host 重建、shared/private 历史与压缩隔离。
- 增加 SQLite 索引、草稿、设置和布局持久化，Host generation/revision 校验、空闲进程回收、退出清理、恢复中心、Windows CI 定义、使用与恢复文档及第三方许可。

### 插件迁移方式

- 自定义 Agent 核心来自相邻 `pi-agent-profile` 插件，复制到 `packages/migrated-profile` 后局部适配；对照时 `src` 下 19 个对应文件中，14 个内容完全一致、5 个有改动。保留原配置解析、权限计算、历史、压缩、提示词与工具门控核心及上游回归测试。
- 主要适配 Pi 1.2 的 TranscriptContext/最终请求接口、桌面 Host 生命周期、已激活配置快照，以及扩展/MCP 加载前的显式选择。权限边界无法建立时拒绝运行。
- 从 `pi-web-ui-server` 选择性迁移树折叠、Git 与会话选项算法及测试来源；树算法类型化，图形界面重新实现，Git 上层协调、持久日志、失败补偿和重启恢复重新实现。没有整体嵌入原 Web 服务或 TUI。
- 树的事实来源仍为 Pi 原生 entry ID、parentId 和标签；桌面通过扁平 IPC 传输后还原显示关系，不建立替代会话格式。
- 保留上游 MIT 许可与归属。未修改相邻插件源目录、用户全局 Pi 安装或认证。代码迁移不代表旧插件的 Git 检查点元数据已经全部自动升级或可直接互通。

### 关键修复

- 在扩展导入及 MCP 连接之前选择能力，使用官方 Pi MCP client 注册直接工具；最终请求过滤与工具执行门控分别验证。
- 保留 SDK custom tool registry，再由 Profile 控制活动能力，避免以全部禁用 custom tools 代替隔离验证。
- 会话恢复沿用已激活快照；保存新定义不自动扩大权限，源配置缺失或非法时 fail closed。
- 修复 1,000 轮深树的 Electron 消息克隆限制和长 metadata 链递归问题。
- 修复 SDK 模型/思考设置自行写入 JSONL 被误判为外部改写的问题，验证选项持久化及导航后保留。
- 任务租约延续到轮后 Git 检查点完成；回收 Host 同时检查 Main 运行租约，并等待 utility process 实际退出。
- Git 操作禁用用户 hooks/fsmonitor，Diff 禁用外部 helper；声明 filter 属性的文件（含 LFS）明确拒绝同步。恢复不使用 reset --hard、clean、删除分支或静默覆盖脏缓冲。

### 已执行的验证

以下记录前序实现阶段实际执行的检查；本次新增日志未改变应用行为，没有重复运行全量测试。

- 执行 `npm ci`、`npm run lint`、`npm run typecheck`、`npm test`、`npm run test:integration`、`npm run build` 和 `npm run package:win`，最终相关检查通过。
- 8 个单元测试通过；源码和最终安装版分别通过 11 组桌面集成。安装版额外验证对话命名、归档恢复、搜索、Monaco 保存、真实终端输出、Ctrl+C 和重启。
- 迁移回归覆盖 29 个 MCP/扩展域检查、34 个提示词检查、47 个隔离场景及真实 SDK shared/private、压缩、导航和后置 hook；另有实际选中扩展/MCP 执行、未选资源不启动及不可装饰 Provider 拒绝测试。
- 四个恢复持久化阶段分别执行 SIGKILL、重启、阻断新写任务、恢复源状态和重复补偿，均通过。
- 1280×800、1440×900、1920×1080 的深浅主题 UI 验收通过；最终安装版页面无捕获的运行错误。
- 通过 SDK 生成并导入 10,000 条 entry、1,000 轮问答（其中 8,000 条为 metadata）的样本，验证图形树、定位、列表及原始导入文件不变；性能为本机单次样本，不代表分位数或所有会话规模。
- 8 会话轮换验证最多 4 个空闲 Host；验证 Host 异常重开、旧 revision 拒绝，以及应用退出后其 Host/测试 PowerShell 进程结束。
- 以当前非提权 token 安装到临时中文/空格路径，验证安装入口与当前构建的哈希一致、真实 Pi/SQLite/PTY、完整集成和 UI；卸载后测试数据保留。临时安装已卸载。

可复查 JSON 与截图位于 `docs/evidence`，命令日志位于本地 `docs/evidence-*.log`。自动化模型测试全部使用临时 agentDir 和离线 Provider，但执行真实 Pi loop、工具与 hook，不依赖用户凭据。

### 安装产物

- 文件：`release/Pi Agent Desktop Setup 0.1.0.exe`，Windows x64，132,498,522 bytes，未签名。
- SHA-256：`e154da4a65ccbb3bb4d9b98f28532cb798c4784fcf20af3cb38339754e558cc7`。
- 安装与构建证据：`docs/evidence/installer.json`、`artifact.json`、`installed-integration.json`、`installed-e2e.json` 和 `packaged-runtime.json`。
- `node_modules`、`out`、`release` 和原始 `.log` 文件继续由 `.gitignore` 排除；安装包保留在本地，不进入本次源码提交。

### 已知限制

- 只交付 Windows x64、自带 Pi 1.2.0；未做真实商业模型/用户认证联调、全新 Windows 环境和完整 IME/文件锁/极长路径故障矩阵。
- Host 是生命周期与受控加载边界，不是操作系统安全沙箱；无法阻止授权 shell/扩展或外部程序写入文件。
- MCP 交互 OAuth、!command 凭据解析、自定义 TUI，以及 Git LFS/子模块等范围不支持。
- 尚无单独“返回原开发分支”按钮或自动扫描重建丢失索引的完整向导；旧插件 Git 同步记录没有完整自动升级保证。
- 聊天区展示最近 300 条消息，旧记录可从树预览；未穷尽长期资源增长、全部树规模、断电或磁盘损坏验证。更多边界保留在验收报告和计划未勾选项中。


## 2026-10-23 · 0.1.6 会话与工作区优化

完成原生 Pi 会话目录与索引发现、保留源文件的旧历史发布、空闲外部更新重开和发送前冲突拒绝；官方 steer 指导与 SDK 排队显示；非 Git Agent 期间终端输入；逐对话后台状态/待验收；设置持久化文件过滤、移除窄栏、Agent 管理进设置、浅色终端和 DESKTOP 品牌。用户明确选择仅跨工作目录并行，同目录互斥已保留，未采用工作树或同目录并行。

新增真实桌面 session-interop 专项和协调单元测试；已有 SDK、集成、E2E、恢复和生命周期已复验。UI 测试修复了启动发现与新建响应交错清空草稿、动画 flex 拉伸，旧恢复专项修复了历史修复目录父级缺失。详细实际检查、打包证据与未覆盖范围见 docs/PROGRESS.md / docs/TEST_REPORT.md；未使用用户认证或修改相邻插件/全局 Pi。


0.1.6 最终验证：12 unit、M0/迁移、adapter、11 组源码集成、10 项旧空会话恢复、优化、desktop-updates、完整 E2E、四阶段强制退出恢复、Host/PTY lifecycle 与最终源码 6 组互通专项通过。打包程序 SDK/SQLite/PTY 探针、6 组互通专项及 11 组集成通过；48 个分发代码文件哈希一致。NSIS 132,548,265 bytes，NotSigned，SHA-256 421a3a95761c7e1c3887cc1a1c9c765139f612d2cf9b50faf642033353d22012；未执行安装/卸载。打包专项首次 Git 状态后缀改变可访问名，测试定位改为路径属性并重跑通过，未放宽产品断言。

## 2026-10-24：0.1.7 界面与上下文优化

移除原生菜单栏；思考/工具输出改成无卡片消息流；设置按一般设置与 Agent 管理分栏，增加默认折叠持久偏好并保留已有项目功能。管理页支持栏目切换保留草稿、保存后刷新聊天区列表；无空闲对话时激活明确禁用。上下文来自 SDK getContextUsage 和实际模型限制，保留未知状态与估计说明。新增 scripts/interface.mjs；已通过的静态、unit、M0、adapter、integration 和 E2E 结果见 docs/PROGRESS.md，打包结果以最终专项记录为准。保留此前所有本地修改，不改用户凭据、全局 Pi、相邻插件或既有安装登记。

最终源码/打包各 6 组界面专项和打包 11 组集成通过；SDK/SQLite/PTY 探针通过，48 个分发文件哈希一致。0.1.7 安装包 132,552,196 bytes，NotSigned，SHA-256 87ace8c136b7cf89e5cd2634a8e11b86d193ac6873caf04a6373b0db51f80526；未执行安装/卸载。详见 docs/evidence/interface*.json，包内文档为构建时状态。
