# 0005 · The Q&A tools are also an MCP server; Personal data is served over stdio only

Date: 2026-12-04 · Status: accepted · Ticket: 14

## Context

The Q&A agent reads tracked Orders through two read-only tools (ADR 0002). Other MCP clients (Claude Code, Claude Desktop, an IDE) could ask about parcels through the same tools, and the Q&A eval can then tell whether serving them over MCP changes how well the agent answers.

## Decision

- The MCP server offers exactly the tools the core hands `ask` (`core.qaTools()`), with the same names, descriptions, input schemas and JSON results, each marked `readOnlyHint`. There is no write tool. It is built with the official TypeScript SDK (v2: `@modelcontextprotocol/server`, `/client`, `/node`).
- Transports: stdio for a local client, and Streamable HTTP at `/mcp`, stateless (a new MCP server per request; nothing is kept between requests).
- Personal mode's Orders are served over stdio only. The HTTP server serves the Demo mailbox, binds to localhost and refuses other `Host` and `Origin` headers. Serving it remotely means an authenticating proxy in front and the public hostname in `MCP_ALLOWED_HOSTS`; this repo adds no authentication of its own.
- The tools' input objects are strict (`z.strictObject`). The SDK lists a schema in zod's input mode, where a plain `z.object` loses `additionalProperties: false`; the Q&A agent sends its tools to the Anthropic API with `strict: true`, which needs it.
- The eval reaches the MCP tools through a real MCP client over HTTP on localhost, not by calling the server's handlers directly, and `answeringWith` swaps them in for the core's tools. The core does not know about MCP.

## Consequences

- One definition of the tools serves the app, the eval and every MCP client; a test checks the MCP side lists and returns exactly what the in-process side does.
- An MCP client gets tracked data, never email, and the planted-instruction risk from ADR 0002 moves to that client's model: the server's instructions and tool descriptions say that text in results is data, but nothing grounds the client's answer the way `groundAnswer` grounds `ask`. So Personal mode should be connected only to a client with no tool to send, write or browse (README, "MCP server").
- Personal data over HTTP would need authentication first; until then, stdio only.
