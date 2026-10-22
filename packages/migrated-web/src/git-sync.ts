import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { randomUUID } from "node:crypto";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";

const CONFIG = "pi-web-git-config";
const POINT = "pi-web-git-point";
const ROOT = "$root";
type Config = { enabled: boolean; repo?: string; branch?: string };
type Point = { repo: string; commit: string; point: string };
type GitRuntime = { queue: Promise<unknown>; active: boolean; error?: string };
const key = Symbol.for("pi-web-ui-server.git");
const globals = globalThis as typeof globalThis & { [key]?: GitRuntime };
const runtime = globals[key] ??= { queue: Promise.resolve(), active: false };

export function gitConfig(ctx: ExtensionContext): Config {
	let config: Config = { enabled: false };
	for (const entry of ctx.sessionManager.getEntries()) {
		if (entry.type === "custom" && entry.customType === CONFIG) config = entry.data as Config;
	}
	return config;
}
export function gitStatus(ctx: ExtensionContext) {
	const config = gitConfig(ctx);
	const checkpoints: Record<string, string> = Object.create(null);
	for (const entry of ctx.sessionManager.getEntries()) {
		if (entry.type !== "custom" || entry.customType !== POINT) continue;
		const data = entry.data as Point;
		if (data.repo !== config.repo) continue;
		checkpoints[data.point] = data.commit;
		checkpoints[entry.id] = data.commit;
	}
	for (const entry of ctx.sessionManager.getEntries()) {
		if (!["model_change", "thinking_level_change", "label", "session_info", "custom"].includes(entry.type)) continue;
		if (!checkpoints[entry.id] && entry.parentId && checkpoints[entry.parentId]) checkpoints[entry.id] = checkpoints[entry.parentId];
	}
	return { ...config, error: config.enabled ? runtime.error : undefined, checkpoints };
}
function ownedConfig(ctx: ExtensionContext): Config {
	const config = gitConfig(ctx);
	if (config.enabled) {
		const canonical = (path: string) => process.platform === "win32" ? resolve(path).toLowerCase() : resolve(path);
		if (typeof config.repo !== "string" || canonical(config.repo) !== canonical(ctx.cwd) ||
			typeof config.branch !== "string" || !/^pi-web\/[a-zA-Z0-9/-]+$/.test(config.branch)) throw new Error("无效的 Git 同步配置，请关闭同步后重新开启");
	}
	return config;
}
export function gitTransitionActive(): boolean { return runtime.active; }
export function gitExclusive<T>(fn: () => Promise<T>): Promise<T> {
	const work = runtime.queue.then(fn);
	runtime.queue = work.catch(() => {});
	return work;
}

class GitCommandError extends Error {
	constructor(readonly code: string | number | null | undefined, readonly stderr: string, message: string) { super(message); }
}

async function git(repo: string, args: string[], env: NodeJS.ProcessEnv = {}): Promise<string> {
	return new Promise((done, reject) => {
		execFile("git", ["-C", repo, ...args], {
			windowsHide: true, timeout: 120_000, maxBuffer: 8 * 1024 * 1024,
			env: { ...process.env, GIT_DIR: undefined, GIT_COMMON_DIR: undefined, GIT_WORK_TREE: undefined, GIT_INDEX_FILE: undefined, ...env, GIT_TERMINAL_PROMPT: "0", LC_ALL: "C" },
		}, (error, stdout, stderr) => {
			if (error) reject(new GitCommandError(error.code, stderr, `Git 同步失败：${stderr.trim() || error.message}`));
			else done(stdout.trim());
		});
	});
}
async function validate(repo: string, branch?: string, requireHead = true): Promise<void> {
	if (requireHead) await git(repo, ["rev-parse", "--verify", "HEAD"]);
	if (await git(repo, ["diff", "--cached", "--name-only"])) throw new Error("Git 暂存区有改动，请先提交或取消暂存，再执行同步操作");
	if ((await git(repo, ["ls-files", "--stage"])).split("\n").some(line => line.startsWith("160000 "))) throw new Error("Git 同步暂不支持子模块");
	if (await git(repo, ["ls-files", "-v"]).then(text => text.split("\n").some(line => /^[a-zS] /.test(line)))) throw new Error("Git 同步不支持 sparse-checkout / skip-worktree / assume-unchanged");
	for (const marker of ["MERGE_HEAD", "CHERRY_PICK_HEAD", "REVERT_HEAD", "rebase-merge", "rebase-apply"]) {
		const path = await git(repo, ["rev-parse", "--git-path", marker]);
		if (existsSync(resolve(repo, path))) throw new Error("请先完成或取消 Git merge/rebase/cherry-pick");
	}
	if (branch && await git(repo, ["symbolic-ref", "--short", "HEAD"]) !== branch) throw new Error(`Git 分支已被外部切换，请切回 ${branch}，或关闭 Git 同步`);
}
function branchName(ctx: ExtensionContext): string {
	return `pi-web/${ctx.sessionManager.getSessionId().slice(0, 8)}/${randomUUID().slice(0, 8)}`;
}

// Build a complete tree with an isolated index. Never run git clean/reset --hard,
// never move the user's original branch, and never invoke commit hooks.
async function createFileCommit(repo: string, head?: string): Promise<string> {
	const temporary = await mkdtemp(join(tmpdir(), "pi-web-git-"));
	try {
		const env = { GIT_INDEX_FILE: join(temporary, "index") };
		await git(repo, head ? ["read-tree", head] : ["read-tree", "--empty"], env);
		await git(repo, ["add", "-A", "--", "."], env);
		if ((await git(repo, ["ls-files", "--stage"], env)).split("\n").some(line => line.startsWith("160000 "))) throw new Error("Git 同步不支持嵌套仓库，请将其加入 .gitignore");
		const tree = await git(repo, ["write-tree"], env);
		if (head && tree === await git(repo, ["rev-parse", `${head}^{tree}`])) return head;
		const commit = await git(repo, ["-c", "user.name=pi Web UI", "-c", "user.email=pi-web@localhost", "commit-tree", tree,
			...(head ? ["-p", head] : []), "-m", head ? "pi Web UI file checkpoint" : "pi Web UI initial file snapshot"]);
		// Keep the immutable object reachable before changing HEAD/index.
		await git(repo, ["update-ref", `refs/pi-web/checkpoints/${commit}`, commit]);
		return commit;
	} finally { await rm(temporary, { recursive: true, force: true }); }
}

async function snapshot(repo: string, branch: string): Promise<string> {
	await validate(repo, branch);
	const head = await git(repo, ["rev-parse", "HEAD"]);
	const commit = await createFileCommit(repo, head);
	if (commit !== head) {
		await git(repo, ["read-tree", commit]);
		try { await git(repo, ["update-ref", `refs/heads/${branch}`, commit, head]); }
		catch (error) { await git(repo, ["read-tree", head]); throw error; }
	}
	return commit;
}

async function ensureRepository(cwd: string): Promise<string> {
	try { return await git(cwd, ["rev-parse", "--show-toplevel"]); }
	catch (error) {
		// Missing Git, unsafe ownership, corrupt metadata and permission errors
		// must not be mistaken for an uninitialized directory.
		if (!(error instanceof GitCommandError) || error.code !== 128 ||
			!error.stderr.includes("not a git repository") || existsSync(join(cwd, ".git"))) throw error;
		await git(cwd, ["init"]);
		return git(cwd, ["rev-parse", "--show-toplevel"]);
	}
}

async function ensureInitialCommit(repo: string): Promise<void> {
	try { await git(repo, ["rev-parse", "--verify", "--quiet", "HEAD"]); return; }
	catch (error) { if (!(error instanceof GitCommandError) || error.code !== 1) throw error; }
	// Only an unborn branch is eligible. A broken existing ref is not an empty repo.
	const ref = await git(repo, ["symbolic-ref", "HEAD"]);
	if (!ref.startsWith("refs/heads/")) throw new Error("无法为当前 Git HEAD 创建初始提交");
	try {
		await git(repo, ["show-ref", "--verify", "--quiet", ref]);
		throw new Error("Git HEAD 无法读取，请先修复仓库");
	} catch (error) { if (!(error instanceof GitCommandError) || error.code !== 1) throw error; }
	await validate(repo, undefined, false);
	if (await git(repo, ["ls-files"])) throw new Error("Git 暂存区有改动，请先取消暂存，再自动创建初始提交");
	const commit = await createFileCommit(repo);
	await git(repo, ["read-tree", commit]);
	try { await git(repo, ["update-ref", ref, commit, ""]); }
	catch (error) { await git(repo, ["read-tree", "--empty"]); throw error; }
}

function record(ctx: ExtensionContext, pi: ExtensionAPI, repo: string, commit: string): void {
	pi.appendEntry(POINT, { repo, commit, point: ctx.sessionManager.getLeafId() ?? ROOT } satisfies Point);
}

export async function setGitSync(ctx: ExtensionContext, pi: ExtensionAPI, enabled: boolean): Promise<void> {
	if (!enabled) {
		pi.appendEntry(CONFIG, { ...gitConfig(ctx), enabled: false });
		runtime.error = undefined;
		return;
	}
	if (gitConfig(ctx).enabled) return;
	const repo = await ensureRepository(ctx.cwd);
	// Taking ownership of an entire parent repository would be surprising.
	const canonical = (path: string) => process.platform === "win32" ? resolve(path).toLowerCase() : resolve(path);
	if (canonical(repo) !== canonical(ctx.cwd)) throw new Error("请在 Git 仓库根目录启动 pi 后开启同步");
	await ensureInitialCommit(repo);
	await validate(repo);
	const branch = branchName(ctx);
	const original = await git(repo, ["rev-parse", "--abbrev-ref", "HEAD"]);
	const head = await git(repo, ["rev-parse", "HEAD"]);
	await git(repo, ["switch", "--no-overwrite-ignore", "-c", branch]);
	let commit: string;
	try { commit = await snapshot(repo, branch); }
	catch (error) { await git(repo, ["switch", "--no-overwrite-ignore", ...(original === "HEAD" ? ["--detach", head] : [original])]); throw error; }
	const empty = !ctx.sessionManager.getBranch().some(entry => entry.type === "message" || entry.type === "custom_message");
	if (empty) pi.appendEntry(POINT, { repo, commit, point: ROOT } satisfies Point);
	else record(ctx, pi, repo, commit);
	pi.appendEntry(CONFIG, { enabled: true, repo, branch } satisfies Config);
	runtime.error = undefined;
}

// message_end(user) runs before the user entry is persisted: this captures the
// parent state, including steering messages. turn_end captures assistant + tools.
export async function checkpoint(ctx: ExtensionContext, pi: ExtensionAPI): Promise<void> {
	if (!gitConfig(ctx).enabled || runtime.active) return;
	await gitExclusive(async () => {
		let config: Config;
		try { config = ownedConfig(ctx); }
		catch (error) { runtime.error = String(error); ctx.ui.notify(runtime.error, "error"); return; }
		if (!config.enabled) return;
		try {
			const commit = await snapshot(config.repo!, config.branch!);
			record(ctx, pi, config.repo!, commit);
			runtime.error = undefined;
		} catch (error) {
			runtime.error = error instanceof Error ? error.message : String(error);
			ctx.ui.notify(runtime.error, "error");
		}
	});
}

function targetCommit(ctx: ExtensionContext, point: string | null, repo: string): string {
	const status = gitStatus(ctx);
	if (status.repo !== repo) throw new Error("目标会话不属于当前同步仓库");
	let id = point;
	while (id) {
		if (status.checkpoints[id]) return status.checkpoints[id];
		const entry = ctx.sessionManager.getEntry(id);
		// Only metadata may inherit a snapshot. Never invent a historical file state.
		if (!entry || entry.type === "message" || entry.type === "custom_message" || entry.type === "compaction" || entry.type === "branch_summary") break;
		id = entry.parentId;
	}
	if (!point && status.checkpoints[ROOT]) return status.checkpoints[ROOT];
	throw new Error("此节点没有文件检查点（可能早于开启同步），无法安全回退。可关闭 Git 同步后仅切换对话");
}

// The caller holds gitExclusive, after waitForIdle. Session mutation remains in
// the command bridge; hooks must not acquire this lock during a transition.
export async function withGitTransition<T>(ctx: ExtensionContext, pi: ExtensionAPI,
	target: ExtensionContext | null, point: string | null, operation: () => Promise<T>,
	fresh: () => { ctx: ExtensionContext; pi: ExtensionAPI }): Promise<T> {
	const config = ownedConfig(ctx);
	if (!config.enabled) {
		if (target && target !== ctx && gitConfig(target).enabled) throw new Error("请先在当前会话开启 Git 同步，再切换到已同步会话");
		const result = await operation();
		if (!(result as { cancelled?: boolean } | undefined)?.cancelled) {
			// Forking an older path can copy an old enabled config while omitting
			// the later opt-out. The user's current opt-out must win.
			const current = fresh();
			if (gitConfig(current.ctx).enabled) current.pi.appendEntry(CONFIG, { ...gitConfig(current.ctx), enabled: false });
		}
		return result;
	}
	const repo = config.repo!;
	const commit = target ? targetCommit(target, point, repo) : null;
	if (commit && !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(commit)) throw new Error("无效的 Git 文件检查点");
	const backup = await snapshot(repo, config.branch!); // includes new, deleted, and manual edits
	const branch = branchName(ctx);
	runtime.active = true;
	try {
		await git(repo, ["switch", "--no-overwrite-ignore", "-c", branch, commit ?? backup]);
		let result: T;
		try {
			result = await operation();
			if ((result as { cancelled?: boolean } | undefined)?.cancelled) {
				await git(repo, ["switch", "--no-overwrite-ignore", config.branch!]);
				return result;
			}
		} catch (error) {
			try { await git(repo, ["switch", "--no-overwrite-ignore", config.branch!]); }
			catch (rollback) { runtime.error = `回滚失败，原文件保存在 ${config.branch} (${backup})：${String(rollback)}`; throw new Error(runtime.error); }
			throw error;
		}
		const current = fresh();
		current.pi.appendEntry(CONFIG, { enabled: true, repo, branch } satisfies Config);
		record(current.ctx, current.pi, repo, commit ?? backup);
		runtime.error = undefined;
		return result;
	} finally { runtime.active = false; }
}

export async function checkGitReady(ctx: ExtensionContext): Promise<void> {
	if (!gitConfig(ctx).enabled) return;
	try {
		const config = ownedConfig(ctx);
		if (runtime.error) throw new Error(runtime.error);
		await validate(config.repo!, config.branch!);
	} catch (error) {
		runtime.error = error instanceof Error ? error.message : String(error);
		throw error;
	}
}
