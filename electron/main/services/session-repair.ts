import { existsSync } from "node:fs";
import { mkdir, open } from "node:fs/promises";
import { isAbsolute, join, relative } from "node:path";
import { randomUUID } from "node:crypto";
import {
  AppError,
  type Conversation,
  type Snapshot,
} from "../../../packages/contracts";
import { Storage } from "./storage";

type RepairPlan = {
  version: 1;
  source: Conversation;
  sourceFiles: string[];
  file: string;
  profile: string | null;
  model?: { provider: string; id: string };
  thinking?: string;
  backup: string;
  completed?: boolean;
};

// Old desktop versions could change the indexed filename every time an empty
// Host was reopened. Match lineage by conversation ID, not filename equality.
export class LegacySessions {
  constructor(private store: Storage) {}
  private key(id: string) {
    return "legacy-session-repair:" + id;
  }
  private withinSessions(file: string) {
    const path = relative(join(this.store.directory, "sessions"), file);
    return !!path && !isAbsolute(path) && !path.startsWith("..");
  }
  async prepare(c: Conversation): Promise<RepairPlan | undefined> {
    const saved = this.store.settings<Partial<RepairPlan>>(this.key(c.id));
    if (saved.version === 1 && !saved.completed) {
      if (
        !saved.file ||
        !this.withinSessions(saved.file) ||
        saved.source?.id !== c.id ||
        saved.source.projectId !== c.projectId ||
        !saved.backup ||
        !existsSync(saved.backup) ||
        !Array.isArray(saved.sourceFiles) ||
        !saved.sourceFiles.length ||
        saved.sourceFiles.some(
          (file) =>
            typeof file !== "string" ||
            !this.withinSessions(file) ||
            existsSync(file),
        ) ||
        (saved.profile !== null &&
          (typeof saved.profile !== "string" || !saved.profile.trim())) ||
        (saved.model !== undefined &&
          (typeof saved.model?.provider !== "string" ||
            typeof saved.model?.id !== "string")) ||
        (saved.thinking !== undefined && typeof saved.thinking !== "string")
      )
        throw new AppError(
          "SESSION_FILE_MISSING",
          "旧对话迁移记录不一致，已保留原数据。请检查会话备份。",
        );
      return saved as RepairPlan;
    }
    if (!c.sessionFile || existsSync(c.sessionFile)) return;
    const history = this.store
      .journals(true)
      .filter((j) => j.conversationId === c.id);
    const pending = history.filter(
      (j) => !["completed", "rolled_back"].includes(j.phase),
    );
    const state = this.store.settings<{
      enabled?: boolean;
      head?: string;
      branch?: string;
    }>("git:" + c.projectId);
    const files = [
      ...new Set([
        c.sessionFile,
        ...history
          .map((j) => j.payload.sourceFile)
          .filter((p): p is string => typeof p === "string"),
      ]),
    ];
    if (
      c.sessionDurable ||
      c.imported ||
      c.parentId ||
      c.searchText?.trim() ||
      !c.sessionId ||
      pending.length > 1 ||
      state.enabled ||
      state.head ||
      state.branch ||
      history.some(
        (j) =>
          j.type !== "profile" ||
          j.projectId !== c.projectId ||
          j.payload.sourceDurable === true ||
          j.payload.sourceState,
      ) ||
      files.some((file) => !this.withinSessions(file) || existsSync(file))
    )
      throw new AppError(
        "SESSION_FILE_MISSING",
        "此对话的历史文件缺失，已保留索引和操作记录。请找回原 JSONL 或备份后重试；可以新建对话继续工作。",
      );
    const interrupted = pending[0];
    const profile = interrupted ? interrupted.payload.sourceProfile : c.profile;
    if (profile !== null && (typeof profile !== "string" || !profile.trim()))
      throw new AppError(
        "PROFILE_INVALID",
        "旧对话的源 Agent 记录不完整，已停止自动迁移。请检查原配置。",
      );
    const model = interrupted?.payload.sourceModel;
    const thinking = interrupted?.payload.sourceThinking;
    if (
      (model !== undefined &&
        (!model ||
          typeof model !== "object" ||
          typeof (model as Record<string, unknown>).provider !== "string" ||
          typeof (model as Record<string, unknown>).id !== "string")) ||
      (thinking !== undefined && typeof thinking !== "string")
    )
      throw new AppError(
        "PROFILE_INVALID",
        "旧对话的运行选项记录非法，已保留原数据。",
      );
    const directory = join(this.store.directory, "session-repairs");
    await mkdir(directory, { recursive: true });
    const backup = join(directory, randomUUID() + ".json");
    const handle = await open(backup, "wx");
    try {
      await handle.writeFile(
        JSON.stringify(
          { version: 1, conversation: c, journals: history },
          null,
          2,
        ),
      );
      await handle.sync();
    } finally {
      await handle.close();
    }
    const plan: RepairPlan = {
      version: 1,
      source: c,
      sourceFiles: files,
      file: join(this.store.directory, "sessions", randomUUID() + ".jsonl"),
      profile: profile as string | null,
      model: model as RepairPlan["model"],
      thinking: thinking as string | undefined,
      backup,
    };
    this.store.saveSettings(this.key(c.id), plan);
    return plan;
  }
  complete(c: Conversation, snapshot: Snapshot, plan: RepairPlan) {
    if (snapshot.profile !== plan.profile || snapshot.sessionFile !== plan.file)
      throw new AppError(
        "PROFILE_INVALID",
        "旧对话迁移的生效状态不一致，已保留原记录。",
      );
    this.store.db.transaction(() => {
      this.store.saveConversation({
        ...c,
        sessionFile: snapshot.sessionFile,
        sessionId: snapshot.sessionId,
        profile: snapshot.profile,
        sessionDurable: true,
      });
      for (const journal of this.store
        .journals()
        .filter((j) => j.conversationId === c.id)) {
        if (journal.type !== "profile")
          throw new Error("旧对话存在非设置操作，已停止迁移");
        this.store.journal({
          ...journal,
          phase: "rolled_back",
          payload: {
            ...journal.payload,
            automaticRepair: {
              backup: plan.backup,
              indexedFile: plan.source.sessionFile,
              replacementFile: plan.file,
            },
          },
        });
      }
      this.store.saveSettings(this.key(c.id), { ...plan, completed: true });
    })();
  }
  adoptRestored(c: Conversation, snapshot: Snapshot) {
    const plan = this.store.settings<Partial<RepairPlan>>(this.key(c.id));
    if (
      plan.version === 1 &&
      !plan.completed &&
      plan.source?.id === c.id &&
      plan.sourceFiles?.includes(snapshot.sessionFile)
    )
      this.store.saveSettings(this.key(c.id), {
        ...plan,
        completed: true,
        resolution: "original-file-restored",
        restoredFile: snapshot.sessionFile,
      });
  }
}
