import { spawn } from "node:child_process";
import {
  mkdtemp,
  readFile,
  writeFile,
  mkdir,
  readdir,
  stat,
  copyFile,
} from "node:fs/promises";
import { existsSync, createReadStream } from "node:fs";
import { createHash } from "node:crypto";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import assert from "node:assert/strict";
const root = await mkdtemp(join(tmpdir(), "Pi 安装与卸载 验证 ")),
  install = join(root, "应用 路径"),
  installer = resolve(
    `release/Pi Agent Desktop Setup ${JSON.parse(await readFile("package.json", "utf8")).version}.exe`,
  );
async function digest(path) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest("hex");
}
const installerSha256 = await digest(installer);
async function run(file, args, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(file, args, {
      windowsHide: true,
      stdio: "pipe",
      ...options,
    });
    let log = "";
    child.stdout.on("data", (d) => (log += d));
    child.stderr.on("data", (d) => (log += d));
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error("Timeout " + file + "\n" + log));
    }, 240000);
    child.on("error", reject);
    child.on("exit", (code) => {
      clearTimeout(timer);
      if (code !== 0) reject(new Error(`${file}: ${code}\n${log}`));
      else resolve(log);
    });
  });
}
const preflight = JSON.parse(
  await run("powershell.exe", [
    "-NoProfile",
    "-NonInteractive",
    "-Command",
    "$elevated=([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator); $entries=@(Get-ItemProperty 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*','HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*','HKLM:\\Software\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*' -ErrorAction SilentlyContinue | Where-Object { $_.DisplayName -like 'Pi Agent Desktop*' }); @{elevated=$elevated;existingInstalls=$entries.Count}|ConvertTo-Json -Compress",
  ]),
);
assert.equal(
  preflight.existingInstalls,
  0,
  "Refuse to replace an existing user installation",
);
assert.equal(
  preflight.elevated,
  false,
  "Installer evidence requires a non-elevated token",
);
const exe = join(install, "Pi Agent Desktop.exe");
let integration,
  uninstalled = false;
try {
  await run(installer, ["/S", "/currentuser", "/D=" + install], {
    windowsVerbatimArguments: true,
  });
  assert(existsSync(exe));
  for (const file of [
    "main/index.js",
    "main/host.js",
    "preload/index.cjs",
    "renderer/index.html",
  ])
    assert.equal(
      await digest(join(install, "resources/app/out", file)),
      await digest(join("out", file)),
      "installed build matches current source: " + file,
    );
  const runtimeLog = await run(process.execPath, [
    "scripts/package-smoke.mjs",
    exe,
  ]);
  console.log(runtimeLog);
  const integrationLog = await run(
    process.execPath,
    ["scripts/integration.mjs"],
    { env: { ...process.env, PI_DESKTOP_EXE: exe } },
  );
  console.log(integrationLog);
  console.log(
    await run(process.execPath, ["scripts/profile-recovery.mjs"], {
      env: { ...process.env, PI_DESKTOP_EXE: exe },
    }),
  );
  console.log(
    await run(process.execPath, ["scripts/e2e.mjs"], {
      env: { ...process.env, PI_DESKTOP_EXE: exe },
    }),
  );
  integration = JSON.parse(
    await readFile("docs/evidence/installed-integration.json", "utf8"),
  );
} finally {
  const uninstaller =
    existsSync(install) &&
    (await readdir(install)).find((name) => /^Uninstall.*\.exe$/i.test(name));
  if (uninstaller) {
    // Match builder's own update/uninstall flow: run an external copy with
    // _?= last. This waits for the real process and keeps the uninstaller out
    // of the installation path checked by NSIS's running-process detector.
    const externalUninstaller = join(root, "uninstall-test.exe");
    await copyFile(join(install, uninstaller), externalUninstaller);
    await run(externalUninstaller, ["/S", "/currentuser", "_?=" + install], {
      windowsVerbatimArguments: true,
    });
    for (let i = 0; i < 100 && existsSync(exe); i++)
      await new Promise((r) => setTimeout(r, 100));
    assert(!existsSync(exe), "uninstaller removed executable");
    uninstalled = true;
  }
}
assert(uninstalled, "uninstaller must complete");
assert(
  (await stat(integration.root)).isDirectory(),
  "user project/test data preserved",
);
await mkdir("docs/evidence", { recursive: true });
await writeFile(
  "docs/evidence/installer.json",
  JSON.stringify(
    {
      root,
      installer,
      installerSha256,
      installedBundlesMatch: true,
      install,
      nonElevated: !preflight.elevated,
      existingInstallCount: preflight.existingInstalls,
      installSucceeded: true,
      packagedRuntime: true,
      installedIntegration: true,
      installedProfileRecovery: true,
      installedUI: true,
      uninstallSucceeded: true,
      dataRetained: true,
    },
    null,
    2,
  ),
);
console.log(
  "PASS non-admin NSIS install / Chinese+space path / installed real SDK+SQLite+PTY+workflow / uninstall retains data",
);
