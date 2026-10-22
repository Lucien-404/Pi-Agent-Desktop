import { create } from "zustand";
import type {
  DesktopAPI,
  Project,
  Conversation,
  Snapshot,
  Message,
  FileData,
  AppErrorDTO,
} from "../packages/contracts";
declare global {
  interface Window {
    desktop: DesktopAPI;
    MonacoEnvironment?: { getWorker(moduleId: string, label: string): Worker };
  }
}
export const api = window.desktop;
export type EditorTab = {
  key: string;
  projectId: string;
  data: FileData;
  text: string;
  dirty: boolean;
  conflict: boolean;
  line?: number;
};
type State = {
  projects: Project[];
  project?: Project;
  conversations: Conversation[];
  conversation?: Conversation;
  snapshots: Record<string, Snapshot>;
  streams: Record<string, Message | undefined>;
  tabs: EditorTab[];
  activeTab?: string;
  error?: AppErrorDTO;
  set: (patch: Partial<State>) => void;
  accept: (id: string, snapshot: Snapshot) => void;
};
export const useApp = create<State>((set, get) => ({
  projects: [],
  conversations: [],
  snapshots: {},
  streams: {},
  tabs: [],
  set: (patch) => set(patch),
  accept: (id, snapshot) =>
    set({
      snapshots: { ...get().snapshots, [id]: snapshot },
      streams:
        snapshot.state === "idle"
          ? { ...get().streams, [id]: undefined }
          : get().streams,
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
