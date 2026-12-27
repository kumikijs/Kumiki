# はじめに

CLI を入れ、1 ファイル書き、ブラウザで動かすところまでを扱います。clone もバンドラ設定もプロジェクト雛形も要りません。

## インストール

```sh
npm i -g kumiki
# またはインストールせず直接実行
npx kumiki --help
```

必要なのは Node.js 24 以降です。

::: tip インストールすらせずに試す
[Playground](./playground.md) はコンパイラとランタイムをブラウザ内で動かします。例を選び、左で編集すれば右に描画されます。
:::

## アプリを書く

`app.kumiki` として保存します。

```kumiki
slot count : Int = 0

reducer inc on=ui.click(IncBtn) do= count := count + 1

tile IncBtn = button(text="+1", onClick=inc)
tile App    = column(heading("Count: " + count.show), IncBtn)

app Counter
    caps   = []
    routes = {"/" -> App}
    init   = []
```

宣言は 4 つです。`slot` が状態、`reducer` がイベントを状態変更に変え、`tile` が状態を UI へ投影し、`app` がエントリを名指しします。同じファイルを 1 行ずつ組み立てるのが [最初のアプリ](./your-first-app.md) で、残り 3 レイヤを含む全体像は [Kumiki の考え方](./thinking-in-kumiki.md) にあります。

## 動かす

```sh
kumiki dev app.kumiki
# → kumiki dev — http://localhost:5173/
```

この URL を開いて `+1` を押してください。dev サーバは保存のたびに再ビルドし、コンパイルエラーはオーバーレイに表示します。

静的な成果物が欲しいときは build します。

```sh
kumiki build app.kumiki ./out
# → Wrote out/index.html, app.js, runtime/ (core, stdlib, tiles-layout,
#   tiles-input-button, tiles-text-heading, tiles-input-shared)
```

`out/` は静的なファイルの集まりで、どの Web サーバでもホストのルートで配信できます。`runtime/` にはこのアプリが触るものしか入りません。tile ファミリ単位ではなく tile 単位で分かれているので、カウンターが受け取るのは button と heading だけで、残り 15 個の tile は入りません。gzip で約 28KB です。ルーティングもテーブルも effect も使わないアプリには、そのためのコードは含まれません。

`--minify` を付けると `app.js` を minify し、それらのモジュールをそれぞれアプリが使う分だけに削ります。カウンターで gzip 約 17KB になりますが、`app.js` の可読性を手放すことになります。`--bundle` を付けると `app.js` とそれらのモジュールを 1 つの minify 済みファイルに結合します（`runtime/` は出力されません）。カウンターで gzip 約 14KB になりますが、`app.js` の可読性と、再訪者がキャッシュを使い回せる `runtime/` を手放すことになります。

プロジェクトサイトのように、ホストのルートではなくその下のパスで配信するアプリには `--base /my-app/` を付けます。プログラムは変えません。ルートとリンクは[ベースの下のパス](../spec/routing.md#_3-3-5-base-path)のままです。

## 検査する

`check` はファイルを実行せずに読みます。

```sh
kumiki check app.kumiki
# → ok
```

`smoke` はヘッドレス DOM にマウントし、クリックまで通します。「コンパイルは通るが何も描画しない」を捕まえるのはこちらです。

```sh
kumiki smoke app.kumiki
# → ok — mounted, rendered, 1 interaction(s), no runtime errors
```

公開前にはどちらも通しておいてください。引数なしで `kumiki` を実行すると、残りのコマンドを一覧できます。

## check が落ちたら

診断は重大度・コード・位置を伴います。

```
error E0103 undef-ref at 3:39: Reference to undefined name "total"
```

`error` は check を失敗させます。`warning` の行は助言で、`check` はそれを表示したうえで `ok (1 warning)` で終わります。コードが種類を表していて、[エラーカタログ](../spec/errors.md) を引けば、`E0103` は名前がどこにも解決しないこと、つまりほとんどの場合はタイプミスか定義漏れだと分かります。自動修正のあるコードなら、`kumiki fix app.kumiki E0103` がパッチを提案します。

## 次へ

- [最初のアプリ](./your-first-app.md) — Counter を 1 レイヤずつ
- [レシピ](./recipes.md) — 「こうしたい」から動く例を逆引きする
- [Examples](https://github.com/kumikijs/Kumiki/tree/main/packages/examples) — 機能ごとに 1 ファイル、それと完成アプリ

::: details clone して使う場合
example・benchmarks・コンパイラのソースを触るなら、リポジトリを clone します。ワークスペースはリポジトリルートから `pnpm kumiki` として同じ CLI を公開しています。

```sh
git clone https://github.com/kumikijs/Kumiki.git
cd Kumiki
pnpm install
pnpm kumiki check packages/examples/apps/01-counter/app.kumiki
```
:::

::: details AI エージェントから操作する場合
エージェントには `kumiki skills` を使わせてください。`kumiki skills get author` がプログラムの書き方、続いて `debug` と `iterate`、`kumiki explain E0201` が 1 つの診断の説明、`kumiki spec` が仕様文書の一覧で、どれもインストールした CLI から答えます。エージェントが自分で見つけられるようにするには、skill を入れます：`npx skills add kumikijs/Kumiki`。

`@kumikijs/mcp` は check・build・定義単位の編集・スキル・診断の項目・仕様を MCP ツールとして公開しています。クライアントの設定例は [README](https://github.com/kumikijs/Kumiki/blob/main/packages/mcp/README.md) を参照してください。
:::
