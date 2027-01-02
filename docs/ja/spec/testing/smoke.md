# 8.7 `kumiki smoke` {#smoke}

`kumiki smoke` は、ブラウザを使わずにアプリの各ページを HTML の文書に表示し、すべてのコントロールを 1 回ずつ操作するコマンドです。途中で何かが壊れると失敗します。[パニック](../lifecycle/errors.md#panic)のように、[`kumiki check`](../tools/cli.md#check) では見つからない不具合を見つけます。結果が正しいかどうかは判定しません。それを確かめるには、[`test`](./tests.md) か[シナリオ](./scenarios.md)を書きます。

```sh
kumiki smoke app.kumiki
```

異常がなければ、次のように出力します。

```
ok — mounted, rendered, 4 interaction(s) on 2 of 2 route(s), no runtime errors
```

## 8.7.1 実行する内容 {#steps}

[ルート](#routes)ごとに、次のことを行います。

1. ストレージが空の状態で、そのパスのページを表示します。
2. ページにあるコントロールを 1 回ずつ操作します。操作の結果で現れたものも含めて、40 個までです。操作のたびに 20 ミリ秒待ちます。
3. アプリを終了します。

| 要素 | 操作 |
|---|---|
| `button` など、クリックできるもの | クリックする |
| `input`、`textarea` | `smoke` と入力する |
| `check`、`switch`、`radio` | クリックする |
| `select` | 最後の選択肢を選ぶ |
| `form` | 送信する |
| [`on=` に指定したキー](../stdlib/events.md#keys)を受け取るコントロール | そのキーを押す |

`disabled=true` のようにユーザーが操作できないコントロールと、ファイルの選択は飛ばします。

### ルート {#routes}

| ルート | 開くパス |
|---|---|
| `"/todos"` | そのパス |
| `"/files/*"` | `/files`。`/files` を別のルートが受け取るときは、その下のパス |
| `"/todos/:id"` | `--path` で渡したパス |
| [`sub-routes`](../routing/nested.md) を持つもの | サブルートのパス |
| [リダイレクト](../routing/routes.md#redirects) | 開かない |

前のルートの状態は、次のルートに残りません。開くたびに、すべての `slot` は初期値から、ストレージは空から、[`app.http.json`](#http) のリストは最初の応答から始まります。

```sh
kumiki smoke app.kumiki --path /todos/1 --path /todos/2
```

開かなかったルートは、出力に名前が出ます。失敗にはなりません。

```
ok — mounted, rendered, 4 interaction(s) on 2 of 3 route(s), no runtime errors
  not visited: /todos/:id — give a path of each with --path
```

アプリのどのルートにも当てはまらないパスを渡すとエラーになり、終了コードは 2 です。

## 8.7.2 失敗する条件 {#failures}

失敗は、段階とページのパスを付けて出力します。複数のルートで同じ失敗が起きたときは、1 回だけ出力します。例外のスタックが続きますが、ここでは省いています。

```
runtime smoke failed (mounted=true, rendered=true, interactions=4, routes=2 of 2):
  [interaction] /: [kumiki] panic in reducer "add": get called on None (on click button[0] ("Add"))
  [mount] /stats: [kumiki] panic in render: Index 0 is out of range for a List of length 0
```

| `[段階]` | 原因 |
|---|---|
| `[mount]` | 起動中に例外が発生した |
| `[initial-render]` | ページに、文字も画像もコントロールも表示されない |
| `[interaction]` | 操作中に例外が発生したか、コンソールにエラーが出た。または、何も表示されなくなった |
| `[async]` | 待っている間に、上と同じことが起きた |
| `[dispose]` | 終了中に例外が発生したか、コンソールにエラーが出た |

コンソールに出るエラーには、次のものがあります。

- [`error-boundary`](../lifecycle/errors.md#error-boundary) が受け取らなかったパニック
- [条件](../language/types.md#refinement)を満たさない値の書き込み
- [`.err`](../language/effects.md#result) を受け取る `reducer` が無い `effect` の失敗
- [応答のファイル](#http)に無いリクエスト
- ホストの実装が必要な標準の[ケイパビリティ](../stdlib/capabilities.md)のうち、`kumiki.caps.json` に無いものの使用

`reducer` の実行が、何も待たずに 10000 回を超えて続くか、全部で 100000 回を超えると、そこで終わり、`[async]` の失敗になります。メッセージには、次に実行するはずだった `reducer` が出ます。回数は、タイマーやリクエストの応答を待つと 0 に戻ります。

失敗すると、終了コードは 1 です。`--diagnostics-as-issues` を付けると、画面の更新で要素を変更せずに作り直したときにも失敗します（[画面の更新](../runtime/rendering.md#update)）。

## 8.7.3 HTTP リクエストへの応答 {#http}

`kumiki smoke` は、ネットワークを使いません。アプリのリクエストには、プログラムの隣にあるファイルの内容で応答します。ファイル名は、プログラムの名前に `.http.json` を付けたものです。`app.kumiki` なら `app.http.json` です。

```json
{
  "GET /api/quote": { "json": { "text": "Make it work.", "author": "Kent Beck" } },
  "GET /api/quotes": [{ "json": [] }, { "json": [{ "id": 7 }] }],
  "POST /api/quotes": { "status": 503, "text": "busy" }
}
```

キーには、大文字のメソッド、空白、URL のパスを書きます。URL のホストは書きません。

| キー | 応答するリクエスト |
|---|---|
| `"GET /api/quotes"` | `/api/quotes` への `GET`。クエリは問わない |
| `"GET /api/quotes?tag=a"` | クエリまで同じもの。上のキーより優先する |

値には、応答か、応答のリストを書きます。リストは先頭から順に使い、最後の応答は繰り返し使います。

| 応答のフィールド | 型 | 意味 | 省略したとき |
|---|---|---|---|
| `status` | 200 から 599 までの整数 | ステータス | 200 |
| `json` | 任意 | 本文。JSON にして返す | 本文なし |
| `text` | 文字列 | 本文。そのまま返す。`json` があるときは使わない | 本文なし |
| `headers` | 値が文字列のレコード | ヘッダー | `json` があるときは `content-type: application/json` |

- 合うキーが無いリクエストがあると、`.err` を受け取る `reducer` があっても失敗します。
- ファイルの形式が違うときは、間違いをすべて表示し、アプリを起動しません。
- `out` が [`Stream`](../http/streams.md#response) の `effect` には、`json` や `text` の全体が一度に届きます。行やイベントは `text` に書き、その種類を `headers` の `content-type` に書きます。
- [WebSocket](../http/streams.md#socket) は開きますが、メッセージは届きません。

## 8.7.4 ほかの `effect` の結果 {#effects}

[独自のケイパビリティ](../stdlib/capabilities.md#custom)を使う `effect` には、[`kumiki.providers.ts`](../stdlib/capabilities.md#providers) に書いた実装の結果が届きます。実装が `fetch` で送るリクエストにも、アプリのリクエストと[同じファイル](#http)から応答します。

自分で作ったページから `mount` に渡しているときのように、実装が無いと、`effect` に結果は届きません。これは失敗にはならず、出力に `effect` の名前が出ます。

```
ok — mounted, rendered, 4 interaction(s) on 2 of 2 route(s), no runtime errors
  left waiting for the host: drops (page.drops) — app.effects.json can answer
```

結果を渡すには、プログラムの隣のファイルに書きます。ファイル名は、プログラムの名前に `.effects.json` を付けたものです。形式は、[シナリオの `effects`](./scenarios.md#effects) と同じです。

```json
{
  "drops": [
    { "outcome": "ok", "value": "notes.txt" },
    { "outcome": "err", "value": "too large" }
  ]
}
```

- どの `effect` も書けます。書いた `effect` は実行しません。リクエストの応答も、`.http.json` からは探しません。
- プログラムに無い `effect` の名前や、`effect` の `out` に合わない `value` があるときは、間違いをすべて表示し、アプリを起動しません。
