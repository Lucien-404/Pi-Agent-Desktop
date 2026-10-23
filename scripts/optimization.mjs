import { _electron as electron } from "playwright";
import { mkdtemp, mkdir, writeFile, readFile, rename } from "node:fs/promises";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import assert from "node:assert/strict";

const baseline = process.argv.includes("--baseline");
const root = await mkdtemp(join(tmpdir(), "Pi 切换与删除 "));
const cwd = join(root, "project"),
  agentDir = join(root, "agent"),
  dataDir = join(root, "data");
await mkdir(cwd);
await mkdir(join(agentDir, "profiles"), { recursive: true });
const profile = (name, extra = "") =>
  `---\nname: ${name}\ndescription: test\ntools: []\nskills: []\nextensions: []\nmcp: []\n${extra}---\n${name}`;
for (const name of ["A", "B"])
  await writeFile(join(agentDir, "profiles", name + ".md"), profile(name));
let app;
const launch = async () => {
  app = await electron.launch({
    ...(process.env.PI_DESKTOP_EXE
      ? { executablePath: process.env.PI_DESKTOP_EXE }
      : {}),
    args: process.env.PI_DESKTOP_EXE ? [] : [resolve(".")],
    env: {
      ...process.env,
      PI_DESKTOP_DATA_DIR: dataDir,
      PI_DESKTOP_AGENT_DIR: agentDir,
      PI_DESKTOP_OFFLINE: "1",
      PI_DESKTOP_TEST_NO_DIALOG: "1",
    },
  });
  const page = await app.firstWindow();
  await page.waitForFunction(() => !!window.desktop);
  return page;
};
let page = await launch();
const call = (method, params = {}) =>
  page.evaluate(({ method, params }) => window.desktop.invoke(method, params), {
    method,
    params,
  });
const checks = [],
  timings = [];
const check = async (name, fn) => {
  await fn();
  checks.push(name);
  console.log("PASS", name);
};
try {
  const project = await call("projects.add", { path: cwd });
  const { conversation } = await call("conversations.create", {
    projectId: project.id,
  });
  let snap = await call("conversations.open", {
    conversationId: conversation.id,
  });
  for (const name of ["A", "B", "A", "B"]) {
    const start = performance.now();
    snap = await call("profiles.activate", {
      conversationId: conversation.id,
      name,
      expectedRevision: snap.revision,
    });
    timings.push(Math.round(performance.now() - start));
    assert.equal(snap.profile, name);
  }
  if (!baseline) {
    await check(
      "unknown skills fail before Host replacement and without changing native history",
      async () => {
        await writeFile(
          join(agentDir, "profiles/Missing.md"),
          profile("Missing").replace("skills: []", "skills: [not-installed]"),
        );
        const before = await readFile(snap.sessionFile);
        await assert.rejects(
          call("profiles.activate", {
            conversationId: conversation.id,
            name: "Missing",
            expectedRevision: snap.revision,
          }),
          /not-installed/,
        );
        const next = await call("host.snapshot", {
          conversationId: conversation.id,
        });
        assert.equal(next.generation, snap.generation);
        assert.deepEqual(await readFile(snap.sessionFile), before);
      },
    );
    await check(
      "nested skills and explicit skill activation use the SDK skill list",
      async () => {
        for (const name of ["nacos-xxljob-getshell", "pi-subagents"]) {
          const dir = join(agentDir, "skills/group", name);
          await mkdir(dir, { recursive: true });
          await writeFile(
            join(dir, "SKILL.md"),
            `---\nname: ${name}\ndescription: isolated test fixture\n---\nSkill fixture`,
          );
        }
        await writeFile(
          join(agentDir, "profiles/Pentest.md"),
          profile("Pentest").replace(
            "skills: []",
            "skills: [nacos-xxljob-getshell, pi-subagents]",
          ),
        );
        snap = await call("profiles.activate", {
          conversationId: conversation.id,
          name: "Pentest",
          expectedRevision: snap.revision,
        });
        assert.equal(snap.profile, "Pentest");
        await writeFile(
          join(agentDir, "profiles/AllSkills.md"),
          profile("AllSkills").replace("skills: []\n", ""),
        );
        snap = await call("profiles.activate", {
          conversationId: conversation.id,
          name: "AllSkills",
          expectedRevision: snap.revision,
        });
        assert.equal(snap.profile, "AllSkills");
      },
    );
    await check(
      "text widgets survive SDK UI wrapping, and component factories fail explicitly",
      async () => {
        await mkdir(join(agentDir, "extensions"));
        await writeFile(
          join(agentDir, "extensions/widget.ts"),
          `export default pi=>pi.on('session_start',(_e,ctx)=>ctx.ui.setWidget('test',['WIDGET_VISIBLE']));`,
        );
        await writeFile(
          join(agentDir, "profiles/Widget.md"),
          profile("Widget").replace("extensions: []", "extensions: [widget]"),
        );
        await call("settings.save", {
          settings: {
            activeProject: project.id,
            activeConversation: conversation.id,
          },
        });
        await page.reload();
        await page.waitForFunction(
          () => !document.querySelector('[aria-label="Agent"]')?.disabled,
        );
        await page.getByLabel("Agent", { exact: true }).selectOption("Widget");
        await page.getByLabel("扩展状态").getByText("WIDGET_VISIBLE").waitFor();
        snap = await call("host.snapshot", { conversationId: conversation.id });
        await writeFile(
          join(agentDir, "extensions/component.ts"),
          `export default pi=>pi.on('session_start',(_e,ctx)=>ctx.ui.custom(()=>({render:()=>[]})));`,
        );
        await writeFile(
          join(agentDir, "profiles/Component.md"),
          profile("Component").replace(
            "extensions: []",
            "extensions: [component]",
          ),
        );
        await assert.rejects(
          call("profiles.activate", {
            conversationId: conversation.id,
            name: "Component",
            expectedRevision: snap.revision,
          }),
          /TUI 自定义组件/,
        );
        snap = await call("host.snapshot", { conversationId: conversation.id });
        assert.equal(snap.profile, "Widget");
      },
    );
    await check(
      "trust is explicit: cancellation keeps the Host, confirmation activates selected MCP",
      async () => {
        await writeFile(
          join(agentDir, "mcp.json"),
          JSON.stringify({
            mcpServers: {
              allowed: {
                command: process.execPath,
                args: [
                  resolve("tests/fixtures/mcp-server.mjs"),
                  join(root, "mcp-started"),
                ],
              },
            },
          }),
        );
        await writeFile(
          join(agentDir, "profiles/reverse_engineer.md"),
          profile("reverse_engineer").replace("mcp: []", "mcp: [allowed]"),
        );
        // Refresh the catalog, keeping the current session and its writer intact.
        await page.reload();
        await page.waitForFunction(() =>
          document.querySelector(
            '[aria-label="Agent"] option[value="reverse_engineer"]',
          ),
        );
        const before = await call("host.snapshot", {
          conversationId: conversation.id,
        });
        await page
          .getByLabel("Agent", { exact: true })
          .selectOption("reverse_engineer");
        await page.getByText("授权并切换 Agent", { exact: true }).waitFor();
        await page.getByRole("button", { name: "取消", exact: true }).click();
        assert.equal(
          (await call("host.snapshot", { conversationId: conversation.id }))
            .generation,
          before.generation,
        );
        await assert.rejects(readFile(join(root, "mcp-started")));
        await page
          .getByLabel("Agent", { exact: true })
          .selectOption("reverse_engineer");
        await page
          .getByRole("button", { name: "信任项目并切换", exact: true })
          .click();
        await page.waitForFunction(
          () =>
            document.querySelector('[aria-label="Agent"]').value ===
            "reverse_engineer",
        );
        snap = await call("host.snapshot", { conversationId: conversation.id });
        assert.equal(snap.profile, "reverse_engineer");
        assert.equal((await call("projects.list"))[0].trusted, true);
        assert.equal(
          await readFile(join(root, "mcp-started"), "utf8"),
          "started",
        );
      },
    );
    await check(
      "project, model and Agent options have readable backgrounds in both themes",
      async () => {
        for (const theme of ["dark", "light"]) {
          if (
            (await page.evaluate(
              () => document.documentElement.dataset.theme,
            )) !== theme
          )
            await page.getByTitle("切换主题").click();
          for (const label of ["模型", "Agent"]) {
            const colors = await page
              .getByLabel(label, { exact: true })
              .locator("option")
              .first()
              .evaluate((e) => ({
                bg: getComputedStyle(e).backgroundColor,
                fg: getComputedStyle(e).color,
              }));
            assert.notEqual(colors.bg, "rgba(0, 0, 0, 0)");
            const luminance = (color) => {
              const rgb = color
                .match(/\d+/g)
                .slice(0, 3)
                .map(Number)
                .map((v) => {
                  v /= 255;
                  return v <= 0.04045
                    ? v / 12.92
                    : ((v + 0.055) / 1.055) ** 2.4;
                });
              return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
            };
            const values = [luminance(colors.bg), luminance(colors.fg)].sort(
              (a, b) => a - b,
            );
            assert(
              (values[1] + 0.05) / (values[0] + 0.05) >= 4.5,
              `${theme} ${label} contrast`,
            );
          }
        }
      },
    );
    await check(
      "delete confirmation, draft warning, archived deletion, and native history preservation",
      async () => {
        await page.getByTitle("删除当前对话").click();
        await page.getByRole("button", { name: "取消", exact: true }).click();
        assert.equal(
          (await call("conversations.list", { projectId: project.id })).length,
          1,
        );
        const original = await readFile(snap.sessionFile);
        await call("conversations.update", {
          conversationId: conversation.id,
          archived: true,
          draft: "keep backup",
        });
        await page.reload();
        await page.getByTitle("查看归档", { exact: true }).click();
        await page.getByLabel("删除对话 新对话", { exact: true }).click();
        await page
          .getByText("此对话有未发送草稿，删除后将不再显示。", { exact: true })
          .waitFor();
        await page
          .getByRole("button", { name: "确认删除对话", exact: true })
          .click();
        await page.waitForFunction(
          () => document.querySelectorAll(".conversation-row").length === 0,
        );
        assert.deepEqual(await readFile(snap.sessionFile), original);
        await assert.rejects(
          call("conversations.open", { conversationId: conversation.id }),
          /对话不存在/,
        );
        const child = (
          await call("conversations.create", { projectId: project.id })
        ).conversation;
        const terminal = await call("terminals.create", {
          projectId: project.id,
        });
        await assert.rejects(
          call("projects.delete", { projectId: project.id }),
          /终端/,
        );
        await call("terminals.close", { terminalId: terminal.id });
        await call("chat.send", {
          conversationId: child.id,
          text: "/offline-slow deletion guard",
        });
        await assert.rejects(
          call("conversations.delete", { conversationId: child.id }),
          /目录已有任务|停止/,
        );
        await assert.rejects(
          call("projects.delete", { projectId: project.id }),
          /目录已有任务|停止/,
        );
        await call("chat.abort", { conversationId: child.id });
        for (let i = 0; i < 100; i++) {
          if (
            (await call("host.snapshot", { conversationId: child.id }))
              .state === "idle"
          )
            break;
          await new Promise((r) => setTimeout(r, 50));
        }
        await call("files.buffer", {
          projectId: project.id,
          path: "dirty.txt",
          content: "unsaved",
          dirty: true,
        });
        await assert.rejects(
          call("projects.delete", { projectId: project.id }),
          /未保存/,
        );
        await call("files.buffer", {
          projectId: project.id,
          path: "dirty.txt",
          dirty: false,
        });
        // Keep journal evidence and blocked operations after a deletion attempt.
        await app.evaluate(
          async ({ app }, args) => {
            const { createRequire } = process.getBuiltinModule("node:module");
            const require = createRequire(app.getAppPath() + "/package.json");
            const DB = require("better-sqlite3");
            const db = new DB(args.path);
            const journal = {
              id: "deletion-guard",
              projectId: args.projectId,
              conversationId: args.conversationId,
              type: "profile",
              phase: "recovery_required",
              payload: { sourceFile: "missing", sourceProfile: null },
            };
            db.prepare("INSERT INTO operation_journal VALUES(?,?,?,?)").run(
              journal.id,
              journal.projectId,
              journal.phase,
              JSON.stringify(journal),
            );
            db.close();
          },
          {
            entry: resolve("package.json"),
            path: join(dataDir, "state.sqlite"),
            projectId: project.id,
            conversationId: child.id,
          },
        );
        await assert.rejects(
          call("projects.delete", { projectId: project.id }),
        );
        assert(
          (await call("recovery.list")).some((j) => j.id === "deletion-guard"),
        );
        // Restore the original test-only journal to a finished state via SQLite.
        await app.evaluate(
          async ({ app }, args) => {
            const { createRequire } = process.getBuiltinModule("node:module");
            const DB = createRequire(app.getAppPath() + "/package.json")(
              "better-sqlite3",
            );
            const db = new DB(args.path);
            const row = db
              .prepare("SELECT data FROM operation_journal WHERE id=?")
              .get("deletion-guard");
            const j = JSON.parse(row.data);
            j.phase = "rolled_back";
            db.prepare(
              "UPDATE operation_journal SET phase=?,data=? WHERE id=?",
            ).run(j.phase, JSON.stringify(j), j.id);
            db.close();
          },
          {
            entry: resolve("package.json"),
            path: join(dataDir, "state.sqlite"),
          },
        );
        await page
          .getByLabel(`删除项目 ${project.name}`, { exact: true })
          .click();
        await page
          .getByRole("button", { name: "确认删除项目", exact: true })
          .click();
        await page.waitForFunction(
          () => !document.querySelector(".breadcrumb")?.dataset.projectId,
        );
        assert.equal((await call("projects.list")).length, 0);
        assert.equal(
          (await call("conversations.list", { projectId: project.id })).length,
          0,
        );
        assert(
          await app.evaluate(
            async ({ app }, args) => {
              const { createRequire } = process.getBuiltinModule("node:module");
              const DB = createRequire(app.getAppPath() + "/package.json")(
                "better-sqlite3",
              );
              const db = new DB(args.path);
              const found = !!db
                .prepare("SELECT id FROM operation_journal WHERE id=?")
                .get("deletion-guard");
              db.close();
              return found;
            },
            {
              entry: resolve("package.json"),
              path: join(dataDir, "state.sqlite"),
            },
          ),
        );
        assert(await readFile(child.sessionFile));
        await app.close();
        page = await launch();
        assert.equal((await call("projects.list")).length, 0);
        const restored = await call("projects.add", { path: cwd });
        assert.equal(restored.id, project.id);
        assert.equal(restored.trusted, false);
        assert.equal(
          (await call("conversations.list", { projectId: restored.id })).length,
          0,
        );
      },
    );
    await check(
      "concurrent cold-open cannot resurrect a deleted conversation or its writer",
      async () => {
        const target = (
          await call("conversations.create", { projectId: project.id })
        ).conversation;
        await app.close();
        page = await launch();
        const results = await Promise.allSettled([
          call("conversations.open", { conversationId: target.id }),
          call("conversations.delete", { conversationId: target.id }),
        ]);
        assert.equal(results[1].status, "fulfilled");
        assert.equal(
          (await call("conversations.list", { projectId: project.id })).length,
          0,
        );
        await assert.rejects(
          call("host.snapshot", { conversationId: target.id }),
          /对话不存在/,
        );
        assert(await readFile(target.sessionFile));
      },
    );
    await check(
      "missing project directories can still be removed from the list",
      async () => {
        await rename(cwd, cwd + "-moved");
        await call("projects.delete", { projectId: project.id });
        assert.equal((await call("projects.list")).length, 0);
      },
    );
  }
  await mkdir("docs/evidence", { recursive: true });
  await writeFile(
    `docs/evidence/optimization${baseline ? "-baseline" : process.env.PI_DESKTOP_EXE ? "-packaged" : ""}.json`,
    JSON.stringify(
      {
        generatedAt: new Date().toISOString(),
        root,
        executable: process.env.PI_DESKTOP_EXE,
        baseline,
        timingsMilliseconds: timings,
        checks,
      },
      null,
      2,
    ),
  );
  console.log("switch milliseconds", timings);
} catch (error) {
  console.error(await page.locator("body").innerText());
  await page.screenshot({ path: join(root, "failure.png") });
  console.error("Evidence root", root);
  throw error;
} finally {
  await app?.close();
}
