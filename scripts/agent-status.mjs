import { _electron as electron } from "playwright";
import { mkdtemp, mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import assert from "node:assert/strict";

const root = await mkdtemp(join(tmpdir(), "Pi 原生工作状态 "));
const agentDir = join(root, "agent"),
  home = join(root, "home"),
  cwd = join(root, "项目"),
  cwd2 = join(root, "另一个项目");
await mkdir(join(agentDir, "profiles"), { recursive: true });
await mkdir(join(agentDir, "extensions"));
await mkdir(cwd);
await mkdir(cwd2);
await mkdir(home);
await writeFile(
  join(agentDir, "profiles/Pentest.md"),
  "---\nname: Pentest\ndescription: isolated UI regression\ntools: []\nskills: []\nextensions: [status-fixture]\nmcp: []\n---\nOffline fixture",
);
// Reproduce the public non-TUI/RPC branch used by pi-subagents without loading
// any installed extension, spawning a child agent or reading user credentials.
await writeFile(
  join(agentDir, "extensions/status-fixture.ts"),
  `export default pi=>{
  pi.on('session_start',(_e,ctx)=>{
    ctx.ui.setStatus('mcp','\\u001b[32mMCP: ready\\u001b[0m');
    if(ctx.mode!=='rpc') ctx.ui.setWidget('subagents',()=>({render:()=>[]}));
    else ctx.ui.setWidget('subagents',['PI_SUBAGENT_ASYNC_JSON:'+JSON.stringify({kind:'pi-subagents.async-status-snapshot',version:1,runs:[{label:'reviewer',state:'running',activity:{currentTool:'read'}}]})]);
  });
  pi.registerTool({name:'status_probe',label:'status probe',description:'Offline delayed tool',parameters:{type:'object',properties:{fail:{type:'boolean'}}},execute:async(_id,args,_signal,update,ctx)=>{
    ctx.ui.setWidget('progress',['工具阶段更新']);
    ctx.ui.setStatus('progress','工具正在运行');
    try {
      update?.({content:[{type:'text',text:'STATUS_TOOL_PARTIAL'}]});
      await new Promise(r=>setTimeout(r,args.fail?200:6000));
      if(args.fail) throw new Error('EXPECTED_TOOL_FAILURE');
      return {content:[{type:'text',text:'STATUS_TOOL_OK'}]};
    } finally { ctx.ui.setWidget('progress',undefined); ctx.ui.setStatus('progress',undefined); }
  }});
}`,
);
const app = await electron.launch({
  ...(process.env.PI_DESKTOP_EXE
    ? { executablePath: process.env.PI_DESKTOP_EXE }
    : {}),
  args: process.env.PI_DESKTOP_EXE ? [] : [resolve(".")],
  env: {
    ...process.env,
    HOME: home,
    USERPROFILE: home,
    PI_DESKTOP_DATA_DIR: join(root, "data"),
    PI_DESKTOP_AGENT_DIR: agentDir,
    PI_DESKTOP_OFFLINE: "1",
    PI_DESKTOP_TEST_NO_DIALOG: "1",
  },
});
const page = await app.firstWindow();
await page.waitForFunction(() => !!window.desktop);
const call = (method, params = {}) =>
  page.evaluate(({ method, params }) => window.desktop.invoke(method, params), {
    method,
    params,
  });
const checks = [],
  screenshots = [],
  pageErrors = [];
const prefix = process.env.PI_DESKTOP_EVIDENCE_PREFIX ?? "agent-status";
const suffix = process.env.PI_DESKTOP_EXE ? "-packaged" : "";
page.on("pageerror", (e) => pageErrors.push(String(e)));
const check = async (name, fn) => {
  await fn();
  checks.push(name);
  console.log("PASS", name);
};
const status = page.getByLabel("Agent 工作状态", { exact: true });
const waitStatus = (text) =>
  page.waitForFunction(
    (text) =>
      document
        .querySelector('[aria-label="Agent 工作状态"]')
        ?.textContent.includes(text),
    text,
  );
const waitIdle = async (id) => {
  for (let i = 0; i < 200; i++) {
    const snap = await call("host.snapshot", { conversationId: id });
    if (snap.state === "idle") return snap;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error("idle timeout");
};
await mkdir("docs/evidence/screenshots", { recursive: true });
const shot = async (name) => {
  const path = `docs/evidence/screenshots/${prefix}${suffix}-${name}.png`;
  await page.screenshot({ path });
  screenshots.push(path);
};
let project, conversation, other;
try {
  await check(
    "RPC activation preserves selected extension tools, status and human-readable widgets",
    async () => {
      project = await call("projects.add", { path: cwd, trusted: true });
      other = await call("projects.add", { path: cwd2, trusted: true });
      conversation = (
        await call("conversations.create", { projectId: project.id })
      ).conversation;
      await call("conversations.create", { projectId: other.id });
      const initial = await call("host.snapshot", {
        conversationId: conversation.id,
      });
      const activated = await call("profiles.activate", {
        conversationId: conversation.id,
        name: "Pentest",
        expectedRevision: initial.revision,
      });
      assert(activated.tools.includes("status_probe"));
      assert.equal(activated.extensionStatus.mcp, "MCP: ready");
      await call("settings.save", {
        settings: {
          activeProject: project.id,
          activeConversation: conversation.id,
        },
      });
      await page.reload();
      await waitStatus("待命中");
      await page
        .getByLabel("扩展状态")
        .getByText("reviewer · 运行中 · 正在调用 read", { exact: true })
        .waitFor();
      assert(
        !(await page.locator("body").innerText()).includes(
          "PI_SUBAGENT_ASYNC_JSON:",
        ),
      );
      assert((await status.getAttribute("title")).includes("MCP: ready"));
    },
  );
  await page.evaluate(() => {
    window.__agentStatusEvents = [];
    window.desktop.subscribe((e) => {
      if (e.type === "agentStatus")
        window.__agentStatusEvents.push({ id: e.conversationId, ...e.payload });
    });
  });
  await check(
    "reading shows only its label before the first output, and a running tool fills in its open row",
    async () => {
      await page.getByLabel("消息输入").fill("/offline-slow 状态测试");
      await page.getByLabel("发送消息", { exact: true }).click();
      await waitStatus("正在读取");
      assert.equal(await status.innerText(), "正在读取");
      await shot("reading-dark");
      await waitStatus("待命中");
      await page
        .getByLabel("消息输入")
        .fill('/offline-tool {"name":"status_probe","arguments":{}}');
      await page.getByLabel("发送消息", { exact: true }).click();
      await waitStatus("正在调用 status_probe");
      await page
        .getByLabel("扩展状态")
        .getByText("工具阶段更新", { exact: true })
        .waitFor();
      const tool = page.locator(".tool-output", {
        has: page.locator(".tool-heading", { hasText: /^status_probe$/ }),
      });
      const spinner = tool.getByLabel("正在执行工具");
      await spinner.waitFor();
      assert.equal(await tool.count(), 1);
      assert.equal(await tool.locator("summary").innerText(), "status_probe");
      assert.equal(
        await spinner.evaluate((el) => getComputedStyle(el).animationName),
        "spin",
      );
      await tool.locator("summary").click();
      assert.equal(await tool.locator(".disclosure-body").innerText(), "");
      assert.equal(await tool.evaluate((el) => el.open), true);
      assert(await spinner.isVisible());
      await app.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows()[0].setSize(1280, 800),
      );
      await shot("tool-dark");
      await page.getByTitle("切换主题").click();
      await shot("tool-light");
      await waitStatus("待命中");
      await tool.locator(".tool-result").getByText("STATUS_TOOL_OK").waitFor();
      assert.equal(await tool.count(), 1);
      assert.equal(await spinner.count(), 0);
      assert(await tool.getByLabel("工具执行成功").isVisible());
      assert.equal(await tool.evaluate((el) => el.open), true);
      await page.getByText("工具已完成。", { exact: true }).waitFor();
      const final = await waitIdle(conversation.id);
      assert(JSON.stringify(final.messages).includes("STATUS_TOOL_OK"));
      assert.deepEqual(final.activity, { phase: "idle", tools: [] });
      assert.equal(
        await page.getByText("工具阶段更新", { exact: true }).count(),
        0,
      );
      const events = await page.evaluate(() => window.__agentStatusEvents);
      for (const phase of [
        "reading",
        "answering",
        "toolwait",
        "tools",
        "continuing",
        "idle",
      ])
        assert(
          events.some(
            (e) => e.id === conversation.id && e.activity.phase === phase,
          ),
          phase,
        );
      const toolIndex = events.findIndex((e) => e.activity.phase === "tools");
      assert(
        events.slice(toolIndex + 1).some((e) => e.activity.phase === "reading"),
      );
    },
  );
  await check(
    "tool failures and cancellation clear activity; project switching and stale Hosts do not leak status",
    async () => {
      await call("chat.send", {
        conversationId: conversation.id,
        text: '/offline-tool {"name":"status_probe","arguments":{"fail":true}}',
      });
      await waitIdle(conversation.id);
      const failure = page.locator(".tool-output.failed");
      await failure.getByLabel("工具执行失败").waitFor();
      assert.equal(
        await failure.locator("summary").innerText(),
        "status_probe",
      );
      assert.equal(await failure.getByLabel("正在执行工具").count(), 0);
      const activeConversation = await page
        .locator(".conversation-row.active .conversation-open")
        .getAttribute("title");
      await page.getByLabel("消息输入").fill("/offline-slow 取消测试");
      await page.getByLabel("发送消息", { exact: true }).click();
      await waitStatus("正在读取");
      const toggle = page.getByLabel(`展开项目 ${other.name}`, { exact: true });
      await toggle.click();
      await page
        .locator(".project-group")
        .filter({ has: toggle })
        .locator(".conversation-open")
        .click();
      await waitStatus("待命中");
      assert(!(await status.innerText()).includes("正在调用"));
      await page
        .locator(".project-group")
        .filter({
          has: page.getByLabel(`展开项目 ${project.name}`, { exact: true }),
        })
        .getByTitle(activeConversation, { exact: true })
        .click();
      await page.getByRole("button", { name: "暂停生成", exact: true }).click();
      await waitStatus("待命中");
      assert.deepEqual((await waitIdle(conversation.id)).activity.tools, []);
      await app.evaluate(
        ({ BrowserWindow }, id) =>
          BrowserWindow.getAllWindows()[0].webContents.send("desktop:event", {
            protocolVersion: 1,
            type: "agentStatus",
            conversationId: id,
            hostGeneration: "retired-host",
            sequence: 999999,
            payload: { activity: { phase: "tools", tools: ["STALE_TOOL"] } },
          }),
        conversation.id,
      );
      assert(!(await status.innerText()).includes("STALE_TOOL"));
    },
  );
  await check(
    "status fits six theme/size combinations without shifting the composer or adding page overflow",
    async () => {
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
        for (const theme of ["dark", "light"]) {
          if (
            (await page.evaluate(
              () => document.documentElement.dataset.theme,
            )) !== theme
          )
            await page.getByTitle("切换主题").click();
          const bounds = await status.boundingBox();
          const input = await page.getByLabel("消息输入").boundingBox();
          assert(
            bounds &&
              bounds.height <= 20 &&
              input &&
              input.y + input.height < height - 20,
          );
          assert.equal(
            await page.evaluate(
              () => document.documentElement.scrollWidth > window.innerWidth,
            ),
            false,
          );
          await shot(`${width}-${height}-${theme}`);
        }
      }
      assert.deepEqual(pageErrors, []);
    },
  );
  await writeFile(
    `docs/evidence/${prefix}${suffix}.json`,
    JSON.stringify(
      {
        generatedAt: new Date().toISOString(),
        root,
        executable: process.env.PI_DESKTOP_EXE,
        checks,
        screenshots,
        pageErrors,
      },
      null,
      2,
    ),
  );
} catch (error) {
  console.error(error);
  await page.screenshot({ path: join(root, "failure.png") }).catch(() => {});
  throw error;
} finally {
  await app.close();
}
