# Playground

You can edit → compile → preview Kumiki in the browser. The compiler (`@kumikijs/compiler`) and runtime (`@kumikijs/runtime`) run inside the browser. Edit on the left and the result appears on the right. From `Choose an example…` you can load each example from the [feature catalog](https://github.com/kumikijs/Kumiki/tree/main/packages/examples/features).

<Playground />

## WebMCP

For [WebMCP](https://github.com/webmachinelearning/webmcp)-capable browsers/agents, this page exposes tools via `navigator.modelContext.registerTool` (effective only in supporting environments).

| Tool | Purpose |
|---|---|
| `kumiki_compile` | Compiles the given Kumiki source and returns success/failure and diagnostics (read-only) |
| `kumiki_list_examples` | Returns the list of the playground's per-feature examples (read-only) |
| `kumiki_load_example` | Loads an example into the editor by name |
| `kumiki_set_source` | Replaces the editor's source and previews it |

Each diagnostic is `{code, kind, message, line, col, severity}`, the shape the `@kumikijs/mcp` server returns, and, where one is set, carries the field `kumiki fix` decides its repair by (`unrendered`, `accessor`, `endedScope`, `laterScope`, `untaggedType`, `nearestSection`, `missingArms`, `decoder`, `didYouMean`; see [Errors](../spec/errors.md#the-form-of-an-error)). A program whose only diagnostics are warnings still compiles: the playground previews it and lists the warnings, and `kumiki_compile` answers `ok: true`. A program that does not compile lists its warnings, then its errors, as `kumiki_build` does. When the compiler itself throws, the playground shows the source with one `internal-error` diagnostic and no preview.

For local CLI / editor integration, there is also the [`@kumikijs/mcp`](https://github.com/kumikijs/Kumiki/tree/main/packages/mcp) server that runs over stdio.
