import { readdir, readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join } from "node:path";
const chunks = [
  "Third-party license texts from the exact installed dependency graph.\nGenerated from package-lock.json installation; package metadata retains authorship.\n",
];
const visited = new Set();
async function packageAt(path) {
  if (visited.has(path) || !existsSync(join(path, "package.json"))) return;
  visited.add(path);
  const p = JSON.parse(await readFile(join(path, "package.json"), "utf8"));
  const files = (await readdir(path)).filter((f) =>
    /^(?:licen[cs]e|copying|notice)(?:[.-].*)?$/i.test(f),
  );
  for (const file of files) {
    try {
      const text = await readFile(join(path, file), "utf8");
      chunks.push(
        `\n${"=".repeat(70)}\n${p.name}@${p.version} — ${file}\n${text}\n`,
      );
    } catch {
      /* license directories are not text files */
    }
  }
  if (existsSync(join(path, "node_modules")))
    await modulesAt(join(path, "node_modules"));
}
async function modulesAt(path) {
  for (const e of await readdir(path, { withFileTypes: true })) {
    if (!e.isDirectory() || e.name.startsWith(".")) continue;
    if (e.name.startsWith("@")) {
      for (const sub of await readdir(join(path, e.name), {
        withFileTypes: true,
      }))
        if (sub.isDirectory()) await packageAt(join(path, e.name, sub.name));
    } else await packageAt(join(path, e.name));
  }
}
await modulesAt("node_modules");
await writeFile("THIRD_PARTY_LICENSES.txt", chunks.join("\n"));
console.log(`Preserved license texts from ${visited.size} installed packages`);
