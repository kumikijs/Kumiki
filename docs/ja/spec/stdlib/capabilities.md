# 2.9 ケイパビリティ {#capabilities}

ケイパビリティは、アプリが外に対して行える操作の種類です。[`effect`](../language/effects.md) の `cap=` と、`app` の [`caps`](../language/app.md#caps) に名前で書きます。

## 2.9.1 標準のケイパビリティ {#standard}

<!-- capabilities:start -->

| ケイパビリティ | 操作 | 定義 |
|---|---|---|
| `http.get` `http.post` `http.put` `http.patch` `http.delete` | HTTP リクエストを送る | [HTTP リクエスト](../http/requests.md) |
| `http.cancel` | リクエストを取り消す | [リクエストの取り消し](../language/effects.md#cancel) |
| `storage.read` `storage.write` | `localStorage` を読み書きする | [保存](../http/storage.md) |
| `storage.watch` | ほかのタブが `localStorage` に書いた値を受け取る | [ほかのタブでの変更](../http/storage.md#watch) |
| `session.read` `session.write` | `sessionStorage` を読み書きする | [保存](../http/storage.md) |
| `indexed.read` `indexed.write` `indexed.delete` | IndexedDB を読み書きする | [IndexedDB](../http/storage.md#indexed-db) |
| `socket.connect` `socket.send` | WebSocket を開く、そこに送る | [WebSocket](../http/streams.md#socket) |
| `nav.push` `nav.replace` `nav.back` | ページを移動する | [そのほかのリクエスト](#requests) |
| `notification.show` | 通知を表示する | [そのほかのリクエスト](#requests) |
| `log.write` | コンソールに出力する | [そのほかのリクエスト](#requests) |
| `clipboard.write` | クリップボードに書く | [そのほかのリクエスト](#requests) |
| `file.save` | テキストをファイルとして保存する | [そのほかのリクエスト](#requests) |
| `geo.read` | 端末の位置を読む | [そのほかのリクエスト](#requests) |
| `analytics.send` | 計測イベントを送る | `app` の [`analytics`](../language/app.md#analytics)。書かないときは実装が必要 |
| `clipboard.read` | クリップボードを読む | [実装が必要](#providers) |
| `crypto.random` `crypto.hash` | 乱数、ハッシュ | [実装が必要](#providers) |
| `media.camera` `media.microphone` | カメラ、マイク | [実装が必要](#providers) |

<!-- capabilities:end -->

「実装が必要」なケイパビリティは、アプリを表示するページが[実装を渡す](#providers)まで、必ず失敗します。このようなケイパビリティの `effect` には、警告 [W0230](../errors/effects.md#w0230) が出ます。

## 2.9.2 そのほかのリクエスト {#requests}

`nav.*`、`notification.show`、`log.write` は、[標準の `effect`](./effects.md) からも使えます。`policy` や `map-request` を付けたいときに、自分の `effect` を定義します。

| ケイパビリティ | [リクエスト](../language/effects.md#map-request)の型 | 結果の型 |
|---|---|---|
| `nav.push`、`nav.replace` | `{path: Text}`。`params`、`query`、`external` も書ける（[`navigate`](../routing/navigation.md#navigate) と同じ） | `Result(Unit, {message: Text})` |
| `nav.back` | `Unit` | `Unit` |
| `notification.show` | `{kind: Text, text: Text}`。`duration: Option(Duration)` も書ける（[`toast`](./effects.md#toast) と同じ） | `Unit` |
| `log.write` | 何でもよい | `Unit` |
| `clipboard.write` | `Text`（コピーする文字列） | `Result(Unit, {message: Text})` |
| `file.save` | `{name: Text, text: Text}`。`type: Text` も書ける（[ファイルの保存](#file-save)） | `Unit` |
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
| `"aborted"` | `geo.read` のリクエストが取り消された |
| そのほか | ブラウザが返したエラーの文 |

どちらも、HTTPS か `localhost` のページでだけ使えます。`clipboard.write` は、ユーザーが押した操作をきっかけに発行しないと、ブラウザが拒否することがあります。

### ファイルの保存 {#file-save}

`file.save` は、ダウンロードのリンクを押したときのように、テキストをブラウザにファイルとして保存させます。

| `file.save` のフィールド | 型 | 意味 |
|---|---|---|
| `name` | `Text` | `"expenses.csv"` のようなファイルの名前 |
| `text` | `Text` | ファイルの内容。UTF-8 で書く |
| `type` | `Text` | `"text/csv"` のようなファイルの種類。省略すると `"text/plain"` |

```kumiki fragment
slot notes : List(Text) = []

effect export cap=file.save
              in=List(Text)
              out=Unit
              map-request={name: "notes.txt", text: $1.join("\n")}

tile ExportBtn = button(text="書き出す")

reducer save on=ui.click(ExportBtn) do= emit export(notes)
```

`.ok` は、ファイルをブラウザに渡したときに届きます。ブラウザは、その後で保存する場所をユーザーに聞くことがあります。実際に保存されたかどうかはわかりません。

## 2.9.3 独自のケイパビリティ {#custom}

標準に無い操作は、独自のケイパビリティとして登録します。プログラムのファイルかフォルダと同じ場所に、`kumiki.caps.json` を置きます。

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
| `capabilities` | 必須 | 登録するケイパビリティの一覧。名前の文字列か、`name` と `description` のオブジェクト |
| `name` | 必須 | `グループ.操作` の形の名前。小文字で書く |
| `description` | 任意 | 説明 |

- 登録すると、`caps` と `effect` の `cap` に名前を書けるようになります。登録していない名前は [E0302](../errors/effects.md#e0302) です。
- 同じ場所に無いときは、`package.json` のあるフォルダまで、親のフォルダを順に探します。最初に見つけたものだけを使います。
- 標準の「実装が必要」なケイパビリティも、実装を用意したらここに書きます。書くと W0230 は出なくなります。

## 2.9.4 実装を渡す {#providers}

独自のケイパビリティと、「実装が必要」なケイパビリティの処理は、TypeScript で書きます。プログラムの隣に `kumiki.providers.ts` を置き、ケイパビリティの名前をキーにしたオブジェクトをデフォルトエクスポートします。

```ts
import type { CapabilityProvider } from "@kumikijs/runtime";

const providers: Record<string, CapabilityProvider> = {
  "payments.charge": async (request) => {
    const response = await fetch("/charge", { method: "POST", body: JSON.stringify(request) });
    if (!response.ok) return { kind: "err", value: { message: "支払いに失敗しました" } };
    return { kind: "ok", value: await response.json() };
  },
};

export default providers;
```

[`kumiki build`](../runtime/build.md)、[`kumiki dev`](../runtime/dev.md)、[`kumiki smoke`](../testing/smoke.md#effects) が[このファイルを読み込みます](#providers-file)。自分で作ったページにアプリを表示するときは、[`mount`](../runtime/embedding.md#mount) の `providers` に実装を渡します。

```ts
mount(App, document.getElementById("root")!, { providers });
```

| 引数・戻り値 | 意味 |
|---|---|
| 1 つ目の引数 | リクエスト。`map-request` の値か、`in` の値 |
| 2 つ目の引数 | `mount` したアプリのケイパビリティ |
| 3 つ目の引数 | `AbortSignal`。リクエストが取り消されるか、新しいリクエストに置き換わると、中断の通知が届く。その後に返した結果は使わない |
| 4 つ目の引数 | [アイテム](../http/streams.md)を 1 つ渡す関数。`out` が `Stream` の `effect` で使う。結果を返すと、ストリームは終わる |
| 戻り値 | `{kind: "ok", value}` か `{kind: "err", value}`。`Promise` でもよい |

- `.item`、`.ok`、`.err` のイベントには、`effect` に書いた[型で読んだ](#provider-types)値が届きます。
- 4 つ目の引数は、結果の `Promise` が決まるまで何度でも呼べます。`out` が `Result` の `effect` で呼ぶと、失敗になります。
- 例外を投げると、`{message: エラーの文}` の `.err` になります。エラーの型が `Text` の `effect` では、エラーの文そのものになります。`storage.*`、`session.*`、`indexed.*` では `Text` に、`socket.*` ではコードが `0` の [`SocketError`](../http/streams.md#socket-error) に、`http.*` では状態コードが `0` の [`HttpError`](../http/requests.md#http-error) になります。
- 何度も結果を渡す実装は、`Promise` を決めないままでもかまいません。リクエストが取り消されるか、アプリが終了するまで続きます。
- `providers` に標準のケイパビリティを渡すと、組み込みの処理の代わりに使われます。`notification.show` を渡すと、`toast` の表示を置き換えられます。`confirm` は置き換えられません。

### 答えの型 {#provider-types}

答えの `value` とアイテムは、`effect` の `out` に書いた型で読みます。

| 型 | アプリの中での形 | ほかに読める形 |
|---|---|---|
| `Int`、`Float`、`Text`、`Bool` | 数値、文字列、真偽値 | — |
| `Unit` | `null` | 何でもよい。値は使わない |
| レコード | オブジェクト。型に無いキーは取り除く | — |
| `List` | 配列 | — |
| `Map` | オブジェクト | — |
| `Set` | 要素をキーにして、値を `true` にしたオブジェクト | — |
| `Option` | `{_tag: "None"}`、`{_tag: "Some", _0: 3}` | `null` か、キーなし。値があれば、その値 |
| ユニオン | `{_tag: "Low"}`、`{_tag: "Due", _0: 3}` | [JSON の形](../http/json.md#union)。`"Low"` |
| `Time` | ミリ秒の数値 | ISO 8601 の文字列 |
| `Bytes` | `Uint8Array` | — |

型に合わない答えは `.err` になります。メッセージには、`effect` と位置が出ます。

```
the ok of effect "find" (shop.find) does not fit its out=: expected Int at [1].price, not [{"price":"12"}]
```

- エラーは `{message}` です。`effect` のエラーの型が `Text` なら、メッセージそのものです。
- ユニオンのように、`effect` のエラーの型がどちらの形も受け取れないときは、その `effect` の `reducer` は実行されません。`effect` の[パニック](../lifecycle/errors.md#panic)になり、`app.error` に届いて、コンソールに出ます。例外のときも同じです。
- 型に合わないアイテムを渡すと、ストリームは `.err` で終わり、`AbortSignal` に中断の通知が届きます。
- 標準のケイパビリティを置き換える実装の答えは、この方法では読みません。

### `kumiki.providers.ts` {#providers-file}

| コマンド | ファイルの使い方 |
|---|---|
| `kumiki build` | インポートしているものと一緒に、ページに入れる。[`--module`](../runtime/build.md#module) では、ページが `mount` を呼ぶので入れない |
| `kumiki dev` | ページの中で実行する。保存すると、ページを読み込み直す |
| `kumiki smoke` | 実行する。[`app.effects.json`](../testing/smoke.md#effects) に書いた結果があれば、そちらを使う |
| `kumiki check` | 実行せずに、名前を `kumiki.caps.json` と比べる |

- 登録していない名前の実装には、警告が出ます（[W0245](../errors/effects.md#w0245)）。登録したケイパビリティの `effect` に実装が無いときも、警告が出ます（[W0230](../errors/effects.md#w0230)）。
- 比べるのは、エクスポートするオブジェクトに直接書いた名前だけです。`...others` や後からの代入のように、ほかの方法で作った部分があると、実装が無いという警告は出ません。
- 名前は `kumiki.providers.js` でもかまいません。[`kumiki.caps.json`](#custom) と同じように、親のフォルダも探します。ただし、プロジェクトの外にあるファイルは使いません。`/tmp` のように、ほかのユーザーもファイルを置く親フォルダにあるものも使いません。
- パッケージや、TypeScript と JavaScript のほかのファイルをインポートできます。スタイルシートのように、別の種類のファイルをページに加えるものがあると、ビルドは失敗します。
- プログラムの隣にある [`vite.config.ts` と `.env`](https://ja.vite.dev/guide/env-and-mode) を使います。`import.meta.env.VITE_API_URL` のように読めます。
- ブラウザで実行するので、訪問者はファイルの中身をすべて読めます。API のキーのような秘密の値は、サーバーに置きます。

### 何度も結果を渡す {#provider-items}

ページの側で起きた変化をアプリに伝えるには、変化のたびに 4 つ目の引数を呼びます。

```kumiki fragment
type Cart = {items: Int, total: Int}

slot cart : Cart = {items: 0, total: 0}

effect follow-cart cap=shop.cart in=Unit out=Stream(Cart, {message: Text})

reducer changed on=follow-cart.item($cart, _) do= cart := $cart
```

```ts
const providers = {
  "shop.cart": (_request, _caps, signal, item) =>
    new Promise(() => {
      item(store.cart);
      const stop = store.subscribe(() => item(store.cart));
      signal.addEventListener("abort", stop);
    }),
};
```
