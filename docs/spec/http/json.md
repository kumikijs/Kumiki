# 6.2 JSON {#json}

The JSON that `Json(value)` sends and `Decoder.Json(T)` reads is decided by the type of the value.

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

The `User` above can be read from this JSON.

```json
{
  "id": 1,
  "nick": null,
  "role": "Admin",
  "contact": {"type": "Email", "address": "a@example.com"},
  "joined": "2026-03-07T10:00:00Z"
}
```

## 6.2.1 The Form of Each Type {#types}

| Type | JSON | Also read as it |
|---|---|---|
| `Text` | a string | — |
| `Int`, `Float` | a number | — |
| `Bool` | `true`, `false` | — |
| `Unit` | `null` | — |
| `Time` | a number of milliseconds | an [ISO 8601](../stdlib/values.md) string |
| a record | an object with a key for each field | — |
| `Option(T)` | `null` for `None`, and the JSON of `x` for `Some(x)` | a missing key, for `None` |
| a [union](#union) | the table below | the table below |
| `List(T)`, `Tuple(…)` | an array | — |
| `Map(K, V)` | an object whose keys are the keys as strings | — |
| `Set(T)` | an object with the members as keys and `true` as values | — |
| a `nominal` or refined type | as the type it is built on | as the type it is built on |

- `Bytes` and `File` cannot be sent in JSON. Send them as `Bytes` or `Multipart`.
- A type that holds a `Decoder` or an `EffectId` cannot be written in `Decoder.Json` ([E0204](../errors/types.md#e0204)).

## 6.2.2 Unions {#union}

| Kind of value | JSON | Example |
|---|---|---|
| carries nothing | its name as a string | `"Admin"` |
| carries values | an object with the name in `_tag` and the values in `_0`, `_1`, … | `{"_tag": "Circle", "_0": 1.5}` |
| its type has a `tag=` | the object of its record with one more key for the name | `{"type": "Email", "address": "…"}` |

- A name is compared as the type spells it. `"admin"` is not read as `Admin`.
- The form with `_tag` is read for every kind.
- A value in a `body` that may be of more than one union is [E0250](../errors/effects.md#e0250).

### `tag=` {#tag}

`tag=` names the key that says which kind a value is. It is written after the name of a union in its definition.

```kumiki fragment
type Shape tag="kind" = Circle({r: Float}) | Square({side: Float}) | Nothing
```

The JSON of `Circle({r: 1.5})` is `{"kind": "Circle", "r": 1.5}`, and that of `Nothing` is `{"kind": "Nothing"}`. How the values are written in the program does not change.

Only a type that meets these conditions takes a `tag=` ([E0248](../errors/types.md#e0248)).

- Each kind carries one record, or nothing.
- No such record has a field of the name in `tag=`.
- The name is neither `""` nor `"_tag"`.

## 6.2.3 Checks on Reading {#check}

`Decoder.Json(T)` checks that the JSON has the form of `T` and that its values meet the [conditions](../language/types.md#refinement) of the type. When they do not, the result is an `.err` whose `message` gives the place and the reason.

| Example of a `message` | Meaning |
|---|---|
| `decode failed: expected Int at .id` | `id` is not a whole number |
| `decode failed: missing at .name` | there is no `name` |
| `decode failed: email at .contact.address` | `address` breaks the condition `email` |
| `decode failed: 1234567890123456800 is past the integers an Int holds at .id` | `id` is outside the [range of `Int`](../stdlib/types.md#primitives) |

An id that can be outside that range, such as a 64-bit one, has to be sent as a string. Read it as a `Text`.

Keys that `T` does not have are dropped.

[`T.from-json(text)`](../stdlib/functions.md#from-json) makes the same checks on a text the program has.

## 6.2.4 Missing Keys {#defaults}

| Type of the field | Value when the key is missing |
|---|---|
| has a default | the default |
| `Option(T)` | `None` |
| any other | none, and the read fails (`missing`) |

A default is written `= expression` after a field in the definition of a type. Use it for a field added after values were stored, or one that the JSON may leave out.

```kumiki fragment
type Settings = {name: Text, theme: Text = "light", columns: Int = 2}
```

- It is used only when the key is missing. A `null` or a value of another type cannot be read.
- A record written in the program still needs every field, those with a default included.
- The expression cannot read a `slot` ([E0304](../errors/reducers.md#e0304)). A value that breaks the conditions of the type is [E0249](../errors/types.md#e0249).
- Only the definition of a `type` takes defaults.
