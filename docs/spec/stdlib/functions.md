# 2.4 Built-in Functions {#functions}

A built-in function can be called without defining it. When a program defines an `fn` of the same name, [that one is called](../language/functions.md#shadowing).

| Written as | Type | Result |
|---|---|---|
| [`now`](#now), `Time.now` | `Time` | The current time |
| [`random()`](#random) | `Float` | A random number from 0 up to, but not including, 1 |
| [`T.fresh()`](#fresh) | `T` | A new ID |
| [`T.parse(text)`](#conversion) | `Option(T)` | The value the text spells |
| [`T.from-json(text)`](#from-json) | `Result(T, Text)` | The value the JSON in the text holds |
| `T.show(x)` | `Text` | The same as [`x.show`](./values.md#show) |
| [`fmt(template, …)`](#fmt) | `Text` | The template with values put into it |
| [`panic(message)`](#panic) | — | Raises a panic |
| [`file-url(file)`](#file-url) | `Text` | A URL that shows the file |
| `prefers-dark()` | `Bool` | `true` when the system is set to dark mode ([Switching themes](../style/theme.md#switching)) |

To have `now`, `random()` and `T.fresh()` give the same on each run of a test, [state what they give](../testing/tests.md#environment).

## 2.4.1 `now` {#now}

`now` is the time at which it is computed. It is a reserved word and takes no parentheses.

In a `tile`, `now` stays at the time the tile was computed. To make it move like a clock, write it to a `slot` in a [`timer`](../lifecycle/events.md#timer) reducer.

```kumiki fragment
slot clock : Time = now

reducer tick on=timer(1s) do= clock := now

tile Clock = text(clock.format("HH:mm:ss"))
```

## 2.4.2 `random` {#random}

`random()` gives a different value each time it is called.

```kumiki fragment
fn roll() -> Int = (random() * 6).floor + 1
```

## 2.4.3 Making an ID {#fresh}

`T.fresh()` makes a new ID, a UUID (version 7) as text. IDs made on one page sort in the order they were made.

```kumiki fragment
type TodoId = nominal Text

slot todos : Map(TodoId, Text) = {}

tile AddBtn = button(text="Add")

reducer add on=ui.click(AddBtn) do= todos[TodoId.fresh()] := "new item"
```

`T` is `Text` or a type over it. Any other type is [E0802](../errors/expressions.md#e0802).

## 2.4.4 Reading Text {#conversion}

`T.parse(text)` reads a text as a value of `T`. When it cannot, the result is `None`.

```kumiki fragment
type Price = nominal Int where positive

fn to-price(text: Text) -> Option(Price) = Price.parse(text.trim)
```

What `T` is made of decides how the text is read.

| `T` is made of | Text it reads | Text it does not |
|---|---|---|
| `Int` | a sign and digits, within the exact range | `"1.5"`, `"1e3"`, `" 12 "`, `""` |
| `Float` | a sign, digits, a fraction, an exponent after `e` | `".5"`, `"1."`, `"Infinity"`, `""` |
| `Bool` | `"true"`, `"false"` | `"yes"`, `""` |
| `Time` | [text that spells a time](./values.md#time-parse) | `"2026/08/14"`, `""` |
| `Text` | any text but the empty one | `""` |
| `Bytes` | any text but the empty one, as its UTF-8 bytes | `""` |

- A value that does not meet a [condition](../language/types.md#refinement) of the type is `None` too, as `Price.parse("-5")` is.
- Blanks at the ends are not skipped. Call `trim` first where there may be some.
- `text.parse-int` is `Int.parse(text)`, and `text.parse-float` is `Float.parse(text)`. For a type with a condition, use the `parse` of that type ([E0242](../errors/types.md#e0242) otherwise).
- Any other type, such as a record, is [E0802](../errors/expressions.md#e0802).

### `from-json` {#from-json}

`T.from-json(text)` reads a text as the [JSON](../http/json.md) of a `T`, with [the same checks](../http/json.md#check) as `Decoder.Json(T)`. When it cannot, the result is an `Err` with the reason, such as `"expected Int at .id"`.

```kumiki fragment
type Draft = {title: Text, tags: List(Text) = []}

fn pasted(text: Text) -> Option(Draft)
    = match Draft.from-json(text) with
        | Ok(draft) -> Some(draft)
        | Err(_)    -> None
```

`T` is a name without type arguments. For a `List(Draft)`, define `type Drafts = List(Draft)` and use `Drafts.from-json(text)`.

## 2.4.5 `fmt` {#fmt}

`fmt(template, value, …)` is the template with each `{0}`, `{1}`, … replaced by one of the values after it. The numbers start at 0, and one may be used any number of times. A value becomes the same text as its [`show`](./values.md#show).

```kumiki fragment
fn summary(done: Int, all: Int) -> Text = fmt("{0} of {1} done", done, all)
```

When the numbers of the template and the values do not match, the warning is [W0214](../errors/expressions.md#w0214). A number without a value stays as it is written, such as `{2}`.

## 2.4.6 `panic` {#panic}

`panic(message)` raises a [panic](../lifecycle/errors.md#panic). The message is a `Text`. Use it to report a state that should not be possible. It can be written in an expression, and as a [statement](../language/reducers.md#statements) of a `reducer`.

## 2.4.7 `file-url` {#file-url}

`file-url(file)` is a URL that shows a [`File`](./types.md#file) the user picked. Pass it to the `src` of an `image`, for example.

```kumiki fragment
slot avatar : Option(File) = None

tile Preview = column(match avatar with
                 | Some(file) -> image(src=file-url(file), alt="The picked image")
                 | None       -> text("Pick an image"))
```
