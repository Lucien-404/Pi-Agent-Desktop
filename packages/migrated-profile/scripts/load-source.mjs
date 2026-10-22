/** Resolve jiti through Pi rather than assuming npm's hoisting layout. */
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
const requirePi = createRequire(import.meta.resolve("@earendil-works/pi-coding-agent"));
const { createJiti } = requirePi("jiti");
const jiti = createJiti(import.meta.url, { fsCache: false });
export const loadSource = (relative) => jiti(fileURLToPath(new URL(relative, import.meta.url)));
