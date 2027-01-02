# 01 — Counter

[English](./README.md) · 日本語

Kumiki の最小アプリです。これだけで「状態・更新・描画」の 1 サイクルが揃います。

## 学べること

- `slot` で状態を宣言する
- `reducer` で `on=`（イベント）→ `do=`（状態更新）を書く
- `tile` で UI を組み、`button` のクリックを reducer に結ぶ
- `app` ですべてを束ねる

## 実行

以下のコマンドはすべて**リポジトリルート**で実行します。

```sh
pnpm kumiki check packages/examples/apps/01-counter/app.kumiki
pnpm kumiki build packages/examples/apps/01-counter/app.kumiki ./out
pnpm kumiki smoke packages/examples/apps/01-counter/app.kumiki
pnpm kumiki run packages/examples/apps/01-counter/app.kumiki packages/examples/apps/01-counter/scenario.json
```

`scenario.json` はこのアプリの要件を実行可能な受け入れ基準（AC）に落としたもので、CI では [`packages/tests/`](../../../tests/) が再生します。

関連仕様: [`slot` レイヤ](../../../../docs/ja/spec/language/slots.md) / [`reducer` レイヤ](../../../../docs/ja/spec/language/reducers.md) / [`tile` レイヤ](../../../../docs/ja/spec/language/tiles.md)
