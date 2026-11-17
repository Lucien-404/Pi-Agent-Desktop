import { useEffect, useState } from "react";
import {
  ChevronRight,
  FolderOpen,
  Plus,
  Trash2,
  MoreHorizontal,
} from "lucide-react";
import { api, report, useApp } from "./state";
import type { Conversation, Project } from "../packages/contracts";

export function NewProject({
  onCreate,
}: {
  onCreate: (name: string, path: string) => Promise<void>;
}) {
  const [name, setName] = useState(""),
    [path, setPath] = useState(""),
    [busy, setBusy] = useState(false);
  return (
    <form
      className="text-form new-project-form"
      onSubmit={(e) => {
        e.preventDefault();
        setBusy(true);
        void onCreate(name.trim(), path.trim())
          .catch(report)
          .finally(() => setBusy(false));
      }}
    >
      <label>
        项目名称
        <input
          autoFocus
          required
          maxLength={200}
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="例如：安全研究"
        />
      </label>
      <label>
        工作目录
        <input
          required
          value={path}
          onChange={(e) => setPath(e.target.value)}
          placeholder="选择已有文件夹"
        />
      </label>
      <button
        type="button"
        disabled={busy}
        onClick={() =>
          void api
            .invoke<string | null>("projects.pickDirectory")
            .then((value) => {
              if (!value) return;
              setPath(value);
              if (!name.trim())
                setName(
                  value
                    .replace(/[\\/]$/, "")
                    .split(/[\\/]/)
                    .pop() || "新项目",
                );
            })
            .catch(report)
        }
      >
        <FolderOpen size={15} />
        选择工作目录
      </button>
      <p className="muted">
        项目用于组织此目录的对话。创建后可在项目旁新建对话。
      </p>
      <button
        type="submit"
        className="primary"
        disabled={busy || !name.trim() || !path.trim()}
      >
        {busy ? "创建中…" : "创建项目"}
      </button>
    </form>
  );
}

export function ProjectList({
  projects,
  project,
  conversation,
  conversations,
  query,
  archived,
  onOpen,
  onNew,
  onDelete,
  onConversationDelete,
  onRename,
}: {
  projects: Project[];
  project?: Project;
  conversation?: Conversation;
  conversations: Record<string, Conversation[] | undefined>;
  query: string;
  archived: boolean;
  onOpen: (p: Project, c: Conversation) => Promise<void>;
  onNew: (p: Project) => Promise<void>;
  onDelete: (p: Project) => void;
  onConversationDelete: (c: Conversation) => void;
  onRename: (c: Conversation) => void;
}) {
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [searchOverrides, setSearchOverrides] = useState<{
    query: string;
    expanded: Record<string, boolean>;
  }>();
  const snapshots = useApp((s) => s.snapshots);
  const searching = !!query.trim();
  const searchExpansion =
    searchOverrides?.query === query ? searchOverrides.expanded : undefined;
  useEffect(() => {
    if (project)
      setExpanded((previous) => ({ ...previous, [project.id]: true }));
  }, [project?.id]);
  return (
    <div className="project-list" aria-label="项目与对话">
      {!projects.length && (
        <p className="muted project-empty">新建项目，开始第一段对话。</p>
      )}
      {projects.map((p) => {
        const list = conversations[p.id];
        const items = (list ?? []).filter(
          (c) =>
            c.archived === archived &&
            (c.title + " " + (c.searchText || ""))
              .toLowerCase()
              .includes(query.toLowerCase()),
        );
        const isOpen = searching
          ? (searchExpansion?.[p.id] ?? true)
          : !!expanded[p.id];
        return (
          <section className="project-group" key={p.id}>
            <div
              className={
                "project-row" + (p.id === project?.id ? " current" : "")
              }
            >
              <button
                className="project-toggle"
                aria-label={`展开项目 ${p.name}`}
                aria-expanded={isOpen}
                title={p.path}
                onClick={() => {
                  if (searching) {
                    setSearchOverrides({
                      query,
                      expanded: { ...searchExpansion, [p.id]: !isOpen },
                    });
                  } else {
                    setExpanded((prev) => ({ ...prev, [p.id]: !isOpen }));
                  }
                }}
              >
                <ChevronRight size={13} className={isOpen ? "expanded" : ""} />
                <FolderOpen size={16} />
                <span>
                  {p.name}
                  {p.missing ? "（路径失效）" : ""}
                </span>
              </button>
              <div className="project-actions">
                <button
                  aria-label={`新建对话 ${p.name}`}
                  disabled={p.missing}
                  title="新建对话"
                  onClick={() => void onNew(p).catch(report)}
                >
                  <Plus size={14} />
                </button>
                <button
                  aria-label={`删除项目 ${p.name}`}
                  title="删除项目"
                  onClick={() => onDelete(p)}
                >
                  <Trash2 size={13} />
                </button>
              </div>
            </div>
            <div
              className="project-reveal"
              data-open={isOpen}
              inert={!isOpen}
              aria-hidden={!isOpen}
            >
              <div className="project-reveal-inner">
                <div className="project-conversations">
                  {!items.length && (
                    <p className="muted project-empty">
                      {!list
                        ? "正在加载对话…"
                        : query
                          ? "无匹配对话"
                          : archived
                            ? "暂无归档对话"
                            : "暂无对话"}
                    </p>
                  )}
                  {items.map((c) => (
                    <div
                      className={
                        "conversation-row" +
                        (c.id === conversation?.id ? " active" : "")
                      }
                      key={c.id}
                    >
                      <button
                        className="conversation-open"
                        title={c.title}
                        onClick={() => void onOpen(p, c).catch(report)}
                      >
                        <span>{c.title}</span>
                      </button>
                      {snapshots[c.id]?.state === "running" ||
                      snapshots[c.id]?.state === "stopping" ? (
                        <span
                          className="spinner conversation-activity"
                          role="status"
                          aria-label="Agent 正在工作"
                          title="Agent 正在工作"
                        />
                      ) : c.id !== conversation?.id &&
                        (c.completedAt ?? 0) > (c.reviewedAt ?? 0) ? (
                        <span
                          className="conversation-complete"
                          role="status"
                          aria-label="工作已完成，等待验收"
                          title="工作已完成，等待验收"
                        >
                          ✓
                        </span>
                      ) : null}
                      <button
                        aria-label={`重命名对话 ${c.title}`}
                        title="重命名对话"
                        onClick={() => onRename(c)}
                      >
                        <MoreHorizontal size={13} />
                      </button>
                      <button
                        aria-label={`删除对话 ${c.title}`}
                        title="删除对话"
                        onClick={() => onConversationDelete(c)}
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </section>
        );
      })}
    </div>
  );
}
