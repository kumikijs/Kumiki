# はじめに

::: tip インストールせずに試す
[Playground](./playground.md) で Kumiki を試すことができます。
:::

## インストール

Node.js 24 以降がインストールされている環境で以下を実行します。

```sh
npm i -g kumiki
```

## アプリを書く

`app.kumiki` として保存します。

```kumiki
slot count : Int = 0

reducer inc on=ui.click(IncBtn) do= count := count + 1

tile IncBtn = button(text="+1")
tile App    = column(heading("Count: " + count.show), IncBtn)

app Counter
    caps   = []
    routes = {"/" -> App}
    init   = []
```

::: details このコードは何をしている？

カウンターアプリを作っています。

大きく分けて 4 つの宣言があります。`slot` で `count` の状態を宣言し、`reducer` がイベントを受け取った時に状態を変更します。`tile` は状態を UI へ投影し、`app` がエントリを指定します。宣言は全部で 7 種類あり、[最初のアプリ](./your-first-app.md)で順に使います。
:::

## 動かす

```sh
kumiki dev app.kumiki
# → kumiki dev — http://localhost:5173/
```

`http://localhost:5173` を開いて `+1` を押してみてください。あっという間にカウンターアプリの出来上がりです。

静的な成果物が欲しいときは build します。

```sh
kumiki build app.kumiki ./out
# → Wrote out/index.html, app.js, runtime/
```

`out/` は静的なファイルの集まりで、どの Web サーバでもドメインの直下で配信できます。`https://name.example/my-app/` のようなパスの下で配信するときは、`--base /my-app/` を付けて build します（[ベースパス](../spec/runtime/build.md#base)）。`runtime/` にはカウンターが使う button と heading だけが含まれていて、他の tile は入りません。ルーティングもテーブルも effect も使わないアプリには、そのためのコードは含まれません。

画像などのファイルは、`app.kumiki` の隣の `public` フォルダに置きます。`image(src="logo.svg", alt="ロゴ")` と書くと、`kumiki dev` でもビルドしたページでも `public/logo.svg` を表示します（[詳しい説明](../spec/runtime/build.md#public)）。

## 正しく実装できているか検査する

`check` は、コードを実行せずに文法・型・参照が正しいかを確認します。

```sh
kumiki check app.kumiki
# → ok
```

`smoke` はアプリをヘッドレス DOM にマウントして操作し、例外が起きないか、画面が空にならないかを確認します。

```sh
kumiki smoke app.kumiki
# → ok — mounted, rendered, 1 interaction(s) on 1 of 1 route(s), no runtime errors
```

期待した通りに動くかどうかは、`kumiki test` と `kumiki run` で確認します。使い分けは[検証する](./verifying.md)にあります。

## check が落ちたら

診断は重大度・コード・位置を出力します。`count + 1` を `count + total` と書き間違えると、こうなります。

```
error E0103 undef-ref at 3:54: Reference to undefined name "total"
```

`kumiki explain E0103` か[コードの一覧](../spec/errors/diagnostics.md#codes)で、エラーの意味と直し方を詳しく見ることができます。自動修正できるエラーなら、`kumiki fix app.kumiki` がパッチを提案します。

## 次へ

- [最初のアプリ](./your-first-app.md) — カウンターを 1 レイヤずつ組み立てる
- [ショーケース](../showcase.md) — 完成したアプリの動作とコードを見る
- [Playground](./playground.md) — 各機能を触って理解する

::: details AI エージェントから操作する場合
エージェントには `kumiki skills` を使わせてください。プログラムを書く・直す・検証する・組み込むときに読むものを一覧で表示します。エージェントが自分で仕様を理解できるように以下のようにしてインストールすることをお勧めします。

```sh
npx skills add kumikijs/Kumiki
```

Claude Code プラグイン、`AGENTS.md` に書く内容、MCP サーバーの設定は [AI エージェントと使う](./ai-agents.md) にあります。
:::
