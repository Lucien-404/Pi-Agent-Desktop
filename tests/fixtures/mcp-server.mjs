import { createInterface } from "node:readline";
import { writeFileSync } from "node:fs";
writeFileSync(process.argv[2], "started");
const lines = createInterface({ input: process.stdin });
lines.on("line", (line) => {
  const q = JSON.parse(line);
  if (q.id === undefined) return;
  let result = {};
  if (q.method === "initialize")
    result = {
      protocolVersion: "2025-11-25",
      serverInfo: { name: "mock", version: "1" },
      capabilities: { tools: {} },
    };
  if (q.method === "tools/list")
    result = {
      tools: [
        {
          name: "probe",
          description: "Allowed MCP probe",
          inputSchema: { type: "object", properties: {} },
        },
      ],
    };
  if (q.method === "tools/call")
    result = { content: [{ type: "text", text: "MCP_REAL_RESULT" }] };
  process.stdout.write(
    JSON.stringify({ jsonrpc: "2.0", id: q.id, result }) + "\n",
  );
});
