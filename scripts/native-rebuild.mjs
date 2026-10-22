import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
const electron = JSON.parse(
  readFileSync(
    new URL("../node_modules/electron/package.json", import.meta.url),
    "utf8",
  ),
).version;
const installed = spawnSync(
  process.execPath,
  ["node_modules/electron/install.js"],
  { stdio: "inherit", windowsHide: true },
);
if (installed.status !== 0) process.exit(installed.status ?? 1);
// node-pty's Windows N-API prebuild was verified in M0; rebuild only SQLite.
const result = spawnSync(
  process.execPath,
  [
    "node_modules/@electron/rebuild/lib/cli.js",
    "--force",
    "--only",
    "better-sqlite3",
    "--version",
    electron,
  ],
  { stdio: "inherit", windowsHide: true },
);
if (result.status !== 0) process.exit(result.status ?? 1);
