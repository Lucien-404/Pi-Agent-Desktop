import { test } from "vitest";
import assert from "node:assert/strict";
import type { AgentSessionEvent } from "@earendil-works/pi-coding-agent";
import type { Snapshot } from "../../packages/contracts";
import { ActivityTracker } from "../../packages/pi-adapter/activity";
import { agentStatus, widgetLines } from "../../src/agent-status";

test("parallel tools, text and thinking retain truthful activity until SDK settled", () => {
  const tracker = new ActivityTracker();
  const event = (data: object) => tracker.update(data as AgentSessionEvent);
  const label = () =>
    agentStatus({
      state: "running",
      activity: tracker.snapshot(),
      tools: [],
    } as unknown as Snapshot).text;
  event({ type: "agent_start" });
  assert.equal(label(), "正在读取");
  event({ type: "turn_start" });
  event({ type: "message_start", message: { role: "assistant" } });
  assert.equal(label(), "正在读取");
  event({
    type: "message_update",
    assistantMessageEvent: { type: "thinking_delta" },
  });
  assert.equal(label(), "正在思考…");
  event({
    type: "message_update",
    assistantMessageEvent: { type: "text_delta" },
  });
  assert.equal(label(), "正在生成回复…");
  event({
    type: "message_update",
    assistantMessageEvent: { type: "toolcall_delta" },
  });
  assert.equal(label(), "正在准备调用工具…");
  event({ type: "tool_execution_start", toolCallId: "one", toolName: "read" });
  assert.deepEqual(tracker.snapshot().pendingToolCallIds, ["one"]);
  event({ type: "tool_execution_update", toolCallId: "one", toolName: "read" });
  assert.deepEqual(tracker.snapshot().pendingToolCallIds, ["one"]);
  event({
    type: "tool_execution_start",
    toolCallId: "two",
    toolName: "bash",
    parentToolCallId: "one",
  });
  event({
    type: "tool_execution_end",
    toolCallId: "one",
    toolName: "read",
    isError: false,
  });
  assert.equal(label(), "正在调用 bash…");
  assert.deepEqual(tracker.snapshot().pendingToolCallIds, ["one"]);
  event({
    type: "message_end",
    message: { role: "toolResult", toolCallId: "one" },
  });
  assert.equal(tracker.snapshot().pendingToolCallIds, undefined);
  event({
    type: "tool_execution_end",
    toolCallId: "two",
    toolName: "bash",
    isError: true,
  });
  assert.equal(label(), "继续处理…");
  event({ type: "turn_start" });
  assert.equal(label(), "正在读取");
  event({ type: "agent_end" });
  assert.notEqual(tracker.snapshot().phase, "idle");
  event({ type: "agent_settled" });
  assert.deepEqual(tracker.snapshot(), { phase: "idle", tools: [] });
  assert.equal(label(), "正在收尾…");
});

test("idle/stopping/recovery and error override stale tool displays", () => {
  const base = {
    state: "idle",
    tools: ["read"],
    activity: { phase: "tools", tools: ["bash"] },
  } as unknown as Snapshot;
  assert.deepEqual(agentStatus(base), {
    text: "待命中 · 1 个工具就绪",
    busy: false,
  });
  assert.equal(agentStatus({ ...base, state: "stopping" }).text, "正在停止…");
  assert.equal(agentStatus({ ...base, state: "recovering" }).text, "等待恢复");
  assert.equal(
    agentStatus({
      ...base,
      error: { code: "x", message: "failure", retryable: true },
    }).text,
    "执行失败，可重试",
  );
});

test("RPC subagent widgets show bounded descriptions and reject malformed protocol data", () => {
  const encode = (data: unknown) =>
    "PI_SUBAGENT_ASYNC_JSON:" + JSON.stringify(data);
  const packet = {
    kind: "pi-subagents.async-status-snapshot",
    version: 1,
    runs: [
      {
        label: "reviewer",
        state: "running",
        activity: { currentTool: "read" },
      },
    ],
  };
  assert.deepEqual(widgetLines([encode(packet)]), [
    "reviewer · 运行中 · 正在调用 read",
  ]);
  assert.equal(
    widgetLines([encode({ ...packet, version: 99 })])[0],
    "子任务状态格式暂不支持",
  );
  assert.equal(
    widgetLines(["PI_SUBAGENT_ASYNC_JSON:{bad"])[0],
    "子任务状态暂不可用",
  );
  assert.equal(widgetLines(["ordinary text"])[0], "ordinary text");
  assert.equal(
    widgetLines([encode({ ...packet, runs: Array(100).fill(packet.runs[0]) })])
      .length,
    20,
  );
});
