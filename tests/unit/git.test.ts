import { test, expect } from "vitest";
import {
  mkdtemp,
  writeFile,
  readFile,
  mkdir,
  unlink,
  access,
} from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import {
  enableGit,
  checkpointGit,
  switchFiles,
  git,
  diskRevision,
  diffFiles,
  withRepositoryTransaction,
} from "../../packages/git-checkpoints";
const repository = async () => {
  const root = await mkdtemp(join(tmpdir(), "pi-desktop-git-"));
  await writeFile(join(root, ".gitignore"), "ignored.txt\n");
  await writeFile(join(root, "ignored.txt"), "PRIVATE");
  await writeFile(join(root, "中文 空格.txt"), "initial\r\n");
  return root;
};
test("real Git adds/modifies/deletes/binary, hooks and original branch stay intact", async () => {
  const root = await repository();
  let state = await enableGit(root, true);
  // Pin repository normalization; do not depend on the user's core.autocrlf.
  await git(root, ["config", "core.autocrlf", "false"]);
  const original = await git(root, ["rev-parse", state.original!]);
  const hooks = join(root, ".git/hooks");
  await writeFile(join(hooks, "pre-commit"), "#!/bin/sh\nexit 99\n");
  await writeFile(
    join(hooks, "post-checkout"),
    "#!/bin/sh\nprintf HOOK_RAN > hook-sentinel.txt\n",
  );
  await writeFile(join(root, "中文 空格.txt"), "changed\r\n");
  await writeFile(join(root, "binary.bin"), Buffer.from([0, 1, 2, 255]));
  const point = await checkpointGit(state);
  state = { ...state, head: point };
  await writeFile(join(root, "中文 空格.txt"), "later");
  await unlink(join(root, "binary.bin"));
  const later = await checkpointGit(state);
  state = { ...state, head: later };
  const textDiff = await diffFiles(root, "中文 空格.txt", point, later);
  expect(textDiff.original).toBe("changed\r\n");
  expect(textDiff.modified).toBe("later");
  const removedBinary = await diffFiles(root, "binary.bin", point, later);
  expect(removedBinary.binary).toBe(true);
  state = await switchFiles(state, point);
  expect(await readFile(join(root, "中文 空格.txt"), "utf8")).toBe(
    "changed\r\n",
  );
  expect([...(await readFile(join(root, "binary.bin")))]).toEqual([
    0, 1, 2, 255,
  ]);
  expect(await readFile(join(root, "ignored.txt"), "utf8")).toBe("PRIVATE");
  expect(await git(root, ["rev-parse", state.original!])).toBe(original);
  await expect(access(join(root, "hook-sentinel.txt"))).rejects.toThrow();
});
test("configured executable Git filters fail closed before snapshot", async () => {
  const root = await repository();
  const state = await enableGit(root, true);
  await git(root, ["config", "filter.test.clean", "unexpected-command"]);
  await writeFile(join(root, ".gitattributes"), "*.txt filter=test\n");
  await expect(checkpointGit(state)).rejects.toThrow("过滤器");
});
test("linked worktrees share a nonblocking Git transaction lock", async () => {
  const root = await repository();
  await enableGit(root, true);
  const linked = join(await mkdtemp(join(tmpdir(), "pi-worktree-")), "linked");
  await git(root, ["worktree", "add", "-b", "linked-test", linked, "HEAD"]);
  await withRepositoryTransaction(root, async () => {
    await expect(
      withRepositoryTransaction(linked, async () => true),
    ).rejects.toThrow("Git 管理目录");
  });
  expect(await withRepositoryTransaction(linked, async () => "released")).toBe(
    "released",
  );
});
test("staged changes block switching and snapshots, untracked contents invalidate preview", async () => {
  const root = await repository();
  const state = await enableGit(root, true);
  await writeFile(join(root, "new.txt"), "one");
  const before = await diskRevision(root);
  await writeFile(join(root, "new.txt"), "two");
  expect(await diskRevision(root)).not.toBe(before);
  await git(root, ["add", "new.txt"]);
  await expect(checkpointGit(state)).rejects.toThrow("暂存区");
});
test("parent repository and nested repository fail without taking ownership", async () => {
  const root = await repository();
  await enableGit(root, true);
  const child = join(root, "child");
  await mkdir(child);
  await expect(enableGit(child, false)).rejects.toThrow("根目录");
  await git(child, ["init"]);
  await writeFile(join(child, "nested.txt"), "nested");
  const state = {
    enabled: true,
    repo: root,
    branch: await git(root, ["symbolic-ref", "--short", "HEAD"]),
    head: await git(root, ["rev-parse", "HEAD"]),
  };
  await expect(checkpointGit(state)).rejects.toThrow("嵌套仓库");
});
