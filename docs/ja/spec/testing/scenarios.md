# 8.8 シナリオ {#scenario}

シナリオは、アプリへの操作と期待する結果を順に書いた JSON ファイルです。`kumiki run` は、ブラウザを使わずにアプリを HTML の文書に表示し、シナリオを先頭から実行します。

```json
{
  "steps": [
    { "do": { "fill": "#draft", "value": "牛乳" } },
    {
      "label": "追加",
      "do": { "click": "#add" },
      "expect": { "state": { "draft": "" }, "domIncludes": "牛乳", "noErrors": true }
    }
  ]
}
```

このシナリオは、`id` が `draft` の要素に「牛乳」と入力し、`add` のボタンを押します。そして、`slot` の `draft` が空になり、ページに「牛乳」が表示されることを確かめます。

## 8.8.1 形式 {#format}

| キー | 必須 | 値 |
|---|---|---|
| `steps` | 必須 | [ステップ](#action)のリスト。1 つ以上 |
| `effects` | 任意 | [`effect` の結果](#effects) |
| `defaultEffect` | 任意 | `effects` に無い `effect` の結果。省略すると `{"outcome": "ok"}` |
| `time` `random` `fresh` | 任意 | [時刻と、`random()`、`fresh()` の値](#environment) |

ステップは、次のキーを持つオブジェクトです。`do` と `expect` の少なくとも一方を書きます。

| キー | 値 |
|---|---|
| `label` | 出力に表示する名前 |
| `do` | [操作](#action) 1 つ |
| `expect` | 操作の後に[確かめること](#expect) |

ここに定義していないキーや値があると、実行を始めません。

## 8.8.2 `do` {#action}

操作は、次のどれか 1 つのキーを持つオブジェクトです。`selector` には CSS セレクタを書きます。

| 操作 | 動作 |
|---|---|
| `{"click": selector}` | 要素をクリックする |
| `{"clickText": text}` | その文字を表示しているボタンかリンクをクリックする |
| `{"fill": selector, "value": text}` | `input`、`textarea`、`editable` に入力する。`input` と `textarea` の値は、[`ui.change`](../stdlib/events.md) と同じように確定する |
| `{"choose": selector, "value": text}` | `select` から、ラベルがその文字の選択肢を選ぶ |
| `{"submit": selector}` | その要素であるフォーム、または要素を含むフォームを送信する |
| `{"key": selector, "value": key}` | 要素の中でキーを押す。`"a"`、`"shift+Enter"` など、[イベントのキー](../stdlib/events.md#keys)と同じ書き方をする。改行など、ブラウザの動作は起きない |
| `{"focus": selector}`、`{"blur": selector}` | 要素にフォーカスを移す、外す |
| `{"hover": selector}` | 要素にポインタを重ねる |
| `{"navigate": path}` | そのパスへ移動する |
| `{"wait": ミリ秒}` | 待つ。60000 まで。[`time`](#environment) があるときは、待たずに時刻を進める |
| `{"dispatch": name, "payload": record}` | `reducer` を直接実行する。`payload` は[イベントの値](../language/reducers.md#payload)で、省略できる |

操作の後は、20 ミリ秒待ちます。`debounce`、`retry`、タイマーの結果を確かめるには、`wait` を使います。

### 実行できない操作 {#refusal}

操作を実行できないと、そのステップは失敗します。

| 原因 | メッセージの例 | 期待する結果として書けるか |
|---|---|---|
| コントロールが `disabled` | `click #save: <button> is disabled, so no user gesture reaches it` | 書ける |
| 入力欄が `readonly` | `fill #name="x": <input> is readonly, so it takes no typing` | 書ける |
| フォームの[検証](../forms/validation.md)に通らない | `submit #form: the form held the submit back — the field bound to email fails its validation` | 書ける |
| 合う要素が無い | `no element matching selector #ad` | 書けない |
| `select` にその選択肢が無い | `no option "Zed" in select #pick` | 書けない |
| 要素の種類が違う | `#box matched <div>, which holds no options to choose` | 書けない |
| その `reducer` がプログラムに無い | `no reducer named "ad" — did you mean "add"?` | 書けない |

期待する結果として書くには、メッセージの一部を `actionErrorIncludes` に書きます。このとき、操作を実行できると、ステップは失敗します。

```json
{
  "do": { "click": "#save" },
  "expect": { "actionErrorIncludes": "is disabled" }
}
```

## 8.8.3 `expect` {#expect}

| キー | 値 | 成功する条件 |
|---|---|---|
| `state` | レコード | [`slot` と `route` がその値](#state)である |
| `emits` | `effect` のリスト | 実行された [`effect`](#emits) が、順番も含めてこのとおりである |
| `domIncludes` | 文字列、または文字列のリスト | ページにすべての文字列が表示されている |
| `domExcludes` | 文字列、または文字列のリスト | ページにどの文字列も表示されていない |
| `noErrors` | `true` | このステップでエラーが起きていない |
| `errorIncludes` | 文字列、または文字列のリスト | どの文字列も、このステップで起きたエラーのどれかに含まれる |
| `actionErrorIncludes` | 文字列、または文字列のリスト | 操作が[実行できず](#refusal)、メッセージにすべての文字列が含まれる |
| `boundaryFired` | `true` か `false` | このステップで [`error-boundary`](../lifecycle/errors.md#error-boundary) がパニックを受け取った（`true`）、受け取らなかった（`false`） |

- `errorIncludes` に書いていないエラーが起きると、`noErrors` の有無に関係なく、ステップは失敗します。
- `reducer` の実行が、何も待たずに 10000 回を超えて続くか、全部で 100000 回を超えると、ステップは失敗し、シナリオはそこで終わります。メッセージには、次に実行するはずだった `reducer` が出ます。回数は、タイマーや、[`after`](#effects) のある結果を待つと 0 に戻ります。
- ページの文字には、[`toast`](../stdlib/effects.md#toast) と [`confirm`](../stdlib/effects.md#confirm) の表示も含みます。

### `state` {#state}

`state` のキーには、`slot` の名前か、`"draft.title"` のようなパスを書きます。[`route`](../routing/routes.md#route) も、`"route.path"` や `"route.params.id"` のように同じ書き方で確かめられます。値は次の形で書きます。

| 型 | JSON |
|---|---|
| `Int` `Float` `Text` `Bool` | JSON の書き方と同じ |
| レコード | オブジェクト。書いたフィールドだけを比べる |
| `List` | 配列 |
| `Map` | オブジェクト |
| `Set` | 要素をキーにして、値を `true` にしたオブジェクト |
| ユニオン、`Option`、`Result` | バリアントの名前を `_tag` に、値を `_0`、`_1`、… に入れたオブジェクト。`{"_tag": "Some", "_0": 3}` など |
| `Bytes` | Base64 の文字列 |

### `emits` {#emits}

`emits` の要素には、`effect` の名前か、名前と入力を持つオブジェクトを書きます。入力は `state` と同じように比べるので、書かなかったフィールドは何でもかまいません。空のリストは、`effect` が 1 つも実行されなかったときに成功します。

```json
{
  "do": { "click": "#save" },
  "expect": {
    "emits": [{ "effect": "save", "input": { "title": "Milk" } }, "toast"],
    "state": { "route.path": "/" }
  }
}
```

- 対象は、プログラムの `effect` と[標準の `effect`](../stdlib/effects.md) です。
- 数えるのは、`emit` ではなく実行です。[`policy`](../language/effects.md#policy) によって実行されなかった `emit` は含みません。[`retry`](../language/effects.md#retry) で送り直したときは、送るたびに 1 つ数えます。
- `do` の無いステップでは、`do` のある直前のステップで実行されたものを確かめます。そのようなステップがまだ無ければ、アプリを開いたときに実行されたものです。

## 8.8.4 `effects` {#effects}

シナリオでは、プログラムの `effect` はアプリの外に届きません。`effects` に、`effect` ごとの結果のリストを書きます。リストは先頭から順に使い、最後の結果は繰り返し使います。`toast` などの[標準の `effect`](../stdlib/effects.md) は、`effects` に書かなければブラウザと同じように動きます。

```json
{
  "effects": {
    "load-user": [
      { "outcome": "err", "value": { "status": 503, "message": "busy", "body": { "_tag": "None" } } },
      { "outcome": "ok", "value": { "id": 1, "name": "Alice" }, "after": 200 }
    ]
  },
  "steps": [{ "do": { "click": "#load" }, "expect": { "domIncludes": "Alice" } }]
}
```

| キー | 値 |
|---|---|
| `outcome` | `"ok"` か `"err"` |
| `value` | [結果かエラー](#value) |
| `after` | 結果が届くまでのミリ秒数。上限は `wait` と同じ。書かなければすぐに届く |
| `items` | `out` が [`Stream`](../http/streams.md) の `effect` が、結果の前に渡すアイテム |

### `value` {#value}

`value` は、`effect` の `out` に書いた型で読みます。サーバーが返す [JSON](../http/json.md#types) をそのまま書けます。[`state`](#state) と同じ形でも書けます。2 つの形が違うのは、次の型です。

| 型 | サーバーが返す形 | `state` の形 |
|---|---|---|
| `Option` | `null` か、キーなし。値があれば、その値 | `{"_tag": "None"}`、`{"_tag": "Some", "_0": 3}` |
| ユニオン | [定義](../http/json.md#union)のとおり。`"Low"`、`{"kind": "Due", "days": 3}` | `{"_tag": "Low"}`、`{"_tag": "Due", "_0": 3}` |
| `Time` | ミリ秒か、ISO 8601 の文字列 | ミリ秒 |
| `Bytes` | — | Base64 の文字列 |

- `_tag` のあるオブジェクトは、`state` の形として読みます。
- `value` が型に合わなければ、実行を始めません。メッセージには、`effect` と位置が出ます。例: `effects.load[0].value does not fit the out= of "load": expected Int at [0].id`
- `HttpError` は、`message` のほかのフィールドを省けます。
- 結果が `Unit` の `effect` では、`value` は要りません。
- `defaultEffect` の `value` は、型の違う `effect` にも使うので、合わなくてもそのまま渡します。

### `items` {#items}

それぞれのアイテムは、`value` と `after` を持つオブジェクトです。`after` は、前のアイテムから数えます。`items` と一緒に `outcome` を書くと、ストリームはそこで終わります。書かなければ、終わりません。

```json
{
  "effects": {
    "ask": [
      {
        "items": [{ "value": { "text": "Ada " } }, { "value": { "text": "Lovelace" }, "after": 200 }],
        "outcome": "ok",
        "after": 200
      }
    ]
  },
  "steps": [
    { "do": { "click": "#ask" }, "expect": { "domIncludes": "Ada" } },
    { "do": { "wait": 500 }, "expect": { "domIncludes": "Ada Lovelace" } }
  ]
}
```

## 8.8.5 時刻・乱数・ID {#environment}

シナリオでは、[`now`、`random()`、`T.fresh()`](../stdlib/functions.md) の値を決められます。

| キー | 値 |
|---|---|
| `time` | アプリを開く時刻。ISO 8601 の文字列で書く。時刻は止まっていて、`wait` だけが進める |
| `random` | `random()` の値を、使う順に並べたリスト。0 以上 1 未満の数 |
| `fresh` | `fresh()` が作る ID を、使う順に並べたリスト |

`time` があると、`wait` は実際には待ちません。タイマー、`debounce`、`throttle`、`retry` の待ち時間、`toast` の `duration`、`after` は、時刻の順に期限が来ます。

```json
{
  "time": "2026-03-07T09:00:00Z",
  "steps": [
    { "expect": { "domIncludes": "あと 3 日" } },
    { "do": { "wait": 60000 }, "expect": { "state": { "times-polled": 1 } } },
    { "do": { "wait": 259200000 }, "expect": { "domIncludes": "期限切れ" } }
  ]
}
```

`on=timer(60s)` の `reducer` と、2026-03-10 の期限を持つアプリの例です。2 番目のステップは 1 分後にタイマーがしたことを、3 番目のステップは 3 日後の表示を確かめます。

- 1 回の `wait` は 2147483647 ミリ秒（約 24 日）までです。それより長く進めるには、何回かに分けます。
- `random()` や `fresh()` の呼び出しがリストの値より多いと、そのステップは失敗します。

## 8.8.6 `kumiki run` {#run}

`kumiki run` は、プログラムとシナリオのファイルを受け取り、ステップごとの結果を出力します。

```sh
kumiki run app.kumiki app.scenario.json
```

出力は次のとおりです。

```
[ok] step 0: fill #draft="牛乳"
[FAIL] step 1 (追加): click #add
    assert: DOM should include "牛乳"

scenario FAILED
```

| 行 | 意味 |
|---|---|
| `action failed` | 操作を[実行できなかった](#refusal) |
| `error` | アプリでエラーが起きた |
| `assert` | `expect` を満たさなかった |

失敗したステップがあると、終了コードは 1 です。アプリの終了中に起きたエラーは、最後に `dispose` という名前のステップで表示します。

| オプション | 意味 |
|---|---|
| `--episode-log <file>` | 実行した内容を、[エピソードログ](../runtime/episodes.md)としてファイルの末尾に追加する |

[MCP サーバー](../tools/mcp.md)の `kumiki_run_scenario` は、ステップごとに、値が変わった `slot` と発行した `effect` も返します。[`volatile`](../language/slots.md#modifiers) の `slot` は含みません。
