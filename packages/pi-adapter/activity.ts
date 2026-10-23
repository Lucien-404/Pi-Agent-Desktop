import type { AgentSessionEvent } from "@earendil-works/pi-coding-agent";
import type { AgentActivity } from "../contracts";

/** Display state only. agent_end is not settled; tools may finish out of order. */
export class ActivityTracker {
  private tools = new Map<string, string>();
  private phase: AgentActivity["phase"] = "idle";
  private lastTool?: AgentActivity["lastTool"];

  snapshot(): AgentActivity {
    return {
      phase: this.tools.size ? "tools" : this.phase,
      tools: [...this.tools.values()].slice(0, 16),
      ...(this.lastTool ? { lastTool: { ...this.lastTool } } : {}),
    };
  }
  reset() {
    this.tools.clear();
    this.phase = "idle";
    this.lastTool = undefined;
  }
  update(event: AgentSessionEvent): boolean {
    const before = JSON.stringify(this.snapshot());
    switch (event.type) {
      case "agent_start":
        this.reset();
        this.phase = "thinking";
        break;
      case "message_start":
        if (event.message.role === "assistant") {
          this.phase = "thinking";
          this.lastTool = undefined;
        }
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
        this.lastTool = undefined;
        break;
      case "tool_execution_end":
        this.tools.delete(event.toolCallId);
        this.lastTool = { name: event.toolName, ok: !event.isError };
        this.phase = "continuing";
        break;
      case "auto_retry_start":
        this.phase = "retrying";
        break;
      case "compaction_start":
        this.phase = "compacting";
        break;
      case "compaction_end":
        this.phase = "thinking";
        break;
      case "agent_settled":
        this.reset();
        break;
    }
    return JSON.stringify(this.snapshot()) !== before;
  }
}
