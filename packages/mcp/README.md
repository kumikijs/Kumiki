# @kumikijs/mcp

English · [日本語](./README.ja.md)

Exposes the Kumiki compiler and the AI editing toolchain as an **MCP (Model Context Protocol) server**. From editors or AI agents, you can check, build, navigate, edit, and look up the spec for Kumiki programs.

## Tools

<!-- tools:start -->

| Tool | Purpose |
|---|---|
| `kumiki_check` | Parse + type-check `source` or `path` and return diagnostics |
| `kumiki_build` | Compile to a self-contained JS module (runtime inlined), or with `outDir` write the files that `kumiki build` writes |
| `kumiki_smoke` | Mount to a headless DOM and operate the UI to detect runtime exceptions, empty rendering, and unhandled rejections (the layer check/build don't catch) |
| `kumiki_run_scenario` | Drive the app with a scenario (operation sequence + state assertions), returning a trace: for each step its errors, the slots it changed and the effects it emitted with their input, and the page's text where a step failed. The substrate for the human-free generate → run → observe → fix loop |
| `kumiki_test` | Run the file's `test` definitions and return a pass/fail report |
| `kumiki_list` | List definitions in a file (filterable by layer) |
| `kumiki_view` | Show a single definition (with dependencies via `withDeps`) |
| `kumiki_refs` | Search for references to a definition |
| `kumiki_add` / `kumiki_replace` / `kumiki_edit` / `kumiki_remove` / `kumiki_rename` | Edit definitions. The first `kumiki_add` at a path creates the program |
| `kumiki_patch_apply` | Apply several edits as one write, validated once after the last |
| `kumiki_fix` | Propose auto-patches for fixable diagnostics |
| `kumiki_auto_patch` | Repair the file from one failing `test`, as a proposal or written with `apply` |
| `kumiki_history` / `kumiki_revert` | The op-log entries that touched a definition, and the undoing of one or several |
| `kumiki_lock` / `kumiki_unlock` | Reserve definitions for an agent, which names itself as the `author` of its edits, and release them |
| `kumiki_episode_list` / `kumiki_episode_tail` / `kumiki_episode` | The runtime episodes logged beside the file: summaries, the latest in full, or one by id |
| `kumiki_skills_list` / `kumiki_skills_get` | The skills for writing Kumiki (`author` / `debug` / `embed` / `iterate`): one per line, or one in full as `kumiki skills get` prints it |
| `kumiki_explain` | What `kumiki explain` prints: a diagnostic's entry in the error catalog (`E0201`) |
| `kumiki_spec_list` / `kumiki_spec_get` / `kumiki_spec_search` | The spec: its pages, one per line; a page, or one section of it, as `kumiki spec` prints it; and a search over the sections |

<!-- tools:end -->

## Startup

Configuration for an MCP client (e.g. Claude Code). `npx` fetches the server and runs it; it needs Node 24 or later:

```json
{
  "mcpServers": {
    "kumiki": {
      "command": "npx",
      "args": ["-y", "@kumikijs/mcp"]
    }
  }
}
```

To pin the server to a project's version of Kumiki, install it there (`npm i -D @kumikijs/mcp`) and run its bin instead: `"args": ["kumiki-mcp"]`.

From a clone of this repository, the server runs from source:

```sh
pnpm --filter @kumikijs/mcp start
```

```json
{
  "mcpServers": {
    "kumiki": {
      "command": "node",
      "args": ["packages/mcp/src/server.ts"]
    }
  }
}
```

The skills and the spec are the ones `@kumikijs/cli` is built with, so the answers match the version installed. To read another copy of the spec, set the `KUMIKI_SPEC_DIR` environment variable.
