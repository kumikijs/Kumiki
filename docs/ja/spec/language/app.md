# 1.10 `app` {#app}

`app` は、アプリの入口です。表示するページ、使うケイパビリティ、起動時の処理、アプリ全体の設定を宣言します。プログラムに 1 つだけ書きます。

```kumiki
type Note = {id: Int, text: Text}

slot notes : List(Note) = []

effect load-notes
    cap         = http.get
    in          = Unit
    out         = Result(List(Note), HttpError)
    map-request = {url: "/api/notes", decode: Decoder.Json(List(Note))}

reducer loaded on=load-notes.ok($notes, _) do= notes := $notes
reducer failed on=load-notes.err($e, _)    do= emit toast({kind: "error", text: $e.message})

tile Home     = page(for note in notes text(note.text)) {title: "メモ"}
tile NotFound = page(heading("ページが見つかりません"))

theme Notes = {colors: {primary: "#2563eb"}}

app NotesApp
    caps   = [http.get, notification.show]
    routes = {"/" -> Home, "/404" -> NotFound}
    init   = [load-notes()]
    theme  = Notes
    meta   = {title: "メモ", description: "個人用のメモ"}
```

## 1.10.1 構文 {#syntax}

`app` の書式は次のとおりです（[記法](./program.md#notation)）。

```ebnf
app-def    ::= 'app' identifier app-clause+
app-clause ::= 'caps' '=' '[' (capability (',' capability)*)? ']'
             | 'routes' '=' route-map
             | 'init' '=' '[' (call (',' call)*)? ']'
             | 'theme' '=' identifier
             | 'meta' '=' record
             | 'http' '=' record
             | 'indexed-db' '=' record
             | 'analytics' '=' record

route-map  ::= '{' (route (',' route)*)? '}'
route      ::= text-literal '->' identifier
             | text-literal '->>' text-literal
call       ::= identifier '(' expr? ')'
```

| 項目 | 必須 | 意味 |
|---|---|---|
| `caps` | `effect` を使うときは必須 | 使うケイパビリティの一覧（[`caps`](#caps)） |
| `routes` | 必須 | URL のパスと、表示する `tile` の対応（[ルート](../routing/routes.md)） |
| `init` | 任意 | 起動時に発行する `effect`（[`init`](#init)） |
| `theme` | 任意 | 使う[テーマ](../style/theme.md)の名前 |
| `meta` | 任意 | ページの情報（[`meta`](#meta)） |
| `http` | 任意 | HTTP の `effect` に共通の設定（[HTTP の設定](../http/configuration.md)） |
| `indexed-db` | 任意 | IndexedDB のデータベースの定義（[IndexedDB](../http/storage.md#indexed-db)） |
| `analytics` | 任意 | 計測イベントの送り先（[`analytics`](#analytics)） |

項目の順序は自由です。同じ項目を 2 回書くと [E0008](../errors/program.md#e0008) です。

## 1.10.2 `caps` {#caps}

`caps` は、アプリが使ってよい[ケイパビリティ](../stdlib/capabilities.md)の一覧です。ここに無いケイパビリティを使う `effect` は発行できません（[E0301](../errors/effects.md#e0301)）。

- `toast` や `navigate` などの[標準の `effect`](../stdlib/effects.md)も、対応するケイパビリティを必要とします。上の例では、`toast` のために `notification.show` を書いています。
- 知られていない名前は [E0302](../errors/effects.md#e0302) です。独自のケイパビリティは[登録](../stdlib/capabilities.md#custom)します。

## 1.10.3 `init` {#init}

`init` は、起動時に発行する `effect` の一覧です。`emit` を付けずに、`load-notes()` のように呼び出しの形で書きます。

- 書いた順に発行します。結果は、`reducer` で発行したときと同じく、`.ok` か `.err` のイベントで届きます。
- すべてを発行した後に、[`app.start`](../lifecycle/events.md#app) のイベントが起きます。
- 引数は起動時に 1 回だけ計算します。`slot` を読むと、初期値になります。
- 引数で `route` は読めません（[E0120](../errors/routes.md#e0120)）。URL に応じて読み込むときは、[`route.enter`](../routing/events.md) の `reducer` で発行します。
- `effect` の呼び出しでないものを書くと [E0104](../errors/effects.md#e0104) です。
- 引数の計算中に[パニック](../lifecycle/errors.md#panic)が起きると、その `effect` だけを発行せず、`app.error` のイベントが起きます。

## 1.10.4 `meta` {#meta}

`meta` は、HTML の `<head>` と `<html>` に入れる、ページについての情報です。値は文字列リテラルで書きます。どのフィールドも省略できます。

| フィールド | 意味 |
|---|---|
| `title` | ページのタイトル |
| `description` | ページの説明。検索結果などに表示される |
| `og-image` | SNS などで共有したときに表示する画像の URL。`https://` から書く |
| `favicon` | タブに表示するアイコンの URL |
| `lang` | ページの言語。`"ja"` や `"en-US"` のように書く。スクリーンリーダーの声や、ブラウザが使うフォントが変わる |
| `dir` | 文字を書く方向。`"ltr"`、`"rtl"`、`"auto"` のどれか |

- 表示中の `page` に [`title`、`description`、`og-image`](../stdlib/elements.md#page) があれば、そちらを使います。
- [`kumiki build`](../runtime/build.md) は、これらを `index.html` に書き込みます。リンクのプレビューを作るサービスは、そこから読み取ります。`lang` がなければ、`"en"` になります。
- アプリを自分のページに組み込むとき、そのページに `lang` や `dir` がすでにあれば、そちらを優先します。アプリが[ページの一部](../runtime/embedding.md#document)なら、`lang` と `dir` はアプリを表示する要素に書き、`<head>` には何も書きません。

## 1.10.5 `analytics` {#analytics}

`analytics` は、ケイパビリティ `analytics.send` の `effect` が送るイベントの扱いを決めます。

| フィールド | 必須 | 値 |
|---|---|---|
| `provider` | 必須 | `"console"`（ブラウザのコンソールに出す）か `"noop"`（何もしない） |
| `app-id` | 任意 | 出力するイベントに `appId` として付ける文字列 |

実際の計測サービスに送るには、`analytics` を書かずに、[ケイパビリティの実装](../stdlib/capabilities.md#providers)を渡します。
