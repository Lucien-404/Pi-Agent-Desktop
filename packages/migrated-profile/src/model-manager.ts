/**
 * Model + thinking switching, with snapshot/restore for `/agent reset`.
 */

import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import type { OriginalSnapshot } from "./agent-state";
import type { AgentProfile, ThinkingLevelValue } from "./profile";
import { isValidModelRef } from "./profile";

export class ModelManager {
  constructor(private readonly pi: ExtensionAPI) {}

  /** Split "provider/modelId" into its parts. */
  parseModelRef(model: string): { provider: string; id: string } | null {
    if (!isValidModelRef(model)) return null;
    const idx = model.indexOf("/");
    return {
      provider: model.slice(0, idx),
      id: model.slice(idx + 1),
    };
  }

  /**
   * Switch to the profile's model. Returns an error string instead of throwing
   * so a bad model can never crash Pi.
   */
  async applyModel(
    profile: Pick<AgentProfile, "model">,
    ctx: ExtensionContext,
    baseline?: OriginalSnapshot | null,
  ): Promise<{ ok: true } | { ok: false; error: string }> {
    const modelRef = profile.model ?? (baseline?.modelProvider && baseline.modelId
      ? `${baseline.modelProvider}/${baseline.modelId}` : undefined);
    if (!modelRef) return { ok: true };

    const ref = this.parseModelRef(modelRef);
    if (!ref) {
      return {
        ok: false,
        error: `invalid model "${modelRef}" (expected "provider/modelId")`,
      };
    }

    try {
      const model = ctx.modelRegistry.find(ref.provider, ref.id);
      if (!model) return { ok: false, error: `model "${modelRef}" not found` };
      // No switch is needed for the current model (also supports auth-free
      // native providers, which Pi's setModel gate otherwise rejects).
      if (ctx.model?.provider === ref.provider && ctx.model.id === ref.id) return { ok: true };
      if (!(await this.pi.setModel(model))) {
        return { ok: false, error: `no API key available for model "${modelRef}"` };
      }
      return { ok: true };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  }

  applyThinking(profile: AgentProfile, baseline?: OriginalSnapshot | null): void {
    const thinking = profile.thinking ?? baseline?.thinking;
    if (thinking) this.pi.setThinkingLevel(thinking);
  }

  /** Capture the current model/thinking before the first profile is applied. */
  captureOriginal(ctx: ExtensionContext): OriginalSnapshot {
    return {
      modelProvider: ctx.model?.provider,
      modelId: ctx.model?.id,
      thinking: this.pi.getThinkingLevel() as ThinkingLevelValue,
    };
  }

  /** Restore the snapshot captured by `captureOriginal` (used on reset). */
  async restoreOriginal(
    snapshot: OriginalSnapshot | null,
    ctx: ExtensionContext,
  ): Promise<void> {
    if (!snapshot) return;

    const applied = await this.applyModel({}, ctx, snapshot);
    if (!applied.ok) throw new Error(applied.error);

    if (snapshot.thinking) {
      this.pi.setThinkingLevel(snapshot.thinking);
    }
  }
}
