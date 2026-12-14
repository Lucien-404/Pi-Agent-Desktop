import { _electron as electron } from "playwright";
import { mkdtemp, mkdir, writeFile, readFile, realpath } from "node:fs/promises";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import assert from "node:assert/strict";

// Match Main's realpath-normalized project cwd before Pi encodes its directory.
const root = await realpath(await mkdtemp(join(tmpdir(), "Pi 界面优化 ")));
const cwd = join(root, "项目"),
  agentDir = join(root, "agent");
await Promise.all([mkdir(cwd), mkdir(agentDir), mkdir(join(root, "home"))]);
await writeFile(join(cwd, "example.txt"), "工具读取的真实文件内容");
await writeFile(join(cwd, ".hidden.txt"), "hidden");
process.env.PI_CODING_AGENT_DIR = agentDir;
const { SessionManager } = await import("@earendil-works/pi-coding-agent");
const { fauxAssistantMessage, fauxThinking, fauxText } =
  await import("@earendil-works/pi-ai");
const native = SessionManager.create(cwd);
native.appendMessage({
  role: "user",
  content: "检查工作区并说明结果",
  timestamp: Date.now(),
});
native.appendMessage(
  fauxAssistantMessage([
    fauxThinking("先检查文件，再根据读取结果回答。"),
    fauxText("我会读取文件并确认内容。"),
  ]),
);
const errors = [],
  checks = [],
  screenshots = [];
let app, page, conversation;
const suffix = process.env.PI_DESKTOP_EXE ? "-packaged" : "";
const evidencePrefix = process.env.PI_DESKTOP_EVIDENCE_PREFIX ?? "interface";
async function launch() {
  app = await electron.launch({
    ...(process.env.PI_DESKTOP_EXE
      ? { executablePath: process.env.PI_DESKTOP_EXE }
      : {}),
    args: process.env.PI_DESKTOP_EXE ? [] : [resolve(".")],
    env: {
      ...process.env,
      HOME: join(root, "home"),
      USERPROFILE: join(root, "home"),
      PI_DESKTOP_TEST_NO_DIALOG: "1",
      PI_DESKTOP_OFFLINE: "1",
      PI_DESKTOP_AGENT_DIR: agentDir,
      PI_DESKTOP_DATA_DIR: join(root, "data"),
    },
  });
  page = await app.firstWindow();
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.waitForFunction(() => !!window.desktop);
}
const call = (method, params = {}) =>
  page.evaluate(({ method, params }) => window.desktop.invoke(method, params), {
    method,
    params,
  });
async function check(name, fn) {
  await fn();
  checks.push(name);
  console.log("PASS", name);
}
async function shot(name) {
  const path = `docs/evidence/screenshots/${evidencePrefix}${suffix}-${name}.png`;
  await page.screenshot({ path });
  screenshots.push(path);
}
await mkdir("docs/evidence/screenshots", { recursive: true });
await launch();
try {
  await check(
    "native menu removed including Alt activation; settings works without a project",
    async () => {
      assert.equal(
        await app.evaluate(({ Menu }) => Menu.getApplicationMenu()),
        null,
      );
      await page.keyboard.press("Alt");
      assert.equal(
        await app.evaluate(({ BrowserWindow }) =>
          BrowserWindow.getAllWindows()[0].isMenuBarVisible(),
        ),
        false,
      );
      await page.getByTitle("设置", { exact: true }).click();
      await page
        .getByRole("button", { name: "Agent 管理", exact: true })
        .click();
      await page
        .getByText("请先选择一个项目，再管理 Agent 配置。", { exact: true })
        .waitFor();
      await page.getByLabel("关闭对话框").click();
    },
  );
  const project = await call("projects.add", { path: cwd, trusted: true });
  conversation = (
    await call("conversations.list", { projectId: project.id })
  )[0];
  await call("settings.save", {
    settings: {
      activeProject: project.id,
      activeConversation: conversation.id,
    },
  });
  await page.reload();
  await page.getByLabel("模型", { exact: true }).waitFor();
  await page.getByLabel("展开运行仪表盘", { exact: true }).click();
  await page.getByLabel("消息输入").fill("/offline-read example.txt");
  await page.getByLabel("发送消息", { exact: true }).click();
  await page.getByText("工具已完成。", { exact: true }).waitFor();
  await check(
    "thinking and real SDK tool output render without card surfaces; preferences apply immediately",
    async () => {
      await page.locator(".thinking").waitFor();
      assert.equal(
        await page.locator(".thinking").evaluate((e) => e.open),
        false,
      );
      await page.getByTitle("设置", { exact: true }).click();
      const nav = page.getByRole("navigation", { name: "设置栏目" });
      await nav.getByRole("button", { name: "一般设置" }).waitFor();
      await page.getByLabel("默认折叠思考内容", { exact: true }).uncheck();
      await page
        .getByLabel("默认折叠工具调用与结果", { exact: true })
        .uncheck();
      await page.getByLabel("显示隐藏文件", { exact: true }).check();
      await page.getByLabel("关闭对话框").click();
      for (const selector of [".thinking", ".tool-output"]) {
        assert((await page.locator(selector).count()) > 0);
        for (const el of await page.locator(selector).all()) {
          assert.equal(await el.evaluate((e) => e.open), true);
          const style = await el.evaluate((e) => ({
            bg: getComputedStyle(e).backgroundColor,
            border: getComputedStyle(e).borderWidth,
          }));
          assert.equal(style.bg, "rgba(0, 0, 0, 0)");
          assert.equal(style.border, "0px");
        }
      }
      await page.locator(".thinking summary").click();
      assert.equal(
        await page.locator(".thinking").evaluate((e) => e.open),
        false,
      );
      await page.locator(".thinking summary").click();
      await page.getByText("工具读取的真实文件内容", { exact: true }).waitFor();
    },
  );
  await check(
    "Agent settings navigation preserves draft; save and activation reach real Profile",
    async () => {
      await page.getByTitle("设置", { exact: true }).click();
      await page
        .getByRole("button", { name: "Agent 管理", exact: true })
        .click();
      await page
        .getByRole("button", { name: "＋ 新建 Agent", exact: true })
        .click();
      await page.getByLabel("名称", { exact: true }).fill("interface-agent");
      await page.getByRole("button", { name: "一般设置", exact: true }).click();
      await page
        .getByRole("button", { name: "Agent 管理", exact: true })
        .click();
      assert.equal(
        await page.getByLabel("名称", { exact: true }).inputValue(),
        "interface-agent",
      );
      await page
        .getByRole("button", { name: "保存并校验", exact: true })
        .click();
      await page
        .getByText("已写入配置文件并校验；当前对话仍使用原权限，点击“激活此 Agent”应用新配置。", { exact: true })
        .waitFor();
      assert(
        (
          await readFile(join(cwd, ".pi/profiles/interface-agent.md"), "utf8")
        ).includes("interface-agent"),
      );
      await shot("agents");
      await page
        .getByRole("button", { name: "激活此 Agent", exact: true })
        .click();
      await page.locator("dialog").waitFor({ state: "hidden" });
      const active = await call("host.snapshot", {
        conversationId: conversation.id,
      });
      assert.equal(active.profile, "interface-agent");
      assert.equal(
        await page.getByLabel("Agent", { exact: true }).inputValue(),
        "interface-agent",
      );
    },
  );
  let usage;
  await check(
    "context meter follows arbitrary model window metadata and SDK usage",
    async () => {
      await page
        .getByLabel("模型", { exact: true })
        .selectOption("desktop-offline/faux-2");
      await page.waitForFunction(() =>
        document
          .querySelector(".dashboard .context-numbers")
          ?.textContent.endsWith("373,123 tokens"),
      );
      usage = (await call("host.snapshot", { conversationId: conversation.id }))
        .contextUsage;
      assert.equal(usage.contextWindow, 373123);
      assert.equal(
        await page.locator(".dashboard .context-numbers").textContent(),
        `${Math.round(usage.tokens).toLocaleString()} / 373,123 tokens`,
      );
      assert(
        (
          await page
            .getByLabel("模型上下文利用率", { exact: true })
            .getAttribute("aria-valuetext")
        ).includes("373,123"),
      );
      assert(
        Math.abs(
          Number(
            await page
              .getByLabel("模型上下文利用率", { exact: true })
              .getAttribute("value"),
          ) - usage.percent,
        ) < 0.001,
      );
      await assert.rejects(
        call("settings.save", {
          settings: {
            outputDisplay: { collapseTools: "false", collapseThinking: false },
          },
        }),
      );
    },
  );
  await check(
    "chat and two-column settings fit six theme/size combinations",
    async () => {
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
            (await page.evaluate(
              () => document.documentElement.dataset.theme,
            )) !== theme
          )
            await page.getByTitle("切换主题", { exact: true }).click();
          await page.waitForTimeout(150);
          const bounds = await page.evaluate(() => {
            const input = document
                .querySelector('[aria-label="消息输入"]')
                .getBoundingClientRect(),
              meter = document
                .querySelector(".dashboard .context-usage")
                .getBoundingClientRect(),
              composer = document
                .querySelector(".composer")
                .getBoundingClientRect();
            return {
              overflow: document.documentElement.scrollWidth > innerWidth,
              inputBottom: input.bottom,
              meterBottom: meter.bottom,
              composerTop: composer.top,
              height: innerHeight,
            };
          });
          assert.equal(bounds.overflow, false);
          assert(bounds.inputBottom < bounds.height);
          assert(bounds.meterBottom <= bounds.composerTop);
          await shot(`${width}-${height}-${theme}-chat`);
          await page.getByTitle("设置", { exact: true }).click();
          assert.equal(
            await page.getByLabel("主题", { exact: true }).inputValue(),
            theme,
          );
          const columns = await page.evaluate(() => {
            const nav = document
                .querySelector(".settings-nav")
                .getBoundingClientRect(),
              content = document
                .querySelector(".settings-content")
                .getBoundingClientRect();
            return {
              navRight: nav.right,
              contentLeft: content.left,
              contentRight: content.right,
              viewport: innerWidth,
              scroll:
                document.querySelector(".settings-content").scrollHeight >
                document.querySelector(".settings-content").clientHeight,
            };
          });
          assert(columns.navRight <= columns.contentLeft);
          assert(columns.contentRight <= columns.viewport);
          assert(columns.scroll);
          await shot(`${width}-${height}-${theme}-settings`);
          await page.getByLabel("关闭对话框").click();
        }
      }
    },
  );
  await check(
    "output/file/theme preferences survive restart; meter follows the restored SDK model",
    async () => {
      await app.close();
      await launch();
      await page.getByLabel("展开运行仪表盘", { exact: true }).click();
      await page.locator(".dashboard .context-numbers").waitFor();
      const restored = await call("host.snapshot", {
        conversationId: conversation.id,
      });
      assert.equal(restored.profile, "interface-agent");
      assert(
        (
          await page
            .getByLabel("模型上下文利用率", { exact: true })
            .getAttribute("aria-valuetext")
        ).includes(restored.contextUsage.contextWindow.toLocaleString()),
      );
      await page
        .locator('.directory-scroll button[title=".hidden.txt"]')
        .waitFor();
      assert.equal(
        await page.locator(".thinking").evaluate((e) => e.open),
        true,
      );
      await page.getByTitle("设置", { exact: true }).click();
      assert.equal(
        await page.getByLabel("默认折叠思考内容", { exact: true }).isChecked(),
        false,
      );
      assert.equal(
        await page
          .getByLabel("默认折叠工具调用与结果", { exact: true })
          .isChecked(),
        false,
      );
      assert.equal(
        await page.getByLabel("主题", { exact: true }).inputValue(),
        "light",
      );
      await page.getByLabel("默认折叠工具调用与结果", { exact: true }).check();
      await page.getByLabel("关闭对话框").click();
      assert.equal(await page.locator(".tool-output[open]").count(), 0);
    },
  );
  assert.deepEqual(errors, []);
  await writeFile(
    `docs/evidence/${evidencePrefix}${suffix}.json`,
    JSON.stringify(
      {
        date: new Date().toISOString(),
        root,
        executable: process.env.PI_DESKTOP_EXE ?? "source build",
        checks,
        usage,
        screenshots,
        pageErrors: errors,
      },
      null,
      2,
    ),
  );
} catch (error) {
  await shot("failure").catch(() => {});
  throw error;
} finally {
  await app.close();
}
