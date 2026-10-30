import { realpathSync } from "node:fs";
import { AppError } from "../../../packages/contracts";
export const canonicalPath = (path: string) => {
  const resolved = realpathSync.native(path);
  return process.platform === "win32" ? resolved.toLowerCase() : resolved;
};
export class Coordinator {
  private active = new Map<
    string,
    { operation: string; terminalAllowed: boolean }
  >();
  acquire(path: string, operation: string, terminalAllowed = false) {
    const key = canonicalPath(path);
    if (this.active.has(key))
      throw new AppError(
        "PROJECT_BUSY",
        `同一目录已有任务：${this.active.get(key)!.operation}`,
      );
    this.active.set(key, { operation, terminalAllowed });
    let released = false;
    return () => {
      if (!released) {
        released = true;
        this.active.delete(key);
      }
    };
  }
  busy(path: string) {
    return this.active.get(canonicalPath(path))?.operation;
  }
  allowsTerminal(path: string) {
    return this.active.get(canonicalPath(path))?.terminalAllowed === true;
  }
  async run<T>(path: string, operation: string, fn: () => Promise<T>) {
    const release = this.acquire(path, operation);
    try {
      return await fn();
    } finally {
      release();
    }
  }
}
