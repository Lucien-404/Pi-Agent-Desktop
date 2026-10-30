import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { Coordinator } from "../../electron/main/services/coordinator";

test("directory tasks stay exclusive while terminal eligibility does not release the lease", () => {
  const cwd = mkdtempSync(join(tmpdir(), "pi-coordinate-"));
  const other = mkdtempSync(join(tmpdir(), "pi-coordinate-other-"));
  const coordinator = new Coordinator();
  const first = coordinator.acquire(cwd, "Agent", true);
  expect(coordinator.allowsTerminal(cwd)).toBe(true);
  expect(() => coordinator.acquire(cwd, "another Agent", true)).toThrow(
    "同一目录",
  );
  expect(() => coordinator.acquire(cwd, "restore")).toThrow("同一目录");
  const parallel = coordinator.acquire(other, "Other Agent", true);
  first();
  first();
  const exclusive = coordinator.acquire(cwd, "restore");
  expect(coordinator.allowsTerminal(cwd)).toBe(false);
  expect(() => coordinator.acquire(cwd, "Agent", true)).toThrow("同一目录");
  expect(coordinator.busy(other)).toBe("Other Agent");
  exclusive();
  parallel();
  expect(coordinator.busy(cwd)).toBeUndefined();
});
