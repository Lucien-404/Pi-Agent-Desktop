import type { Snapshot } from "../packages/contracts";

export function agentStatus(snapshot?: Snapshot): {
  text: string;
  busy: boolean;
} {
  const status = (text: string, busy = false) => ({ text, busy });
  if (!snapshot) return status("尚未打开对话");
  if (snapshot.state === "stopping") return status("正在停止…", true);
  if (snapshot.state === "recovering") return status("等待恢复");
  if (snapshot.state === "failed" || snapshot.error)
    return status("执行失败，可重试");
  if (snapshot.state === "idle")
    return status(`待命中 · ${snapshot.tools.length} 个工具就绪`);
  const activity = snapshot.activity;
  const tools = activity?.tools ?? [];
  if (tools.length)
    return status(
      `正在调用 ${tools.slice(0, 3).join("、")}${tools.length > 3 ? ` 等 ${tools.length} 个工具` : ""}…`,
      true,
    );
  switch (activity?.phase) {
    case "thinking":
      return status("正在思考…", true);
    case "answering":
      return status("正在生成回复…", true);
    case "toolwait":
      return status("正在准备调用工具…", true);
    case "retrying":
      return status("正在重试…", true);
    case "compacting":
      return status("正在整理上下文…", true);
    case "continuing":
      return status(
        activity.lastTool
          ? `${activity.lastTool.name} ${activity.lastTool.ok ? "已完成" : "调用失败"} · 继续处理…`
          : "继续处理…",
        true,
      );
    default:
      return status("正在收尾…", true);
  }
}

/** Adapt the public RPC widget protocol; never display its raw JSON or ANSI. */
export function widgetLines(lines: string[]): string[] {
  return lines.slice(0, 100).flatMap((line) => {
    const prefix = "PI_SUBAGENT_ASYNC_JSON:";
    if (!line.startsWith(prefix)) return [line.slice(0, 2000)];
    try {
      if (line.length > 65536) return ["子任务状态过大，请查看扩展详情"];
      const packet = JSON.parse(line.slice(prefix.length));
      if (
        packet.kind !== "pi-subagents.async-status-snapshot" ||
        packet.version !== 1 ||
        !Array.isArray(packet.runs)
      )
        return ["子任务状态格式暂不支持"];
      const labels: Record<string, string> = {
        queued: "等待中",
        running: "运行中",
        complete: "已完成",
        failed: "失败",
        partial: "部分完成",
        paused: "已暂停",
        stopped: "已停止",
        rejected: "已拒绝",
      };
      return packet.runs
        .slice(0, 20)
        .filter((run: unknown) => run && typeof run === "object")
        .map(
          (run: {
            label?: unknown;
            state?: unknown;
            activity?: { currentTool?: unknown };
          }) => {
            const label =
              typeof run.label === "string"
                ? run.label.slice(0, 160)
                : "子任务";
            const state =
              typeof run.state === "string" && Object.hasOwn(labels, run.state)
                ? labels[run.state]
                : "状态未知";
            const tool =
              typeof run.activity?.currentTool === "string"
                ? ` · 正在调用 ${run.activity.currentTool.slice(0, 160)}`
                : "";
            return `${label} · ${state}${tool}`;
          },
        );
    } catch {
      return ["子任务状态暂不可用"];
    }
  });
}
