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

tile IncBtn = button(text="+1", onClick=inc)
tile App    = column(heading("Count: " + count.show), IncBtn)

app Counter
    caps   = []
    routes = {"/" -> App}
    init   = []
```

::: details このコードは何をしている？

カウンターアプリを作っています。

大きく分けて4つの宣言があります。`slot` で `count` の状態を宣言し、`reducer` がイベントを受け取った時に状態を変更します。`tile` は状態を UI へ投影し、`app` がエントリを指定します。`tile` では `slot` や `reducer` 、他の `tile` にアクセスできます。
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

`out/` は静的なファイルの集まりで、どの Web サーバでも配信できます。`runtime/` にはカウンターが使う button と heading だけが含まれていて、他の tile は入りません。ルーティングもテーブルも effect も使わないアプリには、そのためのコードは含まれません。

## 正しく実装できているか検査する

`check` は文法が正しいかを確認します。

```sh
kumiki check app.kumiki
# → ok
```

`smoke` はヘッドレス DOM にマウントし、`reducer` や `tile` が期待した通りに動くかを確認します。

```sh
kumiki smoke app.kumiki
# → ok — mounted, rendered, 1 interaction(s), no runtime errors
```

## check が落ちたら

診断は重大度・コード・位置を出力します。

```
error E0103 undef-ref at 3:39: Reference to undefined name "total"
```

[エラーカタログ](../spec/errors.md) からどのようなエラーが発生しているかを詳しく見ることができます。自動修正できるコードなら、`kumiki fix app.kumiki E0103` がパッチを提案します。

## 次へ

- [最初のアプリ](./your-first-app.md) — Counter を 1 レイヤずつ
- [レシピ](./recipes.md) — 「こうしたい」から動く例を逆引きする
- [Playground](./playground.md) — 各機能を触って理解する


::: details AI エージェントから操作する場合
エージェントには `kumiki skills` を使わせてください。プログラムを書く・直す・検証する・組み込むときに読むものを一覧で表示します。エージェントが自分で仕様を理解できるように以下のようにしてインストールすることをお勧めします。

```
npx skills add kumikijs/Kumiki
```

Claude Code プラグイン、`AGENTS.md` に書く内容、MCP サーバーの設定は [AI エージェントと使う](./ai-agents.md) にあります。
:::
