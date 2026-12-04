import { request } from "node:http";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { afterEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { InMemoryRepository } from "../src/adapters/in-memory-repository";
import { answeringWith, connectMcpHttp, MCP_CLIENT_INFO, mcpQaTools } from "../src/adapters/mcp-client-tools";
import { serveMcpOverHttp, type McpHttpServer } from "../src/adapters/mcp-server";
import { RecordedLlmClient } from "../src/adapters/recorded-llm-client";
import { RecordedQaAgent } from "../src/adapters/recorded-qa-agent";
import { StaticMailSource } from "../src/adapters/static-mail-source";
import { createCore, type QaAgent, type QaTool } from "../src/core/index";
import { allEmailIds, loadEmails, loadMailboxRecordings, loadQaRecordings, loadQuestions } from "./fixtures/load";

const { now, questions } = loadQuestions();

/** The whole fixture mailbox, ingested into an in-memory repository. */
async function trackedCore(qa?: QaAgent) {
  const ids = allEmailIds();
  const core = createCore({
    mailSource: new StaticMailSource(loadEmails(ids)),
    llm: new RecordedLlmClient(loadMailboxRecordings(ids)),
    repository: new InMemoryRepository(),
    qa,
    now: () => new Date(now),
  });
  await core.ingest();
  return core;
}

const open: { close(): Promise<void> }[] = [];
afterEach(async () => {
  await Promise.all(open.splice(0).map((c) => c.close()));
});

/** The fixture mailbox's tools, served over Streamable HTTP, and a client connected to them. */
async function overHttp() {
  const server: McpHttpServer = await serveMcpOverHttp((await trackedCore()).qaTools());
  open.push(server);
  const client = await connectMcpHttp(server.url);
  open.unshift(client);
  return { server, client };
}

describe("MCP server: the Q&A agent's read-only tools", () => {
  it("lists exactly the tools ask uses, each marked read-only, over Streamable HTTP", async () => {
    const { client } = await overHttp();
    const { tools } = await client.listTools();

    expect(tools.map((t) => t.name).sort()).toEqual(["get_order", "list_orders"]);
    for (const tool of tools) {
      expect(tool.annotations).toMatchObject({ readOnlyHint: true, destructiveHint: false });
    }
  });

  it("returns the same tool results as the in-process tools", async () => {
    const { client } = await overHttp();
    const local = (await trackedCore()).qaTools();
    const remote = await mcpQaTools(client);
    const run = (tools: typeof local, name: string, input: unknown) => tools.find((t) => t.name === name)!.run(input);

    expect(await run(remote, "list_orders", { which: "all" })).toEqual(await run(local, "list_orders", { which: "all" }));
    expect(await run(remote, "get_order", { merchantOrderNumber: "KL-204871" })).toEqual(
      await run(local, "get_order", { merchantOrderNumber: "KL-204871" }),
    );
  });

  it("gives the agent the same tool names, descriptions and input schemas as the in-process tools", async () => {
    const { client } = await overHttp();
    const view = (tools: QaTool[]) =>
      tools
        .map((t) => ({ name: t.name, description: t.description, schema: z.toJSONSchema(t.inputSchema) }))
        .sort((a, b) => a.name.localeCompare(b.name));

    expect(view(await mcpQaTools(client))).toEqual(view((await trackedCore()).qaTools()));
  });

  it("refuses input that does not fit a tool's schema", async () => {
    const { client } = await overHttp();
    const result = await client.callTool({ name: "list_orders", arguments: { which: "delete" } });

    expect(result.isError).toBe(true);
  });

  it("answers a status question through ask with the MCP tools", async () => {
    const { client } = await overHttp();
    const question = questions.find((q) => q.id === "status-hair-mask")!.question;
    const recorded = new RecordedQaAgent(loadQaRecordings(["status-hair-mask"]));
    const core = await trackedCore(answeringWith(recorded, await mcpQaTools(client)));

    const answer = await core.ask(question);

    expect(answer.kind).toBe("answer");
    expect(answer.orders).toEqual([
      expect.objectContaining({ merchantOrderNumber: "KL-204871", status: "Ready for pickup", deadline: "2026-11-28" }),
    ]);
  });

  it("refuses a request whose Host is not localhost", async () => {
    const { server } = await overHttp();
    // fetch() will not send a Host header of its own choosing; node:http will.
    const status = await new Promise<number | undefined>((resolve, reject) => {
      const req = request(server.url, {
        method: "POST",
        headers: { host: "evil.example", "content-type": "application/json", accept: "application/json, text/event-stream" },
      });
      req.on("response", (res) => {
        res.resume();
        resolve(res.statusCode);
      });
      req.on("error", reject);
      req.end(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }));
    });

    expect(status).toBe(403);
  });

  it("serves the Demo mailbox over stdio", async () => {
    const client = new Client(MCP_CLIENT_INFO);
    await client.connect(
      new StdioClientTransport({
        command: process.execPath,
        args: ["--import", "tsx", join("scripts", "mcp-server.ts"), "--transport", "stdio"],
        env: { PATH: process.env.PATH ?? "", REPOSITORY: "memory" },
        stderr: "ignore",
      }),
    );
    open.push(client);

    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(["get_order", "list_orders"]);
    const getOrder = (await mcpQaTools(client)).find((t) => t.name === "get_order")!;
    expect(await getOrder.run({ merchantOrderNumber: "KL-204871" })).toMatchObject({
      merchantName: "Kosmetika Lípa",
      status: "Ready for pickup",
    });
  }, 30_000);
});
