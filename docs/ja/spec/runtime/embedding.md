# 10.7 アプリの埋め込み {#embedding}

ページの一部にアプリを表示するために、ページの JavaScript から使う関数を定義します。

| 関数の読み込み元 | ページをビルドするもの |
|---|---|
| `@kumikijs/runtime`。アプリは [Vite プラグイン](./vite.md)でインポートする | Vite |
| [`kumiki build --module`](./build.md#module) が書き出したモジュール | ほかのツール、またはビルドなし |

## 10.7.1 `mount` {#mount}

`mount(app, target, options)` は、アプリを始めて、要素 `target` の中に表示します。

```js
const { dispose } = mount(createApp(), document.querySelector("#counter"), { router: "memory" });
```

| オプション | 型 | 意味 |
|---|---|---|
| `providers` | オブジェクト | [ケイパビリティの実装](../stdlib/capabilities.md#providers) |
| `router` | `"history"` か `"memory"` | [現在のパスを置く場所](#router)。省略すると `"history"` |
| `initialPath` | `string` | `"memory"` のときの最初のパス。省略すると `"/"` |
| `base` | `string` | [ベースパス](./build.md#base) |
| `document` | `boolean` | [ページ全体をアプリのものにするか](#document) |
| `episodeLogger` | オブジェクト | [エピソードを記録する](#episode-logger) |
| `onDiagnostic` | 関数 | ランタイムの[診断](#diagnostics)を受け取る |
| `onCaughtPanic` | 関数 | [`error-boundary`](../lifecycle/errors.md#error-boundary) がパニックを受け取るたびに、`{message, tile}` を受け取る |
| `nonce` | `string` | Content-Security-Policy の nonce。アプリが追加する `<style>` に付く |
| `styleHost` | `HTMLElement` | `theme` の背景とフォントを付ける要素 |
| `styleRoot` | `Document` か `ShadowRoot` | `<style>` を追加する場所。省略すると `target` がある場所 |
| `tiles`、`tilePatchers` | オブジェクト | ランタイムの代わりに要素を描画・更新する関数。要素の名前をキーにする。型は `TileRenderers` と `TilePatchers` |
| `served` | `boolean` | `target` にすでにある HTML をアプリで置き換えるときに `true`。`false` では、HTML の後ろにアプリを追加する |

| 戻り値 | 意味 |
|---|---|
| `dispose()` | [アプリを終了する](#dispose) |
| `episodes()` | `episodeLogger` が持っているエピソードの配列 |

`--module` を付けずに `kumiki build` したページは、同じオプションを `globalThis.__kumikiMount` から読みます。`app.js` を読み込む前に設定してください。

### 現在のパスを置く場所 {#router}

| `router` | 現在のパス |
|---|---|
| `"history"` | ブラウザの URL。ページを移動するとアドレスバーが変わる |
| `"memory"` | アプリの中。ページを移動してもアドレスバーは変わらない |

アドレスバーを周りのページが使うときは、`"memory"` にします。`sandbox` を付けた `<iframe>` の中では URL を変更できないので、このときも `"memory"` にします。

### ページ全体をアプリのものにするか {#document}

`document` は、アプリがページ全体なのか、ページの一部なのかを決めます。省略すると、表示のしかたで決まります。

| 表示のしかた | 省略したときの `document` |
|---|---|
| `mount` で `router: "history"` | `true` |
| `mount` で `router: "memory"`、またはシャドウルートの中 | `false` |
| `defineKumikiElement` | `false` |

| | `true` | `false` |
|---|---|---|
| [`meta`](../language/app.md#meta) と [`page`](../stdlib/elements.md#page) のタイトル、説明、画像、アイコン | `<head>` に書く | 書かない |
| `meta` の `lang` と `dir` | `<html>` に無ければ書く | `target` に無ければ書く |
| `theme` の背景とフォント | `<body>` に付ける | `target` に付ける |

- `document: false` のアプリは、`target` の外を何も変更しません。
- どちらのときも、アプリが変更したものは [`dispose()`](#dispose) で元に戻ります。
- `<iframe>` の中で `router: "memory"` を使うアプリは、`<iframe>` のページ全体を使えます。`document: true` を指定してください。

### 1 つのアプリを複数の場所に表示する {#shared}

同じアプリで `mount` を 2 回呼ぶと、1 つのアプリを 2 か所に表示します。`slot` は共有され、`init` と `app.start` は最初の 1 回だけ実行されます。別々のアプリを 2 つ表示するには、`createApp()` を使います。

## 10.7.2 `dispose` {#dispose}

`dispose()` は、アプリをページから取り除いて終了します。

1. [`app.stop`](../lifecycle/events.md#app-stop) の `reducer` を実行します。
2. アプリの要素を `target` から取り除きます。
3. タイマーを止め、実行中の `effect` を取り消します。結果は届きません。
4. `<head>`、`<html>`、`<body>` を `mount` の前の状態に戻します。その間にページ側が変更したものは、そのまま残します。

1 つのアプリを複数の場所に表示しているときは、最後の 1 つを `dispose` したときに終了します。

## 10.7.3 `defineKumikiElement` {#element}

`defineKumikiElement(name, createApp, options)` は、アプリを HTML の要素（[カスタム要素](https://developer.mozilla.org/ja/docs/Web/API/Web_components/Using_custom_elements)）として使えるようにします。

```js
defineKumikiElement("my-widget", createApp, {
  attributeSlots: { "data-count": { slot: "count", parse: Number } },
  events: ["telemetry.track"],
});
```

定義した要素は、ほかの要素と同じように HTML に書きます。

```html
<my-widget data-count="3"></my-widget>
```

| オプション | 型 | 意味 |
|---|---|---|
| `attributeSlots` | `{[属性]: {slot, parse?}}` | 属性の値を `slot` に書き込む。最初と、属性が変わるたびに書き込む。`parse` は文字列を変換する関数 |
| `events` | ケイパビリティの配列 | ここに書いたケイパビリティの `effect` は、要素の上で同じ名前の `CustomEvent` になる。`detail` がリクエスト |
| `shadow` | `boolean` | `true` にすると、シャドウルートの中に表示する。ページの CSS とアプリの CSS が互いに影響しない |
| `providers`、`router`、`initialPath`、`base`、`document`、`nonce` | | [`mount`](#mount) と同じ |

要素には、ページの JavaScript から使う次のメンバーがあります。

| メンバー | 意味 |
|---|---|
| `getSlot(name)` | `slot` の値。要素がページに無い間は `undefined` |
| `slots` | すべての `slot` の値 |
| `setSlot(name, value)` | `slot` に書き込む。`slot` が無いときや、値が型の[条件](../language/types.md#refinement)を満たさないときは `false` |
| `setSlots(values)` | 複数の `slot` に書き込む。書き込めないものが 1 つでもあれば `false` |

- アプリは、要素をページに追加すると始まり、取り除くと終了します。ページの中で要素を移動しても終了しません。
- 要素をページに追加する前に `setSlot` で書き込んだ値は、追加したときに使われます。属性の値より優先します。
- `createApp` を渡すと、要素ごとに別のアプリになります。モジュールの `default` を渡すと、すべての要素が 1 つのアプリを表示します。

## 10.7.4 1 つのページに複数のアプリ {#several}

- アプリの [`theme`](../style/theme.md) と [`motion`](../style/motion.md) は、そのアプリだけに適用されます。
- [`document: true`](#document) のアプリが複数あるとき、ページ全体の背景とフォントは、最初に表示したアプリのものになります。2 つ目からは、自分の `target` に適用します。タイトルは、最後に表示したアプリのものになります。

## 10.7.5 エピソードの記録 {#episode-logger}

`@kumikijs/runtime` の `createEpisodeLogger(options)` は、アプリの[エピソード](./episodes.md)を記録するオブジェクトを作ります。

```js
import { createEpisodeLogger, mount } from "@kumikijs/runtime";

const episodeLogger = createEpisodeLogger({
  onEpisode: (episode) => navigator.sendBeacon("/episodes", JSON.stringify(episode)),
});

mount(createApp(), target, { episodeLogger });
```

| オプション | 型 | 省略時 | 意味 |
|---|---|---|---|
| `onEpisode` | 関数 | | エピソードを 1 回ずつ、イベントが起きた順に受け取る |
| `onCommit` | 関数 | | エピソードを、終わるとすぐに受け取る。1 つの欄への続けての入力は、変更のたびに受け取る |
| `memoryMax` | `number` | `100` | `episodes()` が持つエピソードの数 |
| `localStorage` | `boolean` | `false` | 新しいものを `localStorage` にも保存する |
| `localStorageMax` | `number` | `20` | `localStorage` に保存する数 |
| `localStorageBytes` | `number` | `5242880` | `localStorage` に保存する最大のバイト数 |
| `localStorageKey` | `string` | `"kumiki.episodes"` | `localStorage` に保存するときのキー |

## 10.7.6 診断 {#diagnostics}

`onDiagnostic` は、ランタイムが見つけた無駄な処理や効果のない処理を受け取ります。`kumiki dev` はこれをコンソールに、[`kumiki smoke`](../testing/smoke.md) と [`kumiki run`](../testing/scenarios.md#run) は実行結果に出力します。

| `kind` | 見つけたもの |
|---|---|
| `reconcile-fallback` | [変更で済む](./rendering.md#update)はずの要素を作り直した。理由は `reason` にある |
| `never-equal-prop` | `tiles` で描画する要素に、毎回新しく作った関数のように、更新のたびに変わる値を渡している |
| `unmatchable-cancel` | どの `effect` の番号にもならない値を、[取り消し](../language/effects.md#cancel)に渡した |
| `capability-without-provider` | [実装](../stdlib/capabilities.md#providers)の無いケイパビリティの `effect` を `emit` した |
