/**
 * The Q&A agent's read-only tools (`list_orders`, `get_order`) as an MCP server.
 * It offers no write tool: an MCP client can read tracked Orders and change nothing.
 *
 *   pnpm mcp                                  Demo mailbox over stdio
 *   pnpm mcp --transport http [--port 3333]   Demo mailbox over Streamable HTTP at /mcp
 *   pnpm mcp --mailbox personal               Personal mode's tracked Orders, stdio only
 *
 * The Demo mailbox is built from recorded extractions, in memory unless
 * REPOSITORY=postgres: no model call. Personal mode reads its database only,
 * never Gmail or the model, and is never served over HTTP.
 *
 * HTTP binds 127.0.0.1 and accepts only localhost Host and Origin headers. To
 * serve it remotely, put it behind a proxy that authenticates callers, bind
 * with --host and list the public hostname in MCP_ALLOWED_HOSTS (comma-separated).
 *
 * stdout belongs to the MCP protocol over stdio; this script logs to stderr only.
 */
import { StdioServerTransport } from "@modelcontextprotocol/server/stdio";
import { createMcpServer, LOCALHOST_NAMES, serveMcpOverHttp } from "../src/adapters/mcp-server";
import { createCore } from "../src/core/index";
import { demoDeps } from "../lib/demo-deps";
import { personalDeps } from "../lib/personal-deps";

function arg(name: string, fallback: string): string {
  const i = process.argv.indexOf(`--${name}`);
  return i === -1 ? fallback : process.argv[i + 1]!;
}

const transport = arg("transport", "stdio");
const mailbox = arg("mailbox", "demo");
if (transport !== "stdio" && transport !== "http") throw new Error("--transport is stdio or http");
if (mailbox !== "demo" && mailbox !== "personal") throw new Error("--mailbox is demo or personal");
if (mailbox === "personal" && transport !== "stdio") {
  throw new Error("Personal mode's Orders are served over stdio only, never over HTTP");
}

let core;
if (mailbox === "demo") {
  core = createCore(demoDeps());
  await core.ingest();
} else {
  // Reading tracked Orders never fetches or extracts mail.
  core = createCore(personalDeps());
}
const tools = core.qaTools();

if (transport === "stdio") {
  await createMcpServer(tools).connect(new StdioServerTransport());
  console.error(`MCP server (${mailbox} mailbox) on stdio`);
} else {
  const extra = (process.env.MCP_ALLOWED_HOSTS ?? "").split(",").map((h) => h.trim()).filter(Boolean);
  const server = await serveMcpOverHttp(tools, {
    host: arg("host", "127.0.0.1"),
    port: Number(arg("port", "3333")),
    allowedHosts: [...LOCALHOST_NAMES, ...extra],
  });
  console.error(`MCP server (${mailbox} mailbox) at ${server.url}`);
  const stop = () => void server.close().then(() => process.exit(0));
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
}
