# 执行进度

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
