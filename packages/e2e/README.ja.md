# @kumikijs/e2e

[English](./README.md) · 日本語

実際のブラウザ（Chromium / Playwright）で Kumiki のアプリを試すパッケージです。happy-dom では分からない、CSS のレイアウト、フォーカス、描画、イベントの問題を見つけます。

## シナリオ

フィクスチャは `.browser.json` です。[シナリオ](../../docs/ja/spec/testing/scenarios.md)と同じ形式で、次の点が違います。

| 項目 | `.browser.json` での扱い |
|---|---|
| `effects`、`defaultEffect` | 使えない。リクエストは本番と同じように送られる |
| `expect.errorIncludes`、`expect.boundaryFired` | 使えない。例外とエラーのログは、必ずステップの失敗になる |
| `expect.emits` | 使えない。画面の表示か `state` で確かめる |
| `submit` | 先にブラウザの検証が動く。検証で止まると、ステップは失敗する |
| `key`、`hover` | 実際のキー入力とポインターの移動。キーは、フォーカスのある要素に届く |
| アプリのアドレス | `http://kumiki.local/` |

次の操作と検証は、`.browser.json` だけで使えます。

| キー | 意味 |
|---|---|
| `do.setProperty` | セレクタに合う要素のプロパティを設定する。例: `{"setProperty": "video", "property": "currentTime", "value": 3}` |
| `expect.focused` | フォーカスのある要素に合うセレクタ |
| `expect.visible` / `expect.hidden` | 見えている文、見えていない文。リストも書ける |
| `expect.animating` | CSS アニメーションのある要素のセレクタ。リストも書ける |
| `expect.elementState` | セレクタに合う要素のプロパティ。例: `{"video": {"paused": true}}` |

`pnpm test:e2e` は、`packages/examples` のフィクスチャをすべて実行します。`features/<名前>.browser.json` と `regressions/<名前>.browser.json` は同じ名前のプログラムで、`apps/<アプリ>/<任意>.browser.json` はそのアプリで動かします。

## 使い方

最初に一度、ブラウザをインストールします。

```sh
pnpm --filter @kumikijs/e2e exec playwright install chromium
```

リポジトリのルートで実行します。

```sh
node packages/e2e/src/cli.ts <app.kumiki> <scenario.browser.json> [--headed]
```

例です。

```sh
node packages/e2e/src/cli.ts \
  packages/examples/apps/06-expenses/app.kumiki \
  packages/examples/apps/06-expenses/scenario.browser.json
```

## いつ使うか

アプリを試す方法の中で、最も重く、最も本番に近いものです。普段は `kumiki check`、`kumiki smoke`、`kumiki run`（happy-dom、高速・CI 標準）を使い、フォーカス、レイアウト、描画に関わるバグや最終確認のときに使います。

ブラウザが必要なので、`turbo run test` には含まれません。CI で使うときは、ワークフローに `playwright install chromium` を追加します。
