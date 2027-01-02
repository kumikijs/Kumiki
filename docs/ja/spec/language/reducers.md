# 1.6 `reducer` レイヤ {#reducer}

`reducer` は、イベントが起きたときの処理を定義します。`slot` の書き換えと `effect` の発行ができるのは `reducer` だけです。

```kumiki fragment
slot count : Int = 0

tile AddBtn = button(text="+1")

reducer add
    on=ui.click(AddBtn)
    do= count := count + 1
```

この例は、`AddBtn` が押されるたびに `count` を 1 増やします。

## 1.6.1 構文 {#syntax}

`reducer` の書式は次のとおりです（[記法](./program.md#notation)）。

```ebnf
reducer-def ::= 'reducer' identifier 'on' '=' trigger 'do' '=' statements

trigger     ::= 'ui' '.' ui-event '(' selector ')'
              | 'ui' '.' 'key' '(' selector (',' text-literal)+ ')'
              | identifier '.' ('item' | 'ok' | 'err') '(' (bind (',' bind)*)? ')'
              | 'confirm' '.' 'answer' ('(' bind? ')')?
              | 'timer' '(' duration (',' 'name' '=' identifier)? ')'
              | 'app' '.' app-event
              | 'app' '.' http-event ('(' bind (',' bind)* ')')?
              | 'tile' '.' ('mount' | 'unmount') '(' identifier ')'
              | 'route' '.' ('enter' | 'leave' | 'error') '(' text-literal ')'
ui-event    ::= 'click' | 'submit' | 'change' | 'input' | 'focus' | 'blur' | 'key' | 'hover'
app-event   ::= 'start' | 'stop' | 'error' | 'visible' | 'hidden' | 'online' | 'offline'
http-event  ::= 'http-401' | 'http-403' | 'http-5xx'
selector    ::= identifier ('#' identifier)? | '_'
bind        ::= '$'? identifier | '_'

statements  ::= statement (';'? statement)* ';'?
statement   ::= path ':=' expr
              | 'emit' identifier ('.' 'refetch')? '(' expr? ')'
              | 'let' identifier '=' expr
              | 'if' expr 'then' body ('else' body)?
              | 'match' expr 'with' ('|' pattern '->' body)+
              | 'for' identifier 'in' expr body
              | 'stop-timer' '(' identifier ')'
              | 'panic' '(' expr ')'
              | '{' statements? '}'
              | '(' ')'
body        ::= '{' statements? '}' | statements
path        ::= identifier ('.' name | '[' expr ']')*
```

| 項目 | 必須 | 意味 |
|---|---|---|
| `on` | 必須 | 処理を始めるイベント（[イベント](#triggers)） |
| `do` | 必須 | 実行する文の並び（[文](#statements)） |

## 1.6.2 イベント {#triggers}

`on=` には、次のイベントを 1 つ書きます。

| 書き方 | 起きるとき | 定義 |
|---|---|---|
| `ui.click(Tile)` など | ユーザーが `tile` を操作した | [UI イベント](../stdlib/events.md) |
| `ui.key(Tile, "Enter")` | ユーザーが `tile` の中でそのキーを押した | [キーの指定](../stdlib/events.md#keys) |
| `名前.ok(…)`、`名前.err(…)` | `effect` が成功した、失敗した | [`effect` の結果](./effects.md#result) |
| `名前.item(…)` | `effect` の結果の一部が届いた | [分割して届く結果](../http/streams.md) |
| `confirm.answer(…)` | この `reducer` を指定したダイアログに、ユーザーが答えた | [`confirm`](../stdlib/effects.md#confirm) |
| `timer(5s)` | 指定の時間がたつたび | [タイマー](../lifecycle/events.md#timer) |
| `app.start` など | アプリの起動、終了、エラー、接続の変化 | [アプリのイベント](../lifecycle/events.md#app) |
| `tile.mount(Tile)`、`tile.unmount(Tile)` | `tile` が画面に現れた、画面から消えた | [表示のイベント](../lifecycle/events.md#tile) |
| `route.enter("/path")` など | ページに入った、離れた、表示に失敗した | [ルートのイベント](../routing/events.md) |

同じイベントを、複数の `reducer` が受け取れます。[書いた順](#order)にすべて実行します。

### セレクタ {#selectors}

`ui.*` のイベントには、対象の `tile` を指定します。

| 書き方 | 対象 |
|---|---|
| `ui.click(SaveBtn)` | `SaveBtn` の中で起きたクリック |
| `ui.click(Toolbar#save)` | `Toolbar` の中の、`id` が `save` の要素で起きたクリック |
| `ui.click(_)` | なし。[イベントハンドラ](./tiles.md#handlers)からだけ実行する `reducer` に書く |

- 指定できるのは、プログラムで定義した `tile` の名前だけです。`button` や `form` などの[組み込みの要素](../stdlib/elements.md)を指定するには、`tile SaveBtn = button(text="保存")` のように `tile` を定義します。
- 定義していない名前は [E0211](../errors/reducers.md#e0211) です。
- 入れ物の `tile` を指定すると、その中の要素で起きたイベントをすべて受け取ります。要素が別の `tile` として定義されていても同じです。
- イベントを起こす要素が `tile` の中に 1 つも無いときは、警告 [W0212](../errors/reducers.md#w0212) が出ます。

## 1.6.3 イベントの値 {#payload}

イベントは値を持ちます。`do` の中では、次の名前で読みます。

| イベント | 読める名前 | 値 |
|---|---|---|
| `ui.*` | `$event`、`$el` | イベントと要素の値を合わせたレコード（[UI イベントの値](../stdlib/events.md#payload)）。2 つの名前は同じ値を指す |
| `名前.item(…)`、`名前.ok(…)`、`名前.err(…)` | 括弧の中に書いた名前 | 1 つ目はアイテムか、結果か、エラー、2 つ目は `emit` で渡した値 |
| `confirm.answer(…)` | 括弧の中に書いた名前 | `confirm` に渡した `value` |
| `app.error` | `$event` | [`PanicInfo`](../lifecycle/errors.md#app-error) |
| `route.enter`、`route.leave` | `$route` | [`Route`](../routing/routes.md#route) |
| `route.error` | `$event`、`$route` | [`RouteErrorInfo`](../lifecycle/errors.md#route-error) と `Route` |
| そのほか | なし | — |

次の例は、削除ボタンに付けた `todoId` を `$event` から読みます。

```kumiki fragment
slot todos : Map(Text, Text) = {}

tile DeleteBtn in=Text = button(text="削除") {todoId: $1}

reducer delete
    on=ui.click(DeleteBtn)
    do= todos := todos.remove($event.todoId)
```

イベントが持たない名前を読むと、`$event` と `$el` は [E0245](../errors/reducers.md#e0245)、`$route` は [E0119](../errors/routes.md#e0119) です。

`名前.ok(…)` や `confirm.answer(…)` の括弧の中の名前には、次の規則があります。

- 小文字か `$` で始めます（大文字は [E0130](../errors/expressions.md#e0130)）。
- 読まない値は `_` と書きます。後ろの名前は省略できます。
- 同じ名前は 2 回書けません（[E0123](../errors/reducers.md#e0123)）。
- `$el`、`$event`、`$route` は書けません（[E0121](../errors/reducers.md#e0121)）。

## 1.6.4 文 {#statements}

文は、上から順に実行します。文の区切りは改行か `;` です。

| 文 | 意味 |
|---|---|
| `count := count + 1` | `slot` に値を書く（[代入](#assignment)） |
| `emit save(todo)` | `effect` を発行する（[`emit`](#emit)） |
| `let id = TodoId.fresh()` | 値に名前を付ける。以降の文で読める |
| `if c then … else …` | 条件で分ける。`else` は省略できる |
| `match v with \| A(x) -> … \| B -> …` | バリアントで分ける。合う分岐が無いときは何もしない（[W0232](../errors/expressions.md#w0232)） |
| `for id in ids { … }` | `List` の要素ごとに繰り返す（`List` でないと [E0218](../errors/expressions.md#e0218)） |
| `stop-timer(tick)` | 名前を付けた[タイマー](../lifecycle/events.md#timer)を止める |
| `panic("…")` | [パニック](../lifecycle/errors.md#panic)を起こす |
| `{ … }` | 中の文を実行する。`let` の名前は `}` まで使える |
| `()` | 何もしない |

`then`、`else`、`->`、`for` の後に文を 2 つ以上書くときは、`{ }` で囲みます。

```kumiki fragment
type Todo = {text: Text, done: Bool}

slot draft : Text       = ""
slot todos : List(Todo) = []
slot error : Option(Text) = None

tile AddBtn = button(text="追加")

reducer add
    on=ui.click(AddBtn)
    do= let text = draft.trim
        if text == "" then error := Some("入力してください")
        else {
          todos := todos.push({text: text, done: false})
          draft := ""
          error := None
        }
```

`{ }` を省略すると、`else`、次の `|`、外側の `}` か、`reducer` の終わりまでのすべての文が、字下げに関係なく、その分岐の文になります。字下げの見た目と意味が違う所には、[W0239](../errors/reducers.md#w0239) の警告が出ます。

## 1.6.5 代入 {#assignment}

`:=` の左辺には、`slot` の名前か、そこからたどったパスを書きます。パスを書くと、その部分だけが新しい値になります。

| パス | 書き換える場所 | 場所が無いとき |
|---|---|---|
| `draft` | `slot` の全体 | — |
| `user.name` | レコードのフィールド | — |
| `todos[id]` | `Map` のキー `id` の値 | 追加する |
| `todos[id].done` | `Map` のキー `id` の値のフィールド | 何もしない |
| `items[0]`、`items[0].done` | `List` の 0 から数えた位置の要素 | [パニック](../lifecycle/errors.md#panic)になる |
| `editor.get`、`editor.get.title` | `Option` の `Some`、`Result` の `Ok` の中の値 | 何もしない |

- 右辺の型は、書き換える場所の型に[代入できる型](./types.md#assignability)でなければなりません（[E0201](../errors/types.md#e0201)）。
- `slot` でない名前には書けません（[E0103](../errors/expressions.md#e0103)）。`let` の名前や、`match` で取り出した名前にも書けません。
- メソッドや `Set` の要素、文字列の文字など、場所ではないものには書けません（[E0602](../errors/reducers.md#e0602)）。`Set` は `tags := tags.add("a")` のように全体を書き換えます。

### 同じ場所への代入は 1 回 {#single-write}

1 つの `reducer` の中で、同じパスに書けるのは 1 回だけです（[E0601](../errors/reducers.md#e0601)）。

| 例 | 可否 |
|---|---|
| `x := 1` の後に `x := 2` | 書けない |
| `if c then x := 1 else x := 2` | 書ける。実行されるのはどちらか一方だけ |
| `m[id].name := n` と `m[id].age := a` | 書ける。フィールドが違う |
| `m["a"] := 1` と `m["b"] := 2` | 書けない。添字の値は区別しない |
| `for id in ids { m[id] := 1 }` | 書ける |

### 書いた値を読む {#read-after-write}

代入の後の文でその `slot` を読むと、書いた後の値になります。次の例では、`total` は新しい `count` の 2 倍です。

```kumiki fragment
slot count : Int = 0
slot total : Int = 0

tile AddBtn = button(text="+1")

reducer add
    on=ui.click(AddBtn)
    do= count := count + 1
        total := count * 2
```

## 1.6.6 `emit` {#emit}

`emit` は `effect` を発行します。引数は、`effect` の `in` の値です。

- `in=Unit` の `effect` は、`emit logout()` のように引数なしで発行します。引数の数が合わないと [E0213](../errors/expressions.md#e0213)、型が合わないと [E0202](../errors/types.md#e0202) です。
- 発行した `effect` は、`reducer` の実行が終わり、変更が確定してから始まります。結果は、別のイベントとして届きます。
- `emit load-user.refetch(1)` は、[`policy=share`](./effects.md#share) が省くリクエストも送ります。
- `emit` は式としても書けます。値は、始めたリクエストを表す [`EffectId`](./effects.md#cancel) です。

## 1.6.7 変更の確定 {#commit}

`reducer` の変更は、最後の文まで実行してから、まとめて確定します。次のどちらかが起きると、その `reducer` の代入、`emit`、`stop-timer` はすべて取り消されます。

- 実行中に[パニック](../lifecycle/errors.md#panic)が起きた。[`app.error`](../lifecycle/errors.md#app-error) のイベントが起きます。
- `slot` に書いた値が、型の[条件](./types.md#refinement)を満たさない。理由が `console.error` に出ます。

ただし、`slot` の初期値と同じ値は、条件を満たさなくても書けます。レコードのフィールドなども、初期値の同じ場所の値と比べます。`slot name : Text where nonempty = ""` は、`name := ""` で未入力の状態に戻せます。

範囲を超えうる代入は、`if` で避けます。

```kumiki fragment
slot volume : Int where between(0, 11) = 5

tile UpBtn = button(text="+")

reducer up
    on=ui.click(UpBtn)
    do= if volume < 11 then volume := volume + 1
```

## 1.6.8 実行の順序 {#order}

- 1 つのイベントを複数の `reducer` が受け取るときは、ソースに書いた順に実行します。後の `reducer` は、前の `reducer` が確定した値を読みます。
- 前の `reducer` の変更が取り消されても、後の `reducer` は実行します。
- 画面は、`reducer` の変更が確定するたびに更新されます。

## 1.6.9 名前の範囲 {#scope}

`let`、`for`、`match` で付けた名前は、それを書いた `do` や `{ }`、分岐の中だけで読めます。

- 外側と同じ名前を付けると、内側では内側の値になります。内側を出ると、外側の値に戻ります。
- `let n = n + 1` の右辺の `n` は、外側の `n` です。
- `slot` と同じ名前を付けても、`:=` は `slot` に書きます。
