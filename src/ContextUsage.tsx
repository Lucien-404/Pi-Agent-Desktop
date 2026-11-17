import type { Snapshot } from "../packages/contracts";

export function ContextUsage({
  usage,
  compact = false,
  showNumbers = !compact,
}: {
  usage: Snapshot["contextUsage"];
  compact?: boolean;
  showNumbers?: boolean;
}) {
  const Container = compact ? "span" : "div";
  const limit = usage && usage.contextWindow > 0 ? usage.contextWindow : null;
  const tokens = usage?.tokens ?? null;
  const percent = limit && tokens !== null ? (tokens / limit) * 100 : null;
  const description =
    limit === null
      ? "当前模型未提供上下文窗口大小"
      : `Pi 上下文估算：${tokens === null ? "待计算" : tokens.toLocaleString()} / ${limit.toLocaleString()} tokens${percent === null ? "；等待下一次模型响应" : `（${percent.toFixed(1)}%）`}。根据当前模型窗口计算，最终请求可能受 Agent 过滤影响。`;
  return (
    <Container
      className={`context-usage${compact ? " is-compact" : ""}${percent !== null && percent >= 90 ? " near-limit" : ""}`}
      title={description}
    >
      {!compact && <span className="context-caption">上下文</span>}
      <progress
        aria-label="模型上下文利用率"
        aria-valuetext={description}
        max={100}
        value={
          percent === null ? undefined : Math.min(100, Math.max(0, percent))
        }
      />
      {showNumbers && (
        <span className="context-numbers">
          {tokens === null ? "待计算" : Math.round(tokens).toLocaleString()} /{" "}
          {limit === null ? "未知" : limit.toLocaleString()} tokens
        </span>
      )}
      <span className="context-percent">
        {percent === null ? "—" : `${percent.toFixed(1)}%`}
      </span>
    </Container>
  );
}
