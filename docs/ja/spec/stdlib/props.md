# 2.7 共通の props {#props}

この節は、すべての[要素](./elements.md)が受け取る props を定義します。要素ごとの props は各要素の節、見た目の props は[スタイルの props](../style/props.md)で定義します。

props の書き方は [`tile`](../language/tiles.md#props) を参照してください。

## 2.7.1 HTML 属性になる props {#html}

| props | 型 | HTML での出力 |
|---|---|---|
| `id` | `Text` | `id` 属性。[セレクタ](../language/reducers.md#selectors)の `#` の後に書く名前にもなる |
| `class` | `Text` | `class` 属性。空白で区切って複数書ける |
| `style` | レコードか `Map` | `style` 属性。CSS のプロパティと値の組（[CSS を直接書く](../style/props.md#css)） |
| `role` | `Text` | `role` 属性 |
| `aria-label` | `Text` | `aria-label` 属性。読み上げの名前 |
| `aria-…` | 何でもよい | 同じ名前の属性 |
| `aria` | レコードか `Map` | フィールドごとの `aria-…` 属性。`aria: {expanded: open}` は `aria-expanded` になる |
| `data-…` | 何でもよい | 同じ名前の属性。`data-kumiki-` で始まる名前は使えない（[E0244](../errors/tiles.md#e0244)） |
| `test-id` | `Text` | `data-kumiki-test` 属性。[ブラウザのテスト](../testing/browser.md)で要素を探すために使う |

- 型が「何でもよい」値は、[`show`](./values.md#show) の結果を出力します。`aria-expanded: open` は `"true"` か `"false"` になります。
- ほかの名前の props は、HTML には出力されません。イベントの値として [`reducer` に渡る](../language/reducers.md#payload)だけです。

```kumiki fragment
slot open : Bool = false

tile MenuBtn = button(text="メニュー") {id: "menu", aria-expanded: open, data-section: "header"}
```

## 2.7.2 動作を決める props {#behavior}

| props | 型 | 意味 |
|---|---|---|
| `key` | 何でもよい | 一覧の中で行を区別する値（[`key`](../runtime/rendering.md#key)） |
| `hidden` | `Bool` | `true` の間、画面に出さず、読み上げもしない。入力中の文字は保たれる。画面の幅ごとに変えられる（[画面の幅](../style/layout.md#responsive)） |
| `bind` | `slot` のパス | 入力と `slot` を結び付ける（[`bind`](../forms/binding.md)）。入力の要素だけで使える（[E0243](../errors/forms.md#e0243)） |
| `onClick` など | `reducer` の名前 | イベントのときに実行する（[イベントハンドラ](../language/tiles.md#handlers)） |

`hidden` は、`modal`、`drawer`、`popover` では使えません。これらは [`open`](./overlays.md#opening) で表示を切り替えます。

## 2.7.3 型の検査 {#types}

props の値は、各表の型に代入できる値でなければなりません（[E0201](../errors/types.md#e0201)）。文字列は、ほかの型として読まれません。`disabled="true"` や `level="2"` はエラーです。`disabled=true`、`level=2` と書きます。
