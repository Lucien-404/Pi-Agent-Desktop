import { readFile, readdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import { resolve, join, basename, dirname } from "node:path";
import { createJiti } from "jiti";
import { fileURLToPath } from "node:url";
import type {
  AgentDiscovery,
  AgentProfile,
} from "../migrated-profile/src/profile";
import type { ExtensionAPI, Skill } from "@earendil-works/pi-coding-agent";
import { createHash } from "node:crypto";
import {
  createCodingTools,
  createFindTool,
  createGrepTool,
  createLsTool,
  createPowerShellTool,
  loadSkills,
} from "@earendil-works/pi-coding-agent";
import { AppError, type ProfileItem, type Resources } from "../contracts";

// Cache transpiled source, never resource discovery or activated permissions.
const jiti = createJiti(import.meta.url, { fsCache: true });
const hash = (text: string) => createHash("sha256").update(text).digest("hex");
const profileRoot = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../../packages/migrated-profile",
);
const loadProfileLoader = () =>
  jiti.import<{
    discoverAgents(cwd: string): AgentDiscovery;
    parseAgentFile(
      content: string,
      path: string,
      source: "user" | "project",
    ): { name?: string; profile?: AgentProfile; errors: string[] };
  }>(join(profileRoot, "src/agent-loader.ts"));
let loaderPromise: ReturnType<typeof loadProfileLoader> | undefined;
export function profileLoader() {
  return (loaderPromise ??= loadProfileLoader().catch((error) => {
    loaderPromise = undefined;
    throw error;
  }));
}
const loadProfilePlugin = () =>
  jiti.import<{
    default(
      pi: ExtensionAPI,
      desktop?: {
        target: string | null;
        skills: Skill[];
        mcpServers?: string[];
        snapshot?: AgentProfile;
        forceActivate?: boolean;
        defaultModel?: { provider: string; id: string };
        restoredModel?: { provider: string; id: string };
      },
    ): void;
  }>(join(profileRoot, "src/index.ts"));
let pluginPromise: ReturnType<typeof loadProfilePlugin> | undefined;
export async function profileModules() {
  const loader = await profileLoader();
  const plugin = await (pluginPromise ??= loadProfilePlugin().catch((error) => {
    pluginPromise = undefined;
    throw error;
  }));
  return { loader, plugin };
}
export async function readJson(path: string): Promise<Record<string, unknown>> {
  if (!existsSync(path)) return {};
  const text = await readFile(path, "utf8");
  return JSON.parse(text.replace(/^\uFEFF/, "")) as Record<string, unknown>;
}
export async function discover(
  cwd: string,
  agentDir: string,
  trusted: boolean,
) {
  process.env.PI_CODING_AGENT_DIR = agentDir;
  const loader = await profileLoader();
  const discovery = loader.discoverAgents(cwd);
  const profiles: ProfileItem[] = [];
  for (const item of [
    ...discovery.agents.map((p) => ({ ...p, errors: [] })),
    ...discovery.invalid,
  ]) {
    const content = await readFile(item.filePath, "utf8");
    profiles.push({ ...item, content, version: hash(content) });
  }
  const extensions: Resources["extensions"] = [],
    skills: Resources["skills"] = [];
  const walkSkills = async (dir: string) => {
    const loaded = loadSkills({
      cwd,
      agentDir,
      skillPaths: [dir],
      includeDefaults: false,
    });
    for (const skill of loaded.skills)
      if (!skills.some((s) => s.path === skill.filePath))
        skills.push({ name: skill.name, path: skill.filePath });
  };
  const scanExtensions = async (dir: string) => {
    if (!existsSync(dir)) return;
    for (const e of await readdir(dir, { withFileTypes: true })) {
      if (e.isFile() && /\.[cm]?[jt]s$/.test(e.name))
        extensions.push({
          name: basename(e.name).replace(/\.[^.]+$/, ""),
          path: join(dir, e.name),
        });
      else if (
        e.isDirectory() &&
        existsSync(join(dir, e.name, "package.json"))
      ) {
        const p = await readJson(join(dir, e.name, "package.json"));
        const spec = p.pi as { extensions?: string[] } | undefined;
        for (const entry of spec?.extensions ?? [])
          extensions.push({
            name: typeof p.name === "string" ? p.name : e.name,
            path: resolve(dir, e.name, entry),
            owner: join(dir, e.name),
          });
      }
    }
  };
  await scanExtensions(join(agentDir, "extensions"));
  await walkSkills(join(agentDir, "skills"));
  if (trusted) {
    await scanExtensions(join(cwd, ".pi/extensions"));
    await walkSkills(join(cwd, ".pi/skills"));
  }
  const userSettings = await readJson(join(agentDir, "settings.json"));
  const settingsSources: [string, Record<string, unknown>][] = [
    [agentDir, userSettings],
  ];
  if (trusted)
    settingsSources.push([
      join(cwd, ".pi"),
      await readJson(join(cwd, ".pi/settings.json")),
    ]);
  for (const [base, settings] of settingsSources) {
    for (const item of Array.isArray(settings.packages)
      ? settings.packages
      : []) {
      const source =
        typeof item === "string"
          ? item
          : item && typeof item === "object"
            ? (item as { source?: string }).source
            : undefined;
      if (!source) continue;
      let packageDir: string | undefined;
      if (source.startsWith("npm:")) {
        const match = /^npm:((?:@[^/]+\/)?[^@]+)(?:@.*)?$/.exec(source);
        if (match) {
          const candidates = [
            join(base, "npm/node_modules", match[1]),
            ...(base === agentDir && process.env.APPDATA
              ? [join(process.env.APPDATA, "npm/node_modules", match[1])]
              : []),
          ];
          packageDir = candidates.find((p) =>
            existsSync(join(p, "package.json")),
          );
        }
      } else if (/^(?:git:|https?:|ssh:|git@)/.test(source)) {
        const text = source
          .replace(/^git:/, "")
          .replace(/^git@([^:]+):/, "$1/")
          .replace(/^(?:https?|ssh):\/\/(?:git@)?/, "")
          .split("#")[0]
          .replace(/@[^/]*$/, "")
          .replace(/\.git$/, "");
        if (
          /^[\w.-]+\/[\w./-]+$/.test(text) &&
          !text.split("/").includes("..")
        ) {
          const candidate = join(base, "git", text);
          if (existsSync(join(candidate, "package.json")))
            packageDir = candidate;
        }
      } else if (!/^(?:git:|https?:|ssh:)/.test(source)) {
        const candidate = resolve(base, source);
        if (existsSync(join(candidate, "package.json"))) packageDir = candidate;
      }
      if (!packageDir) continue;
      const manifest = await readJson(join(packageDir, "package.json"));
      const spec = manifest.pi as
        | { extensions?: string[]; skills?: string[] }
        | undefined;
      const owner =
        typeof manifest.name === "string"
          ? manifest.name
          : basename(packageDir);
      for (const entry of spec?.extensions ?? []) {
        const path = resolve(packageDir, entry);
        if (existsSync(path) && !extensions.some((e) => e.path === path))
          extensions.push({ name: owner, path, owner: packageDir });
      }
      for (const entry of spec?.skills ?? []) {
        const path = resolve(packageDir, entry);
        if (existsSync(path)) await walkSkills(path);
      }
    }
    for (const item of Array.isArray(settings.extensions)
      ? settings.extensions
      : []) {
      if (typeof item !== "string" || item.startsWith("builtin:")) continue;
      const path = resolve(base, item);
      if (existsSync(path) && !extensions.some((e) => e.path === path))
        extensions.push({ name: basename(path).replace(/\.[^.]+$/, ""), path });
    }
    for (const item of Array.isArray(settings.skills) ? settings.skills : []) {
      if (typeof item === "string") {
        const path = resolve(base, item);
        if (existsSync(path)) await walkSkills(path);
      }
    }
  }
  const globalMcp = await readJson(join(agentDir, "mcp.json"));
  const projectMcp = trusted ? await readJson(join(cwd, ".pi/mcp.json")) : {};
  const config = {
    ...((globalMcp.mcpServers ?? {}) as Record<string, unknown>),
    ...((projectMcp.mcpServers ?? {}) as Record<string, unknown>),
  };
  const resources: Resources = {
    extensions,
    skills,
    mcp: Object.keys(config),
    builtinTools: [
      ...createCodingTools(cwd),
      createFindTool(cwd),
      createGrepTool(cwd),
      createLsTool(cwd),
      createPowerShellTool(cwd),
    ].map((t) => t.name),
  };
  const shellPath =
    typeof userSettings.shellPath === "string"
      ? userSettings.shellPath.trim() || undefined
      : undefined;
  return { profiles, discovery, resources, mcpConfig: config, shellPath };
}
export function selectResources(
  profile: AgentProfile | null,
  resources: Resources,
) {
  const choose = (
    items: { name: string; path: string; owner?: string }[],
    names: string[] | undefined,
    inherit: boolean,
  ) => {
    const chosen =
      (names === undefined && inherit) || names?.includes("*")
        ? items
        : items.filter((r) => names?.includes(r.name));
    for (const name of names ?? [])
      if (name !== "*" && !chosen.some((r) => r.name === name))
        throw new Error(`配置引用了不可用能力：${name}`);
    if (
      chosen.some((a, i) =>
        chosen.some(
          (b, j) =>
            i !== j &&
            a.name === b.name &&
            a.path !== b.path &&
            (!a.owner || a.owner !== b.owner),
        ),
      )
    )
      throw new Error("能力来源名称有歧义，请移除重名项");
    return chosen.map((r) => r.path);
  };
  return {
    extensionPaths: choose(
      resources.extensions,
      profile ? profile.extensions : [],
      true,
    ),
    skillPaths: choose(resources.skills, profile?.skills, true),
    mcp: profile ? (profile.mcp ?? [...resources.mcp]) : [],
  };
}

/** Read-only preflight; no extension imports, MCP connections or session writes. */
export async function preflightProfile(
  cwd: string,
  agentDir: string,
  trusted: boolean,
  name: string | null,
) {
  const catalog = await discover(cwd, agentDir, trusted);
  const profile = name
    ? catalog.discovery.agents.find((p) => p.name === name)
    : null;
  if (name && !profile)
    throw new AppError(
      "PROFILE_INVALID",
      `Agent ${name} 缺失或配置非法，请在 Agent 管理中检查。`,
    );
  const selected = selectResources(profile ?? null, catalog.resources);
  assertResourceTrust(trusted, selected);
  return true;
}

export function assertResourceTrust(
  trusted: boolean,
  selected: { mcp: string[] },
) {
  if (!trusted && selected.mcp.length)
    throw new AppError(
      "CAPABILITY_DENIED",
      "此 Agent 需要执行 MCP 项目能力，请确认信任当前项目后再切换。",
    );
}
