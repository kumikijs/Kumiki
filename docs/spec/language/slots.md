# 1.4 The `slot` Layer {#slot}

A `slot` is a variable that holds the state of the app. It is global: any definition reads it by its name, and only a [`reducer`](./reducers.md) writes it.

```kumiki fragment
type Filter = All | Active | Done

slot filter   : Filter            = All
slot titles   : List(Text)        = []
slot selected : Option(Int)       = None
slot password : Text     volatile = ""
```

## 1.4.1 Syntax {#syntax}

A `slot` is written in this form ([notation](./program.md#notation)).

```ebnf
slot-def ::= 'slot' identifier ':' type-expr modifier? '=' expr
modifier ::= 'transient' | 'volatile'
```

| Part | Required | Meaning |
|---|---|---|
| `: type-expr` | yes | The [type](./types.md) of the value |
| `modifier` | no | Where the value is kept ([Modifiers](#modifiers)) |
| `= expr` | yes | The initial value ([Initial values](#initial)) |

## 1.4.2 Modifiers {#modifiers}

A modifier decides where the value is kept. A slot has at most one.

| Modifier | On a [hot reload](../runtime/dev.md#hot-reload) of the dev server | In the [episode log](../runtime/episodes.md) | In a [server-rendered page](../runtime/ssr.md) |
|---|---|---|---|
| none | kept | recorded | included |
| `transient` | back to the initial value | recorded | included |
| `volatile` | back to the initial value | not recorded | not included |

Put `volatile` on a value that must leave no record, such as a password or a token.

A modifier has nothing to do with storage in the browser. To keep a value after the page is closed, use a [storage `effect`](../http/storage.md).

## 1.4.3 Initial Values {#initial}

An initial value is computed once, as the app starts.

- It is an expression: a literal, a call to a `fn`, `now`, `TodoId.fresh()` and so on.
- It cannot read another `slot` ([E0304](../errors/reducers.md#e0304)). A value that follows from other slots is not kept in a slot. Compute it with a `fn` where it is used.
- It cannot ask [whether an `effect` is running](./effects.md#running) ([E0304](../errors/reducers.md#e0304)).
- It cannot emit an `effect` ([E0305](../errors/expressions.md#e0305)). To load a value as the app starts, emit from [`init` of `app`](./app.md#init) and write the result in a `reducer`.
- It is not checked against the [conditions](./types.md#refinement) of the type.
- If computing it [panics](../lifecycle/errors.md#panic), the app does not start.
