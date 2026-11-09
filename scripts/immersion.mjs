import { _electron as electron } from "playwright";
import { mkdtemp, mkdir, writeFile, readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { tmpdir } from "node:os";
import assert from "node:assert/strict";

const root = await mkdtemp(join(tmpdir(), "Pi 沉浸式界面 "));
const cwd = join(root, "项目"),
  agentDir = join(root, "agent"),
  home = join(root, "home");
await Promise.all([
  mkdir(cwd),
  mkdir(home),
  mkdir(join(agentDir, "extensions"), { recursive: true }),
  mkdir(join(agentDir, "profiles"), { recursive: true }),
]);
await writeFile(
  join(agentDir, "profiles/Immersion.md"),
  "---\nname: Immersion\ndescription: offline UI fixture\ntools: []\nskills: []\nextensions: [immersion-fixture]\nmcp: []\n---\nOffline UI verification",
);
await writeFile(
  join(agentDir, "profiles/Shell.md"),
  "---\nname: Shell\ndescription: offline tool fixture\ntools: [read, powershell]\nskills: []\nextensions: []\nmcp: []\n---\nOffline tool verification",
);
process.env.PI_CODING_AGENT_DIR = agentDir;
const { SessionManager } = await import("@earendil-works/pi-coding-agent");
const { fauxAssistantMessage, fauxThinking, fauxText } =
  await import("@earendil-works/pi-ai");
const native = SessionManager.create(cwd);
native.appendMessage({
  role: "user",
  content: "整理思路并写入示例文件",
  timestamp: Date.now(),
});
native.appendMessage(
  fauxAssistantMessage([
    fauxThinking(
      Array.from(
        { length: 90 },
        (_, i) => `思考 ${i + 1}：检查内容与换行，保留原始文字。`,
      ).join("\n"),
    ),
    fauxText("已检查，可以写入文件。"),
  ]),
);
// A local scripted provider supplies real SDK thinking deltas; no network or credentials.
const aiUrl = pathToFileURL(
  resolve("node_modules/@earendil-works/pi-ai/dist/index.js"),
).href;
await writeFile(
  join(agentDir, "extensions/immersion-fixture.ts"),
  `
import {createFauxCore,createProvider,createAssistantMessageEventStream,getCurrentSystemPrompt,getCurrentTools,normalizeContext,fauxAssistantMessage,fauxThinking,fauxText} from ${JSON.stringify(aiUrl)};
export default pi => {
  const core=createFauxCore({provider:'immersion-offline',api:'openai-completions',tokensPerSecond:150,models:[{id:'thinking',name:'离线思考流',reasoning:true}]});
  core.setResponses([fauxAssistantMessage([
    fauxThinking(Array.from({length:160},(_,i)=>'实时思考 '+(i+1)+'：验证自动跟随最新内容。').join('\\n')),
    fauxText('STREAM_DONE')
  ])]);
  const stream=(model,context,options)=>{
    const out=createAssistantMessageEventStream();
    void(async()=>{
      try {
        const payload={messages:[{role:'system',content:getCurrentSystemPrompt(context.messages)},...context.messages.filter(m=>m.role!=='system')],
          tools:getCurrentTools(context.messages).map(t=>({type:'function',function:{name:t.name,description:t.description,parameters:t.parameters}}))};
        const body=await options?.onPayload?.(payload,model)??payload;
        const response=core.stream(model,normalizeContext({...context,
          systemPrompt:body.messages.find(m=>m.role==='system')?.content,
          messages:body.messages.filter(m=>m.role!=='system')}),options);
        for await(const event of response) out.push(event);
        out.end(await response.result());
      } catch(error) {
        const failure={...fauxAssistantMessage(''),api:model.api,provider:model.provider,model:model.id,stopReason:'error',errorMessage:String(error)};
        out.push({type:'error',reason:'error',error:failure});out.end(failure);
      }
    })();
    return out;
  };
  pi.registerProvider(createProvider({id:core.provider,models:core.models,
    auth:{apiKey:{name:'Offline',resolve:async()=>({auth:{}})}},
    api:{stream,streamSimple:stream}}));
};
`,
);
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
    PI_DESKTOP_AGENT_DIR: agentDir,
    PI_DESKTOP_DATA_DIR: join(root, "data"),
  },
});
const page = await app.firstWindow();
const pageErrors = [],
  checks = [],
  screenshots = [];
const suffix = process.env.PI_DESKTOP_EXE ? "-packaged" : "";
const prefix = process.env.PI_DESKTOP_EVIDENCE_PREFIX ?? "immersion";
page.on("pageerror", (e) => pageErrors.push(String(e)));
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
const shot = async (name) => {
  const path = `docs/evidence/screenshots/${prefix}${suffix}-${name}.png`;
  await page.screenshot({ path });
  screenshots.push(path);
};
const settle = () => page.waitForTimeout(280);
const motionSamples = async (locator, action) => {
  // Sample in the renderer, independent of automation round-trip latency.
  await locator.evaluate((el) => {
    window.__motion = [];
    const start = performance.now();
    const sample = () => {
      window.__motion.push(el.getBoundingClientRect().height);
      if (performance.now() - start < 320) requestAnimationFrame(sample);
    };
    requestAnimationFrame(sample);
  });
  await action();
  await page.waitForTimeout(350);
  const samples = await page.evaluate(() => window.__motion);
  const min = Math.min(...samples),
    max = Math.max(...samples);
  assert(max - min > 5, JSON.stringify(samples));
  assert(
    samples.some((n) => n > min + 1 && n < max - 1),
    `no intermediate heights: ${samples}`,
  );
};
let project, conversation;
await mkdir("docs/evidence/screenshots", { recursive: true });
try {
  await page.waitForFunction(() => !!window.desktop);
  project = await call("projects.add", { path: cwd, trusted: true });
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
  await page.locator(".thinking summary").waitFor();
  await check(
    "native disclosures animate both ways with right-side hover/focus chevrons and keyboard control",
    async () => {
      assert(
        await page.evaluate(() =>
          CSS.supports("interpolate-size", "allow-keywords"),
        ),
      );
      const thinking = page.locator(".thinking").first(),
        summary = thinking.locator("summary");
      assert.equal(
        await summary.evaluate((el) => getComputedStyle(el).listStyleType),
        "none",
      );
      await page.mouse.move(0, 0);
      assert.equal(
        await thinking
          .locator(".disclosure-chevron")
          .evaluate((el) => getComputedStyle(el).opacity),
        "0",
      );
      await motionSamples(thinking, () => summary.click());
      await summary.hover();
      await settle();
      assert(
        Number(
          await thinking
            .locator(".disclosure-chevron")
            .evaluate((el) => getComputedStyle(el).opacity),
        ) > 0.5,
      );
      assert.equal(await thinking.evaluate((el) => el.open), true);
      const pre = thinking.locator("pre");
      assert(
        await pre.evaluate(
          (el) => el.scrollHeight - el.scrollTop - el.clientHeight < 2,
        ),
      );
      await motionSamples(thinking, () => summary.press("Enter"));
      assert.equal(await thinking.evaluate((el) => el.open), false);
      await summary.press("Space");
      await settle();
      assert.equal(await thinking.evaluate((el) => el.open), true);
    },
  );
  const content = '# 示例标题\nprint("hello")\npattern = r"\\n"\n';
  await check(
    "real write tool shows exact decoded content and target without JSON envelope",
    async () => {
      await page
        .getByLabel("消息输入")
        .fill(`/offline-write example.py ${content}`);
      await page.getByLabel("发送消息", { exact: true }).click();
      const tool = page
        .locator(".tool-output")
        .filter({ has: page.locator(".tool-target") })
        .last();
      await tool.getByLabel("工具执行成功").waitFor();
      await page.getByLabel("发送消息", { exact: true }).waitFor();
      assert.equal(
        await tool.locator(".tool-target").textContent(),
        "example.py",
      );
      await tool.locator("summary").click();
      await settle();
      assert.equal(
        await tool.locator(".tool-argument pre").textContent(),
        content,
      );
      assert.equal(
        await tool.locator(".tool-argument > small").textContent(),
        "写入内容",
      );
      assert.equal(await readFile(join(cwd, "example.py"), "utf8"), content);
      assert(!(await tool.innerText()).includes('"content":'));
      await shot("tool-content-dark");
    },
  );
  await check(
    "read and PowerShell each show one row with target and result",
    async () => {
      await page.getByLabel("Agent", { exact: true }).selectOption("Shell");
      await page.waitForFunction(
        () => document.querySelector('[aria-label="Agent"]')?.value === "Shell",
      );
      const command = "Write-Output ('CHAT_TOOL_' + 'RESULT')";
      for (const [name, prompt, target, output] of [
        ["read", "/offline-read example.py", "example.py", "示例标题"],
        [
          "powershell",
          "/offline-tool " +
            JSON.stringify({ name: "powershell", arguments: { command } }),
          command,
          "CHAT_TOOL_RESULT",
        ],
      ]) {
        const tool = page.locator(".tool-output", {
          has: page.locator(".tool-heading", {
            hasText: new RegExp(`^${name}$`),
          }),
        });
        await page.getByLabel("消息输入").fill(prompt);
        await page.getByLabel("发送消息", { exact: true }).click();
        await tool.locator(".tool-outcome").waitFor();
        await page.getByLabel("发送消息", { exact: true }).waitFor();
        assert.equal(await tool.count(), 1);
        assert.equal(await tool.locator(".tool-target").textContent(), target);
        assert.equal(await tool.locator(".tool-result").isVisible(), false);
        await tool.locator("summary").click();
        await tool.locator(".tool-result").waitFor();
        const result = await tool.locator(".tool-result").textContent();
        assert(result.includes(output), result);
        assert(await tool.getByLabel("工具执行成功").isVisible());
        assert(
          !(await tool.locator(".disclosure-body").innerText()).includes(
            command,
          ),
        );
      }
      await settle();
      await shot("tool-results-dark");
    },
  );
  await check(
    "dashboard and project conversations have intermediate opening/closing heights; expanded resource arrow points down",
    async () => {
      const dash = page.locator(".dashboard");
      await motionSamples(dash, () =>
        page.getByLabel("展开运行仪表盘", { exact: true }).click(),
      );
      assert.equal(
        await dash.locator(".dashboard-heading svg").getAttribute("class"),
        "lucide lucide-chevron-down",
      );
      await motionSamples(dash, () =>
        page.getByLabel("收起运行仪表盘", { exact: true }).click(),
      );
      const group = page.locator(".project-group").first();
      const toggle = group.locator(".project-toggle");
      await motionSamples(group, () => toggle.click());
      assert.equal(await toggle.getAttribute("aria-expanded"), "false");
      assert.equal(
        await group.locator(".project-reveal").getAttribute("inert"),
        "",
      );
      await motionSamples(group, () => toggle.click());
    },
  );
  await check(
    "Agent/model/thinking native pickers animate, support Escape and keyboard selection",
    async () => {
      assert(
        await page.evaluate(() => CSS.supports("appearance", "base-select")),
      );
      for (const name of ["Agent", "模型", "思考强度"]) {
        const select = page.getByLabel(name, { exact: true });
        await select.click();
        assert(await select.evaluate((el) => el.matches(":open")));
        assert(
          (
            await select.evaluate(
              (el) =>
                getComputedStyle(el, "::picker(select)").transitionDuration,
            )
          ).includes("0.18s"),
        );
        await page.keyboard.press("Escape");
        assert.equal(await select.evaluate((el) => el.matches(":open")), false);
      }
      await page.getByLabel("思考强度", { exact: true }).focus();
      await page.keyboard.press("Space");
      await page.keyboard.press("Home");
      await page.keyboard.press("ArrowDown");
      await page.keyboard.press("Enter");
      await page.waitForFunction(
        () =>
          document.querySelector('[aria-label="思考强度"]').value === "minimal",
      );
      await page.getByLabel("Agent", { exact: true }).selectOption("Immersion");
      await page.waitForFunction(() =>
        document.querySelector(
          '[aria-label="模型"] option[value="immersion-offline/thinking"]',
        ),
      );
      await page
        .getByLabel("模型", { exact: true })
        .selectOption("immersion-offline/thinking");
    },
  );
  await check(
    "real SDK thinking stream follows the bottom, respects manual scrolling, resumes at bottom",
    async () => {
      await page.getByTitle("设置", { exact: true }).click();
      await page.getByLabel("默认折叠思考内容", { exact: true }).uncheck();
      await page.getByLabel("关闭对话框").click();
      await page.getByLabel("消息输入").fill("验证实时思考跟随");
      await page.getByLabel("发送消息", { exact: true }).click();
      await page.waitForFunction(() => {
        const pre = [...document.querySelectorAll(".thinking pre")].at(-1);
        return (
          pre?.textContent.includes("实时思考") &&
          pre.scrollHeight > pre.clientHeight + 100
        );
      });
      const pre = page.locator(".thinking pre").last();
      await page.waitForTimeout(300);
      assert(
        await pre.evaluate(
          (el) => el.scrollHeight - el.scrollTop - el.clientHeight < 3,
        ),
      );
      const length = await pre.textContent();
      await pre.evaluate((el) => {
        el.scrollTop = 0;
      });
      await page.waitForTimeout(450);
      assert.equal(await pre.evaluate((el) => el.scrollTop), 0);
      assert((await pre.textContent()).length > length.length);
      await pre.evaluate((el) => {
        el.scrollTop = el.scrollHeight;
      });
      await page.waitForTimeout(450);
      assert(
        await pre.evaluate(
          (el) => el.scrollHeight - el.scrollTop - el.clientHeight < 3,
        ),
      );
      await page
        .getByText("STREAM_DONE", { exact: true })
        .waitFor({ timeout: 45000 });
      await settle();
      assert(
        await page
          .locator(".thinking pre")
          .last()
          .evaluate(
            (el) => el.scrollHeight - el.scrollTop - el.clientHeight < 3,
          ),
      );
    },
  );
  await check(
    "six theme/size layouts, transparent scroll tracks and reduced-motion preference",
    async () => {
      for (const theme of ["dark", "light"]) {
        await call("settings.save", { settings: { theme } });
        await page.getByTitle("设置", { exact: true }).click();
        await page.getByLabel("主题", { exact: true }).selectOption(theme);
        await page.getByLabel("关闭对话框").click();
        for (const [width, height] of [
          [1280, 800],
          [1440, 900],
          [1920, 1080],
        ]) {
          await app.evaluate(
            ({ BrowserWindow }, s) =>
              BrowserWindow.getAllWindows()[0].setSize(...s),
            [width, height],
          );
          await settle();
          assert(
            await page.evaluate(
              () => document.documentElement.scrollWidth <= innerWidth,
            ),
          );
          assert((await page.getByLabel("消息输入").boundingBox()).height > 0);
          assert(
            (
              await page
                .locator(".messages")
                .evaluate(
                  (el) =>
                    getComputedStyle(el, "::-webkit-scrollbar-track")
                      .backgroundColor,
                )
            ).endsWith("rgba(0, 0, 0, 0)"),
          );
          await shot(`${width}-${height}-${theme}`);
        }
      }
      await page.emulateMedia({ reducedMotion: "reduce" });
      assert.equal(
        await page
          .locator(".thinking")
          .first()
          .evaluate(
            (el) =>
              getComputedStyle(el, "::details-content").transitionDuration,
          ),
        "0s",
      );
      assert.equal(
        await page
          .locator(".dashboard-details")
          .evaluate((el) => getComputedStyle(el).transitionDuration),
        "0s",
      );
    },
  );
  assert.deepEqual(pageErrors, []);
  await writeFile(
    `docs/evidence/${prefix}${suffix}.json`,
    JSON.stringify(
      {
        date: new Date().toISOString(),
        root,
        executable: process.env.PI_DESKTOP_EXE ?? "source build",
        checks,
        screenshots,
        pageErrors,
      },
      null,
      2,
    ),
  );
} catch (error) {
  console.log(
    "UI_DIAGNOSTIC",
    await page.locator(".error-banner, .warning-banner").allTextContents(),
  );
  await shot("failure").catch(() => {});
  throw error;
} finally {
  await app.close();
}
