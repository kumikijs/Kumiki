# 2.3 Methods of Values {#values}

This page defines the methods of texts, numbers, times and other values, and the functions that make them. As with [collections](./collections.md), a method does not change the value it is called on, and the parentheses of a method without arguments may be left out.

## 2.3.1 `show` {#show}

`show` turns a value of any type into text. [Joining text](../language/expressions.md#operators), as in `"Left: " + count`, and showing a value, as in `text(count)`, give the same text.

| Value | `show` |
|---|---|
| `Text` | The text itself |
| `Int`, `Float` | Its digits. `1.0` is `1`; a value that could not be computed is `NaN`, `Infinity` or `-Infinity` |
| `Bool` | `true`, `false` |
| `Time`, `Duration` | Its number of milliseconds |
| `Bytes` | Base64 |
| a variant | The name of the variant alone: `Some(1)` is `Some` |
| a record, a `List`, a `Map`, a `Set`, a `Tuple` | As it is written in a program: `{name: "Ann", age: 3}`, `[1, 2]`, `(1, "a")` |
| `EffectId`, `Decoder` | None ([E0204](../errors/types.md#e0204)) |

## 2.3.2 `Text` {#text}

Positions are counted from 0. Some characters, such as emoji, count as two, since the count is in UTF-16 units.

| Method | Type | Result |
|---|---|---|
| `length` | `Int` | The number of characters |
| `is-empty` | `Bool` | `true` for an empty text. A text of blanks is not empty |
| `upper`, `lower` | `Text` | In capital letters, in small letters |
| `trim` | `Text` | Without the blanks and newlines at both ends |
| `starts-with(s)`, `ends-with(s)` | `Bool` | `true` when it starts, ends with `s` |
| `contains(s)` | `Bool` | `true` when it has `s` in it |
| `split(sep)` | `List(Text)` | Its parts between each `sep` |
| `replace(from, to)` | `Text` | With every `from` replaced by `to` |
| `slice(start, end)` | `Text` | From the position `start` up to the one before `end`, or to the last without an `end`. A negative number counts from the end |
| `parse-int` | `Option(Int)` | The whole number it spells ([Reading text](./functions.md#conversion)) |
| `parse-float` | `Option(Float)` | The number it spells ([Reading text](./functions.md#conversion)) |
| `url-encode` | `Text` | As a part of a URL, with `%XX` in place of the characters a URL cannot hold |

The `params` and `query` of `navigate`, `link` and an HTTP request encode their values themselves. Use `url-encode` where a URL is joined from texts, as in `image(src="/avatars/" + name.url-encode + ".png")`.

## 2.3.3 `Int` and `Float` {#numbers}

| Method | Type | Result |
|---|---|---|
| `abs` | the same type | The absolute value |
| `neg` | the same type | With the opposite sign |
| `min(b)`, `max(b)` | `Int`, or `Float` when either is one | The smaller, the larger of the two |
| `clamp(lo, hi)` | as above | `lo` when it is below `lo`, `hi` when it is above `hi`, itself otherwise |
| `floor`, `ceil` | `Int` | Rounded down, rounded up |
| `round` | `Int` | Rounded to the nearest. A `.5` goes to the larger one: `-2.5` gives `-2` |
| `to-int` | `Int` | Without its fraction. Only for a `Float` |
| `to-float` | `Float` | The same number. Only for an `Int` |
| `pow(n)` | `Float` | To the power of `n` |
| `sqrt` | `Float` | The square root |
| `exp` | `Float` | e to its power |
| `log` | `Float` | The natural logarithm |

What cannot be computed, such as `(-1.0).sqrt`, gives `NaN` or `Infinity` and does not panic.

Put a negative number in parentheses to call a method on it: `(-2.5).round`. `-2.5.round` is `-(2.5.round)`.

## 2.3.4 `Time` {#time}

A `Time` is a point in time, to the millisecond. The current one is [`now`](./functions.md#now).

| Written as | Type | Result |
|---|---|---|
| `Time.parse(text)` | `Option(Time)` | The time the text spells, or `None` |
| `t.plus(d)` | `Time` | The time a [`Duration`](#duration) `d` later |
| `t.minus(d)` | `Time` | The time `d` earlier |
| `t.diff(other)` | `Duration` | The length from `other` to `t`, negative when `t` is the earlier one |
| `t.format(pattern)` | `Text` | The time in the form of `pattern` |
| `t.to-ms` | `Int` | The milliseconds since 1 January 1970, 00:00 UTC |

```kumiki fragment
fn is-overdue(due: Time) -> Bool = due < now
fn due-label(due: Time) -> Text  = due.format("yyyy/MM/dd HH:mm")
fn minutes-left(due: Time) -> Int = (due.diff(now).to-ms / 60000).floor
```

### Showing a Time {#time-format}

`format` replaces the parts below with the values of the time and keeps every other character. The time is read in the time zone of the device that shows it.

| Written as | Value | Example |
|---|---|---|
| `yyyy` | the year, in 4 digits | `2026` |
| `MM` | the month, in 2 digits | `08` |
| `dd` | the day, in 2 digits | `14` |
| `HH` | the hour from 0 to 23, in 2 digits | `21` |
| `mm` | the minute, in 2 digits | `05` |
| `ss` | the second, in 2 digits | `09` |

Any other letter is shown as it is ([W0237](../errors/expressions.md#w0237)). Join words with `+`: `"Due " + due.format("MM/dd")`.

### Text That Spells a Time {#time-parse}

`Time.parse` reads these forms of ISO 8601 and no others.

```text
YYYY-MM-DD
YYYY-MM-DD HH:MM
YYYY-MM-DDTHH:MM:SS.sss+09:00
```

| Part | Required | Form |
|---|---|---|
| date | yes | The year in 4 digits, the month and the day in 2 |
| separator | with a time | `T` or one space |
| time | no | `HH:MM`, `HH:MM:SS` or `HH:MM:SS.sss` |
| offset | no | `Z` for UTC, or the form `+09:00`. Left out, the time is in the time zone of the device |

A date that does not exist, such as `2026-02-30`, a text with blanks at its ends and any other form are `None`.

## 2.3.5 `Duration` {#duration}

A `Duration` is a length of time. These functions make one from a number.

| Written as | Length |
|---|---|
| `Duration.ms(n)` | `n` milliseconds |
| `Duration.s(n)` | `n` seconds |
| `Duration.m(n)`, `Duration.min(n)` | `n` minutes |
| `Duration.h(n)` | `n` hours |
| `Duration.d(n)`, `Duration.days(n)` | `n` days |

`d.to-ms` is its number of milliseconds, an `Int`. A `Duration` is a `nominal` over an `Int`, so it has the [methods of a number](#numbers) too.

```kumiki fragment
fn tomorrow() -> Time = now.plus(Duration.d(1))
```

The `300ms` of a `policy` or a `timer` is [another notation](../language/effects.md#duration), which cannot be used in an expression.

## 2.3.6 `Bytes` {#bytes}

A `Bytes` is a sequence of bytes. These functions make one.

| Written as | Result |
|---|---|
| `Bytes.from-text(text)` | The text in UTF-8 |
| `Bytes.from-base64(text)` | What the base64 text spells |
| `Bytes.from-bytes(list)` | The numbers from 0 to 255 of a `List(Int)` |

`b.show` is base64. `Bytes.from-base64(b.show)` equals `b`.
