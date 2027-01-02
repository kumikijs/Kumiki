# 11.2 Programs and Definitions {#program}

Errors about the form of a program, and about definitions as a whole.

## E0000 `parse-error` {#e0000}

The program does not follow the syntax. The message says what was expected at the position.

Each definition that does not parse has one such error, at the first place that is wrong. The other definitions are checked. What may only be wrong because of it, such as a reference to its name, is not reported until it parses.

```kumiki invalid E0000
slot count Int = 0
```

A form of another language is named with the one to write:

| Written | In Kumiki |
|---|---|
| `// note` | `# note` |
| `record {…}` `List<Task>` `Task[]` | `{…}` `List(Task)` `List(Task)` |
| `where min-length(8)` | `where len-gt(7)` |
| `tile Row(task: Task) = …` | `tile Row in=Task = …` |
| `n = 1, done = true` | `n := 1; done := true` |
| `if (c) {…}` | `if c then …` |
| `c ? a : b` | `if c then a else b` |
| `a and b`, `a or b` | `a && b`, `a \|\| b` |
| `.map(t => t.title)` | `.map($1.title)` |
| `{...task, done: true}` | `task.copy(done=true)` |

**Fix**: Correct the text at the position. When the message asks whether a string lacks its closing quote, look at that string first: a missing `"` moves the error far down. The `EBNF` of each definition is in its page of the specification, and the notation in [Notation](../language/program.md#notation).

## E0002 `duplicate-timer-name` {#e0002}

Two `timer` events have the same `name=`.

```kumiki invalid E0002
slot a : Int = 0
slot b : Int = 0

reducer tick-a on=timer(1s, name=clock) do= a := a + 1
reducer tick-b on=timer(5s, name=clock) do= b := b + 1
```

**Fix**: Give each [`timer`](../lifecycle/events.md#timer) a name of its own.

## E0003 `missing-app` {#e0003}

The program has no [`app`](../language/app.md).

```kumiki invalid E0003
tile Home = page(text("Hello"))
```

**Fix**: Write an `app` with `routes`. Commands that edit a program one definition at a time, such as `kumiki add`, do not report this error.

## E0004 `duplicate-app` {#e0004}

The program has two or more [`app`](../language/app.md) definitions.

```kumiki invalid E0004
tile Home = page(text("Hello"))

app One caps=[] routes={"/" -> Home} init=[]
app Two caps=[] routes={"/" -> Home} init=[]
```

**Fix**: Leave one `app`, and move the `routes` of the other into it.

## E0006 `fn-cycle` {#e0006}

A `fn` calls itself, directly or through another `fn`.

```kumiki invalid E0006
fn sum(n: Int) -> Int = if n <= 0 then 0 else n + sum(n - 1)
```

**Fix**: Repeat over a list, with [`fold`, `map` or `filter`](../stdlib/collections.md#list).

## E0007 `duplicate-definition` {#e0007}

Two definitions of the same [layer](../language/program.md#kinds) have the same name. They may be in different files of the program.

```kumiki invalid E0007
slot count : Int = 0
slot count : Int = 10
```

**Fix**: Rename or remove one. The position is that of the later definition, and the message names that of the first. Definitions of different layers may have the same name.

## E0008 `duplicate-clause` `duplicate-key` `duplicate-field` `duplicate-param` `duplicate-variant` {#e0008}

The same name is written twice in one place.

| Kind | Written twice |
|---|---|
| `duplicate-clause` | a clause of a definition, such as `caps` of an `app` |
| `duplicate-key` | a field of a record, a key of a `Map`, a prop of a `tile`, a path in `routes` |
| `duplicate-field` | a field of a record type |
| `duplicate-param` | a parameter of a `fn` or a `type`, or a variable of `for-all` |
| `duplicate-variant` | a variant of a union |

```kumiki invalid E0008
type Point = {x: Int, x: Int}
```

**Fix**: Remove one of the two, or rename it. The position is that of the second.
