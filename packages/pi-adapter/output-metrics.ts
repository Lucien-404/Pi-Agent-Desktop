import type { AgentSessionEvent } from "@earendil-works/pi-coding-agent";
import type { Message, OutputMetrics } from "../contracts";

/** Per-run display statistics; never persisted as transcript or billing data. */
export class OutputTracker {
  private tokens = 0;
  private duration = 0;
  private estimated = false;
  private current?: { start: number; tokens: number; estimated: boolean };
  private active = false;
  constructor(private now = () => performance.now()) {}

  update(event: AgentSessionEvent) {
    const now = this.now();
    if (event.type === "agent_start") {
      this.tokens = this.duration = 0;
      this.estimated = false;
      this.current = undefined;
      this.active = true;
    }
    if (
      (event.type === "message_update" || event.type === "message_end") &&
      event.message.role === "assistant"
    ) {
      const message = event.message as Message;
      const output = message.usage?.output;
      const exact =
        event.type === "message_end" &&
        message.stopReason !== "aborted" &&
        message.stopReason !== "error" &&
        typeof output === "number" &&
        Number.isFinite(output) &&
        output > 0;
      const chars =
        typeof message.content === "string"
          ? message.content.length
          : (message.content ?? []).reduce(
              (n, block) =>
                n +
                (block.text?.length ??
                  block.thinking?.length ??
                  (block.type === "toolCall"
                    ? JSON.stringify(block.arguments ?? {}).length
                    : 0)),
              0,
            );
      const tokens = exact ? output : Math.ceil(chars / 4);
      if (tokens > 0) {
        this.current ??= { start: now, tokens: 0, estimated: !exact };
        this.current.tokens = tokens;
        this.current.estimated = !exact;
      }
      if (event.type === "message_end" && this.current) this.finish(now);
    }
    if (event.type === "agent_settled") {
      if (this.current) this.finish(now);
      this.active = false;
    }
  }
  private finish(now: number) {
    this.tokens += this.current!.tokens;
    this.duration += Math.max(0, now - this.current!.start);
    this.estimated ||= this.current!.estimated;
    this.current = undefined;
  }
  snapshot(): OutputMetrics {
    const tokens = this.tokens + (this.current?.tokens ?? 0);
    const duration =
      this.duration +
      (this.current ? Math.max(0, this.now() - this.current.start) : 0);
    return {
      tokens,
      tokensPerSecond:
        tokens > 0 && duration >= 100 ? tokens / (duration / 1000) : null,
      estimated: this.estimated || (this.current?.estimated ?? false),
      generating: this.active && !!this.current,
    };
  }
}
