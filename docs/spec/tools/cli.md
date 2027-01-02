# 9.1 The `kumiki` Command {#cli}

`kumiki` checks, runs, builds and edits a program. It is written as `kumiki`, the name of a command, its arguments and its options.

```sh
kumiki check app.kumiki
```

## 9.1.1 Commands {#commands}

An argument in `<…>` is required, and one in `[…]` may be left out. `...` takes several. `<file>` is a [program](../language/program.md#files): a `.kumiki` file or a directory whose name ends in `.kumiki`.

<!-- verbs:start -->

| Command | Arguments | Options | What it does |
|---|---|---|---|
| `check` | `<file>` | `--json` `--types` `--refs` `--effects` `--strict-a11y` `--strict-icons` `--strict-selector-id` | [Finds errors](#check) |
| `dev` | `<file>` | `--port <n>` `--base <path>` `--episode-log <path>` `--strict-a11y` `--no-panel` | [Shows the app in a browser](../runtime/dev.md) while it is written |
| `build` | `<file> <outdir>` | `--module` `--minify` `--bundle` `--hash` `--no-hash` `--fallback <name>` `--base <path>` | [Writes the files of the app](../runtime/build.md) |
| `test` | `<file> [filter]` | `--coverage` `--watch` | [Runs the `test` definitions](../testing/runner.md) |
| `smoke` | `<file>` | `--path <path>` `--diagnostics-as-issues` | [Opens every route and operates every control once](../testing/smoke.md) |
| `run` | `<file> <scenario>` | `--episode-log <path>` | [Runs a scenario](../testing/scenarios.md) |
| `replay` | `<file> [episode-id]` | `--from-log <path>` `--mock <spec>` `--until-step <n>` | [Runs a recorded episode again](../runtime/episodes.md#replay) |
| `list` | `<file> [layer]` | — | [Lists the definitions](./editing.md#read) |
| `view` | `<file> <qname>` | `--with-deps` `--hash` `--history` | [Shows a definition](./editing.md#read) |
| `refs` | `<file> <qname>` | — | [Lists where a definition is used](./editing.md#read) |
| `add` | `<file> <layer> <name> [body...]` | `--body-file <path>` `--file <path>` `--author <agent-id>` | [Adds a definition](./editing.md#add) |
| `replace` | `<file> <qname> [body...]` | `--body-file <path>` `--author <agent-id>` | [Writes a definition anew](./editing.md#replace) |
| `edit` | `<file> <qname> [patch-json]` | `--patch-file <path>` `--author <agent-id>` | [Changes a part of a definition](./editing.md#edit) |
| `rename` | `<file> <qname> <new-name>` | `--author <agent-id>` | [Renames a definition](./editing.md#rename) |
| `remove` | `<file> <qname...>` | `--cascade` `--author <agent-id>` | [Removes definitions](./editing.md#remove) |
| `patch apply` | `<file> <ops-file>` | `--author <agent-id>` | [Makes several edits at once](./editing.md#patch) |
| `patch revert` | `<file> <op-id...>` | `--author <agent-id>` | [Undoes edits](./log.md#revert) |
| `fix` | `<file> [code]` | `--apply` `--auto-patch <test-name>` `--author <agent-id>` | [Repairs errors](./fix.md) |
| `lock` | `<file> <agent-id> <pattern>` | — | [Reserves definitions](./log.md#lock) |
| `unlock` | `<file> <agent-id>` | — | [Releases them](./log.md#lock) |
| `explain` | `<code>` | — | [Explains an error code](#docs) |
| `spec` | `[doc] [section]` | `--outline` `--search <words...>` | [Shows this specification](#docs) |
| `skills list` | — | — | [Lists the guides for AI agents](#docs) |
| `skills get` | `<name>` | — | [Shows one of them](#docs) |

<!-- verbs:end -->

`kumiki --help` and `kumiki <command> --help` show how to use a command, and `kumiki --version` the version.

## 9.1.2 Exit Codes {#exit-codes}

| Exit code | Meaning |
|---|---|
| 0 | It did what it was asked to do |
| 1 | It ran and failed: the program has an error, a test failed, or an edit was refused |
| 2 | The command line is wrong, such as an unknown option |

Warnings do not change the exit code. Neither does a reader that stops reading the output early, such as `head`.

## 9.1.3 `kumiki check` {#check}

`kumiki check` prints the errors and the warnings of a program in [the form of a diagnostic](../errors/diagnostics.md#form). It prints `ok` when there is none.

| Option | Meaning |
|---|---|
| `--json` | Print the diagnostics [as JSON](../errors/diagnostics.md#json) |
| `--types` | Print only the diagnostics about types |
| `--refs` | Print only the diagnostics about names |
| `--effects` | Print only the diagnostics about capabilities and effects |
| `--strict-a11y` | Also check [accessibility](../lifecycle/accessibility.md) |
| `--strict-icons` | Also find icon names that [no icon set](../style/icons.md) has ([E0704](../errors/style.md#e0704)) |
| `--strict-selector-id` | Also find an `id` in [`ui.click(Tile#id)`](../language/reducers.md#selectors) that `Tile` does not have ([E0212](../errors/reducers.md#e0212)) |

`--types`, `--refs` and `--effects` can be written together. Diagnostics of the codes that start with `E00`, `E07` and `E08` are printed whichever is written.

## 9.1.4 `kumiki.caps.json` {#manifest}

`kumiki.caps.json` names the [capabilities](../stdlib/capabilities.md#custom) that the host adds to the standard ones. Every command that reads a program looks for the file in the directory of the program and then in the directories above it, and uses the first that it finds.

```json
{
  "capabilities": ["payment.charge"]
}
```

## 9.1.5 Documents {#docs}

These commands show the documents that come with the installed version.

| Command line | Shows |
|---|---|
| `kumiki explain E0201` | the [entry of an error code](../errors/diagnostics.md) |
| `kumiki spec` | the pages of this specification |
| `kumiki spec language` | the pages of a chapter |
| `kumiki spec language/types` | a page |
| `kumiki spec language/types --outline` | the headings of a page |
| `kumiki spec language/types refinement` | a section, named by its number, by its heading or by the part after `#` in a link |
| `kumiki spec --search form validation` | the sections that contain all of the words |
| `kumiki skills` | the guides for AI agents |
| `kumiki skills get author` | a guide |
