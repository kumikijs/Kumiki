# 04 — Issue Tracker

[English](./README.md) · 日本語

CRUD を中心とした中規模アプリ（約 730 行）です。`Map` 主体のデータモデルと、`Option` バリアントの分岐を学べます。

## 学べること

- `Map` をストアとした作成・更新・削除（`.copy(field=value)` による不変更新）
- `Option` / ユーザー定義バリアントの `match` 分岐（`Some(Backlog)` 等の入れ子ペイロード）
- フォーム入力とフォーカス保持
- `select` / プルダウンによるステータス・優先度変更
- 期日（`Time`）の設定と表示
- タグの付与・除去

## 実行

以下のコマンドはすべて**リポジトリルート**で実行します。

```sh
pnpm kumiki check packages/examples/apps/04-issue-tracker/app.kumiki
pnpm kumiki build packages/examples/apps/04-issue-tracker/app.kumiki ./out
pnpm kumiki smoke packages/examples/apps/04-issue-tracker/app.kumiki
pnpm kumiki run packages/examples/apps/04-issue-tracker/app.kumiki packages/examples/apps/04-issue-tracker/scenario.json
```

`scenario.json` はこのアプリの要件を実行可能な受け入れ基準（AC）に落としたもので、CI では [`packages/tests/`](../../../tests/) が再生します。

関連仕様: [コレクション](../../../../docs/ja/spec/stdlib/collections.md) / [式](../../../../docs/ja/spec/language/expressions.md) / [入力要素](../../../../docs/ja/spec/forms/controls.md)
