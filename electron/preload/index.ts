import { contextBridge, ipcRenderer } from "electron";
import type {
  DesktopAPI,
  DesktopEvent,
  AppErrorDTO,
  Method,
} from "../../packages/contracts";
let sequence = 0;
const api: DesktopAPI = {
  async invoke<T>(
    method: Method,
    params: Record<string, unknown> = {},
    requestId?: string,
  ) {
    const result = (await ipcRenderer.invoke("desktop:invoke", {
      protocolVersion: 1,
      requestId: requestId || `${Date.now()}-${++sequence}`,
      method,
      params,
    })) as { ok: boolean; result: T; error?: AppErrorDTO };
    if (!result.ok) {
      const error = new Error(result.error?.message || "操作失败") as Error & {
        code?: string;
        operationId?: string;
      };
      error.code = result.error?.code;
      error.operationId = result.error?.operationId;
      throw error;
    }
    return result.result;
  },
  subscribe(listener) {
    const handler = (
      _event: Electron.IpcRendererEvent,
      payload: DesktopEvent,
    ) => listener(payload);
    ipcRenderer.on("desktop:event", handler);
    return () => ipcRenderer.removeListener("desktop:event", handler);
  },
};
contextBridge.exposeInMainWorld("desktop", api);
