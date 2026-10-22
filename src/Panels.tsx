import { useEffect, useState } from "react";
import { parseDocument } from "yaml";
import { api, report } from "./state";
import type {
  ProfileItem,
  Resources,
  Project,
  Journal,
} from "../packages/contracts";
export function AgentPanel({
  project,
  onActivate,
}: {
  project: Project;
  onActivate: (name: string | null) => Promise<void>;
}) {
  const [profiles, setProfiles] = useState<ProfileItem[]>([]),
    [resources, setResources] = useState<Resources>(),
    [selected, setSelected] = useState<ProfileItem>(),
    [text, setText] = useState(""),
    [message, setMessage] = useState("");
  const load = async () => {
    const catalog = await api.invoke<{
      profiles: ProfileItem[];
      resources: Resources;
    }>("profiles.list", { projectId: project.id });
    setProfiles(catalog.profiles);
    setResources(catalog.resources);
  };
  useEffect(() => {
    void load().catch(report);
  }, [project.id]);
  const choose = (profile: ProfileItem) => {
    setSelected(profile);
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
        "---\nname: new-agent\ndescription: 自定义 Agent\nhistory: shared\ntools: []\nskills: []\nextensions: []\nmcp: []\n---\n请在这里填写系统提示词。\n",
    };
    choose(p);
  };
  const match = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n)?/.exec(text);
  const doc = match ? parseDocument(match[1]) : undefined;
  const update = (field: string, value: unknown) => {
    if (!doc || !match) {
      setMessage("请先修复 YAML frontmatter");
      return;
    }
    if (value === undefined) doc.delete(field);
    else doc.set(field, value);
    setText("---\n" + doc.toString() + "---\n" + text.slice(match[0].length));
  };
  const save = async () => {
    if (!selected) return;
    try {
      const result = await api.invoke<{
        profiles: ProfileItem[];
        resources: Resources;
      }>("profiles.save", {
        projectId: project.id,
        path: selected.filePath,
        content: text,
        expectedVersion: selected.version,
        scope: selected.source === "user" ? "user" : "project",
      });
      setProfiles(result.profiles);
      setResources(result.resources);
      const name = String(doc?.get("name") || selected.name);
      const saved = result.profiles.find((p) => p.name === name);
      if (saved) setSelected(saved);
      setMessage(
        saved?.errors.length
          ? "已保存；配置非法，未激活：" + saved.errors.join("；")
          : "已保存并校验，需单独激活后生效。",
      );
    } catch (e) {
      report(e);
    }
  };
  return (
    <div className="agent-panel">
      <aside>
        <button onClick={newProfile}>＋ 新建 Agent</button>
        <button onClick={() => void onActivate(null)}>使用默认 Pi</button>
        {profiles.map((profile) => (
          <button
            key={profile.filePath}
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
      <section>
        {selected ? (
          <>
            <div className="panel-actions">
              <strong>{selected.name}</strong>
              <button onClick={() => void save()}>保存并校验</button>
              <button
                className="primary"
                disabled={!!selected.errors.length || text !== selected.content}
                onClick={() => void onActivate(selected.name)}
              >
                激活此 Agent
              </button>
            </div>
            <p className="muted">
              保存与激活分开；未选能力写为 []。全局/项目配置省略 tools 或 skills
              表示继承，省略扩展/MCP 表示无。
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
            <div className="agent-fields">
              <label>
                模型（省略时保留首次基线）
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
                const choices =
                  field === "tools"
                    ? resources?.builtinTools
                    : field === "mcp"
                      ? resources?.mcp
                      : resources?.[field].map((i) => i.name);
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
                      {values === undefined ? " · 省略（按兼容语义）" : ""}
                    </legend>
                    {choices?.length ? (
                      choices.map((name) => (
                        <label className="check" key={name}>
                          <input
                            type="checkbox"
                            checked={
                              values?.includes(name) ||
                              values?.includes("*") ||
                              false
                            }
                            onChange={(e) =>
                              update(
                                field,
                                e.target.checked
                                  ? [
                                      ...(values ?? []).filter(
                                        (n) => n !== "*",
                                      ),
                                      name,
                                    ]
                                  : (values ?? []).filter(
                                      (n) => n !== name && n !== "*",
                                    ),
                              )
                            }
                          />
                          {name}
                        </label>
                      ))
                    ) : (
                      <span className="muted">未发现可用项</span>
                    )}
                    <button onClick={() => update(field, [])}>全部不选</button>
                  </fieldset>
                );
              },
            )}
            <label>
              完整配置（保留未知字段与正文）
              <textarea
                className="profile-source"
                value={text}
                onChange={(e) => setText(e.target.value)}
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
export function RecoveryPanel({ onRecovered }: { onRecovered: () => void }) {
  const [items, setItems] = useState<Journal[]>([]);
  const load = () => api.invoke<Journal[]>("recovery.list").then(setItems);
  useEffect(() => {
    void load().catch(report);
  }, []);
  return (
    <div className="recovery-panel">
      <p>
        未完成操作会阻止该目录的新写任务。恢复会回到日志记录的源会话、Agent
        与文件备份；旧分支保留。
      </p>
      {items.length ? (
        items.map((item) => (
          <article key={item.id}>
            <strong>
              {item.type === "restore"
                ? "文件与会话回退"
                : item.type === "profile"
                  ? "Agent 切换"
                  : "中断任务"}
            </strong>
            <p>最后阶段：{item.phase}</p>
            <pre>{JSON.stringify(item.payload, null, 2)}</pre>
            {item.error && <p className="error-text">{item.error}</p>}
            <button
              onClick={() =>
                void api
                  .invoke("recovery.compensate", { operationId: item.id })
                  .then(() => {
                    void load();
                    onRecovered();
                  })
                  .catch(report)
              }
            >
              恢复源状态
            </button>
          </article>
        ))
      ) : (
        <p className="empty">没有需要恢复的操作。</p>
      )}
    </div>
  );
}
export function SettingsPanel({
  project,
  theme,
  onTheme,
}: {
  project?: Project;
  theme: string;
  onTheme: (theme: string) => void;
}) {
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
    <div className="settings-panel">
      <label>
        主题
        <select value={theme} onChange={(e) => onTheme(e.target.value)}>
          <option value="dark">深色</option>
          <option value="light">浅色</option>
        </select>
      </label>
      {project && (
        <fieldset>
          <legend>项目执行权限</legend>
          <label className="check">
            <input
              type="checkbox"
              checked={trusted}
              onChange={(e) => {
                setTrusted(e.target.checked);
                void api
                  .invoke("projects.update", {
                    projectId: project.id,
                    trusted: e.target.checked,
                  })
                  .catch(report);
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
              移除项目索引
            </button>
          </div>
          <p className="muted">
            {project.path}。重新定位不改写全部历史
            cwd；每个旧对话需明确绑定新目录，项目信任和 Git 同步会关闭。
          </p>
          {removing && (
            <div>
              <p>仅移除本应用索引，工作目录、原生会话文件和 Git 历史保留。</p>
              <button onClick={() => setRemoving(false)}>取消</button>
              <button
                className="danger"
                onClick={() =>
                  void api
                    .invoke("projects.update", {
                      projectId: project.id,
                      remove: true,
                    })
                    .then(() => window.location.reload())
                    .catch(report)
                }
              >
                确认移除索引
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
        首版仅启用应用自带的 Pi 1.2.0。自定义 TUI 组件不支持。终端重启后创建新
        shell；Git 检查点不覆盖 ignored 文件。
      </p>
    </div>
  );
}
