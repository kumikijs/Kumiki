# 8.6 `kumiki test` {#runner}

`kumiki test` は、プログラムの `test` を実行するコマンドです。

```sh
kumiki test app.kumiki
```

| コマンド | 実行するテスト |
|---|---|
| `kumiki test app.kumiki` | すべて |
| `kumiki test app.kumiki add-adds-one` | その名前のテスト |
| `kumiki test app.kumiki 'add-*'` | 名前が `add-` で始まるテスト |

| オプション | 意味 |
|---|---|
| `--watch` | プログラムを保存するたびに実行し直す |
| `--coverage` | [テストで使っていない定義](#coverage)を表示する |

## 8.6.1 出力 {#output}

テストごとに 1 行で結果を表示します。

```
PASS  add-adds-one (1ms)
PASS  toggle-twice-changes-nothing (100 cases, 9ms)
FAIL  counter-shows-the-count (1ms)
  expected: column(heading("Count: 5"), button("+1"))
  actual:   column(heading("Count: 0"), button("+1"))
  diff at:  column[0].text  "Count: 5" -> "Count: 0"

2/3 passed
```

| 行 | 意味 |
|---|---|
| `expected` | 期待した結果 |
| `actual` | 実際の結果 |
| `diff at` | 最初に違っていた場所と、そこでの 2 つの値 |
| `error` | テスト自体を実行できなかった理由 |

値は JSON で表示します。`Bytes` は Base64 で、JSON で表せない `Float` は `NaN`、`Infinity`、`-Infinity` と表示します。

| 状況 | 表示 | 終了コード |
|---|---|---|
| すべて成功した | 上のとおり | 0 |
| 失敗したテストがある | 上のとおり | 1 |
| プログラムに `test` が無い | `no tests found` | 0 |
| 名前に合うテストが無い | `no tests match "…"` | 1 |
| プログラムにエラーがある | `kumiki check` と同じ[診断](../errors/diagnostics.md) | 1 |

プログラムへの警告は標準エラー出力に表示します。終了コードは変わりません。

失敗したテストが成功するようにプログラムを直す案は、[`kumiki fix --auto-patch`](../ai-edit/fix.md#auto-patch) で表示できます。

## 8.6.2 カバレッジ {#coverage}

`--coverage` を付けると、プログラムの `reducer`、`effect`、`tile` のうち、テストで使っているものを数えます。

```
coverage
  reducers  2/3  (uncovered: remove)
  effects   1/1
  tiles     1/4  (uncovered: AddForm, Row, Home)
```

| 定義 | 数える条件 |
|---|---|
| `reducer` | `reducer-test` の対象である。`run-reducer` で実行する。または、`mocks` に書いた結果を受け取る |
| `effect` | `mocks` に結果を書いている。または、数えた `reducer` が発行する |
| `tile` | `tile-test` の対象である |
