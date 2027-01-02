# 8.4 `tile-test` {#tile-test}

A `tile-test` compares the elements that a `tile` shows with those that are expected.

```kumiki fragment
slot count : Int = 0

tile AddBtn  = button(text="+1")
tile Counter = column(heading("Count: " + count.show), AddBtn)

test counter-shows-the-count =
    tile-test Counter
        given  = {slots: {count: 5}}
        expect = column(heading("Count: 5"), button(text="+1"))
```

## 8.4.1 Syntax {#syntax}

A `tile-test` is written in this form ([notation](../language/program.md#notation)).

```ebnf
tile-test  ::= 'tile-test' identifier
               'given'  '=' '{' (given-part (',' given-part)*)? '}'
               'expect' '=' tile-expr

given-part ::= 'slots' ':' record | 'in' ':' expr
             | 'running' ':' '[' (running (',' running)*)? ']'
             | 'time' ':' expr | 'random' ':' expr | 'fresh' ':' expr
running    ::= identifier ('(' expr? ')')?
```

| Section | Meaning |
|---|---|
| `given.slots` | [Values of `slot`](./tests.md#slots) |
| `given.running` | [Requests that are running](./tests.md#running) |
| `given.in` | The value passed to a `tile` that declares `in=` |
| `given.time`, `given.random`, `given.fresh` | [The values of `now`, `random()` and `fresh()`](./tests.md#environment) |
| `expect` | The expected elements. A `tile` of the program can be written too |

- The `tile` to test is one that the program defines. A built-in element is [E0105](../errors/tiles.md#e0105).
- `given.in` is required when the `tile` declares `in=`, and cannot be written when it does not ([E0213](../errors/expressions.md#e0213)).

```kumiki fragment
tile Greeting in=Text = heading("Hello, " + $1)

test greeting-shows-the-name =
    tile-test Greeting
        given  = {in: "Ada"}
        expect = heading("Hello, Ada")
```

## 8.4.2 What Is Compared {#compare}

The kinds of the elements, their order, and the named arguments that the expected element has are compared. What the expected element does not have is not compared: `input(value="x")` passes whatever the `placeholder` is.

These are never compared.

| What | Example |
|---|---|
| what is written in `{ }` | `column(…) {pad: "sm"}` |
| handlers | `onClick=add` |
| `key`, `bind` and `prefetch` | `input(bind=draft)` |

To compare a prop, write it as a named argument: `button(text="Save", disabled=true)`.

An argument that is left out of the expected element is compared as the value below.

| Element | Value when it is left out |
|---|---|
| `text` `heading` `button` `label` `link` `markdown` `code` `editable` | `text: ""` |
| `link` | `to: ""` |
| `image` | `src: ""` |
| `icon` | `name: ""` |
| `check` `switch` | not checked |
| `select` | `options: []` |
| `list` | `ordered: false` |
| `details` | `summary: ""` |
| `error` | `field: ""` |
| `modal` `drawer` `popover` | `open: true` |

## 8.4.3 Panics {#panic}

When the `tile` [panics](../lifecycle/errors.md#panic), the test fails. A panic that the [`error-boundary`](../lifecycle/errors.md#error-boundary) of a `tile` inside it receives does not fail the test, and the `tile` shown in its place is compared.
