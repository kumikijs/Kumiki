# 8.5 `episode-test` {#episode-test}

`episode-test` は、[エピソードログ](../runtime/episodes.md)に記録した操作をもう一度実行し、同じ結果になることを確かめます。本番で起きた不具合を、テストとして残せます。

```kumiki fragment
slot count : Int = 0

effect save
    cap         = storage.write
    in          = Int
    out         = Result(Unit, Text)
    map-request = {key: "count", value: $1}

tile AddBtn = button(text="+1")

reducer add
    on=ui.click(AddBtn)
    do= count := count + 1
        emit save(count)

test report-of-may-21 =
    episode-test
        load   = "fixtures/report-2026-05-21.jsonl"
        mocks  = {save: from-log}
        expect = {slots-equal: from-log, no-panics: true}
```

`slot` を初期値にしてから、ログのエピソードを先頭から 1 つずつ、最後まで実行します。

## 8.5.1 構文 {#syntax}

`episode-test` の書式は次のとおりです（[記法](../language/program.md#notation)）。

```ebnf
episode-test ::= 'episode-test'
                 'load'   '=' text-literal
                 'mocks'  '=' '{' (identifier ':' policy (',' identifier ':' policy)*)? '}'
                 'expect' '=' '{' (expect-part (',' expect-part)*)? '}'

policy       ::= 'from-log' | 'ignore' | 'ok' '(' expr ')' | 'err' '(' expr ')'
expect-part  ::= 'slots-equal' ':' (record | 'from-log')
               | 'no-panics' ':' 'true'
               | 'no-errors' ':' 'true'
```

| 節 | 値 |
|---|---|
| `load` | ログのパス。プログラムのあるフォルダからの相対パスで書く |
| `mocks` | [`effect` ごとの結果](#mocks) |
| `expect` | [確かめること](#expect) |

ログは [`kumiki run --episode-log`](./scenarios.md#run) で作れます。

## 8.5.2 `mocks` {#mocks}

| 書き方 | `effect` の結果 |
|---|---|
| `from-log` | ログに記録した結果 |
| `ignore` | 結果なし。結果を受け取る `reducer` は実行しない |
| `ok(値)`、`err(エラー)` | 毎回、書いたとおりの結果 |

- 書かなかった `effect` は、`ignore` と同じです。
- `effect` でない名前は [E0104](../errors/effects.md#e0104)、ほかの値は [E0712](../errors/tests.md#e0712) です。

## 8.5.3 `expect` {#expect}

| キー | 成功する条件 |
|---|---|
| `slots-equal: from-log` | どの `slot` も、ログに記録した最後の値で終わる。ログで一度も書き込まなかった `slot` は、初期値で終わる |
| `slots-equal: {name: 値}` | 書いた `slot` が、その値で終わる |
| `no-panics: true` | [パニック](../lifecycle/errors.md#panic)が起きない |
| `no-errors: true` | 失敗した `effect` の `.err` を、必ずどれかの `reducer` が受け取る |

- [`volatile`](../language/slots.md#modifiers) の `slot` はログに記録しないため、`from-log` では比べません。
- `no-panics` と `no-errors` に `true` 以外を書くと [E0718](../errors/tests.md#e0718) です。
- `{}` のように何も確かめない `expect` には、警告 [W0221](../errors/tests.md#w0221) が出ます。

## 8.5.4 実行できないログ {#unreplayable}

ログがプログラムと合わないときは、`expect` の内容に関係なく失敗します。ログを記録し直してください。

| `diff at` | 原因 |
|---|---|
| `load` | ログにエピソードが 1 つもない |
| `episodes` | ログにある `reducer` や `slot` が、プログラムに無い |
| `episodes` | `reducer` が受け取る結果が、ログに無い |
| `episodes` | `reducer` の実行が 10000 回を超えて続いた |
| `mocks` | `from-log` の `effect` を、ログより多く発行したか、違う値で発行した |
