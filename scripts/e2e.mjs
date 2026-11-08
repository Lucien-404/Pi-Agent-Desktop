import { _electron as electron } from "playwright";
import { mkdtemp, mkdir, writeFile, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import assert from "node:assert/strict";
const root = await mkdtemp(join(tmpdir(), "Pi UI 验收 ")),
  project = join(root, "项目 空格");
await mkdir(project);
await writeFile(
  join(project, "example.ts"),
  'export const message = "你好 Pi";\r\n',
);
await mkdir("docs/evidence/screenshots", { recursive: true });
const data = join(root, "data"),
  agent = join(root, "agent");
await mkdir(agent);
let app;
const launch = async () => {
  app = await electron.launch({
    ...(process.env.PI_DESKTOP_EXE
      ? { executablePath: process.env.PI_DESKTOP_EXE }
      : {}),
    args: process.env.PI_DESKTOP_EXE ? [] : [resolve(".")],
    env: {
      ...process.env,
      PI_DESKTOP_TEST_NO_DIALOG: "1",
      PI_DESKTOP_DATA_DIR: data,
      PI_DESKTOP_AGENT_DIR: agent,
      PI_DESKTOP_OFFLINE: "1",
    },
  });
  const page = await app.firstWindow();
  await page.waitForFunction(() => !!window.desktop);
  return page;
};
let page = await launch();
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
const call = (method, params = {}) =>
  page.evaluate(({ method, params }) => window.desktop.invoke(method, params), {
    method,
    params,
  });
try {
  const p = await call("projects.add", { path: project, trusted: true });
  assert.equal(await page.getByTitle("恢复中心").count(), 0);
  await call("settings.save", { settings: { activeProject: p.id } });
  await page.reload();
  await page.waitForFunction(
    (id) => document.querySelector(".breadcrumb")?.dataset.projectId === id,
    p.id,
  );
  await page.keyboard.press("Control+n");
  await page.getByLabel("消息输入").waitFor({ state: "visible" });
  await page.waitForFunction(
    () => !document.querySelector('[aria-label="消息输入"]').disabled,
  );
  await page.getByLabel("消息输入").fill("通过实际窗口发送的真实 Pi 测试");
  await page.getByLabel("发送消息").click();
  await page
    .getByText("离线 SDK 验证回答：通过实际窗口发送的真实 Pi 测试", {
      exact: true,
    })
    .waitFor();
  await page.getByPlaceholder("搜索对话").fill("不存在的会话检索词_317");
  await page.waitForFunction(
    () => document.querySelectorAll(".conversation-row").length === 0,
  );
  await page.getByPlaceholder("搜索对话").fill("");
  await page.locator(".conversation-row").first().waitFor();
  await page.getByRole("button", { name: "example.ts", exact: true }).click();
  await page.locator(".monaco-editor").first().waitFor();
  await page.locator(".monaco-editor").first().click();
  await page.keyboard.press("Control+End");
  await page.keyboard.type("// saved from Monaco");
  await page.keyboard.press("Control+s");
  for (let i = 0; i < 50; i++) {
    if (
      (await readFile(join(project, "example.ts"), "utf8")).includes(
        "saved from Monaco",
      )
    )
      break;
    await new Promise((r) => setTimeout(r, 100));
  }
  assert(
    (await readFile(join(project, "example.ts"), "utf8")).includes(
      "saved from Monaco",
    ),
  );
  await page.getByTitle("新建 PowerShell 终端").click();
  await page.evaluate(() => {
    window.__ptyOutput = "";
    window.desktop.subscribe((e) => {
      if (e.type === "terminal" && e.payload.data)
        window.__ptyOutput += e.payload.data;
    });
  });
  await page.locator(".xterm-helper-textarea").waitFor({ state: "attached" });
  await page.locator(".xterm-helper-textarea").focus();
  await page.keyboard.type("Write-Output ('UI_' + 'PTY_SUCCESS')");
  await page.keyboard.press("Enter");
  await page.waitForFunction(() =>
    window.__ptyOutput.includes("UI_PTY_SUCCESS"),
  );
  await page.keyboard.type("while ($true) { Start-Sleep -Milliseconds 100 }");
  await page.keyboard.press("Enter");
  await new Promise((r) => setTimeout(r, 200));
  await page.keyboard.press("Control+c");
  await new Promise((r) => setTimeout(r, 200));
  await page.keyboard.type("Write-Output ('AFTER_' + 'CTRL_C')");
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => window.__ptyOutput.includes("AFTER_CTRL_C"));
  const snapshots = [];
  for (const [width, height] of [
    [1280, 800],
    [1440, 900],
    [1920, 1080],
  ]) {
    await app.evaluate(
      ({ BrowserWindow }, size) =>
        BrowserWindow.getAllWindows()[0].setSize(...size),
      [width, height],
    );
    for (const theme of ["dark", "light"]) {
      if (
        (await page.evaluate(() => document.documentElement.dataset.theme)) !==
        theme
      )
        await page.getByTitle("切换主题").click();
      await page.waitForFunction(
        (theme) => document.documentElement.dataset.theme === theme,
        theme,
      );
      await page
        .locator(
          theme === "light" ? ".monaco-editor.vs" : ".monaco-editor.vs-dark",
        )
        .first()
        .waitFor();
      const bounds = await page.getByLabel("消息输入").boundingBox();
      assert(bounds && bounds.y + bounds.height <= height - 10);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth,
      );
      assert.equal(overflow, false);
      if (width >= 1440) {
        const aligned = await page.evaluate(() => {
          const boxes = [".pane-tabs", ".file-tabs"].map((selector) =>
            document.querySelector(selector).getBoundingClientRect(),
          );
          return boxes.every(
            (box) =>
              Math.abs(box.y - boxes[0].y) < 1 &&
              Math.abs(box.height - boxes[0].height) < 1,
          );
        });
        assert(
          aligned,
          "chat and file toolbars share the same baseline and height",
        );
      }
      const path = `docs/evidence/screenshots/${width}-${height}-${theme}.png`;
      await page.screenshot({ path });
      snapshots.push(path);
    }
  }
  await page.getByRole("button", { name: "对话树", exact: true }).click();
  await page.locator(".react-flow__node").first().waitFor();
  await page.locator(".react-flow__node").first().click();
  await page.getByText("节点预览 · 文件与上下文未改变").waitFor();
  await page.screenshot({ path: "docs/evidence/screenshots/tree.png" });
  await page.getByTitle("设置", { exact: true }).click();
  await page.getByRole("button", { name: "Agent 管理", exact: true }).click();
  await page.getByRole("button", { name: "＋ 新建 Agent" }).click();
  await page.getByRole("button", { name: "保存并校验" }).click();
  await page.getByText("已写入配置文件并校验；当前对话仍使用原权限，点击“激活此 Agent”应用新配置。").waitFor();
  await page.screenshot({ path: "docs/evidence/screenshots/agents.png" });
  await page.getByLabel("关闭对话框").click();
  await page.getByLabel("工作区布局").selectOption("chat");
  await page.getByTitle("切换主题").click();
  const expectedTheme = await page.evaluate(
    () => document.documentElement.dataset.theme,
  );
  const conversations = await call("conversations.list", { projectId: p.id });
  await app.close();
  page = await launch();
  await page.waitForFunction(
    () => document.documentElement.dataset.theme !== undefined,
  );
  assert.equal(await page.getByLabel("工作区布局").inputValue(), "chat");
  assert.equal(
    await page.evaluate(() => document.documentElement.dataset.theme),
    expectedTheme,
  );
  const restored = await call("conversations.open", {
    conversationId: conversations[0].id,
  });
  assert(restored.messages.some((m) => JSON.stringify(m).includes("实际窗口")));
  assert.deepEqual(errors, []);
  await writeFile(
    process.env.PI_DESKTOP_EXE
      ? "docs/evidence/installed-e2e.json"
      : "docs/evidence/e2e.json",
    JSON.stringify(
      {
        root,
        snapshots,
        monacoSave: true,
        conversationSearch: true,
        terminalCreated: true,
        terminalActualOutput: true,
        terminalCtrlC: true,
        treePreview: true,
        profileForm: true,
        toolbarAlignment: true,
        restart: true,
        pageErrors: errors,
      },
      null,
      2,
    ),
  );
  console.log(
    "PASS real Electron UI: chat / Monaco / terminal / tree / Agent form / 6 layouts / restart",
  );
} catch (error) {
  await page
    .screenshot({ path: "docs/evidence/screenshots/e2e-failure.png" })
    .catch(() => {});
  console.error(
    "UI diagnostics",
    await page
      .locator("body")
      .innerText()
      .catch(() => ""),
    errors,
  );
  throw error;
} finally {
  await app?.close();
}
