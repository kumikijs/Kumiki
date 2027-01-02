# 7.2 エラーの処理 {#errors}

Kumiki の式には、例外を捕まえる構文がありません。失敗は、種類ごとに決まった場所で受け取ります。

| 失敗 | 受け取る場所 |
|---|---|
| `effect` が失敗した | [`.err` のイベント](../language/effects.md#result) |
| `reducer` の実行中にパニックが起きた | [`app.error`](#app-error) |
| 画面の表示中にパニックが起きた | [`error-boundary`](#error-boundary)。無ければ [`route.error`](#route-error) |

## 7.2.1 パニック {#panic}

パニックは、式を計算できなくなったときに起きる失敗です。次のときに起きます。

| 原因 | 避け方 |
|---|---|
| `None` に `.get` を使った | `.get-or` か `match` を使う |
| `Err` に `.get`、`Ok` に `.get-err` を使った | `match` を使う |
| `List` に無い位置や、`Map` に無いキーを `[ ]` で読み書きした | `.get(…)` で `Option` として読む |
| `match` のどの分岐にも合わなかった | `_` の分岐を書く |
| [`panic(文)`](../stdlib/functions.md) を呼んだ | — |

`reducer` でパニックが起きると、その `reducer` による `slot` の変更をすべて取り消し、`emit` した `effect` も発行しません。アプリは動き続けます。

## 7.2.2 `app.error` {#app-error}

`app.error` は、`reducer` の実行中など、画面の表示以外でパニックが起きたときのイベントです。`$event` の型は `PanicInfo` です。

```kumiki
slot items   : List(Text) = []
slot problem : Text       = ""

tile FirstBtn = button(text="最初の項目")

reducer pick  on=ui.click(FirstBtn) do= problem := items[0]
reducer alert on=app.error          do= problem := "エラーが起きました: " + $event.message

tile Home = page(FirstBtn, text(problem))

app ErrorDemo
    caps   = []
    routes = {"/" -> Home}
    init   = []
```

`PanicInfo` は、次のフィールドを持つレコードです。

| フィールド | 型 | 意味 |
|---|---|---|
| `message` | `Text` | 失敗の理由 |
| `location` | `Text` | 失敗した場所。`reducer "pick"` など |
| `category` | `Text` | 失敗の種類（下の表） |
| `episode-id` | `Option(Text)` | 失敗を記録した[エピソード](../runtime/episodes.md)の番号。記録していなければ `None` |
| `cause` | `Option(Text)` | 元になったエラーの文 |

| `category` | 意味 |
|---|---|
| `"reducer"` | `reducer` の実行中 |
| `"tile-render"` | 画面の表示中。`error-boundary` と `route.error` にだけ届く |
| `"effect"` | `effect` の発行中、または結果を渡している間 |
| `"capability"` | `caps` に無い capability を使った |
| `"route"` | ルートを決めている間 |
| `"hydrate"` | サーバーが作ったページを引き継いでいる間 |
| `"unknown"` | そのほか |

`app.error` の `reducer` の中で起きたパニックは、`app.error` をもう一度起こしません。コンソールに出力します。

## 7.2.3 `error-boundary` {#error-boundary}

`error-boundary` は、`tile` の表示中に起きたパニックを受け取り、代わりの `tile` を表示します。

```kumiki fragment
slot names : List(Text) = []

tile Fallback in=PanicInfo = card(heading("表示できません"), text($1.message))

tile Ranking
    error-boundary = Fallback
    = card(text("1 位 " + names[0]), text("2 位 " + names[1]))

tile Dashboard = column(heading("集計"), Ranking)
```

- `Ranking` の中と、`Ranking` が呼び出す `tile` の中で起きたパニックを受け取ります。上の例では、`Ranking` の代わりに `Fallback` を表示し、「集計」の見出しはそのまま表示します。
- 範囲が重なるときは、パニックが起きた場所に最も近い `error-boundary` が受け取ります。
- 代わりの `tile` は、`$1` で `PanicInfo` を受け取ります。`$1` を使うときは `in=PanicInfo` と書きます（[E0220](../errors/tiles.md#e0220)）。
- 代わりの `tile` が、自分自身を `error-boundary` に指定することはできません（[E0005](../errors/tiles.md#e0005)）。
- 受け取ったパニックでは、`route.error` は起きません。
- 表示し直してパニックが起きなければ、元の `tile` に戻ります。

## 7.2.4 `route.error` {#route-error}

`route.error("パターン")` は、そのルートの表示中にパニックが起き、受け取る `error-boundary` が無いときに起きるイベントです。別のページへ移すために使います。

```kumiki fragment
slot names : Map(Text, Text) = {}

tile Profile = page(heading(names[route.params.get-or("id", "")]))
tile People  = page(heading("一覧"))

reducer leave
    on=route.error("/people/:id")
    do= emit navigate-replace({path: "/people"})

app Directory
    caps   = [nav.replace]
    routes = {"/people" -> People, "/people/:id" -> Profile}
    init   = []
```

- `$event` の型は `RouteErrorInfo` です。`PanicInfo` のフィールドに、`pattern: Text`（ルートのパターン）を加えたレコードです。`$route` では、表示していたルートを読めます。
- `reducer` を実行した後に、画面を 1 回だけ表示し直します。もう一度パニックが起きると、エラーの内容を画面に表示します。
- `route.error` の `reducer` が無いときも、エラーの内容を画面に表示します。
