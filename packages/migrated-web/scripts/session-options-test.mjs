// Real pi session/runtime replacement, with isolated resources and no network.
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { createRequire } from "node:module";
import { buildDisplayTree } from "../web/tree.js";

// PI_TEST_PACKAGE can additionally exercise the user's installed pi version.
const packageUrl = process.env.PI_TEST_PACKAGE ? pathToFileURL(process.env.PI_TEST_PACKAGE).href : import.meta.resolve("@earendil-works/pi-coding-agent");
const { createAgentSession, AgentSessionRuntime, DefaultResourceLoader, SessionManager, SettingsManager } = await import(packageUrl);
const require = createRequire(import.meta.resolve("@earendil-works/pi-coding-agent"));
const { createJiti } = require("jiti");
const jiti = createJiti(import.meta.url);
const extension = (await jiti.import("../src/index.ts")).default;
const { executeAction, runtime } = await jiti.import("../src/server.ts");
const { savedSessionOptions } = await jiti.import("../src/session-options.ts");
const { checkpoint, gitStatus } = await jiti.import("../src/git-sync.ts");

const directory = await mkdtemp(join(tmpdir(), "pi-web-options-"));
const history = { provider: "options-test", id: "old", name: "Historical model", api: "openai-completions", reasoning: true, input: ["text"], contextWindow: 32000, maxTokens: 4096, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } };
const selected = { ...history, id: "selected", name: "Current model" };
const models = [history, selected];
const modelRuntime = {
  getModels: () => models, getAvailableSnapshot: () => models, getProviders: () => [],
  getModel: (provider, id) => models.find(model => model.provider === provider && model.id === id),
  hasConfiguredAuth: () => true, checkAuth: async () => ({ type: "api_key", apiKey: "test-only" }),
  streamSimple: () => { throw new Error("This test must never call a model"); },
};
let host;
let cancelNavigation = false;
const errors = [];
const settings = SettingsManager.inMemory({ defaultProvider: history.provider, defaultModel: history.id, defaultThinkingLevel: "low", packages: [] });
async function create(options) {
  const resourceLoader = new DefaultResourceLoader({ cwd: directory, agentDir: join(directory, "agent"), settingsManager: settings,
    noExtensions: true, noSkills: true, noPromptTemplates: true, noThemes: true, noContextFiles: true,
    extensionFactories: [extension, pi => pi.on("session_before_tree", () => cancelNavigation ? { cancel: true } : undefined)] });
  await resourceLoader.reload();
  const result = await createAgentSession({ cwd: directory, agentDir: join(directory, "agent"), modelRuntime, settingsManager: settings, resourceLoader,
    ...options });
  return { ...result, services: { cwd: directory, agentDir: join(directory, "agent") }, diagnostics: [] };
}
async function bind(session) {
  await session.bindExtensions({ mode: "rpc", onError: error => errors.push(error), commandContextActions: {
    waitForIdle: () => session.waitForIdle(), navigateTree: (id, options) => session.navigateTree(id, options),
    fork: (id, options) => host.fork(id, options), newSession: options => host.newSession(options),
    switchSession: (path, options) => host.switchSession(path, options), reload: () => session.reload(),
  } });
}
const assistant = model => ({ role: "assistant", api: model.api, provider: model.provider, model: model.id,
  content: [{ type: "text", text: "Historical answer" }], timestamp: Date.now(), stopReason: "stop",
  usage: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, totalTokens: 2, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } } });
const act = action => executeAction(action, host.session.extensionRunner.createCommandContext(), runtime.pi);
function assertCurrent() {
  assert.equal(host.session.model.id, selected.id);
  assert.equal(host.session.thinkingLevel, "high");
  assert.deepEqual(host.session.getActiveToolNames(), ["read"]);
}
try {
  const manager = SessionManager.create(directory, join(directory, "sessions"));
  const result = await create({ sessionManager: manager, model: history, thinkingLevel: "low" });
  host = new AgentSessionRuntime(result.session, result.services, create);
  host.setRebindSession(bind);
  await bind(host.session);
  const user = manager.appendMessage({ role: "user", content: "historical request", timestamp: Date.now() });
  const answer = manager.appendMessage(assistant(history));
  await host.session.setModel(selected);
  host.session.setThinkingLevel("high");
  host.session.setActiveToolsByName(["read"]);
  const originalSession = host.session;
  const originalId = manager.getSessionId();
  await act({ type: "navigate", entryId: answer });
  assertCurrent();
  assert.equal(host.session, originalSession, "tree navigation must not replace pi's runtime");
  assert.equal(manager.getSessionId(), originalId);
  assert.equal(savedSessionOptions(runtime.ctx).model.id, selected.id);
  cancelNavigation = true;
  const beforeCancel = manager.getLeafId();
  assert.equal((await act({ type: "edit-branch", entryId: user })).cancelled, true);
  assert.equal(manager.getLeafId(), beforeCancel, "cancelled edits add no retained option records");
  assertCurrent();
  cancelNavigation = false;

  await act({ type: "fork", entryId: answer, position: "at" });
  assert.notEqual(host.session, originalSession, "fork exercises an actual fresh runtime/API");
  assertCurrent();
  const forkPath = host.session.sessionFile;
  await host.switchSession(forkPath);
  assertCurrent();
  await act({ type: "clone" });
  assertCurrent();
  await act({ type: "edit-branch", entryId: user });
  assertCurrent();
  assert.equal(host.session.sessionManager.getBranch().some(entry => entry.type === "message"), false);

  // Empty active tool selections and off thinking are intentional choices.
  host.session.setThinkingLevel("off"); host.session.setActiveToolsByName([]);
  const newUser = host.session.sessionManager.appendMessage({ role: "user", content: "new", timestamp: Date.now() });
  const newAnswer = host.session.sessionManager.appendMessage(assistant(selected));
  await act({ type: "navigate", entryId: newUser });
  assert.equal(host.session.thinkingLevel, "off"); assert.deepEqual(host.session.getActiveToolNames(), []);

  // Later intentional native selections must beat an earlier retained snapshot.
  await host.session.setModel(history); host.session.setThinkingLevel("medium");
  const opts = savedSessionOptions(runtime.ctx);
  assert.equal(opts.model.id, history.id); assert.equal(opts.thinkingLevel, "medium");
  await act({ type: "fork", entryId: newAnswer, position: "at" });
  assert.equal(host.session.model.id, history.id); assert.equal(host.session.thinkingLevel, "medium");
  assert.equal(settings.getDefaultModel(), history.id, "retention must not change global defaults");
  assert.equal(settings.getDefaultThinkingLevel(), "low");

  // Exercise option retention and actual file rollback together.
  await writeFile(join(directory, ".gitignore"), "agent/\nsessions/\n");
  await writeFile(join(directory, "file.txt"), "before");
  await host.session.setModel(selected); host.session.setThinkingLevel("high"); host.session.setActiveToolsByName(["read"]);
  await act({ type: "git-sync", enabled: true });
  const filePoint = host.session.sessionManager.getLeafId();
  host.session.sessionManager.appendMessage({ role: "user", content: "edit files", timestamp: Date.now() });
  await writeFile(join(directory, "file.txt"), "after");
  host.session.sessionManager.appendMessage(assistant(selected));
  await checkpoint(runtime.ctx, runtime.pi);
  await act({ type: "navigate", entryId: filePoint });
  assertCurrent();
  assert.equal(await readFile(join(directory, "file.txt"), "utf8"), "before");
  assert.ok(gitStatus(runtime.ctx).checkpoints[host.session.sessionManager.getLeafId()], "retained option metadata inherits the file checkpoint");
  const display = buildDisplayTree(host.session.sessionManager.getTree(), { leafId: host.session.sessionManager.getLeafId() });
  const displayedRows = [];
  const collect = (nodes, parent = null) => nodes.forEach(node => { displayedRows.push({ node, parent }); collect(node.children, node); });
  collect(display);
  const currentPending = displayedRows.find(({ node }) => node.pending);
  assert.ok(currentPending?.parent, "real Git/options metadata creates an empty child of the rewound round");
  assert.equal(currentPending.node.question, ""); assert.equal(currentPending.node.answer, "");
  assert.equal(displayedRows.filter(({ node }) => node.headId === currentPending.parent.headId).length, 1);
  await act({ type: "fork", entryId: filePoint, position: "at" });
  assertCurrent();
  assert.equal(await readFile(join(directory, "file.txt"), "utf8"), "before");
  assert.deepEqual(errors, []);
  console.log("PASS: real pi navigation/edit/fork/clone, fresh API, retained options/resume, empty/off/later choices, cancellation, unchanged defaults, real Git file rollback");
} finally {
  host?.session.dispose();
  await rm(directory, { recursive: true, force: true });
}
