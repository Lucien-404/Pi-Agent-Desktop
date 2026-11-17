# 执行进度

## 仓库清理（2026-11-09）

- 移除空事件监听、只写不读的字段、未调用的 Git 备份函数和回滚的多余参数。清理了约 512 MiB 的临时打包与重复测试文件，并移除过时调试截图。首版方案与旧进度可从 Git 历史查阅。
- 清理后 lint、typecheck、TypeScript 未使用符号检查、20 项单测、SDK 适配回归、源码构建和 12 组桌面集成均通过，包含 Git 恢复与失败补偿。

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

## 历史记录

当前验证范围、复现命令和已知限制见 [验证报告](TEST_REPORT.md)，按版本的变更见 [更新日志](../log.md)。0.1.16 及更早的阶段记录可用 `git show 50efdc9379763e2bc3f0ebb97bf76484142fa697:docs/PROGRESS.md` 查阅。
