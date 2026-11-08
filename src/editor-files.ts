import type { AppErrorDTO, FileData } from "../packages/contracts";
import { api, report, useApp, type EditorTab } from "./state";

const saveTimers = new Map<string, ReturnType<typeof setTimeout>>();
const saves = new Map<string, Promise<void>>();

export const editorTab = (key: string) =>
  useApp.getState().tabs.find((tab) => tab.key === key);

export function updateEditorTab(key: string, patch: Partial<EditorTab>) {
  useApp.setState(({ tabs }) => ({
    tabs: tabs.map((tab) => (tab.key === key ? { ...tab, ...patch } : tab)),
  }));
}

export async function loadEditorTab(
  projectId: string,
  path: string,
  draft?: string,
): Promise<EditorTab> {
  const key = projectId + ":" + path;
  try {
    const data = await api.invoke<FileData>("files.read", { projectId, path });
    return {
      key,
      projectId,
      data,
      text: draft ?? data.content,
      dirty: draft !== undefined,
      conflict: draft !== undefined,
    };
  } catch (error) {
    if ((error as AppErrorDTO).code !== "FILE_MISSING" || draft === undefined)
      throw error;
    return {
      key,
      projectId,
      data: {
        path,
        kind: "text",
        content: "",
        version: "",
        bom: false,
        eol: draft.includes("\r\n") ? "CRLF" : "LF",
        readonly: true,
        size: 0,
      },
      text: draft,
      dirty: true,
      conflict: true,
      missing: true,
    };
  }
}

function persistDraft(tab: EditorTab, dirty: boolean, content?: string) {
  return api.invoke("files.buffer", {
    projectId: tab.projectId,
    path: tab.data.path,
    dirty,
    content,
  });
}

function cancelSaveTimer(key: string) {
  clearTimeout(saveTimers.get(key));
  saveTimers.delete(key);
}

function scheduleSave(key: string, delay = 500) {
  cancelSaveTimer(key);
  saveTimers.set(
    key,
    setTimeout(() => void saveEditorFile(key).catch(report), delay),
  );
}

export function changeEditorFile(key: string, text: string) {
  const current = editorTab(key);
  if (!current || current.missing || current.data.readonly) return;
  // During a save, even an undo to the old base can be a new unsaved edit.
  const dirty = saves.has(key) || text !== current.data.content;
  updateEditorTab(key, { text, dirty, saveError: undefined });
  void persistDraft(current, dirty, dirty ? text : undefined).catch(report);
  cancelSaveTimer(key);
  if (dirty && !current.conflict) scheduleSave(key);
}

export function saveEditorFile(key: string): Promise<void> {
  cancelSaveTimer(key);
  const pending = saves.get(key);
  if (pending) return pending;
  const current = editorTab(key);
  if (
    !current?.dirty ||
    current.conflict ||
    current.missing ||
    current.data.readonly
  )
    return Promise.resolve();
  const { projectId, data, text } = current;
  const save = (async () => {
    let saved = false;
    try {
      const disk = await api.invoke<FileData>("files.save", {
        projectId,
        path: data.path,
        content: text,
        expectedVersion: data.version,
        bom: data.bom,
      });
      const latest = editorTab(key);
      if (!latest) return;
      const dirty = latest.text !== text;
      updateEditorTab(key, {
        data: disk,
        text: dirty ? latest.text : disk.content,
        dirty,
        saveError: undefined,
      });
      saved = true;
      if (!dirty) await persistDraft(latest, false);
    } catch (error) {
      if (!editorTab(key)) return;
      const { code, message } = error as AppErrorDTO;
      if (code === "PROJECT_BUSY") {
        updateEditorTab(key, { saveError: "项目忙，空闲后自动保存。" });
        scheduleSave(key, 1000);
      } else {
        updateEditorTab(key, {
          saveError: message,
          ...(code === "FILE_CHANGED" ? { conflict: true } : {}),
          ...(code === "FILE_MISSING" ? { conflict: true, missing: true } : {}),
        });
      }
    } finally {
      saves.delete(key);
      if (saved) {
        if (editorTab(key)?.dirty && !saveTimers.has(key)) scheduleSave(key);
        void refreshEditorFile(key);
      }
    }
  })();
  saves.set(key, save);
  return save;
}

export async function refreshEditorFile(key: string) {
  const current = editorTab(key);
  if (!current || saves.has(key)) return;
  try {
    const data = await api.invoke<FileData>("files.read", {
      projectId: current.projectId,
      path: current.data.path,
    });
    const latest = editorTab(key);
    if (latest?.data !== current.data || saves.has(key)) return;
    updateEditorTab(
      key,
      latest.dirty
        ? {
            missing: false,
            conflict: latest.conflict || data.version !== latest.data.version,
          }
        : {
            data,
            text: data.content,
            conflict: false,
            missing: false,
            saveError: undefined,
          },
    );
  } catch (error) {
    const latest = editorTab(key);
    if (
      latest?.data === current.data &&
      !saves.has(key) &&
      (error as AppErrorDTO).code === "FILE_MISSING"
    )
      updateEditorTab(key, { missing: true, conflict: latest.dirty });
  }
}

export async function clearEditorDraft(tab: EditorTab) {
  cancelSaveTimer(tab.key);
  await saves.get(tab.key);
  cancelSaveTimer(tab.key);
  await persistDraft(tab, false);
}
