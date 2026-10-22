/**
 * Entry-point shim.
 *
 * Pi derives the on-screen extension name from the directory containing the
 * entry file. Pointing the manifest at this root-level file (instead of
 * `src/index.ts`) makes Pi show "pi-agent-profile" instead of "src".
 * The real implementation lives in `src/`.
 */
export { default } from "./src/index";
