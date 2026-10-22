import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, mkdir, writeFile, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRequire } from "node:module";
const require = createRequire(import.meta.resolve("@earendil-works/pi-coding-agent"));
const { createJiti } = require("jiti");
import { buildDisplayTree } from "../web/tree.js";

const jiti = createJiti(import.meta.url);
const { SessionManager } = await import("@earendil-works/pi-coding-agent");
const { checkpoint, gitExclusive, gitStatus, setGitSync, gitTransitionActive } = await jiti.import("../src/git-sync.ts");
const { executeAction, bindRuntime } = await jiti.import("../src/server.ts");
const emptyOptions = { getThinkingLevel: () => "off", getActiveTools: () => [] };

const raw = (id, role, content, children = []) => ({ entry: { type: "message", id, message: { role, content } }, children });
const tool = raw("t", "assistant", [{ type: "toolCall", id: "call", name: "edit", arguments: {} }], [
  { entry: { type: "message", id: "r", message: { role: "toolResult", toolCallId: "call", content: "done" } }, children: [raw("a", "assistant", "answer", [raw("u2", "user", "next", [raw("a2", "assistant", "next answer")])])] }
]);
const tree = buildDisplayTree([raw("u", "user", "question", [tool])]);
assert.equal(tree.length, 1);
assert.equal(tree[0].question, "question");
assert.equal(tree[0].answer, "answer");
assert.equal(tree[0].tailId, "a");
assert.equal(tree[0].activities[0].output, "done");
assert.equal(tree[0].children[0].question, "next");
const forked = buildDisplayTree([raw("u", "user", "shared", [raw("a", "assistant", "left"), raw("b", "assistant", "right")])]);
assert.equal(forked.length, 2);
assert.deepEqual(forked.map(node => node.answer), ["left", "right"]);
assert.deepEqual(buildDisplayTree([raw("u", "user", "pending")])[0].ids, ["u"]);
const metadataFork = buildDisplayTree([raw("u", "user", "q", [raw("a", "assistant", "a", [
  { entry: { type: "custom", id: "meta" }, children: [raw("u2", "user", "left", [raw("a2", "assistant", "left reply")])] },
  raw("u3", "user", "right", [raw("a3", "assistant", "right reply")])
])])]);
assert.equal(metadataFork.length, 1); assert.equal(metadataFork[0].children.length, 2);
assert.equal(buildDisplayTree([{ entry: { type: "model_change", id: "m" }, children: [raw("u", "user", "q", [raw("a", "assistant", "a")])] }])[0].headId, "u");
const suffix = buildDisplayTree([raw("u", "user", "q", [raw("a", "assistant", "a", [
  { entry: { type: "custom", id: "checkpoint" }, children: [raw("u2", "user", "next")] }
])])]);
assert.equal(suffix[0].tailId, "checkpoint");
assert.deepEqual(suffix[0].ids, ["u", "a", "checkpoint"]);
assert.equal(suffix[0].children[0].headId, "u2");
const toolSuffix = buildDisplayTree([raw("u", "user", "q", [raw("t", "assistant", [{ type: "toolCall", id: "c", name: "read" }], [
  { entry: { id: "result", type: "message", message: { role: "toolResult", toolCallId: "c", content: "last tool output" } }, children: [raw("next", "user", "next")] }
])])]);
assert.equal(toolSuffix[0].activities[0].output, "last tool output");
assert.equal(toolSuffix[0].tailId, "result");
// Rewinding a completed round with existing child rounds appends only metadata
// at first. It must create an empty child slot, never a cloned sibling parent.
const emptyBranch = { entry: { type: "custom", customType: "pi-web-git-config", id: "branch-config" }, children: [
  { entry: { type: "custom", customType: "pi-web-git-point", id: "branch-point" }, children: [
    { entry: { type: "custom", customType: "pi-web-session-options", id: "branch-options" }, children: [] }
  ] }
] };
const branchingRound = [raw("parent-u", "user", "parent question", [raw("parent-a", "assistant", "parent answer", [
  raw("old-u", "user", "existing child", [raw("old-a", "assistant", "existing answer")]), emptyBranch
])])];
const waiting = buildDisplayTree(branchingRound, { leafId: "branch-options" });
assert.equal(waiting.length, 1);
assert.equal(waiting[0].headId, "parent-u");
assert.equal(waiting[0].children.length, 2);
const pending = waiting[0].children[1];
assert.equal(pending.pending, true);
assert.equal(pending.question, ""); assert.equal(pending.answer, ""); assert.deepEqual(pending.activities, []);
assert.deepEqual(pending.ids, ["branch-config", "branch-point", "branch-options"]);
assert.equal(pending.tailId, "branch-options");
assert.equal(waiting[0].ids.includes("branch-options"), false, "the active leaf belongs to its empty child");
assert.equal(buildDisplayTree(branchingRound)[0].children.length, 1, "inactive metadata-only branches stay hidden");
const optionsRaw = emptyBranch.children[0].children[0];
optionsRaw.children.push(raw("new-u", "user", "new child"));
const requested = buildDisplayTree(branchingRound, { leafId: "new-u" });
assert.equal(requested.length, 1); assert.equal(requested[0].children.length, 2);
assert.equal(requested[0].children[1].headId, "new-u");
assert.equal(requested[0].children[1].question, "new child"); assert.equal(requested[0].children[1].answer, "");
optionsRaw.children[0].children.push(raw("new-a", "assistant", "new answer"));
const answered = buildDisplayTree(branchingRound, { leafId: "new-a" });
assert.equal(answered[0].children[1].headId, "new-u"); assert.equal(answered[0].children[1].answer, "new answer");
const sameRoundTools = buildDisplayTree([raw("shared-u", "user", "shared", [
  raw("shared-call", "assistant", [{ type: "toolCall", id: "shared-call-id", name: "read" }], [
    { entry: { type: "message", id: "left-tool", message: { role: "toolResult", toolCallId: "shared-call-id", content: "left output" } }, children: [raw("left-a", "assistant", "left answer")] },
    { entry: { type: "custom", id: "right-meta" }, children: [
      { entry: { type: "message", id: "right-tool", message: { role: "toolResult", toolCallId: "shared-call-id", content: "right output" } }, children: [raw("right-a", "assistant", "right answer")] }
    ] }
  ])
])]);
assert.equal(sameRoundTools.length, 2);
assert.deepEqual(sameRoundTools.map(node => node.activities[0].output), ["left output", "right output"]);
console.log("PASS: empty metadata branches remain children before/requested/answered, active leaf/checkpoints, genuine answer/tool forks stay isolated");
console.log("PASS: paired conversation tree, tools, in-round forks, pending messages, metadata");

// Match pi's navigation semantics: a user target restores its parent and editor
// text, including root requests. This must also rebuild the agent context in pi.
function navigate(manager, id) {
  const entry = manager.getEntry(id);
  const target = entry.type === "message" && entry.message.role === "user" ? entry.parentId : id;
  if (target) manager.branch(target); else manager.resetLeaf();
  return { cancelled: false };
}

const rootManager = SessionManager.inMemory("/root-navigation-test");
const rootId = rootManager.appendMessage({ role: "user", content: "root request", timestamp: Date.now() });
rootManager.appendMessage({ role: "assistant", content: [{ type: "text", text: "reply" }], timestamp: Date.now() });
const rootTargets = [];
const rootApi = { ...emptyOptions, appendEntry: (type, data) => rootManager.appendCustomEntry(type, data) };
const rootContext = { cwd: rootManager.getCwd(), sessionManager: rootManager, waitForIdle: async () => {},
  navigateTree: async id => { rootTargets.push(id); return navigate(rootManager, id); } };
bindRuntime(rootApi, rootContext);
assert.equal((await executeAction({ type: "edit-branch", entryId: rootId }, rootContext, rootApi)).draft, "root request");
assert.equal(rootManager.getBranch().some(entry => entry.type === "message"), false);
assert.deepEqual(rootTargets, [rootId], "root edits delegate context rebuild and events to pi navigation");
assert.equal((await executeAction({ type: "navigate", entryId: rootId }, rootContext, rootApi)).editorText, "root request");
console.log("PASS: root request editing through command context, user navigation draft");

const repo = await mkdtemp(join(tmpdir(), "pi-web-test-"));
const git = (...args) => execFileSync("git", ["-C", repo, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const sm = SessionManager.create(repo, join(repo, ".sessions"));
const pi = { ...emptyOptions, appendEntry: (type, data) => sm.appendCustomEntry(type, data) };
let idleWaits = 0;
const ctx = { cwd: repo, sessionManager: sm, ui: { notify: () => {} }, waitForIdle: async () => { assert.equal(gitTransitionActive(), false); ++idleWaits; },
  navigateTree: async id => navigate(sm, id) };
bindRuntime(pi, ctx);
try {
  git("init", "-b", "main"); git("config", "user.name", "Test"); git("config", "user.email", "test@localhost");
  await writeFile(join(repo, ".gitignore"), "ignored.txt\n.sessions/\n");
  await writeFile(join(repo, "file.txt"), "initial");
  git("add", "."); git("commit", "-m", "initial");
  const original = git("rev-parse", "HEAD");
  assert.equal(gitStatus(ctx).enabled, false);
  await writeFile(join(repo, "file.txt"), "manual before enable");
  await gitExclusive(() => setGitSync(ctx, pi, true));
  const firstBranch = gitStatus(ctx).branch;
  assert.match(firstBranch, /^pi-web\//);
  assert.equal(git("rev-parse", "main"), original);
  assert.ok(gitStatus(ctx).checkpoints.$root);
  const u = sm.appendMessage({ role: "user", content: "edit", timestamp: Date.now() });
  await writeFile(join(repo, "file.txt"), "answer 1");
  await writeFile(join(repo, "added.txt"), "new");
  await writeFile(join(repo, "ignored.txt"), "secret");
  const a = sm.appendMessage({ role: "assistant", content: [{ type: "text", text: "done" }], timestamp: Date.now() });
  await checkpoint(ctx, pi);
  const point = sm.getLeafId();
  const commit = gitStatus(ctx).checkpoints[point];
  assert.equal(git("show", `${commit}:file.txt`), "answer 1");
  assert.ok(!git("ls-tree", "--name-only", commit).includes("ignored.txt"));
  await checkpoint(ctx, pi); // pre-user state
  const u2 = sm.appendMessage({ role: "user", content: "next", timestamp: Date.now() });
  await writeFile(join(repo, "file.txt"), "answer 2");
  await rm(join(repo, "added.txt"));
  await writeFile(join(repo, "later.txt"), "later");
  sm.appendMessage({ role: "assistant", content: [{ type: "text", text: "next done" }], timestamp: Date.now() });
  await checkpoint(ctx, pi);
  await writeFile(join(repo, "manual.txt"), "preserve before navigation");
  const leavingBranch = gitStatus(ctx).branch;
  const waitsBefore = idleWaits;
  await executeAction({ type: "navigate", entryId: point }, ctx, pi);
  assert.equal(idleWaits - waitsBefore, 1, "wait for idle exactly once, outside the Git lock");
  assert.equal(await readFile(join(repo, "file.txt"), "utf8"), "answer 1");
  assert.equal(await readFile(join(repo, "added.txt"), "utf8"), "new");
  await assert.rejects(readFile(join(repo, "later.txt")), /ENOENT/);
  assert.equal(await readFile(join(repo, "ignored.txt"), "utf8"), "secret");
  assert.equal(git("show", `${leavingBranch}:manual.txt`), "preserve before navigation");
  assert.notEqual(gitStatus(ctx).branch, firstBranch);
  assert.equal(git("rev-parse", "main"), original);

  const branchBeforeCancel = gitStatus(ctx).branch;
  ctx.navigateTree = async () => ({ cancelled: true });
  assert.equal((await executeAction({ type: "navigate", entryId: a }, ctx, pi)).cancelled, true);
  assert.equal(git("branch", "--show-current"), branchBeforeCancel);
  const leafBeforeCancel = sm.getLeafId();
  assert.equal((await executeAction({ type: "edit-branch", entryId: u }, ctx, pi)).cancelled, true);
  assert.equal(sm.getLeafId(), leafBeforeCancel);
  assert.equal(git("branch", "--show-current"), branchBeforeCancel);
  assert.equal(await readFile(join(repo, "file.txt"), "utf8"), "answer 1");
  ctx.navigateTree = async () => { throw new Error("cancelled by test"); };
  await assert.rejects(executeAction({ type: "navigate", entryId: a }, ctx, pi), /cancelled by test/);
  assert.equal(git("branch", "--show-current"), branchBeforeCancel);
  ctx.navigateTree = async id => navigate(sm, id);
  await executeAction({ type: "edit-branch", entryId: u }, ctx, pi);
  assert.equal(await readFile(join(repo, "file.txt"), "utf8"), "manual before enable");
  await assert.rejects(readFile(join(repo, "added.txt")), /ENOENT/);
  const beforeCollision = sm.getLeafId();
  await writeFile(join(repo, ".gitignore"), "ignored.txt\n.sessions/\nadded.txt\n");
  await writeFile(join(repo, "added.txt"), "ignored file must survive");
  await assert.rejects(executeAction({ type: "navigate", entryId: point }, ctx, pi), /Git 同步失败/);
  assert.equal(sm.getLeafId(), beforeCollision);
  assert.equal(await readFile(join(repo, "added.txt"), "utf8"), "ignored file must survive");
  await rm(join(repo, "added.txt"));
  await writeFile(join(repo, ".gitignore"), "ignored.txt\n.sessions/\n");
  await writeFile(join(repo, "staged.txt"), "staged"); git("add", "staged.txt");
  await assert.rejects(executeAction({ type: "navigate", entryId: point }, ctx, pi), /暂存区/);
  assert.equal(git("diff", "--cached", "--name-only"), "staged.txt");
  await gitExclusive(() => setGitSync(ctx, pi, false));
  assert.equal(gitStatus(ctx).enabled, false);
  assert.equal(git("diff", "--cached", "--name-only"), "staged.txt");
  const offHead = git("rev-parse", "HEAD");
  ctx.fork = async id => { sm.createBranchedSession(id); bindRuntime(pi, ctx); return { cancelled: false }; };
  await executeAction({ type: "fork", entryId: point, position: "at" }, ctx, pi);
  assert.equal(gitStatus(ctx).enabled, false, "forking old enabled history must preserve opt-out");
  assert.equal(git("rev-parse", "HEAD"), offHead);
  assert.equal(git("diff", "--cached", "--name-only"), "staged.txt");
  console.log("PASS: real Git snapshots, new/deleted/ignored files, backup, branches, edit-before, cancellation/error rollback, staged-file protection, opt-out");
  git("reset", "--", "staged.txt");
  let live;
  function bind(manager) {
    const api = { ...emptyOptions, appendEntry: (type, data) => manager.appendCustomEntry(type, data) };
    const context = { cwd: repo, sessionManager: manager, ui: { notify: () => {} }, waitForIdle: async () => {},
      navigateTree: async id => navigate(manager, id),
      fork: async id => { const path = manager.createBranchedSession(id); bind(SessionManager.open(path, join(repo, ".sessions"))); return { cancelled: false }; },
      switchSession: async path => { bind(SessionManager.open(path, join(repo, ".sessions"))); return { cancelled: false }; },
      newSession: async () => { bind(SessionManager.create(repo, join(repo, ".sessions"))); return { cancelled: false }; },
    };
    live = { ctx: context, pi: api }; bindRuntime(api, context);
  }
  bind(SessionManager.create(repo, join(repo, ".sessions")));
  // An old unsnapshotted conversation must never be assigned an invented state.
  const old = live.ctx.sessionManager.appendMessage({ role: "user", content: "old", timestamp: Date.now() });
  live.ctx.sessionManager.appendMessage({ role: "assistant", content: [{ type: "text", text: "old answer" }], timestamp: Date.now() });
  await gitExclusive(() => setGitSync(live.ctx, live.pi, true));
  await assert.rejects(executeAction({ type: "navigate", entryId: old }, live.ctx, live.pi), /没有文件检查点/);
  const history = live.ctx.sessionManager.getSessionFile();
  const forkPoint = live.ctx.sessionManager.getLeafId();
  const repoBefore = await readFile(join(repo, "file.txt"), "utf8");
  await executeAction({ type: "fork", entryId: forkPoint, position: "at" }, live.ctx, live.pi);
  const forkId = live.ctx.sessionManager.getSessionId();
  assert.equal(gitStatus(live.ctx).enabled, true);
  live.ctx.sessionManager.appendMessage({ role: "user", content: "fork changes", timestamp: Date.now() });
  await writeFile(join(repo, "file.txt"), "fork file state");
  live.ctx.sessionManager.appendMessage({ role: "assistant", content: [{ type: "text", text: "fork answer" }], timestamp: Date.now() });
  await checkpoint(live.ctx, live.pi);
  const forkFile = live.ctx.sessionManager.getSessionFile();
  const diskCtx = { ...live.ctx, sessionManager: SessionManager.open(forkFile) };
  assert.equal(gitStatus(diskCtx).enabled, true);
  assert.ok(gitStatus(diskCtx).checkpoints[live.ctx.sessionManager.getLeafId()]);
  await executeAction({ type: "switch", path: history }, live.ctx, live.pi);
  assert.equal(await readFile(join(repo, "file.txt"), "utf8"), repoBefore);
  await executeAction({ type: "switch", path: forkFile }, live.ctx, live.pi);
  assert.equal(live.ctx.sessionManager.getSessionId(), forkId);
  assert.equal(await readFile(join(repo, "file.txt"), "utf8"), "fork file state");
  await executeAction({ type: "clone" }, live.ctx, live.pi);
  assert.notEqual(live.ctx.sessionManager.getSessionId(), forkId);
  await executeAction({ type: "new" }, live.ctx, live.pi);
  assert.equal(gitStatus(live.ctx).enabled, true);
  assert.equal(await readFile(join(repo, "file.txt"), "utf8"), "fork file state");
  console.log("PASS: persisted checkpoints, missing-history refusal, fork/clone/new/switch with fresh contexts and file states");
} finally { await rm(repo, { recursive: true, force: true }); }

// Automatic initialization must work with no configured identity, without
// touching the development directory, an existing parent repo, or staged data.
const sandbox = await mkdtemp(join(tmpdir(), "pi-web-auto-init-"));
const isolatedKeys = ["GIT_CONFIG_GLOBAL", "GIT_CONFIG_NOSYSTEM", "GIT_AUTHOR_NAME", "GIT_AUTHOR_EMAIL", "GIT_COMMITTER_NAME", "GIT_COMMITTER_EMAIL"];
const savedEnv = Object.fromEntries(isolatedKeys.map(key => [key, process.env[key]]));
for (const key of isolatedKeys) delete process.env[key];
process.env.GIT_CONFIG_GLOBAL = join(sandbox, "no-global-config");
process.env.GIT_CONFIG_NOSYSTEM = "1";
const run = (cwd, ...args) => execFileSync("git", ["-C", cwd, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const setup = async name => {
  const cwd = join(sandbox, name); await mkdir(cwd);
  const manager = SessionManager.inMemory(cwd);
  const api = { appendEntry: (type, data) => manager.appendCustomEntry(type, data) };
  const context = { cwd, sessionManager: manager, ui: { notify: () => {} }, waitForIdle: async () => {} };
  return { cwd, ctx: context, pi: api };
};
const enable = async sample => { bindRuntime(sample.pi, sample.ctx); return executeAction({ type: "git-sync", enabled: true }, sample.ctx, sample.pi); };
try {
  for (const name of ["新项目 with spaces", "existing unborn", "empty directory"]) {
    const sample = await setup(name);
    if (name !== "empty directory") {
      await writeFile(join(sample.cwd, ".gitignore"), "secret.env\n");
      await writeFile(join(sample.cwd, "project.txt"), "initial files");
      await writeFile(join(sample.cwd, "secret.env"), "must stay ignored");
    }
    if (name === "existing unborn") {
      run(sample.cwd, "init", "-b", "custom-baseline");
      await writeFile(join(sample.cwd, ".git", "hooks", "pre-commit"), "#!/bin/sh\ntouch hook-ran\nexit 1\n", { mode: 0o755 });
    } else {
      await gitExclusive(() => setGitSync(sample.ctx, sample.pi, false));
      await assert.rejects(readFile(join(sample.cwd, ".git", "HEAD")), /ENOENT/);
    }
    await enable(sample);
    const status = gitStatus(sample.ctx), head = run(sample.cwd, "rev-parse", "HEAD");
    assert.equal(status.enabled, true);
    assert.match(status.branch, /^pi-web\//);
    assert.equal(run(sample.cwd, "rev-list", "--count", "HEAD"), "1");
    assert.equal(run(sample.cwd, "status", "--porcelain"), "");
    assert.equal(run(sample.cwd, "log", "-1", "--format=%an <%ae>"), "pi Web UI <pi-web@localhost>");
    assert.throws(() => run(sample.cwd, "config", "--local", "--get", "user.name"));
    assert.equal(status.checkpoints.$root, head);
    const branches = run(sample.cwd, "for-each-ref", "--format=%(refname:short)", "refs/heads").split("\n");
    assert.equal(branches.length, 2);
    const baseline = branches.find(branch => !branch.startsWith("pi-web/"));
    assert.equal(run(sample.cwd, "rev-parse", baseline), head);
    if (name === "existing unborn") assert.equal(baseline, "custom-baseline");
    if (name !== "empty directory") {
      assert.equal(run(sample.cwd, "show", `${head}:project.txt`), "initial files");
      assert.ok(!run(sample.cwd, "ls-tree", "--name-only", head).includes("secret.env"));
      assert.equal(await readFile(join(sample.cwd, "secret.env"), "utf8"), "must stay ignored");
    }
    await assert.rejects(readFile(join(sample.cwd, "hook-ran")), /ENOENT/);
    await gitExclusive(() => setGitSync(sample.ctx, sample.pi, false));
    await enable(sample);
    assert.equal(run(sample.cwd, "rev-parse", "HEAD"), head, "re-enable must not recreate initial history");
  }
  const staged = await setup("staged unborn");
  run(staged.cwd, "init"); await writeFile(join(staged.cwd, "staged.txt"), "keep staged"); run(staged.cwd, "add", ".");
  await assert.rejects(enable(staged), /暂存区/);
  assert.equal(run(staged.cwd, "diff", "--cached", "--name-only"), "staged.txt");
  assert.throws(() => run(staged.cwd, "rev-parse", "--verify", "HEAD"));
  assert.equal(gitStatus(staged.ctx).enabled, false);

  const parent = await setup("parent repo"); run(parent.cwd, "init");
  const subdir = join(parent.cwd, "child"); await mkdir(subdir);
  const subctx = { ...parent.ctx, cwd: subdir, sessionManager: SessionManager.inMemory(subdir) };
  await assert.rejects(enable({ ...parent, ctx: subctx }), /仓库根目录/);
  await assert.rejects(readFile(join(subdir, ".git", "HEAD")), /ENOENT/);
  assert.throws(() => run(parent.cwd, "rev-parse", "--verify", "HEAD"));

  const nested = await setup("nested repo");
  const nestedPath = join(nested.cwd, "nested"); await mkdir(nestedPath); run(nestedPath, "init");
  run(nestedPath, "-c", "user.name=Test", "-c", "user.email=test@localhost", "commit", "--allow-empty", "-m", "nested");
  await assert.rejects(enable(nested), /嵌套仓库/);
  assert.equal(gitStatus(nested.ctx).enabled, false);
  assert.equal(run(nested.cwd, "ls-files"), "", "failed initial snapshot must not populate the real index");
  assert.throws(() => run(nested.cwd, "rev-parse", "--verify", "HEAD"));

  const corrupt = await setup("broken metadata"); await writeFile(join(corrupt.cwd, ".git"), "invalid metadata\n");
  await assert.rejects(enable(corrupt), /Git 同步失败/);
  assert.equal(await readFile(join(corrupt.cwd, ".git"), "utf8"), "invalid metadata\n");
  console.log("PASS: auto-init/unborn/empty repositories, initial snapshot without identity/hooks, ignored files, idempotency, staged/parent/nested/corrupt safeguards");
} finally {
  for (const key of isolatedKeys) { if (savedEnv[key] === undefined) delete process.env[key]; else process.env[key] = savedEnv[key]; }
  await rm(sandbox, { recursive: true, force: true });
}
