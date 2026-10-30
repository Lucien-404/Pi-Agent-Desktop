import { useEffect, useId, useState } from "react";
import {
  Cpu,
  CircuitBoard,
  MemoryStick,
  Activity,
  ChevronUp,
} from "lucide-react";
import type { Snapshot, SystemMetrics } from "../packages/contracts";
import { api } from "./state";
import { ContextUsage } from "./ContextUsage";

const percentage = (n: number | null | undefined) =>
  n == null ? "—" : `${n.toFixed(1)}%`;
const gib = (bytes: number) => (bytes / 1024 ** 3).toFixed(1);

export function Dashboard({ snapshot }: { snapshot?: Snapshot }) {
  const [expanded, setExpanded] = useState(false);
  const panelId = useId();
  const [metrics, setMetrics] = useState<SystemMetrics>();
  const [available, setAvailable] = useState(true);
  useEffect(() => {
    if (!expanded) return;
    let disposed = false;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      if (!document.hidden) {
        try {
          const next = await api.invoke<SystemMetrics>("runtime.metrics");
          if (!disposed) {
            setMetrics(next);
            setAvailable(true);
          }
        } catch {
          if (!disposed) {
            setMetrics(undefined);
            setAvailable(false);
          }
        }
      }
      if (!disposed) timer = setTimeout(() => void poll(), 2000);
    };
    void poll();
    return () => {
      disposed = true;
      clearTimeout(timer);
    };
  }, [expanded]);
  const output = snapshot?.outputMetrics;
  const speed = output?.tokensPerSecond;
  const gpu = metrics?.gpu;
  const gpuCurrent =
    gpu?.sampledAt != null && Date.now() - gpu.sampledAt < 15000;
  return (
    <section
      className={`dashboard${expanded ? " is-expanded" : " is-collapsed"}`}
      aria-label="运行仪表盘"
    >
      <button
        type="button"
        className="dashboard-toggle"
        aria-label={expanded ? "收起运行仪表盘" : "展开运行仪表盘"}
        aria-expanded={expanded}
        aria-controls={panelId}
        title={expanded ? "收起仪表盘" : "点击展开仪表盘"}
        onClick={() => setExpanded((value) => !value)}
      >
        {expanded ? (
          <span className="dashboard-heading">
            <span>运行仪表盘</span>
            <small>
              {available ? "本机资源" : "资源暂不可用"}
              <ChevronUp size={12} aria-hidden="true" />
            </small>
          </span>
        ) : (
          <ContextUsage usage={snapshot?.contextUsage} compact />
        )}
      </button>
      <div id={panelId} hidden={!expanded}>
        {expanded && (
          <>
            <div className="dashboard-resources">
              <div
                className="dashboard-metric"
                title="整机 CPU 占用；约每 2 秒采样"
              >
                <span>
                  <Cpu size={12} />
                  CPU
                </span>
                <strong>{percentage(metrics?.cpuPercent)}</strong>
              </div>
              <div
                className="dashboard-metric"
                title="整机 GPU 最繁忙引擎占用；约每 5 秒采样。无可用 Windows 计数器时显示 —"
              >
                <span>
                  <CircuitBoard size={12} />
                  GPU
                </span>
                <strong>{gpuCurrent ? percentage(gpu?.percent) : "—"}</strong>
              </div>
              <div
                className="dashboard-metric"
                title={
                  metrics
                    ? `物理内存：${metrics.memory.used.toLocaleString()} / ${metrics.memory.total.toLocaleString()} bytes`
                    : "整机物理内存占用"
                }
              >
                <span>
                  <MemoryStick size={12} />
                  内存
                </span>
                <strong>{percentage(metrics?.memory.percent)}</strong>
                <small>
                  {metrics
                    ? `${gib(metrics.memory.used)} / ${gib(metrics.memory.total)} GB`
                    : "等待采样"}
                </small>
              </div>
              <div
                className="dashboard-metric output-metric"
                title="当前对话本轮平均输出速度（含思考和工具参数），从首个输出分片计时，排除工具等待。Provider 未返回计量时按字符估算并标记 ≈；完成后用 Provider 输出 tokens 校正。少于 0.1 秒的输出不计算速度。"
              >
                <span>
                  <Activity size={12} />
                  输出速度
                </span>
                <strong>
                  {speed == null
                    ? "—"
                    : `${output?.estimated ? "≈" : ""}${speed.toFixed(1)}`}
                  <em> token/s</em>
                </strong>
                <small>
                  {output?.tokens
                    ? `${output.estimated ? "≈" : ""}${output.tokens.toLocaleString()} tokens · ${snapshot?.state === "idle" ? "上轮" : "本轮"}`
                    : "等待输出"}
                </small>
              </div>
            </div>
            <ContextUsage usage={snapshot?.contextUsage} />
          </>
        )}
      </div>
    </section>
  );
}
