import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { z } from "zod";
import type { QaAgent, QaTool } from "../core/index";

export const MCP_CLIENT_INFO = { name: "kde-je-balik-eval", version: "1.0.0" };

/**
 * The tools an MCP server offers, as Q&A tools: each `run` is a `tools/call`
 * over the client's transport. The input schema is rebuilt from the JSON
 * Schema the server listed, so the agent sees what any MCP client would see.
 * A result marked as an error throws, as an in-process tool would.
 */
export async function mcpQaTools(client: Client): Promise<QaTool[]> {
  const { tools } = await client.listTools();
  return tools.map((tool) => ({
    name: tool.name,
    description: tool.description ?? "",
    inputSchema: z.fromJSONSchema(tool.inputSchema as Parameters<typeof z.fromJSONSchema>[0]) as z.ZodObject,
    async run(input) {
      const result = await client.callTool({ name: tool.name, arguments: input as Record<string, unknown> });
      const text = result.content
        .flatMap((block) => (block.type === "text" ? [block.text] : []))
        .join("");
      if (result.isError) throw new Error(text || `${tool.name} failed`);
      return JSON.parse(text) as unknown;
    },
  }));
}

/** An MCP client connected over Streamable HTTP. */
export async function connectMcpHttp(url: URL): Promise<Client> {
  const client = new Client(MCP_CLIENT_INFO);
  await client.connect(new StreamableHTTPClientTransport(url));
  return client;
}

/**
 * `agent`, answering with `tools` in place of the ones the core hands it.
 * Used to run `ask` with the same tools served over MCP.
 */
export function answeringWith(agent: QaAgent, tools: QaTool[]): QaAgent {
  return { answer: (request) => agent.answer({ ...request, tools }) };
}
