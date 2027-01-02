# 10.3 サーバーでの描画 {#ssr}

アプリは、サーバーで HTML にできます。そうすると、スクリプトの読み込みが終わる前から、ページに内容が表示されます。ブラウザは、サーバーが計算した値を受け取り、その HTML の上でアプリを始めます。これを**ハイドレーション**と呼びます。

| 手順 | 場所 | `@kumikijs/runtime` の関数 |
|---|---|---|
| 1. アプリの `init` と、ページの `route.enter` を実行し、HTML を作る | サーバー | [`renderToString`](#render) |
| 2. HTML と[スナップショット](#snapshot)を送る | サーバー | |
| 3. HTML の上でアプリを始める | ブラウザ | [`hydrate`](#hydrate) |

アプリは、[`kumiki build --module`](./build.md#module) が書き出すモジュールか、[Vite プラグイン](./vite.md)がコンパイルしたモジュールから読み込みます。

```js
// サーバー
import { renderToString, routing } from "@kumikijs/runtime";
import { createApp } from "./app.kumiki";

const { html, head, lang, snapshot } = await renderToString(createApp(), {
  route: "/todos/42",
  routing,
  origin: "https://example.com",
});
const state = JSON.stringify(snapshot).replaceAll("<", "\\u003c");
// lang は <html lang="…"> に、head は <head> に、html は <div id="root"> に、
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
ページに書き込む値は、エスケープしてください。`html` と `head` はそのまま書き込める HTML ですが、`title` はエスケープしていない文字列です。スナップショットには、訪問者が入力した値が入ることもあります。`replaceAll("<", "\\u003c")` が無いと、値に含まれる `</script>` から任意のスクリプトを実行されるおそれがあります。
:::

## 10.3.1 `renderToString` {#render}

`renderToString(app, options)` は、次の値の `Promise` を返します。

| 値 | 型 | 内容 |
|---|---|---|
| `html` | `string` | ページの要素。先頭に、表示に使う `<style>` が付く |
| `head` | `string` | `<head>` に入れるタグ。タイトルと、表示したページの[説明・画像・URL](../stdlib/elements.md#page) |
| `lang`, `dir` | `string \| undefined` | `<html>` に付ける[言語と方向](../language/app.md#meta) |
| `title` | `string \| undefined` | タイトルだけの文字列。表示した [`page`](../stdlib/elements.md#page) の `title`。無ければ、アプリの [`meta`](../language/app.md#meta) の `title` |
| `snapshot` | オブジェクト | [ブラウザに渡すデータ](#snapshot) |
| `bootstrapEpisode` | オブジェクト | `snapshot.bootstrap` と同じ |

| オプション | 型 | 意味 |
|---|---|---|
| `route` | `string` | リクエストされた URL のパス。クエリも含む。省略すると `"/"` |
| `routing` | `@kumikijs/runtime` の `routing` | `routes` に `:名前`、`*`、子のルートがあるアプリで必要 |
| `base` | `string` | [ベースパス](./build.md#base) |
| `origin` | `string` | URL にサーバー名のない HTTP リクエストを送るサーバー。`"https://example.com"` のように書く |
| `providers` | オブジェクト | [ケイパビリティの実装](../stdlib/capabilities.md#providers) |
| `slots` | `{[slot]: 値}` | [最初の値](./embedding.md#slots)。スナップショットに入ってブラウザに届く |
| `nonce` | `string` | [Content-Security-Policy](./build.md#csp) の nonce。`<style>` に付く。HTML に `style` 属性は付かなくなる |
| `styleHost` | `string` | `theme` の背景とフォントを付ける要素のセレクタ。省略すると `"body"`。[`document: false`](./embedding.md#document) で表示するアプリでは、`target` のセレクタを渡す |
| `onEpisode` | 関数 | 描画の[エピソード](./episodes.md)を 1 つずつ、値を省かずに受け取る。サーバーのログに使う |

- アプリは、リクエストごとに `createApp()` で作ります。1 つのアプリを複数のリクエストで使うと、互いの値が混ざります。
- [リダイレクト](../routing/routes.md#redirects)があれば、移動先のページを描画します。
- 静的なサイトを作るには、パスごとに 1 回ずつ `renderToString` を呼び、結果を保存します。

## 10.3.2 サーバーで実行するもの {#server}

| プログラムの部分 | サーバーでの動作 |
|---|---|
| [`init`](../language/app.md#init) の `effect` と、その結果を受け取る `reducer` | 実行する。すべての結果が届いてからページを作る |
| ページの [`route.enter`](../routing/events.md) の `reducer` と、そこから `emit` した `effect` の結果を受け取る `reducer` | `init` の `effect` を始めたあとに実行する。すべての結果が届いてからページを作る |
| [HTTP リクエスト](../http/requests.md)以外のケイパビリティで、`providers` に実装のない `effect` と、[標準の `effect`](../stdlib/effects.md) | 実行せずにブラウザに渡す。ブラウザがハイドレーションのときに実行する |
| `out` が [`Stream`](../http/streams.md) の `effect` | ブラウザに渡す |
| [`volatile`](../language/slots.md#modifiers) の `slot` を変える `route.enter` の `reducer` と、その後に続く `reducer` | ブラウザに渡す |
| `.ok` の値を `volatile` の `slot` に入れる `reducer` がある `effect` | ブラウザに渡す |
| 失敗すると `reducer` が `volatile` の `slot` を変える `effect` | ブラウザに渡す。ブラウザがもう一度実行する |
| [ログインを更新する `effect`](../http/configuration.md#renew) のある状態コードで失敗した HTTP リクエスト | ブラウザに渡す。ブラウザがもう一度送る |
| [`app.start`](../lifecycle/events.md#app)、[`timer`](../lifecycle/events.md#timer)、[`tile.mount`](../lifecycle/events.md#tile) | ブラウザだけで実行する |

- サーバーで動く `route.enter` の `reducer` は、`app.start` が `slot` に書く値をまだ読めません。
- `navigate` と `navigate-replace` による別のルートへの移動は、ブラウザに渡します。その後に続く `route.enter` の `reducer` は実行しません。
- HTTP リクエストには、サーバー名が必要です。URL、[`base-url`](../http/configuration.md#base-url)、`origin` のどれかで指定してください。どれにもないと `.err` になります。
- サーバーが送るリクエストには、訪問者の Cookie が付きません。付けるには、リクエストごとに作った実装を `providers` で渡してください。
- `volatile` の `slot` の値はページに送られません。そのため、値を入れられるのはブラウザだけです。
- ブラウザに渡すリクエストは、サーバーが作るページでは[実行中](../language/effects.md#running)とみなします。
- ブラウザに渡す `effect` の引数は、すべてページに送られます。どの `reducer` も読まない部分があると、警告 [W0231](../errors/effects.md#w0231) になります。

## 10.3.3 スナップショット {#snapshot}

スナップショットは、サーバーでの状態をブラウザに渡す JSON です。

| フィールド | 内容 |
|---|---|
| `kumiki` | 形式のバージョン。`2` |
| `route` | 描画したパス |
| `slots` | `slot` の値。[`volatile`](../language/slots.md#modifiers) の付いたものは含まない |
| `bootstrap` | `init` と描画の[エピソード](./episodes.md)。`effect` に渡した値と結果は省く |
| `entered` | `route.enter` のエピソードのリスト。`reducer` ごとに 1 つ。形は `bootstrap` と同じ |
| `renderedAt` | 描画した時刻。1970-01-01 UTC からのミリ秒数 |

`slots` の値は、どの `tile` も表示していなくても、訪問者がすべて読めます。秘密の値を入れる `slot` には `volatile` を付けるか、秘密の値を `slot` に入れないようにします。

## 10.3.4 `hydrate` {#hydrate}

`hydrate(app, target, rendered, options)` は、`html` が入っている要素 `target` でアプリを始めます。`rendered` は `{snapshot, bootstrapEpisode}` です。`options` と戻り値は [`mount`](./embedding.md#mount) と同じです。

1. `slot` の値を、スナップショットの値にします。
2. サーバーが渡した `effect` を実行します。
3. `app.start` のイベントが起きます。`init` と、サーバーで実行した `route.enter` の `reducer` は、もう実行しません。
4. HTML を、アプリの要素に置き換えます。

- アプリが始まる前に入力した文字や選んだ項目は残り、そのコントロールの `bind` と `reducer` に届きます。フォーカスも残ります。
- アプリが始まる前に `button` を押しても、何も起きません。
- ブラウザの URL がスナップショットの `route` と違うときは、`#` が付いただけの場合も含めて、`route.enter` の `reducer` をブラウザでもすべて実行します。
- スナップショットのバージョンが違うときは、`mount` と同じように始まります。`init` も実行します。

`--module` を付けずに [`kumiki build`](./build.md) したページは、`app.js` を読み込む前に次の値を設定しておくと、ハイドレーションします。

```js
globalThis.__kumikiMount = {
  hydrate: true,
  ssrSnapshot: snapshot.slots,
  bootstrapEpisode: snapshot.bootstrap,
  enteredEpisodes: snapshot.entered,
};
```
