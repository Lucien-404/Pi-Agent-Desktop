import { cpus, freemem, totalmem } from "node:os";
import { execFile, type ChildProcess } from "node:child_process";
import type { SystemMetrics } from "../../../packages/contracts";

type CpuTimes = { idle: number; total: number };
function cpuTimes(): CpuTimes {
  return cpus().reduce(
    (sum, cpu) => ({
      idle: sum.idle + cpu.times.idle,
      total: sum.total + Object.values(cpu.times).reduce((a, b) => a + b, 0),
    }),
    { idle: 0, total: 0 },
  );
}
export function cpuPercent(previous: CpuTimes, next: CpuTimes): number | null {
  const elapsed = next.total - previous.total;
  const idle = next.idle - previous.idle;
  return elapsed > 0 && idle >= 0 && idle <= elapsed
    ? Math.max(0, Math.min(100, 100 * (1 - idle / elapsed)))
    : null;
}

// Windows reports a counter for each process/physical engine. Aggregate matching
// engines across processes, then use the busiest engine (Task Manager's convention).
export function gpuPercent(rows: unknown): number | null {
  const engines = new Map<string, number>();
  for (const row of Array.isArray(rows) ? rows : [rows]) {
    if (!row || typeof row !== "object") continue;
    const { Name, UtilizationPercentage } = row;
    if (
      typeof Name !== "string" ||
      !/^pid_\d+_luid_/.test(Name) ||
      typeof UtilizationPercentage !== "number" ||
      !Number.isFinite(UtilizationPercentage) ||
      UtilizationPercentage < 0
    )
      continue;
    const key = Name.replace(/^pid_\d+_/, "");
    engines.set(key, (engines.get(key) ?? 0) + UtilizationPercentage);
  }
  return engines.size ? Math.min(100, Math.max(...engines.values())) : null;
}

export class ResourceMetrics {
  private previous = cpuTimes();
  private cached?: SystemMetrics;
  private gpu: SystemMetrics["gpu"] = { percent: null, sampledAt: null };
  private child?: ChildProcess;
  private nextGpuSample = 0;
  private disposed = false;

  sample(): SystemMetrics {
    const now = Date.now();
    if (this.cached && now - this.cached.sampledAt < 1000) return this.cached;
    const next = cpuTimes();
    const total = totalmem();
    const used = Math.max(0, total - freemem());
    this.cached = {
      sampledAt: now,
      cpuPercent: cpuPercent(this.previous, next),
      memory: { used, total, percent: total ? (used / total) * 100 : 0 },
      gpu: { ...this.gpu },
    };
    this.previous = next;
    if (
      process.platform === "win32" &&
      !this.disposed &&
      !this.child &&
      now >= this.nextGpuSample
    ) {
      this.nextGpuSample = now + 5000;
      this.child = execFile(
        "powershell.exe",
        [
          "-NoLogo",
          "-NoProfile",
          "-NonInteractive",
          "-Command",
          "$ErrorActionPreference='Stop'; @(Get-CimInstance -ClassName Win32_PerfFormattedData_GPUPerformanceCounters_GPUEngine | Select-Object Name,UtilizationPercentage) | ConvertTo-Json -Compress",
        ],
        { windowsHide: true, timeout: 8000, maxBuffer: 2 * 1024 * 1024 },
        (error, stdout) => {
          this.child = undefined;
          if (this.disposed) return;
          let percent: number | null = null;
          if (!error) {
            try {
              percent = gpuPercent(JSON.parse(stdout));
            } catch {
              /* unavailable counter */
            }
          }
          this.gpu = { percent, sampledAt: Date.now() };
          if (percent === null) this.nextGpuSample = Date.now() + 10000;
        },
      );
    }
    return this.cached;
  }
  dispose() {
    this.disposed = true;
    this.child?.kill();
    this.child = undefined;
  }
}
