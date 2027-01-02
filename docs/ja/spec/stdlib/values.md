# 2.3 値のメソッド {#values}

この節は、文字列・数値・時刻などの値のメソッドと、その型の値を作る関数を定義します。[コレクション](./collections.md)と同じく、メソッドは元の値を変えません。引数の無いメソッドは括弧を省略できます。

## 2.3.1 `show` {#show}

すべての型の値は、`show` で文字列になります。`"残り " + count` のような[文字列の連結](../language/expressions.md#operators)と、`text(count)` のような表示でも、同じ文字列になります。

| 値 | `show` の結果 |
|---|---|
| `Text` | そのままの文字列 |
| `Int`、`Float` | 数字。`1.0` は `1`、計算できない値は `NaN`、`Infinity`、`-Infinity` |
| `Bool` | `true`、`false` |
| `Time`、`Duration` | ミリ秒の数 |
| `Bytes` | base64 |
| バリアント | バリアントの名前だけ。`Some(1)` は `Some` |
| レコード、`List`、`Map`、`Set`、`Tuple` | 書いたとおりの形。`{name: "Ann", age: 3}`、`[1, 2]`、`(1, "a")` |
| `EffectId`、`Decoder` | 文字列にできない（[E0204](../errors/types.md#e0204)） |

## 2.3.2 `Text` {#text}

文字の位置は 0 から数えます。絵文字など、2 文字分と数える文字があります（UTF-16 の単位で数えます）。

| メソッド | 結果の型 | 結果 |
|---|---|---|
| `length` | `Int` | 文字数 |
| `is-empty` | `Bool` | 空なら `true`。空白だけの文字列は `false` |
| `upper`、`lower` | `Text` | 大文字、小文字にしたもの |
| `trim` | `Text` | 前後の空白と改行を除いたもの |
| `starts-with(s)`、`ends-with(s)` | `Bool` | `s` で始まる、終わるなら `true` |
| `contains(s)` | `Bool` | `s` を含むなら `true` |
| `split(sep)` | `List(Text)` | `sep` で分けた一覧 |
| `replace(from, to)` | `Text` | すべての `from` を `to` に置き換えたもの |
| `slice(start, end)` | `Text` | 位置 `start` から `end` の手前まで。`end` を省略すると最後まで。負の数は末尾から数える |
| `parse-int` | `Option(Int)` | 整数として読んだ値（[文字列から値へ](./functions.md#conversion)） |
| `parse-float` | `Option(Float)` | 小数として読んだ値（[文字列から値へ](./functions.md#conversion)） |
| `url-encode` | `Text` | URL の一部に使えるように `%XX` の形にしたもの |

`navigate`、`link`、HTTP リクエストの `params` と `query` は、値を自動でエンコードします。`url-encode` は、`image(src="/avatars/" + name.url-encode + ".png")` のように、URL を文字列の連結で作るときに使います。

## 2.3.3 `Int` と `Float` {#numbers}

| メソッド | 結果の型 | 結果 |
|---|---|---|
| `abs` | 元の型 | 絶対値 |
| `neg` | 元の型 | 符号を反転した値 |
| `min(b)`、`max(b)` | `Int`。どちらかが `Float` なら `Float` | 小さいほう、大きいほう |
| `clamp(lo, hi)` | 同上 | `lo` より小さければ `lo`、`hi` より大きければ `hi`、それ以外は元の値 |
| `floor`、`ceil` | `Int` | 切り下げ、切り上げ |
| `round` | `Int` | 四捨五入。`.5` は大きいほうへ丸める（`-2.5` は `-2`） |
| `to-int` | `Int` | 小数点以下を切り捨てた値。`Float` だけで使える |
| `to-float` | `Float` | 同じ大きさの `Float`。`Int` だけで使える |
| `pow(n)` | `Float` | `n` 乗 |
| `sqrt` | `Float` | 平方根 |
| `exp` | `Float` | e の累乗 |
| `log` | `Float` | 自然対数 |

計算できない場合（`(-1.0).sqrt` など）は、パニックにならず `NaN` か `Infinity` になります。

負の数のメソッドを呼ぶときは、`(-2.5).round` のように括弧で囲みます。`-2.5.round` は `-(2.5.round)` です。

## 2.3.4 `Time` {#time}

`Time` は時刻です。ミリ秒の精度を持ちます。現在の時刻は [`now`](./functions.md#now) です。

| 書き方 | 結果の型 | 結果 |
|---|---|---|
| `Time.parse(text)` | `Option(Time)` | 文字列から読んだ時刻。読めなければ `None` |
| `t.plus(d)` | `Time` | `d`（[`Duration`](#duration)）だけ後の時刻 |
| `t.minus(d)` | `Time` | `d` だけ前の時刻 |
| `t.diff(other)` | `Duration` | `other` から `t` までの長さ。`t` のほうが前なら負 |
| `t.format(pattern)` | `Text` | `pattern` の形の文字列 |
| `t.to-ms` | `Int` | 1970 年 1 月 1 日 0 時（UTC）からのミリ秒数 |

```kumiki fragment
fn is-overdue(due: Time) -> Bool = due < now
fn due-label(due: Time) -> Text  = due.format("yyyy/MM/dd HH:mm")
fn minutes-left(due: Time) -> Int = (due.diff(now).to-ms / 60000).floor
```

### 時刻の表示 {#time-format}

`format` は、次の並びを時刻の値に置き換え、ほかの文字はそのまま残します。時刻は、表示する端末の時間帯で読みます。

| 書き方 | 値 | 例 |
|---|---|---|
| `yyyy` | 年（4 桁） | `2026` |
| `MM` | 月（2 桁） | `08` |
| `dd` | 日（2 桁） | `14` |
| `HH` | 時（24 時間、2 桁） | `21` |
| `mm` | 分（2 桁） | `05` |
| `ss` | 秒（2 桁） | `09` |

ほかの文字はそのまま表示されます（[W0237](../errors/expressions.md#w0237)）。文は `"締め切り " + due.format("MM/dd")` のように `+` でつなぎます。

### 時刻として読める文字列 {#time-parse}

`Time.parse` は、ISO 8601 の次の形だけを読みます。

```text
YYYY-MM-DD
YYYY-MM-DD HH:MM
YYYY-MM-DDTHH:MM:SS.sss+09:00
```

| 部分 | 必須 | 形 |
|---|---|---|
| 日付 | 必須 | 4 桁の年と、2 桁ずつの月・日 |
| 区切り | 時刻を書くとき | `T` か空白 1 つ |
| 時刻 | 任意 | `HH:MM`、`HH:MM:SS`、`HH:MM:SS.sss` |
| 時差 | 任意 | `Z`（UTC）か `+09:00` の形。省略すると、端末の時間帯の時刻になる |

`2026-02-30` のような無い日付、前後に空白がある文字列、ほかの形は `None` です。

## 2.3.5 `Duration` {#duration}

`Duration` は時間の長さです。次の関数で作ります。引数は数値です。

| 書き方 | 長さ |
|---|---|
| `Duration.ms(n)` | `n` ミリ秒 |
| `Duration.s(n)` | `n` 秒 |
| `Duration.m(n)`、`Duration.min(n)` | `n` 分 |
| `Duration.h(n)` | `n` 時間 |
| `Duration.d(n)`、`Duration.days(n)` | `n` 日 |

`d.to-ms` は、ミリ秒の数（`Int`）です。`Duration` は中身が `Int` の `nominal` なので、[数値のメソッド](#numbers)も使えます。

```kumiki fragment
fn tomorrow() -> Time = now.plus(Duration.d(1))
```

`policy` や `timer` に書く `300ms` などの形は、[時間の長さ](../language/effects.md#duration)で定義する別の書き方です。式の中では使えません。

## 2.3.6 `Bytes` {#bytes}

`Bytes` はバイト列です。次の関数で作ります。

| 書き方 | 結果 |
|---|---|
| `Bytes.from-text(text)` | 文字列を UTF-8 にしたもの |
| `Bytes.from-base64(text)` | base64 の文字列を読んだもの |
| `Bytes.from-bytes(list)` | 0 から 255 の `List(Int)` を並べたもの |

`b.show` は base64 の文字列です。`Bytes.from-base64(b.show)` は元の `b` と等しくなります。
