import {
  createAgentSession,
  DefaultResourceLoader,
  SettingsManager,
  SessionManager,
} from "@earendil-works/pi-coding-agent";
import { offlineRuntime } from "../pi-adapter/offline";
import { PiSession, type SessionConfig } from "../pi-adapter/session";
import {
  discover,
  profileLoader,
  preflightProfile,
} from "../pi-adapter/resources";
import { failure } from "../contracts";

type HostPort = {
  on(
    name: "message",
    cb: (event: { data: Record<string, unknown> }) => void,
  ): void;
  postMessage(value: unknown): void;
};
const parent = (process as NodeJS.Process & { parentPort?: HostPort })
  .parentPort;
if (!parent) throw new Error("Pi Host requires an Electron utility process");
// SDK/runtime disposal must not end the IPC server between requests.
setInterval(() => {}, 30000);
let adapter: PiSession | undefined;
parent.on("message", async ({ data }) => {
  if (data.method !== "probe") {
    const params = (data.params ?? {}) as Record<string, unknown>;
    try {
      let result: unknown;
      if (data.method === "sessions.list") {
        process.env.PI_CODING_AGENT_DIR = String(params.agentDir);
        const directory = SessionManager.create(
          String(params.cwd),
        ).getSessionDir();
        result = {
          directory,
          sessions: await SessionManager.list(String(params.cwd), directory),
        };
      } else if (data.method === "profile.preflight") {
        result = await preflightProfile(
          String(params.cwd),
          String(params.agentDir),
          params.trusted === true,
          params.name as string | null,
        );
      } else if (data.method === "profile.validate") {
        const loader = await profileLoader();
        result = loader.parseAgentFile(
          String(params.content),
          String(params.path),
          "project",
        );
      } else if (data.method === "catalog") {
        const catalog = await discover(
          String(params.cwd),
          String(params.agentDir),
          params.trusted === true,
        );
        const { globalDir, projectDir, definitions } = catalog.discovery;
        const draft =
          typeof params.content === "string"
            ? (await profileLoader()).parseAgentFile(
                params.content,
                "",
                "project",
              )
            : undefined;
        result = {
          profiles: catalog.profiles,
          resources: catalog.resources,
          globalDir,
          projectDir,
          definitions,
          draft: draft && {
            name: draft.profile?.name ?? draft.name,
            errors: draft.errors,
          },
        };
      } else if (data.method === "initialize") {
        if (adapter) throw new Error("Already initialized");
        adapter = await PiSession.open(params as SessionConfig, (event) =>
          parent.postMessage({ event }),
        );
        result = adapter.snapshot();
      } else if (data.method === "dispose") {
        await adapter?.dispose();
        adapter = undefined;
        result = true;
      } else {
        if (!adapter) throw new Error("Host not initialized");
        switch (data.method) {
          case "snapshot":
            result = adapter.snapshot();
            break;
          case "send":
            await adapter.send(String(params.text));
            result = adapter.snapshot();
            break;
          case "steer":
            await adapter.steer(String(params.text));
            result = true;
            break;
          case "externalChanged":
            result = await adapter.externalChanged();
            break;
          case "checkExternal":
            await adapter.checkExternal();
            result = true;
            break;
          case "abort":
            result = await adapter.abort();
            break;
          case "navigate":
            result = await adapter.navigate(String(params.entryId));
            break;
          case "fork":
            result = await adapter.fork(String(params.entryId));
            break;
          case "append":
            result = await adapter.append(String(params.type), params.data);
            break;
          case "options":
            result = await adapter.options(
              params.model as { provider: string; id: string } | undefined,
              params.thinking as string | undefined,
            );
            break;
          case "label":
            result = await adapter.label(
              String(params.entryId),
              String(params.label),
            );
            break;
          case "compact":
            result = await adapter.compact();
            break;
          case "respond":
            adapter.respond(
              String(params.uiId),
              params.value as string | boolean | null,
            );
            result = true;
            break;
          default:
            throw new Error("Unknown Host method");
        }
      }
      parent.postMessage({ id: data.id, ok: true, result });
    } catch (e) {
      parent.postMessage({ id: data.id, ok: false, error: failure(e) });
    }
    return;
  }
  try {
    const cwd = String(data.cwd),
      agentDir = String(data.agentDir);
    const offline = await offlineRuntime(agentDir);
    const settingsManager = SettingsManager.inMemory({
      compaction: { enabled: false },
      retry: { enabled: false },
    });
    const resourceLoader = new DefaultResourceLoader({
      cwd,
      agentDir,
      settingsManager,
      noExtensions: true,
      noSkills: true,
      noPromptTemplates: true,
      noThemes: true,
      noContextFiles: true,
    });
    await resourceLoader.reload();
    const { session } = await createAgentSession({
      cwd,
      agentDir,
      modelRuntime: offline.runtime,
      model: offline.model,
      resourceLoader,
      settingsManager,
      sessionManager: SessionManager.create(cwd, agentDir),
      tools: ["read"],
    });
    const events: string[] = [];
    session.subscribe((e) => events.push(e.type));
    await session.bindExtensions({ mode: "json" });
    offline.tool("read", { path: "probe.txt" }, "SDK_PROBE_OK");
    await session.prompt("Read probe.txt");
    parent.postMessage({
      id: data.id,
      ok: true,
      result: {
        node: process.versions.node,
        events,
        sessionFile: session.sessionFile,
        messages: session.messages,
        requests: offline.requests.length,
      },
    });
    session.dispose();
  } catch (e) {
    parent.postMessage({ id: data.id, ok: false, error: String(e) });
  }
});
