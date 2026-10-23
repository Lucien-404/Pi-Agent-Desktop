import {
  McpClient,
  StdioTransport,
  StreamableHttpTransport,
} from "@earendil-works/pi-mcp";
import type { ToolDefinition } from "@earendil-works/pi-coding-agent";
import { Type } from "@earendil-works/pi-ai";
import { z } from "zod";

const serverSchema = z
  .object({
    command: z.string().optional(),
    args: z.array(z.string()).optional(),
    cwd: z.string().optional(),
    env: z.record(z.string(), z.string()).optional(),
    url: z.string().optional(),
    headers: z.record(z.string(), z.string()).optional(),
    enabled: z.boolean().optional(),
  })
  .passthrough();
export type McpConfig = z.infer<typeof serverSchema>;
const expand = (text: string) => {
  if (text.startsWith("!"))
    throw new Error("MCP 命令形式的凭据解析暂不支持，请使用环境变量");
  return text.replace(/\$\{([A-Za-z_][A-Za-z0-9_]*)\}/g, (_m, key: string) => {
    const value = process.env[key];
    if (value === undefined) throw new Error(`MCP 缺少环境变量 ${key}`);
    return value;
  });
};

/** Selection happens BEFORE parsing/expanding/connecting any server configuration. */
export async function connectMcp(
  config: Record<string, unknown>,
  allowed: string[],
  cwd: string,
) {
  const clients: McpClient[] = [];
  const tools: ToolDefinition[] = [];
  const warnings: string[] = [];
  const names = allowed.includes("*") ? Object.keys(config) : allowed;
  const normalized = new Set<string>();
  try {
    for (const name of names) {
      if (!/^[\w-]+$/.test(name) || normalized.has(name.replace(/-/g, "_")))
        throw new Error(`MCP 名称非法或有歧义：${name}`);
      normalized.add(name.replace(/-/g, "_"));
      if (config[name] === undefined) {
        warnings.push(
          `MCP ${name} 尚未配置，已停用该服务的工具；其他能力仍可使用。`,
        );
        continue;
      }
      const spec = serverSchema.parse(config[name]);
      if (spec.enabled === false) {
        warnings.push(
          `MCP ${name} 未启用，已停用该服务的工具；其他能力仍可使用。`,
        );
        continue;
      }
      const client = new McpClient({
        name: "pi-agent-desktop",
        version: "0.1.0",
        requestTimeoutMs: 30000,
      });
      clients.push(client);
      const expandMap = (map?: Record<string, string>) =>
        map &&
        Object.fromEntries(Object.entries(map).map(([k, v]) => [k, expand(v)]));
      const command = spec.command && expand(spec.command);
      const args = spec.args?.map(expand);
      const env = expandMap(spec.env);
      const headers = expandMap(spec.headers);
      if (!command && !spec.url)
        throw new Error(`MCP ${name} 缺少 command / url`);
      let listed: Awaited<ReturnType<McpClient["listTools"]>>;
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        const initialize = async () => {
          if (command)
            await client.connect(
              new StdioTransport({
                command,
                args,
                cwd: spec.cwd || cwd,
                env,
                stderr: "pipe",
              }),
            );
          else if (spec.url)
            await client.connect(
              new StreamableHttpTransport({
                url: spec.url,
                headers,
              }),
            );
          return client.listTools();
        };
        listed = await Promise.race([
          initialize(),
          new Promise<never>((_resolve, reject) => {
            timer = setTimeout(
              () => reject(new Error("MCP initialization timeout")),
              8000,
            );
          }),
        ]);
      } catch {
        await client.close().catch(() => {});
        warnings.push(
          `MCP ${name} 连接失败，已停用该服务的工具；Agent 已继续切换。启动服务后重新激活此 Agent 即可重连。`,
        );
        continue;
      } finally {
        clearTimeout(timer);
      }
      for (const tool of listed) {
        if (!/^\w+$/.test(tool.name))
          throw new Error(`MCP 工具名称暂不支持：${tool.name}`);
        const toolName = `mcp__${name.replace(/-/g, "_")}__${tool.name}`;
        tools.push({
          name: toolName,
          label: `${name} / ${tool.name}`,
          description: tool.description || tool.name,
          parameters: Type.Unsafe(tool.inputSchema),
          execute: async (_id, args, signal) => {
            const result = await client.callTool(
              tool.name,
              args as Record<string, unknown>,
              { signal },
            );
            return {
              content: result.content.filter(
                (c) => c.type === "text" || c.type === "image",
              ),
              details: { isError: result.isError },
            };
          },
        });
      }
    }
    return {
      tools,
      warnings,
      close: async () => {
        await Promise.allSettled(clients.map((c) => c.close()));
      },
    };
  } catch (e) {
    await Promise.allSettled(clients.map((c) => c.close()));
    throw e;
  }
}
