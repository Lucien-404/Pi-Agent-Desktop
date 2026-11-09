import { _electron as electron } from "playwright";
import {
  mkdtemp,
  mkdir,
  writeFile,
  readFile,
  stat,
  symlink,
  unlink,
} from "node:fs/promises";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import assert from "node:assert/strict";

const root = await mkdtemp(join(tmpdir(), "Pi 工作区优化 "));
const cwd = join(root, "项目 空格"),
  agentDir = join(root, "agent"),
  home = join(root, "home");
await Promise.all([mkdir(cwd), mkdir(agentDir), mkdir(home)]);
const profilesDir = join(cwd, ".pi", "profiles");
await mkdir(profilesDir, { recursive: true });
const original =
  "---\nname: agent-00\ndescription: 测试 Agent\nhistory: shared\ntools: [read]\nskills: []\nextensions: []\nmcp: []\ncustom-field: 保留未知字段\n---\n原系统提示词\n";
for (let i = 0; i < 30; i++)
  await writeFile(
    join(profilesDir, `agent-${String(i).padStart(2, "0")}.md`),
    original.replaceAll("agent-00", `agent-${String(i).padStart(2, "0")}`),
  );
await writeFile(join(cwd, "existing.txt"), "不能覆盖");
await writeFile(
  join(cwd, "scroll.txt"),
  Array.from({ length: 300 }, (_, i) => `${i + 1}：滚动条验收内容`).join("\n"),
);
await mkdir(join(root, "outside"));
await symlink(join(root, "outside"), join(cwd, "outside-link"), "junction");
let app, page, project, conversation;
const checks = [],
  errors = [],
  screenshots = [];
const suffix = process.env.PI_DESKTOP_EXE ? "-packaged" : "";
const evidenceDir = process.env.PI_DESKTOP_EVIDENCE_DIR ?? "docs/evidence";
async function launch() {
  app = await electron.launch({
    ...(process.env.PI_DESKTOP_EXE
      ? { executablePath: process.env.PI_DESKTOP_EXE }
      : {}),
    args: process.env.PI_DESKTOP_EXE ? [] : [resolve(".")],
    env: {
      ...process.env,
      HOME: home,
      USERPROFILE: home,
      PI_CODING_AGENT_DIR: agentDir,
      PI_DESKTOP_AGENT_DIR: agentDir,
      PI_DESKTOP_DATA_DIR: join(root, "data"),
      PI_DESKTOP_OFFLINE: "1",
      PI_DESKTOP_TEST_NO_DIALOG: "1",
    },
  });
  page = await app.firstWindow();
  page.on("pageerror", (error) => errors.push(String(error)));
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
  const path = join(
    evidenceDir,
    "screenshots",
    `workspace-improvements${suffix}-${name}.png`,
  );
  await page.screenshot({ path });
  screenshots.push(path);
}
const row = (path) =>
  page
    .locator(".directory-scroll .file-row")
    .filter({ has: page.locator(`span`) })
    .and(page.getByTitle(path, { exact: true }));
async function context(target, labels) {
  await target.click({ button: "right" });
  assert.deepEqual(await page.getByRole("menuitem").allTextContents(), labels);
}
async function create(target, directory, name) {
  await target.click({ button: "right" });
  await page
    .getByRole("menuitem", {
      name: directory ? "新建文件夹" : "新建文件",
      exact: true,
    })
    .click();
  await page.getByLabel("名称", { exact: true }).fill(name);
  await page.getByRole("button", { name: "确定", exact: true }).click();
  await page.locator("dialog").waitFor({ state: "hidden" });
}
async function rename(target, name) {
  await target.click({ button: "right" });
  await page.getByRole("menuitem", { name: "重命名", exact: true }).click();
  await page.getByLabel("名称", { exact: true }).fill(name);
  await page.getByRole("button", { name: "确定", exact: true }).click();
  await page.locator("dialog").waitFor({ state: "hidden" });
}
await mkdir(join(evidenceDir, "screenshots"), { recursive: true });
await launch();
try {
  project = await call("projects.add", { path: cwd, trusted: true });
  conversation = (
    await call("conversations.create", {
      projectId: project.id,
      title: "优化验收",
    })
  ).conversation;
  await call("settings.save", {
    settings: {
      activeProject: project.id,
      activeConversation: conversation.id,
    },
  });
  await page.reload();
  await page.getByLabel("Agent", { exact: true }).waitFor();
  await page.waitForFunction(() => {
    const selector = document.querySelector('select[aria-label="Agent"]');
    return (
      selector &&
      !selector.disabled &&
      [...selector.options].some((option) => option.value === "agent-00")
    );
  });
  await check(
    "independent Agent list/detail scrolling and prompt-only editing preserve frontmatter",
    async () => {
      await page.getByTitle("设置", { exact: true }).click();
      await page
        .getByRole("button", { name: "Agent 管理", exact: true })
        .click();
      await page
        .locator(".agent-panel aside button")
        .filter({ has: page.getByText("agent-00", { exact: true }) })
        .click();
      const list = page.locator(".agent-panel > aside"),
        detail = page.locator(".agent-panel > section");
      assert(await list.evaluate((el) => el.scrollHeight > el.clientHeight));
      await detail.evaluate((el) => {
        el.scrollTop = el.scrollHeight;
      });
      assert((await detail.evaluate((el) => el.scrollTop)) > 0);
      assert.equal(await list.evaluate((el) => el.scrollTop), 0);
      await list.evaluate((el) => {
        el.scrollTop = el.scrollHeight;
      });
      const before = await detail.evaluate((el) => el.scrollTop);
      assert((await list.evaluate((el) => el.scrollTop)) > 0);
      assert.equal(await detail.evaluate((el) => el.scrollTop), before);
      const prompt =
        "你是严谨的开发助手。\n<script>window.sourceExecuted = true</script>\n第二段提示词。";
      assert.equal(
        await page.getByLabel("系统提示词", { exact: true }).inputValue(),
        "原系统提示词\n",
      );
      const promptEditor = page.getByLabel("系统提示词", { exact: true });
      await promptEditor.fill(prompt);
      assert(
        await promptEditor.evaluate((editor) => {
          const { outlineWidth, outlineOffset, outlineStyle } =
            getComputedStyle(editor);
          return (
            document.activeElement === editor &&
            outlineStyle === "solid" &&
            editor.getBoundingClientRect().left -
              Number.parseFloat(outlineWidth) -
              Number.parseFloat(outlineOffset) >=
              editor.closest("section").getBoundingClientRect().left
          );
        }),
        "The scroll container must leave space for the entire focus outline.",
      );
      await page
        .getByRole("button", { name: "保存并校验", exact: true })
        .click();
      await page
        .getByText(
          "已写入配置文件并校验；当前对话仍使用原权限，点击“激活此 Agent”应用新配置。",
          { exact: true },
        )
        .waitFor();
      assert.equal(
        await readFile(join(profilesDir, "agent-00.md"), "utf8"),
        original.slice(0, original.indexOf("原系统提示词")) + "\n" + prompt,
      );
      assert.equal(await promptEditor.inputValue(), prompt);
      await shot("agents");
    },
  );
  await check(
    "source opens in a separate read-only window without preload or executable HTML",
    async () => {
      const opened = app.waitForEvent("window");
      await page
        .getByRole("button", { name: "查看配置源文件", exact: true })
        .click();
      const viewer = await opened;
      await viewer.locator("pre").waitFor();
      assert.equal(
        await viewer.locator("pre").textContent(),
        await readFile(join(profilesDir, "agent-00.md"), "utf8"),
      );
      assert.equal(
        await viewer.evaluate(() => typeof window.desktop),
        "undefined",
      );
      assert.equal(
        await viewer.evaluate(() => typeof window.require),
        "undefined",
      );
      assert.equal(
        await viewer.evaluate(() => window.sourceExecuted),
        undefined,
      );
      assert.equal(
        await viewer.evaluate(
          () =>
            getComputedStyle(document.documentElement, "::-webkit-scrollbar")
              .width,
        ),
        "6px",
      );
      await viewer.close();
      await assert.rejects(
        call("profiles.viewSource", {
          projectId: project.id,
          path: join(cwd, "existing.txt"),
        }),
        /只能查看/,
      );
      await page.getByLabel("关闭对话框").click();
    },
  );
  await check(
    "Agent scope changes move the file without overwriting conflicts or stale edits",
    async () => {
      await page.getByTitle("设置", { exact: true }).click();
      await page
        .getByRole("button", { name: "Agent 管理", exact: true })
        .click();
      await page
        .getByRole("button", { name: "＋ 新建 Agent", exact: true })
        .click();
      const scope = page.getByLabel("作用域", { exact: true });
      const description = page.getByLabel("描述", { exact: true });
      const prompt = page.getByLabel("系统提示词", { exact: true });
      const save = page.getByRole("button", {
        name: "保存并校验",
        exact: true,
      });
      const name = "scope-test";
      const file = name + ".md";
      const userFile = join(agentDir, "profiles", file);
      const projectFile = join(profilesDir, file);
      const otherDir = join(root, "其他项目");
      await mkdir(otherDir);
      const other = await call("projects.add", {
        path: otherDir,
        trusted: true,
      });
      const catalog = (projectId = project.id) =>
        call("profiles.list", { projectId });
      const missing = (path) => assert.rejects(stat(path), { code: "ENOENT" });

      assert.equal(await scope.inputValue(), "project");
      await scope.selectOption("user");
      await page.getByLabel("名称", { exact: true }).fill(name);
      await description.fill("全局测试：描述");
      await prompt.fill("第一行\n\n第二段");
      await save.click();
      await page.getByText(userFile, { exact: true }).waitFor();
      assert.equal(await description.inputValue(), "全局测试：描述");
      assert.equal(await prompt.inputValue(), "第一行\n\n第二段");
      assert.match(
        await readFile(userFile, "utf8"),
        /\n---\n\n第一行\n\n第二段$/,
      );
      await missing(projectFile);
      assert(
        (await catalog(other.id)).profiles.some((item) => item.name === name),
      );
      assert.deepEqual((await catalog()).resources.builtinTools, [
        "read",
        "bash",
        "edit",
        "write",
        "find",
        "grep",
        "ls",
        "powershell",
      ]);

      await scope.selectOption("project");
      assert(
        await page.getByRole("button", { name: "激活此 Agent" }).isDisabled(),
      );
      await description.fill("当前项目描述");
      await save.click();
      await page.getByText(projectFile, { exact: true }).waitFor();
      const moved = await readFile(projectFile, "utf8");
      assert.match(moved, /^description: 当前项目描述$/m);
      await missing(userFile);
      assert(
        !(await catalog(other.id)).profiles.some((item) => item.name === name),
      );
      const selected = (await catalog()).profiles.find(
        (item) => item.name === name,
      );
      const move = (version) =>
        call("profiles.save", {
          projectId: project.id,
          path: projectFile,
          content: moved,
          expectedVersion: version,
          scope: "user",
        });
      const conflict = join(agentDir, "profiles", "different-filename.md");
      await writeFile(conflict, moved);
      await assert.rejects(move(selected.version), /已有同名 Agent/);
      assert.equal(await readFile(conflict, "utf8"), moved);
      await unlink(conflict);
      await writeFile(userFile, moved.replace(name, "different-name"));
      await assert.rejects(move(selected.version), /目标配置文件已存在/);
      assert.match(await readFile(userFile, "utf8"), /name: different-name/);
      assert.equal(await readFile(projectFile, "utf8"), moved);
      await unlink(userFile);
      const external = moved + "\n外部改写";
      await writeFile(projectFile, external);
      await assert.rejects(move(selected.version), /配置被外部修改/);
      assert.equal(await readFile(projectFile, "utf8"), external);
      await missing(userFile);
      await writeFile(projectFile, moved);
      const buffer = {
        projectId: project.id,
        path: join(".pi", "profiles", file),
      };
      await call("files.buffer", { ...buffer, dirty: true, content: external });
      await assert.rejects(move(selected.version), /未保存的文件草稿/);
      assert.equal(await readFile(projectFile, "utf8"), moved);
      await missing(userFile);
      await call("files.buffer", { ...buffer, dirty: false });

      await scope.selectOption("user");
      await save.click();
      await page.getByText(userFile, { exact: true }).waitFor();
      assert.equal(await readFile(userFile, "utf8"), moved);
      await missing(projectFile);
      assert(
        (await catalog(other.id)).profiles.some((item) => item.name === name),
      );
      await page.getByLabel("关闭对话框").click();
    },
  );
  await check(
    "default Agent selector persists; manual switches remain until restart",
    async () => {
      await page.getByLabel("Agent", { exact: true }).selectOption("agent-00");
      await page.waitForFunction(
        () =>
          document.querySelector('select[aria-label="Agent"]').value ===
          "agent-00",
      );
      await page
        .getByLabel("Agent", { exact: true })
        .selectOption("__set_default__");
      await page.waitForFunction(() =>
        [...document.querySelector('select[aria-label="Agent"]').options].some(
          (item) =>
            item.value === "agent-00" && item.textContent.startsWith("★"),
        ),
      );
      assert.deepEqual((await call("settings.get")).defaultAgent, {
        name: "agent-00",
      });
      await page.getByLabel("Agent", { exact: true }).selectOption("agent-01");
      await page.waitForFunction(() => {
        const select = document.querySelector('select[aria-label="Agent"]');
        return select.value === "agent-01" && !select.disabled;
      });
      assert.equal(
        (await call("host.snapshot", { conversationId: conversation.id }))
          .profile,
        "agent-01",
      );
      await app.close();
      await launch();
      await page.waitForFunction(
        () =>
          document.querySelector('select[aria-label="Agent"]')?.value ===
          "agent-00",
      );
      assert.equal(
        (await call("host.snapshot", { conversationId: conversation.id }))
          .profile,
        "agent-00",
      );
    },
  );
  const rootMenu = ["新建文件", "新建文件夹", "在资源管理器中查看"];
  const fileMenu = [
    "重命名",
    "在资源管理器中查看",
    "复制绝对路径",
    "复制相对路径",
  ];
  const folderMenu = [
    "重命名",
    "新建文件",
    "新建文件夹",
    "复制绝对路径",
    "复制相对路径",
  ];
  await check(
    "root/folder/file context actions create entries and rename open descendants",
    async () => {
      await context(page.locator(".files-heading"), rootMenu);
      await page.keyboard.press("Escape");
      await create(page.locator(".files-heading"), true, "新 文件夹");
      await context(row("新 文件夹"), folderMenu);
      await page.keyboard.press("Escape");
      await create(row("新 文件夹"), false, "中文 文件.txt");
      assert.equal(
        await readFile(join(cwd, "新 文件夹", "中文 文件.txt"), "utf8"),
        "",
      );
      await row("新 文件夹").click();
      await context(row(join("新 文件夹", "中文 文件.txt")), fileMenu);
      await page.keyboard.press("Escape");
      await create(row("新 文件夹"), true, "子目录");
      await rename(row(join("新 文件夹", "中文 文件.txt")), "改名.txt");
      await rename(row("新 文件夹"), "改名目录");
      await row("改名目录").click();
      await row(join("改名目录", "改名.txt")).waitFor();
      assert(
        (await page.locator(".file-path").textContent()).includes(
          join("改名目录", "改名.txt"),
        ),
      );
      assert.equal(await page.locator(".error-banner").count(), 0);
      // The editor tab must follow both file and ancestor renames; saving targets the new path.
      await page.locator(".monaco-editor").first().click();
      await page.keyboard.press("Control+End");
      await page.keyboard.type("saved after rename");
      await page.waitForFunction(
        () =>
          !document.querySelector('button[title="保存文件 Ctrl+S"]').disabled,
      );
      await page.keyboard.press("Control+s");
      await page.waitForFunction(
        () =>
          document.querySelector('button[title="保存文件 Ctrl+S"]').disabled,
      );
      assert.equal(
        await readFile(join(cwd, "改名目录", "改名.txt"), "utf8"),
        "saved after rename",
      );
      await create(page.locator(".files-heading"), false, "根文件.txt");
      assert((await stat(join(cwd, "根文件.txt"))).isFile());
      assert.equal(await page.locator(".error-banner").count(), 0);
    },
  );
  await check(
    "path copying uses OS clipboard; Explorer receives the validated file/root",
    async () => {
      const path = join("改名目录", "改名.txt");
      for (const [label, expected] of [
        ["复制绝对路径", join(cwd, path)],
        ["复制相对路径", path],
      ]) {
        await row(path).click({ button: "right" });
        await page.getByRole("menuitem", { name: label, exact: true }).click();
        assert.equal(
          await app.evaluate(({ clipboard }) => clipboard.readText()),
          expected,
        );
      }
      // Intercept only Explorer launch to avoid leaving test Explorer windows.
      await app.evaluate(({ shell }) => {
        globalThis.testExplorer = [];
        globalThis.originalOpenPath = shell.openPath;
        globalThis.originalShowItem = shell.showItemInFolder;
        shell.openPath = async (path) => {
          globalThis.testExplorer.push(["folder", path]);
          return "";
        };
        shell.showItemInFolder = (path) => {
          globalThis.testExplorer.push(["file", path]);
        };
      });
      try {
        await call("files.reveal", { projectId: project.id, path });
        await call("files.reveal", { projectId: project.id, path: "" });
        assert.deepEqual(await app.evaluate(() => globalThis.testExplorer), [
          ["file", join(cwd, path)],
          ["folder", cwd],
        ]);
      } finally {
        await app.evaluate(({ shell }) => {
          shell.openPath = globalThis.originalOpenPath;
          shell.showItemInFolder = globalThis.originalShowItem;
        });
      }
    },
  );
  await check(
    "existing names, invalid paths, external junctions, dirty buffers and terminal state block mutations",
    async () => {
      for (const name of [
        "../outside",
        "con.txt",
        "bad:name",
        "tail.",
        ".git",
      ]) {
        await assert.rejects(
          call("files.create", {
            projectId: project.id,
            path: "",
            name,
            directory: false,
          }),
        );
      }
      await assert.rejects(
        call("files.create", {
          projectId: project.id,
          path: "outside-link",
          name: "escape.txt",
          directory: false,
        }),
        /项目外/,
      );
      await assert.rejects(
        call("files.create", {
          projectId: project.id,
          path: "",
          name: "existing.txt",
          directory: false,
        }),
      );
      await assert.rejects(
        call("files.rename", {
          projectId: project.id,
          path: "根文件.txt",
          name: "existing.txt",
        }),
      );
      assert.equal(
        await readFile(join(cwd, "existing.txt"), "utf8"),
        "不能覆盖",
      );
      assert.equal(await readFile(join(cwd, "根文件.txt"), "utf8"), "");
      await call("files.buffer", {
        projectId: project.id,
        path: join("改名目录", "改名.txt"),
        dirty: true,
        content: "未保存",
      });
      await assert.rejects(
        call("files.rename", {
          projectId: project.id,
          path: "改名目录",
          name: "不得改名",
        }),
        /未保存/,
      );
      await call("files.buffer", {
        projectId: project.id,
        path: join("改名目录", "改名.txt"),
        dirty: false,
      });
      const terminal = await call("terminals.create", {
        projectId: project.id,
      });
      await assert.rejects(
        call("files.rename", {
          projectId: project.id,
          path: "改名目录",
          name: "不得改名",
        }),
        /终端/,
      );
      await call("terminals.close", { terminalId: terminal.id });
      await call("chat.send", {
        conversationId: conversation.id,
        text: "/offline-slow 文件任务锁",
      });
      await assert.rejects(
        call("files.create", {
          projectId: project.id,
          path: "",
          name: "busy.txt",
          directory: false,
        }),
        /同一目录已有任务/,
      );
      await assert.rejects(
        call("files.rename", {
          projectId: project.id,
          path: "改名目录",
          name: "busy",
        }),
        /同一目录已有任务/,
      );
      await call("chat.abort", { conversationId: conversation.id });
      await page.waitForFunction(
        () => !document.querySelector('select[aria-label="Agent"]').disabled,
      );
    },
  );
  await check(
    "native, Monaco and real terminal scrollbars share theme-aware thin styling",
    async () => {
      await row("scroll.txt").click();
      await page
        .locator(".monaco-editor .scrollbar.vertical")
        .first()
        .waitFor({ state: "attached" });
      await page.getByTitle("新建 PowerShell 终端").click();
      await page.locator(".xterm-viewport").waitFor();
      await page.locator(".xterm-helper-textarea").focus();
      await page.keyboard.type(
        "1..200 | ForEach-Object { Write-Output ('scroll_' + $_) }",
      );
      await page.keyboard.press("Enter");
      await page.waitForFunction(() => {
        const el = document.querySelector(".xterm-viewport");
        return el.scrollHeight > el.clientHeight;
      });
      for (const theme of ["dark", "light"]) {
        if (
          (await page.evaluate(
            () => document.documentElement.dataset.theme,
          )) !== theme
        )
          await page.getByTitle("切换主题").click();
        for (const selector of [
          ".messages",
          ".directory-scroll",
          ".xterm-viewport",
        ]) {
          assert.equal(
            await page
              .locator(selector)
              .evaluate(
                (el) => getComputedStyle(el, "::-webkit-scrollbar").width,
              ),
            "6px",
          );
          assert.equal(
            await page
              .locator(selector)
              .evaluate(
                (el) =>
                  getComputedStyle(el, "::-webkit-scrollbar-button").display,
              ),
            "none",
          );
        }
        assert.equal(
          await page
            .locator(".monaco-editor .scrollbar.vertical")
            .first()
            .evaluate((el) => el.getBoundingClientRect().width),
          6,
        );
        await shot(`${theme}-scrollbars`);
      }
      await page.getByLabel("关闭终端", { exact: true }).click();
    },
  );
  await check(
    "context menu keyboard/dismissal and six theme/size layouts",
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
            await page.getByTitle("切换主题").click();
          await context(row("existing.txt"), fileMenu);
          await page.keyboard.press("End");
          assert.equal(
            await page.locator(":focus").textContent(),
            "复制相对路径",
          );
          await page.keyboard.press("ArrowDown");
          assert.equal(await page.locator(":focus").textContent(), "重命名");
          const box = await page.getByRole("menu").boundingBox();
          assert(
            box.x >= 0 &&
              box.y >= 0 &&
              box.x + box.width <= width &&
              box.y + box.height <= height,
          );
          await shot(`${width}-${height}-${theme}-menu`);
          await page.keyboard.press("Escape");
          await page.getByTitle("设置", { exact: true }).click();
          await page
            .getByRole("button", { name: "Agent 管理", exact: true })
            .click();
          await page
            .locator(".agent-panel aside button")
            .filter({ has: page.getByText("agent-00", { exact: true }) })
            .click();
          const detail = page.locator(".agent-panel > section");
          await detail.evaluate((el) => {
            el.scrollTop = el.scrollHeight;
          });
          assert((await detail.evaluate((el) => el.scrollTop)) > 0);
          assert.equal(
            await page
              .locator(".agent-panel > aside")
              .evaluate((el) => el.scrollTop),
            0,
          );
          assert.equal(
            await page.evaluate(
              () => document.documentElement.scrollWidth > innerWidth,
            ),
            false,
          );
          await shot(`${width}-${height}-${theme}-agents`);
          await page.getByLabel("关闭对话框").click();
        }
      }
    },
  );
  await check(
    "default Pi and clearing default Agent persist across restart",
    async () => {
      await page.getByLabel("Agent", { exact: true }).selectOption("");
      await page.waitForFunction(
        () => document.querySelector('select[aria-label="Agent"]').value === "",
      );
      await page
        .getByLabel("Agent", { exact: true })
        .selectOption("__set_default__");
      await page.waitForFunction(() =>
        document
          .querySelector('select[aria-label="Agent"]')
          .options[0].textContent.startsWith("★"),
      );
      await page.getByLabel("Agent", { exact: true }).selectOption("agent-01");
      await page.waitForFunction(
        () =>
          document.querySelector('select[aria-label="Agent"]').value ===
          "agent-01",
      );
      await app.close();
      await launch();
      await page.waitForFunction(
        () =>
          document.querySelector('select[aria-label="Agent"]')?.value === "",
      );
      assert.equal(
        (await call("host.snapshot", { conversationId: conversation.id }))
          .profile,
        null,
      );
      await page
        .getByLabel("Agent", { exact: true })
        .selectOption("__clear_default__");
      await page.waitForFunction(
        () =>
          ![
            ...document.querySelector('select[aria-label="Agent"]').options,
          ].some((item) => item.value === "__clear_default__"),
      );
      assert.equal((await call("settings.get")).defaultAgent, null);
    },
  );
  assert.deepEqual(errors, []);
  await writeFile(
    join(evidenceDir, `workspace-improvements${suffix}.json`),
    JSON.stringify(
      {
        date: new Date().toISOString(),
        root,
        executable: process.env.PI_DESKTOP_EXE ?? "source build",
        checks,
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
