import {
  git,
  validate,
  ensureRepository,
  ensureInitialCommit,
  snapshot,
  createFileCommit,
} from "./primitives";
import { randomUUID, createHash } from "node:crypto";
import { readFile, realpath } from "node:fs/promises";
import { resolve, join } from "node:path";
import { AppError } from "../contracts";
export type GitState = {
  enabled: boolean;
  branch?: string;
  original?: string;
  repo?: string;
  head?: string;
};
export { git, validate };
const canonical = (path: string) =>
  process.platform === "win32" ? resolve(path).toLowerCase() : resolve(path);
const repositoryTransactions = new Set<string>();
// Nonblocking short transaction lock shared by linked worktrees. It never waits
// while holding a working-directory lease and cannot deadlock another task.
export async function withRepositoryTransaction<T>(
  cwd: string,
  operation: () => Promise<T>,
): Promise<T> {
  const common = await git(cwd, [
    "rev-parse",
    "--path-format=absolute",
    "--git-common-dir",
  ]);
  const key = canonical(await realpath(common));
  if (repositoryTransactions.has(key))
    throw new AppError(
      "PROJECT_BUSY",
      "同一 Git 管理目录正在执行事务，请稍后重试",
    );
  repositoryTransactions.add(key);
  try {
    return await operation();
  } finally {
    repositoryTransactions.delete(key);
  }
}
export async function inspectGit(cwd: string) {
  try {
    const root = await git(cwd, ["rev-parse", "--show-toplevel"]);
    const branch = await git(cwd, ["symbolic-ref", "--short", "HEAD"]).catch(
      () => "(detached)",
    );
    const status = await git(cwd, ["status", "--short"]);
    let reason: string | undefined;
    if (canonical(root) !== canonical(cwd)) reason = "项目不是仓库根目录";
    else
      try {
        await validate(cwd, undefined, false);
      } catch (e) {
        reason = String(e);
      }
    return { available: true, root, branch, status, reason };
  } catch (e) {
    return { available: false, error: String(e) };
  }
}
export async function enableGit(
  cwd: string,
  initialize: boolean,
): Promise<GitState> {
  if (!initialize) {
    try {
      await git(cwd, ["rev-parse", "--show-toplevel"]);
    } catch {
      throw new AppError(
        "GIT_UNSUPPORTED_STATE",
        "请明确允许初始化本地仓库后重试；Git 错误不会自动忽略。",
      );
    }
  }
  const repo = await ensureRepository(cwd);
  if (canonical(await realpath(repo)) !== canonical(await realpath(cwd)))
    throw new AppError("GIT_UNSUPPORTED_STATE", "首版只支持项目等于仓库根目录");
  return withRepositoryTransaction(repo, async () => {
    await validate(repo, undefined, false);
    await ensureInitialCommit(repo);
    await validate(repo);
    const original = await git(repo, ["symbolic-ref", "--short", "HEAD"]);
    const branch = `pi-desktop/${randomUUID()}`;
    await git(repo, ["switch", "--no-overwrite-ignore", "-c", branch]);
    try {
      const head = await snapshot(repo, branch);
      return { enabled: true, branch, original, repo, head };
    } catch (e) {
      await git(repo, ["switch", "--no-overwrite-ignore", original]);
      throw e;
    }
  });
}
export async function checkpointGit(state: GitState): Promise<string> {
  if (!state.enabled || !state.repo || !state.branch)
    throw new AppError("CHECKPOINT_MISSING", "Git 同步未启用");
  const { repo, branch } = state;
  return withRepositoryTransaction(repo, async () => {
    await validate(repo, branch);
    const head = await git(repo, ["rev-parse", "HEAD"]);
    if (state.head && head !== state.head)
      throw new AppError("GIT_UNSUPPORTED_STATE", "HEAD 被外部修改，暂停同步");
    return snapshot(repo, branch);
  });
}
export async function switchFiles(
  state: GitState,
  oid: string,
): Promise<GitState> {
  if (
    !state.repo ||
    !state.branch ||
    !/^pi-desktop\/[\w/-]+$/.test(state.branch)
  )
    throw new AppError("GIT_UNSUPPORTED_STATE", "非应用分支，拒绝切换");
  const { repo, branch: sourceBranch } = state;
  return withRepositoryTransaction(repo, async () => {
    await validate(repo, sourceBranch);
    await verifyOid(repo, oid);
    const branch = `pi-desktop/${randomUUID()}`;
    await git(repo, ["switch", "--no-overwrite-ignore", "-c", branch, oid]);
    return { ...state, branch, head: oid };
  });
}
export async function rollbackFiles(current: GitState, source: GitState) {
  if (
    !source.repo ||
    !source.branch ||
    !/^pi-desktop\/[\w/-]+$/.test(source.branch)
  )
    throw new Error("无有效源分支");
  const { repo, branch } = source;
  return withRepositoryTransaction(repo, async () => {
    await validate(repo);
    await git(repo, ["switch", "--no-overwrite-ignore", branch]);
    const head = await git(repo, ["rev-parse", "HEAD"]);
    if (head !== source.head) throw new Error("源分支发生变化，需人工检查备份");
    return { ...source };
  });
}
export async function verifyOid(repo: string, oid: string) {
  if (!/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(oid))
    throw new AppError("CHECKPOINT_MISSING", "检查点对象非法");
  await git(repo, ["cat-file", "-e", `${oid}^{commit}`]);
}
export async function diskRevision(repo: string) {
  const hash = createHash("sha256");
  hash.update(await git(repo, ["rev-parse", "HEAD"]));
  hash.update(await git(repo, ["diff", "--binary", "HEAD", "--"]));
  const untracked = await git(repo, [
    "ls-files",
    "--others",
    "--exclude-standard",
    "-z",
  ]);
  for (const path of untracked.split("\0").filter(Boolean)) {
    hash.update(path);
    hash.update(await readFile(join(repo, path)));
  }
  return hash.digest("hex");
}
export async function diffFiles(
  repo: string,
  path: string,
  oid?: string,
  otherOid?: string,
) {
  if (oid) await verifyOid(repo, oid);
  if (otherOid) await verifyOid(repo, otherOid);
  const current = await readFile(join(repo, path), "utf8").catch(() => "");
  const load = async (commit: string) =>
    await git(
      repo,
      [
        "show",
        "--no-ext-diff",
        "--no-textconv",
        `${commit}:${path.replace(/\\/g, "/")}`,
      ],
      {},
      undefined,
      true,
    ).catch(() => "");
  const original = oid
    ? await load(oid)
    : await git(
        repo,
        [
          "show",
          "--no-ext-diff",
          "--no-textconv",
          `HEAD:${path.replace(/\\/g, "/")}`,
        ],
        {},
        undefined,
        true,
      ).catch(() => "");
  const modified = otherOid ? await load(otherOid) : current;
  const binary = /\u0000|\uFFFD/.test(original + modified);
  return {
    original: binary ? "" : original,
    modified: binary ? "" : modified,
    binary,
  };
}
export async function previewDiff(state: GitState, oid: string) {
  await verifyOid(state.repo!, oid);
  return {
    diskRevision: await diskRevision(state.repo!),
    diff: await git(state.repo!, ["diff", "--stat", oid, "--"]),
    files: await git(state.repo!, ["diff", "--name-status", oid, "--"]),
  };
}
export async function durableBackup(state: GitState) {
  return withRepositoryTransaction(state.repo!, async () => {
    await validate(state.repo!, state.branch);
    const oid = await createFileCommit(
      state.repo!,
      await git(state.repo!, ["rev-parse", "HEAD"]),
    );
    return oid;
  });
}
