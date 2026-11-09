/** Run lifecycle and provenance. The entry point only connects this runtime to public Pi hooks. */
import type { BeforeAgentStartEvent, BuildSystemPromptOptions, ExtensionAPI, ExtensionContext, ToolInfo } from "@earendil-works/pi-coding-agent";
import { convertToLlm } from "@earendil-works/pi-coding-agent";
import type { Context } from "@earendil-works/pi-ai";
import type { AgentManager } from "./agent-manager";
import { hasProfileHistory, repairToolPairs, type ProfileMessage } from "./context-manager";
import { EXTENSIONS_CHANGED_EVENT } from "./extension-manager";
import { filterPayloadSystemPrompt } from "./prompt-filter";
import { buildAgentSystemPrompt, buildIsolatedBasePrompt, isolatePromptOptions } from "./prompt-manager";
import { filterPayloadTools } from "./request-policy";
import { ProviderBoundary } from "./provider-boundary";

export type CapabilityOwner = string | { extension: string } | { mcp: string };
type Owner = { extension: string } | { mcp: string };
const OWNER_KEY = "agentProfileOwners";
const RECOVERY_PROMPT = "Agent profile state needs recovery. Do not execute tools. Ask the user to check session storage and run /agents reload.";

export interface AgentProfileCapabilityGate {
  isExtensionActive(name: string): boolean;
  isMcpServerActive(name: string): boolean;
  getActiveProfile(): string | null;
  getActiveTools(): string[];
  getAllTools(): ToolInfo[];
  contributeSystemPrompt(owner: CapabilityOwner, text: string): boolean;
  registerMessageType(owner: CapabilityOwner, customType: string): void;
  event: string;
}

interface PromptRun {
  configurationKey: string;
  options: BuildSystemPromptOptions;
  text: string;
  preceding: string;
}

function normalizeOwner(value: unknown): Owner | undefined {
  if (typeof value === "string" && value.trim()) return { extension: value.trim() };
  if (!value || typeof value !== "object") return;
  const owner = value as Record<string, unknown>;
  if (typeof owner.extension === "string" && owner.extension.trim() && owner.mcp === undefined) return { extension: owner.extension.trim() };
  if (typeof owner.mcp === "string" && owner.mcp.trim() && owner.extension === undefined) return { mcp: owner.mcp.trim() };
}

export class ProfileRuntime {
  readonly gate: AgentProfileCapabilityGate;
  private run: PromptRun | undefined;
  private baseOptions: BuildSystemPromptOptions | undefined;
  private readonly contributions = new Map<string, { owner: Owner; text: string }>();
  private readonly messageOwners = new Map<string, Map<string, Owner>>();
  private readonly boundary: ProviderBoundary;

  constructor(pi: ExtensionAPI, private readonly manager: AgentManager,strictBoundary=false) {
    this.boundary = new ProviderBoundary((context, ctx) => this.providerContext(context, ctx),
      (payload, ctx, api) => this.beforeRequest(payload, ctx, api),strictBoundary);
    this.gate = {
      isExtensionActive: (name) => !manager.isRecovering() && manager.extensionManager.isExtensionActive(name),
      isMcpServerActive: (name) => !manager.isRecovering() && manager.extensionManager.isMcpServerActive(name),
      getActiveProfile: () => manager.getCurrentName(),
      getActiveTools: () => [...manager.allowedTools()],
      getAllTools: () => pi.getAllTools(),
      contributeSystemPrompt: (value, text) => {
        const owner = normalizeOwner(value);
        if (!owner || typeof text !== "string" || !manager.getCurrentProfile() || !this.ownerAllowed(owner)) return false;
        this.contributions.set(JSON.stringify(owner), { owner, text });
        return true;
      },
      registerMessageType: (value, customType) => {
        const owner = normalizeOwner(value);
        if (!owner || typeof customType !== "string" || !customType.trim()) return;
        const owners = this.messageOwners.get(customType) ?? new Map<string, Owner>();
        owners.set(JSON.stringify(owner), owner);
        this.messageOwners.set(customType, owners);
      },
      event: EXTENSIONS_CHANGED_EVENT,
    };
    manager.onChange(() => this.resetRun());
  }

  resetRun(): void { this.run = undefined; this.contributions.clear(); }
  dispose(): void { this.resetRun(); this.boundary.dispose(); }

  enforce(ctx: ExtensionContext): void {
    this.manager.reconcileTools();
    if (this.manager.getCurrentProfile() || this.manager.isRecovering() || hasProfileHistory(ctx.sessionManager.getBranch())) this.boundary.attach(ctx);
  }

  async restore(ctx: ExtensionContext,snapshot?: import('./profile').AgentProfile,inheritedModel?: string): Promise<void> {
    this.resetRun();
    this.baseOptions = undefined;
    const discovery=this.manager.load(ctx.cwd);
    if(snapshot)this.manager.state.setDiscovery({...discovery,agents:discovery.agents.map(p=>p.name===snapshot.name?snapshot:p)});
    try { await this.manager.restoreFromSession(ctx, inheritedModel); }
    finally { this.enforce(ctx); }
  }

  private refreshSkills(options: BuildSystemPromptOptions): void {
    const skills = options.skills ?? [];
    this.manager.skillManager.setLoaded(skills);
    this.manager.setLoadedSkillNames(skills.map((skill) => skill.name));
  }

  beforeStart(event: BeforeAgentStartEvent, ctx: ExtensionContext): { systemPrompt: string } | undefined {
    this.enforce(ctx);
    if (this.manager.isRecovering()) return { systemPrompt: RECOVERY_PROMPT };
    const profile = this.manager.getCurrentProfile();
    if (!profile) { this.resetRun(); return; }
    const options = structuredClone(event.systemPromptOptions);
    this.baseOptions = options;
    this.refreshSkills(options);
    const policy = this.manager.policy()!;
    this.manager.reconcileTools(policy);
    // Compare preceding injections against the unfiltered base, before removing denied skills.
    const raw = buildIsolatedBasePrompt(options);
    const preceding = policy.preceding(event.systemPrompt, raw);
    const base = buildIsolatedBasePrompt(isolatePromptOptions(options, profile, policy.allowed, policy.tools));
    const text = buildAgentSystemPrompt(profile, base + preceding);
    this.run = { configurationKey: this.manager.state.getConfigurationKey(), options, preceding, text };
    return { systemPrompt: text };
  }

  observe(message: ProfileMessage, ctx: ExtensionContext): { message: ProfileMessage } | undefined {
    let observed = message;
    if (message.role === "custom") {
      const owners = this.messageOwners.get(message.customType);
      // Preserve the source at message creation so a later registration/reload cannot reassign it.
      if (owners?.size && (!message.details || typeof message.details === "object")) {
        observed = { ...message, details: { ...(message.details as Record<string, unknown> | undefined), [OWNER_KEY]: [...owners.values()] } };
      }
    }
    const branch = ctx.sessionManager.getBranch();
    if (this.manager.getCurrentProfile() || hasProfileHistory(branch)) {
      this.manager.contextManager.observe(observed, this.manager.state.getContextKey(), branch);
    }
    return observed === message ? undefined : { message: observed };
  }

  context(ctx: ExtensionContext): ProfileMessage[] | undefined {
    if (this.manager.isRecovering()) return [];
    const branch = ctx.sessionManager.getBranch();
    const profile = this.manager.getCurrentProfile();
    if (!profile && !hasProfileHistory(branch)) return;
    this.boundary.attach(ctx);
    const policy = this.manager.policy();
    this.manager.reconcileTools(policy);
    const messages = this.manager.contextManager.build(branch, this.manager.state.getContextKey(), this.manager.state.getConfigurationKey());
    if (!policy) return repairToolPairs(messages);
    const filtered = messages.flatMap<ProfileMessage>((message) => {
      if (message.role === "custom") {
        const saved = message.details && typeof message.details === "object"
          ? (message.details as Record<string, unknown>)[OWNER_KEY] : undefined;
        if (saved !== undefined && (!Array.isArray(saved) || !saved.length)) return [];
        const owners = Array.isArray(saved) ? saved.map(normalizeOwner)
          : [...(this.messageOwners.get(message.customType)?.values() ?? [])];
        // Declared-but-denied/conflicting sources must not fall back to capability inference.
        if (owners.length && !owners.every((owner) => owner && this.ownerAllowed(owner))) return [];
        if (owners.length) {
          const content = typeof message.content === "string" ? policy.filterText(message.content, true)
            : message.content.flatMap<typeof message.content[number]>((part) => {
              if (part.type !== "text") return [part];
              const text = policy.filterText(part.text, true);
              return text.trim() ? [{ ...part, text }] : [];
            });
          return (typeof content === "string" ? content.trim() : content.length) ? [{ ...message, content }] : [];
        }
        const text = typeof message.content === "string" ? message.content
          : message.content.filter((part) => part.type === "text").map((part) => part.text).join("\n");
        const content = policy.filterText(text);
        return content.trim() ? [{ ...message, content }] : [];
      }
      if (message.role === "assistant") {
        const content = message.content.flatMap<typeof message.content[number]>((part) => {
          if (part.type !== "text" && part.type !== "thinking") return [part];
          const text = policy.filterText(part.type === "text" ? part.text : part.thinking, true);
          if (!text.trim()) return [];
          if (text === (part.type === "text" ? part.text : part.thinking)) return [part];
          // Provider signatures cannot survive edits to signed reasoning/text.
          if (part.type === "thinking") return [{ type: "thinking", thinking: text }];
          return [{ ...part, text, textSignature: undefined }];
        });
        return content.length ? [{ ...message, content }] : [];
      }
      if (message.role === "compactionSummary") {
        const summary = policy.filterText(message.summary, true);
        return summary.trim() ? [{ ...message, summary }] : [];
      }
      return [message]; // user-authored text is an intentional shared input
    });
    return repairToolPairs(filtered, policy.allowed);
  }

  beforeRequest(payload: unknown, ctx: ExtensionContext, api = ctx.model?.api): unknown {
    if (this.manager.isRecovering()) {
      filterPayloadSystemPrompt(payload, RECOVERY_PROMPT, () => "", RECOVERY_PROMPT, api);
      return filterPayloadTools(payload, new Set());
    }
    const profile = this.manager.getCurrentProfile();
    if (!profile) return payload;
    const policy = this.manager.policy()!;
    this.manager.reconcileTools(policy);
    const current = this.run?.configurationKey === this.manager.state.getConfigurationKey() ? this.run : undefined;
    // Retries/continuations may not run before_agent_start. They still receive a clean base and tool policy.
    const options = current?.options ?? this.baseOptions ?? { cwd: ctx.cwd, skills: this.manager.skillManager.getLoaded() };
    const preceding = current ? policy.filterText(current.preceding) : "";
    let trusted = buildAgentSystemPrompt(profile,
      buildIsolatedBasePrompt(isolatePromptOptions(options, profile, policy.allowed, policy.tools)) + preceding);
    for (const { owner, text } of this.contributions.values()) {
      if (this.ownerAllowed(owner)) trusted += "\n\n" + policy.filterText(text, true);
    }
    filterPayloadSystemPrompt(payload, [trusted, current?.text ?? ""], (text) => policy.filterText(text), trusted, api);
    return filterPayloadTools(payload, policy.allowed);
  }

  private providerContext(context: Context, ctx: ExtensionContext): Context {
    const messages = this.context(ctx);
    if (!messages) return context;
    const policy = this.manager.policy();
    const instructions = { system: context.systemPrompt ?? "" };
    this.beforeRequest(instructions, ctx);
    return { ...context, systemPrompt: instructions.system, messages: convertToLlm(messages),
      tools: this.manager.isRecovering() ? [] : policy ? context.tools?.filter((tool) => policy.allowed.has(tool.name)) : context.tools };
  }

  private ownerAllowed(owner: Owner): boolean {
    if (this.manager.isRecovering()) return false;
    return "mcp" in owner ? this.manager.extensionManager.isMcpServerActive(owner.mcp)
      : this.manager.extensionManager.isExtensionActive(owner.extension);
  }
}
