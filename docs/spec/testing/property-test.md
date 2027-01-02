# 8.3 `property-test` {#property-test}

A `property-test` checks that a condition is `true` for many values made at random.

```kumiki fragment
slot tags : Set(Text) = []

tile TagBtn in=Text = button(text=$1) {tag: $1}

reducer toggle
    on=ui.click(TagBtn)
    do= tags := if tags.has($event.tag) then tags.remove($event.tag) else tags.add($event.tag)

test toggle-twice-changes-nothing =
    property-test
        for-all   = {start: Set(Text), tag: Text}
        given     = {slots: {tags: start}, event: {type: ui.click, target: TagBtn, tag: tag}}
        invariant = run-reducer(toggle).run-reducer(toggle).slots.tags == start
```

This one runs `toggle` twice for 100 pairs of a set and a tag, and checks that `tags` is the same as before.

## 8.3.1 Syntax {#syntax}

A `property-test` is written in this form ([notation](../language/program.md#notation)).

```ebnf
property-test ::= 'property-test'
                  'for-all'   '=' '{' identifier ':' type-expr (',' identifier ':' type-expr)* '}'
                  'given'     '=' '{' (given-part (',' given-part)*)? '}'
                  'invariant' '=' expr
                  (('count' '=' int-literal) | ('shrink' '=' bool-literal))*

given-part    ::= 'slots' ':' record | 'event' ':' event
                | 'running' ':' '[' (running (',' running)*)? ']'
                | 'time' ':' expr | 'random' ':' expr | 'fresh' ':' expr
running       ::= identifier ('(' expr? ')')?
```

| Clause | Required | Meaning |
|---|---|---|
| `for-all` | yes | The names of the values to make, and their [types](#generate). `given` and `invariant` can use the names |
| `given` | yes | [Values of `slot`](./tests.md#slots), [running requests](./tests.md#running) and [the event](./tests.md#event) at the start, and [the values of `now`, `random()` and `fresh()`](./tests.md#environment) |
| `invariant` | yes | The condition, an expression of `Bool` ([E0201](../errors/types.md#e0201)) |
| `count` | no | How many times to try, a whole number of 1 or more. 100 by default |
| `shrink` | no | Whether to look for [a smaller value](#failure) when the condition is not met. `true` by default |

## 8.3.2 `run-reducer` {#run-reducer}

`run-reducer(name)` runs a `reducer` with the event of `given`, and returns the state after it. It can be written only in `invariant` ([E0116](../errors/expressions.md#e0116)).

| Written as | Value |
|---|---|
| `run-reducer(add).slots.count` | The value of `count` after `add` ran once |
| `run-reducer(add).run-reducer(add).slots.count` | The value of `count` after `add` ran twice |
| `count` | The value of `count` before |

- The effects that are emitted do not run.
- A `reducer` that does not exist is [E0102](../errors/reducers.md#e0102).
- Only a state can be written before `.run-reducer(…)` ([E0201](../errors/types.md#e0201)).

## 8.3.3 Values That Are Made {#generate}

The type decides which values are made.

| Type | Values |
|---|---|
| `Int`, `Float` | From -1000 to 1000 |
| `Text` | 0 to 50 letters, digits and spaces |
| `Bytes` | 0 to 50 bytes |
| `Bool` | `true` or `false` |
| `Option(T)`, `Result(T, E)` | One of the two with the same chance |
| `List(T)`, `Set(T)`, `Map(K, V)` | 0 to 10 elements |
| record, tuple | A value for each element |
| union | One of the variants |
| type with a [refinement](../language/types.md#refinement) | Only values that meet it. `regex` alone is not considered |
| a type that refers to itself | A value of limited depth |

- A type for which no value can be made, such as `File` or `EffectId`, is [E0715](../errors/tests.md#e0715).
- The name of the test decides the values. Each run makes the same ones.

## 8.3.4 When a Test Fails {#failure}

A test fails at the first of these.

| What happens | End of the line `actual` |
|---|---|
| `invariant` is `false` | — |
| a write does not meet the [refinement](../language/types.md#refinement) of a `slot` | `— reducer "add" was rejected: slot "count" cannot hold 4 (between(0, 3))` |
| a [panic](../lifecycle/errors.md#panic) | `— panicked: count too big` |

The result shows the values for which it failed. It first tries smaller numbers, shorter texts and collections of fewer elements, and shows the smallest it found that fails in the same way.

```
FAIL  never-past-three (3 cases, 1ms)
  expected: invariant holds for all generated inputs
  actual:   counterexample (case 3/100): {"n":3}
  diff at:  (property)
```
