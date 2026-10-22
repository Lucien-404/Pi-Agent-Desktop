import { spawnSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
const home = mkdtempSync(join(tmpdir(), "pi-desktop-migration-home-"));
for (const file of [
  "verify-mcp-domain",
  "verify-prompt-filter",
  "verify-isolation",
  "verify-sdk",
]) {
  const result = spawnSync(
    process.execPath,
    [`packages/migrated-profile/scripts/${file}.mjs`],
    {
      stdio: "inherit",
      windowsHide: true,
      env: {
        ...process.env,
        HOME: home,
        USERPROFILE: home,
        PI_CODING_AGENT_DIR: join(home, "agent"),
      },
    },
  );
  if (result.status !== 0) process.exit(result.status ?? 1);
}
