# 恢复说明

SQLite 的 operation_journal 记录源会话、源叶子、源 Profile、Git 源分支和快照、目标 entry 与最后持久化阶段。文件与 JSONL 不是跨系统原子事务，使用可验证的备份和补偿。

操作顺序：校验 → 源备份可达 → 切换文件 → Pi 原生导航 → 按目标分支重建 Host / Profile → 追加完成元数据 → completed。

普通异常自动补偿。失败或强制退出留下未完成日志；下次启动同目录新写任务会被阻止。进入“恢复中心”，查看日志和备份后选择“恢复源状态”。恢复先保护当前实际文件，再创建恢复分支并恢复源会话位置/策略。重复恢复同一操作不会再次改写。

无法验证 Git HEAD、外部切分支、暂存区有改动、源 Profile 缺失/非法时会保留 recovery_required，不通过关闭同步清除错误。先修复明确的外部冲突或配置，再重试恢复。不要删除应用备份 ref 或原生会话文件。

应用检查点在 `refs/pi-desktop/checkpoints/<oid>`，分支在 `pi-desktop/...`。可用 `git for-each-ref refs/pi-desktop/` 和 `git log <oid>` 只读检查；应用不会自动清理。备份包含跟踪文件与允许的未跟踪文件；ignored 文件不受保护。

会话 JSONL 在应用数据目录 sessions 中，正文/树为唯一事实来源。导入会话校验 cwd。SQLite 保存索引、归档、草稿、布局、幂等回执和操作日志；启动时保存 state.sqlite.startup-backup。不要把 SQLite 缓存当作正文备份。

外部 Pi CLI 不遵守应用租约。应用在写操作前检查会话指纹；检测外部改写后拒绝发送，需停止外部编辑并重新打开。无法阻止应用外的任意程序或 shell 后台任务写入文件。
