# Using Kumiki with an AI Agent

Kumiki is made to be written by an agent, and what an agent needs in order to write it ships with the CLI. This page is how to put your agent onto it.

## What the agent reads

Everything comes from the `kumiki` the project has installed, so it describes the compiler that will run — not the version the agent met in training, and not whatever a search turns up.

| Command | What it prints |
|---|---|
| `kumiki skills` | the skills this version ships, each with when to read it |
| `kumiki skills get author` | the 7 layers, a whole program to copy the syntax from, which spec document answers what, and the idioms that trip people up |
| `kumiki skills get debug` | how to read a diagnostic, what `kumiki fix` repairs, and how to chase an app that checks but misbehaves |
| `kumiki skills get iterate` | how to turn requirements into a scenario and loop until it passes, and how a headless run answers HTTP |
| `kumiki skills get embed` | how to put an app into a page another tool builds: the Vite plugin, `kumiki build --module`, `mount`, a custom element |
| `kumiki explain E0201` | one diagnostic: the rule, why it exists, and the fix |
| `kumiki spec` | the spec documents, with their sizes and where the files are |

An agent that has only been told "this is a Kumiki project, run `npx kumiki skills`" has what it needs. The rest of this page makes it find that on its own.

## Install the skill

The skill is one short page. It tells an agent when Kumiki's instructions apply and that they are read from the CLI; it holds none of them itself, so it does not go stale when you upgrade `kumiki`.

::: code-group

```sh [Any agent]
npx skills add kumikijs/Kumiki
```

```text [Claude Code plugin]
/plugin install kumiki --marketplace kumikijs/Kumiki
```

:::

`npx skills` installs it for the coding agents the project uses. The Claude Code line needs Claude Code 2.1.275 or later; before that, run `/plugin marketplace add kumikijs/Kumiki` and then `/plugin install kumiki@kumiki`.

## Or say it in AGENTS.md

An instruction file is in the agent's context from the first turn, while a skill is read when the agent decides it applies. If your agent works on `.kumiki` files without reading the skill, put the pointer where it cannot be missed — `AGENTS.md`, `CLAUDE.md`, or whatever your agent reads:

```md
## Kumiki

This project has Kumiki programs (`.kumiki` files). Before writing or changing one, run
`npx kumiki skills` and read the skill that fits the task. An app is not done until
`npx kumiki smoke` passes, and its scenario with `npx kumiki run` when it has one.
```

## Give the agent the tools over MCP

`@kumikijs/mcp` offers check, build, smoke, scenario runs, the per-definition edits, the skills, diagnostic entries and the spec as MCP tools, for an agent that does not run shell commands:

```json
{
  "mcpServers": {
    "kumiki": { "command": "npx", "args": ["-y", "@kumikijs/mcp"] }
  }
}
```

The server answers from the skills and the spec of its own version. To keep that the project's version, install `@kumikijs/mcp` in the project beside `kumiki` and run `npx kumiki-mcp` instead. Its [README](https://github.com/kumikijs/Kumiki/blob/main/packages/mcp/README.md) lists the tools.

## What to expect from the agent

- **It installs the CLI in the project.** `npm i -D kumiki`, so that it compiles with the version your scripts use. The CLI needs Node 24 or later.
- **It proves the app runs.** `kumiki check` and `kumiki build` cover syntax, types and codegen; `kumiki smoke` mounts the app and drives it; a scenario run with `kumiki run` asserts what the app does. An agent that stops at `check` has not finished — the skills say so, and it is worth saying in your own instructions too.
- **It leaves the proof in the repository.** The scenario (`app.scenario.json`) and, for an app that sends requests, the responses `smoke` answers them with (`app.http.json`) sit beside the source. Review them as you would tests: they are what the next change is checked against.
