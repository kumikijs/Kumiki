# 10.4 `kumiki build` {#build}

`kumiki build` は、ブラウザが実行するファイルを書き出すコマンドです。アプリだけを表示するページを作ります。[`--module`](#module) を付けると、別のページがアプリを表示するためのモジュールを作ります。

```sh
kumiki build app.kumiki dist
```

次のファイルを書き出します。

```
dist/
├── index.html
├── app.js
└── runtime/
    ├── core.js
    ├── stdlib.js
    └── …
```

| ファイル | 内容 |
|---|---|
| `index.html` | ページ。id が `root` の要素があり、`app.js` を読み込む。アプリの [`meta`](../language/app.md#meta) も書き込まれている |
| `app.js` | アプリ。`#root` に自分を表示する |
| `runtime/` | ランタイムのうち、アプリが使う部分 |

- 1 つ目の引数は、ファイルか[フォルダ](../language/program.md#files)です。2 つ目の引数は、書き出す先のフォルダです。無ければ作ります。
- プログラムにエラーがあると、何も書き出しません。終了コードは 1 です。
- 書き出す先にもともとあったファイルのうち、ビルドが書き出さないものはそのまま残ります。

## 10.4.1 画像などのファイル {#public}

画像や `favicon` のように、アプリが URL で読み込むファイルは、プログラムの隣の `public/` フォルダに置きます。ビルドは、その中身を書き出す先にコピーします。[`kumiki dev`](./dev.md) も同じファイルを返します。

| ファイル | 公開される場所 | プログラムでの書き方 |
|---|---|---|
| `public/logo.svg` | `/logo.svg` | `image(src="logo.svg", alt="ロゴ")` |
| `public/img/cat.jpg` | `/img/cat.jpg` | `image(src="img/cat.jpg", alt="猫")` |

- 先頭に `/` を付けずに書いた URL は、どの[ベースパス](#base)でも使えます。
- プログラムの隣にあっても、`public/` の中にないファイルは、どちらのコマンドでも公開されません。
- `public/` に、`app.js` のような、ビルドが書き出すものと同じ名前のファイルがあると、ビルドは失敗します。
- プログラムに直接書いた URL のファイルが無いと、警告が出ます（[W0244](../errors/tiles.md#w0244)）。

## 10.4.2 オプション {#options}

| オプション | 意味 |
|---|---|
| `--minify` | `app.js` と `runtime/` のファイルをできるだけ小さくする |
| `--bundle` | `--minify` と同じように小さくし、すべてを `app.js` に入れる。`runtime/` は作らない |
| `--base <path>` | [ベースパス](#base) |
| `--module` | ページの代わりに[モジュール](#module)を書き出す |

初めて開くときの通信量は、`--bundle` が最も小さくなります。`--minify` では、アプリを変更したあとに再び訪れた人が読み込み直すのは、たいてい `app.js` だけです。

## 10.4.3 公開 {#publish}

書き出したフォルダは、静的なファイルを返すサーバーならどれでも公開できます。

- パスが 2 つ以上あるアプリでは、ファイルの無いパスに対して `index.html` を返すようにサーバーを設定します。設定しないと、`/` 以外のページを直接開いたり、再読み込みしたりできません。
- ファイルの名前は、ビルドし直しても変わりません。新しいファイルがあるかをブラウザが毎回確かめるように設定します（`Cache-Control: no-cache`）。
- `index.html` をディスクから直接開いても、何も表示されません。ブラウザは `file:` の URL からモジュールを読み込まないためです。

## 10.4.4 ベースパス {#base}

**ベースパス**は、アプリを公開するサーバー上のパスです。設定しなければ `/` です。たとえば、`https://example.com/my-app/` で公開するアプリのベースパスは `/my-app/` です。

```sh
kumiki build app.kumiki dist --base /my-app/
```

ベースパスは、プログラムには書きません。`routes`、`link`、`navigate` に書くのは、ベースパスより下のパスです。そのため、同じプログラムをどこにでも公開できます。

| ベースパスが `/my-app/` のとき | |
|---|---|
| `/my-app/todos/7` のページ | ルート `/todos/:id` を表示する。`route.path` は `/todos/7` |
| `link(to="/about")` | `/my-app/about` に移動する |
| `image(src="/logo.png")` | サーバーの `/logo.png` を読み込む。ベースパスが付くのはルートだけ |
| `image(src="logo.png")` | `/my-app/logo.png` を読み込む |

| ビルドや表示の方法 | 設定する場所 |
|---|---|
| `kumiki build`、`kumiki dev` | `--base` |
| [Vite プラグイン](./vite.md) | Vite の `base`。ページのパスがそれと違うときは、プラグインの `base` |
| [`mount`](./embedding.md#mount)、`hydrate`、`defineKumikiElement`、[`renderToString`](./ssr.md#render) | `base` オプション。ビルドのときに設定した値より優先する |

ベースパスの外で開いたアプリは `/404` を表示し、[`app.error`](../lifecycle/errors.md#app-error) のイベントが起きます。`routes` に `/` しか無いアプリは、そのページを表示します。

## 10.4.5 `--module` {#module}

`--module` は、ページの代わりにモジュールを書き出します。読み込んだだけでは何も表示しません。ページが `mount` を呼ぶと表示します。

```sh
kumiki build counter.kumiki generated/counter --module
```

ページでは、`mount` でアプリを表示します。

```js
import { createApp, mount } from "./generated/counter/app.js";

const { dispose } = mount(createApp(), document.querySelector("#counter"), { router: "memory" });
```

| ファイル | 内容 |
|---|---|
| `app.js` | モジュール |
| `app.d.ts` | TypeScript 用の型 |
| `package.json` | ファイルが ES モジュールであることをツールに伝える。すでにあれば書き換えない |
| `runtime/` | ランタイムのうち、アプリが使う部分。`--bundle` を付けると作らない |

| `app.js` がエクスポートするもの | 値 |
|---|---|
| `createApp` | 独立した状態を持つアプリを作る関数 |
| `default` | 1 つのアプリ。モジュールを読み込むすべての場所で共有する |
| [`mount`](./embedding.md#mount)、[`hydrate`](./ssr.md#hydrate)、[`defineKumikiElement`](./embedding.md#element) | このモジュールのアプリを表示する関数 |

モジュールには、ほかのパッケージもプラグインも必要ありません。ブラウザがそのまま読み込むことも、バンドラに含めることもできます。プログラムを変更したら、もう一度コマンドを実行してください。
