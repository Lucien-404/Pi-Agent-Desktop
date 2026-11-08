import { _electron as electron } from "playwright";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const root = await mkdtemp(join(tmpdir(), "Pi 本地模型 "));
const agent = join(root, "agent");
const home = join(root, "home");
const cwd = join(root, "project");
await Promise.all([agent, home, cwd].map((path) => mkdir(path)));
const data = join(root, "data");
const provider = "local-test";
const model = "test-long";
const override = "test-manual-override";
let limit = 180224;
let catalogMode = "ready";
let catalogs = 0;
let redirects = 0;
const requests = [];
const server = createServer(async (req, res) => {
  if (req.url === "/v1/models") {
    catalogs++;
    if (req.headers.authorization || req.headers["x-fixture"]) {
      res.writeHead(400).end();
      return;
    }
    if (catalogMode === "redirect") {
      res.writeHead(302, { location: "/redirect-target" }).end();
      return;
    }
    if (catalogMode === "unavailable") {
      res.writeHead(503).end();
      return;
    }
    if (catalogMode === "slow")
      await new Promise((resolve) => setTimeout(resolve, 1800));
    res.writeHead(200, { "content-type": "application/json" });
    res.end(
      JSON.stringify({
        data: [
          { id: "another-model", meta: { n_ctx: 777777 } },
          {
            id: model,
            meta: { n_ctx: catalogMode === "malformed" ? "100" : limit },
          },
          { id: override, meta: { n_ctx: 180224 } },
        ],
      }),
    );
    return;
  }
  if (req.url === "/redirect-target") redirects++;
  if (req.url !== "/v1/chat/completions" || req.method !== "POST") {
    res.writeHead(404).end();
    return;
  }
  let body = "";
  for await (const chunk of req) body += chunk;
  const request = JSON.parse(body);
  requests.push({
    model: request.model,
    maxTokens: request.max_tokens ?? request.max_completion_tokens,
    fixtureAuth: req.headers.authorization === "Bearer test-fixture-key",
    fixtureHeader: req.headers["x-fixture"] === "preserved",
  });
  const frame = {
    id: "mock-chunk",
    object: "chat.completion.chunk",
    created: 1,
    model: request.model,
  };
  res.writeHead(200, { "content-type": "text/event-stream" });
  res.write(
    `data: ${JSON.stringify({ ...frame, choices: [{ index: 0, delta: { role: "assistant", content: "本地模型测试回答" }, finish_reason: null }] })}\n\n`,
  );
  res.end(
    `data: ${JSON.stringify({ ...frame, choices: [{ index: 0, delta: {}, finish_reason: "stop" }], usage: { prompt_tokens: 240, completion_tokens: 10, total_tokens: 250 } })}\n\ndata: [DONE]\n\n`,
  );
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const baseUrl = `http://127.0.0.1:${server.address().port}/v1`;
const definition = { contextWindow: 32768, maxTokens: 8192, input: ["text"] };
const config = JSON.stringify({
  providers: {
    [provider]: {
      baseUrl,
      api: "openai-completions",
      apiKey: "test-fixture-key",
      headers: { "x-fixture": "preserved" },
      modelOverrides: { [override]: { contextWindow: 24576 } },
      models: [model, override].map((id) => ({ id, ...definition })),
    },
  },
});
await writeFile(join(agent, "models.json"), config);

let app, page;
const checks = [];
const errors = [];
const executable = process.env.PI_DESKTOP_EXE;
const testEnv = Object.fromEntries(
  Object.entries(process.env).filter(
    ([name]) =>
      !/(API.?KEY|AUTH.?TOKEN|ACCESS.?TOKEN|CREDENTIAL|ELECTRON_RENDERER_URL)/i.test(
        name,
      ),
  ),
);
const launch = async () => {
  app = await electron.launch({
    ...(executable ? { executablePath: executable } : {}),
    args: executable ? [] : [resolve(".")],
    env: {
      ...testEnv,
      HOME: home,
      USERPROFILE: home,
      PI_OFFLINE: "1",
      PI_CODING_AGENT_DIR: agent,
      PI_DESKTOP_DATA_DIR: data,
      PI_DESKTOP_AGENT_DIR: agent,
      PI_DESKTOP_OFFLINE: "0",
    },
  });
  page = await app.firstWindow();
  page.on("pageerror", (error) => errors.push(String(error)));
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
  assert.fail("Timed out waiting for local model context");
};
const check = (text) => {
  checks.push(text);
  console.log("PASS", text);
};

try {
  await launch();
  const { id: projectId } = await call("projects.add", { path: cwd });
  const { conversation } = await call("conversations.create", { projectId });
  const params = { conversationId: conversation.id };
  const snapshot = () => call("host.snapshot", params);
  const select = (id) =>
    call("options.set", {
      ...params,
      provider,
      model: id,
    });
  assert.equal((await select(model)).contextUsage.contextWindow, 180224);
  await call("settings.save", {
    settings: { activeProject: projectId, activeConversation: conversation.id },
  });
  await app.close();
  await launch();
  await page.getByLabel("展开运行仪表盘", { exact: true }).click();
  const display = page.locator(".dashboard .context-numbers");
  await waitFor(async () => (await display.textContent())?.includes("180,224"));
  assert.equal((await snapshot()).contextUsage.contextWindow, 180224);
  check(
    "SDK and actual dashboard use the exact advertised window after reopen",
  );

  limit = 65536;
  await waitFor(async () => (await display.textContent())?.includes("65,536"));
  assert.equal((await snapshot()).contextUsage.contextWindow, 65536);
  check(
    "Idle dashboard follows a smaller live preset without reopening the conversation",
  );

  limit = 98304;
  await call("chat.send", { ...params, text: "只使用本地测试模型" });
  await waitFor(async () =>
    (await snapshot()).messages.some(
      (message) =>
        message.role === "assistant" &&
        JSON.stringify(message.content).includes("本地模型测试回答"),
    ),
  );
  assert.equal((await snapshot()).contextUsage.contextWindow, 98304);
  assert.deepEqual(requests, [
    { model, maxTokens: 8192, fixtureAuth: true, fixtureHeader: true },
  ]);
  check(
    "Next prompt sees the new window while generation preserves auth, headers and output budget",
  );

  const waitForProbe = async () => {
    const previous = catalogs;
    await waitFor(() => catalogs > previous);
  };
  catalogMode = "malformed";
  await waitForProbe();
  assert.equal((await snapshot()).contextUsage.contextWindow, 98304);
  catalogMode = "redirect";
  await waitForProbe();
  assert.equal((await snapshot()).contextUsage.contextWindow, 98304);
  assert.equal(redirects, 0);
  catalogMode = "ready";
  assert.equal((await select(override)).contextUsage.contextWindow, 24576);
  assert.equal(await readFile(join(agent, "models.json"), "utf8"), config);
  check(
    "Invalid and redirected metadata are ignored; explicit overrides and the shared config are preserved",
  );
  catalogMode = "unavailable";
  const cold = await call("conversations.create", { projectId });
  const fallback = await call("options.set", {
    conversationId: cold.conversation.id,
    provider,
    model,
  });
  assert.equal(fallback.contextUsage.contextWindow, 32768);
  check(
    "A new Host falls back to the configured limit if the metadata endpoint is unavailable",
  );
  catalogMode = "slow";
  const coldParams = { conversationId: cold.conversation.id };
  const beforeAbort = catalogs;
  await call("chat.send", {
    ...coldParams,
    text: "取消慢速窗口查询期间的生成",
  });
  await waitFor(() => catalogs > beforeAbort);
  await call("chat.abort", coldParams);
  assert.equal(requests.length, 1);
  check("Abort during a slow model-list probe prevents a generation request");
  assert.deepEqual(errors, []);
  await writeFile(
    process.env.PI_DESKTOP_REPORT ?? "docs/evidence/local-model-context.json",
    JSON.stringify({ root, executable, checks, pageErrors: errors }, null, 2),
  );
} catch (error) {
  console.error({ root, checks, errors, requests, catalogs });
  throw error;
} finally {
  await app?.close();
  await new Promise((resolve) => server.close(resolve));
}
