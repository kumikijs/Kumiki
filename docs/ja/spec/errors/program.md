# 11.2 プログラムと定義 {#program}

プログラムの形と、定義全体に関するエラーです。

## E0000 `parse-error` {#e0000}

プログラムが構文に従っていません。メッセージには、その位置に書くべきものが示されます。

このエラーは、構文エラーのある定義 1 つにつき 1 つ、最初に誤っている場所に出ます。ほかの定義は検査されます。その定義の名前への参照のように、構文エラーのせいで誤りに見えるだけかもしれないものは、構文エラーが直るまで報告されません。

```kumiki invalid E0000
slot count Int = 0
```

ほかの言語での書き方には、代わりに書くものが示されます。

| 書いたもの | Kumiki での書き方 |
|---|---|
| `// note` | `# note` |
| `record {…}` `List<Task>` `Task[]` | `{…}` `List(Task)` `List(Task)` |
| `where min-length(8)` | `where len-gt(7)` |
| `tile Row(task: Task) = …` | `tile Row in=Task = …` |
| `n = 1, done = true` | `n := 1; done := true` |
| `if (c) {…}` | `if c then …` |
| `c ? a : b` | `if c then a else b` |
| `a and b`, `a or b` | `a && b`, `a \|\| b` |
| `.map(t => t.title)` | `.map($1.title)` |
| `{...task, done: true}` | `task.copy(done=true)` |

**直し方**: 示された位置の記述を直します。閉じる引用符が足りない文字列をメッセージが示すときは、先にその文字列を見ます。`"` が 1 つ足りないと、エラーはずっと後ろに出ます。それぞれの定義の構文は、仕様の各ページに EBNF で書いてあります。EBNF の読み方は[表記](../language/program.md#notation)にあります。

## E0002 `duplicate-timer-name` {#e0002}

2 つの `timer` に、同じ `name=` が付いています。

```kumiki invalid E0002
slot a : Int = 0
slot b : Int = 0

reducer tick-a on=timer(1s, name=clock) do= a := a + 1
reducer tick-b on=timer(5s, name=clock) do= b := b + 1
```

**直し方**: [`timer`](../lifecycle/events.md#timer) ごとに違う名前を付けます。

## E0003 `missing-app` {#e0003}

プログラムに [`app`](../language/app.md) がありません。

```kumiki invalid E0003
tile Home = page(text("Hello"))
```

**直し方**: `routes` を持つ `app` を書きます。`kumiki add` のように定義を 1 つずつ編集するコマンドは、このエラーを報告しません。

## E0004 `duplicate-app` {#e0004}

プログラムに [`app`](../language/app.md) が 2 つ以上あります。

```kumiki invalid E0004
tile Home = page(text("Hello"))

app One caps=[] routes={"/" -> Home} init=[]
app Two caps=[] routes={"/" -> Home} init=[]
```

**直し方**: `app` を 1 つにし、もう一方の `routes` などをそこに移します。

## E0006 `fn-cycle` {#e0006}

`fn` が、直接またはほかの `fn` を通して、自分自身を呼んでいます。

```kumiki invalid E0006
fn sum(n: Int) -> Int = if n <= 0 then 0 else n + sum(n - 1)
```

**直し方**: リストに対する繰り返しに書き換えます。[`fold`、`map`、`filter`](../stdlib/collections.md#list) などを使います。

## E0007 `duplicate-definition` {#e0007}

同じ[レイヤ](../language/program.md#kinds)に、同じ名前の定義が 2 つあります。プログラムの別々のファイルにある場合も同じです。

```kumiki invalid E0007
slot count : Int = 0
slot count : Int = 10
```

**直し方**: どちらかの名前を変えるか、削除します。エラーの位置は後に書いた定義で、先に書いた定義の位置はメッセージに示されます。レイヤが違えば、同じ名前を使えます。

## E0008 `duplicate-clause` `duplicate-key` `duplicate-field` `duplicate-param` `duplicate-variant` {#e0008}

1 つの場所に、同じ名前が 2 回書かれています。

| 種類 | 2 回書かれているもの |
|---|---|
| `duplicate-clause` | `app` の `caps` のような、定義の節 |
| `duplicate-key` | レコードのフィールド、`Map` のキー、`tile` の props、`routes` のパス |
| `duplicate-field` | レコード型のフィールド |
| `duplicate-param` | `fn` や `type` の引数、`for-all` の変数 |
| `duplicate-variant` | ユニオン型のバリアント |

```kumiki invalid E0008
type Point = {x: Int, x: Int}
```

**直し方**: どちらかを削除するか、名前を変えます。エラーの位置は 2 つ目のほうです。
