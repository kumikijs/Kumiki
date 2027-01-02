# 6.2 JSON との対応 {#json}

`Json(値)` で送る JSON と、`Decoder.Json(T)` で読む JSON は、値の型で決まります。

```kumiki fragment
type Role    = Admin | Member
type Contact tag="type" = Email({address: Text}) | Phone({number: Text})
type User    = {
    id: Int,
    nick: Option(Text),
    role: Role,
    contact: Contact,
    joined: Time,
    theme: Text = "light"
}

effect load-user
    cap         = http.get
    in          = {id: Int}
    out         = Result(User, HttpError)
    map-request = {url: "/api/users/{id}", params: {"id": $1.id.show}, decode: Decoder.Json(User)}
```

上の `User` は、次の JSON から読めます。

```json
{
  "id": 1,
  "nick": null,
  "role": "Admin",
  "contact": {"type": "Email", "address": "a@example.com"},
  "joined": "2026-03-07T10:00:00Z"
}
```

## 6.2.1 型ごとの形 {#types}

| 型 | JSON | 読むときだけ使える形 |
|---|---|---|
| `Text` | 文字列 | — |
| `Int`、`Float` | 数値 | — |
| `Bool` | `true`、`false` | — |
| `Unit` | `null` | — |
| `Time` | ミリ秒の数値 | [ISO 8601](../stdlib/values.md) の文字列 |
| レコード | フィールドごとのキーを持つオブジェクト | — |
| `Option(T)` | `None` は `null`、`Some(x)` は `x` の JSON | `None` は、キーを省略した形 |
| [ユニオン型](#union) | 下の表 | 下の表 |
| `List(T)`、`Tuple(…)` | 配列 | — |
| `Map(K, V)` | キーを文字列にしたオブジェクト | — |
| `Set(T)` | 要素をキー、`true` を値とするオブジェクト | — |
| `nominal` の型、条件付きの型 | 元の型と同じ | 元の型と同じ |

- `Bytes` と `File` は、JSON では送れません。`Bytes` か `Multipart` で送ります。
- `Decoder` と `EffectId` を含む型は、`Decoder.Json` に書けません（[E0204](../errors/types.md#e0204)）。

## 6.2.2 ユニオン型 {#union}

| 値の種類 | JSON | 例 |
|---|---|---|
| 値を持たない | 名前の文字列 | `"Admin"` |
| 値を持つ | `_tag` に名前、`_0`、`_1`、… に値を入れたオブジェクト | `{"_tag": "Circle", "_0": 1.5}` |
| 型に `tag=` がある | レコードのオブジェクトに、名前を入れたキーを加えたもの | `{"type": "Email", "address": "…"}` |

- 名前は、型に書いたとおりに比べます。`"admin"` は `Admin` として読めません。
- `_tag` を使った形は、どの種類でも読めます。
- どのユニオン型の値か決まらない値を `body` に書くと [E0250](../errors/effects.md#e0250) です。

### `tag=` {#tag}

`tag=` は、どの種類の値かを入れるキーの名前を決めます。ユニオン型の定義で、名前の後に書きます。

```kumiki fragment
type Shape tag="kind" = Circle({r: Float}) | Square({side: Float}) | Nothing
```

`Circle({r: 1.5})` の JSON は `{"kind": "Circle", "r": 1.5}`、`Nothing` の JSON は `{"kind": "Nothing"}` です。プログラムの中での値の書き方は変わりません。

`tag=` を書けるのは、次の条件を満たす型だけです（[E0248](../errors/types.md#e0248)）。

- どの値も、レコードを 1 つ持つか、何も持たない。
- そのレコードに、`tag=` と同じ名前のフィールドが無い。
- キーの名前が `""` でも `"_tag"` でもない。

## 6.2.3 読むときの確認 {#check}

`Decoder.Json(T)` は、JSON が `T` の形をしているか、値が型の[条件](../language/types.md#refinement)を満たすかを確かめます。合わないときは `.err` になり、`message` が場所と理由を示します。

| `message` の例 | 意味 |
|---|---|
| `decode failed: expected Int at .id` | `id` が整数でない |
| `decode failed: missing at .name` | `name` が無い |
| `decode failed: email at .contact.address` | `address` が条件 `email` を満たさない |
| `decode failed: 1234567890123456800 is past the integers an Int holds at .id` | `id` が [`Int` の範囲](../stdlib/types.md#primitives)の外にある |

64 ビットの ID のように範囲の外になり得る値は、サーバーから文字列で送り、`Text` で受け取ります。

`T` に無いキーは読み捨てます。

プログラムの中にある文字列は、[`型.from-json(text)`](../stdlib/functions.md#from-json) で同じように確かめて読みます。

## 6.2.4 無いキーの扱い {#defaults}

| フィールドの型 | キーが無いときの値 |
|---|---|
| 既定値がある | 既定値 |
| `Option(T)` | `None` |
| そのほか | 読めない（`missing`） |

既定値は、型の定義でフィールドの後に `= 式` の形で書きます。保存した後に増やしたフィールドや、省略されることのあるフィールドに使います。

```kumiki fragment
type Settings = {name: Text, theme: Text = "light", columns: Int = 2}
```

- 使うのは、キーが無いときだけです。値が `null` や違う型のときは読めません。
- プログラムの中でレコードを作るときは、既定値のあるフィールドも省略できません。
- 式で `slot` は読めません（[E0304](../errors/reducers.md#e0304)）。型の条件を満たさない値は [E0249](../errors/types.md#e0249) です。
- 既定値を書けるのは、`type` の定義の中だけです。
