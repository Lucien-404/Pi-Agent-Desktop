import { test, vi } from "vitest";
import assert from "node:assert/strict";
import { IdaStatusWidget } from "../../packages/pi-adapter/status-widget";

test("IDA status mounts once, updates via requestRender, strips ANSI and disposes", () => {
  vi.useFakeTimers();
  try {
    const output: (string[] | undefined)[] = [];
    let state = "starting…",
      redraw = () => {},
      disposed = 0;
    const widget = new IdaStatusWidget(
      (lines) => output.push(lines),
      () => assert.fail("unexpected fallback"),
    );
    widget.mount((tui, theme) => {
      redraw = () => tui.requestRender();
      return {
        invalidate() {},
        render: () => [
          theme.fg("accent", theme.bold("Hex-Rays IDA MCP")),
          `\u001b[32m${state}\u001b[0m`,
        ],
        dispose: () => {
          disposed++;
        },
      };
    });
    assert.deepEqual(output.at(-1), ["Hex-Rays IDA MCP", "starting…"]);
    state = "ready";
    redraw();
    redraw();
    vi.advanceTimersByTime(34);
    assert.equal(output.length, 2);
    assert.deepEqual(output.at(-1), ["Hex-Rays IDA MCP", "ready"]);
    redraw();
    widget.dispose();
    redraw();
    vi.advanceTimersByTime(100);
    assert.equal(disposed, 1);
    assert.equal(output.length, 2);
  } finally {
    vi.useRealTimers();
  }
});

test("IDA status bounds text and recovers from factory/render/cleanup errors", () => {
  const output: (string[] | undefined)[] = [];
  let failures = 0;
  const widget = new IdaStatusWidget(
    (lines) => output.push(lines),
    () => {
      failures++;
    },
  );
  widget.mount(() => ({
    invalidate() {},
    render: () => Array(150).fill("x".repeat(2000)),
  }));
  assert.equal(output.at(-1)?.length, 100);
  assert.equal(output.at(-1)?.join("").length, 65536);
  widget.mount(() => {
    throw new Error("unsupported");
  });
  assert.equal(failures, 1);
  assert.equal(output.at(-1), undefined);
  widget.mount(() => ({
    invalidate() {},
    render() {
      throw new Error("render");
    },
    dispose() {
      throw new Error("cleanup");
    },
  }));
  assert.equal(failures, 2);
  widget.mount(() => ({ invalidate() {}, render: () => ["recovered"] }));
  assert.deepEqual(output.at(-1), ["recovered"]);
  widget.dispose();
});
