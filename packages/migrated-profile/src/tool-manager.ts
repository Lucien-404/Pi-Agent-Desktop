/** Builtin reference validation and exact active-tool snapshot/reset. Policy calculation lives in CapabilityPolicy. */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

export class ToolManager {
  constructor(private readonly pi: ExtensionAPI) {}

  /** Names of all tools Pi itself provides (sourceInfo.source === "builtin"). */
  builtinToolNames(): Set<string> {
    return new Set(
      this.pi
        .getAllTools()
        .filter((t) => t.sourceInfo?.source === "builtin")
        .map((t) => t.name),
    );
  }

  /** Capture the current active tool set before the first profile is applied. */
  captureOriginal(): string[] {
    return this.pi.getActiveTools();
  }

  /** Restore a previously captured active tool set. */
  restoreOriginal(tools: string[] | undefined): void {
    if (!tools) return;
    const known = new Set(this.pi.getAllTools().map((t) => t.name));
    const valid = tools.filter((t) => known.has(t));
    this.pi.setActiveTools(valid);
  }

  /** Activate every known tool (Pi's default configuration, for reset). */
  activateAll(): void {
    const all = this.pi.getAllTools().map((t) => t.name);
    this.pi.setActiveTools(all);
  }
}
