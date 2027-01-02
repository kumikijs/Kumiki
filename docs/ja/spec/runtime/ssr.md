# 10.3 サーバーでの描画 {#ssr}

アプリは、サーバーで HTML にできます。そうすると、スクリプトの読み込みが終わる前から、ページに内容が表示されます。ブラウザは、サーバーが計算した値を受け取り、その HTML の上でアプリを始めます。これを**ハイドレーション**と呼びます。

| 手順 | 場所 | `@kumikijs/runtime` の関数 |
|---|---|---|
| 1. アプリの `init` を実行し、HTML を作る | サーバー | [`renderToString`](#render) |
| 2. HTML と[スナップショット](#snapshot)を送る | サーバー | |
| 3. HTML の上でアプリを始める | ブラウザ | [`hydrate`](#hydrate) |

アプリは、[`kumiki build --module`](./build.md#module) が書き出すモジュールか、[Vite プラグイン](./vite.md)がコンパイルしたモジュールから読み込みます。

```js
// サーバー
import { renderToString, routing } from "@kumikijs/runtime";
import { createApp } from "./app.kumiki";

const { html, title, snapshot } = await renderToString(createApp(), { route: "/todos/42", routing });
const state = JSON.stringify(snapshot).replaceAll("<", "\\u003c");
// html は <div id="root"> に、title は <title> に、
// state は <script type="application/json" id="state"> に書きます
```

```js
// ブラウザ
import { hydrate } from "@kumikijs/runtime";
import { createApp } from "./app.kumiki";

const snapshot = JSON.parse(document.getElementById("state").textContent);
hydrate(createApp(), document.getElementById("root"), { snapshot, bootstrapEpisode: snapshot.bootstrap });
```

::: warning
ページに書き込む値は、エスケープしてください。`title` は HTML ではなく文字列です。スナップショットには、訪問者が入力した値が入ることもあります。`replaceAll("<", "\\u003c")` が無いと、値に含まれる `</script>` から任意のスクリプトを実行されるおそれがあります。
:::

## 10.3.1 `renderToString` {#render}

`renderToString(app, options)` は、次の値の `Promise` を返します。

| 値 | 型 | 内容 |
|---|---|---|
| `html` | `string` | ページの要素。先頭に、表示に使う `<style>` が付く |
| `title` | `string \| undefined` | 表示した [`page`](../stdlib/elements.md#page) の `title`。無ければ、アプリの [`meta`](../language/app.md#meta) の `title` |
| `snapshot` | オブジェクト | [ブラウザに渡すデータ](#snapshot) |
| `bootstrapEpisode` | オブジェクト | `snapshot.bootstrap` と同じ |

| オプション | 型 | 意味 |
|---|---|---|
| `route` | `string` | リクエストされた URL のパス。クエリも含む。省略すると `"/"` |
| `routing` | `@kumikijs/runtime` の `routing` | `routes` に `:名前`、`*`、子のルートがあるアプリで必要 |
| `base` | `string` | [ベースパス](./build.md#base) |
| `providers` | オブジェクト | [ケイパビリティの実装](../stdlib/capabilities.md#providers) |
| `nonce` | `string` | Content-Security-Policy の nonce。`<style>` に付く |
| `styleHost` | `string` | `theme` の背景とフォントを付ける要素のセレクタ。省略すると `"body"` |
| `onEpisode` | 関数 | 描画の[エピソード](./episodes.md)を、値を省かずに受け取る。サーバーのログに使う |

- アプリは、リクエストごとに `createApp()` で作ります。1 つのアプリを複数のリクエストで使うと、互いの値が混ざります。
- [リダイレクト](../routing/routes.md#redirects)があれば、移動先のページを描画します。
- 静的なサイトを作るには、パスごとに 1 回ずつ `renderToString` を呼び、結果を保存します。

## 10.3.2 サーバーで実行するもの {#server}

| プログラムの部分 | サーバーでの動作 |
|---|---|
| [`init`](../language/app.md#init) の `effect` と、その結果を受け取る `reducer` | 実行する。すべての結果が届いてからページを作る |
| [標準の `effect`](../stdlib/effects.md) と、`nav.*`、`log.write`、`notification.show`、`clipboard.write`、`geo.read` の `effect` | 実行せずにブラウザに渡す。ブラウザがハイドレーションのときに実行する |
| [ログインを更新する `effect`](../http/configuration.md#renew) のある状態コードで失敗した HTTP リクエスト | ブラウザに渡す。ブラウザがもう一度送る |
| [`app.start`](../lifecycle/events.md#app)、[`route.enter`](../routing/events.md)、[`timer`](../lifecycle/events.md#timer)、[`tile.mount`](../lifecycle/events.md#tile) | ブラウザだけで実行する |

- `storage.read` のようにブラウザが必要な `effect` は、サーバーでは `.err` になります。`app.start` で `emit` するか、`providers` で実装を渡してください。
- HTTP リクエストの URL には、サーバー名が必要です。[`base-url`](../http/configuration.md#base-url) を設定してください。
- ブラウザに渡す `effect` の引数は、すべてページに送られます。どの `reducer` も読まない部分があると、警告 [W0231](../errors/effects.md#w0231) になります。

## 10.3.3 スナップショット {#snapshot}

スナップショットは、サーバーでの状態をブラウザに渡す JSON です。

| フィールド | 内容 |
|---|---|
| `kumiki` | 形式のバージョン。`1` |
| `route` | 描画したパス |
| `slots` | `slot` の値。[`volatile`](../language/slots.md#modifiers) の付いたものは含まない |
| `bootstrap` | 描画の[エピソード](./episodes.md)。`effect` に渡した値と結果は省く |
| `renderedAt` | 描画した時刻。1970-01-01 UTC からのミリ秒数 |

`slots` の値は、どの `tile` も表示していなくても、訪問者がすべて読めます。秘密の値を入れる `slot` には `volatile` を付けるか、秘密の値を `slot` に入れないようにします。

## 10.3.4 `hydrate` {#hydrate}

`hydrate(app, target, rendered, options)` は、`html` が入っている要素 `target` でアプリを始めます。`rendered` は `{snapshot, bootstrapEpisode}` です。`options` と戻り値は [`mount`](./embedding.md#mount) と同じです。

1. `slot` の値を、スナップショットの値にします。
2. サーバーが渡した `effect` を実行します。
3. `app.start` と、ページの `route.enter` のイベントが起きます。`init` は実行しません。
4. HTML を、アプリの要素に置き換えます。

- アプリが始まる前に入力した文字や選んだ項目は残り、そのコントロールの `bind` と `reducer` に届きます。フォーカスも残ります。
- アプリが始まる前に `button` を押しても、何も起きません。
- スナップショットのバージョンが違うときは、`mount` と同じように始まります。`init` も実行します。

`--module` を付けずに [`kumiki build`](./build.md) したページは、`app.js` を読み込む前に次の値を設定しておくと、ハイドレーションします。

```js
globalThis.__kumikiMount = {
  hydrate: true,
  ssrSnapshot: snapshot.slots,
  bootstrapEpisode: snapshot.bootstrap,
};
```
