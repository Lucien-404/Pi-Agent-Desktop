/**
 * Slash command registration.
 */

import type { ExtensionAPI, ExtensionCommandContext } from "@earendil-works/pi-coding-agent";
import type { AgentManager } from "./agent-manager";
import { openAgentSelector } from "./ui/agent-selector";

function loadedSkillNames(ctx: ExtensionCommandContext, manager: AgentManager): Set<string> {
  const skills = ctx.getSystemPromptOptions().skills ?? [];
  manager.skillManager.setLoaded(skills);
  return new Set(skills.map((s) => s.name));
}

export function registerCommands(pi: ExtensionAPI, manager: AgentManager): void {
  pi.registerCommand("agent", {
    description: "Switch Agent Profile (/agent [name] | /agent reset | /agent info)",
    getArgumentCompletions(prefix: string) {
      const discovery = manager.getDiscovery();
      const extras = ["reset", "info", "default"]
        .filter((n) => n.startsWith(prefix))
        .map((value) => ({ value, label: value, description: "" }));
      const agents = discovery.agents
        .filter((a) => a.name.startsWith(prefix))
        .map((a) => ({ value: a.name, label: a.name, description: a.description }));
      return [...agents, ...extras];
    },
    handler: async (args, ctx) => {
      const input = args.trim();

      if (!input) {
        await openAgentSelector(manager, ctx, loadedSkillNames(ctx, manager));
        return;
      }

      if (input === "reset" || input === "default") {
        const r = await manager.reset(ctx);
        ctx.ui.notify(r.message, r.type);
        return;
      }

      if (input === "info") {
        const profile = manager.getCurrentProfile();
        if (!profile) {
          ctx.ui.notify(
            "No agent active (using default configuration). Use /agent <name> to switch.",
            "info",
          );
          return;
        }
        ctx.ui.notify(manager.buildInfoText(profile, loadedSkillNames(ctx, manager)), "info");
        return;
      }

      const skillNames = loadedSkillNames(ctx, manager);
      manager.setLoadedSkillNames(Array.from(skillNames));
      const r = await manager.activate(input, ctx, skillNames);
      ctx.ui.notify(r.message, r.type);
    },
  });

  pi.registerCommand("agents", {
    description: "List all Agent Profiles (/agents | /agents reload)",
    handler: async (args, ctx) => {
      const input = args.trim();

      if (input === "reload") {
        const result = await manager.reload(ctx, loadedSkillNames(ctx, manager));
        const discovery = manager.getDiscovery();
        ctx.ui.notify(`${result.message}\nProfiles: ${discovery.agents.length} valid, ${discovery.invalid.length} invalid`, result.type);
        return;
      }

      const discovery = manager.load(ctx.cwd);
      const current = manager.getCurrentName();

      const lines: string[] = [];

      if (discovery.agents.length === 0 && discovery.invalid.length === 0) {
        lines.push("(no agent profiles found)");
        lines.push("");
        lines.push(`Global dir: ${discovery.globalDir}`);
        if (discovery.projectDir) lines.push(`Project dir: ${discovery.projectDir}`);
      } else {
        for (const a of discovery.agents) {
          const marker = a.name === current ? "→" : " ";
          const scope = a.source === "project" ? " [project]" : "";
          const model = a.model ? ` (${a.model})` : "";
          lines.push(`${marker} ${a.name}: ${a.description}${model}${scope}`);
        }
        for (const inv of discovery.invalid) {
          lines.push(`✗ ${inv.name} [invalid]: ${inv.errors.join("; ")}`);
        }
      }

      ctx.ui.notify(
        `Agent Profiles — current: ${current ?? "default"}\n\n${lines.join("\n")}`,
        "info",
      );
    },
  });
}
