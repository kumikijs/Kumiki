# 03 — Blog SPA

[English](./README.md) · 日本語

ルーティングと非同期データ取得が入った SPA です。一覧から詳細への遷移と、読み込み状態を扱います。

## 学べること

- `app.routes` によるパスマッチとパラメータ（`/posts/:id`）
- `route.enter` での fetch トリガと `/404` フォールバック
- HTTP `effect` と `latest` 系ポリシー
- 読み込み中・エラーの境界（サスペンス）
- `link` によるクライアントサイド遷移

## 実行

以下のコマンドはすべて**リポジトリルート**で実行します。

```sh
pnpm kumiki check packages/examples/apps/03-blog/app.kumiki
pnpm kumiki build packages/examples/apps/03-blog/app.kumiki ./out
pnpm kumiki smoke packages/examples/apps/03-blog/app.kumiki
pnpm kumiki run packages/examples/apps/03-blog/app.kumiki packages/examples/apps/03-blog/scenario.json
```

`scenario.json` はこのアプリの要件を実行可能な受け入れ基準（AC）に落としたもので、CI では [`packages/tests/`](../../../tests/) が再生します。`app.http.json` はその実行が応答に使う fixture で、ヘッドレスの階層はネットワークに出ません。

関連仕様: [ルート](../../../../docs/ja/spec/routing/routes.md) / [ルートのイベント](../../../../docs/ja/spec/routing/events.md) / [HTTP リクエスト](../../../../docs/ja/spec/http/requests.md) / [エラーの処理](../../../../docs/ja/spec/lifecycle/errors.md)
