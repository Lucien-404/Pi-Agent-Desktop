import { _electron as electron } from "playwright";
import { mkdtemp, mkdir, writeFile, readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import assert from "node:assert/strict";
import { parse } from "yaml";

const root = await mkdtemp(join(tmpdir(), "Pi IDA 兼容 "));
const agentDir = join(root, "agent"),
  cwd = join(root, "项目"),
  dataDir = join(root, "data");
await Promise.all([
  mkdir(join(agentDir, "profiles"), { recursive: true }),
  mkdir(join(agentDir, "extensions"), { recursive: true }),
  mkdir(join(cwd, ".pi/profiles"), { recursive: true }),
]);
const userFile = join(agentDir, "profiles/Reverse_Engineer.md");
const projectFile = join(cwd, ".pi/profiles/ProjectReverse.md");
const profile = (name) =>
  `---\nname: ${name}\ndescription: IDA regression\ntools: []\nskills: []\nextensions: [ida-mcp]\nmcp: [ida-pro-mcp]\ncustom-field: preserve\n---\nOffline identity`;
await writeFile(userFile, profile("Reverse_Engineer"));
await writeFile(projectFile, profile("ProjectReverse"));
// Reproduce the installed Hex-Rays widget's public API usage, not its MCP
// process: never import user extensions or connect to a real IDA instance.
await writeFile(
  join(agentDir, "extensions/ida-mcp.ts"),
  `export default pi => {
  let redraw, state, mounted = false;
  const key = 'ida-mcp:status-bar';
  pi.on('session_shutdown',(_e,ctx)=>ctx.ui.setWidget(key,undefined));
  pi.registerTool({name:'ida_probe',label:'IDA probe',description:'Offline IDA status probe',parameters:{type:'object',properties:{state:{type:'string'}}},execute:async(_id,args,_signal,_update,ctx)=>{
    if(args.state==='clear') {ctx.ui.setWidget(key,undefined); mounted=false;}
    else if(args.state==='unsupported') ctx.ui.setWidget('unknown-widget',()=>{throw new Error('MUST_NOT_EXECUTE')});
    else if(args.state==='broken') {mounted=false; ctx.ui.setWidget(key,()=>{throw new Error('BAD_IDA_COMPONENT')});}
    else {
      state='starting…';
      if(!mounted) {mounted=true; ctx.ui.setWidget(key,(tui,theme)=>{
        redraw=()=>tui.requestRender();
        return {invalidate(){},dispose(){ctx.ui.setStatus('ida-disposed','yes')},render(){return [theme.fg('accent',theme.bold('Hex-Rays IDA MCP')), '\\u001b[32m'+state+'\\u001b[0m']}};
      },{placement:'belowEditor'});} else redraw?.();
      await new Promise(r=>setTimeout(r,250));
      state=args.state==='error'?'startup failed: offline fixture':'ready'; redraw?.();
    }
    return {content:[{type:'text',text:'IDA_PROBE_OK'}]};
  }});
}`,
);
// Stale adapter discovery files must never activate an unselected server.
await writeFile(
  join(agentDir, "mcp-cache.json"),
  JSON.stringify({ servers: { "ida-pro-mcp": { tools: ["old_tool"] } } }),
);
let app, page, conversation, project;
const checks = [],
  errors = [],
  suffix = process.env.PI_DESKTOP_EXE ? "-packaged" : "";
const env = Object.fromEntries(
  Object.entries(process.env).filter(
    ([key]) => !/(?:API_KEY|TOKEN|SECRET|PASSWORD)/i.test(key),
  ),
);
async function launch() {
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
      PI_DESKTOP_AGENT_DIR: agentDir,
      PI_DESKTOP_DATA_DIR: dataDir,
      PI_DESKTOP_OFFLINE: "1",
      PI_DESKTOP_TEST_NO_DIALOG: "1",
    },
  });
  page = await app.firstWindow();
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.waitForFunction(() => !!window.desktop);
}
const call = (method, params = {}) =>
  page.evaluate(({ method, params }) => window.desktop.invoke(method, params), {
    method,
    params,
  });
const snapshot = () =>
  call("host.snapshot", { conversationId: conversation.id });
async function check(name, fn) {
  await fn();
  checks.push(name);
  console.log("PASS", name);
}
async function openAgent(name) {
  await page.getByTitle("设置", { exact: true }).click();
  await page.getByRole("button", { name: "Agent 管理", exact: true }).click();
  await page
    .locator(".agent-panel aside button")
    .filter({ has: page.getByText(name, { exact: true }) })
    .click();
}
async function removeMissing(file) {
  const checkbox = page.getByRole("checkbox", {
    name: "ida-pro-mcp（未发现，可取消）",
    exact: true,
  });
  assert(await checkbox.isChecked());
  await checkbox.uncheck();
  await page.getByRole("button", { name: "保存并校验", exact: true }).click();
  await page
    .getByText(
      "已写入配置文件并校验；当前对话仍使用原权限，点击“激活此 Agent”应用新配置。",
      { exact: true },
    )
    .waitFor();
  const content = await readFile(file, "utf8"),
    metadata = parse(content.split("---")[1]);
  assert.deepEqual(metadata.mcp, []);
  assert.deepEqual(metadata.extensions, ["ida-mcp"]);
  assert.equal(metadata["custom-field"], "preserve");
  assert(content.endsWith("Offline identity"));
}
async function tool(state) {
  await call("chat.send", {
    conversationId: conversation.id,
    text: `/offline-tool ${JSON.stringify({ name: "ida_probe", arguments: { state } })}`,
  });
  for (let i = 0; i < 200; i++) {
    const snap = await snapshot();
    if (snap.state === "idle") return snap;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error("tool idle timeout");
}
try {
  await launch();
  project = await call("projects.add", { path: cwd, trusted: true });
  conversation = (await call("conversations.create", { projectId: project.id }))
    .conversation;
  await call("settings.save", {
    settings: {
      activeProject: project.id,
      activeConversation: conversation.id,
    },
  });
  await call("profiles.activate", {
    conversationId: conversation.id,
    name: "Reverse_Engineer",
    expectedRevision: (await snapshot()).revision,
  });
  await page.reload();
  await page.waitForFunction(
    () =>
      document.querySelector('select[aria-label="Agent"]')?.value ===
      "Reverse_Engineer",
  );
  await check(
    "missing MCP reference reports source; extension tools remain active",
    async () => {
      const snap = await snapshot();
      assert(
        snap.warnings.some(
          (w) => w.includes("ida-pro-mcp 尚未配置") && w.includes(userFile),
        ),
      );
      assert(snap.tools.includes("ida_probe"));
      assert(!snap.tools.some((t) => t.includes("old_tool")));
    },
  );
  await check(
    "Agent settings writes removal to the actual user Profile without changing the running grant",
    async () => {
      await openAgent("Reverse_Engineer");
      await removeMissing(userFile);
      assert(
        (await snapshot()).warnings.some((w) =>
          w.includes("ida-pro-mcp 尚未配置"),
        ),
      );
      await page.getByLabel("关闭对话框").click();
    },
  );
  await app.close();
  await launch();
  await check(
    "restart preserves historical policy and explains changed source; explicit reload adopts saved config",
    async () => {
      const old = await snapshot();
      assert(old.warnings.some((w) => w.includes("权限快照")));
      assert(old.warnings.some((w) => w.includes("配置文件已变化")));
      await page
        .getByLabel("Agent", { exact: true })
        .selectOption("__reload_agent__");
      await page.waitForFunction(
        () => !document.querySelector('select[aria-label="Agent"]')?.disabled,
      );
      const fresh = await snapshot();
      assert.equal(fresh.profile, "Reverse_Engineer");
      assert(fresh.tools.includes("ida_probe"));
      assert(
        !fresh.warnings.some(
          (w) => w.includes("ida-pro-mcp") || w.includes("配置文件已变化"),
        ),
      );
    },
  );
  await check(
    "project Profile settings also persists removal, and reactivation clears stale references",
    async () => {
      await openAgent("ProjectReverse");
      await removeMissing(projectFile);
      await page
        .getByRole("button", { name: "激活此 Agent", exact: true })
        .click();
      await page.getByRole("dialog").waitFor({ state: "hidden" });
      assert.equal((await snapshot()).profile, "ProjectReverse");
      assert(
        !(await snapshot()).warnings.some((w) => w.includes("ida-pro-mcp")),
      );
    },
  );
  await check(
    "IDA component renders live ready/error text, survives page refresh and clears/disposes",
    async () => {
      await tool("ready");
      const status = page.getByLabel("扩展状态");
      await status.getByText(/Hex-Rays IDA MCP\s+ready/).waitFor();
      let snap = await snapshot();
      assert.deepEqual(snap.widgets["ida-mcp:status-bar"], [
        "Hex-Rays IDA MCP",
        "ready",
      ]);
      assert(!snap.warnings.some((w) => w.includes("无法在桌面显示")));
      await page.reload();
      await page
        .getByLabel("扩展状态")
        .getByText(/Hex-Rays IDA MCP\s+ready/)
        .waitFor();
      await tool("error");
      await page.getByText(/startup failed: offline fixture/).waitFor();
      await tool("clear");
      snap = await snapshot();
      assert.equal(snap.widgets["ida-mcp:status-bar"], undefined);
      assert.equal(snap.extensionStatus["ida-disposed"], "yes");
      assert(
        snap.messages.some((m) => JSON.stringify(m).includes("IDA_PROBE_OK")),
      );
    },
  );
  await check(
    "unknown interactive factories stay unexecuted; broken status degrades without blocking tools",
    async () => {
      await tool("unsupported");
      assert(
        (await snapshot()).warnings.some((w) => w.includes("unknown-widget")),
      );
      await tool("broken");
      assert(
        (await snapshot()).warnings.some((w) =>
          w.includes("无法转换为桌面文本"),
        ),
      );
      await tool("ready");
      await page
        .getByLabel("扩展状态")
        .getByText(/Hex-Rays IDA MCP\s+ready/)
        .waitFor();
    },
  );
  assert.deepEqual(errors, []);
  // The failure-path checks deliberately leave diagnostic warnings. Reload
  // through the product transition before capturing the normal ready state.
  await call("profiles.activate", {
    conversationId: conversation.id,
    name: "ProjectReverse",
    expectedRevision: (await snapshot()).revision,
  });
  await tool("ready");
  await page
    .getByLabel("扩展状态")
    .getByText(/Hex-Rays IDA MCP\s+ready/)
    .waitFor();
  assert.deepEqual((await snapshot()).warnings, []);
  await mkdir("docs/evidence/screenshots", { recursive: true });
  const screenshot = `docs/evidence/screenshots/ida-compat${suffix}.png`;
  await page.screenshot({ path: screenshot });
  await writeFile(
    `docs/evidence/ida-compat${suffix}.json`,
    JSON.stringify(
      {
        date: new Date().toISOString(),
        root,
        executable: process.env.PI_DESKTOP_EXE ?? "source build",
        checks,
        screenshot,
        pageErrors: errors,
      },
      null,
      2,
    ),
  );
} finally {
  await app?.close();
}
