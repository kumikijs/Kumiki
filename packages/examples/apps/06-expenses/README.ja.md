# 06 — Expense Tracker

[English](./README.md) · 日本語

支出を追加・削除でき、合計と「大きい支出のみ」フィルタを持つ小さなアプリです。`Map` + `fold` による集計と数値のパースを扱います。

このアプリは **autonomous iterate ループのデモ** として作られ、その過程で 2 つのフレームワークのバグを検出・修正しました。

- `List.fold` の codegen 未実装（`_d_1 is not defined`）— smoke 層で検出しました。
- `Int.parse` が数値変換せず文字列を返していた（合計が文字列連結で壊れる、非例外バグ）— scenario 層の状態/DOM アサーションで検出しました。

## 学べること

- `Map(Id, V)` の CRUD と `.values.fold(0, $1 + $2.amount)` による合計
- `Int.parse(text).get-or(0)` による入力のパース
- フィルタトグルと、フィルタに影響されない合計
- 追加後の入力欄クリア

## 実行

以下のコマンドはすべて**リポジトリルート**で実行します。

```sh
pnpm kumiki check packages/examples/apps/06-expenses/app.kumiki
pnpm kumiki build packages/examples/apps/06-expenses/app.kumiki ./out
pnpm kumiki smoke packages/examples/apps/06-expenses/app.kumiki
pnpm kumiki run packages/examples/apps/06-expenses/app.kumiki packages/examples/apps/06-expenses/scenario.json
```

`scenario.json` はこのアプリの要件を実行可能な受け入れ基準（AC）に落としたもので、CI では [`packages/tests/`](../../../tests/) が再生します。

関連仕様: [コレクション](../../../../docs/ja/spec/stdlib/collections.md) / [値のメソッド](../../../../docs/ja/spec/stdlib/values.md) / [シナリオ](../../../../docs/ja/spec/testing/scenarios.md)
