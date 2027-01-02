# 9.2 Editing Definitions {#editing}

These commands read and change a program one definition at a time. They let an AI agent work without reading and writing whole files.

A definition is named by its **qualified name**, the name of the layer, a period and its own name: `slot.todos`, `reducer.add`.

An edit that would add an error to the program is refused, and nothing is written ([Check of an edit](#validation)).

## 9.2.1 Reading {#read}

| Command line | Prints |
|---|---|
| `kumiki list app.kumiki` | every definition, with its layer and its lines |
| `kumiki list app.kumiki slot` | the definitions of a layer |
| `kumiki view app.kumiki reducer.add` | the text of a definition |
| `kumiki view app.kumiki reducer.add --with-deps` | also the definitions that it refers to |
| `kumiki view app.kumiki reducer.add --history` | the [edits](./log.md) made to it |
| `kumiki view app.kumiki reducer.add --hash` | 16 digits that change when the meaning of the definition changes. Renaming, spaces and comments do not change them |
| `kumiki refs app.kumiki slot.todos` | the places that refer to a definition |

```
$ kumiki list app.kumiki
type     Todo  (1-1)
slot     todos  (3-3)
reducer  add  (5-8)
```

A definition that does not parse is listed with its error, [E0000](../errors/program.md#e0000), and `view` prints its text. Its layer or its name is `?` where it does not say one. `refs` also prints each such definition that has the name among its words, since it may refer to it. For a `motion` or a `reducer`, a text that is the name counts too.

```
$ kumiki list app.kumiki reducer
reducer  add  (5-8)  does not parse (E0000 at 7:11): A slot is assigned with `:=`: `todos := …`
```

## 9.2.2 `add` {#add}

`add` adds a definition to the end of the file. The last argument is its body, which is what follows its name, or the whole definition, as `view` prints it.

```sh
kumiki add app.kumiki slot count 'Int = 0'
kumiki add app.kumiki slot count 'slot count : Int = 0'
kumiki add app.kumiki tile Greeting 'in=Text = heading($1)'
kumiki add app.kumiki reducer add --body-file add.txt
```

The first and the second line both add `slot count : Int = 0`. The third adds `tile Greeting in=Text = heading($1)`.

The definition of another layer or name is refused.

When `<file>` does not exist, `add` begins a new program there, and prints its path. The directory that it is in has to exist.

```
$ kumiki add app.kumiki slot count 'Int = 0'
added slot.count  (op_01MBA1SZKGRZYZN00B57WC41G0)
  began the program /work/app.kumiki
```

| Option | Meaning |
|---|---|
| `--body-file <path>` | Read the body from a file, or from the standard input for `-`. Use it for a body of several lines |
| `--file <path>` | The file to add to, in a [program of several files](../language/program.md#files), where it is required. A file that does not exist is created, and so is the directory of a new program |

## 9.2.3 `replace` {#replace}

`replace` writes a definition anew. It takes its body or the whole definition, and `--body-file`, as `add` does.

```sh
kumiki replace app.kumiki slot.count 'Int = 1'
```

When the body does not start with the clauses of a `tile`, such as `in=`, or the parameters of a `type`, the definition keeps those it has. To remove them, start the body with `=`. A whole definition has those that it states.

A comment after the definition on its last line stays, unless the new text ends in a comment, which then takes its place. In the same way, a text that starts with lines of comments takes the place of those right above the definition. Empty lines at the start and the end of the text are left out.

A definition that does not parse can be replaced too. If it may have clauses or parameters, the body has to start with them, or with `=`.

## 9.2.4 `edit` {#edit}

`edit` changes a part of the text of a definition. The change is written as JSON, or read from a file with `--patch-file <path>`.

```sh
kumiki edit app.kumiki slot.count '{"find": "0", "replace": "10"}'
```

| Form | Change |
|---|---|
| `{"find": "a", "replace": "b"}` | The first `a` of the definition becomes `b` |
| `{"body:2": "replace 'a' -> 'b'"}` | The first `a` on the second line of the definition becomes `b` |

When the text is not found, the edit is refused.

## 9.2.5 `rename` {#rename}

`rename` changes the name of a definition and every reference to it.

```sh
kumiki rename app.kumiki slot.count total
```

It is refused when a name in the program would come to refer to another definition.

## 9.2.6 `remove` {#remove}

`remove` removes definitions. It is refused while another definition refers to them.

```
$ kumiki remove app.kumiki slot.todos
Error: Cannot remove slot.todos: 2 references (reducer.add:11, tile.Home:14). Name what refers to it in the same remove, or re-run with --cascade.
```

| Command line | Removes |
|---|---|
| `kumiki remove app.kumiki slot.count` | the definition |
| `kumiki remove app.kumiki reducer.add tile.AddBtn` | the definitions together, even when they refer to each other |
| `kumiki remove app.kumiki slot.count --cascade` | the definition and every definition that refers to it, directly or not |

## 9.2.7 `patch apply` {#patch}

`patch apply` makes several edits as one. Use it for changes that have to be made together, such as the type of a `slot` and the `reducer` that writes it. When one of them is refused, none is made. When the first one is an `add`, it begins a new program [as `add` does](#add).

```sh
kumiki patch apply app.kumiki ops.jsonl
```

The file holds one edit on each line, in the form of the [edit log](./log.md#format).

```jsonl
{"op": "replace", "layer": "slot", "name": "done", "body": "Bool = false"}
{"op": "replace", "layer": "reducer", "name": "toggle", "body": "on=ui.click(DoneBtn) do= done := not done"}
```

## 9.2.8 Check of an Edit {#validation}

Before an edit is written, the program after it is checked as by [`kumiki check`](./cli.md#check).

| Situation | Result |
|---|---|
| the edit adds no error | It is written. Errors that were there before are printed |
| the edit adds an error | It is refused, and the exit code is 1 |
| another definition does not parse before the edit | It is written. That error is printed |
| `rename` or `remove` is for a name that a definition that does not parse has among its words | It is refused, since that may be a reference. Replace that definition first |
| the edit makes a definition parse, and that shows errors in others that refer to it | It is written. Those errors are printed |
| the program has no `app` ([E0003](../errors/program.md#e0003)) | It is written. This error is not counted |

```
$ kumiki replace app.kumiki slot.todos 'Int = "x"'
Error: replace rejected: Validation failed: it would add 1 error; nothing was written (each at its place in the text it would have written)
  new: E0201 at 4:20 in slot.todos: Expected Int but got Text
```

Except for `rename`, an edit does not change the text of any other definition. Comments and line breaks outside the definition stay as they are.

For a [program of several files](../language/program.md#files), `<file>` is the directory. [One of its files](../language/program.md#one-file) is refused.
