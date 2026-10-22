import { open, mkdir, readFile, unlink } from "node:fs/promises";
import { createHash, randomUUID } from "node:crypto";
import { resolve, join } from "node:path";

export async function sessionLease(directory: string, sessionFile: string) {
  await mkdir(directory, { recursive: true });
  const key = createHash("sha256")
    .update(
      process.platform === "win32"
        ? resolve(sessionFile).toLowerCase()
        : resolve(sessionFile),
    )
    .digest("hex");
  const path = join(directory, key + ".json");
  const token = randomUUID();
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const file = await open(path, "wx");
      await file.writeFile(
        JSON.stringify({ pid: process.pid, token, sessionFile }),
      );
      await file.sync();
      await file.close();
      return async () => {
        const current = JSON.parse(await readFile(path, "utf8")) as {
          token: string;
        };
        if (current.token === token) await unlink(path);
      };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      const current = JSON.parse(await readFile(path, "utf8")) as {
        pid: number;
      };
      try {
        process.kill(current.pid, 0);
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code === "ESRCH" && attempt === 0) {
          await unlink(path);
          continue;
        }
      }
      throw new Error("SESSION_BUSY：此 Pi 会话已有应用写入者");
    }
  }
  throw new Error("SESSION_BUSY");
}

export async function fileFingerprint(path: string): Promise<string> {
  try {
    return createHash("sha256")
      .update(await readFile(path))
      .digest("hex");
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return "missing";
    throw e;
  }
}
