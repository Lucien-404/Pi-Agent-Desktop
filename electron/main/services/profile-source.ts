import { BrowserWindow } from "electron";

const escapeHTML = (text: string) =>
  text.replace(
    /[&<>"']/g,
    (char) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
      })[char]!,
  );

export async function viewProfileSource(
  path: string,
  content: string,
  theme?: string,
) {
  const light = theme === "light";
  const viewer = new BrowserWindow({
    title: "Agent 配置源文件",
    width: 900,
    height: 700,
    minWidth: 500,
    minHeight: 350,
    autoHideMenuBar: true,
    backgroundColor: light ? "#fdfcf9" : "#191918",
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  viewer.setMenu(null);
  viewer.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  viewer.webContents.on("will-navigate", (event) => event.preventDefault());
  const html = `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><title>Agent 配置源文件</title><style>
  :root{color-scheme:${light ? "light" : "dark"};--muted:${light ? "#6d7264" : "#a3a297"}}body{margin:0;background:${light ? "#fdfcf9" : "#191918"};color:${light ? "#282b24" : "#e7e3dc"};font:13px system-ui}header{padding:18px 24px;border-bottom:1px solid ${light ? "#dcdcd2" : "#383832"};overflow-wrap:anywhere}small{display:block;opacity:.65;margin-top:6px}pre{padding:12px 24px;white-space:pre-wrap;overflow-wrap:anywhere;font:13px/1.7 Consolas,monospace;tab-size:2}
  *{box-sizing:border-box;scrollbar-width:auto;scrollbar-color:auto}*::-webkit-scrollbar{width:6px;height:6px}*::-webkit-scrollbar-track,*::-webkit-scrollbar-corner{background:transparent}*::-webkit-scrollbar-button{display:none;width:0;height:0}*::-webkit-scrollbar-thumb{border-radius:10px;background:color-mix(in srgb,var(--muted) 22%,transparent)}*:hover::-webkit-scrollbar-thumb,*:focus-within::-webkit-scrollbar-thumb{background:color-mix(in srgb,var(--muted) 40%,transparent)}
  </style><header><strong>配置源文件 · 只读</strong><small>${escapeHTML(path)}</small></header><pre>${escapeHTML(content)}</pre></html>`;
  try {
    await viewer.loadURL(
      "data:text/html;charset=utf-8," + encodeURIComponent(html),
    );
  } catch (error) {
    viewer.destroy();
    throw error;
  }
}
