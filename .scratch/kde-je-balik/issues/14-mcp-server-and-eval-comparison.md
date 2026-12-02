# 14: MCP server for the repository read tools, plus eval comparison

**What to build:** The repository's read tools used by `ask` are also exposed as an MCP server (official TypeScript SDK), usable from any MCP client over stdio (local/private) or Streamable HTTP (remote). The Q&A eval can run with in-process tools or MCP tools and reports both side by side.

**Blocked by:** 05 (`ask` and Q&A eval)

**Status:** ready-for-agent

- [ ] An MCP server exposes the same read-only tools `ask` uses, and no write tools
- [ ] It runs over stdio and over Streamable HTTP
- [ ] An MCP client can list the tools and answer a status question against the in-memory repository
- [ ] The eval command can run Q&A with in-process or MCP tools and prints both score sets together
- [ ] The comparison result is recorded next to the baselines

## Comments
