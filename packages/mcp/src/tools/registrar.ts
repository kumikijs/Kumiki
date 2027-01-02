import { nearestName } from "@kumikijs/compiler";
import type { McpServer, ToolCallback } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { AnySchema } from "@modelcontextprotocol/sdk/server/zod-compat.js";
import type { CallToolResult, ToolAnnotations } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import { errText } from "../wire.ts";

/** What a tool does to the files it is given, which a client asks before it lets one run unasked. */
const ACCESS: Record<"reads" | "adds" | "changes", ToolAnnotations> = {
  reads: { readOnlyHint: true },
  adds: { readOnlyHint: false, destructiveHint: false },
  changes: { readOnlyHint: false, destructiveHint: true },
};

export type RegisterTool = <InputArgs extends z.ZodRawShape>(
  name: string,
  config: {
    title: string;
    description: string;
    access: keyof typeof ACCESS;
    inputSchema: InputArgs;
  },
  handler: ToolCallback<InputArgs>,
) => void;

/** Every thrown error becomes the `{error: {kind, message}}` envelope with `isError` set. */
export function toolRegistrar(server: McpServer): RegisterTool {
  return (name, { title, description, access, inputSchema }, handler) => {
    const schema: AnySchema = z.strictObject(inputSchema, {
      error: (issue) =>
        issue.code === "unrecognized_keys"
          ? unknownArguments(issue.keys, Object.keys(inputSchema))
          : undefined,
    });
    const annotations = { ...ACCESS[access], openWorldHint: false };
    const run = handler as unknown as ToolCallback<AnySchema>;
    server.registerTool(
      name,
      { title, description, annotations, inputSchema: schema },
      async (args: unknown, extra): Promise<CallToolResult> => {
        try {
          return await run(args, extra);
        } catch (e) {
          return errText(e);
        }
      },
    );
  };
}

function unknownArguments(given: readonly string[], known: readonly string[]): string {
  return given
    .map((key) => {
      const near = nearestName(key, known);
      if (near !== null) return `unknown argument "${key}": did you mean "${near}"?`;
      const takes = known.length === 0 ? "none" : known.join(", ");
      return `unknown argument "${key}"; the arguments are: ${takes}`;
    })
    .join("\n");
}
