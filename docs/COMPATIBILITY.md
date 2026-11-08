# 兼容性验证

## 0.1.12：Hex-Rays IDA 状态与配置来源

只读检查本机安装的 HexRaysSA/ida-mcp 20261028.0.3：它通过扩展注册工具并自行建立 MCP 连接，不要求旧 ida-pro-mcp 的 mcp.json 条目。其状态组件仅依赖 theme.fg/bold、tui.requestRender 和 render/dispose，桌面对 ida-mcp:status-bar 这一已知组件提供有界文本桥，支持 mounted-once 后的异步更新、错误信息和清除。未知终端组件、交互 custom 和 overlay 仍不支持；没有将完整 TUI 放入 Renderer。

本次只读发现用户 Reverse_Engineer 的源定义仍引用旧 ida-pro-mcp；桌面发现器不读取 mcp-cache.json。设置表单原来只显示已发现能力，导致失效引用仍在 YAML 中却不可见；现在可明确取消并写回。已有会话保留激活快照，源定义改变后必须显式重新加载。专项在临时配置和离线 SDK 中验证，不使用真实认证，不连接用户 IDA，不宣称完成真实 IDA/商业模型联调。

2026-10-22 Windows x64；系统 Node 22.23.2、npm 10.9.8、Git 2.55.0.windows.4。本机命令 pi.ps1 解析到 Roaming/npm 下的 Pi 1.2.0。产品和测试使用项目内固定的同版本依赖，未修改全局安装或认证。

固定组合见 package-lock.json：Electron 42.11.18（实际 Node 24.19.0）、Pi SDK/AI/Agent Core/MCP 1.2.0、better-sqlite3 12.11.1、node-pty 1.1.0。

## 0.1.7 上下文接口

0.1.7 使用 Pi 1.2.0 公开 AgentSession.getContextUsage() 的 tokens/contextWindow/percent；SDK 根据 routedModel 或当前模型选择限制。它是原生分支投影用量估计，不等同于 Profile 最终过滤后的精确 Provider payload。压缩后没有新 usage 时保留 tokens=null/percent=null，不伪造零占用；模型未提供合法窗口时不预设容量。离线 faux-2 使用非标准 373123-token 窗口验证动态读取；真实商业模型的计费/用量仍未验收。

## 0.1.6 会话互通接口

原生目录通过公开 SessionManager.create(cwd).getSessionDir() 获取；getDefaultSessionDir 未从 Pi 包根导出，未使用未公开深层导入。使用 SessionManager.list 发现会话、AgentSession.steer 发送运行中指导，getSteeringMessages 投影待送达消息。与当前锁定 Pi 1.2.0 的原生 JSONL/目录格式兼容；其他 Pi 版本及自定义 CLI session-dir 尚未验收。相同 agentDir/cwd 的桌面会话可在 CLI 的 --resume 列表中读取；两端同时写同一 JSONL 不受支持。

## 已实测

- docs/evidence/m0-sdk.json 和 evidence-m0.log：真实 Pi Agent loop、工具调用和结果、流式事件、失败和重试、取消及 agent_settled；原生 JSONL 持久化；Runtime new/switch/fork；每次替换重新订阅。
- navigateTree(user) 定位问题前并返回 editorText；navigateTree(assistant) 定位该 entry 之后。fork(position:'at') 包含目标；旧分支保留。
- select/confirm/input/notify 可以桥接；自定义 TUI 组件、terminal overlays 不可直接在桌面中运行，必须明确报不支持。
- 迁移 Profile 测试：29 个 MCP/扩展域检查、34 个提示词检查、47 个隔离场景及真实 SDK shared/private、工具配对、压缩、树与后置恶意 hook。
- 发现 Pi 1.2 的 Provider 接口接收 TranscriptContext，systemPrompt/tools 是 system 消息的增量，不再直接位于 context 顶层。通过公开 getCurrentSystemPrompt/getCurrentTools/normalizeContext 适配，保留请求末端过滤与独立执行门控。
- noExtensions/noSkills + 内存 SettingsManager + 显式 additional paths 避免默认资源导入。副作用模块、定时器、命令未加载；MCP 仅使用预先筛选配置并通过 Pi 官方 McpClient 注册直接工具，禁用搜索/codemode/deferred 网关。mock 服务调用实测见 m0-mcp.json。
- docs/evidence/packaged-runtime.json：实际 win-unpacked 可执行文件中验证 SQLite、PowerShell PTY、utilityProcess Pi SDK、真实 read 工具结果和 settled，测试目录含中文/空格。

## 打包选择（ADR-001）

生产只使用 utilityProcess.fork，已在开发和打包产物导入 SDK。采用普通文件目录分发（asar:false），便于 Node 模块、原生模块、Host 及资源路径一致；不宣称有 ASAR 完整性防护。安装包未签名。

node-pty 1.1.0 的官方 Windows N-API prebuild 已在 Electron 验证可用。全量 electron/rebuild 因本机缺 Spectre 库失败，因此禁止 builder 重编 node-pty；SQLite 单独按 Electron ABI 重建。不要修改用户全局构建工具或安装 Pi。

## 隔离边界

0.1.5：进一步确认 pi-subagents 的 fleet 状态初始化在 RPC 也注册终端监听，先前只覆盖 widget 分支的测试不足。桌面现遵循 RPC 的空终端监听契约，终端装饰组件降级警告、交互 custom 继续拒绝。隔离 HOME/agentDir 下实际安装的 pi-subagents/pi-mcp-adapter 启动与离线发送通过，未读取用户认证。MCP 连通性失败只停用失败服务工具；非法策略/配置与信任要求继续阻断。

0.1.4：只读核对用户 Pentest 配置及已安装扩展源码，配置选中 pi-subagents / pi-mcp-adapter；pi-subagents 0.78.0 在 ctx.mode=rpc 时使用结构化文本 widget，在 json 下会选择 TUI factory。桌面绑定改为官方 RPC 模式，UI 仍为应用自身的 typed IPC 桥，不启动 Pi CLI。zen-tui 1.1.0 / pi-zenbar 的 session_start 已限定 mode=tui，非此报错的启动路径。其工作状态语义通过 SDK 事件独立实现，不复制终端绘制组件。自动化测试只加载临时等价分支 fixture，不执行用户扩展或使用真实凭据；不保证所有第三方版本/交互 TUI 兼容。

独立 Host 是生命周期边界，并非 OS 安全沙箱。允许的 shell 或第三方扩展本身可以读取文件/网络。外部 CLI 不遵守应用租约，文件指纹用于检测已发生的外部改写；不承诺阻止外部写入。自动测试均离线、临时 agentDir；尚未进行付费模型人工验收。
