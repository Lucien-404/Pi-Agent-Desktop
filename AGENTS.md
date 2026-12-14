# Development

Read docs/ARCHITECTURE.md and docs/PROGRESS.md before changing behavior. This is an Electron desktop application with an isolated Pi SDK utility process, not a replacement agent loop.

Use `npm ci`, `npm run typecheck`, `npm test`, `npm run test:integration`, `npm run build`, `npm run package:win`. Evidence scripts use temporary agent directories and offline providers. Never run tests with user credentials. Never edit neighboring plugins or global Pi.

Renderer uses only the typed preload API. Pi imports belong to the adapter/host and the attributed migrated Profile implementation. Contracts cannot import Electron or Pi. Keep one writer per session and one task per canonical working directory. Do not bypass permission gates, silently overwrite dirty files, delete branches, or use reset --hard/clean. Incomplete restore journals block writes until recovery.

Migrated code and tests retain their upstream licenses and attribution. Update progress with actual evidence; do not mark milestones complete from scaffolding.

## 接手顺序与当前基线

1. 先看 `git status --short`，保留用户已有修改；再读本文件、`docs/PROGRESS.md` 和 `docs/TEST_REPORT.md`。
2. 当前实现以代码、阶段进度和实际验收证据为准。原始需求与首版执行清单保存在 Git 历史，可用 `git show 50efdc9379763e2bc3f0ebb97bf76484142fa697:IMPLEMENTATION_PLAN.md` 查阅。
3. 改架构、权限、树导航或文件恢复前，阅读 `docs/ARCHITECTURE.md`、`docs/COMPATIBILITY.md`、`docs/RECOVERY.md`，再定位下面目录树中的实现与测试入口。
4. 当前基线为 Windows x64、Node >=22.19、Pi 1.2.0、Electron 42.11.18、better-sqlite3 12.11.1、node-pty 1.1.0；精确依赖以 `package.json` 和 `package-lock.json` 为准。系统需能执行 Git 和 PowerShell。
5. 首版有真实 SDK、桌面集成、恢复和安装验证，但商业模型、所有第三方扩展、全部 Windows 故障及长期压力场景并未穷尽。验收报告中的限制仍需保留。

## 文件与目录职责

以下树覆盖当前受版本控制的文件。注释说明职责，不表示每个保留的上游参考文件都直接参与桌面运行。

```text
pi-agent-desktop/
├── AGENTS.md                         # 开发与交接约束、目录地图、验证入口（本文件）
├── README.md                         # GitHub 首页、核心功能、主题截图与快速开始
├── log.md                            # 按日期记录实现、迁移、验证与已知限制
├── LICENSE                           # 本项目许可
├── THIRD_PARTY_NOTICES.md             # 迁移插件与第三方组件的来源、归属说明
├── THIRD_PARTY_LICENSES.txt           # build 时收集的 npm 依赖许可文本，随安装包分发
├── package.json                      # npm 脚本、依赖、Electron 入口、builder/NSIS 配置
├── package-lock.json                 # 固定依赖图；安装使用 npm ci
├── .gitignore                        # 忽略依赖、构建、安装产物、缓存及原始 .log
├── index.html                        # Renderer HTML 入口、CSP 与挂载节点
├── electron.vite.config.ts           # main/host/probe/preload/renderer 构建入口与产物格式
├── public/                           # 本地品牌资源：pi.svg 官网 favicon、pi-app.png 派生应用图标
├── build/icon.ico                    # 多尺寸 Windows 图标；由 scripts/icons.mjs 从官网矢量生成
├── tsconfig.json                     # authored TypeScript 检查范围；排除迁移源码目录
├── eslint.config.js                  # authored 代码 lint；排除迁移源码及生成目录
├── vitest.config.ts                  # tests/unit 的发现规则与测试超时
├── .github/
│   └── workflows/
│       └── ci.yml                    # Windows 安装依赖、检查、测试、打包及证据上传流程
├── electron/
│   ├── main/
│   │   ├── index.ts                  # app/窗口/单实例、IPC 来源和参数校验、退出生命周期
│   │   ├── m0.ts                     # --runtime-probe 专用入口：SQLite、PTY、独立 SDK Host
│   │   └── services/
│   │       ├── workspace.ts          # 桌面业务编排：项目/对话/Profile/树/Git/恢复及写入协调
│   │       ├── host.ts               # utilityProcess 启停、RPC 请求关联、事件转发、实际退出等待
│   │       ├── metrics.ts            # CPU/内存与异步 Windows GPU 采样、缓存/超时和退出清理
│   │       ├── coordinator.ts        # realpath/case 规范化 cwd 身份及非阻塞任务互斥
│   │       ├── storage.ts            # SQLite 迁移、WAL/FULL、启动备份、索引/设置/草稿/journal
│   │       ├── session-repair.ts     # 按对话完整链路迁移旧空索引、同步备份、持久计划与事务提交
│   │       ├── files.ts              # 项目路径边界、文件分类、版本保存、Git 状态和聚合监听
│   │       ├── profile-source.ts     # 仅发现配置的独立只读源文件窗口、HTML 转义及无 preload
│   │       └── terminals.ts          # node-pty PowerShell、多终端、输出批次、resize 与关闭
│   └── preload/
│       └── index.ts                  # 仅暴露 typed window.desktop.invoke/subscribe，产物为 CJS
├── src/
│   ├── main.tsx                      # React 工作区、项目/对话/消息、菜单、导航操作、布局与快捷键
│   ├── state.ts                      # Zustand 页面状态、快照接收、编辑标签、API 和错误展示入口
│   ├── editor-files.ts               # 编辑草稿、自动保存计时、并发应答和磁盘版本刷新
│   ├── agent-status.ts               # 原生工作状态文案和 pi-subagents RPC widget 有界文本转换
│   ├── ContextUsage.tsx              # SDK 上下文估计/实际模型窗口的进度与数字展示，保留未知状态
│   ├── Dashboard.tsx                 # 固定位置的上下文进度按钮、向上展开的资源和输出速度
│   ├── PaneDivider.tsx               # 分栏指针捕获、键盘调整及相邻面板最小尺寸约束
│   ├── OutputDisclosure.tsx          # 原生可访问折叠、右侧悬停箭头、懒展示与思考滚动跟随
│   ├── tool-presentation.ts          # 工具参数转可读内容，保留真实换行/代码转义和未知字段
│   ├── Projects.tsx                  # 项目命名/目录选择、独立折叠及按项目显示对话索引
│   ├── Panels.tsx                    # Agent 配置/权限表单、运行时设置和项目设置
│   ├── FileMenu.tsx                  # 主题文件右键菜单、键盘定位和可重试的文件名表单
│   ├── Editor.tsx                    # 懒加载 Monaco、Worker、文本编辑/Diff、主题与行号定位
│   ├── Terminal.tsx                  # xterm/FitAddon、终端标签/输出缓存/输入与选中输出入草稿
│   ├── Tree.tsx                      # Pi 扁平树还原、回合视图、ReactFlow/Dagre、列表及定位
│   └── styles.css                    # 深浅主题、三栏/专注布局、响应式与各工作区组件样式
├── packages/
│   ├── contracts/
│   │   └── index.ts                  # Zod IPC schema、DTO、事件/错误/快照/Profile/journal 契约
│   ├── pi-host/
│   │   └── index.ts                  # utility process 消息服务：SDK 会话、资源目录、校验与 probe
│   ├── pi-adapter/
│   │   ├── session.ts                # PiSession/Runtime、订阅、导航/fork、选项、UI 桥和生效快照
│   │   ├── local-model-context.ts    # 本机模型窗口元数据、Pi 注册表更新与会话生命周期
│   │   ├── activity.ts               # SDK 活动状态投影、并行工具调用和 settled 清理
│   │   ├── output-metrics.ts         # 原生输出分片/Provider 用量的本轮速度投影，估算显式标记
│   │   ├── status-widget.ts          # 官方 IDA 状态组件的有界文本桥、合并刷新与释放
│   │   ├── resources.ts              # 静态资源发现、Profile 装载入口、能力选择和内置工具集合
│   │   ├── mcp.ts                    # 官方 McpClient、选定配置连接、直接工具注册与连接释放
│   │   ├── lease.ts                  # 会话文件独占写租约、失效 PID 回收及 SHA-256 外部改写指纹
│   │   └── offline.ts                # 测试 faux Provider：真实 Pi loop/hook、脚本响应和最终请求捕获
│   ├── conversation-tree/
│   │   └── index.ts                  # 无 Pi/Electron 运行依赖的树还原/回合折叠、工具配对与分叉算法
│   ├── git-checkpoints/
│   │   ├── primitives.ts             # 参数数组 Git 调用、环境清理、校验、独立 index/commit-tree/ref
│   │   └── index.ts                  # 应用 GitState、common-dir 短事务锁、快照/分支/版本/Diff API
│   ├── migrated-profile/             # pi-agent-profile 的本地迁移副本；保留原核心与局部适配
│   │   ├── LICENSE                   # 上游 MIT 许可
│   │   ├── index.ts                  # 原插件根入口 shim，转发 src/index.ts
│   │   ├── src/
│   │   │   ├── index.ts              # Profile 插件注册、Pi hooks、桌面装载参数与命令连接
│   │   │   ├── profile.ts            # Profile 数据模型、字段与 thinking/继承语义定义
│   │   │   ├── agent-loader.ts       # Markdown/YAML 解析、校验、用户/项目作用域与配置发现
│   │   │   ├── agent-manager.ts      # Agent 激活/重置/恢复、基线、生效配置及切换失败补偿
│   │   │   ├── agent-state.ts        # 已提交身份、不可变 Profile 快照、分区 key 与持久状态解析
│   │   │   ├── capability-policy.ts  # 内置工具、扩展、MCP 域的权限集合计算
│   │   │   ├── context-manager.ts    # shared/private 模型视图、消息归属、历史过滤与工具对修复
│   │   │   ├── compaction-manager.ts # 按归属压缩、保留完整工具轮与摘要失败时拒绝混合回退
│   │   │   ├── extension-manager.ts  # 扩展/MCP 工具归属识别、能力域和激活状态管理
│   │   │   ├── tool-manager.ts       # 内置工具选择及可用工具状态管理
│   │   │   ├── skill-manager.ts      # 已加载技能、允许列表、技能文本和拒绝路径检查
│   │   │   ├── model-manager.ts      # Profile 模型/思考选择与首次激活前基线的恢复
│   │   │   ├── prompt-manager.ts     # 基础提示词重建、Profile/技能提示词组合与选项隔离
│   │   │   ├── prompt-filter.ts      # 按扩展归属过滤请求中的系统提示词段落
│   │   │   ├── request-policy.ts     # Provider payload 快照/恢复及各类工具 schema 过滤
│   │   │   ├── provider-boundary.ts  # 最终 Provider stream/request 边界及 Pi 1.2 TranscriptContext 适配
│   │   │   ├── profile-runtime.ts    # 运行期策略、提示词/消息贡献归属、公开 gate 与 hooks 执行
│   │   │   ├── commands.ts           # 保留的 /agent、/agents 等插件命令注册
│   │   │   └── ui/
│   │   │       └── agent-selector.ts # 保留的原 TUI 选择器；桌面管理界面由 src/Panels.tsx 实现
│   │   └── scripts/
│   │       ├── load-source.mjs       # 通过 Pi 所解析的 jiti 加载迁移 TypeScript 测试对象
│   │       ├── verify-mcp-domain.mjs # 扩展/MCP 域、命名、通配与工具权限回归
│   │       ├── verify-prompt-filter.mjs # 系统提示词段落/归属过滤回归
│   │       ├── verify-isolation.mjs  # 策略、历史、请求、恢复等隔离边界回归
│   │       └── verify-sdk.mjs        # 真实 SDK shared/private、工具配对、压缩、树与后置 hook
│   └── migrated-web/                 # pi-web-ui-server 的算法/测试来源副本，不是桌面服务入口
│       ├── LICENSE                   # 上游 MIT 许可
│       ├── web/
│       │   └── tree.js               # 原回合树显示算法参考；桌面使用 conversation-tree/index.ts
│       ├── src/
│       │   ├── git-sync.ts           # 原 Git 同步机制参考；桌面实际调用 git-checkpoints
│       │   └── session-options.ts    # 原分支模型/思考/工具选项保留与恢复逻辑参考
│       └── scripts/
│           ├── test.mjs              # 原 Web 树/Git/action 测试来源，依赖未迁入的 server.ts
│           └── session-options-test.mjs # 原 Runtime/选项回归来源，依赖未迁入的 Web 入口
├── scripts/
│   ├── native-rebuild.mjs            # postinstall：确保 Electron 已下载，仅重建 SQLite ABI
│   ├── licenses.mjs                  # 收集已安装依赖的 LICENSE/COPYING/NOTICE 至根许可文本
│   ├── migrated.mjs                  # 临时 HOME/agentDir 下运行四组迁移 Profile 回归
│   ├── m0.mjs                        # 串行聚合迁移、SDK、MCP、租约验证的 M0 入口
│   ├── m0-sdk.mjs                    # 离线真实 SDK/Runtime、树、UI 桥、失败/取消与加载隔离
│   ├── m0-mcp.mjs                    # 官方 stdio MCP 调用成功与未授权进程不启动验证
│   ├── m0-lease.mjs                  # 独占会话租约、释放和外部文件改写指纹验证
│   ├── adapter.mjs                   # PiSession 权限/最终请求、重建、private/压缩、扩展/MCP 正反例
│   ├── icons.mjs                     # 官网矢量生成本地 PNG 与六尺寸 ICO，不访问用户数据
│   ├── profile-recovery.mjs          # 空会话切换、真实索引漂移自动迁移 UI、跨重启计划与历史保护
│   ├── optimization.mjs              # 切换计时、技能/widget、授权 UI、主题选项与删除保护/重启
│   ├── desktop-updates.mjs           # 项目侧栏、缺省权限、MCP 降级、默认模型重启与实际扩展隔离专项
│   ├── session-interop.mjs           # 原生会话发现/互读、外部保护、指导/终端/后台状态、设置及打包专项
│   ├── interface.mjs                 # 原生菜单、无卡片输出、设置/Agent 管理、动态模型窗口及重启专项
│   ├── workspace-improvements.mjs   # Agent 独立滚动/提示词/源窗口、默认项、文件右键及统一滚动条
│   ├── dashboard.mjs                 # 暂停/草稿、指导、实际资源、原生 token 速度与八种主题尺寸
│   ├── immersion.mjs                 # 工作区分隔线、项目导航、折叠动画、工具内容及 SDK 思考跟随
│   ├── agent-status.mjs              # 原生状态/RPC widget、真实工具、取消/项目隔离与六种主题尺寸
│   ├── ida-compat.mjs                # 失效引用、全局/项目写回、快照重载与 IDA 状态离线专项
│   ├── terminal-copy.mjs             # 实际鼠标复制/清除高亮/粘贴、系统剪贴板与输入门控专项
│   ├── editor-autosave.mjs           # Monaco 自动保存、外部修改和失效项目草稿恢复专项
│   ├── local-model-context.mjs       # 本机模型窗口、运行中切换预设与真实 SDK 请求专项
│   ├── integration.mjs               # 真实 Electron typed API 的项目/聊天/树/Git/Profile/协调集成
│   ├── e2e.mjs                       # 实际窗口交互、搜索、编辑器、终端、主题/尺寸截图和重启
│   ├── recovery.mjs                  # 四阶段 SIGKILL、重启阻断、恢复与幂等补偿
│   ├── lifecycle.mjs                 # Host 数量/异常恢复/旧 revision、Host 与 PowerShell 退出验证
│   ├── performance.mjs               # 生成并导入原生大样本，测窗口/树/消息窗口与内存
│   ├── package-smoke.mjs             # 启动指定 exe --runtime-probe，断言 SDK/SQLite/PTY 结果
│   └── installer-smoke.mjs           # 拒绝已有安装、临时 NSIS 安装、入口哈希/安装版流程及卸载
├── tests/
│   ├── fixtures/
│   │   └── mcp-server.mjs            # 本地测试 MCP 服务、启动标记与可断言的工具响应
│   └── unit/
│       ├── coordinator.test.ts       # 同目录互斥、跨目录并行和终端输入标记不释放任务锁
│       ├── activity.test.ts          # 活动边界、并行工具、状态文案与畸形 RPC widget
│       ├── status-widget.test.ts     # IDA 文本组件刷新、限长、迟到回调与异常/释放
│       ├── metrics.test.ts           # CPU/GPU 聚合、用量校正、取消估算与排除工具等待
│       ├── tool-presentation.test.ts # 工具参数解码、代码转义、编辑对与扩展未知值保留
│       ├── git.test.ts               # 真实临时 Git：文件/二进制/ignored/hooks/拒绝范围与锁
│       └── tree.test.js              # 回合树边界、工具配对/空分支、扁平数据与 1,000 轮映射
└── docs/
    ├── USAGE.md                      # 详细操作、Agent 配置示例与开发验证命令
    ├── readme/                       # GitHub 展示用真实界面的 6 组深浅主题截图
    ├── ARCHITECTURE.md               # 进程、模块、数据归属与协调边界
    ├── COMPATIBILITY.md              # 固定组合、Pi API 差异、打包 ADR 和隔离能力实测
    ├── PROGRESS.md                   # 阶段实际进度、已执行证据与未完成项
    ├── RECOVERY.md                   # journal 阶段、备份、补偿、外部冲突与人工诊断说明
    ├── TEST_REPORT.md                # R01–R12 验收矩阵、复现命令、安装结论与真实限制
    └── evidence/
        ├── session-interop-paths.json # CI 路径问题的本地旧版复现、普通/别名专项及集成检查
        ├── local-model-context*.json # 0.1.16 本机窗口、SDK、打包及集成验证
        ├── workspace-improvements*.json # 0.1.11 Agent/默认项/文件右键/滚动条及源码/打包验证
        ├── immersion*.json          # 0.1.10 动画/工具内容/思考跟随、集成/仪表盘与打包验证
        ├── m0-sdk.json               # SDK 事件、导航/UI/持久化/取消等 M0 结果
        ├── m0-mcp.json               # 选中 MCP 调用和未选进程不启动结果
        ├── adapter-profile.json      # Profile/最终请求、选中扩展/MCP、非法配置等适配验证
        ├── profile-recovery.json     # 0.1.1 空会话/旧日志恢复、源历史保护与查询耗时证据
        ├── optimization-baseline.json # 0.1.3 修改前离线切换样本
        ├── optimization.json         # 源码构建的切换、权限、选项与删除专项
        ├── optimization-packaged.json # 打包 exe 的相同专项及被测路径
        ├── optimization-packaged-e2e.json # 0.1.3 直接运行打包程序的完整 UI 验证，非安装验收
        ├── optimization-artifact.json # 0.1.3 包大小/SHA/签名与打包验证信息
        ├── desktop-updates.json      # 0.1.5 项目侧栏/默认权限/MCP 降级/默认模型及实际扩展隔离专项
        ├── desktop-updates-packaged.json # 0.1.5 直接运行打包 exe 的同组 8 项专项
        ├── desktop-updates-artifact.json # 0.1.5 大小/SHA/签名/分发文件哈希与打包验证
        ├── agent-status.json         # 源码的原生状态/RPC UI 专项及截图清单
        ├── agent-status-packaged.json # 打包 exe 的原生状态专项
        ├── agent-status-artifact.json # 0.1.4 安装包大小/SHA/签名与打包验证信息
        ├── installed-profile-recovery.json # 安装产物中的同组针对性回归
        ├── integration.json          # 源码构建的 Electron API 集成结果
        ├── e2e.json                  # 源码构建的实际 UI/重启结果与截图清单
        ├── recovery.json             # 强制退出与重启恢复的阶段清单
        ├── lifecycle.json            # Host 数量/内存、异常重开与进程退出结果
        ├── performance.json          # 样本规模、机器信息、单次耗时与内存数据
        ├── packaged-runtime.json     # 最近指定打包/安装 exe 的真实 SDK/SQLite/PTY 探针结果
        ├── installer.json            # 安装包 SHA、入口匹配、安装/卸载和数据保留结论
        ├── installed-integration.json # 安装版 Electron API 集成结果及被测 exe 路径
        ├── installed-e2e.json        # 安装版 UI、搜索、主题/尺寸、终端及重启结果
        ├── artifact.json             # 安装包大小/SHA-256/签名状态及锁文件哈希等交付信息
        └── screenshots/
            ├── workspace-improvements*.png # 0.1.11 Agent 独立滚动、右键、编辑器/终端与主题尺寸
            ├── immersion-*.png      # 0.1.10 聊天/工具/仪表盘与深浅主题尺寸验证截图
            ├── desktop-updates-*.png # 0.1.5 可展开多项目及六种主题尺寸
            ├── agent-status-*.png    # 待命/思考/工具与六种主题尺寸的状态 UI
            ├── 1280-800-dark.png     # 1280×800 深色主题窗口验收截图
            ├── 1280-800-light.png    # 1280×800 浅色主题窗口验收截图
            ├── 1440-900-dark.png     # 1440×900 深色主题窗口验收截图
            ├── 1440-900-light.png    # 1440×900 浅色主题窗口验收截图
            ├── 1920-1080-dark.png    # 1920×1080 深色主题窗口验收截图
            ├── 1920-1080-light.png   # 1920×1080 浅色主题窗口验收截图
            ├── tree.png              # 对话树节点预览截图
            ├── agents.png            # Agent 配置表单截图
            ├── recovery-repaired.png # 0.1.1 历史手动流程截图，不代表当前界面
            └── legacy-session-migrated.png # 旧索引自动迁移、无恢复中心的实际窗口截图
```

本地生成目录与文件不在上面的受控源码清单中；全新 checkout 可能不存在它们，不应手改生成文件代替修改源码。

```text
pi-agent-desktop/
├── .git/                             # Git 元数据；不属于应用数据或可迁移源码
├── node_modules/                     # npm ci 安装的项目依赖及 Electron/原生模块
├── out/
│   ├── main/
│   │   ├── index.js                  # Electron 主进程产物
│   │   ├── host.js                   # utilityProcess 实际启动入口
│   │   ├── m0.js                     # --runtime-probe 产物
│   │   └── chunks/                   # 主进程入口之间的共享构建块
│   ├── preload/index.cjs             # sandbox preload；必须保留 CJS 格式
│   └── renderer/                     # 页面、分块 JS/CSS、Monaco Worker 与字体等资产
├── release/
│   ├── win-unpacked/                 # 可直接运行的 Windows 应用及完整资源/生产依赖
│   ├── Pi Agent Desktop Setup <版本>.exe # 按用户安装的 NSIS 产物，版本来自 package.json
│   ├── Pi Agent Desktop Setup <版本>.exe.blockmap # builder 的块映射文件
│   ├── builder-debug.yml             # builder 本地构建诊断
│   └── SHA256SUMS.txt                # 交付时另行生成的校验清单，非 build 自动输出
├── docs/evidence-*.log                # 本地命令日志；被 *.log 忽略，checkout 后需重新执行生成
├── coverage/                         # 启用覆盖率工具时的输出（可选）
├── test-results/                     # 测试工具输出（可选）
└── .vite/                            # 本地构建缓存（可选）
```

## 运行链路与数据归属

普通操作链路：`src/* → window.desktop → electron/preload/index.ts → Main 的 schema/来源校验 → Workspace → HostClient → packages/pi-host/index.ts → PiSession/迁移 Profile → Pi SDK`。Git、文件、数据库和 PTY 服务由 Main 负责；树折叠是前端可复用的纯算法。

- `contracts` 不得导入 Electron 或 Pi；Renderer 只能通过 typed preload 调用注册方法，不能直接使用文件系统、shell、SDK 或迁移插件。
- SDK 调用集中在 adapter/host 和有归属的 migrated-profile；Main 业务通过 Host RPC 编排。`electron/main/m0.ts` 是专门的运行探针，不是生产 Agent 循环。
- Pi JSONL 是正文、原生树和分支位置的事实来源；SQLite 保存索引、草稿、布局、设置、请求回执和操作日志，不建立平行 transcript，不保存模型凭据。
- 应用数据目录由 `app.getPath('userData')` 决定，`state.sqlite` 旁有启动备份。0.1.6 起会话使用 Pi agentDir 下按 cwd 编码的原生 `sessions/` 子目录；旧 userData/sessions 在空闲时复制发布并保留原文件。默认 Pi agentDir 是 `~/.pi/agent`，两者不要混淆。
- 一个真实 cwd 同时只允许一个应用写任务；按用户确认仅不同 cwd 的 Agent 可并行。普通非 Git Agent 租约允许用户终端输入，但不释放锁，不允许第二个 Agent 或文件恢复；当前策略是忙时拒绝，不是排队。路径身份使用 realpath，并处理 Windows 大小写。Git common-dir 短锁非阻塞，不要引入持有 cwd 租约后排队等待仓库锁的路径。
- 每份会话只有一个应用 writer。generation/sequence/revision 用于拒绝旧事件和旧请求；SDK settled 后还可能在做轮后 Git 事务，不能提前释放租约或回收 Host。
- 原生树在 IPC 中传输扁平 entry/parentId/label，Renderer 还原显示关系；不要恢复深层树的递归 JSON/IPC 克隆，否则大树可能再次无法打开。
- Git、JSONL、SQLite 之间是持久日志加补偿，不是跨系统原子提交。源备份必须在文件切换前可达；未完成 journal 阻断新写操作。不得靠清除 journal 或关闭同步绕过恢复。
- 外部 CLI/编辑器不服从应用锁。会话指纹和保存版本用于发现外部变化，不承诺 OS 级互斥；独立 Host 也不是 OS 安全沙箱。

## 修改落点与应运行的检查

| 要改的行为                     | 优先阅读/修改                                      | 至少验证                                            |
| ------------------------------ | -------------------------------------------------- | --------------------------------------------------- |
| IPC 方法或 DTO                 | contracts → Main handler → preload/Renderer 调用处 | typecheck、非法参数/受限 API 集成                   |
| 项目、对话、草稿、布局         | workspace/storage、state/main/Panels               | integration、相应 e2e/重启                          |
| SDK 流式、取消、模型、会话替换 | pi-adapter/session、pi-host、services/host         | m0、adapter、integration                            |
| Agent 权限、历史与压缩         | migrated-profile、resources/mcp、Host 重建流程     | test:migrated、adapter、涉及的 integration/recovery |
| 树显示或导航                   | conversation-tree、Tree、PiSession、workspace      | unit 树边界、integration；大树改动再跑 performance  |
| 文件读取、保存、监听           | files、workspace、Editor、state                    | 外部改写/BOM/CRLF/脏缓冲集成、Monaco e2e            |
| Git/检查点/回退                | git-checkpoints、workspace、storage、恢复中心      | unit Git、integration、recovery；不能只测正常回退   |
| PTY 或退出清理                 | services/terminals、Terminal、Main/Host shutdown   | e2e、lifecycle、打包探针                            |
| 依赖、入口、Worker、安装配置   | package/lock、electron.vite.config、重建/打包脚本  | ci 安装、build、package、安装版验证                 |

`npm test` 只发现 `tests/unit`，不包含 SDK/桌面/安装测试。迁移目录被 TypeScript/lint 主检查排除，修改它们必须运行迁移回归，不能用 typecheck 成功代替。`migrated-web/scripts/*` 是上游参考副本，仍导入未迁入的 `server.ts`/Web 入口，不能直接运行并宣称桌面回归通过；桌面验证入口是根 `scripts/` 和 `tests/unit/`。

## 开发、验证与打包

在仓库根目录执行。普通开发使用 `npm run dev`；它会使用真实 Pi 配置，自动化测试应使用下面的专用脚本而不是手工复用用户会话。

```text
npm ci
npm run lint
npm run typecheck
npm test
npm run test:m0
node scripts/adapter.mjs
npm run build
npm run test:integration
npm run test:optimization
npm run test:agent-status
npm run test:ida-compat
npm run test:terminal-copy
npm run test:editor-autosave
npm run test:local-model-context
npm run test:session-interop
npm run test:interface
npm run test:workspace-improvements
npm run test:dashboard
npm run test:e2e
node scripts/recovery.mjs
node scripts/lifecycle.mjs
node scripts/performance.mjs
npm run package:win
node scripts/package-smoke.mjs
node scripts/installer-smoke.mjs
```

- 桌面测试默认启动现有 `out`，不会自动 build；改动源码后先 build，避免测试旧产物。`package:win`/`package:dir` 自带 build，`package-smoke` 默认检查 `release/win-unpacked/Pi Agent Desktop.exe`，也可接受 exe 路径参数。
- 修改相关检查通过后，不因纯文档或低影响可逆修改重复全量测试；发布或更改运行/打包边界时仍必须验证安装产物，不能以 dev 通过替代。
- `npm ci` 的 postinstall 会确保 Electron 二进制下载完成，并仅按 Electron ABI 重建 SQLite。node-pty 使用已验证的 Windows N-API prebuild；不要直接对全部原生模块 rebuild，本机曾因 node-pty 的 Spectre 库缺失失败。必要时运行 `npm run native:rebuild`，不要改全局 Pi 或工具链来迁就构建。
- 不要并发运行 npm 安装/原生重建与测试或打包，避免锁文件、ABI 或首次 Electron 解压竞争。确需并发的独立测试必须各用临时数据目录，不能共享会话 writer 或测试仓库。
- 当前生产为 `utilityProcess.fork`、ESM Main、CJS preload、`asar:false`、未签名 Windows x64 NSIS。Host 路径是 `out/main/host.js`；Monaco Worker 必须随 renderer 资产分发。不要依赖开发机的绝对 node_modules 路径。
- 不要把 Main 的 `app.whenReady()` 改成入口顶层 await；该 Electron ESM 组合已遇到 readiness 阻塞。保持已验证的异步初始化模式，变更时同时测 dev 与安装版。
- `installer-smoke` 会实际安装和卸载测试程序，先检查已有安装（包括 DisplayName 的版本后缀）及非提权 token，显式 /currentuser，并用临时中文/空格目录；安装包名读取 package.json 版本。它比较安装入口与当前 `out` 的哈希，因此不能拿旧安装包测试新源码。0.1.2 曾因全用户登记导致卸载管理员确认被取消，保留的临时路径见 installer.json；不得清除登记或假称卸载通过，修订后的全流程须待该登记通过授权清理后重跑。
- 证据脚本会覆盖对应 JSON/截图并保留临时根便于复查。提交结果前核对被测 exe、时间、样本和 SHA。失败时生成的调试截图保留在本地或 CI 产物里。CI 定义存在不代表远程 CI 已实际执行。
- 根 `npm run format` 会覆盖 packages 树；为保留迁移差异，优先仅格式化实际改动文件，不要无故格式化所有上游副本。

## 测试环境变量

这些是开发/测试入口，不是绕过产品权限的开关。优先运行已有脚本；手工离线验证也必须同时隔离数据目录、agentDir 和项目，不使用用户认证。

| 变量                          | 实际用途                                                                         |
| ----------------------------- | -------------------------------------------------------------------------------- |
| `PI_DESKTOP_DATA_DIR`         | Main userData 覆盖；测试将 SQLite、会话和设置写入新临时目录                      |
| `PI_DESKTOP_AGENT_DIR`        | Workspace 的 Pi 资源/认证目录覆盖；测试必须指向新临时 agentDir                   |
| `PI_DESKTOP_OFFLINE=1`        | 启用测试 Provider，仍走真实 Pi loop/hook/工具；正常产品默认不开启                |
| `PI_DESKTOP_OFFLINE_TOKEN_RATE` | 仅离线 faux Provider 的分片速率；dashboard 专项使用 60，以实际 SDK stream 验证速度显示 |
| `PI_CODING_AGENT_DIR`         | SDK/迁移发现使用的 agentDir；由 adapter 或测试 runner 设置，勿指向真实凭据做测试 |
| `PI_DESKTOP_TEST_NO_DIALOG=1` | 离线测试跳过退出确认，启动错误记入日志并以非零状态退出                           |
| `PI_DESKTOP_EXTENSION_ROOT` | 仅 desktop-updates 专项可选的已安装扩展源码目录；测试仍隔离 HOME/agentDir 并使用离线模型，不读取该目录以外的用户配置 |
| `PI_DESKTOP_REPORT` | integration/package-smoke 脚本可选的报告路径；区分专项/直接打包验证与真实 installed-* 安装证据 |
| `PI_DESKTOP_EXE`              | integration/e2e 改为启动安装 exe，并写入 installed-\* 报告                       |
| `PI_DESKTOP_PROBE_ROOT`       | --runtime-probe 的临时文件、SQLite 和结果目录                                    |
| `PI_DESKTOP_FAIL_PHASE`       | 仅 offline 下在指定恢复阶段抛出失败，测试正常补偿                                |
| `PI_DESKTOP_CRASH_PHASE`      | 仅 offline 下在指定恢复阶段强制退出，测试重启恢复                                |

## 必须保留的迁移与权限语义

- 修改相邻插件时的正确方式是只读参考，在本仓库迁移副本内适配；不改 `../pi-agent-profile`、`../pi-web-ui-server` 或全局 Pi。保留许可证、来源和相关原测试。
- 按 0.1.5 用户要求，Profile 四类能力 tools/skills/extensions/mcp 省略均表示不限制，显式 `[]` 表示无；项目信任门控仍独立生效。新建表单四类能力写出显式清单，不能把 null/非法字段悄悄转成放行。
- 保存与激活分开；会话 resume 使用已激活快照，源配置缺失/非法时 fail closed，不能自动退回“默认 Pi”扩大权限。private A→B→A、shared 延续及压缩归属必须保留。
- 扩展模块导入与 MCP 连接之前就完成选择；只在 UI 隐藏工具或仅过滤一次 schema 不足以隔离。选中 MCP/扩展的实际执行成功与未选资源不可达要同时测试，不能以禁用所有 custom tools 代替验证。
- SDK tools 白名单可能删除 custom registry；保留已选 custom 定义，再由 Profile 限制活动 schema、提示词和执行。Pi 1.2 的 Provider 上下文需通过公开接口适配，无法安装最终请求边界时拒绝运行。
- 浏览树节点不改变会话或磁盘；导航和 fork 必须使用 Pi 官方接口并重新绑定订阅。Git 的 `pi-desktop-*` 元数据是应用协议，不能假设旧 Web 插件的检查点已经自动兼容。
- Git 默认关闭；只在用户明确启用时初始化无仓库目录。父仓库子目录、暂存改动、子模块、嵌套仓库、特殊 index 标志和 filter/LFS 等不支持状态必须准确拒绝，不误初始化、不忽略错误、不触发用户 hooks。
- 恢复前处理脏缓冲、校验预览 revision 和终端未知状态。不要删除应用分支/ref、清空 journal、重写原 JSONL 正文或用 reset --hard/clean 消除冲突；按 `docs/RECOVERY.md` 保护备份并补偿。

## 当前限制与交付维护

当前没有外部 Pi 版本切换、自动更新、自定义 TUI、交互 MCP OAuth/`!command` 凭据解析、单独返回原开发分支按钮或完整丢失索引扫描向导。聊天区快照限最近 300 条消息，旧记录从树预览；大/二进制/无法可靠解码的文件只读；关闭终端后不恢复旧 shell 进程。空闲 Host 约束和样本性能不等价于无限并发或所有规模保证，SIGKILL 恢复也不等价于断电/磁盘损坏验证。

行为/发布变更后按实际范围更新 `docs/PROGRESS.md`、`docs/TEST_REPORT.md` 和 `log.md`；新增、移动或改变职责的源码文件同步更新本目录树。更新依赖/迁移范围时核对第三方声明并由 build 重新生成许可文本。发布时记录实际 exe 的大小、SHA-256、签名状态和安装测试，不能沿用旧 artifact 的成功结论。依赖、构建目录、安装包与原始日志保持忽略，不提交认证、用户会话、测试临时数据或全局配置。
