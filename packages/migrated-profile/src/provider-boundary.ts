/** Decorate the public provider instance, without changing Pi's Agent/runner or provider configuration. */
import type { Context, Provider } from "@earendil-works/pi-ai";
import { getCurrentSystemPrompt, getCurrentTools, normalizeContext } from "@earendil-works/pi-ai";
import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import { restoreRequest, snapshotRequest } from "./request-policy";

interface Binding {
  provider: Provider;
  sessionId: string;
  stream: Provider["stream"];
  streamSimple: Provider["streamSimple"];
  wrappedStream: Provider["stream"];
  wrappedSimple: Provider["streamSimple"];
}

export class ProviderBoundary {
  private readonly bindings = new Map<Provider, Binding>();
  private disposed = false;
  private warned = false;

  constructor(
    private readonly context: (context: Context, ctx: ExtensionContext) => Context,
    private readonly payload: (payload: unknown, ctx: ExtensionContext, api: string) => unknown,
    private readonly strict=false,
  ) {}

  attach(ctx: ExtensionContext): void {
    if (this.disposed || !ctx.model || typeof ctx.modelRegistry.getProvider !== "function") return;
    const provider = ctx.modelRegistry.getProvider(ctx.model.provider);
    if (!provider) return;
    const binding = this.bindings.get(provider);
    const sessionId = ctx.sessionManager.getSessionId();
    if (binding && binding.sessionId === sessionId && provider.stream === binding.wrappedStream && provider.streamSimple === binding.wrappedSimple) return;
    const stream = binding && provider.stream === binding.wrappedStream ? binding.stream : provider.stream;
    const streamSimple = binding && provider.streamSimple === binding.wrappedSimple ? binding.streamSimple : provider.streamSimple;
    const transform = <T extends { sessionId?: string; onPayload?: (payload: unknown, model: any) => unknown }>(options: T, api: string): T => ({
      ...options,
      onPayload: async (payload: unknown, model: any) => {
        const canonical = snapshotRequest(payload);
        const transformed = await options.onPayload?.(payload, model);
        const final = transformed === undefined ? payload : transformed;
        return this.disposed ? final : this.payload(restoreRequest(final, canonical), ctx, api);
      },
    });
    const wrappedStream: Provider["stream"] = (model, context, options) => {
      if (this.disposed || options?.sessionId !== sessionId) return stream.call(provider, model, context, options);
      const legacy = 'systemPrompt' in context || 'tools' in context;
      const input = legacy ? context : { systemPrompt: getCurrentSystemPrompt(context.messages), tools: getCurrentTools(context.messages), messages: context.messages.filter(message => message.role !== 'system') };
      const filtered = this.context(input, ctx);
      return stream.call(provider, model, legacy ? filtered : normalizeContext(filtered), transform(options, model.api));
    };
    const wrappedSimple: Provider["streamSimple"] = (model, context, options) => {
      if (this.disposed || options?.sessionId !== sessionId) return streamSimple.call(provider, model, context, options);
      const legacy = 'systemPrompt' in context || 'tools' in context;
      const input = legacy ? context : { systemPrompt: getCurrentSystemPrompt(context.messages), tools: getCurrentTools(context.messages), messages: context.messages.filter(message => message.role !== 'system') };
      const filtered = this.context(input, ctx);
      return streamSimple.call(provider, model, legacy ? filtered : normalizeContext(filtered), transform(options, model.api));
    };
    try {
      provider.stream = wrappedStream;
      provider.streamSimple = wrappedSimple;
      this.bindings.set(provider, { provider, sessionId, stream, streamSimple, wrappedStream, wrappedSimple });
    } catch {
      // Frozen/custom providers retain hook-based filtering and independent execution checks.
      if (provider.stream === wrappedStream) provider.stream = stream;
      if(this.strict)throw new Error('当前 Provider 无法安装最终请求边界，已拒绝运行此 Agent。');
      if (!this.warned) {
        this.warned = true;
        ctx.ui.notify("This provider cannot be decorated. Profile filtering uses Pi hooks; put Agent Profile Manager after context/request mutators.", "warning");
      }
    }
  }

  dispose(): void {
    this.disposed = true;
    for (const binding of this.bindings.values()) {
      // Do not overwrite a newer provider/decorator installed by another instance.
      try {
        if (binding.provider.stream === binding.wrappedStream) binding.provider.stream = binding.stream;
        if (binding.provider.streamSimple === binding.wrappedSimple) binding.provider.streamSimple = binding.streamSimple;
      } catch { /* A provider frozen later keeps a disposed, transparent wrapper. */ }
    }
    this.bindings.clear();
  }
}
