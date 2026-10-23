/**
 * Capability-consistent filter for foreign system-prompt injections.
 *
 * Problem
 * -------
 * `before_agent_start` handlers chain in *extension load order*, and Pi loads
 * auto-discovered extensions (this one) before installed packages. Any extension
 * that appends its own prompt text (`event.systemPrompt + text`) therefore runs
 * *after* our handler, and Pi exposes no API to attribute an injection to the
 * extension that produced it. So we cannot "keep registered extensions' text,
 * drop everyone else's" by authorship.
 *
 * What we can do — and what actually generalises to arbitrary extensions — is
 * judge each injected block by **capability consistency**:
 *
 *   1. Rebuild Pi's pristine base prompt (dropping everything appended before us).
 *   2. Look at what a later handler appended and keep only the blocks that talk
 *      about capabilities the agent *actually has*:
 *        - a block referencing a **tool that is not active** is dropped
 *          (the agent must never be told about a tool it cannot call);
 *        - a block referencing an **extension/MCP server that is not registered
 *          by the profile** is dropped;
 *        - a block referencing a registered, active capability is kept;
 *        - unanchored paragraphs inherit only within their own section;
 *        - an unattributed section fails closed unless both third-party domains
 *          are explicitly unrestricted or the caller supplies provenance.
 *
 * This needs no per-profile configuration, no hardcoded extension names, and
 * works off the live registry (`getAllTools` / `getCommands` / active tools).
 * References are a compatibility heuristic, not proof of authorship. Extension
 * blackboards/configs should use the explicit contribution API in index.ts.
 *
 * Only *distinctive* tokens (`add_hint`, `jsxp_probe`, `read_graph`, … — i.e.
 * identifiers containing `_`/`-`/digits/uppercase or long names) are matched on
 * their own. Ordinary dictionary words that happen to be tool names (`init`,
 * `reason`, `explore`, `read`, …) are still honoured when they appear in a
 * capability context (`\`init\``, `init 工具`, `调用 init`, `/status`), so prose
 * such as "请先 reason 清楚" is not misattributed.
 */

import type { Skill, SlashCommandInfo, ToolInfo } from "@earendil-works/pi-coding-agent";
import { buildToolDomainIndex, extensionIdsFromSource, type ToolDomainIndex } from "./extension-manager";
import type { AgentProfile } from "./profile";

/** Pseudo-owner for Pi's own tools (always considered registered). */
const BUILTIN_OWNER = "__builtin__";

export interface Anchor {
  /** Owning extension package id(s) / MCP server name(s); `[BUILTIN_OWNER]` for builtins. */
  owners: string[];
  domain?: "builtin" | "extension" | "mcp" | "skill";
  /** Whether the anchor's tool is currently in the active tool set. */
  active: boolean;
  /** Whether the token is specific enough to be used as an anchor. */
  distinctive: boolean;
}

/** token (tool/command name) → anchor. */
export type AnchorIndex = Map<string, Anchor>;

export interface RegistrationSnapshot {
  /** Registered extension package ids, or `null` when unrestricted (`["*"]`). */
  extensions: Set<string> | null;
  /** Registered MCP server names, or `null` when unrestricted (`["*"]`). */
  mcp: Set<string> | null;
}

export type BlockVerdict = "keep" | "drop";

/** Distinctive anchors only: identifiers, not ordinary dictionary words. */
function isDistinctive(name: string): boolean {
  return /[_\-0-9]/.test(name) || /[A-Z]/.test(name) || name.length >= 8;
}

/** Build the anchor index from the live tool/command registry. */
export function buildAnchorIndex(
  tools: ToolInfo[],
  commands: SlashCommandInfo[],
  activeTools: Iterable<string>,
  servers: Iterable<string> = [],
  skills: Skill[] = [],
  allowedSkills?: string[],
  domains = buildToolDomainIndex(tools, servers),
): AnchorIndex {
  const active = new Set(activeTools);
  const index: AnchorIndex = new Map();

  const add = (name: string, owners: string[], isActive: boolean): void => {
    if (!name) return;
    const existing = index.get(name);
    if (existing) {
      if (isActive) existing.active = true;
      for (const owner of owners) {
        if (!existing.owners.includes(owner)) existing.owners.push(owner);
      }
      return;
    }
    index.set(name, {
      owners: [...owners],
      active: isActive,
      distinctive: isDistinctive(name),
    });
  };

  for (const tool of tools) {
    const owners =
      tool.sourceInfo?.source === "builtin"
        ? [BUILTIN_OWNER]
        : domains.mcp.get(tool.name) ?? domains.extension.get(tool.name) ?? [];
    add(tool.name, owners, active.has(tool.name));
    index.get(tool.name)!.domain = tool.sourceInfo?.source === "builtin" ? "builtin"
      : domains.mcp.has(tool.name) ? "mcp" : "extension";
  }
  // Commands cannot be gated by the active-tool set, but their owner can still
  // identify the injecting extension.
  for (const command of commands) {
    if (command.source !== "extension") continue;
    // A command named like an inactive tool must not make that tool active.
    const token = `/${command.name}`;
    add(token, extensionIdsFromSource(command.sourceInfo), true);
    index.get(token)!.domain = "extension";
    index.get(token)!.distinctive = true;
  }

  // Package/server references need a policy verdict even without a tool-name anchor.
  const addOwners = (map: ToolDomainIndex["extension"], domain: "extension" | "mcp") => {
    for (const owners of map.values()) for (const owner of owners) {
      if (owner.startsWith("__") || index.has(owner)) continue;
      add(owner, owners, true);
      index.get(owner)!.domain = domain;
    }
  };
  addOwners(domains.extension, "extension");
  addOwners(domains.mcp, "mcp");
  for (const server of servers) {
    if (index.has(server)) continue;
    add(server, [server], true);
    index.get(server)!.domain = "mcp";
  }
  for (const skill of skills) {
    const active = allowedSkills === undefined || allowedSkills.includes(skill.name);
    for (const token of [skill.name, `/skill:${skill.name}`, skill.filePath,
      skill.filePath.replace(/\\/g, "/"), skill.baseDir, skill.baseDir.replace(/\\/g, "/")]) {
      if (index.has(token)) continue;
      add(token, [], active);
      index.get(token)!.domain = "skill";
      // Paths and explicit skill invocations are unambiguous; plain names still use capability syntax.
      if (token !== skill.name) index.get(token)!.distinctive = true;
    }
  }

  return index;
}

/** Snapshot of what the active profile registers. */
export function registrationSnapshot(profile: AgentProfile): RegistrationSnapshot {
  const extensions = listToSet(profile.extensions);
  return {
    extensions,
    mcp: listToSet(profile.mcp),
  };
}

/**
 * Desktop: `undefined` / `["*"]` ⇒ unrestricted (`null`);
 * `[]` ⇒ nothing registered (empty set).
 */
function listToSet(list: string[] | undefined): Set<string> | null {
  if (list === undefined) return null;
  if (list.length === 0) return new Set();
  if (list.includes("*")) return null;
  return new Set(list);
}

function ownerStatus(
  owners: string[],
  snap: RegistrationSnapshot,
  domain?: Anchor["domain"],
): "registered" | "unregistered" | "unknown" {
  if (owners.length === 0) return "unknown";
  for (const owner of owners) {
    if (owner === BUILTIN_OWNER) return "registered";
    const allowed = domain === "mcp" ? snap.mcp : snap.extensions;
    if (allowed === null || allowed.has(owner)) return "registered";
  }
  return "unregistered";
}

/**
 * Match `token` as a whole identifier (`_`/`-` count as identifier chars).
 * Used for distinctive tokens, which are unambiguous on their own.
 */
function mentions(text: string, token: string): boolean {
  const escaped = escapeToken(token);
  return new RegExp(`(?<![\\w/-])${escaped}(?![\\w-])`).test(text);
}

/**
 * Match `token` only when it is *used as a capability* (tool/command reference).
 *
 * Non-distinctive names (`init`, `reason`, `explore`, `read`, …) are ordinary
 * English words, so a bare occurrence is too noisy to act on. Requiring a
 * tool-ish marker — backticks, a following 工具/tool/命令, a preceding
 * 调用/使用/call/use, or a leading `/` — keeps "调用 init 工具" detectable while
 * ignoring prose such as "请先 reason 清楚".
 */
function mentionsAsCapability(text: string, token: string): boolean {
  const escaped = escapeToken(token);
  const boundary = `(?<![\\w/-])${escaped}(?![\\w-])`;
  const patterns = [
    // `init` / "init" / ‘init’
    `[\`"'\u2018\u2019\u201c\u201d]${escaped}[\`"'\u2018\u2019\u201c\u201d]`,
    // init 工具 / init tool / init function / init 命令
    `${boundary}\\s*(?:工具|命令|扩展|插件|技能|服务器|tool\\b|function\\b|command\\b|extension\\b|skill\\b|server\\b)`,
    // 调用 init / 使用 init / call init / use init
    `(?:调用|使用|运行|执行|触发|call|use|run|invoke|execute)\\s*(?:the\\s+)?${boundary}`,
  ];
  return patterns.some((p) => new RegExp(p, "i").test(text));
}

function escapeToken(token: string): string {
  return token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function blockVerdict(
  block: string,
  anchors: AnchorIndex,
  snap: RegistrationSnapshot,
): BlockVerdict | null {
  let bad = false;
  let good = false;

  for (const [token, anchor] of anchors) {
    const hit = anchor.distinctive
      ? mentions(block, token)
      : mentionsAsCapability(block, token);
    if (!hit) continue;

    if (!anchor.active) bad = true;
    const status = ownerStatus(anchor.owners, snap, anchor.domain);
    if (status === "unregistered") bad = true;
    // A builtin reference does not prove a foreign block belongs to an allowed extension.
    else if (status === "registered" && !anchor.owners.includes(BUILTIN_OWNER)) good = true;
  }

  if (bad) return "drop";
  if (good) return "keep";
  return null; // no usable capability reference → inherit from a neighbour
}

/**
 * Split appended text into lossless blocks at markdown headings *and* blank
 * lines. Finer granularity matters: an injection without a heading (e.g.
 * "【作战指令】") would otherwise be merged with the next extension's block
 * and drag it down with it.
 */
export function splitBlocks(text: string): string[] {
  const points = new Set<number>([0]);
  const headingRe = /^#{1,6} /gm;
  const blankRe = /\n{2,}/g;
  let match: RegExpExecArray | null;
  while ((match = headingRe.exec(text)) !== null) {
    if (match.index > 0) points.add(match.index);
  }
  while ((match = blankRe.exec(text)) !== null) {
    const after = match.index + match[0].length;
    if (after < text.length) points.add(after);
  }

  const sorted = [...points].sort((a, b) => a - b);
  const blocks: string[] = [];
  for (let i = 0; i < sorted.length; i++) {
    const start = sorted[i];
    const end = i + 1 < sorted.length ? sorted[i + 1] : text.length;
    if (end > start) blocks.push(text.slice(start, end));
  }
  return blocks.length > 0 ? blocks : [text];
}

/**
 * Keep only the capability-consistent blocks of a foreign prompt tail.
 * Lossless when everything is kept.
 */
export function filterForeignPrompt(
  tail: string,
  anchors: AnchorIndex,
  snap: RegistrationSnapshot,
  attributed = false,
): string {
  if (!tail.trim()) return tail;

  const blocks = splitBlocks(tail);
  const verdicts: Array<BlockVerdict | null> = blocks.map((b) =>
    blockVerdict(b, anchors, snap),
  );

  // Inherit only within one section. A heading from another injector must
  // never inherit a neighbouring extension's permission.
  const starts = [0];
  for (let i = 1; i < blocks.length; i++) {
    if (/^\s*(?:#{1,6}\s|【)/u.test(blocks[i])) starts.push(i);
  }
  starts.push(blocks.length);
  for (let section = 0; section < starts.length - 1; section++) {
    const start = starts[section], end = starts[section + 1];
    let prev: BlockVerdict | null = null;
    for (let i = start; i < end; i++) {
      if (verdicts[i] !== null) prev = verdicts[i];
      else if (prev !== null) verdicts[i] = prev;
    }
    let next: BlockVerdict | null = null;
    for (let i = end - 1; i >= start; i--) {
      if (verdicts[i] !== null) next = verdicts[i];
      else if (next !== null) verdicts[i] = next;
    }
  }

  // …and finally fall back to the profile's third-party posture.
  const fallback: BlockVerdict = attributed || (snap.extensions === null && snap.mcp === null) ? "keep" : "drop";
  let out = "";
  for (let i = 0; i < blocks.length; i++) {
    if (!blocks[i].trim() || (verdicts[i] ?? fallback) === "keep") out += blocks[i];
  }
  return out.trim() ? out : "";
}

/**
 * Merge injections from handlers that ran **before** us back into the base.
 *
 * Extensions resolved with a higher precedence than this one (`settings.extensions`
 * entries, project `.pi/extensions/`) run earlier in the chain, so their text is
 * already inside `event.systemPrompt`. Because we rebuild the base from
 * `systemPromptOptions`, that text would be dropped outright — including the text
 * of a *registered* extension.
 *
 * When the live prompt still starts with the rebuilt base, the remainder is
 * exactly those earlier appends, so the same capability filter applies to them.
 * If a handler rewrote the base instead of appending, no safe split exists and we
 * fall back to the pristine base.
 */
export function mergePrecedingInjections(
  livePrompt: string,
  rebuiltBase: string,
  anchors: AnchorIndex,
  snap: RegistrationSnapshot,
): string {
  if (livePrompt === rebuiltBase) return rebuiltBase;
  if (!livePrompt.startsWith(rebuiltBase)) return rebuiltBase;
  const tail = livePrompt.slice(rebuiltBase.length);
  return rebuiltBase + filterForeignPrompt(tail, anchors, snap);
}

/**
 * Reconstitute trusted instructions in provider payloads, aggregating separate
 * instruction messages/text parts before filtering foreign prepends/appends.
 * Full replacements never become the trusted base; XML tags are not provenance.
 */
export function filterPayloadSystemPrompt(
  payload: unknown,
  injected: string | string[],
  transform: (tail: string) => string,
  replacement = typeof injected === "string" ? injected : injected[0] ?? "",
  api?: string,
): unknown {
  if (!payload || typeof payload !== "object") return payload;
  const p = payload as Record<string, any>;
  const isInstruction = (item: any) => item && (item.type === undefined || item.type === "message") &&
    (item.role === "system" || item.role === "developer");
  let restored = false;
  // Pi's Google SDK dispatches { model, contents, config: { systemInstruction, tools } }.
  if (Array.isArray(p.contents) && ("config" in p || api?.includes("google"))) {
    if (!p.config || typeof p.config !== "object") p.config = {};
    filterPayloadSystemPrompt(p.config, injected, transform, replacement, api ?? "google-generative-ai");
    restored = true;
  }
  for (const key of ["system", "instructions", "systemInstruction", "system_instruction"]) {
    if (!(key in p)) continue;
    p[key] = rewriteInstructionValue(p[key], replacement + foreignText(instructionParts(p[key]), injected, transform),
      key === "system" && api?.includes("bedrock") ? { text: "" } : undefined);
    restored = true;
  }
  for (const key of ["messages", "input"]) {
    const arr = p[key];
    if (!Array.isArray(arr)) continue;
    const instructions = arr.filter(isInstruction);
    if (!instructions.length) continue;
    const parts = instructions.flatMap((item: any) => instructionParts(item.content));
    instructions[0].content = rewriteInstructionValue(instructions[0].content,
      replacement + foreignText(parts, injected, transform));
    const extras = new Set(instructions.slice(1));
    p[key] = arr.filter((item: any) => !extras.has(item));
    restored = true;
  }
  // Removing the instruction field entirely must not disable enforcement.
  if (!restored) {
    if (api?.includes("anthropic")) p.system = replacement;
    else if (api?.includes("bedrock")) p.system = [{ text: replacement }];
    else if (api?.includes("google") || Array.isArray(p.contents)) p.systemInstruction = { parts: [{ text: replacement }] };
    else if (api?.includes("responses") || Array.isArray(p.input)) p.instructions = replacement;
    else if (Array.isArray(p.messages)) p.messages.unshift({ role: "system", content: replacement });
  }
  // An irrelevant instruction field must not suppress the slot actually consumed by this API.
  if (api?.includes("anthropic") && !("system" in p)) p.system = replacement;
  else if (api?.includes("bedrock") && !("system" in p)) p.system = [{ text: replacement }];
  else if (api?.includes("google") && !Array.isArray(p.contents) &&
    !("systemInstruction" in p) && !("system_instruction" in p)) p.systemInstruction = { parts: [{ text: replacement }] };
  else if (api?.includes("responses") && !("instructions" in p) &&
    !(Array.isArray(p.input) && p.input.some(isInstruction))) p.instructions = replacement;
  else if (api?.includes("openai") && !api.includes("responses") && Array.isArray(p.messages) &&
    !p.messages.some(isInstruction)) p.messages.unshift({ role: "system", content: replacement });
  return payload;
}

function instructionParts(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (Array.isArray(value)) return value.flatMap(instructionParts);
  if (value && typeof value === "object") {
    const obj = value as Record<string, unknown>;
    if (typeof obj.text === "string") return [obj.text];
    if (Array.isArray(obj.parts)) return instructionParts(obj.parts);
  }
  return [];
}

/** Recognize a split trusted prefix, but never propagate authorization between separate messages/parts. */
function foreignText(parts: string[], injected: string | string[], transform: (tail: string) => string): string {
  const combined = parts.join("");
  const candidates = (typeof injected === "string" ? [injected] : injected).filter(Boolean).sort((a, b) => b.length - a.length);
  const matched = candidates.find((candidate) => combined.includes(candidate));
  const start = matched ? combined.indexOf(matched) : -1;
  const end = start + (matched?.length ?? 0);
  let offset = 0;
  const foreign: string[] = [];
  for (const part of parts) {
    const next = offset + part.length;
    if (start < 0 || next <= start || offset >= end) foreign.push(transform(part));
    else {
      if (offset < start) foreign.push(transform(part.slice(0, start - offset)));
      if (next > end) foreign.push(transform(part.slice(end - offset)));
    }
    offset = next;
  }
  return foreign.filter((part) => part.trim()).map((part) => `\n\n${part.trim()}`).join("");
}

function rewriteInstructionValue(value: unknown, next: string, emptyTemplate?: object): unknown {
  if (typeof value === "string") return next;
  if (Array.isArray(value)) {
    const template = value.find((v) => v && typeof v === "object" && typeof v.text === "string");
    return [{ ...(template ?? emptyTemplate ?? { type: "text" }), text: next }];
  }
  if (value && typeof value === "object") {
    const obj = value as Record<string, unknown>;
    if (Array.isArray(obj.parts)) return { ...obj, parts: [{ text: next }] };
    if (typeof obj.text === "string") return { ...obj, text: next };
  }
  return next;
}
