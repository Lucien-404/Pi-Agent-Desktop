// Render the official pi.dev vector locally; no remote assets are used at runtime.
import { _electron as electron } from "playwright";
import { mkdtemp, readFile, writeFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const root = await mkdtemp(join(tmpdir(), "pi-icon-"));
const entry = join(root, "main.cjs");
await writeFile(
  entry,
  `const {app,BrowserWindow}=require('electron');
app.setPath('userData',${JSON.stringify(root)});
app.whenReady().then(()=>{const w=new BrowserWindow({width:512,height:512,show:false,frame:false,transparent:true,webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false}});w.loadURL('about:blank');});`,
);
const app = await electron.launch({ args: [entry] });
try {
  const page = await app.firstWindow();
  const source = (await readFile("public/pi.svg", "utf8"))
    .replace(/<style>[\s\S]*?<\/style>/, "")
    .replaceAll('class="mark"', 'fill="#fffaf3"');
  const artwork = `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512"><rect width="512" height="512" rx="112" fill="#d95825"/><g transform="translate(96 96) scale(.57142857)">${source.replace(/<\/?svg[^>]*>/g, "")}</g></svg>`;
  await page.goto(
    "data:text/html;charset=utf-8," +
      encodeURIComponent(
        `<style>body{margin:0;background:transparent}svg{display:block}</style>${artwork}`,
      ),
  );
  await page
    .locator("svg")
    .screenshot({ path: "public/pi-app.png", omitBackground: true });
  const sizes = [16, 32, 48, 64, 128, 256];
  const images = await app.evaluate(
    ({ nativeImage }, { path, sizes }) =>
      sizes.map((size) =>
        nativeImage
          .createFromPath(path)
          .resize({ width: size, height: size })
          .toPNG()
          .toString("base64"),
      ),
    { path: resolve("public/pi-app.png"), sizes },
  );
  const header = Buffer.alloc(6 + 16 * sizes.length);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(sizes.length, 4);
  let offset = header.length;
  const buffers = images.map((base64, i) => {
    const png = Buffer.from(base64, "base64"),
      start = 6 + i * 16;
    header[start] = sizes[i] === 256 ? 0 : sizes[i];
    header[start + 1] = header[start];
    header.writeUInt16LE(1, start + 4);
    header.writeUInt16LE(32, start + 6);
    header.writeUInt32LE(png.length, start + 8);
    header.writeUInt32LE(offset, start + 12);
    offset += png.length;
    return png;
  });
  await mkdir("build", { recursive: true });
  await writeFile("build/icon.ico", Buffer.concat([header, ...buffers]));
  console.log("Generated app PNG and six-size ICO from public/pi.svg");
} finally {
  await app.close();
}
