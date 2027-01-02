# 1.1 Program Structure {#program}

A Kumiki program is a set of **definitions**. A definition starts with a keyword and has a name and a body. The following program consists of five definitions.

```kumiki
slot count : Int = 0

reducer increment on=ui.click(IncButton) do= count := count + 1

tile IncButton = button(text="+1")
tile Home      = column(text(count.show), IncButton)

app Counter
    caps   = []
    routes = {"/" -> Home}
```

The definition on the first line has these three parts, and so does every other definition.

| Part | On the first line | Role |
|---|---|---|
| Keyword | `slot` | Decides the kind of the definition |
| Name | `count` | What other definitions refer to it by |
| Body | `: Int = 0` | Written in the form its kind prescribes |

Definitions may be written in any order. A definition can refer to one written after it.

## 1.1.1 Kinds of Definition {#kinds}

There are ten kinds of definition. The seven from `type` to `app` are called **layers**.

| Keyword | Defines | Details |
|---|---|---|
| `type` | The type of a value | [1.3](./types.md) |
| `slot` | A variable that holds the state of the app | [1.4](./slots.md) |
| `effect` | A request to the outside of the app, such as HTTP or storage | [1.5](./effects.md) |
| `reducer` | What changes, and which effects are emitted, when an event happens | [1.6](./reducers.md) |
| `tile` | A part of the screen | [1.7](./tiles.md) |
| `fn` | A function that computes a value from its arguments | [1.8](./functions.md) |
| `app` | The entry point: the routes and the capabilities the app uses | [1.10](./app.md) |
| `theme` | Design tokens such as colors, spacing and type | [4.1](../style/theme.md) |
| `motion` | An animation | [4.5](../style/motion.md) |
| `test` | A test | [8.1](../testing/tests.md) |

## 1.1.2 What Each Definition Can Do {#abilities}

Only a `reducer` changes state. A program that breaks this table does not compile.

| Definition | Reads a `slot` | Writes a `slot` | Emits an `effect` |
|---|---|---|---|
| The initial value of a `slot` | no ([E0304](../errors/reducers.md#e0304)) | no | no |
| `effect` | yes | no | no |
| `reducer` | yes | yes | yes |
| `tile` | yes | no | no |
| `fn` | no ([E0305](../errors/expressions.md#e0305)) | no | no |
| `init` of `app` | yes (the initial value) | no | yes (as the app starts) |

## 1.1.3 Unique Names {#uniqueness}

A name is unique within its kind. A `slot` named `user` and a `fn` named `user` can be defined together.

| Rule | When it is broken |
|---|---|
| A kind has at most one definition of a name | [E0007](../errors/program.md#e0007) |
| A program has exactly one `app` | [E0003](../errors/program.md#e0003) with none, [E0004](../errors/program.md#e0004) with two or more |

## 1.1.4 The Files of a Program {#files}

A program is laid out in one of two ways.

| Form | What is compiled |
|---|---|
| A file whose name ends in `.kumiki` | That file |
| A directory whose name ends in `.kumiki` | Every `.kumiki` file in it, at any depth |

In this example the directory `app.kumiki` is one program.

```text
app.kumiki/
├── app.kumiki
├── theme.kumiki
└── tasks/
    ├── task.kumiki
    └── filter.kumiki
```

- Only the directory that is the program has to end in `.kumiki`. The directories inside it (`tasks/`) may have any name.
- A file whose name starts with `.`, and everything in a directory whose name starts with `.`, is left out.
- Several files mean the same as their text written in one file. A definition in another file is referred to by its name, with no `import`, and [names are unique](#uniqueness) across all the files.
- Any definition may be in any file. One definition cannot span two files.
- Where the order of definitions matters ([reducers of one event](./reducers.md#order)), the files are taken in ascending order of their paths.

The commands of the CLI, the tools of the MCP server and the Vite plugin take a path of either form.

### One File of a Directory {#one-file}

The definitions in one file refer to those in the others, so the commands and the tools refuse a path to one file of such a directory, and name the directory to give in its place.

```
$ kumiki check app.kumiki/theme.kumiki
"/work/app.kumiki/theme.kumiki" is one file of the program "/work/app.kumiki": name that directory in its place
```

A file in the directory is a program of its own, and is accepted, in these cases.

- The file has an `app`, and so does another file of the directory.
- The file has an `app`, and is the only `.kumiki` file of the directory.
- The directory has a `package.json`.

A command that [edits](../tools/editing.md) or [locks](../tools/log.md#lock) definitions does not accept the only file either, because the [edit log](../tools/log.md) and the locks are those of the directory.

## 1.1.5 Notation {#notation}

This specification gives syntax in EBNF, with these symbols.

| Symbol | Meaning |
|---|---|
| `name ::= …` | `name` is defined as the form on the right |
| `'…'` | The characters between the quotes, as written |
| `[…]` | One of the characters between the brackets. `a-z` is every letter from `a` to `z` |
| `a \| b` | Either `a` or `b` |
| `a?` | `a` may be left out |
| `a*` | `a`, zero or more times |
| `a+` | `a`, one or more times |
| `( … )` | Groups its contents into one |
| `; …` | A comment, to the end of the line |

Where items are separated by `,`, a `,` may follow the last one too. The syntax leaves it out. A `,` with no item before it, as in `[1,,2]`, is [E0000](../errors/program.md#e0000).

These names stand for the same thing in every section.

| Name | Stands for | Defined in |
|---|---|---|
| `identifier` | A name of a definition, a parameter or a variable | [Identifiers](./lexical.md#identifiers) |
| `name` | An `identifier`, or a reserved word other than `true`, `false`, `now` and `null` | [Reserved words](./lexical.md#reserved-words) |
| `type-name` | The `identifier` of a type | [The `type` Layer](./types.md) |
| `text-literal`, `int-literal`, `number-literal`, `bool-literal` | A `Text`, an `Int`, an `Int` or a `Float`, a `Bool` | [Literals](./lexical.md#literals) |
| `literal` | Any of these four | [Literals](./lexical.md#literals) |
| `operator` | A symbol that joins two expressions | [Operators](./expressions.md#operators) |
| `pattern` | What a branch of `match` takes | [Patterns](./expressions.md#patterns) |
| `type-expr` | A type | [The `type` Layer](./types.md#syntax) |
| `expr`, `record` | An expression, a record | [Expressions](./expressions.md) |
| `tile-expr` | A part of the screen | [The `tile` Layer](./tiles.md#syntax) |
| `duration` | A length of time such as `300ms` | [Lengths of time](./effects.md#duration) |

The syntax of a whole program is:

```ebnf
program    ::= definition*
definition ::= type-def | slot-def | effect-def | reducer-def | tile-def | fn-def | app-def
             | theme-def | motion-def | test-def
```

A Kumiki sample without an `app` shows definitions alone. It runs once an `app` is added.
