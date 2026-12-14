import { _electron as electron } from "playwright";
import { mkdtemp, mkdir, writeFile, readFile, realpath } from "node:fs/promises";
import { join, resolve, dirname, basename } from "node:path";
import { tmpdir } from "node:os";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const requestedRoot = await mkdtemp(join(tmpdir(), "Pi 互通与并发 "));
// Main resolves project paths through realpath. Pi encodes the cwd string in
// its session-directory name, so fixtures must use the same spelling even when
// Windows TEMP contains a short path or a directory junction.
const root = await realpath(requestedRoot);
const agentDir = join(root, "agent"),
  cwd = join(root, "项目"),
  data = join(root, "data");
await Promise.all([mkdir(agentDir), mkdir(cwd), mkdir(join(root, "home"))]);
process.env.PI_CODING_AGENT_DIR = agentDir;
const { SessionManager } = await import("@earendil-works/pi-coding-agent");
const { fauxAssistantMessage } = await import("@earendil-works/pi-ai");
const native = SessionManager.create(cwd);
native.appendMessage({
  role: "user",
  content: "原生终端历史",
  timestamp: Date.now(),
});
native.appendMessage(fauxAssistantMessage("原生终端回答"));
const original = await readFile(native.getSessionFile());
await writeFile(join(cwd, "visible.txt"), "visible");
await writeFile(join(cwd, ".hidden.txt"), "hidden");
await writeFile(join(cwd, ".gitignore"), "ignored.txt\n");
await writeFile(join(cwd, "ignored.txt"), "ignored");
await promisify(execFile)(
  "git",
  ["-c", "init.templateDir=", "init", "-b", "main", cwd],
  {
    windowsHide: true,
    env: {
      ...process.env,
      GIT_CONFIG_NOSYSTEM: "1",
      GIT_CONFIG_GLOBAL: process.platform === "win32" ? "NUL" : "/dev/null",
    },
  },
);
let app, page;
const errors = [],
  checks = [],
  screenshots = [];
async function launch() {
  app = await electron.launch({
    ...(process.env.PI_DESKTOP_EXE
      ? { executablePath: process.env.PI_DESKTOP_EXE }
      : {}),
    args: process.env.PI_DESKTOP_EXE ? [] : [resolve(".")],
    env: {
      ...process.env,
      HOME: join(root, "home"),
      USERPROFILE: join(root, "home"),
      PI_DESKTOP_TEST_NO_DIALOG: "1",
      PI_DESKTOP_OFFLINE: "1",
      PI_DESKTOP_AGENT_DIR: agentDir,
      PI_DESKTOP_DATA_DIR: data,
    },
  });
  page = await app.firstWindow();
  page.on("pageerror", (error) => errors.push(String(error)));
  await page.waitForFunction(() => !!window.desktop);
}
const call = (method, params = {}, requestId) =>
  page.evaluate(
    ({ method, params, requestId }) =>
      window.desktop.invoke(method, params, requestId),
    { method, params, requestId },
  );
const snap = (id) => call("host.snapshot", { conversationId: id });
async function idle(id) {
  for (let i = 0; i < 400; i++) {
    const state = await snap(id);
    if (state.state === "idle") return state;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error("agent did not settle");
}
async function check(name, fn) {
  await fn();
  checks.push(name);
  console.log("PASS", name);
}
async function shot(name) {
  const path = `docs/evidence/screenshots/session-interop-${process.env.PI_DESKTOP_EXE ? "packaged-" : ""}${name}.png`;
  await page.screenshot({ path });
  screenshots.push(path);
}
await mkdir("docs/evidence/screenshots", { recursive: true });
await launch();
let project, conversation, background, terminal;
try {
  await check(
    "native session discovery is read-only and desktop writes remain readable by native Pi",
    async () => {
      project = await call("projects.add", { path: cwd });
      let list = await call("conversations.list", { projectId: project.id });
      const discoveryPaths = {
        requestedRoot,
        root,
        fixtureCwd: cwd,
        projectCwd: project.path,
        agentDir,
        fixtureSessionDir: native.getSessionDir(),
        projectSessionDir: SessionManager.create(project.path).getSessionDir(),
      };
      assert.equal(
        project.path,
        cwd,
        "Fixture and desktop cwd differ: " + JSON.stringify(discoveryPaths),
      );
      assert.equal(
        list.length,
        1,
        "Native session discovery failed: " + JSON.stringify(discoveryPaths),
      );
      conversation = list[0];
      assert.equal(conversation.sessionFile, native.getSessionFile());
      assert.deepEqual(await readFile(native.getSessionFile()), original);
      const opened = await call("conversations.open", {
        conversationId: conversation.id,
      });
      assert(JSON.stringify(opened.messages).includes("原生终端回答"));
      await call("chat.send", {
        conversationId: conversation.id,
        text: "桌面追加消息",
      });
      await idle(conversation.id);
      assert(
        JSON.stringify(
          SessionManager.open(native.getSessionFile()).getEntries(),
        ).includes("桌面追加消息"),
      );
    },
  );
  await check(
    "idle Host reloads terminal additions; stale writes refuse external changes",
    async () => {
      const writer = SessionManager.open(native.getSessionFile());
      writer.appendMessage({
        role: "user",
        content: "终端新记录",
        timestamp: Date.now(),
      });
      writer.appendMessage(fauxAssistantMessage("终端新回答"));
      const refreshed = await snap(conversation.id);
      assert(JSON.stringify(refreshed.messages).includes("终端新回答"));
      const writer2 = SessionManager.open(native.getSessionFile());
      writer2.appendMessage({
        role: "user",
        content: "外部改写保护",
        timestamp: Date.now(),
      });
      writer2.appendMessage(fauxAssistantMessage("外部保护回答"));
      const bytes = await readFile(native.getSessionFile());
      await assert.rejects(
        call("chat.send", {
          conversationId: conversation.id,
          text: "不应覆盖外部记录",
        }),
        /外部程序改写/,
      );
      assert.equal((await call("recovery.list")).length, 0);
      assert.deepEqual(await readFile(native.getSessionFile()), bytes);
      // Reopen reads the external leaf without creating a restore journal.
      await call("conversations.open", { conversationId: conversation.id });
      assert(
        JSON.stringify((await snap(conversation.id)).messages).includes(
          "外部保护回答",
        ),
      );
    },
  );
  await check(
    "different-directory parallel tasks, same-directory exclusion, guidance and terminal input",
    async () => {
      const backgroundCwd = join(root, "并行项目");
      await mkdir(backgroundCwd);
      const backgroundProject = await call("projects.add", {
        path: backgroundCwd,
      });
      const sibling = (
        await call("conversations.create", {
          projectId: project.id,
          title: "同目录互斥",
        })
      ).conversation;
      background = (
        await call("conversations.create", {
          projectId: backgroundProject.id,
          title: "后台任务",
        })
      ).conversation;
      await call("settings.save", {
        settings: {
          activeProject: project.id,
          workspaces: { [project.id]: { activeConversation: conversation.id } },
        },
      });
      await page.reload();
      await page.waitForFunction(
        (id) => document.querySelector(".breadcrumb")?.dataset.projectId === id,
        project.id,
      );
      await page.getByLabel(`展开项目 ${backgroundProject.name}`).click();
      await page.getByTitle(conversation.title, { exact: true }).click();
      await call("chat.send", {
        conversationId: background.id,
        text: "/offline-slow 后台任务",
      });
      await call("chat.send", {
        conversationId: conversation.id,
        text: "/offline-slow 前台任务",
      });
      await assert.rejects(
        call("chat.send", {
          conversationId: sibling.id,
          text: "同目录不能并行",
        }),
        /同一目录/,
      );
      assert.equal((await snap(background.id)).state, "running");
      assert.equal((await snap(conversation.id)).state, "running");
      await page.getByLabel("Agent 正在工作").first().waitFor();
      await assert.rejects(
        call("chat.send", {
          conversationId: conversation.id,
          text: "重复任务",
        }),
        /此对话已有任务/,
      );
      await assert.rejects(
        call("options.set", {
          conversationId: conversation.id,
          thinking: "high",
        }),
        /同一目录/,
      );
      terminal = await call("terminals.create", { projectId: project.id });
      await call("terminals.write", {
        terminalId: terminal.id,
        text: `Set-Content -LiteralPath '${join(cwd, "terminal-live.txt").replaceAll("'", "''")}' -Value 'LIVE_TERMINAL'\r`,
      });
      for (let i = 0; i < 100; i++) {
        if (
          (
            await readFile(join(cwd, "terminal-live.txt"), "utf8").catch(
              () => "",
            )
          ).includes("LIVE_TERMINAL")
        )
          break;
        await new Promise((r) => setTimeout(r, 30));
      }
      assert(
        (await readFile(join(cwd, "terminal-live.txt"), "utf8")).includes(
          "LIVE_TERMINAL",
        ),
      );
      await page.getByLabel("消息输入").fill("请优先检查配置文件");
      await page.getByLabel("消息输入").press("Enter");
      await page.getByText("指导消息等待送达", { exact: true }).waitFor();
      await shot("parallel-guidance");
      const final = await idle(conversation.id);
      assert(
        final.messages.some(
          (m) =>
            m.role === "user" &&
            JSON.stringify(m.content).includes("请优先检查配置文件"),
        ),
      );
      assert(
        JSON.stringify(final.messages).includes(
          "已收到指导：请优先检查配置文件",
        ),
      );
      await idle(background.id);
      await page.getByLabel("工作已完成，等待验收").waitFor();
      await shot("completed");
      await page.getByTitle("后台任务", { exact: true }).click();
      await page
        .getByLabel("工作已完成，等待验收")
        .waitFor({ state: "hidden" });
      await call("terminals.close", { terminalId: terminal.id });
    },
  );
  await check(
    "tool summaries expose targets without expanding arguments; removed rail and settings persistence",
    async () => {
      await page.getByTitle(conversation.title, { exact: true }).click();
      await page.getByLabel("消息输入").fill("/offline-read visible.txt");
      await page.getByLabel("发送消息").click();
      await idle(conversation.id);
      await page
        .locator(".tool-target")
        .filter({ hasText: "visible.txt" })
        .first()
        .waitFor();
      assert.equal(await page.locator(".rail").count(), 0);
      assert.equal(
        (await page.locator(".brand").innerText()).trim(),
        "DESKTOP",
      );
      assert.equal(
        await page.locator(".directory-scroll input[type=checkbox]").count(),
        0,
      );
      assert.equal(
        await page
          .locator('.directory-scroll button[title=".hidden.txt"]')
          .count(),
        0,
      );
      assert.equal(
        await page
          .locator('.directory-scroll button[title="ignored.txt"]')
          .count(),
        0,
      );
      await page.getByTitle("设置", { exact: true }).click();
      await page.getByLabel("显示隐藏文件", { exact: true }).check();
      await page.getByLabel("显示忽略文件", { exact: true }).check();
      await page
        .getByRole("button", { name: "Agent 管理", exact: true })
        .click();
      await page.locator(".agent-panel").waitFor();
      await page.getByLabel("关闭对话框").click();
      assert.deepEqual((await call("settings.get")).fileVisibility, {
        hidden: true,
        ignored: true,
      });
      await app.close();
      await launch();
      await page.getByTitle(conversation.title, { exact: true }).waitFor();
      await page.getByTitle(conversation.title, { exact: true }).click();
      await page.waitForFunction(
        () => !!document.querySelector('[aria-label="模型"]')?.value,
      );
      await page
        .locator('.directory-scroll button[title=".hidden.txt"]')
        .waitFor();
      await page
        .locator('.directory-scroll button[title="ignored.txt"]')
        .waitFor();
      await page.getByTitle("设置", { exact: true }).click();
      assert(
        await page.getByLabel("显示隐藏文件", { exact: true }).isChecked(),
      );
      assert(
        await page.getByLabel("显示忽略文件", { exact: true }).isChecked(),
      );
      await page.getByLabel("关闭对话框").click();
    },
  );
  await check(
    "terminal theme switches in place and workspace stays within six window sizes",
    async () => {
      await page.getByRole("button", { name: "新建终端", exact: true }).click();
      for (const [width, height] of [
        [1280, 800],
        [1440, 900],
        [1920, 1080],
      ]) {
        await app.evaluate(
          ({ BrowserWindow }, size) =>
            BrowserWindow.getAllWindows()[0].setSize(...size),
          [width, height],
        );
        for (const theme of ["light", "dark"]) {
          if (
            (await page.evaluate(
              () => document.documentElement.dataset.theme,
            )) !== theme
          )
            await page.getByTitle("切换主题", { exact: true }).click();
          await page.waitForTimeout(150);
          const metrics = await page.evaluate(() => ({
            overflow: document.documentElement.scrollWidth > innerWidth,
            bg: getComputedStyle(document.querySelector(".terminal-pane"))
              .backgroundColor,
            xterm: getComputedStyle(document.querySelector(".xterm-viewport"))
              .backgroundColor,
            input: document
              .querySelector('[aria-label="消息输入"]')
              .getBoundingClientRect().bottom,
            height: innerHeight,
          }));
          assert.equal(metrics.overflow, false);
          assert(metrics.input < metrics.height);
          assert.equal(
            metrics.bg,
            theme === "light" ? "rgb(247, 247, 245)" : "rgb(20, 20, 20)",
          );
          assert.equal(metrics.xterm, metrics.bg);
          await shot(`${width}-${height}-${theme}`);
        }
      }
    },
  );
  await check(
    "legacy desktop copies publish durably without deleting originals; restart and tombstones deduplicate",
    async () => {
      const legacyDir = join(root, "legacy");
      await mkdir(legacyDir);
      const legacy = SessionManager.create(cwd, legacyDir);
      legacy.appendMessage({
        role: "user",
        content: "旧桌面历史",
        timestamp: Date.now(),
      });
      legacy.appendMessage(fauxAssistantMessage("保留历史"));
      await app.evaluate(({ dialog }, file) => {
        dialog.showOpenDialog = async () => ({
          canceled: false,
          filePaths: [file],
        });
      }, legacy.getSessionFile());
      const imported = await call("conversations.import", {
        projectId: project.id,
      });
      const backup = await readFile(imported.sessionFile);
      const list = await call("conversations.list", { projectId: project.id });
      const migrated = list.find((c) => c.id === imported.id);
      assert.equal(dirname(migrated.sessionFile), native.getSessionDir());
      assert.deepEqual(await readFile(migrated.sessionFile), backup);
      assert.deepEqual(await readFile(imported.sessionFile), backup);
      await call("conversations.delete", { conversationId: imported.id });
      assert(
        !(await call("conversations.list", { projectId: project.id })).some(
          (c) => c.sessionId === imported.sessionId,
        ),
      );
      await app.close();
      await launch();
      const after = await call("conversations.list", { projectId: project.id });
      assert.equal(
        after.filter((c) => c.sessionId === native.getSessionId()).length,
        1,
      );
      assert(!after.some((c) => c.id === imported.id));
      assert.deepEqual(
        await readFile(
          join(native.getSessionDir(), basename(imported.sessionFile)),
        ),
        backup,
      );
    },
  );
  assert.deepEqual(errors, []);
  await writeFile(
    `docs/evidence/session-interop${process.env.PI_DESKTOP_EXE ? "-packaged" : ""}.json`,
    JSON.stringify(
      {
        date: new Date().toISOString(),
        requestedRoot,
        root,
        executable: process.env.PI_DESKTOP_EXE ?? "source build",
        checks,
        screenshots,
        pageErrors: errors,
      },
      null,
      2,
    ),
  );
} finally {
  await app?.close().catch(() => {});
}
