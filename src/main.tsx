import { createRoot } from "react-dom/client";
import {
  Suspense,
  lazy,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type MouseEvent,
} from "react";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { useShallow } from "zustand/react/shallow";
import {
  Plus,
  Settings,
  GitBranch,
  MessageSquare,
  Files,
  TerminalSquare,
  Bot,
  Search,
  Check,
  X,
  Sun,
  Moon,
  Send,
  ArrowUp,
  Pause,
  Archive,
  RefreshCw,
  Save,
  ChevronRight,
  ChevronDown,
  Command,
  Import,
  Trash2,
} from "lucide-react";
import {
  api,
  useApp,
  useOperations,
  report,
  textContent,
  type EditorTab,
} from "./state";
import {
  changeEditorFile,
  clearEditorDraft,
  editorTab,
  loadEditorTab,
  refreshEditorFile,
  saveEditorFile,
  updateEditorTab,
} from "./editor-files";
import { SettingsPanel } from "./Panels";
import { ContextUsage } from "./ContextUsage";
import { Dashboard } from "./Dashboard";
import { PaneDivider } from "./PaneDivider";
import { NewProject, ProjectList } from "./Projects";
import Terminal, { terminalBacklog } from "./Terminal";
import type {
  Project,
  Conversation,
  Snapshot,
  FileData,
  FileItem,
  ProfileItem,
  Round,
  ContentBlock,
  Message,
} from "../packages/contracts";
import "./styles.css";
import { agentStatus, widgetLines } from "./agent-status";
import { OutputDisclosure } from "./OutputDisclosure";
import { toolPresentation } from "./tool-presentation";
import { groupChatMessages } from "./chat-messages";
import { FileMenu, FileNameForm, type FileMenuAction } from "./FileMenu";
const Editor = lazy(() => import("./Editor")),
  Tree = lazy(() => import("./Tree"));
type Modal = { title: string; body: ReactNode; onCancel?: () => void };
type WorkspaceLayout = {
  layout?: string;
  chatWidth?: number;
  paneSizes?: PaneSizes;
  tabs?: string[];
  activeTab?: string;
  activeConversation?: string;
};
type PaneSizes = Partial<
  Record<"sidebar" | "workspace" | "projects" | "terminal", number>
>;
function greeting() {
  const hour = new Date().getHours();
  if (hour < 5 || hour >= 23) return "Still up?";
  if (hour < 12) return "Morning.";
  if (hour < 18) return "Good afternoon.";
  return "Good evening.";
}
function Greeting({ ready = false }: { ready?: boolean }) {
  const [text] = useState(() => {
    const choices = ready
      ? [
          "Ready when you are.",
          "Let's build something.",
          "What are we building?",
          "Let's make it happen.",
          "Where shall we start?",
          "Let's get to work.",
        ]
      : [
          greeting(),
          "Hello there.",
          "Good to see you.",
          "Welcome back.",
          "What's on your mind?",
          "Ready when you are.",
          "Take your time.",
        ];
    return choices[Math.floor(Math.random() * choices.length)];
  });
  return (
    <div className="greeting-scene" lang="en">
      <div className="greeting-emblem" aria-hidden="true">
        <span className="pi-mark" />
      </div>
      {ready ? (
        <h2 className="greeting">{text}</h2>
      ) : (
        <h1 className="greeting">{text}</h1>
      )}
      <p className="greeting-note">
        {ready
          ? "One thought is enough to get started."
          : "A little space for your next idea."}
      </p>
    </div>
  );
}
function Dialog({ modal, onClose }: { modal: Modal; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
    const previous = document.activeElement;
    return () => {
      if (previous instanceof HTMLElement) previous.focus();
    };
  }, []);
  return (
    <dialog ref={ref} onCancel={onClose}>
      <div className="dialog-head">
        <strong>{modal.title}</strong>
        <button aria-label="关闭对话框" onClick={onClose}>
          <X size={17} />
        </button>
      </div>
      <div className="dialog-body">{modal.body}</div>
    </dialog>
  );
}
function TextDialog({
  label,
  value = "",
  onSubmit,
}: {
  label: string;
  value?: string;
  onSubmit: (value: string) => void;
}) {
  const [text, setText] = useState(value);
  return (
    <form
      className="text-form"
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit(text);
      }}
    >
      <label>
        {label}
        <input
          autoFocus
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
      </label>
      <button className="primary" type="submit">
        确定
      </button>
    </form>
  );
}
function FileTree({
  project,
  path = "",
  onOpen,
  options,
  onContextMenu,
}: {
  project: Project;
  path?: string;
  onOpen: (path: string) => void;
  options?: { hidden: boolean; ignored: boolean };
  onContextMenu?: (event: MouseEvent, item: FileItem) => void;
}) {
  const [items, setItems] = useState<FileItem[]>([]),
    [expanded, setExpanded] = useState<string[]>([]);
  const { hidden, ignored } = useApp((s) => s.fileVisibility);
  useEffect(() => {
    let active = true,
      revision = 0;
    const load = () => {
      const current = ++revision;
      return api
        .invoke<FileItem[]>("files.list", { projectId: project.id, path })
        .then((items) => {
          if (active && current === revision) setItems(items);
        })
        .catch((error) => {
          if (!active || current !== revision) return;
          // Parent refresh removes a renamed/deleted directory. Its old mounted
          // subtree may receive the same watcher event before that refresh lands.
          if (
            path &&
            error instanceof Error &&
            error.message.includes("ENOENT")
          )
            setItems([]);
          else report(error);
        });
    };
    void load();
    const unsubscribe = api.subscribe((e) => {
      if (e.type === "fileChanged" && e.projectId === project.id) void load();
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, [project.id, path]);
  return (
    <div className="file-tree">
      {items
        .filter(
          (item) =>
            ((options?.hidden ?? hidden) ||
              (!item.name.startsWith(".") && item.name !== "node_modules")) &&
            ((options?.ignored ?? ignored) || item.status !== "!!"),
        )
        .map((item) => (
          <div key={item.path}>
            <button
              className="file-row"
              title={item.path}
              onContextMenu={(event) => onContextMenu?.(event, item)}
              onClick={() =>
                item.directory
                  ? setExpanded(
                      expanded.includes(item.path)
                        ? expanded.filter((p) => p !== item.path)
                        : [...expanded, item.path],
                    )
                  : onOpen(item.path)
              }
            >
              {item.directory ? (
                expanded.includes(item.path) ? (
                  <ChevronDown size={13} />
                ) : (
                  <ChevronRight size={13} />
                )
              ) : (
                <span className="file-dot" />
              )}
              <span>
                {item.name}
                {item.link ? " ↗" : ""}
                {item.status && (
                  <small className="git-file-status">{item.status}</small>
                )}
              </span>
            </button>
            {item.directory && expanded.includes(item.path) && (
              <div className="nested">
                <FileTree
                  project={project}
                  path={item.path}
                  onOpen={onOpen}
                  options={options ?? { hidden, ignored }}
                  onContextMenu={onContextMenu}
                />
              </div>
            )}
          </div>
        ))}
    </div>
  );
}
function ToolView({
  call,
  result,
  pending,
  expanded,
}: {
  call?: ContentBlock;
  result?: Message;
  pending?: boolean;
  expanded: boolean;
}) {
  const [fullOutput, setFullOutput] = useState(false);
  const { target, sections } = toolPresentation(call?.arguments);
  const text = result ? textContent(result) : "";
  const OutcomeIcon = result?.isError ? X : Check;
  return (
    <OutputDisclosure
      className={result?.isError ? "tool-output failed" : "tool-output"}
      expanded={expanded}
      summary={
        <>
          <span className="tool-heading">
            {call?.name || result?.toolName || "工具"}
            {pending && !result && (
              <span className="spinner" role="img" aria-label="正在执行工具" />
            )}
            {result && (
              <OutcomeIcon
                className="tool-outcome"
                size={12}
                role="img"
                aria-label={result.isError ? "工具执行失败" : "工具执行成功"}
              />
            )}
          </span>
          {target && <code className="tool-target">{target}</code>}
        </>
      }
    >
      {text ? (
        <pre className="tool-result">
          {fullOutput ? text : text.slice(0, 20000)}
        </pre>
      ) : result ? (
        <p className="muted">无文本输出</p>
      ) : null}
      {text.length > 20000 && !fullOutput && (
        <button onClick={() => setFullOutput(true)}>
          加载完整输出（{text.length} 字符）
        </button>
      )}
      {sections.map((section, i) => (
        <section className="tool-argument" key={i}>
          <small>{section.label}</small>
          <pre>{section.text}</pre>
        </section>
      ))}
    </OutputDisclosure>
  );
}

function MessageView({
  message,
  toolResults,
  pendingTools,
  onOpen,
}: {
  message: Message;
  toolResults?: Map<ContentBlock, Message>;
  pendingTools: Set<string>;
  onOpen: (path: string) => void;
}) {
  const display = useApp((s) => s.outputDisplay);
  if (message.role === "toolResult")
    return <ToolView result={message} expanded={!display.collapseTools} />;
  const text = textContent(message),
    blocks = Array.isArray(message.content) ? message.content : [];
  if (message.role === "user")
    return (
      <article className="message user">
        <div>{text}</div>
      </article>
    );
  return (
    <article className="message assistant">
      {blocks
        .filter((b) => b.type === "thinking")
        .map((b, i) => (
          <OutputDisclosure
            className="thinking"
            key={i}
            expanded={!display.collapseThinking}
            summary="思考过程"
            follow
          >
            <pre>{b.thinking}</pre>
          </OutputDisclosure>
        ))}
      {text && (
        <Markdown
          remarkPlugins={[remarkGfm]}
          components={{
            a: ({ href, children }) => (
              <a
                href={href}
                target="_blank"
                rel="noreferrer"
                onClick={(event) => {
                  if (href && !/^https?:\/\//.test(href)) {
                    event.preventDefault();
                    onOpen(href);
                  }
                }}
              >
                {children}
              </a>
            ),
            code: ({ children, className }) => {
              const path = String(children).trim();
              return (
                <code
                  className={className}
                  onClick={() => {
                    if (
                      !className &&
                      /\.(?:[cm]?[jt]sx?|py|rs|go|c|cpp|h|md|json|ya?ml|toml|css|html|txt|ps1|sh)(?::\d+)?(?:#L\d+)?$/i.test(
                        path,
                      )
                    )
                      onOpen(path);
                  }}
                >
                  {children}
                </code>
              );
            },
          }}
        >
          {text}
        </Markdown>
      )}
      {blocks
        .filter((b) => b.type === "toolCall")
        .map((b, i) => (
          <ToolView
            key={i}
            call={b}
            result={toolResults?.get(b)}
            pending={b.id !== undefined && pendingTools.has(b.id)}
            expanded={!display.collapseTools}
          />
        ))}
      {message.errorMessage && (
        <p className="error-text">{message.errorMessage}</p>
      )}
    </article>
  );
}

function App() {
  const operations = useOperations((s) => s.items);
  const operation = Object.values(operations).at(-1);
  const switchingAgent = Object.keys(operations).some((key) =>
    key.startsWith("profiles.activate:"),
  );
  const state = useApp(),
    { project, conversation, snapshots, tabs, activeTab } = state,
    snapshot = conversation ? snapshots[conversation.id] : undefined;
  const workspaceTabs = useApp(
    useShallow((s) =>
      s.tabs.filter((t) => t.projectId === s.project?.id).map((t) => t.data.path),
    ),
  );
  const [theme, setTheme] = useState("dark"),
    [layout, setLayout] = useState("full"),
    [sidebar, setSidebar] = useState(true),
    [tree, setTree] = useState(false),
    [modal, setModal] = useState<Modal>(),
    [fileMenu, setFileMenu] = useState<{
      x: number;
      y: number;
      actions: FileMenuAction[];
      trigger: HTMLElement | null;
    }>(),
    [query, setQuery] = useState(""),
    [archived, setArchived] = useState(false),
    [defaultModel, setDefaultModel] = useState<{
      provider: string;
      id: string;
    } | null>(null),
    [defaultAgent, setDefaultAgent] = useState<{ name: string | null } | null>(
      null,
    ),
    [draft, setDraft] = useState(""),
    [profiles, setProfiles] = useState<ProfileItem[]>([]),
    [runtime, setRuntime] = useState<Record<string, unknown>>(),
    [git, setGit] = useState<{
      state?: { enabled?: boolean; branch?: string };
      branch?: string;
      reason?: string;
    }>(),
    [terminalTabs, setTerminalTabs] = useState<
      { id: string; projectId: string; title: string }[]
    >([]),
    [terminalId, setTerminalId] = useState<string>(),
    [selection, setSelection] = useState(""),
    [selectedRound, setSelectedRound] = useState<Round>(),
    [nodePreview, setNodePreview] = useState(false),
    [unread, setUnread] = useState(false),
    [legacyChatWidth, setLegacyChatWidth] = useState<number>(),
    [paneSizes, setPaneSizes] = useState<PaneSizes>({}),
    [diffBase, setDiffBase] = useState<{ oid: string; title: string }>(),
    [loadingProject, setLoadingProject] = useState(false);
  const messages = useRef<HTMLDivElement>(null),
    stick = useRef(true),
    composer = useRef<HTMLTextAreaElement>(null),
    draftTimer = useRef<ReturnType<typeof setTimeout>>(undefined),
    settingsRef = useRef<Record<string, unknown>>({});
  const submitting = useRef(false);
  const listRequests = useRef(new Map<string, symbol>());
  const projectSelection = useRef<symbol>(undefined);
  const tab = tabs.find(
      (t) => t.key === activeTab && t.projectId === project?.id,
    ),
    running = snapshot?.state === "running" || snapshot?.state === "stopping";
  const saveSettings = (patch: Record<string, unknown>) => {
    settingsRef.current = { ...settingsRef.current, ...patch };
    void api.invoke("settings.save", { settings: patch }).catch(report);
  };
  const persistWorkspace = (projectId: string, patch: WorkspaceLayout) => {
    const workspaces = (settingsRef.current.workspaces ?? {}) as Record<
      string,
      WorkspaceLayout
    >;
    saveSettings({
      workspaces: {
        ...workspaces,
        [projectId]: { ...workspaces[projectId], ...patch },
      },
    });
  };
  const refreshList = async (projectId = project?.id, sync = false) => {
    if (!projectId) return;
    const request = Symbol();
    listRequests.current.set(projectId, request);
    try {
      const conversations = await api.invoke<Conversation[]>(
        sync ? "conversations.sync" : "conversations.list",
        { projectId },
      );
      const store = useApp.getState();
      if (listRequests.current.get(projectId) === request) {
        store.set({
          conversationsByProject: {
            ...store.conversationsByProject,
            [projectId]: conversations,
          },
        });
      }
      return conversations;
    } finally {
      if (listRequests.current.get(projectId) === request)
        listRequests.current.delete(projectId);
    }
  };
  const refreshGit = async () => {
    if (project)
      setGit(await api.invoke("git.inspect", { projectId: project.id }));
  };
  const openConversation = async (c: Conversation) => {
    if (useApp.getState().project?.id !== c.projectId) return;
    const current = useApp.getState().conversation;
    const sameSelection = current?.id === c.id;
    if (!sameSelection) setDraft(c.draft);
    state.set({ conversation: sameSelection ? current : c, error: undefined });
    if ((c.completedAt ?? 0) > (c.reviewedAt ?? 0)) {
      await api.invoke("conversations.update", {
        conversationId: c.id,
        reviewedAt: Date.now(),
      });
      void refreshList(c.projectId).catch(report);
    }
    setTree(false);
    setSelectedRound(undefined);
    stick.current = true;
    try {
      const snap = await api.invoke<Snapshot>("conversations.open", {
        conversationId: c.id,
      });
      useApp.getState().accept(c.id, snap);
      if (useApp.getState().conversation?.id !== c.id) return;
      saveSettings({ activeConversation: c.id });
      persistWorkspace(c.projectId, { activeConversation: c.id });
    } catch (e) {
      report(e);
    }
  };
  const openProject = async (
    p: Project,
    selectedConversation?: Conversation,
  ) => {
    if (p.id === useApp.getState().project?.id && selectedConversation) {
      await openConversation(selectedConversation);
      return;
    }
    const request = Symbol();
    projectSelection.current = request;
    const isCurrent = () =>
      projectSelection.current === request &&
      useApp.getState().project?.id === p.id;
    setDiffBase(undefined);
    setLoadingProject(true);
    const workspace = (
      (settingsRef.current.workspaces ?? {}) as Record<string, WorkspaceLayout>
    )[p.id];
    setLayout(
      workspace?.layout || String(settingsRef.current.layout || "full"),
    );
    setLegacyChatWidth(
      workspace?.chatWidth ||
        Number(settingsRef.current.chatWidth) ||
        undefined,
    );
    setPaneSizes(workspace?.paneSizes ?? {});
    state.set({ project: p, conversation: undefined });
    setGit(undefined);
    setDraft("");
    const conversations = (await refreshList(p.id, true)) ?? [];
    if (!isCurrent()) return;
    saveSettings({ activeProject: p.id });
    const saved =
      selectedConversation ||
      conversations.find(
        (c) =>
          c.id ===
            (workspace?.activeConversation ||
              settingsRef.current.activeConversation) && !c.archived,
      ) ||
      conversations.find((c) => !c.archived);
    if (saved && !useApp.getState().conversation)
      await openConversation(saved);
    if (!isCurrent()) return;
    const drafts = await api.invoke<Record<string, string>>("files.drafts", {
      projectId: p.id,
    });
    const paths = new Set([
      ...(workspace?.tabs ?? []),
      ...Object.keys(drafts),
    ]);
    for (const path of paths) {
      if (!isCurrent()) return;
      if (editorTab(p.id + ":" + path)) continue;
      try {
        const restored = await loadEditorTab(
          p.id,
          path,
          Object.hasOwn(drafts, path) ? drafts[path] : undefined,
        );
        if (!isCurrent()) return;
        if (!editorTab(restored.key))
          state.set({ tabs: [...useApp.getState().tabs, restored] });
      } catch (error) {
        if ((error as { code?: string }).code !== "FILE_MISSING")
          report(error);
      }
    }
    if (!isCurrent()) return;
    state.set({
      activeTab:
        (workspace?.activeTab &&
          editorTab(p.id + ":" + workspace.activeTab)?.key) ||
        useApp.getState().tabs.find((t) => t.projectId === p.id)?.key,
    });
    void api
      .invoke<{ profiles: ProfileItem[] }>("profiles.list", {
        projectId: p.id,
      })
      .then((c) => {
        if (isCurrent()) setProfiles(c.profiles);
      })
      .catch(report);
    try {
      const next = await api.invoke<typeof git>("git.inspect", {
        projectId: p.id,
      });
      if (isCurrent()) setGit(next);
    } finally {
      if (isCurrent()) setLoadingProject(false);
    }
  };
  const newConversation = async (target = project) => {
    if (!target) return;
    if (useApp.getState().project?.id !== target.id) await openProject(target);
    if (useApp.getState().project?.id !== target.id) return;
    const result = await api.invoke<{
      conversation: Conversation;
      snapshot: Snapshot;
    }>("conversations.create", { projectId: target.id });
    await refreshList(target.id);
    state.accept(result.conversation.id, result.snapshot);
    if (useApp.getState().project?.id !== target.id) return;
    await openConversation(result.conversation);
    composer.current?.focus();
  };
  const chooseProject = async () => {
    setModal({
      title: "新建项目",
      body: (
        <NewProject
          onCreate={async (name, path) => {
            const p = await api.invoke<Project>("projects.add", { name, path });
            state.set({
              projects: await api.invoke<Project[]>("projects.list"),
            });
            setModal(undefined);
            await openProject(p);
          }}
        />
      ),
    });
  };
  const confirmDeleteProject = (target: Project) =>
    setModal({
      title: "删除项目",
      body: (
        <div>
          <p>
            删除“{target.name}”及其对话列表记录？项目文件、原生会话、Git
            历史和恢复记录保留。请先关闭项目终端。
          </p>
          <div className="panel-actions">
            <button onClick={() => setModal(undefined)}>取消</button>
            <button
              className="danger"
              onClick={() => void deleteProject(target).catch(report)}
            >
              确认删除项目
            </button>
          </div>
        </div>
      ),
    });
  const deleteProject = async (target: Project, keepEditorDrafts = false) => {
    const params = { projectId: target.id };
    const localDrafts = () =>
      useApp.getState().tabs.filter((t) => t.projectId === target.id && t.dirty);
    try {
      if (keepEditorDrafts) {
        const drafts = await api.invoke<Record<string, string>>(
          "files.drafts",
          params,
        );
        if (localDrafts().some((t) => drafts[t.data.path] !== t.text))
          throw new Error(
            "有草稿尚未写入应用数据，请先从编辑器复制内容或重试保存。",
          );
      } else if (localDrafts().length) {
        throw Object.assign(new Error("存在未保存文件。"), {
          code: "UNSAVED_BUFFERS",
        });
      }
      await api.invoke("projects.delete", { ...params, keepEditorDrafts });
    } catch (error) {
      if ((error as { code?: string }).code !== "UNSAVED_BUFFERS") {
        setModal(undefined);
        throw error;
      }
      const drafts = await api.invoke<Record<string, string>>(
        "files.drafts",
        params,
      );
      const draftEntries = Object.entries({
        ...drafts,
        ...Object.fromEntries(localDrafts().map((t) => [t.data.path, t.text])),
      });
      setModal({
        title: "项目有未保存的文件草稿",
        body: (
          <div>
            <p>
              可以查看并复制以下草稿。保留草稿并删除项目后，重新添加同一目录即可再次查看。
            </p>
            {draftEntries.map(([path, text]) => (
              <details key={path}>
                <summary>{path}</summary>
                <textarea
                  aria-label={path + " 草稿"}
                  value={text}
                  readOnly
                  rows={6}
                  cols={50}
                />
              </details>
            ))}
            <div className="panel-actions">
              <button onClick={() => setModal(undefined)}>取消</button>
              <button
                className="danger"
                onClick={() => void deleteProject(target, true).catch(report)}
              >
                保留草稿并删除项目
              </button>
            </div>
          </div>
        ),
      });
      return;
    }
    const projects = await api.invoke<Project[]>("projects.list");
    const conversationsByProject = {
      ...useApp.getState().conversationsByProject,
    };
    delete conversationsByProject[target.id];
    listRequests.current.delete(target.id);
    const remainingTabs = useApp
      .getState()
      .tabs.filter((t) => t.projectId !== target.id);
    if (useApp.getState().project?.id !== target.id) {
      state.set({ projects, conversationsByProject, tabs: remainingTabs });
      setModal(undefined);
      return;
    }
    clearTimeout(draftTimer.current);
    state.set({
      projects,
      project: undefined,
      conversation: undefined,
      conversationsByProject,
      tabs: remainingTabs,
      activeTab: undefined,
      error: undefined,
    });
    setLoadingProject(false);
    setDraft("");
    setProfiles([]);
    setGit(undefined);
    setModal(undefined);
    saveSettings({ activeProject: undefined, activeConversation: undefined });
    if (projects[0]) await openProject(projects[0]);
  };
  const deleteConversation = (target: Conversation) =>
    setModal({
      title: "删除对话",
      body: (
        <div>
          <p>
            确定删除“{target.title}
            ”？它将从活动和归档列表中移除。原生会话文件、项目文件、Git
            历史及诊断备份保留，可通过导入 JSONL 找回历史。
          </p>
          {target.draft && <p>此对话有未发送草稿，删除后将不再显示。</p>}
          <div className="panel-actions">
            <button onClick={() => setModal(undefined)}>取消</button>
            <button
              className="danger"
              onClick={() =>
                void (async () => {
                  clearTimeout(draftTimer.current);
                  await api.invoke("conversations.delete", {
                    conversationId: target.id,
                  });
                  if (useApp.getState().conversation?.id === target.id) {
                    state.set({ conversation: undefined, error: undefined });
                    setDraft("");
                    setSelectedRound(undefined);
                    saveSettings({ activeConversation: undefined });
                    persistWorkspace(target.projectId, {
                      activeConversation: undefined,
                    });
                  }
                  await refreshList(target.projectId);
                  setModal(undefined);
                })().catch(report)
              }
            >
              确认删除对话
            </button>
          </div>
        </div>
      ),
    });
  const updateDraft = (value: string) => {
    setDraft(value);
    if (!conversation) return;
    clearTimeout(draftTimer.current);
    const id = conversation.id;
    const { conversationsByProject } = useApp.getState();
    const list = conversationsByProject[conversation.projectId];
    state.set({
      ...(list && {
        conversationsByProject: {
          ...conversationsByProject,
          [conversation.projectId]: list.map((c) =>
            c.id === id ? { ...c, draft: value } : c,
          ),
        },
      }),
      conversation: { ...conversation, draft: value },
    });
    void api
      .invoke("conversations.update", { conversationId: id, draft: value })
      .catch(report);
  };
  const send = async () => {
    if (
      !conversation ||
      !snapshot ||
      !draft.trim() ||
      submitting.current ||
      snapshot.state === "stopping"
    )
      return;
    clearTimeout(draftTimer.current);
    submitting.current = true;
    try {
      await api.invoke("conversations.update", {
        conversationId: conversation.id,
        draft,
      });
      await api.invoke(running ? "chat.steer" : "chat.send", {
        conversationId: conversation.id,
        text: draft,
        ...(!running ? { expectedRevision: snapshot.revision } : {}),
      });
      stick.current = true;
      const latest = useApp.getState().conversation;
      if (latest?.id === conversation.id && latest.draft === draft) {
        setDraft("");
        useApp.getState().set({ conversation: { ...latest, draft: "" } });
        await api.invoke("conversations.update", {
          conversationId: conversation.id,
          draft: "",
        });
      }
      await refreshList(conversation.projectId);
    } catch (e) {
      report(e);
    } finally {
      submitting.current = false;
    }
  };
  const openFile = async (path: string) => {
    if (!project) return;
    try {
      path = decodeURIComponent(path);
    } catch {
      /* plain native path */
    }
    const position = /(?::(\d+)|#L(\d+))$/.exec(path);
    const line = position ? Number(position[1] || position[2]) : undefined;
    if (position) path = path.slice(0, position.index);
    if (
      path.toLowerCase().startsWith(project.path.toLowerCase() + "\\") ||
      path.startsWith(project.path + "/")
    )
      path = path.slice(project.path.length + 1);
    path = path.replace(/^\.\//, "");
    const key = project.id + ":" + path,
      existing = useApp.getState().tabs.find((t) => t.key === key);
    if (existing) {
      state.set({
        activeTab: key,
        tabs: useApp
          .getState()
          .tabs.map((t) => (t.key === key ? { ...t, line } : t)),
      });
      return;
    }
    const opened = await loadEditorTab(project.id, path);
    if (useApp.getState().project?.id !== project.id) return;
    state.set({
      tabs: editorTab(key)
        ? useApp.getState().tabs
        : [...useApp.getState().tabs, { ...opened, line }],
      activeTab: key,
    });
  };
  const saveFile = async () => {
    const { activeTab, project } = useApp.getState();
    if (activeTab && editorTab(activeTab)?.projectId === project?.id)
      await saveEditorFile(activeTab);
  };
  const discardTab = async (current: EditorTab) => {
    await clearEditorDraft(current);
    const { activeTab, tabs } = useApp.getState();
    const remaining = tabs.filter((t) => t.key !== current.key);
    state.set({
      tabs: remaining,
      activeTab: activeTab === current.key
        ? remaining.find((t) => t.projectId === current.projectId)?.key
        : activeTab,
    });
    setModal(undefined);
  };
  const closeTab = async (key: string) => {
    await saveEditorFile(key);
    const current = editorTab(key);
    if (!current) return;
    if (!current.dirty) {
      await discardTab(current);
      return;
    }
    setModal({
      title: "文件有未保存内容",
      body: (
        <div>
          <p>
            {current.data.path} 有未保存内容。
            {current.missing ? "可返回编辑器复制草稿。" : "可返回编辑器继续处理。"}
          </p>
          <div className="panel-actions">
            <button onClick={() => setModal(undefined)}>返回编辑</button>
            <button className="danger" onClick={() => void discardTab(current).catch(report)}>
              放弃草稿并关闭
            </button>
          </div>
        </div>
      ),
    });
  };
  const compareFile = async () => {
    if (!tab || !project || tab.missing) return;
    const disk = await api.invoke<FileData>("files.read", {
        projectId: project.id,
        path: tab.data.path,
      }),
      diff = tab.conflict
        ? { original: disk.content, modified: tab.text, binary: false }
        : await api.invoke<{
            original: string;
            modified: string;
            binary: boolean;
          }>("files.diff", { projectId: project.id, path: tab.data.path });
    setModal({
      title: "文件比较 · " + tab.data.path,
      body: (
        <div className="diff-panel">
          <Suspense fallback="加载编辑器…">
            {diff.binary ? (
              <p>二进制文件不提供文本 Diff；Git 中保留完整二进制版本。</p>
            ) : (
              <Editor path={tab.data.path} value="" theme={theme} diff={diff} />
            )}
          </Suspense>
          {tab.conflict && (
            <div className="panel-actions">
              <button
                onClick={() =>
                  void clearEditorDraft(tab).then(() => {
                    updateEditorTab(tab.key, {
                      data: disk,
                      text: disk.content,
                      dirty: false,
                      conflict: false,
                      missing: false,
                      saveError: undefined,
                    });
                    setModal(undefined);
                    void refreshEditorFile(tab.key);
                  }).catch(report)
                }
              >
                采用磁盘内容
              </button>
              <button
                disabled={disk.readonly}
                onClick={() => {
                  updateEditorTab(tab.key, { data: disk, conflict: false, missing: false });
                  setModal(undefined);
                  void saveEditorFile(tab.key).catch(report);
                }}
              >
                用草稿覆盖此磁盘版本
              </button>
            </div>
          )}
        </div>
      ),
    });
  };
  const nodeDiff = async (round: Round, asBase = false) => {
    if (!conversation || !project) return;
    const preview = await api.invoke<{ point: { oid: string }; files: string }>(
      "git.preview",
      { conversationId: conversation.id, entryId: round.tailId },
    );
    if (asBase) {
      setDiffBase({
        oid: preview.point.oid,
        title: round.question.slice(0, 40),
      });
      return;
    }
    setModal({
      title: "节点文件 Diff",
      body: (
        <div>
          <p>
            {diffBase
              ? "比较起点：" + diffBase.title + " ↔ 当前所选节点"
              : "所选检查点 ↔ 当前磁盘文件"}
          </p>
          <pre>{preview.files || "当前磁盘相对所选节点无变更"}</pre>
          <TextDialog
            label="项目内文件路径（可查看已删除文件）"
            value={tab?.data.path}
            onSubmit={(path) =>
              void api
                .invoke<{
                  original: string;
                  modified: string;
                  binary: boolean;
                }>("files.diff", {
                  projectId: project.id,
                  path,
                  oid: diffBase?.oid || preview.point.oid,
                  ...(diffBase ? { otherOid: preview.point.oid } : {}),
                })
                .then((diff) =>
                  setModal({
                    title: "节点 Diff · " + path,
                    body: diff.binary ? (
                      <p>
                        二进制文件不提供文本 Diff；Git 中保留完整二进制版本。
                      </p>
                    ) : (
                      <div className="diff-panel">
                        <Suspense fallback="加载 Diff…">
                          <Editor
                            path={path}
                            value=""
                            theme={theme}
                            diff={diff}
                          />
                        </Suspense>
                      </div>
                    ),
                  }),
                )
                .catch(report)
            }
          />
          {diffBase && (
            <button
              onClick={() => {
                setDiffBase(undefined);
                setModal(undefined);
              }}
            >
              清除比较起点
            </button>
          )}
        </div>
      ),
    });
  };
  const activate = async (name: string | null) => {
    if (!conversation || !snapshot) return;
    try {
      const next = await api.invoke<Snapshot>("profiles.activate", {
        conversationId: conversation.id,
        name,
        expectedRevision:
          useApp.getState().snapshots[conversation.id]?.revision ??
          snapshot.revision,
      });
      state.accept(conversation.id, next);
      state.set({ error: undefined });
      setModal(undefined);
      await refreshList();
    } catch (e) {
      if (
        (e as { code?: string }).code === "CAPABILITY_DENIED" &&
        project &&
        !project.trusted
      ) {
        const targetProject = project;
        const targetConversation = conversation;
        setModal({
          title: "授权并切换 Agent",
          body: (
            <div>
              <p>
                Agent {name} 需要执行项目能力。是否信任“{project.name}
                ”的项目上下文和显式选中的扩展 /
                MCP？这些能力可能执行程序和访问文件或网络。
              </p>
              <div className="panel-actions">
                <button onClick={() => setModal(undefined)}>取消</button>
                <button
                  className="primary"
                  onClick={() =>
                    void (async () => {
                      await api.invoke("projects.update", {
                        projectId: targetProject.id,
                        trusted: true,
                      });
                      const updated = { ...targetProject, trusted: true };
                      useApp.getState().set({
                        projects: useApp
                          .getState()
                          .projects.map((p) =>
                            p.id === updated.id ? updated : p,
                          ),
                      });
                      if (
                        useApp.getState().project?.id !== updated.id ||
                        useApp.getState().conversation?.id !==
                          targetConversation.id
                      ) {
                        setModal(undefined);
                        return;
                      }
                      state.set({ project: updated });
                      setModal(undefined);
                      const next = await api.invoke<Snapshot>(
                        "profiles.activate",
                        {
                          conversationId: targetConversation.id,
                          name,
                          expectedRevision:
                            useApp.getState().snapshots[targetConversation.id]
                              ?.revision,
                        },
                      );
                      state.accept(targetConversation.id, next);
                      state.set({ error: undefined });
                      await refreshList(updated.id);
                    })().catch(report)
                  }
                >
                  信任项目并切换
                </button>
              </div>
            </div>
          ),
        });
        return;
      }
      report(e);
    }
  };
  const navigate = async (round: Round, before: boolean) => {
    if (!conversation || !snapshot) return;
    try {
      if (git?.state?.enabled) {
        const preview = await api.invoke<{
          diskRevision: string;
          diff: string;
        }>("git.preview", {
          conversationId: conversation.id,
          entryId: before ? round.headId : round.tailId,
          before,
        });
        setModal({
          title: "恢复文件版本预览",
          body: (
            <div>
              <p>
                将切换真实项目文件和对话上下文。当前文件会先保存为可恢复备份；忽略文件不纳入检查点。
              </p>
              <pre>{preview.diff || "目标与当前文件相同"}</pre>
              <div className="panel-actions">
                <button onClick={() => setModal(undefined)}>取消</button>
                <button
                  className="primary"
                  onClick={() =>
                    void api
                      .invoke<{ snapshot: Snapshot; editorText?: string }>(
                        "git.restore",
                        {
                          conversationId: conversation.id,
                          entryId: before ? round.headId : round.tailId,
                          before,
                          expectedRevision: snapshot.revision,
                          diskRevision: preview.diskRevision,
                        },
                      )
                      .then((result) => {
                        state.accept(conversation.id, result.snapshot);
                        if (result.editorText) updateDraft(result.editorText);
                        setModal(undefined);
                        setNodePreview(false);
                        void refreshGit();
                      })
                      .catch(report)
                  }
                >
                  备份当前文件并恢复
                </button>
              </div>
            </div>
          ),
        });
      } else {
        const result = await api.invoke<{
          snapshot: Snapshot;
          editorText?: string;
        }>("tree.navigate", {
          conversationId: conversation.id,
          entryId: before ? round.headId : round.tailId,
          before,
          expectedRevision: snapshot.revision,
        });
        state.accept(conversation.id, result.snapshot);
        if (result.editorText) updateDraft(result.editorText);
        setNodePreview(false);
        setTree(false);
      }
    } catch (e) {
      report(e);
    }
  };
  const showFileMenu = (event: MouseEvent, item?: FileItem) => {
    if (!project) return;
    event.preventDefault();
    event.stopPropagation();
    const owner = project;
    const path = item?.path ?? "";
    const operation = (rename: boolean, directory = false) => {
      setModal({
        title: rename ? "重命名" : directory ? "新建文件夹" : "新建文件",
        body: (
          <FileNameForm
            initial={rename ? item?.name : ""}
            onSubmit={async (name) => {
              // Check local drafts too: their persistence request may still be in flight.
              if (
                rename &&
                useApp
                  .getState()
                  .tabs.some((tab) => tab.projectId === owner.id && tab.dirty)
              )
                throw new Error("存在未保存文件，请先保存或放弃草稿后重命名。");
              const result = await api.invoke<{ path: string }>(
                rename ? "files.rename" : "files.create",
                {
                  projectId: owner.id,
                  path,
                  name,
                  ...(!rename ? { directory } : {}),
                },
              );
              if (rename) {
                const current = useApp.getState();
                let nextActive = current.activeTab;
                const nextTabs = current.tabs.map((tab) => {
                  if (
                    tab.projectId !== owner.id ||
                    (tab.data.path !== path &&
                      !tab.data.path.startsWith(path + "\\") &&
                      !tab.data.path.startsWith(path + "/"))
                  )
                    return tab;
                  const nextPath =
                    result.path + tab.data.path.slice(path.length);
                  const key = owner.id + ":" + nextPath;
                  if (tab.key === current.activeTab) nextActive = key;
                  return { ...tab, key, data: { ...tab.data, path: nextPath } };
                });
                current.set({ tabs: nextTabs, activeTab: nextActive });
              }
              setModal(undefined);
              if (
                !rename &&
                !directory &&
                useApp.getState().project?.id === owner.id
              )
                await openFile(result.path);
            }}
          />
        ),
      });
    };
    const invoke =
      (method: "files.reveal" | "files.copyPath", relative?: boolean) => () => {
        void api
          .invoke(method, {
            projectId: owner.id,
            path,
            ...(relative !== undefined ? { relative } : {}),
          })
          .catch(report);
      };
    const actions: FileMenuAction[] = [];
    if (item) actions.push({ label: "重命名", run: () => operation(true) });
    if (!item || item.directory)
      actions.push(
        { label: "新建文件", run: () => operation(false) },
        { label: "新建文件夹", run: () => operation(false, true) },
      );
    if (!item || !item.directory)
      actions.push({
        label: "在资源管理器中查看",
        run: invoke("files.reveal"),
      });
    if (item)
      actions.push(
        { label: "复制绝对路径", run: invoke("files.copyPath", false) },
        { label: "复制相对路径", run: invoke("files.copyPath", true) },
      );
    setFileMenu({
      x: event.clientX,
      y: event.clientY,
      actions,
      trigger:
        event.target instanceof HTMLElement
          ? event.target.closest("button")
          : null,
    });
  };
  const newTerminal = async () => {
    if (!project) return;
    const terminal = await api.invoke<{
      id: string;
      projectId: string;
      title: string;
    }>("terminals.create", { projectId: project.id });
    setTerminalTabs((t) => [...t, terminal]);
    setTerminalId(terminal.id);
  };
  const setAppearance = (value: string) => {
    setTheme(value);
    saveSettings({ theme: value });
  };
  const resizePane = (pane: keyof PaneSizes, size: number) => {
    setPaneSizes((previous) => ({ ...previous, [pane]: size }));
  };
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);
  useEffect(() => {
    if (project && !loadingProject)
      persistWorkspace(project.id, {
        layout,
        paneSizes,
        tabs: workspaceTabs,
        activeTab: tab?.data.path,
      });
  }, [
    project?.id,
    loadingProject,
    workspaceTabs,
    tab?.data.path,
    layout,
    paneSizes,
  ]);
  useEffect(() => {
    const lists = useApp.getState().conversationsByProject;
    for (const p of state.projects) {
      if (!lists[p.id] && !listRequests.current.has(p.id))
        void refreshList(p.id).catch(report);
    }
  }, [state.projects]);
  useEffect(() => {
    void (async () => {
      const settings =
        await api.invoke<Record<string, unknown>>("settings.get");
      settingsRef.current = settings;
      setDefaultModel(
        (settings.defaultModel as { provider: string; id: string }) || null,
      );
      setDefaultAgent(
        (settings.defaultAgent as { name: string | null } | null) ?? null,
      );
      state.set({
        fileVisibility: (settings.fileVisibility as {
          hidden: boolean;
          ignored: boolean;
        }) ?? { hidden: false, ignored: false },
        outputDisplay: {
          collapseThinking:
            (
              settings.outputDisplay as
                | { collapseThinking?: boolean }
                | undefined
            )?.collapseThinking !== false,
          collapseTools:
            (settings.outputDisplay as { collapseTools?: boolean } | undefined)
              ?.collapseTools !== false,
        },
      });
      setTheme(String(settings.theme || "dark"));
      setLayout(String(settings.layout || "full"));
      setLegacyChatWidth(Number(settings.chatWidth) || undefined);
      const projects = await api.invoke<Project[]>("projects.list");
      state.set({ projects });
      setRuntime(await api.invoke("runtime.inspect"));
      const p = projects.find(
        (p) => p.id === settings.activeProject && !p.missing,
      );
      if (p && !useApp.getState().project) await openProject(p);
    })().catch(report);
    return () => clearTimeout(draftTimer.current);
  }, []);
  useEffect(
    () =>
      api.subscribe((event) => {
        const store = useApp.getState();
        if (
          (event.type === "agentStatus" || event.type === "outputMetrics") &&
          event.conversationId
        ) {
          const existing = store.snapshots[event.conversationId];
          if (
            !existing ||
            event.hostGeneration !== existing.generation ||
            (event.sequence ?? 0) <= existing.sequence
          )
            return;
          const status =
            event.type === "outputMetrics"
              ? { outputMetrics: event.payload as Snapshot["outputMetrics"] }
              : (event.payload as Pick<
                  Snapshot,
                  "activity" | "extensionStatus"
                >);
          store.set({
            snapshots: {
              ...store.snapshots,
              [event.conversationId]: {
                ...existing,
                ...status,
                sequence: event.sequence!,
              },
            },
          });
          return;
        }
        if (event.type === "widget" && event.conversationId) {
          const id = event.conversationId;
          const payload = event.payload as { key: string; lines?: string[] };
          const previous = store.widgets[id];
          const items =
            previous?.generation === event.hostGeneration
              ? { ...previous.items }
              : {};
          if (payload.lines?.length)
            items[payload.key] = widgetLines(payload.lines);
          else delete items[payload.key];
          store.set({
            widgets: {
              ...store.widgets,
              [id]: { generation: event.hostGeneration, items },
            },
          });
          return;
        }
        if (event.type === "terminal") {
          const p = event.payload as {
            id: string;
            data?: string;
            exitCode?: number;
          };
          if (p.exitCode !== undefined) terminalBacklog.delete(p.id);
          if (p.data)
            terminalBacklog.set(
              p.id,
              ((terminalBacklog.get(p.id) || "") + p.data).slice(-256000),
            );
          return;
        }
        if (event.type === "error") {
          const error = event.payload as { message?: string; code?: string };
          if (error.message)
            store.set({
              error: {
                code: error.code || "PI_NOTICE",
                message: error.message,
                retryable: true,
              },
            });
          return;
        }
        if (event.type === "notice" && event.conversationId) {
          const existing = store.snapshots[event.conversationId];
          if (
            !existing ||
            event.hostGeneration !== existing.generation ||
            (event.sequence ?? 0) <= existing.sequence
          )
            return;
          const notice = event.payload as { message?: string; type?: string };
          const message = notice.message;
          if (message && notice.type === "info") {
            store.set({
              snapshots: {
                ...store.snapshots,
                [event.conversationId]: {
                  ...existing,
                  sequence: event.sequence!,
                  extensionStatus: {
                    ...existing.extensionStatus,
                    notice: message,
                  },
                },
              },
            });
          } else if (message)
            store.set({
              snapshots: {
                ...store.snapshots,
                [event.conversationId]: {
                  ...existing,
                  sequence: event.sequence!,
                  warnings: [
                    ...new Set([...(existing.warnings ?? []), message]),
                  ].slice(-32),
                },
              },
            });
          return;
        }
        const id = event.conversationId;
        if (event.type === "snapshot" && id) {
          const next = event.payload as Snapshot,
            previous = store.snapshots[id];
          if (
            previous &&
            event.hostGeneration &&
            event.hostGeneration !== previous.generation
          )
            return;
          if (previous && event.sequence && previous.sequence > event.sequence)
            return;
          store.accept(id, next);
          if (
            next.state === "idle" &&
            previous &&
            (previous.state === "running" || previous.state === "stopping")
          ) {
            const projectId =
              event.projectId ||
              Object.entries(store.conversationsByProject).find(([, list]) =>
                list?.some((c) => c.id === id),
              )?.[0];
            void (async () => {
              if (store.conversation?.id === id)
                await api.invoke("conversations.update", {
                  conversationId: id,
                  reviewedAt: Date.now(),
                });
              if (projectId) await refreshList(projectId);
            })().catch(report);
          }
        }
        if (event.type === "stream" && id) {
          const existing = store.snapshots[id];
          if (
            !existing ||
            event.hostGeneration !== existing.generation ||
            event.revision === undefined ||
            event.revision < existing.revision
          )
            return;
          const message = event.payload as Message;
          if (message.role === "assistant")
            store.set({
              streams: {
                ...store.streams,
                [id]: { message, revision: event.revision },
              },
            });
        }
        if (event.type === "ui" && id) {
          const p = event.payload as {
              id: string;
              kind: string;
              title: string;
              options?: unknown;
            },
            answer = (value: string | boolean | null) => {
              void api
                .invoke("ui.respond", { conversationId: id, uiId: p.id, value })
                .catch(report);
              setModal(undefined);
            };
          setModal({
            title: p.title,
            onCancel: () => answer(null),
            body:
              p.kind === "select" ? (
                <div className="choice-list">
                  {(p.options as string[]).map((o) => (
                    <button key={o} onClick={() => answer(o)}>
                      {o}
                    </button>
                  ))}
                  <button onClick={() => answer(null)}>取消</button>
                </div>
              ) : p.kind === "confirm" ? (
                <div>
                  <p>{String(p.options ?? "")}</p>
                  <button onClick={() => answer(false)}>取消</button>
                  <button onClick={() => answer(true)}>确认</button>
                </div>
              ) : (
                <TextDialog
                  label={String(p.options ?? "输入")}
                  onSubmit={answer}
                />
              ),
          });
        }
        if (event.type === "fileChanged" && event.projectId) {
          const path = (event.payload as { path: string }).path;
          for (const tab of store.tabs.filter(
            (t) => t.projectId === event.projectId &&
              t.data.path.replaceAll("\\", "/").toLowerCase() ===
                path.replaceAll("\\", "/").toLowerCase(),
          )) {
            void refreshEditorFile(tab.key);
          }
        }
      }),
    [],
  );
  useEffect(() => {
    if (stick.current) {
      messages.current?.scrollTo({ top: messages.current.scrollHeight });
      setUnread(false);
    } else setUnread(true);
  }, [snapshot?.messages, state.streams[conversation?.id || ""]]);
  useEffect(() => {
    const listener = (event: KeyboardEvent) => {
      if (event.ctrlKey && event.key === "s") {
        event.preventDefault();
        void saveFile().catch(report);
      }
      if (event.ctrlKey && event.key === "n") {
        event.preventDefault();
        void newConversation().catch(report);
      }
      if (event.ctrlKey && event.key === "b") {
        event.preventDefault();
        setSidebar((v) => !v);
      }
      if (event.ctrlKey && event.key === "p" && !event.shiftKey) {
        event.preventDefault();
        setModal({
          title: "快速打开项目文件",
          body: (
            <TextDialog
              label="项目内相对路径"
              onSubmit={(path) => {
                void openFile(path).catch(report);
                setModal(undefined);
              }}
            />
          ),
        });
      }
      if (event.ctrlKey && event.shiftKey && event.key.toLowerCase() === "p") {
        event.preventDefault();
        setModal({
          title: "命令",
          body: (
            <div className="choice-list">
              <button
                onClick={() => {
                  setModal(undefined);
                  void newConversation().catch(report);
                }}
              >
                新建对话 · Ctrl+N
              </button>
              <button
                onClick={() => {
                  setTree((v) => !v);
                  setModal(undefined);
                }}
              >
                切换对话树
              </button>
              <button onClick={() => void newTerminal().catch(report)}>
                新建终端
              </button>
            </div>
          ),
        });
      }
      if (event.ctrlKey && event.key === "`") {
        event.preventDefault();
        if (!terminalTabs.some((t) => t.projectId === project?.id))
          void newTerminal().catch(report);
        else
          setTerminalId(
            terminalTabs.find((t) => t.projectId === project?.id)?.id,
          );
      }
    };
    document.addEventListener("keydown", listener);
    return () => document.removeEventListener("keydown", listener);
  }, [project, conversation, tab, snapshot, draft, terminalTabs]);
  const stream = running
    ? state.streams[conversation?.id || ""]?.message
    : undefined;
  const chatRows = useMemo(() => {
    const history = snapshot?.messages ?? [];
    return groupChatMessages(stream ? [...history, stream] : history);
  }, [snapshot?.messages, stream]);
  const pendingTools = new Set(
    running ? snapshot?.activity?.pendingToolCallIds : [],
  );
  const workStatus = agentStatus(snapshot);
  const extensionDetails = Object.entries(snapshot?.extensionStatus ?? {})
    .filter(([key]) => key !== "agent-profile")
    .map(([key, value]) => `${key}: ${value}`)
    .join(" · ");
  return (
    <div
      className={"app layout-" + layout + (sidebar ? "" : " no-sidebar")}
      style={
        {
          "--chat-width":
            legacyChatWidth == null ? undefined : legacyChatWidth + "%",
          "--sidebar-width":
            paneSizes.sidebar == null ? undefined : paneSizes.sidebar + "px",
          "--workspace-width":
            paneSizes.workspace == null ? undefined : paneSizes.workspace + "%",
        } as React.CSSProperties
      }
    >
      <header>
        <span className="brand">
          <span className="pi-mark" aria-hidden="true" />
          <span className="brand-name">
            <small>DESKTOP</small>
          </span>
        </span>
        <div className="breadcrumb" data-project-id={project?.id}>
          {project?.name || "桌面工作区"} <ChevronRight size={13} />
          <span>{conversation?.title || "选择项目开始"}</span>
        </div>
        <div className="header-actions">
          {operation && (
            <span className="operation-status" role="status">
              <span className="spinner" />
              {operation}…
            </span>
          )}
          <select
            aria-label="工作区布局"
            value={layout}
            onChange={(e) => {
              setLayout(e.target.value);
              saveSettings({ layout: e.target.value });
            }}
          >
            <option value="full">完整工作区</option>
            <option value="chat">对话专注</option>
            <option value="files">文件专注</option>
          </select>
          <button title="切换左栏" onClick={() => setSidebar(!sidebar)}>
            <Files size={16} />
          </button>
          <button
            title="切换主题"
            onClick={() => setAppearance(theme === "dark" ? "light" : "dark")}
          >
            {theme === "dark" ? <Sun size={16} /> : <Moon size={16} />}
          </button>
          <button
            title="设置"
            onClick={() =>
              setModal({
                title: "设置与运行时",
                body: (
                  <SettingsPanel
                    project={project}
                    theme={theme}
                    onTheme={setAppearance}
                    onDeleteProject={deleteProject}
                    onActivate={activate}
                    canActivate={!!snapshot && !running && !switchingAgent}
                    onProfilesChanged={(items) => {
                      if (useApp.getState().project?.id === project?.id)
                        setProfiles(items);
                    }}
                    onSyncSessions={async () => {
                      await refreshList(undefined, true);
                      if (conversation)
                        state.accept(
                          conversation.id,
                          await api.invoke<Snapshot>("host.snapshot", {
                            conversationId: conversation.id,
                          }),
                        );
                    }}
                  />
                ),
              })
            }
          >
            <Settings size={16} />
          </button>
        </div>
      </header>
      <aside
        className="sidebar"
        style={
          {
            "--projects-height":
              paneSizes.projects == null ? undefined : paneSizes.projects + "%",
          } as React.CSSProperties
        }
      >
        <section className="projects-pane">
          <button
            className="new-project-button"
            onClick={() => void chooseProject()}
          >
            <Plus size={16} />
            新建项目
          </button>
          <div className="section-head">
            <span>项目</span>
            <div>
              <button
                title="同步 Pi 会话"
                disabled={!project}
                onClick={() => void refreshList(undefined, true).catch(report)}
              >
                <RefreshCw size={14} />
              </button>
              <button
                title="导入 Pi 会话"
                disabled={!project}
                onClick={() => {
                  if (project)
                    void api
                      .invoke<Conversation | null>("conversations.import", {
                        projectId: project.id,
                      })
                      .then(async (c) => {
                        if (c) {
                          await refreshList();
                          await openConversation(c);
                        }
                      })
                      .catch(report);
                }}
              >
                <Import size={14} />
              </button>
              <button
                title={archived ? "查看活动对话" : "查看归档"}
                onClick={() => setArchived(!archived)}
              >
                <Archive size={14} />
              </button>
            </div>
          </div>
          <label className="search">
            <Search size={14} />
            <input
              placeholder="搜索对话"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
          <ProjectList
            projects={state.projects}
            project={project}
            conversation={conversation}
            conversations={state.conversationsByProject}
            query={query}
            archived={archived}
            onOpen={openProject}
            onNew={newConversation}
            onDelete={confirmDeleteProject}
            onConversationDelete={deleteConversation}
            onRename={(c) =>
              setModal({
                title: "重命名对话",
                body: (
                  <TextDialog
                    label="标题"
                    value={c.title}
                    onSubmit={(title) => {
                      void api
                        .invoke("conversations.update", {
                          conversationId: c.id,
                          title,
                        })
                        .then(() => refreshList(c.projectId))
                        .catch(report);
                      setModal(undefined);
                    }}
                  />
                ),
              })
            }
          />
        </section>
        <PaneDivider
          label="调整项目与文件列表高度"
          variable="--projects-height"
          onResize={(size) => resizePane("projects", size)}
        />
        <section className="files-pane">
          <div
            className="section-head files-heading"
            onContextMenu={(event) => showFileMenu(event)}
          >
            <span>
              <Files size={14} />
              文件
            </span>
            <button
              title="快速打开文件"
              onClick={() =>
                setModal({
                  title: "快速打开文件",
                  body: (
                    <TextDialog
                      label="相对路径"
                      onSubmit={(path) => {
                        void openFile(path).catch(report);
                        setModal(undefined);
                      }}
                    />
                  ),
                })
              }
            >
              <Search size={14} />
            </button>
          </div>
          <div
            className="directory-scroll"
            onContextMenu={(event) => showFileMenu(event)}
          >
            {project ? (
              <FileTree
                project={project}
                onOpen={(path) => void openFile(path).catch(report)}
                onContextMenu={showFileMenu}
              />
            ) : (
              <p className="muted">添加项目后浏览文件</p>
            )}
          </div>
        </section>
      </aside>
      <PaneDivider
        label="调整左栏宽度"
        variable="--sidebar-width"
        vertical
        pixels
        onResize={(size) => resizePane("sidebar", size)}
      />
      <main className="conversation-pane">
        <div className="pane-tabs">
          <button
            className={!tree ? "active" : ""}
            onClick={() => setTree(false)}
          >
            <MessageSquare size={14} />
            对话
          </button>
          <button
            className={tree ? "active" : ""}
            disabled={!snapshot}
            onClick={() => setTree(true)}
          >
            <GitBranch size={14} />
            对话树
          </button>
          <span />
          {conversation && (
            <>
              <button
                title="删除当前对话"
                onClick={() => deleteConversation(conversation)}
              >
                <Trash2 size={14} />
              </button>
              <button
                title={conversation.archived ? "恢复对话" : "归档对话"}
                onClick={() =>
                  void api
                    .invoke("conversations.update", {
                      conversationId: conversation.id,
                      archived: !conversation.archived,
                    })
                    .then(() => refreshList())
                    .catch(report)
                }
              >
                <Archive size={14} />
              </button>
              <button
                title="刷新会话"
                onClick={() =>
                  void api
                    .invoke<Snapshot>("host.snapshot", {
                      conversationId: conversation.id,
                    })
                    .then((s) => state.accept(conversation.id, s))
                    .catch(report)
                }
              >
                <RefreshCw size={14} />
              </button>
            </>
          )}
        </div>
        {tree && snapshot ? (
          <div className="tree-container">
            <Suspense fallback="加载对话树…">
              <Tree
                snapshot={snapshot}
                onSelect={(round) => {
                  setSelectedRound(round);
                  setNodePreview(true);
                }}
              />
            </Suspense>
            {nodePreview && selectedRound && (
              <section className="node-details">
                <div className="section-head">
                  <strong>节点预览 · 文件与上下文未改变</strong>
                  <button onClick={() => setNodePreview(false)}>
                    <X size={15} />
                  </button>
                </div>
                <div className="node-scroll">
                  <p>{selectedRound.question || "空分支"}</p>
                  <Markdown remarkPlugins={[remarkGfm]}>
                    {selectedRound.answer}
                  </Markdown>
                  {selectedRound.activities.map((a, i) => (
                    <details key={i}>
                      <summary>{a.name || a.kind}</summary>
                      <pre>{a.output || a.text || a.input}</pre>
                    </details>
                  ))}
                </div>
                <div className="node-actions">
                  <button
                    onClick={() =>
                      void nodeDiff(selectedRound, true).catch(report)
                    }
                  >
                    设为 Diff 起点
                  </button>
                  <button
                    onClick={() => void nodeDiff(selectedRound).catch(report)}
                  >
                    文件 Diff
                  </button>
                  <button
                    disabled={running}
                    onClick={() => void navigate(selectedRound, false)}
                  >
                    回到此轮之后
                  </button>
                  <button
                    disabled={running}
                    onClick={() => void navigate(selectedRound, true)}
                  >
                    编辑问题重试
                  </button>
                  <button
                    disabled={running}
                    onClick={() =>
                      conversation &&
                      snapshot &&
                      void api
                        .invoke<Conversation>("tree.fork", {
                          conversationId: conversation.id,
                          entryId: selectedRound.tailId,
                          expectedRevision: snapshot.revision,
                        })
                        .then(async (c) => {
                          await refreshList();
                          await openConversation(c);
                        })
                        .catch(report)
                    }
                  >
                    派生为新对话
                  </button>
                  <button
                    onClick={() =>
                      setModal({
                        title: "设置节点标签",
                        body: (
                          <TextDialog
                            label="标签"
                            value={selectedRound.label}
                            onSubmit={(label) => {
                              if (conversation)
                                void api
                                  .invoke<Snapshot>("tree.label", {
                                    conversationId: conversation.id,
                                    entryId: selectedRound.tailId,
                                    label,
                                  })
                                  .then((s) => state.accept(conversation.id, s))
                                  .catch(report);
                              setModal(undefined);
                            }}
                          />
                        ),
                      })
                    }
                  >
                    标签
                  </button>
                </div>
              </section>
            )}
          </div>
        ) : (
          <div
            className="messages"
            ref={messages}
            onScroll={() => {
              const e = messages.current;
              if (e)
                stick.current =
                  e.scrollHeight - e.scrollTop - e.clientHeight < 80;
            }}
          >
            {!conversation ? (
              <div className="welcome">
                <Greeting />
              </div>
            ) : !snapshot ? (
              <div className="empty">
                {state.error
                  ? "对话暂时无法打开。请处理下方提示，或新建对话继续工作。"
                  : "正在连接 Pi…"}
              </div>
            ) : !chatRows.length ? (
              <div className="empty conversation-welcome">
                <Greeting key={conversation.id} ready />
              </div>
            ) : (
              chatRows.map(({ key, message, toolResults }) => (
                <MessageView
                  key={`${snapshot.generation}:${key}`}
                  message={message}
                  toolResults={toolResults}
                  pendingTools={pendingTools}
                  onOpen={(path) => void openFile(path).catch(report)}
                />
              ))
            )}
          </div>
        )}
        {!tree && unread && (
          <button
            className="jump-latest"
            onClick={() => {
              stick.current = true;
              messages.current?.scrollTo({
                top: messages.current.scrollHeight,
                behavior: "smooth",
              });
              setUnread(false);
            }}
          >
            回到最新 ↓
          </button>
        )}
        {!!snapshot?.warnings?.length && (
          <details className="warning-banner" role="status">
            <summary>
              部分扩展功能暂不可用 · {snapshot.warnings.length} 条警告
            </summary>
            {snapshot.warnings.map((warning) => (
              <p key={warning}>{warning}</p>
            ))}
          </details>
        )}
        {state.error && (
          <div className="error-banner" role="alert">
            <div>
              <strong>操作提示</strong>
              <p>{state.error.message}</p>
              {state.error.code === "CAPABILITY_DENIED" && project && (
                <button
                  onClick={() =>
                    setModal({
                      title: "项目执行权限",
                      body: (
                        <SettingsPanel
                          project={project}
                          theme={theme}
                          onTheme={setAppearance}
                          onDeleteProject={deleteProject}
                          onActivate={activate}
                          canActivate={
                            !!snapshot && !running && !switchingAgent
                          }
                          onProfilesChanged={(items) => {
                            if (useApp.getState().project?.id === project?.id)
                              setProfiles(items);
                          }}
                          onSyncSessions={async () => {
                            await refreshList();
                            if (conversation)
                              state.accept(
                                conversation.id,
                                await api.invoke<Snapshot>("host.snapshot", {
                                  conversationId: conversation.id,
                                }),
                              );
                          }}
                        />
                      ),
                    })
                  }
                >
                  项目执行权限
                </button>
              )}
              {state.error.code === "CWD_MISMATCH" &&
                conversation &&
                project && (
                  <button
                    onClick={() =>
                      setModal({
                        title: "明确绑定工作目录",
                        body: (
                          <div>
                            <p>
                              仅为当前对话绑定 {project.path}。保留原始历史和
                              cwd
                              记录，并追加新的目录绑定；后续工具在新目录运行。
                            </p>
                            <button onClick={() => setModal(undefined)}>
                              取消
                            </button>
                            <button
                              className="primary"
                              onClick={() =>
                                void api
                                  .invoke<Snapshot>("conversations.bindCwd", {
                                    conversationId: conversation.id,
                                  })
                                  .then((snapshot) => {
                                    state.accept(conversation.id, snapshot);
                                    state.set({ error: undefined });
                                    setModal(undefined);
                                  })
                                  .catch(report)
                              }
                            >
                              绑定本对话并继续
                            </button>
                          </div>
                        ),
                      })
                    }
                  >
                    绑定当前对话到新目录
                  </button>
                )}
              {conversation && (
                <button
                  onClick={() => {
                    state.set({ error: undefined });
                    void openConversation(conversation);
                  }}
                >
                  重试打开对话
                </button>
              )}
            </div>
            <button
              aria-label="关闭提示"
              onClick={() => state.set({ error: undefined })}
            >
              <X size={15} />
            </button>
          </div>
        )}
        <Dashboard snapshot={snapshot} />
        <div className="composer">
          {conversation &&
            state.widgets[conversation.id]?.generation ===
              snapshot?.generation &&
            Object.keys(state.widgets[conversation.id]?.items ?? {}).length >
              0 && (
              <div className="extension-widgets" aria-label="扩展状态">
                {Object.entries(state.widgets[conversation.id].items).map(
                  ([key, lines]) => (
                    <div key={key}>{lines.join("\n")}</div>
                  ),
                )}
              </div>
            )}
          <div className="runtime-options">
            <select
              aria-label="Agent"
              value={snapshot?.profile || ""}
              disabled={!conversation || running || switchingAgent}
              onChange={(e) => {
                const value = e.target.value;
                if (
                  value === "__set_default__" ||
                  value === "__clear_default__"
                ) {
                  const agent =
                    value === "__set_default__"
                      ? { name: snapshot?.profile ?? null }
                      : null;
                  void api
                    .invoke("settings.save", {
                      settings: { defaultAgent: agent },
                    })
                    .then(() => {
                      settingsRef.current = {
                        ...settingsRef.current,
                        defaultAgent: agent,
                      };
                      setDefaultAgent(agent);
                    })
                    .catch(report);
                } else if (value === "__reload_agent__")
                  void activate(snapshot?.profile ?? null);
                else void activate(value || null);
              }}
            >
              <option value="">
                {defaultAgent && defaultAgent.name === null ? "★ " : ""}默认 Pi
              </option>
              {profiles
                .filter((p) => !p.errors.length)
                .map((p) => (
                  <option key={p.filePath} value={p.name}>
                    {defaultAgent?.name === p.name ? "★ " : ""}
                    {p.name}
                  </option>
                ))}
              <optgroup label="当前 Agent">
                <option value="__reload_agent__" disabled={!snapshot?.profile}>
                  重新加载当前 Agent 配置
                </option>
              </optgroup>
              <optgroup label="默认 Agent">
                <option value="__set_default__" disabled={!snapshot}>
                  将当前 Agent 设为默认
                </option>
                {defaultAgent && (
                  <option value="__clear_default__">清除默认 Agent</option>
                )}
              </optgroup>
            </select>
            <select
              aria-label="模型"
              value={
                snapshot?.model
                  ? `${snapshot.model.provider}/${snapshot.model.id}`
                  : ""
              }
              disabled={!conversation || running || switchingAgent}
              onChange={(e) => {
                if (
                  e.target.value === "__set_default__" ||
                  e.target.value === "__clear_default__"
                ) {
                  const model =
                    e.target.value === "__set_default__"
                      ? (snapshot?.model ?? null)
                      : null;
                  void api
                    .invoke("settings.save", {
                      settings: { defaultModel: model },
                    })
                    .then(() => {
                      settingsRef.current = {
                        ...settingsRef.current,
                        defaultModel: model,
                      };
                      setDefaultModel(model);
                    })
                    .catch(report);
                  return;
                }
                const slash = e.target.value.indexOf("/");
                if (conversation)
                  void api
                    .invoke<Snapshot>("options.set", {
                      conversationId: conversation.id,
                      provider: e.target.value.slice(0, slash),
                      model: e.target.value.slice(slash + 1),
                    })
                    .then((s) => state.accept(conversation.id, s))
                    .catch(report);
              }}
            >
              <option value="">选择已认证模型</option>
              {snapshot?.model &&
                !snapshot.models.some((m) => m.id === snapshot.model?.id) && (
                  <option
                    value={`${snapshot.model.provider}/${snapshot.model.id}`}
                  >
                    {snapshot.model.id}
                  </option>
                )}
              {snapshot?.models.map((m) => (
                <option key={m.provider + m.id} value={m.provider + "/" + m.id}>
                  {defaultModel?.provider === m.provider &&
                  defaultModel.id === m.id
                    ? "★ "
                    : ""}
                  {m.name}
                </option>
              ))}
              <optgroup label="默认模型">
                <option value="__set_default__" disabled={!snapshot?.model}>
                  将当前模型设为默认
                </option>
                {defaultModel && (
                  <option value="__clear_default__">清除默认模型</option>
                )}
              </optgroup>
            </select>
            <select
              aria-label="思考强度"
              value={snapshot?.thinking || "off"}
              disabled={!conversation || running || switchingAgent}
              onChange={(e) =>
                conversation &&
                void api
                  .invoke<Snapshot>("options.set", {
                    conversationId: conversation.id,
                    thinking: e.target.value,
                  })
                  .then((s) => state.accept(conversation.id, s))
                  .catch(report)
              }
            >
              {["off", "minimal", "low", "medium", "high", "xhigh", "max"].map(
                (v) => (
                  <option key={v}>{v}</option>
                ),
              )}
            </select>
          </div>
          {!!snapshot?.pendingGuidance?.length && (
            <div className="pending-guidance" role="status">
              <small>指导消息等待送达</small>
              {snapshot.pendingGuidance.map((text, i) => (
                <p key={i}>{text}</p>
              ))}
            </div>
          )}
          <textarea
            ref={composer}
            aria-label="消息输入"
            placeholder={
              conversation
                ? running
                  ? "发送指导，调整当前任务…"
                  : "描述任务，或提出问题…"
                : "先选择项目并新建对话"
            }
            value={draft}
            disabled={!conversation}
            onChange={(e) => updateDraft(e.target.value)}
            onKeyDown={(e) => {
              if (
                e.key === "Enter" &&
                !e.shiftKey &&
                !e.nativeEvent.isComposing
              ) {
                e.preventDefault();
                void send();
              }
            }}
          />
          <div className="composer-footer">
            <small
              className={`agent-work-status${workStatus.busy ? " is-busy" : ""}`}
              role="status"
              aria-label="Agent 工作状态"
              title={[
                snapshot?.profile || "默认 Pi",
                extensionDetails,
                runtime?.offline ? "离线 Provider · 真实 Pi Agent loop" : "",
                running
                  ? "Enter 发送指导 · Shift+Enter 换行"
                  : "Enter 发送 · Shift+Enter 换行",
              ]
                .filter(Boolean)
                .join("\n")}
            >
              <span className="work-indicator" aria-hidden="true" />
              <span>{workStatus.text}</span>
            </small>
            <button
              aria-label={
                running
                  ? snapshot?.state === "stopping"
                    ? "正在暂停"
                    : "暂停生成"
                  : "发送消息"
              }
              title={running ? "中断当前生成，保留已有输出和草稿" : "发送消息"}
              className={`send-button${running ? " is-running" : ""}`}
              disabled={
                !conversation ||
                !snapshot ||
                (!running && !draft.trim()) ||
                snapshot.state === "stopping"
              }
              onClick={() => {
                if (!running) {
                  void send();
                  return;
                }
                if (!conversation || !snapshot) return;
                const id = conversation.id;
                state.accept(id, { ...snapshot, state: "stopping" });
                void api
                  .invoke<Snapshot>("chat.abort", { conversationId: id })
                  .then((s) => state.accept(id, s))
                  .catch((error) => {
                    report(error);
                    void api
                      .invoke<Snapshot>("host.snapshot", { conversationId: id })
                      .then((s) => state.accept(id, s))
                      .catch(report);
                  });
              }}
            >
              {running ? <Pause size={15} /> : <ArrowUp size={15} />}
            </button>
          </div>
        </div>
      </main>
      <PaneDivider
        label="调整聊天与文件预览宽度"
        variable="--workspace-width"
        vertical
        resizeNext
        onResize={(size) => resizePane("workspace", size)}
      />
      <aside
        className="workspace-pane"
        style={
          {
            "--terminal-height":
              paneSizes.terminal == null ? undefined : paneSizes.terminal + "%",
          } as React.CSSProperties
        }
      >
        <section className="editor-pane">
          <div className="file-tabs">
            <span className="file-tabs-scroll">
              {tabs
                .filter((t) => t.projectId === project?.id)
                .map((t) => (
                  <button
                    key={t.key}
                    className={activeTab === t.key ? "active" : ""}
                    onClick={() => state.set({ activeTab: t.key })}
                  >
                    <span>
                      {t.data.path.split(/[\\/]/).at(-1)}
                      {t.dirty ? " ●" : ""}
                    </span>
                    <i
                      role="button"
                      aria-label={"关闭 " + t.data.path}
                      onClick={(e) => {
                        e.stopPropagation();
                        void closeTab(t.key).catch(report);
                      }}
                    >
                      ×
                    </i>
                  </button>
                ))}
            </span>
            <button
              title="比较差异"
              disabled={!tab || tab.missing}
              onClick={() => void compareFile().catch(report)}
            >
              <GitBranch size={15} />
            </button>
            <button
              title="保存文件 Ctrl+S"
              disabled={!tab?.dirty || tab.conflict}
              onClick={() => void saveFile().catch(report)}
            >
              <Save size={15} />
            </button>
          </div>
          {tab?.missing ? (
            <div className="file-conflict" role="status">
              文件已不存在。{tab.dirty && "草稿已保留，可选中文本复制。"}
              <button onClick={() => void refreshEditorFile(tab.key)}>
                重新检查
              </button>
            </div>
          ) : tab?.conflict ? (
            <div className="file-conflict">
              磁盘变化或恢复草稿：
              <button onClick={() => void compareFile().catch(report)}>
                比较并选择
              </button>
            </div>
          ) : tab?.saveError ? (
            <div className="file-conflict" role="status">{tab.saveError}</div>
          ) : null}
          {tab ? (
            <>
              <div className="file-path">
                {tab.data.path}
                <span>
                  {tab.data.eol} · {tab.data.bom ? "UTF-8 BOM" : "UTF-8"}
                </span>
              </div>
              {tab.data.kind === "image" ? (
                <div className="image-preview">
                  <img src={tab.data.image} alt={tab.data.path} />
                </div>
              ) : tab.data.kind === "binary" ? (
                <p className="empty">
                  {tab.data.content} · {tab.data.size} 字节
                </p>
              ) : (
                <Suspense fallback={<p className="empty">加载编辑器…</p>}>
                  <Editor
                    key={tab.key}
                    path={tab.data.path}
                    line={tab.line}
                    value={tab.text}
                    theme={theme}
                    readonly={tab.data.readonly || tab.missing}
                    onChange={(text) => changeEditorFile(tab.key, text)}
                  />
                </Suspense>
              )}
            </>
          ) : (
            <div className="empty editor-empty">
              <Files size={28} />
              <p>从左侧打开文件</p>
              <small>Ctrl+P 快速打开 · 自动保存 · Ctrl+S 立即保存</small>
            </div>
          )}
        </section>
        <PaneDivider
          label="调整文件预览与终端高度"
          variable="--terminal-height"
          resizeNext
          onResize={(size) => resizePane("terminal", size)}
        />
        <section className="terminal-pane">
          <div className="section-head">
            <span>
              <TerminalSquare size={14} />
              终端
            </span>
            {terminalTabs.some((t) => t.projectId === project?.id) && (
              <div>
                <button
                  title="发送选中终端输出到草稿"
                  disabled={!selection}
                  onClick={() =>
                    updateDraft(
                      draft +
                        "\n\n[用户选中的终端输出]\n" +
                        selection.slice(0, 20000),
                    )
                  }
                >
                  <Send size={14} />
                </button>
                <button
                  title="新建 PowerShell 终端"
                  disabled={!project}
                  onClick={() => void newTerminal().catch(report)}
                >
                  <Plus size={16} />
                </button>
              </div>
            )}
          </div>
          <div className="terminal-tabs">
            {terminalTabs
              .filter((t) => t.projectId === project?.id)
              .map((t) => (
                <button
                  key={t.id}
                  className={terminalId === t.id ? "active" : ""}
                  onClick={() => setTerminalId(t.id)}
                >
                  {t.title}
                  <i
                    role="button"
                    aria-label="关闭终端"
                    onClick={(e) => {
                      e.stopPropagation();
                      void api
                        .invoke("terminals.close", { terminalId: t.id })
                        .then(() =>
                          setTerminalTabs((tabs) =>
                            tabs.filter((x) => x.id !== t.id),
                          ),
                        )
                        .catch(report);
                    }}
                  >
                    ×
                  </i>
                </button>
              ))}
          </div>
          <div className="terminal-stack">
            {terminalTabs.map((t) => (
              <Terminal
                key={t.id}
                id={t.id}
                visible={t.projectId === project?.id && t.id === terminalId}
                theme={theme}
                onSelection={setSelection}
              />
            ))}
            {!terminalTabs.some((t) => t.projectId === project?.id) && (
              <div className="empty">
                <button
                  title="新建 PowerShell 终端"
                  disabled={!project}
                  onClick={() => void newTerminal().catch(report)}
                >
                  新建终端
                </button>
              </div>
            )}
          </div>
        </section>
      </aside>
      <footer>
        <span>{project?.path || "未选择目录"}</span>
        <button
          disabled={!conversation}
          onClick={() => {
            if (!conversation) return;
            if (git?.state?.enabled)
              void api
                .invoke("git.disable", { projectId: project!.id })
                .then(refreshGit)
                .catch(report);
            else
              setModal({
                title: "开启 Git 文件同步",
                body: (
                  <div>
                    <p>
                      使用应用专属分支和快照，纳入跟踪文件与非忽略的未跟踪文件。无仓库时会初始化本地仓库；不推进已有开发分支，不运行提交
                      hooks。暂存区改动、子模块和父仓库子目录会拒绝。
                    </p>
                    <button
                      className="primary"
                      onClick={() =>
                        void api
                          .invoke("git.enable", {
                            conversationId: conversation.id,
                            initialize: true,
                          })
                          .then(() => {
                            setModal(undefined);
                            void refreshGit();
                            void api
                              .invoke<Snapshot>("host.snapshot", {
                                conversationId: conversation.id,
                              })
                              .then((s) => state.accept(conversation.id, s));
                          })
                          .catch(report)
                      }
                    >
                      确认范围并启用
                    </button>
                  </div>
                ),
              });
          }}
        >
          <GitBranch size={12} />
          {git?.state?.enabled ? "同步已开启" : "Git 同步关闭"}{" "}
          {git?.branch || ""}
        </button>
        <button
          className="agent-footer-status"
          title={extensionDetails || "实际生效配置"}
          disabled={!snapshot}
          onClick={() =>
            snapshot &&
            setModal({
              title: "实际生效配置",
              body: (
                <div className="effective">
                  <dl>
                    <div>
                      <dt>Agent</dt>
                      <dd>{snapshot.profile || "默认 Pi"}</dd>
                    </div>
                    <div>
                      <dt>活动工具</dt>
                      <dd>{snapshot.tools.join("、") || "无"}</dd>
                    </div>
                    <div>
                      <dt>上下文用量</dt>
                      <dd>
                        <ContextUsage usage={snapshot.contextUsage} />
                      </dd>
                    </div>
                  </dl>
                  <h3>系统提示词</h3>
                  <pre>{snapshot.systemPrompt}</pre>
                  <h3>原生会话文件</h3>
                  <code>{snapshot.sessionFile}</code>
                </div>
              ),
            })
          }
        >
          <Bot size={12} />
          {snapshot
            ? workStatus.busy
              ? workStatus.text
              : snapshot.state === "idle" && !snapshot.error
                ? "待命中"
                : workStatus.text
            : "Pi 就绪"}
        </button>
        <span className="footer-right">
          <button
            title="命令与快捷键"
            onClick={() =>
              setModal({
                title: "命令与快捷键",
                body: (
                  <div>
                    <p>
                      Ctrl+N 新对话 · Ctrl+P 打开文件 · Ctrl+S 保存 · Ctrl+B
                      左栏 · Ctrl+反引号 终端
                    </p>
                    <p>
                      Agent、树导航和会话控制通过桌面操作；已授权扩展的命令可在输入框使用。自定义
                      TUI 组件会明确报不支持。
                    </p>
                  </div>
                ),
              })
            }
          >
            <Command size={12} />
          </button>
          Pi 1.2.0
        </span>
      </footer>
      {fileMenu && (
        <FileMenu
          x={fileMenu.x}
          y={fileMenu.y}
          actions={fileMenu.actions}
          onClose={() => {
            fileMenu.trigger?.focus();
            setFileMenu(undefined);
          }}
        />
      )}
      {modal && (
        <Dialog
          key={modal.title}
          modal={modal}
          onClose={() => {
            if (modal.onCancel) modal.onCancel();
            else setModal(undefined);
          }}
        />
      )}
    </div>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
