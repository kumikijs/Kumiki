# 2.2 コレクション {#collections}

この節は、`List`、`Map`、`Set`、`Option`、`Result`、`Tuple` のメソッドを定義します。

どのメソッドも元の値を変えず、新しい値を返します。`slot` の値を変えるには、結果を代入します。

```kumiki fragment
slot tags : List(Text) = []

tile AddBtn = button(text="追加")

reducer add on=ui.click(AddBtn) do= tags := tags.push("新しいタグ")
```

- 引数の無いメソッドは、括弧を省略できます。`tags.length` と `tags.length()` は同じです。
- 引数の型が合わないと [E0201](../errors/types.md#e0201)、数が合わないと [E0213](../errors/expressions.md#e0213)、その型に無いメソッドは [E0108](../errors/expressions.md#e0108) です。

表の中の `式` は、[要素ごとの式](../language/expressions.md#positionals)です。

## 2.2.1 要素ごとの式の `$1` と `$2` {#element-expressions}

要素ごとの式の中で、`$1` と `$2` は次の値になります。

| 呼び出す値 | メソッド | `$1` | `$2` |
|---|---|---|---|
| `List(T)` | `map` `filter` `find` `sort-by` `to-map` `group-by` | 要素 | 使えない |
| `List(Tuple(A, B))`（`Map` の `entries` など） | 同上 | 組の 1 つ目 | 組の 2 つ目 |
| `List(T)` | `fold` | ここまでの結果 | 要素 |
| `Map(K, V)` | `map` `filter` | キー | 値 |
| `Map(K, V)` | `update` | いまの値 | 使えない |
| `Set(T)` | `filter` | 要素 | 使えない |
| `Option(T)` | `map` `filter` `flat-map` | `Some` の値 | 使えない |
| `Result(T, E)` | `map` `flat-map` | `Ok` の値 | 使えない |
| `Result(T, E)` | `map-err` | `Err` の値 | 使えない |

使えない `$2` を書くと [E0103](../errors/expressions.md#e0103) です。`Option` と `Result` の `map` と `filter` も、値が 2 つの値の組（`Tuple(A, B)`）のときは、`$1` と `$2` に分かれます。

## 2.2.2 `List(T)` {#list}

`List` は、値を順に並べたものです。位置は 0 から数えます。

| メソッド | 結果の型 | 結果 |
|---|---|---|
| `length` | `Int` | 要素の数 |
| `is-empty` | `Bool` | 要素が無ければ `true` |
| `get(i)` | `Option(T)` | 位置 `i` の要素。無ければ `None` |
| `head` | `Option(T)` | 最初の要素 |
| `last` | `Option(T)` | 最後の要素 |
| `tail` | `List(T)` | 最初の要素を除いた残り |
| `push(x)` | `List(T)` | 末尾に `x` を足したもの |
| `prepend(x)` | `List(T)` | 先頭に `x` を足したもの |
| `concat(other)` | `List(T)` | 後ろに `other` をつないだもの |
| `slice(start, end)` | `List(T)` | 位置 `start` から `end` の手前まで。`end` を省略すると最後まで。負の数は末尾から数える |
| `reverse` | `List(T)` | 逆順にしたもの |
| `sort` | `List(T)` | 昇順に並べたもの |
| `sort-by(式)` | `List(T)` | 式の値の昇順に並べたもの。同じ値の要素は元の順を保つ |
| `unique` | `List(T)` | 重複を除いたもの。最初に出たものを残す |
| `contains(x)` | `Bool` | `x` と等しい要素があれば `true` |
| `map(式)` | `List(R)` | 各要素を式の値に置き換えたもの |
| `filter(式)` | `List(T)` | 式が `true` になる要素だけを残したもの |
| `find(式)` | `Option(T)` | 式が `true` になる最初の要素 |
| `fold(init, 式)` | `init` の型 | `init` から始めて、要素ごとに式で結果を更新した最後の値 |
| `join(sep)` | `Text` | 要素を `sep` でつないだ文字列。`List(Text)` だけで使える |
| `chunk(n)` | `List(List(T))` | `n` 個ずつに分けたもの。最後は `n` 個より少ないことがある |
| `zip(other)` | `List(Tuple(T, U))` | 同じ位置の要素の組。短いほうの長さになる |
| `to-map(式)` | `Map(K, T)` | 式の値をキーにしたマップ。同じキーは後の要素が残る |
| `group-by(式)` | `Map(K, List(T))` | 式の値ごとに要素をまとめたマップ |
| `to-set` | `Set(T)` | 要素の集合 |

```kumiki fragment
type Post = {id: Int, year: Int, title: Text, tags: List(Text)}

fn titles(posts: List(Post)) -> Text              = posts.sort-by($1.title).map($1.title).join("、")
fn by-year(posts: List(Post)) -> Map(Int, List(Post)) = posts.group-by($1.year)
fn all-tags(posts: List(Post)) -> Set(Text)       = posts.fold({}, $2.tags.fold($1, $1.add($2)))
```

- `sort` の要素と `sort-by` の式の値は、数値・`Text`・`Time` のどれかです（ほかの型は [E0201](../errors/types.md#e0201)）。降順にするには `sort-by` の後に `reverse` を付けます。
- `Text` は、文字コード（UTF-16）の順に並べます。大文字は小文字より先です。`NaN` は最後になります。
- `fold` の `init` に `{}` を書いて、`Map` か `Set` かが決まらないときは [E0246](../errors/expressions.md#e0246) です。

## 2.2.3 `Map(K, V)` {#map}

`Map` は、キーと値の対応です。1 つのキーに値は 1 つです。キーは値の中身で比べます。

| メソッド | 結果の型 | 結果 |
|---|---|---|
| `size` | `Int` | キーの数 |
| `is-empty` | `Bool` | キーが無ければ `true` |
| `keys` | `List(K)` | キーの一覧 |
| `values` | `List(V)` | 値の一覧 |
| `entries` | `List(Tuple(K, V))` | キーと値の組の一覧 |
| `has(k)` | `Bool` | キー `k` があれば `true` |
| `get(k)` | `Option(V)` | キー `k` の値。無ければ `None` |
| `get-or(k, default)` | `V` | キー `k` の値。無ければ `default` |
| `insert(k, v)` | `Map(K, V)` | キー `k` の値を `v` にしたもの |
| `update(k, 式)` | `Map(K, V)` | キー `k` の値を式の値に置き換えたもの。キーが無ければ元のまま |
| `remove(k)` | `Map(K, V)` | キー `k` を除いたもの |
| `merge(other)` | `Map(K, V)` | `other` のキーと値を足したもの。同じキーは `other` の値になる |
| `filter(式)` | `Map(K, V)` | 式が `true` になるキーと値だけを残したもの |
| `map(式)` | `Map(K, R)` | 各値を式の値に置き換えたもの。キーは変わらない |

```kumiki fragment
slot prices : Map(Text, Int) = {"りんご": 120, "みかん": 80}

fn cheap-first(prices: Map(Text, Int)) -> List(Text) = prices.entries.sort-by($2).map($1)
```

`keys`、`values`、`entries` の順序は、キーを追加した順です。ただし、0 以上の整数（`Text` の `"10"` も含む）のキーは、先に小さい順で並びます。順序を決めて表示するときは、`entries` を `sort-by` で並べ替えます。

## 2.2.4 `Set(T)` {#set}

`Set` は、重複のない値の集まりです。要素は値の中身で比べます。

`Set` は、`["a", "b"].to-set` で作ります。`Set` 型が求められる場所では、`slot picked : Set(Text) = ["a", "b"]` のように `[ ]` だけでも書けます。比較、リスト、`if` の分岐で `Set` と並べるときも同じです。空の集合は `{}` です。

| メソッド | 結果の型 | 結果 |
|---|---|---|
| `size` | `Int` | 要素の数 |
| `is-empty` | `Bool` | 要素が無ければ `true` |
| `has(x)` | `Bool` | `x` があれば `true` |
| `add(x)` | `Set(T)` | `x` を足したもの |
| `remove(x)` | `Set(T)` | `x` を除いたもの |
| `toggle(x)` | `Set(T)` | `x` があれば除き、無ければ足したもの |
| `union(other)` | `Set(T)` | どちらかにある要素 |
| `intersect(other)` | `Set(T)` | 両方にある要素 |
| `diff(other)` | `Set(T)` | `other` に無い要素 |
| `filter(式)` | `Set(T)` | 式が `true` になる要素だけを残したもの |
| `to-list` | `List(T)` | 要素の一覧。順序は `Map` の `keys` と同じ |

## 2.2.5 `Option(T)` {#option}

`Option` は、値がある `Some(x)` か、値が無い `None` です。

| メソッド | 結果の型 | `Some(x)` のとき | `None` のとき |
|---|---|---|---|
| `is-some` | `Bool` | `true` | `false` |
| `is-none` | `Bool` | `false` | `true` |
| `get` | `T` | `x` | [パニック](../lifecycle/errors.md#panic)になる |
| `get-or(default)` | `T` | `x` | `default` |
| `map(式)` | `Option(R)` | `Some(式の値)` | `None` |
| `flat-map(式)` | `Option(R)` | 式の値。式は `Option` を返す | `None` |
| `filter(式)` | `Option(T)` | 式が `true` なら `Some(x)`、`false` なら `None` | `None` |
| `or(other)` | `Option(T)` | `Some(x)` | `other` |
| `to-list` | `List(T)` | `[x]` | `[]` |

## 2.2.6 `Result(T, E)` {#result}

`Result` は、成功の `Ok(x)` か、失敗の `Err(e)` です。

| メソッド | 結果の型 | `Ok(x)` のとき | `Err(e)` のとき |
|---|---|---|---|
| `is-ok` | `Bool` | `true` | `false` |
| `is-err` | `Bool` | `false` | `true` |
| `get` | `T` | `x` | [パニック](../lifecycle/errors.md#panic)になる |
| `get-err` | `E` | [パニック](../lifecycle/errors.md#panic)になる | `e` |
| `get-or(default)` | `T` | `x` | `default` |
| `map(式)` | `Result(R, E)` | `Ok(式の値)` | `Err(e)` |
| `map-err(式)` | `Result(T, R)` | `Ok(x)` | `Err(式の値)` |
| `flat-map(式)` | `Result(R, E)` | 式の値。式は `Result` を返す | `Err(e)` |
| `or(other)` | `Result(T, E)` | `Ok(x)` | `other` |
| `to-option` | `Option(T)` | `Some(x)` | `None` |

`tile` の中の `.get` と `.get-err` は、値があることを確かめていないと警告されます（[W0238](../errors/tiles.md#w0238)）。

`Some` と `None`、`Ok` と `Err` だけをバリアントに持つ自分のユニオン型でも、同じメソッドを使えます。

## 2.2.7 `Tuple(A, B, …)` {#tuple}

`Tuple` は、2 つ以上の値の組です。メソッドもフィールドもありません。中の値は [`match`](../language/expressions.md#match) で取り出します。

```kumiki fragment
fn label(pair: Tuple(Text, Int)) -> Text = match pair with | (name, count) -> name + ": " + count
```
