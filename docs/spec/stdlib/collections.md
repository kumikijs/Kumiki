# 2.2 Collections {#collections}

This page defines the methods of `List`, `Map`, `Set`, `Option`, `Result` and `Tuple`.

No method changes the value it is called on; each answers a new one. To change the value of a `slot`, assign the result.

```kumiki fragment
slot tags : List(Text) = []

tile AddBtn = button(text="Add")

reducer add on=ui.click(AddBtn) do= tags := tags.push("new tag")
```

- The parentheses of a method without arguments may be left out: `tags.length` is `tags.length()`.
- An argument of the wrong type is [E0201](../errors/types.md#e0201), a wrong number of them [E0213](../errors/expressions.md#e0213), and a method the type does not have [E0108](../errors/expressions.md#e0108).

In the tables, `expr` is an [element expression](../language/expressions.md#positionals).

## 2.2.1 `$1` and `$2` in an Element Expression {#element-expressions}

In an element expression, `$1` and `$2` are these values.

| Called on | Methods | `$1` | `$2` |
|---|---|---|---|
| `List(T)` | `map` `filter` `find` `sort-by` `to-map` `group-by` | the element | none |
| `List(Tuple(A, B))`, such as the `entries` of a `Map` | the same | the first of the pair | the second of the pair |
| `List(T)` | `fold` | the result so far | the element |
| `Map(K, V)` | `map` `filter` | the key | the value |
| `Map(K, V)` | `update` | the value now | none |
| `Set(T)` | `filter` | the element | none |
| `Option(T)` | `map` `filter` `flat-map` | the value of the `Some` | none |
| `Result(T, E)` | `map` `flat-map` | the value of the `Ok` | none |
| `Result(T, E)` | `map-err` | the value of the `Err` | none |

A `$2` where there is none is [E0103](../errors/expressions.md#e0103). The `map` and the `filter` of an `Option` or a `Result` that holds a pair, a `Tuple(A, B)`, take it apart into `$1` and `$2` as well.

## 2.2.2 `List(T)` {#list}

A `List` holds values in order. Positions are counted from 0.

| Method | Type | Result |
|---|---|---|
| `length` | `Int` | The number of elements |
| `is-empty` | `Bool` | `true` when there are none |
| `get(i)` | `Option(T)` | The element at the position `i`, or `None` |
| `head` | `Option(T)` | The first element |
| `last` | `Option(T)` | The last element |
| `tail` | `List(T)` | Everything but the first element |
| `push(x)` | `List(T)` | With `x` added at the end |
| `prepend(x)` | `List(T)` | With `x` added at the start |
| `concat(other)` | `List(T)` | With `other` after it |
| `slice(start, end)` | `List(T)` | From the position `start` up to the one before `end`, or to the last without an `end`. A negative number counts from the end |
| `reverse` | `List(T)` | In the opposite order |
| `sort` | `List(T)` | In ascending order |
| `sort-by(expr)` | `List(T)` | In ascending order of the expression. Elements of equal value keep their order |
| `unique` | `List(T)` | Without duplicates. The first of them stays |
| `contains(x)` | `Bool` | `true` when an element equals `x` |
| `map(expr)` | `List(R)` | Each element replaced by the value of the expression |
| `filter(expr)` | `List(T)` | The elements for which the expression is `true` |
| `find(expr)` | `Option(T)` | The first element for which the expression is `true` |
| `fold(init, expr)` | the type of `init` | The last of the results, which starts at `init` and becomes the value of the expression at each element |
| `join(sep)` | `Text` | The elements with `sep` between them. Only for a `List(Text)` |
| `chunk(n)` | `List(List(T))` | In groups of `n`, the last of which may have fewer |
| `zip(other)` | `List(Tuple(T, U))` | Pairs of the elements at the same position, as many as the shorter list has |
| `to-map(expr)` | `Map(K, T)` | A map with the value of the expression as the key. Of two elements with one key, the later stays |
| `group-by(expr)` | `Map(K, List(T))` | A map of the elements by the value of the expression |
| `to-set` | `Set(T)` | The set of its elements |

```kumiki fragment
type Post = {id: Int, year: Int, title: Text, tags: List(Text)}

fn titles(posts: List(Post)) -> Text              = posts.sort-by($1.title).map($1.title).join(", ")
fn by-year(posts: List(Post)) -> Map(Int, List(Post)) = posts.group-by($1.year)
fn all-tags(posts: List(Post)) -> Set(Text)       = posts.fold({}, $2.tags.fold($1, $1.add($2)))
```

- `sort` orders numbers, `Text`s or `Time`s, and so does the expression of `sort-by` ([E0201](../errors/types.md#e0201) for any other type). For descending order, add `reverse` after it.
- `Text` is ordered by its UTF-16 code units, so capital letters come before small ones. `NaN` comes last.
- A `fold` that starts at `{}` is [E0246](../errors/expressions.md#e0246) when nothing says whether it is a `Map` or a `Set`.

## 2.2.3 `Map(K, V)` {#map}

A `Map` holds a value under each of its keys. Keys are compared by what they hold.

| Method | Type | Result |
|---|---|---|
| `size` | `Int` | The number of keys |
| `is-empty` | `Bool` | `true` when there are none |
| `keys` | `List(K)` | Its keys |
| `values` | `List(V)` | Its values |
| `entries` | `List(Tuple(K, V))` | Its pairs of a key and a value |
| `has(k)` | `Bool` | `true` when it has the key `k` |
| `get(k)` | `Option(V)` | The value of the key `k`, or `None` |
| `get-or(k, default)` | `V` | The value of the key `k`, or `default` |
| `insert(k, v)` | `Map(K, V)` | With `v` as the value of the key `k` |
| `update(k, expr)` | `Map(K, V)` | With the value of the key `k` replaced by the expression. Without that key, the same as before |
| `remove(k)` | `Map(K, V)` | Without the key `k` |
| `merge(other)` | `Map(K, V)` | With the keys and values of `other` added. For a key in both, the value of `other` |
| `filter(expr)` | `Map(K, V)` | The keys and values for which the expression is `true` |
| `map(expr)` | `Map(K, R)` | Each value replaced by the value of the expression, under the same keys |

```kumiki fragment
slot prices : Map(Text, Int) = {"apple": 120, "orange": 80}

fn cheap-first(prices: Map(Text, Int)) -> List(Text) = prices.entries.sort-by($2).map($1)
```

`keys`, `values` and `entries` come in the order the keys were added, except that keys that are whole numbers from 0 up, a `Text` such as `"10"` among them, come first and in ascending order. To show them in an order of your own, use `sort-by` on the `entries`.

## 2.2.4 `Set(T)` {#set}

A `Set` holds values without duplicates. Elements are compared by what they hold.

A `Set` is made with `["a", "b"].to-set`. Where a `Set` is expected, or beside one in a comparison, a list or the branches of an `if`, `[ ]` alone is enough, as in `slot picked : Set(Text) = ["a", "b"]`. The empty set is `{}`.

| Method | Type | Result |
|---|---|---|
| `size` | `Int` | The number of elements |
| `is-empty` | `Bool` | `true` when it has none |
| `has(x)` | `Bool` | `true` when it has `x` |
| `add(x)` | `Set(T)` | With `x` |
| `remove(x)` | `Set(T)` | Without `x` |
| `toggle(x)` | `Set(T)` | Without `x` when it has it, with `x` otherwise |
| `union(other)` | `Set(T)` | The elements in either |
| `intersect(other)` | `Set(T)` | The elements in both |
| `diff(other)` | `Set(T)` | The elements that are not in `other` |
| `filter(expr)` | `Set(T)` | The elements for which the expression is `true` |
| `to-list` | `List(T)` | Its elements, in the order that the `keys` of a `Map` have |

## 2.2.5 `Option(T)` {#option}

An `Option` is `Some(x)`, which has a value, or `None`, which has none.

| Method | Type | On `Some(x)` | On `None` |
|---|---|---|---|
| `is-some` | `Bool` | `true` | `false` |
| `is-none` | `Bool` | `false` | `true` |
| `get` | `T` | `x` | [panics](../lifecycle/errors.md#panic) |
| `get-or(default)` | `T` | `x` | `default` |
| `map(expr)` | `Option(R)` | `Some` of the expression | `None` |
| `flat-map(expr)` | `Option(R)` | the expression, which is an `Option` | `None` |
| `filter(expr)` | `Option(T)` | `Some(x)` when the expression is `true`, `None` otherwise | `None` |
| `or(other)` | `Option(T)` | `Some(x)` | `other` |
| `to-list` | `List(T)` | `[x]` | `[]` |

## 2.2.6 `Result(T, E)` {#result}

A `Result` is `Ok(x)`, a success, or `Err(e)`, a failure.

| Method | Type | On `Ok(x)` | On `Err(e)` |
|---|---|---|---|
| `is-ok` | `Bool` | `true` | `false` |
| `is-err` | `Bool` | `false` | `true` |
| `get` | `T` | `x` | [panics](../lifecycle/errors.md#panic) |
| `get-err` | `E` | [panics](../lifecycle/errors.md#panic) | `e` |
| `get-or(default)` | `T` | `x` | `default` |
| `map(expr)` | `Result(R, E)` | `Ok` of the expression | `Err(e)` |
| `map-err(expr)` | `Result(T, R)` | `Ok(x)` | `Err` of the expression |
| `flat-map(expr)` | `Result(R, E)` | the expression, which is a `Result` | `Err(e)` |
| `or(other)` | `Result(T, E)` | `Ok(x)` | `other` |
| `to-option` | `Option(T)` | `Some(x)` | `None` |

A `.get` or a `.get-err` in a `tile` is warned of unless something around it makes sure that there is a value ([W0238](../errors/tiles.md#w0238)).

A union of your own whose variants are only `Some` and `None`, or only `Ok` and `Err`, has the same methods.

## 2.2.7 `Tuple(A, B, …)` {#tuple}

A `Tuple` holds two or more values. It has no methods and no fields. Take its values out with a [`match`](../language/expressions.md#match).

```kumiki fragment
fn label(pair: Tuple(Text, Int)) -> Text = match pair with | (name, count) -> name + ": " + count
```
