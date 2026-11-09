import { dialog, shell, clipboard } from "electron";
import { viewProfileSource } from "./profile-source";
import { existsSync } from "node:fs";
import {
  stat,
  lstat,
  realpath,
  mkdir,
  readFile,
  rename,
  copyFile,
  open,
  link,
  unlink,
} from "node:fs/promises";
import { homedir } from "node:os";
import {
  join,
  resolve,
  relative,
  isAbsolute,
  basename,
  dirname,
} from "node:path";
import { randomUUID } from "node:crypto";
import { promisify } from "node:util";
import { execFile } from "node:child_process";
import { Storage } from "./storage";
import { LegacySessions } from "./session-repair";
import { Coordinator, canonicalPath } from "./coordinator";
import { HostClient } from "./host";
import { ResourceMetrics } from "./metrics";
import { Terminals } from "./terminals";
import {
  FileWatchers,
  readProjectFile,
  saveProjectFile,
  listFiles,
  safePath,
  hash,
  createProjectEntry,
  renameProjectEntry,
} from "./files";
import {
  AppError,
  type DesktopEvent,
  type DesktopRequest,
  type Conversation,
  type Snapshot,
  type Checkpoint,
  type Entry,
  type RawNode,
  type Journal,
  type ProfileItem,
  type Resources,
} from "../../../packages/contracts";
import { branchProfile } from "../../../packages/contracts";
import {
  enableGit,
  checkpointGit,
  switchFiles,
  rollbackFiles,
  diskRevision,
  previewDiff,
  inspectGit,
  diffFiles,
  git,
  verifyOid,
  type GitState,
} from "../../../packages/git-checkpoints";

const entries = (tree: RawNode[]): Entry[] =>
  tree.flatMap((n) => [n.entry, ...entries(n.children)]);
const fileAccessError = (error: unknown): never => {
  const code = (error as NodeJS.ErrnoException).code;
  if (code === "ENOENT" || code === "ENOTDIR")
    throw new AppError("FILE_MISSING", "文件或项目目录已不存在。");
  throw error;
};
type Catalog = { profiles: ProfileItem[]; resources: Resources };
type HostCatalog = Catalog & {
  globalDir: string;
  projectDir: string | null;
  definitions: Pick<ProfileItem, "name" | "filePath" | "source">[];
  draft?: { name?: string; errors: string[] };
};

async function profileVersion(path: string) {
  try {
    if (!(await lstat(path)).isFile())
      throw new AppError("CAPABILITY_DENIED", "只能保存普通 Agent 配置文件");
    return hash(await readFile(path));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return "";
    throw error;
  }
}
export class Workspace {
  private metrics = new ResourceMetrics();
  readonly coordinator = new Coordinator();
  readonly terminals: Terminals;
  private watchers = new FileWatchers();
  private hosts = new Map<string, HostClient>();
  private catalogs = new Map<string, Promise<Catalog>>();
  private opening = new Map<string, Promise<HostClient>>();
  private deleting = new Set<string>();
  private closing = false;
  private defaultsApplied = new Set<string>();
  readonly agentDir =
    process.env.PI_DESKTOP_AGENT_DIR || join(homedir(), ".pi", "agent");
  readonly offline = process.env.PI_DESKTOP_OFFLINE === "1";
  private runs = new Map<string, Promise<void>>();
  private requests = new Map<string, Promise<unknown>>();
  private fileSaves = new Set<Promise<unknown>>();
  private profileSaving = false;
  private preparing = new Map<string, Promise<void>>();
  private syncing = new Map<string, Promise<void>>();
  private scanned = new Set<string>();
  private starting = new Set<string>();
  private legacy: LegacySessions;
  constructor(
    readonly store: Storage,
    private emit: (event: DesktopEvent) => void,
  ) {
    this.terminals = new Terminals(emit);
    this.legacy = new LegacySessions(store);
  }
  get runningCount() {
    return this.runs.size;
  }
  private async assertWrite(projectId: string) {
    if (this.closing) throw new Error("应用正在退出");
    await this.prepareProject(projectId);
    const journal = this.store
      .journals()
      .find(
        (j) => j.projectId === projectId && !this.runs.has(j.conversationId),
      );
    if (journal)
      throw new AppError(
        "RECOVERY_REQUIRED",
        "上次操作尚未完成，请处理当前错误后重试打开对话。",
        journal.id,
      );
  }
  private async prepareProject(projectId: string) {
    const pending = this.preparing.get(projectId);
    if (pending) return pending;
    const work = (async () => {
      for (const journal of this.store
        .journals()
        .filter(
          (j) => j.projectId === projectId && !this.runs.has(j.conversationId),
        ))
        await this.compensate(journal.id);
    })();
    this.preparing.set(projectId, work);
    try {
      await work;
    } finally {
      this.preparing.delete(projectId);
    }
  }
  private editorDrafts(projectId: string) {
    return this.store.settings<Record<string, string>>("buffers:" + projectId);
  }
  private assertClean(projectId: string, keepEditorDrafts = false) {
    if (!keepEditorDrafts && Object.keys(this.editorDrafts(projectId)).length)
      throw new AppError(
        "UNSAVED_BUFFERS",
        "存在未保存文件，请先保存或明确放弃草稿。",
      );
    if (this.terminals.active(projectId))
      throw new AppError(
        "PROJECT_BUSY",
        "终端命令状态未知，请先关闭此项目终端再切换文件版本。",
      );
  }
  private state(projectId: string) {
    return this.store.settings<GitState>("git:" + projectId);
  }
  private saveState(projectId: string, state: GitState) {
    this.store.saveSettings("git:" + projectId, state);
  }
  private catalog(projectId: string): Promise<Catalog> {
    const pending = this.catalogs.get(projectId);
    if (pending) return pending;
    const query = this.readCatalog(projectId)
      .then(({ profiles, resources }) => ({ profiles, resources }))
      .finally(() => {
        this.catalogs.delete(projectId);
      });
    this.catalogs.set(projectId, query);
    return query;
  }
  private async readCatalog(
    projectId: string,
    content?: string,
  ): Promise<HostCatalog> {
    const project = this.store.project(projectId);
    const active = this.store
      .conversations(projectId)
      .map((c) => this.hosts.get(c.id))
      .find((host) => !!host);
    const host =
      active ??
      new HostClient(
        "catalog",
        projectId,
        this.agentDir,
        () => {},
        () => {},
      );
    try {
      return await host.call<HostCatalog>("catalog", {
        cwd: project.path,
        agentDir: this.agentDir,
        trusted: project.trusted,
        content,
      });
    } finally {
      if (!active) await host.close();
    }
  }
  private async saveProfile(
    projectId: string,
    path: string,
    content: string,
    expectedVersion: string,
    requestedScope?: ProfileItem["source"],
  ) {
    const project = this.store.project(projectId);
    await this.assertWrite(projectId);
    return this.coordinator.run(project.path, "保存 Agent 配置", async () => {
      const catalog = await this.readCatalog(projectId, content);
      const existing = isAbsolute(path)
        ? catalog.profiles.find((item) => item.filePath === path)
        : undefined;
      if (isAbsolute(path) && !existing)
        throw new AppError("CAPABILITY_DENIED", "只能保存发现的配置文件");
      const scope = requestedScope ?? existing?.source ?? "project";
      const moving = existing && existing.source !== scope;
      const projectDir =
        catalog.projectDir ?? join(project.path, ".pi", "profiles");
      const directory = scope === "user" ? catalog.globalDir : projectDir;
      const owner = (source: ProfileItem["source"]) =>
        source === "user" ? this.agentDir : dirname(dirname(projectDir));
      const draft = catalog.draft;
      if (moving && (!draft?.name || draft.errors.length))
        throw new AppError(
          "PROFILE_INVALID",
          "请先修复配置再切换作用域：" + (draft?.errors.join("；") ?? ""),
        );
      const fileName =
        moving && draft?.name ? draft.name + ".md" : basename(path);
      if (
        (!existing || moving) &&
        ((!existing && fileName !== path) ||
          !/^[\w\u4e00-\u9fff.-]+\.md$/.test(fileName) ||
          /^(con|prn|aux|nul|com[1-9]|lpt[1-9])\./i.test(fileName))
      )
        throw new AppError("INVALID_NAME", "配置文件名非法");
      const destination =
        existing && !moving ? path : join(directory, fileName);
      if ((!existing || moving) && draft?.name) {
        const name = draft.name;
        if (
          catalog.definitions.some(
            (item) =>
              item.filePath !== existing?.filePath &&
              !(expectedVersion && !moving && item.filePath === destination) &&
              item.name === name &&
              (item.source === scope || scope === "user"),
          )
        )
          throw new AppError("FILE_EXISTS", "已有同名 Agent，请先更改名称。");
      }

      const owners = new Set([owner(scope), owner(existing?.source ?? scope)]);
      const locked = new Set([canonicalPath(project.path)]);
      const releases: (() => void)[] = [];
      try {
        for (const root of owners) {
          if (root === this.agentDir) await mkdir(root, { recursive: true });
          const key = canonicalPath(root);
          if (locked.has(key)) continue;
          releases.push(this.coordinator.acquire(root, "保存 Agent 配置"));
          locked.add(key);
        }
        const source = existing
          ? await safePath(
              owner(existing.source),
              relative(owner(existing.source), path),
            )
          : undefined;
        const target =
          existing && !moving
            ? source!
            : await safePath(owner(scope), relative(owner(scope), destination));
        const assertVersion = async () => {
          const version = await profileVersion(source ?? target);
          if (!source && !expectedVersion && version)
            throw new AppError(
              "FILE_EXISTS",
              "目标配置文件已存在，请更改名称。",
            );
          if (version !== expectedVersion)
            throw new AppError("FILE_CHANGED", "配置被外部修改，请重新读取");
          this.assertProfileFilesClean(projectId, [
            target,
            ...(source ? [source] : []),
          ]);
        };
        await assertVersion();
        await mkdir(dirname(target), { recursive: true });
        const temporary = target + "." + randomUUID() + ".tmp";
        const handle = await open(temporary, "wx");
        try {
          try {
            await handle.writeFile(content);
            await handle.sync();
          } finally {
            await handle.close();
          }
          await assertVersion();
          if (!moving && expectedVersion) {
            await rename(temporary, target);
          } else {
            await link(temporary, target).catch(
              (error: NodeJS.ErrnoException) => {
                if (error.code === "EEXIST")
                  throw new AppError(
                    "FILE_EXISTS",
                    "目标配置文件已存在，请更改名称。",
                  );
                throw error;
              },
            );
            if (source) {
              try {
                await assertVersion();
                await unlink(source);
              } catch (error) {
                // Keep the source if removal fails. Remove only our own publication.
                if ((await profileVersion(target)) === hash(content))
                  await unlink(target);
                throw error;
              }
            }
          }
        } finally {
          await unlink(temporary).catch((error: NodeJS.ErrnoException) => {
            if (error.code !== "ENOENT") throw error;
          });
        }
      } finally {
        for (const release of releases.reverse()) release();
      }
      const updated = await this.readCatalog(projectId);
      const saved = updated.profiles.find(
        (item) => item.filePath === destination,
      );
      return {
        profiles: updated.profiles,
        resources: updated.resources,
        saved,
      };
    });
  }
  private assertProfileFilesClean(projectId: string, paths: string[]) {
    const pathKey = (path: string) =>
      process.platform === "win32" ? path.toLowerCase() : path;
    const keys = paths.map(pathKey);
    for (const project of this.store.projects()) {
      if (!existsSync(project.path)) continue;
      const root = canonicalPath(project.path);
      if (
        Object.keys(this.editorDrafts(project.id)).some((draft) =>
          keys.includes(pathKey(resolve(root, draft))),
        )
      )
        throw new AppError(
          "UNSAVED_BUFFERS",
          "Agent 配置有未保存的文件草稿，请先处理。",
        );
      if (project.id === projectId) continue;
      if (
        keys.some((key) => {
          const rel = relative(root, key);
          return (
            !isAbsolute(rel) &&
            rel !== ".." &&
            !rel.startsWith("../") &&
            !rel.startsWith("..\\")
          );
        }) &&
        this.store
          .journals()
          .some((journal) => journal.projectId === project.id)
      )
        throw new AppError(
          "RECOVERY_REQUIRED",
          "配置所在项目有未完成的恢复操作。",
        );
    }
  }
  private async getHost(
    id: string,
    overrides: Record<string, unknown> = {},
  ): Promise<HostClient> {
    await this.syncing.get(this.store.conversation(id).projectId);
    if (this.deleting.has(id))
      throw new AppError("PROJECT_BUSY", "对话正在删除");
    const existing = this.hosts.get(id);
    if (existing) return existing;
    const pending = this.opening.get(id);
    if (pending) return pending;
    const promise = (async () => {
      const c = this.store.conversation(id),
        p = this.store.project(c.projectId);
      if (!(await stat(p.path)).isDirectory())
        throw new Error("项目目录失效，请重新定位");
      const host = new HostClient(
        id,
        c.projectId,
        this.agentDir,
        (event) => {
          if (event.type === "snapshot") {
            const snapshot = event.payload as Snapshot;
            host.snapshot = snapshot;
            if (this.runs.has(id) && snapshot.state === "idle")
              event = { ...event, payload: { ...snapshot, state: "running" } };
          }
          this.emit(event);
        },
        () => {
          if (this.hosts.get(id) === host) this.hosts.delete(id);
        },
      );
      try {
        const repair =
          typeof overrides.sessionFile === "string" &&
          existsSync(overrides.sessionFile)
            ? undefined
            : await this.legacy.prepare(c);
        const epoch =
          (this.store.settings<{ epoch?: number }>("host-epoch:" + id).epoch ??
            0) + 1;
        this.store.saveSettings("host-epoch:" + id, { epoch });
        const sessionFile = c.sessionFile || undefined;
        const applyDefaults =
          !this.defaultsApplied.has(id) &&
          !repair &&
          !Object.keys(overrides).length;
        const defaultAgent = applyDefaults
          ? this.store.settings<{
              defaultAgent?: { name: string | null } | null;
            }>().defaultAgent
          : undefined;
        if (defaultAgent?.name) {
          const catalog = await this.catalog(c.projectId);
          if (
            !catalog.profiles.some(
              (profile) =>
                profile.name === defaultAgent.name && !profile.errors.length,
            )
          )
            throw new AppError(
              "PROFILE_INVALID",
              "默认 Agent 不存在或配置非法，请在聊天菜单清除默认 Agent 或修复配置后重试。",
            );
        }
        const snapshot = await host.initialize({
          initialRevision: epoch * 1_000_000_000,
          allowCwdOverride: c.boundCwd === p.path,
          cwd: p.path,
          agentDir: this.agentDir,
          dataDir: this.store.directory,
          sessionFile,
          profile: c.imported ? null : c.profile,
          overrideProfile: !sessionFile || c.imported === true,
          trusted: p.trusted,
          offline: this.offline,
          ...(defaultAgent
            ? { profile: defaultAgent.name, overrideProfile: true }
            : {}),
          ...(applyDefaults ? { defaultModel: this.defaultModel() } : {}),
          ...(repair
            ? {
                sessionFile: repair.file,
                createEmptySession: true,
                overrideProfile: true,
                profile: repair.profile,
                model: repair.model,
                thinking: repair.thinking,
              }
            : {}),
          ...overrides,
        });
        if (this.deleting.has(id))
          throw new AppError("PROJECT_BUSY", "对话正在删除");
        if (repair) this.legacy.complete(c, snapshot, repair);
        else this.legacy.adoptRestored(c, snapshot);
        this.store.saveConversation({
          ...c,
          sessionFile: snapshot.sessionFile,
          sessionId: snapshot.sessionId,
          profile: snapshot.profile,
          imported: false,
          sessionDurable: true,
        });
        this.hosts.set(id, host);
        this.defaultsApplied.add(id);
        this.emit({
          protocolVersion: 1,
          type: "snapshot",
          conversationId: id,
          projectId: c.projectId,
          payload: snapshot,
        });
        this.watchers.ensure(p.id, p.path, (filename) =>
          this.emit({
            protocolVersion: 1,
            type: "fileChanged",
            projectId: p.id,
            payload: { path: filename },
          }),
        );
        for (const [otherId, other] of this.hosts) {
          if (this.hosts.size <= 4) break;
          if (
            otherId !== id &&
            !this.runs.has(otherId) &&
            other.snapshot?.state === "idle"
          ) {
            this.hosts.delete(otherId);
            await other.close();
          }
        }
        return host;
      } catch (e) {
        await host.close();
        throw e;
      }
    })();
    this.opening.set(id, promise);
    try {
      return await promise;
    } finally {
      this.opening.delete(id);
    }
  }
  private async closeHost(id: string) {
    const host = this.hosts.get(id);
    this.hosts.delete(id);
    await host?.close();
  }
  private async syncSessions(projectId: string) {
    if (this.closing) return;
    const pending = this.syncing.get(projectId);
    if (pending) return pending;
    const work = (async () => {
      const project = this.store.project(projectId);
      if (!existsSync(project.path)) return;
      const active = this.store
        .conversations(projectId)
        .map((c) => this.hosts.get(c.id))
        .find(Boolean);
      const host =
        active ??
        new HostClient(
          "sessions",
          projectId,
          this.agentDir,
          () => {},
          () => {},
        );
      try {
        const catalog = await host.call<{
          directory: string;
          sessions: {
            path: string;
            id: string;
            cwd: string;
            name?: string;
            firstMessage: string;
            allMessagesText: string;
            modified: string;
          }[];
        }>("sessions.list", { cwd: project.path, agentDir: this.agentDir });
        // Keep legacy originals as backups. A crash before the index commit leaves
        // two byte-identical copies, reconciled by session identity on the next scan.
        if (
          !this.coordinator.busy(project.path) &&
          !this.store.journals().some((j) => j.projectId === projectId)
        ) {
          const release = this.coordinator.acquire(
            project.path,
            "同步原生会话",
          );
          try {
            for (const c of this.store.conversations(projectId)) {
              if (
                !c.sessionFile ||
                !existsSync(c.sessionFile) ||
                this.opening.has(c.id)
              )
                continue;
              const legacyRoot = join(this.store.directory, "sessions");
              const rel = relative(legacyRoot, c.sessionFile);
              if (rel.startsWith("..") || isAbsolute(rel)) continue;
              await this.closeHost(c.id);
              const bytes = await readFile(c.sessionFile);
              const target = join(catalog.directory, basename(c.sessionFile));
              if (existsSync(target)) {
                if (!(await readFile(target)).equals(bytes))
                  throw new AppError(
                    "SESSION_BUSY",
                    "原生会话目录存在不同内容的同名文件，已保留两份历史，请先处理冲突。",
                  );
              } else {
                const temporary = target + "." + randomUUID() + ".tmp";
                const file = await open(temporary, "wx");
                try {
                  await file.writeFile(bytes);
                  await file.sync();
                } finally {
                  await file.close();
                }
                try {
                  if (!(await readFile(c.sessionFile)).equals(bytes))
                    throw new AppError(
                      "SESSION_BUSY",
                      "同步期间原会话发生变化，请停止外部写入后重试。",
                    );
                  // Exclusive publication exposes only a fully written JSONL.
                  await link(temporary, target);
                } finally {
                  await unlink(temporary);
                }
              }
              if (!(await readFile(c.sessionFile)).equals(bytes))
                throw new AppError(
                  "SESSION_BUSY",
                  "同步期间原会话发生变化，请停止外部写入后重试。",
                );
              this.store.saveConversation({
                ...this.store.conversation(c.id),
                sessionFile: target,
              });
            }
          } finally {
            release();
          }
        }
        const known = this.store.conversations(projectId, true);
        for (const session of catalog.sessions) {
          if (
            !session.cwd ||
            !existsSync(session.cwd) ||
            canonicalPath(session.cwd) !== canonicalPath(project.path)
          )
            continue;
          const indexed = known.find(
            (c) => c.sessionId === session.id || c.sessionFile === session.path,
          );
          if (indexed) {
            if (
              !indexed.deletedAt &&
              indexed.sessionFile === session.path &&
              !this.runs.has(indexed.id)
            )
              this.store.saveConversation({
                ...indexed,
                searchText: session.allMessagesText.slice(-8000),
              });
            continue;
          }
          this.store.saveConversation({
            id: randomUUID(),
            projectId,
            title:
              session.name || session.firstMessage.slice(0, 45) || "Pi 会话",
            sessionId: session.id,
            sessionFile: session.path,
            sessionDurable: true,
            archived: false,
            draft: "",
            profile: null,
            updatedAt: new Date(session.modified).getTime(),
            searchText: session.allMessagesText.slice(-8000),
          });
        }
        this.scanned.add(projectId);
      } finally {
        if (!active) await host.close();
      }
    })();
    this.syncing.set(projectId, work);
    try {
      await work;
    } finally {
      this.syncing.delete(projectId);
    }
  }
  private async checkpoint(
    id: string,
    phase: Checkpoint["phase"],
    anchor?: string | null,
    oid?: string,
  ) {
    const c = this.store.conversation(id),
      state = this.state(c.projectId);
    if (!state.enabled) return;
    const host = await this.getHost(id);
    const pointOid = oid ?? (await checkpointGit(state));
    state.head = pointOid;
    this.saveState(c.projectId, state);
    const snapshot = await host.refresh();
    const point: Checkpoint = {
      version: 1,
      id: randomUUID(),
      anchor: anchor === undefined ? snapshot.leafId : anchor,
      phase,
      oid: pointOid,
      branch: state.branch!,
      complete: phase !== "interrupted",
      conversationId: id,
    };
    host.snapshot = await host.call<Snapshot>("append", {
      type: "pi-desktop-git-point",
      data: point,
    });
    return point;
  }
  private point(snapshot: Snapshot, entryId: string, before: boolean) {
    const all = entries(snapshot.tree);
    const byId = new Map(all.map((e) => [e.id, e]));
    let entry = byId.get(entryId);
    if (!entry) throw new AppError("CHECKPOINT_MISSING", "节点不存在");
    if (before) {
      const match = snapshot.checkpoints.findLast(
        (p) => p.anchor === entryId && p.phase === "before",
      );
      if (match) return match;
      entry = entry.parentId ? byId.get(entry.parentId) : undefined;
    }
    for (let attempts = 0; attempts < 100 && entry; attempts++) {
      if (
        entry.type === "custom" &&
        entry.customType === "pi-desktop-git-point"
      ) {
        const point = entry.data as Checkpoint;
        if (point.complete) return point;
      }
      const point = snapshot.checkpoints.findLast(
        (p) => p.anchor === entry!.id && p.complete && p.phase !== "before",
      );
      if (point) return point;
      if (
        ["message", "compaction", "branch_summary", "custom_message"].includes(
          entry.type,
        )
      )
        break;
      entry = entry.parentId ? byId.get(entry.parentId) : undefined;
    }
    if (before && !entry) {
      const initial = snapshot.checkpoints.find(
        (p) => p.phase === "initial" && p.anchor === null,
      );
      if (initial) return initial;
    }
    throw new AppError(
      "CHECKPOINT_MISSING",
      "该位置没有可验证的文件检查点，不能推测启用同步前的文件版本。",
    );
  }
  private revision(snapshot: Snapshot, expected: unknown) {
    if (expected !== undefined && snapshot.revision !== expected)
      throw new AppError("STALE_REVISION", "对话已变化，请刷新后重试");
  }
  private defaultModel() {
    return (
      this.store.settings<{
        defaultModel?: { provider: string; id: string } | null;
      }>().defaultModel ?? undefined
    );
  }
  private async replaceProfile(
    id: string,
    name: string | null,
    expected: unknown,
  ) {
    const c = this.store.conversation(id),
      p = this.store.project(c.projectId);
    await this.assertWrite(p.id);
    return this.coordinator.run(p.path, "切换 Agent", async () => {
      const host = await this.getHost(id);
      const source = await host.refresh();
      this.revision(source, expected);
      // Reject unavailable capabilities before disposing the current writer.
      // The new Host still rereads and validates everything before activation.
      await host.call("profile.preflight", {
        cwd: p.path,
        agentDir: this.agentDir,
        trusted: p.trusted,
        name,
      });
      const journal: Journal = {
        id: randomUUID(),
        projectId: p.id,
        conversationId: id,
        type: "profile",
        phase: "created",
        payload: {
          sourceLeaf: source.leafId,
          sourceProfile: source.profile,
          targetProfile: name,
          sourceFile: source.sessionFile,
          sourceModel: source.model,
          sourceThinking: source.thinking,
          sourceDurable: true,
        },
      };
      this.store.journal(journal);
      await this.closeHost(id);
      try {
        const next = await this.getHost(id, {
          overrideProfile: true,
          profile: name,
          model: source.model,
          thinking: source.thinking,
          defaultModel: name ? this.defaultModel() : undefined,
        });
        const result = await next.refresh();
        if (result.profile !== name)
          throw new AppError("PROFILE_INVALID", "生效身份与目标不一致");
        this.store.saveConversation({
          ...this.store.conversation(id),
          profile: name,
        });
        journal.phase = "completed";
        this.store.journal(journal);
        return result;
      } catch (e) {
        journal.payload.targetError = String(e);
        await this.closeHost(id);
        try {
          await this.getHost(id, {
            leafOverride: source.leafId,
            overrideProfile: true,
            profile: source.profile,
            model: source.model,
            thinking: source.thinking,
          });
          journal.phase = "rolled_back";
        } catch (rollback) {
          journal.phase = "recovery_required";
          journal.error = String(rollback);
        }
        this.store.journal(journal);
        throw e;
      }
    });
  }
  private async navigate(
    id: string,
    entryId: string,
    expected: unknown,
    disk?: string,
    before = false,
  ) {
    const c = this.store.conversation(id),
      p = this.store.project(c.projectId);
    await this.assertWrite(p.id);
    return this.coordinator.run(p.path, "切换对话位置", async () => {
      const host = await this.getHost(id);
      const source = await host.refresh();
      this.revision(source, expected);
      if (source.state !== "idle")
        throw new AppError("SESSION_BUSY", "会话还未结束");
      const state = this.state(p.id);
      let point: Checkpoint | undefined;
      if (state.enabled) {
        this.assertClean(p.id);
        if (!disk)
          throw new AppError(
            "RESTORE_CONFLICT",
            "Git 同步已启用，请先预览文件恢复",
          );
        if ((await diskRevision(p.path)) !== disk)
          throw new AppError(
            "RESTORE_CONFLICT",
            "预览后文件发生变化，请重新预览",
          );
        point = this.point(source, entryId, before);
      }
      const all = entries(source.tree),
        byId = new Map(all.map((e) => [e.id, e]));
      const target = byId.get(entryId);
      if (!target) throw new Error("节点不存在");
      const path: Entry[] = [];
      let node: Entry | undefined =
        before && target.message?.role === "user"
          ? target.parentId
            ? byId.get(target.parentId)
            : undefined
          : target;
      while (node) {
        path.unshift(node);
        node = node.parentId ? byId.get(node.parentId) : undefined;
      }
      const targetProfile = branchProfile(path);
      const catalog = await this.catalog(p.id);
      let snapshotProfileValid = false;
      if (targetProfile && point) {
        const boundary = path.findLast(
          (e) => e.type === "custom" && e.customType === "agent-profile-state",
        );
        const file = (
          boundary?.data as { profile?: { filePath?: string } } | undefined
        )?.profile?.filePath;
        if (file) {
          const rel = relative(p.path, file);
          if (!isAbsolute(rel) && !rel.startsWith("..")) {
            await verifyOid(p.path, point.oid);
            const content = await git(p.path, [
              "show",
              `${point.oid}:${rel.replace(/\\/g, "/")}`,
            ]);
            const validator = new HostClient(
              "validation",
              p.id,
              this.agentDir,
              () => {},
              () => {},
            );
            try {
              const result = await validator.call<{
                profile?: { name: string };
                errors: string[];
              }>("profile.validate", { content, path: file });
              if (
                result.errors.length ||
                result.profile?.name !== targetProfile
              )
                throw new AppError(
                  "PROFILE_INVALID",
                  "目标快照中的 Agent 配置非法：" + result.errors.join("；"),
                );
              snapshotProfileValid = true;
            } finally {
              await validator.close();
            }
          }
        }
      }
      if (
        targetProfile &&
        !snapshotProfileValid &&
        !catalog.profiles.some(
          (a) => a.name === targetProfile && !a.errors.length,
        )
      )
        throw new AppError("PROFILE_INVALID", "目标分支 Agent 配置缺失或非法");
      const journal: Journal = {
        id: randomUUID(),
        projectId: p.id,
        conversationId: id,
        type: "restore",
        phase: "validated",
        payload: {
          sourceLeaf: source.leafId,
          sourceFile: source.sessionFile,
          sourceProfile: source.profile,
          sourceState: state,
          targetEntry: entryId,
          targetOid: point?.oid,
          sourceModel: source.model,
          sourceThinking: source.thinking,
        },
      };
      this.store.journal(journal);
      let current = state;
      try {
        if (state.enabled) {
          const backup = await checkpointGit(state);
          state.head = backup;
          this.saveState(p.id, state);
          journal.payload.sourceState = { ...state };
          journal.payload.backupOid = backup;
          journal.phase = "backup_durable";
          this.store.journal(journal);
          this.inject("backup_durable");
          current = await switchFiles(state, point!.oid);
          this.saveState(p.id, current);
          journal.phase = "files_switched";
          this.store.journal(journal);
          this.inject("files_switched");
        }
        const navigation = await host.call<{
          cancelled: boolean;
          editorText?: string;
          snapshot: Snapshot;
        }>("navigate", { entryId });
        if (navigation.cancelled)
          throw new AppError("OPERATION_CANCELLED", "扩展取消了导航");
        journal.phase = "session_switched";
        this.store.journal(journal);
        this.inject("session_switched");
        await this.closeHost(id);
        const fresh = await this.getHost(id, {
          model: source.model,
          thinking: source.thinking,
        });
        if ((await fresh.refresh()).profile !== targetProfile)
          throw new AppError("PROFILE_INVALID", "目标 Profile 恢复失败");
        if (current.enabled) {
          await this.checkpoint(id, "after", undefined, point!.oid);
        }
        await fresh.call("append", {
          type: "pi-desktop-operation",
          data: { version: 1, operationId: journal.id, status: "committed" },
        });
        journal.phase = "metadata_committed";
        this.store.journal(journal);
        this.inject("metadata_committed");
        journal.phase = "completed";
        this.store.journal(journal);
        if (current.enabled)
          this.store.saveSettings("active-files:" + p.id, {
            conversationId: id,
          });
        return {
          snapshot: await fresh.refresh(),
          editorText: navigation.editorText,
        };
      } catch (e) {
        journal.error = String(e);
        journal.phase = "compensating";
        this.store.journal(journal);
        try {
          await this.closeHost(id);
          if (state.enabled) {
            await rollbackFiles(current, state);
            this.saveState(p.id, state);
          }
          await this.getHost(id, {
            leafOverride: source.leafId,
            overrideProfile: true,
            profile: source.profile,
            model: source.model,
            thinking: source.thinking,
          });
          journal.phase = "rolled_back";
        } catch (rollback) {
          journal.phase = "recovery_required";
          journal.error += "\n补偿失败：" + String(rollback);
        }
        this.store.journal(journal);
        throw e;
      }
    });
  }
  private inject(phase: string) {
    if (this.offline && process.env.PI_DESKTOP_FAIL_PHASE === phase)
      throw new Error("TEST_FAILURE_" + phase);
    if (this.offline && process.env.PI_DESKTOP_CRASH_PHASE === phase)
      process.kill(process.pid, "SIGKILL");
  }
  invoke(request: DesktopRequest): Promise<unknown> {
    const existing = this.requests.get(request.requestId);
    if (existing) return existing;
    const persisted = this.store.settings<
      Record<
        string,
        {
          method: string;
          conversationId?: string;
          result?: unknown;
          editorText?: string;
        }
      >
    >("request-results");
    const receipt = persisted[request.requestId];
    if (receipt) {
      if (receipt.method !== request.method)
        return Promise.reject(
          new AppError("STALE_REVISION", "请求编号已用于其他操作"),
        );
      if (receipt.conversationId)
        return this.getHost(receipt.conversationId).then(async (host) => {
          const snapshot = await host.refresh();
          return receipt.method === "conversations.create"
            ? {
                conversation: this.store.conversation(receipt.conversationId!),
                snapshot,
              }
            : receipt.method === "git.restore"
              ? { snapshot, editorText: receipt.editorText }
              : snapshot;
        });
      return Promise.resolve(receipt.result);
    }
    const promise = this.dispatch(request).then((result) => {
      if (
        [
          "chat.send",
          "chat.steer",
          "tree.fork",
          "git.restore",
          "profiles.activate",
          "conversations.create",
        ].includes(request.method)
      ) {
        const record: {
          method: string;
          conversationId?: string;
          result?: unknown;
          editorText?: string;
        } = { method: request.method };
        if (request.method === "conversations.create")
          record.conversationId = (
            result as { conversation: Conversation }
          ).conversation.id;
        else if (
          request.method === "profiles.activate" ||
          request.method === "git.restore"
        ) {
          record.conversationId = String(request.params.conversationId);
          record.editorText = (result as { editorText?: string }).editorText;
        } else record.result = result;
        const latest = this.store.settings<typeof persisted>("request-results");
        latest[request.requestId] = record;
        const keys = Object.keys(latest);
        for (const old of keys.slice(0, -200)) delete latest[old];
        this.store.saveSettings("request-results", latest);
      }
      return result;
    });
    this.requests.set(request.requestId, promise);
    void promise
      .finally(() => this.requests.delete(request.requestId))
      .catch(() => {});
    return promise;
  }
  private async dispatch(request: DesktopRequest): Promise<unknown> {
    const p = request.params;
    const id = String(p.conversationId ?? "");
    const projectId = String(p.projectId ?? "");
    switch (request.method) {
      case "runtime.metrics":
        return this.metrics.sample();
      case "runtime.inspect":
        return {
          pi: "1.2.0",
          node: process.versions.node,
          electron: process.versions.electron,
          offline: this.offline,
          agentDir: this.agentDir,
          git: await promisify(execFile)("git", ["--version"], {
            windowsHide: true,
          })
            .then((r) => r.stdout.trim())
            .catch((e) => String(e)),
          externalRuntime: "仅启用已验证的应用自带 Pi 1.2.0",
        };
      case "projects.choose": {
        const result = await dialog.showOpenDialog({
          properties: ["openDirectory"],
        });
        if (result.canceled) return null;
        return this.addProject(result.filePaths[0], false);
      }
      case "projects.pickDirectory": {
        const result = await dialog.showOpenDialog({
          properties: ["openDirectory"],
          title: "选择项目工作目录",
        });
        return result.canceled ? null : result.filePaths[0];
      }
      case "projects.add": {
        const project = await this.addProject(
          String(p.path),
          p.trusted === true,
        );
        if (typeof p.name === "string") {
          this.store.saveProject({ ...project, name: p.name });
          return this.store.project(project.id);
        }
        return project;
      }
      case "projects.list":
        return this.store.projects().map((project) => ({
          ...project,
          missing: !existsSync(project.path),
        }));
      case "projects.update": {
        const project = this.store.project(projectId);
        await this.assertWrite(projectId);
        if (p.remove) {
          return this.deleteProject(projectId);
        }
        this.store.saveProject({
          ...project,
          name: typeof p.name === "string" ? p.name : project.name,
          trusted: typeof p.trusted === "boolean" ? p.trusted : project.trusted,
        });
        return true;
      }
      case "projects.delete":
        return this.deleteProject(projectId, p.keepEditorDrafts === true);
      case "conversations.delete": {
        const c = this.store.conversation(id);
        await this.assertWrite(c.projectId);
        const project = this.store.project(c.projectId);
        const remove = async () => {
          if (this.runs.has(id))
            throw new AppError("PROJECT_BUSY", "请先停止对话任务");
          this.deleting.add(id);
          try {
            await this.opening.get(id)?.catch(() => {});
            await this.closeHost(id);
            this.store.deleteConversation(id);
            return true;
          } finally {
            this.deleting.delete(id);
          }
        };
        return existsSync(project.path)
          ? this.coordinator.run(project.path, "删除对话", remove)
          : remove();
      }
      case "projects.relocate": {
        const project = this.store.project(projectId);
        await this.assertWrite(projectId);
        this.assertClean(projectId);
        if (
          this.store.conversations(projectId).some((c) => this.runs.has(c.id))
        )
          throw new AppError("PROJECT_BUSY", "请先停止项目任务");
        let target = typeof p.path === "string" ? p.path : undefined;
        if (!target) {
          const result = await dialog.showOpenDialog({
            properties: ["openDirectory"],
            title: "重新定位项目目录",
          });
          if (result.canceled) return false;
          target = result.filePaths[0];
        }
        const path = await realpath(target);
        if (!(await stat(path)).isDirectory()) throw new Error("请选择目录");
        if (
          this.store
            .projects()
            .some(
              (p) =>
                p.id !== projectId &&
                existsSync(p.path) &&
                canonicalPath(p.path) === canonicalPath(path),
            )
        )
          throw new Error("目标目录已经属于其他项目");
        return this.coordinator.run(path, "重新定位项目", async () => {
          for (const c of this.store.conversations(projectId))
            await this.closeHost(c.id);
          this.watchers.remove(projectId);
          this.store.saveProject({ ...project, path, trusted: false });
          this.saveState(projectId, {
            ...this.state(projectId),
            enabled: false,
          });
          return true;
        });
      }
      case "conversations.bindCwd": {
        const c = this.store.conversation(id),
          project = this.store.project(c.projectId);
        await this.assertWrite(project.id);
        return this.coordinator.run(
          project.path,
          "显式绑定工作目录",
          async () => {
            await this.closeHost(id);
            this.store.saveConversation({ ...c, boundCwd: project.path });
            const host = await this.getHost(id);
            return host.refresh();
          },
        );
      }
      case "conversations.list":
        if (!this.scanned.has(projectId)) await this.syncSessions(projectId);
        return this.store.conversations(projectId);
      case "conversations.sync":
        await this.syncSessions(projectId);
        return this.store.conversations(projectId);
      case "conversations.create": {
        const project = this.store.project(projectId);
        await this.assertWrite(projectId);
        return this.coordinator.run(project.path, "新建对话", async () => {
          const c: Conversation = {
            id: randomUUID(),
            projectId,
            title: typeof p.title === "string" ? p.title : "新对话",
            profile: typeof p.profile === "string" ? p.profile : null,
            archived: false,
            draft: "",
            updatedAt: Date.now(),
          };
          this.store.saveConversation(c);
          const host = await this.getHost(c.id);
          if (this.state(projectId).enabled) {
            await this.checkpoint(c.id, "initial", null);
            this.store.saveSettings("active-files:" + projectId, {
              conversationId: c.id,
            });
          }
          return {
            conversation: this.store.conversation(c.id),
            snapshot: await host.refresh(),
          };
        });
      }
      case "conversations.open":
      case "host.snapshot": {
        await this.prepareProject(this.store.conversation(id).projectId);
        const current = this.hosts.get(id);
        if (
          current &&
          !this.runs.has(id) &&
          !this.opening.has(id) &&
          (await current.call<boolean>("externalChanged"))
        ) {
          const c = this.store.conversation(id);
          await this.coordinator.run(
            this.store.project(c.projectId).path,
            "更新原生会话",
            () => this.closeHost(id),
          );
        }
        const host = await this.getHost(id);
        const snapshot = await host.refresh();
        return this.runs.has(id) && snapshot.state === "idle"
          ? { ...snapshot, state: "running" }
          : snapshot;
      }
      case "conversations.update": {
        const c = this.store.conversation(id);
        this.store.saveConversation({
          ...c,
          title: typeof p.title === "string" ? p.title : c.title,
          archived: typeof p.archived === "boolean" ? p.archived : c.archived,
          draft: typeof p.draft === "string" ? p.draft : c.draft,
          reviewedAt:
            typeof p.reviewedAt === "number" ? p.reviewedAt : c.reviewedAt,
          updatedAt: Date.now(),
        });
        return true;
      }
      case "conversations.import": {
        const result = await dialog.showOpenDialog({
          properties: ["openFile"],
          filters: [{ name: "Pi Session", extensions: ["jsonl"] }],
        });
        if (result.canceled) return null;
        const text = await readFile(result.filePaths[0], "utf8");
        const header = JSON.parse(text.split("\n")[0]) as {
          type: string;
          cwd: string;
          id: string;
        };
        if (
          header.type !== "session" ||
          canonicalPath(header.cwd) !==
            canonicalPath(this.store.project(projectId).path)
        )
          throw new Error("会话 cwd 不属于当前项目");
        const importedPath = join(
          this.store.directory,
          "sessions",
          "import-" + randomUUID() + ".jsonl",
        );
        await mkdir(join(this.store.directory, "sessions"), {
          recursive: true,
        });
        await copyFile(result.filePaths[0], importedPath);
        const c: Conversation = {
          id: randomUUID(),
          projectId,
          title: "导入会话",
          imported: true,
          sessionFile: importedPath,
          sessionId: header.id,
          archived: false,
          draft: "",
          profile: null,
          updatedAt: Date.now(),
        };
        this.store.saveConversation(c);
        this.scanned.delete(projectId);
        return c;
      }
      case "chat.send": {
        if (this.starting.has(id) || this.runs.has(id))
          throw new AppError(
            "SESSION_BUSY",
            "此对话已有任务，请发送指导消息。",
          );
        this.starting.add(id);
        try {
          const c = this.store.conversation(id),
            project = this.store.project(c.projectId);
          await this.assertWrite(c.projectId);
          const release = this.coordinator.acquire(
            project.path,
            "Pi 正在执行任务",
            !this.state(c.projectId).enabled,
          );
          try {
            const host = await this.getHost(id),
              source = await host.refresh();
            this.revision(source, p.expectedRevision);
            if (source.state !== "idle")
              throw new AppError("SESSION_BUSY", "请等待当前任务结束");
            await host.call("checkExternal");
            const state = this.state(c.projectId);
            if (state.enabled) {
              this.assertClean(c.projectId);
              const last = this.store.settings<{ conversationId?: string }>(
                "active-files:" + c.projectId,
              );
              if (last.conversationId && last.conversationId !== id)
                throw new AppError(
                  "RESTORE_CONFLICT",
                  "请在树中预览并激活本对话的最后文件检查点，再继续发送。",
                );
            }
            const before = await this.checkpoint(id, "before", source.leafId);
            const journal: Journal = {
              id: randomUUID(),
              projectId: c.projectId,
              conversationId: id,
              type: "run",
              phase: "running",
              payload: {
                sourceLeaf: source.leafId,
                sourceProfile: source.profile,
                sourceFile: source.sessionFile,
                sourceState: this.state(c.projectId),
                beforeOid: before?.oid,
              },
            };
            this.store.journal(journal);
            this.store.saveConversation({
              ...this.store.conversation(id),
              draft: "",
            });
            const run = (async () => {
              try {
                await host.call("send", { text: String(p.text) }, 24 * 3600000);
                const after = await host.refresh();
                const users = entries(after.tree).filter(
                  (e) => e.message?.role === "user",
                );
                const user = users.findLast(
                  (e) => !entries(source.tree).some((old) => old.id === e.id),
                );
                if (before && user)
                  await this.checkpoint(id, "before", user.id, before.oid);
                await this.checkpoint(
                  id,
                  after.messages.findLast((m) => m.role === "assistant")
                    ?.stopReason === "aborted"
                    ? "interrupted"
                    : "after",
                );
                journal.phase = "completed";
                this.store.saveConversation({
                  ...this.store.conversation(id),
                  updatedAt: Date.now(),
                  profile: after.profile,
                  completedAt: ["error", "aborted"].includes(
                    after.messages.findLast((m) => m.role === "assistant")
                      ?.stopReason ?? "",
                  )
                    ? undefined
                    : Date.now(),
                  title:
                    c.title === "新对话"
                      ? String(p.text).slice(0, 45)
                      : c.title,
                  searchText: (
                    (c.searchText || "") +
                    " " +
                    String(p.text)
                  ).slice(-8000),
                });
                this.store.saveSettings("active-files:" + c.projectId, {
                  conversationId: id,
                });
              } catch (e) {
                journal.phase = "recovery_required";
                journal.error = String(e);
                this.emit({
                  protocolVersion: 1,
                  type: "error",
                  conversationId: id,
                  payload: {
                    code: "RECOVERY_REQUIRED",
                    message: String(e),
                    operationId: journal.id,
                    retryable: true,
                  },
                });
              } finally {
                this.store.journal(journal);
                this.runs.delete(id);
                release();
                if (this.hosts.has(id))
                  this.emit({
                    protocolVersion: 1,
                    type: "snapshot",
                    conversationId: id,
                    projectId: c.projectId,
                    payload: await host.refresh().catch(() => host.snapshot),
                  });
              }
            })();
            this.runs.set(id, run);
            return { operationId: journal.id, accepted: true };
          } catch (e) {
            release();
            throw e;
          }
        } finally {
          this.starting.delete(id);
        }
      }
      case "chat.steer": {
        const c = this.store.conversation(id);
        await this.assertWrite(c.projectId);
        if (!this.runs.has(id))
          throw new AppError("SESSION_BUSY", "任务已结束，请重新发送消息。");
        const host = await this.getHost(id);
        await host.call("steer", { text: String(p.text) });
        return { accepted: true };
      }
      case "chat.abort": {
        const host = await this.getHost(id);
        await host.call("abort");
        await this.runs.get(id);
        return host.refresh();
      }
      case "options.set": {
        const c = this.store.conversation(id);
        await this.assertWrite(c.projectId);
        return this.coordinator.run(
          this.store.project(c.projectId).path,
          "设置运行选项",
          async () => {
            const host = await this.getHost(id);
            return host.call("options", {
              model: p.model
                ? { provider: p.provider, id: p.model }
                : undefined,
              thinking: p.thinking,
            });
          },
        );
      }
      case "tree.navigate":
        return this.navigate(
          id,
          String(p.entryId),
          p.expectedRevision,
          undefined,
          p.before === true,
        );
      case "tree.fork": {
        const c = this.store.conversation(id);
        await this.assertWrite(c.projectId);
        return this.coordinator.run(
          this.store.project(c.projectId).path,
          "派生会话",
          async () => {
            const host = await this.getHost(id);
            this.revision(await host.refresh(), p.expectedRevision);
            const result = await host.call<{
              cancelled: boolean;
              snapshot: Snapshot;
            }>("fork", { entryId: p.entryId });
            if (result.cancelled) throw new Error("派生被取消");
            await this.closeHost(id);
            const child: Conversation = {
              ...c,
              id: randomUUID(),
              title: c.title + " · 分支",
              sessionFile: result.snapshot.sessionFile,
              sessionId: result.snapshot.sessionId,
              profile: result.snapshot.profile,
              draft: "",
              parentId: id,
              updatedAt: Date.now(),
            };
            this.store.saveConversation(child);
            return child;
          },
        );
      }
      case "tree.label": {
        const c = this.store.conversation(id);
        await this.assertWrite(c.projectId);
        return this.coordinator.run(
          this.store.project(c.projectId).path,
          "设置标签",
          async () => {
            const h = await this.getHost(id);
            return h.call("label", { entryId: p.entryId, label: p.label });
          },
        );
      }
      case "profiles.list":
        return this.catalog(projectId);
      case "profiles.viewSource": {
        const catalog = await this.catalog(projectId);
        const profile = catalog.profiles.find(
          (item) => item.filePath === p.path,
        );
        if (!profile)
          throw new AppError(
            "CAPABILITY_DENIED",
            "只能查看发现的 Agent 配置源文件",
          );
        await viewProfileSource(
          profile.filePath,
          profile.content,
          this.store.settings<{ theme?: string }>().theme,
        );
        return true;
      }
      case "profiles.activate":
        return this.replaceProfile(
          id,
          p.name as string | null,
          p.expectedRevision,
        );
      case "profiles.save": {
        if (this.profileSaving)
          throw new AppError(
            "PROJECT_BUSY",
            "另一个 Agent 配置正在保存，请稍后重试。",
          );
        this.profileSaving = true;
        const save = this.saveProfile(
          projectId,
          String(p.path),
          String(p.content),
          String(p.expectedVersion ?? ""),
          p.scope as ProfileItem["source"] | undefined,
        );
        this.fileSaves.add(save);
        try {
          return await save;
        } finally {
          this.profileSaving = false;
          this.fileSaves.delete(save);
        }
      }
      case "files.list":
        return listFiles(this.store.project(projectId).path, String(p.path));
      case "files.reveal": {
        const path = await safePath(
          this.store.project(projectId).path,
          String(p.path),
        );
        const info = await stat(path);
        if (info.isDirectory()) {
          const error = await shell.openPath(path);
          if (error) throw new Error(error);
        } else shell.showItemInFolder(path);
        return true;
      }
      case "files.copyPath": {
        const root = this.store.project(projectId).path;
        const path = await safePath(root, String(p.path));
        await stat(path);
        clipboard.writeText(p.relative ? relative(root, path) || "." : path);
        return true;
      }
      case "files.create":
      case "files.rename": {
        const project = this.store.project(projectId);
        await this.assertWrite(projectId);
        return this.coordinator.run(
          project.path,
          p.name ? "修改文件目录" : "新建文件",
          async () => {
            // Renaming a folder affects every descendant buffer. Check aliases of
            // the same canonical cwd as well as the currently selected project.
            if (request.method === "files.rename") {
              for (const peer of this.store.projects())
                if (
                  existsSync(peer.path) &&
                  canonicalPath(peer.path) === canonicalPath(project.path)
                )
                  this.assertClean(peer.id);
            }
            const result =
              request.method === "files.create"
                ? await createProjectEntry(
                    project.path,
                    String(p.path),
                    String(p.name),
                    p.directory === true,
                  )
                : await renameProjectEntry(
                    project.path,
                    String(p.path),
                    String(p.name),
                  );
            this.emit({
              protocolVersion: 1,
              type: "fileChanged",
              projectId,
              payload: { path: result.path },
            });
            return result;
          },
        );
      }
      case "files.read": {
        const project = this.store.project(projectId);
        const data = await readProjectFile(project.path, String(p.path)).catch(
          fileAccessError,
        );
        this.watchers.ensure(projectId, project.path, (filename) =>
          this.emit({
            protocolVersion: 1,
            type: "fileChanged",
            projectId,
            payload: { path: filename },
          }),
        );
        return data;
      }
      case "files.drafts":
        this.store.project(projectId);
        return this.editorDrafts(projectId);
      case "files.save": {
        const project = this.store.project(projectId);
        const path = String(p.path);
        const content = String(p.content);
        const save = (async () => {
          await this.assertWrite(projectId);
          return this.coordinator.run(project.path, "保存文件", async () => {
            if (this.store.project(projectId).path !== project.path)
              throw new AppError(
                "PROJECT_CHANGED",
                "项目目录已更改，请重新打开文件。",
              );
            const data = await saveProjectFile(
              project.path,
              path,
              content,
              String(p.expectedVersion),
              p.bom === true,
            );
            const buffers = this.editorDrafts(projectId);
            // A newer editor update can arrive while the disk write is pending.
            if (Object.hasOwn(buffers, path) && buffers[path] === content) {
              delete buffers[path];
              this.store.saveSettings("buffers:" + projectId, buffers);
            }
            return data;
          });
        })();
        this.fileSaves.add(save);
        try {
          return await save.catch(fileAccessError);
        } finally {
          this.fileSaves.delete(save);
        }
      }
      case "files.buffer": {
        this.store.project(projectId);
        const path = String(p.path);
        const buffers = this.editorDrafts(projectId);
        if (p.dirty) {
          this.store.saveSettings("buffers:" + projectId, {
            ...buffers,
            [path]: String(p.content ?? ""),
          });
          return true;
        }
        if (!Object.hasOwn(buffers, path)) return true;
        delete buffers[path];
        this.store.saveSettings("buffers:" + projectId, buffers);
        return true;
      }
      case "files.diff": {
        const project = this.store.project(projectId);
        await safePath(project.path, String(p.path));
        return diffFiles(
          project.path,
          String(p.path),
          p.oid as string | undefined,
          p.otherOid as string | undefined,
        );
      }
      case "terminals.create": {
        await this.assertWrite(projectId);
        const project = this.store.project(projectId);
        if (
          this.coordinator.busy(project.path) &&
          !this.coordinator.allowsTerminal(project.path)
        )
          throw new AppError(
            "PROJECT_BUSY",
            "项目正在执行任务，请稍后创建终端",
          );
        return this.terminals.create(projectId, project.path);
      }
      case "terminals.write": {
        const owner = this.terminals.project(String(p.terminalId));
        if (owner) {
          await this.assertWrite(owner);
          if (
            this.coordinator.busy(this.store.project(owner).path) &&
            !this.coordinator.allowsTerminal(this.store.project(owner).path) &&
            p.text !== "\x03"
          )
            throw new AppError(
              "PROJECT_BUSY",
              "项目正在执行写入或恢复任务，暂不接受终端输入",
            );
        }
        return this.terminals.write(String(p.terminalId), String(p.text));
      }
      case "terminals.clipboardText": {
        const owner = this.terminals.project(String(p.terminalId));
        if (!owner) throw new AppError("TERMINAL_EXITED", "终端已关闭");
        await this.assertWrite(owner);
        if (
          this.coordinator.busy(this.store.project(owner).path) &&
          !this.coordinator.allowsTerminal(this.store.project(owner).path)
        )
          throw new AppError(
            "PROJECT_BUSY",
            "项目正在执行写入或恢复任务，暂不接受终端粘贴",
          );
        const text = clipboard.readText();
        // Leave room for xterm's optional bracketed-paste escape sequences.
        if (text.length > 65524)
          throw new AppError(
            "CLIPBOARD_TOO_LARGE",
            "剪贴板文本过长，请分段粘贴（每次最多 65524 个字符）。",
          );
        return text;
      }
      case "clipboard.writeText": {
        clipboard.writeText(String(p.text));
        return true;
      }
      case "terminals.resize":
        return this.terminals.resize(
          String(p.terminalId),
          Number(p.cols),
          Number(p.rows),
        );
      case "terminals.close":
        return this.terminals.close(String(p.terminalId));
      case "git.inspect":
        return {
          ...(await inspectGit(this.store.project(projectId).path)),
          state: this.state(projectId),
        };
      case "git.enable": {
        const c = this.store.conversation(id),
          project = this.store.project(c.projectId);
        await this.assertWrite(c.projectId);
        return this.coordinator.run(project.path, "开启 Git 同步", async () => {
          this.assertClean(c.projectId);
          const state = await enableGit(project.path, p.initialize === true);
          this.saveState(c.projectId, state);
          await this.checkpoint(id, "initial", null, state.head);
          this.store.saveSettings("active-files:" + c.projectId, {
            conversationId: id,
          });
          return state;
        });
      }
      case "git.disable": {
        await this.assertWrite(projectId);
        return this.coordinator.run(
          this.store.project(projectId).path,
          "关闭同步",
          async () => {
            const state = this.state(projectId);
            this.saveState(projectId, { ...state, enabled: false });
            return true;
          },
        );
      }
      case "git.preview": {
        const c = this.store.conversation(id),
          state = this.state(c.projectId);
        if (!state.repo) throw new Error("没有已验证的 Git 检查点仓库");
        if (
          canonicalPath(state.repo) !==
          canonicalPath(this.store.project(c.projectId).path)
        )
          throw new Error(
            "项目已重新定位；旧仓库检查点不能用于当前目录，请重新建立同步起点",
          );
        const host = await this.getHost(id),
          point = this.point(
            await host.refresh(),
            String(p.entryId),
            p.before === true,
          );
        return { ...(await previewDiff(state, point.oid)), point };
      }
      case "git.restore":
        return this.navigate(
          id,
          String(p.entryId),
          p.expectedRevision,
          String(p.diskRevision),
          p.before === true,
        );
      case "recovery.list":
        return this.store.journals();
      case "recovery.compensate":
        return this.compensate(String(p.operationId));
      case "settings.get":
        return this.store.settings<Record<string, unknown>>();
      case "settings.save":
        this.store.saveSettings("app", {
          ...this.store.settings<Record<string, unknown>>(),
          ...(p.settings as Record<string, unknown>),
        });
        return true;
      case "ui.respond": {
        const host = await this.getHost(id);
        return host.call("respond", { uiId: p.uiId, value: p.value });
      }
    }
  }
  private async compensate(operationId: string) {
    const journal = this.store.journals(true).find((j) => j.id === operationId);
    if (!journal) throw new Error("操作记录不存在");
    if (["completed", "rolled_back"].includes(journal.phase)) return true;
    const project = this.store.project(journal.projectId);
    return this.coordinator.run(project.path, "完成上次中断操作", async () => {
      try {
        const source = journal.payload.sourceState as GitState | undefined;
        if (source?.enabled) this.assertClean(project.id);
        await this.closeHost(journal.conversationId);
        const sourceFile = journal.payload.sourceFile;
        if (
          journal.type === "profile" &&
          typeof sourceFile === "string" &&
          !existsSync(sourceFile)
        ) {
          // The legacy planner checks the complete conversation lineage,
          // including both the indexed filename and older journal filenames.
          await this.getHost(journal.conversationId);
          if (!this.store.journals().some((j) => j.id === journal.id))
            return true;
          throw new AppError(
            "SESSION_FILE_MISSING",
            "源会话文件缺失，已保留原索引和日志。请找回备份后重试。",
          );
        }
        const profile = journal.payload.sourceProfile;
        if (
          profile !== null &&
          (typeof profile !== "string" || !profile.trim())
        )
          throw new AppError(
            "PROFILE_INVALID",
            "源 Agent 记录不完整，已保留原操作。请检查配置后重试。",
          );
        if (source?.enabled) {
          const current = this.state(project.id);
          const safety = await checkpointGit(current);
          current.head = safety;
          this.saveState(project.id, current);
          journal.payload.recoveryBackupOid = safety;
          this.store.journal(journal);
          this.saveState(project.id, await switchFiles(current, source.head!));
        }
        const recovered = await this.getHost(journal.conversationId, {
          ...(typeof sourceFile === "string"
            ? { sessionFile: sourceFile }
            : {}),
          leafOverride: journal.payload.sourceLeaf,
          overrideProfile: true,
          profile,
          model: journal.payload.sourceModel,
          thinking: journal.payload.sourceThinking,
        });
        await recovered.call("append", {
          type: "pi-desktop-operation",
          data: {
            version: 1,
            operationId: journal.id,
            status: "compensated",
          },
        });
        journal.phase = "rolled_back";
        this.store.journal(journal);
        return true;
      } catch (error) {
        journal.phase = "recovery_required";
        journal.error = String(error);
        this.store.journal(journal);
        throw new AppError(
          error instanceof AppError ? error.code : "INTERRUPTED_OPERATION",
          (error instanceof Error ? error.message : String(error)) +
            " 处理后可重试打开对话。",
          journal.id,
        );
      }
    });
  }
  private async deleteProject(projectId: string, keepEditorDrafts = false) {
    const project = this.store.project(projectId);
    await this.assertWrite(projectId);
    this.assertClean(projectId, keepEditorDrafts);
    const remove = async () => {
      const conversations = this.store.conversations(projectId);
      if (conversations.some((c) => this.runs.has(c.id)))
        throw new AppError("PROJECT_BUSY", "请先停止项目任务");
      for (const c of conversations) this.deleting.add(c.id);
      try {
        for (const c of conversations) {
          await this.opening.get(c.id)?.catch(() => {});
          await this.closeHost(c.id);
        }
        this.assertClean(projectId, keepEditorDrafts);
        this.watchers.remove(projectId);
        // Retain native history, drafts, recovery plans, journals and Git refs.
        this.store.deleteProject(projectId);
        return true;
      } finally {
        for (const c of conversations) this.deleting.delete(c.id);
      }
    };
    return existsSync(project.path)
      ? this.coordinator.run(project.path, "删除项目", remove)
      : remove();
  }
  private async addProject(path: string, trusted: boolean) {
    const actual = await realpath(path);
    if (!(await stat(actual)).isDirectory()) throw new Error("请选择目录");
    const known = this.store
      .projects(true)
      .find(
        (p) =>
          existsSync(p.path) && canonicalPath(p.path) === canonicalPath(actual),
      );
    if (known && !known.deletedAt) return known;
    const project = {
      id: known?.id ?? randomUUID(),
      name: actual.split(/[\\/]/).filter(Boolean).at(-1) || actual,
      path: actual,
      trusted,
    };
    this.store.saveProject(project);
    return project;
  }
  async shutdown() {
    this.closing = true;
    this.metrics.dispose();
    await Promise.allSettled([...this.fileSaves]);
    await Promise.allSettled([...this.syncing.values()]);
    await Promise.allSettled(
      [...this.hosts.values()]
        .filter((h) => h.snapshot?.state === "running")
        .map((h) => h.call("abort")),
    );
    await Promise.allSettled([...this.runs.values()]);
    await this.terminals.closeAll();
    this.watchers.close();
    await Promise.allSettled([...this.hosts.values()].map((h) => h.close()));
    this.hosts.clear();
  }
}
