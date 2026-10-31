import { spawn } from "node:child_process";
import { mkdtemp, readFile, writeFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import assert from "node:assert/strict";
const root = await mkdtemp(join(tmpdir(), "Pi 桌面 安装验证 "));
const exe =
  process.argv[2] || resolve("release/win-unpacked/Pi Agent Desktop.exe");
const child = spawn(exe, ["--runtime-probe"], {
  env: { ...process.env, PI_DESKTOP_PROBE_ROOT: root },
  windowsHide: true,
  stdio: ["ignore", "pipe", "pipe"],
});
let logs = "";
child.stdout.on("data", (d) => (logs += d));
child.stderr.on("data", (d) => (logs += d));
const exit = await new Promise((resolve, reject) => {
  const timer = setTimeout(() => {
    child.kill();
    reject(new Error("Packaged probe timeout: " + logs));
  }, 60000);
  child.on("error", reject);
  child.on("exit", (code) => {
    clearTimeout(timer);
    resolve(code);
  });
});
assert.equal(exit, 0, logs);
const report = JSON.parse(await readFile(join(root, "m0-result.json"), "utf8"));
assert.equal(report.pty, true);
assert.equal(report.host.ok, true);
assert.equal(report.sqlite[0].value, "SQLITE_OK");
assert(report.host.result.events.includes("agent_settled"));
assert(
  JSON.stringify(report.host.result.messages).includes("REAL_TOOL_RESULT"),
);
await mkdir("docs/evidence", { recursive: true });
await writeFile(
  process.env.PI_DESKTOP_REPORT ?? "docs/evidence/packaged-runtime.json",
  JSON.stringify({ exe, root, ...report }, null, 2),
);
console.log(
  "PASS packaged Electron / SQLite / actual PowerShell PTY / utilityProcess Pi SDK / tool result / settled",
  { exe, root, electron: report.electron, node: report.node },
);
