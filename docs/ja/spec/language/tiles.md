# 1.7 `tile` レイヤ {#tile}

`tile` は、画面の部品を定義します。[組み込みの要素](../stdlib/elements.md)と、ほかの `tile` を組み合わせて作ります。

```kumiki fragment
slot count : Int = 0

tile Title   = heading("カウンター", level=1)
tile AddBtn  = button(text="+1")
tile Counter = column(Title, text(count.show), AddBtn) {gap: "sm"}
```

この例は、見出しの `Title`、ボタンの `AddBtn`、それらを縦に並べた `Counter` を定義しています。

`tile` は `slot` を読んで表示を決めます。読んだ `slot` の値が変わると、表示も自動で変わります。`slot` への書き込みと `effect` の発行はできません。

## 1.7.1 構文 {#syntax}

`tile` の書式は次のとおりです（[記法](./program.md#notation)）。

```ebnf
tile-def     ::= 'tile' identifier tile-clause* '=' tile-expr
tile-clause  ::= 'in' '=' type-expr
               | 'error-boundary' '=' identifier
               | 'sub-routes' '=' route-map
               | 'scroll-restoration' '=' ('true' | 'false')

tile-expr    ::= tile-call | when-expr | if-expr | for-expr | match-expr | '()'
tile-call    ::= identifier ('(' (arg (',' arg)*)? ')')? ('{' prop (',' prop)* '}')?
arg          ::= tile-expr | expr | identifier '=' expr
prop         ::= name ':' expr

when-expr    ::= 'when' '(' expr ',' tile-expr ')'
if-expr      ::= 'if' expr 'then' tile-expr 'else' tile-expr
for-expr     ::= 'for' identifier 'in' expr tile-expr
match-expr   ::= 'match' expr 'with' ('|' pattern '->' tile-expr)+
```

| 項目 | 必須 | 意味 |
|---|---|---|
| `in` | 任意 | 受け取る値の型（[値を受け取る](#input)） |
| `error-boundary` | 任意 | 表示中にパニックが起きたとき、代わりに表示する `tile`（[エラーの範囲](../lifecycle/errors.md#error-boundary)） |
| `sub-routes` | 任意 | ページの一部を切り替えるルート（[入れ子のルート](../routing/nested.md)） |
| `scroll-restoration` | 任意 | `false` にすると、このページに入ったときにスクロール位置を変えない（[スクロール位置](../routing/navigation.md#scroll)） |

項目の順序は自由です。同じ項目を 2 回書くと [E0008](../errors/program.md#e0008) です。

## 1.7.2 要素と `tile` の呼び出し {#call}

要素と `tile` は、名前の後に括弧を付けて呼び出します。括弧の中と `{ }` の中に、次の 3 種類のものを書きます。

| 書き方 | 種類 | 例 |
|---|---|---|
| 括弧の中に、名前を付けずに書く | 中身。並べる `tile`、表示する値、`in` の値 | `column(Title, AddBtn)`、`text("こんにちは")`、`TodoRow(id)` |
| 括弧の中に、`名前=値` と書く | [props](#props) | `button(text="保存", disabled=busy)` |
| `{ }` の中に、`名前: 値` と書く | [props](#props) | `{gap: "md", aria-label: "一覧"}` |

中身に書けるものは、呼び出す相手で決まります。

| 呼び出す相手 | 中身 | 違うものを書いたとき |
|---|---|---|
| 入れ物の要素（`column`、`row`、`card` など） | `tile` をいくつでも | 値は [E0128](../errors/tiles.md#e0128) |
| 内容を表示する要素（`text`、`heading`、`link` など） | 値を 1 つ | `tile` は [E0236](../errors/tiles.md#e0236)、2 つ目の値は [E0129](../errors/tiles.md#e0129) |
| そのほかの要素（`button`、`input`、`image` など） | 書けない | [E0129](../errors/tiles.md#e0129) |
| `in` がある `tile` | `in` の型の値を 1 つ | [E0201](../errors/types.md#e0201)、数が違うと [E0213](../errors/expressions.md#e0213) |
| `in` が無い `tile` | 書けない | [E0213](../errors/expressions.md#e0213) |

どの要素がどれに当たるかは、[組み込みの要素](../stdlib/elements.md)の表で示します。

括弧の中に何も書かないときは、括弧を省略できます。`AddBtn` と `AddBtn()` は同じです。

`tile` は、自分自身を表示できません。ほかの `tile` を通して自分に戻る場合も同じです（[E0005](../errors/tiles.md#e0005)）。

## 1.7.3 props {#props}

props は、要素の見た目・動作・データを指定する、名前付きの値です。`名前=値` と `{名前: 値}` のどちらに書いても意味は同じです。両方に書くと `{ }` の値になります。

| 種類 | 例 | 定義 |
|---|---|---|
| 要素の機能 | `text`、`disabled`、`bind`、`placeholder` | [要素の props](../stdlib/props.md) |
| 見た目 | `gap`、`pad`、`bg`、`variant` | [スタイルの props](../style/props.md) |
| 読み上げと HTML 属性 | `aria-label`、`role`、`data-testid` | [要素の props](../stdlib/props.md#html) |
| [イベントハンドラ](#handlers) | `onClick`、`onChange` | [UI イベント](../stdlib/events.md) |
| データ | `todoId` | イベントの値として [`reducer` に渡る](./reducers.md#payload) |
| 一覧の中での区別 | `key` | [`key`](../runtime/rendering.md#key) |

要素が使わない名前で、どの `reducer` も読まない props には、警告 [W0222](../errors/tiles.md#w0222) が出ます。

自分で定義した `tile` を呼び出すときに書いた props は、その `tile` が表示する一番外側の要素に付きます。同じ名前の props がすでにあると、呼び出し側の値になります。

```kumiki fragment
tile Tag     = box(text("新着")) {pad: "sm", bg: "surface"}
tile TagList = row(Tag, Tag {bg: "primary"})
```

2 つ目の `Tag` は、`pad` が `"sm"`、`bg` が `"primary"` です。ただし、要素が表示する内容（`button` の `text` や、`input` の `placeholder` など）は、呼び出し側からは変えられません。

## 1.7.4 イベントハンドラ {#handlers}

`on` で始まる props には、`reducer` の名前を書きます。`reducer` の `on=` のイベントとは別に、その要素のイベントでも `reducer` を実行します。

```kumiki fragment
slot picked : Int = 0

tile PickBtn  = button(text="選ぶ")
tile Picker   = column(
                  button(text="1", onClick=pick) {value: 1},
                  button(text="2", onClick=pick) {value: 2},
                  PickBtn {value: 3})

reducer pick on=ui.click(PickBtn) do= picked := $event.value
```

- 書けるのは `reducer` の名前だけです。関数や文は書けません。名前が無いと [E0102](../errors/reducers.md#e0102) です。
- 同じイベントを受け取る `reducer` が複数あるときは、すべて 1 回ずつ、[書いた順](./reducers.md#order)に実行します。
- その要素が起こさないイベントのハンドラには、警告 [W0213](../errors/tiles.md#w0213) が出ます。

## 1.7.5 値を受け取る {#input}

`in=` を付けた `tile` は、値を 1 つ受け取ります。中では `$1` と書いて読みます。

```kumiki fragment
type Todo = {text: Text, done: Bool}

slot todos : Map(Text, Todo) = {"a": {text: "牛乳を買う", done: false}}

tile TodoRow in=Text = row(
                         check(value=todos[$1].done),
                         text(todos[$1].text))

tile TodoList = column(for id in todos.keys TodoRow(id) {key: id})
```

- 複数の値を渡すときは、レコード型にします。`tile Cell in={row: Int, col: Int} = text($1.row.show)` は、`Cell({row: 1, col: 2})` と呼び出します。
- `in` の無い `tile` で `$1` を使うと [E0103](../errors/expressions.md#e0103) です。

## 1.7.6 条件と繰り返し {#control}

`tile` を書ける場所には、次の式も書けます。

| 式 | 表示するもの |
|---|---|
| `when(条件, tile)` | 条件が `true` のときだけ `tile` |
| `if 条件 then tile else tile` | 条件に合うほう。`else` は省略できない |
| `for x in xs tile` | `List` の要素ごとに `tile`（`List` でないと [E0218](../errors/expressions.md#e0218)） |
| `match 値 with \| パターン -> tile` | [パターン](./expressions.md#patterns)に合う分岐の `tile`。合う分岐が無いときは何も表示しない（[W0232](../errors/expressions.md#w0232)） |
| `()` | 何も表示しない |

```kumiki fragment
type State = Loading | Loaded(List(Text)) | Failed(Text)

slot state : State = Loading

tile Names = column(
               match state with
                 | Loading       -> spinner()
                 | Loaded(names) -> column(for name in names text(name))
                 | Failed(why)   -> text(why) {color: "danger"},
               when(state == Loading, text("少しお待ちください")))
```

- `Map` は `keys`、`values`、`entries`、`Set` は `to-list` で `List` にして繰り返します。
- 並べ替えや削除をする一覧では、`{key: 値}` で各行を区別します。区別すると、行が動いても入力中の文字やフォーカスが保たれます（[`key`](../runtime/rendering.md#key)）。
- 値を書く場所（`text(…)` の中や `名前=値`）の `if` と `match` は、[値の式](./expressions.md)です。`text(if busy then "保存中" else "保存")` のように書きます。`when` と `for` は値の式にはなりません。
