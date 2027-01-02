# 11.8 フォーム {#forms}

[`bind`](../forms/binding.md)、[入力要素](../forms/controls.md)、[`error`](../forms/validation.md#error) に関するエラーです。

## E0205 `bind-on-file-input` {#e0205}

`input(type="file")` に `bind` が付いています。

```kumiki invalid E0205
slot avatar : Option(File) = None

tile Picker = input(type="file", bind=avatar)
```

**直し方**: [`reducer`](../forms/controls.md#file) で、イベントからファイルを受け取ります。この例では `on=ui.change(Picker) do= avatar := $event.files.head` です。

## E0206 `file-only-prop` {#e0206}

`type="file"` ではない `input` に、`accept` か `multiple` が付いています。

```kumiki invalid E0206
slot name : Text = ""

tile NameField = input(bind=name, accept="image/*")
```

**直し方**: `type="file"` と書くか、その props を削除します。

## E0219 `bind-strict-prop` {#e0219}

入力要素に `strict` が付いています。この props はありません。型の条件を満たさない値は、[常に書き込まれません](../forms/binding.md#refused)。

```kumiki invalid E0219
slot age : Int where between(0, 120) = 0

tile AgeField = input(type="number", bind=age, strict=false)
```

**直し方**: 削除して、理由を [`error(field=age)`](../forms/validation.md#error) で表示します。どの値も受け付けるなら、`slot` の型から条件を外します。

## E0225 `radio-bind-without-value` {#e0225}

`radio` に `bind` があり、`value` がありません。

```kumiki invalid E0225
slot size : Text = "S"

tile Small = radio(group="size", bind=size, label="Small")
```

**直し方**: `value="S"` のように、その [`radio`](../forms/controls.md#radio) が表す値を書きます。

## E0226 `input-bind-type` {#e0226}

この型の値は、この入力要素では書き込めません。原因は、`slot` の型、`input` の `type`、`Int` に対する `slider` の `min` や `step` に書いた `Float` のどれかです。

```kumiki invalid E0226
slot age : Int = 0

tile AgeField = input(type="text", bind=age)
```

**直し方**: [型の表](../forms/binding.md#types)にある `type` を使います。`Int` なら `type="number"` です。`Text` などの `Option` では、`when(nick.is-some, input(bind=nick.get))` のように、中身がある間だけ中の値を指定します。

## E0229 `bind-target-not-slot` {#e0229}

`bind` に、`slot` やその中の場所ではないものが書かれています。`for` や `match` の名前、`$1`、`route`、計算した値は使えません。

```kumiki invalid E0229
slot names : List(Text) = ["Ann"]

tile Names = column(for n in names input(bind=n))
```

**直し方**: [`slot` の中の場所](../forms/binding.md#targets)を書きます。行を `Map` に入れておき、`for id in names.keys input(bind=names[id])` のように書きます。

## E0243 `bind-on-no-control` {#e0243}

`slot` に書き込まないものに `bind` が付いています。[入力要素](../forms/controls.md)ではない要素や、プログラムで定義した `tile` には付けられません。

```kumiki invalid E0243
slot email : Text = ""

tile EmailField = input(type="email")
tile Form       = column(EmailField(bind=email))
```

**直し方**: `tile` の中の入力要素に `bind` を書きます。

## E0230 `error-field-not-path` {#e0230}

[`error`](../forms/validation.md#error) の `field` がありません。または、`slot` でもその中の場所でもないものが書かれています。

```kumiki invalid E0230
slot age : Int where between(0, 120) = 0

tile AgeField = column(input(type="number", bind=age), error(field="age"))
```

**直し方**: `bind` と同じ場所を、引用符なしで書きます。この例では `error(field=age)` です。

## W0216 `selection-beside-bind` {#w0216}

`bind` と、`bind` を使わないときの値の props が、両方付いています。`check`、`switch`、`slider` の `value` と、`radio` の `selected` です。使われるのは `bind` だけです。

```kumiki invalid W0216
slot agreed : Bool = false

tile Agree = check(bind=agreed, value=true, label="I agree")
```

**直し方**: その props を削除し、最初の値は `slot` に書きます。

## W0217 `name-beside-group` {#w0217}

`radio` に、同じ意味の `group` と `name` が両方付いています。使われるのは `group` だけです。

```kumiki invalid W0217
slot size : Text = "S"

tile Small = radio(group="size", name="sizes", bind=size, value="S", label="Small")
```

**直し方**: `name` を削除します。

## W0226 `required-radio-without-group` {#w0226}

`radio` に `required` があり、`group` も `bind` もありません。この場合、ブラウザは選択を求めません。

```kumiki invalid W0226
slot size : Option(Text) = None

tile Small = radio(selected=size == Some("S"), required=true, label="Small")
```

**直し方**: 選択肢のすべての `radio` に、同じ [`group`](../forms/controls.md#radio) を書きます。

## W0240 `select-starts-blank` {#w0240}

`select` の `slot` の初期値が、`options` のどの `value` とも一致せず、`placeholder` もありません。[`select`](../forms/controls.md#select) は、選ばれるまで空欄になります。

```kumiki invalid W0240
slot plan : Text = ""

tile Plan = select(bind=plan, options=[{label: "Free", value: "free"}, {label: "Pro", value: "pro"}])
```

**直し方**: `slot` の初期値を、選択肢のどれかの `value` にします: `slot plan : Text = "free"`。選んでもらうときは、`placeholder` を書きます: `placeholder="Choose a plan"`。
