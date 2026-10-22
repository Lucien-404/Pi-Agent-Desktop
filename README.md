# Pi Agent Desktop 0.1.0

Windows x64 桌面工作区，使用真实 Pi 1.2.0 SDK。Electron Renderer 没有 Node 权限；模型请求、工具、原生会话树和扩展生命周期在独立 Pi Host 执行。

## 安装与启动

运行 release 中的 `Pi Agent Desktop Setup 0.1.0.exe`（未签名、按当前用户安装）。安装不要求修改全局 Pi。用户项目、Pi 认证和会话不会在卸载时自动删除。

首次启动选择工作目录，新建对话。默认读取 `~/.pi/agent` 的模型与认证；使用 Pi 原有登录/模型配置流程后重新打开桌面。可在设置中查看实际 agentDir 和运行时检测。没有可用凭据时仍能浏览项目、编辑文件和使用终端，但模型请求会报告认证错误。

`默认 Pi` 使用内置编码工具与已发现的技能，不自动执行全部 CLI 插件。自定义 Agent 的扩展与 MCP 必须显式选择，并信任相应项目。系统提示词、活动工具和会话位置可在底部生效配置中查看。

## 工作方式

- 左侧：最近项目、多对话、标题/用户摘要搜索、归档/恢复和按层加载的文件树。
- 中间：流式 Markdown、思考/工具详情、停止、Agent/模型/思考强度，及原生会话树。
- 右侧：Monaco 文件标签与 Diff，下方是真实 PowerShell PTY。隐藏面板不结束 shell。
- 点击树节点仅预览；“回到此轮之后”“编辑问题重试”才改变上下文。旧分支保留；派生使用 Pi Runtime fork。
- 对话栏可导入原生 Pi JSONL，先复制再打开，原文件不修改。项目路径失效时在设置中重新定位，再为具体会话明确绑定新 cwd；不会批量改写旧 header。
- Ctrl+N 新对话，Ctrl+P 打开文件，Ctrl+S 保存，Ctrl+B 左栏，Ctrl+Shift+P 命令面板，Ctrl+反引号终端。输入法组合输入期间 Enter 不发送。
- 未保存文件保留草稿。外部变化或重启恢复的草稿需要比较并选择，不能直接覆盖磁盘。

## Agent

Agent 管理中可新建 Markdown + YAML Profile，选择 tools/skills/extensions/mcp，修改提示词及其他 frontmatter。新配置四类能力均显式为 []，未选不授权。原配置省略 tools/skills 保留继承语义；省略 extensions/mcp 表示无。

保存与激活分开。切换会重建 Host，并保留首次激活前的模型/思考/工具基线。默认 shared 延续任务；private 按配置分区，A→B→未变 A 恢复 A。原始 transcript 不删除；模型视图过滤权限和历史。
保存新的合法定义不会悄悄扩大已打开会话的权限；恢复沿用已激活快照，显式再次激活才应用新定义。源配置缺失/非法时明确拒绝并等待处理。

扩展必须来自可发现的本地路径/manifest；MCP 仅连接选中的服务，并注册直接工具。通用 codemode/tool_search/deferred 网关不会注册。MCP 的交互 OAuth 和 `!command` 凭据解析暂不支持；使用环境变量或现有 headers。自定义 TUI 组件不支持，select/confirm/input/notify 可桥接。允许的扩展与 shell 具有其运行权限，Host 不是操作系统沙箱。

## Git 文件同步

默认关闭。启用前界面确认范围：应用专属 `pi-desktop/...` 分支和 `refs/pi-desktop/checkpoints/...`，独立 index + commit-tree；不运行提交 hooks，不推进已有开发分支，不推送远端。

仅支持项目等于仓库根。暂存改动、子模块、嵌套仓库、进行中的合并、特殊 index 标志及具有 filter 属性的文件（含 LFS）会拒绝。无仓库时仅在明确启用后初始化。ignored 文件不进入快照，也不强制覆盖。切换真实文件前必须处理未保存编辑并关闭状态未知的终端。所有 Git 操作禁用用户 hooks/fsmonitor；Diff 不运行外部 helper。

初始、轮前、轮后和中断检查点来自实际 Git 对象。未完成恢复会阻断写任务，恢复中心可以回到有备份的源状态。参见 [恢复说明](docs/RECOVERY.md)。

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
