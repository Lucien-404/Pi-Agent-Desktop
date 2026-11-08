import { _electron as electron } from "playwright";
import assert from "node:assert/strict";
import {
  mkdir,
  mkdtemp,
  readFile,
  rename,
  unlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const root = await mkdtemp(join(tmpdir(), "Pi 编辑保存 "));
const project = join(root, "项目");
const home = join(root, "home");
const agent = join(root, "agent");
const data = join(root, "data");
await Promise.all([project, home, agent].map((path) => mkdir(path)));
const path = "probe.py";
const file = join(project, path);
await writeFile(file, "\uFEFFfirst\r\n");

let app, page;
const errors = [];
const checks = [];
const launch = async () => {
  const executablePath = process.env.PI_DESKTOP_EXE;
  app = await electron.launch({
    ...(executablePath ? { executablePath } : {}),
    args: executablePath ? [] : [resolve(".")],
    env: {
      ...process.env,
      HOME: home,
      USERPROFILE: home,
      PI_DESKTOP_DATA_DIR: data,
      PI_DESKTOP_AGENT_DIR: agent,
      PI_DESKTOP_OFFLINE: "1",
      PI_DESKTOP_TEST_NO_DIALOG: "1",
    },
  });
  page = await app.firstWindow();
  page.on("pageerror", (e) => errors.push({
    after: checks.at(-1),
    error: e.stack ?? String(e),
  }));
  await page.waitForFunction(() => !!window.desktop);
};
const call = (method, params = {}) =>
  page.evaluate(({ method, params }) => window.desktop.invoke(method, params), {
    method,
    params,
  });
const waitFor = async (predicate) => {
  for (let attempt = 0; attempt < 100; attempt++) {
    if (await predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  assert.fail("等待条件超时");
};
const edit = async (text) => {
  await page.getByLabel("文件编辑器").locator(".monaco-editor").click();
  await page.keyboard.press("Control+End");
  await page.keyboard.insertText(text);
};
const deleteProject = async () => {
  await page.getByLabel("删除项目 项目", { exact: true }).click();
  await page.getByRole("button", { name: "确认删除项目", exact: true }).click();
};

try {
  await launch();
  const { id: projectId } = await call("projects.add", {
    path: project,
    trusted: true,
  });
  const params = { projectId, path };
  const drafts = () => call("files.drafts", { projectId });
  await call("settings.save", { settings: { activeProject: projectId } });
  await app.close();
  await launch();
  await page
    .locator(".file-tree")
    .getByRole("button", { name: path, exact: true })
    .click();

  await edit("# 自动保存");
  await waitFor(
    async () => (await readFile(file, "utf8")) === "\uFEFFfirst\r\n# 自动保存",
  );
  await waitFor(async () => Object.keys(await drafts()).length === 0);
  checks.push("Monaco autosave without Ctrl+S preserves UTF-8 BOM and CRLF");

  const { conversation } = await call("conversations.create", { projectId });
  await call("chat.send", {
    conversationId: conversation.id,
    text: "/offline-slow editor busy",
  });
  await edit(" 等待任务");
  await page.getByText("项目忙，空闲后自动保存。", { exact: true }).waitFor();
  assert.equal(await readFile(file, "utf8"), "\uFEFFfirst\r\n# 自动保存");
  assert.match((await drafts())[path], /等待任务/);
  await call("chat.abort", { conversationId: conversation.id });
  await waitFor(async () =>
    (await readFile(file, "utf8")).endsWith(" 等待任务"),
  );
  checks.push("Busy cwd preserves the draft and retries after Agent abort");

  // Begin a versioned save and send a newer draft without waiting for the reply.
  const disk = await call("files.read", params);
  const otherPath = "并发.txt";
  await writeFile(join(project, otherPath), "old");
  const other = await call("files.read", { projectId, path: otherPath });
  await page.evaluate(
    async ({ projectId, path, version }) => {
      const params = { projectId, path };
      await window.desktop.invoke("files.buffer", {
        ...params,
        dirty: true,
        content: "first",
      });
      const saving = window.desktop.invoke("files.save", {
        ...params,
        content: "first",
        expectedVersion: version,
      });
      await window.desktop.invoke("files.buffer", {
        ...params,
        dirty: true,
        content: "newer",
      });
      await saving;
    },
    { projectId, path: otherPath, version: other.version },
  );
  assert.equal(await readFile(join(project, otherPath), "utf8"), "first");
  assert.equal((await drafts())[otherPath], "newer");
  checks.push("A versioned save keeps a newer concurrent draft");

  await edit(" 我的修改");
  await writeFile(file, "external edit");
  const compare = page.getByRole("button", { name: "比较并选择", exact: true });
  await compare.waitFor();
  assert.equal(await readFile(file, "utf8"), "external edit");
  assert.match((await drafts())[path], /我的修改/);
  await compare.click();
  await page.getByRole("button", { name: "用草稿覆盖此磁盘版本" }).click();
  await waitFor(
    async () => (await readFile(file, "utf8")) === disk.content + " 我的修改",
  );
  checks.push(
    "External edit is retained until the user explicitly replaces the compared version",
  );

  await edit(" 文件消失后保留");
  await unlink(file);
  const missingNotice = () =>
    page.locator(".file-conflict").filter({
      hasText: "文件已不存在。草稿已保留，可选中文本复制。",
    });
  await missingNotice().waitFor();
  const missingDraft = (await drafts())[path];
  assert.match(missingDraft, /文件消失后保留/);
  await assert.rejects(readFile(file), { code: "ENOENT" });
  await app.close();
  await launch();
  await page.locator(".file-tabs").getByText(path, { exact: false }).click();
  await missingNotice().waitFor();
  assert.equal((await drafts())[path], missingDraft);
  assert.equal((await drafts())[otherPath], "newer");
  await page.getByLabel("关闭 " + otherPath, { exact: true }).click();
  await page
    .getByRole("button", { name: "放弃草稿并关闭", exact: true })
    .click();
  await waitFor(async () => !Object.hasOwn(await drafts(), otherPath));
  checks.push(
    "Deleted file draft reopens after restart and unlisted drafts can be discarded",
  );

  await assert.rejects(call("projects.delete", { projectId }), /未保存文件/);
  const terminal = await call("terminals.create", { projectId });
  await assert.rejects(
    call("projects.delete", { projectId, keepEditorDrafts: true }),
    /终端/,
  );
  await call("terminals.close", { terminalId: terminal.id });
  await app.close();
  const moved = project + "-已移走";
  await rename(project, moved);
  await launch();
  await deleteProject();
  await page.getByText(path, { exact: true }).click();
  assert.equal(
    await page.getByLabel(path + " 草稿").inputValue(),
    missingDraft.replaceAll("\r\n", "\n"),
  );
  await page
    .getByRole("button", { name: "保留草稿并删除项目", exact: true })
    .click();
  await waitFor(
    async () => !(await call("projects.list")).some((p) => p.id === projectId),
  );
  await rename(moved, project);
  const restored = await call("projects.add", { path: project });
  assert.equal(restored.id, projectId);
  assert.equal((await drafts())[path], missingDraft);
  await assert.rejects(readFile(file), { code: "ENOENT" });
  checks.push(
    "Missing cwd can be removed with confirmation, terminal gate stays active, draft survives re-add",
  );
  assert.deepEqual(errors, []);
  await writeFile(
    process.env.PI_DESKTOP_REPORT ?? "docs/evidence/editor-autosave.json",
    JSON.stringify(
      {
        root,
        executable: process.env.PI_DESKTOP_EXE,
        checks,
        pageErrors: errors,
      },
      null,
      2,
    ),
  );
  for (const check of checks) console.log("PASS", check);
} catch (error) {
  console.error({
    root,
    checks,
    errors,
    workspace: await page
      ?.locator(".editor-pane")
      .innerText()
      .catch(() => ""),
  });
  throw error;
} finally {
  await app?.close().catch(() => {});
}
