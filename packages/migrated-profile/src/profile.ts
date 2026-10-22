/**
 * Core data model for Agent Profiles.
 *
 * An `AgentProfile` is a *complete* configuration object:
 *
 *   AgentProfile
 *   ├── systemPrompt   (markdown body of the profile file)
 *   ├── model          (optional "provider/modelId")
 *   ├── thinking       (optional thinking level)
 *   ├── tools          (optional list of tool names)
 *   ├── skills         (optional list of skill names)
 *   ├── extensions     (optional list of extension package names)
 *   └── mcp            (optional list of MCP server names)
 *
 * Switching agents replaces the *whole* effective config with the target
 * profile. It never merges two profiles together (no `old + new` pollution).
 */

/** Thinking levels supported by Pi. */
export const THINKING_LEVELS = [
  "off",
  "minimal",
  "low",
  "medium",
  "high",
  "xhigh",
  "max",
] as const;

export type ThinkingLevelValue = (typeof THINKING_LEVELS)[number];

export type AgentSource = "user" | "project";

/**
 * A validated Agent Profile.
 *
 * `skills` is `undefined` when the profile does not declare it (meaning
 * "inherit / unrestricted"). `extensions` / `mcp` are `undefined` when the
 * profile does not declare them (meaning "none" — strict allowlist); they are an
 * *empty array* when explicitly declared empty (same meaning, "none").
 */
export interface AgentProfile {
  /** Shared conversation by default; private resumes a configuration-specific partition. */
  history?: "shared" | "private";
  name: string;
  description: string;
  systemPrompt: string;
  /** Absent: use the model captured before the first profile, not the previous profile. */
  model?: string;
  /** Absent: use the pre-profile level (Pi clamps it to the selected model). */
  thinking?: ThinkingLevelValue;
  /**
   * Active *builtin* Pi tools only (read, bash, edit, …). Absent ⇒ all builtin
   * tools; explicit list (even empty) ⇒ exact set; `["*"]` ⇒ all builtin tools.
   * Third-party tools (incl. MCP) are managed via `extensions` / `mcp`, not here.
   */
  tools?: string[];
  skills?: string[];
  /**
   * Third-party *extension packages* (extension package ids, e.g.
   * "pi-mcp-adapter"). Strict allowlist:
   *   - absent / `[]` ⇒ no third-party extension tools are active;
   *   - `["pkg"]`     ⇒ exactly that package's tools (auto-activated);
   *   - `["*"]`       ⇒ every loaded extension (unrestricted).
   * MCP servers are NOT matched here — declare them in `mcp`.
   */
  extensions?: string[];
  /**
   * MCP servers (names as configured in ~/.pi/agent/mcp.json, e.g.
   * "ida-pro-mcp"). Controls the whole MCP tool domain (per-server direct
   * tools and namespace proxies). The unscoped gateway/mcpScript are enabled
   * only with a wildcard. Strict allowlist:
   *   - absent / `[]` ⇒ all MCP tools disabled (agent unaware of MCP);
   *   - `["srv"]`     ⇒ only attributed tools of that server stay active;
   *   - `["*"]`       ⇒ every configured server (unrestricted).
   */
  mcp?: string[];
  source: AgentSource;
  filePath: string;
}

/** An agent file that failed structural validation. */
export interface InvalidAgent {
  /** Best-effort name (filename stem) when the profile has no valid name. */
  name: string;
  filePath: string;
  source: AgentSource;
  errors: string[];
}

/** Result of scanning global + project profile directories. */
export interface AgentDiscovery {
  /** Valid profiles. Project profiles override global profiles with the same name. */
  agents: AgentProfile[];
  /** Profiles that failed validation. Listed in `/agents` but never activated. */
  invalid: InvalidAgent[];
  globalDir: string;
  projectDir: string | null;
}

export function isThinkingLevel(value: unknown): value is ThinkingLevelValue {
  return (
    typeof value === "string" &&
    (THINKING_LEVELS as readonly string[]).includes(value)
  );
}

/** Sanity-check a model reference string ("provider/modelId"). */
export function isValidModelRef(model: string): boolean {
  const idx = model.indexOf("/");
  return idx > 0 && idx < model.length - 1;
}
