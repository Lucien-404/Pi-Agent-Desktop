import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";

const OPTIONS = "pi-web-session-options";
const LEVELS = ["off", "minimal", "low", "medium", "high", "xhigh", "max"];
type Thinking = ReturnType<ExtensionAPI["getThinkingLevel"]>;
type SessionOptions = {
	version: 1;
	model?: { provider: string; id: string };
	thinkingLevel: Thinking;
	activeTools?: string[];
};
type CurrentOptions = SessionOptions & {
	theme?: ExtensionContext["ui"]["theme"];
	toolsExpanded?: boolean;
};

// Only capture public, user-selectable options. Never copy authentication,
// prompts, extension instances, or historical agent state into another session.
export function captureSessionOptions(ctx: ExtensionContext, pi: ExtensionAPI): CurrentOptions {
	return {
		version: 1,
		model: ctx.model && { provider: ctx.model.provider, id: ctx.model.id },
		thinkingLevel: pi.getThinkingLevel(),
		activeTools: [...pi.getActiveTools()],
		...(ctx.mode === "tui" ? { theme: ctx.ui.theme, toolsExpanded: ctx.ui.getToolsExpanded() } : {}),
	};
}

function parseOptions(data: unknown): SessionOptions | undefined {
	if (!data || typeof data !== "object") return;
	const value = data as SessionOptions;
	if (value.version !== 1 || !LEVELS.includes(value.thinkingLevel) ||
		!Array.isArray(value.activeTools) || !value.activeTools.every(name => typeof name === "string") ||
		(value.model && (typeof value.model.provider !== "string" || typeof value.model.id !== "string"))) return;
	return { version: 1, model: value.model && { ...value.model }, thinkingLevel: value.thinkingLevel, activeTools: [...value.activeTools] };
}

// Retention is branch-local. Later explicit selections win over the snapshot;
// later tool declarations are restored by pi's own transcript projection.
export function savedSessionOptions(ctx: ExtensionContext): SessionOptions | undefined {
	let options: SessionOptions | undefined;
	for (const entry of ctx.sessionManager.getBranch()) {
		if (entry.type === "custom" && entry.customType === OPTIONS) {
			const parsed = parseOptions(entry.data);
			if (parsed) options = parsed;
		}
		if (!options) continue;
		if (entry.type === "model_change") options.model = { provider: entry.provider, id: entry.modelId };
		if (entry.type === "thinking_level_change" && LEVELS.includes(entry.thinkingLevel)) options.thinkingLevel = entry.thinkingLevel as Thinking;
		if (entry.type === "message" && entry.message.role === "assistant") {
			if (entry.message.provider && entry.message.model) options.model = { provider: entry.message.provider, id: entry.message.model };
		}
		// pi 1.x stores tool declarations as system messages; older pi types do
		// not yet include that role. Inspect the additive shape without mutating it.
		if (entry.type === "message") {
			const message = entry.message as unknown as { role: string; toolsAdded?: unknown; toolsRemoved?: unknown };
			if (message.role === "system" && (message.toolsAdded || message.toolsRemoved)) options.activeTools = undefined;
		}
	}
	return options;
}

function sameTools(a: string[], b: string[]): boolean {
	return a.length === b.length && a.every(name => b.includes(name));
}

export async function restoreSessionOptions(ctx: ExtensionContext, pi: ExtensionAPI, options: CurrentOptions): Promise<void> {
	if (options.model && (ctx.model?.provider !== options.model.provider || ctx.model.id !== options.model.id)) {
		const model = ctx.modelRegistry.find(options.model.provider, options.model.id);
		if (!model || !(await pi.setModel(model))) throw new Error(`无法恢复模型 ${options.model.provider}/${options.model.id}，请检查模型与凭据`);
	}
	if (options.model && (ctx.model?.provider !== options.model.provider || ctx.model.id !== options.model.id)) throw new Error("模型选择被其他扩展覆盖，无法延续当前模型");
	// setModel can reset/clamp thinking, so it must precede thinking restoration.
	if (pi.getThinkingLevel() !== options.thinkingLevel) pi.setThinkingLevel(options.thinkingLevel);
	if (pi.getThinkingLevel() !== options.thinkingLevel) throw new Error(`当前模型无法恢复思考强度 ${options.thinkingLevel}`);
	if (options.activeTools && !sameTools(pi.getActiveTools(), options.activeTools)) {
		const available = new Set(pi.getAllTools().map(tool => tool.name));
		const missing = options.activeTools.filter(name => !available.has(name));
		if (missing.length) throw new Error(`无法恢复启用工具：${missing.join("、")}，请检查扩展是否已加载`);
		pi.setActiveTools(options.activeTools);
		if (!sameTools(pi.getActiveTools(), options.activeTools)) throw new Error("当前工具限制阻止恢复原启用工具");
	}
	if (ctx.mode === "tui") {
		if (options.theme && ctx.ui.theme !== options.theme) {
			const result = ctx.ui.setTheme(options.theme);
			if (!result.success) throw new Error(result.error || "无法恢复终端主题");
		}
		if (options.toolsExpanded !== undefined) ctx.ui.setToolsExpanded(options.toolsExpanded);
	}
}

export function saveSessionOptions(pi: ExtensionAPI, options: CurrentOptions): void {
	// Public setters need not write a record when the live value is unchanged.
	// A custom record keeps the choice even when the selected history predates it.
	pi.appendEntry(OPTIONS, { version: 1, model: options.model, thinkingLevel: options.thinkingLevel,
		activeTools: options.activeTools } satisfies SessionOptions);
}
