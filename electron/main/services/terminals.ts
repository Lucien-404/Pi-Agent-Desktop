import * as pty from "node-pty";
import { randomUUID } from "node:crypto";
import { AppError, type DesktopEvent } from "../../../packages/contracts";
export class Terminals {
  private items = new Map<
    string,
    { projectId: string; pty: pty.IPty; alive: boolean }
  >();
  constructor(private emit: (event: DesktopEvent) => void) {}
  create(projectId: string, cwd: string) {
    const id = randomUUID();
    const terminal = pty.spawn(
      process.platform === "win32"
        ? "powershell.exe"
        : process.env.SHELL || "/bin/bash",
      process.platform === "win32" ? ["-NoLogo", "-NoProfile"] : [],
      {
        name: "xterm-256color",
        cwd,
        cols: 100,
        rows: 24,
        env: { ...process.env, TERM: "xterm-256color" } as Record<
          string,
          string
        >,
      },
    );
    const item = { projectId, pty: terminal, alive: true };
    this.items.set(id, item);
    // Bounded batching prevents one event per byte and limits UI pressure.
    let buffer = "";
    let timer: ReturnType<typeof setTimeout> | undefined;
    terminal.onData((data) => {
      buffer = (buffer + data).slice(-256 * 1024);
      if (timer) return;
      timer = setTimeout(() => {
        this.emit({
          protocolVersion: 1,
          type: "terminal",
          projectId,
          payload: { id, data: buffer },
        });
        buffer = "";
        timer = undefined;
      }, 16);
    });
    terminal.onExit(({ exitCode }) => {
      item.alive = false;
      clearTimeout(timer);
      if (buffer)
        this.emit({
          protocolVersion: 1,
          type: "terminal",
          projectId,
          payload: { id, data: buffer },
        });
      this.emit({
        protocolVersion: 1,
        type: "terminal",
        projectId,
        payload: { id, exitCode },
      });
      this.items.delete(id);
    });
    return {
      id,
      projectId,
      title: process.platform === "win32" ? "PowerShell" : "Shell",
      state: "unknown",
    };
  }
  write(id: string, text: string) {
    const item = this.items.get(id);
    if (!item) throw new AppError("TERMINAL_EXITED", "终端已关闭");
    item.pty.write(text);
  }
  resize(id: string, cols: number, rows: number) {
    this.items.get(id)?.pty.resize(cols, rows);
  }
  async close(id: string) {
    const item = this.items.get(id);
    if (!item) return;
    item.pty.write("\x03");
    item.pty.write("exit\r");
    await new Promise<void>((resolve) => {
      const timer = setTimeout(() => {
        if (item.alive) item.pty.kill();
        resolve();
      }, 1800);
      item.pty.onExit(() => {
        clearTimeout(timer);
        resolve();
      });
    });
  }
  active(projectId: string) {
    return [...this.items.values()].some(
      (t) => t.projectId === projectId && t.alive,
    );
  }
  project(id: string) {
    return this.items.get(id)?.projectId;
  }
  async closeAll() {
    await Promise.allSettled(
      [...this.items.keys()].map((id) => this.close(id)),
    );
  }
}
