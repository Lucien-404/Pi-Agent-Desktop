import { _electron as electron } from "playwright";
import { mkdtemp, mkdir, writeFile, readFile } from "node:fs/promises";
import { createServer } from "node:net";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import assert from "node:assert/strict";

const root = await mkdtemp(join(tmpdir(), "Pi 项目与兼容 "));
const agentDir = join(root, "agent"),
  dataDir = join(root, "data"),
  cwd = join(root, "项目一"),
  cwd2 = join(root, "项目二");
await Promise.all([
  mkdir(join(agentDir, "profiles"), { recursive: true }),
  mkdir(join(agentDir, "extensions"), { recursive: true }),
  mkdir(cwd),
  mkdir(cwd2),
]);
const profile = (name, fields = "") =>
  `---\nname: ${name}\ndescription: regression\ntools: []\nskills: []\nextensions: []\nmcp: []\n${fields}---\nOffline test`;
await writeFile(
  join(agentDir, "extensions/fleet.ts"),
  `export default pi => {
  pi.on('session_start',(_e,ctx)=>{
    // pi-subagents SubagentFleetStatus.setContext checks only hasUI and method presence.
    const unsubscribe=ctx.ui.onTerminalInput(()=>undefined); unsubscribe();
    ctx.ui.setWidget('fleet',()=>{throw new Error('TERMINAL_FACTORY_MUST_NOT_RUN')});
    ctx.ui.setWorkingMessage('ready'); ctx.ui.notify('EXTENSION_WARNING_ONLY','warning');
  });
  pi.registerTool({name:'fleet_probe',label:'fleet',description:'isolated',parameters:{type:'object',properties:{}},execute:async()=>({content:[{type:'text',text:'FLEET_TOOL_OK'}]})});
}`,
);
await writeFile(
  join(agentDir, "profiles/Pentest.md"),
  profile("Pentest").replace("extensions: []", "extensions: [fleet]"),
);
await writeFile(
  join(agentDir, "profiles/Unrestricted.md"),
  "---\nname: Unrestricted\ndescription: all omitted\n---\nOffline",
);
await writeFile(join(agentDir, "profiles/Empty.md"), profile("Empty"));
const server = createServer();
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const port = server.address().port;
await new Promise((r) => server.close(r));
await writeFile(
  join(agentDir, "mcp.json"),
  JSON.stringify({
    mcpServers: {
      "ida-pro-mcp": { url: `http://127.0.0.1:${port}/mcp` },
      healthy: {
        command: process.execPath,
        args: [
          resolve("tests/fixtures/mcp-server.mjs"),
          join(root, "healthy-started"),
        ],
      },
      denied: {
        command: process.execPath,
        args: [
          resolve("tests/fixtures/mcp-server.mjs"),
          join(root, "denied-started"),
        ],
      },
    },
  }),
);
await writeFile(
  join(agentDir, "profiles/reverse_engineer.md"),
  profile("reverse_engineer").replace("mcp: []", "mcp: [ida-pro-mcp, healthy]"),
);
let app, page;
const checks = [],
  pageErrors = [];
const launch = async () => {
  const env = Object.fromEntries(
    Object.entries(process.env).filter(
      ([key]) => !/(?:API_KEY|TOKEN|SECRET|PASSWORD)/i.test(key),
    ),
  );
  app = await electron.launch({
    ...(process.env.PI_DESKTOP_EXE
      ? { executablePath: process.env.PI_DESKTOP_EXE }
      : {}),
    args: process.env.PI_DESKTOP_EXE ? [] : [resolve(".")],
    env: {
      ...env,
      HOME: root,
      USERPROFILE: root,
      PI_CODING_AGENT_DIR: agentDir,
      PI_DESKTOP_DATA_DIR: dataDir,
      PI_DESKTOP_AGENT_DIR: agentDir,
      PI_DESKTOP_OFFLINE: "1",
      PI_DESKTOP_TEST_NO_DIALOG: "1",
    },
  });
  page = await app.firstWindow();
  page.on("pageerror", (e) => pageErrors.push(String(e)));
  await page.waitForFunction(() => !!window.desktop);
};
const call = (method, params = {}) =>
  page.evaluate(({ method, params }) => window.desktop.invoke(method, params), {
    method,
    params,
  });
const check = async (name, fn) => {
  await fn();
  checks.push(name);
  console.log("PASS", name);
};
let project, conversation, snap, defaultModel;
try {
  await launch();
  await check(
    "named project creation, directory cancellation, accordion and project conversation actions",
    async () => {
      await page.getByRole("button", { name: "新建项目", exact: true }).click();
      await page.getByLabel("项目名称", { exact: true }).fill("研究项目");
      await app.evaluate(({ dialog }, path) => {
        dialog.showOpenDialog = async () => ({
          canceled: false,
          filePaths: [path],
        });
      }, cwd);
      await page
        .getByRole("dialog")
        .getByRole("button", { name: "选择工作目录", exact: true })
        .click();
      assert.equal(
        await page.getByLabel("工作目录", { exact: true }).inputValue(),
        cwd,
      );
      await page.getByRole("button", { name: "创建项目", exact: true }).click();
      await page.getByLabel("展开项目 研究项目", { exact: true }).waitFor();
      project = (await call("projects.list"))[0];
      assert.equal(project.name, "研究项目");
      await page.getByLabel("新建对话 研究项目", { exact: true }).click();
      await page.waitForFunction(
        () => !document.querySelector('[aria-label="Agent"]')?.disabled,
      );
      conversation = (
        await call("conversations.list", { projectId: project.id })
      )[0];
      snap = await call("host.snapshot", { conversationId: conversation.id });
      await page.getByLabel("展开项目 研究项目", { exact: true }).click();
      assert.equal(
        await page
          .getByLabel("展开项目 研究项目")
          .getAttribute("aria-expanded"),
        "false",
      );
      await page.getByLabel("展开项目 研究项目", { exact: true }).click();
      const before = await call("projects.list");
      await page.getByRole("button", { name: "新建项目", exact: true }).click();
      await app.evaluate(({ dialog }) => {
        dialog.showOpenDialog = async () => ({ canceled: true, filePaths: [] });
      });
      await page
        .getByRole("dialog")
        .getByRole("button", { name: "选择工作目录", exact: true })
        .click();
      assert.equal(
        await page.getByLabel("工作目录", { exact: true }).inputValue(),
        "",
      );
      await page.keyboard.press("Escape");
      assert.deepEqual(await call("projects.list"), before);
      await call("projects.update", { projectId: project.id, trusted: true });
    },
  );
  await check(
    "Pentest initialization keeps terminal listeners harmless and decorative factories unexecuted",
    async () => {
      snap = await call("profiles.activate", {
        conversationId: conversation.id,
        name: "Pentest",
        expectedRevision: snap.revision,
      });
      assert.equal(snap.profile, "Pentest");
      assert(snap.tools.includes("fleet_probe"));
      assert(snap.warnings.some((w) => w.includes("fleet")));
      await call("chat.send", {
        conversationId: conversation.id,
        text: '/offline-tool {"name":"fleet_probe","arguments":{}}',
        expectedRevision: snap.revision,
      });
      for (let i = 0; i < 100; i++) {
        snap = await call("host.snapshot", { conversationId: conversation.id });
        if (snap.state === "idle") break;
        await new Promise((r) => setTimeout(r, 50));
      }
      assert(JSON.stringify(snap.messages).includes("FLEET_TOOL_OK"));
    },
  );
  await check(
    "offline MCP warns while healthy selected tools still execute; unselected service never starts",
    async () => {
      snap = await call("profiles.activate", {
        conversationId: conversation.id,
        name: "reverse_engineer",
        expectedRevision: snap.revision,
      });
      assert.equal(snap.profile, "reverse_engineer");
      assert(snap.warnings.some((w) => w.includes("ida-pro-mcp")));
      assert(snap.tools.includes("mcp__healthy__probe"));
      assert(!snap.tools.some((t) => t.startsWith("mcp__ida")));
      await assert.rejects(readFile(join(root, "denied-started")));
      await call("chat.send", {
        conversationId: conversation.id,
        text: '/offline-tool {"name":"mcp__healthy__probe","arguments":{"text":"HEALTHY_OK"}}',
        expectedRevision: snap.revision,
      });
      for (let i = 0; i < 100; i++) {
        snap = await call("host.snapshot", { conversationId: conversation.id });
        if (snap.state === "idle") break;
        await new Promise((r) => setTimeout(r, 50));
      }
      assert(JSON.stringify(snap.messages).includes("MCP_REAL_RESULT"));
      await page.reload();
      await page.locator(".warning-banner").waitFor();
      assert.equal(
        await page
          .getByRole("button", { name: "重试打开对话", exact: true })
          .count(),
        0,
      );
    },
  );
  await check(
    "omitted capability fields activate all; explicit empty fields deny; form toggles persist exact lists",
    async () => {
      snap = await call("profiles.activate", {
        conversationId: conversation.id,
        name: "Unrestricted",
        expectedRevision: snap.revision,
      });
      assert(snap.tools.includes("fleet_probe"));
      assert(snap.tools.includes("read"));
      assert(snap.tools.includes("mcp__healthy__probe"));
      await page.reload();
      await page.waitForFunction(
        () => document.querySelector('[aria-label="Agent"]')?.value === "Unrestricted",
      );
      await page.getByTitle("设置", { exact: true }).click();
      await page
        .getByRole("button", { name: "Agent 管理", exact: true })
        .click();
      await page
        .getByRole("button", { name: "Unrestricted", exact: false })
        .click();
      const boxes = page.locator(".agent-panel fieldset input[type=checkbox]");
      assert((await boxes.count()) > 0);
      for (const box of await boxes.all()) assert(await box.isChecked());
      const read = page
        .locator(".agent-panel")
        .getByLabel("read", { exact: true });
      await read.uncheck();
      assert(!(await read.isChecked()));
      assert(
        await page
          .locator(".agent-panel")
          .getByLabel("edit", { exact: true })
          .isChecked(),
      );
      await page
        .getByRole("button", { name: "保存并校验", exact: true })
        .click();
      await page
        .getByText("已写入配置文件并校验；当前对话仍使用原权限，点击“激活此 Agent”应用新配置。", { exact: true })
        .waitFor();
      await page.keyboard.press("Escape");
      snap = await call("profiles.activate", {
        conversationId: conversation.id,
        name: "Empty",
        expectedRevision: snap.revision,
      });
      assert.deepEqual(snap.tools, []);
    },
  );
  await check(
    "model dropdown saves default, app restart applies it over session model, invalid default warns",
    async () => {
      await page.reload();
      await page.waitForFunction(
        () => document.querySelector('[aria-label="模型"]')?.disabled === false,
      );
      snap = await call("host.snapshot", { conversationId: conversation.id });
      const alternate = snap.models.find((m) => m.id !== snap.model.id);
      assert(
        alternate,
        "two offline models are required to verify the startup override",
      );
      await page
        .getByLabel("模型", { exact: true })
        .selectOption(alternate.provider + "/" + alternate.id);
      await page.waitForFunction(
        (id) =>
          document
            .querySelector('[aria-label="模型"]')
            ?.value.endsWith("/" + id),
        alternate.id,
      );
      defaultModel = { provider: alternate.provider, id: alternate.id };
      await page
        .getByLabel("模型", { exact: true })
        .selectOption("__set_default__");
      await page.waitForFunction(() =>
        document
          .querySelector('[aria-label="模型"]')
          ?.textContent.includes("清除默认模型"),
      );
      assert.deepEqual((await call("settings.get")).defaultModel, defaultModel);
      const previous = snap.model;
      await page
        .getByLabel("模型", { exact: true })
        .selectOption(previous.provider + "/" + previous.id);
      await page.waitForFunction(
        (id) =>
          document
            .querySelector('[aria-label="模型"]')
            ?.value.endsWith("/" + id),
        previous.id,
      );
      assert.notDeepEqual(
        (await call("host.snapshot", { conversationId: conversation.id }))
          .model,
        defaultModel,
      );
      await app.close();
      await launch();
      await page.waitForFunction(
        () => document.querySelector('[aria-label="模型"]')?.disabled === false,
      );
      snap = await call("host.snapshot", { conversationId: conversation.id });
      assert.deepEqual(snap.model, defaultModel);
      const entries = (await readFile(snap.sessionFile, "utf8"))
        .trim()
        .split("\n")
        .map(JSON.parse);
      assert(
        entries.some((e) => e.customType === "pi-desktop-session-options"),
      );
      await call("settings.save", {
        settings: { defaultModel: { provider: "missing", id: "missing" } },
      });
      await app.close();
      await launch();
      await page.locator(".warning-banner").waitFor();
      snap = await call("host.snapshot", { conversationId: conversation.id });
      assert(snap.warnings.some((w) => w.includes("默认模型")));
      await assert.rejects(
        call("settings.save", {
          settings: { defaultModel: { provider: "", id: 3 } },
        }),
      );
      await call("settings.save", { settings: { defaultModel: null } });
    },
  );
  if (process.env.PI_DESKTOP_EXTENSION_ROOT)
    await check(
      "installed pi-subagents and pi-mcp-adapter initialize in isolated HOME without credentials",
      async () => {
        const source = process.env.PI_DESKTOP_EXTENSION_ROOT;
        await writeFile(
          join(agentDir, "settings.json"),
          JSON.stringify({
            packages: [
              join(source, "pi-subagents"),
              join(source, "pi-mcp-adapter"),
            ],
          }),
        );
        await writeFile(
          join(agentDir, "profiles/InstalledPentest.md"),
          profile("InstalledPentest").replace(
            "extensions: []",
            "extensions: [pi-subagents, pi-mcp-adapter]",
          ),
        );
        snap = await call("host.snapshot", { conversationId: conversation.id });
        snap = await call("profiles.activate", {
          conversationId: conversation.id,
          name: "InstalledPentest",
          expectedRevision: snap.revision,
        });
        assert.equal(snap.profile, "InstalledPentest");
        assert(snap.tools.some((t) => /subagent/.test(t)));
        assert(!snap.error);
        await call("chat.send", {
          conversationId: conversation.id,
          text: "isolated installed extension startup",
          expectedRevision: snap.revision,
        });
        for (let i = 0; i < 200; i++) {
          snap = await call("host.snapshot", {
            conversationId: conversation.id,
          });
          if (snap.state === "idle") break;
          await new Promise((r) => setTimeout(r, 50));
        }
        assert.equal(snap.state, "idle");
        assert(!snap.error);
        snap = await call("profiles.activate", {
          conversationId: conversation.id,
          name: "Empty",
          expectedRevision: snap.revision,
        });
      },
    );
  await check(
    "multiple project groups and cross-project delete preserve active project and files",
    async () => {
      const second = await call("projects.add", {
        path: cwd2,
        name: "第二项目",
      });
      await page.reload();
      await page.getByLabel("展开项目 第二项目", { exact: true }).waitFor();
      await page.getByLabel("新建对话 第二项目", { exact: true }).click();
      await page.waitForFunction(() =>
        document.querySelector(".breadcrumb")?.textContent.includes("第二项目"),
      );
      await page.getByLabel("删除项目 研究项目", { exact: true }).click();
      await page.getByRole("button", { name: "取消", exact: true }).click();
      assert.equal((await call("projects.list")).length, 2);
      await page.getByLabel("删除项目 研究项目", { exact: true }).click();
      await page
        .getByRole("button", { name: "确认删除项目", exact: true })
        .click();
      await page
        .getByLabel("展开项目 研究项目", { exact: true })
        .waitFor({ state: "detached" });
      assert(
        (await page.locator(".breadcrumb").innerText()).includes("第二项目"),
      );
      assert.equal((await call("projects.list"))[0].id, second.id);
      assert(
        (await readFile(snap.sessionFile, "utf8")).includes("FLEET_TOOL_OK"),
      );
    },
  );
  await check(
    "six theme/size layouts keep composer visible and page free of errors",
    async () => {
      for (const name of ["Web 应用研究", "逆向分析"]) {
        const path = join(root, name);
        await mkdir(path);
        const extra = await call("projects.add", { path, name });
        await call("conversations.create", {
          projectId: extra.id,
          title: "整理研究笔记",
        });
      }
      const active = (await call("projects.list")).find(
        (p) => p.name === "第二项目",
      );
      const chats = await call("conversations.list", { projectId: active.id });
      await call("conversations.update", {
        conversationId: chats[0].id,
        title: "梳理项目结构与开发计划",
      });
      await call("conversations.create", {
        projectId: active.id,
        title: "检查 Agent 配置与连接状态",
      });
      await page.reload();
      await page.getByLabel("展开项目 逆向分析", { exact: true }).waitFor();
      await page.getByLabel("消息输入", { exact: true }).waitFor();
      for (const [width, height] of [
        [1280, 800],
        [1440, 900],
        [1920, 1080],
      ])
        for (const theme of ["dark", "light"]) {
          await app.evaluate(
            ({ BrowserWindow }, { width, height }) =>
              BrowserWindow.getAllWindows()[0].setSize(width, height),
            { width, height },
          );
          await page.evaluate(
            (theme) => (document.documentElement.dataset.theme = theme),
            theme,
          );
          assert.equal(
            await page.evaluate(
              () => document.documentElement.scrollWidth > innerWidth,
            ),
            false,
          );
          const box = await page
            .getByLabel("消息输入", { exact: true })
            .boundingBox();
          assert(box && box.y + box.height <= height);
          await page.screenshot({
            path: `docs/evidence/screenshots/desktop-updates-${width}-${height}-${theme}.png`,
          });
        }
      assert.deepEqual(pageErrors, []);
    },
  );
  await writeFile(
    `docs/evidence/desktop-updates${process.env.PI_DESKTOP_EXE ? "-packaged" : ""}.json`,
    JSON.stringify(
      {
        generatedAt: new Date().toISOString(),
        version: JSON.parse(await readFile("package.json", "utf8")).version,
        root,
        executable: process.env.PI_DESKTOP_EXE,
        installedExtensionRoot: process.env.PI_DESKTOP_EXTENSION_ROOT,
        checks,
        pageErrors,
      },
      null,
      2,
    ),
  );
} catch (error) {
  if (page)
    await page.screenshot({ path: join(root, "failure.png") }).catch(() => {});
  console.error("Evidence root:", root);
  throw error;
} finally {
  await app?.close();
}
