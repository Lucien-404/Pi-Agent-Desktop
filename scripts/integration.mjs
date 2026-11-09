import { _electron as electron } from "playwright";
import {
  mkdtemp,
  mkdir,
  writeFile,
  readFile,
  cp,
  rename,
} from "node:fs/promises";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import assert from "node:assert/strict";
const root = await mkdtemp(join(tmpdir(), "Pi 桌面 集成 "));
const agentDir = join(root, "agent");
const home = join(root, "home");
const inheritedAgentDir = join(root, "inherited-agent");
const fd = process.env.PI_DESKTOP_TEST_FD;
const rg = process.env.PI_DESKTOP_TEST_RG;
await Promise.all([mkdir(agentDir), mkdir(home)]);
if (fd && rg) {
  const bin = join(agentDir, "bin");
  const inheritedBin = join(inheritedAgentDir, "bin");
  await Promise.all([mkdir(bin), mkdir(inheritedBin, { recursive: true })]);
  // If the Host imports Pi before choosing its agent directory, both tools fail to launch.
  await Promise.all([
    cp(fd, join(bin, "fd.exe")),
    cp(rg, join(bin, "rg.exe")),
    writeFile(join(inheritedBin, "fd.exe"), "invalid fixture executable"),
    writeFile(join(inheritedBin, "rg.exe"), "invalid fixture executable"),
  ]);
}
const app = await electron.launch({
  ...(process.env.PI_DESKTOP_EXE
    ? { executablePath: process.env.PI_DESKTOP_EXE }
    : {}),
  args: process.env.PI_DESKTOP_EXE ? [] : [resolve(".")],
  env: {
    ...process.env,
    HOME: home,
    USERPROFILE: home,
    BASH_ENV: "",
    PI_CODING_AGENT_DIR: inheritedAgentDir,
    PI_OFFLINE: "1",
    PI_DESKTOP_TEST_NO_DIALOG: "1",
    PI_DESKTOP_DATA_DIR: join(root, "data"),
    PI_DESKTOP_AGENT_DIR: agentDir,
    PI_DESKTOP_OFFLINE: "1",
  },
});
app.process().stderr.on("data", (d) => process.stderr.write(d));
const page = await app.firstWindow();
await page.waitForFunction(() => !!window.desktop);
const call = (method, params = {}, requestId) =>
  page.evaluate(
    ({ method, params, requestId }) =>
      window.desktop.invoke(method, params, requestId),
    { method, params, requestId },
  );
const reports = [];
let lifecycle;
async function check(name, fn) {
  await fn();
  reports.push(name);
  console.log("PASS", name);
}
async function settled(id) {
  for (let i = 0; i < 200; i++) {
    const snap = await call("host.snapshot", { conversationId: id });
    if (snap.state === "idle") {
      await new Promise((r) => setTimeout(r, 150));
      return call("host.snapshot", { conversationId: id });
    }
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error("Run did not settle");
}
async function runTool(id, name, args) {
  await call("chat.send", {
    conversationId: id,
    text: "/offline-tool " + JSON.stringify({ name, arguments: args }),
  });
  const snap = await settled(id);
  assert(snap.tools.includes(name), `Expected ${name} to be active`);
  const result = snap.messages.findLast(
    (m) => m.role === "toolResult" && m.toolName === name,
  );
  assert(result, `Expected native ${name} tool result`);
  return result;
}
try {
  let project, c;
  await check("M1 runtime / restricted preload / valid project", async () => {
    assert.equal(await page.evaluate(() => typeof window.require), "undefined");
    assert.equal((await call("runtime.inspect")).pi, "1.2.0");
    const cwd = join(root, "项目 A");
    await mkdir(cwd);
    await writeFile(join(cwd, "hello.txt"), "Hello\r\n世界\r\n");
    project = await call("projects.add", { path: cwd, trusted: true });
    assert.equal((await call("projects.add", { path: cwd })).id, project.id);
    await assert.rejects(
      call("files.read", { projectId: project.id, path: "../outside" }),
      /路径超出/,
    );
    await assert.rejects(
      call("terminals.resize", { terminalId: "x", rows: -1, cols: 0 }),
    );
  });
  await check(
    "M2 real Pi conversation / read tool / stream / independent drafts",
    async () => {
      c = (
        await call("conversations.create", {
          projectId: project.id,
          title: "真实 SDK",
        })
      ).conversation;
      const c2 = (
        await call("conversations.create", {
          projectId: project.id,
          title: "第二对话",
        })
      ).conversation;
      await call("conversations.update", {
        conversationId: c2.id,
        draft: "独立草稿",
      });
      await call(
        "chat.send",
        { conversationId: c.id, text: "/offline-read hello.txt" },
        "dedupe-send",
      );
      await call(
        "chat.send",
        { conversationId: c.id, text: "/offline-read hello.txt" },
        "dedupe-send",
      );
      const snapshot = await settled(c.id);
      assert(JSON.stringify(snapshot.messages).includes("Hello"));
      assert(snapshot.messages.some((m) => m.role === "toolResult"));
      assert.equal(
        snapshot.messages.filter((m) => m.role === "user").length,
        1,
      );
      assert.equal(
        (await call("conversations.list", { projectId: project.id })).find(
          (x) => x.id === c2.id,
        ).draft,
        "独立草稿",
      );
      await call("conversations.update", {
        conversationId: c2.id,
        title: "已重命名的对话",
        archived: true,
      });
      const archived = (
        await call("conversations.list", { projectId: project.id })
      ).find((x) => x.id === c2.id);
      assert.equal(archived.title, "已重命名的对话");
      assert.equal(archived.archived, true);
      assert.equal(archived.draft, "独立草稿");
      await call("conversations.update", {
        conversationId: c2.id,
        archived: false,
      });
      assert.equal(
        (await call("conversations.list", { projectId: project.id })).find(
          (x) => x.id === c2.id,
        ).archived,
        false,
      );
    },
  );
  await check(
    "R05 SDK model/thinking setters persist and survive native navigation",
    async () => {
      const opened = await call("conversations.create", {
          projectId: project.id,
          title: "选项验证",
        }),
        id = opened.conversation.id;
      const initial = opened.snapshot;
      const options = await call("options.set", {
        conversationId: id,
        provider: initial.model.provider,
        model: initial.model.id,
        thinking: "high",
      });
      assert.deepEqual(options.model, initial.model);
      assert(options.tree.some((n) => n.entry.type === "model_change"));
      await call("chat.send", { conversationId: id, text: "OPTIONS_PERSIST" });
      const answered = await settled(id);
      const moved = await call("tree.navigate", {
        conversationId: id,
        entryId: answered.leafId,
        expectedRevision: answered.revision,
      });
      assert.deepEqual(moved.snapshot.model, options.model);
      assert.equal(moved.snapshot.thinking, options.thinking);
    },
  );
  await check(
    "model-less Agents inherit the desktop default across Host replacement",
    async () => {
      const profiles = join(project.path, ".pi", "profiles");
      await mkdir(profiles, { recursive: true });
      for (const [name, model] of [
        ["InheritedModel", ""],
        ["BlankModel", "model:\n"],
        ["EmptyModel", 'model: ""\n'],
        ["PinnedModel", "model: desktop-offline/faux-1\n"],
        ["UnavailableModel", "model: desktop-offline/not-found\n"],
      ]) {
        await writeFile(
          join(profiles, name + ".md"),
          `---\nname: ${name}\ndescription: Model selection regression\nhistory: private\ntools: []\nskills: []\nextensions: []\nmcp: []\n${model}---\nModel selection fixture`,
        );
      }
      const create = (title) =>
        call("conversations.create", { projectId: project.id, title });
      const opened = await create("Agent 默认模型");
      const id = opened.conversation.id;
      const activate = async (name) => {
        const { revision } = await call("host.snapshot", {
          conversationId: id,
        });
        return call("profiles.activate", {
          conversationId: id,
          name,
          expectedRevision: revision,
        });
      };
      const readEntries = async (snapshot) =>
        (await readFile(snapshot.sessionFile, "utf8"))
          .trim()
          .split("\n")
          .map(JSON.parse);
      const boundary = async (snapshot) =>
        (await readEntries(snapshot)).findLast(
          (entry) => entry.customType === "agent-profile-state",
        ).data;
      const baseline = { provider: "desktop-offline", id: "faux-1" };
      const preference = { provider: "desktop-offline", id: "faux-2" };
      const older = await activate("InheritedModel");
      const original = await boundary(older);
      assert.deepEqual(older.model, baseline);
      assert.equal(original.original.modelId, baseline.id);
      await call("settings.save", { settings: { defaultModel: preference } });

      const inherited = await activate("InheritedModel");
      assert.notEqual(inherited.generation, older.generation);
      assert.deepEqual(inherited.model, preference);
      const saved = await boundary(inherited);
      assert.equal(saved.profile.model, undefined);
      assert.equal(saved.contextKey, original.contextKey);
      assert.deepEqual(saved.original, original.original);
      assert.deepEqual((await activate("PinnedModel")).model, baseline);
      assert.deepEqual((await activate("BlankModel")).model, preference);
      assert.deepEqual((await activate("EmptyModel")).model, preference);
      await call("chat.send", {
        conversationId: id,
        text: "VERIFY_INHERITED_MODEL",
      });
      const answered = await settled(id);
      const entries = await readEntries(answered);
      assert.equal(
        entries.findLast((entry) => entry.message?.role === "assistant").message
          .model,
        preference.id,
      );
      await writeFile(answered.sessionFile, "\n", { flag: "a" });
      const reopened = await call("conversations.open", { conversationId: id });
      assert.notEqual(reopened.generation, answered.generation);
      assert.deepEqual(reopened.model, preference);
      await assert.rejects(activate("UnavailableModel"), /not-found/);
      const rolledBack = await call("host.snapshot", { conversationId: id });
      assert.equal(rolledBack.profile, "EmptyModel");
      assert.deepEqual(rolledBack.model, preference);
      assert.deepEqual(await call("recovery.list"), []);

      await call("settings.save", {
        settings: { defaultAgent: { name: "PinnedModel" } },
      });
      assert.deepEqual(
        (await create("显式模型默认 Agent")).snapshot.model,
        baseline,
      );
      await call("settings.save", {
        settings: { defaultAgent: { name: "BlankModel" } },
      });
      assert.deepEqual(
        (await create("空模型默认 Agent")).snapshot.model,
        preference,
      );
      await call("settings.save", {
        settings: {
          defaultAgent: null,
          defaultModel: { provider: "missing", id: "missing" },
        },
      });
      const fallback = await activate("InheritedModel");
      assert.deepEqual(fallback.model, baseline);
      assert(
        fallback.warnings.some((warning) =>
          warning.includes("默认模型当前不可用"),
        ),
      );
      await call("settings.save", { settings: { defaultModel: null } });
      assert.deepEqual((await activate("BlankModel")).model, baseline);
    },
  );
  await check("M3 file conflict and BOM / CRLF preservation", async () => {
    const file = await call("files.read", {
      projectId: project.id,
      path: "hello.txt",
    });
    assert.equal(file.eol, "CRLF");
    await writeFile(join(project.path, "hello.txt"), "外部写入");
    await assert.rejects(
      call("files.save", {
        projectId: project.id,
        path: "hello.txt",
        content: "unsaved",
        expectedVersion: file.version,
      }),
      /外部修改/,
    );
    const latest = await call("files.read", {
      projectId: project.id,
      path: "hello.txt",
    });
    await call("files.save", {
      projectId: project.id,
      path: "hello.txt",
      content: "保存\r\n",
      expectedVersion: latest.version,
      bom: true,
    });
    assert.equal((await readFile(join(project.path, "hello.txt")))[0], 0xef);
  });
  await check(
    "M4 native navigation retains branches and retry before root",
    async () => {
      let snapshot = await call("host.snapshot", { conversationId: c.id });
      const tree = snapshot.tree;
      const flat = (nodes) =>
        nodes.flatMap((n) => [n.entry, ...flat(n.children)]);
      const user = flat(tree).find((e) => e.message?.role === "user");
      const moved = await call("tree.navigate", {
        conversationId: c.id,
        entryId: user.id,
        before: true,
        expectedRevision: snapshot.revision,
      });
      assert.equal(moved.editorText, "/offline-read hello.txt");
      await call("chat.send", { conversationId: c.id, text: "新分支" });
      snapshot = await settled(c.id);
      assert(
        flat(snapshot.tree).filter((e) => e.message?.role === "user").length ===
          2,
      );
      assert.equal(
        snapshot.messages.filter((m) => m.role === "user").length,
        1,
      );
    },
  );
  await check(
    "M5 real Git checkpoints / ignored files / dirty buffers / staged changes",
    async () => {
      const cwd = join(root, "Git 项目");
      await mkdir(cwd);
      await writeFile(join(cwd, ".gitignore"), "ignored.txt\n");
      await writeFile(join(cwd, "ignored.txt"), "KEEP");
      await writeFile(join(cwd, "version.txt"), "v0");
      const gitProject = await call("projects.add", {
        path: cwd,
        trusted: true,
      });
      const gc = (
        await call("conversations.create", { projectId: gitProject.id })
      ).conversation;
      await call("git.enable", { conversationId: gc.id, initialize: true });
      await call("chat.send", {
        conversationId: gc.id,
        text: "/offline-write version.txt v1",
      });
      let snap = await settled(gc.id);
      const target = snap.leafId;
      await call("chat.send", {
        conversationId: gc.id,
        text: "/offline-write version.txt v2",
      });
      snap = await settled(gc.id);
      assert.equal(await readFile(join(cwd, "version.txt"), "utf8"), "v2");
      let preview = await call("git.preview", {
        conversationId: gc.id,
        entryId: target,
      });
      await call("files.buffer", {
        projectId: gitProject.id,
        path: "version.txt",
        dirty: true,
        content: "dirty",
      });
      await assert.rejects(
        call("git.restore", {
          conversationId: gc.id,
          entryId: target,
          expectedRevision: snap.revision,
          diskRevision: preview.diskRevision,
        }),
        /未保存/,
      );
      await call("files.buffer", {
        projectId: gitProject.id,
        path: "version.txt",
        dirty: false,
      });
      const moved = await call("git.restore", {
        conversationId: gc.id,
        entryId: target,
        expectedRevision: snap.revision,
        diskRevision: preview.diskRevision,
      });
      assert.equal(await readFile(join(cwd, "version.txt"), "utf8"), "v1");
      assert.equal(await readFile(join(cwd, "ignored.txt"), "utf8"), "KEEP");
      assert(
        moved.snapshot.messages.some((m) => JSON.stringify(m).includes("v1")),
      );
      assert(
        !moved.snapshot.messages.some((m) => JSON.stringify(m).includes("v2")),
      );
      for (const phase of [
        "backup_durable",
        "files_switched",
        "session_switched",
        "metadata_committed",
      ]) {
        await app.evaluate((_electron, phase) => {
          process.env.PI_DESKTOP_FAIL_PHASE = phase;
        }, phase);
        const current = await call("host.snapshot", { conversationId: gc.id });
        const target2 = current.checkpoints.find((p) => p.phase === "initial");
        const raw = current.tree;
        const flatten = (nodes) =>
          nodes.flatMap((n) => [n.entry, ...flatten(n.children)]);
        const initialEntry = flatten(raw).find(
          (e) =>
            e.customType === "pi-desktop-git-point" && e.data.id === target2.id,
        );
        preview = await call("git.preview", {
          conversationId: gc.id,
          entryId: initialEntry.id,
        });
        await assert.rejects(
          call("git.restore", {
            conversationId: gc.id,
            entryId: initialEntry.id,
            expectedRevision: current.revision,
            diskRevision: preview.diskRevision,
          }),
          new RegExp(phase),
        );
        assert.equal(await readFile(join(cwd, "version.txt"), "utf8"), "v1");
        assert.equal((await call("recovery.list")).length, 0);
      }
      await app.evaluate(() => {
        delete process.env.PI_DESKTOP_FAIL_PHASE;
      });
    },
  );
  await check(
    "M6 Profile rebuild and explicit no-tools through desktop IPC",
    async () => {
      await mkdir(join(project.path, ".pi/profiles"), { recursive: true });
      await writeFile(
        join(project.path, ".pi/profiles/reviewer.md"),
        "---\nname: reviewer\ndescription: test reviewer\nhistory: shared\ntools: []\nskills: []\nextensions: []\nmcp: []\n---\nREVIEWER_IDENTITY",
      );
      let snap = await call("host.snapshot", { conversationId: c.id });
      const oldGeneration = snap.generation;
      snap = await call("profiles.activate", {
        conversationId: c.id,
        name: "reviewer",
        expectedRevision: snap.revision,
      });
      assert.notEqual(snap.generation, oldGeneration);
      assert.equal(snap.profile, "reviewer");
      assert.deepEqual(snap.tools, []);
      await call("chat.send", {
        conversationId: c.id,
        text: "/offline-write forbidden.txt BAD",
      });
      snap = await settled(c.id);
      await assert.rejects(readFile(join(project.path, "forbidden.txt")));
      assert(snap.messages.some((m) => m.role === "toolResult" && m.isError));
    },
  );
  await check(
    "M7 same-cwd serial / Git exclusivity / two projects parallel / cancellation",
    async () => {
      const conversations = await call("conversations.list", {
        projectId: project.id,
      });
      const other = conversations.find((x) => x.id !== c.id);
      await call("chat.send", {
        conversationId: c.id,
        text: "/offline-slow long task",
      });
      await assert.rejects(
        call("chat.send", { conversationId: other.id, text: "must reject" }),
        /同一目录/,
      );
      const elsewhere = join(root, "项目 B");
      await mkdir(elsewhere);
      const p2 = await call("projects.add", { path: elsewhere });
      const c2 = (await call("conversations.create", { projectId: p2.id }))
        .conversation;
      await call("chat.send", {
        conversationId: c2.id,
        text: "parallel project",
      });
      await settled(c2.id);
      await call("chat.abort", { conversationId: c.id });
      assert.equal(
        (await call("host.snapshot", { conversationId: c.id })).state,
        "idle",
      );
      await call("git.enable", { conversationId: c.id, initialize: true });
      await call("chat.send", {
        conversationId: c.id,
        text: "/offline-slow exclusive Git task",
      });
      await assert.rejects(
        call("chat.send", { conversationId: other.id, text: "must reject" }),
        /同一目录/,
      );
      await assert.rejects(
        call("terminals.create", { projectId: project.id }),
        /正在执行任务/,
      );
      await call("chat.abort", { conversationId: c.id });
      await call("git.disable", { projectId: project.id });
    },
  );
  await check(
    "R02 invalid path / explicit project relocation / per-conversation cwd binding",
    async () => {
      const moved = join(root, "重定位 项目");
      await cp(project.path, moved, { recursive: true });
      await rename(project.path, project.path + "-old");
      assert(
        (await call("projects.list")).find((p) => p.id === project.id).missing,
      );
      await call("projects.relocate", { projectId: project.id, path: moved });
      await assert.rejects(
        call("conversations.open", { conversationId: c.id }),
        /工作目录/,
      );
      const before = (await readFile(c.sessionFile, "utf8")).split("\n")[0];
      await call("conversations.bindCwd", { conversationId: c.id });
      await call("chat.send", { conversationId: c.id, text: "REBOUND" });
      const snapshot = await settled(c.id);
      assert(
        snapshot.messages.some((m) => JSON.stringify(m).includes("REBOUND")),
      );
      assert.equal(
        (await readFile(c.sessionFile, "utf8")).split("\n")[0],
        before,
      );
      assert(
        (await readFile(c.sessionFile, "utf8")).includes(
          "pi-desktop-cwd-binding",
        ),
      );
    },
  );
  await check(
    "R07+R08 joint Profile/tree/Git restore validates target snapshot policy",
    async () => {
      const cwd = join(root, "联合恢复");
      await mkdir(join(cwd, ".pi/profiles"), { recursive: true });
      for (const name of ["alpha", "beta"])
        await writeFile(
          join(cwd, ".pi/profiles", name + ".md"),
          `---\nname: ${name}\ndescription: test\nhistory: private\ntools: [write]\nskills: []\nextensions: []\nmcp: []\n---\n${name}_IDENTITY`,
        );
      await writeFile(join(cwd, "joint.txt"), "zero");
      const p = await call("projects.add", { path: cwd, trusted: true }),
        c = (
          await call("conversations.create", {
            projectId: p.id,
            profile: "alpha",
          })
        ).conversation;
      await call("git.enable", { conversationId: c.id, initialize: true });
      await call("chat.send", {
        conversationId: c.id,
        text: "/offline-write joint.txt ALPHA",
      });
      let s = await settled(c.id);
      const target = s.leafId;
      s = await call("profiles.activate", {
        conversationId: c.id,
        name: "beta",
        expectedRevision: s.revision,
      });
      await call("chat.send", {
        conversationId: c.id,
        text: "/offline-write joint.txt BETA",
      });
      s = await settled(c.id);
      await writeFile(
        join(cwd, ".pi/profiles/alpha.md"),
        "INVALID CURRENT FILE",
      );
      const preview = await call("git.preview", {
        conversationId: c.id,
        entryId: target,
      });
      const result = await call("git.restore", {
        conversationId: c.id,
        entryId: target,
        expectedRevision: s.revision,
        diskRevision: preview.diskRevision,
      });
      assert.equal(result.snapshot.profile, "alpha");
      assert.deepEqual(result.snapshot.tools, ["write"]);
      assert.equal(await readFile(join(cwd, "joint.txt"), "utf8"), "ALPHA");
      assert(
        (await readFile(join(cwd, ".pi/profiles/alpha.md"), "utf8")).includes(
          "alpha_IDENTITY",
        ),
      );
    },
  );
  await check(
    "M7 Host eviction / crash resume / stale revision refusal",
    async () => {
      for (let i = 0; i < 8; i++)
        await call("conversations.create", {
          projectId: project.id,
          title: "Lifecycle " + i,
        });
      const metrics = await app.evaluate(({ app }) =>
        app
          .getAppMetrics()
          .filter(
            (m) =>
              m.name === "Pi Agent Host" || m.serviceName === "Pi Agent Host",
          )
          .map((m) => ({ pid: m.pid, memory: m.memory.workingSetSize })),
      );
      assert(metrics.length > 0 && metrics.length <= 4, "idle Host cap");
      const before = await call("conversations.open", { conversationId: c.id });
      const hosts = await app.evaluate(({ app }) =>
        app
          .getAppMetrics()
          .filter(
            (m) =>
              m.name === "Pi Agent Host" || m.serviceName === "Pi Agent Host",
          )
          .map((m) => m.pid),
      );
      await app.evaluate((_e, pids) => {
        for (const pid of pids) process.kill(pid);
      }, hosts);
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
        /版本|变更|变化|过期/,
      );
      lifecycle = {
        idleHostCap: 4,
        observedHosts: metrics.length,
        workingSetKB: metrics.map((m) => m.memory),
        crashResume: true,
        staleRevisionRejected: true,
      };
    },
  );
  if (process.env.PI_DESKTOP_TEST_BASH) {
    await check("SDK Bash uses only the user-level shellPath", async () => {
      const cwd = join(root, "Bash 项目");
      await mkdir(join(cwd, ".pi"), { recursive: true });
      await mkdir(join(cwd, "中文 路径"));
      await writeFile(join(cwd, "中文 路径", "fixture.txt"), "DESKTOP_BASH_OK");
      await writeFile(
        join(cwd, ".pi", "settings.json"),
        JSON.stringify({ shellPath: join(root, "ignored-project-bash.exe") }),
      );
      const settingsPath = join(agentDir, "settings.json");
      const bashProject = await call("projects.add", {
        path: cwd,
        trusted: true,
      });
      const runBash = async (shellPath) => {
        const settings =
          "\uFEFF" + JSON.stringify({ shellPath, defaultTools: ["read"] });
        await writeFile(settingsPath, settings, "utf8");
        const { conversation } = await call("conversations.create", {
          projectId: bashProject.id,
        });
        const result = await runTool(conversation.id, "bash", {
          command: 'ls -la "中文 路径" && cat "中文 路径/fixture.txt"',
        });
        assert.equal(await readFile(settingsPath, "utf8"), settings);
        return result;
      };
      const missingShell = await runBash(join(root, "missing-user-bash.exe"));
      assert.equal(missingShell.isError, true);
      assert.match(
        JSON.stringify(missingShell.content),
        /Custom shell path not found/,
      );
      const bash = await runBash(process.env.PI_DESKTOP_TEST_BASH);
      assert.equal(bash.isError, false, JSON.stringify(bash.content));
      assert.match(JSON.stringify(bash.content), /fixture\.txt/);
      assert.match(JSON.stringify(bash.content), /DESKTOP_BASH_OK/);
    });
  }
  if (fd && rg) {
    await check(
      "SDK PowerShell and file tools use the intended Host environment",
      async () => {
        const cwd = join(root, "工具 项目");
        const profiles = join(cwd, ".pi", "profiles");
        await mkdir(profiles, { recursive: true });
        await writeFile(
          join(profiles, "ToolAudit.md"),
          "---\nname: ToolAudit\ndescription: Offline tools fixture\ntools: [powershell, read, write, edit, ls, grep, find]\nskills: []\nextensions: []\nmcp: []\n---\nFixture",
        );
        const project = await call("projects.add", {
          path: cwd,
          trusted: true,
        });
        const { conversation } = await call("conversations.create", {
          projectId: project.id,
          profile: "ToolAudit",
        });
        const path = "工具 示例.txt";
        for (const [name, args, expected] of [
          [
            "powershell",
            { command: "Write-Output 'DESKTOP_POWERSHELL_OK'" },
            /DESKTOP_POWERSHELL_OK/,
          ],
          ["write", { path, content: "TOOL_AUDIT_BEFORE" }],
          [
            "edit",
            {
              path,
              edits: [
                { oldText: "TOOL_AUDIT_BEFORE", newText: "TOOL_AUDIT_AFTER" },
              ],
            },
          ],
          ["read", { path }, /TOOL_AUDIT_AFTER/],
          ["ls", {}, /工具 示例\.txt/],
          ["grep", { pattern: "TOOL_AUDIT_AFTER" }, /TOOL_AUDIT_AFTER/],
          ["find", { pattern: "*.txt" }, /工具 示例\.txt/],
        ]) {
          const result = await runTool(conversation.id, name, args);
          const output = JSON.stringify(result.content);
          assert.equal(result.isError, false, `${name}: ${output}`);
          if (expected) assert.match(output, expected);
        }
        assert.equal(
          await readFile(join(cwd, path), "utf8"),
          "TOOL_AUDIT_AFTER",
        );
      },
    );
  }
  await mkdir("docs/evidence", { recursive: true });
  await writeFile(
    process.env.PI_DESKTOP_REPORT ??
      (process.env.PI_DESKTOP_EXE
        ? "docs/evidence/installed-integration.json"
        : "docs/evidence/integration.json"),
    JSON.stringify(
      { root, executable: process.env.PI_DESKTOP_EXE, reports, lifecycle },
      null,
      2,
    ),
  );
} finally {
  await app.close();
}
