import { createServer } from "@kumikijs/mcp";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { RegisteredTool } from "./tool-table";

/** Every tool `@kumikijs/mcp` answers `tools/list` with, and its arguments. */
export async function registeredTools(): Promise<RegisteredTool[]> {
  const [serverSide, clientSide] = InMemoryTransport.createLinkedPair();
  const server = createServer();
  const client = new Client({ name: "kumiki-docs", version: "0" });
  await Promise.all([server.connect(serverSide), client.connect(clientSide)]);
  try {
    const { tools } = await client.listTools();
    return tools.map(({ name, inputSchema }) => {
      const required = new Set(inputSchema.required);
      return {
        name,
        args: Object.keys(inputSchema.properties ?? {}).map((arg) =>
          required.has(arg) ? arg : `${arg}?`,
        ),
      };
    });
  } finally {
    await client.close();
    await server.close();
  }
}
