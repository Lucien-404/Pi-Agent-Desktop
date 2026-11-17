import { create } from "zustand";
import { widgetLines } from "./agent-status";
import type {
  DesktopAPI,
  DesktopBridgeAPI,
  Project,
  Conversation,
  Snapshot,
  Message,
  FileData,
  AppErrorDTO,
  Method,
} from "../packages/contracts";
declare global {
  interface Window {
    desktop: DesktopBridgeAPI;
    MonacoEnvironment?: { getWorker(moduleId: string, label: string): Worker };
  }
}
const operationLabels: Partial<Record<Method, string>> = {
  "projects.choose": "选择项目",
  "projects.delete": "删除项目",
  "conversations.delete": "删除对话",
  "conversations.create": "新建对话",
  "conversations.open": "打开对话",
  "profiles.list": "读取 Agent 配置",
  "profiles.save": "保存 Agent",
  "profiles.activate": "切换 Agent",
  "options.set": "应用运行选项",
  "tree.navigate": "切换对话位置",
  "tree.fork": "派生对话",
  "git.enable": "启用 Git 同步",
  "git.preview": "读取版本差异",
  "git.restore": "恢复文件与会话",
  "recovery.compensate": "恢复源状态",
};
export const useOperations = create<{ items: Record<string, string> }>(() => ({
  items: {},
}));
const inFlight = new Map<string, Promise<unknown>>();
// Electron copies Error.message across contextBridge but drops custom fields.
// Build the Error in the renderer so permission/recovery codes remain usable.
const invoke = async <T>(
  method: Method,
  params: Record<string, unknown>,
  requestId?: string,
): Promise<T> => {
  const result = await window.desktop.invokeResult<T>(
    method,
    params,
    requestId,
  );
  if (!result.ok)
    throw Object.assign(new Error(result.error.message), result.error);
  return result.result;
};
export const api: DesktopAPI = {
  subscribe: (listener) => window.desktop.subscribe(listener),
  invoke<T>(
    method: Method,
    params: Record<string, unknown> = {},
    requestId?: string,
  ): Promise<T> {
    const label = operationLabels[method];
    if (!label) return invoke<T>(method, params, requestId);
    const key = method + ":" + (requestId ?? JSON.stringify(params));
    const pending = inFlight.get(key);
    if (pending) return pending as Promise<T>;
    useOperations.setState(({ items }) => ({
      items: { ...items, [key]: label },
    }));
    const result = invoke<T>(method, params, requestId).finally(() => {
      inFlight.delete(key);
      useOperations.setState(({ items }) => {
        const remaining = { ...items };
        delete remaining[key];
        return { items: remaining };
      });
    });
    inFlight.set(key, result);
    return result;
  },
};
export type EditorTab = {
  key: string;
  projectId: string;
  data: FileData;
  text: string;
  dirty: boolean;
  conflict: boolean;
  missing?: boolean;
  saveError?: string;
  line?: number;
};
type State = {
  projects: Project[];
  project?: Project;
  conversationsByProject: Record<string, Conversation[] | undefined>;
  conversation?: Conversation;
  snapshots: Record<string, Snapshot>;
  streams: Record<string, { message: Message; revision: number } | undefined>;
  widgets: Record<
    string,
    { generation?: string; items: Record<string, string[]> }
  >;
  tabs: EditorTab[];
  fileVisibility: { hidden: boolean; ignored: boolean };
  outputDisplay: { collapseThinking: boolean; collapseTools: boolean };
  activeTab?: string;
  error?: AppErrorDTO;
  set: (patch: Partial<State>) => void;
  accept: (id: string, snapshot: Snapshot) => void;
};
export const useApp = create<State>((set) => ({
  projects: [],
  conversationsByProject: {},
  snapshots: {},
  streams: {},
  widgets: {},
  tabs: [],
  fileVisibility: { hidden: false, ignored: false },
  outputDisplay: { collapseThinking: true, collapseTools: true },
  set: (patch) => set(patch),
  accept: (id, snapshot) =>
    set((state) => {
      const stream = state.streams[id];
      const clearStream =
        stream &&
        (snapshot.state === "idle" ||
          snapshot.generation !== state.snapshots[id]?.generation ||
          snapshot.revision > stream.revision);
      return {
        snapshots: { ...state.snapshots, [id]: snapshot },
        widgets: snapshot.widgets
          ? {
              ...state.widgets,
              [id]: {
                generation: snapshot.generation,
                items: Object.fromEntries(
                  Object.entries(snapshot.widgets).map(([key, lines]) => [
                    key,
                    widgetLines(lines),
                  ]),
                ),
              },
            }
          : state.widgets,
        streams: clearStream
          ? { ...state.streams, [id]: undefined }
          : state.streams,
      };
    }),
}));
export function report(error: unknown) {
  const e = error as Error & { code?: string; operationId?: string };
  useApp.getState().set({
    error: {
      code: e.code || "OPERATION_FAILED",
      message: e.message || String(error),
      operationId: e.operationId,
      retryable: true,
    },
  });
}
export const textContent = (message: Message) =>
  typeof message.content === "string"
    ? message.content
    : (message.content ?? [])
        .filter((c) => c.type === "text")
        .map((c) => c.text ?? "")
        .join("\n");
