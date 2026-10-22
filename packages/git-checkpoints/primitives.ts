// Adapted from pi-web-ui-server 0.3.2 (MIT); original retained in packages/migrated-web.
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
const hooksDirectory = mkdtemp(join(tmpdir(), "pi-desktop-no-hooks-"));
class GitCommandError extends Error {
  constructor(
    readonly code: string | number | null | undefined,
    readonly stderr: string,
    message: string,
  ) {
    super(message);
  }
}

export async function git(
  repo: string,
  args: string[],
  env: NodeJS.ProcessEnv = {},
  input?: string,
  raw = false,
): Promise<string> {
  const hooks = await hooksDirectory;
  return new Promise((done, reject) => {
    const child = execFile(
      "git",
      [
        "-c",
        `core.hooksPath=${hooks}`,
        "-c",
        "core.fsmonitor=false",
        "-c",
        "commit.gpgSign=false",
        "-C",
        repo,
        args[0],
        ...(args[0] === "diff" ? ["--no-ext-diff", "--no-textconv"] : []),
        ...args.slice(1),
      ],
      {
        windowsHide: true,
        timeout: 120_000,
        maxBuffer: 8 * 1024 * 1024,
        env: {
          ...Object.fromEntries(
            Object.entries(process.env).filter(
              ([name]) => !name.startsWith("GIT_"),
            ),
          ),
          GIT_DIR: undefined,
          GIT_COMMON_DIR: undefined,
          GIT_WORK_TREE: undefined,
          GIT_INDEX_FILE: undefined,
          ...env,
          GIT_TERMINAL_PROMPT: "0",
          LC_ALL: "C",
        },
      },
      (error, stdout, stderr) => {
        if (error)
          reject(
            new GitCommandError(
              error.code,
              stderr,
              `Git 同步失败：${stderr.trim() || error.message}`,
            ),
          );
        else done(raw || args.includes("-z") ? stdout : stdout.trim());
      },
    );
    child.stdin?.end(input);
  });
}
export async function validate(
  repo: string,
  branch?: string,
  requireHead = true,
): Promise<void> {
  if (requireHead) await git(repo, ["rev-parse", "--verify", "HEAD"]);
  const files = await git(repo, [
    "ls-files",
    "--cached",
    "--others",
    "--exclude-standard",
    "-z",
  ]);
  const attributes = files
    ? (
        await git(repo, ["check-attr", "--stdin", "-z", "filter"], {}, files)
      ).split("\0")
    : [];
  if (
    attributes.some(
      (value, index) =>
        index % 3 === 2 &&
        value !== "unspecified" &&
        value !== "unset" &&
        value !== "",
    )
  )
    throw new Error(
      "Git 同步暂不支持配置了 clean/smudge/process 过滤器的仓库（含 Git LFS）",
    );
  if (await git(repo, ["diff", "--cached", "--name-only"]))
    throw new Error("Git 暂存区有改动，请先提交或取消暂存，再执行同步操作");
  if (
    (await git(repo, ["ls-files", "--stage"]))
      .split("\n")
      .some((line) => line.startsWith("160000 "))
  )
    throw new Error("Git 同步暂不支持子模块");
  if (
    await git(repo, ["ls-files", "-v"]).then((text) =>
      text.split("\n").some((line) => /^[a-zS] /.test(line)),
    )
  )
    throw new Error(
      "Git 同步不支持 sparse-checkout / skip-worktree / assume-unchanged",
    );
  for (const marker of [
    "MERGE_HEAD",
    "CHERRY_PICK_HEAD",
    "REVERT_HEAD",
    "rebase-merge",
    "rebase-apply",
  ]) {
    const path = await git(repo, ["rev-parse", "--git-path", marker]);
    if (existsSync(resolve(repo, path)))
      throw new Error("请先完成或取消 Git merge/rebase/cherry-pick");
  }
  if (
    branch &&
    (await git(repo, ["symbolic-ref", "--short", "HEAD"])) !== branch
  )
    throw new Error(`Git 分支已被外部切换，请切回 ${branch}，或关闭 Git 同步`);
}
// Build a complete tree with an isolated index. Never run git clean/reset --hard,
// never move the user's original branch, and never invoke commit hooks.
export async function createFileCommit(
  repo: string,
  head?: string,
): Promise<string> {
  const temporary = await mkdtemp(join(tmpdir(), "pi-web-git-"));
  try {
    const env = { GIT_INDEX_FILE: join(temporary, "index") };
    await git(repo, head ? ["read-tree", head] : ["read-tree", "--empty"], env);
    try {
      await git(repo, ["add", "-A", "--", "."], env);
    } catch (error) {
      if (
        error instanceof GitCommandError &&
        error.stderr.includes("does not have a commit checked out")
      )
        throw new Error("Git 同步不支持嵌套仓库，请将其加入 .gitignore");
      throw error;
    }
    if (
      (await git(repo, ["ls-files", "--stage"], env))
        .split("\n")
        .some((line) => line.startsWith("160000 "))
    )
      throw new Error("Git 同步不支持嵌套仓库，请将其加入 .gitignore");
    const tree = await git(repo, ["write-tree"], env);
    if (head && tree === (await git(repo, ["rev-parse", `${head}^{tree}`])))
      return head;
    const commit = await git(repo, [
      "-c",
      "user.name=Pi Desktop",
      "-c",
      "user.email=pi-web@localhost",
      "commit-tree",
      tree,
      ...(head ? ["-p", head] : []),
      "-m",
      head ? "Pi Desktop file checkpoint" : "Pi Desktop initial file snapshot",
    ]);
    // Keep the immutable object reachable before changing HEAD/index.
    await git(repo, [
      "update-ref",
      `refs/pi-desktop/checkpoints/${commit}`,
      commit,
    ]);
    return commit;
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
}

export async function snapshot(repo: string, branch: string): Promise<string> {
  await validate(repo, branch);
  const head = await git(repo, ["rev-parse", "HEAD"]);
  const commit = await createFileCommit(repo, head);
  if (commit !== head) {
    await git(repo, ["read-tree", commit]);
    try {
      await git(repo, ["update-ref", `refs/heads/${branch}`, commit, head]);
    } catch (error) {
      await git(repo, ["read-tree", head]);
      throw error;
    }
  }
  return commit;
}

export async function ensureRepository(cwd: string): Promise<string> {
  try {
    return await git(cwd, ["rev-parse", "--show-toplevel"]);
  } catch (error) {
    // Missing Git, unsafe ownership, corrupt metadata and permission errors
    // must not be mistaken for an uninitialized directory.
    if (
      !(error instanceof GitCommandError) ||
      error.code !== 128 ||
      !error.stderr.includes("not a git repository") ||
      existsSync(join(cwd, ".git"))
    )
      throw error;
    await git(cwd, ["init"]);
    return git(cwd, ["rev-parse", "--show-toplevel"]);
  }
}

export async function ensureInitialCommit(repo: string): Promise<void> {
  try {
    await git(repo, ["rev-parse", "--verify", "--quiet", "HEAD"]);
    return;
  } catch (error) {
    if (!(error instanceof GitCommandError) || error.code !== 1) throw error;
  }
  // Only an unborn branch is eligible. A broken existing ref is not an empty repo.
  const ref = await git(repo, ["symbolic-ref", "HEAD"]);
  if (!ref.startsWith("refs/heads/"))
    throw new Error("无法为当前 Git HEAD 创建初始提交");
  try {
    await git(repo, ["show-ref", "--verify", "--quiet", ref]);
    throw new Error("Git HEAD 无法读取，请先修复仓库");
  } catch (error) {
    if (!(error instanceof GitCommandError) || error.code !== 1) throw error;
  }
  await validate(repo, undefined, false);
  if (await git(repo, ["ls-files"]))
    throw new Error("Git 暂存区有改动，请先取消暂存，再自动创建初始提交");
  const commit = await createFileCommit(repo);
  await git(repo, ["read-tree", commit]);
  try {
    await git(repo, ["update-ref", ref, commit, ""]);
  } catch (error) {
    await git(repo, ["read-tree", "--empty"]);
    throw error;
  }
}
