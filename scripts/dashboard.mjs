import { _electron as electron } from "playwright";
import { mkdtemp, mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import assert from "node:assert/strict";

const root = await mkdtemp(join(tmpdir(), "Pi 仪表盘 "));
const cwd = join(root, "项目"),
  agentDir = join(root, "agent"),
  home = join(root, "home");
await Promise.all([mkdir(cwd), mkdir(agentDir), mkdir(home)]);
const app = await electron.launch({
  ...(process.env.PI_DESKTOP_EXE
    ? { executablePath: process.env.PI_DESKTOP_EXE }
    : {}),
  args: process.env.PI_DESKTOP_EXE ? [] : [resolve(".")],
  env: {
    ...process.env,
    HOME: home,
    USERPROFILE: home,
    PI_DESKTOP_TEST_NO_DIALOG: "1",
    PI_DESKTOP_OFFLINE: "1",
    PI_DESKTOP_OFFLINE_TOKEN_RATE: "60",
    PI_DESKTOP_AGENT_DIR: agentDir,
    PI_DESKTOP_DATA_DIR: join(root, "data"),
  },
});
const page = await app.firstWindow();
const errors = [],
  checks = [],
  screenshots = [];
page.on("pageerror", (e) => errors.push(String(e)));
const call = (method, params = {}) =>
  page.evaluate(({ method, params }) => window.desktop.invoke(method, params), {
    method,
    params,
  });
const check = async (name, fn) => {
  await fn();
  checks.push(name);
  console.log("PASS", name);
};
const suffix = process.env.PI_DESKTOP_EXE ? "-packaged" : "";
const evidencePrefix =
  process.env.PI_DESKTOP_EVIDENCE_PREFIX ?? "dashboard-collapsible";
const shot = async (name) => {
  const path = `docs/evidence/screenshots/${evidencePrefix}${suffix}-${name}.png`;
  await page.screenshot({ path });
  screenshots.push(path);
};
let resource, finalOutput;
await mkdir("docs/evidence/screenshots", { recursive: true });
try {
  await page.waitForFunction(() => !!window.desktop);
  await check(
    "typed system metrics report CPU and physical RAM; native GPU counter or explicit unavailable",
    async () => {
      await assert.rejects(call("runtime.metrics", { command: "anything" }));
      resource = await call("runtime.metrics");
      await page.waitForTimeout(2200);
      resource = await call("runtime.metrics");
      assert(
        typeof resource.cpuPercent === "number" &&
          resource.cpuPercent >= 0 &&
          resource.cpuPercent <= 100,
      );
      assert(
        resource.memory.used > 0 &&
          resource.memory.used <= resource.memory.total,
      );
      assert(resource.memory.percent > 0 && resource.memory.percent <= 100);
      assert(
        resource.gpu.percent === null ||
          (resource.gpu.percent >= 0 && resource.gpu.percent <= 100),
      );
      assert.equal(
        await page.evaluate(() => typeof window.require),
        "undefined",
      );
    },
  );
  const project = await call("projects.add", { path: cwd });
  const { conversation } = await call("conversations.create", {
    projectId: project.id,
    title: "仪表盘验证",
  });
  await call("settings.save", {
    settings: {
      activeProject: project.id,
      activeConversation: conversation.id,
    },
  });
  await page.reload();
  await page.getByLabel("模型", { exact: true }).waitFor();
  await check(
    "dashboard defaults to a compact context meter and supports keyboard expansion/collapse",
    async () => {
      const dashboard = page.getByRole("region", { name: "运行仪表盘" });
      const toggle = page.getByLabel("展开运行仪表盘", { exact: true });
      assert.equal(await toggle.getAttribute("aria-expanded"), "false");
      assert.equal(
        await dashboard
          .locator(
            ".context-caption:visible, .context-numbers:visible, .dashboard-resources:visible",
          )
          .count(),
        0,
      );
      assert.equal(await dashboard.locator("progress:visible").count(), 1);
      assert.equal(
        await dashboard.locator(".context-percent:visible").count(),
        1,
      );
      assert((await dashboard.boundingBox()).height <= 32);
      await shot("default-collapsed");
      await toggle.focus();
      await page.keyboard.press("Enter");
      await page.getByLabel("收起运行仪表盘", { exact: true }).waitFor();
      assert.equal(await dashboard.locator(".dashboard-metric").count(), 4);
      await page.keyboard.press("Space");
      await page.getByLabel("展开运行仪表盘", { exact: true }).waitFor();
      await dashboard
        .locator(".dashboard-resources")
        .waitFor({ state: "hidden" });
      assert.equal(
        await dashboard.locator(".dashboard-metric:visible").count(),
        0,
      );
      await page.getByLabel("展开运行仪表盘", { exact: true }).click();
    },
  );
  await check(
    "send button becomes pause without a separate stop button; abort preserves draft and ends real SDK task",
    async () => {
      const pause = page.getByLabel("暂停生成", { exact: true });
      await page.getByLabel("消息输入").fill("/offline-slow 暂停测试");
      await page.getByLabel("发送消息", { exact: true }).click();
      await pause.waitFor();
      assert.equal(await pause.isEnabled(), true);
      assert.equal(
        await page.getByRole("button", { name: "停止", exact: true }).count(),
        0,
      );
      assert.equal(await page.locator(".composer-footer button").count(), 1);
      await page.getByLabel("消息输入").fill("暂停时保留的草稿");
      await pause.click();
      await page.getByLabel("发送消息", { exact: true }).waitFor();
      assert.equal(
        await page.getByLabel("消息输入").inputValue(),
        "暂停时保留的草稿",
      );
      assert.equal(
        (await call("host.snapshot", { conversationId: conversation.id }))
          .state,
        "idle",
      );
    },
  );
  await check(
    "Enter still sends guidance while the single action button remains pause",
    async () => {
      await page.getByLabel("消息输入").fill("/offline-slow 指导验证");
      await page.getByLabel("发送消息", { exact: true }).click();
      await page.getByLabel("暂停生成", { exact: true }).waitFor();
      await page.getByLabel("消息输入").fill("请优先检查配置文件");
      await page.getByLabel("消息输入").press("Enter");
      await page.getByText("指导消息等待送达", { exact: true }).waitFor();
      await page.getByLabel("发送消息", { exact: true }).waitFor();
      const snap = await call("host.snapshot", {
        conversationId: conversation.id,
      });
      assert(
        snap.messages.some(
          (m) =>
            m.role === "user" &&
            JSON.stringify(m.content).includes("请优先检查配置文件"),
        ),
      );
    },
  );
  await check(
    "live output rate updates from native stream and reconciles with final Provider usage",
    async () => {
      await page
        .getByLabel("消息输入")
        .fill("统计流式输出：" + "请检查工作区。".repeat(70));
      await page.getByLabel("发送消息", { exact: true }).click();
      await page.waitForFunction(() =>
        /≈[\d.]+/.test(
          document.querySelector(".output-metric strong")?.textContent ?? "",
        ),
      );
      await shot("streaming");
      await page.getByLabel("发送消息", { exact: true }).waitFor();
      const snap = await call("host.snapshot", {
        conversationId: conversation.id,
      });
      finalOutput = snap.outputMetrics;
      const assistant = snap.messages
        .filter((m) => m.role === "assistant")
        .at(-1);
      assert.equal(finalOutput.tokens, assistant.usage.output);
      assert.equal(finalOutput.estimated, false);
      assert(
        finalOutput.tokensPerSecond > 0 &&
          Number.isFinite(finalOutput.tokensPerSecond),
      );
      assert.equal(finalOutput.generating, false);
      assert(
        !(await page.locator(".output-metric strong").textContent()).includes(
          "≈",
        ),
      );
    },
  );
  await check(
    "context dashboard displays full token count and percentage using current model window",
    async () => {
      await page
        .getByLabel("模型", { exact: true })
        .selectOption("desktop-offline/faux-2");
      await page.waitForFunction(() =>
        document
          .querySelector(".dashboard .context-numbers")
          ?.textContent.includes("373,123"),
      );
      const snap = await call("host.snapshot", {
        conversationId: conversation.id,
      });
      const usage = snap.contextUsage;
      assert.equal(
        await page.locator(".dashboard .context-numbers").textContent(),
        `${Math.round(usage.tokens).toLocaleString()} / 373,123 tokens`,
      );
      assert.equal(
        await page.locator(".dashboard .context-percent").textContent(),
        `${((usage.tokens / usage.contextWindow) * 100).toFixed(1)}%`,
      );
      assert.equal(await page.locator(".composer .context-usage").count(), 0);
      const fullPercent = await page
        .locator(".dashboard .context-percent")
        .textContent();
      await page.getByLabel("收起运行仪表盘", { exact: true }).click();
      await page.locator(".dashboard-details").waitFor({ state: "hidden" });
      assert.equal(
        await page.locator(".dashboard .context-percent:visible").textContent(),
        fullPercent,
      );
      assert.equal(
        (await page.locator(".dashboard").innerText()).trim(),
        fullPercent,
      );
      await page.getByLabel("展开运行仪表盘", { exact: true }).click();
    },
  );
  await check(
    "dashboard, composer and single-row context usage fit all eight theme and window combinations",
    async () => {
      for (const [width, height] of [
        [1280, 800],
        [1440, 900],
        [1920, 1080],
        [880, 600],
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
          await page.waitForTimeout(280);
          const layout = await page.evaluate(() => {
            const dashboard = document.querySelector(".dashboard"),
              composer = document.querySelector(".composer");
            const a = dashboard.getBoundingClientRect(),
              b = composer.getBoundingClientRect();
            const contextRow = dashboard.querySelector(".dashboard-toggle");
            const contextBounds = Array.from(
              contextRow.querySelectorAll(
                "progress, .context-numbers, .context-percent",
              ),
              (el) => el.getBoundingClientRect(),
            );
            const centers = contextBounds.map(
              (rect) => rect.y + rect.height / 2,
            );
            return {
              fits: a.top >= 0 && b.bottom <= innerHeight && a.bottom <= b.top,
              contextFits:
                contextBounds.length === 3 &&
                Math.max(...centers) - Math.min(...centers) < 1 &&
                contextBounds.every(
                  (rect) =>
                    rect.width > 0 &&
                    rect.left >= a.left &&
                    rect.right <= a.right,
                ),
              dashboardOverflow: dashboard.scrollWidth > dashboard.clientWidth,
              documentOverflow:
                document.documentElement.scrollWidth > innerWidth,
            };
          });
          assert.deepEqual(layout, {
            fits: true,
            contextFits: true,
            dashboardOverflow: false,
            documentOverflow: false,
          });
          await shot(`${width}-${height}-${theme}`);
          await page.getByLabel("收起运行仪表盘", { exact: true }).click();
          await page.locator(".dashboard-details").waitFor({ state: "hidden" });
          const compact = await page.locator(".dashboard").evaluate((el) => ({
            height: el.getBoundingClientRect().height,
            overflow: el.scrollWidth > el.clientWidth,
            progressWidth: el.querySelector("progress").getBoundingClientRect()
              .width,
          }));
          assert(
            compact.height <= 32 &&
              compact.progressWidth > 0 &&
              !compact.overflow,
          );
          await shot(`${width}-${height}-${theme}-collapsed`);
          await page.getByLabel("展开运行仪表盘", { exact: true }).click();
        }
      }
    },
  );
  resource = await call("runtime.metrics");
  assert.deepEqual(errors, []);
  await writeFile(
    `docs/evidence/${evidencePrefix}${suffix}.json`,
    JSON.stringify(
      {
        date: new Date().toISOString(),
        root,
        executable: process.env.PI_DESKTOP_EXE ?? "source build",
        checks,
        resource,
        finalOutput,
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
