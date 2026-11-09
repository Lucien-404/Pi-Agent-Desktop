import { app, utilityProcess } from "electron";
import Database from "better-sqlite3";
import * as pty from "node-pty";
import { mkdtemp, writeFile, mkdir } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
void app.whenReady().then(async () => {
  const root =
    process.env.PI_DESKTOP_PROBE_ROOT ||
    (await mkdtemp(join(tmpdir(), "pi-desktop-m0-")));
  try {
    await mkdir(root, { recursive: true });
    await writeFile(join(root, "probe.txt"), "REAL_TOOL_RESULT");
    const db = new Database(join(root, "probe.sqlite"));
    db.exec("CREATE TABLE IF NOT EXISTS probe(value TEXT)");
    db.prepare("INSERT INTO probe VALUES (?)").run("SQLITE_OK");
    const sqlite = db.prepare("SELECT * FROM probe").all();
    db.close();
    const terminal = pty.spawn("powershell.exe", ["-NoLogo", "-NoProfile"], {
      cwd: root,
      cols: 80,
      rows: 24,
      env: process.env as Record<string, string>,
    });
    const terminalResult = await new Promise<string>((resolve, reject) => {
      let output = "";
      const timer = setTimeout(() => {
        terminal.kill();
        reject(new Error("PTY timeout"));
      }, 20000);
      terminal.onData((chunk) => {
        output += chunk;
        if (output.includes("PTY_" + "WORKED")) {
          clearTimeout(timer);
          terminal.write("exit\r");
          resolve(output);
        }
      });
      terminal.write("Write-Output ('PTY_' + 'WORKED')\r");
    });
    const agentDir = join(root, "agent");
    const child = utilityProcess.fork(
      fileURLToPath(new URL("./host.js", import.meta.url)),
      [],
      {
        stdio: "pipe",
        serviceName: "Pi SDK probe",
        env: { ...process.env, PI_CODING_AGENT_DIR: agentDir },
      },
    );
    child.stderr?.on("data", (d) => process.stderr.write(d));
    const host = await new Promise<unknown>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("Host timeout")), 40000);
      child.on("message", (message) => {
        clearTimeout(timer);
        resolve(message);
      });
      child.on("exit", (code) => {
        if (code) {
          clearTimeout(timer);
          reject(new Error(`Host exit ${code}`));
        }
      });
      child.postMessage({
        id: "probe",
        method: "probe",
        cwd: root,
        agentDir,
      });
    });
    child.kill();
    const report = {
      electron: process.versions.electron,
      node: process.versions.node,
      arch: process.arch,
      sqlite,
      pty: terminalResult.includes("PTY_WORKED"),
      host,
    };
    await writeFile(
      join(root, "m0-result.json"),
      JSON.stringify(report, null, 2),
    );
    console.log(JSON.stringify(report));
    app.exit((host as { ok: boolean }).ok ? 0 : 1);
  } catch (e) {
    console.error(e);
    app.exit(1);
  }
});
