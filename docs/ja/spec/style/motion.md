# 4.5 アニメーション {#animation}

アニメーションには、要素が現れるときと消えるときに動く [`transition`](#transition) と、動きを自分で定義する [`motion`](#motion) があります。

ユーザーが OS で「視差効果を減らす」を選んでいるときは、どちらも動きません。

## 4.5.1 `transition` {#transition}

`transition` は、要素が現れるときに動き、消えるときに逆向きに動きます。

```kumiki fragment
type Todo = {id: Int, title: Text}

slot todos : List(Todo) = [{id: 1, title: "牛乳を買う"}]
slot open  : Bool = false

tile Notices = column(
    when(open, card(text("お知らせ")) {transition: "slide-down"}),
    for todo in todos
        row(text(todo.title)) {key: todo.id, transition: "fade", transition-duration: "fast"})
```

| props | 値 | 意味 |
|---|---|---|
| `transition` | `"fade"` | 透明から現れ、透明になって消える |
| | `"slide-up"` | 下から現れ、下へ消える |
| | `"slide-down"` | 上から現れ、上へ消える |
| `transition-duration` | `"fast"` `"normal"` `"slow"` | 動く時間。150、300（省略時）、600 ミリ秒 |

- 動くのは、`when`、`if`、`match`、`for` やルートの切り替えによって、要素が加わったときと無くなったときです。
- 消えている途中の要素は、もうプログラムの一部ではありません。操作できず、`tile.unmount` はすでに起きています。
- `for` の行には、[`key`](../runtime/rendering.md#key) を付けます。無いと、どの行が消えたかを区別できないので [W0227](../errors/style.md#w0227) が出ます。
- `modal`、`drawer`、`popover` を `open` で閉じても、`transition` は動きません。動かすときは、`when` の中に置きます。

## 4.5.2 `motion` {#motion}

`motion` は、動きに名前を付けた定義です。`tile` の `motion` に、その名前を文字列で書きます。

```kumiki fragment
motion Spin = {
    keyframes: {from: {rotate: 0}, to: {rotate: 360}},
    duration:  "slow",
    easing:    "linear",
    iteration: "infinite"
}

motion Rise = {
    keyframes: {from: {opacity: 0, translate-y: 24}, to: {opacity: 1, translate-y: 0}},
    duration:  400
}

tile Loading = column(
    icon(name="refresh") {motion: "Spin"},
    text("読み込んでいます") {motion: "Rise"})
```

`motion` の書式は次のとおりです（[記法](../language/program.md#notation)）。

```ebnf
motion-def ::= 'motion' identifier '=' record
```

| フィールド | 値 | 省略したとき |
|---|---|---|
| `keyframes` | `{from: {…}, to: {…}}`。始まりと終わりの[状態](#keyframes) | 省略できない（[E0403](../errors/style.md#e0403)） |
| `duration` | `"fast"` `"normal"` `"slow"` か、ミリ秒の正の整数 | `"normal"` |
| `easing` | `"linear"` `"ease"` `"ease-in"` `"ease-out"` `"ease-in-out"` | `"ease"` |
| `iteration` | 繰り返す回数の正の整数か `"infinite"` | 1 |
| `direction` | `"normal"` `"reverse"` `"alternate"` `"alternate-reverse"` | `"normal"` |

表に無い値は [E0402](../errors/style.md#e0402)、定義されていない `motion` の名前は [E0107](../errors/style.md#e0107) です。

### `keyframes` {#keyframes}

`from` と `to` には、次のフィールドを数値リテラルで書きます。ほかのフィールドは [E0401](../errors/style.md#e0401) です。

| フィールド | 単位 | 意味 |
|---|---|---|
| `opacity` | 0 から 1 | 不透明度 |
| `translate-x`、`translate-y` | px | 元の位置から右、下へのずれ |
| `scale` | 倍 | 大きさ |
| `rotate` | 度 | 時計回りの回転 |
