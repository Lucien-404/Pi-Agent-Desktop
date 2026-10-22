/**
 * AgentManager — the core orchestration layer.
 *
 * Responsibilities:
 *   load / validate / activate / deactivate (reset) / reload / getCurrent / list
 *
 * Activation is the "profile switch" primitive. It *replaces* the effective
 * runtime config (model, thinking, skills allowlist, extension allowlist,
 * system prompt) with the target profile — it never merges the old profile in.
 */

import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { discoverAgents } from "./agent-loader";
import { AgentStateManager, STATE_ENTRY_TYPE, readPersistedState, type OriginalSnapshot, type PersistedState } from "./agent-state";
import { ContextManager, profileContextKey, profileFingerprint } from "./context-manager";
import { CapabilityPolicy } from "./capability-policy";
import { ExtensionManager, WILDCARD } from "./extension-manager";
import { ModelManager } from "./model-manager";
import type { AgentDiscovery, AgentProfile, InvalidAgent } from "./profile";
import { SkillManager } from "./skill-manager";
import { ToolManager } from "./tool-manager";

export interface CommandResult {
  ok: boolean;
  message: string;
  type: "info" | "warning" | "error";
}

export class AgentManager {
  readonly state = new AgentStateManager();
  readonly contextManager = new ContextManager();
  private transitioning = false;
  private readonly changeListeners = new Set<() => void>();
  private sessionId: string | undefined;
  private recoveryRequired = false;
  readonly skillManager = new SkillManager();
  readonly extensionManager: ExtensionManager;
  readonly modelManager: ModelManager;
  readonly toolManager: ToolManager;

  /** Cache of Pi-loaded skill names, refreshed each turn + from commands. */
  private loadedSkillNames: Set<string> | null = null;

  constructor(private readonly pi: ExtensionAPI,mcpServers?:string[]) {
    this.extensionManager = new ExtensionManager(pi,mcpServers);
    this.modelManager = new ModelManager(pi);
    this.toolManager = new ToolManager(pi);
  }

  onChange(listener: () => void): void { this.changeListeners.add(listener); }
  isRecovering(): boolean { return this.recoveryRequired; }

  /** Only committed identity is displayed, before listeners can synchronously inject messages. */
  private publish(ctx: ExtensionContext): void {
    for (const listener of this.changeListeners) listener();
    if (ctx.hasUI && typeof ctx.ui.setStatus === "function") {
      try { ctx.ui.setStatus("agent-profile", `Agent: ${this.getCurrentName() ?? "default"}`); }
      catch { /* A UI failure must not roll back a valid runtime transition. */ }
    }
  }

  policy(): CapabilityPolicy | undefined {
    const profile = this.getCurrentProfile();
    return profile ? new CapabilityPolicy(this.pi, profile,
      this.extensionManager.configuredMcpServerNames(), this.skillManager.getLoaded()) : undefined;
  }

  // ------------------------------------------------------------------ discovery

  load(cwd: string): AgentDiscovery {
    this.extensionManager.setCwd(cwd);
    const discovery = discoverAgents(cwd);
    this.state.setDiscovery(discovery);
    return discovery;
  }

  async reload(ctx: ExtensionContext, skillNames?: Set<string>): Promise<CommandResult> {
    this.load(ctx.cwd);
    let current = this.getCurrentName();
    if (!current && this.recoveryRequired) {
      try { await this.restoreFromSession(ctx); }
      catch { return { ok: false, type: "error", message: "Profile state could not be recovered; check session storage and reload again." }; }
      current = this.getCurrentName();
    }
    if (!current) return { ok: true, type: "info", message: "✓ Reloaded agent profiles" };
    return this.activate(current, ctx, skillNames);
  }

  getDiscovery(): AgentDiscovery {
    return this.state.getDiscovery() ?? { agents: [], invalid: [], globalDir: "", projectDir: null };
  }

  getCurrentName(): string | null {
    return this.state.getCurrentAgent();
  }

  getCurrentProfile(): AgentProfile | undefined {
    return this.state.getProfile();
  }

  find(name: string): AgentProfile | undefined {
    return this.getDiscovery().agents.find((a) => a.name === name);
  }

  findInvalid(name: string): InvalidAgent | undefined {
    return this.getDiscovery().invalid.find((i) => i.name === name);
  }

  setLoadedSkillNames(names: string[]): void {
    this.loadedSkillNames = new Set(names);
  }

  // ------------------------------------------------------------ reference checks

  /**
   * Cross-check a profile's references against the live runtime.
   * - Unknown skills are *errors* (activation is refused) when `skillNames` is
   *   known. When `skillNames` is `null` (skills not yet observable, e.g. a
   *   shortcut fired before the first turn), the check is skipped — the skill
   *   simply never appears in the system prompt.
   * - Unknown extensions are *warnings* only, because Pi exposes no reliable
   *   extension registry (the capability layer is name-based).
   */
  validateReferences(
    profile: AgentProfile,
    skillNames: Set<string> | null,
  ): { errors: string[]; warnings: string[] } {
    const errors: string[] = [];
    const warnings: string[] = [];

    if (profile.skills !== undefined && skillNames) {
      for (const skillName of profile.skills) {
        if (!skillNames.has(skillName)) {
          errors.push(`references unknown skill "${skillName}"`);
        }
      }
    }

    if (
      profile.extensions !== undefined &&
      profile.extensions.length > 0 &&
      !profile.extensions.includes(WILDCARD)
    ) {
      const known = this.extensionManager.knownExtensionNames();
      const configuredMcp = this.extensionManager.configuredMcpServerNames();
      for (const extName of profile.extensions) {
        if (configuredMcp.has(extName)) {
          warnings.push(
            `"${extName}" is an MCP server, not an extension package — declare it via the \`mcp\` field instead of \`extensions\`.`,
          );
          continue;
        }
        if (extName === "pi-mcp-adapter" && profile.mcp === undefined) {
          warnings.push(
            `"pi-mcp-adapter"'s tools are now governed by the \`mcp\` field: add e.g. \`mcp: ["<server>"]\` to expose only the servers you want, or \`mcp: []\` to disable all MCP tools.`,
          );
          continue;
        }
        if (!known.has(extName)) {
          warnings.push(
            `extension "${extName}" is not currently loaded (its agent-scoped capability will be inert). ` +
              `If this is an MCP server, run /mcp status to check whether pi-mcp-adapter registered its tools — ` +
              `if none are listed, the server config is missing (expected at ~/.pi/agent/mcp.json) or the server failed to start.`,
          );
        }
      }
    }

    if (profile.mcp !== undefined && !profile.mcp.includes(WILDCARD)) {
      const configuredMcp = this.extensionManager.configuredMcpServerNames();
      for (const serverName of profile.mcp) {
        if (!configuredMcp.has(serverName)) {
          warnings.push(
            `MCP server "${serverName}" is not configured in ~/.pi/agent/mcp.json (its tools will be inactive).`,
          );
        }
      }
    }

    if (profile.mcp?.length && !profile.mcp.includes(WILDCARD)) {
      const { mcp } = this.extensionManager.resolveTools(profile);
      if (!mcp.length) warnings.push("No server-scoped MCP tools are registered yet. Enable direct/namespace tools in the adapter; the unscoped mcp/mcpScript gateway is disabled for explicit server lists. Use mcp: [\"*\"] only if unrestricted MCP access is intended.");
    }

    // `tools` manages *builtin* tools only. Third-party tools (extension-
    // registered, incl. MCP) are managed via `extensions`/`mcp`; listing one here is
    // a hard error so the misconfiguration surfaces instead of silently
    // disabling builtin tools.
    if (profile.tools !== undefined && !profile.tools.includes(WILDCARD)) {
      const builtinTools = this.toolManager.builtinToolNames();
      for (const toolName of profile.tools) {
        if (!builtinTools.has(toolName)) {
          errors.push(
            `tool "${toolName}" is not a builtin Pi tool — third-party tools are managed via the extensions/mcp fields`,
          );
        }
      }
    }

    return { errors, warnings };
  }

  // ---------------------------------------------------------------- activation

  async activate(
    name: string,
    ctx: ExtensionContext,
    skillNames?: Set<string> | null,
  ): Promise<CommandResult> {
    if (this.transitioning || !ctx.isIdle()) {
      return { ok: false, message: "Agent is busy; wait until it settles before switching profiles.", type: "warning" };
    }
    const discovery = this.state.getDiscovery() ?? this.load(ctx.cwd);

    const agent = discovery.agents.find((a) => a.name === name);
    if (!agent) {
      const invalid = discovery.invalid.find((i) => i.name === name);
      if (invalid) {
        return {
          ok: false,
          message: `Agent "${name}" is invalid and cannot be activated:\n  - ${invalid.errors.join("\n  - ")}`,
          type: "error",
        };
      }
      const available = discovery.agents.map((a) => a.name).join(", ") || "(none)";
      return {
        ok: false,
        message: `Unknown agent "${name}". Available: ${available}`,
        type: "error",
      };
    }

    // Reference validation first — refuse activation on hard errors.
    const effectiveSkillNames = skillNames ?? this.loadedSkillNames;
    const { errors, warnings } = this.validateReferences(agent, effectiveSkillNames);
    if (errors.length > 0) {
      return {
        ok: false,
        message: `Agent "${name}" was not activated:\n  - ${errors.join("\n  - ")}`,
        type: "error",
      };
    }

    const rollback = {
      ...this.modelManager.captureOriginal(ctx), tools: this.toolManager.captureOriginal(),
    };
    const previous = this.getCurrentProfile();
    const previousKey = this.state.getContextKey();
    const previousConfigurationKey = this.state.getConfigurationKey();
    const previousOriginal = this.state.getOriginal();
    const baseline = previousOriginal ?? rollback;
    this.transitioning = true;
    let committed = false;
    try {
      const applied = await this.modelManager.applyModel(agent, ctx, baseline);
      if (!applied.ok) throw new Error(applied.error);
      this.modelManager.applyThinking(agent, baseline);
      this.applyToolDomains(agent);
      this.state.setOriginal(baseline);
      const effective = { ...agent,
        model: agent.model ?? (baseline.modelProvider && baseline.modelId
          ? `${baseline.modelProvider}/${baseline.modelId}` : undefined),
        thinking: agent.thinking ?? baseline.thinking,
      };
      this.state.commit(agent, profileContextKey(effective), profileFingerprint(effective));
      this.applyCapabilityRestrictions(agent, false);
      committed = true;
      this.persist(); // establish ownership before listeners inject messages
      this.recoveryRequired = false;
      this.reconcileTools();
      this.publish(ctx);
      this.extensionManager.emitChanged();
      this.reconcileTools();
    } catch (error) {
      if (previous) this.state.commit(previous, previousKey, previousConfigurationKey);
      else this.state.reset();
      this.state.setOriginal(previousOriginal);
      await this.rollbackRuntime(rollback, ctx, committed);
      return { ok: false, type: "error", message: `Agent "${name}" was not activated: ${error instanceof Error ? error.message : String(error)}` };
    } finally {
      this.transitioning = false;
    }

    const summary = this.buildSummary(agent);
    const warningBlock =
      warnings.length > 0 ? `\n\nWarnings:\n  - ${warnings.join("\n  - ")}` : "";

    return {
      ok: true,
      message: `✓ Switched to agent: ${agent.name}\n${summary}${warningBlock}`,
      type: warnings.length > 0 ? "warning" : "info",
    };
  }

  // -------------------------------------------------------------------- reset

  async reset(ctx: ExtensionContext): Promise<CommandResult> {
    if (this.transitioning || !ctx.isIdle()) {
      return { ok: false, message: "Agent is busy; cannot reset during a run.", type: "warning" };
    }
    const previous = this.state.getCurrentAgent();
    if (!previous) {
      return { ok: false, message: "Already using the default configuration", type: "info" };
    }

    const previousProfile = this.getCurrentProfile()!;
    const previousKey = this.state.getContextKey();
    const previousConfigurationKey = this.state.getConfigurationKey();
    const baseline = this.state.getOriginal();
    const rollback = { ...this.modelManager.captureOriginal(ctx), tools: this.toolManager.captureOriginal() };
    let committed = false;
    this.transitioning = true;
    try {
      const applied = await this.modelManager.applyModel({}, ctx, baseline);
      if (!applied.ok) return { ok: false, message: `Reset failed: ${applied.error}`, type: "error" };
      if (baseline?.thinking) this.pi.setThinkingLevel(baseline.thinking);
      if (baseline?.tools !== undefined) this.toolManager.restoreOriginal(baseline.tools);
      else this.toolManager.activateAll();
      this.state.reset(baseline);
      this.applyCapabilityRestrictions(null, false);
      committed = true;
      this.persist();
      this.recoveryRequired = false;
      this.publish(ctx);
      this.extensionManager.emitChanged();
      return { ok: true, message: `✓ Reset to default (was: ${previous})`, type: "info" };
    } catch (error) {
      this.state.commit(previousProfile, previousKey, previousConfigurationKey);
      this.state.setOriginal(baseline);
      await this.rollbackRuntime(rollback, ctx, committed);
      return { ok: false, type: "error", message: `Reset failed: ${error instanceof Error ? error.message : String(error)}` };
    } finally {
      this.transitioning = false;
    }
  }

  /** Identity, ownership and gates are restored even if model/tool rollback fails. */
  private async rollbackRuntime(snapshot: OriginalSnapshot, ctx: ExtensionContext, committed: boolean): Promise<void> {
    this.recoveryRequired = false;
    this.applyCapabilityRestrictions(this.getCurrentProfile() ?? null, false);
    try { if (committed) this.persist(); }
    catch {
      this.recoveryRequired = true;
      this.skillManager.setAllowed([]);
      this.extensionManager.setDomainsAllowed([], [], false);
      ctx.ui.notify("Profile rollback could not be saved. Check session storage and use /agents reload before continuing.", "warning");
    }
    this.publish(ctx);
    try {
      await this.modelManager.restoreOriginal(snapshot, ctx);
      this.toolManager.restoreOriginal(this.recoveryRequired ? [] : snapshot.tools);
      this.reconcileTools();
    } catch { this.pi.setActiveTools([]); }
    if (committed) {
      try { this.extensionManager.emitChanged(); this.reconcileTools(); }
      catch { this.pi.setActiveTools([]); }
    }
  }

  // ---------------------------------------------------------- session restore

  /**
   * Restore the last active agent from session state. Called from
   * `session_start`. Re-applies model/thinking and re-installs the allowlists
   * so isolation survives a restart.
   */
  async restoreFromSession(ctx: ExtensionContext): Promise<void> {
    try { await this.restoreBranch(ctx); }
    catch (error) {
      this.recoveryRequired = true;
      this.skillManager.setAllowed([]);
      this.extensionManager.setDomainsAllowed([], [], false);
      this.pi.setActiveTools([]);
      this.publish(ctx);
      throw error;
    }
  }

  private async restoreBranch(ctx: ExtensionContext): Promise<void> {
    this.contextManager.clear();
    const sessionId = ctx.sessionManager.getSessionId();
    const sameSession = this.sessionId === sessionId;
    this.sessionId = sessionId;
    let latest: PersistedState | undefined;
    for (const entry of ctx.sessionManager.getBranch()) {
      if (entry.type === "custom" && entry.customType === STATE_ENTRY_TYPE) {
        latest = readPersistedState(entry.data);
      }
    }

    if (!latest?.currentAgent) {
      const original = latest?.original ?? (sameSession ? this.state.getOriginal() : null);
      const originalTools = original?.tools;
      if (originalTools !== undefined) this.toolManager.restoreOriginal(originalTools);
      this.state.reset(latest?.original ?? null);
      this.recoveryRequired = false;
      this.applyCapabilityRestrictions(null, false);
      this.publish(ctx);
      this.extensionManager.emitChanged();
      return;
    }

    this.state.setOriginal(latest.original ?? null);
    const profile = this.find(latest.currentAgent);
    const errors = profile ? this.validateReferences(profile, this.loadedSkillNames).errors : ["profile missing or invalid"];
    const applied = profile && errors.length === 0
      ? await this.modelManager.applyModel(profile, ctx, latest.original)
      : { ok: false as const, error: errors.join("; ") };
    if (!profile || !applied.ok) {
      await this.restoreOriginal(ctx);
      this.state.reset(latest.original);
      this.applyCapabilityRestrictions(null, false);
      ctx.ui.notify(`Could not restore agent "${latest.currentAgent}": ${!applied.ok ? applied.error : "profile missing"}`, "warning");
      this.persist();
      this.recoveryRequired = false;
      this.publish(ctx);
      this.extensionManager.emitChanged();
      return;
    }
    this.modelManager.applyThinking(profile, latest.original);
    const effective = { ...profile,
      model: profile.model ?? (latest.original?.modelProvider && latest.original.modelId
        ? `${latest.original.modelProvider}/${latest.original.modelId}` : undefined),
      thinking: profile.thinking ?? latest.original?.thinking,
    };
    const key = profileContextKey(effective);
    const configurationKey = profileFingerprint(effective);
    this.state.commit(profile, key, configurationKey);
    this.applyToolDomains(profile);
    this.applyCapabilityRestrictions(profile, false);
    if (latest.version !== 2 || latest.contextKey !== key || latest.configurationKey !== configurationKey) this.persist();
    this.recoveryRequired = false;
    this.publish(ctx);
    this.extensionManager.emitChanged();
    this.reconcileTools();
  }

  /** Apply one profile's allowlists, or lift all restrictions on reset. */
  private applyCapabilityRestrictions(profile: AgentProfile | null, notify = true): void {
    this.skillManager.setAllowed(profile?.skills ?? null);
    this.extensionManager.setDomainsAllowed(
      profile ? profile.extensions ?? [] : null,
      profile ? profile.mcp ?? [] : null,
      notify,
    );
  }

  /**
   * Compute and apply the final active tool set as the union of three
   * orthogonal domains:
   *   - builtin part:  `tools` field (absent ⇒ all builtin tools; `["*"]` ⇒ all);
   *   - extension part: `extensions` field (package ids; strict allowlist:
   *     absent / `[]` ⇒ none; list ⇒ only owned tools; `["*"]` ⇒ all registered);
   *   - mcp part:       `mcp` field (server names; strict allowlist:
   *     absent / `[]` ⇒ none; list ⇒ only attributed direct/namespace tools;
   *     `["*"]` ⇒ all registered).
   * No-op when the result equals the current active set, to avoid rebuilding
   * the system prompt unnecessarily.
   */
  /** Re-derive policy from the full registry, never another extension's active set. */
  allowedTools(profile = this.getCurrentProfile()): Set<string> {
    if (this.recoveryRequired) return new Set();
    if (!profile) return new Set(this.pi.getActiveTools());
    return new CapabilityPolicy(this.pi, profile, this.extensionManager.configuredMcpServerNames()).allowed;
  }

  reconcileTools(policy?: CapabilityPolicy): void {
    const profile = this.getCurrentProfile();
    if (profile) this.applyToolDomains(profile, policy);
  }

  private applyToolDomains(profile: AgentProfile, policy?: CapabilityPolicy): void {
    const nextActive = this.recoveryRequired ? [] : [...(policy ?? new CapabilityPolicy(this.pi, profile,
      this.extensionManager.configuredMcpServerNames())).allowed];
    const current = this.pi.getActiveTools();
    if (
      current.length === nextActive.length &&
      current.every((name) => nextActive.includes(name))
    ) {
      return;
    }
    this.pi.setActiveTools(nextActive);
  }

  /** Restore the original model/thinking/tools snapshot captured on activation. */
  private async restoreOriginal(ctx: ExtensionContext): Promise<void> {
    const snapshot = this.state.getOriginal();
    if (snapshot) {
      await this.modelManager.restoreOriginal(snapshot, ctx);
      if (snapshot.tools !== undefined) {
        this.toolManager.restoreOriginal(snapshot.tools);
        return;
      }
    }
    // No usable snapshot (e.g. a session that predates the feature): fall back
    // to Pi's default, i.e. every known tool active.
    this.toolManager.activateAll();
  }

  persist(): void {
    this.pi.appendEntry(STATE_ENTRY_TYPE, this.state.toPersisted());
  }

  // ---------------------------------------------------------------- formatting

  buildSummary(agent: AgentProfile): string {
    const model = agent.model ?? "(pre-profile default)";
    const thinking = agent.thinking ?? "(pre-profile default)";
    const skills = formatListField(agent.skills, "(unrestricted)");
    const extensions = formatListField(agent.extensions, "(none)");
    const mcp = formatListField(agent.mcp, "(none)");
    const tools = formatListField(agent.tools, "(all builtin)");

    return `Model: ${model}\nThinking: ${thinking}\nHistory: ${agent.history ?? "shared"}\nTools: ${tools}\nSkills: ${skills}\nExtensions: ${extensions}\nMCP: ${mcp}`;
  }

  /** Full config display for `/agent info`. */
  buildInfoText(
    agent: AgentProfile,
    skillNames: Set<string> | null,
  ): string {
    const lines: string[] = [];
    lines.push(`Name: ${agent.name}`);
    lines.push(`Description: ${agent.description}`);
    lines.push(`Model: ${agent.model ?? "(pre-profile default)"}`);
    lines.push(`Thinking: ${agent.thinking ?? "(pre-profile default)"}`);
    lines.push(`Context partition: ${this.state.getContextKey()}`);
    lines.push(`History: ${agent.history ?? "shared"}`);
    lines.push(
      `Tools (builtin): ${formatListField(agent.tools, "(all builtin)")}`,
    );
    lines.push(`Source: ${agent.source} (${agent.filePath})`);
    lines.push("");

    const prompt = agent.systemPrompt.trim();
    const MAX = 2000;
    const truncated =
      prompt.length > MAX ? `${prompt.slice(0, MAX)}\n… (truncated)` : prompt;
    lines.push(`System Prompt:\n${truncated || "(empty)"}`);
    lines.push("");

    if (agent.skills !== undefined) {
      lines.push(`Skills (${agent.skills.length}):`);
      if (agent.skills.length === 0) lines.push("  (none)");
      for (const s of agent.skills) {
        if (!skillNames) {
          lines.push(`  ${s}`);
        } else {
          lines.push(skillNames.has(s) ? `  ✓ ${s}` : `  ✗ ${s} (not loaded)`);
        }
      }
    } else {
      lines.push("Skills: (unrestricted)");
    }
    lines.push("");

    const knownExtensions = this.extensionManager.knownExtensionNames();
    const configuredMcp = this.extensionManager.configuredMcpServerNames();
    if (agent.extensions !== undefined) {
      lines.push(`Extensions (${agent.extensions.length}):`);
      if (agent.extensions.length === 0) lines.push("  (none)");
      for (const e of agent.extensions) {
        if (e === WILDCARD) {
          lines.push("  * (all loaded)");
        } else {
          lines.push(configuredMcp.has(e)
            ? `  ⚠ ${e} (MCP server — use the mcp field instead)`
            : knownExtensions.has(e)
              ? `  ✓ ${e}`
              : `  ⚠ ${e} (not detected)`);
        }
      }
    } else {
      lines.push("Extensions: (none)");
    }
    lines.push("");

    if (agent.mcp !== undefined) {
      lines.push(`MCP servers (${agent.mcp.length}):`);
      if (agent.mcp.length === 0) lines.push("  (none)");
      for (const m of agent.mcp) {
        if (m === WILDCARD) lines.push("  * (all configured)");
        else lines.push(configuredMcp.has(m) ? `  ✓ ${m}` : `  ⚠ ${m} (not configured)`);
      }
    } else {
      lines.push("MCP: (none)");
    }

    return lines.join("\n");
  }
}

/** Render a list field for display, honouring absent / empty / wildcard. */
function formatListField(
  list: string[] | undefined,
  absentLabel: string,
): string {
  if (list === undefined) return absentLabel;
  if (list.length === 0) return "(none)";
  if (list.includes(WILDCARD)) return "(all)";
  return list.join(", ");
}
