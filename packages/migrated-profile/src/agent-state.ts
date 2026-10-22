/** Committed in-memory identity and baseline, serialized through public session entries. */

import { isThinkingLevel, type AgentDiscovery, type AgentProfile, type ThinkingLevelValue } from "./profile";

export interface OriginalSnapshot {
  modelProvider?: string;
  modelId?: string;
  thinking?: ThinkingLevelValue;
  tools?: string[];
}

export interface PersistedState {
  version?: 2;
  currentAgent: string | null;
  original: OriginalSnapshot | null;
  contextKey?: string;
  configurationKey?: string;
  /** Last committed configuration, useful for diagnostics/migration. */
  profile?: AgentProfile;
}

export const STATE_ENTRY_TYPE = "agent-profile-state";

/** Session JSON is untyped and may predate this extension version. */
export function readPersistedState(value: unknown): PersistedState | undefined {
  if (!value || typeof value !== "object") return;
  const data = value as Record<string, unknown>;
  if (data.currentAgent !== null && typeof data.currentAgent !== "string") return;
  let original: OriginalSnapshot | null = null;
  if (data.original && typeof data.original === "object") {
    const raw = data.original as Record<string, unknown>;
    original = {
      modelProvider: typeof raw.modelProvider === "string" ? raw.modelProvider : undefined,
      modelId: typeof raw.modelId === "string" ? raw.modelId : undefined,
      thinking: isThinkingLevel(raw.thinking) ? raw.thinking : undefined,
      tools: raw.tools === undefined ? undefined : Array.isArray(raw.tools) && raw.tools.every((name) => typeof name === "string") ? [...raw.tools] : [],
    };
  }
  return { currentAgent: data.currentAgent as string | null, original,
    version: data.version === 2 ? 2 : undefined,
    contextKey: typeof data.contextKey === "string" ? data.contextKey : undefined,
    configurationKey: typeof data.configurationKey === "string" ? data.configurationKey : undefined };
}

export class AgentStateManager {
  private currentAgent: string | null = null;
  private discovery: AgentDiscovery | null = null;
  private original: OriginalSnapshot | null = null;
  private profile: AgentProfile | undefined;
  private contextKey = "default";
  private configurationKey = "default";

  getProfile(): AgentProfile | undefined { return this.profile; }
  getContextKey(): string { return this.contextKey; }
  getConfigurationKey(): string { return this.configurationKey; }
  commit(profile: AgentProfile, contextKey: string, configurationKey = contextKey): void {
    const snapshot = structuredClone(profile);
    for (const value of Object.values(snapshot)) if (Array.isArray(value)) Object.freeze(value);
    this.profile = Object.freeze(snapshot);
    this.currentAgent = profile.name;
    this.contextKey = contextKey;
    this.configurationKey = configurationKey;
  }

  getCurrentAgent(): string | null {
    return this.currentAgent;
  }

  getDiscovery(): AgentDiscovery | null {
    return this.discovery;
  }

  setDiscovery(discovery: AgentDiscovery): void {
    this.discovery = discovery;
  }

  getOriginal(): OriginalSnapshot | null {
    return this.original ? structuredClone(this.original) : null;
  }

  setOriginal(snapshot: OriginalSnapshot | null): void {
    this.original = snapshot ? structuredClone(snapshot) : null;
  }

  /** Return to default, optionally retaining the baseline for later reload/reset. */
  reset(original: OriginalSnapshot | null = null): void {
    this.currentAgent = null;
    this.setOriginal(original);
    this.profile = undefined;
    this.contextKey = "default";
    this.configurationKey = "default";
  }

  /** Serialize the current state for session persistence. */
  toPersisted(): PersistedState {
    return {
      version: 2,
      currentAgent: this.currentAgent,
      original: this.getOriginal(),
      contextKey: this.contextKey,
      configurationKey: this.configurationKey,
      profile: this.profile ? structuredClone(this.profile) : undefined,
    };
  }
}
