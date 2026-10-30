# Pi Agent Desktop 0.1.9

Windows x64 桌面工作区，使用真实 Pi 1.2.0 SDK。Electron Renderer 没有 Node 权限；模型请求、工具、原生会话树和扩展生命周期在独立 Pi Host 执行。

## 安装与启动

运行 release 中的 `Pi Agent Desktop Setup 0.1.9.exe`（未签名）。安装不要求修改全局 Pi。用户项目、Pi 认证和会话不会在卸载时自动删除。本版本只生成安装包，不自动安装或卸载；新增验收见 TEST_REPORT。0.1.2 遗留安装登记及卸载限制仍保留，不据此宣称新版本已通过安装/卸载。

历史 0.1.2 的卸载验证因全用户登记与管理员确认未完成，详见 TEST_REPORT。也可直接运行 `release/win-unpacked/Pi Agent Desktop.exe`。升级已有全用户安装时，Windows 可能要求管理员确认。

首次启动选择工作目录，新建对话。默认读取 `~/.pi/agent` 的模型与认证；使用 Pi 原有登录/模型配置流程后重新打开桌面。可在设置中查看实际 agentDir 和运行时检测。没有可用凭据时仍能浏览项目、编辑文件和使用终端，但模型请求会报告认证错误。

0.1.2 移除独立恢复中心。打开旧对话时会自动处理可验证的中断状态；旧版从未发送消息的未落盘空对话，会先备份索引和日志，再按对话 ID 迁移，包括“索引与日志指向不同旧文件”的情况。已持久化、导入、派生或有发送记录的历史文件缺失时，不会自动替换为空会话；请找回 JSONL 或备份，也可新建对话继续工作。

`默认 Pi` 使用内置编码工具与已发现的技能，不自动执行全部 CLI 插件。自定义 Agent 的扩展与 MCP 必须显式选择，并信任相应项目。系统提示词、活动工具和会话位置可在底部生效配置中查看。

## 工作方式

- 左侧：新建项目时填写名称并选择工作目录；项目列表可展开对话，项目旁提供新建对话和删除操作。支持搜索、归档/恢复和按层加载的文件树。
- 中间：流式 Markdown、思考/工具详情、Agent/模型/思考强度及原生会话树。发送键在工作时变为暂停图标，点击中断当前生成，保留输出与草稿；结束后恢复发送。运行中输入普通文本并按 Enter 可发送指导，按 Pi 原生时机送达；等待中的指导在输入框上方显示。工具摘要直接展示命令、文件路径或其他参数对象。
- 右侧：Monaco 文件标签与 Diff，下方是真实 PowerShell PTY，随深浅主题切换。Git 同步关闭时，Agent 工作中也可新建终端和执行命令；版本恢复及 Git 同步任务期间仍保护终端输入。隐藏面板不结束 shell。
- 点击树节点仅预览；“回到此轮之后”“编辑问题重试”才改变上下文。旧分支保留；派生使用 Pi Runtime fork。
- 桌面与原生 Pi 共用 agentDir 下的 sessions 目录。打开项目时发现原生会话，也可点击项目栏或设置中的“同步 Pi 会话”。桌面新对话可在对应目录通过 `pi --resume` 继续；终端更新后在桌面重新打开或刷新对话即可读取。已有桌面历史会在空闲且没有未完成日志时发布到原生目录，旧 JSONL 保留为备份；同名内容冲突时拒绝覆盖。同一会话请停止另一端写入后再切换，外部改写会在发送前拒绝，原生 CLI 不服从桌面租约。
- 对话栏仍可导入任意原生 Pi JSONL，先复制再打开，原文件不修改。项目路径失效时在设置中重新定位，再为具体会话明确绑定新 cwd；不会批量改写旧 header。
- 不同真实工作目录的对话可以同时运行，同目录仍互斥。左侧对话右侧显示工作动画，后台成功结束后显示“工作已完成，等待验收”标记，打开后清除；取消与失败不会标为成功。
- 顶部原生 File/Edit/View/Window 菜单栏已移除。设置采用左侧“一般设置 / Agent 管理”栏目，右侧显示具体内容。一般设置包含主题、隐藏/忽略文件、思考与工具输出的默认折叠选项，跨重启保存；保留会话同步、项目信任与项目管理。Agent 管理可编辑、保存校验并在空闲对话中激活，切换设置栏目保留编辑草稿，保存后同步更新聊天区的 Agent 列表。
- Agent 的思考、工具调用及结果直接融入消息流，不使用卡片边框或底色，仍可逐条展开和收起。输入区上方的仪表盘默认收起，仅显示上下文进度条和百分比；点击进度条展开，点击标题收起，也支持 Enter/空格。展开后显示整机 CPU、GPU、物理内存、本轮平均输出 token/s 和完整上下文数字。收起时暂停界面资源轮询，展开后立即采样。CPU/内存约每 2 秒刷新；GPU 使用 Windows 最繁忙引擎计数器约每 5 秒采样，不可用时显示“—”。输出速度从首个分片计时，排除工具等待，包含思考与工具参数；流式阶段按字符估算并标记“≈”，完成后使用 Provider 输出 tokens 校正。暂停/失败缺少真实用量时保留估算；极短输出不足 0.1 秒不计算速度。
- 展开后的仪表盘还显示上下文进度、完整 token 数 / 模型窗口及百分比，不缩写为 K。用量来自 Pi 的公开估算接口，窗口取当前实际模型（包括路由模型），不按模型名猜测；压缩后暂不可计算时显示“待计算”，窗口缺失时显示“未知”。收起状态的未知百分比显示“—”。最终 Provider 请求可能再次经过 Agent 过滤。
- Ctrl+N 新对话，Ctrl+P 打开文件，Ctrl+S 保存，Ctrl+B 左栏，Ctrl+Shift+P 命令面板，Ctrl+反引号终端。输入法组合输入期间 Enter 不发送。
- 未保存文件保留草稿。外部变化或重启恢复的草稿需要比较并选择，不能直接覆盖磁盘。
- 项目选择旁和项目设置中可删除项目；对话行及聊天工具栏可删除对话，归档对话同样支持。确认后从列表移除，保留原生 JSONL、项目文件、Git 分支和恢复日志；历史可重新导入。运行中的任务、项目脏编辑或未知终端状态会阻止相应删除。重新添加项目会重新要求信任，Git 同步默认关闭，已删除对话不会自动重现。

模型下拉列表内选择“将当前模型设为默认”，可为下次启动保存默认模型；带 ★ 的条目为默认项，也可清除。每次启动后首次打开对话应用该模型，之后的手动模型/Agent 切换照常生效；默认模型不可用时警告并保留可用模型。

0.1.5 修复 pi-subagents 在 RPC 初始化时注册终端监听导致的 TUI 异常。终端专用 widget/页眉/页脚仅警告，交互式 custom 组件仍明确拒绝。MCP 连接/启动失败仅停用对应服务工具并警告，其他能力及 Agent 切换继续；启动服务后重新激活 Agent 重连。配置非法和权限错误仍阻断。

## Agent

0.1.4 在原输入区底部和底栏显示待命、思考、生成回复、准备工具及实际工具调用状态；沿用当前主题，支持减少动画设置。状态来自真实 SDK 事件，工具调用并行时分别跟踪，取消/完成后清除。桌面使用 RPC UI 模式，让 pi-subagents 使用结构化状态回退；子任务状态转换为简短可读文字，刷新后仍能显示。任意交互式 TUI 组件仍不直接运行。

0.1.3 修正技能初始化顺序，显式选择的技能在激活时可见；目录发现与 SDK 使用相同规则。文本 `setWidget` 显示在输入区上方，自定义 TUI 组件仍明确拒绝。切换先只读预检目标配置，再重建 Host；不会为加速缓存权限定义或跳过授权。需要执行项目能力时，可在确认说明后选择“信任项目并切换”，取消会保留当前 Agent。

设置 → Agent 管理中可新建 Markdown + YAML Profile，选择 tools/skills/extensions/mcp，修改提示词及其他 frontmatter。新配置四类能力均显式为 []，未选不授权。能力字段省略表示不限制，在表单中全部勾选；显式 [] 表示全部禁用。取消其中一项会保存剩余项的明确清单，项目信任仍单独校验。

保存与激活分开。切换会重建 Host，并保留首次激活前的模型/思考/工具基线。默认 shared 延续任务；private 按配置分区，A→B→未变 A 恢复 A。原始 transcript 不删除；模型视图过滤权限和历史。
保存新的合法定义不会悄悄扩大已打开会话的权限；恢复沿用已激活快照，显式再次激活才应用新定义。源配置缺失/非法时明确拒绝并等待处理。

扩展必须来自可发现的本地路径/manifest；MCP 仅连接选中的服务，并注册直接工具。通用 codemode/tool_search/deferred 网关不会注册。MCP 的交互 OAuth 和 `!command` 凭据解析暂不支持；使用环境变量或现有 headers。自定义 TUI 组件不支持，select/confirm/input/notify 可桥接。允许的扩展与 shell 具有其运行权限，Host 不是操作系统沙箱。

## Git 文件同步

默认关闭。启用前界面确认范围：应用专属 `pi-desktop/...` 分支和 `refs/pi-desktop/checkpoints/...`，独立 index + commit-tree；不运行提交 hooks，不推进已有开发分支，不推送远端。

仅支持项目等于仓库根。暂存改动、子模块、嵌套仓库、进行中的合并、特殊 index 标志及具有 filter 属性的文件（含 LFS）会拒绝。无仓库时仅在明确启用后初始化。ignored 文件不进入快照，也不强制覆盖。切换真实文件前必须处理未保存编辑并关闭状态未知的终端。所有 Git 操作禁用用户 hooks/fsmonitor；Diff 不运行外部 helper。

初始、轮前、轮后和中断检查点来自实际 Git 对象。中断操作会在下次打开对话或写入前验证并自动补偿；存在脏编辑、暂存改动或外部冲突时保留阻断，并在当前对话提示处理后重试。参见 [内部一致性说明](docs/RECOVERY.md)。

## 开发与验证

要求 Node ≥22.19、npm、Git，Windows x64。应用自带 Electron Node 24.19.0。

```text
npm ci
npm run dev
npm run lint
npm run typecheck
npm test
npm run test:m0
npm run test:integration
npm run test:profile-recovery
npm run test:optimization
npm run test:agent-status
npm run test:session-interop
npm run test:interface
npm run test:dashboard
npm run test:e2e
npm run build
npm run package:win
node scripts/package-smoke.mjs
node scripts/adapter.mjs
node scripts/recovery.mjs
node scripts/lifecycle.mjs
node scripts/performance.mjs
node scripts/installer-smoke.mjs
```

安装会单独重建 SQLite；node-pty 使用已验证的官方 Windows N-API prebuild，不需要修改全局安装或安装缺失的 Spectre 编译库。若重新安装原生模块，可执行 `npm run native:rebuild`。

所有自动测试使用临时目录、临时 agentDir、离线脚本 Provider、真实 Pi loop、临时 Git 和真实 PTY，不读取真实凭据。测试 Provider 只由 `PI_DESKTOP_OFFLINE=1` 开启，正式启动没有固定回答或第二套 Agent 循环。

详细证据与限制见 [TEST_REPORT](docs/TEST_REPORT.md)、[COMPATIBILITY](docs/COMPATIBILITY.md)、[PROGRESS](docs/PROGRESS.md) 和 [ARCHITECTURE](docs/ARCHITECTURE.md)。
