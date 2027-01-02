# Playground

You can edit, compile and preview Kumiki in the browser. The compiler and the runtime run inside the browser: edit on the left, and the result appears on the right.

<Playground />

## WebMCP

This page exposes tools to browsers and agents that support [WebMCP](https://github.com/webmachinelearning/webmcp).

| Tool | Purpose |
|---|---|
| `kumiki_compile` | Compiles the given Kumiki source and returns success/failure and diagnostics (read-only) |
| `kumiki_list_examples` | Returns the list of the playground's per-feature examples (read-only) |
| `kumiki_load_example` | Loads an example into the editor by name |
| `kumiki_set_source` | Replaces the editor's source and previews it |

For local CLI / editor integration, there is also the [`@kumikijs/mcp`](https://github.com/kumikijs/Kumiki/tree/main/packages/mcp) server that runs over stdio.
