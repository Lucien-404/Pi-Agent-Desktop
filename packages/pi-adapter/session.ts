import {
  createAgentSession,
  createAgentSessionRuntime,
  DefaultResourceLoader,
  ModelRuntime,
  SettingsManager,
  SessionManager,
  loadSkills,
  type AgentSessionRuntime,
  type AgentSession,
  type ExtensionAPI,
  type ExtensionUIContext,
  type CreateAgentSessionRuntimeFactory,
  type AgentSessionEvent,
} from "@earendil-works/pi-coding-agent";
import { randomUUID } from "node:crypto";
import { stripVTControlCharacters } from "node:util";
import { ActivityTracker } from "./activity";
import { OutputTracker } from "./output-metrics";
import { IdaStatusWidget } from "./status-widget";
import { mkdir, open } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join, resolve, dirname } from "node:path";
import {
  AppError,
  failure,
  branchProfile,
  type Snapshot,
  type Entry,
  type Message,
  type Checkpoint,
} from "../contracts";
import { offlineRuntime } from "./offline";
import {
  discover,
  selectResources,
  profileModules,
  assertResourceTrust,
} from "./resources";
import { connectMcp } from "./mcp";
import { sessionLease, fileFingerprint } from "./lease";
import { installLocalModelContext } from "./local-model-context";

export type SessionConfig = {
  initialRevision?: number;
  defaultModel?: { provider: string; id: string };
  allowCwdOverride?: boolean;
  cwd: string;
  agentDir: string;
  dataDir: string;
  sessionFile?: string;
  createEmptySession?: boolean;
  profile?: string | null;
  overrideProfile?: boolean;
  trusted: boolean;
  offline: boolean;
  leafOverride?: string | null;
  model?: { provider: string; id: string };
  thinking?: string;
};
export type AdapterEvent = {
  type: string;
  payload: unknown;
  generation: string;
  sequence: number;
  revision: number;
};
const clone = <T>(value: unknown): T => JSON.parse(JSON.stringify(value)) as T;

export class PiSession {
  readonly generation = randomUUID();
  sequence = 0;
  revision = 0;
  state: Snapshot["state"] = "idle";
  runtime!: AgentSessionRuntime;
  private unsubscribe?: () => void;
  private releaseLease?: () => Promise<void>;
  private mcp?: Awaited<ReturnType<typeof connectMcp>>;
  private fingerprint = "missing";
  private offline?: Awaited<ReturnType<typeof offlineRuntime>>;
  private disposed = false;
  private error?: ReturnType<typeof failure>;
  private timer?: ReturnType<typeof setTimeout>;
  private streamTimer?: ReturnType<typeof setTimeout>;
  private partial?: Message;
  private uiPending = new Map<string, (v: string | boolean | null) => void>();
  private pi?: ExtensionAPI;
  private extensionErrors: string[] = [];
  private activity = new ActivityTracker();
  private outputTracker = new OutputTracker();
  private extensionStatus: Record<string, string> = {};
  private widgets: Record<string, string[]> = {};
  private warnings: string[] = [];
  private idaWidget?: IdaStatusWidget;
  private warn(message: string) {
    if (!this.warnings.includes(message)) this.warnings.push(message);
    this.warnings = this.warnings.slice(-32);
  }
  constructor(
    readonly config: SessionConfig,
    private readonly emit: (event: AdapterEvent) => void,
  ) {
    this.revision = config.initialRevision ?? 0;
  }
  get session() {
    return this.runtime.session;
  }
  sendEvent(type: string, payload: unknown) {
    this.emit({
      type,
      payload,
      generation: this.generation,
      sequence: ++this.sequence,
      revision: this.revision,
    });
  }
  private publishStatus() {
    if (!this.disposed)
      this.sendEvent("agentStatus", {
        activity: this.activity.snapshot(),
        extensionStatus: { ...this.extensionStatus },
      });
  }
  static async open(
    config: SessionConfig,
    emit: (event: AdapterEvent) => void,
  ) {
    const adapter = new PiSession(config, emit);
    try {
      await adapter.initialize();
      return adapter;
    } catch (e) {
      await adapter.dispose();
      throw e;
    }
  }
  private async initialize() {
    process.env.PI_CODING_AGENT_DIR = this.config.agentDir;
    await mkdir(this.config.dataDir, { recursive: true });
    if (this.config.offline)
      this.offline = await offlineRuntime(this.config.agentDir);
    const sessionDir = SessionManager.create(this.config.cwd).getSessionDir();
    await mkdir(sessionDir, { recursive: true });
    if (
      this.config.sessionFile &&
      !existsSync(this.config.sessionFile) &&
      !this.config.createEmptySession
    )
      throw new AppError(
        "RECOVERY_SOURCE_MISSING",
        "此对话的历史文件缺失。请找回原 JSONL 或备份后重试，也可以新建对话继续工作。",
      );
    const manager = this.config.sessionFile
      ? SessionManager.open(
          this.config.sessionFile,
          sessionDir,
          this.config.allowCwdOverride || this.config.createEmptySession
            ? this.config.cwd
            : undefined,
        )
      : SessionManager.create(this.config.cwd, sessionDir);
    if (
      resolve(manager.getCwd()).toLowerCase() !==
      resolve(this.config.cwd).toLowerCase()
    )
      throw new AppError(
        "CWD_MISMATCH",
        "会话工作目录与项目不一致，需明确绑定后才能继续。",
      );
    this.releaseLease = await sessionLease(
      join(this.config.agentDir, "desktop-leases"),
      manager.getSessionFile()!,
    );
    // Pi defers setup-only sessions until the first chat message. Desktop Hosts
    // can be replaced before that, so create only the native header under the
    // writer lease and reopen through the public API before any setup entries.
    if (!existsSync(manager.getSessionFile()!)) {
      await mkdir(dirname(manager.getSessionFile()!), { recursive: true });
      const file = await open(manager.getSessionFile()!, "wx");
      try {
        await file.writeFile(JSON.stringify(manager.getHeader()) + "\n");
        await file.sync();
      } finally {
        await file.close();
      }
      manager.setSessionFile(manager.getSessionFile()!);
    }
    if (this.config.leafOverride !== undefined) {
      if (
        this.config.leafOverride &&
        !manager.getEntry(this.config.leafOverride)
      )
        throw new AppError(
          "RECOVERY_ENTRY_MISSING",
          `源会话缺少节点 ${this.config.leafOverride}，已保留文件和恢复记录，请检查原始会话备份。`,
        );
      if (this.config.leafOverride) manager.branch(this.config.leafOverride);
      else manager.resetLeaf();
    }
    let startupDefaultModel = this.config.defaultModel;
    let defaultPiModel: SessionConfig["defaultModel"];
    const factory: CreateAgentSessionRuntimeFactory = async ({
      cwd,
      sessionManager,
      sessionStartEvent,
    }) => {
      await this.releaseLease?.();
      this.releaseLease = await sessionLease(
        join(this.config.dataDir, "leases"),
        sessionManager.getSessionFile()!,
      );
      await this.mcp?.close();
      this.mcp = undefined;
      const catalog = await discover(
        cwd,
        this.config.agentDir,
        this.config.trusted,
      );
      const requested = this.config.overrideProfile
        ? (this.config.profile ?? null)
        : branchProfile(clone<Entry[]>(sessionManager.getBranch()));
      const defaultModel = startupDefaultModel;
      startupDefaultModel = undefined;
      if (!requested && defaultModel) defaultPiModel = defaultModel;
      // Read the native selection before the SDK can append setup entries.
      const lastModel = sessionManager
        .getBranch()
        .findLast((entry) => entry.type === "model_change");
      const restoredModel =
        !this.config.overrideProfile || this.config.leafOverride !== undefined
          ? (this.config.model ??
            (lastModel && {
              provider: lastModel.provider,
              id: lastModel.modelId,
            }))
          : undefined;
      const sourceProfile = requested
        ? catalog.discovery.agents.find((p) => p.name === requested)
        : null;
      let profile = sourceProfile;
      if (requested && !profile)
        throw new AppError(
          "PROFILE_INVALID",
          `Agent ${requested} 缺失或非法，请先修复配置。`,
        );
      if (profile && !this.config.overrideProfile) {
        const boundary = clone<Entry[]>(sessionManager.getBranch()).findLast(
          (e) => e.type === "custom" && e.customType === "agent-profile-state",
        );
        const stored = (
          boundary?.data as { profile?: Record<string, unknown> } | undefined
        )?.profile;
        if (stored) {
          const { loader } = await profileModules();
          const { systemPrompt, ...metadata } = stored;
          if (typeof systemPrompt !== "string")
            throw new AppError(
              "PROFILE_INVALID",
              "会话中的 Agent 生效快照非法",
            );
          const parsed = loader.parseAgentFile(
            "---\n" + JSON.stringify(metadata) + "\n---\n" + systemPrompt,
            profile.filePath,
            profile.source,
          );
          if (
            !parsed.profile ||
            parsed.profile.name !== requested ||
            parsed.errors.length
          )
            throw new AppError(
              "PROFILE_INVALID",
              "会话中的 Agent 权限快照非法",
            );
          profile = parsed.profile;
          const fields = [
            "tools",
            "skills",
            "extensions",
            "mcp",
            "history",
            "model",
            "thinking",
            "systemPrompt",
          ] as const;
          if (
            JSON.stringify(fields.map((key) => profile?.[key])) !==
            JSON.stringify(fields.map((key) => sourceProfile?.[key]))
          )
            this.warn(
              `Agent ${requested} 的配置文件已变化（${sourceProfile?.filePath}）；当前对话仍使用保存的权限快照。在 Agent 菜单选择“重新加载当前 Agent 配置”后生效。`,
            );
        }
      }
      const selected = selectResources(profile ?? null, catalog.resources);
      assertResourceTrust(this.config.trusted, selected);
      if (
        !this.config.trusted &&
        (selected.extensionPaths.some((p) => p.startsWith(cwd)) ||
          selected.mcp.length)
      )
        throw new AppError(
          "CAPABILITY_DENIED",
          "请先在项目设置中授权执行项目能力",
        );
      this.mcp = await connectMcp(catalog.mcpConfig, selected.mcp, cwd);
      for (const warning of this.mcp.warnings)
        this.warn(
          `${warning} Agent ${requested} 配置来源：${sourceProfile?.filePath ?? "默认 Pi"}。${
            profile !== sourceProfile
              ? "当前使用对话保存的权限快照；修改源文件后，需重新激活此 Agent。"
              : "请在 Agent 管理的 MCP 服务中取消已卸载的引用，保存并重新激活。"
          }`,
        );
      const settingsManager = SettingsManager.inMemory({
        // Share the user's shell choice with the CLI while keeping desktop policy in memory.
        shellPath: catalog.shellPath,
        compaction: {
          enabled: false,
          ...(this.config.offline
            ? { keepRecentTokens: 1, reserveTokens: 512 }
            : {}),
        },
        retry: { enabled: true, maxRetries: 2 },
        defaultProjectTrust: "never",
      });
      const modelRuntime =
        this.offline?.runtime ??
        (await ModelRuntime.create({
          authPath: join(this.config.agentDir, "auth.json"),
          modelsPath: join(this.config.agentDir, "models.json"),
          modelsStorePath: join(this.config.dataDir, "models-store.json"),
          allowModelNetwork: false,
        }));
      const { plugin } = await profileModules();
      // Inline factories run before DefaultResourceLoader populates getSkills().
      // Resolve the exact selected files first so activation sees the live names.
      const loadedSkills = loadSkills({
        cwd,
        agentDir: this.config.agentDir,
        skillPaths: selected.skillPaths,
        includeDefaults: false,
      });
      const infrastructure = (pi: ExtensionAPI) => {
        this.pi = pi;
        if (!this.config.offline)
          installLocalModelContext(pi, modelRuntime, (model) => {
            if (!this.disposed && this.runtime && this.session.model === model)
              this.sendEvent("snapshot", this.snapshot());
          });
        const denied = catalog.resources.skills
          .filter((s) => !selected.skillPaths.includes(s.path))
          .map((s) => resolve(s.path).toLowerCase());
        pi.on("tool_call", (e) => {
          if (
            e.toolName === "read" &&
            typeof e.input.path === "string" &&
            denied.includes(resolve(cwd, e.input.path).toLowerCase())
          )
            return { block: true, reason: "Skill 未获授权" };
        });
        pi.on("session_before_compact", () =>
          profile ? undefined : undefined,
        );
      };
      const resourceLoader: DefaultResourceLoader = new DefaultResourceLoader({
        cwd,
        agentDir: this.config.agentDir,
        settingsManager,
        noExtensions: true,
        noSkills: true,
        noPromptTemplates: true,
        noThemes: true,
        noContextFiles: !this.config.trusted,
        additionalExtensionPaths: selected.extensionPaths,
        additionalSkillPaths: selected.skillPaths,
        extensionFactories: [
          (pi) =>
            plugin.default(pi, {
              target: requested,
              skills: loadedSkills.skills,
              mcpServers: Object.keys(catalog.mcpConfig),
              snapshot: profile ?? undefined,
              forceActivate: this.config.overrideProfile,
              defaultModel,
              restoredModel,
            }),
          infrastructure,
        ],
        skillsOverride: () => loadedSkills,
      });
      await resourceLoader.reload();
      if (resourceLoader.getExtensions().errors.length)
        throw new AppError(
          "PROFILE_INVALID",
          resourceLoader
            .getExtensions()
            .errors.map((e) => `${e.path}: ${e.error}`)
            .join("\n"),
        );
      const model = this.config.model
        ? modelRuntime.getModel(
            this.config.model.provider,
            this.config.model.id,
          )
        : this.offline?.model;
      if (this.config.model && !model)
        throw new AppError("RUNTIME_INCOMPATIBLE", "所选模型不可用");
      const result = await createAgentSession({
        cwd,
        agentDir: this.config.agentDir,
        modelRuntime,
        model,
        resourceLoader,
        settingsManager,
        sessionManager,
        sessionStartEvent,
        // Keep the selected registry intact. Profile policy selects active tools;
        // SDK tools allowlists would remove custom/MCP definitions before policy.
        customTools: this.mcp.tools,
      });
      return {
        ...result,
        services: {
          cwd,
          agentDir: this.config.agentDir,
          modelRuntime,
          settingsManager,
          resourceLoader,
          diagnostics: [],
        },
        diagnostics: [],
      };
    };
    this.runtime = await createAgentSessionRuntime(factory, {
      cwd: this.config.cwd,
      agentDir: this.config.agentDir,
      sessionManager: manager,
    });
    this.runtime.setRebindSession((session) => this.bind(session));
    await this.bind(this.session);
    if (this.extensionErrors.length)
      throw new AppError("PROFILE_INVALID", this.extensionErrors.join("\n"));
    if (
      this.config.overrideProfile &&
      this.config.profile &&
      this.snapshot().profile !== this.config.profile
    )
      throw new AppError("PROFILE_INVALID", "Agent 未能生效，已拒绝发送");
    if (this.config.thinking)
      this.session.setThinkingLevel(
        this.config.thinking as Parameters<AgentSession["setThinkingLevel"]>[0],
      );
    if (this.config.leafOverride !== undefined)
      this.session.sessionManager.appendCustomEntry("pi-desktop-recovery", {
        version: 1,
        sourceLeaf: this.config.leafOverride,
      });
    this.fingerprint = await fileFingerprint(this.session.sessionFile!);
    if (this.config.allowCwdOverride)
      await this.append("pi-desktop-cwd-binding", {
        version: 1,
        cwd: this.config.cwd,
      });
    const startupModel = defaultPiModel;
    if (startupModel) {
      const model = this.session.modelRuntime
        .getAvailableSnapshot()
        .find(
          (item) =>
            item.provider === startupModel.provider &&
            item.id === startupModel.id,
        );
      if (model) await this.options(startupModel);
      else {
        this.warn(
          "默认模型当前不可用，已保留此对话的可用模型。请检查模型配置或重新选择默认模型。",
        );
      }
    }
  }
  private async ask(
    kind: string,
    title: string,
    options?: unknown,
  ): Promise<string | boolean | null> {
    const id = randomUUID();
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.uiPending.delete(id);
        resolve(null);
      }, 120000);
      this.uiPending.set(id, (v) => {
        clearTimeout(timer);
        resolve(v);
      });
      this.sendEvent("ui", { id, kind, title, options });
    });
  }
  respond(id: string, value: string | boolean | null) {
    const pending = this.uiPending.get(id);
    if (!pending) throw new Error("交互已过期");
    pending(value);
    this.uiPending.delete(id);
  }
  private async bind(session: AgentSession) {
    this.unsubscribe?.();
    this.idaWidget?.dispose();
    this.idaWidget = undefined;
    const unsupported = () => {
      throw new AppError(
        "RUNTIME_INCOMPATIBLE",
        "此扩展需要 TUI 自定义组件，桌面暂不支持；请取消该操作。",
      );
    };
    const ui: Partial<ExtensionUIContext> = {
      select: async (title, options) => {
        const value = await this.ask("select", title, options);
        return typeof value === "string" ? value : undefined;
      },
      confirm: async (title, message) =>
        (await this.ask("confirm", title, message)) === true,
      input: async (title, placeholder) => {
        const value = await this.ask("input", title, placeholder);
        return typeof value === "string" ? value : undefined;
      },
      notify: (message, type) => {
        const text = stripVTControlCharacters(message).slice(0, 2000);
        if (type !== "info") this.warn(text);
        else this.extensionStatus.notice = text;
        this.sendEvent("notice", { message: text, type });
      },
      setStatus: (key, text) => {
        if (text === undefined) delete this.extensionStatus[key];
        else if (
          Object.hasOwn(this.extensionStatus, key) ||
          Object.keys(this.extensionStatus).length < 32
        )
          this.extensionStatus[key] = stripVTControlCharacters(text).slice(
            0,
            500,
          );
        this.publishStatus();
      },
      setWidget: (key, content) => {
        if (this.disposed) return;
        if (key === "ida-mcp:status-bar") {
          this.idaWidget?.dispose();
          this.idaWidget = undefined;
          if (typeof content === "function") {
            this.idaWidget = new IdaStatusWidget(
              (lines) => {
                if (this.disposed) return;
                if (lines?.length) this.widgets[key] = lines;
                else delete this.widgets[key];
                this.sendEvent("widget", { key, lines });
              },
              () =>
                this.warn(
                  `扩展状态 ${key} 无法转换为桌面文本；Agent 与工具仍可使用。`,
                ),
            );
            this.idaWidget.mount(content);
            return;
          }
        }
        if (typeof content === "function") {
          this.warn(
            `扩展的终端状态组件 ${key} 无法在桌面显示；Agent 与工具仍可使用。`,
          );
          return;
        }
        let remaining = 65536;
        const lines = content?.slice(0, 100).map((line) => {
          const text = stripVTControlCharacters(line).slice(0, remaining);
          remaining -= text.length;
          return text;
        });
        if (!lines?.length) delete this.widgets[key];
        else if (
          Object.hasOwn(this.widgets, key) ||
          Object.keys(this.widgets).length < 32
        )
          this.widgets[key] = lines;
        this.sendEvent("widget", { key, lines: this.widgets[key] });
      },
      setEditorText: (text) => this.sendEvent("draft", { text }),
      getEditorText: () => "",
      custom: unsupported,
      setEditorComponent: unsupported,
      setFooter: () =>
        this.warn("扩展的终端页脚未显示；Agent 与工具仍可使用。"),
      setHeader: () =>
        this.warn("扩展的终端页眉未显示；Agent 与工具仍可使用。"),
      editor: unsupported,
      // RPC has no terminal input stream. Match Pi's RPC/no-UI unsubscribe
      // contract; registering a decorative listener must not fail activation.
      onTerminalInput: () => () => {},
      setWorkingMessage: (text) => {
        if (text)
          this.extensionStatus.working = stripVTControlCharacters(text).slice(
            0,
            500,
          );
        else delete this.extensionStatus.working;
        this.publishStatus();
      },
      setWorkingVisible: () => {},
      setWorkingIndicator: () => {},
      setHiddenThinkingLabel: () => {},
      setTitle: () => {},
      pasteToEditor: (text) => this.sendEvent("draft", { text }),
      getEditorComponent: unsupported,
      getAllThemes: unsupported,
      getTheme: unsupported,
      setTheme: unsupported,
      getToolsExpanded: () => false,
      setToolsExpanded: () => {},
    };
    // Unsupported TUI members fail explicitly; they never auto-confirm or hang.
    const uiContext = new Proxy(ui, {
      get(target, key) {
        return key in target ? Reflect.get(target, key) : unsupported;
      },
    }) as ExtensionUIContext;
    await session.bindExtensions({
      // Desktop implements dialogs/widgets over IPC, not a terminal renderer.
      // Extensions such as pi-subagents provide their structured fallback in RPC.
      mode: "rpc",
      uiContext,
      onError: (error) => {
        this.extensionErrors.push(error.error);
        void session.abort().catch(() => {});
        this.sendEvent("error", {
          code: "EXTENSION_ERROR",
          message: error.error,
          retryable: true,
        });
      },
    });
    this.unsubscribe = session.subscribe((event) => this.onEvent(event));
  }
  private onEvent(event: AgentSessionEvent) {
    this.outputTracker.update(event);
    if (event.type === "agent_start") this.state = "running";
    if (event.type === "message_end" || event.type === "agent_settled")
      this.revision++;
    if (event.type === "agent_settled") this.state = "idle";
    if (
      this.activity.update(event) &&
      !(event.type === "message_end" && event.message.role === "toolResult")
    )
      this.publishStatus();
    if (event.type === "message_update") {
      this.partial = clone<Message>(event.message);
      if (!this.streamTimer)
        this.streamTimer = setTimeout(() => {
          this.streamTimer = undefined;
          if (this.partial && !this.disposed)
            this.sendEvent("stream", this.partial);
          if (!this.disposed)
            this.sendEvent("outputMetrics", this.outputTracker.snapshot());
        }, 25);
    }
    if (event.type === "message_end" || event.type === "agent_settled") {
      clearTimeout(this.streamTimer);
      this.streamTimer = undefined;
      this.partial = undefined;
      clearTimeout(this.timer);
      this.timer = setTimeout(() => {
        if (!this.disposed) this.sendEvent("snapshot", this.snapshot());
      }, 25);
    }
  }
  snapshot(): Snapshot {
    const session = this.session;
    const entries = clone<Entry[]>(session.sessionManager.getEntries());
    const checkpoints = entries
      .filter(
        (e) => e.type === "custom" && e.customType === "pi-desktop-git-point",
      )
      .map((e) => e.data as Checkpoint);
    const messages = clone<Message[]>(
      session.messages.filter((m) => m.role !== "system").slice(-300),
    );
    return {
      generation: this.generation,
      sequence: this.sequence,
      revision: this.revision,
      state: this.state,
      sessionFile: session.sessionFile!,
      sessionId: session.sessionManager.getSessionId(),
      leafId: session.sessionManager.getLeafId(),
      messages,
      tree: entries.map((entry) => ({
        entry,
        children: [],
        label: session.sessionManager.getLabel(entry.id),
      })),
      treeEncoding: "flat",
      tools: session.getActiveToolNames(),
      allTools: session
        .getAllTools()
        .map((t) => ({ name: t.name, description: t.description })),
      profile: branchProfile(
        clone<Entry[]>(session.sessionManager.getBranch()),
      ),
      systemPrompt: session.systemPrompt,
      model: session.model && {
        provider: session.model.provider,
        id: session.model.id,
      },
      thinking: session.thinkingLevel,
      models: session.modelRuntime
        .getAvailableSnapshot()
        .map((m) => ({ provider: m.provider, id: m.id, name: m.name })),
      error: this.error,
      checkpoints,
      contextUsage: session.getContextUsage(),
      activity: this.activity.snapshot(),
      extensionStatus: { ...this.extensionStatus },
      widgets: clone<Record<string, string[]>>(this.widgets),
      warnings: [...this.warnings],
      pendingGuidance: [...session.getSteeringMessages()],
      outputMetrics: this.outputTracker.snapshot(),
    };
  }
  async checkExternal() {
    const fingerprint = await fileFingerprint(this.session.sessionFile!);
    if (fingerprint !== this.fingerprint) {
      this.state = "recovering";
      throw new AppError(
        "SESSION_BUSY",
        "Pi 会话已被外部程序改写。请关闭外部会话后重新打开；当前 Host 停止写入。",
      );
    }
  }
  async externalChanged() {
    return (
      (await fileFingerprint(this.session.sessionFile!)) !== this.fingerprint
    );
  }
  async steer(text: string) {
    if (this.state !== "running" || !this.session.isStreaming)
      throw new AppError("SESSION_BUSY", "当前任务已结束，请重新发送消息。");
    if (this.extensionErrors.length)
      throw new AppError(
        "PROFILE_INVALID",
        "扩展出现错误，请停止后重新打开对话。",
      );
    if (text.trim().startsWith("/"))
      throw new AppError("CAPABILITY_DENIED", "指导消息请使用普通文本。");
    if (this.offline) this.offline.respond("已收到指导：" + text);
    await this.session.steer(text);
    this.sendEvent("snapshot", this.snapshot());
  }
  async send(text: string) {
    if (this.extensionErrors.length)
      throw new AppError(
        "PROFILE_INVALID",
        "扩展出现错误，已暂停发送：" + this.extensionErrors.join("\n"),
      );
    if (this.state !== "idle")
      throw new AppError("SESSION_BUSY", "当前会话还未空闲");
    await this.checkExternal();
    if (
      /^\/(agent\b|agents\b|new\b|resume\b|fork\b|tree\b|reload\b)/.test(
        text.trim(),
      )
    )
      throw new AppError(
        "CAPABILITY_DENIED",
        "请使用桌面的 Agent 和对话树操作，控制命令不发送给模型。",
      );
    this.state = "running";
    this.error = undefined;
    this.sendEvent("snapshot", this.snapshot());
    if (this.offline) {
      const command =
        /^\/offline-(read|write)\s+([^\s]+)(?:\s+([\s\S]*))?$/.exec(text);
      if (command)
        this.offline.tool(
          command[1] === "read" ? "read" : "write",
          command[1] === "read"
            ? { path: command[2] }
            : { path: command[2], content: command[3] || "" },
        );
      else if (text.startsWith("/offline-tool ")) {
        const tool = JSON.parse(text.slice(14)) as {
          name: string;
          arguments: import("@earendil-works/pi-ai").JsonObject;
        };
        this.offline.tool(tool.name, tool.arguments);
      } else {
        this.offline.setSlow(text.startsWith("/offline-slow"));
        this.offline.respond("离线 SDK 验证回答：" + text);
      }
    }
    try {
      await this.session.prompt(text);
      this.error = undefined;
    } catch (e) {
      this.error = failure(e);
      throw e;
    } finally {
      this.offline?.setSlow(false);
      this.state = "idle";
      this.activity.reset();
      this.revision++;
      this.fingerprint = await fileFingerprint(this.session.sessionFile!);
      this.sendEvent("snapshot", this.snapshot());
    }
  }
  async abort() {
    this.state = "stopping";
    this.sendEvent("snapshot", this.snapshot());
    for (const p of this.uiPending.values()) p(null);
    this.uiPending.clear();
    await this.session.abort();
    this.state = "idle";
    this.activity.reset();
    this.fingerprint = await fileFingerprint(this.session.sessionFile!);
    return this.snapshot();
  }
  async navigate(entryId: string) {
    await this.checkExternal();
    if (this.state !== "idle")
      throw new AppError("SESSION_BUSY", "请先停止任务");
    const result = await this.session.navigateTree(entryId, {
      summarize: false,
    });
    if (!result.cancelled) {
      this.session.sessionManager.appendCustomEntry("pi-desktop-position", {
        version: 1,
        entryId: this.session.sessionManager.getLeafId(),
      });
      this.revision++;
      this.state = "recovering";
    }
    this.fingerprint = await fileFingerprint(this.session.sessionFile!);
    return { ...result, snapshot: this.snapshot() };
  }
  async fork(entryId: string) {
    await this.checkExternal();
    const result = await this.runtime.fork(entryId, { position: "at" });
    this.fingerprint = await fileFingerprint(this.session.sessionFile!);
    return { ...result, snapshot: this.snapshot() };
  }
  async append(type: string, data: unknown) {
    await this.checkExternal();
    this.session.sessionManager.appendCustomEntry(type, data);
    this.fingerprint = await fileFingerprint(this.session.sessionFile!);
    this.revision++;
    return this.snapshot();
  }
  async options(model?: { provider: string; id: string }, thinking?: string) {
    await this.checkExternal();
    if (model) {
      const selected = this.session.modelRuntime.getModel(
        model.provider,
        model.id,
      );
      if (!selected) throw new AppError("RUNTIME_INCOMPATIBLE", "模型不可用");
      await this.session.setModel(selected);
    }
    if (thinking)
      this.session.setThinkingLevel(
        thinking as Parameters<AgentSession["setThinkingLevel"]>[0],
      );
    // SDK setters already persist native entries; adopt those owned writes
    // before append() performs the next external-modification check.
    this.fingerprint = await fileFingerprint(this.session.sessionFile!);
    await this.append("pi-desktop-session-options", {
      version: 1,
      model: this.snapshot().model,
      thinkingLevel: this.session.thinkingLevel,
    });
    return this.snapshot();
  }
  async label(entryId: string, label: string) {
    await this.checkExternal();
    this.session.sessionManager.appendLabelChange(entryId, label);
    this.fingerprint = await fileFingerprint(this.session.sessionFile!);
    this.revision++;
    return this.snapshot();
  }
  async compact() {
    await this.checkExternal();
    if (this.state !== "idle")
      throw new AppError("SESSION_BUSY", "请先等待任务结束");
    this.offline?.respond("OFFLINE_OWNED_SUMMARY");
    await this.session.compact();
    this.fingerprint = await fileFingerprint(this.session.sessionFile!);
    this.revision++;
    return this.snapshot();
  }
  getOfflineRequests() {
    if (!this.offline) throw new Error("仅测试可用");
    return this.offline.requests;
  }
  async dispose() {
    this.disposed = true;
    this.idaWidget?.dispose();
    this.idaWidget = undefined;
    clearTimeout(this.timer);
    clearTimeout(this.streamTimer);
    for (const p of this.uiPending.values()) p(null);
    this.uiPending.clear();
    this.unsubscribe?.();
    if (this.runtime) await this.runtime.dispose().catch(() => {});
    await this.mcp?.close();
    await this.releaseLease?.();
    this.releaseLease = undefined;
  }
}
