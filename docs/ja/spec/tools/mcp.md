# 9.5 MCP サーバー {#mcp}

`@kumikijs/mcp` は、`kumiki` のコマンドを AI エージェントのツールとして提供する [Model Context Protocol](https://modelcontextprotocol.io/) のサーバーです。標準入出力で通信します。

```sh
npx @kumikijs/mcp
```

接続したクライアントには、ツールを使う順序（`instructions`）を伝えます。各ツールは、読み取るだけか（`readOnlyHint`）、既にあるものを変えるか（`destructiveHint`）を示します。クライアントは、読み取るだけのツールを確認なしで実行できます。

## 9.5.1 ツール {#tools}

`?` の付いた引数は省略できます。

<!-- tools:start -->

| ツール | 引数 | 結果 |
|---|---|---|
| `kumiki_check` | `source?: string, path?: string, capabilities?: string[], strictA11y?: bool, strictIcons?: bool, strictSelectorId?: bool` | [診断の JSON](../errors/diagnostics.md#json)。無ければ `ok` |
| `kumiki_build` | `source?: string, path?: string, includeJs?: bool, capabilities?: string[], outDir?: string, module?: bool, minify?: bool, bundle?: bool, hash?: bool, fallback?: string, base?: string` | アプリのサイズ。`includeJs` を付けると JavaScript。`outDir` を付けると、[`kumiki build`](../runtime/build.md) と同じようにファイルを書き出す |
| `kumiki_smoke` | `source?: string, path?: string, paths?: string[], capabilities?: string[]` | [`kumiki smoke`](../testing/smoke.md) の結果 |
| `kumiki_run_scenario` | `scenario: object, source?: string, path?: string, capabilities?: string[]` | [シナリオ](../testing/scenarios.md)のステップごとの結果と、変わった `slot`、発行した `effect` |
| `kumiki_test` | `path: string, filter?: string, capabilities?: string[]` | [`test`](../testing/runner.md) ごとの結果の JSON |
| `kumiki_fix` | `path: string, apply?: bool, only?: string, capabilities?: string[], author?: string, includeSource?: bool` | 診断と[直し方](./fix.md)。`apply` を付けると、書き込んだ行も示す。`only` にはエラーコードを指定する |
| `kumiki_auto_patch` | `path: string, testName: string, apply?: bool, capabilities?: string[], author?: string, includeSource?: bool` | [失敗したテストからの修正](./fix.md#auto-patch)の JSON |
| `kumiki_list` | `path: string, layer?: string, from?: number` | [定義](./editing.md#read)の一覧 |
| `kumiki_view` | `path: string, name: string, withDeps?: bool` | 定義のテキスト |
| `kumiki_refs` | `path: string, name: string, from?: number` | 定義を参照している場所 |
| `kumiki_add` | `path: string, layer: string, name: string, body: string, file?: string, author?: string` | [編集](./editing.md#add)の ID |
| `kumiki_replace` | `path: string, name: string, body: string, author?: string` | 編集の ID と、無くなった節 |
| `kumiki_edit` | `path: string, name: string, patch: object, author?: string` | 編集の ID |
| `kumiki_rename` | `path: string, name: string, newName: string, author?: string` | 編集の ID |
| `kumiki_remove` | `path: string, name: string \| string[], cascade?: bool, author?: string` | 編集の ID と、削除した定義 |
| `kumiki_patch_apply` | `path: string, ops: object[], author?: string` | [編集](./editing.md#patch)の ID |
| `kumiki_revert` | `path: string, opId: string \| string[], author?: string` | [取り消し](./log.md#revert)た編集と、取り消した操作の ID |
| `kumiki_history` | `path: string, name: string` | 定義への[編集](./log.md)の一覧 |
| `kumiki_lock` | `path: string, agent: string, pattern: string` | エージェントのために[定義を予約する](./log.md#lock) |
| `kumiki_unlock` | `path: string, agent: string` | 予約を解除する |
| `kumiki_episode` | `path: string, episodeId: string` | [エピソード](../runtime/episodes.md)の JSON |
| `kumiki_episode_list` | `path: string, limit?: number` | 新しいエピソードの要約。`limit` を省略すると 20 件 |
| `kumiki_episode_tail` | `path: string, n?: number` | 新しいエピソード。`n` を省略すると 5 件 |
| `kumiki_skills_list` | — | AI エージェント向けのガイドの一覧 |
| `kumiki_skills_get` | `name: string` | ガイド |
| `kumiki_explain` | `code: string` | エラーコードの説明 |
| `kumiki_spec_list` | — | この仕様書のページの一覧 |
| `kumiki_spec_get` | `doc: string, section?: string, outline?: bool` | ページ、またはその節。`outline` を付けると、ページの見出し |
| `kumiki_spec_search` | `query: string` | すべての語を含む節 |

<!-- tools:end -->

## 9.5.2 引数 {#arguments}

| 引数 | 値 |
|---|---|
| `path` | [プログラム](../language/program.md#files)のパス。`source` を省略できるツールでは、どちらか一方を指定する |
| `source` | プログラムのテキスト |
| `name` | `slot.count` など、定義の[修飾名](./editing.md)。`kumiki_add` では定義の名前だけ |
| `newName` | 新しい名前だけ |
| `ops` | [編集ログ](./log.md#format)の形式の編集 |
| `author` | 編集する[エージェント](./log.md#agent)の名前。省くと、サーバーの環境変数 `KUMIKI_AUTHOR` の値か `agent:local` |
| `from` | 一覧の何番目から表示するか。1 から数える |
| `outDir` | ビルドの出力先のフォルダ。無ければ作る。`module`、`minify`、`bundle`、`hash`、`fallback`、`base` は [`kumiki build`](../runtime/build.md) のオプションと同じ |
| `opId` | 編集の ID。リストで指定すると、まとめて取り消す |
| `agent` | 予約を持つ[エージェント](./log.md#agent)の名前 |
| `includeSource` | プログラム全体のテキストを、`before` と `after` として結果に加えるかどうか |
| `capabilities` | ホストが追加する[ケイパビリティ](../stdlib/capabilities.md#custom)の名前。省略すると [`kumiki.caps.json`](./cli.md#manifest) を使う |

ツールに無い引数を渡すと、名前の近い引数を示して拒否します。

`kumiki_smoke` は [`kumiki.providers.ts`](../stdlib/capabilities.md#providers) を実行しません。独自のケイパビリティの `effect` には、[`app.effects.json`](../testing/smoke.md#effects) に書いた結果が届きます。

## 9.5.3 失敗 {#errors}

コマンドの終了コードが 1 になる失敗では、結果に `isError: true` が付きます。ファイルが無いなど、表示できる結果が無いときの内容は、次の形のレコードです。

```json
{ "error": { "kind": "error", "message": "File \"/work/app.kumiki\" not found" } }
```

プログラムへの警告は、結果の後ろに付きます。

## 9.5.4 結果の大きさ {#size}

プログラムについての結果と、この仕様書のページは、最大 32000 文字です。入りきらない分は次のように省き、省いた量を結果に示します。

| ツール | 省くもの |
|---|---|
| `kumiki_list` `kumiki_refs` | 入りきらなかった項目。続きを表示する `from` の値を結果に示す |
| `withDeps` を付けた `kumiki_view` | 指定した定義から遠い定義。その名前を結果に示す |
| `kumiki_check` `kumiki_build` と、すべてのツールの警告 | 後ろの診断。エラーより先に警告を省く |
| `kumiki_fix` `kumiki_auto_patch` `kumiki_test` | 長いリストの後ろの項目。`{"remaining": 120}` のように、リストの名前ごとの件数を `leftOut` に示す |
| `kumiki_history` | 古い編集 |
| 編集するツール | 編集の前からあったエラーのうち、後ろのもの |
| `kumiki_spec_get` | 本文。結果はページの見出しになる |

次のものには上限がありません。単独で表示した定義、`includeJs` の JavaScript、`includeSource` のテキスト、`kumiki_smoke` とシナリオの結果、エピソードです。
