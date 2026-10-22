# 执行进度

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
