import { useEffect, useState } from "react";
import { parseDocument } from "yaml";
import { api, report, useOperations, useApp } from "./state";
import type { ProfileItem, Resources, Project } from "../packages/contracts";

const frontmatter = /^(\uFEFF?)---(\r?\n)([\s\S]*?)\r?\n---(?:\r?\n|$)/;

export function AgentPanel({
  project,
  onActivate,
  canActivate,
  onProfilesChanged,
}: {
  project: Project;
  onActivate: (name: string | null) => Promise<void>;
  canActivate: boolean;
  onProfilesChanged: (profiles: ProfileItem[]) => void;
}) {
  const operations = useOperations((s) => s.items);
  const busy = Object.keys(operations).some((key) =>
    /^(profiles.save|profiles.activate):/.test(key),
  );
  const loading = Object.keys(operations).some((key) =>
    key.startsWith("profiles.list:"),
  );
  const [profiles, setProfiles] = useState<ProfileItem[]>([]),
    [resources, setResources] = useState<Resources>(),
    [selected, setSelected] = useState<ProfileItem>(),
    [scope, setScope] = useState<ProfileItem["source"]>("project"),
    [text, setText] = useState(""),
    [message, setMessage] = useState("");
  const load = async () => {
    const catalog = await api.invoke<{
      profiles: ProfileItem[];
      resources: Resources;
    }>("profiles.list", { projectId: project.id });
    setProfiles(catalog.profiles);
    onProfilesChanged(catalog.profiles);
    setResources(catalog.resources);
  };
  useEffect(() => {
    void load().catch(report);
  }, [project.id]);
  const choose = (profile: ProfileItem) => {
    setSelected(profile);
    setScope(profile.source);
    setText(profile.content);
    setMessage("");
  };
  const newProfile = () => {
    const p: ProfileItem = {
      name: "new-agent",
      description: "自定义 Agent",
      filePath: "new-agent.md",
      source: "project",
      errors: [],
      version: "",
      content:
        "---\nname: new-agent\ndescription: 自定义 Agent\nhistory: shared\ntools: []\nskills: []\nextensions: []\nmcp: []\n---\n\n请在这里填写系统提示词。\n",
    };
    choose(p);
  };
  const match = frontmatter.exec(text);
  const doc = match ? parseDocument(match[3]) : undefined;
  const eol = match?.[2] ?? "\n";
  const header = match ? match[0].replace(/(?:\r?\n)?$/, eol) : "";
  const prompt = match
    ? text.slice(match[0].length).replace(/^[\t ]*\r?\n/, "")
    : text;
  const savedMatch = frontmatter.exec(selected?.content ?? "");
  const savedFields = savedMatch
    ? (parseDocument(savedMatch[3]).toJSON() as Record<string, unknown>)
    : undefined;
  const update = (field: string, value: unknown) => {
    if (!doc || !match) {
      setMessage("请先修复 YAML frontmatter");
      return;
    }
    if (value === undefined) doc.delete(field);
    else doc.set(field, value);
    setText(
      match[1] +
        ("---\n" + doc.toString() + "---\n").replaceAll("\n", eol) +
        eol +
        prompt,
    );
  };
  const save = async () => {
    if (!selected) return;
    try {
      const result = await api.invoke<{
        profiles: ProfileItem[];
        resources: Resources;
        saved?: ProfileItem;
      }>("profiles.save", {
        projectId: project.id,
        path: selected.version
          ? selected.filePath
          : String(doc?.get("name") ?? "").trim() + ".md",
        content: match ? header + eol + prompt : text,
        expectedVersion: selected.version,
        scope,
      });
      setProfiles(result.profiles);
      onProfilesChanged(result.profiles);
      setResources(result.resources);
      const { saved } = result;
      if (saved) choose(saved);
      setMessage(
        !saved
          ? "已写入配置文件。请检查同名配置或重新打开 Agent 管理。"
          : saved.errors.length
            ? "已保存；配置非法，未激活：" + saved.errors.join("；")
            : "已写入配置文件并校验；当前对话仍使用原权限，点击“激活此 Agent”应用新配置。",
      );
    } catch (e) {
      report(e);
    }
  };
  return (
    <div className="agent-panel">
      <aside>
        <button disabled={busy} onClick={newProfile}>
          ＋ 新建 Agent
        </button>
        <button
          disabled={busy || !canActivate}
          onClick={() => void onActivate(null)}
        >
          使用默认 Pi
        </button>
        {loading && (
          <p className="muted" role="status">
            正在读取配置…
          </p>
        )}
        {profiles.map((profile) => (
          <button
            key={profile.filePath}
            disabled={busy}
            className={
              selected?.filePath === profile.filePath ? "selected" : ""
            }
            onClick={() => choose(profile)}
          >
            <strong>{profile.name}</strong>
            <small>
              {profile.source === "user" ? "全局" : "项目"} ·{" "}
              {profile.errors.length ? "配置非法" : profile.description}
            </small>
          </button>
        ))}
      </aside>
      <section inert={busy}>
        {selected ? (
          <>
            <div className="panel-actions">
              <strong>{selected.name}</strong>
              <button disabled={busy} onClick={() => void save()}>
                保存并校验
              </button>
              <button
                disabled={!selected.version}
                onClick={() =>
                  void api
                    .invoke("profiles.viewSource", {
                      projectId: project.id,
                      path: selected.filePath,
                    })
                    .catch(report)
                }
              >
                查看配置源文件
              </button>
              <button
                className="primary"
                disabled={
                  busy ||
                  !canActivate ||
                  !selected.version ||
                  !!selected.errors.length ||
                  text !== selected.content ||
                  scope !== selected.source
                }
                onClick={() => void onActivate(selected.name)}
              >
                激活此 Agent
              </button>
            </div>
            <p className="muted">
              保存与激活分开。能力字段省略表示不限制（全部勾选）；显式 []
              表示全部禁用。项目信任仍需单独授权。
            </p>
            <div className="agent-fields">
              <label>
                名称
                <input
                  value={String(doc?.get("name") || "")}
                  onChange={(e) => update("name", e.target.value)}
                />
              </label>
              <label>
                作用域
                <select
                  aria-label="作用域"
                  value={scope}
                  onChange={(e) =>
                    setScope(e.target.value as ProfileItem["source"])
                  }
                >
                  <option value="project">当前项目</option>
                  <option value="user">全局</option>
                </select>
              </label>
              <label>
                描述
                <input
                  required
                  value={String(doc?.get("description") ?? "")}
                  onChange={(e) => update("description", e.target.value)}
                />
              </label>
              <label>
                历史
                <select
                  value={String(doc?.get("history") || "shared")}
                  onChange={(e) => update("history", e.target.value)}
                >
                  <option value="shared">共享任务</option>
                  <option value="private">私有分区</option>
                </select>
              </label>
            </div>
            {selected.version && scope !== selected.source && (
              <p className="muted">
                保存后会将配置文件移到所选作用域，原位置将移除。
              </p>
            )}
            <div className="agent-fields">
              <label>
                模型（留空时使用默认模型）
                <input
                  value={String(doc?.get("model") || "")}
                  placeholder="provider/model-id"
                  onChange={(e) => update("model", e.target.value)}
                />
              </label>
              <label>
                思考强度
                <select
                  value={String(doc?.get("thinking") || "")}
                  onChange={(e) =>
                    update("thinking", e.target.value || undefined)
                  }
                >
                  <option value="">继承首次基线</option>
                  {[
                    "off",
                    "minimal",
                    "low",
                    "medium",
                    "high",
                    "xhigh",
                    "max",
                  ].map((v) => (
                    <option key={v}>{v}</option>
                  ))}
                </select>
              </label>
            </div>
            {(["tools", "skills", "extensions", "mcp"] as const).map(
              (field) => {
                const raw = (
                  doc?.toJSON() as Record<string, unknown> | undefined
                )?.[field];
                const values = Array.isArray(raw)
                  ? raw.filter((v): v is string => typeof v === "string")
                  : raw === undefined
                    ? undefined
                    : [];
                const available =
                  field === "tools"
                    ? resources?.builtinTools
                    : field === "mcp"
                      ? resources?.mcp
                      : resources?.[field].map((i) => i.name);
                // Missing references still exist in YAML. Keep them visible so
                // uninstalling a package/server cannot leave an invisible grant.
                const choices = [
                  ...new Set([
                    ...(available ?? []),
                    ...(Array.isArray(savedFields?.[field])
                      ? savedFields[field].filter(
                          (name): name is string =>
                            typeof name === "string" && name !== "*",
                        )
                      : []),
                    ...(values ?? []).filter((name) => name !== "*"),
                  ]),
                ];
                return (
                  <fieldset key={field}>
                    <legend>
                      {
                        {
                          tools: "内置工具",
                          skills: "技能",
                          extensions: "扩展",
                          mcp: "MCP 服务",
                        }[field]
                      }
                      {values === undefined ? " · 不限制" : ""}
                    </legend>
                    {field === "tools" && (
                      <p className="muted">
                        Pi 默认启用 read、bash、edit、write，也提供可选的
                        find、grep、ls、powershell。
                      </p>
                    )}
                    {choices?.length ? (
                      choices.map((name) => (
                        <label className="check" key={name}>
                          <input
                            type="checkbox"
                            checked={
                              values === undefined ||
                              values?.includes(name) ||
                              values?.includes("*") ||
                              false
                            }
                            onChange={(e) =>
                              update(
                                field,
                                e.target.checked
                                  ? [
                                      ...new Set([
                                        ...(values === undefined ||
                                        values.includes("*")
                                          ? (choices ?? [])
                                          : values),
                                        name,
                                      ]),
                                    ]
                                  : (values === undefined ||
                                    values.includes("*")
                                      ? (choices ?? [])
                                      : values
                                    ).filter((n) => n !== name),
                              )
                            }
                          />
                          {name}
                          {!available?.includes(name)
                            ? "（未发现，可取消）"
                            : ""}
                        </label>
                      ))
                    ) : (
                      <span className="muted">未发现可用项</span>
                    )}
                    <button onClick={() => update(field, undefined)}>
                      不限制
                    </button>
                    <button onClick={() => update(field, [])}>全部不选</button>
                  </fieldset>
                );
              },
            )}
            <label>
              系统提示词
              <textarea
                aria-label="系统提示词"
                className="profile-source"
                value={prompt}
                onChange={(e) =>
                  setText(
                    (match ? header + eol : "") +
                      e.target.value.replaceAll("\n", eol),
                  )
                }
                spellCheck={false}
              />
            </label>
            <p>{message}</p>
            <small className="muted">{selected.filePath}</small>
          </>
        ) : (
          <p className="empty">
            选择配置或新建 Agent。发现列表不会导入扩展，也不会连接 MCP。
          </p>
        )}
      </section>
    </div>
  );
}
export function SettingsPanel({
  project,
  theme,
  onTheme,
  onDeleteProject,
  onActivate,
  canActivate,
  onProfilesChanged,
  onSyncSessions,
}: {
  project?: Project;
  theme: string;
  onTheme: (theme: string) => void;
  onDeleteProject: (project: Project) => Promise<void>;
  onActivate: (name: string | null) => Promise<void>;
  canActivate: boolean;
  onProfilesChanged: (profiles: ProfileItem[]) => void;
  onSyncSessions: () => Promise<void>;
}) {
  const visibility = useApp((s) => s.fileVisibility);
  const outputDisplay = useApp((s) => s.outputDisplay);
  const [section, setSection] = useState("general");
  const [agentsOpened, setAgentsOpened] = useState(false);
  const [appearance, setAppearance] = useState(theme);
  const [syncing, setSyncing] = useState(false);
  const [syncMessage, setSyncMessage] = useState("");
  const [runtime, setRuntime] = useState<Record<string, unknown>>();
  const [trusted, setTrusted] = useState(project?.trusted ?? false);
  const [projectName, setProjectName] = useState(project?.name || ""),
    [removing, setRemoving] = useState(false);
  useEffect(() => {
    void api
      .invoke<Record<string, unknown>>("runtime.inspect")
      .then(setRuntime)
      .catch(report);
  }, []);
  return (
    <div className="settings-shell">
      <nav className="settings-nav" aria-label="设置栏目">
        <button
          aria-current={section === "general" ? "page" : undefined}
          onClick={() => setSection("general")}
        >
          一般设置
        </button>
        <button
          aria-current={section === "agents" ? "page" : undefined}
          onClick={() => {
            setAgentsOpened(true);
            setSection("agents");
          }}
        >
          Agent 管理
        </button>
        <small>{project?.name || "未选择项目"}</small>
      </nav>
      <div
        className={`settings-content${section === "agents" ? " agents-content" : ""}`}
      >
        <section
          className="settings-panel"
          aria-label="一般设置"
          hidden={section !== "general"}
        >
          <h2>一般设置</h2>
          <p className="muted">调整工作区外观、文件显示与 Agent 输出方式。</p>
          <fieldset>
            <legend>外观</legend>
            <label>
              主题
              <select
                aria-label="主题"
                value={appearance}
                onChange={(e) => {
                  setAppearance(e.target.value);
                  onTheme(e.target.value);
                }}
              >
                <option value="dark">深色</option>
                <option value="light">浅色</option>
              </select>
            </label>
          </fieldset>
          <fieldset>
            <legend>文件目录</legend>
            {(["hidden", "ignored"] as const).map((key) => (
              <label className="check" key={key}>
                <input
                  type="checkbox"
                  checked={visibility[key]}
                  onChange={(e) => {
                    const next = { ...visibility, [key]: e.target.checked };
                    useApp.getState().set({ fileVisibility: next });
                    void api
                      .invoke("settings.save", {
                        settings: { fileVisibility: next },
                      })
                      .catch(report);
                  }}
                />
                {key === "hidden" ? "显示隐藏文件" : "显示忽略文件"}
              </label>
            ))}
          </fieldset>
          <fieldset>
            <legend>Agent 输出</legend>
            {(["collapseThinking", "collapseTools"] as const).map((key) => (
              <label className="check" key={key}>
                <input
                  type="checkbox"
                  checked={outputDisplay[key]}
                  onChange={(e) => {
                    const next = { ...outputDisplay, [key]: e.target.checked };
                    useApp.getState().set({ outputDisplay: next });
                    void api
                      .invoke("settings.save", {
                        settings: { outputDisplay: next },
                      })
                      .catch(report);
                  }}
                />
                {key === "collapseThinking"
                  ? "默认折叠思考内容"
                  : "默认折叠工具调用与结果"}
              </label>
            ))}
            <p className="muted">
              随时点击消息中的标题展开或收起；这些选项会跨重启保存。
            </p>
          </fieldset>
          <fieldset>
            <legend>会话</legend>
            <button
              disabled={!project || syncing}
              onClick={() => {
                setSyncing(true);
                setSyncMessage("");
                void onSyncSessions()
                  .then(() => setSyncMessage("已同步 Pi 会话"))
                  .catch(report)
                  .finally(() => setSyncing(false));
              }}
            >
              {syncing ? "同步中…" : "同步 Pi 会话"}
            </button>
            <p className="muted">
              与原生 Pi 共用本地会话目录，可在终端通过 pi --resume
              继续。请先停止另一端对同一会话的写入，再切换使用。
            </p>
            <p className="muted">
              不同工作目录的对话可以同时运行，同一目录保持互斥。Git
              同步关闭时可在 Agent 工作中使用终端；请避免同时修改同一文件。
            </p>
            {syncMessage && <p role="status">{syncMessage}</p>}
          </fieldset>
          {project && (
            <fieldset>
              <legend>项目执行权限</legend>
              <label className="check">
                <input
                  type="checkbox"
                  checked={trusted}
                  onChange={(e) => {
                    const nextTrusted = e.target.checked;
                    setTrusted(nextTrusted);
                    void api
                      .invoke("projects.update", {
                        projectId: project.id,
                        trusted: nextTrusted,
                      })
                      .then(() => {
                        const state = useApp.getState();
                        const updated = { ...project, trusted: nextTrusted };
                        state.set({
                          projects: state.projects.map((p) =>
                            p.id === project.id ? updated : p,
                          ),
                          ...(state.project?.id === project.id
                            ? { project: updated }
                            : {}),
                        });
                      })
                      .catch((error) => {
                        setTrusted(!nextTrusted);
                        report(error);
                      });
                  }}
                />
                信任 {project.name} 的项目上下文与显式选中的扩展 / MCP
              </label>
              <p className="muted">
                打开目录只允许浏览。信任后仍按 Agent
                白名单加载；扩展不是操作系统沙箱。重新打开对话后生效。
              </p>
            </fieldset>
          )}
          {project && (
            <fieldset>
              <legend>项目管理</legend>
              <label>
                显示名称
                <input
                  value={projectName}
                  onChange={(e) => setProjectName(e.target.value)}
                />
              </label>
              <div className="panel-actions">
                <button
                  onClick={() =>
                    void api
                      .invoke("projects.update", {
                        projectId: project.id,
                        name: projectName,
                      })
                      .then(() => window.location.reload())
                      .catch(report)
                  }
                >
                  保存名称
                </button>
                <button
                  onClick={() =>
                    void api
                      .invoke("projects.relocate", { projectId: project.id })
                      .then((changed) => {
                        if (changed) window.location.reload();
                      })
                      .catch(report)
                  }
                >
                  重新定位目录
                </button>
                <button className="danger" onClick={() => setRemoving(true)}>
                  删除项目
                </button>
              </div>
              <p className="muted">
                {project.path}。重新定位不改写全部历史
                cwd；每个旧对话需明确绑定新目录，项目信任和 Git 同步会关闭。
              </p>
              {removing && (
                <div>
                  <p>
                    从应用列表删除项目及其全部对话。磁盘上的项目文件、原生会话和
                    Git
                    历史保留；重新添加目录不会自动恢复已删除对话。请先保存编辑并关闭项目终端。
                  </p>
                  <button onClick={() => setRemoving(false)}>取消</button>
                  <button
                    className="danger"
                    onClick={() => void onDeleteProject(project).catch(report)}
                  >
                    确认删除项目
                  </button>
                </div>
              )}
            </fieldset>
          )}
          <h3>运行时检测</h3>
          <dl>
            {Object.entries(runtime ?? {}).map(([k, v]) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd>{String(v)}</dd>
              </div>
            ))}
          </dl>
          <p>
            模型与认证沿用 Pi 的 agentDir。请使用 Pi
            原有认证流程配置后重新打开对话；应用不把密钥复制到前端或数据库。
          </p>
          <p className="muted">
            首版仅启用应用自带的 Pi 1.2.0。自定义 TUI
            组件不支持。终端重启后创建新 shell；Git 检查点不覆盖 ignored 文件。
          </p>
        </section>
        <section aria-label="Agent 管理" hidden={section !== "agents"}>
          <h2>Agent 管理</h2>
          <p className="muted">
            编辑自定义 Agent，保存并校验后可单独激活。当前项目：
            {project?.name || "未选择"}
          </p>
          {project ? (
            agentsOpened && (
              <>
                {!canActivate && (
                  <p className="muted">
                    可在这里保存配置；打开一个空闲对话后即可激活 Agent。
                  </p>
                )}
                <AgentPanel
                  key={project.id}
                  project={project}
                  onActivate={onActivate}
                  canActivate={canActivate}
                  onProfilesChanged={onProfilesChanged}
                />
              </>
            )
          ) : (
            <p className="empty">请先选择一个项目，再管理 Agent 配置。</p>
          )}
        </section>
      </div>
    </div>
  );
}
