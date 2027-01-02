# 1.8 The `fn` Layer {#fn}

An `fn` defines a function that computes a value from its parameters. It can be called wherever an [expression](./expressions.md) is written: in a `tile`, a `reducer`, the `map-request` of an `effect` or another `fn`.

```kumiki fragment
type Todo   = {text: Text, done: Bool}
type Filter = All | Active | Done

slot todos  : List(Todo) = []
slot filter : Filter     = All

fn visible(todos: List(Todo), filter: Filter) -> List(Todo)
   = match filter with
       | All    -> todos
       | Active -> todos.filter(not $1.done)
       | Done   -> todos.filter($1.done)

tile TodoList = column(for todo in visible(todos, filter) text(todo.text))
```

`visible` returns the todos that the filter lets through.

## 1.8.1 Syntax {#syntax}

A `fn` is written in this form ([notation](./program.md#notation)).

```ebnf
fn-def ::= 'fn' identifier '(' (param (',' param)*)? ')' ('->' type-expr)? '=' expr
param  ::= identifier ':' type-expr
```

| Part | Required | Meaning |
|---|---|---|
| `param` | no | The name and the type of a parameter. A name cannot be written twice ([E0008](../errors/program.md#e0008)) |
| `-> type-expr` | no | The type of the result. Left out, it is the type of the body |
| `= expr` | yes | The expression that computes the result |

A call passes the arguments in the order the parameters are declared. A wrong number of them is [E0213](../errors/expressions.md#e0213), and a wrong type [E0201](../errors/types.md#e0201).

## 1.8.2 What the Body May Use {#body}

The arguments alone decide the result.

| Allowed | Not allowed |
|---|---|
| parameters, literals, calls to other `fn`s | reading a `slot`, or [whether an `effect` is running](./effects.md#running) ([E0305](../errors/expressions.md#e0305)); take its value as a parameter |
| [built-in functions](../stdlib/functions.md) (`now`, `random` and others) and `route` | `emit` ([E0305](../errors/expressions.md#e0305)) |
| `if`, `match`, `let … in` | calling itself, directly or through other `fn`s ([E0006](../errors/program.md#e0006)) |

To repeat a computation, use the [methods of `List`](../stdlib/collections.md) and the like instead of recursion.

```kumiki fragment
type Item = {price: Int, count: Int}

fn total(items: List(Item)) -> Int = items.fold(0, $1 + $2.price * $2.count)
```

## 1.8.3 Passing an `fn` to a Method {#passing}

A method that computes something for each element, such as `map` or `filter`, takes the name of an `fn`.

```kumiki fragment
fn double(n: Int) -> Int = n * 2

fn doubled(ns: List(Int)) -> List(Int) = ns.map(double)
```

`ns.map(double)` is `ns.map(double($1))`. When there are other arguments, write an [expression for each element](./expressions.md#positionals): `ns.map(scale($1, 3))`.

Anywhere else, the name of an `fn` cannot stand alone ([E0127](../errors/expressions.md#e0127)). It cannot be kept in a `slot` or passed to another `fn`.

## 1.8.4 Names of Built-in Functions {#shadowing}

When a program defines an `fn` with the name of a [built-in function](../stdlib/functions.md), such as `random` or `fmt`, `name(…)` calls the program's.

`name(…)` calls the `fn` even where a `let` or a parameter has the same name. The name without parentheses is the value of the `let` or the parameter.
