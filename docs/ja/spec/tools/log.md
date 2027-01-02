# 9.4 編集ログと予約 {#log}

プログラムの[編集](./editing.md)は記録され、取り消せます。複数のエージェントが 1 つのプログラムを同時に編集しても、編集は 1 つずつ順に行われます。

## 9.4.1 編集ログ {#format}

編集を 1 回行うたびに、プログラムの隣のファイルに、1 行の JSON を追加します。ファイル名は、プログラムの名前に `.kumiki-ops.jsonl` を付けたものです。`app.kumiki` なら `app.kumiki.kumiki-ops.jsonl` です。

```json
{
  "op": "replace",
  "layer": "slot",
  "name": "todos",
  "body": "List(Todo) = []",
  "prev": "slot todos : List(Text) = []",
  "author": "agent-1",
  "ts": 1798854999664,
  "op-id": "op_01MBA1SZKGRZYZN00B57WC41G0",
  "parent-ops": ["op_01MBA1SKZD9NVZQPRME0Y0RAQA"],
  "depends-on": ["type:Todo@h:f752ef1b761f75af"]
}
```

| フィールド | 持つ編集 | 値 |
|---|---|---|
| `op` | すべて | `"add"`、`"replace"`、`"edit"`、`"rename"`、`"remove"` のいずれか |
| `layer`、`name` | すべて | 対象の定義 |
| `body` | `add` `replace` `edit` | 新しい本体 |
| `text` | `add` `replace` `edit` | 書き込んだテキスト。上にコメントがあるなど、名前の後に本体を続けただけのテキストでないときに記録する |
| `breaks` | `add` | 定義の前と後ろに書いた改行の数 |
| `created` | [複数のファイルからなるプログラム](../language/program.md#files)での `add` | ファイルを新しく作ったとき `true` |
| `patch` | `edit` | [変更](./editing.md#edit) |
| `newName` | `rename` | 新しい名前 |
| `cascade` | `remove` | `--cascade` を付けたか |
| `removed` | 複数の定義の `remove` | 削除した定義の修飾名 |
| `bodies` | `remove` | 削除した定義のテキストと位置 |
| `prev` | `replace` `edit` | 新しいテキストで置き換えた、元のテキスト |
| `with` | [`patch revert`](#revert) による、複数の定義の `add` | 2 つ目以降の定義 |
| `file` | [複数のファイルからなるプログラム](../language/program.md#files)での `add` | 追加先のファイル |
| `reverts` | [`patch revert`](#revert) による編集 | 取り消した編集の `op-id` |
| `author` | すべて | 編集した[エージェント](#agent) |
| `ts` | すべて | 時刻。1970 年からのミリ秒 |
| `op-id` | すべて | 編集の ID |
| `parent-ops` | すべて | 1 つ前の編集の `op-id` |
| `depends-on` | すべて | 本体が参照する定義と、そのときの [`--hash`](./editing.md#read) の値 |

[`patch apply`](./editing.md#patch) に渡す編集も、同じ形式で書きます。`author` から下のフィールドは省略できます。

### 編集するエージェント {#agent}

編集したエージェントは、次のうち最初に指定されているものです。

1. 書き込むコマンドのオプション `--author <agent-id>`、または書き込む[ツール](./mcp.md)の引数 `author`
2. 環境変数 `KUMIKI_AUTHOR`。ツールでは、サーバーの環境変数
3. `agent:local`

```sh
kumiki replace app.kumiki slot.count 'Int = 1' --author agent-1
```

1 つのプログラムを同時に編集するエージェントには、それぞれ別の名前を付けます。名前を付けないとすべて `agent:local` になり、[予約](#lock)で区別できません。

## 9.4.2 取り消し {#revert}

`patch revert` は、指定した ID の編集を取り消します。

```sh
kumiki patch revert app.kumiki op_01MBA1SZKGRZYZN00B57WC41G0
```

- その後に何も編集していなければ、ファイルは、コメントや空行も含めて編集前と同じになります。プログラムを作った編集を取り消すと、空のファイルが残ります。
- 編集の後で名前を変えた定義も、見つけて取り消します。
- `replace` と `edit` を取り消すと、その編集の前のテキストに戻ります。同じ定義へのそれより後の編集も取り消されますが、そのテキストはログに残ります。
- 複数の ID を指定すると、1 つの編集としてまとめて取り消します。1 つでも拒否されると、どれも取り消しません。
- 取り消しも、ほかの編集と同じように[検査](./editing.md#validation)し、ログに記録します。取り消しをもう一度取り消すと、編集した状態に戻ります。

## 9.4.3 同時の編集 {#concurrency}

同じプログラムでほかの編集を実行している間、編集は最大 30 秒待ちます。この時間は、環境変数 `KUMIKI_WRITE_LOCK_WAIT_MS` で変えられます。時間を過ぎると、編集を拒否します。

編集の[検査](./editing.md#validation)は、1 つ前の編集が終わった後のプログラムに対して行います。その間に対象の定義が削除されたり、変える文字列が無くなったりしていると、拒否します。定義を読み直して、編集し直してください。

## 9.4.4 `lock` {#lock}

`lock` は、エージェントに定義を予約します。ほかのエージェントは、予約された定義を編集できません。

```sh
kumiki lock app.kumiki agent-1 'slot.todo*,reducer.todo-*'
kumiki unlock app.kumiki agent-1
```

- 最後の引数には、修飾名をカンマで区切って書きます。`*` は任意の文字列に一致します。
- エージェントは、[編集するときの名前](#agent)で区別します。
- 編集で変わる定義が 1 つでもほかのエージェントに予約されていると、編集を拒否します。`rename` や `remove --cascade` で変わる定義も含みます。

```
$ kumiki rename app.kumiki slot.todos items --author agent-2
Error: lock violation: slot.todos is locked by agent-1 (pattern "slot.todo*"). Ask agent-1 to unlock it, or edit another definition.
```

- ほかのエージェントの予約と同じ名前に一致する可能性があるときは、予約を拒否します。
- `unlock` は、そのエージェントの予約をすべて解除します。

予約は、プログラムの隣の `app.kumiki.kumiki-locks.json` に保存します。
