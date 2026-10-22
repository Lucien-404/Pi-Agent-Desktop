/**
 * Interactive Agent Profile selector.
 *
 * Supports ↑↓ navigation, 1-9 digit shortcuts, Enter to select, Esc to cancel,
 * and fuzzy name/description filtering (provided by `SelectList`).
 */

import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import { DynamicBorder } from "@earendil-works/pi-coding-agent";
import { Box, Container, type SelectItem, SelectList, Text } from "@earendil-works/pi-tui";
import type { AgentManager } from "../agent-manager";

export async function openAgentSelector(
  manager: AgentManager,
  ctx: ExtensionContext,
  skillNames?: Set<string> | null,
): Promise<void> {
  const discovery = manager.load(ctx.cwd);
  const current = manager.getCurrentName();

  const globalAgents = discovery.agents.filter((a) => a.source === "user");
  const projectAgents = discovery.agents.filter((a) => a.source === "project");

  const items: SelectItem[] = [];

  for (const a of globalAgents) {
    items.push(makeItem(a, current, false));
  }

  if (projectAgents.length > 0) {
    items.push({ value: "__separator__", label: "── Project agents ──", description: "" });
    for (const a of projectAgents) {
      items.push(makeItem(a, current, true));
    }
  }

  // Invalid agents are listed but not selectable.
  for (const inv of discovery.invalid) {
    items.push({
      value: `__invalid__:${inv.name}`,
      label: `✗ ${inv.name} [invalid]`,
      description: inv.errors.join("; "),
    });
  }

  items.push({
    value: "__reset__",
    label: "↩ Reset to default",
    description: "Restore Pi default configuration",
  });

  // Digit 1-9 shortcuts, skipping separators and non-selectable entries.
  const shortcutMap = new Map<number, string>();
  {
    let num = 1;
    for (const item of items) {
      if (item.value === "__separator__" || item.value.startsWith("__invalid__")) continue;
      if (num > 9) break;
      shortcutMap.set(num, item.value);
      item.label = `[${num}] ${item.label}`;
      num++;
    }
  }

  if (!ctx.hasUI) {
    ctx.ui.notify("Use /agent <name> in non-interactive mode.", "info");
    return;
  }
  if (ctx.mode !== "tui") {
    const selected = await ctx.ui.select("Agent Profile", items.filter((item) => !item.value.startsWith("__invalid__") && item.value !== "__separator__").map((item) => item.value));
    if (!selected) return;
    const result = selected === "__reset__" ? await manager.reset(ctx) : await manager.activate(selected, ctx, skillNames);
    ctx.ui.notify(result.message, result.type);
    return;
  }

  const result = await ctx.ui.custom<string | null>((tui, theme, _kb, done) => {
    const container = new Container();
    const box = new Box(0, 0, (s: string) => theme.bg("customMessageBg", s));

    box.addChild(new DynamicBorder((s: string) => theme.fg("accent", s)));
    box.addChild(
      new Text(
        theme.fg("accent", theme.bold("🤖 Agent Profile")) +
          " " +
          theme.fg("dim", `(current: ${current ?? "default"})`),
        1,
        0,
      ),
    );

    const selectList = new SelectList(items, Math.min(items.length, 14), {
      selectedPrefix: (t) => theme.fg("accent", t),
      selectedText: (t) => theme.fg("accent", t),
      description: (t) => theme.fg("muted", t),
      scrollInfo: (t) => theme.fg("dim", t),
      noMatch: (t) => theme.fg("warning", t),
    });
    selectList.onSelect = (item) => done(item.value);
    selectList.onCancel = () => done(null);
    box.addChild(selectList);

    box.addChild(
      new Text(
        theme.fg("dim", "↑↓ navigate • 1-9 select • enter choose • esc cancel • type to filter"),
        1,
        0,
      ),
    );
    box.addChild(new DynamicBorder((s: string) => theme.fg("accent", s)));

    container.addChild(box);

    return {
      render: (w: number) => container.render(w),
      invalidate: () => container.invalidate(),
      handleInput: (data: string) => {
        if (data.length === 1 && data >= "1" && data <= "9") {
          const value = shortcutMap.get(Number(data));
          if (value) {
            done(value);
            return;
          }
        }
        selectList.handleInput(data);
        tui.requestRender();
      },
    };
  });

  if (!result || result === "__separator__") return;

  if (result === "__reset__") {
    const r = await manager.reset(ctx);
    ctx.ui.notify(r.message, r.type);
    return;
  }

  if (result.startsWith("__invalid__:")) {
    const name = result.slice("__invalid__:".length);
    const inv = manager.findInvalid(name);
    ctx.ui.notify(
      `Agent "${name}" is invalid:\n  - ${inv?.errors.join("\n  - ") ?? "unknown error"}`,
      "error",
    );
    return;
  }

  const r = await manager.activate(result, ctx, skillNames);
  ctx.ui.notify(r.message, r.type);
}

function makeItem(
  a: { name: string; description: string; model?: string; history?: "shared" | "private" },
  current: string | null,
  project: boolean,
): SelectItem {
  return {
    value: a.name,
    label: `${a.name === current ? "✓" : " "} ${a.name}${project ? " [project]" : ""}`,
    description: a.description + (a.model ? ` (${a.model})` : "") +
      (a.history === "private" ? " · private context" : " · shared context"),
  };
}
