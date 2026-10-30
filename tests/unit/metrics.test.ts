import { test } from "vitest";
import assert from "node:assert/strict";
import type { AgentSessionEvent } from "@earendil-works/pi-coding-agent";
import {
  cpuPercent,
  gpuPercent,
  ResourceMetrics,
} from "../../electron/main/services/metrics";
import { OutputTracker } from "../../packages/pi-adapter/output-metrics";

test("system resource counters use deltas and aggregate matching GPU engines across processes", () => {
  assert.equal(
    cpuPercent({ idle: 100, total: 200 }, { idle: 120, total: 300 }),
    80,
  );
  assert.equal(
    cpuPercent({ idle: 100, total: 200 }, { idle: 100, total: 200 }),
    null,
  );
  assert.equal(
    cpuPercent({ idle: 100, total: 200 }, { idle: 99, total: 300 }),
    null,
  );
  assert.equal(
    gpuPercent([
      {
        Name: "pid_1_luid_0x0_0x1_phys_0_eng_0_engtype_3D",
        UtilizationPercentage: 20,
      },
      {
        Name: "pid_2_luid_0x0_0x1_phys_0_eng_0_engtype_3D",
        UtilizationPercentage: 30,
      },
      {
        Name: "pid_3_luid_0x0_0x1_phys_0_eng_1_engtype_Copy",
        UtilizationPercentage: 40,
      },
      {
        Name: "pid_4_luid_0x0_0x2_phys_0_eng_0_engtype_3D",
        UtilizationPercentage: 45,
      },
    ]),
    50,
  );
  assert.equal(gpuPercent([]), null);
  assert.equal(gpuPercent([{ Name: "bad", UtilizationPercentage: 0 }]), null);
  assert.equal(
    gpuPercent({
      Name: "pid_1_luid_0x0_0x1_phys_0_eng_0_engtype_3D",
      UtilizationPercentage: 0,
    }),
    0,
  );
  const metrics = new ResourceMetrics();
  // Disposal forbids native GPU process creation while memory/CPU remain readable.
  metrics.dispose();
  const sample = metrics.sample();
  assert(
    sample.memory.total > 0 &&
      sample.memory.percent >= 0 &&
      sample.memory.percent <= 100,
  );
  assert.equal(metrics.sample(), sample);
});

test("output rate uses native usage, excludes tool waits, resets per run and labels live estimates", () => {
  let now = 0;
  const tracker = new OutputTracker(() => now);
  const event = (data: object) => tracker.update(data as AgentSessionEvent);
  event({ type: "agent_start" });
  now = 3000; // request latency is excluded
  event({
    type: "message_update",
    message: {
      role: "assistant",
      content: [{ type: "text", text: "12345678" }],
    },
  });
  now = 4000;
  assert.equal(tracker.snapshot().tokensPerSecond, 2);
  assert.equal(tracker.snapshot().estimated, true);
  event({
    type: "message_end",
    message: { role: "assistant", content: "12345678", usage: { output: 10 } },
  });
  now = 14000; // tool wait is excluded
  event({
    type: "message_update",
    message: { role: "assistant", content: "next" },
  });
  now = 15000;
  event({
    type: "message_end",
    message: { role: "assistant", content: "next", usage: { output: 20 } },
  });
  event({ type: "agent_settled" });
  assert.deepEqual(tracker.snapshot(), {
    tokens: 30,
    tokensPerSecond: 15,
    estimated: false,
    generating: false,
  });
  now = 30000;
  assert.equal(tracker.snapshot().tokensPerSecond, 15);
  event({ type: "agent_start" });
  assert.equal(tracker.snapshot().tokens, 0);
  assert.equal(tracker.snapshot().tokensPerSecond, null);
  event({
    type: "message_update",
    message: {
      role: "assistant",
      content: "interrupted output",
      usage: { output: 100 },
    },
  });
  now += 1000;
  event({
    type: "message_end",
    message: {
      role: "assistant",
      content: "interrupted output",
      stopReason: "aborted",
      usage: { output: 100 },
    },
  });
  event({ type: "agent_settled" });
  assert.equal(tracker.snapshot().estimated, true);
  assert.equal(tracker.snapshot().generating, false);
  assert.equal(tracker.snapshot().tokensPerSecond, 5);
});
