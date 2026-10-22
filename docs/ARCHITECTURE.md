# Architecture

Renderer → typed preload → validated Main services → one utilityProcess Pi Host per active conversation. Pi is the sole transcript and tree source. SQLite stores indexes, drafts, layout and operation journals, never model credentials or a parallel transcript.

The Pi adapter owns all SDK access. Attributed migrated Profile modules live inside that boundary and retain shared/private history, compaction ownership and final provider filtering. Resource selection happens before import/connection. Direct MCP calls use official Pi McpClient and the Pi tool pipeline; universal discovery gateways are excluded.

Canonical cwd leases serialize runs, saves, Profile transitions and Git recovery. Session write leases prevent two application Hosts from writing one JSONL. Host generations, sequence numbers and revisions reject stale events and requests. Runtime replacements rebind subscriptions.

Native entry IDs, parentIds and labels cross IPC in a flat transport to avoid deep structured-clone limits. The renderer rebuilds display relationships; no second transcript or session format is introduced. The chat snapshot contains the latest 300 messages. Idle Hosts are evicted above four; disposal waits for actual utility-process exit.

Git uses the migrated isolated-index / commit-tree / dedicated-branch mechanism. Restore is a journaled compensating workflow across disk, JSONL and SQLite. A durable source backup precedes any switch. An incomplete journal blocks further writes until verified compensation or recovery.

0.1.2 removes the standalone recovery UI. Normal open/write paths coalesce per-project reconciliation, then validate and compensate interrupted operations under the existing cwd lease. Dirty buffers, staged changes, external HEAD conflicts and missing real history still stop the operation; the conversation shows the concrete error and a retry action. Diagnostic journal APIs remain for evidence scripts and troubleshooting.

Legacy setup-only sessions are classified using conversation identity and the entire operation lineage, rather than requiring indexed and journal filenames to match. Automatic migration requires app-owned missing paths, a non-imported/non-forked conversation, no search history or run journal, no durable-session marker, and no Git version state. It syncs a backup before persisting a resumable replacement-file plan. Only successful restoration of the source policy commits the new index and compensates the old journals together in SQLite. Newly opened sessions carry a durable marker so later file deletion cannot be mistaken for this old bug.

Git common-dir mutation locks are short and nonblocking across linked worktrees. Busy operations reject rather than wait while holding a cwd lease. User hooks, fsmonitor and external Diff helpers are disabled per command. Repositories containing files with filter attributes (including LFS) fail closed for synchronization.

Electron contextIsolation=true, sandbox=true, nodeIntegration=false. Only explicitly registered IPC methods are exposed. All native code and arbitrary extension code remain outside the renderer. The application ships an app-owned Pi 1.2.0 runtime and does not install into global Pi.

Since 0.1.1, desktop-created sessions persist the native header under an exclusive writer lease before setup hooks run; reopening uses the public SessionManager API. This prevents SDK deferred setup entries from disappearing during pre-chat Host replacement. Missing indexed session files fail closed. Explicit legacy empty-session recovery keeps a durable original-journal backup and a resumable replacement-file plan.

Catalog reads import only the Profile loader, deduplicate concurrent queries and reuse an active project Host when possible. No resource authorization is cached: activation still rereads source definitions in the rebuilt Host. The renderer displays pending operations immediately and coalesces identical pending actions. Project/conversation selection checks prevent late responses from replacing a newer selection.
