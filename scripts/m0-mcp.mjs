import assert from "node:assert/strict";
import { mkdtemp, writeFile, readFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createJiti } from "jiti";
const jiti = createJiti(import.meta.url, { fsCache: false });
const { connectMcp } = await jiti.import("../packages/pi-adapter/mcp.ts");
const root = await mkdtemp(join(tmpdir(), "pi-desktop-mcp-"));
const script = join(root, "server.mjs");
await writeFile(
  script,
  `import{createInterface}from'node:readline';import{writeFileSync}from'node:fs';writeFileSync(process.argv[2],'started');const rl=createInterface({input:process.stdin});rl.on('line',line=>{const q=JSON.parse(line);if(q.id===undefined)return;let result={};if(q.method==='initialize')result={protocolVersion:'2025-11-25',serverInfo:{name:'mock',version:'1'},capabilities:{tools:{}}};if(q.method==='tools/list')result={tools:[{name:'probe',description:'Allowed MCP probe',inputSchema:{type:'object',properties:{}}}]};if(q.method==='tools/call')result={content:[{type:'text',text:'MCP_REAL_RESULT'}]};process.stdout.write(JSON.stringify({jsonrpc:'2.0',id:q.id,result})+'\\n');});`,
);
const configs = Object.fromEntries(
  ["allowed", "denied"].map((name) => [
    name,
    {
      command: process.execPath,
      args: [script, join(root, name)],
      exposure: name === "allowed" ? "direct" : "deferred",
    },
  ]),
);
const mcp = await connectMcp(configs, ["allowed"], root);
try {
  assert.equal(mcp.tools.length, 1);
  assert.equal(mcp.tools[0].name, "mcp__allowed__probe");
  const result = await mcp.tools[0].execute("call", {}, undefined);
  assert.equal(result.content[0].text, "MCP_REAL_RESULT");
  await assert.rejects(readFile(join(root, "denied")));
  assert.equal(await readFile(join(root, "allowed"), "utf8"), "started");
  await mkdir("docs/evidence", { recursive: true });
  await writeFile(
    "docs/evidence/m0-mcp.json",
    JSON.stringify(
      {
        root,
        allowedStarted: true,
        deniedStarted: false,
        directCall: true,
        indirectGatewaysRegistered: false,
      },
      null,
      2,
    ),
  );
  console.log(
    "PASS selected real MCP stdio call; denied process never starts; no deferred/search/codemode gateways",
  );
} finally {
  await mcp.close();
}
