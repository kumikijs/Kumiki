#!/usr/bin/env node

import { Console } from "node:console";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createServer } from "./index.ts";

async function main(): Promise<void> {
  // stdout is the protocol's, so what an app logs as a tool runs it goes to stderr too.
  globalThis.console = new Console(process.stderr);
  const server = createServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("Kumiki MCP server running on stdio");
}

main().catch((err) => {
  console.error("Fatal error starting Kumiki MCP server:", err);
  process.exit(1);
});
