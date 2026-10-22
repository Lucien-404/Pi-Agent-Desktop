/** Provider tool schemas and choices are checked independently of Pi's mutable active tools. */
type Payload = Record<string, any>;
const object = (value: unknown): value is Payload => value !== null && typeof value === "object" && !Array.isArray(value);
const toolName = (tool: Payload): unknown => tool.function?.name ?? tool.name ?? tool.toolSpec?.name ?? tool.tool?.name;

/** Save canonical serialized conversation/schema fields before the public hook chain runs. */
export function snapshotRequest(payload: unknown): Payload {
  if (!object(payload)) return {};
  const snapshot: Payload = {};
  for (const key of ["messages", "input", "contents", "tools", "functions"]) {
    if (Array.isArray(payload[key])) snapshot[key] = structuredClone(payload[key]);
  }
  if (typeof payload.input === "string") snapshot.input = payload.input;
  if (Array.isArray(payload.toolConfig?.tools)) snapshot.toolConfig = { tools: structuredClone(payload.toolConfig.tools) };
  if (object(payload.config)) snapshot.config = snapshotRequest(payload.config);
  return snapshot;
}

/** Provider hooks can change request options/instructions, but cannot replace canonical conversation ownership. */
export function restoreRequest(payload: unknown, snapshot: Payload): unknown {
  if (!object(payload)) throw new TypeError("Provider hooks must return an object request payload.");
  for (const key of ["messages", "input", "contents"]) {
    if (!Array.isArray(snapshot[key])) {
      if (key === "input" && typeof snapshot.input === "string") payload.input = snapshot.input;
      else delete payload[key];
      continue;
    }
    const isInstruction = (item: any) => (item?.type === undefined || item?.type === "message") &&
      (item?.role === "system" || item?.role === "developer");
    const instructions = key === "contents" ? [] : (Array.isArray(payload[key]) ? payload[key].filter(isInstruction) : []);
    payload[key] = [...instructions, ...structuredClone(snapshot[key]).filter((item: any) => !isInstruction(item))];
  }
  for (const key of ["tools", "functions"]) {
    if (Array.isArray(snapshot[key])) payload[key] = structuredClone(snapshot[key]);
    else delete payload[key];
  }
  if (snapshot.toolConfig) payload.toolConfig = { ...payload.toolConfig, tools: structuredClone(snapshot.toolConfig.tools) };
  else if (object(payload.toolConfig)) delete payload.toolConfig.tools;
  if (snapshot.config) {
    if (!object(payload.config)) payload.config = {};
    restoreRequest(payload.config, snapshot.config);
  }
  return payload;
}

export function filterPayloadTools(payload: unknown, allowed: ReadonlySet<string>): unknown {
  if (!object(payload)) return payload;
  const p = payload;
  if (object(p.config)) filterPayloadTools(p.config, allowed);
  const permitted = (tool: unknown): boolean => object(tool) && typeof toolName(tool) === "string" && allowed.has(toolName(tool) as string);
  if (Array.isArray(p.input)) {
    const removedSearches = new Set<string>();
    p.input = p.input.filter((item: unknown) => {
      if (!object(item) || !["additional_tools", "tool_search_output"].includes(item.type) || !Array.isArray(item.tools)) return true;
      item.tools = item.tools.filter(permitted);
      if (item.tools.length) return true;
      if (item.type === "tool_search_output") removedSearches.add(item.call_id);
      return false;
    }).filter((item: any) => item?.type !== "tool_search_call" || !removedSearches.has(item.call_id));
  }
  if (Array.isArray(p.tools)) {
    p.tools = p.tools.flatMap((tool: unknown) => {
      if (!object(tool)) return [];
      const key = "functionDeclarations" in tool ? "functionDeclarations" : "function_declarations";
      if (Array.isArray(tool[key])) {
        const declarations = tool[key].filter(permitted);
        return declarations.length ? [{ ...tool, [key]: declarations }] : [];
      }
      return permitted(tool) ? [tool] : [];
    });
    if (!p.tools.length) delete p.tools;
  }
  if (Array.isArray(p.functions)) {
    p.functions = p.functions.filter(permitted);
    if (!p.functions.length) delete p.functions;
  }
  for (const key of ["tool_choice", "function_call"]) {
    const choice = p[key];
    if (object(choice)) {
      if (choice.type === "allowed_tools" && Array.isArray(choice.tools)) {
        choice.tools = choice.tools.filter(permitted);
        if (!choice.tools.length) delete p[key];
      } else if (toolName(choice) !== undefined && !permitted(choice)) delete p[key];
    }
    if (!p.tools && !p.functions) delete p[key];
  }
  if (!p.tools && !p.functions) delete p.parallel_tool_calls;

  for (const configKey of ["toolConfig", "tool_config"]) {
    const config = p[configKey];
    if (!object(config)) continue;
    if (Array.isArray(config.tools)) {
      config.tools = config.tools.filter(permitted);
      if (!config.tools.length) { delete p[configKey]; continue; }
      if (object(config.toolChoice) && toolName(config.toolChoice) !== undefined && !permitted(config.toolChoice)) {
        delete config.toolChoice;
      }
    }
    const calling = config.functionCallingConfig ?? config.function_calling_config;
    if (!object(calling)) continue;
    for (const namesKey of ["allowedFunctionNames", "allowed_function_names"]) {
      if (!Array.isArray(calling[namesKey])) continue;
      calling[namesKey] = calling[namesKey].filter((name: unknown) => typeof name === "string" && allowed.has(name));
      if (!calling[namesKey].length) delete calling[namesKey];
    }
    if (!p.tools && !config.tools) delete p[configKey];
  }
  return payload;
}
