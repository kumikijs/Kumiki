# @kumikijs/cli

The `kumiki` command — build, check, and AI-edit (list/view/add/replace/remove/rename/fix) Kumiki sources. Part of [Kumiki](https://github.com/kumikijs/Kumiki), an AI-first web framework language.

## Install

```sh
npm i -g @kumikijs/cli
# or run without installing
npx @kumikijs/cli --help
```

## Usage

```sh
kumiki build app.kumiki dist            # compile to a runnable app
kumiki build app.kumiki dist --module   # compile to a module for a page of your own
kumiki check app.kumiki                 # type-check and report diagnostics
kumiki check app.kumiki --json          # the diagnostics as one JSON array on stdout
```

Run `kumiki` with no arguments to see the full command list (list / view / add / replace / remove / rename / fix / smoke / run).

## Editing from code

The functions behind the editing commands are exported too. Each returns a report of the edit it made:

```ts
import { addDef, describeEdit } from "@kumikijs/cli";

const report = addDef("app.kumiki", "slot", "step", "Int = 1");
report.opId; // the id of the op in the op log
describeEdit(report); // the line `kumiki add` prints: added slot.step  (op_…)
```

## License

Apache-2.0
