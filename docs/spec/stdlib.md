# Standard Library

Kumiki's standard library is designed with the goal of being "**minimal and complete**". It does not provide multiple functions for the same purpose (so as not to make the AI's choice ambiguous).

## 2.1 Built-in Types

### 2.1.1 Primitives

| Type | Representation | Literal example |
|---|---|---|
| `Text` | UTF-8 string | `"hello"` |
| `Int` | 64-bit integer | `42`, `-7` |
| `Float` | 64-bit floating point | `3.14`, `-0.5` |
| `Bool` | boolean | `true`, `false` |
| `Unit` | single value | `()` |
| `Bytes` | byte sequence | no literal; `Bytes.from-text(text)` / `Bytes.from-base64(text)` / `Bytes.from-bytes(list)` (see [§2.2.10](#_2-2-10-bytes)) |
| `Time` | milliseconds since the Unix epoch | no literal; `now` or `Time.parse(text)` |
| `EffectId` | opaque handle returned by `emit` (see [§2.1.1.1](#_2-1-1-1-effectid)) | no literal; `EffectId.none` |
| `File` | one file a file input picked (see [§2.1.3](#_2-1-3-domain-types-provided-by-the-standard-library)) | no literal; a file input reports it |

#### 2.1.1.1 `EffectId`

`EffectId` is an opaque handle that identifies a single dispatched effect. It is returned by `emit` when used as an expression:

```
let id = emit fetchQuote()
```

Two emits of one effect yield two different ids, and cancelling the request one of them starts leaves the other's as it is; the id of an emit the policy drops names the request that absorbed it. The exception is `policy=latest` / `policy=latest-per-key(...)`, which run one request per key: every emit under a key yields that key's id, which names the request currently running under it ([HTTP §6.4](./http.md#_6-4-cancellation)).

The only operations defined on `EffectId` are equality (`==`, `!=`), storage in a slot of type `EffectId`, being passed to an effect whose `in` type is `EffectId`, and being a tile's `key` ([§2.3.10](#_2-3-10-common-specification-of-props)). Arithmetic, ordering, and rendering as text are rejected at compile time ([E0204](./errors.md#e0204-effect-id-misuse), which lists where): the content of every value builtin (`text(h)`, `heading(h)`, …), `button(text=h)`, `fmt(…)` with `h` among its arguments, and `.show`. `show` is the member every value has ([§2.2.7](#_2-2-7-int-float)), and on an `EffectId` it is E0204 in each spelling: `h.show`, `h.show()` and `T.show(h)` alike. An `EffectId` has no other member. To show whether a handle is held, render what the comparison answers: `text(if h == EffectId.none then "idle" else "loading")`.

`EffectId.none` is the sentinel value (empty handle). It is the safe initial value for a slot of type `EffectId` — passing it to `emit cancel(...)` is a guaranteed no-op rather than a runtime error. After a slot is overwritten with a real `EffectId`, the corresponding effect can be cancelled by passing the slot to `cap=http.cancel` (see [HTTP §6.4](./http.md#_6-4-cancellation)).

### 2.1.2 Generic Types

| Type | Use |
|---|---|
| `Map(K, V)` | keys are Eq, values are arbitrary |
| `Set(T)` | T is Eq |
| `List(T)` | ordered, index-accessible |
| `Option(T)` | `None` or `Some(T)` |
| `Result(T, E)` | `Ok(T)` or `Err(E)` |
| `Tuple(T1, ..., Tn)` | fixed length, at least 2 |

These names and the primitives of [§2.1.1](#_2-1-1-primitives) mean the same type in every program: a `type` declared under one of them is [E0231](./errors.md#e0231-reserved-type-name), and every use of the name keeps the meaning given here ([Language §1.3.6](./language.md#_1-3-6-invariants), inv. 6).

### 2.1.3 Domain Types (provided by the standard library)

| Type | Definition |
|---|---|
| `HttpStatus` | `nominal Int where between(0, 599)` — a response's status, or `0` for a request that got no response at all (an abort, a cancellation, a timeout, a network failure, a request body that cannot be sent: [HTTP §6.4.1](./http.md#_6-4-1-behavior)). No predicate says "`0` or `100`–`599`", so the range is the tightest one the refinement layer can state |
| `HttpError` | `{status: HttpStatus, message: Text, body: Option(Text)}` — `body` is `Some` of the body text of the response that arrived (`Some("")` for an empty one), and `None` when no response arrived or its body could not be read ([HTTP §6.4.1](./http.md#_6-4-1-behavior)) |
| `Url` | `nominal Text where url` |
| `Email` | `nominal Text where email` |
| `Uuid` | `nominal Text where uuid` |
| `Duration` | `nominal Int` (milliseconds) |
| `Decoder` | opaque: what `Decoder.Json(T)`, `Decoder.Text`, `Decoder.Bytes` and `Decoder.None` build, and nothing else — no literal is one, and a text has no reading as one. It has no members and no operators, `==` included, and `List.contains` / `List.unique` on a `List` holding one are E0201 too ([Language §1.9.4](./language.md#_1-9-4-operator-types)); rendering it, `.show` included, is [E0204](./errors.md#e0204-effect-id-misuse), and so is a `Map` key or a `Set` element that is or holds one, a Map literal's key included ([§2.2.2](#_2-2-2-set-t)). A request's `decode` is one ([HTTP §6.1.4](./http.md#_6-1-4-the-decoder-type)) |
| `Route` | `{path: Text, pattern: Text, params: Map(Text, Text), query: Map(Text, Text), hash: Option(Text)}` — see [Routing §3.2](./routing.md#_3-2-current-route-state) |
| `FormData` | `Map(Text, FormValue)` |
| `FormValue` | `TextV(Text) \| NumberV(Float) \| BoolV(Bool) \| FileV(File)` |
| `HttpBody(T)` | `Json(T) \| Form(Map(Text, Text)) \| Multipart(Map(Text, FormValue)) \| Text(Text) \| Bytes(Bytes) \| Empty` — a request body, `Json` carrying the program's `T`; the runtime sends each variant as what it names ([HTTP §6.1.3](./http.md#_6-1-3-the-httpbody-type)) |
| `IndexRange(K)` | `{lower: Option(K), upper: Option(K), lowerOpen: Bool, upperOpen: Bool}` — the keys an `indexed-query` reads, over keys of the program's `K`; the runtime reads it as IndexedDB's `IDBKeyRange` ([HTTP §6.7.4](./http.md#_6-7-4-sessionstorage-indexeddb)) |
| `File` | `{name: Text, size: Int, type: Text}` — what a file input reports about one picked file: its name, its size in bytes, and its MIME type (`""` when the browser does not know it). The file's bytes are not a field: a browser reads them only asynchronously, so the record the `change` event delivers cannot hold them. They are sent to a server as a `FileV` part of a `Multipart` body ([HTTP §6.1.3](./http.md#_6-1-3-the-httpbody-type), [Forms §5.10](./forms.md#_5-10-file-upload)). localStorage and sessionStorage keep only text, so `storage.write` and `session.write` refuse a value that holds a picked `File` ([HTTP §6.7.2](./http.md#_6-7-2-the-declarations-localstorage)). The record also holds `_file`, the runtime's handle on the picked file, which has no fields to show, so a `File`'s `show` ([§2.2.7](#_2-2-7-int-float)) is `{name: "a.txt", size: 3, type: "text/plain", _file: {}}` |
| `PanicInfo` | `{message: Text, location: Text, episode-id: Option(Text), cause: Option(Text), category: Text}` — the payload of `app.error` and of an `error-boundary` tile's `in=` ([Lifecycle §7.2.3](./lifecycle.md#_7-2-3-the-app-error-reducer)) |
| `RouteErrorInfo` | `{message: Text, location: Text, episode-id: Option(Text), cause: Option(Text), category: Text, pattern: Text}` — the payload of `route.error(<pattern>)`: a `PanicInfo`'s fields and the `pattern` the reducer names |

A program uses these names without declaring them. `PanicInfo`, `RouteErrorInfo`, `Route`, `HttpError`, `HttpStatus`, `Duration`, `FormValue`, `Decoder`, `HttpBody` and `IndexRange` are **reserved**: the runtime or the standard library builds or reads their values, so a `type` declared under one of them is [E0231](./errors.md#e0231-reserved-type-name) and the name keeps the definition above. `Url`, `Email`, `Uuid` and `FormData` name types only a program builds values of; a program may declare its own type under one of them, and its uses of the name then mean that type ([Language §1.3.6](./language.md#_1-3-6-invariants), inv. 6). `File` is a primitive name — a type position reads it as itself — and is reserved with the primitives.

---

## 2.2 Collection Methods

**An argument has its parameter's type.** In the signatures of §2.2.1–§2.2.5, `K` and `V` are a `Map(K, V)`'s key and value types, `T` is a `Set(T)`'s or a `List(T)`'s element type and the payload of an `Option(T)`'s `Some` or a `Result(T, E)`'s `Ok`, and `E` is the payload of a `Result(T, E)`'s `Err`. A parameter of one of those types takes a value of it, and the `other` of `merge` / `union` / `intersect` / `diff` / `concat` / `or` is another value of the receiver's type. A parameter of a `Text` or a `Time` member, like the `Int` or the `Text` of a `List` member, has the one type its signature names, not one taken from the receiver. A parameter of an `Int` or a `Float` member is a number:

| Receiver | Parameter | Members |
|---|---|---|
| `Map(K, V)` | the key, `K` | `has` / `get` / `get-or` / `insert` / `remove` / `update` |
| | the value, `V` | `insert`, and the expression of `update`, which answers the entry's new value; a `fn` passed there by name answers what a call to it does — its `->`, or without one its body's type |
| | `other`, a `Map(K, V)` | `merge` |
| `Set(T)` | the element, `T` | `has` / `add` / `remove` / `toggle` |
| | `other`, a `Set(T)` | `union` / `intersect` / `diff` |
| `List(T)` | the element, `T` | `push` / `prepend` / `contains` |
| | `other`, a `List(T)` | `concat` |
| | an `Int`, as the index of `xs[i]` is | `get` / `chunk` / `slice`, both of its arguments |
| | a `Text` | `join` |
| `Option(T)` | `other`, an `Option(T)` | `or` |
| `Result(T, E)` | `other`, a `Result(T, E)` | `or` |
| `Text` | a `Text` | `starts-with` / `ends-with` / `contains` / `split` / `replace`, both of its arguments |
| | an `Int` | `slice`, both of its arguments |
| `Time` | a `Duration` | `plus` / `minus` |
| | a `Time` | `diff` |
| | a `Text` | `format` |
| `Int`, `Float` | a number the receiver compares with | `min` / `max` / `clamp`, both of its arguments |
| | a `Float` | `pow` |

A number the receiver compares with is one `<` takes beside it ([Language §1.9.4](./language.md#_1-9-4-operator-types)): an `Int` or a `Float`, whichever the receiver is, and not one of another `nominal`. With `type Cents = nominal Int` and `type Yen = nominal Int`, `cents.max(0)`, `cents.max(cents)` and `cents.max(0.5)` are accepted, and `cents.max(yen)` is `Expected Cents but got Yen`. The arguments of the built-in functions are held to their types in the same way: a `Duration` constructor takes a `Float` ([§2.2.9](#_2-2-9-duration)), a `Bytes` constructor a `Text` or a `List(Int)` ([§2.2.10](#_2-2-10-bytes)), `fmt`'s template, `T.parse` and `panic` a `Text`, and `file-url` a `File`. The rest of `fmt`'s arguments and `T.show`'s take a value of any type.

A call passes the arguments its signature lists, no fewer and no more ([E0213](./errors.md#e0213-call-arity-mismatch)); only the `end` of `slice` may be left out. An argument is checked against that type the way a value written to a place of the type is, so a mismatch is [E0201](./errors.md#e0201-type-mismatch) at the argument: `xs.push("3")` on a `List(Int)` is reported at `"3"`, as `xs := ["3"]` is, and `m.insert(1, 0)` on a `Map(Text, Int)` at the `1`. `s.replace("-", 3)` on a `Text` is reported at the `3`, and `t.plus("1")` on a `Time` at the `"1"`. A receiver that leaves one of those types open, as `[]`, `None` and `Err("x")` do, takes a value of any type there, and the call's answer has the type that value makes it: `[].push("a")` is a `List(Text)` and `Err("x").or(Ok(1))` a `Result(Int, Text)`. So `Err("x").or(Ok("a"))` written to a `Result(Int, Text)` is E0201 at the call, and `[].push(1).push("a")` is E0201 at the `"a"`. The same rule admits what a slot admits — an `Int` where a `Float` is the element, `None` where an `Option(T)` is, a `Text` where the key is declared `nominal Text`. The other parameters of a collection are not the receiver's to type. The initial accumulator of `fold` and the answer of a `map` or a `map-err` fragment are of any type, and so is the element of `zip`'s `other`, which is any `List(U)` (one that is no `List` is E0201 at the argument). The predicate of `filter` and `find` answers a `Bool`, and a `flat-map` fragment the receiver's own container ([§2.2.3](#_2-2-3-list-t), [§2.2.5](#_2-2-5-result-t-e)); `sort-by`'s key is a number, a `Text` or a `Time`; `fold`'s fragment answers the next accumulator; and the `default` of `get-or` is checked against what the call answers. Where the checker cannot decide the receiver's type, no argument is read against a parameter type, though each argument's own expression is still checked. That is a record read by a computed key, such as `r[k]` with `k` a `Text` slot, and the result of a `fn` with no `->` whose body's type is not decided. So `r[k].push("w")` passes `check` whatever the field `k` names holds. That is a gap in what the checker resolves, not a rule a program may rely on. A receiver that is itself a call is typed by what it answers ([Language §1.8.6](./language.md#_1-8-6-partial-application-and-higher-order-functions)): `xs.map($1 * 2).push("w")` is E0201 at `"w"`.

### 2.2.1 Map(K, V)

```
keys                        : List(K)
values                      : List(V)
entries                     : List(Tuple(K, V))  ; an array of [[k, v], ...] in the implementation
size                        : Int
is-empty                    : Bool
has(k)                      : Bool
get(k)                      : Option(V)
get-or(k, default)          : V
insert(k, v)                : Map(K, V)        ; pure. Returns a new Map
remove(k)                   : Map(K, V)
update(k, expr)             : Map(K, V)        ; within expr, $1 is the current value
merge(other)                : Map(K, V)
filter(pred)                : Map(K, V)        ; within pred, $1=key, $2=value
map(expr)                   : Map(K, V')       ; within expr, $1=key, $2=value
```

A key handed back — by `keys`, by `entries`, and as the `$1` of `filter` and of `map` — has the key type `K`, not the string it is stored under: see [§2.2.2](#_2-2-2-set-t) for how that is decided.

`map(expr)` answers a Map with the same keys, each value replaced by `expr` evaluated for that entry: `m.map($2 + "!")` on `{3: "c", 4: "d"}` is `{3: "c!", 4: "d!"}`, and `m.map($1 * 10)` on a `Map(Int, Int)` computes from the numeric key. A `fn` named as the expression takes the key and the value (`m.map(label)` is `m.map(label($1, $2))`), or the key alone if it declares one parameter.

`.entries` returns a **sequence of 2-element arrays** as `List(Tuple(K, V))`. A subsequent `map` / `sort-by` / `filter` lambda takes each pair apart as `$1=key, $2=value` ([§2.2.3](#_2-2-3-list-t)):

```kumiki fragment
fn sortedByCreatedAt(m: Map(Id, Item)) -> List(Id)
   = m.entries.sort-by($2.createdAt).map($1)
```

`get-or` is a polymorphic method that **can also be used for Option**:

```kumiki snippet
m.get-or(k, default)         # Map: default if there is no value
opt.get-or(default)          # Option: default if None, v if Some(v)
```

On a program's own union that reads as an `Option` or a `Result` (the dispatch rule in [§2.2.3](#_2-2-3-list-t)), `get-or`'s default is held to the type of the `Some` / `Ok` payload, as on that `Option` or `Result`: with `type Reading = Some(Int) | None`, `reading.get-or("none")` is [E0201](./errors.md#e0201-type-mismatch) `Expected Int but got Text`, as `opt.get-or("none")` is on an `Option(Int)`.

`.filter` **can be used on a List, a Map, or an Option**, and the runtime dispatches automatically by looking at the receiver's type (polymorphic dispatch):
- Receiver is List → evaluate `pred($1)` for each element, keep only elements that are `true`
- Receiver is Map  → evaluate `pred($1, $2)` (key, value) for each entry, keep only entries that are `true`
- Receiver is Option → for `Some(v)`, evaluate `pred` with `$1=v` (or, when `v` is a `Tuple(A, B)`, with `v` taken apart into `$1` / `$2`, [§2.2.3](#_2-2-3-list-t)): `true` keeps that `Some(v)`, `false` gives `None`; a `None` stays `None` without evaluating `pred` ([§2.2.4](#_2-2-4-option-t))

For example, when you chain like `m.keys.filter(...)`, `m.keys` returns `List(K)`, so `filter` runs with the List signature. Even if you write a mixed chain, the behavior follows the type.

### 2.2.2 Set(T)

```
size                        : Int
is-empty                    : Bool
has(x)                      : Bool
add(x)                      : Set(T)
remove(x)                   : Set(T)
toggle(x)                   : Set(T)
union(other)                : Set(T)
intersect(other)            : Set(T)
diff(other)                 : Set(T)
filter(pred)                : Set(T)
to-list                     : List(T)
```

**A Set literal is a Set.** A Set is written `{}` when empty, or as a list literal wherever a `Set` is declared: `slot s : Set(Int) = [5, 5]` is the Set of one member `5`. It is the same value `{}.add(5).add(5)` builds, so `s.has(5)` is `true`, `s.size` is `1`, and `s.add(5)` still has one member. "Declared" means any position the checker reads against a type — for example a slot, a record field, a `fn` parameter or return value, a reducer write, a `let … in` body, an element of a `List(Set(T))`, a value of a `Map(K, Set(T))` or the index of a `Map(Set(T), V)`, an argument whose parameter is a `Set` type ([§2.2](#_2-2-collection-methods)) — the element of `List.push` / `contains` on a `List(Set(T))`, a key or value of `Map.insert` on a `Map` of Sets — and a test's slot values, expected effect arguments and mocked results. So are an operand of `==` or `!=` whose other operand has a `Set` ([Language §1.9.4](./language.md#_1-9-4-operator-types)), and a branch, an item or an entry beside one that has it ([§1.9](./language.md#_1-9-expression-language)). The argument of `union` / `intersect` / `diff` is another `Set(T)` of the receiver's type, so a `List`, a `Set` of another element type or an `Option(Set(T))` there is [E0201](./errors.md#e0201-type-mismatch). A map literal with entries is a `Map`, though the empty one is a Set too, so `{"a": 5}` where a `Set(Text)` is declared is E0201 `Expected Set(Text) but got Map(Text, Int)` at the literal, whatever its values are: write `["a"]`.

Where the checker cannot decide the receiver's type, neither rule applies: `r[k]`, a record read by a computed key, has no type, so the argument of `r[k].union([2])` is neither checked nor built as a Set, and stays an array. That is a gap in what the checker resolves, not a rule a program may rely on. The accumulator of a `fold` always has a type ([§2.2.3](#_2-2-3-list-t)): from a `Set(Int)` slot `seen`, `nums.fold(seen, $1.union([2]))` builds the argument as a Set, and so does `nums.fold({}, $1.union([2]))`. A fragment over a `List(Set(T))` is not such a place: there `$1` is the element, typed `Set(T)` ([§2.2.3](#_2-2-3-list-t)), so `groups.map($1.union([2]).to-list)` builds the argument as a Set and reads its keys back as `T`. A member is keyed the way `add` keys it, so a literal of records or variants holds exactly what the `add` chain of the same members holds, keyed as the paragraphs below say.

**Keys read back as their declared type.** In the implementation a Set's elements and a Map's keys are stored as JavaScript object keys, which are strings, but the members that hand keys back — `Set(T).to-list`, `Map(K, V).keys`, `Map(K, V).entries`, the `$1` a `Set(T).filter` predicate is given for each element, and the `$1` a `Map(K, V).filter` predicate or `map` expression is given for each entry — answer the values the type says: a number when the key type is `Int` / `Float` / `Time` (or a `nominal` / `where` over one), a boolean for `Bool`, and the string itself for `Text`. So `tags.add(7).to-list` is `[7]`, a later `contains(7)`, `sort` or arithmetic agrees with the list's type, and `m.filter($1 == 3)` on a `Map(Int, V)` keeps the entry at `3`. A record, a variant, a tuple or an `Option` key is stored as its JSON, with each record's fields in sorted order, and reads back as the value it was written from. A key written in a Map literal (`{Some(1): "o"}`) is stored the same way. A `Map`'s `filter` hands its predicate each entry as one `(key, value)` pair, so `$1` is the whole key and `$2` the value whatever shape the key has: on `{(1, 2): 10, (3, 4): 0}`, `filter($2 > 0)` keeps `(1, 2)`. A stored key that is not the JSON a structured key type reads back from — a record key persisted before keys were encoded, a `Map(Color, Int)` whose keys are bare variant names — is refused by [`Decoder.Json`](./http.md#_6-1-4-the-decoder-type) when it decodes the map, and is a panic when a reader reaches one that arrived another way. Two exceptions to reading back exactly: a non-finite `Float` inside a structured key (`NaN`, `Infinity`, `-Infinity`) is JSON `null`, so those share one key and read back as `null`, and a `Bytes` inside one reads back as a plain object; a `Float` key on its own keeps `NaN` and the infinities apart. A `Decoder` would not read back at all: a key keeps none of the check a `Decoder.Json(T)` is, so a key or element type that is or holds a `Decoder` — `Set(Decoder)`, `Map({d: Decoder}, V)`, a `type Bag(T) = Set(T)` applied as `Bag(Decoder)` — is [E0204](./errors.md#e0204-effect-id-misuse) where it is written, and so is a Map literal keyed by one, such as `{Decoder.Text: 1}`, where no declared type judges it.

**One key per value.** Every member that writes, finds or removes an entry — `add` / `remove` / `toggle` / `has`, `get` / `get-or` / `insert` / `remove` / `update`, the index read `m[k]` and the index write `m[k] := v` — stores and looks up a key the same way, so two keys are one entry exactly when they are equal by `==` ([language §1.9.4](./language.md#_1-9-4-operator-types)). `picked.add(Red).has(Blue)` is `false`; `votes[Red] := 1` and `votes.insert(Green, 1)` write two entries; `m.remove(1)` on a `Map(Int, V)` removes the entry at `1`.

What is converted is decided from the receiver's type, wherever the receiver comes from: a slot, a `let`, a record field, a `fn` parameter, a call to a `fn` (the type its `->` declares, or without one its body's — [Language §1.8.2](./language.md#_1-8-2-syntax)), the `$1` / `$2` a fragment is handed (the element of a `List` or an `Option`, the key and value of a `.entries` tuple or of `Map.filter` / `Map.map`, the member of `Set.filter`, the value of `Map.update`, the accumulator of `fold`, typed as [§2.2.3](#_2-2-3-list-t) says), and the state a property-test invariant reads through `run-reducer` ([Testing §8.3](./testing.md#_8-3-property-tests)). A call a fragment decides is one too: `nums.fold(picked, $1.add($2)).to-list` from a `Set(Int)` slot `picked` is Ints. Where the checker cannot decide the receiver's type the keys stay strings — a record read by a computed key, and a call to a `fn` with no `->` whose body's type is not decided — and `filter`, `map` and `to-list`, which an `Option` (and for `map` a `Result`) has as well, may take a Map or Set holding `"_tag"` for a variant. That is a gap in what the checker resolves, not a rule a program may rely on: it closes as those types become decidable.

**Any `Text` is an ordinary key.** A key spelled like an `Object.prototype` member — for example `constructor`, `toString`, `valueOf`, `hasOwnProperty` or `__proto__` — or like a field a variant is held with — `_tag` or `_0` — is held only once it is written, as any other key is: on an empty `Map(Text, Int)`, `has("constructor")` is `false`, `get("constructor")` is `None` and `get-or("constructor", 0)` is `0`, and `toggle("toString")` on an empty `Set(Text)` adds it. Once written, such an entry reads back through every member, and `remove` of another key, `intersect`, `diff`, `filter` and `map` keep it as they keep any other. A Map or Set holding `"_tag"` whose type the checker decides is still read as a Map or Set by the members an `Option` has as well: a `Set(Text)` holding it lists it in `to-list`, and on the `Map(Text, Text)` `{"_tag": "Some", "_0": "x"}`, `filter($2 == "z")` is `{}` and `map($2 + "!")` is `{"_tag": "Some!", "_0": "x!"}`. Working example: [tag-key-in-map-and-set](https://github.com/kumikijs/Kumiki/blob/main/packages/examples/regressions/tag-key-in-map-and-set.kumiki).

### 2.2.3 List(T)

```
length                      : Int
is-empty                    : Bool
get(i)                      : Option(T)        ; i is Int
head                        : Option(T)
tail                        : List(T)
last                        : Option(T)
push(x)                     : List(T)
prepend(x)                  : List(T)
concat(other)               : List(T)
slice(start, end)           : List(T)          ; start and end are Int; without end, to the list's end
reverse                     : List(T)
sort                        : List(T)          ; T is Ord; ascending, as < orders it
sort-by(expr)               : List(T)          ; ascending by expr, as < orders it; stable
unique                      : List(T)
map(expr)                   : List(T')
filter(pred)                : List(T)
contains(x)                 : Bool
find(pred)                  : Option(T)
fold(init, expr)            : Acc              ; within expr, $1=acc, $2=elem
join(sep)                   : Text             ; T is Text, and sep is
chunk(n)                    : List(List(T))    ; n is Int
zip(other)                  : List(Tuple(T, U))
to-map(expr)                : Map(K, T)        ; K is what expr answers
group-by(expr)              : Map(K, List(T))  ; K is what expr answers
to-set                      : Set(T)
```

`to-map(expr)` indexes a list: each element is the value under the key `expr` answers for it, and where two give the same key the last one stays. `group-by(expr)` keeps every element, those of one key in the order of the list. Both add their keys in the order the list first gives them, but every `Map` lists the whole numbers from 0 to 4294967294 among its keys first, in ascending order, a `Text` such as `"10"` among them: over posts of 2026, 2024 and 2025, `posts.group-by($1.year).keys` is `[2024, 2025, 2026]`. To show the groups in an order of your own, sort their `.entries`. `to-set` keeps one of each value. With `users : List(User)`, `users.to-map($1.id)` is a `Map(UserId, User)`, `users.to-map($1.id).map($2.name)` a `Map(UserId, Text)`, and `users.map($1.team).to-set` a `Set(Text)`. A key or an element that is or holds a `Decoder` is [E0204](./errors.md#e0204-effect-id-misuse), as it is in a type. Working example: [14-index-a-list](https://github.com/kumikijs/Kumiki/blob/main/packages/examples/features/14-index-a-list.kumiki).

`contains(x)` and `unique` compare elements with `==`, which is by value
([language §1.9.4](./language.md#_1-9-4-operator-types)): `[Admin, Editor].contains(Admin)`
is `true` and `[Some(1), Some(1), None].unique` is `[Some(1), None]`. `unique` keeps
the first occurrence of each value, in order. A `Decoder` has no `==`, so on a `List`
whose element type is or holds one each is [E0201](./errors.md#e0201-type-mismatch).

`join(sep)` writes each element as it is, so it takes a `List(Text)`, a `nominal` or a `where` over
`Text` included. On any other list it is [E0201](./errors.md#e0201-type-mismatch) at the call (one
whose element type is still open, as `[]`'s is, is not checked): with `nums : List(Int)`,
`nums.join(", ")` is written `nums.map($1.show).join(", ")`. `map` takes a pair apart, so one is
written with both its halves: `m.entries.map($1.show + " " + $2.show).join(", ")`. The message
suggests a `map` only where it leaves nothing out, so none for a list of `Option`s, whose `show` is
the tag alone.

**Parenthesis-free shortcut**: argument-less methods (`is-empty` / `length` / `reverse` / `sort` / `unique` / `head` / `tail` / `last` / `to-set`) **can omit `()` and be written like a field**:

```kumiki fragment
slot todos : List(Todo) = []
fn count() -> Int = todos.length              # parenthesis-free OK
fn empty() -> Bool = todos.is-empty           # same as above
fn norm() -> List(Todo) = todos.reverse       # same as above
```

> **Dispatch rule.** `recv.m` is dispatched by the **inferred type** of `recv`, not by name: if `recv` is a record with a field `m`, it reads the field; if `recv` is a stdlib type with method `m`, it uses the shortcut. So a record field literally named like a method (`node.head` on `{head, …}`) is read as the field — not shadowed. When the receiver type is **known** and `m` is neither a field nor a member, it is a compile error ([errors E0108](./errors.md#e0108-undef-member)). A member is a name listed for **that** receiver in §2.2.1–§2.2.10 (and `show`, which every value has — on an `EffectId` it is [E0204](./errors.md#e0204-effect-id-misuse), not E0108, §2.2.7) — a name listed for another receiver is not one: a `List` has `length`, not `size`, and a `Result` has no `filter` even though a `Map` has one. A `Duration` is a `nominal Int`, so it has the `Int` members and `to-ms`. A union has no member table, and the runtime reads a member off the variant object the value holds. Its members are `show`; each of `is-some` / `is-none` (§2.2.4) and `is-ok` / `is-err` (§2.2.5) whose tag it names, a `Bool` that tests the tag alone; and the other members of `Option` or `Result` where every variant is one of that type's tags, carrying a payload where the tag does (`Some(T)` and `None`, `Ok(T)` and `Err(E)`). Those read the union as that type, and their results are typed as on it, but a result of the receiver's own type is the union itself: `type Pick = Some(Int) | None` reads as an `Option(Int)`, so `.get-or(0)` on it is an `Int`, and `.get-or(0, 1)` and `.get(0)` are [E0213](./errors.md#e0213-call-arity-mismatch), as on an `Option(Int)`, while `.filter($1 > 0)` and `.or(None)` are a `Pick`, not an `Option(Int)`, and the `other` of `.or` is a `Pick` too. Any other name is E0108, a `List`'s or a `Map`'s member as much as a field, whatever the variants' payloads declare ([E0108's union paragraph](./errors.md#e0108-undef-member)): `.filter` on `type Box(T) = Full(T) | Empty` is refused, since the runtime would read the variant object as a `Map`, and so is `.get` on `type Health = Ok | Degraded | Down`, which would hand `Degraded` back as the payload. When the receiver type can't be inferred (e.g. an untyped reducer payload), the name-based dispatch is used unchanged.

**The lambda arguments of `map` / `filter` / `find` / `sort-by` / `to-map` / `group-by`** are decided by the receiver's **type**, not by the value at run time:
- An element that is a `Tuple(A, B)` — the `[k, v]` pair `.entries` produces — is taken apart: `$1` is its first half, `$2` its second. Example: `m.entries.sort-by($2.createdAt).map($1)` with `$1=key`, `$2=value`. An `Option` / `Result` holding a `Tuple(A, B)` is taken apart the same way.
- A `Map(K, V).filter` predicate and a `Map(K, V).map` expression are handed each entry: `$1=key`, `$2=value` ([§2.2.1](#_2-2-1-map-k-v)).
- A `Set(T).filter` predicate is handed each member, read back as its type ([§2.2.2](#_2-2-2-set-t)): `$1` is the member, `T`, **whole** — a `Tuple(A, B)` member included, as a `Map`'s key is — and the fragment binds no `$2`: writing one is [E0103](./errors.md#e0103-undef-ref-undef-slot). A member that does not read back as its type — a `Bytes` one, or one whose type is a type parameter — leaves `$1` with no type.
- Any other element of a `List`, and the value of an `Option` (`map` / `filter`) or of a `Result` (`map`), is `$1` **whole** — a `List` element with two items included: `[[1, 2], [3, 4, 5]].map($1.length)` is `[2, 3]`, and `Some([1, 2]).filter($1.length > 1)` is `Some([1, 2])`. Such a fragment binds no `$2`: writing one is [E0103](./errors.md#e0103-undef-ref-undef-slot) (`"$2" is not bound here — …`), rather than the index or a second copy of `$1`. That holds anywhere inside the fragment, a `$2` in another method's argument included: `nums.map($1.min($2))` is E0103 too, since only a fragment binds positionals and that argument reads the fragment's.
- On a program's own union that reads as an `Option` or a `Result` (the dispatch rule above), the fragment is handed what one over that `Option` or `Result` is: `$1` is the payload of its `Some` / `Ok` — of its `Err` for `map-err` — with the type that variant declares. `map` and `filter` hand it whole unless it is a `Tuple(A, B)`, which is taken apart as above; `flat-map` and `map-err` hand it whole, a `Tuple(A, B)` included. With `type Pair = Some(List(Int)) | None` holding `Some([3, 4])`, `pair.map($1.reverse)` is `Some([4, 3])`, and `pair.map($2)` is E0103.
- Everywhere else the lowering falls back to reading the value: a 2-element array is taken apart into `$1` / `$2`; anything else is `$1`, with `$2` the index (`map` / `find` / `to-map` / `group-by`) or `$1` again (`filter` / `sort-by`). That is where the checker cannot decide the element type (a type parameter, an untyped payload — `nums.fold([], $1.push([$2, $2])).map(…)`). A method the receiver does not have at all — `Map.find` / `sort-by`, `Option.find` / `sort-by`, `Result.filter` / `find` / `sort-by`, any of them on a receiver that is not a collection — is [E0108](./errors.md#e0108-undef-member) instead, by the dispatch rule above. A `fn` named as the fragment there takes a second parameter only over a receiver the checker cannot decide; over a known one it is [E0213](./errors.md#e0213-call-arity-mismatch). These are gaps, not rules a program may rely on, and they close as the types become decidable.

**The lambda arguments of `fold(init, expr)`** are the accumulator, `$1`, and the element, `$2`, which is handed over whole — a `Tuple(A, B)` element is not taken apart. `$1` has the accumulator's type and `$2` the element's ([Language §1.8.6](./language.md#_1-8-6-partial-application-and-higher-order-functions)). The accumulator's type is the wider of the init's type and the fragment's result type — the one the other is assignable to, and the init's when each is assignable to the other, unless the result fills a `?` the init's type leaves (`[]` is a `List(?)`, `None` an `Option(?)`), where it is the result's. In `nums.fold("", $1 + $2.show)` it is a `Text`. `nums.fold(0, f)` checks `f`'s first parameter against `Int` where `f` answers an `Int` and against `Float` where it answers one, so `fn grow(acc: Int, p: Float) -> Float` is [E0201](./errors.md#e0201-type-mismatch) at `grow`. Over a `List(Float)`, `ps.fold(0, $1 + $2)` widens an `Int` init to a `Float` accumulator, and `xs.fold([], step)` with `fn step(acc: List(Text), x: Int) -> List(Int)` has a `List(Int)` one, so `step` is E0201 at its name. A widened type is the next `$1`, so the fragment is read again with it until it answers no wider type, four readings at most: `ps.fold({a: 0, b: 0}, let r = $1 in {a: r.b, b: r.a + $2})` widens to `{a: Int, b: Float}` and then to `{a: Float, b: Float}`. A fragment whose result and the init's type fit neither way is [E0201](./errors.md#e0201-type-mismatch), at the fragment, or at the `fn`'s name when it is named bare: from an `Int` init, `xs.fold(0, $1.show)` is E0201, since it would hand the second step a `Text`. An init of `{}` is the empty Map, the empty Set and the empty record alike, so the accumulator's type is, in this order:

- the type of the place the `fold` lands in, where that is a declared one: a `fn`'s `->`, a slot, an argument or a record's field, through an `if`, a `let … in`, a `match` and a literal, as for any value. In `fn index(xs: List(Item)) -> Map(Text, Int) = xs.fold({}, $1.insert($2.cat, "x"))` the `"x"` is E0201.
- the type of the `fn` parameter the fragment passes `$1` to, as the first one of the `step` in `xs.fold({}, step)` or of the `bump` in `xs.fold({}, if $2.on then bump($1, $2.cat) else $1)`.
- the one of a Map and a Set that has the members the fragment calls on `$1`, holding all that they put there: `xs.fold({}, $1.insert($2.id, true))` is a `Map(Int, Bool)`, so its `.keys` are a `List(Int)`, and `xs.fold({}, $1.add($2.id))` a `Set(Int)`. A name a `let` or a `match` gives `$1`, an `if` or a `match` that answers it, and what a member such as `remove` or `filter` leaves of it are read as `$1` is: `xs.fold({}, $1.remove($2.cat).insert($2.cat, $2.id))` is a `Map(Text, Int)`.
- the type of what the fragment answers in place of `$1`, as the slot `m` in `xs.fold({}, if $2.on then m else $1)`.

A `{}` in a field of a record init, `xs.fold({byId: {}, n: 0}, …)`, or in an item of a tuple init is read the same way, off what the fragment does with `$1.byId` or with the name a tuple pattern gives the item, and off the field that a `.copy` or a record literal writes. Where none of these says, the `{}` is [E0246](./errors.md#e0246-untyped-fold-init): start from a value that has a type, a slot or a `fn empty() -> Map(Text, Int) = {}`.

A fold into a Set starts from `{}` or a typed Set: `[]` is a `List`, so `xs.fold([], $1.add($2))` is [E0108](./errors.md#e0108-undef-member), and a `fn` there whose accumulator parameter is a `Set(Int)` is [E0201](./errors.md#e0201-type-mismatch). A fragment whose result type the checker cannot decide is checked against nothing: `xs.fold(0, r[k])` passes, with `k` a `Text` slot, whatever the field it names holds.

**`sort-by(expr)` orders by the key the way `<` orders two values** ([language §1.9.4](./language.md#_1-9-4-operator-types)): a number or a `Time` numerically, a `Text` as `<` compares two `Text`s. Elements whose keys are equal keep the order they had. A key with no order — a record, a variant, a `Bool`, an `Option`, a container — is [E0201](./errors.md#e0201-type-mismatch), as `a < b` on the same two values would be. The key may also be a `fn` passed by name (`xs.sort-by(keyOf)`); what a call to it answers is the key's type — the type its `->` declares, or without one its body's ([Language §1.8.2](./language.md#_1-8-2-syntax)).

- **`Text` order is UTF-16 code-unit order**, not a locale's collation: `"Z" < "a"`, `"B" < "a"`, and kana and kanji sort by code point rather than in dictionary (reading) order.
- **A key is ordered as the value it is at runtime.** A field declared numeric or `Time` whose value arrives as `Text` — for example from an HTTP JSON body, which is not converted to the declared types — is ordered as `Text`: `"10"` before `"9"`.
- **A key with no value to order — absent, or `NaN` — sorts after every other key**, keeping its order. A numeric key is `NaN` wherever arithmetic makes it one (`0.0 / 0.0`, `(-1.0).sqrt`, `(-1.0).sqrt.floor`), and a key is absent where its value arrived without it (a field an HTTP JSON body omits or sends as `null`) or where the checker could not type it; compared as "equal" to every key, a single one would otherwise stop the rest from sorting.

**`sort` takes a list whose elements have an order.** `T is Ord` means `<` orders two of them, as it has to for a `sort-by` key: a number, `Text` or `Time`, or a `nominal` or a `where` over one. On any other list — of records, variants, `Bool`s, `Option`s or containers — `xs.sort` and `xs.sort()` are [E0201](./errors.md#e0201-type-mismatch) at the call, and `sort-by` orders such a list by a key.

**`sort` orders the elements themselves the same way when they are all numbers or all `Text`**, judged by each element's runtime type with the absent ones left out: a `List(Int)`, `List(Float)` or `List(Time)` numerically, and a `List(Text)` in UTF-16 code-unit order, so `[3, 1, 2, 10].sort` is `[1, 2, 3, 10]` and `["9", "10"].sort` is `["10", "9"]`. An absent element sorts after every other, keeping its order, as an absent key does in `sort-by`. Non-finite `Float` values — what the functions of [§2.2.7](#_2-2-7-int-float) give outside their domain, and what `/` gives for a zero divisor ([language §1.9.4](./language.md#_1-9-4-operator-types)) — are numbers like any other: `-Infinity` sorts before every finite value and `Infinity` after, so `[10.0, 9.0, 1.5, 1.0 / 0.0].sort` is `[1.5, 9.0, 10.0, Infinity]`. `NaN`, which `<` orders against nothing, sorts after every other element, `Infinity` included, as a `NaN` key does in `sort-by`: `[(-1.0).sqrt, 2.0, 1.0].sort` is `[1.0, 2.0, NaN]`. A list holding both numbers and `Text` — a `List(Float)` some of whose values arrived as `Text`, say — is ordered by each element's text instead, absent elements still last, because `<` between a number and a `Text` is no order: such a list holding `10`, `"9"` and `2` sorts as `10`, `2`, `"9"`, where `sort-by` on the same keys gives `2`, `"9"`, `10`.

**A `filter` or `find` predicate answers a `Bool`**, for `filter` over a `List`, an `Option`, a `Map` and a `Set` alike, and over a program's own union read as an `Option` as above: `filter` keeps each element it holds for, and `find` answers the first. A predicate that answers anything else is [E0201](./errors.md#e0201-type-mismatch) at the predicate — over a `List(Int)`, `xs.filter($1 + 1)` is `Expected Bool but got Int`, and so are `xs.find($1 + 1)`, `xs.filter(f)` for `fn f(n: Int) -> Int` and `score.filter($1 + 1)` over `type Score = Some(Int) | None` — and one whose answer the checker cannot type is checked against nothing.

### 2.2.4 Option(T)

```
is-some                     : Bool
is-none                     : Bool
get                         : T               ; panics if None
get-or(default)             : T
map(expr)                   : Option(T')
flat-map(expr)              : Option(T')
filter(pred)                : Option(T)
or(other)                   : Option(T)
to-list                     : List(T)
```

`get` takes no argument on an `Option`, nor on a `Result` ([§2.2.5](#_2-2-5-result-t-e)), so there it may be written without parentheses: `o.get`. On a `Map` it takes a key and on a `List` an index ([§2.2.1](#_2-2-1-map-k-v) / [§2.2.3](#_2-2-3-list-t)), so a bare `m.get` there is the zero-argument call `m.get()` and the same [E0213](./errors.md#e0213-call-arity-mismatch), not a read of the whole map.

### 2.2.5 Result(T, E)

```
is-ok                       : Bool
is-err                      : Bool
get                         : T               ; panics if Err
get-err                     : E               ; panics if Ok
get-or(default)             : T
map(expr)                   : Result(T', E)
map-err(expr)               : Result(T, E')
flat-map(expr)              : Result(T', E)
or(other)                   : Result(T, E)
to-option                   : Option(T)
```

**A `flat-map` fragment answers the receiver's own container.** On a `Some` / `Ok`, the call's result is what the fragment answers, as it is, so over an `Option(T)` the fragment answers an `Option`, and over a `Result(T, E)` a `Result` whose error is an `E`; the value inside is the fragment's to choose. `Some(…)`, `None`, `Ok(…)`, `Err(…)` of an `E`, a `fn` whose `->` is one of those, and an `if` or a `match` whose every branch is one, all are. Any other answer is [E0201](./errors.md#e0201-type-mismatch) where it is written: over an `Option(Int)`, `o.flat-map($1 + 1)` is `Expected Option(?) but got Int` and `o.flat-map({n: $1})` is `Expected Option(?) but got {n: Int}`, where `o.flat-map(Some($1 + 1))` is right, and over a `Result(Int, Text)`, `r.flat-map(Err($1))` is `Expected Text but got Int`. Over a program's own union that reads as an `Option` or a `Result`, as the fragment's `$1` reads it, the fragment answers the union itself, since its `None` / `Err` is handed back as it is: with `type Score = Some(Int) | None`, `score.flat-map(if $1 > 5 then Some($1 - 5) else None)` is right, and `score.flat-map($1.show.parse-int)` is `Expected Score but got Option(Int)`. A type argument only the `Some` / `Ok` payload holds is the fragment's to choose, as `T` is over an `Option(T)`: over `type Maybe(T) = Some(T) | None` applied as `Maybe(Int)`, the fragment answers a `Maybe(?)`, and so it does over an alias of it, such as `type Score = Maybe(Int)`. A fragment whose answer the checker cannot type — a `fn` with no `->` whose body's type is not decided — is checked against nothing.

> **Panic semantics.** `Option.get` / `Result.get` (the polymorphic unwrap, also written paren-free as `value.get`) panic on the empty case (`None` / `Err`); `Result.get-err` panics on `Ok`. All raise the one controlled panic signal handled by the live runtime — see [Error Handling](./lifecycle.md#_7-2-error-handling). In a reducer the panic puts back what the reducer wrote. In a tile it takes the place of the page, or of the nearest `error-boundary` ([Lifecycle §7.3](./lifecycle.md#_7-3-error-boundaries-per-tile)), so a tile reads the value with a `match`, with `get-or(default)`, or with a `.get` behind a check, `when(o.is-some, text(o.get))`. `check` warns of a `.get` in a tile that nothing checks ([W0238](./errors.md#w0238-unguarded-get-warning)).

### 2.2.6 Text

```
length                      : Int
is-empty                    : Bool
upper                       : Text
lower                       : Text
trim                        : Text
starts-with(s)              : Bool             ; s is Text
ends-with(s)                : Bool             ; s is Text
contains(s)                 : Bool             ; s is Text
split(sep)                  : List(Text)       ; sep is Text
replace(from, to)           : Text             ; from and to are Text
slice(start, end)           : Text             ; start and end are Int; without end, to the text's end
url-encode                  : Text
parse-int                   : Option(Int)
parse-float                 : Option(Float)
```

`replace(from, to)` replaces every occurrence of `from`, matched as plain text, with `to` as written: `"a-b-c".replace("-", "+")` is `"a+b+c"`, and `"a.b.c".replace(".", "/")` is `"a/b/c"`. `to` has no substitution syntax. A `$` in it is text, whatever follows it, so `"cost: X".replace("X", "$$5")` is `"cost: $$5"` and `"a-b".replace("-", "$&")` is `"a$&b"`, whether `to` is a literal or a value read from a slot. Occurrences are found left to right and do not overlap, so `"aaa".replace("aa", "b")` is `"ba"`; an empty `from` matches at every UTF-16 code-unit position, the end included, so `"abc".replace("", "-")` is `"-a-b-c-"`.

`text.url-encode` is `text` percent-encoded as one part of a URL, a path segment or a query value: every character but ASCII letters, digits and `-_.!~*'()` is written as the `%XX` of its UTF-8 bytes, so `"a/b & c".url-encode` is `"a%2Fb%20%26%20c"`. Half of a surrogate pair, which has no UTF-8, is written as `U+FFFD`. A `link`, a `navigate` and a request take the value as it is, in their `params` or `query` ([Routing §3.3.3](./routing.md#_3-3-3-dynamic-path-construction), [HTTP §6.1.2](./http.md#_6-1-2-standard-effect)), and encode it themselves; this member is for a URL written anywhere else, as in `image(src="/avatars/" + name.url-encode + ".png")`.

`text.parse-int` reads `text` as [`Int.parse(text)`](#_2-4-3-type-conversion) does, and `text.parse-float` as `Float.parse(text)` does. It is one reading, so the two spellings never make different values of the same text. Only decimal text is read, and only the whole of it: `"3.7".parse-int`, `"1e3".parse-int`, `"0x10".parse-int` and `" 12 ".parse-int` are all `None`, while `"3.7".parse-float` is `Some(3.7)` and `"1e3".parse-float` is `Some(1000)`. A fraction is not truncated into an `Int` — when truncating is what is meant, write `text.parse-float.map($1.to-int)` — and blanks are not read past: `text.trim.parse-int` reads text that may carry them. Where an `Option` of a refined type is held, the text is read as that type instead, by its own `parse`: with `type Cents = nominal Int where positive`, `t.parse-int` written into an `Option(Cents)` is [E0242](./errors.md#e0242-parse-skips-refinement), and `Cents.parse(t)` is the reading.

### 2.2.7 Int / Float

```
abs, neg, min(b), max(b), clamp(lo, hi)       ; b, lo and hi are numbers the receiver compares with
floor, ceil, round                            ; -> Int
sqrt, log, exp, pow(n)                        ; -> Float; log is the natural logarithm; n is Float
show, to-float (Int), to-int (Float, truncated)
```

`floor` / `ceil` / `round` are *typed* `Int` whatever they are given, and `round`'s ties go up, toward +∞ — `(-2.5).round` is `-2`. `sqrt` / `log` / `exp` are typed `Float`. `abs` and `neg` have the receiver's type, as unary `-` does, so a `nominal` keeps its name: with `type Cents = nominal Int`, `c.neg` is a `Cents`. A receiver with a `where` answers its bare `Int` or `Float`, since `neg` breaks `positive` and `abs` breaks `negative`. `min`, `max` and `clamp` answer one of the numbers they are handed, so each is a `Float` when the receiver or an argument is one and an `Int` when all are: on an `Int` `n`, `n.max(1)` is an `Int` and `n.max(0.5)` a `Float`. When the receiver is an `Int` and no argument is a `Float`, an argument whose type the checker cannot decide leaves the answer with no type. `pow` is a `Float`, always, as `/` is ([Language §1.9.4](./language.md#_1-9-4-operator-types)): `2.pow(-1)` is `0.5`, so an `Int` receiver promises no `Int`. Take `.to-int` or `.round` where a whole number is wanted: `n := n.pow(2).to-int`.

These are the arithmetic Kumiki has. There is no `math` namespace: a qualifier is a capitalised name, so `math.abs(x)` is a reference to a name called `math` and reports [E0103](./errors.md#e0103-undef-ref-undef-slot).

An argument outside a function's domain produces what the platform produces — `(-1.0).sqrt` is `NaN`, `(0.0).log` is `-Infinity` — and `.show` renders those as `"NaN"` and `"-Infinity"`. Non-finite `Float` values — what these functions give outside their domain, and what `/` gives for a zero divisor (`1.0 / 0.0` is `Infinity`; [language §1.9.4](./language.md#_1-9-4-operator-types)) — are numbers like any other: `sort` puts `-Infinity` before every finite value, `Infinity` after, and `NaN` after every other element ([§2.2.3](#_2-2-3-list-t)). Kumiki has no separate not-a-number type, and the `Int` above is the type, not a promise about the value: `(-1.0).sqrt.floor` is typed `Int` and is `NaN`. A refinement (`where between(…)`) is how a slot refuses one.

`x.show` is the **common-to-all-types** stringification method. Every value, a record included, has `.show : Text`; a record that declares a field `show` reads the field. Kumiki has no name called `to-text`. On an `EffectId`, an opaque handle whose text is the runtime's to choose, `.show` is [E0204](./errors.md#e0204-effect-id-misuse) ([§2.1.1.1](#_2-1-1-1-effectid)).

It is also the one text form a value is put into text with: `+` with a `Text` ([§2.4.5](#_2-4-5-string-formatting)), `fmt`, `TypeName.show(v)` ([§2.4.3](#_2-4-3-type-conversion)) and a tile's text all render a value as its `show`. A nullish is the empty string, a variant its tag, a number, a `Bool` and a `Text` their text. A record and a collection are written as the literal a program writes one with:

| Value | `show` |
|---|---|
| a record | `{name: "ada", age: 3}` — each field as `name: value`, in the order the record holds them |
| `List(T)` | `[1, 2]` |
| `Tuple(T1, …, Tn)` | `(1, "a")` |
| `Map(K, V)` | `{"a": 1}` — each entry as `key: value`, in the order `keys` answers them |
| `Set(T)` | `[1, 2]` — its members, in the order `to-list` answers them, as a Set literal lists them ([§2.2.2](#_2-2-2-set-t)) |

Each part of one is written by the same rule, with one difference: a `Text` inside a record or a collection is quoted, escaped as JSON escapes a string (`["a", "say \"hi\""]`), where a `Text` on its own is its text. A variant inside one is its tag (`[Some, None]`, `{role: Admin}`), and an empty List or Set is `[]`, an empty Map `{}`. A Map key and a Set member are the values `keys` / `to-list` hand back: `{3: "c"}` for a `Map(Int, Text)`, <code v-pre>{{x: 0, y: 0}: "o"}</code> for a `Map(Pt, Text)`. `Bytes` is its base64 (`aGk=`, [§2.2.10](#_2-2-10-bytes)), and a `Time` or a `Duration` the number of milliseconds it holds ([§2.2.9](#_2-2-9-duration)), on their own and inside a structure alike.

At run time a Map is an object like a record, a Set an object of its members, and a Tuple an array like a List, so it is the **type** that decides which of them a value is written as. The checker hands `show` that type wherever it shows an expression whose type has a Map, a Set or a Tuple in it, through aliases, generics and a type that contains itself. Where the checker cannot decide the type — a record read by a computed key, the result of a `fn` with no `->` whose body's type it cannot decide, and the part of a generic type below its first repeat under an argument no smaller than its own (`type N(T) = {v: T, kids: List(N(List(T)))}`) — a Map is written as a record of its stored keys, a Set as a record of `true`s and a Tuple as a List, and a Map with a `_tag` key reads as a variant, written as that key's value. That is a gap in what the checker resolves, not a rule a program may rely on.

### 2.2.8 Time

```
Time.now                    : Time            ; the current time — the builtin now (§2.4.2)
Time.parse(text)            : Option(Time)    ; ISO8601
plus(duration)              : Time            ; duration is Duration
minus(duration)             : Time            ; duration is Duration
diff(other)                 : Duration        ; other is Time; the receiver minus other
format(pattern)             : Text            ; pattern is Text, "yyyy-MM-dd HH:mm"
to-ms                       : Int             ; milliseconds since the Unix epoch
```

`a.diff(b)` is `a` minus `b`, the time from `b` to `a`, so `b.plus(a.diff(b))` is `a` whichever of the two comes first. It is positive when `a` is the later instant, negative when it is the earlier one, and zero when both are the same instant. `due.diff(now)` is negative once `due` has passed, and `now.diff(start)` is the time elapsed since `start` ([§2.2.9](#_2-2-9-duration)). The distance between two instants, whichever is the later, is `a.diff(b).to-ms.abs`.

`format` replaces each of these tokens with that field of the instant and copies the rest of the pattern through verbatim:

| token | field |
|---|---|
| `yyyy` | year, 4 digits |
| `MM` | month, `01`–`12` |
| `dd` | day of month, `01`–`31` |
| `HH` | hour, `00`–`23` |
| `mm` | minute, `00`–`59` |
| `ss` | second, `00`–`59` |

Every occurrence of a token is replaced, including one inside a word: `format("summer dd")` renders `su05er 14`, because `mm` is a token wherever it appears. There is no escape — a pattern is tokens and separators (`-`, `/`, `:`, spaces, and the `T` of `ddTHH`), not prose. Words go beside it: `"on " + at.format("dd")`. Other letters in a pattern that is written out are warned of ([W0237](./errors.md#w0237-unknown-time-token-warning)).

The fields are **local** ones. The result carries no timezone in it, so it is read as the reader's wall clock; UTC fields would show the wrong day to every reader whose local date differs from the UTC one at that moment — after midnight east of Greenwich, and during the evening west of it.

`Time.parse` yields the instant as a millisecond number, the same representation [§2.2.9](#_2-2-9-duration) gives every `Time`; text that names no instant — including the empty string — is `None`. It reads one form, ISO 8601's calendar date with an optional time and zone, and refuses everything else:

```
YYYY-MM-DD ( [Tt ] HH:MM ( :SS ( .fraction )? )? )? ( Z | z | ±HH:MM )?
```

| part | accepted |
|---|---|
| date | exactly four digits of year, then `-MM-DD` with two digits each, on the calendar |
| separator | `T`, `t` or one space |
| time | `HH` `00`–`23`, `MM` `00`–`59`, optional `:SS` `00`–`59`, optional `.` and one or more digits (read to the millisecond; further digits are dropped) |
| zone | `Z`, `z`, or `+HH:MM` / `-HH:MM` with `HH` `00`–`23` and `MM` `00`–`59` |

Without a zone the text is on the **local** clock, a date-only string included: `"2026-08-14"` is local midnight, not the UTC midnight the platform's own parser gives it. `format` renders local fields, so reading `"2026-08-14"` as UTC would hand back `2026-08-13` west of Greenwich, and a `type="date"` input produces exactly that string (a `type="datetime-local"` one produces `"2026-08-14T21:05"`, also local). With a zone the text is that instant: `"2026-08-14Z"` is UTC midnight and `"2026-08-14T21:05+09:00"` is `12:05` UTC. The year is the one written, so `"0050-01-01 10:00"` is the year 50, not 1950.

A date that is not on the calendar names no instant, so `Time.parse("2026-02-30")`, `Time.parse("2026-13-01")` and `Time.parse("2026-00-10")` are `None`, and so are `"2026-02-30T10:00"` and `"2026-02-30Z"`. The platform's parser would roll such a date over into the next month (`2026-02-30` as March 2nd), so the result would be a different day. Everything outside the form above is `None` too, whatever the platform's parser makes of it, which differs between engines: `"1"`, `"hello 12"`, `"March 7"`, `"Tue 5"`, `"2026-2-30"`, `"2026/02/30"` and `"Aug 14 2026"` are `None`, and so are the ISO 8601 forms the grammar leaves out: `"2026-08-14T24:00"`, a leap second (`"2016-12-31T23:59:60Z"`), an hour without its minutes (`"2026-08-14T21"`), a comma before the fraction (`"21:05:09,5"`), an offset without its colon (`"+0900"`) or its minutes (`"+09"`), the basic format without separators (`"20260814"`), a date without its day (`"2026-08"`, `"2026"`), week and ordinal dates (`"2026-W33-5"`, `"2026-226"`), and the extended-year form (`"+002026-08-14"`, any year that is not four digits). The reading is exact, as it is for every base in [§2.4.3](#_2-4-3-type-conversion): text with blanks around it, such as `" 2026-02-28"`, is `None`. Trim the text first when blanks are expected.

[`T.parse`](#_2-4-3-type-conversion) on a type whose base is `Time` reads text with this grammar, and so does an `input` bound to a `Time` ([Forms §5.1.1](./forms.md#_5-1-1-elements-that-support-bind)). So does [`Decoder.Json`](./http.md#_6-1-4-the-decoder-type), for a `Time` field it is given as text, and so does `format`, when the `Time` it is given is held as text, as one a host provider delivered in place of what the request's `decode` read can be. `format` ignores blanks around such text and reads the rest as `Time.parse` does. Text that `Time.parse` refuses names no instant there either, so `"1"`, `"2026"` and `"1772877600000"` name no instant, rather than that many milliseconds after the epoch. A `Time` that is a number is the instant it counts. Given a value that names no instant, `format` renders every field as `NaN`, as `.show` renders a `NaN`, and pads `yyyy` to `0NaN`: `"yyyy-MM-dd HH:mm"` gives `0NaN-NaN-NaN NaN:NaN`. A number beyond the range the platform's clock holds, more than 8.64e15 milliseconds either side of the epoch, names no instant either. `format` reports every value that names no instant via `console.error`, naming the value and the pattern (`[kumiki] Time.format("yyyy-MM-dd HH:mm") was given "next tuesday", which names no instant, so each field renders as NaN`), once for every call, so the verification tiers (`smoke` / `runScenario` / e2e, which capture `console.error`, [Testing §8.10](./testing.md#_8-10-the-three-layers-of-tooling-verification)) flag a page that shows it. An `input` of `type="date"` or `type="datetime-local"` bound to a `Time` ([Forms §5.1.1](./forms.md#_5-1-1-elements-that-support-bind)) shows its value through the same formatting, so such a value leaves the field empty, and is reported the same way, naming the field as the program writes it: `[kumiki] input(bind=day, type="date") was given "next tuesday", which names no instant, so the field shows nothing`. Arithmetic and comparison read no text: `plus`, `minus`, `diff`, `to-ms` and the comparison operators expect a `Time` that is a number, and a `Time` held as text gives them no defined result.

### 2.2.9 Duration

```
Duration.ms(n)              : Duration   ; n is Float, so an Int too
Duration.s(n)               : Duration
Duration.m(n)               : Duration   ; min is also valid
Duration.h(n)               : Duration
Duration.d(n)               : Duration   ; days is also valid
to-ms                       : Int
```

Time / Duration are represented at runtime as a **raw number of milliseconds**. An operation like `time.plus(Duration.h(72))` is expanded into a simple ms addition. A `Duration` is signed: `a.diff(b)` is negative when `a` is the earlier instant ([§2.2.8](#_2-2-8-time)).

Milliseconds are also the unit a program sees: `now` answers milliseconds since the Unix epoch, and two instants one second apart `diff` to `Duration.s(1)`, whose `to-ms` is `1000`.

Every constructor takes its magnitude, and dropping the parentheses does not make one a value: `Duration.h` is read as a call given no argument, which is the same [E0213](./errors.md#e0213-call-arity-mismatch) as `Duration.h()`. `Bytes.*` below is read the same way. Before that, the bare spelling was a field read that evaluated to nothing at all — and a duration of nothing is a duration of zero, which nothing reported.

```kumiki fragment
fn isSoon(due: Time) -> Bool = due < now.plus(Duration.h(72))
fn elapsed(start: Time) -> Duration = now.diff(start)
```

### 2.2.10 Bytes

`Bytes` is a raw byte sequence (`Uint8Array` at runtime). It has no collection-style methods in v0.x; only constructors are provided.

```
Bytes.from-text(text)       : Bytes        ; UTF-8 encode; text is Text
Bytes.from-base64(text)     : Bytes        ; standard base64 decode; text is Text
Bytes.from-bytes(list)      : Bytes        ; from List(Int) (each value masked to its low 8 bits)
```

`b.show`, the `show` every value has ([§2.2.7](#_2-2-7-int-float)), is the bytes in **standard base64** with `=` padding: the text `Bytes.from-base64` decodes. So `Bytes.from-base64(b.show) == b` for every `Bytes`, including bytes that are not UTF-8 and the empty `Bytes`. `Bytes.from-text("hi").show` is `"aGk="`, `Bytes.from-bytes([255, 0, 128]).show` is `"/wCA"`, and an empty `Bytes` shows as `""`. Everything that renders a value through `show` renders a `Bytes` this way: `Bytes.show(b)`, `+` with a `Text` side and `fmt` ([§2.4.5](#_2-4-5-string-formatting)), a tile's text, a `check`'s or `radio`'s `label`, a `fieldset`'s `legend` and an ARIA attribute's value ([§2.3.10](#_2-3-10-common-specification-of-props)). `Bytes.parse` is not the inverse of `show`: it reads its text as UTF-8 ([§2.4.3](#_2-4-3-type-conversion)), so a shown `Bytes` is read back with `Bytes.from-base64`.

---

## 2.3 Tile Primitive Elements

Kumiki's built-in tiles. They are **semantic tags** and are not literal translations of HTML tags.

### 2.3.1 Structural Elements

| Element | Role | Main props |
|---|---|---|
| `page` | the app's root screen, with a padding of 24px until `pad` gives it another ([Style §4.10](./style.md#_4-10-global-css-reset)) | `title`, `class` |
| `region` | a named section | `aria-label`, `class` |
| `row` | horizontal layout | `gap`, `align`, `justify` |
| `column` | vertical layout | `gap`, `align`, `justify` |
| `stack` | overlapping placement | `align` |
| `grid` | grid | `cols`, `gap` |
| `box` | generic container | `class`, `style` |
| `card` | card | `class` |
| `panel` | panel | `class` |
| `divider` | divider | `orientation` |
| `scroll` | scroll container | `direction`, `max-height` |

Each of them but `divider` renders a `<div>`, and `as` picks another element for it: `section`, `header`, `nav`, `main`, `footer`, `aside`, `article` or `output`, or `div` itself. It is for a page that has to be drawn in elements someone else chose, such as a stylesheet or a test suite written against `section.calculator > output`:

```kumiki fragment
tile Calculator = region(box(text(shown.show)) {as: "output"}) {as: "section", class: "calculator"}
```

`as` changes the element and nothing else: the tile is laid out and patched as the same tile, and the element brings what a browser gives it, a landmark role or, for `output`, a live region that flows in the line unless a `class` or a `style` gives it a `display`. An `output` is not a control of the form around it: a form's reset would replace its children with their text, so it carries `form=""`, which leaves it without a form. An `as` that changes between renders re-creates the element with its children, since a tag cannot change in place. An `as` written as a literal that names no element of the list is [E0201](./errors.md#e0201-type-mismatch), and one that arrives as data renders the `<div>`, so data cannot pick an element such as `script`.

A `page`'s `title` is what the document is called while the page is shown, over the `title` of `app.meta` ([Style §4.10](./style.md#_4-10-global-css-reset)): the browser shows it in the tab, in the history and for a bookmark. It follows the route and the state it is computed from. Of a `page` inside another, as a sub-route's is, the inner one's `title` counts, and where it has none, that of the `page` around it. While neither a `page` nor `app.meta` gives one, the document has the title it had before the app named it. That title is empty where the server wrote the page's own into it, and stays as it is where the host has written another since.

```kumiki snippet
page(heading("Inbox"), title="Inbox (" + unread.show + ")")
```

A `scroll` scrolls both ways, or with `direction` only the way it says: `"vertical"` or `"horizontal"`. `max-height`, a length as `max-h` takes it, is the height it starts to scroll at.

### 2.3.2 Text Elements

| Element | Role | Main props |
|---|---|---|
| `text` | text display | `strike`, `bold` (Bool), `italic` (Bool), `weight`, `size`, `color` |
| `heading` | heading | `level` (1-6) |
| `link` | link | `to`, `external` |
| `code` | code | `lang` |
| `markdown` | Markdown rendering ([below](#_2-3-2-1-markdown)) | (content is the argument) |

Each value builtin reads its content from one place ([Language §1.7.1](./language.md#_1-7-1-syntax)): `text`, `heading`, `code` and `markdown` from their first positional argument; `link`, `label` and `editable` from their first positional argument, or `text=` when none is written; `image` and `icon` from `src=` and `name=`. That `text=`, `src=` and `name=` can also be written in the `{ … }` block (`label() {text: "Name"}`, `icon() {name: "plus"}`), as a prop can, and when a call writes both, the block's value is the content. An argument written as content that the builtin does not read — a second positional, a positional on `image` / `icon`, `text=` on a text builtin with no positional, `text=` beside a positional on `link` / `label` / `editable`, any content on an `editable` that has a `bind=`, the last three in either spelling — is never rendered and is [E0129](./errors.md#e0129-unrendered-arg).

`heading` renders `<h1>` … `<h6>` for its `level`, on the client and in server rendering alike, and `<h1>` when no `level` is given. A fractional `level` drops its fraction, and one outside 1-6 is drawn at the nearer end (`0` is an `<h1>`, `9` an `<h6>`). A `level` that changes between renders re-creates the element, since a tag cannot change in place.

`link` `external` opens the link in a new browsing context (`target="_blank"`, with the `rel="noopener noreferrer"` that has to accompany it) and leaves it to the browser rather than the router.

A `to` on another origin is left to the browser with or without it: the router can only serve a same-origin target ([routing §3.3.1](./routing.md#_3-3-1-the-link-element-recommended)). `external` chooses the new browsing context; it is not what makes such a link work.

#### 2.3.2.1 `markdown`

`markdown` draws a Markdown text as elements, in the page and in server rendering alike. It reads the text as [CommonMark](https://spec.commonmark.org/) does, for these forms:

| Form | Written | Drawn as |
|---|---|---|
| Paragraph | lines up to a blank one | `<p>`, each line break in it a `<br>` |
| Heading | `# …` to `###### …`, or a line under it of `===` or `---` | `<h1>` … `<h6>` |
| Emphasis | `*…*` or `_…_`, `**…**` or `__…__` | `<em>`, `<strong>` |
| Inline code | `` `…` `` | `<code>` |
| Code block | lines between two of ```` ``` ```` or `~~~`, or indented by four spaces | `<pre><code>`, the language after the fence as `data-lang` |
| Quote | `> …` | `<blockquote>` |
| List | `- …`, `* …`, `+ …`; `1. …`, `1) …` | `<ul>`, `<ol>`, nested by indentation |
| Rule | `---`, `***` or `___` on a line of its own | `<hr>` |
| Link | `[text](target "title")`, `<https://…>`, `<name@host>` | a `link` tile |
| Image | `![alt](target)` | a link to the image, named by its `alt` |
| Escape | `\` before a punctuation mark | the mark itself |

It differs from CommonMark in two ways: a line break in a paragraph is shown as one, and emphasis next to Chinese, Japanese or Korean text needs no space around it (`これは**「重要」**です`).

Everything else is shown as it is written. That includes raw HTML, character references (`&amp;`), a link by reference (`[text][name]`), tables, strikethrough, task lists, footnotes, and a bare `https://…`. A text may come from a visitor, so nothing in it becomes an element or an attribute other than those above, and drawing it loads nothing: that is why an image is a link. Blocks, and emphasis in a line, nest 100 deep, and the parentheses in a target 32; what a text nests deeper is text.

A link in the text is held to the rules of the `link` tile. A path moves within the app ([routing §3.3.1](./routing.md#_3-3-1-the-link-element-recommended)), a target of a scheme such as `javascript:` leads nowhere, and one on another origin is drawn with `external: true`, which the text has no way to say. In an app of one page a path loads the page it names, whether or not the app reads `route`.

When the text changes, the elements of the blocks before and after the change stay as they are, so a text that grows, as an answer streamed into a chat does, keeps what is selected and focused in it.

### 2.3.3 Media Elements

| Element | Role | Main props |
|---|---|---|
| `image` | image | `src`, `alt`, `width`, `height`, `loading` |
| `icon` | icon | `name`, `size` |
| `video` | video | `src`, `controls`, `autoplay` |

`image` `width` / `height` are written as attributes, which is what reserves the box before the image arrives.

### 2.3.4 Input Elements

| Element | Role | Main props |
|---|---|---|
| `button` | button | `text`, `onClick`, `variant`, `disabled`, `loading` |
| `input` | text input | `bind`, `placeholder`, `type` (text/email/password/...), `min`, `max`, `step`, `pattern`, `disabled` |
| `textarea` | multi-line input | `bind`, `rows`, `placeholder` |
| `check` | checkbox | `value`, `onClick`, `onChange`, `label` |
| `radio` | radio button | `group`, `value`, `selected`, `onClick`, `onChange`, `label` |
| `select` | select | `bind`, `options` (List of `{label, value}`), `placeholder`, `onChange` |
| `slider` | slider | `bind`, `value`, `min`, `max`, `step`, `onChange` |
| `switch` | toggle | `value`, `onClick`, `onChange`, `label` |
| `editable` | a text field the size of its text — `<div contenteditable="plaintext-only">`, written back on `input` | `bind`, `text` (positional or named; read only when there is no `bind`), `id` |

`button` `text` is its label, and one prop in either spelling like the others ([Language §1.7.1](./language.md#_1-7-1-syntax)): `button() {text: "Save"}` shows `Save`. `button` `loading` disables the button, marks it `aria-busy`, and puts a spinner in front of its label ([Forms §5.8](./forms.md#_5-8-ui-during-submission)); `disabled` disables it on its own. `variant` becomes the `data-kumiki-variant` attribute — a hook for the page's CSS to select on: a `[data-kumiki-variant="ghost"]` rule wins over the theme ([Style §4.1](./style.md#_4-1-policy)). Kumiki ships no appearance for any variant name: what a "ghost" button looks like is a design decision, and inventing one here would make it a language feature.

A `check`, a `radio` and a `switch` are each an `<input>` in a `<label>`, on the client and in server rendering alike. The `<input>` is the control: the tile's `id`, `role`, `test-id`, `aria-*` and `data-*` are on it, so a `label {for: …}` names and toggles it, and a `switch` is a checkbox whose `role` is `switch`. The tile's `class` and style are on the `<label>`. Their `label` is the text beside the box, a `<span>` after the `<input>`, and nothing when it is empty. The label is its value's `show` ([§2.2.7](#_2-2-7-int-float)), as a tile's text is: a `Bytes` is its base64 and a variant its tag. `radio` `group` is the `name` attribute of its `<input>`, which is what makes the radios sharing it one set ([Forms §5.5.2](./forms.md#_5-5-2-radio)). `slider` `value` is the one-way value of [Forms §5.3](./forms.md#_5-3-common-props-for-input-elements): the slider shows it and follows it when a reducer changes it, and a `bind` beside it is read instead ([W0216](./errors.md#w0216-selection-beside-bind-warning)). Both `group` and `value` may be written as an argument or in the props block.

An `editable` holds text and nothing else. Enter starts a line in the slot as it does on the screen, as a `"\n"`, and the text is drawn with its line breaks and spaces (`white-space: pre-wrap`), on the client and in server rendering alike. The browser takes no formatting shortcut in it, and what is pasted or dropped there leaves its markup behind. Working example: [44-editable-lines](https://github.com/kumikijs/Kumiki/blob/main/packages/examples/features/44-editable-lines.kumiki). A browser that does not have `plaintext-only` (Firefox before 136) is given `contenteditable="true"` instead: formatting shows there until the text is next drawn, and the slot still holds the text alone, each line break included.

### 2.3.5 Forms

| Element | Role | Main props |
|---|---|---|
| `form` | form (delivered to the tile wrapping the form via `ui.submit(WrapperTile)`) | `id`, `auto-complete`, `novalidate` |
| `label` | label | `for` |
| `fieldset` | field set | `legend` |
| `error` | validation error display | `field` |

`fieldset` `legend` is the caption of the group: a `<legend>` ahead of its children, on the client and in server rendering alike, and none when the legend is empty. Like a `check`'s label, it is its value's `show`.

### 2.3.6 Lists / Tables

| Element | Role | Main props |
|---|---|---|
| `list` | list | `ordered` |
| `list-item` | list item | |
| `table` | table | |
| `table-head` | table header | |
| `table-body` | table body | |
| `table-row` | table row | |
| `table-cell` | table cell | `colspan`, `rowspan` |

### 2.3.7 Overlays

| Element | Role | Main props |
|---|---|---|
| `overlay` | z-axis stack: the first child is the base layer, each later child is placed over it — the substrate the rest of this table is built on ([Style §4.4.3](./style.md#_4-4-3-stack)) | `align` |
| `modal` | modal | `open`, `onClose`, `title` |
| `drawer` | drawer | `open`, `onClose`, `side` |
| `tooltip` | tooltip | `text`, `placement` |
| `popover` | popover | `open`, `onClose`, `title`, `placement` |
| `toast` | toast notification | `kind` (carried as `data-level`, with no built-in appearance), `text` |
| `details` | native `<details>` disclosure (#190) — `summary` labels the header; children make up the collapsible panel | `summary`, `open` |

A `popover` with a `placement` stands on that side of the tile it is written in, over what is there and taking no room. It lines up with the tile's left edge above or below it, and with its top edge beside it. Without a `placement` it is laid out among its siblings. A `class` or a `style` of your own wins over this layout.

```kumiki snippet
box(button(text="More"), popover(Menu(), open=menuOpen, placement="bottom"))
```

An open `modal` is over everything else on the page, and nothing behind it can be reached with the pointer, the keyboard or a screen reader. It takes the focus as it opens: to its control with [`auto-focus`](./forms.md#_5-3-3-auto-focus), or else to its first control, or else to the dialog itself. As it closes, or goes from the page, the control that had the focus gets it back, and so does the one drawn since with the same `id`. One that opens while another is open goes over it and gives the focus back to it. A toast and a [`confirm`](./lifecycle.md#_7-6-confirmation-dialogs) are over any `modal`, whichever the program showed first, and can be answered there.

A key press that moves the focus into a `modal`, or back out of it, does nothing more: the Enter a reducer opens one on does not press its first button, and the Escape it opens one on does not close it.

A `modal` or a `drawer` that is larger than the window scrolls, and opens at its start. The page behind an open `modal` stays where it is scrolled to. A `drawer` is never wider than the window, and its `w` takes in its `pad`.

The program closes a `modal`, a `drawer` and a `popover`, by setting `open` to `false`. What the user does to close one runs its `onClose`, and one whose `onClose` changes nothing stays open:

| The user | `modal` | `drawer`, `popover` |
|---|---|---|
| presses Escape | `onClose`, when it is the uppermost | `onClose`, when it is the uppermost |
| clicks outside | `onClose`, for a click on the backdrop | `onClose` |
| clicks inside, on an empty place too | nothing | nothing |

The uppermost is the one that opened last, of those with an `onClose`; Escape goes no further than an open `modal`. A click outside does what it is on as well. It asks every open `drawer` and `popover` it is outside of to close, but none that a `modal` is over, and a click on a toast asks none. The click that opens one does not close it, nor does one whose press began before it was open, as where `ui.focus` opens it, and a control that opens and closes one by a reducer of its own runs no `onClose`. A press that begins or ends inside, as when the user selects a text, is no click outside. When one closes with the focus in it, the control that had the focus as it opened gets it back.

A `toast` tile stays for as long as it is rendered. One that leaves by itself after a `duration` is the [`toast` effect](./lifecycle.md#_7-7-toasts).

### 2.3.8 Feedback

| Element | Role | Main props |
|---|---|---|
| `spinner` | spinner | `size` |
| `progress` | progress bar | `value`, `max` |
| `skeleton` | skeleton | `kind`, `h` |

`spinner` renders an animated loading indicator (an accessible element with `role="status"`; the animation is disabled under `prefers-reduced-motion`). `size` takes one of the tokens `sm` / `md` / `lg` / `xl`; without it the spinner scales with the surrounding text.

A `skeleton` stands in for what is still loading. Its `kind` is a `"box"` at least 60px high, the default, a line of `"text"`, 1em high, or a `"circle"`, 40px across. Its `h` is its height, and a circle's width as well.

### 2.3.9 Control Elements

| Element | Role |
|---|---|
| `when(cond, tile)` | display tile if cond is true |
| `if cond then tA else tB` | conditional branch |
| `for x in coll tile` | iteration |
| `route-outlet` | output position for nested routes |
| `link(to=..., params=..., query=...)` | route navigation link ([Routing §3.3.1](./routing.md#_3-3-1-the-link-element-recommended)) |

### 2.3.10 Common Specification of props

Every tile accepts the following common props (built-in):

| prop | Type | Becomes |
|---|---|---|
| `class` | `Text` | class tokens, **added** to the classes the runtime puts on the element |
| `style` | a record, or a `Map` keyed by `Text`, its values `Text` or numbers | inline style declarations — each key is a CSS property and a number is px, so a unitless property takes a `Text` (`opacity: "0.5"`; `opacity: 0.5` writes `0.5px`, which a browser drops), applied after the shorthands so it wins (minimal use recommended) |
| `aria` | a `Map(Text, V)` or a record, its values of any type | one `aria-*` attribute per entry, its value's `show`; a key already spelled `aria-…` is not prefixed twice |
| `key` | any type | tile identity across renders — lifted out of the props, never an attribute, and written as its value's `show` ([Runtime §10.3.10](./runtime.md#_10-3-10-stable-tile-identity)); an `EffectId`, whose `.show` is [E0204](./errors.md#e0204-effect-id-misuse) in source, is a key as it is, so a list of handles can be keyed; a key whose `show` is empty, a `""` or an `EffectId.none`, is refused when the tile renders, so a list holding `EffectId.none` cannot be keyed by its handles |
| `test-id` | `Text` | the `data-kumiki-test` attribute ([Testing §8.8](./testing.md#_8-8-integration-tests-browser-driven)) |
| `id` | `Text` | the element's `id`, and the `#id` half of a reducer's selector ([§1.6.2](./language.md#_1-6-2-selectors)) |
| `role` | `Text` | the `role` attribute, replacing whatever the tile kind assumes |
| `hidden` | a `Bool`, or a block with one for each breakpoint | nothing of the tile on the page while it is `true` ([Style §4.5.1](./style.md#_4-5-1-hiding-a-tile)); not on a `modal`, a `drawer` or a `popover`, which `open` shows and hides |
| `aria-*` | `Text` for `aria-label`; any type otherwise | that ARIA attribute, its value's `show`, written on its own instead of through the `aria` map |
| `data-*` | any type | that attribute, its value's `show`; a name that starts with `data-kumiki-` is the runtime's own ([E0244](./errors.md#e0244-reserved-attribute)) |

An ARIA value is written as its `show` ([§2.2.7](#_2-2-7-int-float)), as a tile's text is, so `aria: {expanded: open}` with a `Bool` `open` is the `aria-expanded="true"` or `"false"` ARIA reads, and a `Bytes` is its base64. Neither prop is checked against a type, except `aria-label`, which is the element's name and takes a `Text` on every tile ([§2.3.11](#_2-3-11-prop-types)): the checker accepts any other value, and an `aria` that is not a map or a record, such as a `Text` or a `List`, writes no attribute. A value that arrives nullish, as a field an HTTP JSON body omits does, writes no attribute in either spelling. At a user tile's call site it still replaces the value its root gives the same `aria` key, so that attribute is not written either.

A `data-*` value is written the same way, so `data-active: pending == op` is `data-active="true"` or `"false"`, a nullish one writes no attribute, and at a user tile's call site each `data-*` is merged on its own. It is a data prop as well: a reducer reads the value as it was written, `$el.data-active` being a `Bool`. Any other prop the tile does not know is data for `$el` alone ([Language §1.7.3](./language.md#_1-7-3-event-handler-props)) and never an attribute, one named `data` included.

`class` / `style` are the escape hatch [Style §4.1](./style.md#_4-1-policy) describes. All of the above apply to **every kind**, and so do the style shorthands ([§4.3.1](./style.md#_4-3-1-shorthand-properties)) and the sizing props ([§4.4.7](./style.md#_4-4-7-sizing)): the runtime writes them outside the per-kind renderers, so a `max-w` on an `image` and a `bg` on a `button` land, and a tile a host registered ([Runtime §10.3.10](./runtime.md#_10-3-10-stable-tile-identity)) gets them too.

`class`, `test-id`, `id`, `role`, `hidden` and `style` each take a value of the type the table gives it, and any other is [E0201](./errors.md#e0201-type-mismatch), reported at the value, in either spelling as [§2.3.11](#_2-3-11-prop-types) checks its props: the runtime writes no class for a `class: 7`, no role for a `role: true` and no style for a `style: 7`. A `style` record or map literal is judged declaration by declaration, so `style: {color: true}`, whose `true` a browser drops, is reported at `true`, and so is an empty `{}` as a declaration's value (`style: {}` itself declares nothing and is accepted). A token reference such as `@colors.surface` ([Style §4.3](./style.md#_4-3-token-references)) is a declaration as written. These five are checked on a user tile's call site too, whatever its root renders, since the runtime writes them on every kind, and so is `aria-label`.

A kind that maps a prop itself keeps it: a `spinner`'s and an `icon`'s `size` picks the size of the thing rather than a typography token, and a `skeleton`'s `h` is its placeholder height.

Both rendering paths write them: what a mounted element carries, a served page carries. The exception is the class-backed layers (`transition`, the blocks of a state ([Style §4.7](./style.md#_4-7-state-styles-hover-focus-etc)), `motion`), which are injected CSS and exist only after hydration.

### 2.3.11 Prop Types

Each prop below takes a value of the type the table gives it, and a value that cannot have that type is [E0201](./errors.md#e0201-type-mismatch), reported at the value, whether the prop is written on the builtin's own call as a named argument or in the `{…}` block: a named argument is a prop wherever it is written ([Language §1.7.1](./language.md#_1-7-1-syntax)). A prop written on a user tile is held to its type where it reaches the element that tile renders (below). No text is read as the value it spells — `"false"` is not a `Bool`, and `"2"` is not a number — and an option is read by its `label` and `value` alone, so a value of another type renders something else rather than failing: `open="false"` is a non-empty text and renders the modal open, `disabled="true"` is not `true` and leaves the button enabled, and `level="2"` is no number and renders an `<h1>`.

| prop | Type | Elements |
|---|---|---|
| `disabled`, `auto-focus` | `Bool` | `button`, `input`, `textarea`, `check`, `radio`, `select`, `slider`, `switch`, `editable` |
| `readonly` | `Bool` | `input`, `textarea`, `check`, `radio`, `slider`, `switch`, `editable` |
| `required` | `Bool` | `input`, `textarea`, `check`, `radio`, `select`, `switch` |
| `placeholder` | `Text` | `input`, `textarea`, `select` |
| `auto-complete` | `Text` | `input`, `textarea`, `check`, `radio`, `select`, `slider`, `switch` |
| `loading` | `Bool` | `button` |
| `multiple` | `Bool` | `input` |
| `value` | `Bool` | `check`, `switch` |
| `selected` | `Bool` | `radio` |
| `options` | `List({label: Text, value})` | `select` |
| `value`, `min`, `max`, `step` | `Float` | `slider` |
| `auto-complete` | `Text` | `form` |
| `novalidate` | `Bool` | `form` |
| `level` | `Float` | `heading` |
| `as` | `Text`, one of the elements [§2.3.1](#_2-3-1-structural-elements) lists | `page`, `region`, `row`, `column`, `stack`, `grid`, `box`, `card`, `panel`, `scroll` |
| `external` | `Bool` | `link` |
| `params`, `query`, `prefetch-args` | `Map(Text, Text)` | `link` |
| `controls`, `autoplay` | `Bool` | `video` |
| `ordered` | `Bool` | `list` |
| `open` | `Bool` | `modal`, `drawer`, `popover`, `details` |
| `value`, `max` | `Float` | `progress` |
| `alt` | `Text` | `image` |

A `text`'s `bold` and `italic` are a `Bool`, or a block with one for each breakpoint ([Style §4.5](./style.md#_4-5-responsive)), and so is the `wrap` of every tile.

These props take a `Text` that is one of a few words:

<!-- words:start -->
| prop | Elements | Words |
|---|---|---|
| `align` | every tile but an overlay | `start`, `center`, `end`, `stretch`, `baseline` |
| `align` | `overlay` | `center`, `top`, `bottom`, `left`, `right`, `top-left`, `top-right`, `bottom-left`, `bottom-right` |
| `justify` | every tile | `start`, `center`, `end`, `between`, `around`, `evenly` |
| `direction` | `scroll` | `vertical`, `horizontal` |
| `orientation` | `divider` | `horizontal`, `vertical` |
| `side` | `drawer` | `left`, `right` |
| `placement` | `tooltip`, `popover` | `top`, `bottom`, `left`, `right` |
| `kind` | `toast` | `info`, `success`, `warn`, `error` |
| `kind` | `skeleton` | `box`, `text`, `circle` |
| `loading` | `image` | `lazy`, `eager` |
<!-- words:end -->

`align` and `justify` may have one for each breakpoint, but not the `align` of an `overlay`. Both pass a value of CSS `align-items` or `justify-content` on as it is written, such as `space-between` or `safe center`. Any other text written there does nothing, and is [W0234](./errors.md#w0234-unknown-prop-value-warning). One that is computed is held to the type alone.

The first five rows type the common props of [Forms §5.3](./forms.md#_5-3-common-props-for-input-elements) on each element the row lists, and the two `form` rows are [Forms §5.2.1](./forms.md#_5-2-1-form-props). `value` on `check` / `switch` and `selected` on `radio` are the selection of a control written without `bind=` ([Forms §5.1.1](./forms.md#_5-1-1-elements-that-support-bind)). A `Float` prop takes an `Int` too, as every `Float` position does ([E0201](./errors.md#e0201-type-mismatch)). `List({label: Text, value})` is a `List` of records that each carry a `label`, the `Text` the option shows, and a `value`, what choosing it writes; a record may carry other fields as well, which are not read. So `options=["apple", "pear"]` is refused at each entry, and so is an entry with no `label` or no `value`, or one whose `label` is not a `Text` (`{label: 7, value: "a"}`; a number is shown with `.show`). A value written as an `if`, `match` or `let` is judged branch by branch, and a literal entry by entry, so the report lands on the branch or entry that is wrong.

`aria-label` is a `Text` too, on every tile and in either spelling, a user tile's call site included: it is the name of whatever element it lands on, the one a screen reader announces, and `--strict-a11y` reads it on a `button` and a `link` ([E0701](./errors.md#e0701-a11y-button), [E0703](./errors.md#e0703-a11y-link)). `alt` is that name for an `image` ([E0702](./errors.md#e0702-a11y-image)), and no other tile renders it. A number or a variant written there names the element by nothing anyone wrote as a name, and an `image` drops an `alt` that is no `Text`. So `button(aria-label=42)`, and `image(src=u) {alt: size}` with `size` a slot of a union, are each this error at the value. The `aria` map's `label` is shown like every other ARIA value ([§2.3.10](#_2-3-10-common-specification-of-props)) and is not checked here.

A prop written at a user tile's call site is merged onto the element the tile renders at its root, where it replaces the one the root gives ([Language §1.7.3](./language.md#_1-7-3-event-handler-props)): with `tile SaveBtn = button(text="Save")`, `SaveBtn(disabled="true")` would leave the button enabled, and with `tile Pic = image(src=u, alt="Logo")`, `Pic {alt: size}` would leave the image with no name, while E0702 is satisfied by the root's `alt`. So `disabled`, `readonly`, `auto-focus`, `required`, `auto-complete`, `novalidate`, `loading`, `level`, `as`, `external`, `alt` and the props above that take a word, but for a `side`, a `placement` and a `toast`'s `kind`, are held at the call site to the type they have on the root, and are this error at the value otherwise, in either spelling. The root is whatever the tile may render there: through a `when`, a `for`, a branch of an `if` or a `match`, a tile it calls, or that tile's `error-boundary` fallback, which renders in its place. The tile's own fallback takes none of its call site's props. One branch that renders a `button` is enough for `disabled`. A root may render two kinds that type one prop apart, as `loading` is a `Bool` on a `button` and a `Text` on an `image`: a value of either type is accepted, and the kind of the other type ignores it. On a user tile whose root renders none of the elements the table lists the prop for, the prop is not checked.

The table's other props are not read off the element's props: a builtin reads them from its own call, or nothing reads them. Written on a user tile they reach `$el` and nothing that renders ([Language §1.7.3](./language.md#_1-7-3-event-handler-props)), as `Row {value: t.id}` does over a `check`, so there they are data of any type and are not checked.

A prop a builtin does not take renders nothing. Unless a reducer reads it off `$el`, it is [W0222](./errors.md#w0222-unread-prop-warning), so a misspelt `disable=true` is reported rather than leaving the button enabled without a word.

A prop that neither this table nor another section types is not checked against one: `title`, `text`, `summary`, a `check`'s or `radio`'s `label` and a `fieldset`'s `legend` show any value as `show` does, and an attribute such as `rows` or `colspan` takes its value's text.

### 2.3.12 What an Event Carries

A `ui.*` reducer is handed one record, as `$el` and as `$event` alike ([Language §1.6.5](./language.md#_1-6-5-positional-binding)). It holds the data props of the tile the event fired on ([Language §1.7.3](./language.md#_1-7-3-event-handler-props)), each with the type of the value written, and the fields the event adds:

| Event | Element | Fields it adds |
|---|---|---|
| `ui.input` | `input`, `textarea`, `editable` | `value: Text`, the text now in it |
| `ui.change` | `input`, `textarea` | `value: Text`, whatever the input's `type`: a `type="number"` hands over the text typed |
| `ui.change` | `input(type="file")` | `files: List(File)`, and no `value` |
| `ui.change` | `select` | `value`, the chosen option's own `value`, of the type the options give it |
| `ui.change` | `slider` | `value: Int` where `min` and `step` are `Int`s or not written, `value: Float` otherwise |
| `ui.change` | `check`, `switch`, `radio` | `checked: Bool` |
| `ui.key` | every element that takes a key | `key: Text`, the key's name such as `"Enter"`, and `code: Text`, the physical key such as `"KeyA"` |
| `ui.click`, `ui.submit`, `ui.hover`, `ui.focus`, `ui.blur` | every element that fires it | none |

A field the event adds replaces the data prop of the same name. The props are those of the element as it renders: what the tile's own body writes, with what each call site writes on top. So with `tile Row = button(text="x") {todo: "none"}` used as `Row {todo: t.id}`, a `ui.click(Row)` reducer reads `$el.todo` as the type of `t.id`. A `bind=`, a handler prop, a `key`, a `style` or another prop the runtime applies to the element is no data, and the record holds none of them.

Reading a field the record does not hold is [E0108](./errors.md#e0108-undef-member), so `$event.vaule` and an `$event.files` on a text input are reported, and using a field as another type is [E0201](./errors.md#e0201-type-mismatch), so `n := $event.value` into an `Int` slot of a text input is. A trigger may name a tile several elements of which fire the event, and a tile's handler props may name the same reducer. A field is then one that every one of those elements hands over; a selector's `#id` leaves only the elements that carry the id. A field to which they give different types, and a value whose type the checker cannot infer, are not checked against a type. An `input` whose `type` is computed may hand over either `value` or `files`, and neither is checked.

---

## 2.4 Built-in Functions

A program may declare a `fn` named `random`, `fmt`, `trace` or `panic` (below), or `file-url` ([Forms §5.10](./forms.md#_5-10-file-upload)) / `prefers-dark` ([Style §4.6.1](./style.md#_4-6-1-following-os-settings)). Calls of that name then reach the `fn`, checked against its signature and running its body, except a reducer's `panic(message)` statement, which stays the built-in ([Language §1.8.5](./language.md#_1-8-5-calling-from-tile-reducer)). `now` is a reserved word and cannot be declared.

### 2.4.1 ID Generation

```
TypeName.fresh()           : T            ; a new ID for a nominal type (UUIDv7)
```

`TypeName` is a type that takes no arguments. A type constructor written without its arguments — `List`, `Map`, `Tuple`, or `Box` for a `type Box(T) = …` — names no type for `fresh` to mint, and `Box.fresh()` is [E0124](./errors.md#e0124-type-constructor-qualifier). Name the application first and qualify with that: `type OrderId = Tagged(Int)` for a `type Tagged(T) = nominal Text`, then `OrderId.fresh()`. The same holds for the qualifier of `parse` and `show` in [§2.4.3](#_2-4-3-type-conversion).

The id is a uuid `Text`, so `TypeName` is a type a `Text` goes into: `Text` itself, or a `nominal` / `where` over it — `PostId`, and the standard library's `Url` / `Email` / `Uuid`. Any other `TypeName` — `Int`, a `nominal Int`, a record, a union — is [E0802](./errors.md#e0802-unimplemented-function): there is no uuid that is a number, and a `nominal Int` id minted this way was a string wherever it went, which a `Set` of it read back as `NaN`.

The uuid is a version 7 ([RFC 9562 §5.7](https://www.rfc-editor.org/rfc/rfc9562#section-5.7)) in lowercase hex: its first 48 bits are a Unix time in milliseconds, its third group starts with the version `7` and its fourth with the variant (`8`, `9`, `a` or `b`), and the rest is a counter and random bits. It passes the `uuid` refinement ([Language §1.3.3](./language.md#_1-3-3-registered-refinement-predicates)) like any uuid. The ids one running app mints sort, as `Text` ([§2.2.3](#_2-2-3-list-t)), in the order they were minted: several minted in one millisecond do, and so does one minted after the clock steps back. To keep that order an id carries the clock's millisecond only when the clock has moved past the previous id's; otherwise it carries the previous id's, or the one after once at least 2,049 ids have shared it. Ids from two runs or two apps — after a reload, in two tabs, on two devices, or on the server that rendered a page and the client that hydrates it — are ordered by nothing but the clocks they read. A replayed episode hands back the id it recorded ([Runtime §10.5.1](./runtime.md#_10-5-1-structure-of-an-episode)) rather than minting another.

### 2.4.2 Time

```
now                        : Time          ; the current time
```

`Time.now` ([§2.2.8](#_2-2-8-time)) is this builtin under its type's name, and `Time.now()` is the same call with its parentheses written: the same `Time`, read from the clock where it is evaluated, and the same environment read — a reducer that reads it records a `now` entry ([Runtime §10.5.1](./runtime.md#_10-5-1-structure-of-an-episode)), and a replay answers it from that entry ([§10.5.3](./runtime.md#_10-5-3-replay)). `now` itself is a keyword and takes no parentheses. The qualifier is `Time` itself: `now` is not one of the members every type name has ([§2.4.1](#_2-4-1-id-generation), [§2.4.3](#_2-4-3-type-conversion)), so on a type declared over `Time` (`type Stamp = nominal Time`) `Stamp.now` is an [E0116](./errors.md#e0116-undef-call-undef-variant-undef-qualifier), with or without parentheses.

### 2.4.3 Type Conversion

```
TypeName.parse(text)       : Option(T)    ; string parsing of a nominal type
TypeName.show(value)       : Text         ; the string representation of a value
```

As in [§2.4.1](#_2-4-1-id-generation), `TypeName` is a type that takes no arguments; a type constructor written without its arguments is [E0124](./errors.md#e0124-type-constructor-qualifier) on `parse` and `show` alike.

`TypeName.show(value)` is the qualified spelling of the `.show` method of [§2.2](#_2-2-collection-methods), and the qualifier is discarded: `Duration.show(d)` and `d.show` are the same expression and the same `Text`. That holds for every `TypeName`, [`Duration`](#_2-2-9-duration) and [`Bytes`](#_2-2-10-bytes) included — their other members are constructors, but `show` is not one of them, and reading it as one made a `Text` slot refuse the call with [E0201](./errors.md#e0201-type-mismatch). `parse` is the opposite case: its `Option(T)` *is* the qualifier's, which is why the two are written apart here.

`parse` reads its text by the **base** `T` resolves to, not by the name it is written with, so a `nominal` parses the way the type it is declared over does: with `type Cents = nominal Int`, `Cents.parse("12")` is `Some(12)`, and `Duration.parse("500")` is `Some(500)` because a [`Duration`](#_2-2-9-duration) is a `nominal Int` of milliseconds. The bases a text has a reading as:

| Base | `Some` of | `None` when the text |
|---|---|---|
| `Int` | the number it spells: an optional `+` / `-` and decimal digits | is anything else — a fraction, an exponent, a `0x` / `0b` prefix, surrounding blanks, empty — or spells a number outside ±(2^53 − 1), the safe range in which an `Int` holds every integer exactly and no other integer is read as it, and the range [E0217](./errors.md#e0217-int-literal-precision) holds a literal to as well |
| `Float` | the number it spells: an optional `+` / `-`, decimal digits, an optional `.` and digits, an optional `e` / `E` exponent | is anything else — `.5`, `1.`, `0x10`, `Infinity`, surrounding blanks, empty — or spells a number too large to be finite |
| `Time` | the instant, as [`Time.parse`](#_2-2-8-time) reads it | is outside the [`Time.parse`](#_2-2-8-time) grammar, or names a date off the calendar (`2026-02-30`) — `2026/02/30`, `+002026-08-14`, `2026-08-14T24:00`, surrounding blanks, empty |
| `Bool` | `true` for `"true"`, `false` for `"false"` — the two spellings `.show` produces | is anything else |
| `Text` | the text itself | is empty |
| `Bytes` | its UTF-8 bytes, as `Bytes.from-text` builds them | is empty |

The readings are exact, like `Bool`'s: `Int.parse(" 12 ")` and `Int.parse("0x10")` are `None`, not `Some(12)` and `Some(16)`. Trim the text first when blanks are expected. The `Int` and `Float` readings are also the ones `text.parse-int` and `text.parse-float` ([§2.2.6](#_2-2-6-text)) read, and the ones an `input` bound to an `Int` or a `Float` reads its text by ([Forms §5.1.1](./forms.md#_5-1-1-elements-that-support-bind)).

For `Bytes`, `parse` is not the inverse of `show`. `b.show` is base64 ([§2.2.10](#_2-2-10-bytes)) and `Bytes.parse` reads UTF-8, so `Bytes.parse(b.show)` is never `Some(b)`: it is `Some` of the bytes of that base64 text, and `None` for the empty `Bytes`, whose `show` is `""`. The inverse of a `Bytes`'s `show` is `Bytes.from-base64`: `Bytes.from-base64(b.show)` is `b`.

The value read is then held to every `where` refinement `T` carries ([Language §1.3.3](./language.md#_1-3-3-registered-refinement-predicates)), and a value that fails one is `None`: with `type Cents = nominal Int where positive`, `Cents.parse("-5")` is `None`. So `parse` never produces a value its own type refuses. That makes `T.parse` the reading to write where an `Option(T)` is held: a slot that holds an `Option(Cents)` checks the `Some`'s payload on every write ([Runtime §10.3.3](./runtime.md#_10-3-3-batching)), so the `Some(-5)` that `"-5".parse-int` reads would reject the reducer's whole batch, where `Cents.parse` answers `None` and the write goes through. A reading whose type does not carry a refinement `U` carries, written into an `Option(U)` — `t.parse-int` or `Int.parse(t)` into an `Option(Cents)` — is [E0242](./errors.md#e0242-parse-skips-refinement) where it is written.

The argument is a `Text`; anything else is [E0201](./errors.md#e0201-type-mismatch).

Any other base — a record, a union, a container, `File`, `EffectId`, `Decoder`, `Unit`, or a `nominal` over one of them — has no reading of a text, and `T.parse` on one is [E0802](./errors.md#e0802-unimplemented-function). A type constructor written without its arguments (`List`, or `Box` for a `type Box(T) = …`) is not a type at all, and `T.parse` on one is [E0124](./errors.md#e0124-type-constructor-qualifier) instead. Those used to answer the raw text wrapped in `Some`, which the call's own type claims is a `T`.

### 2.4.4 Randomness

```
random()                   : Float        ; 0 <= x < 1
```

The rest of the arithmetic is [§2.2.7](#_2-2-7-int-float), as methods on the number.

`random()` reads the environment the way `now` does, and like `now` it is callable wherever an expression is. Its answer is different every time it is read, so it takes its parentheses.

### 2.4.5 String Formatting

```
fmt(template, ...args)     : Text         ; "Hello {0}, you have {1}"
```

A **placeholder** is `{`, one or more decimal digits, `}`. Each one is replaced by the argument at that index — `{0}` is the first argument after the template — rendered the way `+` renders it (its `show`, [§2.2.7](#_2-2-7-int-float): a variant is its tag, a nullish is the empty string, a record or a collection is its literal, a `Bytes` is its base64 ([§2.2.10](#_2-2-10-bytes)), anything else is its text form), so `fmt("{0}-{1}", "a", "b")` is `"a-b"`. An index may repeat, and the indices may appear in any order: `fmt("{1} {0} {1}", "a", "b")` is `"b a b"`. Substitution is a single left-to-right pass over the template: a `{0}` that appears *inside* a substituted value is text, not a placeholder to fill again.

The digits are read as one decimal index, so a leading zero is significant only as a digit: `{01}` is index 1.

Three cases are decided here rather than left to the implementation:

- **An index the arguments do not reach** — `fmt("{0} {1}", "a")` — leaves that placeholder as written: `"a {1}"`. It is neither an error nor the empty string. A template whose placeholders outran its arguments is a mistake, and the rendering that shows *which* index went missing is the one that puts the mistake where its author will see it.
- **An argument no placeholder names** — `fmt("{0}", "a", "b")` — is dropped, so the result is `"a"`. There is nowhere in the result to show it, which is exactly why the check below exists: an extra argument is the half of this pair that leaves no trace at all.
- **A `{` that does not open a placeholder** is copied through verbatim, and so is a `}` that closes nothing: `{}`, `{a}`, `{ 0 }` and the unclosed `{01` are all literal text. There is **no escape**, the same way `Time.format` ([§2.2.8](#_2-2-8-time)) has none: `fmt("{{0}}", "a")` is `"{a}"`, because the inner `{0}` is a placeholder and the outer braces are text. A template that has to show a literal `{0}` builds it with `+`.

Neither of the first two stops a program, and neither is silent where it can be seen: when the template is a **literal**, its placeholders are counted against the call's arguments and a disagreement in either direction is [W0214](./errors.md#w0214-fmt-placeholder-argument-mismatch-warning). A template that is an expression carries no count to check, and is answered by the rules above at runtime.

The call is counted ([E0213](./errors.md#e0213-call-arity-mismatch)) against the signature above — the template is all that is required, because a template with no placeholders takes no arguments. The template is a `Text`, and anything else there is [E0201](./errors.md#e0201-type-mismatch): `fmt(n, "{0} items")` with `n : Int` has its two arguments the wrong way round. An argument after it is not held to a type, since it is rendered; an opaque handle, there or as the template, is [E0204](./errors.md#e0204-effect-id-misuse) instead.

When you concatenate `Text` with another type using `+`, the equivalent of `show` is called automatically ([§2.2.7](#_2-2-7-int-float)): `"p: " + {name: "ada"}` is `p: {name: "ada"}`.

### 2.4.6 Debugging Aids

```
trace(label, value)        : T            ; records to the episode log with a label, returns the value as is
panic(message)             : never        ; panics with the message, a Text
```

`trace` is **not implemented yet**: a lowered expression has no route to the mount's episode logger, so recording one needs a runtime seam that does not exist. `check` reports [E0802](./errors.md#e0802-unimplemented-function) for a call to it in a program that declares no `fn trace`, rather than letting the name become an undefined global at evaluation time. `panic` is implemented.

---

## 2.5 Standard Capabilities

The standard set of capabilities that can be declared in `app.caps`:

| capability | Use | Answered by |
|---|---|---|
| `http.get`, `http.post`, `http.put`, `http.patch`, `http.delete` | HTTP requests | the runtime |
| `http.cancel` | Cancel an in-flight HTTP request by `EffectId` (see [Cancellation](./http.md#_6-4-cancellation)) | the runtime |
| `storage.read`, `storage.write` | localStorage | the runtime |
| `session.read`, `session.write` | sessionStorage | the runtime |
| `indexed.read`, `indexed.write`, `indexed.delete` | IndexedDB | the runtime |
| `nav.push`, `nav.replace`, `nav.back` | route navigation | the runtime |
| `clipboard.write` | putting a text on the clipboard | the runtime |
| `geo.read` | where the device is | the runtime |
| `notification.show` | a toast or a dialog in the page | the runtime |
| `log.write` | log output | the runtime |
| `analytics.send` | sending measurement events | `app.analytics`, which logs each event (`provider: "console"`) or drops it (`"noop"`); without it, needs a host provider |
| `clipboard.read` | reading the clipboard | needs a host provider |
| `crypto.random`, `crypto.hash` | cryptography | needs a host provider |
| `media.camera`, `media.microphone` | media devices | needs a host provider |
| `socket.connect`, `socket.send` | WebSocket | needs a host provider |

A capability that **needs a host provider** has a name and nothing behind it: every call on it fails, with `{message: "Capability <name> has no provider"}`, until the page that mounts the app gives a [provider](#supplying-the-implementation-host-capability-providers) for it. `check` warns of an effect on one ([W0230](./errors.md#w0230-capability-without-provider-warning)), and `smoke` fails at the call, whether or not an `.err` reducer takes it. Both end once the name is listed in `kumiki.caps.json` (below), which says that the host has it.

Writing a capability in `app.caps` that is neither standard nor registered is a compile error ([E0302](./errors.md#e0302-unknown-capability)).

#### Registering custom capabilities (`kumiki.caps.json`)

A project can extend the accepted set with a **`kumiki.caps.json`** manifest:

```json
{
  "capabilities": [
    { "name": "telemetry.track", "description": "..." }
  ]
}
```

Each entry is a capability name in `group.action` form (lowercase, dot-separated) — either a bare string or an object with a `description`. A registered name is then accepted in `app.caps`, and an effect bound to it (`effect track cap=telemetry.track …`) becomes emittable and is dispatched at the capability boundary — and is mockable in scenarios exactly like a standard effect. A standard capability that needs a host provider is listed the same way, to say that the host gives one. A standard capability the runtime answers must not be listed.

**Where the manifest is looked for.** The manifest registers capabilities for a *project*, so it is searched for from the directory holding the `.kumiki` file, or from a [program directory](./language.md#_1-1-2-the-files-of-a-program) itself, upwards, one directory at a time, up to and including the project root — the nearest directory holding a `package.json`, or the filesystem root when there is none. The bound is the same for every tool: a host's own notion of a project root (Vite's `root`, which for `kumiki dev` is the `.kumiki` file's own directory) does not narrow it, because one file must resolve to one manifest whichever tool reads it. The **nearest** manifest is the one that is read; the rest are not consulted. A manifest on that path that exists but is malformed is an error naming the file, never a silent fall-through to one further up. When a name in `app.caps` is still unregistered, [E0302](./errors.md#e0302-unknown-capability) is reported, and its message names the manifest that was read, or the directories that were searched. When a file in no project takes a capability from a manifest further up, which no `package.json` ties to it, [W0225](./errors.md#w0225-manifest-outside-project-warning) names that manifest although the program passes.

This is a **capability-boundary registration: a declarative manifest, not new syntax or arbitrary code** — consistent with Kumiki's non-goal of macro/DSL extension. Working example: [91-custom-capability](https://github.com/kumikijs/Kumiki/blob/main/packages/examples/features/91-custom-capability.kumiki) (+ its `kumiki.caps.json`).

#### Clipboard and position

```kumiki fragment
effect copy   cap=clipboard.write
              in=Text
              out=Result(Unit, {message: Text})

effect locate cap=geo.read
              in=Unit
              out=Result({latitude: Float, longitude: Float, accuracy: Float}, {message: Text})
              map-request={high-accuracy: true, timeout: Duration.s(10), max-age: Duration.m(1)}
```

`clipboard.write` takes the `Text` to copy: the effect's input, or what its `map-request` gives. `geo.read` takes a record whose fields may each be left out, and `in=Unit` with no `map-request` leaves them all out:

| Field | Type | Without it |
|---|---|---|
| `high-accuracy` | `Bool` | `false`: the position that is quickest to find |
| `timeout` | `Duration` | the call waits as long as the device takes |
| `max-age` | `Duration` | `Duration.ms(0)`: a position the browser remembers is not taken |

It answers the latitude and the longitude in degrees, and in `accuracy` how far off they may be, in metres. An `out=` that declares another answer is [E0310](./errors.md#e0310-wrong-answer-type), and one that declares another error than `{message: Text}` is [E0311](./errors.md#e0311-err-type-not-message). The `message` is one of these, so a program can compare it:

| `message` | When | Retried by `retry=` |
|---|---|---|
| `"permission denied"` | the visitor, or the browser on its own, refused | no |
| `"unavailable"` | the page has no clipboard, or no geolocation; or the device could not tell its position | only for the position |
| `"timeout"` | `geo.read` found no position within its `timeout` | yes |
| `"aborted"` | `geo.read` was cancelled, or a newer emit replaced it ([Cancellation](./http.md#_6-4-cancellation)) | no |

Any other failure of the clipboard is the browser's own text. Both work only on a page served over HTTPS or from `localhost`, and a browser may refuse to write the clipboard for an effect that no click, tap or key press led to. The server pass ([SSR](./runtime.md#_10-6-1-ssr)) runs neither, and leaves it to the page. The page is served the whole input for that, also the part a `map-request` leaves out, so an input holds nothing the visitor may not read. `check` warns of a field that nothing reads ([W0231](./errors.md#w0231-unread-input-served-warning)). Working examples: [89-copy-a-text](https://github.com/kumikijs/Kumiki/blob/main/packages/examples/features/89-copy-a-text.kumiki), [90-where-the-device-is](https://github.com/kumikijs/Kumiki/blob/main/packages/examples/features/90-where-the-device-is.kumiki).

#### An effect of the program's own on `nav.*`, `log.write` or `notification.show`

A standard effect ([§2.6](#_2-6-standard-effects)) takes no `policy`, no `retry` and no `map-request`. A program that wants one declares an effect of its own, under a name of its own, on the same capability. The runtime answers it as it answers the standard effect:

```kumiki fragment
effect showResults cap=nav.replace
                   in=Text
                   out=Result(Unit, {message: Text})
                   policy=debounce(200ms)
                   map-request={path: "/search", query: {"q": $1}}
```

| capability | Answers as | Its request |
|---|---|---|
| `nav.push` | `navigate` | `{path: Text}`, with `params`, `query` and `external` where it has them |
| `nav.replace` | `navigate-replace` | the same |
| `nav.back` | `navigate-back` | none is read |
| `log.write` | `log` | any value, logged as it is |
| `notification.show` | `toast` | `{kind: Text, text: Text}`, with a `duration: Option(Duration)` where it has one |

Each answers `Unit`. A `nav.push` or `nav.replace` that is refused fails with `{message: Text}`, as `navigate` does. The request is held to the fields above ([E0215](./errors.md#e0215-unknown-record-field), [E0309](./errors.md#e0309-incomplete-request)), and a `{name}` in its `path` to its `params` ([W0223](./errors.md#w0223-unfilled-path-param-warning)). `confirm` has no such effect, since the reducers it names are its answer. One a server render leaves to the page is served with its whole input, as those of the section above are ([W0231](./errors.md#w0231-unread-input-served-warning)). Working examples: [navigation-with-a-policy](https://github.com/kumikijs/Kumiki/blob/main/packages/examples/regressions/navigation-with-a-policy.kumiki), [only-what-the-page-reads](https://github.com/kumikijs/Kumiki/blob/main/packages/examples/regressions/only-what-the-page-reads.kumiki).

#### Supplying the implementation (host capability providers)

A custom capability has **no built-in implementation** — the manifest only makes the name *declarable* — and neither has a standard one that needs a host provider. The host that mounts the app supplies the implementation at the capability boundary, via `mount`'s options:

```ts
import { mount } from "@kumikijs/runtime";
import { stripe } from "./stripe.ts"; // any npm library lives here, host-side

mount(App, root, {
  providers: {
    // keyed by capability name; receives the effect's (map-request-mapped) input
    "payments.charge": async (input: ChargeReq) => {
      try {
        const r = await stripe.charges.create(input);
        return { kind: "ok", value: { id: r.id } };
      } catch (e) {
        return { kind: "err", value: { message: String(e) } };
      }
    },
  },
});
```

With `types: true` the Vite plugin [generates the type](./runtime.md#_10-8-1-vite-plugin-kumikijs-vite) of these providers from the program. Beside the input a provider is handed the mount's capabilities and an `AbortSignal`, which aborts when the request is cancelled, replaced or left behind by a dispose; a server render hands over one that never aborts. It returns an `EffectResult` (`{kind:"ok"|"err", value}`), sync or async; a thrown error is normalized to `err`, and so is anything else it returns, `undefined` included (the err it becomes, per capability, is below). This is **Kumiki's inbound ecosystem seam**: arbitrary JS / npm libraries are confined to the provider, behind a typed, mockable, episode-tracked boundary, so the language core needs no FFI. If an effect on a custom capability fires with no provider registered, it resolves to `err {message: "Capability <name> has no provider"}`, which `retry=` does not attempt again. In a `kumiki run` scenario, the scripted effect outcome overrides the provider (the runner mocks at the same boundary), so tests stay hermetic.

The compiled bundle auto-mounts to `#root`; a host embedding the bundle can register providers by assigning `globalThis.__kumikiProviders` before the module loads.

**Overriding a standard capability.** A provider may also be registered for a *standard* capability (`http.*`, `storage.*`, `nav.*`, `notification.show`, `log.write`, …) — every effect bound to a capability, standard or declared, consults `caps.provider(cap)` before its built-in implementation, except `confirm`. This lets a host swap the HTTP transport (axios / ofetch), inject auth headers, plug in a framework router, or replace the toast UI, without changing the Kumiki source. `confirm` always renders the runtime's own dialog ([§2.6.5](#_2-6-5-confirm)): its answer is delivered by dispatching the `onYes` or `onNo` reducer and, under a leave guard, by settling the move the guard holds ([Routing §3.5.2](./routing.md#_3-5-2-leave-guard)), and a provider returns an `EffectResult`, which can do neither. A `notification.show` provider therefore replaces `toast` and nothing else. The provider receives the effect's (already `map-request`-mapped) request; when none is registered the built-in behavior runs unchanged. An `http.*` provider is handed `url`, `params` and `query` as the program wrote them, and `requestUrl(request, base)` from `@kumikijs/runtime` answers the one URL they make under `base`, encoded as the built-in handler encodes them, or throws where that handler refuses the request ([HTTP §6.1.2](./http.md#_6-1-2-standard-effect)). A provider for a storage / session / indexed capability returns the `Text` those effects declare as its err value, as the built-in handlers do. Any other err value it returns, and anything it throws, is delivered as a `Text` read the same way for both: an `Error` is `Name: message`, a record with a `Text` `message` field is that field, and anything else is its JSON text (or its `String` form when JSON has none, as for `undefined`). A result that is not `{kind, value}` is an err whose `Text` is the message an HTTP or custom effect's `{message}` carries for one (below).

**What an `.err` reducer receives.** A storage / session / indexed effect fails with the `Text` its `out=Result(T, Text)` declares — the failure's message ([Storage Effects](./http.md#_6-7-storage-effects)). An HTTP effect fails with the `HttpError` record its `out=` declares ([HTTP Common](./http.md#_6-1-http-common)). `nav.push`, `nav.replace`, `clipboard.write` and `geo.read` fail with `{message: Text}`, which an effect of the program's own on them declares ([E0311](./errors.md#e0311-err-type-not-message)). A custom capability's err value is the `value` of the err its provider returns; with no provider registered it is `{message: "Capability <name> has no provider"}`, as it is on a standard capability that needs a host provider. On an HTTP or custom effect, an invoke that throws — its `map-request` panics, or its provider throws — is delivered as `{message: Text}`, the thrown value's text. So is a provider's answer that is not `{kind, value}`, `undefined` included, and `retry=` does not attempt it again. Its `message` is `Error: effect "<name>" (<cap>) resolved to <answer>, not {kind, value}`, naming the effect rather than a provider, because a `kumiki run` scenario's scripted outcome is read the same way. An `Error` answer is written as `Name: message`. Any other is written as its JSON text; as its `String` form when JSON has none (`undefined`, a `Symbol`, a function) or cannot write it (a cycle, a `BigInt`); and as `Object.prototype.toString`'s tag, such as `[object Object]`, when `String` cannot either. A text written this way that runs past 200 characters is cut to its first 200, followed by `…`. A custom effect cancelled while it waits between `retry` attempts is delivered the same shape, `{message: "aborted"}` ([HTTP §6.5](./http.md#_6-5-retry)). Working example: [provider-result-checked](https://github.com/kumikijs/Kumiki/blob/main/packages/examples/regressions/provider-result-checked.kumiki).

**Unhandled effect errors are surfaced, never silent.** An effect that resolves to `err` is delivered to every matching `.err` reducer. If **no** reducer takes the error (no `.err` reducer wired for that effect, and, for an effect declared to fail with an `HttpError`, none that `app.http` names for its status: `on-401` / `on-403` / `on-5xx`, [Authentication](./http.md#_6-3-authentication)), the dropped error is reported via `console.error` (`[kumiki] effect "<name>" returned an error with no .err reducer: …`), so the verification tiers (`smoke` / `runScenario`, which capture `console.error`) flag it — consistent with the live-panic model ([Error Handling](./lifecycle.md#_7-2-error-handling)). Each of these reducers takes the error whatever its body does: one that panics is reported as that panic, and one whose batch a refinement refuses as that refusal, never also as a dropped error. An `err` the host's episode logger threw on, as it recorded the request's `effect-end`, reaches no reducer and is not reported as a dropped error either: the logger's throw is reported instead, as an error of the app ([Delivery of Results](./runtime.md#_10-4-5-delivery-of-results)). The server pass ([SSR](./runtime.md#_10-6-1-ssr)) counts these reducers as a mount does. A failed capability must never look like a no-op: the storage-unavailable case (opaque-origin sandbox, private mode) is exactly this — `storage.read` / `storage.write` return `err`, and an app handling only `.ok` would otherwise silently do nothing. The default contract is therefore **`err` plus a surfaced report**; a program opts into handling (or deliberately ignoring) the error by wiring an `.err` reducer — even an empty one. An in-memory storage fallback is **not** the default behavior (it would paper over this contract); a host that wants one supplies it explicitly via a `storage.*` provider.

**One result per request.** Each request delivers one result, so an `.err` reducer never runs for a request that got `.ok`. A throw while that `.ok` is being delivered, past the body of a reducer it runs, is an error of the app: it reaches `app.error` under `category: "effect"`, not an `.err` reducer ([runtime.md §10.4.5](./runtime.md#_10-4-5-delivery-of-results)).

---

## 2.6 Standard Effects

The effects the runtime declares itself, each usable once the capability written with it is in `app.caps`. On any other capability a program declares its own effect.

The converse is checked too: emitting one of these without its capability in `app.caps` is [E0301](./errors.md#e0301-missing-capability). They have no `effect` declaration to read a `cap=` off — the runtime registers them itself — so the requirement comes from the capability each is registered behind, written with each effect below. This section lists all of them, and it is the list the compiler holds.

The `in=` written with each is held the same way a declared effect's is: an `emit` passes one argument, or none when `in=` is `Unit` ([E0213](./errors.md#e0213-call-arity-mismatch)), and the argument is checked against the `in=` ([E0202](./errors.md#e0202-emit-arg-type-mismatch)) — `emit navigate("/about")` is a `Text` where a record is taken. A record argument may leave a field out when its type is `Option(T)`, which the effect then treats as `None` (`toast({kind: "info", text: "Saved"})`), and where this section or the one it points to gives a default: `navigate`'s and `navigate-replace`'s `params` and `query` default to `{}` ([Routing §3.7](./routing.md#_3-7-query-parameters)) and their `external` to `false` ([Routing §3.3.2](./routing.md#_3-3-2-writing-it-as-an-effect)), and `confirm`'s `message` to `""`, which shows no message. Every other field is required — leaving one out is [E0214](./errors.md#e0214-missing-record-field), as in `toast({kind: "info"})` — and a field the `in=` does not have is [E0215](./errors.md#e0215-unknown-record-field).

What an argument leaves out is read where it is written: each branch of an `if` or `match` and the body of a `let` leave out their own fields, and a value whose record type leaves a defaulted field out (`slot target : {path: Text}`, `emit navigate(target)`) passes as the literal would. The argument is held the same way in every position an effect call is written — an `emit`, an `app.init` entry and an `expect.effects` argument ([Testing §8.2](./testing.md#_8-2-reducer-tests)).

A field left out has its default where a reducer reads the input too: after `emit toast({kind: "info", text: "Saved"})`, `$in.duration` is `None` in `on=toast.ok(_, $in)`. A test that writes such an input, as the `key` of a `given.event`, may leave out the same fields.

These omissions belong to the standard effects alone. A declared effect's `in=` record is held to every field, `Option(T)` ones included, as any record literal is.

**What each delivers.** A standard effect answers `Unit`: `on=log.ok($r, _)` binds `$r : Unit`, so `s := $r` into a `Text` slot is [E0201](./errors.md#e0201-type-mismatch). One that fails delivers `{message: Text}`, whichever it is: `on=navigate.err($e, _)` reads why the move was refused off `$e.message`. A host provider that answers for one is to deliver the same two. The second bind of either is the input, with the type its `in=` gives below. A `ReducerRef` in it reads as the reducer's name, a `Text`. A mock of one in a test is held to the same types ([Testing §8.5](./testing.md#_8-5-effect-mock)). Working example: [standard-effect-binds](https://github.com/kumikijs/Kumiki/blob/main/packages/examples/regressions/standard-effect-binds.kumiki).

The names below are the runtime's. It registers each standard effect under its own name when the app mounts, over anything a program compiled under that name, so a program may not declare an `effect` under one ([E0234](./errors.md#e0234-reserved-effect-name)). An effect of the program's own takes another name, and the standard effect is emitted under its own.

→ For the detailed specification, see [HTTP / Storage](./http.md).

### 2.6.1 Navigation

```kumiki fragment
effect navigate    cap=nav.push     in={path: Text, params: Map(Text, Text), query: Map(Text, Text), external: Bool}  out=Unit
effect navigate-replace cap=nav.replace in={path: Text, params: Map(Text, Text), query: Map(Text, Text), external: Bool} out=Unit
effect navigate-back   cap=nav.back  in=Unit  out=Unit
```

### 2.6.2 Toast

The banner the runtime renders carries `data-kumiki-toast` (the marker a test selects on) and `data-level`. Its dismiss button carries `data-kumiki-toast-dismiss`, and the banners on screen at once sit in one element, `data-kumiki-toast-stack` ([Lifecycle §7.7](./lifecycle.md#_7-7-toasts)).

```kumiki fragment
effect toast       cap=notification.show
                   in={kind: Text, text: Text, duration: Option(Duration)}
                   out=Unit
```

### 2.6.3 Log

```kumiki fragment
effect log         cap=log.write    in={level: Text, message: Text, data: Map(Text, Text)}  out=Unit
```

### 2.6.4 Scroll

```kumiki snippet
effect scroll-to   in={x: Int, y: Int}  out=Unit
```

The one standard effect with no capability: it moves the viewport of the page the user is already looking at, and reaches nothing outside it. → [Routing §3.9](./routing.md#_3-9-scroll-restoration).

### 2.6.5 Confirm

The dialog the runtime renders carries `data-kumiki-confirm` (the marker a test selects on), and its Yes and No buttons carry `data-kumiki-confirm-action` set to `yes` and `no`.

```kumiki fragment
effect confirm     cap=notification.show  in={title: Text, message: Text, onYes: ReducerRef, onNo: ReducerRef}  out=Unit
```

`ReducerRef` is a reducer's name written bare (`onYes: doDelete`), which the runtime dispatches by name. It is read as one wherever the call is written, in an `emit`, an `app.init` entry and an `expect.effects` argument, and in each branch of an `if`, a `match` or a `let … in` that gives the record, so a slot of the same name is never what it means. It is not a type a program can write; it exists only in this `in=`. A bare name that is not a reducer's is [E0103](./errors.md#e0103-undef-ref-undef-slot), and any other value there is [E0202](./errors.md#e0202-emit-arg-type-mismatch).

Rendered as a modal dialog tile rather than the native `confirm`, and it delivers its answer to a reducer rather than returning one. The dialog is always the runtime's own: a host provider for `notification.show` replaces the toast and does not reach `confirm` ([§2.5](#_2-5-standard-capabilities)). → [Lifecycle §7.6](./lifecycle.md#_7-6-confirmation-dialogs).

---

## 2.7 Frequently Wanted Types Such as Numeric/Currency Are Intentionally Not Provided

Types such as `Money`, `Percent`, and `Decimal` are defined on the application side using `nominal`. Kumiki is unopinionated.

```kumiki fragment
type Cents = nominal Int where positive
type Yen   = nominal Int where positive
```
