import { utilityProcess, type UtilityProcess } from "electron";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import {
  AppError,
  type DesktopEvent,
  type Snapshot,
  type AppErrorDTO,
} from "../../../packages/contracts";
import type {
  SessionConfig,
  AdapterEvent,
} from "../../../packages/pi-adapter/session";

export class HostClient {
  private child: UtilityProcess;
  private pending = new Map<
    string,
    {
      resolve: (value: unknown) => void;
      reject: (e: Error) => void;
      timer: ReturnType<typeof setTimeout>;
    }
  >();
  private disposed = false;
  private exited = false;
  private exitPromise: Promise<void>;
  snapshot?: Snapshot;
  constructor(
    private conversationId: string,
    private projectId: string,
    agentDir: string,
    private emit: (event: DesktopEvent) => void,
    private onExit: () => void,
  ) {
    this.child = utilityProcess.fork(join(import.meta.dirname, "host.js"), [], {
      stdio: "pipe",
      serviceName: "Pi Agent Host",
      // Pi's search tools resolve their binary directory during SDK import.
      env: { ...process.env, PI_CODING_AGENT_DIR: agentDir },
    });
    this.child.stdout?.on("data", () => {});
    this.exitPromise = new Promise((resolve) =>
      this.child.once("exit", () => resolve()),
    );
    this.child.stderr?.on("data", () => {});
    this.child.on("message", (message: unknown) => {
      const data = message as {
        id?: string;
        ok?: boolean;
        result?: unknown;
        error?: AppErrorDTO;
        event?: AdapterEvent;
      };
      if (data.event) {
        const e = data.event;
        if (e.type === "snapshot") this.snapshot = e.payload as Snapshot;
        const type: DesktopEvent["type"] =
          e.type === "outputMetrics"
            ? "outputMetrics"
            : e.type === "snapshot"
              ? "snapshot"
              : e.type === "widget"
                ? "widget"
                : e.type === "agentStatus"
                  ? "agentStatus"
                  : e.type === "stream"
                    ? "stream"
                    : e.type === "ui"
                      ? "ui"
                      : e.type === "error"
                        ? "error"
                        : e.type === "notice"
                          ? "notice"
                          : "stream";
        this.emit({
          protocolVersion: 1,
          type,
          conversationId: this.conversationId,
          projectId: this.projectId,
          hostGeneration: e.generation,
          sequence: e.sequence,
          revision: e.revision,
          payload: e.payload,
        });
        return;
      }
      const p = data.id && this.pending.get(data.id);
      if (!p) return;
      clearTimeout(p.timer);
      this.pending.delete(data.id!);
      if (data.ok) p.resolve(data.result);
      else
        p.reject(
          new AppError(
            data.error?.code ?? "HOST_EXITED",
            data.error?.message ?? "Pi Host 错误",
          ),
        );
    });
    this.child.on("exit", (code) => {
      this.exited = true;
      for (const p of this.pending.values()) {
        clearTimeout(p.timer);
        p.reject(new AppError("HOST_EXITED", `Pi 进程已退出（${code}）`));
      }
      this.pending.clear();
      if (!this.disposed)
        this.emit({
          protocolVersion: 1,
          type: "error",
          conversationId: this.conversationId,
          payload: {
            code: "HOST_EXITED",
            message: "Pi Host 已退出，可重新打开对话恢复。",
            retryable: true,
          },
        });
      this.onExit();
    });
  }
  call<T = unknown>(
    method: string,
    params: Record<string, unknown> = {},
    timeout = 120000,
  ): Promise<T> {
    if (this.disposed)
      return Promise.reject(new AppError("HOST_EXITED", "Host 已关闭"));
    const id = randomUUID();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(
          new AppError(
            "HOST_TIMEOUT",
            "操作仍可能执行，请刷新状态，不要重复提交。",
          ),
        );
      }, timeout);
      this.pending.set(id, { resolve: (v) => resolve(v as T), reject, timer });
      this.child.postMessage({ id, method, params });
    });
  }
  async initialize(config: SessionConfig) {
    this.snapshot = await this.call<Snapshot>("initialize", config);
    return this.snapshot;
  }
  async refresh() {
    this.snapshot = await this.call<Snapshot>("snapshot");
    return this.snapshot;
  }
  async close() {
    if (this.exited) {
      this.disposed = true;
      return;
    }
    if (this.disposed) return this.exitPromise;
    await this.call("dispose", {}, 15000).catch(() => {});
    this.disposed = true;
    this.child.kill();
    await this.exitPromise;
  }
}
