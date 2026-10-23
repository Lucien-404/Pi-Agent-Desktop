/**
 * Regression tests for the capability-consistent prompt filter.
 * Run: npm run test:prompt-filter
 *
 * Loads the real TS source via pi-coding-agent's bundled jiti — no build step.
 */
import { loadSource } from "./load-source.mjs";
const { buildAnchorIndex, filterForeignPrompt, filterPayloadSystemPrompt, mergePrecedingInjections, registrationSnapshot, splitBlocks } =
  loadSource("../src/prompt-filter.ts");

const ext = (path) => ({ source: "extension", path });
const PI_AGENT = "D:/pi-agent/pi-agent/pi-agent/index.ts";
const RED_KIT = "C:/u/.pi/agent/extensions/red-kit/index.ts";

const ALL = [
  { name: "read", sourceInfo: { source: "builtin", path: "<builtin:read>" } },
  { name: "bash", sourceInfo: { source: "builtin", path: "<builtin:bash>" } },
  { name: "write", sourceInfo: { source: "builtin", path: "<builtin:write>" } },
  ...["init", "add_hint", "read_graph", "explore_parallel", "reason"].map((name) => ({
    name,
    sourceInfo: ext(PI_AGENT),
  })),
  { name: "jsxp_probe", sourceInfo: ext(RED_KIT) },
  { name: "jsxp_save_exp", sourceInfo: ext(RED_KIT) },
];
const CMDS = [
  { name: "status", source: "extension", sourceInfo: { path: PI_AGENT } },
  { name: "hint", source: "extension", sourceInfo: { path: PI_AGENT } },
];

const ABSENT_EXT = registrationSnapshot({});
const NO_EXT = registrationSnapshot({ extensions: [], mcp: [] });
const WITH_PI_AGENT = registrationSnapshot({ extensions: ["pi-agent"], mcp: [] });
const WILD = registrationSnapshot({ extensions: ["*"], mcp: ["*"] });

const ST_TAIL =
  "\n## ST 图状态（黑板）\n领域: pentest\n\n使用 explore_parallel 调查意图。\n" +
  "\n## 运行配置（config.toml，由扩展自动注入）\n- SSH 目标: kali@192.168.50.5:22\n";
const REDKIT_TAIL = "\n\n【JS 逆向作战指令】\n调用 jsxp_save_exp 沉淀经验\n";
const GENERIC_TAIL = "\n\n## 随手笔记\n记得多喝热水。\n";

const failures = [];
let passed = 0;
function expect(label, cond, extra = "") {
  if (cond) passed++;
  else failures.push(label);
  console.log(`${cond ? "PASS" : "FAIL"} ${label}${cond ? "" : `  ${extra}`}`);
}

function anchorFor(activeNames) {
  return buildAnchorIndex(ALL, CMDS, new Set(activeNames));
}

// 1) splitBlocks is lossless.
{
  const blocks = splitBlocks(ST_TAIL + REDKIT_TAIL + GENERIC_TAIL);
  expect("splitBlocks lossless", blocks.join("") === ST_TAIL + REDKIT_TAIL + GENERIC_TAIL);
}

// 2) Profile registers nothing ⇒ every foreign block is dropped.
{
  const anchors = anchorFor(["read", "bash"]);
  const out = filterForeignPrompt(ST_TAIL + REDKIT_TAIL + GENERIC_TAIL, anchors, NO_EXT);
  expect("no-extension: ST dropped", !out.includes("ST 图状态"));
  expect("no-extension: config dropped (inherits)", !out.includes("运行配置"));
  expect("no-extension: red-kit dropped", !out.includes("jsxp_save_exp"));
  expect("no-extension: generic dropped", !out.includes("随手笔记"));
  expect("no-extension: result empty", out.trim() === "");
}

// 3) pi-agent registered (tools active) ⇒ its blocks (incl. unanchored config) kept;
//    red-kit still unregistered ⇒ dropped and the trailing unanchored block
//    inherits that verdict.
{
  const active = ["read", "bash", "init", "add_hint", "read_graph", "explore_parallel", "reason"];
  const anchors = anchorFor(active);
  const out = filterForeignPrompt(ST_TAIL + REDKIT_TAIL + GENERIC_TAIL, anchors, WITH_PI_AGENT);
  expect("pi-agent registered: ST kept", out.includes("ST 图状态"));
  expect("pi-agent registered: unattributed new config section does not inherit permission", !out.includes("运行配置"));
  expect("pi-agent registered: red-kit dropped", !out.includes("jsxp_save_exp"));
  expect("pi-agent registered: trailing generic inherits drop", !out.includes("随手笔记"));
}

// 3b) A lone unanchored block falls back to the profile's third-party posture.
{
  const out = filterForeignPrompt(GENERIC_TAIL, anchorFor(["read", "bash"]), WITH_PI_AGENT);
  expect("unanchored + extension registered ⇒ fail closed", out.trim() === "");
  const dropped = filterForeignPrompt(GENERIC_TAIL, anchorFor(["read", "bash"]), NO_EXT);
  expect("unanchored + no extension ⇒ dropped", dropped.trim() === "");
}

// 4) pi-agent registered but its tools inactive ⇒ block dropped (cannot mention
//    tools the agent cannot call).
{
  const anchors = anchorFor(["read", "bash"]);
  const out = filterForeignPrompt(ST_TAIL, anchors, WITH_PI_AGENT);
  expect("inactive tools ⇒ ST dropped", !out.includes("ST 图状态"));
}

// 5) Wildcard registration ⇒ nothing dropped.
{
  const active = ALL.map((t) => t.name);
  const anchors = anchorFor(active);
  const tail = ST_TAIL + REDKIT_TAIL + GENERIC_TAIL;
  const out = filterForeignPrompt(tail, anchors, WILD);
  expect("wildcard: lossless", out === tail);
}

// 6) Ordinary prose words that happen to be tool names do not trigger drops.
{
  const anchors = anchorFor(["read", "bash"]);
  const prose = "\n\n## 建议\n请先 reason 清楚，再 read 文件，并 explore 目录。\n";
  const out = filterForeignPrompt(prose, anchors, registrationSnapshot({ extensions: ["pi-agent"], mcp: [] }));
  expect("prose not misattributed with explicit ownership", filterForeignPrompt(prose, anchors, WITH_PI_AGENT, true) === prose);
}

// 6b) Non-distinctive names DO count when used as a capability.
{
  const inactive = anchorFor(["read", "bash"]);
  const registered = registrationSnapshot({ extensions: ["pi-agent"], mcp: [] });
  const noExt = registrationSnapshot({ extensions: [], mcp: [] });

  const initBlock = "\n\n## ST 项目状态（黑板）\n1. 调用 init 工具初始化项目。\n";
  expect(
    "init-only block dropped when pi-agent unregistered",
    filterForeignPrompt(initBlock, inactive, noExt).trim() === "",
  );
  expect(
    "init-only block dropped when tool inactive",
    filterForeignPrompt(initBlock, inactive, registered).trim() === "",
  );

  const active = anchorFor(["read", "bash", "init"]);
  expect(
    "init-only block kept when registered + active",
    filterForeignPrompt(initBlock, active, registered) === initBlock,
  );

  const reasonUse = "\n\n使用 reason 评估图状态。\n";
  expect(
    "调用/使用 + reason counts as reference",
    filterForeignPrompt(reasonUse, inactive, registered).trim() === "",
  );

  const backtick = "\n\n请执行 `init` 。\n";
  expect(
    "backticked init counts as reference",
    filterForeignPrompt(backtick, inactive, registered).trim() === "",
  );

  const english = "\n\nCall init to bootstrap, then use init tool.\n";
  expect(
    "english 'call init' / 'init tool' counts",
    filterForeignPrompt(english, inactive, registered).trim() === "",
  );

  // Substrings must not match.
  const substring = "\n\n## 建议\nPlease initialize and reinitialize everything.\n";
  expect(
    "substring 'initialize' not matched",
    filterForeignPrompt(substring, inactive, registered, true) === substring,
  );
}

// 7) Payload rewriting across provider shapes.
{
  const injected = "IDENTITY\n\n<environment_context>\nBASE\n</environment_context>";
  const foreign = "\n\n## ST 图状态（黑板）\n使用 explore_parallel。";
  const transform = (tail) => filterForeignPrompt(tail, anchorFor(["read"]), NO_EXT);
  const openai = { messages: [{ role: "system", content: injected + foreign }, { role: "user", content: "hi" }] };
  filterPayloadSystemPrompt(openai, injected, transform);
  expect("openai payload filtered", !openai.messages[0].content.includes("ST 图状态") && openai.messages[0].content === injected);
  expect("openai user message untouched", openai.messages[1].content === "hi");

  const anthropic = { system: [{ type: "text", text: injected + foreign }], messages: [] };
  filterPayloadSystemPrompt(anthropic, injected, transform);
  expect("anthropic payload filtered", anthropic.system[0].text === injected);

  // Marker fallback when the payload does not start with our exact injection.
  const shifted = { system: "PREFIX\n" + injected + foreign };
  filterPayloadSystemPrompt(shifted, injected, transform);
  expect("unattributed prefix removed, trusted base restored", shifted.system === injected);
}

// 8) registrationSnapshot semantics.
{
  expect("extensions absent ⇒ unrestricted source set", ABSENT_EXT.extensions === null && ABSENT_EXT.mcp === null);
  expect("extensions [] ⇒ empty source set", NO_EXT.extensions.size === 0);
  expect("extensions [x] ⇒ exact source set", WITH_PI_AGENT.extensions.has("pi-agent") && WITH_PI_AGENT.extensions.size === 1);
  expect("wildcard ⇒ null set", WILD.extensions === null && WILD.mcp === null);
}

// 9) Injections from handlers that ran BEFORE us are filtered, not blindly dropped.
{
  const BASE = "BASE PROMPT\nCurrent working directory: C:/x";
  const active = ["read", "bash", "init", "add_hint", "read_graph", "explore_parallel", "reason"];
  const anchors = anchorFor(active);

  expect(
    "pre-us: identical prompt untouched",
    mergePrecedingInjections(BASE, BASE, anchors, NO_EXT) === BASE,
  );
  expect(
    "pre-us: registered injector kept",
    mergePrecedingInjections(BASE + ST_TAIL, BASE, anchors, WITH_PI_AGENT).includes("ST 图状态") && !mergePrecedingInjections(BASE + ST_TAIL, BASE, anchors, WITH_PI_AGENT).includes("运行配置"),
  );
  expect(
    "pre-us: unregistered injector dropped",
    mergePrecedingInjections(BASE + ST_TAIL, BASE, anchors, NO_EXT) === BASE,
  );
  expect(
    "pre-us: rewritten prompt falls back to pristine base",
    mergePrecedingInjections("WHOLE PROMPT REWRITTEN", BASE, anchors, WITH_PI_AGENT) === BASE,
  );
}

console.log(`\n${failures.length === 0 ? `ALL PASSED (${passed})` : `FAILED: ${failures.join(", ")}`}`);
process.exit(failures.length === 0 ? 0 : 1);
