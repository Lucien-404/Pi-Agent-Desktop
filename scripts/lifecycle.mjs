import { _electron as electron } from "playwright";
import { mkdtemp, mkdir, writeFile, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import assert from "node:assert/strict";
const root = await mkdtemp(join(tmpdir(), "Pi lifecycle ")),
  cwd = join(root, "project"),
  agent = join(root, "agent");
await mkdir(cwd);
await mkdir(agent);
const app = await electron.launch({
  args: [resolve(".")],
  env: {
    ...process.env,
    PI_DESKTOP_DATA_DIR: join(root, "data"),
    PI_DESKTOP_AGENT_DIR: agent,
    PI_DESKTOP_OFFLINE: "1",
    PI_DESKTOP_TEST_NO_DIALOG: "1",
  },
});
let result,
  owned = [];
try {
  const page = await app.firstWindow();
  await page.waitForFunction(() => !!window.desktop);
  const call = (method, params = {}) =>
    page.evaluate(
      ({ method, params }) => window.desktop.invoke(method, params),
      { method, params },
    );
  const p = await call("projects.add", { path: cwd });
  let c;
  for (let i = 0; i < 8; i++)
    c = (
      await call("conversations.create", {
        projectId: p.id,
        title: "Lifecycle " + i,
      })
    ).conversation;
  const all = await app.evaluate(({ app }) => app.getAppMetrics());
  console.log(
    JSON.stringify(
      all.map((m) => ({
        pid: m.pid,
        name: m.name,
        serviceName: m.serviceName,
        type: m.type,
        memory: m.memory.workingSetSize,
      })),
      null,
      2,
    ),
  );
  const hosts = all.filter(
    (m) => m.name === "Pi Agent Host" || m.serviceName === "Pi Agent Host",
  );
  assert(hosts.length > 0 && hosts.length <= 4, "Host cap");
  const before = await call("conversations.open", { conversationId: c.id });
  await app.evaluate(
    (_e, pids) => {
      for (const pid of pids) process.kill(pid);
    },
    hosts.map((m) => m.pid),
  );
  await new Promise((r) => setTimeout(r, 300));
  const after = await call("conversations.open", { conversationId: c.id });
  assert(after.revision > before.revision);
  assert.notEqual(after.generation, before.generation);
  await assert.rejects(
    call("profiles.activate", {
      conversationId: c.id,
      name: null,
      expectedRevision: before.revision,
    }),
    /对话已变化/,
  );
  const terminal = await call("terminals.create", { projectId: p.id });
  const pidPath = join(root, "shell-pid");
  await call("terminals.write", {
    terminalId: terminal.id,
    text: `$PID | Set-Content -LiteralPath '${pidPath.replace(/'/g, "''")}'\r`,
  });
  let shellPid;
  for (let i = 0; i < 100; i++) {
    try {
      shellPid = Number((await readFile(pidPath, "utf8")).trim());
      if (shellPid) break;
    } catch {}
    await new Promise((r) => setTimeout(r, 100));
  }
  assert(shellPid, "real PowerShell PID");
  owned = await app.evaluate(({ app }) =>
    app
      .getAppMetrics()
      .filter((m) => m.name === "Pi Agent Host")
      .map((m) => m.pid),
  );
  owned.push(shellPid);
  result = {
    root,
    conversations: 8,
    idleHostCap: 4,
    observedHosts: hosts.length,
    workingSetKB: hosts.map((m) => m.memory.workingSetSize),
    crashResume: true,
    staleRevisionRejected: true,
  };
} finally {
  await app.close();
}
const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};
for (let i = 0; i < 50 && owned.some(alive); i++)
  await new Promise((r) => setTimeout(r, 100));
assert(!owned.some(alive), "owned Hosts and PowerShell exit with app");
await writeFile(
  "docs/evidence/lifecycle.json",
  JSON.stringify({ ...result, shutdownHostsAndPtyExited: true }, null, 2),
);
console.log(
  "PASS Host cap / crash resume / stale revisions / owned Host+PTY shutdown",
);
