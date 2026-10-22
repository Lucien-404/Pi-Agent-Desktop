/** One registry snapshot drives prompt visibility, conversation filtering, schemas and execution. */
import type { ExtensionAPI, Skill, ToolInfo } from "@earendil-works/pi-coding-agent";
import { buildToolDomainIndex, resolveToolDomains } from "./extension-manager";
import { buildAnchorIndex, filterForeignPrompt, mergePrecedingInjections, registrationSnapshot, type AnchorIndex } from "./prompt-filter";
import type { AgentProfile } from "./profile";

export class CapabilityPolicy {
  readonly tools: ToolInfo[];
  readonly allowed: Set<string>;
  private anchorIndex: AnchorIndex | undefined;
  private readonly domains;
  private readonly registrations;

  constructor(private readonly pi: ExtensionAPI, private readonly profile: AgentProfile,
    private readonly servers: Set<string>, private readonly skills: Skill[] = []) {
    this.tools = pi.getAllTools();
    const domains = buildToolDomainIndex(this.tools, servers);
    this.domains = domains;
    const thirdParty = resolveToolDomains(profile, domains);
    const builtin = this.tools.filter((tool) => tool.sourceInfo?.source === "builtin" &&
      (profile.tools === undefined || profile.tools.includes("*") || profile.tools.includes(tool.name)));
    this.allowed = new Set([...builtin.map((tool) => tool.name), ...thirdParty.extension, ...thirdParty.mcp]);
    this.registrations = registrationSnapshot(profile);
  }

  private get anchors(): AnchorIndex {
    return this.anchorIndex ??= buildAnchorIndex(this.tools, this.pi.getCommands(), this.allowed,
      this.servers, this.skills, this.profile.skills, this.domains);
  }

  filterText(text: string, attributed = false): string {
    return filterForeignPrompt(text, this.anchors, this.registrations, attributed);
  }

  preceding(live: string, base: string): string {
    return mergePrecedingInjections(live, base, this.anchors, this.registrations).slice(base.length);
  }
}
