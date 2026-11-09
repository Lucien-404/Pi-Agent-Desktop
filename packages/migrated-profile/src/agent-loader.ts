/**
 * Loads and structurally validates Agent Profile markdown files.
 *
 * Storage layout (kept distinct from subagent storage so we never collide
 * with `~/.pi/agent/agents/`, which is reserved for subagent runtimes):
 *
 *   global   → ~/.pi/agent/profiles/
 *   project  → .pi/profiles/  (walked up from cwd to the filesystem root)
 *
 * Precedence: project profile > global profile (same name overrides).
 */

import * as fs from "node:fs";
import * as path from "node:path";
import { CONFIG_DIR_NAME, getAgentDir, parseFrontmatter } from "@earendil-works/pi-coding-agent";
import {
  type AgentDiscovery,
  type AgentProfile,
  type AgentSource,
  type InvalidAgent,
  isThinkingLevel,
  isValidModelRef,
} from "./profile";

/** Directory name used for agent profiles (global and project). */
export const PROFILE_SUBDIR = "profiles";

/** Raw result of parsing a single file. */
interface ParsedFile {
  name?: string;
  profile?: AgentProfile;
  errors: string[];
}

/**
 * Normalize a frontmatter list field.
 *
 * Accepts either a YAML list (`skills:\n  - a\n  - b`) or a comma-separated
 * string (`skills: a, b`). Returns:
 *   - `undefined` when the field is absent (desktop: unrestricted in all domains)
 *   - `[]`        when present but empty     (=> "explicitly none")
 *   - `string[]`  otherwise
 */
function normalizeStringList(
  value: unknown,
  field: string,
  errors: string[],
): string[] | undefined {
  if (value === undefined) return undefined;
  if (value === null) {
    errors.push(`"${field}" cannot be null; omit it or use []`);
    return undefined;
  }

  let items: string[];
  if (Array.isArray(value)) {
    if (value.some((v) => typeof v !== "string" || !v.trim())) {
      errors.push(`"${field}" entries must be non-empty strings`);
      return undefined;
    }
    items = value.map((v: string) => v.trim());
  } else if (typeof value === "string") {
    items = value
      .split(",")
      .map((s) => s.trim())
      .filter((s) => s.length > 0);
  } else {
    errors.push(
      `"${field}" must be a list or comma-separated string (got ${typeof value})`,
    );
    return undefined;
  }

  if (items.includes("*") && (field === "skills" || items.length !== 1)) {
    errors.push(`"${field}" wildcard must stand alone and is not supported for skills`);
  }
  return [...new Set(items)];
}

/** Parse a single agent file, returning a profile or structural errors. */
export function parseAgentFile(
  content: string,
  filePath: string,
  source: AgentSource,
): ParsedFile {
  const errors: string[] = [];

  let frontmatter: Record<string, unknown>;
  let body: string;
  try {
    const parsed = parseFrontmatter(content);
    frontmatter = (parsed.frontmatter ?? {}) as Record<string, unknown>;
    body = parsed.body;
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    return { errors: [`invalid YAML frontmatter: ${reason}`] };
  }

  // --- name (required) ---
  const rawName = frontmatter.name;
  const name = typeof rawName === "string" ? rawName.trim() : "";
  if (!name) {
    errors.push('missing required field "name"');
  } else if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(name)) {
    errors.push(
      `invalid name "${name}" (allowed: letters, digits, ".", "_", "-"; must not start with a symbol)`,
    );
  }

  if (["reset", "default", "info"].includes(name)) errors.push(`reserved agent name "${name}"`);

  // --- description (required) ---
  const rawDescription = frontmatter.description;
  const description =
    typeof rawDescription === "string" ? rawDescription.trim() : "";
  if (!description) {
    errors.push('missing required field "description"');
  }

  // --- model (optional) ---
  let model: string | undefined;
  // Existing profiles leave `model:` blank; YAML parses this as null.
  // Empty optional model values use the same baseline as an omitted field.
  if (frontmatter.model !== undefined && frontmatter.model !== null) {
    if (typeof frontmatter.model !== "string") {
      errors.push('"model" must be a "provider/modelId" string or empty');
    } else model = frontmatter.model.trim() || undefined;
    if (model && !isValidModelRef(model)) {
      errors.push(
        `invalid model "${model}" (expected "provider/modelId", e.g. "anthropic/claude-sonnet-4-20250514")`,
      );
    }
  }

  // --- thinking (optional) ---
  let thinking: AgentProfile["thinking"];
  if (frontmatter.thinking !== undefined) {
    const t = typeof frontmatter.thinking === "string" ? frontmatter.thinking.trim() : frontmatter.thinking;
    if (!isThinkingLevel(t)) {
      errors.push(`invalid thinking level "${t}" (valid: off, minimal, low, medium, high, xhigh, max)`);
    } else {
      thinking = t;
    }
  }

  // --- tools / skills / extensions / mcp (optional lists) ---
  const tools = normalizeStringList(frontmatter.tools, "tools", errors);
  const skills = normalizeStringList(frontmatter.skills, "skills", errors);
  const extensions = normalizeStringList(
    frontmatter.extensions,
    "extensions",
    errors,
  );
  const mcp = normalizeStringList(frontmatter.mcp, "mcp", errors);
  const history = frontmatter.history;
  if (history !== undefined && history !== "shared" && history !== "private") {
    errors.push('"history" must be "shared" or "private"');
  }

  if (errors.length > 0) {
    return { name: name || undefined, errors };
  }

  return {
    profile: {
      name,
      description,
      systemPrompt: body.trim(),
      model,
      thinking,
      tools,
      skills,
      extensions,
      mcp,
      history: history as AgentProfile["history"],
      source,
      filePath,
    },
    errors: [],
  };
}

interface LoadedEntry {
  name: string;
  filePath: string;
  source: AgentSource;
  profile?: AgentProfile;
  errors: string[];
}

function fallbackName(fileName: string): string {
  const stem = fileName.replace(/\.md$/i, "");
  return stem || "unnamed";
}

function isDirectory(p: string): boolean {
  try {
    return fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
}

/** Load all agent files from a directory (recursively). */
function loadAgentsFromDir(dir: string, source: AgentSource): LoadedEntry[] {
  const results: LoadedEntry[] = [];
  if (!fs.existsSync(dir)) return results;

  const seenNames = new Map<string, string>();

  const walk = (currentDir: string): void => {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(currentDir, { withFileTypes: true });
    } catch {
      return;
    }

    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      const fullPath = path.join(currentDir, entry.name);
      if (entry.isDirectory()) {
        walk(fullPath);
        continue;
      }
      if (!entry.name.endsWith(".md")) continue;
      if (!entry.isFile() && !entry.isSymbolicLink()) continue;

      let content: string;
      try {
        content = fs.readFileSync(fullPath, "utf-8");
      } catch (err) {
        results.push({
          name: fallbackName(entry.name),
          filePath: fullPath,
          source,
          errors: [`unable to read file: ${err instanceof Error ? err.message : String(err)}`],
        });
        continue;
      }

      const parsed = parseAgentFile(content, fullPath, source);
      const displayName = parsed.profile?.name ?? parsed.name ?? fallbackName(entry.name);

      // Duplicate name within the same scope.
      if (parsed.profile && seenNames.has(parsed.profile.name)) {
        const previous = results.find((r) => r.name === parsed.profile!.name && r.profile);
        if (previous) { previous.profile = undefined; previous.errors.push(`duplicate name "${parsed.profile.name}"`); }
        results.push({
          name: parsed.profile.name,
          filePath: fullPath,
          source,
          errors: [
            `duplicate name "${parsed.profile.name}" (already defined in ${seenNames.get(parsed.profile.name)})`,
          ],
        });
        continue;
      }
      if (parsed.profile) {
        seenNames.set(parsed.profile.name, fullPath);
      }

      results.push({
        name: displayName,
        filePath: fullPath,
        source,
        profile: parsed.profile,
        errors: parsed.errors,
      });
    }
  };

  walk(dir);
  return results;
}

/** Walk up from `cwd` looking for the nearest `.pi/profiles/` directory. */
function findNearestProjectProfilesDir(cwd: string): string | null {
  let currentDir = path.resolve(cwd);
  for (;;) {
    const candidate = path.join(currentDir, CONFIG_DIR_NAME, PROFILE_SUBDIR);
    if (isDirectory(candidate)) return candidate;
    const parentDir = path.dirname(currentDir);
    if (parentDir === currentDir) return null;
    currentDir = parentDir;
  }
}

/** Discover all agents. Project profiles override global profiles by name. */
export function discoverAgents(cwd: string): AgentDiscovery {
  const globalDir = path.join(getAgentDir(), PROFILE_SUBDIR);
  const projectDir = findNearestProjectProfilesDir(cwd);

  const globalEntries = loadAgentsFromDir(globalDir, "user");
  const projectEntries = projectDir ? loadAgentsFromDir(projectDir, "project") : [];

  const agentMap = new Map<string, AgentProfile>();
  const invalid: InvalidAgent[] = [];

  // Global first, then project (project entries with the same name overwrite).
  for (const entry of [...globalEntries, ...projectEntries]) {
    if (entry.profile) {
      agentMap.set(entry.profile.name, entry.profile);
    } else {
      // An invalid project override must not silently reactivate its global namesake.
      agentMap.delete(entry.name);
      invalid.push({
        name: entry.name,
        filePath: entry.filePath,
        source: entry.source,
        errors: entry.errors,
      });
    }
  }

  return {
    agents: Array.from(agentMap.values()),
    invalid,
    definitions: [...globalEntries, ...projectEntries].map(
      ({ name, filePath, source }) => ({ name, filePath, source }),
    ),
    globalDir,
    projectDir,
  };
}
