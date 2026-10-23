/** Extension package and MCP server attribution. Loaded extensions share the process and cooperate through gates. */

import type { ExtensionAPI, SourceInfo, ToolInfo } from "@earendil-works/pi-coding-agent";
import { CONFIG_DIR_NAME, getAgentDir } from "@earendil-works/pi-coding-agent";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import type { AgentProfile } from "./profile";

export const EXTENSIONS_CHANGED_EVENT = "agent-profile:extensions-changed";

/** pi-mcp-adapter's non-server-scoped tools (gateway + batch script). */
const MCP_INFRA_TOOLS = new Set(["mcp", "mcpScript"]);
/** Extension package id of the MCP adapter. */
const MCP_ADAPTER_PACKAGE = "pi-mcp-adapter";
/** Sentinel owner for MCP infrastructure tools (not tied to a single server). */
const MCP_INFRA_OWNER = "__mcp_infra__";
/**
 * Sentinel owner for adapter tools that could not be attributed to a configured
 * server. Kept separate so an explicit `mcp` list drops them (isolation first:
 * an unattributable tool must never leak), while an explicit `"*"` keeps them.
 */
const MCP_UNKNOWN_OWNER = "__mcp_unknown__";

/** Wildcard entry inside an explicit list ⇒ no restriction for that domain. */
export const WILDCARD = "*";

/** Directory names that never carry a package identity. */
const SKIP_DIRS = new Set([
  "src",
  "dist",
  "lib",
  "build",
  "out",
  "bin",
  "esm",
  "cjs",
]);
/** Container dirs whose *file* children are standalone extensions. */
const CONTAINER_DIRS = new Set([
  ...SKIP_DIRS,
  "extensions",
  "node_modules",
  "packages",
  "plugins",
]);

export interface ToolDomainIndex {
  /** tool name → owning MCP server(s) / infra sentinel. */
  mcp: Map<string, string[]>;
  /** tool name → owning extension package id(s) (aliases included). */
  extension: Map<string, string[]>;
}

export interface ResolvedToolDomains {
  extension: string[];
  mcp: string[];
}

// ---------------------------------------------------------------- pure helpers

/**
 * Candidate extension package ids for a tool's `sourceInfo.path`.
 *
 * Returns *all* plausible identities so a profile can reference either the
 * package directory name or a scoped `@scope/name`. Examples:
 *
 *   .../extensions/my-ext/index.ts        → ["my-ext"]
 *   .../extensions/my-ext/src/index.ts    → ["my-ext"]
 *   .../node_modules/@acme/tools/dist/index.js → ["tools", "@acme/tools"]
 *   .../extensions/foo.ts                 → ["foo"]   (single-file extension)
 *   <builtin:read> / <sdk:…>              → []
 */
export function extensionIdCandidatesFromPath(p: string | undefined): string[] {
  if (!p) return [];
  // Synthetic paths (`<builtin:…>`, `<sdk:…>`, …) carry no extension identity.
  if (p.startsWith("<") && p.endsWith(">")) return [];

  const parts = p.replace(/\\/g, "/").split("/").filter(Boolean);
  if (parts.length === 0) return [];

  const last = parts[parts.length - 1] ?? "";
  const base = last.replace(/\.(ts|js|mjs|cjs)$/i, "");
  const dirName = parts[parts.length - 2] ?? "";
  const out: string[] = [];

  // Single-file extension at a container root (e.g. extensions/foo.ts).
  const singleFileAtContainer =
    base !== "" && base !== "index" && (dirName === "" || CONTAINER_DIRS.has(dirName));
  if (singleFileAtContainer) out.push(base);

  // Package root: walk back over build/container dirs.
  if (!singleFileAtContainer) {
    let i = parts.length - 2;
    while (i > 0 && SKIP_DIRS.has(parts[i] ?? "")) i--;
    const root = parts[i];
    if (root) {
      if (!out.includes(root)) out.push(root);
      const scope = parts[i - 1] ?? "";
      if (scope.startsWith("@")) {
        const scoped = `${scope}/${root}`;
        if (!out.includes(scoped)) out.push(scoped);
      }
    }
  }

  // Non-index entry file inside a real package (e.g. pkg/extension.ts): keep the
  // file stem as a last-resort alias.
  if (base && base !== "index" && !out.includes(base)) out.push(base);

  return out;
}

/** Prefer canonical provenance and package metadata over entry-file aliases. */
export function extensionIdsFromSource(info: SourceInfo | undefined): string[] {
  if (!info) return [];
  const aliases = (name: string): string[] => name.startsWith("@") ? [name, name.split("/")[1]!] : [name];
  if (info.source?.startsWith("npm:")) {
    const spec = info.source.slice(4);
    const at = spec.lastIndexOf("@");
    return aliases(at > 0 ? spec.slice(0, at) : spec);
  }
  let current = info.baseDir ?? (info.path.startsWith("<") ? "" : dirname(info.path));
  while (current) {
    if (["extensions", "node_modules", ".pi", ".agents"].includes(current.replace(/\\/g, "/").split("/").pop() ?? "")) break;
    try {
      const pkg = JSON.parse(readFileSync(join(current, "package.json"), "utf8"));
      if (typeof pkg.name === "string" && pkg.name.trim() &&
        (pkg.pi || info.origin === "package" || current === info.baseDir)) {
        const ids = aliases(pkg.name.trim());
        // Preserve copied/local package-directory identifiers, but not arbitrary
        // entry-file aliases such as a shared "extension.ts" stem.
        const directory = current.replace(/\\/g, "/").split("/").pop();
        if (directory && !ids.includes(directory)) ids.push(directory);
        return ids;
      }
    } catch { /* copied/single-file extensions may have no manifest */ }
    const parent = dirname(current);
    if (parent === current) break;
    current = parent;
  }
  return extensionIdCandidatesFromPath(info.path);
}

/** pi-mcp-adapter's server-prefix sanitizer (non-alnum → `_<hex>_`). */
export function sanitizeServerPrefix(name: string): string {
  const valid = /^[A-Za-z0-9_-]$/;
  return Array.from(name, (ch) =>
    valid.test(ch) ? ch : `_${ch.codePointAt(0)!.toString(16)}_`,
  ).join("");
}

/**
 * Prefix candidates pi-mcp-adapter may emit for a server across its three
 * naming modes ("server" default, "mcp", "short") plus the namespace proxy.
 */
function serverPrefixCandidates(server: string): string[] {
  const base = sanitizeServerPrefix(server);
  const out = [base, `mcp__${base}`];
  const short = sanitizeServerPrefix(server.replace(/-?mcp$/i, ""));
  if (short && short !== base) out.push(short);
  return out.filter((p) => p.length > 0);
}

/** Is `toolName` a namespace proxy for `server` (`mcp__<server with - → _>`)? */
function isNamespaceProxy(toolName: string, server: string): boolean {
  return toolName === `mcp__${server.replace(/-/g, "_")}`;
}

/** Resolve the owning MCP server of a tool name, or null. */
export function mcpServerOwnerOf(
  toolName: string,
  serverNames: Iterable<string>,
): string | null {
  let best: { server: string; len: number } | null = null;
  let ambiguous = false;
  for (const server of serverNames) {
    if (isNamespaceProxy(toolName, server)) {
      if (best && best.len === Infinity && best.server !== server) ambiguous = true;
      else { best = { server, len: Infinity }; ambiguous = false; }
      continue;
    }
    for (const prefix of serverPrefixCandidates(server)) {
      if (!toolName.startsWith(prefix + "_")) continue;
      if (!best || prefix.length > best.len) {
        best = { server, len: prefix.length };
        ambiguous = false;
      } else if (prefix.length === best.len && best.server !== server) ambiguous = true;
    }
  }
  return ambiguous ? null : best?.server ?? null;
}

/** Classify a single non-builtin tool into the mcp or extension domain. */
function classifyTool(
  tool: ToolInfo,
  serverNames: Iterable<string>,
  ids: string[],
): { domain: "mcp" | "extension"; owners: string[] } {
  const name = tool.name;
  if (MCP_INFRA_TOOLS.has(name)) return { domain: "mcp", owners: [MCP_INFRA_OWNER] };

  const server = mcpServerOwnerOf(name, serverNames);
  if (server) return { domain: "mcp", owners: [server] };

  const path = tool.sourceInfo?.path ?? "";
  // Safety net: never let an adapter-registered tool leak into the extension
  // domain, regardless of how the entry path resolves. Unattributable to a
  // configured server → MCP_UNKNOWN_OWNER (kept only under `mcp: ["*"]`).
  const mcpShaped = name.startsWith("mcp__") || [...serverNames].some((candidate) =>
    isNamespaceProxy(name, candidate) || serverPrefixCandidates(candidate).some((prefix) => name.startsWith(prefix + "_")));
  if (mcpShaped || ids.includes(MCP_ADAPTER_PACKAGE) || path.includes(MCP_ADAPTER_PACKAGE)) {
    return { domain: "mcp", owners: [MCP_UNKNOWN_OWNER] };
  }
  return { domain: "extension", owners: ids };
}

/** Build the mcp/extension tool index from all registered tools. */
export function buildToolDomainIndex(
  tools: ToolInfo[],
  serverNames: Iterable<string>,
): ToolDomainIndex {
  const mcp = new Map<string, string[]>();
  const extension = new Map<string, string[]>();
  const servers = [...serverNames];
  const sourceIds = new Map<string, string[]>();
  for (const tool of tools) {
    if (tool.sourceInfo?.source === "builtin") continue;
    const sourceKey = JSON.stringify(tool.sourceInfo);
    let ids = sourceIds.get(sourceKey);
    if (!ids) { ids = extensionIdsFromSource(tool.sourceInfo); sourceIds.set(sourceKey, ids); }
    const { domain, owners } = classifyTool(tool, servers, ids);
    const target = domain === "mcp" ? mcp : extension;
    const list = target.get(tool.name) ?? [];
    for (const owner of owners) if (!list.includes(owner)) list.push(owner);
    target.set(tool.name, list);
  }
  return { mcp, extension };
}

function isWildcard(list: string[] | undefined): boolean {
  return Array.isArray(list) && list.includes(WILDCARD);
}

function toAllowedSet(names: string[] | null): Set<string> | null {
  return names === null || names.includes(WILDCARD) ? null : new Set(names);
}

/**
 * Resolve the final active third-party tool set. Desktop: omitted fields are
 * unrestricted; explicit lists (including empty) restrict their own domain.
 */
export function resolveToolDomains(
  profile: AgentProfile,
  index: ToolDomainIndex,
): ResolvedToolDomains {
  // ---------------------------------------------------- extension domain
  let extNames: string[];
  if (profile.extensions?.length === 0) {
    extNames = [];
  } else if (profile.extensions === undefined || isWildcard(profile.extensions)) {
    extNames = [...index.extension.keys()];
  } else {
    const allowed = new Set(profile.extensions);
    extNames = [...index.extension.keys()].filter((name) =>
      (index.extension.get(name) ?? []).some((owner) => allowed.has(owner)),
    );
  }

  // --------------------------------------------------------- MCP domain
  let mcpNames: string[];
  if (profile.mcp?.length === 0) {
    mcpNames = [];
  } else if (profile.mcp === undefined || isWildcard(profile.mcp)) {
    mcpNames = [...index.mcp.keys()];
  } else {
    const allowed = new Set(profile.mcp);
    // Explicit lists keep attributed server tools only; unscoped infrastructure
    // and unattributable adapter tools are denied by default.
    mcpNames = [...index.mcp.keys()].filter((name) =>
      (index.mcp.get(name) ?? []).some(
        (owner) =>
          owner !== MCP_INFRA_OWNER && owner !== MCP_UNKNOWN_OWNER && allowed.has(owner),
      ),
    );
  }

  return { extension: extNames, mcp: mcpNames };
}

// ------------------------------------------------------------- FS config read

function readServerKeys(file: string, key: string): string[] {
  try {
    const raw = readFileSync(file, "utf-8");
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const obj = parsed?.[key];
    if (obj && typeof obj === "object") return Object.keys(obj as object);
  } catch {
    // Missing/unreadable config or parse error: nothing to add.
  }
  return [];
}

/** Walk up from `cwd` collecting pi-mcp-adapter project config paths. */
function projectMcpConfigPaths(cwd: string): string[] {
  const paths: string[] = [];
  let current = resolve(cwd);
  for (;;) {
    paths.push(join(current, ".mcp.json"));
    paths.push(join(current, CONFIG_DIR_NAME, "mcp.json"));
    const parent = dirname(current);
    if (parent === current) break;
    current = parent;
  }
  return paths;
}

// ------------------------------------------------------------------- manager

export class ExtensionManager {
  private activeExtensions: Set<string> | null = null;
  private activeMcpServers: Set<string> | null = null;

  private cwd = process.cwd();
  constructor(private readonly pi: ExtensionAPI,private readonly explicitMcpServers?:string[]) {}
  setCwd(cwd: string): void { this.cwd = cwd; }

  /**
   * Atomically replace both third-party allowlists and emit one consistent
   * change event. `null` or `["*"]` means unrestricted; `[]` means none.
   */
  setDomainsAllowed(
    extensions: string[] | null,
    mcpServers: string[] | null,
    notify = true,
  ): void {
    this.activeExtensions = toAllowedSet(extensions);
    this.activeMcpServers = toAllowedSet(mcpServers);
    if (notify) this.emitChanged();
  }

  getAllowed(): string[] | null {
    return this.activeExtensions ? Array.from(this.activeExtensions) : null;
  }

  /**
   * Whether `name` is active for the current agent.
   * Returns `true` when no agent is active or the domain uses `"*"`.
   */
  isExtensionActive(name: string): boolean {
    if (this.activeExtensions === null) return true;
    if (this.activeExtensions.has(name)) return true;
    if (!this.activeExtensions.size) return false;
    const sources = [
      ...(this.pi.getAllTools?.() ?? []).map((tool) => tool.sourceInfo),
      ...(this.pi.getCommands?.() ?? []).filter((command) => command.source === "extension").map((command) => command.sourceInfo),
    ];
    const seen = new Set<string>();
    return sources.some((source) => {
      const key = JSON.stringify(source);
      if (seen.has(key)) return false;
      seen.add(key);
      const ids = extensionIdsFromSource(source);
      return ids.includes(name) && ids.some((id) => this.activeExtensions!.has(id));
    });
  }

  // ------------------------------------------------------------------ MCP domain

  /**
   * Whether `serverName` (an MCP server configured in mcp.json) is allowed for
   * the current agent. Returns `true` when unrestricted.
   */
  isMcpServerActive(serverName: string): boolean {
    if (this.activeMcpServers === null) return true;
    return this.activeMcpServers.has(serverName);
  }

  getMcpAllowed(): string[] | null {
    return this.activeMcpServers ? Array.from(this.activeMcpServers) : null;
  }

  emitChanged(): void {
    this.pi.events.emit(EXTENSIONS_CHANGED_EVENT, {
      extensions: this.getAllowed(),
      mcp: this.getMcpAllowed(),
    });
  }

  // ---------------------------------------------------- third-party tool domains

  /** Index all non-builtin tools into the two third-party domains. */
  indexTools(): ToolDomainIndex {
    return buildToolDomainIndex(this.pi.getAllTools(), this.configuredMcpServerNames());
  }

  /** Resolve the final active third-party tool set for a profile. */
  resolveTools(profile: AgentProfile): ResolvedToolDomains {
    return resolveToolDomains(profile, this.indexTools());
  }

  /**
   * Best-effort set of currently loaded extension identifiers, derived from
   * extension-registered tools and slash commands.
   * Not exhaustive (an extension with neither tools nor commands can't be
   * detected), which is why this is used only for warnings — never to block
   * activation.
   */
  knownExtensionNames(): Set<string> {
    const names = new Set<string>();

    for (const tool of this.pi.getAllTools()) {
      const source = tool.sourceInfo?.source;
      if (!source || source === "builtin" || source === "sdk") continue;
      for (const id of extensionIdsFromSource(tool.sourceInfo)) {
        names.add(id);
      }
    }

    for (const command of this.pi.getCommands()) {
      if (command.source !== "extension") continue;
      for (const id of extensionIdsFromSource(command.sourceInfo)) {
        names.add(id);
      }
    }

    return names;
  }

  /**
   * MCP server names configured for pi-mcp-adapter, read from every config
   * location the adapter honours (agent dir, metadata cache, generic/agents
   * global configs, project configs). When direct tools are disabled
   * (pi-mcp-adapter's default), a server registers no tools of its own, so its
   * name can't be derived from the tool registry — reading the configs closes
   * that gap. Best effort: unreadable/malformed config is silently ignored.
   */
  configuredMcpServerNames(): Set<string> {
    if(this.explicitMcpServers)return new Set(this.explicitMcpServers);
    const names = new Set<string>();
    const agentDir = getAgentDir();

    for (const key of readServerKeys(join(agentDir, "mcp.json"), "mcpServers")) {
      names.add(key);
    }
    // Metadata cache: servers that have been connected/cached at least once.
    for (const key of readServerKeys(join(agentDir, "mcp-cache.json"), "servers")) {
      names.add(key);
    }
    for (const file of [
      join(homedir(), ".config", "mcp", "mcp.json"),
      join(homedir(), ".agents", "mcp.json"),
      join(homedir(), ".agents", "mcp", "mcp.json"),
    ]) {
      for (const key of readServerKeys(file, "mcpServers")) names.add(key);
    }
    for (const file of projectMcpConfigPaths(this.cwd)) {
      for (const key of readServerKeys(file, "mcpServers")) names.add(key);
    }

    return names;
  }
}
