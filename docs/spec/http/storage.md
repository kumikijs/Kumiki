# 6.4 Storing in the Browser {#storage}

An [`effect`](../language/effects.md) on one of these capabilities stores values in the browser.

| Capability | Where | How long | What it holds |
|---|---|---|---|
| `storage.read` `storage.write` | `localStorage` | until the user clears it | one value for each key |
| `storage.watch` | [changes of `localStorage`](#watch) | — | — |
| `session.read` `session.write` | `sessionStorage` | until the tab is closed | one value for each key |
| `indexed.read` `indexed.write` `indexed.delete` | [IndexedDB](#indexed-db) | until the user clears it | many records, and files |

```kumiki
type Todo = {id: Int, title: Text, done: Bool}
type Load = Loading | Ready | Unreadable(Text)

slot todos : List(Todo) = []
slot load  : Load       = Loading

effect load-todos
    cap         = storage.read
    in          = Unit
    out         = Result(Option(List(Todo)), Text)
    map-request = {key: "todos", decode: Decoder.Json(List(Todo))}

effect save-todos
    cap         = storage.write
    in          = List(Todo)
    out         = Result(Unit, Text)
    policy      = debounce(300ms)
    map-request = {key: "todos", value: $1}

reducer loaded
    on=load-todos.ok($saved, _)
    do= todos := $saved.get-or([])
        load  := Ready

reducer not-loaded on=load-todos.err($why, _) do= load := Unreadable($why)
reducer not-saved  on=save-todos.err($why, _) do= load := Unreadable($why)

tile AddBtn = button(text="Add")

reducer add
    on=ui.click(AddBtn)
    do= todos := todos.push({id: todos.length, title: "New todo", done: false})
        emit save-todos(todos)

tile Home = page(
    match load with
        | Loading         -> spinner()
        | Ready           -> column(AddBtn, for todo in todos text(todo.title))
        | Unreadable(why) -> text("The stored todos could not be read: " + why))

app Todos
    caps   = [storage.read, storage.write]
    routes = {"/" -> Home}
    init   = [load-todos()]
```

## 6.4.1 Requests {#requests}

A [`map-request`](../language/effects.md#map-request) builds a record of these fields. `session.read` and `session.write` are the same as `storage.read` and `storage.write`.

| Operation | Capability | Request | Type of the result |
|---|---|---|---|
| Read | `storage.read` | `{key: Text, decode: Decoder}` | `Result(Option(T), Text)`. `None` for a key that is not there |
| Write | `storage.write` | `{key: Text, value: value}` | `Result(Unit, Text)` |
| Remove | `storage.write` | `{key: Text}` | `Result(Unit, Text)` |
| Remove everything | `storage.write` | `in=Unit` and no `map-request` | `Result(Unit, Text)` |
| [Follow the changes](#watch) | `storage.watch` | `{key: Text, decode: Decoder}` | `Stream(Option(T), Text)`. `None` when the key is removed |

- `decode` is as for [reading a response](./requests.md#decode). `Decoder.Json(T)` reads back what was written. `Decoder.Response` and `Decoder.Event` cannot be used ([E0201](../errors/types.md#e0201)).
- The value of an `.err` is a `Text` that gives the reason.
- Removing everything also removes what other apps on the same site have stored.
- A `storage.write` without a `key` is [E0308](../errors/effects.md#e0308).
- A `File` cannot be stored, and gives an `.err`. [IndexedDB](#indexed-db) can hold one.

## 6.4.2 When a Value Cannot Be Read {#unreadable}

A stored value that does not fit `T` gives an `.err`. This happens, for example, when an earlier version of the app stored it under another type. The stored value stays until the next write.

- A typed read whose `.err` no `reducer` receives gets [W0229](../errors/effects.md#w0229).
- Storing again from the initial value after such a read loses the old value. The program above prevents this by showing the list and the button only after a read that worked.

To change a type, do the following.

| Change | What to do |
|---|---|
| Add a field | Give it a [default](./json.md#defaults), or make it an `Option` |
| Remove a field | Nothing. A field the type does not have is dropped |
| Change a name or a type, or make a condition stricter | Store under a new `key`. While there is nothing under it, read the old `key` by the old type and convert the value |

## 6.4.3 IndexedDB {#indexed-db}

IndexedDB holds records with a key, in the stores that `indexed-db` of the `app` declares.

```kumiki
type Photo = {id: Text, at: Int, file: File}

slot photos : List(Photo) = []
slot error  : Text        = ""

effect add-photo
    cap         = indexed.write
    in          = Photo
    out         = Result(Unit, Text)
    map-request = {store: "photos", key: $1.id, value: $1}

effect recent-photos
    cap         = indexed.read
    in          = {since: Int}
    out         = Result(List(Photo), Text)
    map-request = {
        store: "photos",
        index: Some("at"),
        range: Some({lower: Some($1.since), upper: None, lowerOpen: false, upperOpen: false})
    }

reducer listed     on=recent-photos.ok($photos, _) do= photos := $photos
reducer not-listed on=recent-photos.err($why, _)   do= error := $why
reducer added      on=add-photo.ok(_, _)           do= emit recent-photos({since: 0})
reducer not-added  on=add-photo.err($why, _)       do= error := $why

tile Picker = input(type="file", accept="image/*", aria-label="Photo")

reducer pick
    on=ui.change(Picker)
    do= match $event.files.head with
            | Some(file) -> emit add-photo({id: file.name, at: now.to-ms, file: file})
            | None       -> ()

tile Home = page(
    Picker,
    for photo in photos image(src=file-url(photo.file), alt=photo.id),
    text(error))

app Photos
    caps       = [indexed.read, indexed.write]
    routes     = {"/" -> Home}
    init       = [recent-photos({since: 0})]
    indexed-db = {
        name: "photos",
        version: 1,
        stores: [{name: "photos", key: "id", indexes: ["at"]}]
    }
```

### Declaring `indexed-db` {#indexed-db-clause}

| Field | Type | Required | Meaning |
|---|---|---|---|
| `name` | `Text` | yes | The name of the database |
| `version` | `Int` | yes | The version of the definition. Raise it when the stores change |
| `stores` | `List` | yes | The stores, at least one |
| `name` in `stores` | `Text` | yes | The name of the store |
| `key` in `stores` | `Text` | yes | The name of the field that holds the key |
| `indexes` in `stores` | `List(Text)` | no | The names of the fields to search by |

### Requests {#indexed-requests}

| Operation | Capability | Request | Type of the result |
|---|---|---|---|
| Read one | `indexed.read` | `{store: Text, key: K, decode: Decoder}` | `Result(Option(T), Text)` |
| Read a range | `indexed.read` | `{store: Text, index: Option(Text), range: Option(IndexRange(K))}` | `Result(List(T), Text)` |
| Write | `indexed.write` | `{store: Text, key: K, value: record}` | `Result(Unit, Text)` |
| Remove | `indexed.delete` | `{store: Text, key: K}` | `Result(Unit, Text)` |

- The type `K` of a key is `Text`, `Int`, `Float`, `Time`, or a type built on one of them.
- `decode` is `Decoder.Json(T)` or `Decoder.None` ([E0201](../errors/types.md#e0201)).
- A read of a range does not check that the values fit `T`.
- `index` is the field to search by. `None` searches by the key.
- A `range` of `None` reads everything.

An `IndexRange(K)` is a record of these fields.

| Field | Type | Meaning |
|---|---|---|
| `lower` | `Option(K)` | The lower bound, or `None` for no bound |
| `upper` | `Option(K)` | The upper bound, or `None` for no bound |
| `lowerOpen` | `Bool` | `true` leaves out the lower bound itself |
| `upperOpen` | `Bool` | `true` leaves out the upper bound itself |

When another tab opens a newer `version`, the requests of the old tab give an `.err` until its page is loaded again.

## 6.4.4 Changes in Another Tab {#watch}

`storage.watch` raises an `.item` each time another tab of the same site changes the value under a key of `localStorage` ([`Stream`](./streams.md#stream)).

```kumiki fragment
slot theme : Text = "light"

effect read-theme
    cap         = storage.read
    in          = Unit
    out         = Result(Option(Text), Text)
    map-request = {key: "theme", decode: Decoder.Json(Text)}

effect watch-theme
    cap         = storage.watch
    in          = Unit
    out         = Stream(Option(Text), Text)
    map-request = {key: "theme", decode: Decoder.Json(Text)}

tile Home = page(text(theme))

reducer start      on=app.start                   do= emit read-theme()
                                                      emit watch-theme()
reducer read       on=read-theme.ok($theme, _)    do= theme := $theme.get-or("light")
reducer changed    on=watch-theme.item($theme, _) do= theme := $theme.get-or("light")
reducer unreadable on=watch-theme.err(_, _)       do= theme := "light"
reducer not-read   on=read-theme.err(_, _)        do= theme := "light"
```

- The value that is there at the start is no item. Read it with `storage.read`.
- A change by the tab itself raises nothing in that tab. So a `reducer` on `.item` that stores nothing and a `reducer` that stores after an operation of the user keep two tabs in step without an endless exchange.
- The item is `None` when the other tab removes the key, or everything.
- It goes on until it is [cancelled](../language/effects.md#cancel), or the app stops. A value that does not fit `T` ends it with an `.err`.
