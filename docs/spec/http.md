# HTTP / Storage Effects

All interaction with the outside world is done via **effects**. This section describes the detailed specification of the effects provided by the standard library.

## 6.1 HTTP Common

### 6.1.1 capability

| capability | Corresponding HTTP method |
|---|---|
| `http.get` | GET |
| `http.post` | POST |
| `http.put` | PUT |
| `http.patch` | PATCH |
| `http.delete` | DELETE |

### 6.1.2 Standard effect

A program declares its own effect against the capability. The shape below is the one the toolchain expects for each method — the name is yours, the `cap` and the record are what the runtime dispatches on:

```kumiki fragment
effect http-get cap=http.get
                in={
                  url: Url,
                  params: Map(Text, Text),
                  headers: Map(Text, Text),
                  query: Map(Text, Text),
                  decode: Decoder
                }
                out=Result(Decoded, HttpError)

effect http-post cap=http.post
                 in={
                   url: Url,
                   params: Map(Text, Text),
                   headers: Map(Text, Text),
                   query: Map(Text, Text),
                   body: HttpBody(T),
                   decode: Decoder
                 }
                 out=Result(Decoded, HttpError)

# put / patch / delete have the same shape
```

`Decoded` and `T` stand for types the program chooses, here and in the storage declarations of [6.7](#_6-7-storage-effects): `Decoded` is the type the answer is decoded into (`User`, for `decode: Decoder.Json(User)`), and `T` the type of what the request carries — what a body's `Json` holds ([6.1.3](#_6-1-3-the-httpbody-type)), or the value a write stores and a query answers. A program's own declaration writes its types in their place: `body: HttpBody(Note)`, `out=Result(User, HttpError)`.

Every request fails with an `HttpError` ([6.1.4](#_6-1-4-the-decoder-type), [6.4.1](#_6-4-1-behavior)), whatever the effect declares, so an effect on `http.get`, `http.post`, `http.put`, `http.patch` or `http.delete` declares `out=Result(T, E)`, through any alias, with an `E` assignable to `HttpError`: `HttpError` itself, an alias of it, or a record of its fields. Any other `out=`, such as `out=Result(Me, Text)` or `out=Me`, is **[E0307](./errors.md#e0307-err-type-not-http-error)**: the failure that arrives is not the one it declares, and `app.http` routes a status only from an effect declared to fail with an `HttpError` ([6.3.2](#_6-3-2-global-handling-of-401)). `http.cancel` sends no request; it declares `out=Unit` ([6.4](#_6-4-cancellation)).

`params` fills `url`: each `{name}` in it, wherever and however often it is written, is replaced by the entry of that name, percent-encoded as `.url-encode` writes it ([Standard Library §2.2.6](./stdlib.md#_2-2-6-text)). A value so filled stays in the one path segment it is written in, whatever it holds: under `url: "/users/{id}"`, the id `a/b?c` requests `/users/a%2Fb%3Fc`, where `"/users/" + id` would request another path, with a query. A `{name}` no entry fills is sent as written, and the check warns of one it can see ([W0223](./errors.md#w0223-unfilled-path-param-warning)); an entry `url` does not name is ignored. `params` fills the request's `url` and not the `base-url`. A `url` written as a path stays one whatever `params` holds: with an empty `team`, `/{team}/{user}` requests the path `//evil.com` of the API for the user `evil.com`, and not the host `evil.com`.

No encoding makes `.` or `..` the name of a segment: a URL drops the first, and takes the second out of the path together with the segment before it. So neither reaches the server, and both fail the effect before any request is sent, with an `HttpError` whose `status` is `0`:

- a segment that `params` fills with `.` or `..`: `{id} is "..", which names no path segment`;
- a URL in which a `..` segment, written so or as `%2e%2e`, follows a named one, however the program built it: `"/users/../admin" climbs out of a path with ".."`. A relative `url` may still start with `..`, as `../data.json` does.

`query` is sent as the URL's query string, by every `http.*` method alike (get, post, put, patch and delete): each entry is URL-encoded (`URLSearchParams`, so a space becomes `+` and an `&` inside a value is escaped) and appended to `url`, after any query string `url` already carries and before a fragment. An empty `query` leaves `url` as written. The order of the entries in the query string is not guaranteed; do not rely on it.

`http.get` and the like **cannot be used unless declared** (capability guard). They must be enumerated in `app.caps`.

### 6.1.3 The HttpBody Type

```kumiki fragment
type HttpBody(T) = Json(T)
                 | Form(Map(Text, Text))
                 | Multipart(Map(Text, FormValue))
                 | Text(Text)
                 | Bytes(Bytes)
                 | Empty
```

`HttpBody(T)` is a standard-library type ([Standard Library §2.1.3](./stdlib.md#_2-1-3-domain-types-provided-by-the-standard-library)), generic in what `Json` carries. The runtime reads a body by its tag, so the name is reserved ([E0231](./errors.md#e0231-reserved-type-name)). A field declared `HttpBody(T)` takes these six variants and nothing else, and a `Json(…)` written there has its payload held to `T`: under `body: HttpBody(Note)`, `Json(note)` is a body, and the bare `note` is [E0202](./errors.md#e0202-emit-arg-type-mismatch) in an `emit`'s argument ([E0201](./errors.md#e0201-type-mismatch) elsewhere), `Expected HttpBody(Note) but got Note`. A variant a `let` binds is not judged where its name is written, nor is one of the program's own union bound the same way: the checker does not infer the type of its payload, so `let b = Json({id: "a", at: "noon"})` then `body: b` passes. `HttpBody` written without its argument is [E0210](./errors.md#e0210-type-arity-mismatch), and an effect that never sends `Json` still gives it one: `HttpBody(Unit)`.

Each variant is sent as what it names:

| variant | request body |
|---|---|
| `Json(v)` | [the JSON of `v`](#the-json-of-a-value); `Json` of `Unit` is `null` |
| `Form(m)` | `m` URL-encoded (`a=1&b=2`) |
| `Multipart(m)` | a `FormData` of `m`; a `FileV` entry is sent as the file, and a `FileV` that holds no file (a `File` decoded from JSON, which carries only its name, size and type) fails the effect with `HttpError{status: 0}` before any request |
| `Text(t)` | `t` as-is |
| `Bytes(b)` | the bytes of `b` |
| `Empty` | no body |

The handler sends a body by its tag alone, whatever type declares it: a value whose tag is `Json`, `Form`, `Multipart`, `Text`, `Bytes` or `Empty` is sent as that variant, and any other value (a record, a list, a bare `Text`) is sent as JSON, as `Json` would send it: `body: $1` with a `Text` input sends `"x"`, not `x`. To send raw text, write `Text($1)`. The JSON is that of the body's own type. Only a body no `HttpBody(T)` declares can be other than its variants: a `map-request`'s `body`, whose type is not checked ([6.6.1](#_6-6-1-request-fields)), or a `body` field the effect declares with another type, such as `body: Note`. A variant of such a type that shares one of those tags is sent as that variant too: under `body: Box`, where `type Box = Full(Int) | Empty`, `Empty` sends no body, and under a `type Payload = Text(Text) | Json(Int)`, `Text("a")` is sent as `a` and `Json(3)` as `3`. Only the value's own tag counts: the `Some(Text("a"))` of an `Option(Payload)` is sent as JSON.

A host provider for an `http.*` capability ([Standard Library §2.5](./stdlib.md#_2-5-standard-capabilities)) receives the body by its tag, with what `Json` holds already in that JSON: under `body: Json($1)`, a `$1` of `{nick: None}` reaches it as `{_tag: "Json", _0: {nick: null}}`, so it sends `JSON.stringify(body._0)`.

`GET` and `HEAD` send no body, whatever `body` holds. `http.get`'s request has no `body` field, so a `map-request` that writes one is refused ([6.6.1](#_6-6-1-request-fields)).

### 6.1.4 The Decoder Type

```kumiki snippet
Decoder.Json(User)   # decode the JSON body into a type
Decoder.Text         # keep it as a string
Decoder.Bytes        # keep it as a byte sequence
Decoder.None         # discard the response body
```

`T` is a type, though it is written where a value goes: each name in it resolves as it would in a declaration, and one that resolves to nothing is [E0117](./errors.md#e0117-undef-type). It is spelt as a declared type is, so a tuple of members is `Decoder.Json(Tuple(Note, Int))`; `(Note, Int)` is a tuple value, which is [E0241](./errors.md#e0241-tuple-as-type).

A JSON body holds data, so an opaque handle, a `Decoder` or an `EffectId`, anywhere in `T` is [E0204](./errors.md#e0204-effect-id-misuse), where it is written: `Decoder.Json(List(Decoder))` at its `Decoder`, `Decoder.Json(EffectId)` at the `EffectId`, and an alias or a generic that holds one, as `Box(Decoder)`, at its name.

`Decoder.Text` delivers the body as `Text`, read as UTF-8. `Decoder.Bytes` delivers the body's bytes as received, as `Bytes`, so a body that is not UTF-8 text arrives intact. `Decoder.None` delivers `Unit` and does not read the body. A request with no `decode`, or with a `null` one, is parsed as JSON, and the value is checked against no type, which is a warning where `out=` declares an answer ([W0236](./errors.md#w0236-unchecked-answer-warning)). A `decode` written in a `map-request` is checked against `Decoder` (below), but one built at run time, such as in a request a `fn` returns, is not; one that is none of these decoders fails the effect before any request is sent, with an `HttpError` whose `status` is `0` and whose `message` names the value, as in `decode is "TEXT", which is not a Decoder`. Whatever the decoder, the `body` of the `HttpError` a non-2xx response produces is `Some` of the response's text whenever its body was read.

Response decoding is type-safe at compile time, and at run time the body is checked against the declared type: its JSON syntax, its shape, and every predicate the type carries. A 2xx body that does not parse as JSON is an `HttpError` with the response's own `status`, a `message` that starts with `decode failed:`, and the response text in `body` (`Some(text)`). A response arrived, so it is not a connection error (`status: 0`) and it is not retried ([6.5](#_6-5-retry)). A 2xx with no body (such as 204) needs `Decoder.None`; otherwise the default decoder reports `decode failed:` with that status.

#### The JSON of a value {#the-json-of-a-value}

`Decoder.Json(T)` reads, and `Json(v)` sends, the JSON an API writes for a value of the type:

| type | JSON | also read as it |
|---|---|---|
| a record | an object of its fields | |
| `Option(T)` | `null` for `None`, and the JSON of `x` for `Some(x)` | a field the object does not have, for `None` |
| a variant that carries nothing | its name: `"Admin"` | |
| a variant of a union with a [`tag=`](./language.md#the-key-of-a-union-s-tag-in-json) | the object of the record it carries, with its name under that key: `{"type": "Email", "address": "…"}` | its name alone, when it carries nothing |
| any other variant, and a `Result` | `{"_tag": "Circle", "_0": 1.5}`: its name in `_tag`, and the JSON of each payload in `_0`, `_1`, … | |
| `List(T)`, `Tuple(T1, …)` | an array | |
| `Map(K, V)`, `Set(T)` | an object under the [stored keys](./stdlib.md#_2-2-2-set-t), a `Set`'s holding `true` under each member; a key that is a variant carrying nothing is its name: `{"Admin": 3}` | |
| `Time` | a number of milliseconds | text by the grammar of `Time.parse` |
| `Text`, `Int`, `Float`, `Bool`, `Unit` | a string, a number, `true` or `false`, `null` | |

With `type Role = Admin | Member`, `Decoder.Json({nick: Option(Text), role: Role})` reads `{"nick": null, "role": "Admin"}` and `{"role": "Admin"}` as `{nick: None, role: Admin}`, and `Json` of that value sends the first. A name is read as it is spelt: `"admin"` is no `Role`.

`None` is `null` only where that tells it from a `Some`. A `Some` whose own JSON is `null` or an `Option`'s variant is sent as `{"_tag": "Some", "_0": …}`: `Some(None)` of an `Option(Option(Int))` is `{"_tag": "Some", "_0": null}`, and so are `Some(())` and a `Some` of a number that is not finite, which JSON has no text for. A union of the program's own that has an `Option`'s two variants, such as `type Maybe = Some(Text) | None`, is written as the `Option` it reads as.

The form a value is written in is decided by the type the checker gives it: `$1` has the one `in=` declares, and in a body written out, each field, each item and each branch of an `if` or a `match` has its own. A variant written in a body is a value of the union that declares it. JSON may write it in two forms: `None` is an `Option`'s and also the one of a `type Level = None | Rough`, and a value may be of either of two unions alike but for their `tag=`. Then the body is [E0250](./errors.md#e0250-undecided-json), and a `fn` whose result type is the one meant settles it. Where the checker knows no type, as for the body of a request that is a `Map`, the value is written by what it holds: a `None` as an `Option`'s, and a variant under the key `tag=` names where every union that declares it names that one, or with its `_tag` otherwise. `Form`, `Multipart`, `Text` and `Bytes` carry no value of the program's types, and `query` and `params` are texts.

**The form the program holds a value in reads too.** `storage-write` and `indexed-write` store it as the program holds it ([6.7.2](#_6-7-2-the-declarations-localstorage)), with every variant, `Some`, `None` and `Admin` among them, an object whose `_tag` names it and whose `_0`, `_1`, … hold its payloads. `Decoder.Json(T)` reads such an object wherever `T` has a variant, whichever capability it reads for, so what an earlier build stored or an API was sent still reads: `{"_tag": "None"}` is `None`.

#### What `Decoder.Json(T)` checks {#what-decoder-json-t-checks}

The parsed value is checked against `T` position by position. A record is a plain object holding every field the type declares, each of that field's type; one it does not have is read as the [field's default](./language.md#a-field-s-default) when the type gives it one, and as `None` when the field is an `Option`. A `List` is an array of its element type, a `Tuple` an array of exactly its types, a `Map` a plain object whose values are of its value type and whose keys are stored as its key type stores them ([Standard Library §2.2.2](./stdlib.md#_2-2-2-set-t)), so `"07"` is no key of a `Map(Int, V)`, and a `Set` a plain object holding `true` under each of its members. A plain object is one whose prototype is `Object.prototype` or `null`, in whichever realm made it, so the `Uint8Array` a read of storage's tagged form gives back for a `Bytes`, or a `Date` or JS `Map` an IndexedDB clone holds, is no record, `Map` or `Set`. A key type with no text of its own is stored as `"null"` for `Unit` and as its JSON for `Bytes` and `File`, the way a structured key is, so those are the only keys a `Map` or `Set` of one takes. An `Option`, a `Result` and a value of a union are one of the forms [above](#the-json-of-a-value). A `nominal` type is checked as its base. `Int` is a whole number, `Float` any number, `Text` a string, `Bool` `true` or `false`, `Unit` `null`, and `Bytes` only a value that holds bytes, as a read of storage's tagged form gives back; JSON text holds none. An `Int` may also be a number that is not finite, which one computed from a `Float` can be (`(-1.0).sqrt.floor` is `NaN`) and storage keeps. A structured key stores such a number as `null` ([Standard Library §2.2.2](./stdlib.md#_2-2-2-set-t)), so inside one an `Int`, `Float` or `Time` position also takes `null`, and a `Bytes` is the plain object it reads back as. A key is the text the program stores it under, so a variant inside one, `None` included, is only the object whose `_tag` names it. A generic that applies itself to a growing argument, such as `type Nest(A) = {v: A, next: Option(Nest(List(A)))}`, is a new type at every level, so the check enters it 32 times, the nearest positions first, which is 32 levels down where it applies itself once, and `Json(v)` writes it as far: a position past that goes unchecked and is handed on as it came: a `Time` there is not read from text, and it keeps every key (see below). A refinement along such a type in a slot is [E0803](./errors.md#e0803-unimplemented-refinement) instead, but every type has a shape to check, so a diagnostic here would refuse a `Decoder.Json` of such a type however shallow the values it reads. Every predicate `T` carries is then checked, at every position it is written at — the check a write to a slot of type `T` gets ([§10.3.3](./runtime.md#_10-3-3-batching)).

A value `T` refuses is the same `HttpError`. Its `message` names the first position, in the order the type lists them, that does not fit, and what belongs there: `decode failed: expected Int at .id` for a field of the wrong type, `decode failed: missing at .name` for an absent one, `decode failed: expected User` for a body that is no record, and `decode failed: uuid at .id` for a refused predicate. What is neither `null` nor a `T` is no `Option(T)`: `decode failed: expected Option(Text) at .nick`. Under a `tag=`, an object with no tag is `missing` at its key, and one whose tag names no variant is refused there: `decode failed: expected Contact at .type`. The shape is checked before the predicates. A value nested deeper than the check can walk, such as a recursive type's text nested tens of thousands of levels deep, is refused the same way, with the error the walk stopped on after `decode failed: `.

JSON has no time, so a `Time` position — a `Time`, or a `nominal` or `where` over one — reads text by the grammar of `Time.parse` ([Standard Library §2.2.8](./stdlib.md#_2-2-8-time)): ISO 8601 text in that grammar is the instant it names, and a JSON number is that many milliseconds, a whole number or, as storage restores one, a number that is not finite. Anything else is refused at that position, a number written as a string included: `"1772877600000"` is no text `Time.parse` reads, so `{"at": "1772877600000"}` is `decode failed: expected Time at .at`, and so is an offset without its colon (`"+0000"`). What the check hands on holds the instant where the text was, so `.ok` receives a `Time` that `plus`, `diff`, `to-ms` and the comparison operators read. So does a `T` that is a `Time` itself: the body `"2026-03-07T10:00:00Z"` read as a `Time` is that instant.

What the check accepts it hands on as a value it builds, holding only what `T` declares: each record holds the fields its type declares and no other key, and each variant its `_tag` and that variant's payloads. `{"_tag": "a", "n": 1, "note": "x"}` read as a `{n: Int}` is `{n: 1}`, and `{"_tag": "None", "_0": 1}` read as an `Option(Int)` is `{"_tag": "None"}`. So `show` and `==` see a value of `T`: the record is `==` to the `{n=1}` the program builds, and `.show` is `{n: 1}`. A `File` keeps `_file`, the runtime's handle on the picked file, beside its three fields ([Standard Library §2.1.3](./stdlib.md#_2-1-3-domain-types-provided-by-the-standard-library)), and a `Route` keeps `childPattern`, the pattern of the sub-route the runtime matched under a nested route ([Routing §3.6](./routing.md#_3-6-nested-routes)), so a `route` the program stored reads back as the one it held. A `Map` keeps every key and a `Set` every member, since those are its data, not fields. The key that matters most is `_tag`, which the runtime marks a variant with ([E0240](./errors.md#e0240-reserved-field-name)): a record that kept it would read as a variant, and `show` would render the record above as `a`. A structured `Map` key or `Set` member is not read without such a key, nor with a default in place of a field it does not have: one with fewer keys is another key, so one that holds a key its type does not declare is refused at that key as `expected <T>`. A `Set(T)` or `Map(T, V)` stored when `T` declared a field it no longer does therefore makes the whole read `.err`, where a `T` stored then reads without that field. Each position the check reads is built for that position alone, so one object at two positions is read as two: with `u` the object `{"id": 1, "name": "x"}`, `{a: u, b: u}` read as `{a: {id: Int, name: Text}, b: {id: Int}}` is `{a: {id: 1, name: "x"}, b: {id: 1}}`, whichever field the type declares first. A `Bytes`, a `File`'s `_file`, and a position past the 32 levels above are handed on as they came. The value the check is given is left as it was, its text and its undeclared keys included, whether the check accepts it or not.

A host provider registered for a read capability (`http.*`, `storage.read`, `session.read`, `indexed.read`; [Standard Library §2.5](./stdlib.md#_2-5-standard-capabilities)) receives this check as the request's `decode`, a function: given the parsed value it answers as a provider does, `{kind: "ok", value}` with the `T` it read when the value is one, and `{kind: "err", value}` with the failure (`{kind, args, path}`, whose `kind` is the refused predicate, `expected <T>` (such as `"expected Int"`), or `missing`) when it is not. That `value` is what the check hands on above, with each instant it read from text and none of the keys `T` does not declare, so the provider delivers it: an `http.*` provider as the `value` of its own `ok`, and one for `storage.read`, `session.read` or `indexed.read` inside the `Some` that read answers. The value the provider gave `decode` is left as it was, so delivering that one instead hands on text where an instant belongs and the keys `T` does not declare, and nothing checks what a provider delivers again. `decode` reads a frozen value as any other, and one object at two positions as two. It throws, rather than answering, on a value nested deeper than it can walk. `decode` is the string `"json"` only for an argument that names no type.

`Decoder` is the type of these four, and nothing else is one ([Standard Library §2.1.3](./stdlib.md#_2-1-3-domain-types-provided-by-the-standard-library)). It is the type the request records of [6.1.2](#_6-1-2-standard-effect), [6.7.2](#_6-7-2-the-declarations-localstorage) and [6.7.4](#_6-7-4-sessionstorage-indexeddb) give their `decode`, so an effect can take its decoder in its input, and a `fn` can answer one: `fn pick(raw: Bool) -> Decoder = if raw then Decoder.Text else Decoder.Json(Note)`. A value of any other type where a `Decoder` is declared is [E0201](./errors.md#e0201-type-mismatch), and [E0202](./errors.md#e0202-emit-arg-type-mismatch) in an `emit`'s argument: `emit storage-read({key: "note", decode: "TEXT"})` is `Expected Decoder but got Text` at `"TEXT"`. A `map-request`'s `decode` is held to it too ([6.6.1](#_6-6-1-request-fields)), and so is the `decode` an effect with no `map-request` declares in its `in=`, since that input is the request: `in={key: Text, decode: Text}` is E0201 at its `Text`. A `Decoder` has no members and no operators, and is neither rendered, nor a `Map` key or `Set` element, nor decoded from JSON, which an `EffectId` is not either ([E0204](./errors.md#e0204-effect-id-misuse)).

### 6.1.5 Common props (auto-applied)

All HTTP effects automatically apply the following:

- `Accept: application/json` (when the Decoder is Json, as it is when the request names none)
- `Content-Type: application/json` (when the body's tag is `Json`, or none of HttpBody's)
- `Content-Type: application/x-www-form-urlencoded` (when Form)
- `Content-Type: multipart/form-data` (when Multipart; written by fetch itself, so that it carries the boundary)

The runtime sets no `User-Agent`, since a browser does not reliably let a script set it.

User-specified headers take precedence: `app.http.headers` over the defaults above, and the effect's own `headers` over `app.http.headers`. A header name is compared case-insensitively at every step, so an effect's `content-type` replaces both a global `Content-Type` and the default one, and each header is sent with exactly one value.

The one exception is `Multipart`: a `Content-Type` the program sets on it is dropped, because the header must carry the boundary that only fetch knows. `multipart/form-data` without that boundary cannot be parsed by the server.

---

## 6.2 HTTP Usage Examples

### 6.2.1 GET

```kumiki fragment
type UserId = nominal Text where uuid
type User   = {id: UserId, name: Text, email: Email}

slot users     : Map(UserId, LoadResult(User)) = {}
slot apiBase   : Url                           = "https://api.example.com"

effect loadUser cap=http.get
                in=UserId
                out=Result(User, HttpError)
                policy=latest-per-key($1)
                retry=exponential(3, 200ms, 2.0)
                map-request={url: apiBase + "/users/{id}", params: {"id": $1.show}, decode: Decoder.Json(User)}

reducer fetchUser
    on=ui.click(LoadBtn)
    do= users[$el.userId] := Loading
        emit loadUser($el.userId)
```

`emit loadUser(id)` sends the request its `map-request` builds from `id`. The effect's name carries no URL, so an effect whose input is not the request itself always writes a `map-request` ([6.6 High-Level Wrappers](#_6-6-high-level-wrappers)); without one, `in=UserId` is [E0309](./errors.md#e0309-incomplete-request).

### 6.2.2 POST

```kumiki fragment
effect createTodo cap=http.post
                  in={text: Text}
                  out=Result(Todo, HttpError)
                  policy=queue
                  map-request={url: "/api/todos", body: Json($1), decode: Decoder.Json(Todo)}

tile NewTodoForm = form(input(bind=draft))

reducer add
    on=ui.submit(NewTodoForm)
    do= emit createTodo({text: draft})
        draft := ""

reducer added
    on=createTodo.ok($todo, _)
    do= todos[$todo.id] := $todo
```

---

## 6.3 Authentication

### 6.3.1 Injecting Global Headers

In `app.http` you can declare headers that are automatically applied to every HTTP effect that requests the app's own API (its `base-url`, or the page's origin — see below):

```kumiki fragment
app App
    caps   = [http.get, http.post, storage.read]
    routes = {"/" -> Home, "/404" -> NotFound}
    init   = [loadSession()]
    http   = {
        base-url: "https://api.example.com",
        headers: {
            "Authorization": fmt("Bearer {0}", session.get-or("anon"))
        },
        on-401: handleUnauthorized
    }
```

| http field | Meaning | Evaluated |
|---|---|---|
| `base-url` | Base for relative URLs — a `Text` or a type built on `Text` (`Url`, `Email`, `Uuid`, …) | per request |
| `headers` | Applied to every request to the `base-url`'s origin, or the page's where there is none (below) — a `Map(Text, Text)`, the type of a request's own `headers` | per request |
| `timeout` | Default timeout, a number of milliseconds from 1 to 2147483647 — anything assignable to `Int`: an `Int`, a `Duration`, a user `nominal Int` | per request |
| `credentials` | fetch credentials mode (default in [§6.9](#_6-9-default-settings); under a `base-url`, only to its origin — below) — a `Text`, one of `omit` / `same-origin` / `include` | per request |
| `on-401` | Reducer that receives a 401 (resolved by the compiler — an unknown name is [E0102](./errors.md#e0102-undef-reducer)) | resolved at compile time |
| `on-403` | Reducer that receives a 403 (same) | resolved at compile time |
| `on-5xx` | Reducer that receives a 5xx (same) | resolved at compile time |

`base-url` and a request's `url` ([§6.1.2](#_6-1-2-standard-effect)) make the URL that is fetched:

- With no `base-url`, or an empty one, every url is fetched as written.
- A base that carries a `?` or a `#` has the url appended to it as written, whatever the url: `https://api.example.com/search?q=` with `term` fetches `https://api.example.com/search?q=term`, and `https://proxy.example.com/?url=` with `https://target/x` fetches `https://proxy.example.com/?url=https://target/x`.
- Under any other base, an **absolute** url is fetched as written. A url is absolute when it starts with a scheme — an ASCII letter, then zero or more ASCII letters, digits, `+`, `-` or `.`, then `:` (`https:`, `data:`) — or with `//` (protocol-relative). A first segment of that shape up to its `:` reads as a scheme, so a path like `users:search` is written `/users:search`; `1a:b` and `a_b:c` are not of that shape, and are relative.
- Any other url is **relative**. Unless it is empty or starts with `?` or `#` (below), it is joined to the base with exactly one `/` between them, whether the base ends in `/` and whether the url starts with one: under `https://api.example.com` and under `https://api.example.com/`, both `/items/1` and `items/1` fetch `https://api.example.com/items/1`.
- A base that carries a path is a **prefix**: `https://api.example.com/v1` with `/users` fetches `https://api.example.com/v1/users`. The url is not resolved against the base the way a browser resolves a link (`new URL("/users", base)`), which would drop `/v1`; a request for another path on the host writes its whole URL. A base that is only a path is joined the same way: `/api` with `users` fetches `/api/users`.
- An empty url, or one that starts with `?` or `#`, is appended to the base as written: `https://api.example.com/items` with `?page=2` fetches `https://api.example.com/items?page=2`.

`query` is appended to the URL this gives ([§6.1.2](#_6-1-2-standard-effect)).

`headers` go only with a request to the app's own API: one on the origin of the `base-url` — its scheme, host and port — or, with no `base-url`, on the page's. That is a url joined to the base, or an absolute url on that origin; a base that cannot be read as a URL has no origin a request is on. A relative url, with no base or a path-only one, is read as `fetch` reads it, against the document's base URL, so it is on the page's origin unless a `<base href>` in the page names another. A sandboxed frame has no origin, and its `about:srcdoc` stands on the one it takes its base URL from. A request to any other origin carries no global header, so a token in `headers` never leaves that origin; such a request names what it needs in its own `headers`. An app whose API is on another origin than its page therefore writes that origin as its `base-url`; where it writes none, the first request the headers are withheld from logs a console warning that says so.

`credentials` follow the same rule under a `base-url`, and a request to any other origin has the default ones ([§6.9](#_6-9-default-settings)). With no `base-url` they go with every request: they only say whether the browser sends the cookies it holds, each of which goes to its own origin alone.

Every field that takes a value takes an **expression**, and may read a slot. All
four are evaluated **when a request is made**, not when the app is built: a
reducer that writes the slot changes what the next request is made with, and
nothing has to be remounted for it to take effect. So `base-url: endpoint`
switches host the moment `endpoint` is assigned, and
`headers: {"Authorization": fmt("Bearer {0}", session.get-or("anon"))}` carries
the session that is current at the request rather than the one that was current
at mount.

The three reducer names are the exception, and are not values at all: they are
resolved once, by the compiler, against the `reducer` definitions. The reducer
each one names is handed the `HttpError` and nothing else, so what it reads is
checked against that call ([§6.3.2](#_6-3-2-global-handling-of-401)).

What is checked in the four expressions is the names and the values. A name
that resolves to nothing is [E0103](./errors.md#e0103-undef-ref-undef-slot), reported where it is
written. A value of the wrong type is [E0201](./errors.md#e0201-type-mismatch), reported at the
field unless a bullet below says otherwise:

- `base-url` takes anything assignable to `Text` — a type built on `Text`,
  such as `Url`, included.
- `headers` takes anything assignable to `Map(Text, Text)`, the type of a
  request's own `headers` ([§6.1.2](#_6-1-2-standard-effect)): a literal
  `{"Name": value}` whose every value is a `Text`, or any other expression of
  that type — a slot, a `fn` call. A key or value in the literal that is not a
  `Text` is reported where it is written, and anything that is not a map at the
  field, or at the `if` branch that yields it. The keys are quoted:
  `{Content-Type: "application/json"}` with bare keys is a record, not a map,
  and is E0201 at the field. The runtime spreads the value into each request's
  headers: a number spreads to nothing and a string to headers named `0`, `1`,
  … — either way not one intended header reaches the request.
- `timeout` takes anything assignable to `Int`, read as milliseconds. A
  `Duration` is one (it is milliseconds at run time), and so is a user
  `nominal Int`; a `Float` is not. A `Text` would reach `setTimeout` as `NaN`
  and abort every request before it can answer. The milliseconds are ones a
  timer can hold: every literal that reaches the field must be from `1` to
  `2147483647` (2^31 − 1), since `setTimeout` fires the abort at once for `0`
  or less, and for a longer delay too — a browser wraps it below `0` and Node
  shortens it to 1 ms — with the same effect.
- `credentials` takes anything assignable to `Text`, and every literal that
  reaches the field must be one of the three Fetch modes, since a browser
  refuses a request whose init names any other.

What is compared is the type, and for `timeout` and `credentials` the literals
too. A literal reaches the field as the field's own value, or as what a branch
of an `if`, an arm of a `match` or the body of a `let … in` yields, at any
depth, and is reported where it is written; `-1`, a number with a minus before
it, is a literal. Its type is compared first, so `timeout: -5.5` is reported as
a `Float`. A value computed any other way — a slot, a name bound by `let`,
arithmetic such as `1 - 1`, a call such as `Duration.ms(0)`, a concatenation —
is decided at run time, so one of the right type is accepted whatever it will
hold. A request that finds a `timeout` outside `1` to `2147483647`, or a
`credentials` that is none of the three modes, is made with the default of
[§6.9](#_6-9-default-settings) in its place, and `console.error` names the field
and the value. Each request reads the field again, so each one made while the
value stands logs it, an attempt `retry` makes included, and the first made after
a reducer has corrected the slot uses it.

### 6.3.2 Global Handling of 401

```kumiki fragment
reducer handleUnauthorized
    on=app.http-401
    do= session := None
        emit navigate({path: "/login", params: {}, query: {}})
```

`app.http-401` is **automatically routed** to the reducer specified by `app.http.on-401`. A failed result whose status `on-401`, `on-403` or `on-5xx` routes reaches the reducer it names after the failing effect's own `.err` reducers, and runs it once: when that reducer is one of them, as `refreshFailed` is under `on-5xx: refreshFailed` with `reducer refreshFailed on=refresh.err($e, _)`, a 5xx from `refresh` runs it as the `.err` reducer and not again.

The runtime calls the reducer `on-401`, `on-403` or `on-5xx` names with the `HttpError` the response failed with as `$1` and the input the failed effect was emitted with as `$2`, and hands it nothing else, whatever that reducer's own trigger is. The reducer to name is one declared on `app.http-401`, `app.http-403` or `app.http-5xx`, as above. Any of the three takes the call for any status, so one reducer may be named by both `on-401` and `on-403`, whichever of the three it is declared on.

Only a failure of an effect declared to fail with an `HttpError` takes the call: one whose `out=`, through any alias, is a `Result` whose error type is assignable to `HttpError`, as `out=Result(Me, HttpError)` is, and `out=MeResult` for `type MeResult = Result(Me, HttpError)`. Any other effect's failure reaches its own `.err` reducers alone, even when its value carries a `status`. An effect on an HTTP request capability is always declared to fail with an `HttpError` ([6.1.2](#_6-1-2-standard-effect)), so such an effect is one on another capability: `track` on a capability of the program's own, declared with `out=Result(Unit, Refusal)` for `type Refusal = {status: Int, message: Text}`, reaches no reducer `on-401` names, whatever status it fails with.

A reducer on any trigger takes the call unless it reads a value the call does not hand it. It is [E0201](./errors.md#e0201-type-mismatch) at the name the field writes when:

- its trigger is an effect's `.ok` or `.err` that binds `$1` to a name, and gives `$1` a type an `HttpError` is not assignable to: an `.ok`'s `T` of `out=Result(T, E)`, or the `Text` of a storage, session or indexed effect's `.err`. `on=refresh.ok($m, _)` as the `on-401` handler runs `session := $m.name` with `$m` holding the `HttpError`, which has no `name`. A trigger that binds no `$1`, such as `on=refresh.ok(_, _)` or `on=logout.ok()`, hands the body nothing to misread;
- its trigger is an effect's `.ok` or `.err` that binds `$2` to a name, and an effect whose failure takes the call has an `in=` not assignable to that effect's. The bind has the type of its own effect's input, and the call passes the input of whichever effect failed: with `save` on `in=Note` and `send` on `in=Int`, `on=save.err(_, $note)` as the `on-5xx` handler runs `size := $note.size` with `$note` holding the `Int` a failed `send` was emitted with. Where every effect whose failure takes the call has an input of that type, the bind holds one whichever fails, and the reducer takes the call;
- its body reads `$event`, `$el` or `$route`, none of which the call fills, so `on=ui.input(Draft)` with `draft := $event.value` stores `undefined`. A name the body declares itself, as in `let $event = …`, is its own.

---

## 6.4 Cancellation

A newer emit cancels the running request of the same effect under `policy=latest`, `policy=latest-per-key(...)` and, for an effect that reads, `policy=debounce(...)` ([6.4.2](#_6-4-2-what-a-policy-does-with-a-running-request)). Manual cancellation is:

```kumiki fragment
slot searchEffectId : EffectId = EffectId.none

effect cancel cap=http.cancel in=EffectId out=Unit

reducer startSearch
    on=ui.input(SearchBox)
    do= let id = emit fetchResults(query)
        searchEffectId := id

reducer cancelSearch
    on=ui.click(CancelBtn)
    do= emit cancel(searchEffectId)
        searchEffectId := EffectId.none
```

`emit` used as an expression returns the dispatched effect's `EffectId` (see [stdlib §2.1.1.1](./stdlib.md#_2-1-1-1-effectid)). The `EffectId.none` sentinel makes `emit cancel(EffectId.none)` a safe no-op.

The id an `emit` yields names the request that emit starts or, when the policy drops the emit, the request that absorbed it. What else it names depends on the effect's policy:

- **`policy=latest` and `policy=latest-per-key(<expr>)`** run one request per key, and the id is that key's: `<effect-name>:<key>`. `<key>` is `_` under `latest`. Under `latest-per-key` it is that expression, **evaluated once, where the `emit` runs**: a slot it reads has the value the reducer body has written up to that statement, and a write later in the same body is not seen. The dispatcher runs the request under that same key, so the id names the request the `emit` started even when the body goes on to write the slot the key reads. The key is the policy's alone: the reducer the result reaches binds the effect's whole input beside the result, so `on=save.ok(_, $note)` under `latest-per-key($1.id)` reads the id as `$note.id` ([language §1.6.5](./language.md#_1-6-5-positional-binding)). A later emit under the same key aborts that request and runs its own under the same id, so a cancel through either id aborts the one that is running. An `app.init` entry is emitted outside any reducer body; its key is evaluated when it is dispatched, against the slots' values at that moment. A panic in that key is the program's failure, not the mount's: it is reported as a throw past a request's launch is ([runtime §10.4.5](./runtime.md#_10-4-5-delivery-of-results)), to `console.error` and to `app.error` under `category: "effect"` with `location` `effect "<name>"`, and with an `episode-id` that is `None` unless the host's episode logger has an episode open as the mount runs ([Lifecycle §7.2.3](./lifecycle.md#_7-2-3-the-app-error-reducer)). That entry's request does not run; the entries after it are still dispatched, and the app mounts. A `latest-per-key` key is written the way a Map key is stored ([stdlib §2.2.2](./stdlib.md#_2-2-2-set-t)) — a primitive as its text, a record, tuple, `List`, `Map` or variant as its JSON with each record's fields in sorted order — so two emits share an id exactly when their keys are `==` (whatever its declared type, not for a non-finite number), and a key type for which that does not hold is [E0233](./errors.md#e0233-policy-key-type) ([language §1.5.2](./language.md#_1-5-2-semantics)).
- **Every other policy** — none, `queue`, `debounce`, `throttle`, `once` — makes each `emit` a request of its own, with an id of its own that no other emit yields: two emits of one effect, from one reducer body or from two, yield two ids, and cancelling the request one of them starts leaves the other's as it is. The id is `<effect-name>#` followed by a new id from the generator `<T>.fresh()` draws from ([stdlib §2.4.1](./stdlib.md#_2-4-1-id-generation)), recorded as an `effect-id` read of its own ([runtime §10.5.1](./runtime.md#_10-5-1-structure-of-an-episode)), so a replayed reducer body yields the id the recorded one did.

An emit the policy **drops** starts no request, and its id names the request that absorbed it: under `throttle`, an emit inside the window names the request that opened the window; under `once`, an emit of an input already seen names the request that input launched; under `debounce`, an emit that a later one replaced names what the later one names, whether it was still waiting on the timer or was a read already running ([6.4.2](#_6-4-2-what-a-policy-does-with-a-running-request)). So `lastId := emit work(x)` followed by `emit cancel(lastId)` reaches the request the policy kept, whichever emit `lastId` came from. Once that request settles, a dropped id names nothing, as a settled one does.

An `effect ... cap=http.cancel` must declare `in=EffectId out=Unit`; any other shape is rejected at compile time ([E0303](./errors.md#e0303-invalid-cancel-target)).

### 6.4.1 Behavior

- A cancel against an unknown / already-completed `EffectId` is a silent no-op (cancellation is an idempotent intent, not a contract violation), and the episode log records it as an `effect-cancel` step marked `"released": false` ([runtime §10.5.1](./runtime.md#_10-5-1-structure-of-an-episode)). An id no emit can have yielded is a mistake rather than a late cancel, and a mount that listens is told of it: `kumiki dev` writes it to `console.warn`, and `kumiki run` prints it under the step ([runtime §10.3.12](./runtime.md#_10-3-12-reconcile-diagnostics)). A production mount, which does not listen, stays silent. A program holds no such id of its own making, since an `EffectId` comes only from an `emit`; it can hold one across a hot reload that renamed the effect or changed its policy, or from a host that wrote the slot.
- The cancelled effect's `.err` reducer fires with `{status: 0, message: "aborted", body: None}` so the same `HttpError`-shaped path covers both abort and network failure. This normalization also applies to the automatic cancellations triggered by `policy=latest` / `policy=latest-per-key`. A read that a newer one replaces under `policy=debounce` runs no `.err` reducer ([6.4.2](#_6-4-2-what-a-policy-does-with-a-running-request)). `status: 0` means no HTTP response arrived — the same value a timeout and a network failure report — and it is a value of `HttpStatus`, which admits it ([stdlib §2.1.3](./stdlib.md#_2-1-3-domain-types-provided-by-the-standard-library)), so a slot holding the `HttpError` accepts it.
- An `HttpError`'s `body` is an `Option(Text)`. It is `Some` of the response's body text whenever a response arrived and its body was read: a status outside 2xx, and a 2xx whose body does not decode ([6.1.4](#_6-1-4-the-decoder-type)). An empty body is `Some("")`, not `None`. `body` is `None` when no response arrived — an abort, a cancellation, a timeout, a network failure, a request body that cannot be sent, all with `status: 0` — and when a response arrived but its body could not be read. That error keeps the response's own `status`, a 2xx's included, so a 2xx is not retried ([6.5](#_6-5-retry)), unless what stopped the read is the request's own cancellation or timeout: that is the `aborted` error above, whatever the status.
- A cancel acts on the one request its id names. Any other request of the same effect that is in flight keeps running and delivers its own `.ok` / `.err`.
- Under `queue`, a cancel affects only the entry its id names. An entry still waiting is removed from the queue: its request is never made and no `.err` fires. An entry that is running is aborted like any in-flight request, and the queue goes on with the next entry. Every other entry runs as it would have.
- A cancel with the id of an emit still waiting on its `debounce` timer, or of an emit that one replaced, clears that timer, so the pending-but-not-yet-issued request never lands and no `.err` fires. This holds from the emit on: a cancel that a reducer the release's report runs (such as an `app.error` reducer) emits while the emit is still releasing the request it replaced, before its timer is set ([runtime §10.4.5](./runtime.md#_10-4-5-delivery-of-results)), keeps that timer from being set. A request the timer has already fired is a request of its own: a cancel through the id of a later emit, still waiting on the timer, leaves it running.
- A `throttle` window marker is **left intact** by cancel — the request that opened the window has already launched (a cancel through its id, or through the id of an emit the window dropped, aborts that in-flight request), and clearing the marker would let an immediate next emit slip past the rate limit before the window closes.

### 6.4.2 What a policy does with a running request

A slow answer to an older request can come after the answer to a newer one. What an emit does with a request of the same effect that is still running is the policy's to say:

| policy | What becomes of the running request |
|---|---|
| none | It goes on. Both deliver their results, in the order the answers come. |
| `latest` | Aborted, read or write. Its `.err` reducer runs, with `aborted`. |
| `latest-per-key(k)` | The same, for a request of the same key. One of another key goes on. |
| `queue` | It goes on. The newer request starts once it is over. |
| `debounce(d)` | A **read** is aborted when the newer request launches, and no reducer of it runs. A **write** goes on, and both deliver their results. |
| `throttle(d)` | It goes on. Inside the window the newer emit is dropped, and after it both deliver their results. |
| `once` | It goes on. An emit of the same input is dropped, and one of another input delivers its own result. |

A read is an effect of `http.get`, `storage.read`, `session.read`, `indexed.read`, `clipboard.read` or `geo.read`. Every other capability counts as a write, one that `kumiki.caps.json` registers included, since it may change something, and a change is not to be given up halfway because another one follows. A read that the program cancelled before the newer request launched is over by then: its `.err` reducer runs as [6.4.1](#_6-4-1-behavior) says, and its id does not name the newer request.

So a search that asks as its user types needs `debounce` alone, and compares nothing in its reducer:

```kumiki
slot query : Text = ""
slot found : Text = ""

effect search cap=http.get
              in=Text
              out=Result(Text, HttpError)
              policy=debounce(300ms)
              map-request={url: "/api/search", query: {"q": $1}, decode: Decoder.Text}

reducer typed on=ui.input(Query)     do= emit search($event.value)
reducer shown on=search.ok($text, _) do= found := $text

tile Query = input(bind=query, type="search") {aria-label: "Search"}
tile Home  = column(Query, text(found))

app Search caps=[http.get] routes={"/" -> Home} init=[]
```

- The older request runs until the newer one launches, not until the newer emit. An answer that comes while the user is still typing is shown, and an emit cancelled before its timer fires takes nothing with it.
- The replaced read is over as an emit replaced before the timer fired is: neither `.ok` nor `.err` runs, it makes no further `retry` attempt, and its episode records an `effect-cancel` ([runtime §10.5.1](./runtime.md#_10-5-1-structure-of-an-episode)).
- A search sent with `http.post` counts as a write. Its reducer tells an older answer by the input it was sent with: `reducer shown on=search.ok($text, $q) do= if $q == query then found := $text`.
- Writes whose order matters take `queue`. Two debounced writes that are both under way reach the server in no order Kumiki can promise.

Working example: [82-debounced-search](https://github.com/kumikijs/Kumiki/blob/main/packages/examples/features/82-debounced-search.kumiki).

---

## 6.5 Retry

```kumiki fragment
effect loadCritical cap=http.get
                    in=Text
                    out=Result(Text, HttpError)
                    retry=exponential(5, 500ms, 2.0)
                    map-request={url: $1, decode: Decoder.Text}
```

| retry | Behavior |
|---|---|
| `none` | Do not retry (default) |
| `linear(N, ms)` | At most N attempts, with ms before each one after the first |
| `exponential(N, initial-ms, factor)` | At most N attempts, with initial-ms before the second and factor times the previous wait before each one after it, up to 2147483647 ms ([Language §1.5.2](./language.md#_1-5-2-semantics)) |

`N` counts every request sent, the first included, so `N` attempts are at most `N - 1` retries. `exponential(3, 200ms, 2.0)` sends at most three: the first at once, the second 200 ms after the first fails, and the third 400 ms after the second fails. An effect whose last attempt fails delivers that attempt's `.err`. An `N` of 1 or 0 sends one request, as `none` does.

On an HTTP effect, retries only target **5xx and connection errors**. 4xx is not retried (by specification), and neither is a 2xx whose body cannot be read ([6.4.1](#_6-4-1-behavior)), does not parse as JSON, or holds a value `T` refuses ([6.1.4](#_6-1-4-the-decoder-type)): the server already accepted the request, so a retry would duplicate its effect. Nor is a request that fails before it is sent, though its `status` is `0` as a connection error's is: a url that climbs out of its path with a `..` ([6.1.2](#_6-1-2-standard-effect)), a request body that cannot be sent ([6.1.3](#_6-1-3-the-httpbody-type)) and a `decode` that is no decoder ([6.1.4](#_6-1-4-the-decoder-type)) each fail every attempt the same way.

`retry=` is accepted on every effect but an `http.cancel` one, and what it reads is the err as `.err` would get it: a numeric `status` in it decides as above, so the `{status: 404, …}` a host provider of an HTTP or a custom capability answers is not retried, and its `{status: 503, …}` is. **An err with no numeric `status` is retried, whatever it says.** That is every `Text` a storage, session or indexed effect fails with ([6.7](#_6-7-storage-effects)), a host provider's failure there included, since its err is read as its `Text` first and a `status` in it does not count, and a custom capability's err such as `{message: "denied"}`. Nothing in such an err tells a failure that passes from one that comes back, so declare `retry=` there only for an effect whose next attempt can go differently: a full store fails all N attempts, and its `.err` waits for the last of them. An invoke that throws and an answer that is not `{kind, value}` are not retried on any capability ([stdlib §2.5](./stdlib.md#_2-5-standard-capabilities)).

A request waiting between attempts stops waiting at once when it is cancelled: by `http.cancel` ([6.4](#_6-4-cancellation)), by a newer emit under `policy=latest`, or by a newer emit for the same key under `policy=latest-per-key`. Its `.err` fires right away, before any request emitted later can deliver its own result, and no further attempt is made; under `policy=queue`, the next entry starts at once instead of after the rest of the interval. That err is the `aborted` `HttpError` of [6.4.1](#_6-4-1-behavior) on an `http.*` effect, the `Text` `"aborted"` on a capability that fails with `Text` ([6.7](#_6-7-storage-effects)), and `{message: "aborted"}`, the shape an invoke that throws delivers ([stdlib §2.5](./stdlib.md#_2-5-standard-capabilities)), on any other capability. Unmounting the app ends the wait too, with no further attempt: the request is cancelled like every effect the app launched, and delivers nothing ([runtime §10.4.7](./runtime.md#_10-4-7-dispose)). A request that is neither cancelled nor unmounted waits out every interval in full.

---

## 6.6 High-Level Wrappers

When you want to write URL templates or path parameters, the user declares a wrapper effect:

```kumiki fragment
slot apiBase : Url = "https://api.example.com"

effect loadUser cap=http.get
                in=UserId
                out=Result(User, HttpError)
                policy=latest-per-key($1)
                map-request={
                    url: apiBase + "/users/{id}",
                    params: {"id": $1.show},
                    headers: {},
                    query: {},
                    decode: Decoder.Json(User)
                }
```

`map-request` is a pure function (expression fragment) that transforms into the input of the built-in effect. This **concentrates in one place** the relationship between the high-level effect name and the actual HTTP request.

### 6.6.1 Request fields

What `map-request` builds is the request its capability's built-in handler reads, and the handler reads the fields below and nothing else. They are the records [6.1.2](#_6-1-2-standard-effect), [6.7.2](#_6-7-2-the-declarations-localstorage) and [6.7.4](#_6-7-4-sessionstorage-indexeddb) declare:

| capability | request fields | needed |
|---|---|---|
| `http.get` | `url`, `params`, `headers`, `query`, `decode` | `url`, with no `base-url` |
| `http.post`, `http.put`, `http.patch`, `http.delete` | `url`, `params`, `headers`, `query`, `body`, `decode` | `url`, with no `base-url` |
| `storage.read`, `session.read` | `key`, `decode` | `key` |
| `storage.write`, `session.write` | `key`, `value` | `key` |
| `indexed.read` with a `key` (`indexed-read`) | `store`, `key`, `decode` | `store`, `key` |
| `indexed.read` with no `key` (`indexed-query`) | `store`, `index`, `range` | `store` |
| `indexed.write` | `store`, `key`, `value` | all |
| `indexed.delete` | `store`, `key` | all |

An `indexed.read` request that names `key` reads one record by it, and one that does not runs a query over `index` and `range` ([6.7.4](#_6-7-4-sessionstorage-indexeddb)), so its fields are the row for whichever it is: `index` beside a `key` is never read, and nor is `decode` without one.

A field a `map-request` writes that its capability's row does not list is [E0215](./errors.md#e0215-unknown-record-field), reported at the field, naming the nearest field the row has when one is close, and listing the fields the row accepts: `headrs: {"X": "1"}` on `http.get` is a header that would never be sent. The method is the capability's, and `timeout` and `credentials` are `app.http`'s ([6.3.1](#_6-3-1-injecting-global-headers)), so none of the three is a request field. A host provider registered for one of these capabilities ([Standard Capabilities](./stdlib.md#_2-5-standard-capabilities)) is handed the same request, so it is held to the same fields.

A request that leaves out a field its row needs is [E0309](./errors.md#e0309-incomplete-request): the handler would read the key `undefined`, which answers `Ok(None)` as a key never written does, or request the page's own address. Under an `app.http` `base-url` that is not written as `""`, a request with no `url` goes to the base itself, as one with an empty `url` does ([6.3.1](#_6-3-1-injecting-global-headers)), so `url` may be left out there. The rest of a row may be left out. `storage.write` and `session.write` have an error of their own for theirs, [E0308](./errors.md#e0308-not-a-storage-write).

A field is checked where a literal names it: the `map-request` record itself, or the record a branch of an `if`, an arm of a `match` or the body of a `let` yields there, at any depth. A map literal's `Text` keys count too, since it lowers to the same object. A request computed any other way — returned by a `fn`, read from a slot, or `$1` itself — is held by its type, as the input of an effect with no `map-request` is: a needed field the type lacks is E0309, and one it declares with another type is [E0201](./errors.md#e0201-type-mismatch), both at the expression that gives the request. A type with no fields to read, such as `Text`, is E0201 too, even where the row needs none. A field its row does not list may stand in that type, since the type can serve other uses. The one exception is an effect with no `map-request` whose row needs no field, as `geo.read`'s: a field of its `in=` spelt nearly as one of the row that the type lacks is E0215, since nothing else would tell that `{timout: Duration}` is no `timeout`. A request whose type is not known is left to the handler, and so is a `Map` that may hold the needed fields.

Where a literal writes `decode`, its value is held to the field's type, [`Decoder`](#_6-1-4-the-decoder-type): the handler decodes the answer by it, and a value no decoder built names no decoding. One of another type is [E0201](./errors.md#e0201-type-mismatch), reported at the value — `decode: "TEXT"`, a `Text` slot and `$1` on `in=Text` are each `Expected Decoder but got Text`. The value is read in the scope it is written in, so a name a `let` or a `match` arm binds there has the type it has there. A field is held to its own capability's rule: an `indexed.read` by key reads a stored record, which neither `Decoder.Text` nor `Decoder.Bytes` can read ([6.7.4](#_6-7-4-sessionstorage-indexeddb)), so either written as its `decode`, or as a branch of it, is E0201 too, `Expected Decoder.Json(T) or Decoder.None but got Decoder.Text`, and E0202 in an `emit`'s argument to an effect with no `map-request`; one a name holds is left to run time. An `indexed.read` query's `range` is held to `Option(IndexRange(K))` for a `K` of any type, which a message writes `?` ([6.7.4](#_6-7-4-sessionstorage-indexeddb)): `range: Some($1)` on `in=Text` is E0201, `Expected IndexRange(?) but got Text`, at the `$1`. A request's `headers` is held to `Map(Text, Text)`, as `app.http.headers` is and with the same positions ([6.3.1](#_6-3-1-injecting-global-headers)): a key or value of a map literal that is not a `Text` is E0201 where it is written, and any other value that is not a `Map(Text, Text)` is E0201 at the value, a record with bare keys included — `headers: {Content-Type: "text/csv"}` is `Expected Map(Text, Text) but got {Content-Type: Text}`, and `{"Content-Type": "text/csv"}` is the map. Its `query` is held to `Map(Text, Text)` the same way, so a number is written as its text (`{"page": $1.show}`), and a query string already written out belongs in the `url`: `query: "a=b"` is E0201. Its `url` is held to `Text`, which a `Url` or any other type built on `Text` is. The `key` of a `storage.read` or `session.read` and the `store` of an `indexed.*` request are held to `Text` too, and a query's `index` to `Option(Text)`. The `key` of an `indexed.*` request is not checked for its type: it is whatever the store is keyed by ([6.7.4](#_6-7-4-sessionstorage-indexeddb)). The input of an effect with no `map-request` is the request, so each of these fields its `in=` record declares is held to the same type: `in={url: Text, headers: Map(Text, Int)}` on `http.get` is E0201 at its `Map(Text, Int)`. The `key` of a `storage.write` or `session.write` has to be there, and be a `Text`: anything else is [E0308](./errors.md#e0308-not-a-storage-write). A `body` and a `value` are not checked for their type.

The decoder a literal writes is held to the effect's `out=` as well, since `.ok` binds what it delivers as the type `out=` declares. `out=Result(Text, HttpError)` with `decode: Decoder.Bytes` is [E0310](./errors.md#e0310-wrong-answer-type), reported at the decoder, and so is a decoder in any branch that yields the request, and one in an `emit`'s argument to an effect with no `map-request`. A decoder a name holds, or a request a `fn` builds, is not.

The requests of `nav.push`, `nav.replace`, `notification.show`, `clipboard.write` and `geo.read` are held the same way, to the fields [Standard Library §2.5](./stdlib.md#_2-5-standard-capabilities) gives. Any other capability has no request schema, and its `map-request` builds whatever its host provider reads: a custom capability, and a standard one that needs a host provider. `http.cancel` takes no `map-request` at all ([E0303](./errors.md#e0303-invalid-cancel-target)).

---

## 6.7 Storage Effects

**The err value is the declared `Text`.** Every effect on the capabilities below declares `out=Result(T, Text)`; one that declares another `E` is **E0306**. A failed effect delivers the failure's message as a plain `Text` — `"SecurityError: …"` when a read finds the backend blocked, the message naming the call and the key when a write does (§6.7.2), `"app.indexed-db is not declared"` when an `indexed-*` effect runs without one — not a record wrapping it. A throw from the effect's `map-request`, from a host provider registered for the capability, or from the built-in handler is delivered as the same `Text`, and is delivered once: `retry=` ([6.5](#_6-5-retry)) does not retry it. So `.err($e, _)` binds `$e : Text` ([Positional Binding](./language.md#_1-6-5-positional-binding)): `problem := $e` stores the message, and `$e.message` is E0108. What a host provider's err value becomes is in [Standard Capabilities](./stdlib.md#_2-5-standard-capabilities).

**The ok value is the handler's.** A read by key answers an `Option`, `None` when nothing is stored under the key; an `indexed.read` query a `List`; and a write or a remove `Unit`. An `out=` that declares an `.ok` which cannot take that, as `Result(Draft, Text)` on `storage.read`, is [E0310](./errors.md#e0310-wrong-answer-type), whether or not the read names a `decode`, and one that does is held to the decoder too ([6.6.1](#_6-6-1-request-fields)).

### 6.7.1 capability

| capability | Corresponds to |
|---|---|
| `storage.read`, `storage.write` | localStorage |
| `session.read`, `session.write` | sessionStorage |
| `indexed.read`, `indexed.write`, `indexed.delete` | IndexedDB |

### 6.7.2 The declarations (localStorage)

```kumiki fragment
effect storage-read   cap=storage.read
                      in={key: Text, decode: Decoder}
                      out=Result(Option(Decoded), Text)

effect storage-write  cap=storage.write
                      in={key: Text, value: T}
                      out=Result(Unit, Text)

effect storage-remove cap=storage.write
                      in={key: Text}
                      out=Result(Unit, Text)

effect storage-clear  cap=storage.write
                      in=Unit
                      out=Result(Unit, Text)
```

A clear is decided by the declaration: an effect declared `in=Unit` (directly or through an alias) with no `map-request` empties the storage, and the storage is the **whole origin's** localStorage, not only the keys this app wrote. Every other `storage.write` is a write or a remove, told apart by the request (the effect's input, or what `map-request` builds): a record with a `key` and no `value` field removes that key (a later `storage-read` answers `Ok(None)`), and a record with a `value` field writes it. The value itself does not matter: `None`, `[]` and a record are all written.

A request that is none of these is `err` and changes nothing: one that is not a record (an empty request included), a `key` that is not a non-empty `Text`, or a `value` field that is present but holds no value (`undefined`). Where the declaration shows it, `check` refuses it first: a request with no `key`, or with a `key` whose type is not `Text`, is [E0308](./errors.md#e0308-not-a-storage-write). A failed Web Storage call (quota, `SecurityError`) is also `err`, and its message names the call and the key. A host provider for `storage.write` ([§2.5](./stdlib.md#_2-5-standard-capabilities)) receives the request as the effect's input or `map-request` built it, and receives no request for a clear.

A `value` that holds a picked `File` anywhere in it is `err` too, and the built-in handler stores nothing. Storage keeps text, and the file's bytes are not text a write can take (a browser reads them only asynchronously), so a stored `File` would keep its name, size and type and lose the file: `file-url` of the one read back would be `""`, and a `FileV` part holding it would fail its request ([6.1.3](#_6-1-3-the-httpbody-type)). The message names the key and the first `File` in the value: `storage.write: the value for "f" holds the File "a.txt", and localStorage would keep only its name, size and type, not the file; nothing was stored`. A `File` that holds no file, as one decoded from JSON does, has nothing to lose and is stored as its JSON, `_file: {}` included.

**The stored form.** A value JSON can hold is stored as its JSON text: `{n: 1}` is stored as `{"n":1}`. A value holding a `Bytes`, a non-finite number (`NaN`, `Infinity`, `-Infinity`) or a negative zero anywhere in it is stored in the **tagged form**: `~` followed by the value's JSON, in which each `Bytes` is written `{"$bytes": "<its base64>"}`, each such number `{"$float": "NaN"}` (or `"Infinity"`, `"-Infinity"`, `"-0"`), and each key of an object in the value (a tag's own key aside) that starts with `$`, as a `Map(Text, V)` key or a `Set(Text)` member can, is written with one more `$` in front. Escaped, such a key starts with `$$`, so in the tagged form only a tag is an object whose key starts with a single `$`. For example, `{data: Bytes.from-text("hi"), ratio: 1.0 / 0.0}` is stored as `~{"data":{"$bytes":"aGk="},"ratio":{"$float":"Infinity"}}`, and `storage-read` gives back the same two bytes and `Infinity`. No JSON text starts with `~`, so a read tells the two forms apart by the first character, and an entry stored as JSON reads back as that JSON, whichever build wrote it: a stored `{"$bytes":"aGk="}` is the one-entry `Map(Text, Text)` it was written from, not a `Bytes`.

The read's decoder reads the stored text as [6.1.4](#_6-1-4-the-decoder-type) reads a response body: `Decoder.Json(T)`, and a read with no `decode` (or a `null` one), decode the stored form, as the next paragraph says; `Decoder.Text` delivers the stored text as it is, so a value stored in the tagged form reads with its leading `~`; `Decoder.Bytes` delivers the stored text's UTF-8 bytes; `Decoder.None` delivers `Unit`, so the read answers only whether the key is there. One stored text `Decoder.Bytes` reads as what it holds: a single `Bytes` in the tagged form, which is what `storage-write` stores for a `Bytes`, reads as those bytes (`~{"$bytes":"aGk="}` as the two bytes of `hi`), so a `Bytes` written reads back under `Decoder.Bytes` as itself. Any other text, tagged or not, reads as its UTF-8, a tagged text that does not decode included. A missing key is `Ok(None)` whatever the decoder. A `Bytes` aside, what `storage-write` wrote (JSON, or the tagged form) is read back by `Decoder.Json`: a `Text` it wrote reads under `Decoder.Text` as its JSON, quotes included (`"dark"`). A plain text another writer stored (`dark`) is read by `Decoder.Text`. A `decode` that is no decoder makes the read `.err` with a `Text` naming it.

`Decoder.Json(T)`, and a read with no `decode`, decode the stored text by its form. In the tagged form, an object with a key that starts with a single `$` is a tag and nothing else: `{"$bytes": …}` holding standard base64 with its padding, or `{"$float": …}` holding `"NaN"`, `"Infinity"`, `"-Infinity"` or `"-0"`, with no other key. A stored text that is not JSON, or a tagged text with anything else where a tag belongs, does not decode, and the read is `.err` with a `Text` starting `decode failed:` that names the key and the storage. When the read's `Decoder.Json(T)` refuses the value it decoded, checked as [6.1.4](#_6-1-4-the-decoder-type) checks a response, the read is `.err` with a `Text` starting `decode failed:` too. So storage that an older build wrote, or that was edited by hand, and that the type now refuses reaches the program as a failure its `.err` reducer handles. It is not an `.ok` whose writes the reducer's batch then refuses ([§10.3.3](./runtime.md#_10-3-3-batching)), which would leave an app that ends its loading state in that reducer on the loading screen. A field added since the value was stored refuses it too, unless the field has a default ([6.8.4](#_6-8-4-when-a-stored-type-changes)).

What `Decoder.Json(T)` accepts reaches the program holding only what `T` declares ([6.1.4](#_6-1-4-the-decoder-type)), and the stored text keeps every key until a write replaces it. So a value read with a narrower `T` than it was written with, as a later build whose `T` dropped a field reads what an older one stored, and written back, is stored without the keys `T` does not declare: they are gone from storage, and nothing reports it. A read with no `decode` hands on the value as it was stored, every key included.

**The err value is the declared `Text`.** A storage / session / indexed effect that fails delivers the failure's message as a plain `Text` — `"SecurityError: …"` when a read finds the backend blocked, the message naming the call and the key when a write does, `"app.indexed-db is not declared"` when an `indexed-*` effect runs without one — not a record wrapping it. A throw from the effect's `map-request`, or from a host provider registered for the capability, is delivered as the same `Text`. So `.err($e, _)` binds `$e : Text` ([Positional Binding](./language.md#_1-6-5-positional-binding)): `problem := $e` stores the message, and `$e.message` is E0108.

### 6.7.3 Example

A save writes a whole value under its key, so it replaces everything there, and what is there may be a value the load could not read: one an earlier release stored under another type, or one edited by hand. A program that starts empty after such a load loses it at the first save. So nothing that saves is on the page before the load has succeeded, and after a load that failed only the user decides to start over:

```kumiki
type TodoId = nominal Text where uuid
type Todo   = {id: TodoId, text: Text, done: Bool}
type Load   = Loading | Ready | Unreadable(Text)

slot todos : Map(TodoId, Todo) = {}
slot load  : Load              = Loading

effect loadTodos cap=storage.read
                 in=Unit
                 out=Result(Option(Map(TodoId, Todo)), Text)
                 policy=once
                 map-request={key: "todos", decode: Decoder.Json(Map(TodoId, Todo))}

effect saveTodos cap=storage.write
                 in=Map(TodoId, Todo)
                 out=Result(Unit, Text)
                 policy=debounce(300ms)
                 map-request={key: "todos", value: $1}

reducer todosLoaded on=loadTodos.ok($saved, _) do= todos := $saved.get-or({})
                                                   load  := Ready
reducer todosUnread on=loadTodos.err($why, _)  do= load := Unreadable($why)
reducer startOver   on=ui.click(StartOverBtn)  do= load := Ready
reducer toggle      on=ui.click(TodoCheck)     do= todos[$el.todoId].done := not todos[$el.todoId].done
                                                   emit saveTodos(todos)

tile TodoCheck in=TodoId = check(value=todos[$1].done, aria-label=todos[$1].text) {todoId: $1}
tile StartOverBtn = button(text="Start with an empty list")

tile App
    = match load with
        | Loading         -> spinner()
        | Ready           -> column(for id in todos.keys TodoCheck(id) {key: id.show})
        | Unreadable(why) -> column(text("The saved todos could not be read: " + why), StartOverBtn)

app Todos
    caps   = [storage.read, storage.write]
    routes = {"/" -> App}
    init   = [loadTodos()]
```

The stored value stays as it was until `startOver` runs and a save follows. A read by a type whose failure no reducer takes is [W0229](./errors.md#w0229-unhandled-read-failure-warning).

### 6.7.4 sessionStorage / IndexedDB

`session-*` has the same shape and the same stored form ([6.7.2](#_6-7-2-the-declarations-localstorage)), `session-read` decodes as `storage-read` does, and `session-write` refuses a picked `File` the same way, naming sessionStorage. `indexed-write` does not refuse a picked `File`: the structured clone it puts keeps the file. Otherwise `indexed-*` is the same except that the key specification becomes `{store: Text, key: K}`, `K` being the type of the store's key: a `Text`, an `Int`, a `Float`, a `Time`, or a type built on one of them. IndexedDB takes numbers and texts as they are and keeps `5` and `"5"` apart, so a record is read and deleted by the type of key it was written under, and a key that is a `Bool`, a record or a variant is `.err`. IndexedDB holds structured values rather than text, so `indexed-read` parses nothing: a read with no `decode` delivers the record as it was stored, and `Decoder.Json(T)` reads the record as [6.1.4](#_6-1-4-the-decoder-type) reads a response and delivers what it read, holding only what `T` declares, so a refused one is `.err` on `indexed-read` as on `storage-read`. That includes the store's key field: `indexed-write` puts the record with its `key` under the field the store's `key` names, so when `T` does not declare that field, `indexed-read` under `Decoder.Json(T)` gives the record back without it and `indexed-query`, which has no `decode`, gives it back with it, and the two reads of one record are not `==`. A record read with a narrower `T` and written back loses the keys `T` does not declare from the store, as on `storage-read` ([6.7.2](#_6-7-2-the-declarations-localstorage)), and one that loses a field an index of the store reads drops out of that index. `Decoder.Text` and `Decoder.Bytes` have no text to read, so a read by key that names either is `.err` with a `Text` starting `decode failed:`, whether or not the key is there; one the request's literal writes is refused at check time ([6.6.1](#_6-6-1-request-fields)). `Decoder.None` delivers `Unit`, so the read answers only whether the key is there. A `decode` that is no decoder is `.err` too. `indexed-*` has no tagged form: IndexedDB keeps a structured clone of the record `indexed-write` puts, so a `Bytes`, a non-finite number or a negative zero inside the written record comes back from `indexed-read` as itself. A `value` that is not a record has no place for the store's key and is not given back as written.

```kumiki fragment
effect indexed-read cap=indexed.read
                    in={store: Text, key: K, decode: Decoder}
                    out=Result(Option(Decoded), Text)

effect indexed-write cap=indexed.write
                     in={store: Text, key: K, value: T}
                     out=Result(Unit, Text)

effect indexed-query cap=indexed.read
                     in={store: Text, index: Option(Text), range: Option(IndexRange(K))}
                     out=Result(List(T), Text)
```

`indexed-query` answers the records it reads as a `List(T)`, `T` being the record type the program stores, as for `indexed-write`'s `value: T`. A query has no `decode`, so the records arrive as they were stored and nothing checks them against `T`. `K` is the type of the key the query ranges over: the field `index` names when it is `Some`, and the store's `key` when it is `None`. The `range` is an `IndexRange(K)`, a standard-library record ([Standard Library §2.1.3](./stdlib.md#_2-1-3-domain-types-provided-by-the-standard-library)) that the runtime reads as IndexedDB's `IDBKeyRange`, whose field names it keeps; the name is reserved ([E0231](./errors.md#e0231-reserved-type-name)). A `range` of any other type, written in a `map-request` ([6.6.1](#_6-6-1-request-fields)) or declared in the `in=` of an effect with none, is [E0201](./errors.md#e0201-type-mismatch): `range: Option(Text)` there would read every record, as a `range` with no bound does.

```kumiki fragment
type IndexRange(K) = {lower: Option(K), upper: Option(K), lowerOpen: Bool, upperOpen: Bool}
```

The query reads the records whose key lies between `lower` and `upper`. A bound that is `None` leaves that side unbounded, and an open flag leaves its own bound out: `{lower: Some(10), upper: Some(20), lowerOpen: false, upperOpen: true}` reads the keys from 10 up to, but not including, 20. A `range` that is `None`, or that has no bound, reads every record. A range that holds no key, a `lower` above `upper` or the two equal with either flag open, is one IndexedDB refuses to build, and the query answers `.err` with its reason, a `Text` starting `DataError:`.

The IndexedDB `store` is declared via `app.indexed-db`:

```kumiki snippet
app App
    ...
    indexed-db = {
        name: "myapp",
        version: 1,
        stores: [
            {name: "todos", key: "id"},
            {name: "drafts", key: "id", indexes: ["createdAt"]}
        ]
    }
```

The first `indexed-*` effect that runs opens the database, and later effects share that connection, including those that start while it is still opening. An open that other connections block (another tab still holding an older `version`) waits until they close. Nothing times that wait out: the effects waiting on the open stay in flight until then, and the runtime reports the block with a console warning. An open that fails is `.err` for the effects waiting on it, and the next effect opens again. When another tab opens a newer `version`, the page closes its connection so that upgrade is not blocked. Its next effect opens again with the page's own `version`, which the upgraded database refuses: every `indexed-*` effect is `.err` (`VersionError: …`) until the page reloads. A connection the browser closes on its own (when site data is cleared, for instance) is not kept either: the next effect opens again.

---

## 6.8 Persistence Patterns

### 6.8.1 Load on Startup

```kumiki fragment
reducer boot   on=app.start            do= emit loadAll()
reducer loaded on=loadAll.ok($data, _) do= state := $data.get-or(empty())
                                           load  := Ready
reducer unread on=loadAll.err($why, _) do= load := Unreadable($why)
```

What can save is shown while `load` is `Ready` alone ([6.7.3](#_6-7-3-example)).

### 6.8.2 Save Changes with debounce

```kumiki fragment
effect save cap=storage.write
            in=Map(TodoId, Todo)
            out=Result(Unit, Text)
            map-request={key: "todos", value: $1}
            policy=debounce(300ms)

reducer afterChange
    on=ui.click(TodoRow)
    do= todos[$el.id].done := not todos[$el.id].done
        emit save(todos)
```

A change made within the 300 ms before the page is closed or reloaded, or the app is disposed, is saved too: a storage write that waits launches as the app stops ([Runtime §10.4.3](./runtime.md#_10-4-3-policy-handling)). A waiting `http.*` request is not sent then.

### 6.8.3 Optimistic Update + Server Sync

```kumiki fragment
type TodoId = nominal Text where uuid
type Saving = Pending | Saved | Failed
type Todo   = {id: TodoId, text: Text, done: Bool, saving: Saving}

slot todos : Map(TodoId, Todo) = {}
slot draft : Text              = ""

effect createOnServer cap=http.post
                      in={text: Text, clientId: TodoId}
                      out=Result({id: TodoId, text: Text, done: Bool}, HttpError)
                      map-request={
                          url: "/api/todos",
                          body: Json({text: $1.text}),
                          decode: Decoder.Json({id: TodoId, text: Text, done: Bool})
                      }

reducer addOptimistic
    on=ui.submit(NewTodoForm)
    do= let id   = TodoId.fresh()
        let text = draft
        todos[id] := {id: id, text: text, done: false, saving: Pending}
        draft := ""
        emit createOnServer({text: text, clientId: id})

reducer addOk
    on=createOnServer.ok($saved, $sent)
    do= todos := todos.remove($sent.clientId)
        todos[$saved.id] := {id: $saved.id, text: $saved.text, done: $saved.done, saving: Saved}

reducer addErr
    on=createOnServer.err(_, $sent)
    do= todos[$sent.clientId].saving := Failed

reducer addAgain
    on=ui.click(TryAgain)
    do= todos[$el.todoId].saving := Pending
        emit createOnServer({text: todos[$el.todoId].text, clientId: $el.todoId})

tile NewTodoForm = form(
    row(
        input(bind=draft, required=true) {id: "draft", aria-label: "New todo"},
        button(text="Add", type="submit")
    ) {gap: "sm"}
)

tile TryAgain in=Todo = button(text="Try again") {todoId: $1.id, aria-label: "Try again: " + $1.text}

tile TodoRow in=Todo = row(
    text($1.text),
    when($1.saving == Pending, text("saving")),
    when($1.saving == Failed, row(text("not saved") {color: "danger"}, TryAgain($1)) {gap: "sm"})
) {gap: "sm"}
```

- `$sent`, the second argument of a result, is the whole input the effect was emitted with. The row is found by `$sent.clientId`, so each save finds its own whichever answers first.
- A reducer reads what it has already written. On the line after `draft := ""`, `draft` is `""`, so the text is taken into a `let` first, and the row and the request both hold it.
- A save that fails leaves its row in the list, marked, with a button that sends it again. However many fail at once, no text is lost, and the field is left to what is being typed in it.

Working example: [85-optimistic-update](https://github.com/kumikijs/Kumiki/blob/main/packages/examples/features/85-optimistic-update.kumiki).

### 6.8.4 When a Stored Type Changes

What a release stored is read by the types of every release after it.

| the change | what to write |
|---|---|
| a field is added | a [default](./language.md#a-field-s-default) on the field, `starred: Bool = false`, or an `Option` |
| a field is removed | nothing: a key the type does not declare is dropped as the value is read |
| a field is renamed or its type changes, or a predicate becomes narrower | another key for the new type, and the old key read by the old type when the new one holds nothing |

The old type stays in the program under a name of its own, and a `fn` turns it into the new one:

```kumiki
type TodoId = nominal Text where uuid
type State  = Open | Finished
type Todo   = {id: TodoId, text: Text, state: State}
type TodoV1 = {id: TodoId, text: Text, done: Bool}
type Load   = Loading | Ready | Unreadable(Text)

slot todos : Map(TodoId, Todo) = {}
slot load  : Load              = Loading

effect loadTodos   cap=storage.read
                   in=Unit
                   out=Result(Option(Map(TodoId, Todo)), Text)
                   map-request={key: "todos.v2", decode: Decoder.Json(Map(TodoId, Todo))}

effect loadTodosV1 cap=storage.read
                   in=Unit
                   out=Result(Option(Map(TodoId, TodoV1)), Text)
                   map-request={key: "todos", decode: Decoder.Json(Map(TodoId, TodoV1))}

fn fromV1(t: TodoV1) -> Todo
   = {id: t.id, text: t.text, state: if t.done then Finished else Open}

reducer todosLoaded   on=loadTodos.ok($saved, _)   do=
    match $saved with
      | Some(ts) -> { todos := ts; load := Ready }
      | None     -> emit loadTodosV1()
reducer todosLoadedV1 on=loadTodosV1.ok($saved, _) do= todos := $saved.get-or({}).map(fromV1($2))
                                                       load  := Ready
reducer todosUnread   on=loadTodos.err($why, _)    do= load := Unreadable($why)
reducer todosUnreadV1 on=loadTodosV1.err($why, _)  do= load := Unreadable($why)

tile App
    = match load with
        | Loading         -> spinner()
        | Ready           -> column(
                               text(todos.size.show + " todos"),
                               for t in todos.values
                                 text(t.text + ": " + t.state.show) {key: t.id.show})
        | Unreadable(why) -> text("The saved todos could not be read: " + why)

app Todos
    caps   = [storage.read]
    routes = {"/" -> App}
    init   = [loadTodos()]
```

The old key is left as it is, so going back to the earlier release still finds its value. A save, written as in [6.7.3](#_6-7-3-example), goes to the new key.

---

## 6.9 Default Settings

Defaults for all HTTP effects:

| Setting | Value |
|---|---|
| `timeout` | 30 seconds |
| `retry` | `none` |
| `Accept` (with Json decoder) | `application/json` |
| `Content-Type` (with Json body) | `application/json` |
| `User-Agent` | not set by the runtime ([§6.1.5](#_6-1-5-common-props-auto-applied)) |
| `credentials` | `same-origin` |

Defaults for storage effects:

| Setting | Value |
|---|---|
| `policy` | Parallel execution (unspecified) |
| `retry` | `none` |
| Behavior on error | Returns `Result.Err` (does not throw) |

---

## 6.10 Security

### 6.10.1 CSP / CORS

Since the Kumiki runtime uses standard fetch, CORS behavior is the same as the browser's fetch. CSP is configured on the server side (Kumiki is not involved).

### 6.10.2 Storing Tokens

Storing an access token in `localStorage` is an XSS vulnerability risk. As Kumiki documentation, we recommend **HTTP-only cookies + `credentials: "include"`**.

```kumiki snippet
app App
    ...
    http = {
        ...
        credentials: "include"
    }
```

### 6.10.3 Caution for Sensitive Information in slots

The episode log records what is written to a slot, and what an effect is given and answers. Declare a slot that holds a password, a token or the like `volatile`:

```kumiki fragment
slot password : Text   volatile   = ""   # not written to the episode log, cleared on reload too
```

A `volatile` slot is excluded from persistence. In the log, `"[volatile]"` also stands in place of its text where an effect is given it and where an event or an answer brought it ([runtime.md §10.5.1](./runtime.md#_10-5-1-structure-of-an-episode)). A text made from it is written as it is, so give the effect the token itself, and write `"Bearer " + $1` in its `map-request`.

---

## 6.11 Design Decision Record

| Decision | Rationale |
|---|---|
| Provide HTTP as a standard effect | So it isn't reinvented in every app |
| Allow-list via capability | Structurally prevents `delete` from being called in an app that lacks `http.delete` |
| Type-safe decode via Decoder | Eliminates the JSON.parse → as cast convention |
| Don't retry 4xx | 4xx is a client-side problem, so avoid pointless retries |
| Retry an err that has no status | Only the author knows whether another attempt can go differently, and `retry=` is how they say so |
| `params` fills a url, and a `..` in one sends nothing | A value from data stays a value: joined with `+`, an id could name another resource of the API, asked for with the visitor's own rights |
| Global headers stay on one origin | The header is usually a token, and a url from data can name any host |
| Recommend HTTP-only cookies | Structurally reduces XSS risk |
| `volatile` slot | Keeps a password out of the log, both the slot's own writes and the text on its way to an effect |

---

## 6.12 Next

- Persistence lifecycle → [Lifecycle](./lifecycle.md)
- Mocking in replay → [Testing](./testing.md)
