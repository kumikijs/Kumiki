# 11.8 Forms {#forms}

Errors about [`bind`](../forms/binding.md), [controls](../forms/controls.md) and [`error`](../forms/validation.md#error).

## E0205 `bind-on-file-input` {#e0205}

An `input(type="file")` has a `bind`.

```kumiki invalid E0205
slot avatar : Option(File) = None

tile Picker = input(type="file", bind=avatar)
```

**Fix**: Take the file from the event in a [`reducer`](../forms/controls.md#file): `on=ui.change(Picker) do= avatar := $event.files.head`.

## E0206 `file-only-prop` {#e0206}

An `input` other than `type="file"` has `accept` or `multiple`.

```kumiki invalid E0206
slot name : Text = ""

tile NameField = input(bind=name, accept="image/*")
```

**Fix**: Write `type="file"`, or remove the prop.

## E0219 `bind-strict-prop` {#e0219}

A control has a prop `strict`. There is no such prop: a value that does not meet the condition of its type is [never written](../forms/binding.md#refused).

```kumiki invalid E0219
slot age : Int where between(0, 120) = 0

tile AgeField = input(type="number", bind=age, strict=false)
```

**Fix**: Remove it, and show the reason with [`error(field=age)`](../forms/validation.md#error). To accept any value, remove the condition from the type of the `slot`.

## E0225 `radio-bind-without-value` {#e0225}

A `radio` has a `bind` and no `value`.

```kumiki invalid E0225
slot size : Text = "S"

tile Small = radio(group="size", bind=size, label="Small")
```

**Fix**: Write the value that the [`radio`](../forms/controls.md#radio) stands for: `value="S"`.

## E0226 `input-bind-type` {#e0226}

The control cannot write a value of this type. The cause is the type of the `slot`, the `type` of the `input`, or a `Float` in the `min` or `step` of a `slider` for an `Int`.

```kumiki invalid E0226
slot age : Int = 0

tile AgeField = input(type="text", bind=age)
```

**Fix**: Use a `type` from the [table of types](../forms/binding.md#types): `type="number"` for an `Int`. For an `Option` of a `Text` or of another type, bind its value while it has one: `when(nick.is-some, input(bind=nick.get))`.

## E0229 `bind-target-not-slot` {#e0229}

A `bind` names something other than a `slot` or a place in one: a name of a `for` or a `match`, `$1`, `route`, or a computed value.

```kumiki invalid E0229
slot names : List(Text) = ["Ann"]

tile Names = column(for n in names input(bind=n))
```

**Fix**: Name the [place in the `slot`](../forms/binding.md#targets). Keep the rows in a `Map`, and write `for id in names.keys input(bind=names[id])`.

## E0243 `bind-on-no-control` {#e0243}

A `bind` stands on something that does not write a `slot`: an element that is not a [control](../forms/controls.md), or a `tile` of the program.

```kumiki invalid E0243
slot email : Text = ""

tile EmailField = input(type="email")
tile Form       = column(EmailField(bind=email))
```

**Fix**: Write the `bind` on the control inside the `tile`.

## E0230 `error-field-not-path` {#e0230}

The `field` of an [`error`](../forms/validation.md#error) is missing, or names neither a `slot` nor a place in one.

```kumiki invalid E0230
slot age : Int where between(0, 120) = 0

tile AgeField = column(input(type="number", bind=age), error(field="age"))
```

**Fix**: Write the same place as in the `bind`, without quotes: `error(field=age)`.

## W0216 `selection-beside-bind` {#w0216}

A control has both a `bind` and the prop for a value without `bind`: `value` on a `check`, a `switch` or a `slider`, `selected` on a `radio`. Only the `bind` is used.

```kumiki invalid W0216
slot agreed : Bool = false

tile Agree = check(bind=agreed, value=true, label="I agree")
```

**Fix**: Remove the prop, and write the initial value in the `slot`.

## W0217 `name-beside-group` {#w0217}

A `radio` has both `group` and `name`, which mean the same. Only `group` is used.

```kumiki invalid W0217
slot size : Text = "S"

tile Small = radio(group="size", name="sizes", bind=size, value="S", label="Small")
```

**Fix**: Remove `name`.

## W0226 `required-radio-without-group` {#w0226}

A `radio` has `required` and neither a `group` nor a `bind`, so the browser does not ask for a choice.

```kumiki invalid W0226
slot size : Option(Text) = None

tile Small = radio(selected=size == Some("S"), required=true, label="Small")
```

**Fix**: Write the same [`group`](../forms/controls.md#radio) on every `radio` of the choice.

## W0240 `select-starts-blank` {#w0240}

The `slot` of a `select` starts with a value that none of its `options` has, and there is no `placeholder`. The [`select`](../forms/controls.md#select) is blank until a choice is made.

```kumiki invalid W0240
slot plan : Text = ""

tile Plan = select(bind=plan, options=[{label: "Free", value: "free"}, {label: "Pro", value: "pro"}])
```

**Fix**: Start the `slot` with the `value` of a choice: `slot plan : Text = "free"`. To ask for a choice, write a `placeholder`: `placeholder="Choose a plan"`.
