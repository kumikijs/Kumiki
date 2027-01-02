# 1.4 `slot` レイヤ {#slot}

`slot` は、アプリの状態を持つ変数です。どの定義からも名前で読めるグローバル変数で、書き換えられるのは [`reducer`](./reducers.md) だけです。

```kumiki fragment
type Filter = All | Active | Done

slot filter   : Filter            = All
slot titles   : List(Text)        = []
slot selected : Option(Int)       = None
slot password : Text     volatile = ""
```

## 1.4.1 構文 {#syntax}

`slot` の書式は次のとおりです（[記法](./program.md#notation)）。

```ebnf
slot-def ::= 'slot' identifier ':' type-expr modifier? '=' expr
modifier ::= 'transient' | 'volatile'
```

| 部分 | 必須 | 意味 |
|---|---|---|
| `: type-expr` | 必須 | 値の[型](./types.md) |
| `modifier` | 任意 | 値の残し方（[修飾子](#modifiers)） |
| `= expr` | 必須 | 初期値（[初期値](#initial)） |

## 1.4.2 修飾子 {#modifiers}

修飾子は、値をどこに残すかを決めます。書けるのは 1 つまでです。

| 修飾子 | 開発サーバーの[ホットリロード](../runtime/dev.md#hot-reload)で | [エピソードログ](../runtime/episodes.md)に | [サーバーが描画したページ](../runtime/ssr.md)に |
|---|---|---|---|
| なし | 値を引き継ぐ | 記録する | 含める |
| `transient` | 初期値に戻す | 記録する | 含める |
| `volatile` | 初期値に戻す | 記録しない | 含めない |

パスワードやトークンなど、記録に残したくない値には `volatile` を付けます。

修飾子は、ブラウザへの保存には関係しません。ページを閉じても値を残すには、[保存の `effect`](../http/storage.md) を使います。

## 1.4.3 初期値 {#initial}

初期値は、アプリの起動時に 1 回だけ計算します。

- リテラル、`fn` の呼び出し、`now`、`TodoId.fresh()` などの式を書けます。
- ほかの `slot` は読めません（[E0304](../errors/reducers.md#e0304)）。ほかの `slot` から決まる値は、`slot` に持たず、使う場所で `fn` を呼んで計算します。
- [`effect` が実行中かどうか](./effects.md#running)は調べられません（[E0304](../errors/reducers.md#e0304)）。
- `effect` は発行できません（[E0305](../errors/expressions.md#e0305)）。起動時に読み込む値は、[`app` の `init`](./app.md#init) で発行し、結果を `reducer` で書き込みます。
- 型の[条件](./types.md#refinement)は検査しません。
- 計算中に[パニック](../lifecycle/errors.md#panic)が起きると、アプリは起動しません。
