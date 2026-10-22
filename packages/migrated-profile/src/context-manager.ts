/** Conversation ownership over the append-only session tree, including messages awaiting persistence. */
import { createHash } from "node:crypto";
import { sessionEntryToContextMessages, type ContextEvent, type SessionEntry } from "@earendil-works/pi-coding-agent";
import { STATE_ENTRY_TYPE, readPersistedState } from "./agent-state";
import type { AgentProfile } from "./profile";

export type ProfileMessage = ContextEvent["messages"][number];
export const DEFAULT_CONTEXT = "default";
export const CHECKPOINT_KEY = "agentProfileContext";

/** Shared profiles use the default conversation; private profiles retain the 0.4 hash format. */
export function profileContextKey(profile: AgentProfile): string {
  if (profile.history !== "private") return DEFAULT_CONTEXT;
  return profileFingerprint(profile);
}

/** Configuration identity remains distinct even when conversation history is shared. */
export function profileFingerprint(profile: AgentProfile): string {
  const lists = (names: string[] | undefined) => names === undefined ? null : [...new Set(names)].sort();
  return createHash("sha256").update(JSON.stringify({
    name: profile.name, file: profile.filePath.replace(/\\/g, "/"),
    prompt: profile.systemPrompt, model: profile.model ?? null, thinking: profile.thinking ?? null,
    tools: lists(profile.tools), skills: lists(profile.skills),
    extensions: lists(profile.extensions), mcp: lists(profile.mcp),
  })).digest("hex");
}

export interface ContextCheckpoint {
  version: 1;
  key: string;
  configurationKey?: string;
  tail: ProfileMessage[];
}

export function checkpointOf(entry: SessionEntry): ContextCheckpoint | undefined {
  if (entry.type !== "compaction" || !entry.details || typeof entry.details !== "object") return;
  const cp = (entry.details as Record<string, unknown>)[CHECKPOINT_KEY] as ContextCheckpoint | undefined;
  if (cp?.version === 1 && typeof cp.key === "string" && Array.isArray(cp.tail)) return cp;
}

export function hasProfileHistory(branch: SessionEntry[]): boolean {
  return branch.some((entry) => entry.type === "custom" && entry.customType === STATE_ENTRY_TYPE);
}

export function partitionMessages(branch: SessionEntry[], key: string, configurationKey?: string): ProfileMessage[] {
  let owner = DEFAULT_CONTEXT;
  let messages: ProfileMessage[] = [];
  for (const entry of branch) {
    if (entry.type === "custom" && entry.customType === STATE_ENTRY_TYPE) {
      const data = readPersistedState(entry.data);
      // Malformed/legacy boundaries never authorize importing mixed history.
      owner = data?.version === 2 && data.contextKey
        ? data.contextKey : data?.currentAgent === null ? DEFAULT_CONTEXT : "legacy-mixed";
      continue;
    }
    if (owner !== key) continue;
    const cp = checkpointOf(entry);
    if (cp?.key === key && entry.type === "compaction" &&
      (key !== DEFAULT_CONTEXT || configurationKey === undefined || cp.configurationKey === configurationKey)) {
      messages = [{ role: "compactionSummary", summary: entry.summary,
        tokensBefore: entry.tokensBefore, timestamp: Date.parse(entry.timestamp) }, ...structuredClone(cp.tail)];
    } else if (entry.type !== "compaction" && entry.type !== "branch_summary") {
      messages.push(...sessionEntryToContextMessages(entry));
    }
  }
  return messages;
}

interface PendingMessage {
  key: string;
  after: string | null;
  message: ProfileMessage;
}

export class ContextManager {
  private pending: PendingMessage[] = [];
  clear(): void { this.pending = []; }

  /** Capture the owner and branch position now, never infer them from a timestamp later. */
  observe(message: ProfileMessage, key: string, branch: SessionEntry[]): void {
    this.pending.push({ key, after: branch.at(-1)?.id ?? null, message: structuredClone(message) });
  }

  build(branch: SessionEntry[], key: string, configurationKey?: string): ProfileMessage[] {
    if (this.pending.length) {
      const positions = new Map(branch.map((entry, index) => [entry.id, index]));
      const persisted = new Map<string, number[]>();
      branch.forEach((entry, index) => {
        if (entry.type !== "message" && entry.type !== "custom_message") return;
        for (const message of sessionEntryToContextMessages(entry)) {
          const signature = messageKey(message);
          const occurrences = persisted.get(signature) ?? [];
          occurrences.push(index);
          persisted.set(signature, occurrences);
        }
      });
      this.pending = this.pending.filter((pending) => {
        const anchor = pending.after === null ? -1 : positions.get(pending.after);
        if (anchor === undefined) return false; // abandoned branch
        const occurrences = persisted.get(messageKey(pending.message)) ?? [];
        const match = occurrences.findIndex((index) => index > anchor);
        if (match < 0) return true;
        occurrences.splice(match, 1); // each entry acknowledges one observed message
        return false;
      });
    }
    return [...partitionMessages(branch, key, configurationKey), ...this.pending
      .filter((pending) => pending.key === key).map((pending) => structuredClone(pending.message))];
  }
}

function messageKey(message: ProfileMessage): string {
  if (message.role === "custom") {
    const { timestamp: _timestamp, ...rest } = message;
    return JSON.stringify(rest);
  }
  return JSON.stringify(message);
}

/** Keep only ordered, matching, unique call/result pairs and optionally the target's permitted tools. */
export function repairToolPairs(messages: ProfileMessage[], allowed?: ReadonlySet<string>): ProfileMessage[] {
  const pairedCalls = new Map<string, { message: number; part: number }>();
  const pairedResults = new Set<number>();
  messages.forEach((message, index) => {
    if (message.role !== "assistant") return;
    message.content.forEach((call, part) => {
      if (call.type !== "toolCall" || pairedCalls.has(call.id) || (allowed && !allowed.has(call.name))) return;
      const resultIndex = messages.findIndex((result, i) => i > index && result.role === "toolResult" &&
        result.toolCallId === call.id && result.toolName === call.name && !pairedResults.has(i));
      if (resultIndex >= 0) { pairedCalls.set(call.id, { message: index, part }); pairedResults.add(resultIndex); }
    });
  });
  return messages.flatMap<ProfileMessage>((message, index) => {
    if (message.role === "toolResult") return pairedResults.has(index) ? [message] : [];
    if (message.role !== "assistant") return [message];
    const content = message.content.filter((part, partIndex) => {
      if (part.type !== "toolCall") return true;
      const matched = pairedCalls.get(part.id);
      return matched?.message === index && matched.part === partIndex;
    });
    return content.length ? [{ ...message, content }] : [];
  });
}
