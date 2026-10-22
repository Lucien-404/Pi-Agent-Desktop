import assert from "node:assert/strict";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createJiti } from "jiti";
const jiti = createJiti(import.meta.url, { fsCache: false });
const { sessionLease, fileFingerprint } = await jiti.import(
  "../packages/pi-adapter/lease.ts",
);
const root = await mkdtemp(join(tmpdir(), "pi-desktop-lease-"));
const file = join(root, "session.jsonl");
const release = await sessionLease(root, file);
await assert.rejects(sessionLease(root, file), /SESSION_BUSY/);
await release();
const release2 = await sessionLease(root, file);
await release2();
await writeFile(file, "first");
const before = await fileFingerprint(file);
await writeFile(file, "external writer");
assert.notEqual(await fileFingerprint(file), before);
console.log(
  "PASS single session write lease, release, external transcript fingerprint change",
);
