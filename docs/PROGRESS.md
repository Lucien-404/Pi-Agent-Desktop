# 执行进度

## CI 会话发现测试路径（2026-12-14）

- 会话互通测试创建 Pi 原生会话前，先将临时根目录转换为真实路径，与 Main 添加项目时的路径处理保持一致。Pi 按 cwd 字符串编码会话目录，临时目录别名会使测试写入位置与桌面发现位置不同。新增断言诊断，报告原始/真实根目录、双方 cwd 和会话目录。
- 界面与沉浸式专项中的原生会话夹具同步使用真实路径。界面专项保存 Agent 后改为读取实际命名的 `interface-agent.md`，替换过时的 `new-agent.md` 断言。
- 本地 Windows junction 临时目录中，修改前脚本在原第 99 行复现 `0 !== 1`，修改后别名路径和普通路径分别通过全部 6 组会话互通专项。别名路径另外通过 6 组界面专项与 10 组沉浸式专项，页面异常均为 0。
- lint、typecheck、20 项单测、源码构建和 12 组桌面集成通过。新证据见 [session-interop-paths.json](evidence/session-interop-paths.json)，本地复现脚本、完整报告和截图保留于 `test-results/ci-session-paths`。复用现有依赖，未重新安装、打包或安装验收。没有修改生产会话发现逻辑；GitHub Actions 尚未重跑，不据此宣称远端 CI 已通过。

## 代码区中文字体（2026-11-23）

- 共用等宽字体栈显式加入 Noto Sans SC 与微软雅黑 UI 作为中文回退。英文仍优先使用 Cascadia Mono、Consolas 等等宽字体；代码块、行内代码、Monaco 预览/Diff 及使用同一字体栈的终端随之生效。保留正文和思考的衬线字体。按系统已安装字体选择，不新增字体下载。
- 修改前的离线 Electron 实测确认代码块、行内代码、文件预览和 Diff 均为英文 Cascadia Mono、中文 NSimSun，证据位于本地 `test-results/cjk-monospace`。
- 源码构建及源码/打包程序四处实际字体验证通过，中文均为 Noto Sans SC，英文继续为 Cascadia Mono，英文字符和空格宽度与修改前一致。已复核深浅主题和 Diff，页面错误为 0。最终打包程序的 SDK、SQLite 和 PowerShell PTY 探针通过，22 个构建文件匹配。
- Windows x64 安装包已更新为 `release/Pi Agent Desktop Setup 0.1.17.exe`，132,578,165 bytes，未签名，校验值见 TEST_REPORT。旧同名产物已归档；已有安装保留，未执行安装或卸载。欢迎与空对话的陪伴文案保持原样。

## 独立 Pi 欢迎标记（2026-11-19）

- 欢迎与空对话移除光晕、圆环和装饰点，仅保留 Pi 标记。图形由 27px 放大到 44px，小高度窗口使用 36px；保留原有组合间距、自动随机问候与陪伴文案。页眉的 Pi 标记不受影响。
- 源码构建、源码及打包窗口的三种尺寸/深浅主题检查通过，实测背景与外围伪元素均已移除，图形和页眉尺寸符合预期。打包 SDK、SQLite 和 PowerShell PTY 探针通过，22 个构建文件匹配，页面错误为 0。证据位于本地 `test-results/welcome-pi`。
- 安装包已更新到 `release/Pi Agent Desktop Setup 0.1.17.exe`，132,577,428 bytes，未签名，校验值见 TEST_REPORT。旧同名产物归档到 `release/archive/0.1.17-before-welcome-pi-2026-11-19`；保留已有安装，未安装或卸载。

## 欢迎区的陪伴元素（2026-11-19）

- 保留启动与新空对话时自动随机选句，不提供问候语选择控件。问候上方加入小型 Pi 标记、暖色光晕与细圆环，下方增加一句简短陪伴文案。欢迎与空对话共享居中的组合，标题仍为原字体、350 字重。
- 只在进入时淡入一次，减少动画偏好下取消；小高度窗口缩减装饰尺寸与间距。
- lint、typecheck 和源码构建通过。源码与打包程序的临时离线 Electron 验证了所有候选、九个时间边界、编辑/主题切换时稳定、新对话重新选择、没有选择控件及终端运行。三种窗口尺寸的深浅主题均无溢出，减少动画时不播放淡入；字体仍为 Noto Serif SC、350 字重，页面错误为 0。打包 SDK、SQLite 和 PowerShell PTY 探针通过，22 个构建文件匹配。证据位于本地 `test-results/welcome-scene`。
- Windows x64 安装包已更新到 `release/Pi Agent Desktop Setup 0.1.17.exe`，132,576,774 bytes，未签名，SHA-256 见 TEST_REPORT。旧同名产物保存在 `release/archive/0.1.17-before-welcome-scene-2026-11-19`。本机已有安装，本轮未安装或卸载。

## 随机问候（2026-11-19）

- 欢迎区从当前时段问候及六句通用问候中随机选择；空对话有六句准备就绪的表达。每次挂载时选择，切换主题、输入和普通状态更新不会更换，打开另一空对话会重新选择。沿用原有标题字体与简洁空状态，问候标题字重由 550 调整为 350，减轻大块留白中的视觉重量。
- 已通过 lint、typecheck、20 项单测，较细字重的最终构建通过源码及打包窗口检查、12 组打包桌面集成和 SDK/SQLite/PowerShell PTY 探针。两处实际字重均为 350，字体仍为 Noto Serif SC，页面错误为 0。
- 最终 Windows x64 安装包为 `release/Pi Agent Desktop Setup 0.1.17.exe`，132,575,580 bytes，未签名，SHA-256 见 TEST_REPORT；22 个构建文件与发布版一致。旧同名产物已归档。本机已有安装，本轮仅直接运行打包程序验证。证据位于本地 `test-results/random-greetings-light`。

## 温和的空状态（2026-11-19）

- 欢迎区按本地时间显示一句英文问候：05:00–11:59 为 `Morning.`，12:00–17:59 为 `Good afternoon.`，18:00–22:59 为 `Good evening.`，其余时段为 `Still up?`。移除欢迎图标、说明和额外创建按钮，保留侧栏新建项目入口。
- 空对话只显示 `Ready when you are.`。两处标题沿用原有字体和字号。终端空状态只显示一个新建按钮，移除说明与固定底部提示，已有终端保留工具栏。
- lint、typecheck、20 项单测、12 组桌面集成和源码构建通过。临时 HOME、Agent 和应用数据目录的真实 Electron 检查覆盖九个问候时间边界、深浅主题、实际 Noto Serif SC 字体，以及按钮启动 PowerShell 和真实输出；页面错误为 0。证据位于本地 `test-results/warm-greetings`。本次未重新打包。

## 思考内容字体（2026-11-18）

- 思考正文使用现有衬线字体栈，优先加载 Noto Serif SC。lint、源码构建通过，实际 Electron 窗口确认思考正文加载 Noto Serif SC，深浅主题截图及字体结果位于本地 `test-results/thinking-serif`。
- 打包版字体实测及 SDK、SQLite、PowerShell PTY 探针通过，包内 22 个构建文件与当前源码构建一致。
- Windows x64 安装包为 `release/Pi Agent Desktop Setup 0.1.17.exe`，大小 132,574,713 bytes，未签名，校验值见 TEST_REPORT。

## 衬线字体与 Windows 打包（2026-11-17）

- Agent 回复正文和标题、会话标题与欢迎标题采用 Noto Serif SC 衬线字体。回复正文增至 15px，操作控件和运行仪表盘使用界面无衬线字体，代码区使用等宽字体。
- 源码构建及 lint 通过。使用临时会话截图复核深浅主题，预览和字体测量结果位于本地 `test-results/serif-preview`。
- typecheck、20 项单测、打包版字体实测、7 组仪表盘专项、12 组桌面集成及 SDK、SQLite、PowerShell PTY 探针通过。包内 22 个构建文件与当时的源码构建一致。该批安装包已归档为 `release/archive/Pi Agent Desktop Setup 0.1.17 (2026-11-17 serif).exe`。

## 仪表盘与界面字体（2026-11-17）

- 仪表盘收起时显示进度条和百分比。展开时进度条、已用与总 token 数、百分比在面板内同一行，点击原位置可以收起。
- 界面优先使用系统苹方，依次回退到 Noto Sans SC、等线和微软雅黑 UI。文件预览、Diff、Agent 代码块和终端统一使用等宽字体。
- 源码通过 lint、typecheck、20 项单测、10 组界面专项和 7 组仪表盘专项。实测同一点击位置、八种窗口尺寸与主题组合，以及各表面的字体和等宽字符度量。
- 直接运行打包程序，通过同组界面与仪表盘专项、12 组桌面集成及 SDK、SQLite、PowerShell PTY 探针。包内 22 个构建文件与当时的源码构建逐项匹配。该批安装包已归档为 `release/archive/Pi Agent Desktop Setup 0.1.17 (2026-11-17 dashboard fonts).exe`。

## 工作区布局与项目导航（2026-11-17）

- 聊天发送按钮改为向上箭头。上下文进度条为固定的展开和收起入口，资源、输出速度及上下文用量详情在其上方展开。
- 完整工作区提供四条分隔线，支持按实际鼠标位移拖动和方向键微调。尺寸按项目保存，窗口缩小时保留面板的最小可用空间。
- 项目名用于展开和收起，选择具体对话时切换工作区。侧栏按项目 ID 保留索引，后台状态可刷新该项目的列表。
- 源码通过 lint、typecheck、20 项单测、12 组桌面集成、9 组界面专项、7 组仪表盘专项和 4 组 Agent 状态专项。离线证据位于本地 `test-results/workspace-layout`。
- 直接启动 Windows x64 打包程序，通过 9 组界面专项、7 组仪表盘专项及 SDK、SQLite、PowerShell PTY 探针。包内 22 个构建文件与当时的源码构建逐项匹配。该批安装包已归档为 `release/archive/Pi Agent Desktop Setup 0.1.17 (2026-11-17 workspace layout).exe`。

## 仓库清理（2026-11-09）

- 移除空事件监听、只写不读的字段、未调用的 Git 备份函数和回滚的多余参数。清理了约 512 MiB 的临时打包与重复测试文件，并移除过时调试截图。首版方案与旧进度可从 Git 历史查阅。
- 清理后 lint、typecheck、TypeScript 未使用符号检查、20 项单测、SDK 适配回归、源码构建和 12 组桌面集成均通过，包含 Git 恢复与失败补偿。

## 空模型 Agent 继承桌面默认模型（2026-11-09）

- 旧版仅在首次正常打开会话时传入桌面默认模型。手动激活 Agent 会重建 Host，空 `model` 直接回退到首次激活时保存的模型基线。离线复现中默认模型为 `faux-2`，激活后仍错误选中 `faux-1`。
- 首次打开对话和手动激活 Agent 时，显式模型优先，省略、空值和空字符串继承当前可用的桌面默认模型。切换时无可用默认模型则使用既有基线，配置了不可用默认模型会给出提示。常规 Host 重开和回滚继续读取原生会话选项，私有历史分区沿用原有配置键。
- 已通过 lint、typecheck、20 项单测、M0、adapter、源码构建和 12 组集成。新增集成使用临时配置和离线 Provider，验证实际回复采用的模型、默认 Agent 优先级、Host 重开、切换失败回滚和无默认项时的回退。证据位于 `test-results/default-model`。
- 桌面重启等 7 组专项通过，页面错误为 0。直接运行打包程序也通过 12 组集成及 SDK、SQLite、PowerShell PTY 探针，22 个构建文件哈希一致。该批 Windows x64 安装包已归档为 `release/archive/Pi Agent Desktop Setup 0.1.17 (2026-11-09 default model).exe`，132,584,621 bytes，未签名，SHA-256 为 `b168645b9b3cc3099922aeb4f3ed3aac04f71e94767d8caa39319712b33de963`。验证范围为直接运行打包程序。

## Agent 管理与作用域（2026-11-09）

- 新建与编辑均可选择全局或项目作用域，描述写入 Markdown 的 `description` 字段。项目级配置沿用 Pi Profile 的最近祖先 `.pi/profiles` 规则。切换作用域先独占发布目标文件，再移除源文件，拒绝同名冲突、外部改写和未保存的文件草稿。保存与激活分开，已激活的对话仍使用原快照。私有历史按源路径参与计算分区，迁移后重新激活会使用新分区。
- 系统提示词保存时与 frontmatter 保持分隔空行，表单从正文第一行显示。详情栏给焦点描边留出空间。内置工具清单来自锁定的 Pi SDK 1.2.0，`createCodingTools` 提供默认四项，桌面清单再加入 SDK 的 `find`、`grep`、`ls` 和 `powershell`。
- 已通过 npm ci、lint、typecheck、20 项单测、迁移 Profile 回归、源码构建、11 组桌面集成和 10 组工作区专项。专项使用临时 Agent 目录和离线 Provider，验证全局可见性、双向迁移、冲突保护、描述写回、提示词空行和焦点描边，页面错误为 0。证据位于本地 `test-results/agent-management`。
- 直接运行打包程序通过同组 11 项集成、10 项工作区专项及 SDK、SQLite 和 PowerShell PTY 探针，22 个构建文件哈希一致。本批 Windows x64 安装包归档于 `release/archive/0.1.17-agent-management-2026-11-09`，132,583,737 bytes，未签名，SHA-256 为 `040892e987500035af9e7eff7beea554ccb985a172df8970e98085a0d127fe4c`。本次验收范围为直接运行打包程序。

## 0.1.17 Bash 与原生工具路径（2026-11-08）

- 桌面 Host 原先没有把用户级 `settings.json` 的 `shellPath` 传给 Pi SDK，导致非默认位置的 Git Bash 无法通过桌面回退搜索找到。现在从资源发现读取的同一份用户设置提取 `shellPath`，交给 SDK 的原生 Bash 工具。项目配置不参与可执行文件选择，工具权限由当前 Profile 决定。
- 资源发现接受带 UTF-8 BOM 的 JSON，和终端 Pi 的设置读取兼容。Host 在启动时指定 Agent 目录，确保 SDK 加载阶段解析的 `rg` 和 `fd` 来自配置目录。
- 已通过 lint、typecheck、20 项单测、M0、adapter、源码构建和 13 组集成。新增回归使用离线 Provider 和临时项目，验证缺失的显式 Bash 路径、带 BOM 的设置、中文及空格路径、真实 PowerShell 和六种文件工具。搜索测试在继承目录放置无效夹具，验证 Host 使用自身 Agent 目录的实际搜索程序。证据位于本地 `test-results/bash-0.1.17`。
- 打包版同样通过 13 组集成及实际 SDK、SQLite 和 PowerShell PTY 探针，22 个构建文件与源码产物哈希一致。Electron 下载超时后使用与锁定版本校验和一致的本地缓存重新打包。本批 Windows x64 安装包归档于 `release/archive/0.1.17-2026-11-08`，大小 132,664,582 bytes，未签名，SHA-256 为 `290d1fb316d9ee9f76c762ddfbd5d0968b5b4a4aa45f8a33fb8c9e0c537ac321`。验证范围为直接运行打包程序。

## 聊天工具记录与读取状态（2026-11-08）

- 从 Pi 开始处理提示词或进入工具结果后的下一轮请求，到收到首个模型输出事件，输入区显示「正在读取」。Pi 1.2.0 的事件未提供实际读取百分比，因此该状态只显示文字。收到思考、文本或工具调用输出时切换到相应状态。
- 聊天按原生调用 ID 合并工具名、目标和结果。折叠时保留工具名和目标，展开后显示输出及其他参数。执行中显示圆圈，收到最终结果后切换为勾或叉。Agent 生成的回复正文照常显示。
- 聊天交互和界面设置专项分别通过 7、6 组，覆盖真实 read 和 PowerShell、部分结果、失败、取消、折叠偏好、主题尺寸和重启。移除读取估算后，复用已通过 npm ci 的依赖，复跑 lint、typecheck、20 项单测、11 组集成和源码构建。
- 源码版和打包版均通过 4 组 Agent 状态专项，确认读取阶段只显示「正在读取」。打包版通过实际 SDK、SQLite 和 PowerShell PTY 探针，22 个构建文件与源码构建哈希一致。结果和截图保存在本地 `test-results/chat-presentation/docs/evidence`。
- 更新后的 Windows x64 安装包保存在 `release/Pi Agent Desktop Setup 0.1.16.exe`，大小 132,581,407 bytes，未签名，SHA-256 为 `b5c94eb900092ac56c4ec05d1236bd65ec6327fa12f73095897635f7e90cef84`。同批次的块映射和 `win-unpacked` 已归到 `release`，校验清单已更新。11 月 5 日的同版本产物归档在本地 `test-results/release-archive/0.1.16-2026-11-05`。验证范围为直接运行打包程序。

## 历史记录

当前验证范围、复现命令和已知限制见 [验证报告](TEST_REPORT.md)，按版本的变更见 [更新日志](../log.md)。0.1.16 及更早的阶段记录可用 `git show 50efdc9379763e2bc3f0ebb97bf76484142fa697:docs/PROGRESS.md` 查阅。
