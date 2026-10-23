/** End-to-end public-hook regressions with a real Pi SessionManager; no network. */
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SessionManager } from "@earendil-works/pi-coding-agent";
import { loadSource } from "./load-source.mjs";
const { AgentManager } = loadSource("../src/agent-manager.ts");
const factory = loadSource("../index.ts").default;
const { ContextManager, profileContextKey, partitionMessages, repairToolPairs, CHECKPOINT_KEY } = loadSource("../src/context-manager.ts");
const { buildBaseSystemPrompt, isolatePromptOptions } = loadSource("../src/prompt-manager.ts");
const { filterPayloadTools, snapshotRequest, restoreRequest } = loadSource("../src/request-policy.ts");
const { ProviderBoundary } = loadSource("../src/provider-boundary.ts");
const { buildAnchorIndex, filterForeignPrompt, filterPayloadSystemPrompt, registrationSnapshot } = loadSource("../src/prompt-filter.ts");
const { parseAgentFile, discoverAgents } = loadSource("../src/agent-loader.ts");
const { extensionIdsFromSource, mcpServerOwnerOf, buildToolDomainIndex, resolveToolDomains } = loadSource("../src/extension-manager.ts");
const { compactPartition, splitForCompaction } = loadSource("../src/compaction-manager.ts");
let checks = 0;
function test(name, fn) { fn(); checks++; console.log(`PASS ${name}`); }
async function asyncTest(name, fn) { await fn(); checks++; console.log(`PASS ${name}`); }
const root = mkdtempSync(join(tmpdir(), "pi-profile-tests-"));
const oldAgentDir = process.env.PI_CODING_AGENT_DIR;
process.env.PI_CODING_AGENT_DIR = join(root, "agent");
const profileDir = join(root, ".pi", "profiles");
mkdirSync(profileDir, { recursive: true });
const profile = (name, extra = {}) => ({ name, description: name, systemPrompt: `IDENTITY_${name}`,
  history: "private", extensions: [], mcp: [], source: "project", filePath: join(profileDir, `${name}.md`), ...extra });
const builtin = (name) => ({ name, description: name, sourceInfo: { source: "builtin", path: `<builtin:${name}>` } });
const ext = (name, owner) => ({ name, description: name, sourceInfo: { source: "extension", path: join(root, "extensions", owner, "index.ts") } });
const user = (content, timestamp = Date.now()) => ({ role: "user", content, timestamp });
const usage = { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, totalTokens: 2, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } };
const assistant = (content, timestamp = Date.now()) => ({ role: "assistant", content, timestamp, api: "openai-completions", provider: "test", model: "base", usage, stopReason: "stop" });
function harness() {
  const sm = SessionManager.inMemory(root);
  const commands = new Map(), hooks = new Map();
  const models = [{ provider: "test", id: "base" }, { provider: "test", id: "other" }];
  let model = models[0], thinking = "low", active = ["read"], busy = false;
  let tools = [builtin("read"), builtin("bash"), ext("alpha_probe", "alpha"), ext("beta_probe", "beta")];
  const notifications = [], broadcasts = [], statuses = new Map();
  const ctx = { cwd: root, mode: "rpc", hasUI: true,
    get model() { return model; }, isIdle: () => !busy, sessionManager: sm,
    modelRegistry: { find: (provider, id) => models.find((m) => m.provider === provider && m.id === id),
      complete: async () => assistant([{ type: "text", text: "OWN_SUMMARY" }]) },
    ui: { notify: (text) => notifications.push(text), select: async () => undefined,
      setStatus: (key, text) => { if (text === undefined) statuses.delete(key); else statuses.set(key, text); } },
    getSystemPromptOptions: () => ({ cwd: root, selectedTools: [...active], toolSnippets: Object.fromEntries(tools.map((t) => [t.name, t.description])), skills: [] }),
  };
  const pi = { on: (name, fn) => { const fns = hooks.get(name) ?? []; fns.push(fn); hooks.set(name, fns); },
    registerCommand: (name, cmd) => commands.set(name, cmd), registerShortcut: () => {}, getCommands: () => [],
    getAllTools: () => tools, getActiveTools: () => [...active], setActiveTools: (names) => { active = [...names]; },
    getThinkingLevel: () => thinking, setThinkingLevel: (level) => { thinking = level; },
    setModel: async (next) => { model = next; return true; }, appendEntry: (type, data) => sm.appendCustomEntry(type, structuredClone(data)),
    events: { emit: (_name, data) => broadcasts.push(data) },
  };
  return { sm, pi, ctx, commands, notifications, broadcasts, statuses,
    get active() { return active; }, get model() { return model; }, get thinking() { return thinking; },
    set busy(value) { busy = value; }, set tools(value) { tools = value; }, get tools() { return tools; },
    hook: async (name, event = {}) => { let result; for (const fn of hooks.get(name) ?? []) { const next = await fn(event, ctx); if (next !== undefined) result = next; } return result; },
  };
}
try {
  await asyncTest("A → B → A: history partitions resume without sharing or deleting transcript", async () => {
    const h = harness(), manager = new AgentManager(h.pi);
    const a = profile("a", { model: "test/other", thinking: "high", extensions: ["alpha"] });
    const b = profile("b", { tools: [], skills: [] });
    manager.state.setDiscovery({ agents: [a, b], invalid: [], globalDir: "", projectDir: null });
    h.sm.appendMessage(user("DEFAULT_SECRET"));
    assert.equal((await manager.activate("a", h.ctx)).ok, true);
    const aKey = manager.state.getContextKey();
    h.sm.appendMessage(user("A_SECRET"));
    assert.equal((await manager.activate("b", h.ctx)).ok, true);
    const bKey = manager.state.getContextKey();
    h.sm.appendMessage(user("B_SECRET"));
    assert.equal(h.model.id, "base"); assert.equal(h.thinking, "low"); assert.deepEqual(h.active, []);
    assert.deepEqual(partitionMessages(h.sm.getBranch(), bKey).map((m) => m.content), ["B_SECRET"]);
    await manager.activate("a", h.ctx);
    assert.equal(manager.state.getContextKey(), aKey);
    assert.deepEqual(partitionMessages(h.sm.getBranch(), aKey).map((m) => m.content), ["A_SECRET"]);
    await manager.reset(h.ctx);
    assert.deepEqual(h.active, ["read"]);
    assert.deepEqual(partitionMessages(h.sm.getBranch(), "default").map((m) => m.content), ["DEFAULT_SECRET"]);
    assert.equal(h.sm.getBranch().filter((e) => e.type === "message").length, 3);
  });

  await asyncTest("failed/busy activation leaves identity, snapshot and capabilities unchanged", async () => {
    const h = harness(), manager = new AgentManager(h.pi);
    const a = profile("a", { extensions: ["alpha"] }), bad = profile("bad", { model: "test/missing" });
    manager.state.setDiscovery({ agents: [a, bad], invalid: [], globalDir: "", projectDir: null });
    await manager.activate("a", h.ctx);
    const before = structuredClone(manager.state.toPersisted());
    assert.equal((await manager.activate("bad", h.ctx)).ok, false);
    assert.deepEqual(manager.state.toPersisted(), before);
    assert.deepEqual(new Set(h.active), new Set(["read", "bash", "alpha_probe"]));
    h.busy = true;
    assert.equal((await manager.activate("bad", h.ctx)).ok, false);
    assert.equal((await manager.reset(h.ctx)).ok, false);
  });

  await asyncTest("async switches are serialized by rejection, not interleaved commits", async () => {
    const h = harness(), manager = new AgentManager(h.pi);
    manager.state.setDiscovery({ agents: [profile("a", { model: "test/other" }), profile("b")], invalid: [], globalDir: "", projectDir: null });
    let release; h.pi.setModel = () => new Promise((resolve) => { release = resolve; });
    const first = manager.activate("a", h.ctx);
    const second = await manager.activate("b", h.ctx);
    assert.equal(second.ok, false);
    release(true); assert.equal((await first).ok, true); assert.equal(manager.getCurrentName(), "a");
  });

  await asyncTest("snapshot is immutable when discovery changes; explicit reload applies new policy", async () => {
    const h = harness(), manager = new AgentManager(h.pi);
    manager.state.setDiscovery({ agents: [profile("a", { tools: ["read"] })], invalid: [], globalDir: "", projectDir: null });
    await manager.activate("a", h.ctx);
    const oldKey = manager.state.getContextKey();
    writeFileSync(join(profileDir, "a.md"), "---\nname: a\ndescription: changed\nhistory: private\ntools: []\nextensions: []\nmcp: []\n---\nnew prompt");
    manager.load(root); manager.reconcileTools();
    assert.equal(manager.getCurrentProfile().systemPrompt, "IDENTITY_a"); assert.deepEqual(h.active, ["read"]);
    assert.equal((await manager.reload(h.ctx, new Set())).ok, true);
    assert.notEqual(manager.state.getContextKey(), oldKey); assert.deepEqual(h.active, []);
    writeFileSync(join(profileDir, "a.md"), "---\nname: a\ndescription: bad\ntools: [missing]\n---\nbad");
    assert.equal((await manager.reload(h.ctx, new Set())).ok, false);
    assert.equal(manager.getCurrentProfile().systemPrompt, "new prompt"); assert.deepEqual(h.active, []);
  });

  await asyncTest("restore validates changed model/tool references; old state migrates at a boundary", async () => {
    const h = harness(), manager = new AgentManager(h.pi);
    const p = profile("legacy", { tools: ["read"] });
    manager.state.setDiscovery({ agents: [p], invalid: [], globalDir: "", projectDir: null });
    h.sm.appendCustomEntry("agent-profile-state", { currentAgent: "legacy", original: { modelProvider: "test", modelId: "base", thinking: "low", tools: [] } });
    h.sm.appendMessage(user("MIXED_LEGACY_SECRET"));
    await manager.restoreFromSession(h.ctx);
    assert.equal(manager.getCurrentName(), "legacy");
    assert.equal(partitionMessages(h.sm.getBranch(), manager.state.getContextKey()).length, 0);
    assert.equal(h.sm.getBranch().at(-1).data.version, 2);
    manager.state.setDiscovery({ agents: [profile("legacy", { model: "test/missing" })], invalid: [], globalDir: "", projectDir: null });
    await manager.restoreFromSession(h.ctx);
    assert.equal(manager.getCurrentName(), null); assert.deepEqual(h.active, []);
    assert.ok(h.notifications.some((n) => n.includes("Could not restore")));
  });

  test("context key uses exact effective configuration and stable list ordering", () => {
    assert.equal(profileContextKey(profile("a", { tools: ["read", "bash"] })), profileContextKey(profile("a", { tools: ["bash", "read"] })));
    assert.notEqual(profileContextKey(profile("a")), profileContextKey(profile("a", { skills: [] })));
    assert.notEqual(profileContextKey(profile("a")), profileContextKey(profile("a", { systemPrompt: "changed" })));
  });

  test("interrupted history has no orphan tool results or unfinished historical calls", () => {
    const call = { type: "toolCall", id: "call-1", name: "read", arguments: {} };
    const result = { role: "toolResult", toolName: "read", toolCallId: "call-1", content: [{ type: "text", text: "ok" }], timestamp: 1, isError: false };
    assert.equal(repairToolPairs([assistant([call])]).length, 0);
    assert.equal(repairToolPairs([result]).length, 0);
    assert.equal(repairToolPairs([assistant([call]), result]).length, 2);
  });

  await asyncTest("compaction reads only current partition; checkpoint cannot import other history", async () => {
    const h = harness(); let transcript = "";
    h.ctx.modelRegistry.complete = async (_model, context) => { transcript = JSON.stringify(context); return assistant([{ type: "text", text: "ONLY_A_SUMMARY" }]); };
    const marker = (name) => h.sm.appendCustomEntry("agent-profile-state", { version: 2, currentAgent: name, contextKey: name, original: null });
    marker("a"); h.sm.appendMessage(user("A_OLD")); marker("b"); h.sm.appendMessage(user("B_SECRET")); marker("a"); h.sm.appendMessage(user("A_RECENT"));
    const result = await compactPartition({ preparation: { settings: { keepRecentTokens: 1, reserveTokens: 100 }, firstKeptEntryId: h.sm.getLeafId() }, signal: new AbortController().signal }, h.ctx, partitionMessages(h.sm.getBranch(), "a"), "a");
    assert.ok(result.compaction); assert.ok(transcript.includes("A_OLD")); assert.ok(!transcript.includes("B_SECRET"));
    h.sm.appendCompaction(result.compaction.summary, result.compaction.firstKeptEntryId, 100, result.compaction.details, true);
    assert.equal(partitionMessages(h.sm.getBranch(), "a")[0].summary, "ONLY_A_SUMMARY");
    assert.deepEqual(partitionMessages(h.sm.getBranch(), "a").slice(1).map((m) => m.content), ["A_RECENT"]);
    assert.deepEqual(partitionMessages(h.sm.getBranch(), "b").map((m) => m.content), ["B_SECRET"]);
    h.ctx.modelRegistry.complete = async () => { throw new Error("offline"); };
    const failure = await compactPartition({ preparation: { settings: { keepRecentTokens: 1, reserveTokens: 100 } }, signal: new AbortController().signal }, h.ctx, [user("old"), user("recent")], "a");
    assert.equal(failure.cancel, true);
  });

  test("legacy mixed compaction and cross-branch summaries are never replayed", () => {
    const sm = SessionManager.inMemory(root);
    sm.appendCustomEntry("agent-profile-state", { version: 2, currentAgent: "a", contextKey: "a" });
    const id = sm.appendMessage(user("OWN")); sm.appendCompaction("MIXED_SECRET", id, 100);
    sm.branchWithSummary(sm.getLeafId(), "OTHER_BRANCH_SECRET");
    assert.deepEqual(partitionMessages(sm.getBranch(), "a").map((m) => m.content), ["OWN"]);
  });

  test("schema filters cover OpenAI/Anthropic/Google/Bedrock and forced choices", () => {
    const allowed = new Set(["read"]);
    for (const tools of [[{ type: "function", function: { name: "read" } }, { type: "function", function: { name: "hidden" } }], [{ name: "read" }, { name: "hidden" }]]) {
      const p = { tools, tool_choice: { type: "function", name: "hidden" } };
      filterPayloadTools(p, allowed); assert.equal(p.tools.length, 1); assert.equal(p.tool_choice, undefined);
    }
    const google = { tools: [{ functionDeclarations: [{ name: "read" }, { name: "hidden" }] }, { googleSearch: {} }], toolConfig: { functionCallingConfig: { allowedFunctionNames: ["hidden", "read"] } } };
    filterPayloadTools(google, allowed); assert.equal(google.tools.length, 1); assert.equal(google.tools[0].functionDeclarations.length, 1); assert.deepEqual(google.toolConfig.functionCallingConfig.allowedFunctionNames, ["read"]);
    const bedrock = { toolConfig: { tools: [{ toolSpec: { name: "read" } }, { toolSpec: { name: "hidden" } }], toolChoice: { tool: { name: "hidden" } } } };
    filterPayloadTools(bedrock, allowed); assert.equal(bedrock.toolConfig.tools.length, 1); assert.equal(bedrock.toolConfig.toolChoice, undefined);
    const empty = { tools: [{ name: "hidden" }], tool_choice: "required", parallel_tool_calls: true };
    filterPayloadTools(empty, allowed); assert.deepEqual(empty, {});
  });

  test("prepend/replacement/separate/split system blocks cannot bypass prompt policy", () => {
    const injected = "IDENTITY\n<environment_context>BASE</environment_context>";
    const transform = () => "";
    for (const p of [ { system: "FOREIGN\n" + injected }, { instructions: "FULL_REPLACEMENT" },
      { system: [{ type: "text", text: injected.slice(0, 10), cache_control: { type: "ephemeral" } }, { type: "text", text: injected.slice(10) }, { type: "text", text: "SEPARATE_SECRET" }] },
      { systemInstruction: { parts: [{ text: injected }, { text: "SEPARATE_SECRET" }] } },
      { messages: [{ role: "developer", content: injected }, { role: "system", content: "SEPARATE_SECRET" }, { role: "user", content: "KEEP_USER" }] } ]) {
      filterPayloadSystemPrompt(p, injected, transform);
      const json = JSON.stringify(p); assert.ok(json.includes("IDENTITY")); assert.ok(!json.includes("SECRET")); assert.ok(!json.includes("FOREIGN")); assert.ok(!json.includes("FULL_REPLACEMENT"));
      if (p.messages) { assert.equal(p.messages.length, 2); assert.equal(p.messages[1].content, "KEEP_USER"); }
    }
  });

  test("MCP/extension wildcard scopes do not authorize the other prompt domain", () => {
    const tools = [ext("alpha_probe", "alpha"), ext("server_scan", "pi-mcp-adapter")];
    const index = buildAnchorIndex(tools, [], tools.map((t) => t.name), ["server"]);
    assert.equal(filterForeignPrompt("use alpha_probe", index, registrationSnapshot({ mcp: ["*"], extensions: [] })).trim(), "");
    assert.equal(filterForeignPrompt("use server_scan", index, registrationSnapshot({ extensions: ["*"], mcp: [] })).trim(), "");
    assert.equal(filterForeignPrompt("use server_scan", index, registrationSnapshot({ mcp: ["server"] })), "use server_scan");
    assert.equal(mcpServerOwnerOf("a_scan", ["a", "a-mcp"]), null);
    const unknown = buildToolDomainIndex([{ name: "sdk_tool", sourceInfo: { source: "sdk", path: "<sdk:tool>" } }], []);
    assert.deepEqual(resolveToolDomains({ extensions: ["*"] }, unknown).extension, ["sdk_tool"]);
  });

  test("slash command/tool name collisions do not reopen inactive tool references", () => {
    const tool = ext("init", "alpha");
    const index = buildAnchorIndex([tool], [{ name: "init", source: "extension", sourceInfo: tool.sourceInfo }], []);
    const snap = registrationSnapshot({ extensions: ["alpha"] });
    assert.equal(filterForeignPrompt("调用 init 工具", index, snap).trim(), "");
    assert.equal(filterForeignPrompt("Use /init", index, snap), "Use /init");
  });

  await asyncTest("broadcast sees committed identity/boundary; injected messages have target ownership", async () => {
    const h = harness(), manager = new AgentManager(h.pi);
    manager.state.setDiscovery({ agents: [profile("a", { extensions: ["alpha"] })], invalid: [], globalDir: "", projectDir: null });
    let broadcasts = 0;
    h.pi.events.emit = () => {
      broadcasts++; assert.equal(manager.getCurrentName(), "a");
      assert.equal(manager.extensionManager.isExtensionActive("alpha"), true);
      h.sm.appendCustomMessageEntry("alpha", "LISTENER_MESSAGE", false);
      // A subscriber accidentally activates a denied tool. Reconciliation must close it.
      h.pi.setActiveTools(h.tools.map((tool) => tool.name));
    };
    await manager.activate("a", h.ctx);
    assert.equal(broadcasts, 1); assert.ok(!h.active.includes("beta_probe"));
    assert.ok(partitionMessages(h.sm.getBranch(), manager.state.getContextKey()).some((m) => m.content === "LISTENER_MESSAGE"));
  });

  await asyncTest("malformed session snapshots do not crash restoration or broaden empty tools", async () => {
    const h = harness(), manager = new AgentManager(h.pi);
    manager.state.setDiscovery({ agents: [profile("a")], invalid: [], globalDir: "", projectDir: null });
    h.sm.appendCustomEntry("agent-profile-state", { currentAgent: "a", original: { tools: "bad", thinking: {} } });
    await manager.restoreFromSession(h.ctx);
    assert.equal(manager.getCurrentName(), "a");
    await manager.reset(h.ctx); assert.deepEqual(h.active, []);
  });

  test("canonical package metadata recognizes nested entry points and scoped aliases", () => {
    const dir = join(root, "pkg"); mkdirSync(join(dir, "nested"), { recursive: true });
    writeFileSync(join(dir, "package.json"), JSON.stringify({ name: "@acme/actual", pi: { extensions: ["nested/entry.ts"] } }));
    assert.deepEqual(extensionIdsFromSource({ source: "local", origin: "package", path: join(dir, "nested", "entry.ts"), baseDir: dir }), ["@acme/actual", "actual", "pkg"]);
    assert.deepEqual(extensionIdsFromSource({ source: "npm:@acme/actual@1.0.0", path: "other" }), ["@acme/actual", "actual"]);
  });

  test("profile parser rejects coercions/null/mixed wildcard/reserved names", () => {
    for (const fields of ["skills: [1]", "extensions: [false]", "mcp: [null]", "tools: [read, '*']", "tools: null", "skills: ['*']"]) {
      assert.ok(parseAgentFile(`---\nname: test\ndescription: test\n${fields}\n---\nbody`, "x.md", "user").errors.length);
    }
    assert.ok(parseAgentFile("---\nname: reset\ndescription: test\n---\nbody", "x.md", "user").errors.length);
  });

  test("invalid project override cannot silently fall back to global profile", () => {
    const globalDir = join(process.env.PI_CODING_AGENT_DIR, "profiles"); mkdirSync(globalDir, { recursive: true });
    writeFileSync(join(globalDir, "same.md"), "---\nname: overridden\ndescription: global\n---\nglobal");
    writeFileSync(join(profileDir, "different.md"), "---\nname: overridden\ndescription: project\ntools: [1]\n---\nproject");
    assert.ok(!discoverAgents(root).agents.some((p) => p.name === "overridden"));
  });

  await asyncTest("actual factory: pending messages, dynamic activation, schema and execution defense", async () => {
    writeFileSync(join(profileDir, "runtime.md"), "---\nname: runtime\ndescription: runtime\ntools: [read]\nskills: []\nextensions: [alpha]\n---\nRUNTIME_IDENTITY");
    const h = harness(); factory(h.pi); await h.hook("session_start");
    await h.commands.get("agent").handler("runtime", h.ctx);
    const own = user("CURRENT_REQUEST", 100); await h.hook("message_end", { message: own });
    const options = h.ctx.getSystemPromptOptions(); options.skills = [{ name: "hidden-skill", description: "SKILL_SECRET", filePath: join(root, "skills", "hidden", "SKILL.md"), baseDir: join(root, "skills", "hidden"), disableModelInvocation: false }];
    const before = await h.hook("before_agent_start", { systemPromptOptions: options, systemPrompt: buildBaseSystemPrompt(options) });
    assert.ok(!before.systemPrompt.includes("SKILL_SECRET"));
    const context = await h.hook("context", { messages: [user("IGNORED_OLD_HISTORY"), own] });
    assert.deepEqual(context.messages.map((m) => m.content), ["CURRENT_REQUEST"]);
    h.sm.appendMessage(own);
    const second = await h.hook("context", { messages: [own] }); assert.equal(second.messages.length, 1);
    h.tools = [...h.tools, ext("beta_dynamic", "beta"), ext("alpha_dynamic", "alpha")];
    h.pi.setActiveTools(h.tools.map((t) => t.name));
    const payload = { system: before.systemPrompt + "\n\nuse beta_dynamic", tools: h.tools.map((t) => ({ name: t.name })), messages: [{ role: "user", content: "KEEP" }] };
    await h.hook("before_provider_request", { payload });
    assert.ok(!payload.system.includes("beta_dynamic")); assert.ok(!payload.tools.some((t) => t.name === "beta_dynamic")); assert.ok(payload.tools.some((t) => t.name === "alpha_dynamic"));
    assert.equal((await h.hook("tool_call", { toolName: "beta_dynamic", input: {} })).block, true);
    assert.equal(await h.hook("tool_call", { toolName: "alpha_dynamic", input: {} }), undefined);
    assert.equal((await h.hook("tool_call", { toolName: "read", input: { path: options.skills[0].filePath } })).block, true);
    assert.equal((await h.hook("input", { text: "/skill:hidden-skill" })).action, "handled");
    const gate = globalThis.__PI_AGENT_PROFILE__;
    assert.equal(gate.contributeSystemPrompt("beta", "B_SECRET"), false);
    assert.equal(gate.contributeSystemPrompt("alpha", "UNANCHORED_OWN_CONFIG"), true);
    const p = { instructions: before.systemPrompt }; await h.hook("before_provider_request", { payload: p });
    assert.ok(p.instructions.includes("UNANCHORED_OWN_CONFIG"));
    await h.hook("agent_settled");
    await h.hook("session_shutdown"); assert.equal(globalThis.__PI_AGENT_PROFILE__, undefined);
  });

  test("prompt builder sanitizes stale flat guidelines and skill/snippet metadata", () => {
    const tools = [builtin("read"), { ...ext("hidden_probe", "beta"), promptGuidelines: ["HIDDEN_GUIDELINE"] }];
    const options = isolatePromptOptions({ cwd: root, selectedTools: ["read", "hidden_probe"], toolSnippets: { read: "read", hidden_probe: "HIDDEN_SNIPPET" }, promptGuidelines: ["HIDDEN_GUIDELINE", "USER_GUIDELINE"], skills: [] }, profile("a"), new Set(["read"]), tools);
    const prompt = buildBaseSystemPrompt(options);
    assert.ok(!prompt.includes("HIDDEN")); assert.ok(prompt.includes("USER_GUIDELINE"));
  });

  await asyncTest("shared is the default: A → B → reset retains conversation; private never joins it", async () => {
    const h = harness(), manager = new AgentManager(h.pi);
    const a = profile("shared-a", { history: undefined }), b = profile("shared-b", { history: undefined, tools: [] });
    const privateProfile = profile("private-c");
    manager.state.setDiscovery({ agents: [a, b, privateProfile], invalid: [], globalDir: "", projectDir: null });
    h.sm.appendMessage(user("DEFAULT_TOPIC"));
    assert.equal((await manager.activate(a.name, h.ctx)).ok, true);
    h.sm.appendMessage(user("A_TOPIC"));
    await manager.activate(b.name, h.ctx);
    h.sm.appendMessage(user("B_TOPIC"));
    assert.deepEqual(partitionMessages(h.sm.getBranch(), manager.state.getContextKey()).map((m) => m.content), ["DEFAULT_TOPIC", "A_TOPIC", "B_TOPIC"]);
    await manager.activate(privateProfile.name, h.ctx);
    h.sm.appendMessage(user("PRIVATE_TOPIC"));
    await manager.activate(a.name, h.ctx);
    assert.ok(!JSON.stringify(partitionMessages(h.sm.getBranch(), "default")).includes("PRIVATE_TOPIC"));
    await manager.reset(h.ctx);
    assert.equal(h.sm.getBranch().at(-1).data.original.tools[0], "read", "reset retains the baseline needed after extension reload");
    assert.equal(partitionMessages(h.sm.getBranch(), "default").length, 3);
  });

  await asyncTest("shared target filters denied historical calls/results, assistant hints and declared custom sources", async () => {
    for (const name of ["carry-a", "carry-b"]) writeFileSync(join(profileDir, `${name}.md`), `---\nname: ${name}\ndescription: shared\ntools: [read]\nskills: []\nextensions: ${name === "carry-a" ? "[alpha]" : "[]"}\n---\n${name}`);
    const h = harness(); factory(h.pi); await h.hook("session_start");
    await h.commands.get("agent").handler("carry-a", h.ctx);
    const gate = globalThis.__PI_AGENT_PROFILE__;
    gate.registerMessageType("alpha", "declared-card");
    h.sm.appendMessage(user("CONTINUE_THIS_TASK"));
    h.sm.appendMessage(assistant([{ type: "text", text: "Progress remains useful." }, { type: "toolCall", id: "alpha-call", name: "alpha_probe", arguments: {} }]));
    h.sm.appendMessage({ role: "toolResult", toolName: "alpha_probe", toolCallId: "alpha-call", content: [{ type: "text", text: "ALPHA_SECRET" }], timestamp: 1 });
    h.sm.appendMessage(assistant([{ type: "text", text: "Use alpha_probe for the next step." }]));
    h.sm.appendCustomMessageEntry("declared-card", "ALPHA_CARD use alpha_probe", false);
    await h.commands.get("agent").handler("carry-b", h.ctx);
    const messages = (await h.hook("context")).messages;
    const json = JSON.stringify(messages);
    assert.ok(json.includes("CONTINUE_THIS_TASK") && json.includes("Progress remains useful."));
    assert.ok(!json.includes("alpha_probe") && !json.includes("ALPHA_SECRET") && !json.includes("ALPHA_CARD"));
    assert.equal(h.sm.getBranch().filter((entry) => entry.type === "message").length, 4, "stored transcript remains intact");
    await h.hook("session_shutdown");
  });

  await asyncTest("declared denied owner cannot spoof an allowed anchor; conflicting registrations fail closed", async () => {
    const h = harness(); factory(h.pi); await h.hook("session_start");
    await h.commands.get("agent").handler("runtime", h.ctx);
    const gate = globalThis.__PI_AGENT_PROFILE__;
    gate.registerMessageType("beta", "denied-card");
    gate.registerMessageType("alpha", "conflict-card"); gate.registerMessageType("beta", "conflict-card");
    h.sm.appendCustomMessageEntry("denied-card", "DENIED_SPOOF use alpha_probe", false);
    h.sm.appendCustomMessageEntry("conflict-card", "CONFLICT_SPOOF use alpha_probe", false);
    assert.ok(!JSON.stringify((await h.hook("context")).messages).includes("SPOOF"));
    await h.hook("session_shutdown");
  });

  await asyncTest("message source is persisted and survives gate replacement/re-registration", async () => {
    const h = harness(); factory(h.pi); await h.hook("session_start");
    await h.commands.get("agent").handler("runtime", h.ctx);
    globalThis.__PI_AGENT_PROFILE__.registerMessageType("beta", "saved-card");
    const message = { role: "custom", customType: "saved-card", content: "SAVED_SECRET use alpha_probe", display: false, details: { existing: 1 }, timestamp: 5 };
    const replacement = (await h.hook("message_end", { message })).message;
    assert.equal(replacement.details.existing, 1);
    h.sm.appendCustomMessageEntry(message.customType, replacement.content, false, replacement.details);
    await h.hook("session_shutdown");
    const fresh = harness(); fresh.ctx.sessionManager = h.sm; factory(fresh.pi); await fresh.hook("session_start");
    globalThis.__PI_AGENT_PROFILE__.registerMessageType("alpha", "saved-card");
    assert.ok(!JSON.stringify((await fresh.hook("context")).messages).includes("SAVED_SECRET"));
    await fresh.hook("session_shutdown");
  });

  await asyncTest("skills guard applies to startup read and foreign/contributed instruction references", async () => {
    const h = harness();
    const hidden = { name: "secret-skill", description: "SKILL_SECRET", filePath: join(root, "skills", "secret", "SKILL.md"), baseDir: join(root, "skills", "secret"), disableModelInvocation: false };
    const options = { ...h.ctx.getSystemPromptOptions(), skills: [hidden] };
    h.ctx.getSystemPromptOptions = () => options;
    factory(h.pi); await h.hook("session_start");
    await h.commands.get("agent").handler("runtime", h.ctx);
    assert.equal((await h.hook("tool_call", { toolName: "read", input: { path: hidden.filePath } })).block, true);
    const start = await h.hook("before_agent_start", { systemPromptOptions: options, systemPrompt: buildBaseSystemPrompt(options) });
    const payload = { system: start.systemPrompt + "\n\nuse alpha_probe and /skill:secret-skill", tools: [{ name: "read" }, { name: "beta_probe" }] };
    await h.hook("before_provider_request", { payload });
    assert.ok(!payload.system.includes("/skill:secret-skill") && !payload.system.includes("SKILL_SECRET"));
    globalThis.__PI_AGENT_PROFILE__.contributeSystemPrompt("alpha", `Use alpha_probe, then read ${hidden.filePath}`);
    const contributed = { instructions: start.systemPrompt }; await h.hook("before_provider_request", { payload: contributed });
    assert.ok(!contributed.instructions.includes(hidden.filePath));
    await h.hook("session_shutdown");
  });

  await asyncTest("provider policy remains active without before_agent_start or after settled", async () => {
    const h = harness(); factory(h.pi); await h.hook("session_start");
    await h.commands.get("agent").handler("runtime", h.ctx);
    for (const settled of [false, true]) {
      if (settled) await h.hook("agent_settled");
      const payload = { messages: [{ role: "user", content: "USER_KEPT" }], tools: [{ name: "read" }, { name: "beta_probe" }], tool_choice: { type: "tool", name: "beta_probe" } };
      await h.hook("before_provider_request", { payload });
      assert.ok(JSON.stringify(payload).includes("RUNTIME_IDENTITY"));
      assert.ok(!JSON.stringify(payload).includes("beta_probe"));
      assert.equal(payload.messages.at(-1).content, "USER_KEPT");
    }
    await h.hook("session_shutdown");
  });

  test("deleted/empty instruction slots are rebuilt in each supported provider shape", () => {
    const cases = [
      ["anthropic-messages", { messages: [{ role: "user", content: "KEEP" }] }, (p) => p.system],
      ["openai-completions", { messages: [{ role: "user", content: "KEEP" }] }, (p) => p.messages[0].content],
      ["openai-responses", { input: [] }, (p) => p.instructions],
      ["google-generative-ai", { contents: [] }, (p) => p.config.systemInstruction.parts[0].text],
      ["bedrock-converse-stream", { messages: [] }, (p) => p.system[0].text],
      ["bedrock-converse-stream", { system: [] }, (p) => p.system[0].text],
      ["anthropic-messages", { system: null }, (p) => p.system],
      ["anthropic-messages", { instructions: "WRONG_SLOT", messages: [] }, (p) => p.system],
      ["openai-completions", { system: "WRONG_SLOT", messages: [] }, (p) => p.messages[0].content],
      ["openai-responses", { system: "WRONG_SLOT", input: [] }, (p) => p.instructions],
      ["google-generative-ai", { contents: [], config: { system: "WRONG_SLOT" } }, (p) => p.config.systemInstruction.parts[0].text],
      ["bedrock-converse-stream", { instructions: "WRONG_SLOT", messages: [] }, (p) => p.system[0].text],
    ];
    for (const [api, payload, read] of cases) {
      filterPayloadSystemPrompt(payload, "TRUSTED", () => "", "TRUSTED", api);
      assert.equal(read(payload), "TRUSTED");
    }
  });

  test("separate instruction messages/parts and prepend/append do not inherit another source's permission", () => {
    const index = buildAnchorIndex([ext("alpha_probe", "alpha")], [], ["alpha_probe"]);
    const snap = registrationSnapshot({ extensions: ["alpha"] });
    for (const payload of [
      { messages: [{ role: "system", content: "BASE" }, { role: "developer", content: "use alpha_probe" }, { role: "developer", content: "UNATTRIBUTED_SECRET" }] },
      { system: [{ type: "text", text: "BA" }, { type: "text", text: "SE" }, { type: "text", text: "use alpha_probe" }, { type: "text", text: "UNATTRIBUTED_SECRET" }] },
      { system: "use alpha_probe\n\nBASE\n\nUNATTRIBUTED_SECRET" },
    ]) {
      filterPayloadSystemPrompt(payload, "BASE", (text) => filterForeignPrompt(text, index, snap));
      const json = JSON.stringify(payload);
      assert.ok(json.includes("BASE") && json.includes("alpha_probe")); assert.ok(!json.includes("UNATTRIBUTED_SECRET"));
    }
  });

  test("legacy functions and OpenAI allowed_tools choices cannot expose denied tools", () => {
    const payload = { functions: [{ name: "read" }, { name: "beta_probe" }], function_call: { name: "beta_probe" },
      tools: [{ function: { name: "read" } }, { function: { name: "beta_probe" } }], tool_choice: { type: "allowed_tools", mode: "required", tools: [{ type: "function", name: "beta_probe" }, { type: "function", name: "read" }] } };
    filterPayloadTools(payload, new Set(["read"]));
    assert.ok(!JSON.stringify(payload).includes("beta_probe")); assert.equal(payload.functions.length, 1); assert.equal(payload.tool_choice.tools.length, 1);
    for (const noSchemas of [{ tool_choice: { name: "beta_probe" } }, { tool_choice: "required", parallel_tool_calls: true }]) {
      filterPayloadTools(noSchemas, new Set(["read"])); assert.deepEqual(noSchemas, {});
    }
  });

  test("pending identical custom messages use branch position/count, not an older matching record", () => {
    const sm = SessionManager.inMemory(root), context = new ContextManager();
    sm.appendCustomMessageEntry("repeat", "SAME", false);
    context.observe({ role: "custom", customType: "repeat", content: "SAME", display: false, timestamp: 7 }, "default", sm.getBranch());
    assert.equal(context.build(sm.getBranch(), "default").length, 2);
    sm.appendCustomMessageEntry("repeat", "SAME", false);
    assert.equal(context.build(sm.getBranch(), "default").length, 2);
    context.observe(user("PRIVATE_PENDING", 8), "private", sm.getBranch());
    assert.ok(!JSON.stringify(context.build(sm.getBranch(), "default")).includes("PRIVATE_PENDING"));
    assert.ok(JSON.stringify(context.build(sm.getBranch(), "private")).includes("PRIVATE_PENDING"));
  });

  await asyncTest("broadcast-created pending message survives commit and receives the new owner", async () => {
    const h = harness(); factory(h.pi); await h.hook("session_start");
    h.pi.events.emit = () => { void h.hook("message_end", { message: user("LISTENER_PENDING", 9) }); };
    await h.commands.get("agent").handler("runtime", h.ctx);
    assert.ok(JSON.stringify((await h.hook("context")).messages).includes("LISTENER_PENDING"));
    await h.hook("session_shutdown");
  });

  test("compaction retains the complete last user/tool turn and repairs mismatched/duplicate results", () => {
    const call = { type: "toolCall", id: "pair", name: "read", arguments: {} };
    const result = { role: "toolResult", toolName: "read", toolCallId: "pair", content: [{ type: "text", text: "RESULT" }], timestamp: 1 };
    const messages = [user("OLD"), user("RECENT"), assistant([call]), result, assistant([{ type: "text", text: "DONE" }])];
    const split = splitForCompaction(messages, 1);
    assert.equal(split.tail[0].content, "RECENT"); assert.equal(repairToolPairs(split.tail).length, 4);
    assert.equal(repairToolPairs([assistant([call]), { ...result, toolName: "bash" }]).length, 0);
    assert.equal(repairToolPairs([assistant([call]), result, result]).length, 2);
    assert.equal(repairToolPairs([assistant([call]), result], new Set()).length, 0);
    const duplicate = repairToolPairs([assistant([{ ...call, name: "bash" }, call]), result]);
    assert.equal(duplicate[0].content.length, 1); assert.equal(duplicate[0].content[0].name, "read");
  });

  test("checkpoint key alone cannot override its enclosing profile boundary", () => {
    const sm = SessionManager.inMemory(root);
    sm.appendCustomEntry("agent-profile-state", { version: 2, currentAgent: "b", contextKey: "b", original: null });
    sm.appendMessage(user("B_DATA"));
    sm.appendCompaction("POISONED_SUMMARY", sm.getLeafId(), 100, { [CHECKPOINT_KEY]: { version: 1, key: "a", tail: [user("POISONED_TAIL")] } }, true);
    assert.deepEqual(partitionMessages(sm.getBranch(), "a"), []);
    assert.deepEqual(partitionMessages(sm.getBranch(), "b").map((m) => m.content), ["B_DATA"]);
  });

  test("shared configurations cannot import each other's tool-derived compaction summaries", () => {
    const sm = SessionManager.inMemory(root);
    sm.appendCustomEntry("agent-profile-state", { version: 2, currentAgent: "a", contextKey: "default", original: null });
    sm.appendMessage(user("SHARED_GOAL"));
    sm.appendCompaction("A_TOOL_DERIVED_SECRET", sm.getLeafId(), 100,
      { [CHECKPOINT_KEY]: { version: 1, key: "default", configurationKey: "config-a", tail: [user("RECENT")] } }, true);
    assert.equal(partitionMessages(sm.getBranch(), "default", "config-a")[0].summary, "A_TOOL_DERIVED_SECRET");
    assert.deepEqual(partitionMessages(sm.getBranch(), "default", "config-b").map((m) => m.content), ["SHARED_GOAL"]);
  });

  test("ambiguous/unknown MCP namespaces cannot fall into the extension wildcard domain", () => {
    const index = buildToolDomainIndex([ext("a_scan", "other-adapter"), ext("mcp__unconfigured", "other-adapter")], ["a", "a-mcp"]);
    assert.deepEqual(resolveToolDomains({ extensions: ["*"], mcp: ["a"] }, index), { extension: [], mcp: [] });
    assert.equal(resolveToolDomains({ mcp: ["*"] }, index).mcp.length, 2);
  });

  await asyncTest("TUI footer follows commit/reset/restore; failed switches preserve the displayed agent", async () => {
    const h = harness(), manager = new AgentManager(h.pi);
    manager.load(root); await manager.restoreFromSession(h.ctx);
    assert.equal(h.statuses.get("agent-profile"), "Agent: default");
    await manager.activate("runtime", h.ctx); assert.equal(h.statuses.get("agent-profile"), "Agent: runtime");
    const before = h.statuses.get("agent-profile"); await manager.activate("missing", h.ctx); assert.equal(h.statuses.get("agent-profile"), before);
    await manager.reset(h.ctx); assert.equal(h.statuses.get("agent-profile"), "Agent: default");
    const fresh = new AgentManager(h.pi); fresh.load(root); await fresh.restoreFromSession(h.ctx);
    assert.equal(h.statuses.get("agent-profile"), "Agent: default"); assert.deepEqual(h.active, ["read"]);
  });

  await asyncTest("new sessions cannot restore another session's empty original tools", async () => {
    const h = harness(), manager = new AgentManager(h.pi);
    h.pi.setActiveTools([]); manager.load(root); await manager.restoreFromSession(h.ctx); await manager.activate("runtime", h.ctx);
    h.ctx.sessionManager = SessionManager.inMemory(root); h.pi.setActiveTools(["read", "bash"]);
    await manager.restoreFromSession(h.ctx);
    assert.deepEqual(h.active, ["read", "bash"]); assert.equal(manager.getCurrentName(), null);
  });

  test("history and scalar fields reject malformed values without coercion", () => {
    for (const fields of ["history: []", "history: null", "history: isolated", "model: {}", "model: []", "model: true", "model: 123", "thinking: true"]) {
      assert.ok(parseAgentFile(`---\nname: test\ndescription: test\n${fields}\n---\nbody`, "x.md", "user").errors.length);
    }
    assert.equal(parseAgentFile("---\nname: test\ndescription: test\n---\nbody", "x.md", "user").profile.history, undefined);
  });

  await asyncTest("legacy empty model fields activate using the first baseline, never the previous agent model", async () => {
    for (const value of ["", " ", '""', "''", '"   "', "null", "~", "# follow the default"]) {
      const parsed = parseAgentFile(`---\nname: blank-model\ndescription: compatible\nmodel: ${value}\ntools: [read]\nskills: []\nextensions: []\nmcp: []\n---\nBODY`, "blank.md", "user");
      assert.deepEqual(parsed.errors, []); assert.equal(parsed.profile.model, undefined);
      const h = harness(), manager = new AgentManager(h.pi);
      manager.state.setDiscovery({ agents: [profile("other-model", { model: "test/other" }), parsed.profile], invalid: [], globalDir: "", projectDir: null });
      assert.equal((await manager.activate("other-model", h.ctx)).ok, true);
      assert.equal(h.model.id, "other");
      assert.equal((await manager.activate("blank-model", h.ctx)).ok, true);
      assert.equal(h.model.id, "base"); assert.deepEqual(h.active, ["read"]);
    }
    assert.ok(parseAgentFile("---\nname: test\ndescription: test\nmodel: missing-provider\n---\nbody", "x.md", "user").errors.length);
  });

  test("actual Pi Google nested config filters prompts/schemas/choices without disturbing generation options", () => {
    const payload = { model: "offline", contents: [{ role: "user", parts: [{ text: "KEEP" }] }], config: {
      systemInstruction: "FOREIGN_SECRET", temperature: 0.3,
      tools: [{ functionDeclarations: [{ name: "read" }, { name: "hidden_probe" }] }],
      toolConfig: { functionCallingConfig: { mode: "ANY", allowedFunctionNames: ["read", "hidden_probe"] } },
    } };
    filterPayloadSystemPrompt(payload, "TRUSTED", () => "", "TRUSTED", "google-generative-ai");
    filterPayloadTools(payload, new Set(["read"]));
    assert.equal(payload.config.systemInstruction, "TRUSTED"); assert.equal(payload.config.temperature, 0.3);
    assert.ok(!JSON.stringify(payload).includes("hidden_probe") && !JSON.stringify(payload).includes("FOREIGN_SECRET"));
    assert.equal(payload.contents[0].parts[0].text, "KEEP");
    const snapshot = snapshotRequest(payload);
    payload.contents.push({ role: "user", parts: [{ text: "INJECTED" }] });
    payload.config.tools.push({ functionDeclarations: [{ name: "hidden_probe" }] });
    restoreRequest(payload, snapshot);
    assert.ok(!JSON.stringify(payload).includes("INJECTED") && !JSON.stringify(payload).includes("hidden_probe"));
  });

  test("OpenAI deferred schema messages are filtered as tools, never rewritten as system messages", () => {
    const payload = { input: [
      { role: "developer", content: [{ type: "input_text", text: "TRUSTED" }] },
      { role: "user", content: "KEEP" },
      { type: "additional_tools", role: "developer", tools: [{ type: "function", name: "read" }, { type: "function", name: "hidden_probe" }] },
      { type: "tool_search_call", call_id: "search", arguments: { query: "hidden_probe" } },
      { type: "tool_search_output", call_id: "search", tools: [{ name: "hidden_probe" }] },
    ] };
    filterPayloadSystemPrompt(payload, "TRUSTED", () => "", "TRUSTED", "openai-responses");
    filterPayloadTools(payload, new Set(["read"]));
    const deferred = payload.input.find((item) => item.type === "additional_tools");
    assert.ok(deferred); assert.equal(deferred.content, undefined); assert.deepEqual(deferred.tools, [{ type: "function", name: "read" }]);
    assert.ok(!JSON.stringify(payload).includes("hidden_probe"));
    const snapshot = snapshotRequest(payload); payload.input.push({ role: "user", content: "INJECTED" });
    restoreRequest(payload, snapshot);
    assert.ok(payload.input.some((item) => item.type === "additional_tools")); assert.ok(!JSON.stringify(payload).includes("INJECTED"));
  });

  await asyncTest("provider decoration is session-scoped, preserves auth/config/catalog and restores only its own methods", async () => {
    const h = harness();
    const received = [], auth = {}, catalog = [];
    const stream = function (model, context, options) { received.push({ self: this, context }); return options.onPayload?.({ messages: [{ role: "user", content: "ORIGINAL" }] }, model); };
    const provider = { id: "test", auth, getModels: () => catalog, stream, streamSimple: stream };
    h.ctx.modelRegistry.getProvider = () => provider;
    let contextCalls = 0, requestCalls = 0;
    const boundary = new ProviderBoundary((context) => { contextCalls++; return { ...context, systemPrompt: "GUARDED" }; },
      (payload) => { requestCalls++; return payload; });
    boundary.attach(h.ctx);
    const wrapped = provider.streamSimple;
    await provider.streamSimple(h.model, { systemPrompt: "RAW", messages: [] }, { sessionId: h.sm.getSessionId(),
      onPayload: (payload) => { payload.messages.push({ role: "user", content: "INJECTED" }); return payload; } }).then((payload) => assert.equal(payload.messages.length, 1));
    assert.equal(contextCalls, 1); assert.equal(requestCalls, 1); assert.equal(received[0].self, provider);
    assert.equal(provider.auth, auth); assert.equal(provider.getModels(), catalog);
    await provider.streamSimple(h.model, { systemPrompt: "RAW", messages: [] }, { sessionId: "other-session" });
    assert.equal(contextCalls, 1); assert.equal(received.at(-1).context.systemPrompt, "RAW");
    const newer = () => "newer"; provider.streamSimple = newer;
    boundary.dispose(); assert.equal(provider.streamSimple, newer); assert.equal(provider.stream, stream);
    // A retained old wrapper becomes transparent when its owner shuts down.
    wrapped(h.model, { systemPrompt: "RAW", messages: [] }, { sessionId: h.sm.getSessionId() });
    assert.equal(contextCalls, 1);
  });

  await asyncTest("explicit MCP contribution/message ownership does not borrow extension permissions", async () => {
    writeFileSync(join(profileDir, "mcp-owner.md"), "---\nname: mcp-owner\ndescription: mcp\ntools: []\nskills: []\nextensions: []\nmcp: [server-one]\n---\nMCP_IDENTITY");
    const h = harness(); factory(h.pi); await h.hook("session_start");
    await h.commands.get("agent").handler("mcp-owner", h.ctx);
    const gate = globalThis.__PI_AGENT_PROFILE__;
    assert.equal(gate.contributeSystemPrompt({ mcp: "server-one" }, "SERVER_CONFIGURATION"), true);
    assert.equal(gate.contributeSystemPrompt({ mcp: "server-two" }, "OTHER_SECRET"), false);
    assert.equal(gate.contributeSystemPrompt("server-one", "PACKAGE_SECRET"), false);
    gate.registerMessageType({ mcp: "server-one" }, "server-card"); gate.registerMessageType({ mcp: "server-two" }, "other-server-card");
    h.sm.appendCustomMessageEntry("server-card", "OWN_SERVER_DATA", false); h.sm.appendCustomMessageEntry("other-server-card", "OTHER_SERVER_SECRET", false);
    const json = JSON.stringify((await h.hook("context")).messages);
    assert.ok(json.includes("OWN_SERVER_DATA") && !json.includes("OTHER_SERVER_SECRET"));
    const payload = { instructions: "" }; await h.hook("before_provider_request", { payload });
    assert.ok(payload.instructions.includes("SERVER_CONFIGURATION") && !payload.instructions.includes("PACKAGE_SECRET"));
    await h.hook("session_shutdown");
  });

  await asyncTest("partially written activation is compensated before rollback broadcasts and listener messages", async () => {
    const h = harness(), manager = new AgentManager(h.pi);
    manager.state.setDiscovery({ agents: [profile("store-a", { extensions: ["alpha"] }), profile("store-b", { extensions: ["beta"] })], invalid: [], globalDir: "", projectDir: null });
    await manager.activate("store-a", h.ctx);
    const key = manager.state.getContextKey(), append = h.pi.appendEntry;
    let writes = 0, broadcasts = 0;
    h.pi.appendEntry = (...args) => { append(...args); if (++writes === 1) throw new Error("partial write"); };
    h.pi.events.emit = () => {
      broadcasts++;
      assert.equal(manager.getCurrentName(), "store-a");
      assert.equal(h.sm.getBranch().at(-1).data.currentAgent, "store-a");
      assert.equal(manager.extensionManager.isExtensionActive("beta"), false);
      h.sm.appendMessage(user("ROLLBACK_LISTENER"));
    };
    assert.equal((await manager.activate("store-b", h.ctx)).ok, false);
    assert.equal(broadcasts, 1); assert.equal(writes, 2); assert.equal(manager.isRecovering(), false);
    assert.ok(partitionMessages(h.sm.getBranch(), key).some((m) => m.content === "ROLLBACK_LISTENER"));
    assert.ok(!h.active.includes("beta_probe")); assert.equal(h.statuses.get("agent-profile"), "Agent: store-a");
  });

  await asyncTest("unwritable rollback closes context/tools/gates until explicit reload recovers committed storage", async () => {
    const h = harness(); factory(h.pi); await h.hook("session_start");
    const append = h.pi.appendEntry; let writes = 0;
    h.pi.appendEntry = (...args) => { if (++writes === 1) append(...args); throw new Error("storage offline"); };
    await h.commands.get("agent").handler("runtime", h.ctx);
    assert.deepEqual(h.active, []); assert.equal(globalThis.__PI_AGENT_PROFILE__.isExtensionActive("alpha"), false);
    assert.deepEqual((await h.hook("context")).messages, []);
    assert.equal((await h.hook("input", { text: "CONTINUE" })).action, "handled");
    assert.equal((await h.hook("tool_call", { toolName: "read", input: {} })).block, true);
    const payload = { system: "FOREIGN", tools: [{ name: "read" }] };
    await h.hook("before_provider_request", { payload }); assert.equal(payload.tools, undefined);
    assert.ok(payload.system.includes("needs recovery"));
    h.pi.appendEntry = append; await h.commands.get("agents").handler("reload", h.ctx);
    assert.equal(globalThis.__PI_AGENT_PROFILE__.getActiveProfile(), "runtime");
    assert.equal(globalThis.__PI_AGENT_PROFILE__.isExtensionActive("alpha"), true);
    assert.equal(await h.hook("input", { text: "CONTINUE" }), undefined);
    assert.equal(h.statuses.get("agent-profile"), "Agent: runtime");
    await h.hook("session_shutdown");
  });

  await asyncTest("restore migration failure remains closed and can recover through reload", async () => {
    const h = harness();
    h.sm.appendCustomEntry("agent-profile-state", { currentAgent: "runtime", original: { tools: ["read"] } });
    const append = h.pi.appendEntry; h.pi.appendEntry = () => { throw new Error("storage offline"); };
    factory(h.pi); await assert.rejects(() => h.hook("session_start"), /storage offline/);
    assert.deepEqual(h.active, []); assert.deepEqual((await h.hook("context")).messages, []);
    assert.equal(globalThis.__PI_AGENT_PROFILE__.isExtensionActive("alpha"), false);
    h.pi.appendEntry = append; await h.commands.get("agents").handler("reload", h.ctx);
    assert.equal(globalThis.__PI_AGENT_PROFILE__.isExtensionActive("alpha"), true);
    assert.equal(h.sm.getBranch().at(-1).data.version, 2);
    await h.hook("session_shutdown");
  });

  test("request boundary preserves canonical string inputs and rejects non-object hook replacements", () => {
    const canonical = snapshotRequest({ input: "ORIGINAL" });
    const replaced = { input: "INJECTED", messages: [{ role: "user", content: "EXTRA" }] };
    restoreRequest(replaced, canonical); assert.deepEqual(replaced, { input: "ORIGINAL" });
    assert.throws(() => restoreRequest("INJECTED", canonical), /object request/);
  });

  console.log(`\nALL PASSED (${checks} isolation scenarios)`);
} finally {
  if (oldAgentDir === undefined) delete process.env.PI_CODING_AGENT_DIR; else process.env.PI_CODING_AGENT_DIR = oldAgentDir;
  rmSync(root, { recursive: true, force: true });
}
