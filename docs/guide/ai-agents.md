# Using Kumiki with an AI Agent

Kumiki is made to be written by an agent, and what an agent needs in order to write it ships with the CLI. This page shows how to have your agent use Kumiki.

## What the agent reads

All of it comes from the `kumiki` installed in the project.

| Command | What it prints |
|---|---|
| `kumiki skills` | the skills this version ships, each with when to read it |
| `kumiki skills get author` | the 7 layers, a whole program to copy the syntax from, which page of the spec answers what, and the idioms that trip people up |
| `kumiki skills get debug` | how to read a diagnostic, what `kumiki fix` repairs, and how to chase an app that checks but misbehaves |
| `kumiki skills get iterate` | how to turn requirements into a scenario and loop until it passes, and how a headless run answers HTTP |
| `kumiki skills get embed` | how to put an app into a page another tool builds: the Vite plugin, `kumiki build --module`, `mount`, a custom element |
| `kumiki explain E0201` | one diagnostic: the rule, an example that breaks it, and the fix |
| `kumiki spec` | the pages of the spec; `kumiki spec language/types` prints one, and `kumiki spec --search form error` finds a section |

An agent that has only been told "this is a Kumiki project, run `npx kumiki skills`" has what it needs.

## Install the skill

The skill is one short page. It tells an agent when Kumiki's instructions apply, and that they are read from the CLI.

::: code-group

```sh [Any agent]
npx skills add kumikijs/Kumiki
```

```text [Claude Code plugin]
/plugin install kumiki --marketplace kumikijs/Kumiki
```

:::

`npx skills` installs it for the coding agents the project uses.

## Or say it in AGENTS.md

If your agent works on `.kumiki` files without reading the skill, put this where the agent cannot miss it:

```md
## Kumiki

This project has Kumiki programs (`.kumiki` files). Before writing or changing one, run
`npx kumiki skills` and read the skill that fits the task. An app is not done until
`npx kumiki smoke` passes, and its scenario with `npx kumiki run` when it has one.
```

## Give the agent the tools over MCP

`@kumikijs/mcp` offers check, build, smoke, scenario runs, the per-definition edits, the skills, diagnostic entries and the spec as MCP tools:

```json
{
  "mcpServers": {
    "kumiki": { "command": "npx", "args": ["-y", "@kumikijs/mcp"] }
  }
}
```

To keep the MCP server at the project's version, install `@kumikijs/mcp` in the project and run `npx kumiki-mcp` instead.

## What to expect from the agent

- **It installs the CLI in the project.** `npm i -D kumiki`, so that it compiles with the version your scripts use. The CLI needs Node 24 or later.
- **It proves the app runs.** `kumiki check` and `kumiki build` cover syntax, types and codegen; `kumiki smoke` mounts the app and drives it; a scenario run with `kumiki run` asserts what the app does ([Verifying an App](./verifying.md)).
- **It leaves the proof in the repository.** The scenario (`app.scenario.json`) and, for an app that sends requests, the responses `smoke` answers them with (`app.http.json`) sit beside the source. Review them as you would tests.
