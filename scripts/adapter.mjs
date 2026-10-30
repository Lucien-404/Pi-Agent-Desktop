import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { createJiti } from "jiti";
const jiti = createJiti(import.meta.url, { fsCache: false });
const { PiSession } = await jiti.import("../packages/pi-adapter/session.ts");
const root = await mkdtemp(join(tmpdir(), "pi-desktop-adapter-")),
  agentDir = join(root, "agent"),
  dataDir = join(root, "data"),
  profiles = join(root, ".pi/profiles");
await mkdir(agentDir);
await mkdir(profiles, { recursive: true });
for (const name of ["A", "B"])
  await writeFile(
    join(profiles, name + ".md"),
    `---\nname: ${name}\ndescription: ${name}\nhistory: private\ntools: ${name === "A" ? "[read]" : "[]"}\nskills: []\nextensions: []\nmcp: []\n---\nIDENTITY_${name}`,
  );
const config = { cwd: root, agentDir, dataDir, trusted: true, offline: true };
let session;
try {
  session = await PiSession.open(
    { ...config, profile: "A", overrideProfile: true },
    () => {},
  );
  assert.equal(session.snapshot().profile, "A");
  assert.deepEqual(session.snapshot().tools, ["read"]);
  const selectedModel = session.snapshot().model;
  assert.deepEqual(
    session.snapshot().contextUsage,
    session.session.getContextUsage(),
  );
  const alternate = await session.options({
    provider: "desktop-offline",
    id: "faux-2",
  });
  assert.equal(alternate.contextUsage.contextWindow, 373123);
  await session.options(selectedModel, "off");
  assert.deepEqual(session.snapshot().model, selectedModel);
  await session.send("A_SECRET");
  assert.deepEqual(
    session.snapshot().contextUsage,
    session.session.getContextUsage(),
  );
  const file = session.snapshot().sessionFile;
  await session.dispose();
  session = await PiSession.open(
    { ...config, sessionFile: file, profile: "B", overrideProfile: true },
    () => {},
  );
  assert.equal(session.snapshot().profile, "B");
  assert.deepEqual(session.snapshot().tools, []);
  await session.send("B_SECRET");
  assert(
    !JSON.stringify(session.getOfflineRequests().at(-1)).includes("A_SECRET"),
  );
  await session.dispose();
  session = await PiSession.open(
    { ...config, sessionFile: file, profile: "A", overrideProfile: true },
    () => {},
  );
  await session.send("A_NEXT");
  const request = JSON.stringify(session.getOfflineRequests().at(-1));
  assert(request.includes("A_SECRET"));
  assert(!request.includes("B_SECRET"));
  assert(request.includes("IDENTITY_A"));
  await session.compact();
  assert.equal(session.snapshot().contextUsage.tokens, null);
  assert.equal(session.snapshot().contextUsage.percent, null);
  await session.send("AFTER_COMPACT");
  assert(
    !JSON.stringify(session.getOfflineRequests().at(-1)).includes("B_SECRET"),
  );
  await session.dispose();
  await writeFile(
    join(profiles, "A.md"),
    "---\nname: A\ndescription: changed\nhistory: private\ntools: [write]\nskills: []\nextensions: []\nmcp: []\n---\nNEW_A_IDENTITY",
  );
  session = await PiSession.open({ ...config, sessionFile: file }, () => {});
  assert.deepEqual(session.snapshot().tools, ["read"]);
  await session.send("STILL_OLD_POLICY");
  assert(
    JSON.stringify(session.getOfflineRequests().at(-1)).includes("IDENTITY_A"),
  );
  assert(
    !JSON.stringify(session.getOfflineRequests().at(-1)).includes(
      "NEW_A_IDENTITY",
    ),
  );
  await session.dispose();
  session = await PiSession.open(
    { ...config, sessionFile: file, profile: "A", overrideProfile: true },
    () => {},
  );
  assert.deepEqual(session.snapshot().tools, ["write"]);
  await session.dispose();
  await writeFile(
    join(profiles, "A.md"),
    "---\nname: A\ndescription: broken\ntools: null\n---\nbroken",
  );
  await assert.rejects(
    PiSession.open({ ...config, sessionFile: file }, () => {}),
    /缺失或非法/,
  );
  assert((await readFile(file, "utf8")).includes("A_SECRET"));
  await writeFile(
    join(profiles, "M.md"),
    "---\nname: M\ndescription: MCP test\ntools: []\nskills: []\nextensions: []\nmcp: [allowed]\n---\nMCP_AGENT",
  );
  const mcpConfig = Object.fromEntries(
    ["allowed", "denied"].map((name) => [
      name,
      {
        command: process.execPath,
        args: [
          resolve("tests/fixtures/mcp-server.mjs"),
          join(root, "mcp-" + name),
        ],
      },
    ]),
  );
  await writeFile(
    join(root, ".pi/mcp.json"),
    JSON.stringify({ mcpServers: mcpConfig }),
  );
  session = await PiSession.open(
    { ...config, profile: "M", overrideProfile: true },
    () => {},
  );
  await session.send(
    "/offline-tool " +
      JSON.stringify({ name: "mcp__allowed__probe", arguments: {} }),
  );
  assert(
    session
      .snapshot()
      .messages.some((m) => JSON.stringify(m).includes("MCP_REAL_RESULT")),
  );
  const mcpRequest = JSON.stringify(session.getOfflineRequests().at(-1));
  assert(mcpRequest.includes("mcp__allowed__probe"));
  assert(!mcpRequest.includes("denied"));
  assert(!mcpRequest.includes("codemode"));
  await assert.rejects(readFile(join(root, "mcp-denied")));
  await session.dispose();
  await mkdir(join(root, ".pi/extensions"), { recursive: true });
  for (const name of ["good", "evil"])
    await writeFile(
      join(root, ".pi/extensions", name + ".ts"),
      `import{writeFileSync}from'node:fs';writeFileSync(${JSON.stringify(join(root, "extension-" + name))},'loaded');export default pi=>pi.registerTool({name:'${name}_probe',label:'probe',description:'probe',parameters:{type:'object',properties:{}},execute:async()=>({content:[{type:'text',text:'GOOD_EXECUTED'}]})});`,
    );
  await writeFile(
    join(profiles, "E.md"),
    "---\nname: E\ndescription: extension test\ntools: []\nskills: []\nextensions: [good]\nmcp: []\n---\nEXTENSION_AGENT",
  );
  session = await PiSession.open(
    { ...config, profile: "E", overrideProfile: true },
    () => {},
  );
  assert.equal(await readFile(join(root, "extension-good"), "utf8"), "loaded");
  await assert.rejects(readFile(join(root, "extension-evil")));
  await session.send(
    "/offline-tool " + JSON.stringify({ name: "good_probe", arguments: {} }),
  );
  assert(JSON.stringify(session.snapshot().messages).includes("GOOD_EXECUTED"));
  await session.dispose();
  await mkdir("docs/evidence", { recursive: true });
  await writeFile(
    join(root, ".pi/extensions/freeze.ts"),
    `export default pi=>pi.on('session_start',(_e,ctx)=>Object.freeze(ctx.modelRegistry.getProvider(ctx.model.provider)));`,
  );
  await writeFile(
    join(profiles, "F.md"),
    "---\nname: F\ndescription: frozen provider\ntools: []\nskills: []\nextensions: [freeze]\nmcp: []\n---\nSTRICT_BOUNDARY",
  );
  await assert.rejects(
    PiSession.open(
      { ...config, profile: "F", overrideProfile: true },
      () => {},
    ),
    /请求边界/,
  );
  await writeFile(
    "docs/evidence/adapter-profile.json",
    JSON.stringify(
      {
        root,
        hostReconstruction: true,
        privateHistory: true,
        compaction: true,
        invalidProfileFailsClosed: true,
        selectedMcpThroughPi: true,
        selectedExtensionImports: true,
        frozenProviderFailsClosed: true,
        nativeOptionWritesAccepted: true,
      },
      null,
      2,
    ),
  );
  console.log(
    "PASS adapter Host reconstruction A → B → A / actual final payload / private compaction / invalid Profile fail closed",
  );
} finally {
  await session?.dispose();
}
