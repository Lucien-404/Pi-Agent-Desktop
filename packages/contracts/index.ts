import { z } from "zod";

export const methods = [
  "runtime.inspect",
  "runtime.metrics",
  "projects.choose",
  "projects.pickDirectory",
  "projects.add",
  "projects.list",
  "projects.update",
  "projects.delete",
  "projects.relocate",
  "conversations.list",
  "conversations.sync",
  "conversations.create",
  "conversations.open",
  "conversations.update",
  "conversations.delete",
  "conversations.import",
  "conversations.bindCwd",
  "chat.send",
  "chat.steer",
  "chat.abort",
  "options.set",
  "tree.navigate",
  "tree.fork",
  "tree.label",
  "profiles.list",
  "profiles.save",
  "profiles.activate",
  "profiles.viewSource",
  "files.list",
  "files.read",
  "files.drafts",
  "files.save",
  "files.buffer",
  "files.diff",
  "files.create",
  "files.rename",
  "files.reveal",
  "files.copyPath",
  "terminals.create",
  "terminals.write",
  "terminals.clipboardText",
  "clipboard.writeText",
  "terminals.resize",
  "terminals.close",
  "git.inspect",
  "git.enable",
  "git.disable",
  "git.preview",
  "git.restore",
  "recovery.list",
  "recovery.compensate",
  "settings.get",
  "settings.save",
  "ui.respond",
  "host.snapshot",
] as const;
export type Method = (typeof methods)[number];
const id = z.string().min(1).max(200);
const base = z
  .object({
    protocolVersion: z.literal(1),
    requestId: id,
    method: z.enum(methods),
    params: z.record(z.string(), z.unknown()),
  })
  .strict();
export type DesktopRequest = z.infer<typeof base>;
export const requestSchema = base;
const project = z.object({ projectId: id }).strict();
const conversation = z.object({ conversationId: id }).strict();
const file = z.object({ projectId: id, path: z.string().max(32768) });
export const parameterSchemas: Record<Method, z.ZodType> = {
  "runtime.inspect": z.object({}).strict(),
  "runtime.metrics": z.object({}).strict(),
  "projects.choose": z.object({}).strict(),
  "projects.pickDirectory": z.object({}).strict(),
  "projects.add": z
    .object({
      path: z.string().min(1),
      name: z.string().trim().min(1).max(200).optional(),
      trusted: z.boolean().default(false),
    })
    .strict(),
  "projects.list": z.object({}).strict(),
  "projects.relocate": z
    .object({ projectId: id, path: z.string().optional() })
    .strict(),
  "conversations.bindCwd": conversation,
  "projects.delete": project.extend({ keepEditorDrafts: z.boolean().optional() }),
  "conversations.delete": conversation,
  "projects.update": z
    .object({
      projectId: id,
      name: z.string().optional(),
      remove: z.boolean().optional(),
      trusted: z.boolean().optional(),
    })
    .strict(),
  "conversations.list": project,
  "conversations.sync": project,
  "conversations.create": z
    .object({
      projectId: id,
      title: z.string().max(200).optional(),
      profile: z.string().optional(),
    })
    .strict(),
  "conversations.open": conversation,
  "conversations.update": z
    .object({
      conversationId: id,
      title: z.string().max(200).optional(),
      archived: z.boolean().optional(),
      draft: z.string().max(200000).optional(),
      reviewedAt: z.number().int().nonnegative().optional(),
    })
    .strict(),
  "conversations.import": project,
  "chat.send": z
    .object({
      conversationId: id,
      text: z.string().min(1).max(200000),
      expectedRevision: z.number().int().optional(),
    })
    .strict(),
  "chat.abort": conversation,
  "chat.steer": z
    .object({ conversationId: id, text: z.string().min(1).max(200000) })
    .strict(),
  "options.set": z
    .object({
      conversationId: id,
      provider: z.string().optional(),
      model: z.string().optional(),
      thinking: z
        .enum(["off", "minimal", "low", "medium", "high", "xhigh", "max"])
        .optional(),
    })
    .strict(),
  "tree.navigate": z
    .object({
      conversationId: id,
      entryId: id,
      expectedRevision: z.number().int(),
      before: z.boolean().optional(),
    })
    .strict(),
  "tree.fork": z
    .object({
      conversationId: id,
      entryId: id,
      expectedRevision: z.number().int(),
    })
    .strict(),
  "tree.label": z
    .object({ conversationId: id, entryId: id, label: z.string().max(200) })
    .strict(),
  "profiles.list": project,
  "profiles.viewSource": file.strict(),
  "profiles.save": z
    .object({
      projectId: id,
      path: z.string(),
      content: z.string().max(200000),
      expectedVersion: z.string().optional(),
      scope: z.enum(["project", "user"]).optional(),
    })
    .strict(),
  "profiles.activate": z
    .object({
      conversationId: id,
      name: z.string().nullable(),
      expectedRevision: z.number().int(),
    })
    .strict(),
  "files.list": file.strict(),
  "files.read": file.strict(),
  "files.drafts": project,
  "files.create": file.extend({ name: id, directory: z.boolean() }).strict(),
  "files.rename": file.extend({ name: id }).strict(),
  "files.reveal": file.strict(),
  "files.copyPath": file.extend({ relative: z.boolean() }).strict(),
  "files.save": file
    .extend({
      content: z.string().max(2 * 1024 * 1024),
      expectedVersion: id,
      bom: z.boolean().optional(),
    })
    .strict(),
  "files.buffer": file
    .extend({
      dirty: z.boolean(),
      content: z
        .string()
        .max(2 * 1024 * 1024)
        .optional(),
    })
    .strict(),
  "files.diff": file
    .extend({ oid: z.string().optional(), otherOid: z.string().optional() })
    .strict(),
  "terminals.create": project,
  "terminals.write": z
    .object({ terminalId: id, text: z.string().max(65536) })
    .strict(),
  "terminals.clipboardText": z.object({ terminalId: id }).strict(),
  "clipboard.writeText": z
    .object({ text: z.string().min(1).max(2_000_000) })
    .strict(),
  "terminals.resize": z
    .object({
      terminalId: id,
      cols: z.number().int().min(10).max(500),
      rows: z.number().int().min(2).max(200),
    })
    .strict(),
  "terminals.close": z.object({ terminalId: id }).strict(),
  "git.inspect": project,
  "git.enable": z
    .object({ conversationId: id, initialize: z.boolean().default(false) })
    .strict(),
  "git.disable": project,
  "git.preview": z
    .object({
      conversationId: id,
      entryId: id,
      before: z.boolean().default(false),
    })
    .strict(),
  "git.restore": z
    .object({
      conversationId: id,
      entryId: id,
      before: z.boolean().default(false),
      expectedRevision: z.number().int(),
      diskRevision: id,
    })
    .strict(),
  "recovery.list": z.object({}).strict(),
  "recovery.compensate": z
    .object({
      operationId: id,
    })
    .strict(),
  "settings.get": z.object({}).strict(),
  "settings.save": z
    .object({
      settings: z
        .object({
          fileVisibility: z
            .object({ hidden: z.boolean(), ignored: z.boolean() })
            .strict()
            .optional(),
          outputDisplay: z
            .object({
              collapseThinking: z.boolean(),
              collapseTools: z.boolean(),
            })
            .strict()
            .optional(),
          defaultModel: z
            .object({ provider: id, id })
            .strict()
            .nullable()
            .optional(),
          defaultAgent: z
            .object({ name: id.nullable() })
            .strict()
            .nullable()
            .optional(),
        })
        .catchall(z.unknown()),
    })
    .strict(),
  "ui.respond": z
    .object({
      conversationId: id,
      uiId: id,
      value: z.union([z.string(), z.boolean(), z.null()]),
    })
    .strict(),
  "host.snapshot": conversation,
};
export type AppErrorDTO = {
  code: string;
  message: string;
  retryable: boolean;
  operationId?: string;
};
export class AppError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly operationId?: string,
  ) {
    super(message);
  }
}
export const failure = (e: unknown): AppErrorDTO => ({
  code: e instanceof AppError ? e.code : "OPERATION_FAILED",
  message: e instanceof Error ? e.message : String(e),
  retryable: true,
  operationId: e instanceof AppError ? e.operationId : undefined,
});
export type Project = {
  id: string;
  name: string;
  path: string;
  trusted: boolean;
  missing?: boolean;
  deletedAt?: number;
};
export type Conversation = {
  id: string;
  projectId: string;
  title: string;
  sessionFile?: string;
  sessionId?: string;
  sessionDurable?: boolean;
  profile: string | null;
  archived: boolean;
  deletedAt?: number;
  draft: string;
  updatedAt: number;
  completedAt?: number;
  reviewedAt?: number;
  parentId?: string;
  searchText?: string;
  imported?: boolean;
  boundCwd?: string;
};
export type ContentBlock = {
  type: string;
  text?: string;
  thinking?: string;
  id?: string;
  name?: string;
  arguments?: unknown;
};
export type Message = {
  role: string;
  content?: string | ContentBlock[];
  toolName?: string;
  toolCallId?: string;
  errorMessage?: string;
  isError?: boolean;
  command?: string;
  output?: string;
  exitCode?: number;
  timestamp?: number;
  stopReason?: string;
  usage?: { output: number };
};
export type Entry = {
  id: string;
  parentId: string | null;
  timestamp?: string;
  type: string;
  message?: Message;
  customType?: string;
  data?: unknown;
  summary?: string;
  content?: string | ContentBlock[];
};
export type RawNode = { entry: Entry; label?: string; children: RawNode[] };
export type Activity = {
  kind: string;
  callId?: string;
  name?: string;
  text?: string;
  input?: string;
  output?: string;
  command?: string;
  isError?: boolean;
};
export type Round = {
  headId: string;
  tailId: string;
  ids: string[];
  entry: Entry;
  timestamp?: string;
  label: string;
  question: string;
  answer: string;
  text: string;
  activities: Activity[];
  children: Round[];
  pending?: boolean;
};
export type AgentActivity = {
  phase:
    | "idle"
    | "reading"
    | "thinking"
    | "answering"
    | "toolwait"
    | "tools"
    | "continuing"
    | "retrying"
    | "compacting";
  tools: string[];
  pendingToolCallIds?: string[];
};
export type Snapshot = {
  generation: string;
  sequence: number;
  revision: number;
  state: "idle" | "running" | "stopping" | "failed" | "recovering";
  sessionFile: string;
  sessionId: string;
  leafId: string | null;
  messages: Message[];
  tree: RawNode[];
  // Flat native entries preserve parentId/labels without deep IPC cloning.
  treeEncoding?: "flat";
  tools: string[];
  allTools: { name: string; description: string }[];
  profile: string | null;
  systemPrompt: string;
  model?: { provider: string; id: string };
  thinking: string;
  models: { provider: string; id: string; name: string }[];
  error?: AppErrorDTO;
  checkpoints: Checkpoint[];
  contextUsage?: {
    tokens: number | null;
    contextWindow: number;
    percent: number | null;
  };
  activity?: AgentActivity;
  extensionStatus?: Record<string, string>;
  widgets?: Record<string, string[]>;
  warnings?: string[];
  pendingGuidance?: string[];
  outputMetrics?: OutputMetrics;
};
export type OutputMetrics = {
  tokens: number;
  tokensPerSecond: number | null;
  estimated: boolean;
  generating: boolean;
};
export type SystemMetrics = {
  sampledAt: number;
  cpuPercent: number | null;
  memory: { used: number; total: number; percent: number };
  gpu: { percent: number | null; sampledAt: number | null };
};
export type Checkpoint = {
  version: 1;
  id: string;
  anchor: string | null;
  phase: "initial" | "before" | "after" | "interrupted";
  oid: string;
  branch: string;
  complete: boolean;
  conversationId: string;
};
export type DesktopEvent = {
  protocolVersion: 1;
  type:
    | "snapshot"
    | "stream"
    | "terminal"
    | "fileChanged"
    | "ui"
    | "error"
    | "notice"
    | "agentStatus"
    | "outputMetrics"
    | "widget";
  conversationId?: string;
  projectId?: string;
  hostGeneration?: string;
  sequence?: number;
  revision?: number;
  payload: unknown;
};
export type DesktopAPI = {
  invoke<T = unknown>(
    method: Method,
    params?: Record<string, unknown>,
    requestId?: string,
  ): Promise<T>;
  subscribe(listener: (event: DesktopEvent) => void): () => void;
};
export type DesktopResult<T> =
  | { ok: true; result: T }
  | { ok: false; error: AppErrorDTO };
export type DesktopBridgeAPI = DesktopAPI & {
  invokeResult<T = unknown>(
    method: Method,
    params?: Record<string, unknown>,
    requestId?: string,
  ): Promise<DesktopResult<T>>;
};
export type FileData = {
  path: string;
  content: string;
  version: string;
  bom: boolean;
  eol: "CRLF" | "LF";
  readonly: boolean;
  kind: "text" | "binary" | "image";
  image?: string;
  size: number;
};
export type FileItem = {
  name: string;
  path: string;
  directory: boolean;
  link: boolean;
  status?: string;
};
export type ProfileItem = {
  name: string;
  description?: string;
  filePath: string;
  source: "user" | "project";
  errors: string[];
  content: string;
  version: string;
  tools?: string[];
  skills?: string[];
  extensions?: string[];
  mcp?: string[];
  history?: string;
  systemPrompt?: string;
};
export type Resources = {
  extensions: { name: string; path: string; owner?: string }[];
  skills: { name: string; path: string }[];
  mcp: string[];
  builtinTools: string[];
};
export type Journal = {
  id: string;
  projectId: string;
  conversationId: string;
  phase: string;
  type: string;
  payload: Record<string, unknown>;
  error?: string;
};
export function branchProfile(entries: Entry[]): string | null {
  const entry = entries.findLast(
    (e) => e.type === "custom" && e.customType === "agent-profile-state",
  );
  const data = entry?.data as { currentAgent?: string | null } | undefined;
  return data?.currentAgent ?? null;
}
