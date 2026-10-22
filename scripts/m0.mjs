import { spawnSync } from "node:child_process";
for (const script of [
  "scripts/migrated.mjs",
  "scripts/m0-sdk.mjs",
  "scripts/m0-mcp.mjs",
  "scripts/m0-lease.mjs",
]) {
  const r = spawnSync(process.execPath, [script], {
    stdio: "inherit",
    windowsHide: true,
  });
  if (r.status !== 0) process.exit(r.status ?? 1);
}
