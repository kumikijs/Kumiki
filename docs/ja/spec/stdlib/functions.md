# 2.4 組み込み関数 {#functions}

組み込み関数は、定義せずに呼び出せる関数です。同じ名前の `fn` を定義すると、[そちらを呼び出します](../language/functions.md#shadowing)。

| 書き方 | 結果の型 | 結果 |
|---|---|---|
| [`now`](#now)、`Time.now` | `Time` | 現在の時刻 |
| [`random()`](#random) | `Float` | 0 以上 1 未満の乱数 |
| [`型.fresh()`](#fresh) | その型 | 新しい ID |
| [`型.parse(text)`](#conversion) | `Option(型)` | 文字列から読んだ値 |
| [`型.from-json(text)`](#from-json) | `Result(型, Text)` | 文字列の中の JSON から読んだ値 |
| `型.show(x)` | `Text` | [`x.show`](./values.md#show) と同じ |
| [`fmt(template, …)`](#fmt) | `Text` | 値を埋め込んだ文字列 |
| [`panic(message)`](#panic) | — | パニックを起こす |
| [`file-url(file)`](#file-url) | `Text` | 選んだファイルを表示できる URL |
| `prefers-dark()` | `Bool` | OS の設定がダークモードなら `true`（[テーマの切り替え](../style/theme.md#switching)） |

テストで `now`、`random()`、`T.fresh()` を毎回同じ値にするには、[その値を書きます](../testing/tests.md#environment)。

## 2.4.1 `now` {#now}

`now` は、計算したときの時刻です。予約語なので、括弧は付けません。

`tile` の中の `now` は、表示を計算したときの時刻のまま変わりません。時計のように進めるには、[`timer`](../lifecycle/events.md#timer) の `reducer` で `slot` に書き込みます。

```kumiki fragment
slot clock : Time = now

reducer tick on=timer(1s) do= clock := now

tile Clock = text(clock.format("HH:mm:ss"))
```

## 2.4.2 `random` {#random}

`random()` は、呼び出すたびに違う値になります。

```kumiki fragment
fn roll() -> Int = (random() * 6).floor + 1
```

## 2.4.3 ID の生成 {#fresh}

`型.fresh()` は、新しい ID を作ります。ID は UUID（バージョン 7）の文字列です。同じ画面で作った ID は、作った順に並べ替えられます。

```kumiki fragment
type TodoId = nominal Text

slot todos : Map(TodoId, Text) = {}

tile AddBtn = button(text="追加")

reducer add on=ui.click(AddBtn) do= todos[TodoId.fresh()] := "新しい項目"
```

型は、`Text` か、中身が `Text` の型です。ほかの型では [E0802](../errors/expressions.md#e0802) です。

## 2.4.4 文字列から値へ {#conversion}

`型.parse(text)` は、文字列をその型の値として読みます。読めないときは `None` です。

```kumiki fragment
type Price = nominal Int where positive

fn to-price(text: Text) -> Option(Price) = Price.parse(text.trim)
```

文字列の読み方は、型の中身で決まります。

| 中身の型 | 読める文字列 | 読めない例 |
|---|---|---|
| `Int` | 符号と数字。正確に表せる範囲まで | `"1.5"`、`"1e3"`、`" 12 "`、`""` |
| `Float` | 符号、数字、小数部、`e` の指数 | `".5"`、`"1."`、`"Infinity"`、`""` |
| `Bool` | `"true"`、`"false"` | `"yes"`、`""` |
| `Time` | [時刻として読める文字列](./values.md#time-parse) | `"2026/08/14"`、`""` |
| `Text` | 1 文字以上の文字列 | `""` |
| `Bytes` | 1 文字以上の文字列（UTF-8 のバイト列になる） | `""` |

- 型の[条件](../language/types.md#refinement)を満たさない値も `None` です。`Price.parse("-5")` は `None` です。
- 前後の空白は読みません。空白がありうるときは、先に `trim` を呼びます。
- `text.parse-int` は `Int.parse(text)`、`text.parse-float` は `Float.parse(text)` と同じです。条件の付いた型へは、その型の `parse` を使います（使わないと [E0242](../errors/types.md#e0242)）。
- レコードなど、ほかの型では [E0802](../errors/expressions.md#e0802) です。

### `from-json` {#from-json}

`型.from-json(text)` は、文字列をその型の [JSON](../http/json.md) として読みます。`Decoder.Json` と[同じ確認](../http/json.md#check)をします。読めないときは `Err` で、`"expected Int at .id"` のような理由が入ります。

```kumiki fragment
type Draft = {title: Text, tags: List(Text) = []}

fn pasted(text: Text) -> Option(Draft)
    = match Draft.from-json(text) with
        | Ok(draft) -> Some(draft)
        | Err(_)    -> None
```

型は、型引数の無い名前で書きます。`List(Draft)` を読むには、`type Drafts = List(Draft)` と定義して `Drafts.from-json(text)` と書きます。

## 2.4.5 `fmt` {#fmt}

`fmt(template, 値, …)` は、`template` の中の `{0}`、`{1}`、… を、後ろの値で置き換えた文字列です。番号は 0 から始まり、同じ番号を何度でも使えます。値は [`show`](./values.md#show) と同じ文字列になります。

```kumiki fragment
fn summary(done: Int, all: Int) -> Text = fmt("{1} 件のうち {0} 件が完了", done, all)
```

`template` の番号と値の数が合わないときは、警告 [W0214](../errors/expressions.md#w0214) が出ます。値の無い番号は、`{2}` のようにそのまま残ります。

## 2.4.6 `panic` {#panic}

`panic(message)` は、[パニック](../lifecycle/errors.md#panic)を起こします。`message` は `Text` です。起きるはずのない状態を知らせるときに使います。式の中にも、`reducer` の[文](../language/reducers.md#statements)としても書けます。

## 2.4.7 `file-url` {#file-url}

`file-url(file)` は、ユーザーが選んだ [`File`](./types.md#file) を画面に表示するための URL です。`image` の `src` などに渡します。

```kumiki fragment
slot avatar : Option(File) = None

tile Preview = column(match avatar with
                 | Some(file) -> image(src=file-url(file), alt="選んだ画像")
                 | None       -> text("画像を選んでください"))
```
