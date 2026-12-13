<p align="center">
  <img src="public/pi-app.png" width="80" alt="Pi Agent Desktop 图标">
</p>

<h1 align="center">Pi Agent Desktop</h1>

<p align="center">
  为 <a href="https://pi.dev/">Pi</a> 打造的 Windows 桌面工作区<br>
  在同一个窗口里和 Agent 对话、查看代码、运行测试。将 Pi 原生对话树与 Git 结合，回退对话时同步回退工作区文件。
</p>

<p align="center">
  <a href="#快速开始">快速开始</a> ·
  <a href="#对话树与-git-联动">对话树与 Git</a> ·
  <a href="#自定义-agent">自定义 Agent</a> ·
  <a href="docs/USAGE.md">使用指南</a> ·
  <a href="log.md">更新日志</a>
</p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/readme/workspace-dark.png">
  <source media="(prefers-color-scheme: light)" srcset="docs/readme/workspace-light.png">
  <img src="docs/readme/workspace-light.png" width="100%" alt="工作区，左侧是对话列表和文件树，中间讨论搜索逻辑，右侧显示 TypeScript 源码与 PowerShell 测试结果">
</picture>

<p align="center"><sub>Windows x64 · v0.1.17 · 内置 Pi SDK 1.2.0 · MIT</sub></p>

## 从对话到测试

比如，给笔记应用加一个搜索框。你可以一边和 Pi 讨论「只输入空格时应该返回什么」，一边打开 `search.ts` 核对实现，再在下方的终端运行测试。如果有用例失败，选中报错，点击终端栏的发送按钮，就能把它放进下一条消息的草稿。

- **对话**　按项目管理和搜索会话，展开查看工具调用及结果。Agent 工作时，可以追加指导或中断生成。
- **文件管理与预览**　在文件树里新建、重命名或定位文件，用 Monaco 多标签预览、编辑和比较代码。编辑后自动保存，遇到外部修改时保留草稿供你比较。
- **集成终端**　为同一项目打开多个 PowerShell 终端。隐藏面板后，已经启动的进程继续运行。

桌面端与 Pi CLI 共用原生会话。停止桌面端写入后，在同一项目目录运行 `pi --resume` 就能接着聊。回到桌面时，先结束 CLI 写入，再刷新会话。

## 对话树与 Git 联动

**将 Pi 原生的对话树与 Git 文件检查点结合，回退对话的同时，将工作区文件同步恢复到对应版本。** 开启 Git 文件同步后，每轮对话前后的文件状态都会被记录。选择有检查点的回合，核对预览并确认恢复，就能让对话上下文和代码一起回到当时，继续尝试另一条思路。

例如，标题搜索做好了，接下来试试拼音首字母，还是让标签也能命中？沿用 Pi 原生对话树，从同一轮对话分出两条路径，保留各分支的问答记录。点开任一节点可以预览当时的问题、回答和工具记录，**预览不会改变当前上下文或磁盘文件**。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/readme/tree-dark.png">
  <source media="(prefers-color-scheme: light)" srcset="docs/readme/tree.png">
  <img src="docs/readme/tree.png" width="100%" alt="Pi 原生对话树的可视化，标题搜索分出拼音和标签两条路径。当前位于空格测试这一轮，预览的是上一轮标签搜索">
</picture>

| 想做什么 | 在对话树中操作 |
| --- | --- |
| 从旧思路继续 | 选择「回到此轮之后」，或用「编辑问题重试」换个问法 |
| 把一个方案单独展开 | 选择「派生为新对话」，保留原对话 |
| 看两轮之间改了哪些代码 | 在有检查点的节点选择「设为 Diff 起点」，再到另一个节点打开「文件 Diff」 |
| 连同文件一起回到某一轮 | 在有检查点的节点点击「回到此轮之后」，核对预览，再确认「备份当前文件并恢复」 |

**Git 文件同步默认关闭。** 关闭时，回到旧回合只切换对话上下文。要记录文件版本，请在开始任务前点击底栏的「Git 同步关闭」，确认范围并启用。应用会切换到专属本地分支，在每轮前后保存检查点，不推进原开发分支，也不推送远端。

<details>
<summary>查看节点 Diff 和恢复预览</summary>

下图比较了检查点和磁盘上的 `src/search.ts`。右侧把标题和标签共用的匹配逻辑提取成了 `matches` 函数。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/readme/diff-dark.png">
  <source media="(prefers-color-scheme: light)" srcset="docs/readme/diff.png">
  <img src="docs/readme/diff.png" width="100%" alt="节点文件差异，左侧是检查点版本，右侧是磁盘上的重构版本">
</picture>

恢复前可以核对涉及的文件和改动行数。确认后，应用会先备份当前文件，再切换文件版本和对话上下文。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/readme/restore-dark.png">
  <source media="(prefers-color-scheme: light)" srcset="docs/readme/restore.png">
  <img src="docs/readme/restore.png" width="100%" alt="恢复预览显示一个文件有改动，可以取消或备份当前文件并恢复">
</picture>

已有 Git 仓库请打开仓库根目录。无仓库时，确认启用会初始化本地仓库。暂存区有改动、子模块、嵌套仓库或 LFS 等情况受限。关闭同步后仍停留在应用分支。详见 [Git 文件同步说明](docs/USAGE.md#git-文件同步)。

</details>

## 自定义 Agent

**让每个 Agent 只带上当前任务需要的能力与上下文。** 延续 Pi 极简的设计哲学，可以为每个 Agent 分别选择 Pi 内置工具、第三方插件、Skills 和 MCP 服务，减少无关能力描述对上下文的占用。

| 按 Agent 选择 | 随配置进入模型上下文的内容 |
| --- | --- |
| Pi 内置工具 | 所选工具的定义与使用说明 |
| 第三方插件（Extensions） | 所选插件提供的工具定义与提示词 |
| Skills | 所选技能的目录说明与按需加载的技能内容 |
| MCP 服务 | 所选服务提供的工具定义与说明 |

未选中的插件不会加载，未选中的 MCP 服务不会连接。工具定义、插件提示词和技能说明也按当前 Agent 的配置筛选，让无关能力在进入模型上下文前就被排除。执行时仍会校验权限。

例如，`developer` 可以使用编辑工具和测试相关技能，`reviewer` 只接收读取、搜索与审查相关的能力，逆向分析 Agent 则可以选择对应插件和 MCP 服务。每个 Agent 都有自己的能力组合。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/readme/agents.png">
  <source media="(prefers-color-scheme: light)" srcset="docs/readme/agents-light.png">
  <img src="docs/readme/agents-light.png" width="100%" alt="Agent 管理面板中选中了 reviewer，右侧展示全局作用域、私有历史和四项读取与搜索工具">
</picture>

还可以设置模型、思考强度和系统提示词，将配置保存在当前项目或全局复用。历史可选「共享任务」接续同一段对话，也可选「私有分区」使用独立的历史上下文。

「保存并校验」写入配置，点击「激活此 Agent」才应用到当前对话。新建配置的四类能力列表均为空。直接编辑 YAML 时，显式 `[]` 表示禁用该类能力，省略字段表示不限制。

配置以 Markdown 和 YAML 保存。可以直接参考 [只读审查 Agent 示例](docs/USAGE.md#只读审查示例)。使用第三方扩展或 Shell 工具前请确认来源可信，独立运行的 Pi Host 不提供操作系统级沙箱。

## 快速开始

需要 **Windows x64**，并确保系统能够运行 Git 和 PowerShell。应用自带 Pi SDK。

### 安装或从源码运行

已有安装包时，运行 `Pi Agent Desktop Setup 0.1.17.exe`。当前版本未签名，Windows 可能提示未知发布者。

从源码运行需要 Node.js ≥ 22.19 和 npm。在仓库根目录执行以下命令。

```powershell
npm ci
npm run dev
```

### 开始第一段对话

1. 桌面端默认读取 `~/.pi/agent` 中的模型和认证配置。首次使用 Pi 时，先按 [Pi 的使用说明](https://pi.dev/) 配置模型和凭据，再重新打开桌面应用。
2. 点击「新建项目」，填写名称并选择工作目录。需要 Git 联动时，选择仓库根目录。
3. 点击项目旁的 **＋** 新建对话，选择 Agent 和模型，发送第一条消息。也可以通过「同步 Pi 会话」找回这个目录下已有的对话。

没有模型凭据时，仍可管理文件、编辑代码和使用终端。文中截图均来自真实 Electron 窗口，使用临时项目和预先编写的离线示例对话。

## 开发与文档

```powershell
npm run typecheck
npm test
npm run build
npm run test:integration
```

桌面集成测试使用已构建的 `out/`。运行 `npm run package:win` 可在 `release/` 下生成 Windows 安装包。

[使用指南](docs/USAGE.md) · [架构设计](docs/ARCHITECTURE.md) · [兼容性](docs/COMPATIBILITY.md) · [恢复机制](docs/RECOVERY.md) · [验证报告](docs/TEST_REPORT.md) · [开发进度](docs/PROGRESS.md)

Pi Agent Desktop 是基于 Pi SDK 独立开发的非官方桌面应用，采用 [MIT 许可证](LICENSE)。Pi 标志、迁移插件和其他依赖的归属见 [第三方声明](THIRD_PARTY_NOTICES.md)。
