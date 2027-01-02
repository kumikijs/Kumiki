# 9.5 The MCP Server {#mcp}

`@kumikijs/mcp` is a server of the [Model Context Protocol](https://modelcontextprotocol.io/), which gives an AI agent the commands of `kumiki` as tools. It communicates over the standard input and output.

```sh
npx @kumikijs/mcp
```

When a client connects, the server tells it in which order to use the tools (`instructions`). Each tool states whether it only reads (`readOnlyHint`) and whether it changes what is already there (`destructiveHint`), so that a client can run the tools that only read without asking.

## 9.5.1 Tools {#tools}

An argument with `?` may be left out.

<!-- tools:start -->

| Tool | Arguments | Result |
|---|---|---|
| `kumiki_check` | `source?: string, path?: string, capabilities?: string[], strictA11y?: bool, strictIcons?: bool, strictSelectorId?: bool` | The [diagnostics as JSON](../errors/diagnostics.md#json), or `ok` when there is none |
| `kumiki_build` | `source?: string, path?: string, includeJs?: bool, capabilities?: string[], outDir?: string, module?: bool, minify?: bool, bundle?: bool, hash?: bool, fallback?: string, base?: string` | The size of the app, or its JavaScript with `includeJs`. With `outDir`, writes the files of the app there, as [`kumiki build`](../runtime/build.md) does |
| `kumiki_smoke` | `source?: string, path?: string, paths?: string[], capabilities?: string[]` | The result of [`kumiki smoke`](../testing/smoke.md) |
| `kumiki_run_scenario` | `scenario: object, source?: string, path?: string, capabilities?: string[]` | The result of each step of a [scenario](../testing/scenarios.md), with the `slot` definitions that changed and the effects that were emitted |
| `kumiki_test` | `path: string, filter?: string, capabilities?: string[]` | The result of each [`test`](../testing/runner.md), as JSON |
| `kumiki_fix` | `path: string, apply?: bool, only?: string, capabilities?: string[], author?: string, includeSource?: bool` | The diagnostics and their [repairs](./fix.md), and with `apply` the lines that were written. `only` is an error code |
| `kumiki_auto_patch` | `path: string, testName: string, apply?: bool, capabilities?: string[], author?: string, includeSource?: bool` | The [repair from a failed test](./fix.md#auto-patch), as JSON |
| `kumiki_list` | `path: string, layer?: string, from?: number` | The [definitions](./editing.md#read) |
| `kumiki_view` | `path: string, name: string, withDeps?: bool` | The text of a definition |
| `kumiki_refs` | `path: string, name: string, from?: number` | The places that refer to a definition |
| `kumiki_add` | `path: string, layer: string, name: string, body: string, file?: string, author?: string` | The id of the [edit](./editing.md#add) |
| `kumiki_replace` | `path: string, name: string, body: string, author?: string` | The id of the edit, and the clauses that were removed |
| `kumiki_edit` | `path: string, name: string, patch: object, author?: string` | The id of the edit |
| `kumiki_rename` | `path: string, name: string, newName: string, author?: string` | The id of the edit |
| `kumiki_remove` | `path: string, name: string \| string[], cascade?: bool, author?: string` | The id of the edit, and the definitions removed |
| `kumiki_patch_apply` | `path: string, ops: object[], author?: string` | The ids of the [edits](./editing.md#patch) |
| `kumiki_revert` | `path: string, opId: string \| string[], author?: string` | The ids of the edits that [undo](./log.md#revert) the given ones |
| `kumiki_history` | `path: string, name: string` | The [edits](./log.md) made to a definition |
| `kumiki_lock` | `path: string, agent: string, pattern: string` | [Reserves definitions](./log.md#lock) for an agent |
| `kumiki_unlock` | `path: string, agent: string` | Releases them |
| `kumiki_episode` | `path: string, episodeId: string` | An [episode](../runtime/episodes.md), as JSON |
| `kumiki_episode_list` | `path: string, limit?: number` | A summary of the latest episodes. 20 without `limit` |
| `kumiki_episode_tail` | `path: string, n?: number` | The latest episodes. 5 without `n` |
| `kumiki_skills_list` | — | The guides for AI agents |
| `kumiki_skills_get` | `name: string` | A guide |
| `kumiki_explain` | `code: string` | The entry of an error code |
| `kumiki_spec_list` | — | The pages of this specification |
| `kumiki_spec_get` | `doc: string, section?: string, outline?: bool` | A page, or a section of it. With `outline`, the headings of the page |
| `kumiki_spec_search` | `query: string` | The sections that contain all of the words |

<!-- tools:end -->

## 9.5.2 Arguments {#arguments}

| Argument | Value |
|---|---|
| `path` | The path of a [program](../language/program.md#files). When `source` may be left out, one of the two is given |
| `source` | The text of a program |
| `name` | The [qualified name](./editing.md) of a definition, such as `slot.count`. For `kumiki_add`, the name alone |
| `newName` | The new name alone |
| `ops` | Edits in the form of the [edit log](./log.md#format) |
| `author` | The name of [the agent](./log.md#agent) that makes the edit. Without it, the environment variable `KUMIKI_AUTHOR` of the server, or `agent:local` |
| `from` | The number of the first item to list, counted from 1 |
| `outDir` | The directory to write a build to. It is created when it does not exist. `module`, `minify`, `bundle`, `hash`, `fallback` and `base` are the options of [`kumiki build`](../runtime/build.md) |
| `opId` | The id of an edit, or a list of them, which are undone as one |
| `agent` | The name of the [agent](./log.md#agent) that holds the reservation |
| `includeSource` | Whether `before` and `after` with the whole text of the program are added to the result |
| `capabilities` | The names of the [capabilities](../stdlib/capabilities.md#custom) that the host adds. Without it, [`kumiki.caps.json`](./cli.md#manifest) is used |

An argument that a tool does not have is refused, with the name of the closest one that it has.

`kumiki_smoke` does not run [`kumiki.providers.ts`](../stdlib/capabilities.md#providers). An effect on a capability of your own gets the results that are in [`app.effects.json`](../testing/smoke.md#effects).

## 9.5.3 Failures {#errors}

When the command would exit with 1, the result has `isError: true`. When there is nothing to show, such as for a file that does not exist, the content is a record of this form.

```json
{ "error": { "kind": "error", "message": "File \"/work/app.kumiki\" not found" } }
```

Warnings of the program follow the result.

## 9.5.4 The Size of a Result {#size}

A result about a program, and a page of this specification, have at most 32000 characters. What does not fit is left out as follows, and the result says how much that is.

| Tool | What is left out |
|---|---|
| `kumiki_list` `kumiki_refs` | The items after the last one that fits. The result names the `from` that lists them |
| `kumiki_view` with `withDeps` | The definitions furthest from the one that is asked for. The result gives their names |
| `kumiki_check` `kumiki_build`, and the warnings of every tool | The last diagnostics, warnings before errors |
| `kumiki_fix` `kumiki_auto_patch` `kumiki_test` | The last items of the longest lists. `leftOut` holds their number by the name of the list, such as `{"remaining": 120}` |
| `kumiki_history` | The oldest edits |
| The tools that edit | The last of the errors that were there already |
| `kumiki_spec_get` | The text. The result is the headings of the page |

These have no limit: a definition that is viewed alone, the JavaScript of `includeJs`, the text of `includeSource`, the result of `kumiki_smoke` and of a scenario, and an episode.
