/** Test provider: real Pi loop, serialized onPayload chain, no credentials/network. */
import {
  createFauxCore,
  createProvider,
  createAssistantMessageEventStream,
  fauxAssistantMessage,
  fauxToolCall,
  InMemoryCredentialStore,
  getCurrentSystemPrompt,
  getCurrentTools,
  normalizeContext,
  type Context,
  type JsonObject,
} from "@earendil-works/pi-ai";
import { ModelRuntime } from "@earendil-works/pi-coding-agent";
import { join } from "node:path";

export async function offlineRuntime(agentDir: string) {
  const core = createFauxCore({
    tokensPerSecond:
      Number(process.env.PI_DESKTOP_OFFLINE_TOKEN_RATE) || undefined,
    api: "openai-completions",
    provider: "desktop-offline",
    models: [
      { id: "faux-1", name: "Faux Model", reasoning: true },
      {
        id: "faux-2",
        name: "Faux Alternate",
        reasoning: true,
        contextWindow: 373123,
      },
    ],
  });
  const requests: unknown[] = [];
  let slow = false;
  const stream: ReturnType<typeof createProvider>["stream"] = (
    model,
    context,
    options,
  ) => {
    const output = createAssistantMessageEventStream();
    void (async () => {
      try {
        const payload = {
          messages: [
            {
              role: "system",
              content: getCurrentSystemPrompt(context.messages),
            },
            ...structuredClone(
              context.messages.filter((m) => m.role !== "system"),
            ),
          ],
          tools: getCurrentTools(context.messages).map((t) => ({
            type: "function",
            function: {
              name: t.name,
              description: t.description,
              parameters: t.parameters,
            },
          })),
        };
        const transformed =
          (await options?.onPayload?.(payload, model)) ?? payload;
        requests.push(structuredClone(transformed));
        if (slow)
          await new Promise<void>((r) => {
            const timer = setTimeout(r, 5000);
            options?.signal?.addEventListener(
              "abort",
              () => {
                clearTimeout(timer);
                r();
              },
              { once: true },
            );
          });
        const body = transformed as typeof payload;
        const backend = {
          ...context,
          systemPrompt: body.messages.find((m) => m.role === "system")?.content,
          messages: body.messages.filter((m) => m.role !== "system"),
        } as Context;
        const response = core.stream(model, normalizeContext(backend), {
          signal: options?.signal,
          sessionId: options?.sessionId,
        });
        for await (const event of response) output.push(event);
        output.end(await response.result());
      } catch (error) {
        const failure = {
          ...fauxAssistantMessage(""),
          api: model.api,
          provider: model.provider,
          model: model.id,
          stopReason: "error" as const,
          errorMessage: String(error),
        };
        output.push({ type: "error", reason: "error", error: failure });
        output.end(failure);
      }
    })();
    return output;
  };
  const provider = createProvider({
    id: core.provider,
    models: core.models,
    auth: { apiKey: { name: "Offline", resolve: async () => ({ auth: {} }) } },
    api: { stream, streamSimple: stream },
  });
  const runtime = await ModelRuntime.create({
    credentials: new InMemoryCredentialStore(),
    modelsPath: null,
    modelsStorePath: join(agentDir, "offline-models.json"),
    allowModelNetwork: false,
    refreshOnCreate: false,
  });
  runtime.registerNativeProvider(provider);
  return {
    runtime,
    model: core.getModel(),
    core,
    requests,
    respond(text: string) {
      core.appendResponses([fauxAssistantMessage(text)]);
    },
    tool(name: string, args: JsonObject, text = "工具已完成。") {
      core.appendResponses([
        fauxAssistantMessage([fauxToolCall(name, args)], {
          stopReason: "toolUse",
        }),
        fauxAssistantMessage(text),
      ]);
    },
    setSlow(value: boolean) {
      slow = value;
    },
  };
}
