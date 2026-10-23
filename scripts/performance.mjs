import { _electron as electron } from "playwright";
import { mkdtemp, mkdir, writeFile, readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { tmpdir, cpus, totalmem } from "node:os";
import assert from "node:assert/strict";
const root = await mkdtemp(join(tmpdir(), "Pi 大树 验证 ")),
  cwd = join(root, "project"),
  agent = join(root, "agent");
await mkdir(cwd);
await mkdir(agent);
process.env.PI_CODING_AGENT_DIR = agent;
const { SessionManager } = await import("@earendil-works/pi-coding-agent");
const session = SessionManager.create(cwd, join(root, "sessions"));
for (let i = 0; i < 1000; i++) {
  session.appendMessage({
    role: "user",
    content: "问题 " + i,
    timestamp: Date.now(),
  });
  session.appendMessage({
    role: "assistant",
    content: [{ type: "text", text: "回答 " + i }],
    api: "offline",
    provider: "desktop-offline",
    model: "offline",
    usage: {
      input: 0,
      output: 0,
      cacheRead: 0,
      cacheWrite: 0,
      totalTokens: 0,
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
    },
    stopReason: "stop",
    timestamp: Date.now(),
  });
}
for (let i = 0; i < 8000; i++)
  session.appendCustomEntry("performance-metadata", { index: i });
const original = await readFile(session.getSessionFile(), "utf8");
const start = performance.now();
const app = await electron.launch({
  args: [resolve(".")],
  env: {
    ...process.env,
    PI_DESKTOP_DATA_DIR: join(root, "data"),
    PI_DESKTOP_AGENT_DIR: agent,
    PI_DESKTOP_OFFLINE: "1",
    PI_DESKTOP_TEST_NO_DIALOG: "1",
  },
});
try {
  const page = await app.firstWindow();
  await page.waitForFunction(() => !!window.desktop);
  const coldInteractiveMs = performance.now() - start;
  const call = (method, params = {}) =>
    page.evaluate(
      ({ method, params }) => window.desktop.invoke(method, params),
      { method, params },
    );
  const project = await call("projects.add", { path: cwd });
  await call("settings.save", { settings: { activeProject: project.id } });
  await app.evaluate(({ dialog }, path) => {
    dialog.showOpenDialog = async () => ({
      canceled: false,
      filePaths: [path],
    });
  }, session.getSessionFile());
  const imported = await call("conversations.import", {
    projectId: project.id,
  });
  const opening = performance.now();
  const snapshot = await call("conversations.open", {
    conversationId: imported.id,
  });
  const openSnapshotMs = performance.now() - opening;
  assert.equal(snapshot.messages.length, 300);
  await page.reload();
  await page
    .locator(".conversation-row")
    .filter({ hasText: "导入会话" })
    .locator(".conversation-open")
    .click();
  await page.getByLabel("消息输入").waitFor();
  const graphStart = performance.now();
  await page.getByRole("button", { name: "对话树", exact: true }).click();
  await page
    .getByText("1000 个回合 · 点击仅预览", { exact: true })
    .waitFor({ timeout: 60000 });
  await page.locator(".react-flow__node").first().waitFor({ timeout: 60000 });
  const graphReadyMs = performance.now() - graphStart;
  const frameStart = performance.now();
  await page.evaluate(
    () =>
      new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
  );
  const twoFramesMs = performance.now() - frameStart;
  await page.getByRole("button", { name: "定位当前", exact: true }).click();
  await page.getByRole("button", { name: "列表视图", exact: true }).click();
  await page.locator(".tree-list button").last().waitFor();
  assert.equal(
    await readFile(session.getSessionFile(), "utf8"),
    original,
    "import never edits original JSONL",
  );
  const metrics = await app.evaluate(({ app }) =>
    app.getAppMetrics().map((m) => ({
      name: m.name || m.type,
      workingSetKB: m.memory.workingSetSize,
    })),
  );
  await writeFile(
    "docs/evidence/performance.json",
    JSON.stringify(
      {
        root,
        cpu: cpus()[0].model,
        logicalCPUs: cpus().length,
        ramGB: totalmem() / 2 ** 30,
        rounds: 1000,
        entries: 10000,
        coldInteractiveMs,
        openSnapshotMs,
        graphReadyMs,
        twoFramesMs,
        messagesRenderedAtMost: 300,
        originalImportPreserved: true,
        metrics,
      },
      null,
      2,
    ),
  );
  console.log("PASS 1000-round real Pi import / graph / locate / list", {
    coldInteractiveMs,
    openSnapshotMs,
    graphReadyMs,
    twoFramesMs,
  });
} finally {
  await app.close();
}
