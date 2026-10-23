import { _electron as electron } from "playwright";
import { mkdtemp, mkdir, writeFile, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import assert from "node:assert/strict";
const root = await mkdtemp(join(tmpdir(), "Pi 恢复 验证 ")),
  cwd = join(root, "repo"),
  agent = join(root, "agent"),
  data = join(root, "data");
await mkdir(cwd);
await mkdir(agent);
await writeFile(join(cwd, "version.txt"), "zero");
let app, page, child;
const launch = async () => {
  app = await electron.launch({
    args: [resolve(".")],
    env: {
      ...process.env,
      PI_DESKTOP_TEST_NO_DIALOG: "1",
      PI_DESKTOP_DATA_DIR: data,
      PI_DESKTOP_AGENT_DIR: agent,
      PI_DESKTOP_OFFLINE: "1",
    },
  });
  child = app.process();
  page = await app.firstWindow();
  await page.waitForFunction(() => !!window.desktop);
};
const call = (method, params = {}) =>
  page.evaluate(({ method, params }) => window.desktop.invoke(method, params), {
    method,
    params,
  });
const settled = async (id) => {
  for (let i = 0; i < 200; i++) {
    const s = await call("host.snapshot", { conversationId: id });
    if (s.state === "idle") return s;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error("settled timeout");
};
const phases = [
  "backup_durable",
  "files_switched",
  "session_switched",
  "metadata_committed",
];
const results = [];
try {
  await launch();
  const p = await call("projects.add", { path: cwd, trusted: true }),
    c = (await call("conversations.create", { projectId: p.id })).conversation;
  await call("git.enable", { conversationId: c.id, initialize: true });
  await call("chat.send", {
    conversationId: c.id,
    text: "/offline-write version.txt ONE",
  });
  const first = await settled(c.id),
    target = first.leafId;
  await call("chat.send", {
    conversationId: c.id,
    text: "/offline-write version.txt TWO",
  });
  await settled(c.id);
  for (const phase of phases) {
    const source = await call("host.snapshot", { conversationId: c.id });
    const preview = await call("git.preview", {
      conversationId: c.id,
      entryId: target,
    });
    await app.evaluate((_e, phase) => {
      process.env.PI_DESKTOP_CRASH_PHASE = phase;
    }, phase);
    await assert.rejects(
      call("git.restore", {
        conversationId: c.id,
        entryId: target,
        expectedRevision: source.revision,
        diskRevision: preview.diskRevision,
      }),
    );
    const exitCode = await new Promise((resolve, reject) => {
      const process = child;
      if (process.exitCode !== null || process.signalCode !== null)
        return resolve(process.exitCode ?? process.signalCode);
      const timer = setTimeout(
        () => reject(new Error("Did not crash at " + phase)),
        10000,
      );
      process.once("exit", (code) => {
        clearTimeout(timer);
        resolve(code);
      });
    });
    assert.notEqual(exitCode, 0);
    // SIGKILL can finish before Playwright observes the close request. Do not
    // wait for a second exit/close from an already-terminated test process.
    if (child.exitCode === null && child.signalCode === null)
      await app.close().catch(() => {});
    await launch();
    const journals = await call("recovery.list");
    assert.equal(journals.length, 1);
    assert.equal(journals[0].phase, phase);
    const beforeBlocked = await readFile(join(cwd, "version.txt"), "utf8");
    await call("files.buffer", {
      projectId: p.id,
      path: "version.txt",
      dirty: true,
      content: "UNSAVED_EDITOR_CONTENT",
    });
    await assert.rejects(
      call("chat.send", { conversationId: c.id, text: "MUST_BLOCK" }),
      /未保存/,
    );
    assert.equal(
      await readFile(join(cwd, "version.txt"), "utf8"),
      beforeBlocked,
    );
    assert.equal((await call("recovery.list")).length, 1);
    await call("files.buffer", {
      projectId: p.id,
      path: "version.txt",
      dirty: false,
    });
    await call("conversations.open", { conversationId: c.id });
    assert.equal(await readFile(join(cwd, "version.txt"), "utf8"), "TWO");
    assert.equal((await call("recovery.list")).length, 0);
    await call("recovery.compensate", { operationId: journals[0].id });
    const recovered = await call("host.snapshot", { conversationId: c.id });
    assert(recovered.messages.some((m) => JSON.stringify(m).includes("TWO")));
    results.push(phase);
    console.log(
      "PASS crash/restart/dirty-buffer protection/automatic compensation/idempotence",
      phase,
    );
  }
  await mkdir("docs/evidence", { recursive: true });
  await writeFile(
    "docs/evidence/recovery.json",
    JSON.stringify({ root, phases: results }, null, 2),
  );
} finally {
  if (app && child.exitCode === null && child.signalCode === null)
    await app.close().catch(() => {});
}
