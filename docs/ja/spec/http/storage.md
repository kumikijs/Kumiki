# 6.4 ブラウザへの保存 {#storage}

値をブラウザに保存するには、次のケイパビリティを持つ [`effect`](../language/effects.md) を使います。

| ケイパビリティ | 保存先 | 残る期間 | 保存できるもの |
|---|---|---|---|
| `storage.read` `storage.write` | `localStorage` | ユーザーが消すまで | キーごとに 1 つの値 |
| `session.read` `session.write` | `sessionStorage` | タブを閉じるまで | キーごとに 1 つの値 |
| `indexed.read` `indexed.write` `indexed.delete` | [IndexedDB](#indexed-db) | ユーザーが消すまで | 多くのレコードやファイル |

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

tile AddBtn = button(text="追加する")

reducer add
    on=ui.click(AddBtn)
    do= todos := todos.push({id: todos.length, title: "新しい予定", done: false})
        emit save-todos(todos)

tile Home = page(
    match load with
        | Loading         -> spinner()
        | Ready           -> column(AddBtn, for todo in todos text(todo.title))
        | Unreadable(why) -> text("保存した内容を読めません: " + why))

app Todos
    caps   = [storage.read, storage.write]
    routes = {"/" -> Home}
    init   = [load-todos()]
```

## 6.4.1 リクエスト {#requests}

[`map-request`](../language/effects.md#map-request) は、次のフィールドを持つレコードを作ります。`session.*` は `storage.*` と同じです。

| 操作 | ケイパビリティ | リクエスト | 結果の型 |
|---|---|---|---|
| 読む | `storage.read` | `{key: Text, decode: Decoder}` | `Result(Option(T), Text)`。無いキーは `None` |
| 書く | `storage.write` | `{key: Text, value: 値}` | `Result(Unit, Text)` |
| 消す | `storage.write` | `{key: Text}` | `Result(Unit, Text)` |
| すべて消す | `storage.write` | `in=Unit` とし、`map-request` を書かない | `Result(Unit, Text)` |

- `decode` は、[応答の読み方](./requests.md#decode)と同じです。書いた値をそのまま読むには、`Decoder.Json(T)` を使います。`Decoder.Response` は使えません（[E0201](../errors/types.md#e0201)）。
- `.err` の値は、理由を表す `Text` です。
- 「すべて消す」は、同じサイトのほかのアプリが保存した値も消します。
- `key` の無い `storage.write` は [E0308](../errors/effects.md#e0308) です。
- `File` は保存できません。`.err` になります。[IndexedDB](#indexed-db) には保存できます。

## 6.4.2 読めなかったとき {#unreadable}

保存した値が `T` に合わないと、`.err` が起きます。以前のバージョンのアプリが別の型で保存していたときなどに起きます。保存した値は、次に書くまで残ります。

- 型の付いた読み取りで、`.err` を受け取る `reducer` が無いと [W0229](../errors/effects.md#w0229) が出ます。
- 読めなかったときに、初期値のまま次の保存をすると、元の値は失われます。上の例は、読めたときだけ一覧とボタンを表示して、これを防いでいます。

型を変えるときは、次のようにします。

| 変更 | 方法 |
|---|---|
| フィールドを加える | [既定値](./json.md#defaults)を書くか、`Option` にする |
| フィールドを削る | そのままでよい。無いフィールドは読み捨てる |
| 名前や型を変える、条件を厳しくする | 新しい `key` に保存する。新しい `key` が無ければ、古い型で古い `key` を読んで変換する |

## 6.4.3 IndexedDB {#indexed-db}

IndexedDB には、`app` の `indexed-db` で宣言したストアに、キーの付いたレコードを保存します。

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

tile Picker = input(type="file", accept="image/*", aria-label="写真")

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

### `indexed-db` の宣言 {#indexed-db-clause}

| フィールド | 型 | 必須 | 意味 |
|---|---|---|---|
| `name` | `Text` | 必須 | データベースの名前 |
| `version` | `Int` | 必須 | 定義の版。ストアを変えたら増やす |
| `stores` | `List` | 必須 | ストアの一覧。1 つ以上書く |
| `stores` の `name` | `Text` | 必須 | ストアの名前 |
| `stores` の `key` | `Text` | 必須 | キーを入れるフィールドの名前 |
| `stores` の `indexes` | `List(Text)` | 任意 | 検索に使うフィールドの名前 |

### リクエスト {#indexed-requests}

| 操作 | ケイパビリティ | リクエスト | 結果の型 |
|---|---|---|---|
| 1 件読む | `indexed.read` | `{store: Text, key: K, decode: Decoder}` | `Result(Option(T), Text)` |
| 範囲を読む | `indexed.read` | `{store: Text, index: Option(Text), range: Option(IndexRange(K))}` | `Result(List(T), Text)` |
| 書く | `indexed.write` | `{store: Text, key: K, value: レコード}` | `Result(Unit, Text)` |
| 消す | `indexed.delete` | `{store: Text, key: K}` | `Result(Unit, Text)` |

- キーの型 `K` は、`Text`、`Int`、`Float`、`Time` と、それらを元にした型です。
- `decode` は `Decoder.Json(T)` か `Decoder.None` です（[E0201](../errors/types.md#e0201)）。
- 範囲を読むときは、値が `T` に合うかを確かめません。
- `index` は検索に使うフィールドです。`None` にすると、キーで検索します。
- `range` を `None` にすると、すべて読みます。

`IndexRange(K)` は、次のフィールドを持つレコードです。

| フィールド | 型 | 意味 |
|---|---|---|
| `lower` | `Option(K)` | 下限。`None` なら下限なし |
| `upper` | `Option(K)` | 上限。`None` なら上限なし |
| `lowerOpen` | `Bool` | `true` なら、下限の値を含まない |
| `upperOpen` | `Bool` | `true` なら、上限の値を含まない |

別のタブが新しい `version` で開くと、古いタブのリクエストは、ページを読み直すまで `.err` になります。
