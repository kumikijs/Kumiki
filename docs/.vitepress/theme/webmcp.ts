export interface PlaygroundApi {
  compileSource(source: string): unknown;
  listExamples(): string[];
  loadExample(name: string): boolean;
  setSource(source: string): unknown;
}

export interface WebMcpTool {
  name: string;
  description: string;
  inputSchema?: object;
  annotations?: { readOnlyHint?: boolean };
  execute: (input: Record<string, unknown>) => unknown;
}

export interface ModelContext {
  registerTool(tool: WebMcpTool, options?: object): void;
  unregisterTool?(name: string): void;
}

export interface PlaygroundToolHost {
  bind(mc: ModelContext | undefined, api: PlaygroundApi): void;
  release(api: PlaygroundApi): void;
}

const DIAGNOSTIC_SHAPE =
  'Each diagnostic is {code, kind, message, line, col, severity}, as the @kumikijs/mcp server returns it; severity is "error" (the program does not compile) or "warning" (reported, but it still compiles and previews); codes per spec/errors.md. Some also carry one of the fields naming which repair applies (the one kumiki fix decides by), set only where it applies: unrendered on E0129, accessor on E0218, endedScope or laterScope on E0103, untaggedType on E0116, nearestSection on E0714, missingArms on W0232, decoder on W0236, and didYouMean on E0103, E0105, E0108, E0117 and E0801; branch on it rather than on the wording of the message. A program that does not compile lists its warnings, then its errors. When the compiler itself throws, the one diagnostic is an "internal-error" at 1:1.';

export function createPlaygroundToolHost(): PlaygroundToolHost {
  let active: PlaygroundApi | null = null;
  let registered = false;
  let context: ModelContext | null = null;

  const notMounted = () => ({
    ok: false,
    error: "playground is not mounted; open the Playground page first",
  });

  const tools: WebMcpTool[] = [
    {
      name: "kumiki_compile",
      description: `Compile the given Kumiki source. Returns {ok: true, jsBytes, diagnostics} when it compiles (warnings do not stop it), or {ok: false, diagnostics} when it does not. ${DIAGNOSTIC_SHAPE}`,
      annotations: { readOnlyHint: true },
      inputSchema: {
        type: "object",
        properties: { source: { type: "string", description: "Kumiki source text" } },
        required: ["source"],
      },
      execute: (input) =>
        active ? active.compileSource(String(input.source ?? "")) : notMounted(),
    },
    {
      name: "kumiki_list_examples",
      description: "List the feature examples available in the playground.",
      annotations: { readOnlyHint: true },
      inputSchema: { type: "object", properties: {} },
      execute: () => (active ? active.listExamples() : notMounted()),
    },
    {
      name: "kumiki_load_example",
      description: "Load a named feature example into the playground editor and preview it.",
      inputSchema: {
        type: "object",
        properties: {
          name: { type: "string", description: "Example file name, e.g. 13-list.kumiki" },
        },
        required: ["name"],
      },
      execute: (input) => {
        if (!active) return notMounted();
        const name = String(input.name ?? "");
        return active.loadExample(name) ? `loaded ${name}` : `not found: ${name}`;
      },
    },
    {
      name: "kumiki_set_source",
      description: `Replace the playground editor's source with the given Kumiki code and preview it. Answers "ok" when it previews with no diagnostics; "ok (<n> warnings)" and, on the next line, the warnings as a JSON list when it previews with warnings; or the diagnostics as a JSON list when it does not compile. ${DIAGNOSTIC_SHAPE}`,
      inputSchema: {
        type: "object",
        properties: { source: { type: "string" } },
        required: ["source"],
      },
      execute: (input) => (active ? active.setSource(String(input.source ?? "")) : notMounted()),
    },
  ];

  return {
    bind(mc, api) {
      active = api;
      if (registered || !mc?.registerTool) return;
      registered = true;
      context = mc;
      for (const tool of tools) mc.registerTool(tool);
    },
    release(api) {
      if (active !== api) return;
      active = null;
      if (registered && context?.unregisterTool) {
        for (const tool of tools) context.unregisterTool(tool.name);
        registered = false;
        context = null;
      }
    },
  };
}

// Page-global host shared by every Playground mount in this document.
export const playgroundToolHost: PlaygroundToolHost = createPlaygroundToolHost();
