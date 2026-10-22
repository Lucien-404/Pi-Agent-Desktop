/** Render a clean Pi base from structured options, then add the profile identity. */

import {
  formatSkillsForPrompt,
  getDocsPath,
  getExamplesPath,
  getReadmePath,
  type BuildSystemPromptOptions,
  type ToolInfo,
} from "@earendil-works/pi-coding-agent";
import type { AgentProfile } from "./profile";

/** Opening/closing tags wrapped around Pi's own base prompt. */
export const ENVIRONMENT_TAG_OPEN = "<environment_context>";
export const ENVIRONMENT_TAG_CLOSE = "</environment_context>";


/**
 * Faithful re-implementation of Pi's `buildSystemPrompt` (the public entry is
 * not exported). Kept in sync with @earendil-works/pi-coding-agent 0.84.x; used
 * only for the isolation path. Reconstruction errors use a minimal clean prompt,
 * never the potentially contaminated live chain.
 */
export function buildBaseSystemPrompt(options: BuildSystemPromptOptions): string {
  const promptCwd = (options.cwd ?? "").replace(/\\/g, "/");
  const appendSection = options.appendSystemPrompt
    ? `\n\n${options.appendSystemPrompt}`
    : "";
  const contextFiles = options.contextFiles ?? [];
  const skills = options.skills ?? [];

  const appendContext = (prompt: string): string => {
    if (contextFiles.length === 0) return prompt;
    let out = prompt + "\n\n<project_context>\n\n";
    out += "Project-specific instructions and guidelines:\n\n";
    for (const { path, content } of contextFiles) {
      out += `<project_instructions path="${path}">\n${content}\n</project_instructions>\n\n`;
    }
    out += "</project_context>\n";
    return out;
  };

  // Custom system prompt replaces the default entirely.
  if (options.customPrompt) {
    let prompt = options.customPrompt;
    if (appendSection) prompt += appendSection;
    prompt = appendContext(prompt);
    const hasRead = !options.selectedTools || options.selectedTools.includes("read");
    if (hasRead && skills.length > 0) prompt += formatSkillsForPrompt(skills);
    prompt += `\nCurrent working directory: ${promptCwd}\n`;
    return prompt;
  }

  const tools = options.selectedTools || ["read", "bash", "edit", "write"];
  const snippets = options.toolSnippets ?? {};
  const visibleTools = tools.filter((name) => !!snippets[name]);
  const toolsList =
    visibleTools.length > 0
      ? visibleTools.map((name) => `- ${name}: ${snippets[name]}`).join("\n")
      : "(none)";

  const guidelinesList: string[] = [];
  const guidelinesSet = new Set<string>();
  const addGuideline = (g: string): void => {
    if (guidelinesSet.has(g)) return;
    guidelinesSet.add(g);
    guidelinesList.push(g);
  };

  const hasBash = tools.includes("bash");
  const hasGrep = tools.includes("grep");
  const hasFind = tools.includes("find");
  const hasLs = tools.includes("ls");
  const hasRead = tools.includes("read");

  if (hasBash && !hasGrep && !hasFind && !hasLs) {
    addGuideline("Use bash for file operations like ls, rg, find");
  }
  for (const guideline of options.promptGuidelines ?? []) {
    const normalized = guideline.trim();
    if (normalized.length > 0) addGuideline(normalized);
  }
  addGuideline("Be concise in your responses");
  addGuideline("Show file paths clearly when working with files");

  const guidelines = guidelinesList.map((g) => `- ${g}`).join("\n");

  let prompt = `You are an expert coding assistant operating inside pi, a coding agent harness. You help users by reading files, executing commands, editing code, and writing new files.

Available tools:
${toolsList}

In addition to the tools above, you may have access to other custom tools depending on the project.

Guidelines:
${guidelines}

Pi documentation (read only when the user asks about pi itself, its SDK, extensions, themes, skills, or TUI):
- Main documentation: ${getReadmePath()}
- Additional docs: ${getDocsPath()}
- Examples: ${getExamplesPath()} (extensions, custom tools, SDK)
- When reading pi docs or examples, resolve docs/... under Additional docs and examples/... under Examples, not the current working directory
- When asked about: extensions (docs/extensions.md, examples/extensions/), themes (docs/themes.md), skills (docs/skills.md), prompt templates (docs/prompt-templates.md), TUI components (docs/tui.md), keybindings (docs/keybindings.md), SDK integrations (docs/sdk.md), custom providers (docs/custom-provider.md), adding models (docs/models.md), pi packages (docs/packages.md), environment variables (docs/environment-variables.md)
- When working on pi topics, read the docs and examples, and follow .md cross-references before implementing
- Always read pi .md files completely and follow links to related docs (e.g., tui.md for TUI API details)`;

  if (appendSection) prompt += appendSection;
  prompt = appendContext(prompt);
  if (hasRead && skills.length > 0) prompt += formatSkillsForPrompt(skills);
  prompt += `\nCurrent working directory: ${promptCwd}`;
  return prompt;
}

/**
 * Filter structured metadata before rendering. This also removes stale flat
 * guidelines for denied tools when active tools were changed after Pi captured
 * its options. User-authorized base prompts/context files remain shared.
 */
export function isolatePromptOptions(
  options: BuildSystemPromptOptions, profile: AgentProfile,
  allowed: ReadonlySet<string>, tools: ToolInfo[],
): BuildSystemPromptOptions {
  const forbiddenGuidelines = new Set(tools.filter((tool) => !allowed.has(tool.name))
    .flatMap((tool) => tool.promptGuidelines ?? []).map((text) => text.trim()));
  return {
    ...options,
    selectedTools: [...allowed],
    toolSnippets: Object.fromEntries(Object.entries(options.toolSnippets ?? {})
      .filter(([name]) => allowed.has(name))),
    promptGuidelines: (options.promptGuidelines ?? []).filter((text) => !forbiddenGuidelines.has(text.trim())),
    skills: (options.skills ?? []).filter((skill) => profile.skills === undefined || profile.skills.includes(skill.name)),
  };
}

export function buildIsolatedBasePrompt(
  options: BuildSystemPromptOptions,
): string {
  try {
    const rebuilt = buildBaseSystemPrompt(options);
    // A missing working-directory section indicates a broken reconstruction.
    // Never fail open to another extension's chained prompt.
    if (!rebuilt || !rebuilt.includes("Current working directory:")) {
      return `Current working directory: ${options.cwd}`;
    }
    return rebuilt;
  } catch {
    // Fail closed: never re-introduce the foreign prompt on reconstruction errors.
    return `Current working directory: ${options.cwd}`;
  }
}

export function buildAgentSystemPrompt(
  agent: AgentProfile,
  basePrompt: string,
): string {
  const identity = agent.systemPrompt.trim();
  const environment = basePrompt.trim();

  if (!identity) {
    // A profile with an empty body still activates; keep Pi's prompt as-is.
    return environment;
  }

  return (
    identity +
    "\n\n" +
    ENVIRONMENT_TAG_OPEN +
    "\n" +
    environment +
    "\n" +
    ENVIRONMENT_TAG_CLOSE
  );
}
