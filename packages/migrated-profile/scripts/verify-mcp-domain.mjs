/** Three-domain regressions using real TypeScript source through the portable jiti loader. */
import { loadSource } from "./load-source.mjs";
const {
  ExtensionManager,
  buildToolDomainIndex,
  resolveToolDomains,
  extensionIdCandidatesFromPath,
} = loadSource("../src/extension-manager.ts");
const { ToolManager } = loadSource("../src/tool-manager.ts");

const MCP = "C:/Users/x/.pi/agent/npm/node_modules/pi-mcp-adapter/index.ts";

const ALL_TOOLS = [
  // builtin (never part of a third-party domain)
  { name: "read", sourceInfo: { source: "builtin", path: "<builtin:read>" } },
  { name: "bash", sourceInfo: { source: "builtin", path: "<builtin:bash>" } },

  // --- MCP domain: pi-mcp-adapter tooling -------------------------------
  // infra (gateway + batch script)
  { name: "mcp", sourceInfo: { source: "extension", path: MCP } },
  { name: "mcpScript", sourceInfo: { source: "extension", path: MCP } },
  // ida-pro-mcp direct tools, "server" prefix mode (default)
  { name: "ida-pro-mcp_get_function_by_name", sourceInfo: { source: "extension", path: MCP } },
  { name: "ida-pro-mcp_lookup_funcs", sourceInfo: { source: "extension", path: MCP } },
  // ida-pro-mcp direct tool, "short" prefix mode (ida-pro-mcp → ida-pro)
  { name: "ida-pro_lookup_funcs", sourceInfo: { source: "extension", path: MCP } },
  // namespace proxy for ida-pro-mcp
  { name: "mcp__ida_pro_mcp", sourceInfo: { source: "extension", path: MCP } },
  // a server that is NOT configured → attributeless, must never leak
  { name: "searxng_web_search", sourceInfo: { source: "extension", path: MCP } },

  // --- Extension domain: three install styles ---------------------------
  // (1) copied into ~/.pi/agent/extensions/<pkg>/index.ts
  { name: "myext_do_thing", sourceInfo: { source: "extension", path: "C:/Users/x/.pi/agent/extensions/my-extension/index.ts" } },
  // (2) copied extension with src/ entry
  { name: "other_scan_url", sourceInfo: { source: "extension", path: "C:/Users/x/.pi/agent/extensions/other-ext/src/index.ts" } },
  // (3) `pi install D:\...` local package
  { name: "pi-agent_init", sourceInfo: { source: "extension", path: "D:/pi-agent/pi-agent/pi-agent/index.ts" } },
  // npm scoped package
  { name: "acme_tool", sourceInfo: { source: "extension", path: "C:/Users/x/.pi/agent/npm/node_modules/@acme/tools/dist/index.js" } },
  // single-file extension
  { name: "single_tool", sourceInfo: { source: "extension", path: "C:/Users/x/.pi/agent/extensions/single.ts" } },
];

const SERVER_NAMES = ["ida-pro-mcp"]; // deterministic stand-in for mcp.json
const INDEX = buildToolDomainIndex(ALL_TOOLS, SERVER_NAMES);

const failures = [];
let passed = 0;

function expect(label, actual, expected) {
  const a = [...actual].sort().join("|");
  const e = [...expected].sort().join("|");
  const ok = a === e;
  if (ok) passed++;
  else failures.push(label);
  console.log(`${ok ? "PASS" : "FAIL"} ${label}${ok ? "" : `\n     got:      [${a}]\n     expected: [${e}]`}`);
}

function run(label, profile) {
  const { extension, mcp } = resolveToolDomains(profile, INDEX);
  console.log(`\n=== ${label} ===`);
  console.log("extensions:", extension.join(", ") || "(none)");
  console.log("mcp:       ", mcp.join(", ") || "(none)");
  return { extension, mcp };
}

const IDA_DIRECT = [
  "ida-pro-mcp_get_function_by_name",
  "ida-pro-mcp_lookup_funcs",
  "ida-pro_lookup_funcs",
  "mcp__ida_pro_mcp",
];
const ALL_EXT = ["myext_do_thing", "other_scan_url", "pi-agent_init", "acme_tool", "single_tool"];
const ALL_MCP = ["mcp", "mcpScript", ...IDA_DIRECT, "searxng_web_search"];

// Desktop policy: missing fields are unrestricted; explicit [] still denies.
{
  const r = run("absent extensions + absent mcp (unrestricted)", {});
  expect("all mcp tools", r.mcp, ALL_MCP);
  expect("all extension tools", r.extension, ALL_EXT);
}

// 2) Explicit empty list ⇒ also nothing.
{
  const r = run("extensions: [] + mcp: []", { extensions: [], mcp: [] });
  expect("no mcp tools", r.mcp, []);
  expect("no extension tools", r.extension, []);
}

// 3) extensions: ["*"] ⇒ every extension tool, still no MCP.
{
  const r = run('extensions: ["*"] (wildcard)', { extensions: ["*"], mcp: [] });
  expect("all ext", r.extension, ALL_EXT);
  expect("no mcp", r.mcp, []);
}

// 4) mcp: ["*"] ⇒ every MCP tool, still no extensions.
{
  const r = run('mcp: ["*"] (wildcard)', { mcp: ["*"], extensions: [] });
  expect("all mcp", r.mcp, ALL_MCP);
  expect("no ext", r.extension, []);
}

// 5) mcp: [ida-pro-mcp] ⇒ only that server (all prefix modes) + infra,
//    unattributable adapter tools are dropped.
{
  const r = run("mcp: [ida-pro-mcp] (all prefix modes)", { mcp: ["ida-pro-mcp"], extensions: [] });
  expect("ida only, unscoped gateway disabled", r.mcp, IDA_DIRECT);
  expect("no ext", r.extension, []);
}

// 6) Registering an extension enables exactly its tools (auto-activation).
{
  const r = run("extensions: [my-extension]", { extensions: ["my-extension"] });
  expect("only my-extension", r.extension, ["myext_do_thing"]);
}

// 7) Local package install (`pi install D:\pi-agent\pi-agent\pi-agent`).
{
  const r = run("extensions: [pi-agent] (local package install)", { extensions: ["pi-agent"] });
  expect("pi-agent tools", r.extension, ["pi-agent_init"]);
}

// 8) Scoped npm package: full id and bare-name alias both match.
{
  const full = run("extensions: [@acme/tools]", { extensions: ["@acme/tools"] });
  expect("scoped id matches", full.extension, ["acme_tool"]);
  const bare = run("extensions: [tools] (bare alias)", { extensions: ["tools"] });
  expect("bare alias matches", bare.extension, ["acme_tool"]);
}

// 9) src/ entry id resolution + single-file extension.
{
  const r = run("extensions: [other-ext] (src entry) + [single]", {
    extensions: ["other-ext", "single"],
  });
  expect("src entry + single-file", r.extension, ["other_scan_url", "single_tool"]);
}

// 10) Both domains together.
{
  const r = run("mcp: [ida-pro-mcp] + extensions: [my-extension]", {
    mcp: ["ida-pro-mcp"],
    extensions: ["my-extension"],
  });
  expect("ida ok", r.mcp, IDA_DIRECT);
  expect("myext ok", r.extension, ["myext_do_thing"]);
}

// 11) Wildcard means unrestricted and re-enables every registered domain tool,
//     regardless of restrictions left by the previously active profile.
{
  const r = run('mcp/extensions: ["*"] (full resurrection)', {
    mcp: ["*"],
    extensions: ["*"],
  });
  expect("wildcard restores all mcp", r.mcp, ALL_MCP);
  expect("wildcard restores all ext", r.extension, ALL_EXT);
}

// 12) Path → id candidates (install-style coverage).
{
  expect("extensions/my-ext/index.ts", extensionIdCandidatesFromPath("C:/u/.pi/agent/extensions/my-ext/index.ts"), ["my-ext"]);
  expect("extensions/other-ext/src/index.ts", extensionIdCandidatesFromPath("C:/u/.pi/agent/extensions/other-ext/src/index.ts"), ["other-ext"]);
  expect("local package index.ts", extensionIdCandidatesFromPath("D:/pi-agent/pi-agent/pi-agent/index.ts"), ["pi-agent"]);
  expect("scoped npm dist/index.js", extensionIdCandidatesFromPath("C:/u/.pi/agent/npm/node_modules/@acme/tools/dist/index.js"), ["tools", "@acme/tools"]);
  expect("single-file extension", extensionIdCandidatesFromPath("C:/u/.pi/agent/extensions/single.ts"), ["single"]);
  expect("builtin synthetic path", extensionIdCandidatesFromPath("<builtin:read>"), []);
}

// 13) Capability gates follow strict-default and wildcard semantics, and the
//     combined setter emits one internally consistent event per transition.
{
  const eventStates = [];
  const manager = new ExtensionManager({
    events: {
      emit: (_name, data) => {
        const extState = data.extensions === null ? "*" : data.extensions.join(",");
        const mcpState = data.mcp === null ? "*" : data.mcp.join(",");
        eventStates.push(`${extState}|${mcpState}`);
      },
    },
  });

  manager.setDomainsAllowed([], []);
  expect(
    "empty allowlists disable both gates",
    [manager.isExtensionActive("red-kit"), manager.isMcpServerActive("ida")],
    [false, false],
  );

  manager.setDomainsAllowed(["*"], ["*"]);
  expect(
    "wildcards make both gates unrestricted",
    [manager.isExtensionActive("red-kit"), manager.isMcpServerActive("ida")],
    [true, true],
  );

  manager.setDomainsAllowed(null, null);
  expect("one atomic event per transition", eventStates, ["|", "*|*", "*|*"]);
}

// 14) An explicitly empty pre-profile tool snapshot must restore to no tools,
//     not fall back to activating everything.
{
  let restored = ["sentinel"];
  const manager = new ToolManager({
    getAllTools: () => ALL_TOOLS,
    setActiveTools: (names) => {
      restored = [...names];
    },
  });
  manager.restoreOriginal([]);
  expect("empty original tool snapshot restored exactly", restored, []);
}

console.log(
  `\n${failures.length === 0 ? `ALL PASSED (${passed})` : `FAILED: ${failures.join(", ")}`}`,
);
process.exit(failures.length === 0 ? 0 : 1);
