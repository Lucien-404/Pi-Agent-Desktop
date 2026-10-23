import Database from "better-sqlite3";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type {
  Conversation,
  Project,
  Journal,
} from "../../../packages/contracts";

export class Storage {
  readonly db: Database.Database;
  constructor(readonly directory: string) {
    mkdirSync(directory, { recursive: true });
    const path = join(directory, "state.sqlite");
    const existed = existsSync(path);
    this.db = new Database(path);
    if (existed) writeFileSync(path + ".startup-backup", this.db.serialize());
    this.db.pragma("foreign_keys = ON");
    this.db.pragma("journal_mode = WAL");
    this.db.pragma("synchronous = FULL");
    const version = this.db.pragma("user_version", { simple: true }) as number;
    if (version > 1)
      throw new Error("数据库版本比应用更新，已保留备份，请使用兼容版本");
    this.db.transaction(() => {
      this.db
        .exec(`CREATE TABLE IF NOT EXISTS schema_migrations(version INTEGER PRIMARY KEY, applied_at INTEGER NOT NULL);
        CREATE TABLE IF NOT EXISTS projects(id TEXT PRIMARY KEY, path TEXT UNIQUE NOT NULL, data TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS conversations(id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id), data TEXT NOT NULL);
        CREATE INDEX IF NOT EXISTS conversations_project ON conversations(project_id);
        CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, data TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS operation_journal(id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id), phase TEXT NOT NULL, data TEXT NOT NULL);
        INSERT OR IGNORE INTO schema_migrations VALUES(1, unixepoch()); PRAGMA user_version = 1;`);
    })();
  }
  projects(includeDeleted = false): Project[] {
    return (
      this.db.prepare("SELECT data FROM projects").all() as { data: string }[]
    )
      .map((r) => JSON.parse(r.data) as Project)
      .filter((p) => includeDeleted || !p.deletedAt);
  }
  project(id: string) {
    const project = this.projects().find((p) => p.id === id);
    if (!project) throw new Error("项目不存在");
    return project;
  }
  saveProject(p: Project) {
    this.db
      .prepare(
        "INSERT INTO projects VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET path=excluded.path,data=excluded.data",
      )
      .run(p.id, p.path, JSON.stringify(p));
  }
  conversations(projectId?: string, includeDeleted = false): Conversation[] {
    const rows = projectId
      ? this.db
          .prepare("SELECT data FROM conversations WHERE project_id=?")
          .all(projectId)
      : this.db.prepare("SELECT data FROM conversations").all();
    return (rows as { data: string }[])
      .map((r) => JSON.parse(r.data) as Conversation)
      .filter((c) => includeDeleted || !c.deletedAt)
      .sort((a, b) => b.updatedAt - a.updatedAt);
  }
  conversation(id: string) {
    const c = this.conversations().find((c) => c.id === id);
    if (!c) throw new Error("对话不存在");
    return c;
  }
  saveConversation(c: Conversation) {
    this.db
      .prepare(
        "INSERT INTO conversations VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data",
      )
      .run(c.id, c.projectId, JSON.stringify(c));
  }
  deleteConversation(id: string) {
    const c = this.conversation(id);
    this.saveConversation({ ...c, deletedAt: Date.now() });
  }
  deleteProject(id: string) {
    this.db.transaction(() => {
      const p = this.project(id);
      for (const c of this.conversations(id)) this.deleteConversation(c.id);
      this.saveProject({ ...p, trusted: false, deletedAt: Date.now() });
      this.saveSettings("git:" + id, {
        ...this.settings<Record<string, unknown>>("git:" + id),
        enabled: false,
      });
    })();
  }
  settings<T = Record<string, unknown>>(key = "app"): T {
    const row = this.db
      .prepare("SELECT data FROM settings WHERE key=?")
      .get(key) as { data: string } | undefined;
    return row ? (JSON.parse(row.data) as T) : ({} as T);
  }
  saveSettings(key: string, data: unknown) {
    this.db
      .prepare("INSERT OR REPLACE INTO settings VALUES(?,?)")
      .run(key, JSON.stringify(data));
  }
  journals(includeFinished = false): Journal[] {
    return (
      this.db
        .prepare(
          includeFinished
            ? "SELECT data FROM operation_journal"
            : "SELECT data FROM operation_journal WHERE phase NOT IN ('completed','rolled_back')",
        )
        .all() as { data: string }[]
    ).map((r) => JSON.parse(r.data) as Journal);
  }
  journal(j: Journal) {
    this.db
      .prepare("INSERT OR REPLACE INTO operation_journal VALUES(?,?,?,?)")
      .run(j.id, j.projectId, j.phase, JSON.stringify(j));
  }
  close() {
    this.db.close();
  }
}
