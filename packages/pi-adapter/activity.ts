import type { AgentSessionEvent } from "@earendil-works/pi-coding-agent";
import type { AgentActivity } from "../contracts";

/** Display state only. agent_end is not settled; tools may finish out of order. */
export class ActivityTracker {
  private tools = new Map<string, string>();
  private pendingResults = new Set<string>();
  private phase: AgentActivity["phase"] = "idle";

  snapshot(): AgentActivity {
    return {
      phase: this.tools.size ? "tools" : this.phase,
      tools: [...this.tools.values()].slice(0, 16),
      ...(this.pendingResults.size
        ? { pendingToolCallIds: [...this.pendingResults] }
        : {}),
    };
  }
  reset() {
    this.tools.clear();
    this.pendingResults.clear();
    this.phase = "idle";
  }
  update(event: AgentSessionEvent): boolean {
    const before = JSON.stringify(this.snapshot());
    switch (event.type) {
      case "agent_start":
        this.reset();
        this.phase = "reading";
        break;
      case "turn_start":
      case "compaction_end":
        this.phase = "reading";
        break;
      case "message_update": {
        const type = event.assistantMessageEvent.type;
        if (type.startsWith("thinking")) this.phase = "thinking";
        else if (type.startsWith("text")) this.phase = "answering";
        else if (type.startsWith("toolcall")) this.phase = "toolwait";
        break;
      }
      case "tool_execution_start":
        this.tools.set(event.toolCallId, event.toolName);
        if (!event.parentToolCallId) this.pendingResults.add(event.toolCallId);
        break;
      case "tool_execution_end":
        this.tools.delete(event.toolCallId);
        this.phase = "continuing";
        break;
      case "message_end":
        if (event.message.role === "toolResult")
          this.pendingResults.delete(event.message.toolCallId);
        if (event.message.role === "assistant" && this.phase === "reading")
          this.phase = "continuing";
        break;
      case "auto_retry_start":
        this.phase = "retrying";
        break;
      case "compaction_start":
        this.phase = "compacting";
        break;
      case "agent_settled":
        this.reset();
        break;
    }
    return JSON.stringify(this.snapshot()) !== before;
  }
}
