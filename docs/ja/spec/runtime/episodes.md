# 10.2 エピソード {#episodes}

**エピソード**は、1 つのイベントから起きたことの記録です。イベントを受け取った `reducer`、`slot` の変更、`emit` した `effect`、その結果、結果を受け取った `reducer` までが、1 つのエピソードになります。エピソードのログを見ると、アプリで何が起きたのかがわかります。同じ操作を[もう一度実行する](#replay)こともできます。

## 10.2.1 ログの取得 {#log}

| 方法 | 出力先 |
|---|---|
| [`kumiki run --episode-log <file>`](../testing/scenarios.md#run) | ファイル |
| [`kumiki dev --episode-log <file>`](./dev.md) | ファイル |
| [`kumiki dev` のパネル](./dev.md#panel) | ブラウザ |
| [`createEpisodeLogger`](./embedding.md#episode-logger) | アプリを表示するページの関数 |

ファイルには、1 行に 1 つのエピソードを JSON で、イベントが起きた順に書きます。ファイルがすでにあれば、どちらのコマンドも末尾に追加します。どの方法も使わずに表示したアプリは、何も記録しません。

エピソードは、そこで始まった `effect` がすべて終わると完了します。ファイルへの書き込みでは、後ろのエピソードはそれまで待ちます。

## 10.2.2 フィールド {#fields}

`button` を押すと数を増やして保存するアプリでは、次のように記録されます。ファイルの中では 1 行です。

```json
{
  "id": "ep_01MBA23SN2HAM8BAN7DAEAPNBA",
  "trigger": {"kind": "ui.click", "target": "AddBtn", "payload": {"$el": {"text": "+1"}, "$event": {"text": "+1"}}, "ts": 1798855321250},
  "steps": [
    {"kind": "reducer", "name": "add", "slot-diffs": [{"name": "count", "before": 0, "after": 1}], "emits": ["save"], "ts": 1798855321251},
    {"kind": "effect-start", "name": "save", "args": 1, "ts": 1798855321252},
    {"kind": "signal-update", "dirty-slots": ["count"], "binds-updated": [], "ts": 1798855321252},
    {"kind": "effect-end", "name": "save", "result": "ok", "value": null, "ts": 1798855321253}
  ],
  "status": "completed"
}
```

| フィールド | 値 |
|---|---|
| `id` | エピソードの名前。[`PanicInfo`](../lifecycle/errors.md#app-error) と `kumiki replay` で使う |
| `trigger` | [イベント](#trigger) |
| `steps` | [起きたこと](#steps)を順に並べた配列 |
| `status` | `"completed"`。`steps` に[パニック](../lifecycle/errors.md#panic)があれば `"panic"` |

`ts` は時刻で、1970-01-01 UTC からのミリ秒数です。

### `trigger` {#trigger}

| `kind` | イベント | `target` |
|---|---|---|
| `ui.click`、`ui.submit` などの [UI イベント](../stdlib/events.md) | `reducer` が受け取ったユーザーの操作 | `tile` の名前 |
| `bind` のステップを持つ `ui.input`、`ui.change` | [`bind`](../forms/binding.md) のあるコントロールの変更 | `draft.title` のような `bind` の対象 |
| `effect.ok`、`effect.err` | どのエピソードにも属さない `effect` の結果と、[`Stream`](../http/streams.md) の終わり | `effect` の名前 |
| `effect.item` | [`Stream`](../http/streams.md) のアイテム | `effect` の名前 |
| `timer` | [`timer`](../lifecycle/events.md#timer) | タイマーの `name` |
| `lifecycle` | そのほかの[アプリ](../lifecycle/events.md)と[ルート](../routing/events.md)のイベント | `app.start` のようなイベント名 |
| `ssr.hydrate` | [サーバーでの描画](./ssr.md) | パス |

`payload` は、`reducer` に渡した[イベントの値](../language/reducers.md#payload)です。

### `steps` {#steps}

| `kind` | 起きたこと | フィールド |
|---|---|---|
| `reducer` | `reducer` を実行した | `name`、変更を表す `slot-diffs`、発行した `effect` を並べた `emits`。[条件](../language/types.md#refinement)を満たさず変更を取り消したときは `refused: true`。`now` や `random()` などで読んだ値と、[リクエストが実行中かどうか](../language/effects.md#running)の答えは `env-reads` |
| `bind` | `bind` のあるコントロールをユーザーが変更した | `slot`、その中の場所を表す `path`、`value`、`slot-diffs`。1 つの欄への続けての入力は、1 つのステップになる |
| `effect-start` | `effect` が始まった | `name`、渡した値を表す `args` |
| `effect-end` | `effect` が終わった。[`Stream`](../http/streams.md) の終わりは、別のエピソードになる | `name`、`result`（`"ok"` か `"err"`）、`value` |
| `effect-cancel` | `effect` を[取り消した](../language/effects.md#cancel) | `targetId`。取り消すものが無かったときは `released: false` |
| `effect-skip` | `effect` の [`policy`](../language/effects.md#policy) が `emit` を捨て、何も送らなかった | `name`、渡した値を表す `args`、理由を表す `reason`。`"running"`（`skip-while-running` と `share`）、`"fresh"`（`share`）、`"once"`、`"throttle"` のどれか |
| `signal-update` | 画面を[更新した](./rendering.md) | 変わった `slot` を並べた `dirty-slots`、作り直した要素を並べた `binds-updated` |
| `panic` | [パニック](../lifecycle/errors.md#panic)が起きた | `message`、`location`、`category`、`stack`。[`error-boundary`](../lifecycle/errors.md#error-boundary) が受け取ったときは `handled: true` |

知らないフィールドや `kind` があっても、無視してください。新しいバージョンで増えることがあります。

## 10.2.3 記録しない値 {#volatile}

[`volatile`](../language/slots.md#modifiers) の付いた `slot` とその変更は記録しません。同じ文字列が `effect` の `args`、イベントの `payload`、`effect` の結果にあるときは、`"[volatile]"` に置き換えます。`type="password"` の `input` に入力した文字も同じです。こうした入力欄で文字を入力したときは、`ui.key` の `shift` と `alt` も置き換えます。

置き換えるのは、完全に同じ文字列だけです。`"Bearer " + token` のように、そこから作った文字列はそのまま記録します。`effect` には `slot` の値をそのまま渡し、ヘッダーは `map-request` で組み立ててください。

## 10.2.4 `kumiki replay` {#replay}

`kumiki replay` は、`slot` を初期値にしてから、ログのエピソードをプログラムでもう一度実行し、起きたことを出力するコマンドです。画面には何も表示せず、`effect` も実際には実行しません。

```sh
kumiki replay app.kumiki --from-log log.jsonl --mock 'save: from-log'
```

エピソードごとの内容と、最後の `slot` の値を出力します。

```
episode ep_01MBA23SN2HAM8BAN7DAEAPNBA — ui.click on AddBtn
  [reducer] add  count: 0 -> 1
  [effect-start] save([1])
  [effect-end] save ok = null
  [signal-update] dirty=[count]
final slots: {"count":1}

1 episode(s) replayed
```

| 引数 | 意味 |
|---|---|
| `<episode-id>` | このエピソードだけを実行する |
| `--from-log <path>` | ログのファイル。必須 |
| `--mock '<effect>: <結果>'` | `effect` の結果。何度でも指定できる |
| `--until-step <n>` | この数のステップで止める。すべてのエピソードを通して数える |

| `--mock` の結果 | 意味 |
|---|---|
| `from-log` | ログにある結果 |
| `ignore` | 結果なし。その `effect` を指定しないときと同じ |
| `ok(<json>)`、`err(<json>)` | 毎回この結果。値は `ok({"id": "u1"})` のように JSON で書く |

- `--mock` の `<effect>` に書けるのは、プログラムの `effect` か[標準の `effect`](../stdlib/effects.md) です。ほかの名前を書くと、何も実行せずに、近い名前を示して終了コード 2 で終わります。再実行中に一度も始まらなかった `effect` は、エラーにせず、`slot` の値のあとでそのことを伝えます。
- `now` や `random()` など、`reducer` が外から読んだ値には、ログにある値を使います。
- エピソードは、`effect` の結果まで含めて最後まで実行してから、次に進みます。記録したときに後のイベントより遅れて届いた結果があれば、実行の順番は記録と変わります。
- 終了コードが 1 になるのは、パニックが起きたとき、`.err` を受け取る `reducer` が無い `effect` が失敗したとき、ログにある `reducer` や `slot` がプログラムに無いときです。

ログを継続して確かめるには、[`episode-test`](../testing/episode-test.md) を書きます。
