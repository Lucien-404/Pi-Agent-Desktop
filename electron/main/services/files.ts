import {
  realpath,
  stat,
  readFile,
  readdir,
  writeFile,
  rename,
  unlink,
  mkdir,
  lstat,
} from "node:fs/promises";
import { existsSync, watch, type FSWatcher } from "node:fs";
import {
  resolve,
  relative,
  isAbsolute,
  dirname,
  join,
  extname,
  basename,
} from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import {
  AppError,
  type FileData,
  type FileItem,
} from "../../../packages/contracts";
export const hash = (data: Uint8Array | string) =>
  createHash("sha256").update(data).digest("hex");
const statusCache = new Map<
  string,
  { time: number; status: Record<string, string> }
>();
async function gitStatuses(root: string) {
  const cached = statusCache.get(root);
  if (cached && Date.now() - cached.time < 200) return cached.status;
  const status: Record<string, string> = {};
  try {
    const result = await promisify(execFile)(
      "git",
      ["-C", root, "status", "--porcelain=v1", "-z", "--ignored=matching"],
      {
        windowsHide: true,
        timeout: 10000,
        maxBuffer: 4 * 1024 * 1024,
        env: Object.fromEntries(
          Object.entries(process.env).filter(
            ([key]) => !key.startsWith("GIT_"),
          ),
        ),
      },
    );
    const parts = result.stdout.split("\0");
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      if (part.length < 4) continue;
      status[part.slice(3).replace(/\/$/, "")] = part.slice(0, 2).trim();
      if (part[0] === "R" || part[0] === "C") i++;
    }
  } catch {
    /* File browsing works without Git. */
  }
  statusCache.set(root, { time: Date.now(), status });
  return status;
}
export async function safePath(root: string, input: string) {
  if (isAbsolute(input) || input.includes("\0"))
    throw new AppError("CAPABILITY_DENIED", "请使用项目内相对路径");
  const base = await realpath(root),
    path = resolve(base, input),
    rel = relative(base, path);
  if (
    rel === ".." ||
    rel.startsWith("..\\") ||
    rel.startsWith("../") ||
    isAbsolute(rel)
  )
    throw new AppError("CAPABILITY_DENIED", "路径超出项目目录");
  let probe = path;
  while (!existsSync(probe) && probe !== base) probe = dirname(probe);
  const resolved = await realpath(probe);
  const resolvedRel = relative(base, resolved);
  if (
    resolvedRel === ".." ||
    resolvedRel.startsWith("..\\") ||
    resolvedRel.startsWith("../") ||
    isAbsolute(resolvedRel)
  )
    throw new AppError(
      "CAPABILITY_DENIED",
      "链接目标位于项目外，请单独添加目标为项目",
    );
  return path;
}
function validName(name: string) {
  if (
    !name ||
    name === "." ||
    name === ".." ||
    /[<>:"/\\|?*\x00-\x1f]/.test(name) ||
    /[. ]$/.test(name) ||
    /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(name)
  )
    throw new AppError(
      "INVALID_NAME",
      "名称不能包含路径、Windows 保留字符或保留名称",
    );
}
async function mutablePath(root: string, path: string) {
  const absolute = await safePath(root, path);
  const rel = relative(await realpath(root), absolute);
  if (!rel || rel.split(/[\\/]/).some((part) => part.toLowerCase() === ".git"))
    throw new AppError(
      "CAPABILITY_DENIED",
      "不能修改项目根目录或 Git 内部文件",
    );
  return absolute;
}
export async function createProjectEntry(
  root: string,
  parent: string,
  name: string,
  directory: boolean,
) {
  validName(name);
  const folder = await safePath(root, parent);
  if (!(await stat(folder)).isDirectory()) throw new Error("目标不是文件夹");
  const target = await mutablePath(root, relative(root, join(folder, name)));
  if (directory) await mkdir(target);
  else await writeFile(target, "", { flag: "wx" });
  statusCache.delete(root);
  return { path: relative(root, target), directory };
}
export async function renameProjectEntry(
  root: string,
  path: string,
  name: string,
) {
  validName(name);
  const source = await mutablePath(root, path);
  const target = await mutablePath(
    root,
    relative(root, join(dirname(source), name)),
  );
  if (basename(source) === name) return { path: relative(root, source) };
  const info = await lstat(source);
  if (existsSync(target) && source.toLowerCase() !== target.toLowerCase())
    throw new AppError("FILE_EXISTS", "目标名称已存在，请换一个名称");
  // .NET Move has no overwrite mode. Unlike fs.rename, a racing destination
  // cannot replace a file on Windows. Paths travel as environment values.
  await promisify(execFile)(
    "powershell.exe",
    [
      "-NoLogo",
      "-NoProfile",
      "-NonInteractive",
      "-Command",
      info.isDirectory()
        ? "[System.IO.Directory]::Move($env:PI_DESKTOP_MOVE_SOURCE, $env:PI_DESKTOP_MOVE_TARGET)"
        : "[System.IO.File]::Move($env:PI_DESKTOP_MOVE_SOURCE, $env:PI_DESKTOP_MOVE_TARGET)",
    ],
    {
      windowsHide: true,
      timeout: 10000,
      env: {
        ...process.env,
        PI_DESKTOP_MOVE_SOURCE: source,
        PI_DESKTOP_MOVE_TARGET: target,
      },
    },
  );
  statusCache.delete(root);
  return { path: relative(root, target) };
}
export async function listFiles(
  root: string,
  path: string,
): Promise<FileItem[]> {
  const dir = await safePath(root, path);
  const items = await readdir(dir, { withFileTypes: true });
  const statuses = await gitStatuses(root);
  return items
    .map((e) => ({
      name: e.name,
      path: relative(root, join(dir, e.name)),
      directory: e.isDirectory(),
      link: e.isSymbolicLink(),
      status: statuses[relative(root, join(dir, e.name)).replace(/\\/g, "/")],
    }))
    .sort(
      (a, b) =>
        Number(b.directory) - Number(a.directory) ||
        a.name.localeCompare(b.name),
    );
}
export async function readProjectFile(
  root: string,
  path: string,
): Promise<FileData> {
  const absolute = await safePath(root, path);
  const info = await stat(absolute);
  if (!info.isFile()) throw new Error("不是普通文件");
  if (info.size > 2 * 1024 * 1024)
    return {
      path,
      content: "文件超过 2 MB，只读，请在外部编辑器打开。",
      size: info.size,
      version: `large-${info.mtimeMs}`,
      bom: false,
      eol: "LF",
      readonly: true,
      kind: "binary",
    };
  const bytes = await readFile(absolute);
  const version = hash(bytes);
  const ext = extname(path).toLowerCase();
  if ([".png", ".jpg", ".jpeg", ".gif", ".webp", ".bmp"].includes(ext))
    return {
      path,
      version,
      size: bytes.length,
      content: "",
      bom: false,
      eol: "LF",
      readonly: true,
      kind: "image",
      image: `data:image/${ext.slice(1) === "jpg" ? "jpeg" : ext.slice(1)};base64,${bytes.toString("base64")}`,
    };
  const bom = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf;
  let content: string;
  try {
    content = new TextDecoder("utf-8", { fatal: true }).decode(
      bom ? bytes.subarray(3) : bytes,
    );
  } catch {
    return {
      path,
      version,
      size: bytes.length,
      content: "编码无法可靠识别，只读。",
      bom: false,
      eol: "LF",
      readonly: true,
      kind: "binary",
    };
  }
  const binary = bytes.includes(0);
  return {
    path,
    version,
    content: binary ? "二进制文件，只读。" : content,
    bom,
    eol: content.includes("\r\n") ? "CRLF" : "LF",
    readonly: binary,
    kind: binary ? "binary" : "text",
    size: bytes.length,
  };
}
export async function saveProjectFile(
  root: string,
  path: string,
  content: string,
  version: string,
  bom: boolean,
) {
  const absolute = await safePath(root, path);
  const bytes = Buffer.from((bom ? "\uFEFF" : "") + content);
  if (bytes.length > 2 * 1024 * 1024)
    throw new AppError("FILE_TOO_LARGE", "文件超过 2 MB，草稿已保留。");
  const before = await readFile(absolute);
  if (hash(before) !== version)
    throw new AppError(
      "FILE_CHANGED",
      "文件已被外部修改。请比较磁盘内容，保存草稿后重新加载。",
    );
  const temporary = join(dirname(absolute), `.pi-desktop-${randomUUID()}.tmp`);
  try {
    await writeFile(temporary, bytes, {
      flag: "wx",
      mode: (await stat(absolute)).mode,
    });
    if (hash(await readFile(absolute)) !== version)
      throw new AppError("FILE_CHANGED", "保存前检测到外部修改，未覆盖磁盘");
    await rename(temporary, absolute);
  } finally {
    await unlink(temporary).catch(() => {});
  }
  const data = await readProjectFile(root, path);
  if (data.version !== hash(bytes))
    throw new AppError(
      "FILE_CHANGED",
      "保存后检测到文件再次变化，请比较磁盘内容。",
    );
  return data;
}
export class FileWatchers {
  private watchers = new Map<string, FSWatcher>();
  ensure(id: string, path: string, onChange: (filename: string) => void) {
    if (this.watchers.has(id)) return;
    const pending = new Set<string>();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const watcher = watch(path, { recursive: true }, (_e, name) => {
      if (!name || name.startsWith(".git")) return;
      pending.add(String(name));
      clearTimeout(timer);
      timer = setTimeout(() => {
        for (const p of pending) onChange(p);
        pending.clear();
      }, 150);
    });
    watcher.on("error", () => {});
    this.watchers.set(id, watcher);
  }
  close() {
    for (const w of this.watchers.values()) w.close();
    this.watchers.clear();
  }
  remove(id: string) {
    this.watchers.get(id)?.close();
    this.watchers.delete(id);
  }
}
