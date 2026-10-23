import { contextBridge, ipcRenderer } from "electron";
import type {
  DesktopBridgeAPI,
  DesktopResult,
  DesktopEvent,
  Method,
} from "../../packages/contracts";
let sequence = 0;
const invokeResult = <T>(
  method: Method,
  params: Record<string, unknown> = {},
  requestId?: string,
): Promise<DesktopResult<T>> =>
  ipcRenderer.invoke("desktop:invoke", {
    protocolVersion: 1,
    requestId: requestId || `${Date.now()}-${++sequence}`,
    method,
    params,
  });
const api: DesktopBridgeAPI = {
  invokeResult,
  async invoke<T>(
    method: Method,
    params: Record<string, unknown> = {},
    requestId?: string,
  ) {
    const result = await invokeResult<T>(method, params, requestId);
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
