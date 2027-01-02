# 8.3 `property-test` {#property-test}

`property-test` は、自動で作ったたくさんの値に対して、条件が `true` になることを確かめます。

```kumiki fragment
slot tags : Set(Text) = []

tile TagBtn in=Text = button(text=$1) {tag: $1}

reducer toggle
    on=ui.click(TagBtn)
    do= tags := if tags.has($event.tag) then tags.remove($event.tag) else tags.add($event.tag)

test toggle-twice-changes-nothing =
    property-test
        for-all   = {start: Set(Text), tag: Text}
        given     = {slots: {tags: start}, event: {type: ui.click, target: TagBtn, tag: tag}}
        invariant = run-reducer(toggle).run-reducer(toggle).slots.tags == start
```

このテストは、タグの集合とタグの組を 100 通り作り、`toggle` を 2 回実行すると `tags` が元に戻ることを確かめます。

## 8.3.1 構文 {#syntax}

`property-test` の書式は次のとおりです（[記法](../language/program.md#notation)）。

```ebnf
property-test ::= 'property-test'
                  'for-all'   '=' '{' identifier ':' type-expr (',' identifier ':' type-expr)* '}'
                  'given'     '=' '{' (given-part (',' given-part)*)? '}'
                  'invariant' '=' expr
                  (('count' '=' int-literal) | ('shrink' '=' bool-literal))*

given-part    ::= 'slots' ':' record | 'event' ':' event
                | 'running' ':' '[' (running (',' running)*)? ']'
                | 'time' ':' expr | 'random' ':' expr | 'fresh' ':' expr
running       ::= identifier ('(' expr? ')')?
```

| 節 | 必須 | 意味 |
|---|---|---|
| `for-all` | 必須 | 作る値の名前と[型](#generate)。この名前は `given` と `invariant` で使える |
| `given` | 必須 | 実行前の [`slot` の値](./tests.md#slots)、[実行中のリクエスト](./tests.md#running)、[イベント](./tests.md#event)、[`now`、`random()`、`fresh()` の値](./tests.md#environment) |
| `invariant` | 必須 | 確かめる条件。`Bool` の式を書く（[E0201](../errors/types.md#e0201)） |
| `count` | 任意 | 試す回数。1 以上の整数で、省略すると 100 |
| `shrink` | 任意 | 条件を満たさないとき、[より小さい値](#failure)を探すか。省略すると `true` |

## 8.3.2 `run-reducer` {#run-reducer}

`run-reducer(name)` は、`given` のイベントで `reducer` を実行し、実行後の状態を返します。書けるのは `invariant` の中だけです（[E0116](../errors/expressions.md#e0116)）。

| 書き方 | 値 |
|---|---|
| `run-reducer(add).slots.count` | `add` を 1 回実行した後の `count` |
| `run-reducer(add).run-reducer(add).slots.count` | `add` を 2 回実行した後の `count` |
| `count` | 実行前の `count` |

- 発行した `effect` は実行しません。
- 存在しない `reducer` は [E0102](../errors/reducers.md#e0102) です。
- `.run-reducer(…)` の前に書けるのは、状態だけです（[E0201](../errors/types.md#e0201)）。

## 8.3.3 作られる値 {#generate}

どのような値を作るかは、型で決まります。

| 型 | 作られる値 |
|---|---|
| `Int`、`Float` | -1000 から 1000 まで |
| `Text` | 英数字と空白の 0 文字から 50 文字まで |
| `Bytes` | 0 バイトから 50 バイトまで |
| `Bool` | `true` か `false` |
| `Option(T)`、`Result(T, E)` | 2 つのうちどちらか。割合は半々 |
| `List(T)`、`Set(T)`、`Map(K, V)` | 0 件から 10 件まで |
| レコード、タプル | 要素ごとに作った値 |
| ユニオン | バリアントのどれか |
| [条件](../language/types.md#refinement)の付いた型 | 条件を満たす値だけ。`regex` だけは考慮しない |
| 自分自身を参照する型 | 深さに上限のある値 |

- `File` や `EffectId` など、値を作れない型は [E0715](../errors/tests.md#e0715) です。
- 作られる値は、テストの名前で決まります。何度実行しても同じ値です。

## 8.3.4 失敗したとき {#failure}

次のどれかが起きると、そこでテストは失敗します。

| 起きたこと | `actual` の行の末尾 |
|---|---|
| `invariant` が `false` になった | なし |
| `slot` の[条件](../language/types.md#refinement)を満たさない値を書き込んだ | `— reducer "add" was rejected: slot "count" cannot hold 4 (between(0, 3))` |
| [パニック](../lifecycle/errors.md#panic)が起きた | `— panicked: count too big` |

結果には、失敗したときの値を表示します。より小さい数、より短い文字列、件数の少ないコレクションでも試し、同じ理由で失敗する値のうち、見つかった中で最も小さいものを表示します。

```
FAIL  never-past-three (3 cases, 1ms)
  expected: invariant holds for all generated inputs
  actual:   counterexample (case 3/100): {"n":3}
  diff at:  (property)
```
