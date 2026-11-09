/** Public Pi hooks connect to the committed profile runtime; no private runner mutation. */
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Key } from "@earendil-works/pi-tui";
import { AgentManager } from "./agent-manager";
import { registerCommands } from "./commands";
import { compactPartition } from "./compaction-manager";
import { hasProfileHistory } from "./context-manager";
import { ProfileRuntime } from "./profile-runtime";
import { openAgentSelector } from "./ui/agent-selector";
import { readPersistedState, STATE_ENTRY_TYPE } from './agent-state';
import type { AgentProfile } from "./profile";
export type { AgentProfileCapabilityGate, CapabilityOwner } from "./profile-runtime";

type ModelSelection = { provider: string; id: string };
type DesktopProfileOptions = {
  target: string | null;
  skills: import("@earendil-works/pi-coding-agent").Skill[];
  mcpServers?: string[];
  snapshot?: AgentProfile;
  forceActivate?: boolean;
  defaultModel?: ModelSelection;
  restoredModel?: ModelSelection;
};

export default function agentProfileManager(pi: ExtensionAPI, desktop?: DesktopProfileOptions): void {
  const manager = new AgentManager(pi,desktop?.mcpServers);
  const runtime = new ProfileRuntime(pi, manager,!!desktop);
  const globals = globalThis as unknown as Record<string, unknown>;
  globals.__PI_AGENT_PROFILE__ = runtime.gate;

  pi.on("session_start", async (_event, ctx) => {
    if (!desktop) return runtime.restore(ctx);
    manager.skillManager.setLoaded(desktop.skills);
    manager.setLoadedSkillNames(desktop.skills.map(s => s.name));
    const entry = ctx.sessionManager.getBranch().findLast(e => e.type === 'custom' && e.customType === STATE_ENTRY_TYPE);
    const previous = entry?.type === 'custom' ? readPersistedState(entry.data) : undefined;
    let inheritedModel: string | undefined;
    if (desktop.target !== null && !desktop.snapshot?.model && (desktop.defaultModel || desktop.restoredModel)) {
      const availableModels = ctx.modelRegistry.getAvailable();
      const available = (selection: ModelSelection | undefined) =>
        selection && availableModels.find(
          (model) => model.provider === selection.provider && model.id === selection.id,
        );
      const configured = available(desktop.defaultModel);
      if (desktop.defaultModel && !configured) {
        ctx.ui.notify("默认模型当前不可用，将使用会话中可用的模型。请检查模型配置或重新选择默认模型。", "warning");
      }
      const selected = configured ?? available(desktop.restoredModel);
      if (selected) inheritedModel = `${selected.provider}/${selected.id}`;
    }
    if (!desktop.forceActivate&&(previous?.currentAgent ?? null) === desktop.target) return runtime.restore(ctx,desktop.snapshot,inheritedModel);
    manager.load(ctx.cwd);
    manager.state.setOriginal(previous?.original ?? null);
    if (desktop.target === null) {
      manager.state.reset(previous?.original ?? null);
      pi.appendEntry(STATE_ENTRY_TYPE, manager.state.toPersisted());
      await runtime.restore(ctx);
    } else {
      const result = await manager.activate(desktop.target, ctx, new Set(desktop.skills.map(s => s.name)), inheritedModel);
      if (!result.ok) { pi.setActiveTools([]); throw new Error(result.message); }
      runtime.enforce(ctx);
    }
  });
  pi.on("session_tree", (_event, ctx) => desktop ? undefined : runtime.restore(ctx));
  pi.on("agent_settled", () => runtime.resetRun());
  pi.on("session_shutdown", (_event, ctx) => {
    runtime.dispose();
    manager.contextManager.clear();
    if (globals.__PI_AGENT_PROFILE__ === runtime.gate) {
      delete globals.__PI_AGENT_PROFILE__;
      if (ctx.hasUI && typeof ctx.ui.setStatus === "function") ctx.ui.setStatus("agent-profile", undefined);
    }
  });

  pi.on("input", (event, ctx) => {
    if (manager.isRecovering()) {
      ctx.ui.notify("Profile state needs recovery. Check session storage and run /agents reload.", "warning");
      return { action: "handled" };
    }
    const match = /^\/skill:([^\s]+)/.exec(event.text.trim());
    if (manager.getCurrentProfile() && match && !manager.skillManager.isAllowed(match[1])) {
      ctx.ui.notify(`Skill "${match[1]}" is not allowed by the active profile.`, "warning");
      return { action: "handled" };
    }
  });
  pi.on("before_agent_start", (event, ctx) => runtime.beforeStart(event, ctx));
  pi.on("turn_start", (_event, ctx) => runtime.enforce(ctx));
  pi.on("message_end", (event, ctx) => runtime.observe(event.message, ctx));
  pi.on("context", (_event, ctx) => {
    const messages = runtime.context(ctx);
    return messages ? { messages } : undefined;
  });
  pi.on("before_provider_request", (event, ctx) => runtime.beforeRequest(event.payload, ctx));
  pi.on("tool_call", (event, ctx) => {
    if (manager.isRecovering()) return { block: true, reason: "Profile state needs recovery." };
    const policy = manager.policy();
    if (!policy) return;
    if (!policy.allowed.has(event.toolName)) return { block: true, reason: "Tool is not allowed by the active profile." };
    if (event.toolName === "read" && typeof event.input.path === "string" && manager.skillManager.deniedPath(event.input.path, ctx.cwd)) {
      return { block: true, reason: "Skill is not allowed by the active profile." };
    }
  });

  pi.on("session_before_compact", (event, ctx) => {
    const messages = runtime.context(ctx);
    if (messages) return compactPartition(event, ctx, messages, manager.state.getContextKey(), manager.state.getConfigurationKey());
  });
  pi.on("session_before_tree", (event, ctx) => {
    if ((manager.getCurrentProfile() || hasProfileHistory(ctx.sessionManager.getBranch())) && event.preparation.userWantsSummary) {
      return { summary: { summary: "", details: { agentProfileIsolation: true } } };
    }
  });

  registerCommands(pi, manager);
  pi.registerShortcut(Key.alt("a"), {
    description: "Switch Agent Profile",
    handler: async (ctx) => { if (ctx.isIdle()) await openAgentSelector(manager, ctx); },
  });
}
