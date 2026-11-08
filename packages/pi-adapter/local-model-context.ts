import type { Api, Model } from "@earendil-works/pi-ai";
import type {
  ExtensionAPI,
  ExtensionContext,
  ModelRuntime,
  ProviderConfig,
} from "@earendil-works/pi-coding-agent";
import { z } from "zod";

const metadata = z.object({ data: z.array(z.unknown()) });
const modelMetadata = z.object({
  id: z.string(),
  meta: z.object({ n_ctx: z.number().int().positive() }),
});

function modelListUrl(model: Model<Api>) {
  if (model.api !== "openai-completions") return;
  try {
    const url = new URL(model.baseUrl);
    if (
      !["http:", "https:"].includes(url.protocol) ||
      !["127.0.0.1", "[::1]", "localhost"].includes(url.hostname) ||
      url.username ||
      url.password ||
      url.search ||
      url.hash
    )
      return;
    // Pin the HTTP request to loopback even if the local hosts file changes.
    if (url.hostname === "localhost") url.hostname = "127.0.0.1";
    url.pathname = url.pathname.replace(/\/+$/, "") + "/models";
    return url.href;
  } catch {
    return;
  }
}

async function readWindows(url: string, lifetime: AbortSignal) {
  try {
    const response = await fetch(url, {
      redirect: "error",
      signal: AbortSignal.any([lifetime, AbortSignal.timeout(1200)]),
    });
    if (!response.ok) {
      await response.body?.cancel();
      return;
    }
    if (!response.body) return;
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let bytes = 0;
    let body = "";
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      bytes += chunk.value.byteLength;
      if (bytes > 256 * 1024) {
        await reader.cancel();
        return;
      }
      body += decoder.decode(chunk.value, { stream: true });
    }
    const result = metadata.safeParse(JSON.parse(body + decoder.decode()));
    if (!result.success) return;
    const windows = new Map<string, number>();
    for (const item of result.data.data) {
      const parsed = modelMetadata.safeParse(item);
      if (parsed.success) windows.set(parsed.data.id, parsed.data.meta.n_ctx);
    }
    return windows;
  } catch {
    // A stopped engine or an endpoint without metadata must not block chat.
    return;
  }
}

export function installLocalModelContext(
  pi: ExtensionAPI,
  runtime: ModelRuntime,
  onChange: (model: Model<Api>) => void,
) {
  const owned = new Map<string, ProviderConfig>();
  const observed = new Map<string, number>();
  const pending = new Map<string, ReturnType<typeof readWindows>>();
  let lifetime: AbortController | undefined;
  let timer: ReturnType<typeof setInterval> | undefined;

  const canRegister = (provider: string) =>
    !runtime.getRegisteredNativeProvider(provider) &&
    runtime.getRegisteredProviderConfig(provider) === owned.get(provider);

  const refresh = async (ctx: ExtensionContext, preparingPrompt = false) => {
    const selected = ctx.model;
    const controller = lifetime;
    if (!controller || !selected || (!preparingPrompt && !ctx.isIdle())) return;
    const { provider, id } = selected;
    const physical = runtime.getPhysicalModel(provider, id);
    const url = physical && modelListUrl(physical);
    if (!url || !canRegister(provider)) return;
    let request = pending.get(url);
    if (!request) {
      request = readWindows(url, controller.signal).finally(() => {
        if (pending.get(url) === request) pending.delete(url);
      });
      pending.set(url, request);
    }
    const window = (await request)?.get(id);
    const current = ctx.model;
    if (
      window === undefined ||
      controller.signal.aborted ||
      (!preparingPrompt && !ctx.isIdle()) ||
      current?.provider !== provider ||
      current.id !== id ||
      current.baseUrl !== selected.baseUrl ||
      !canRegister(provider)
    )
      return;
    const catalogModel = runtime.getPhysicalModel(provider, id);
    if (!catalogModel || modelListUrl(catalogModel) !== url) return;
    const key = JSON.stringify([provider, id, url]);
    if (
      current.contextWindow === catalogModel.contextWindow &&
      (current.contextWindow === window || observed.get(key) === window)
    )
      return;

    // Register only model metadata. Pi still owns credentials, routing and the
    // explicit modelOverrides layer from models.json.
    const models = runtime
      .getAllModels(provider)
      .filter(
        (model) =>
          (model.type !== undefined && model.type !== "chat") ||
          runtime.getPhysicalModel(provider, model.id) !== undefined,
      );
    try {
      pi.registerProvider(provider, {
        models: models.map((model) =>
          (model.type === undefined || model.type === "chat") && model.id === id
            ? { ...model, contextWindow: window }
            : model,
        ),
      });
      const registration = runtime.getRegisteredProviderConfig(provider);
      if (registration) owned.set(provider, registration);
      observed.set(key, window);
    } catch {
      return;
    }
    if (ctx.model && ctx.model.contextWindow !== current.contextWindow)
      onChange(ctx.model);
  };

  const stop = () => {
    clearInterval(timer);
    lifetime?.abort();
    lifetime = undefined;
    pending.clear();
  };
  pi.on("session_start", async (_event, ctx) => {
    stop();
    const controller = (lifetime = new AbortController());
    await refresh(ctx);
    if (lifetime === controller)
      timer = setInterval(() => void refresh(ctx), 3000).unref();
  });
  pi.on("model_select", async (_event, ctx) => {
    await refresh(ctx);
  });
  pi.on("before_agent_start", async (_event, ctx) => {
    // This boundary runs after the SDK marks the run active, so Abort can
    // cancel the generation even while the metadata request is pending.
    await refresh(ctx, true);
  });
  pi.on("session_shutdown", stop);
}
