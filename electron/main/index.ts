import { app, BrowserWindow, ipcMain, dialog, shell, Menu } from "electron";
import { join } from "node:path";
import { Storage } from "./services/storage";
import { Workspace } from "./services/workspace";
import {
  requestSchema,
  parameterSchemas,
  failure,
  type DesktopEvent,
} from "../../packages/contracts";
if (process.argv.includes("--runtime-probe")) void import("./m0");
else {
  if (process.env.PI_DESKTOP_DATA_DIR)
    app.setPath("userData", process.env.PI_DESKTOP_DATA_DIR);
  if (!app.requestSingleInstanceLock()) app.quit();
  else
    void app.whenReady().then(async () => {
      const testWithoutDialogs =
        process.env.PI_DESKTOP_OFFLINE === "1" &&
        process.env.PI_DESKTOP_TEST_NO_DIALOG === "1";
      try {
        Menu.setApplicationMenu(null);
        const store = new Storage(app.getPath("userData"));
        const settings = store.settings<{
          theme?: string;
          width?: number;
          height?: number;
        }>();
        const window = new BrowserWindow({
          width: settings.width || 1440,
          height: settings.height || 900,
          minWidth: 880,
          minHeight: 600,
          backgroundColor: settings.theme === "light" ? "#f6f6f6" : "#171717",
          title: "Pi Agent Desktop",
          icon: join(import.meta.dirname, "../renderer/pi-app.png"),
          webPreferences: {
            preload: join(import.meta.dirname, "../preload/index.cjs"),
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: true,
          },
        });
        const emit = (event: DesktopEvent) => {
          if (!window.isDestroyed())
            window.webContents.send("desktop:event", event);
        };
        const workspace = new Workspace(store, emit);
        ipcMain.handle("desktop:invoke", async (event, raw: unknown) => {
          try {
            if (
              event.sender !== window.webContents ||
              event.senderFrame !== window.webContents.mainFrame
            )
              throw new Error("不受信任的 IPC 来源");
            const request = requestSchema.parse(raw);
            request.params = parameterSchemas[request.method].parse(
              request.params,
            ) as Record<string, unknown>;
            return { ok: true, result: await workspace.invoke(request) };
          } catch (error) {
            return { ok: false, error: failure(error) };
          }
        });
        window.webContents.setWindowOpenHandler(({ url }) => {
          if (/^https?:\/\//.test(url)) void shell.openExternal(url);
          return { action: "deny" };
        });
        window.webContents.on("will-navigate", (event, url) => {
          if (url !== window.webContents.getURL()) event.preventDefault();
        });
        let quitting = false;
        window.on("close", (event) => {
          if (quitting) return;
          event.preventDefault();
          void (async () => {
            if (workspace.runningCount && !testWithoutDialogs) {
              const decision = await dialog.showMessageBox(window, {
                type: "question",
                message: "Pi 仍有任务正在运行",
                detail: "退出会停止任务并保留已写入的会话和恢复记录。",
                buttons: ["取消", "停止任务并退出"],
                defaultId: 0,
                cancelId: 0,
              });
              if (decision.response !== 1) return;
            }
            quitting = true;
            const [width, height] = window.getSize();
            store.saveSettings("app", {
              ...store.settings<Record<string, unknown>>(),
              width,
              height,
            });
            await workspace.shutdown();
            store.close();
            window.destroy();
            app.quit();
          })();
        });
        app.on("second-instance", () => {
          window.show();
          window.focus();
        });
        try {
          if (process.env.ELECTRON_RENDERER_URL)
            await window.loadURL(process.env.ELECTRON_RENDERER_URL);
          else
            await window.loadFile(
              join(import.meta.dirname, "../renderer/index.html"),
            );
        } catch (error) {
          if (!quitting && !window.isDestroyed()) throw error;
        }
      } catch (e) {
        const message = e instanceof Error ? e.message : String(e);
        if (testWithoutDialogs) console.error("Pi Desktop 启动失败", message);
        else dialog.showErrorBox("Pi Desktop 启动失败", message);
        app.exit(1);
      }
    });
}
