# 9.1 `kumiki` コマンド {#cli}

`kumiki` は、プログラムの検査、実行、ビルド、編集をするコマンドです。`kumiki`、コマンド名、引数、オプションの順に書きます。

```sh
kumiki check app.kumiki
```

## 9.1.1 コマンド {#commands}

`<…>` の引数は必須で、`[…]` の引数は省略できます。`...` の付いた引数は複数書けます。`<file>` は[プログラム](../language/program.md#files)で、`.kumiki` ファイルか、名前が `.kumiki` で終わるフォルダを指定します。

<!-- verbs:start -->

| コマンド | 引数 | オプション | 動作 |
|---|---|---|---|
| `check` | `<file>` | `--json` `--types` `--refs` `--effects` `--strict-a11y` `--strict-icons` `--strict-selector-id` | [エラーを探す](#check) |
| `dev` | `<file>` | `--port <n>` `--base <path>` `--episode-log <path>` `--strict-a11y` `--no-panel` | 書きながら[ブラウザで表示する](../runtime/dev.md) |
| `build` | `<file> <outdir>` | `--module` `--minify` `--bundle` `--hash` `--no-hash` `--fallback <name>` `--base <path>` | [アプリのファイルを書き出す](../runtime/build.md) |
| `test` | `<file> [filter]` | `--coverage` `--watch` | [`test` を実行する](../testing/runner.md) |
| `smoke` | `<file>` | `--path <path>` `--diagnostics-as-issues` | [すべてのルートを開き、コントロールを 1 回ずつ操作する](../testing/smoke.md) |
| `run` | `<file> <scenario>` | `--episode-log <path>` | [シナリオを実行する](../testing/scenarios.md) |
| `replay` | `<file> [episode-id]` | `--from-log <path>` `--mock <spec>` `--until-step <n>` | [記録したエピソードをもう一度実行する](../runtime/episodes.md#replay) |
| `list` | `<file> [layer]` | — | [定義の一覧を表示する](./editing.md#read) |
| `view` | `<file> <qname>` | `--with-deps` `--hash` `--history` | [定義を表示する](./editing.md#read) |
| `refs` | `<file> <qname>` | — | [定義を使っている場所を表示する](./editing.md#read) |
| `add` | `<file> <layer> <name> [body...]` | `--body-file <path>` `--file <path>` `--author <agent-id>` | [定義を追加する](./editing.md#add) |
| `replace` | `<file> <qname> [body...]` | `--body-file <path>` `--author <agent-id>` | [定義を書き直す](./editing.md#replace) |
| `edit` | `<file> <qname> [patch-json]` | `--patch-file <path>` `--author <agent-id>` | [定義の一部を変える](./editing.md#edit) |
| `rename` | `<file> <qname> <new-name>` | `--author <agent-id>` | [定義の名前を変える](./editing.md#rename) |
| `remove` | `<file> <qname...>` | `--cascade` `--author <agent-id>` | [定義を削除する](./editing.md#remove) |
| `patch apply` | `<file> <ops-file>` | `--author <agent-id>` | [複数の編集をまとめて行う](./editing.md#patch) |
| `patch revert` | `<file> <op-id...>` | `--author <agent-id>` | [編集を取り消す](./log.md#revert) |
| `fix` | `<file> [code]` | `--apply` `--auto-patch <test-name>` `--author <agent-id>` | [エラーを直す](./fix.md) |
| `lock` | `<file> <agent-id> <pattern>` | — | [定義を予約する](./log.md#lock) |
| `unlock` | `<file> <agent-id>` | — | [予約を解除する](./log.md#lock) |
| `explain` | `<code>` | — | [エラーコードの説明を表示する](#docs) |
| `spec` | `[doc] [section]` | `--outline` `--search <words...>` | [この仕様書を表示する](#docs) |
| `skills list` | — | — | [AI エージェント向けのガイドの一覧を表示する](#docs) |
| `skills get` | `<name>` | — | [ガイドを表示する](#docs) |

<!-- verbs:end -->

`kumiki --help` と `kumiki <コマンド> --help` は使い方を、`kumiki --version` はバージョンを表示します。

## 9.1.2 終了コード {#exit-codes}

| 終了コード | 意味 |
|---|---|
| 0 | 指定した動作を終えた |
| 1 | 実行したが失敗した。プログラムにエラーがある、テストが失敗した、編集を拒否した、など |
| 2 | コマンドの書き方が間違っている。存在しないオプションを指定した、など |

警告があっても、終了コードは変わりません。`head` のように、出力を途中までしか読まない相手に渡しても同じです。

## 9.1.3 `kumiki check` {#check}

`kumiki check` は、プログラムのエラーと警告を[診断の形式](../errors/diagnostics.md#form)で表示します。どちらも無ければ `ok` と表示します。

| オプション | 意味 |
|---|---|
| `--json` | 診断を [JSON](../errors/diagnostics.md#json) で表示する |
| `--types` | 型の診断だけを表示する |
| `--refs` | 名前の診断だけを表示する |
| `--effects` | ケイパビリティと `effect` の診断だけを表示する |
| `--strict-a11y` | [アクセシビリティ](../lifecycle/accessibility.md)も検査する |
| `--strict-icons` | どの[アイコンセット](../style/icons.md)にも無いアイコン名も探す（[E0704](../errors/style.md#e0704)） |
| `--strict-selector-id` | [`ui.click(Tile#id)`](../language/reducers.md#selectors) の `id` が `Tile` に無いものも探す（[E0212](../errors/reducers.md#e0212)） |

`--types`、`--refs`、`--effects` は同時に指定できます。`E00`、`E07`、`E08` で始まるコードの診断は、どれを指定しても表示します。

## 9.1.4 `kumiki.caps.json` {#manifest}

`kumiki.caps.json` は、ホストが標準のものに追加する[ケイパビリティ](../stdlib/capabilities.md#custom)の名前を書くファイルです。プログラムを読むコマンドは、プログラムのあるフォルダから上のフォルダへ順に探し、最初に見つけたものを使います。

```json
{
  "capabilities": ["payment.charge"]
}
```

## 9.1.5 ドキュメント {#docs}

次のコマンドは、インストールしたバージョンに付属するドキュメントを表示します。

| コマンド | 表示するもの |
|---|---|
| `kumiki explain E0201` | [エラーコードの説明](../errors/diagnostics.md) |
| `kumiki spec` | この仕様書のページの一覧 |
| `kumiki spec language` | 章にあるページの一覧 |
| `kumiki spec language/types` | ページ |
| `kumiki spec language/types --outline` | ページの見出し |
| `kumiki spec language/types refinement` | 節。番号、見出し、またはリンクの `#` より後ろの部分で指定する |
| `kumiki spec --search form validation` | すべての語を含む節 |
| `kumiki skills` | AI エージェント向けのガイドの一覧 |
| `kumiki skills get author` | ガイド |
