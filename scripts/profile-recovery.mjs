import { _electron as electron } from "playwright";
import { mkdtemp, mkdir, writeFile, readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import assert from "node:assert/strict";
const root = await mkdtemp(join(tmpdir(), "Pi 空会话 恢复 "));
const data = join(root, "data"),
  agent = join(root, "agent"),
  cwd = join(root, "project");
await mkdir(agent);
await mkdir(join(cwd, ".pi/profiles"), { recursive: true });
for (const name of ["A", "B", "Broken"])
  await writeFile(
    join(cwd, ".pi/profiles", name + ".md"),
    `---\nname: ${name}\ndescription: test\nhistory: private\ntools: []\nskills: []\nextensions: ${name === "Broken" ? "[unavailable]" : "[]"}\nmcp: []\n---\nIDENTITY_${name}`,
  );
const launch = () =>
  electron.launch({
    ...(process.env.PI_DESKTOP_EXE
      ? { executablePath: process.env.PI_DESKTOP_EXE }
      : {}),
    args: process.env.PI_DESKTOP_EXE ? [] : [resolve(".")],
    env: {
      ...process.env,
      PI_DESKTOP_DATA_DIR: data,
      PI_DESKTOP_AGENT_DIR: agent,
      PI_DESKTOP_OFFLINE: "1",
      PI_DESKTOP_TEST_NO_DIALOG: "1",
    },
  });
let app = await launch();
const checks = [];
try {
  let page = await app.firstWindow();
  const call = (method, params = {}) =>
    page.evaluate(
      ({ method, params }) => window.desktop.invoke(method, params),
      { method, params },
    );
  const project = await call("projects.add", { path: cwd, trusted: true });
  const { conversation, snapshot: initial } = await call(
    "conversations.create",
    { projectId: project.id },
  );
  assert(
    (await readFile(initial.sessionFile, "utf8")).includes(initial.leafId),
  );
  let current = initial;
  for (const name of ["A", "B", "A"]) {
    const previous = current;
    current = await call("profiles.activate", {
      conversationId: conversation.id,
      name,
      expectedRevision: current.revision,
    });
    assert.equal(current.sessionId, initial.sessionId);
    assert.equal(current.sessionFile, initial.sessionFile);
    assert.equal(current.profile, name);
    assert.equal(current.messages.length, 0);
    const native = await readFile(current.sessionFile, "utf8");
    assert(native.includes(previous.leafId));
    assert(native.includes(current.leafId));
  }
  checks.push(
    "empty A→B→A persists exact native setup entries and session identity",
  );
  await assert.rejects(
    call("profiles.activate", {
      conversationId: conversation.id,
      name: "Broken",
      expectedRevision: current.revision,
    }),
  );
  assert.equal((await call("recovery.list")).length, 0);
  current = await call("conversations.open", {
    conversationId: conversation.id,
  });
  assert.equal(current.profile, "A");
  checks.push(
    "failed target activation rolls back before first message without blocking project",
  );
  const hosts = () =>
    app.evaluate(({ app }) =>
      app
        .getAppMetrics()
        .filter(
          (m) =>
            m.name === "Pi Agent Host" || m.serviceName === "Pi Agent Host",
        )
        .map((m) => m.pid),
    );
  const beforeCatalog = await hosts(),
    timings = [];
  for (let i = 0; i < 3; i++) {
    const start = performance.now();
    const lists = await Promise.all([
      call("profiles.list", { projectId: project.id }),
      call("profiles.list", { projectId: project.id }),
    ]);
    timings.push(Math.round(performance.now() - start));
    assert(lists.every((list) => list.profiles.some((p) => p.name === "A")));
  }
  assert.deepEqual(await hosts(), beforeCatalog);
  checks.push(
    "concurrent catalog reads reuse live Host without extra processes",
  );
  // Inject legacy journals only into this test-owned SQLite database.
  const seed = async (id, sourceFile, sourceLeaf, extra = {}, options = {}) => {
    const c = {
      id,
      projectId: project.id,
      title: id,
      sessionFile: sourceFile,
      sessionId: randomUUID(),
      ...(options.durable ? { sessionDurable: true } : {}),
      ...(options.imported ? { imported: true } : {}),
      profile: "A",
      draft: "",
      archived: false,
      updatedAt: Date.now(),
    };
    const journal = {
      id: "journal-" + id,
      projectId: project.id,
      conversationId: id,
      type: "profile",
      phase: "recovery_required",
      payload: {
        sourceFile,
        sourceLeaf,
        sourceProfile: "A",
        targetProfile: "B",
        ...extra,
      },
      error: "Entry " + sourceLeaf + " not found",
    };
    await app.evaluate(
      async ({ app }, { data, c, journal, skipJournal }) => {
        if (app.getPath("userData") !== data)
          throw new Error("Not isolated test data");
        const { createRequire } = process.getBuiltinModule("node:module");
        const require = createRequire(app.getAppPath() + "/package.json");
        const Database = require("better-sqlite3");
        const db = new Database(data + "/state.sqlite");
        try {
          db.prepare("INSERT INTO conversations VALUES(?,?,?)").run(
            c.id,
            c.projectId,
            JSON.stringify(c),
          );
          if (!skipJournal)
            db.prepare("INSERT INTO operation_journal VALUES(?,?,?,?)").run(
              journal.id,
              journal.projectId,
              journal.phase,
              JSON.stringify(journal),
            );
        } finally {
          db.close();
        }
      },
      { data, c, journal, skipJournal: options.skipJournal === true },
    );
    return journal;
  };
  // Reproduce the production failure: the index points to B, the journal
  // points to A, and neither setup-only file was ever flushed.
  const indexed = join(data, "sessions", "index-B.jsonl");
  const oldSource = join(data, "sessions", "journal-A.jsonl");
  const legacy = await seed("legacy", indexed, "6c8688ed");
  await app.evaluate(
    ({ app }, { journalId, oldSource }) => {
      const require = process
        .getBuiltinModule("node:module")
        .createRequire(app.getAppPath() + "/package.json");
      const db = new (require("better-sqlite3"))(
        app.getPath("userData") + "/state.sqlite",
      );
      try {
        const row = JSON.parse(
          db
            .prepare("SELECT data FROM operation_journal WHERE id=?")
            .get(journalId).data,
        );
        row.payload.sourceFile = oldSource;
        db.prepare("UPDATE operation_journal SET data=? WHERE id=?").run(
          JSON.stringify(row),
          journalId,
        );
      } finally {
        db.close();
      }
    },
    { journalId: legacy.id, oldSource },
  );
  await call("settings.save", {
    settings: { activeProject: project.id, activeConversation: "legacy" },
  });
  await page.reload();
  await page.waitForFunction(
    () => document.querySelector('[aria-label="Agent"]')?.value === "A",
  );
  assert.equal(await page.getByTitle("恢复中心").count(), 0);
  assert.equal(await page.getByText("恢复中心", { exact: true }).count(), 0);
  assert.equal((await call("recovery.list")).length, 0);
  const repaired = await call("conversations.open", {
    conversationId: "legacy",
  });
  assert.equal(repaired.profile, "A");
  assert.equal(repaired.messages.length, 0);
  assert.notEqual(repaired.sessionFile, indexed);
  await assert.rejects(readFile(indexed));
  await assert.rejects(readFile(oldSource));
  const readPlan = (id) =>
    app.evaluate(({ app }, id) => {
      const require = process
        .getBuiltinModule("node:module")
        .createRequire(app.getAppPath() + "/package.json");
      const db = new (require("better-sqlite3"))(
        app.getPath("userData") + "/state.sqlite",
        { readonly: true },
      );
      try {
        return JSON.parse(
          db
            .prepare("SELECT data FROM settings WHERE key=?")
            .get("legacy-session-repair:" + id).data,
        );
      } finally {
        db.close();
      }
    }, id);
  const plan = await readPlan("legacy");
  assert(plan.completed);
  const backup = JSON.parse(await readFile(plan.backup, "utf8"));
  assert.equal(backup.conversation.sessionFile, indexed);
  assert.equal(backup.journals[0].payload.sourceFile, oldSource);
  const beforeReplay = await readFile(repaired.sessionFile, "utf8");
  await call("recovery.compensate", { operationId: legacy.id });
  assert.equal(await readFile(repaired.sessionFile, "utf8"), beforeReplay);
  await page.screenshot({
    path: "docs/evidence/screenshots/legacy-session-migrated.png",
  });
  checks.push(
    "production index B / journal A mismatch migrates automatically through normal UI, with backup and no recovery page",
  );
  await seed(
    "orphan",
    join(data, "sessions", "old-orphan.jsonl"),
    "lost-orphan-leaf",
    {},
    { skipJournal: true },
  );
  const orphanSession = await call("conversations.open", {
    conversationId: "orphan",
  });
  assert.equal(orphanSession.profile, "A");
  checks.push(
    "old missing empty index without a journal migrates on normal open",
  );
  const retrySource = join(data, "sessions", "legacy-retry.jsonl");
  await seed("retry", retrySource, "lost-setup-leaf");
  const profileFile = join(cwd, ".pi/profiles/A.md");
  const validProfile = await readFile(profileFile, "utf8");
  await writeFile(profileFile, "---\nname: A\ntools: null\n---\ninvalid");
  await assert.rejects(
    call("conversations.open", { conversationId: "retry" }),
    /非法|缺失/,
  );
  const pendingPlan = await readPlan("retry");
  assert(!pendingPlan.completed);
  const writePlan = (plan) =>
    app.evaluate(({ app }, plan) => {
      const require = process
        .getBuiltinModule("node:module")
        .createRequire(app.getAppPath() + "/package.json");
      const db = new (require("better-sqlite3"))(
        app.getPath("userData") + "/state.sqlite",
      );
      try {
        db.prepare("UPDATE settings SET data=? WHERE key=?").run(
          JSON.stringify(plan),
          "legacy-session-repair:retry",
        );
      } finally {
        db.close();
      }
    }, plan);
  await writePlan({ ...pendingPlan, profile: undefined });
  await assert.rejects(
    call("conversations.open", { conversationId: "retry" }),
    /迁移记录不一致/,
  );
  await writePlan(pendingPlan);
  checks.push(
    "malformed persisted migration policy cannot fall back to default Pi",
  );
  await writeFile(profileFile, validProfile);
  await app.close();
  app = await launch();
  page = await app.firstWindow();
  await call("conversations.open", { conversationId: "retry" });
  assert((await readPlan("retry")).completed);
  assert.equal((await call("recovery.list")).length, 0);
  checks.push(
    "failed automatic migration retains a durable plan and resumes after fixing source policy and restarting",
  );
  const restoredPath = join(data, "sessions", "restored-original.jsonl");
  await seed("restored-original", restoredPath, "fa11ed00");
  await writeFile(profileFile, "---\nname: A\ntools: null\n---\ninvalid");
  await assert.rejects(
    call("conversations.open", { conversationId: "restored-original" }),
    /非法|缺失/,
  );
  await writeFile(profileFile, validProfile);
  const originalText = await readFile(initial.sessionFile, "utf8");
  const originalEntries = originalText
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
  await writeFile(
    restoredPath,
    originalText +
      JSON.stringify({
        type: "custom",
        customType: "restored-test-point",
        data: {},
        id: "fa11ed00",
        parentId: originalEntries.at(-1).id,
        timestamp: new Date().toISOString(),
      }) +
      "\n",
  );
  const restored = await call("conversations.open", {
    conversationId: "restored-original",
  });
  assert.equal(restored.sessionFile, restoredPath);
  assert((await readPlan("restored-original")).completed);
  await app.close();
  app = await launch();
  page = await app.firstWindow();
  assert.equal(
    (await call("conversations.open", { conversationId: "restored-original" }))
      .sessionFile,
    restoredPath,
  );
  checks.push(
    "a restored original file supersedes an interrupted empty migration and reopens after restart",
  );
  for (const kind of ["durable", "imported"]) {
    await seed(
      kind,
      join(data, "sessions", kind + "-lost.jsonl"),
      "lost",
      {},
      { skipJournal: true, [kind]: true },
    );
    await assert.rejects(
      call("conversations.open", { conversationId: kind }),
      /历史文件缺失/,
    );
  }
  await call("conversations.create", { projectId: project.id });
  checks.push(
    "missing durable/imported history is never rebuilt as empty and new conversations still work",
  );
  await call("chat.send", {
    conversationId: conversation.id,
    text: "RECOVERY_KEEP_NATIVE_HISTORY",
  });
  for (let i = 0; i < 200; i++) {
    const snapshot = await call("host.snapshot", {
      conversationId: conversation.id,
    });
    if (snapshot.state === "idle") break;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  assert(
    (await readFile(initial.sessionFile, "utf8")).includes(
      "RECOVERY_KEEP_NATIVE_HISTORY",
    ),
  );
  await app.evaluate(({ app }) => {
    for (const host of app
      .getAppMetrics()
      .filter(
        (m) => m.name === "Pi Agent Host" || m.serviceName === "Pi Agent Host",
      ))
      process.kill(host.pid);
  });
  for (let i = 0; i < 100 && (await hosts()).length; i++)
    await new Promise((resolve) => setTimeout(resolve, 50));
  await seed("missing-entry", initial.sessionFile, "not-a-real-entry");
  const original = await readFile(initial.sessionFile, "utf8");
  await assert.rejects(
    call("conversations.open", { conversationId: "missing-entry" }),
    /缺少节点/,
  );
  assert.equal(await readFile(initial.sessionFile, "utf8"), original);
  assert.equal((await call("recovery.list")).length, 1);
  checks.push(
    "missing entry in real chat history refuses empty repair and preserves original bytes",
  );
  await writeFile(
    process.env.PI_DESKTOP_EXE
      ? "docs/evidence/installed-profile-recovery.json"
      : "docs/evidence/profile-recovery.json",
    JSON.stringify(
      {
        generatedAt: new Date().toISOString(),
        root,
        executable: process.env.PI_DESKTOP_EXE,
        checks,
        catalogMilliseconds: timings,
      },
      null,
      2,
    ),
  );
  console.log("PASS", checks, "catalog ms", timings);
} finally {
  await app.close();
}
