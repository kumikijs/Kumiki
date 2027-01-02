# Kumiki Examples

[English](./README.md) · 日本語

このディレクトリは Kumiki の実例集です。運用方針として、質問・issue・バグ報告があるたびにここへ例を追加し、「リポジトリを見れば疑問が解決する」状態を保っています。

すべての例は CI でパース・型検査・ビルドを検証しています（→ [packages/tests](../tests/)）。壊れた例はマージされません。

## 構成

### `features/` — 機能別ミニマル例

1 ファイル 1 機能です（複数ファイルのプログラムを示す例だけは 1 ディレクトリ）。言語の各要素を、それだけに集中した最小のアプリで示します。「この構文はどう書くのか」にすぐ答えるためのカタログです。

ファイル名の先頭には、ファイルごとに異なる番号が付きます。[playground](../../docs/ja/guide/playground.md) はこの番号の順に並べます。[`features/README.ja.md`](./features/README.ja.md) は、それぞれが何を説明するかを話題別にまとめた一覧です。

### `regressions/` — バグの再現例

バグを再現した最小のプログラムと、正しい挙動を固定する scenario です。ファイル名には番号を付けず、固定する挙動を名前にします。たとえば `refused-bind.kumiki` の隣に `refused-bind.scenario.json` を置きます。CI はほかの例と同じように検証し、playground には並べません。

### `apps/` — 規模順の完成アプリ

小さいものから大きいものへ並べています。実際のアプリで機能がどう組み合わさるかを示します。

<!-- apps:start -->

| アプリ | 行数 | 主に学べること |
|---|---|---|
| [01-counter](./apps/01-counter/) | 25 行 | slot / reducer / tile / イベント |
| [02-todomvc](./apps/02-todomvc/) | 183 行 | todo の `Map`・フィルタ・`bind` と `error(field=…)` を使うフォーム・localStorage 永続化 |
| [03-blog](./apps/03-blog/) | 445 行 | ルーティング・HTTP fetch・サスペンス |
| [04-issue-tracker](./apps/04-issue-tracker/) | 757 行 | CRUD・`Map`・`Option` バリアント・フォーム・日付 |
| [05-project-management](./apps/05-project-management/) | 1253 行（12 ファイル） | 機能ごとに分けたプログラム・入れ子データ・カンバン・コメント・タグ・テーマ切替 |
| [06-expenses](./apps/06-expenses/) | 56 行 | `Map` + `fold` の集計・`Int.parse`・合計を変えないフィルタ |
| [07-http](./apps/07-http/) | 49 行 | `app.http`（base URL・slot から作るヘッダ・`on-401`・タイムアウト）と `retry=exponential(…)` |
| [08-ssr-hydration](./apps/08-ssr-hydration/) | 42 行 | SSR スナップショット・`volatile` slot・ハイドレーション後の操作 |

<!-- apps:end -->

## 実行方法

以下のコマンドはすべて**リポジトリルート**で実行します。

```sh
# 型検査
pnpm kumiki check packages/examples/apps/01-counter/app.kumiki

# ビルド（index.html / app.js / runtime/ を出力 — アプリが使うランタイムモジュールのみ）
pnpm kumiki build packages/examples/apps/01-counter/app.kumiki ./out

# ヘッドレス DOM に mount して操作する
pnpm kumiki smoke packages/examples/apps/01-counter/app.kumiki

# アプリの受け入れ基準を再生する
pnpm kumiki run packages/examples/apps/01-counter/app.kumiki packages/examples/apps/01-counter/scenario.json
```

`check` と `build` が保証するのは構文・型・codegen までです。mount して操作に耐えるかを保証するのは `smoke` と `run` の役目です。詳しくは[テスト](../../docs/ja/spec/testing/tests.md)を参照してください。
