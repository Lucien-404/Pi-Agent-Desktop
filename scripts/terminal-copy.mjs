import { _electron as electron } from "playwright";
import { mkdtemp, mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import assert from "node:assert/strict";

const root = await mkdtemp(join(tmpdir(), "Pi 终端复制 "));
const agentDir = join(root, "agent"),
  cwd = join(root, "项目");
await Promise.all([mkdir(agentDir), mkdir(cwd)]);
const suffix = process.env.PI_DESKTOP_EXE ? "-packaged" : "";
const env = Object.fromEntries(
  Object.entries(process.env).filter(
    ([key]) => !/(?:API_KEY|TOKEN|SECRET|PASSWORD)/i.test(key),
  ),
);
const app = await electron.launch({
  ...(process.env.PI_DESKTOP_EXE
    ? { executablePath: process.env.PI_DESKTOP_EXE }
    : {}),
  args: process.env.PI_DESKTOP_EXE ? [] : [resolve(".")],
  env: {
    ...env,
    HOME: root,
    USERPROFILE: root,
    PI_CODING_AGENT_DIR: agentDir,
    PI_DESKTOP_AGENT_DIR: agentDir,
    PI_DESKTOP_DATA_DIR: join(root, "data"),
    PI_DESKTOP_OFFLINE: "1",
    PI_DESKTOP_TEST_NO_DIALOG: "1",
  },
});
const page = await app.firstWindow(),
  errors = [],
  checks = [];
page.setDefaultTimeout(15000);
let stderr = "";
const selectionTrace = [];
app.process().stderr.on("data", (data) => {
  stderr = (stderr + data).slice(-16384);
});
page.on("pageerror", (e) => errors.push(String(e)));
await page.waitForFunction(() => !!window.desktop);
const call = (method, params = {}) =>
  page.evaluate(({ method, params }) => window.desktop.invoke(method, params), {
    method,
    params,
  });
const clipboard = () => app.evaluate(({ clipboard }) => clipboard.readText());
const setClipboard = (text) =>
  app.evaluate(({ clipboard }, text) => clipboard.writeText(text), text);
const canvas = () => page.locator(".terminal-canvas:visible");
const selected = () => page.getByTitle("发送选中终端输出到草稿").isEnabled();
async function check(name, fn) {
  await fn();
  checks.push(name);
  console.log("PASS", name);
}
async function waitClipboard(text) {
  for (let i = 0; i < 100; i++) {
    if ((await clipboard()) === text) return;
    await new Promise((r) => setTimeout(r, 20));
  }
  assert.equal(await clipboard(), text);
}
async function waitCleared() {
  await page.waitForFunction(
    () =>
      document.querySelector('button[title="发送选中终端输出到草稿"]')
        ?.disabled,
  );
  assert.equal(await canvas().locator(".xterm-selection > div").count(), 0);
}
async function rowVisible(text) {
  await page.waitForFunction(
    (text) =>
      [...document.querySelectorAll(".terminal-canvas")].some(
        (canvas) =>
          canvas.getClientRects().length &&
          [...canvas.querySelectorAll(".xterm-rows > div")].some(
            (row) => row.textContent.replaceAll("\u00a0", " ").trim() === text,
          ),
      ),
    text,
  );
}
async function terminalContains(text) {
  await page.waitForFunction(
    (text) =>
      [...document.querySelectorAll(".terminal-canvas")].some(
        (canvas) =>
          canvas.getClientRects().length &&
          [...canvas.querySelectorAll(".xterm-rows > div")]
            .map((row) => row.textContent.replaceAll("\u00a0", " "))
            .join("")
            .includes(text),
      ),
    text,
  );
}
async function point(line, end = false) {
  return canvas().evaluate(
    (el, { line, end }) => {
      const row = [...el.querySelectorAll(".xterm-rows > div")].find(
        (row) => row.textContent.replaceAll("\u00a0", " ").trim() === line,
      );
      if (!row) throw new Error("Terminal row missing: " + line);
      const text = row.textContent.replaceAll("\u00a0", " "),
        offset = text.indexOf(line) + (end ? line.length : 0);
      const walker = document.createTreeWalker(row, NodeFilter.SHOW_TEXT);
      let node,
        remaining = offset;
      while ((node = walker.nextNode())) {
        if (remaining <= node.textContent.length) {
          const range = document.createRange();
          range.setStart(node, remaining);
          range.collapse(true);
          const rect = range.getBoundingClientRect();
          return {
            x: rect.x + 1,
            y:
              row.getBoundingClientRect().y +
              row.getBoundingClientRect().height / 2,
          };
        }
        remaining -= node.textContent.length;
      }
      throw new Error("Terminal text offset missing");
    },
    { line, end },
  );
}
async function drag(from, to = from) {
  const start = await point(from),
    end = await point(to, true);
  selectionTrace.push({
    from,
    to,
    start,
    end,
    screen: await canvas().locator(".xterm-screen").boundingBox(),
  });
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(end.x, end.y, { steps: 12 });
  await page.mouse.up();
  await page.waitForFunction(
    () =>
      document.querySelector('button[title="发送选中终端输出到草稿"]')
        ?.disabled === false,
  );
  assert(await selected());
  return end;
}
async function output() {
  await canvas().locator(".xterm-helper-textarea").focus();
  await page.keyboard.type(
    "Write-Output ('COPY_RIGHT_' + '123'); Write-Output ('中文' + ' 终端复制')",
  );
  await page.keyboard.press("Enter");
  await page.waitForFunction(() =>
    [...document.querySelectorAll(".terminal-canvas .xterm-rows > div")].some(
      (row) =>
        row.textContent.replaceAll("\u00a0", " ").trim() === "中文 终端复制",
    ),
  );
}
try {
  const project = await call("projects.add", { path: cwd, trusted: true });
  const conversation = (
    await call("conversations.create", { projectId: project.id })
  ).conversation;
  await call("settings.save", {
    settings: {
      activeProject: project.id,
      activeConversation: conversation.id,
    },
  });
  await page.reload();
  await page.waitForFunction(
    () => !document.querySelector('select[aria-label="Agent"]')?.disabled,
  );
  await page.getByTitle("新建 PowerShell 终端").click();
  await canvas()
    .locator(".xterm-helper-textarea")
    .waitFor({ state: "attached" });
  await output();
  await check(
    "left-drag then right-click copies PTY output and clears selection and highlight",
    async () => {
      await setClipboard("BEFORE_COPY");
      const end = await drag("COPY_RIGHT_123");
      await page.mouse.click(end.x, end.y, { button: "right" });
      await waitClipboard("COPY_RIGHT_123");
      await waitCleared();
    },
  );
  await check(
    "Chinese and multiline selections copy exactly in dark and light themes",
    async () => {
      for (const theme of ["dark", "light"]) {
        await call("settings.save", { settings: { theme } });
        if ((await page.locator("html").getAttribute("data-theme")) !== theme)
          await page.getByTitle("切换主题").click();
        const end = await drag("COPY_RIGHT_123", "中文 终端复制");
        await page.mouse.click(end.x, end.y, { button: "right" });
        await waitClipboard(
          "COPY_RIGHT_123" +
            (process.platform === "win32" ? "\r\n" : "\n") +
            "中文 终端复制",
        );
        await waitCleared();
      }
    },
  );
  await check(
    "selection-to-draft remains available before copying, and copy never enters PowerShell text",
    async () => {
      await drag("COPY_RIGHT_123", "中文 终端复制");
      await page.getByTitle("发送选中终端输出到草稿").click();
      assert(
        (await page.getByLabel("消息输入", { exact: true }).inputValue())
          .replaceAll("\r\n", "\n")
          .includes("COPY_RIGHT_123\n中文 终端复制"),
      );
      await page.getByLabel("消息输入", { exact: true }).fill("");
      const end = await point("中文 终端复制", true);
      await page.mouse.click(end.x, end.y, { button: "right" });
      await waitCleared();
      await canvas().locator(".xterm-helper-textarea").focus();
      await page.keyboard.type("Write-Output ('AFTER_COPY_' + 'OK')");
      await page.keyboard.press("Enter");
      await page.waitForFunction(() =>
        [
          ...document.querySelectorAll(".terminal-canvas .xterm-rows > div"),
        ].some((row) => row.textContent.trim() === "AFTER_COPY_OK"),
      );
    },
  );
  await check(
    "empty-selection right-click pastes only into the active terminal and malformed requests are rejected",
    async () => {
      await drag("COPY_RIGHT_123");
      await page.getByTitle("新建 PowerShell 终端").click();
      await output();
      const end = await point("中文 终端复制", true);
      const paste = "Write-Output ('RIGHT_PASTE_' + '中文_OK')";
      await setClipboard(paste);
      await page.getByLabel("消息输入", { exact: true }).fill("草稿保持");
      await page
        .getByLabel("消息输入", { exact: true })
        .click({ button: "right" });
      await page.keyboard.press("Escape");
      assert.equal(
        await page.getByLabel("消息输入", { exact: true }).inputValue(),
        "草稿保持",
      );
      await page.mouse.click(end.x, end.y, { button: "right" });
      await terminalContains("RIGHT_PASTE_");
      await page.keyboard.press("Enter");
      await rowVisible("RIGHT_PASTE_中文_OK");
      assert.equal(await clipboard(), paste);
      await page.getByLabel("消息输入", { exact: true }).fill("");
      for (const params of [
        { text: "" },
        { text: 42 },
        { text: "bad", extra: true },
        { text: "x".repeat(2_000_001) },
      ])
        await assert.rejects(call("clipboard.writeText", params));
      for (const params of [
        { terminalId: "missing" },
        { terminalId: "" },
        { terminalId: "missing", extra: true },
      ])
        await assert.rejects(call("terminals.clipboardText", params));
      assert.equal(await clipboard(), paste);
    },
  );
  await check(
    "multiline clipboard text uses terminal paste semantics and empty/oversized text is handled",
    async () => {
      const end = await point("中文 终端复制", true);
      await setClipboard(
        "Write-Output ('MULTI_' + 'ONE')\r\nWrite-Output ('MULTI_' + 'TWO')",
      );
      await page.mouse.click(end.x, end.y, { button: "right" });
      await terminalContains("MULTI_");
      await page.keyboard.press("Enter");
      await rowVisible("MULTI_ONE");
      await rowVisible("MULTI_TWO");
      await setClipboard("");
      await page.mouse.click(end.x, end.y, { button: "right" });
      await canvas().locator(".xterm-helper-textarea").focus();
      await page.keyboard.type("Write-Output ('EMPTY_' + 'PASTE_OK')");
      await page.keyboard.press("Enter");
      await rowVisible("EMPTY_PASTE_OK");
      const extra = await call("terminals.create", { projectId: project.id });
      await setClipboard("x".repeat(65525));
      await assert.rejects(
        call("terminals.clipboardText", { terminalId: extra.id }),
        /过长/,
      );
      await call("terminals.close", { terminalId: extra.id });
    },
  );
  await check(
    "exited PowerShell output stays selectable and supports right-click copy",
    async () => {
      await canvas().locator(".xterm-helper-textarea").focus();
      await page.keyboard.type("Write-Output ('EXIT_COPY_' + 'OK'); exit");
      await page.keyboard.press("Enter");
      await page.waitForFunction(() =>
        [
          ...document.querySelectorAll(".terminal-canvas .xterm-rows > div"),
        ].some((row) => row.textContent.includes("[进程已退出 0]")),
      );
      const end = await drag("EXIT_COPY_OK");
      await page.mouse.click(end.x, end.y, { button: "right" });
      await waitClipboard("EXIT_COPY_OK");
      await waitCleared();
      await page.getByLabel("关闭终端", { exact: true }).last().click();
      await page.getByLabel("关闭终端", { exact: true }).first().click();
    },
  );
  await check(
    "ordinary runs retain terminal clipboard access; Git and closed-terminal input guards remain enforced",
    async () => {
      const gitCwd = join(root, "Git 写入保护");
      await mkdir(gitCwd);
      const gitProject = await call("projects.add", {
        path: gitCwd,
        trusted: true,
      });
      const gitConversation = (
        await call("conversations.create", { projectId: gitProject.id })
      ).conversation;
      const gated = await call("terminals.create", {
        projectId: gitProject.id,
      });
      await setClipboard("Write-Output 'BLOCKED'");
      await call("chat.send", {
        conversationId: gitConversation.id,
        text: "/offline-slow clipboard gate",
      });
      assert.equal(
        await call("terminals.clipboardText", { terminalId: gated.id }),
        "Write-Output 'BLOCKED'",
      );
      await call("chat.abort", { conversationId: gitConversation.id });
      for (let i = 0; i < 100; i++) {
        if (
          (await call("host.snapshot", { conversationId: gitConversation.id }))
            .state === "idle"
        )
          break;
        await new Promise((r) => setTimeout(r, 50));
      }
      assert.equal(
        await call("terminals.clipboardText", { terminalId: gated.id }),
        "Write-Output 'BLOCKED'",
      );
      await call("terminals.close", { terminalId: gated.id });
      await assert.rejects(
        call("terminals.clipboardText", { terminalId: gated.id }),
        /关闭/,
      );
      await call("git.enable", {
        conversationId: gitConversation.id,
        initialize: true,
      });
      await call("chat.send", {
        conversationId: gitConversation.id,
        text: "/offline-slow Git clipboard gate",
      });
      await assert.rejects(
        call("terminals.create", { projectId: gitProject.id }),
        /稍后创建终端|项目正在执行任务/,
      );
      await call("chat.abort", { conversationId: gitConversation.id });
    },
  );
  assert.deepEqual(errors, []);
  await mkdir("docs/evidence", { recursive: true });
  await writeFile(
    `docs/evidence/terminal-actions${suffix}.json`,
    JSON.stringify(
      {
        date: new Date().toISOString(),
        root,
        executable: process.env.PI_DESKTOP_EXE ?? "source build",
        checks,
        pageErrors: errors,
      },
      null,
      2,
    ),
  );
} catch (error) {
  await page.screenshot({ path: join(root, "failure.png") }).catch(() => {});
  console.error("Evidence root:", root);
  console.error(stderr);
  console.error(JSON.stringify(selectionTrace));
  throw error;
} finally {
  await app.close();
}
