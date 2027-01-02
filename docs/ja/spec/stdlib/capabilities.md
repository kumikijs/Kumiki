# 2.9 capability {#capabilities}

capability は、アプリが外に対して行える操作の種類です。[`effect`](../language/effects.md) の `cap=` と、`app` の [`caps`](../language/app.md#caps) に名前で書きます。

## 2.9.1 標準の capability {#standard}

| capability | 操作 | 定義 |
|---|---|---|
| `http.get` `http.post` `http.put` `http.patch` `http.delete` | HTTP の要求を送る | [HTTP の要求](../http/requests.md) |
| `http.cancel` | 要求を取り消す | [要求の取り消し](../language/effects.md#cancel) |
| `storage.read` `storage.write` | `localStorage` を読み書きする | [保存](../http/storage.md) |
| `session.read` `session.write` | `sessionStorage` を読み書きする | [保存](../http/storage.md) |
| `indexed.read` `indexed.write` `indexed.delete` | IndexedDB を読み書きする | [IndexedDB](../http/storage.md#indexed-db) |
| `nav.push` `nav.replace` `nav.back` | ページを移動する | [そのほかの要求](#requests) |
| `notification.show` | 通知を表示する | [そのほかの要求](#requests) |
| `log.write` | コンソールに出力する | [そのほかの要求](#requests) |
| `clipboard.write` | クリップボードに書く | [そのほかの要求](#requests) |
| `geo.read` | 端末の位置を読む | [そのほかの要求](#requests) |
| `analytics.send` | 計測イベントを送る | `app` の [`analytics`](../language/app.md#analytics)。書かないときは実装が必要 |
| `clipboard.read` | クリップボードを読む | [実装が必要](#providers) |
| `crypto.random` `crypto.hash` | 乱数、ハッシュ | [実装が必要](#providers) |
| `media.camera` `media.microphone` | カメラ、マイク | [実装が必要](#providers) |
| `socket.connect` `socket.send` | WebSocket | [実装が必要](#providers) |

「実装が必要」な capability は、アプリを表示するページが[実装を渡す](#providers)まで、必ず失敗します。このような capability の `effect` には、警告 [W0230](../errors/effects.md#w0230) が出ます。

## 2.9.2 そのほかの要求 {#requests}

`nav.*`、`notification.show`、`log.write` は、[標準 effect](./effects.md) からも使えます。`policy` や `map-request` を付けたいときに、自分の `effect` を定義します。

| capability | [要求](../language/effects.md#map-request)の型 | 結果の型 |
|---|---|---|
| `nav.push`、`nav.replace` | `{path: Text}`。`params`、`query`、`external` も書ける（[`navigate`](../routing/navigation.md#navigate) と同じ） | `Result(Unit, {message: Text})` |
| `nav.back` | `Unit` | `Unit` |
| `notification.show` | `{kind: Text, text: Text}`。`duration: Option(Duration)` も書ける（[`toast`](./effects.md#toast) と同じ） | `Unit` |
| `log.write` | 何でもよい | `Unit` |
| `clipboard.write` | `Text`（コピーする文字列） | `Result(Unit, {message: Text})` |
| `geo.read` | 下の表のフィールドを持つレコード。すべて省略できる | `Result({latitude: Float, longitude: Float, accuracy: Float}, {message: Text})` |

| `geo.read` のフィールド | 型 | 意味 | 省略したとき |
|---|---|---|---|
| `high-accuracy` | `Bool` | 時間がかかっても正確な位置を求める | `false` |
| `timeout` | `Duration` | あきらめるまでの時間 | 待ち続ける |
| `max-age` | `Duration` | ブラウザが覚えている位置を使ってよい古さ | 覚えている位置は使わない |

`accuracy` は、位置の誤差の大きさ（メートル）です。

```kumiki fragment
slot place : Option({latitude: Float, longitude: Float, accuracy: Float}) = None
slot error : Text = ""

effect locate cap=geo.read
              in=Unit
              out=Result({latitude: Float, longitude: Float, accuracy: Float}, {message: Text})
              map-request={timeout: Duration.s(10)}

tile WhereBtn = button(text="現在地")

reducer ask    on=ui.click(WhereBtn)   do= emit locate()
reducer found  on=locate.ok($p, _)     do= place := Some($p)
reducer failed on=locate.err($e, _)    do= error := $e.message
```

`clipboard.write` と `geo.read` が失敗すると、エラーの `message` は次のどれかになります。

| `message` | 意味 |
|---|---|
| `"permission denied"` | ユーザーかブラウザが許可しなかった |
| `"unavailable"` | 使えない環境か、位置がわからなかった |
| `"timeout"` | `geo.read` の `timeout` を過ぎた |
| `"aborted"` | `geo.read` の要求が取り消された |
| そのほか | ブラウザが返したエラーの文 |

どちらも、HTTPS か `localhost` のページでだけ使えます。`clipboard.write` は、ユーザーが押した操作をきっかけに発行しないと、ブラウザが拒否することがあります。

## 2.9.3 独自の capability {#custom}

標準に無い操作は、独自の capability として登録します。プログラムのファイルかディレクトリと同じ場所に、`kumiki.caps.json` を置きます。

```json
{
  "capabilities": [
    "telemetry.track",
    { "name": "payments.charge", "description": "カードで支払う" }
  ]
}
```

| フィールド | 必須 | 意味 |
|---|---|---|
| `capabilities` | 必須 | 登録する capability の一覧。名前の文字列か、`name` と `description` のオブジェクト |
| `name` | 必須 | `グループ.操作` の形の名前。小文字で書く |
| `description` | 任意 | 説明 |

- 登録すると、`caps` と `effect` の `cap` に名前を書けるようになります。登録していない名前は [E0302](../errors/effects.md#e0302) です。
- 同じ場所に無いときは、`package.json` のあるディレクトリまで、親のディレクトリを順に探します。最初に見つけたものだけを使います。
- 標準の「実装が必要」な capability も、実装を用意したらここに書きます。書くと W0230 は出なくなります。

## 2.9.4 実装を渡す {#providers}

独自の capability と、「実装が必要」な capability の処理は、アプリを表示するページの TypeScript で書きます。[`mount`](../runtime/embedding.md#mount) の `providers` に、capability の名前をキーにして渡します。

```ts
import { mount } from "@kumikijs/runtime";
import App from "./app.kumiki";

mount(App, document.getElementById("root")!, {
  providers: {
    "payments.charge": async (request) => {
      const response = await fetch("/charge", { method: "POST", body: JSON.stringify(request) });
      if (!response.ok) return { kind: "err", value: { message: "支払いに失敗しました" } };
      return { kind: "ok", value: await response.json() };
    },
  },
});
```

| 引数・戻り値 | 意味 |
|---|---|
| 1 つ目の引数 | 要求。`map-request` の値か、`in` の値 |
| 2 つ目の引数 | `mount` したアプリの capability |
| 3 つ目の引数 | `AbortSignal`。要求が取り消されると中断の通知が届く |
| 戻り値 | `{kind: "ok", value}` か `{kind: "err", value}`。`Promise` でもよい |

- `.ok` と `.err` のイベントには、`value` がそのまま届きます。
- 例外を投げると、`{message: エラーの文}` の `.err` になります。`storage.*`、`session.*`、`indexed.*` では `Text` になります。
- `providers` に標準の capability を渡すと、組み込みの処理の代わりに使われます。`notification.show` を渡すと、`toast` の表示を置き換えられます。`confirm` は置き換えられません。
