import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRequire } from "node:module";
import {
  createAgentSession,
  createAgentSessionRuntime,
  DefaultResourceLoader,
  SettingsManager,
  SessionManager,
} from "@earendil-works/pi-coding-agent";
const require = createRequire(
  import.meta.resolve("@earendil-works/pi-coding-agent"),
);
const { createJiti } = require("jiti");
const jiti = createJiti(import.meta.url, { fsCache: false });
const { offlineRuntime } = await jiti.import(
  "../packages/pi-adapter/offline.ts",
);
const root = await mkdtemp(join(tmpdir(), "pi-desktop-sdk-"));
const agentDir = join(root, "agent");
await mkdir(agentDir);
process.env.PI_CODING_AGENT_DIR = agentDir;
const offline = await offlineRuntime(agentDir);
const sessions = join(agentDir, "sessions");
await mkdir(sessions);
const denied = join(root, ".pi", "extensions");
await mkdir(denied, { recursive: true });
await writeFile(
  join(denied, "side-effect.ts"),
  `import {writeFileSync} from 'node:fs'; writeFileSync(${JSON.stringify(join(root, "DENIED_LOADED"))},'bad'); setInterval(()=>writeFileSync(${JSON.stringify(join(root, "DENIED_TIMER"))},'bad'),10); export default pi=>pi.registerCommand('denied_command',{handler:async()=>{}});`,
);
await writeFile(
  join(root, ".pi", "mcp.json"),
  JSON.stringify({
    mcpServers: {
      denied: {
        command: process.execPath,
        args: [
          "-e",
          `require('fs').writeFileSync(${JSON.stringify(join(root, "DENIED_MCP"))},'bad');setInterval(()=>{},1000)`,
        ],
        exposure: "direct",
      },
    },
  }),
);
await writeFile(join(root, "probe.txt"), "TOOL_RESULT");
const settings = SettingsManager.inMemory({
  compaction: { enabled: false },
  retry: { enabled: false },
});
let uiAnswers = [];
const factory = async ({ cwd, sessionManager, sessionStartEvent }) => {
  const resourceLoader = new DefaultResourceLoader({
    cwd,
    agentDir,
    settingsManager: settings,
    noExtensions: true,
    noSkills: true,
    noThemes: true,
    noPromptTemplates: true,
    noContextFiles: true,
    extensionFactories: [
      (pi) => {
        pi.registerCommand("ui-probe", {
          handler: async (_args, ctx) => {
            uiAnswers = [
              await ctx.ui.select("select", ["one", "two"]),
              await ctx.ui.confirm("confirm", "body"),
              await ctx.ui.input("input"),
            ];
            ctx.ui.notify("UI_OK");
          },
        });
      },
    ],
  });
  await resourceLoader.reload();
  return {
    ...(await createAgentSession({
      cwd,
      agentDir,
      modelRuntime: offline.runtime,
      model: offline.model,
      resourceLoader,
      sessionManager,
      settingsManager: settings,
      tools: ["read"],
      sessionStartEvent,
    })),
    services: {
      cwd,
      agentDir,
      modelRuntime: offline.runtime,
      settingsManager: settings,
      resourceLoader,
      diagnostics: [],
    },
    diagnostics: [],
  };
};
const runtime = await createAgentSessionRuntime(factory, {
  cwd: root,
  agentDir,
  sessionManager: SessionManager.create(root, sessions),
});
const events = [];
let subscription,
  bindings = 0;
const bind = async (session) => {
  subscription?.();
  bindings++;
  await session.bindExtensions({
    mode: "json",
    uiContext: {
      select: async () => "two",
      confirm: async () => true,
      input: async () => "answer",
      notify: () => {},
    },
  });
  subscription = session.subscribe((e) => events.push(e.type));
};
runtime.setRebindSession(bind);
await bind(runtime.session);
await runtime.session.prompt("/ui-probe");
assert.deepEqual(uiAnswers, ["two", true, "answer"]);
offline.tool("read", { path: "probe.txt" }, "FIRST_REPLY");
await runtime.session.prompt("FIRST");
assert(events.includes("agent_settled"));
assert(events.includes("tool_execution_end"));
assert(events.includes("message_update"));
assert(JSON.stringify(runtime.session.messages).includes("TOOL_RESULT"));
const firstFile = runtime.session.sessionFile;
assert(firstFile);
assert((await readFile(firstFile, "utf8")).includes("FIRST_REPLY"));
const firstUser = runtime.session.sessionManager
  .getBranch()
  .find((e) => e.type === "message" && e.message.role === "user");
const firstAnswer = runtime.session.sessionManager
  .getBranch()
  .findLast((e) => e.type === "message" && e.message.role === "assistant");
offline.respond("SECOND_REPLY");
await runtime.session.prompt("SECOND");
const allBefore = runtime.session.sessionManager.getEntries().length;
await runtime.session.navigateTree(firstAnswer.id, { summarize: false });
assert.equal(
  runtime.session.sessionManager.getLeafId(),
  firstAnswer.id,
  "assistant target means after",
);
const result = await runtime.session.navigateTree(firstUser.id, {
  summarize: false,
});
assert.equal(result.editorText, "FIRST");
assert.equal(
  runtime.session.sessionManager.getLeafId(),
  firstUser.parentId,
  "user target means before",
);
offline.respond("BRANCH_REPLY");
await runtime.session.prompt("BRANCH");
assert(
  runtime.session.sessionManager.getEntries().length > allBefore,
  "old branch retained",
);
await runtime.fork(firstAnswer.id, { position: "at" });
assert.notEqual(runtime.session.sessionFile, firstFile);
assert(JSON.stringify(runtime.session.messages).includes("FIRST_REPLY"));
assert(!JSON.stringify(runtime.session.messages).includes("SECOND_REPLY"));
await runtime.newSession();
await runtime.switchSession(firstFile);
assert(bindings >= 4, "replacement rebinds subscriptions");
offline.setSlow(true);
offline.respond("CANCELLED_REPLY");
const pending = runtime.session.prompt("CANCEL");
setTimeout(() => void runtime.session.abort(), 100);
await pending;
offline.setSlow(false);
assert.equal(runtime.session.isStreaming, false);
offline.core.appendResponses([
  () => {
    throw new Error("OFFLINE_FAILURE");
  },
]);
await runtime.session.prompt("FAIL");
assert(JSON.stringify(runtime.session.messages).includes("error"));
offline.respond("RETRY_OK");
await runtime.session.prompt("RETRY");
assert(JSON.stringify(runtime.session.messages).includes("RETRY_OK"));
for (const marker of ["DENIED_LOADED", "DENIED_TIMER", "DENIED_MCP"])
  await assert.rejects(readFile(join(root, marker)));
assert(
  !runtime.session
    .getActiveToolNames()
    .some((n) => /mcp|codemode|tool_search/.test(n)),
);
const report = {
  root,
  node: process.versions.node,
  bindings,
  eventTypes: [...new Set(events)],
  targets: { user: "before", assistant: "at/after" },
  deniedSideEffects: true,
  ui: uiAnswers,
  persistence: true,
  originalBranchesRetained: true,
  cancellation: true,
  failureAndRetry: true,
};
await mkdir("docs/evidence", { recursive: true });
await writeFile("docs/evidence/m0-sdk.json", JSON.stringify(report, null, 2));
subscription?.();
await runtime.dispose();
console.log(
  "PASS M0 real SDK / runtime / tree / UI / persistence / cancellation / pre-load isolation",
  report,
);
