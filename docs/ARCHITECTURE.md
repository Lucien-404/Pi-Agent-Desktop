# Architecture

Renderer → typed preload → validated Main services → one utilityProcess Pi Host per active conversation. Pi is the sole transcript and tree source. SQLite stores indexes, drafts, layout and operation journals, never model credentials or a parallel transcript.

The Pi adapter owns all SDK access. Attributed migrated Profile modules live inside that boundary and retain shared/private history, compaction ownership and final provider filtering. Resource selection happens before import/connection. Direct MCP calls use official Pi McpClient and the Pi tool pipeline; universal discovery gateways are excluded.

Canonical cwd leases serialize runs, saves, Profile transitions and Git recovery. Session write leases prevent two application Hosts from writing one JSONL. Host generations, sequence numbers and revisions reject stale events and requests. Runtime replacements rebind subscriptions.

Native entry IDs, parentIds and labels cross IPC in a flat transport to avoid deep structured-clone limits. The renderer rebuilds display relationships; no second transcript or session format is introduced. The chat snapshot contains the latest 300 messages. Idle Hosts are evicted above four; disposal waits for actual utility-process exit.

Git uses the migrated isolated-index / commit-tree / dedicated-branch mechanism. Restore is a journaled compensating workflow across disk, JSONL and SQLite. A durable source backup precedes any switch. An incomplete journal blocks further writes until verified compensation or recovery.

Git common-dir mutation locks are short and nonblocking across linked worktrees. Busy operations reject rather than wait while holding a cwd lease. User hooks, fsmonitor and external Diff helpers are disabled per command. Repositories containing files with filter attributes (including LFS) fail closed for synchronization.

Electron contextIsolation=true, sandbox=true, nodeIntegration=false. Only explicitly registered IPC methods are exposed. All native code and arbitrary extension code remain outside the renderer. The application ships an app-owned Pi 1.2.0 runtime and does not install into global Pi.
