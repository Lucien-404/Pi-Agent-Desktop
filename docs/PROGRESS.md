# 执行进度

## 空模型 Agent 继承桌面默认模型（2026-11-09）

- 旧版仅在首次正常打开会话时传入桌面默认模型。手动激活 Agent 会重建 Host，空 `model` 直接回退到首次激活时保存的模型基线。离线复现中默认模型为 `faux-2`，激活后仍错误选中 `faux-1`。
- 首次打开对话和手动激活 Agent 时，显式模型优先，省略、空值和空字符串继承当前可用的桌面默认模型。切换时无可用默认模型则使用既有基线，配置了不可用默认模型会给出提示。常规 Host 重开和回滚继续读取原生会话选项，私有历史分区沿用原有配置键。
- 已通过 lint、typecheck、20 项单测、M0、adapter、源码构建和 12 组集成。新增集成使用临时配置和离线 Provider，验证实际回复采用的模型、默认 Agent 优先级、Host 重开、切换失败回滚和无默认项时的回退。证据位于 `test-results/default-model`。
- 桌面重启等 7 组专项通过，页面错误为 0。直接运行打包程序也通过 12 组集成及 SDK、SQLite、PowerShell PTY 探针，22 个构建文件哈希一致。Windows x64 安装包为 `release/Pi Agent Desktop Setup 0.1.17.exe`，132,584,621 bytes，未签名，SHA-256 为 `b168645b9b3cc3099922aeb4f3ed3aac04f71e94767d8caa39319712b33de963`。验证范围为直接运行打包程序。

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

## 0.1.16：Strata 本机模型上下文同步（2026-11-05）

- 只读排查确认 Pi 静态模型配置的窗口为 32,768，而 Strata 同一模型返回 `meta.n_ctx=180224`。CLI 的扩展在进程内刷新了窗口，Desktop 原先读取静态值。
- Desktop Host 通过 Pi 的公开 Provider 注册更新当前模型窗口，空闲和发送前刷新。仅查询已配置的回环模型列表，精确匹配模型 ID，校验响应大小和窗口值，超时或失败保留当前窗口。请求使用无凭据的读取，拒绝重定向，保留 Pi 的显式模型覆盖及扩展注册优先级。
- 已通过 npm ci、lint/typecheck、19 项单测、M0/迁移、adapter、源码构建和 11 组 integration。真实窗口专项确认 SDK 与仪表盘展示 180,224、空闲预设切换以及下一轮发送前更新窗口，生成请求保留夹具认证、头和 8,192 输出预算。
- 源码和直接运行打包 exe 的 6 组专项均通过，包含异常元数据、冷启动回退、显式覆盖和慢速查询期间暂停。打包版真实 SDK/SQLite/PowerShell PTY 探针通过。
- Windows x64 安装包为 132,580,176 bytes、NotSigned，SHA-256 `173079d0690c84513183733cb6eae1b91cde2576858efd99ebc3d9e13538e65b`。22 个构建文件与打包内容哈希一致。验证范围为直接运行打包程序，现有安装由用户升级。

## 0.1.15：文件自动保存与缺失草稿恢复（2026-11-05）

- 每次文件编辑继续即时持久化草稿，停顿约 500 毫秒后自动保存到磁盘。保留 Ctrl+S、编码和换行、版本校验、同目录任务协调和未完成操作保护。忙时保留草稿并重试，外部变更需显式处理，保存应答不会丢弃更新的编辑。
- 文件不存在时仍可恢复只读草稿，允许复制或明确放弃。删除项目的草稿确认框可查看草稿，并选择保留草稿后移除项目。重新添加同一目录可找回保留的草稿。活动任务、项目终端和未完成操作仍阻止删除。
- 文件比较使用只读 Diff，关闭时避免 Monaco 可编辑边栏的迟到回调。正常关闭期间取消初始加载视为退出。隔离离线测试的启动错误写日志并以非零状态结束，避免测试弹出系统错误框。
- 已通过 npm ci、lint/typecheck、19 项单测、源码构建、11 组 integration 和真实 Electron 编辑器 6 组专项。专项使用临时目录和离线 Provider，覆盖自动保存、忙时重试、并发草稿、外部变化、重启和失效目录移除。
- 最终直接运行打包 exe 的同组 6 项专项和真实 SDK/SQLite/PowerShell PTY 探针通过。另以临时缺失页面验证离线启动失败写日志并以状态 1 退出。
- Windows x64 安装包 132,577,218 bytes、NotSigned，SHA-256 `0f7a273aa73e4bdeb5835e9788a421a03cea9148dbc7ac268f221b4ff5b9fe3c`，22 个构建文件与打包内容哈希一致。现有安装保留，安装升级与卸载留待用户操作。

## 0.1.14：终端右键复制清除高亮、无选区粘贴（2026-11-04）

- 终端右键有选区时复制成功后清除原选区；无选区时读取剪贴板并走 xterm 原生 paste。增加选区版本、终端身份/可见性与卸载检查，迟到回复不影响新选区或其他终端；仅终端容器处理此右键行为。
- 新增受限 terminals.clipboardText：校验活跃终端、恢复/写入状态及 cwd 输入策略，再读取文本；实际输入仍走原 terminals.write。保留换行规范化与 bracketed paste，单次 65524 字符上限为原输入限制预留分隔符，不静默截断。
- 已通过 lint/typecheck、19 unit、源码 build、11 组 integration、完整 E2E 与新增 7 组终端专项，pageErrors=[]。专项使用真实鼠标、PowerShell 和系统剪贴板，在临时目录/离线 SDK 下覆盖高亮清除、连续相同选区、中文/多行/空剪贴板、终端外不自动粘贴、超长/非法/已关闭请求、退出后复制及原有普通/Git 输入门控。依赖沿用本会话已 npm ci 安装的固定版本。
- 专项发现 xterm 5.5 在 clearSelection 后再次选择完全相同范围会遗漏 change 通知；现通过鼠标松开后读取公开 getSelection/getSelectionPosition 同步状态，并在切换到可见终端时刷新工具栏。没有改上游模块或开启内部 API。迭代中修正了测试的选区通知等待、自动换行文本定位、滚出可见区域的输出定位与 Git 门控测试顺序，最终 7 组完整通过。
- 抓到用户报告的完整启动链：electron-vite build → Vite 7.3.1 的网络盘探测 exec("net use") → CMD 解析到 Python Scripts/net.py → Code.exe 打开该文件。按用户要求撤回临时构建包装，dev/build 命令保持原样；经确认源码副本存在且除 shebang 外一致，备份后仅删除用户明确指定的 D:/Python313/Scripts/net.py。现 PowerShell/CMD 均解析到系统 net.exe，net use 正常，原构建和 unit 正常退出；没有修改 PATH、文件关联或相邻插件/全局 Pi。
- package:win 和最终打包 exe 的 7 组相同专项、真实 SDK/SQLite/PowerShell PTY 探针全部通过，pageErrors=[]。48 个 out/迁移分发文件 SHA 与 10 项生产依赖一致。NSIS 0.1.14 为 132,574,430 bytes、NotSigned，SHA-256 `b0078190cd001276f77fc8a79d58515768d41b5c239e75d651bcd754fa322f18`；见 terminal-actions-artifact.json / terminal-actions-packaged*.json。未安装/卸载；包内文档为构建时快照，当前报告为最终记录。

## 0.1.13：终端选中后右键复制（2026-11-03）

- 终端捕获右键事件，存在 xterm 选区时直接复制；Main 通过受来源与参数校验的 typed clipboard.writeText 写系统剪贴板。支持中文、多行和已退出终端输出，保留选区与“发送到草稿”；无选区不改剪贴板，不向 PTY 写入内容。
- 新增 test:terminal-copy，真实左键拖选/右键点击、真实 PowerShell 和 Windows 剪贴板，临时 HOME/agentDir/userData/项目、离线 SDK。5 组覆盖深浅主题、中文/多行原生 CRLF、草稿、无选区、跨终端、非法/过长参数与退出后复制，pageErrors=[]。第一次专项因预期 LF 而系统实际使用 Windows CRLF 失败，修正平台换行断言后通过。
- 已通过 lint/typecheck、19 unit、源码 build、11 组 integration 和完整 E2E（含实际 PTY 输入/Ctrl+C、Monaco、Agent 表单、六种主题尺寸与重启），pageErrors=[]；证据为 terminal-copy-integration.json / terminal-copy-e2e.json，历史证据保留。依赖沿用本会话先前 npm ci 安装/重建结果，依赖版本未改。unit 全部通过且退出码为 0，但 Vite 退出时仍出现此前记录的 close timeout 提示。不改用户配置、全局 PATH/文件关联、相邻插件或全局 Pi。
- package:win 完成；打包 exe 的相同 5 组终端复制专项及真实 SDK/SQLite/PowerShell PTY 探针通过，pageErrors=[]。48 个分发文件 SHA 与 10 项生产依赖匹配。NSIS 0.1.13 为 132,571,886 bytes、NotSigned，SHA-256 `03bb7c0f1dd8e4a0ac21cdea062fdbd51dd1b673f5af67a97ade99e7ae17d9fe`，见 terminal-copy-artifact.json / terminal-copy-packaged*.json。未安装/卸载；包内文档为打包时快照，当前报告为最终记录。

## 0.1.12：失效能力引用与官方 IDA 状态兼容（2026-11-03）

- 根因：Profile 源定义仍可含卸载后的 MCP 引用；旧表单隐藏未发现项，修改其他选项并不会删除这些隐藏值。新增可取消的失效项，保存后读回实际源内容并明确区分写文件与激活。聊天菜单增加重新加载当前 Agent；旧权限快照继续保留，源定义不一致时提示路径和重载步骤，不自动扩大权限或清理历史。
- 官方 Hex-Rays ida-mcp 是自行连接的扩展；旧 ida-pro-mcp 不应继续列在直接 MCP 清单。已知 ida-mcp:status-bar 组件通过纯文本主题和合并刷新桥显示启动/就绪/失败，限制输出、去除 ANSI 并释放组件。未知组件仍不执行；不绕过项目授权与 Profile 工具门控。
- 已通过 npm ci、lint/typecheck、19 unit、M0（含迁移）、adapter、build、11 组 integration、6 组 interface，以及新增 6 组 test:ida-compat：全局/项目源文件真实写回、失效引用取消、重启保留快照、显式重载、扩展工具调用、IDA 异步状态/刷新/失败/清理和未知组件回退。新增专项使用临时 HOME/agentDir/userData/项目和离线 Provider，pageErrors=[]。
- 不改用户配置、相邻插件或全局 Pi；未连接真实 IDA 或商业模型。安装/卸载、既有登记、完整 SIGKILL 和长期压力覆盖限制继续保留。
- 源码追加复验：9 组 workspace-improvements、4 组 agent-status 通过，pageErrors=[]；新证据统一保存为 ida-compat-*，历史证据保留。19 unit 首次退出有 Vite close timeout 提示（退出码 0）；加 hanging-process reporter 复跑完整 19 项并正常退出。
- package:win 完成；最终打包 exe 的 6 组 IDA 专项、11 组 integration 和真实 SDK/SQLite/PowerShell PTY 探针全部通过，pageErrors=[]。48 个 out/迁移分发文件 SHA 与 10 项生产依赖匹配。NSIS 0.1.12 为 132,570,740 bytes、NotSigned，SHA-256 `d4d443b97dba1e4e768d6f2a66e8496dfbc2ab315d8d9ee5dfbb32884c236bd3`；见 ida-compat-artifact.json / ida-compat-packaged*.json。仅直接运行打包 exe，未安装/卸载；包内文档为打包时快照，当前报告为最终记录。

## 0.1.11：Agent 管理、默认 Agent、文件右键与统一滚动条（2026-11-03）

- Agent 列表与详情分别滚动，外层不再带动两列。底部只编辑系统提示词正文，保留原始 YAML/未知字段；配置源文件在独立只读窗口打开，仅允许已发现的配置，不提供 preload，正文转义并限制 CSP。
- 聊天 Agent 菜单可设置/清除默认项并标 ★，支持默认 Pi；沿用默认模型的每次启动首次正常打开语义，显式切换及恢复优先。非法或缺失的默认 Agent 保持阻断，不回退扩大权限。
- 文件/文件夹/根空白右键菜单提供要求的创建、重命名、Explorer 和路径复制操作，沿用主题，支持键盘和边缘定位。Main 验证项目边界、Windows 名称和 .git 保护，独占新建/不覆盖重名目标；保留目录任务锁、恢复、脏缓冲和终端保护。成功重命名更新编辑标签及子文件路径，旧目录异步刷新不再误报 ENOENT。
- 全部原生滚动条、Monaco 编辑/Diff、实际终端及源文件新窗口统一 6px 圆角滑块、透明轨道与深浅主题配色。
- 已通过 npm ci、lint/typecheck、17 unit、源码 build、11 组 integration、6 组 interface 和新增 9 组 workspace-improvements 专项。新增专项在临时 HOME/agentDir/userData/项目与离线 SDK 下验证上述交互、重启、真实文件/剪贴板/PTY 和六种主题尺寸，pageErrors=[]；已目视检查菜单、Agent 及滚动条截图。
- 最终直接打包 exe 的 9 组新增专项、11 组 integration 与 SDK/SQLite/实际 PowerShell PTY 探针通过；48 个分发文件哈希及 10 项生产依赖版本一致。NSIS 0.1.11 为 132,566,873 bytes、NotSigned，SHA-256 `d991be324e5f999b587f3e47b25a2c26cce60b4d3d74b47bc64cb4e8b0e6e65a`，见 workspace-improvements-packaged*.json / workspace-improvements-artifact.json。未安装/卸载；包内文档为打包时状态，最终结果以当前报告和证据为准。
- 不使用用户凭据，不改相邻插件或全局 Pi。商业 Provider、完整 SIGKILL/压力矩阵与安装/卸载限制保留。

## 0.1.10：聊天沉浸感与展开动画（2026-10-31）

- 思考、工具调用和结果统一使用保留原生键盘语义的折叠组件：去掉左侧标记，右侧悬停/键盘聚焦显示箭头，展开旋转向下；内容懒展示，并平滑展开和收起。项目会话列表、Agent/模型/思考强度原生菜单及仪表盘增加过渡，遵守减少动画偏好。展开仪表盘“本机资源”旁箭头改为向下，收起时仍停止资源轮询。
- 工具参数改为目标路径加可读分区，直接展示写入文本、命令和修改前后内容，保留实际换行、Markdown 和代码中的字面转义；未知字段/嵌套参数仍可查看，不改 JSONL 或工具执行参数。聊天及内部输出滚动条改为细、低对比度、透明轨道，移除系统上下按钮。
- 长思考内容在展开时跟随末尾；手动上翻暂停跟随，回到底部或重新展开继续。未改 SDK、权限、树导航或恢复边界。
- 已通过 npm ci、lint/typecheck、17 unit、build、11 组 integration、6 组 interface、7 组 dashboard 和 6 组新增 immersion 专项。新增专项通过实际动画帧检查双向高度过渡、菜单键盘、真实写工具内容、真实 SDK 思考分片滚动及六种主题尺寸，pageErrors=[]；已目视检查截图。新证据使用 immersion*，保留历史报告；不沿用旧安装证据。
- 最终直接打包 exe 的 6 组 immersion、7 组 dashboard 和 SDK/SQLite/实际 PowerShell PTY 探针通过，pageErrors=[]；48 个分发文件逐项哈希一致，包内版本和生产依赖匹配。NSIS 0.1.10 为 132,561,326 bytes、NotSigned，SHA-256 `9b110a910a21745cd78e54b9424f8bb323bf76a77cd6b813d9a71f8a7f4cf779`，见 immersion-packaged.json / immersion-dashboard-packaged.json / immersion-packaged-runtime.json / immersion-artifact.json。未安装/卸载，不改旧登记；包内文档为打包时状态，最终结果以当前报告与证据为准。

## 0.1.9：仪表盘默认折叠（2026-10-30）

- 按后续反馈，将仪表盘默认收起为一行上下文进度条和百分比，不显示标题、资源数字或完整 token 数。点击展开原完整仪表盘，点击标题收起；按钮提供 aria-expanded/controls，支持 Enter/空格。
- 收起时停止 Renderer 资源轮询，展开后立即采样；Pi 上下文与输出统计仍由原有快照/事件提供。保留未知用量、满载提示和实际模型窗口语义。
- 已通过 lint/typecheck、源码 build、7 组 dashboard 专项和 6 组 interface 专项；验证默认高度、鼠标/键盘切换、收起前后百分比一致及八种主题尺寸的两种状态，并复验设置、Agent 和重启。pageErrors=[]，已目视检查深色标准窗口与浅色紧凑窗口截图。界面专项首次遇到“模型”匹配进度条的定位歧义，改为精确定位并保留原断言重跑通过。打包结果另行登记，不沿用 0.1.8 的产物证明新界面通过。
- 0.1.9 最终直接打包 exe 的 7 组 dashboard 专项通过，pageErrors=[]；SDK/SQLite/实际 PTY 探针通过，48 个分发代码/资源哈希一致。NSIS 为 132,558,754 bytes、NotSigned，SHA-256 `a5d480688f9fe58c5422bd6bf0b3e12e596955d1a4f02d523e676387fdcc4d92`；见 dashboard-collapsible-packaged.json / dashboard-collapsible-packaged-runtime.json / dashboard-collapsible-distribution.json / dashboard-collapsible-artifact.json。包内文档为构建时状态，最终结果以当前报告为准。本轮未执行安装/卸载或无关 SDK/恢复/压力全量回归。

## 0.1.8：暂停按钮与运行仪表盘（2026-10-30）

- 输入框移除独立停止按钮；同一发送键工作中切换为暂停图标，调用原有 SDK abort 并等待实际结束，保留输出和草稿。运行中 Enter 继续发送指导，不新增 Agent loop。
- 输入区上方增加仪表盘：整机 CPU、GPU 最繁忙引擎、物理内存，以及当前对话本轮平均输出 token/s。资源通过受限 typed API 从 Main 读取；GPU 异步隐藏查询、有超时/缓存/失败退避和退出清理，计数不可用时显示未知。
- 上下文移入仪表盘，直接显示完整 token 数 / 实际模型窗口与百分比，保留 SDK 估计与压缩后未知的语义。输出速度实时估算标记 ≈，成功结束以 Provider 用量校正；计时排除首分片前和工具等待，不承诺商业模型计费精度。
- 已执行 npm ci、lint/typecheck、14 unit、源码 build、M0/迁移、adapter 和 11 组桌面 integration；新增 dashboard 六组专项的暂停/草稿、Enter 指导、原生流式速度/最终用量、模型容量和六种主题尺寸及 880×600 紧凑窗口通过，pageErrors=[]。首轮并发验收暴露 GPU 冷启动 4 秒超时偏紧，改为异步 8 秒上限和 10 秒失败重试后，源码复验已读到真实 GPU 占用；打包结果将在完成后登记。
- 保留接手时已有修改；既有 dirty 证据在执行旧脚本前备份，新增结果另写 dashboard-*。不使用用户凭据，不安装/卸载，不改既有安装登记。
- 最终 0.1.8 NSIS 为 132,557,053 bytes、NotSigned，SHA-256 `473e5518716fdf9cc884bb0a208d687f8a7e1f5e01de74fec0acf0b6b8642001`。源码与直接打包 exe 各六组 dashboard 专项通过，pageErrors=[]；打包 SDK/SQLite/PTY 探针通过，48 个分发代码/资源哈希一致。见 dashboard.json / dashboard-packaged.json / dashboard-packaged-runtime.json / dashboard-distribution.json / dashboard-artifact.json。包内文档为构建时状态，后生成记录以当前报告为准；没有执行本版安装/卸载、完整 SIGKILL 恢复或长期压力测试。

## 0.1.7：沉浸式输出、设置栏目与模型上下文（2026-10-24）

- 移除 Electron 原生菜单，Alt 不再弹出 File/Edit/View/Window。思考、工具调用与结果取消卡片边框/底色，保留轻量展开入口、错误状态与长输出按需加载。
- 设置改为左侧“一般设置 / Agent 管理”、右侧滚动内容；主题、文件显示、思考及工具的默认折叠可持久保存。保留会话同步、项目权限/管理及运行时检测。Agent 表单在栏目切换时保留草稿，保存后同步聊天区列表；没有空闲对话时明确禁用激活并提示，管理入口在无项目时也说明下一步。
- 输入框底部增加上下文进度条与 tokens/模型窗口，悬停显示精确值。Host 从公开 getContextUsage 获取完整原生投影估计和实际模型窗口（含 SDK 路由模型），不再用 300 条展示消息的 JSON 长度估算；压缩后未知与缺失模型窗口如实展示。Profile 末端过滤仍可能使最终请求用量不同。
- 已执行 npm ci、lint/typecheck、12 unit、adapter（含 SDK 用量一致性、373123 非标准模型窗口、压缩后 null）、M0/迁移、11 组 integration、完整 E2E。新增 test:interface 专项验证原生菜单、输出样式/折叠、Agent 草稿/保存/真实激活、模型容量切换、六主题尺寸及重启；最终结果和打包记录以本节后续证据为准。
- 不使用用户凭据、不改相邻插件或全局 Pi；现有安装登记及商业 Provider/Windows 故障覆盖限制保留，本轮不执行安装/卸载。
- 最终源码与打包程序各 6 组界面专项通过，pageErrors=[]；新版打包程序 11 组 integration 与 SDK/SQLite/PTY 探针通过。48 个 out/迁移源码分发文件与当前工作区哈希相同。0.1.7 NSIS 为 132,552,196 bytes、NotSigned，SHA-256 `87ace8c136b7cf89e5cd2634a8e11b86d193ac6873caf04a6373b0db51f80526`；见 interface.json / interface-packaged.json / interface-packaged-integration.json / interface-artifact.json / packaged-runtime.json。包内文档是构建时状态，最终结果以当前报告为准；未安装/卸载，本轮未重跑完整 SIGKILL 恢复和长期压力测试。

## 0.1.6：原生会话互通、运行中指导与工作区优化（2026-10-23）

- 新会话改用配置 agentDir 下的原生 Pi sessions/cwd 目录；首次列表、打开项目和主动同步读取原生 SessionManager 元数据，常规列表/草稿刷新不重复扫描。已有桌面历史在空闲且没有未完成日志时同步复制到原生目录并切换索引，源 JSONL 保留；临时文件 sync 后独占发布，内容冲突拒绝覆盖。原生会话按身份去重，删除墓碑不会被重新发现。空闲打开/刷新会重建外部已更新的 Host；发送在建立 journal 前检查指纹，不错误补偿终端新增节点。同一会话仍要求两端顺序切换，不承诺 OS 级互斥。
- 使用官方 AgentSession.steer 在运行中发送普通文本指导，显示 SDK 待送达队列，真实后续 user/assistant 记录继续写入同一 JSONL。重复提交有前端保护和请求回执。停止按钮与指导发送并存，不引入第二套 Agent loop。
- 按用户最终确认，仅不同规范化工作目录的 Agent 可并行，同目录继续拒绝第二任务。普通非 Git Agent 租约允许新建/输入终端，不释放 cwd 锁；Git 同步、保存、Profile 变更和恢复仍受保护。左侧显示逐会话转动动画，后台成功结束显示待验收标记；取消/失败不标为成功，查看后清除，完成/已读时间保存在索引。
- 移除最左窄栏并重排全部布局，Agent 管理进入设置；隐藏/忽略文件选项移入设置并跨重启保存。终端配色随主题原地更新，不重建 shell；品牌改为图标 + DESKTOP。工具摘要直接显示命令/路径/URL/查询或其他参数对象，详情仍可展开。
- 新增 session-interop 端到端专项与目录协调单元检查；更新原 E2E/desktop-updates 的设置入口。实际窗口验证发现并修正转动图标被旧 flex 规则拉伸，以及启动发现/新建对话响应交错会清空已输入草稿的问题。旧空会话恢复检查还发现新原生目录策略不再顺带创建旧 sessions 父目录，已补齐显式修复文件的父目录创建，保留原恢复授权与缺失历史阻断。
- 已有源码证据：npm ci、lint/typecheck、12 unit、M0/迁移、adapter、11 组 integration、6 组 session-interop（含两目录并行/同目录拒绝/真实 PTY/SDK 指导/双向格式读取/外部冲突/迁移备份/重启设置与六主题尺寸）、完整 E2E、desktop-updates、四阶段 SIGKILL recovery、lifecycle。旧空会话 10 项与优化专项也已复验通过；最终源码 session-interop 再跑通过。
- 0.1.6 最终产物为 132,548,265 bytes、NotSigned，SHA-256 `421a3a95761c7e1c3887cc1a1c9c765139f612d2cf9b50faf642033353d22012`。48 个 out/迁移 Profile 分发文件与当前工作区逐项哈希一致；打包 SDK/SQLite/PTY 探针、打包 6 组互通专项和 11 组集成全部通过，pageErrors=[]。详见 session-interop-artifact.json / session-interop-packaged.json / session-interop-packaged-integration.json 与 packaged-runtime.json。未安装/卸载，未更改 0.1.2 登记。包内文档为构建时状态，本报告与后生成的证据为最终验收结果。
- 当前仍未验证商业 Provider、其他 Pi 版本、自定义 CLI session-dir、两端同时写同一 JSONL 或所有 Windows 文件系统故障；保留历史安装登记限制，不自动安装/卸载或修改用户全局 Pi。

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

## 0.1.4：桌面原生工作状态与 RPC 扩展兼容（2026-10-23）

- 后续用户反馈：真实 Pentest 切换仍提示“此扩展需要 TUI 自定义组件，桌面暂不支持；请取消该操作。”并要求重试打开对话。问题未解决，实际来源尚未完整确认；以下离线 fixture 与打包专项通过不代表真实第三方配置已兼容。按用户要求先提交已有更新，暂不继续修改，记录见 log.md。
- 只读定位 Pentest 选中 pi-subagents/pi-mcp-adapter，未修改用户 Profile、相邻 zen-tui 或全局 Pi。pi-subagents 0.78.0 的 widget 在 RPC 模式输出结构化文本，原桌面的 json 模式会选择 TUI factory；改为官方 RPC UI 绑定。zen-tui/pi-zenbar 本身有 mode=tui 检查，不复制其终端组件。
- 依据真实 SDK 事件独立实现 ActivityTracker，按 toolCallId 跟踪并行调用；agent_end 不冒充 settled。通过带 generation/sequence 的 agentStatus 事件在原输入区底部与底栏显示待命、思考、回复、准备调用、具体工具、继续处理、重试和整理上下文等阶段。沿用主题与字号、小型指示点，遵守减少动画偏好。
- setStatus 文本去 ANSI 并受界限约束；状态与 widget 缓存在 Host 快照中，刷新/切换可恢复，未写入 transcript 或 SQLite。pi-subagents 的公开 RPC widget 转为有界可读文字，不显示原始 JSON；自定义交互 TUI 仍明确拒绝。状态事件不覆盖较新的 widget 更新。
- 新增 3 项 unit（总计 11 项）及 scripts/agent-status.mjs：使用临时等价扩展分支、离线真实 SDK，验证 Pentest fixture 激活、工具真实执行、状态各阶段、取消/失败清理、项目隔离、陈旧 Host 拒绝、RPC widget 和六种主题尺寸。没有执行用户第三方扩展或调用用户凭据。
- 已通过 npm ci、typecheck/lint、11 unit、M0/迁移、adapter、11 组 integration、原优化/删除专项、10 项 profile-recovery、完整 e2e 和最终原生状态专项（含 live widget 与状态交错）。最终 UI pageErrors=[]，九张状态/主题截图见 agent-status.json。打包证据在本节后续记录；按用户要求只生成安装包，不安装/卸载，不清理旧登记。
- 0.1.4 最终安装包生成成功：132,535,844 bytes、NotSigned，SHA-256 `350deadfeec80c284bcdf0d66e58709b0beab8abe90d7280b11d2f8fbe559837`。Main/Host/preload 与当前构建哈希匹配；打包程序 SDK/SQLite/PTY 探针、全部 4 项原生状态 UI 专项及六种尺寸主题均通过（agent-status-packaged.json，pageErrors=[]）。未执行安装/卸载，现有登记与用户数据未动。包内文档为打包时状态，之后的验收结果以本报告和 agent-status-artifact.json 为准。

## 0.1.3：Agent 切换、下拉对比度与删除功能（2026-10-23）

- 修复 DefaultResourceLoader 在 inline factories 之后才填充技能列表的顺序差异。预先用公开 loadSkills 解析选中的文件，再交给 Profile 和 resourceLoader；发现目录也沿用 SDK 的递归、symlink 和校验规则。真实缺失的技能继续拒绝激活。
- 支持文本 setWidget；自定义 TUI widget factory 明确报不支持。UI 方法显式枚举，避免 SDK spread UI context 后丢失 Proxy fallback。通过结构化 invokeResult 将错误 DTO 跨 preload 传给 Renderer，再本地构造异常，保留授权和恢复错误码。
- 当前 Host 先只读预检目标配置，失败不关闭 writer、不写切换 journal。新 Host 仍重新读取和验证权限。jiti 只缓存迁移源码的转译结果，不缓存配置、凭据或激活权限；保留 Host 重建隔离边界。
- MCP 项目执行权限仍需明确授权，界面提供取消或“信任项目并切换”；普通授权错误可直接打开项目权限设置。下拉 option/optgroup 显式使用主题背景和正文颜色。
- 项目选择、设置、对话行和聊天工具栏增加删除入口与确认。deletedAt 隐藏已删除记录，保留 JSONL、草稿备份、journal 和 Git refs；项目删除事务同时隐藏其对话，重加时不恢复旧对话，信任和 Git 同步关闭。运行任务、未完成恢复、项目脏编辑及未知终端状态保持阻断。
- 新增 scripts/optimization.mjs（npm run test:optimization）覆盖实际 UI 授权、技能、widget、对比度、删除保护和重启；修改前四次为 1420–1462ms，最终源码样本 1132–1200ms，打包样本 1162–1200ms，源码中位数约缩短 17%。仅为本机离线样本，证据见 optimization-baseline.json / optimization.json / optimization-packaged.json。
- 已通过 npm ci、lint/typecheck、8 个 unit、M0/迁移、adapter、最终源码 11 组 integration、10 项 profile-recovery、e2e 六种尺寸主题、四阶段 SIGKILL 恢复及 lifecycle。最终新增专项的任务/PTY/脏编辑/未完成 journal 删除阻断和冷启动打开并发删除均通过，源码与打包 exe 各有 8 项实际检查。打包 SDK/SQLite/PTY 探针与入口哈希核对通过；不沿用旧 installer.json 宣称新版本安装/卸载通过。
- 最终 0.1.3 包为 132,531,051 bytes、NotSigned，SHA-256 `28644a2505cdae9ce599cf3fba51329e85b899be86ad9fffe0501d4c847c0a21`。打包 exe 完整 e2e 单独复跑通过，pageErrors=[]；报告见 optimization-packaged-e2e.json。首次在打包仍执行时启动的该项测试 page.reload 超时，清理其测试进程后复跑通过。旧版安装登记未动，新版本安装/卸载未验证。包内文档为打包时状态，后续验收以本报告与 evidence 为准。

## 0.1.2：修复真实旧索引并移除恢复中心（2026-10-22）

- 用户数据只读核对定位到：同一 conversationId 的索引与 profile journal 指向两个不同且不存在的 JSONL。0.1.1 的路径相等判断与只检查单条 journal 的测试遗漏了这个真实形态；另外还有无 journal 的旧空索引。
- 新增 session-repair 服务，按完整对话链路分类旧空会话，先备份再持久化迁移计划；仅源策略成功生效后原子更新索引和 journal 补偿状态。sessionDurable 标记防止把新版本真实文件删除误判为旧缺陷。测试使用重建的隔离样本，不使用用户认证或原数据作为测试对象。
- 移除导航、命令及弹窗中的独立恢复中心。正常打开/写入自动完成可验证的补偿；脏缓冲、Git 外部冲突、真实历史缺失及非法源配置仍保留保护，在当前对话就近报错并提供重试。原实施计划的恢复中心属于历史需求，现按本轮用户要求调整。
- 新增真实“index B / journal A”UI 回归、无日志旧索引、源策略失败后跨重启继续、真实历史缺节点不改写等专项；发布证据与安装结果以本版本记录为准，不沿用 0.1.1 的成功结论。
- 本轮通过 lint/typecheck、8 个 unit、M0/迁移与 adapter、11 组源码和 11 组安装版集成、10 项源码和安装版迁移专项、六组尺寸主题 UI、四阶段 SIGKILL 自动补偿与 lifecycle。畸形持久化策略不回退默认 Pi，找回原文件可取代未完成的空迁移并在重启后继续使用。
- 0.1.2 安装包生成成功：132,525,942 bytes，NotSigned，SHA-256 a383f873fde0b94b9d5ac1916d97938f4b1e0b999b036f38a10f668987697f0d。安装后的功能回归通过，但卸载验收未通过：实际为全用户安装登记，卸载管理员确认返回 1223。原脚本精确匹配 DisplayName 漏掉版本号后缀，现改为前缀匹配并显式使用 /currentuser；修订后的全套安装/卸载未重跑。临时测试安装与其登记仍保留在 evidence/installer.json 记录的路径，等待管理员确认清理。不能宣称本版本完整安装/卸载验收成功；可直接运行 release/win-unpacked 内程序。

## 0.1.1：视觉整理与 Agent 恢复修复（2026-10-22）

- 修复 Pi 首条消息前不落盘 setup entries 与桌面 Host 重建之间的生命周期冲突：先在独占租约下持久化原生 header，再通过公开 SessionManager API 重开；空会话反复切换仍保留同一 JSONL、sessionId 和 entry ID。
- 缺失已索引文件不再静默新建会话；已有历史缺少源节点继续拒绝写入。旧版缺失源文件的 profile journal 提供明确确认的空会话重建，保留原 journal 备份与可继续的恢复计划，不清理日志或扩大权限。保存目标切换的原始错误以便诊断。
- 配置发现只加载 loader，合并并发查询并复用已有项目 Host；Renderer 显示等待状态、合并重复操作，并防止过期项目/对话加载响应覆盖新选择。权限定义仍由激活时重新读取。
- 统一深浅主题、工具栏/标签页/表单/输入区对齐。取用 pi.dev favicon 作为本地品牌矢量，生成 PNG 与六尺寸 Windows ICO，补充归属说明。
- 已执行依赖安装、静态检查、8 个单元测试、迁移/M0、adapter、11 组桌面集成、六组尺寸主题 UI、四阶段 SIGKILL 恢复及 lifecycle。专项空会话/恢复回归包含实际 UI 确认、失败后重试与原历史保护；详见 profile-recovery.json。安装产物的最终结果以本版本 artifact.json、installer.json 与 installed-* 报告为准，不沿用 0.1.0 的 SHA。
- 最终 0.1.1 安装验收通过：非提权、临时中文空格路径、安装入口与当前构建一致；SDK/SQLite/PTY 探针、11 组安装版集成、6 项安装版恢复专项、六组尺寸主题实际 UI、卸载与数据保留均通过。已卸载测试安装，用户原数据未改写。安装包 132,523,319 bytes，NotSigned，SHA-256：f6c53232802d494a995ef9d90cd8519ca3ac4fff85b0736eebc0ee341f1ddf3e。

以下为 0.1.0 首版历史基线与原有限制，首版安装包大小/SHA 只适用于该版本。

2026-10-22，执行 IMPLEMENTATION_PLAN.md。起始目录只有计划；参考插件只读，迁移副本与原测试、MIT 许可保存在本项目。未修改用户全局 Pi。以下登记实际执行结果；最终安装验收已于 17:44 完成。

| 阶段 | 当前结果                                  | 可复查证据                                                                                                                                                                                  |
| ---- | ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| M0   | SDK、资源隔离、迁移兼容和最小打包验证通过 | evidence-m0.log、evidence/m0-sdk.json、m0-mcp.json；真实 Pi loop、工具、取消/重试、原生 new/switch/fork、UI 桥、未授权扩展/MCP 不加载；SQLite/PTY/utilityProcess 打包探针；COMPATIBILITY.md |
| M1   | 工程、窗口、安全边界、SQLite 已实现       | 受限且校验来源的 Preload API、schema、单实例、窗口关闭流程、CI；integration / e2e                                                                                                           |
| M2   | 项目、多对话、真实聊天已实现              | 流式/工具/草稿、请求去重、取消、模型/思考、重启；失效项目重新定位及每会话显式 cwd 绑定的真实集成测试                                                                                        |
| M3   | 文件和真实终端已实现                      | Monaco Worker/保存、BOM/CRLF、磁盘冲突和脏缓冲；PowerShell 输出与 Ctrl+C；六种尺寸/主题截图                                                                                                 |
| M4   | 原生树与分支已实现                        | 上游边界 fixture、before 根问题/after 回答语义、原分支保留；节点 Diff、预览、标签、原生 fork；1,000 轮实测发现深层 IPC 克隆问题，已改为无损扁平传输                                         |
| M5   | Git 与崩溃恢复核心验收通过                | 四个持久化阶段普通失败补偿和真实 SIGKILL→重启→阻断写入→幂等恢复均通过；新增/修改/删除/二进制、ignored、暂存拒绝、原分支保留、hooks 不执行、共享 common-dir 非阻塞短事务锁                   |
| M6   | Profile 管理与隔离验收通过                | 真实最终请求 private A→B→A、压缩、选中扩展/MCP 实际调用、未选资源不启动、非法配置 fail closed、不可装饰 Provider 拒绝；Profile/tree/Git 联合恢复通过                                        |
| M7   | 核心验收通过；完整压力/环境矩阵未穷尽     | UI/六种截图、跨项目并行/同目录串行、Host 异常重开和过期请求拒绝；空闲 Host 上限 4；大树/长会话实测与最终回归结果见 TEST_REPORT.md；不宣称完成全部性能分位数或 Windows 极端场景              |
| M8   | 最终 NSIS 安装/完整流程/卸载通过          | installer.json / installed-integration.json / installed-e2e.json / artifact.json：非提权、中文空格路径、安装版 11 组集成与真实 UI，卸载后数据保留，入口哈希与当前构建一致                   |

已执行 npm ci；使用 Electron 官方 Windows node-pty N-API prebuild，SQLite 单独按 Electron ABI 重建。全量 native rebuild 缺 Spectre 库，未修改全局工具链；详见兼容性 ADR。

最后一轮修复：真实 SDK 的 custom 工具必须留在 registry，再由 Profile 控制活动 schema 与执行权限；会话恢复使用不可变生效快照；Host revision 跨重建递增；任务租约延续至 Git 检查点完成；强制退出测试使用 SIGKILL；Git 所有操作禁用 hooks/fsmonitor、文本 Diff 禁用外部 helper，具有 filter 属性的文件明确拒绝同步。源码导入先复制，绝不迁移用户原 JSONL。

完整需求矩阵、复现入口和限制见 TEST_REPORT.md。IMPLEMENTATION_PLAN.md 的复合任务按真实覆盖情况勾选，未覆盖的环境/极端测试不能从核心流程成功推断为已通过。

最终安装包：release/Pi Agent Desktop Setup 0.1.0.exe，132,498,522 bytes，未签名。SHA-256：e154da4a65ccbb3bb4d9b98f28532cb798c4784fcf20af3cb38339754e558cc7。安装探针、11 组安装版集成、实际主题切换的六组截图、Monaco/PowerShell/Ctrl+C/搜索/重启、卸载与数据保留全部通过。最新修复还覆盖 SDK 选项写入指纹及轮后 Git 事务结束前不回收 Host。详细未覆盖项仍保留，未把完整计划矩阵全部勾选。
