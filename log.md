# 更新日志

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
