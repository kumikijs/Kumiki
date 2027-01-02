# HTTP / Storage Effects

外部世界とのやりとりはすべて **effect** で行う。ここでは標準提供される effect の詳細仕様を述べる。

## 6.1 HTTP 共通

### 6.1.1 capability

| capability | 対応 HTTP メソッド |
|---|---|
| `http.get` | GET |
| `http.post` | POST |
| `http.put` | PUT |
| `http.patch` | PATCH |
| `http.delete` | DELETE |

### 6.1.2 標準 effect {#_6-1-2-standard-effect}

プログラムは capability に対して自分の effect を宣言する。以下は各メソッドでツールチェインが期待する形 — 名前は任意で、`cap` とレコードがランタイムの dispatch 先を決める：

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

# put / patch / delete も同じ形
```

`Decoded` と `T` は、ここでも [6.7](#_6-7-storage-effects) のストレージの宣言でも、プログラムが選ぶ型を表す：`Decoded` は応答を decode した先の型（`decode: Decoder.Json(User)` なら `User`）、`T` はリクエストが運ぶものの型 — 本文の `Json` が持つもの（[6.1.3](#_6-1-3-httpbody-型)）、または書き込みが保存しクエリが返す値 — である。プログラム自身の宣言は、その位置に自分の型を書く：`body: HttpBody(Note)`、`out=Result(User, HttpError)`。

リクエストは、effect が何を宣言していても `HttpError` で失敗する（[6.1.4](#_6-1-4-decoder-型)、[6.4.1](#_6-4-1-挙動)）。そのため `http.get`・`http.post`・`http.put`・`http.patch`・`http.delete` の effect は、別名を介してでも、`HttpError` に代入可能な `E` を持つ `out=Result(T, E)` を宣言する：`HttpError` そのもの、その別名、またはそのフィールドのレコードである。`out=Result(Me, Text)` や `out=Me` のようなそれ以外の `out=` は **[E0307](./errors.md#e0307-err-type-not-http-error)** になる：届く失敗は宣言したものではなく、`app.http` は `HttpError` で失敗すると宣言した effect からしか status を振り向けない（[6.3.2](#_6-3-2-global-handling-of-401)）。`http.cancel` はリクエストを送らず、`out=Unit` を宣言する（[6.4](#_6-4-cancellation)）。

`params` は `url` を埋める：`url` の中の `{name}` は、どこに何度書かれていても、その名前のエントリの値に置き換わる。値は `.url-encode` と同じくパーセントエンコードされる（[標準ライブラリ §2.2.6](./stdlib.md#_2-2-6-text)）。こうして埋めた値は、中身が何であっても、書かれたパスセグメント 1 つの中に収まる：`url: "/users/{id}"` の下で id が `a/b?c` なら `/users/a%2Fb%3Fc` へのリクエストになる。`"/users/" + id` なら、クエリの付いた別のパスへのリクエストになってしまう。どのエントリも埋めない `{name}` は書かれたまま送られ、検査から見えるものには警告が出る（[W0223](./errors.md#w0223-unfilled-path-param-warning)）。`url` が名指さないエントリは無視される。`params` が埋めるのはリクエストの `url` であって、`base-url` ではない。パスとして書かれた `url` は、`params` が何を持っていてもパスのままである：`team` が空で `user` が `evil.com` なら、`/{team}/{user}` はホスト `evil.com` ではなく、API のパス `//evil.com` へのリクエストになる。

`.` と `..` は、どうエンコードしてもセグメントの名前にならない：URL は前者を取り除き、後者を手前のセグメントごとパスから取り除く。そのため、どちらもサーバーには届かず、リクエストを送る前に effect を `status` が `0` の `HttpError` で失敗させる：

- `params` が `.` か `..` で埋めたセグメント：`{id} is "..", which names no path segment`
- 名前のあるセグメントの後ろに `..` のセグメント（`%2e%2e` と書かれたものも含む）が続く URL。プログラムがどう組み立てたかは問わない：`"/users/../admin" climbs out of a path with ".."`。相対の `url` が `../data.json` のように `..` で始まるのは構わない。

`query` は `http.*` のすべてのメソッド（get・post・put・patch・delete）で同じく URL のクエリ文字列として送られる。各エントリは URL エンコードされ（`URLSearchParams` による。空白は `+` に、値の中の `&` はエスケープされる）、`url` が既に持つクエリ文字列の後ろ・フラグメントの前に付け足される。空の `query` は `url` をそのまま残す。クエリ文字列中のエントリの順序は保証されないので、それに依存してはならない。

`http.get` 等は **未指定なら使えない**（capability ガード）。`app.caps` に列挙必須。

### 6.1.3 HttpBody 型

```kumiki fragment
type HttpBody(T) = Json(T)
                 | Form(Map(Text, Text))
                 | Multipart(Map(Text, FormValue))
                 | Text(Text)
                 | Bytes(Bytes)
                 | Empty
```

`HttpBody(T)` は標準ライブラリの型であり（[標準ライブラリ §2.1.3](./stdlib.md#_2-1-3-domain-types-provided-by-the-standard-library)）、`Json` が運ぶものについて generic である。ランタイムは本文をそのタグで読むので、この名前は予約されている（[E0231](./errors.md#e0231-reserved-type-name)）。`HttpBody(T)` と宣言されたフィールドはこの 6 つの variant だけを受け取り、そこに書かれた `Json(…)` のペイロードは `T` に照らして検査される：`body: HttpBody(Note)` のもとで `Json(note)` は本文であり、素の `note` は `emit` の引数では [E0202](./errors.md#e0202-emit-arg-type-mismatch)（それ以外では [E0201](./errors.md#e0201-type-mismatch)）の `Expected HttpBody(Note) but got Note` になる。`let` が束縛した variant は、その名前が書かれた位置では判定されず、同じく束縛したプログラム自身の union の variant も判定されない：チェッカーはそのペイロードの型を推論しないので、`let b = Json({id: "a", at: "noon"})` のあとの `body: b` は通る。引数なしで書いた `HttpBody` は [E0210](./errors.md#e0210-type-arity-mismatch) であり、`Json` を決して送らない effect もその引数を書く：`HttpBody(Unit)`。

各 variant は、その名前が示すものとして送られる：

| variant | リクエスト本文 |
|---|---|
| `Json(v)` | [`v` の JSON](#the-json-of-a-value)。`Unit` の `Json` は `null` |
| `Form(m)` | `m` を URL エンコードしたもの（`a=1&b=2`） |
| `Multipart(m)` | `m` の `FormData`。`FileV` のエントリはファイルとして送る。ファイルを持たない `FileV`（JSON からデコードした `File` で、名前・サイズ・タイプしか持たない）はリクエスト前に `HttpError{status: 0}` で effect を失敗させる |
| `Text(t)` | `t` そのまま |
| `Bytes(b)` | `b` のバイト列 |
| `Empty` | 本文なし |

ハンドラは本文を、どの型が宣言したかに関わらずタグだけで送る：タグが `Json`・`Form`・`Multipart`・`Text`・`Bytes`・`Empty` の値はその variant として送られ、それ以外の値（レコード・リスト・素の `Text`）は `Json` と同じく JSON で送られる。その JSON は本文自身の型のものである。`Text` を入力に取る `body: $1` は `x` ではなく `"x"` を送る。生のテキストを送るには `Text($1)` と書く。その variant 以外でありうるのは、どの `HttpBody(T)` も宣言していない本文だけである：型を検査されない `map-request` の `body`（[6.6.1](#_6-6-1-request-fields)）、または effect が別の型で宣言した `body` フィールド（`body: Note` など）。そうした型の variant でそのタグのどれかを持つものも、その variant として送られる：`type Box = Full(Int) | Empty` のもとでの `body: Box` では `Empty` は本文を送らず、`type Payload = Text(Text) | Json(Int)` のもとでは `Text("a")` は `a` として、`Json(3)` は `3` として送られる。数えるのは値自身のタグだけである：`Option(Payload)` の `Some(Text("a"))` は JSON で送られる。

`http.*` の capability のホスト provider（[標準ライブラリ §2.5](./stdlib.md#_2-5-standard-capabilities)）は、本文をタグごと受け取り、`Json` が持つ値はすでにその JSON になっている：`body: Json($1)` のもとで `{nick: None}` の `$1` は `{_tag: "Json", _0: {nick: null}}` として届くので、provider は `JSON.stringify(body._0)` を送ればよい。

`GET` と `HEAD` は `body` が何であっても本文を送らない。`http.get` のリクエストには `body` フィールドが無いので、それを書く `map-request` は拒否される（[6.6.1](#_6-6-1-request-fields)）。

### 6.1.4 Decoder 型

```kumiki snippet
Decoder.Json(User)   # レスポンス JSON を型に decode
Decoder.Text         # 文字列のまま
Decoder.Bytes        # バイト列のまま
Decoder.None         # レスポンス本文を捨てる
```

`T` は値の位置に書かれるが型である：その中の各名前は宣言の中と同じく解決され、何も指さない名前は [E0117](./errors.md#e0117-undef-type) になる。宣言される型と同じ綴りで書くので、要素の組は `Decoder.Json(Tuple(Note, Int))` と書く。`(Note, Int)` はタプルの値であり、[E0241](./errors.md#e0241-tuple-as-type) になる。

JSON の本文はデータを持つので、`T` の中のどこにある不透明なハンドル（`Decoder` か `EffectId`）も、書かれた位置で [E0204](./errors.md#e0204-effect-id-misuse) になる：`Decoder.Json(List(Decoder))` はその `Decoder` の位置で、`Decoder.Json(EffectId)` はその `EffectId` の位置で、ハンドルを持つエイリアスやジェネリック（`Box(Decoder)` など）はその名前の位置で報告される。

`Decoder.Text` は本文を UTF-8 として読んだ `Text` を渡す。`Decoder.Bytes` は本文のバイトを届いたまま `Bytes` として渡すので、UTF-8 のテキストでない本文も損なわれずに届く。`Decoder.None` は `Unit` を渡し、本文を読まない。`decode` を持たない、または `decode` が `null` のリクエストは JSON として parse され、その値はどの型にも照らして検査されない。`out=` が答えを宣言しているときは警告になる（[W0236](./errors.md#w0236-unchecked-answer-warning)）。`map-request` に書いた `decode` は `Decoder` に照らして検査されるが（下記）、`fn` が返すリクエストの中のように実行時に組み立てられたものは検査されない。これらのどの decoder でもない値は、リクエストを送る前に effect を失敗させる。`HttpError` の `status` は `0`、`message` はその値を示す（`decode is "TEXT", which is not a Decoder` など）。decoder が何であっても、2xx 以外のレスポンスが生む `HttpError` の `body` は、本文を読めたときはレスポンスのテキストの `Some` である。

レスポンスの decode は型としてはコンパイル時に検査され、実行時には本文が宣言した型に照らして検査される：JSON の構文、形、そしてその型が持つすべての述語である。JSON として壊れている 2xx の本文は、レスポンス自身の `status`、`decode failed:` で始まる `message`、`body` にレスポンス本文（`Some(text)`）を持つ `HttpError` になる。レスポンスは届いているので接続エラー（`status: 0`）ではなく、リトライもされない（[6.5](#_6-5-リトライ)）。本文のない 2xx（204 など）には `Decoder.None` が必要で、そうしないとデフォルトの decoder がその status で `decode failed:` を報告する。

#### 値の JSON {#the-json-of-a-value}

`Decoder.Json(T)` は、API がその型の値に対して書く JSON を読み、`Json(v)` は同じ形で送る：

| 型 | JSON | ほかに読む形 |
|---|---|---|
| レコード | フィールドのオブジェクト | |
| `Option(T)` | `None` は `null`、`Some(x)` は `x` の JSON | `None` は、オブジェクトにそのフィールドがない形 |
| 何も持たないバリアント | その名前：`"Admin"` | |
| [`tag=`](./language.md#the-key-of-a-union-s-tag-in-json) を持つ union のバリアント | 持っているレコードのオブジェクトに、そのキーで名前を加えたもの：`{"type": "Email", "address": "…"}` | 何も持たないバリアントなら、名前だけ |
| それ以外のバリアントと `Result` | `{"_tag": "Circle", "_0": 1.5}`：名前を `_tag` に、各ペイロードの JSON を `_0`・`_1`・… に持つ | |
| `List(T)`・`Tuple(T1, …)` | 配列 | |
| `Map(K, V)`・`Set(T)` | [保存されるキー](./stdlib.md#_2-2-2-set-t)のオブジェクト。`Set` は各要素の下に `true` を持つ。何も持たないバリアントのキーはその名前になる：`{"Admin": 3}` | |
| `Time` | ミリ秒の数値 | `Time.parse` の文法のテキスト |
| `Text`・`Int`・`Float`・`Bool`・`Unit` | 文字列、数値、`true` か `false`、`null` | |

`type Role = Admin | Member` のもとで、`Decoder.Json({nick: Option(Text), role: Role})` は `{"nick": null, "role": "Admin"}` も `{"role": "Admin"}` も `{nick: None, role: Admin}` として読み、その値の `Json` は前者を送る。名前は綴りのとおりに読む：`"admin"` は `Role` ではない。

`None` が `null` になるのは、それで `Some` と区別がつくところだけである。それ自身の JSON が `null` か `Option` のバリアントになる `Some` は `{"_tag": "Some", "_0": …}` として送る：`Option(Option(Int))` の `Some(None)` は `{"_tag": "Some", "_0": null}` であり、`Some(())` も、JSON に書けない有限でない数の `Some` も同じである。`type Maybe = Some(Text) | None` のように `Option` の 2 つのバリアントを持つプログラム自身の union は、`Option` として読めるので `Option` と同じように書く。

どの形で書くかは、検査器がその値に与える型で決まる：`$1` は `in=` が宣言した型を持ち、書き下した本文では、フィールド、要素、`if` や `match` の枝がそれぞれ自分の型を持つ。本文に書いたバリアントは、それを宣言する union の値である。JSON がそれを 2 つの形で書くことがある：`None` は `Option` のものでも `type Level = None | Rough` のものでもあり、値が `tag=` だけが違う 2 つの union のどちらでもありうることもある。そのとき本文は [E0250](./errors.md#e0250-undecided-json) であり、意図した型を結果の型に書いた `fn` で決める。`Map` であるリクエストの本文のように検査器が型を知らないところでは、値が持つものから書く：`None` は `Option` のものとして書き、バリアントは、それを宣言するすべての union の `tag=` が同じキーを名指すならそのキーの下に、そうでなければ `_tag` で書く。`Form`・`Multipart`・`Text`・`Bytes` はプログラムの型の値を持たず、`query` と `params` はテキストである。

**プログラムが値を保持する形も読む。** `storage-write` と `indexed-write` は値をプログラムが保持するとおりに保存する（[6.7.2](#_6-7-2-宣言-localstorage)）。そこでは `Some`・`None`・`Admin` を含むどのバリアントも、`_tag` がその名前を、`_0`・`_1`・… がペイロードを持つオブジェクトである。`Decoder.Json(T)` は、どのケイパビリティのために読むときも、`T` がバリアントを持つ位置でそのようなオブジェクトを読む。そのため、以前のビルドが保存したものや API に送ったものもそのまま読める：`{"_tag": "None"}` は `None` である。

#### `Decoder.Json(T)` が検査するもの {#what-decoder-json-t-checks}

parse した値は、位置ごとに `T` に照らして検査される。レコードは、型が宣言するフィールドをすべて、それぞれそのフィールドの型で持つ素のオブジェクトである。オブジェクトにないフィールドは、型が[既定値](./language.md#a-field-s-default)を与えていればそれとして、`Option` なら `None` として読む。`List` は要素型の配列、`Tuple` はちょうどその型の並びの配列、`Map` は値が値型で、キーがキー型の保存する形で保存されている素のオブジェクト（[標準ライブラリ §2.2.2](./stdlib.md#_2-2-2-set-t)）なので `"07"` は `Map(Int, V)` のキーではなく、`Set` は各要素の下に `true` を持つ素のオブジェクトである。素のオブジェクトとは、どの realm で作られたものであれ、プロトタイプが `Object.prototype` か `null` のオブジェクトである。したがって storage のタグ付き形式を読み戻した `Bytes` の `Uint8Array` や、IndexedDB の複製が持つ `Date` や JS の `Map` は、レコードでも `Map` でも `Set` でもない。それ自身のテキストを持たないキー型は、構造を持つキーと同じように、`Unit` なら `"null"`、`Bytes` と `File` なら JSON として保存されるので、それを要素やキーとする `Map` や `Set` が受け取るのはそのキーだけである。`Option`・`Result`・union の値は、[上](#the-json-of-a-value)の形のどれかである。`nominal` 型はその基底として検査する。`Int` は整数、`Float` は任意の数値、`Text` は文字列、`Bool` は `true` か `false`、`Unit` は `null`、`Bytes` はバイト列を保持する値（storage のタグ付き形式を読み戻したものなど）だけである。JSON テキストはバイト列を持たない。`Int` は有限でない数値でもよい。`Float` から計算した `Int` はそうなりうる（`(-1.0).sqrt.floor` は `NaN`）し、storage はそれを保つ。構造を持つキーはそのような数値を `null` として保存するので（[標準ライブラリ §2.2.2](./stdlib.md#_2-2-2-set-t)）、その中の `Int`・`Float`・`Time` の位置は `null` も受け取り、`Bytes` は読み戻される素のオブジェクトである。キーはプログラムがそれを保存するテキストなので、その中のバリアントは `None` も含めて、`_tag` がその名前を持つオブジェクトだけである。`type Nest(A) = {v: A, next: Option(Nest(List(A)))}` のように自身を育つ引数に適用するジェネリックは段ごとに新しい型になるので、検査がそこに入るのは近い位置から順に 32 回までで（自身を 1 か所だけに適用するなら 32 段）、`Json(v)` が書くのも同じところまでである：それより深い位置は検査されず、届いたとおりに渡される。そこにある `Time` はテキストから読まず、キーもすべて残る（下記）。slot の型でそのような型に沿う refinement は [E0803](./errors.md#e0803-unimplemented-refinement) になるが、形はどの型にもあるので、ここで診断を出すと、読む値がどれほど浅くてもそのような型の `Decoder.Json` を拒否することになる。続いて `T` が持つすべての述語を、それが書かれたすべての位置で検査する。型 `T` の slot への書き込みが受けるのと同じ検査である（[§10.3.3](./runtime.md#_10-3-3-batching)）。

`T` が拒否した値も同じ `HttpError` になる。`message` は、型が並べる順で最初に合わない位置と、そこにあるべきものを示す：型の違うフィールドなら `decode failed: expected Int at .id`、ないフィールドなら `decode failed: missing at .name`、レコードでない本文なら `decode failed: expected User`、拒否された述語なら `decode failed: uuid at .id`。`null` でも `T` でもないものは `Option(T)` ではない：`decode failed: expected Option(Text) at .nick`。`tag=` のもとでは、タグのないオブジェクトはそのキーで `missing` になり、どのバリアントも名指さないタグはそのキーで拒否される：`decode failed: expected Contact at .type`。形は述語より先に検査する。検査がたどれないほど深く入れ子になった値（数万段の入れ子になった再帰型のテキストなど）も同じように拒否され、`decode failed: ` の後にたどる途中で止まったエラーが続く。

JSON には時刻がないので、`Time` の位置（`Time`、またはそれに対する `nominal` か `where`）はテキストを `Time.parse` の文法で読む（[標準ライブラリ §2.2.8](./stdlib.md#_2-2-8-time)）：その文法の ISO 8601 テキストはそれが指す時刻であり、JSON の数値はそのミリ秒数（整数、または storage が復元したときの有限でない数値）である。それ以外は、文字列で書いた数値も含めてその位置で拒否される：`"1772877600000"` は `Time.parse` が読むテキストではないので、`{"at": "1772877600000"}` は `decode failed: expected Time at .at` になり、コロンのないオフセット（`"+0000"`）も同じである。検査が渡す値はテキストのあった位置に時刻を持つので、`.ok` は `plus`・`diff`・`to-ms` と比較演算子が読める `Time` を受け取る。`T` 自体が `Time` であるときも同じで、本文 `"2026-03-07T10:00:00Z"` を `Time` として読むとその時刻になる。

検査が受け入れた値は、検査が作る新しい値として、`T` が宣言するものだけを持って渡される。各レコードはその型が宣言するフィールドだけを持ち、それ以外のキーを持たない。各バリアントは `_tag` とそのバリアントのペイロードだけを持つ：`{"_tag": "a", "n": 1, "note": "x"}` を `{n: Int}` として読むと `{n: 1}` になり、`{"_tag": "None", "_0": 1}` を `Option(Int)` として読むと `{"_tag": "None"}` になる。そのため `show` と `==` は `T` の値を見る：このレコードはプログラムが作る `{n=1}` と `==` であり、`.show` は `{n: 1}` である。`File` は 3 つのフィールドに並べて、選ばれたファイルへのランタイムのハンドルである `_file` を保つ（[標準ライブラリ §2.1.3](./stdlib.md#_2-1-3-domain-types-provided-by-the-standard-library)）。`Route` は、ネステッドルートの下でランタイムがマッチさせたサブルートのパターンである `childPattern` を保つ（[ルーティング §3.6](./routing.md#_3-6-nested-routes)）。そのため、プログラムが保存した `route` は保持していたとおりに読み戻せる。`Map` のキーと `Set` の要素はフィールドではなくデータなので、すべて残す。もっとも重要なのは `_tag` キーである。ランタイムはこのフィールドでバリアントを示すので（[E0240](./errors.md#e0240-reserved-field-name)）、これを残したレコードはバリアントとして読まれ、`show` は上のレコードを `a` と描画してしまう。構造を持つ `Map` のキーや `Set` の要素は、そのようなキーを除いては読まず、ないフィールドを既定値で補うこともしない。キーを減らしたものは別のキーになるので、型が宣言しないキーを持つものは、そのキーで `expected <T>` として拒否する。したがって、`T` がいまは無いフィールドを宣言していたときに保存した `Set(T)` や `Map(T, V)` は read 全体を `.err` にする。そのとき保存した `T` そのものは、そのフィールドを除いて読まれる。検査が読む位置はそれぞれ、その位置のためだけに作られるので、2 つの位置にある 1 つのオブジェクトは 2 つとして読まれる：`u` をオブジェクト `{"id": 1, "name": "x"}` とすると、`{a: u, b: u}` を `{a: {id: Int, name: Text}, b: {id: Int}}` として読んだ値は、型がどちらのフィールドを先に宣言していても `{a: {id: 1, name: "x"}, b: {id: 1}}` である。`Bytes`、`File` の `_file`、上の 32 段より深い位置は、届いたとおりに渡される。検査に渡された値は、受け入れたかどうかにかかわらず、テキストも宣言されないキーも含めて元のまま残る。

読み取り capability（`http.*`、`storage.read`、`session.read`、`indexed.read`。[標準ライブラリ §2.5](./stdlib.md#_2-5-standard-capabilities)）に登録したホスト provider は、この検査をリクエストの `decode` として関数で受け取る。parse した値を渡すと、provider と同じ形で答える：値が `T` であれば、読んだ `T` を持つ `{kind: "ok", value}` を、そうでなければ失敗（`{kind, args, path}`。`kind` は拒否された述語、`expected <T>`（`"expected Int"` など）、または `missing`）を持つ `{kind: "err", value}` を返す。この `value` は上で検査が渡す値で、テキストから読んだ時刻を持ち、`T` が宣言しないキーを持たないので、provider はそれを届ける。`http.*` の provider なら自身の `ok` の `value` として、`storage.read`・`session.read`・`indexed.read` の provider ならその read が答える `Some` の中に入れて届ける。provider が `decode` に渡した値は元のまま残るので、代わりにその値を届けると、時刻のあるべき位置にテキストが、`T` が宣言しないキーも残ったまま届き、provider が届けた値を再び検査するものはない。`decode` は凍結された値も他の値と同じように読み、2 つの位置にある 1 つのオブジェクトは 2 つとして読む。たどれないほど深く入れ子になった値には、答えずに例外を投げる。`decode` が文字列 `"json"` になるのは、型を名指さない引数のときだけである。

`Decoder` はこの 4 つが持つ型であり、それ以外に `Decoder` であるものはない（[標準ライブラリ §2.1.3](./stdlib.md#_2-1-3-domain-types-provided-by-the-standard-library)）。[6.1.2](#_6-1-2-standard-effect)・[6.7.2](#_6-7-2-宣言-localstorage)・[6.7.4](#_6-7-4-sessionstorage-indexeddb) のリクエストのレコードは `decode` をこの型で宣言するので、effect は decoder を入力で受け取れ、`fn` は decoder を返せる：`fn pick(raw: Bool) -> Decoder = if raw then Decoder.Text else Decoder.Json(Note)`。`Decoder` と宣言された位置にそれ以外の型の値を置くと [E0201](./errors.md#e0201-type-mismatch)、`emit` の引数では [E0202](./errors.md#e0202-emit-arg-type-mismatch) になる：`emit storage-read({key: "note", decode: "TEXT"})` は `"TEXT"` の位置で `Expected Decoder but got Text` である。`map-request` の `decode` もこの型に従い（[6.6.1](#_6-6-1-request-fields)）、`map-request` の無い effect が `in=` で宣言する `decode` も同じである。その入力がリクエストだからである：`in={key: Text, decode: Text}` はその `Text` の位置で E0201 になる。`Decoder` はメンバも演算子も持たず、描画されることも、`Map` のキーや `Set` の要素になることも、JSON から decode されることもない。JSON から decode されないのは `EffectId` も同じである（[E0204](./errors.md#e0204-effect-id-misuse)）。

### 6.1.5 共通 props（自動付与） {#_6-1-5-common-props-auto-applied}

すべての HTTP effect は次を自動付与：

- `Accept: application/json`（Decoder が Json のとき。リクエストが Decoder を指定しないときも Json である）
- `Content-Type: application/json`（本文のタグが `Json` のとき、または HttpBody のどのタグでもないとき）
- `Content-Type: application/x-www-form-urlencoded`（Form のとき）
- `Content-Type: multipart/form-data`（Multipart のとき。boundary を含めるため fetch 自身が書く）

ブラウザはスクリプトが `User-Agent` を設定することを確実には許さないので、ランタイムはこれを付与しない。

ユーザー指定の headers が優先される。上の既定値より `app.http.headers` が、`app.http.headers` より effect 自身の `headers` が優先される。ヘッダ名はどの段階でも大文字小文字を区別せずに比べるので、effect の `content-type` はグローバルの `Content-Type` も既定の Content-Type も置き換え、どのヘッダも送られる値はちょうど 1 つになる。

例外は `Multipart` だけである。プログラムが指定した `Content-Type` は捨てられる。このヘッダには fetch だけが知る boundary が必要で、boundary のない `multipart/form-data` はサーバが解析できないからである。

---

## 6.2 HTTP 利用例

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

`emit loadUser(id)` は、その `map-request` が `id` から組み立てるリクエストを送る。effect の名前は URL を持たないので、入力がリクエストそのものでない effect は必ず `map-request` を書く（[6.6 高レベルラッパ](#_6-6-high-level-wrappers)）。それが無ければ、`in=UserId` は [E0309](./errors.md#e0309-incomplete-request) になる。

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

## 6.3 認証

### 6.3.1 グローバル header の注入 {#_6-3-1-injecting-global-headers}

`app.http` で、アプリ自身の API（`base-url`、なければページの origin — 後述）へリクエストするすべての HTTP effect に自動付与する header を宣言できる：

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

| http フィールド | 意味 | 評価タイミング |
|---|---|---|
| `base-url` | 相対 URL のベース — `Text`、または `Text` の上に作られた型（`Url`・`Email`・`Uuid` など） | リクエストごと |
| `headers` | `base-url` の origin、なければページの origin へのリクエストすべてに付与（後述）— リクエスト自身の `headers` と同じ `Map(Text, Text)` | リクエストごと |
| `timeout` | デフォルトタイムアウト。1 から 2147483647 のミリ秒数 — `Int` に代入可能なもの：`Int`・`Duration`・ユーザ定義の `nominal Int` | リクエストごと |
| `credentials` | fetch の credentials モード（既定値は [§6.9](#_6-9-default-settings)。`base-url` があるときはその origin へのリクエストだけ — 後述）— `omit` / `same-origin` / `include` のいずれかの `Text` | リクエストごと |
| `on-401` | 401 を受けた reducer（コンパイラが解決する — 未知の名前は [E0102](./errors.md#e0102-undef-reducer)） | コンパイル時に解決 |
| `on-403` | 403 を受けた reducer（同上） | コンパイル時に解決 |
| `on-5xx` | 5xx を受けた reducer（同上） | コンパイル時に解決 |

取得する URL は `base-url` とリクエストの `url`（[§6.1.2](#_6-1-2-standard-effect)）から次のように決まる：

- `base-url` がないとき、または空のときは、すべての url を書かれたとおりに取得する。
- `?` か `#` を含むベースには、url が何であっても、url を書かれたとおりに後ろに付ける：`https://api.example.com/search?q=` と `term` は `https://api.example.com/search?q=term` を、`https://proxy.example.com/?url=` と `https://target/x` は `https://proxy.example.com/?url=https://target/x` を取得する。
- それ以外のベースの下では、**絶対** url は書かれたとおりに取得する。url が絶対であるのは、スキーム — ASCII 英字 1 字で始まり、ASCII 英数字・`+`・`-`・`.` が 0 字以上続き、`:` で終わるもの（`https:`・`data:`）— で始まるとき、または `//` で始まる（プロトコル相対）ときである。最初のセグメントが `:` までこの形をしている url は絶対として読まれるので、`users:search` のようなパスは `/users:search` と書く。`1a:b` や `a_b:c` はこの形ではないので相対である。
- それ以外の url は**相対**である。空であるか `?` か `#` で始まる場合（後述）を除き、ベースとの間に `/` をちょうど 1 つ挟んで連結する。ベースが `/` で終わるか、url が `/` で始まるかは問わない：`https://api.example.com` の下でも `https://api.example.com/` の下でも、`/items/1` と `items/1` はどちらも `https://api.example.com/items/1` を取得する。
- パスを持つベースは**接頭辞**である：`https://api.example.com/v1` と `/users` は `https://api.example.com/v1/users` を取得する。ブラウザがリンクを解決するように url をベースに対して解決する（`new URL("/users", base)`）のではない。そうすると `/v1` が落ちる。ホスト上の別のパスへのリクエストは URL 全体を書く。パスだけのベースも同じように連結する：`/api` と `users` は `/api/users` を取得する。
- 空の url、または `?` か `#` で始まる url は、書かれたとおりにベースの後ろに付ける：`https://api.example.com/items` と `?page=2` は `https://api.example.com/items?page=2` を取得する。

`query` はこうして決まる URL に付け加える（[§6.1.2](#_6-1-2-standard-effect)）。

`headers` は、アプリ自身の API へのリクエストにだけ付く：`base-url` の origin — スキーム・ホスト・ポート — 、`base-url` がなければページの origin へのリクエストである。ベースに連結した url と、その origin 上の絶対 url がこれにあたる。URL として読めないベースには、リクエストが乗る origin がない。ベースがないかパスだけのときの相対 url は、`fetch` が読むとおりに document のベース URL に対して読まれるので、ページの `<base href>` が別の origin を名指さない限り、ページの origin 上にある。サンドボックスのフレームには origin がなく、その `about:srcdoc` は、ベース URL を受け継いだ元の origin の上にあるものとする。それ以外の origin へのリクエストにはグローバルなヘッダーが付かないので、`headers` の中のトークンがその origin の外へ出ることはない。そのようなリクエストは、必要なものを自身の `headers` に書く。したがって、ページと別の origin に API を持つアプリは、その origin を `base-url` に書く。書かなければ、ヘッダーを付けなかった最初のリクエストで、そのことを伝える警告がコンソールに出る。

`credentials` も、`base-url` があれば同じ規則に従い、それ以外の origin へのリクエストでは既定値（[§6.9](#_6-9-default-settings)）になる。`base-url` がなければ、すべてのリクエストに付く：`credentials` が決めるのは、ブラウザが持つ cookie を送るかどうかだけであり、cookie はそれぞれ自分の origin にしか送られない。

値を取るフィールドはすべて**式**であり、slot を読んでよい。4 つとも評価されるのは
アプリの構築時ではなく**リクエストを行う時**である：slot を書く reducer は次の
リクエストの内容を変え、そのために再マウントする必要はない。したがって
`base-url: endpoint` は `endpoint` に代入した瞬間から接続先を切り替え、
`headers: {"Authorization": fmt("Bearer {0}", session.get-or("anon"))}` は
マウント時ではなくリクエスト時点のセッションを載せる。

reducer 名の 3 つだけは例外で、そもそも値ではない：コンパイラが `reducer` 定義に
対して一度だけ解決する。それぞれが名指す reducer には `HttpError` だけが渡されるので、
それが読むものはこの呼び出しと照合される（[§6.3.2](#_6-3-2-global-handling-of-401)）。

4 つの式について検査されるのは名前と値である。解決されない名前は書かれた位置で
[E0103](./errors.md#e0103-undef-ref-undef-slot) になる。型の合わない値は、下の項目が別に定めない限り
フィールドの位置で [E0201](./errors.md#e0201-type-mismatch) になる：

- `base-url` は `Text` に代入可能なものを取る — `Url` など `Text` の上に作られた型を含む。
- `headers` は `Map(Text, Text)` に代入可能なものを取る。リクエスト自身の `headers`
  （[§6.1.2](#_6-1-2-standard-effect)）と同じ型であり、値がすべて `Text` の
  リテラル `{"Name": value}` か、その型を持つそれ以外の式 — slot、`fn` 呼び出し — である。
  リテラルの中の `Text` でないキーや値はそれが書かれた位置で、map でないものは
  フィールドの位置、またはそれを生む `if` の分岐の位置で報告される。キーは引用符で
  囲む：キーを裸で書いた `{Content-Type: "application/json"}` は map ではなく
  レコードであり、フィールドの位置で E0201 になる。ランタイムはこの値を
  各リクエストの headers に展開する：数値は何も展開せず、文字列は `0`・`1`・… という名前の
  header に展開される — いずれにせよ意図した header は 1 つもリクエストに届かない。
- `timeout` は `Int` に代入可能なものを取り、ミリ秒として読まれる。`Duration` は
  その 1 つであり（実行時にはミリ秒）、ユーザ定義の `nominal Int` も同様である。
  `Float` は含まれない。`Text` は `setTimeout` に `NaN` として届いて、すべての
  リクエストを応答前に中断させる。ミリ秒数はタイマーが保持できるものである：
  フィールドに届くリテラルはすべて `1` から `2147483647`（2^31 − 1）でなければ
  ならない。`0` 以下では `setTimeout` が中断をただちに発火させ、それより長い
  遅延でも — ブラウザは `0` 未満に折り返し、Node は 1 ms に縮める — 同じ結果に
  なるからである。
- `credentials` は `Text` に代入可能なものを取り、フィールドに届くリテラルはすべて
  Fetch の 3 つのモードのいずれかでなければならない。それ以外を指定した init は
  ブラウザが拒否する。

照合されるのは型であり、`timeout` と `credentials` についてはリテラルも照合される。
リテラルがフィールドに届くのは、フィールド自身の値として、または `if` の分岐・
`match` の arm・`let … in` の本体が生む値としてであり、深さは問わず、書かれた
位置で報告される。数値の前にマイナスを置いた `-1` もリテラルである。型が先に
照合されるので、`timeout: -5.5` は `Float` として報告される。それ以外の方法で
計算される値 — slot、`let` で束縛した名前、`1 - 1` のような算術、
`Duration.ms(0)` のような呼び出し、連結 — は実行時に決まるので、型の合うものは
何を保持するかにかかわらず受理される。`1` から `2147483647` までにない `timeout` や、
3 つのモードのどれでもない `credentials` に当たったリクエストは、代わりに
[§6.9](#_6-9-default-settings) の既定値で送られ、`console.error` がフィールドと値を名指す。
フィールドはリクエストごとに読み直されるので、その値である間はリクエストのたびに
（`retry` による試行も含めて）報告され、reducer が slot を直した後の最初のリクエストからは
その値が使われる。

### 6.3.2 401 のグローバル処理 {#_6-3-2-global-handling-of-401}

```kumiki fragment
reducer handleUnauthorized
    on=app.http-401
    do= session := None
        emit navigate({path: "/login", params: {}, query: {}})
```

`app.http-401` は `app.http.on-401` で指定した reducer に**自動でルーティング**される。失敗した結果は、その status を `on-401`・`on-403`・`on-5xx` が振り向けるとき、名指された reducer に、失敗した effect 自身の `.err` reducer の後に届き、その reducer を 1 回だけ走らせる。その reducer が `.err` reducer の 1 つでもあるとき、たとえば `on-5xx: refreshFailed` と `reducer refreshFailed on=refresh.err($e, _)` では、`refresh` の 5xx は `refreshFailed` を `.err` reducer として走らせ、もう一度は走らせない。

ランタイムは `on-401`・`on-403`・`on-5xx` が名指す reducer を、応答が失敗した `HttpError` を `$1`、失敗した effect が emit されたときの入力を `$2` として呼び出し、それ以外は何も渡さない。その reducer 自身の trigger が何であっても同じである。名指すべき reducer は、上の例のとおり `app.http-401`・`app.http-403`・`app.http-5xx` で宣言したものである。3 つのどれもがどのステータスの呼び出しも受けられるので、1 つの reducer を、3 つのどれで宣言していても、`on-401` と `on-403` の両方から名指してよい。

この呼び出しを受けるのは、`HttpError` で失敗すると宣言した effect の失敗だけである。すなわち `out=` が、別名をいくつ経ても、エラー型が `HttpError` に代入可能な `Result` である effect で、`out=Result(Me, HttpError)` も、`type MeResult = Result(Me, HttpError)` に対する `out=MeResult` もこれに当たる。ほかの effect の失敗は、その値が `status` を持っていても、その effect 自身の `.err` reducer にだけ届く。HTTP のリクエストを送る capability の effect は必ず `HttpError` で失敗すると宣言されている（[6.1.2](#_6-1-2-standard-effect)）ので、そうした effect はほかの capability のものである：プログラム自身の capability の上で、`type Refusal = {status: Int, message: Text}` に対して `out=Result(Unit, Refusal)` と宣言した `track` は、どのステータスで失敗しても `on-401` が名指す reducer には届かない。

trigger が何であれ、reducer は、この呼び出しが渡さない値を読まない限りこの呼び出しを受けられる。次の場合は、フィールドが書く名前の位置で [E0201](./errors.md#e0201-type-mismatch) になる：

- trigger が `$1` を名前に束縛する effect の `.ok` または `.err` で、`$1` に `HttpError` が代入可能でない型を与える場合：`.ok` の `out=Result(T, E)` の `T`、または storage・session・indexed effect の `.err` の `Text`。`on=refresh.ok($m, _)` を `on-401` のハンドラにすると、`session := $m.name` は `$m` が `HttpError` を保持したまま実行され、そこに `name` はない。`on=refresh.ok(_, _)` や `on=logout.ok()` のように `$1` を束縛しない trigger は、本体に読み違える値を渡さない
- trigger が `$2` を名前に束縛する effect の `.ok` または `.err` で、失敗がこの呼び出しを受ける effect の中に、`in=` がその effect の `in=` に代入可能でないものがある場合。束縛は trigger の effect の入力の型を持つが、呼び出しが渡すのは失敗した effect の入力である。`save` が `in=Note`、`send` が `in=Int` のとき、`on=save.err(_, $note)` を `on-5xx` のハンドラにすると、`size := $note.size` は、失敗した `send` が emit されたときの `Int` を `$note` が保持したまま実行される。失敗がこの呼び出しを受けるどの effect の入力もその型なら、どれが失敗しても束縛はその型の値を持つので、reducer はこの呼び出しを受けられる
- 本体が `$event`・`$el`・`$route` を読む場合：この呼び出しはそのどれも埋めないので、`on=ui.input(Draft)` で `draft := $event.value` とすると `undefined` が格納される。`let $event = …` のように本体が自ら宣言した名前は、本体自身のものである

---

## 6.4 キャンセル {#_6-4-cancellation}

同じ effect の新しい emit は、`policy=latest`、`policy=latest-per-key(...)`、そして読み取りの effect では `policy=debounce(...)` のとき、実行中のリクエストをキャンセルする（[6.4.2](#_6-4-2-what-a-policy-does-with-a-running-request)）。手動キャンセルは：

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

`emit` を式として使うと、dispatch された effect の `EffectId` が返る（[stdlib §2.1.1.1](./stdlib.md#_2-1-1-1-effectid) 参照）。`EffectId.none` センチネルにより `emit cancel(EffectId.none)` は安全な no-op になる。

`emit` が返す id は、その `emit` が開始するリクエストを指し、policy がその emit を捨てた場合は、それを吸収したリクエストを指す。それ以外に何を指すかは effect の policy で決まる：

- **`policy=latest` と `policy=latest-per-key(<expr>)`** は key ごとに 1 つのリクエストを実行し、id はその key のもの `<effect-name>:<key>` である。`latest` では `<key>` は `_`。`latest-per-key` ではその式を **`emit` が実行された地点で 1 回だけ評価した値** である。key が読む slot は、reducer 本体がその文までに書き込んだ値を持ち、同じ本体の後続の書き込みは見えない。dispatcher はリクエストをこの同じ key で実行するため、本体がその後 key の読む slot を書き換えても、id は `emit` が開始したリクエストを指す。このキーは policy だけのものである：結果が届く reducer が結果と並べて束縛するのは effect の入力の全体なので、`latest-per-key($1.id)` のもとの `on=save.ok(_, $note)` は id を `$note.id` と読む（[言語 §1.6.5](./language.md#_1-6-5-positional-binding)）。同じ key の後続の emit はそのリクエストを abort し、自分のリクエストを同じ id で実行するので、どちらの id で cancel しても実行中のほうが abort される。`app.init` のエントリは reducer 本体の外で emit されるため、その key は dispatch された時点の slot の値で評価される。その key の panic はマウントではなくプログラムの失敗である：リクエストの起動の中での throw と同じく報告され（[runtime §10.4.5](./runtime.md#_10-4-5-delivery-of-results)）、`console.error` と、`category: "effect"`・`location` `effect "<name>"` で `app.error` に伝えられる。`episode-id` は、マウントの時点でホストの episode logger が episode を開いていない限り `None` である（[ライフサイクル §7.2.3](./lifecycle.md#_7-2-3-the-app-error-reducer)）。そのエントリのリクエストは実行されない。後続のエントリは引き続き dispatch され、アプリはマウントされる。`latest-per-key` の key は Map の key が格納されるのと同じ書き方で書かれる（[標準ライブラリ §2.2.2](./stdlib.md#_2-2-2-set-t)）— プリミティブはそのテキスト、レコード・タプル・`List`・`Map`・バリアントは各レコードのフィールドを整列した JSON — ので、2 つの emit が同じ id を持つのはそれらの key が `==` であるときに限られ（宣言された型が何であれ、有限でない数は例外である）、そうならない key の型は [E0233](./errors.md#e0233-policy-key-type) になる（[言語 §1.5.2](./language.md#_1-5-2-意味)）。
- **それ以外の policy** — 指定なし、`queue`、`debounce`、`throttle`、`once` — では、`emit` 1 回が 1 つのリクエストであり、他のどの emit も返さない固有の id を持つ。同じ effect の 2 回の emit は、1 つの reducer 本体からでも 2 つからでも 2 つの id を返し、一方が開始したリクエストを cancel しても、他方のリクエストはそのままである。id は `<effect-name>#` に、`<T>.fresh()` と同じ生成器（[stdlib §2.4.1](./stdlib.md#_2-4-1-id-生成)）による新しい ID を続けたもので、専用の `effect-id` の読みとして記録される（[runtime §10.5.1](./runtime.md#_10-5-1-structure-of-an-episode)）ため、replay した reducer 本体は記録時と同じ id を返す。

policy が**捨てた** emit はリクエストを開始せず、その id はそれを吸収したリクエストを指す：`throttle` ではウィンドウ内の emit がウィンドウを開いたリクエストを、`once` では既に見た入力に対する emit がその入力で開始したリクエストを、`debounce` では後続の emit に置き換えられた emit が、タイマーを待っていたか、読み取りとしてすでに実行中だったか（[6.4.2](#_6-4-2-what-a-policy-does-with-a-running-request)）にかかわらず、その後続の emit の指すものを指す。したがって `lastId := emit work(x)` の後の `emit cancel(lastId)` は、`lastId` がどの emit から来たものであれ、policy が残したリクエストに届く。そのリクエストが完了した後は、完了した id と同じく、捨てられた id も何も指さない。

`cap=http.cancel` の effect は `in=EffectId out=Unit` を満たさなければならず、それ以外の形はコンパイル時に拒否される（[E0303](./errors.md#e0303-invalid-cancel-target)）。

### 6.4.1 挙動

- 未知 / 既完了 `EffectId` への cancel は silent no-op（キャンセルは契約違反ではなく冪等な意図）であり、episode ログには `"released": false` を付けた `effect-cancel` step として記録される（[runtime §10.5.1](./runtime.md#_10-5-1-structure-of-an-episode)）。どの emit も返しえない id は遅すぎた cancel ではなく誤りであり、購読しているマウントには知らされる：`kumiki dev` は `console.warn` に書き、`kumiki run` はそのステップの下に出力する（[runtime §10.3.12](./runtime.md#_10-3-12-reconcile-の診断)）。購読していない本番マウントは無音のままである。`EffectId` は `emit` からしか得られないので、プログラムが自分でそのような id を作ることはない。effect の名前や policy を変えたホットリロードをまたいで持ち越した id や、ホストが slot に書いた id がこれに当たる。
- キャンセルされた effect の `.err` reducer は `{status: 0, message: "aborted", body: None}` で起動する。`HttpError` 形が abort と通信失敗の両方を覆う。`policy=latest` / `policy=latest-per-key` による自動キャンセルにも同じ正規化が適用される。`policy=debounce` のもとで新しい読み取りに置き換えられた読み取りでは、`.err` reducer は起動しない（[6.4.2](#_6-4-2-what-a-policy-does-with-a-running-request)）。`status: 0` は HTTP レスポンスが届かなかったことを表し（タイムアウトと通信失敗も同じ値を返す）、`HttpStatus` はこの値を許す（[標準ライブラリ §2.1.3](./stdlib.md#_2-1-3-domain-types-provided-by-the-standard-library)）ので、`HttpError` を保持する slot はそれを受け入れる。
- `HttpError` の `body` は `Option(Text)` である。レスポンスが届き、その本文を読めたときは常に本文テキストの `Some` になる。2xx 以外のステータスと、本文を decode できない 2xx（[6.1.4](#_6-1-4-decoder-型)）がこれにあたる。空の本文は `None` ではなく `Some("")` である。`body` が `None` になるのは、レスポンスが届かなかったとき — 中断、キャンセル、タイムアウト、通信失敗、送れないリクエスト本文で、いずれも `status: 0` — と、レスポンスは届いたがその本文を読めなかったときである。後者のエラーは 2xx を含めレスポンス自身の `status` を保つので、2xx はリトライされない（[6.5](#_6-5-リトライ)）。ただし読み取りを止めたのがそのリクエスト自身のキャンセルかタイムアウトなら、ステータスにかかわらず上の `aborted` エラーになる。
- cancel が作用するのは、その id が指す 1 つのリクエストだけである。同じ effect の他の進行中リクエストは実行を続け、それぞれの `.ok` / `.err` を届ける。
- `queue` では、cancel はその id が指すエントリにだけ作用する。まだ待機中のエントリはキューから取り除かれ、そのリクエストは発行されず `.err` も起動しない。実行中のエントリは他の進行中リクエストと同じく abort され、キューは次のエントリへ進む。他のエントリはすべて本来どおり実行される。
- `debounce` タイマーを待っている emit、またはそれが置き換えた emit の id で cancel すると、そのタイマーはクリアされ、まだ発行されていない待機中リクエストは発生せず `.err` も起動しない。これは emit の時点から成り立つ：emit が置き換えたリクエストをまだ解放している間、つまりそのタイマーが設定される前に、その解放の報告が実行する reducer（`app.error` の reducer など）が emit した cancel（[runtime §10.4.5](./runtime.md#_10-4-5-delivery-of-results)）は、そのタイマーが設定されないようにする。タイマーがすでに発火したリクエストはそれ自体が 1 つのリクエストであり、タイマーを待っている後続の emit の id で cancel しても実行を続ける。
- `throttle` のウィンドウマーカーは **そのまま維持される**。ウィンドウを開いたリクエストはすでに launch 済み（その id、またはウィンドウが捨てた emit の id で cancel すると、その進行中リクエストが abort される）であり、マーカーを消すと直後の emit がウィンドウ終了前にレート制限をすり抜けてしまう。

### 6.4.2 実行中のリクエストを policy がどう扱うか {#_6-4-2-what-a-policy-does-with-a-running-request}

古いリクエストへの遅い応答は、新しいリクエストへの応答より後に届くことがある。同じ effect のリクエストがまだ実行中のときに emit が来ると、そのリクエストがどうなるかは policy が決める：

| policy | 実行中のリクエストがどうなるか |
|---|---|
| 指定なし | 続く。両方が、応答の届いた順に結果を届ける。 |
| `latest` | 読み取りでも書き込みでも abort される。その `.err` reducer が `aborted` で起動する。 |
| `latest-per-key(k)` | 同じ key のリクエストは同上。別の key のものは続く。 |
| `queue` | 続く。新しいリクエストは、それが終わってから始まる。 |
| `debounce(d)` | **読み取り**は、新しいリクエストが launch されるときに abort され、その reducer はどれも起動しない。**書き込み**は続き、両方が結果を届ける。 |
| `throttle(d)` | 続く。ウィンドウ内の新しい emit は捨てられ、ウィンドウの後なら両方が結果を届ける。 |
| `once` | 続く。同じ入力の emit は捨てられ、別の入力の emit は自分の結果を届ける。 |

読み取りとは、`http.get`、`storage.read`、`session.read`、`indexed.read`、`clipboard.read`、`geo.read` の effect である。それ以外の capability は、`kumiki.caps.json` で登録したものも含めて、すべて書き込みとして扱う。何かを変更するかもしれず、変更は、別の変更が続くからといって途中でやめてよいものではないからである。新しいリクエストが launch される前にプログラム自身がキャンセルした読み取りは、その時点で終わっている。[6.4.1](#_6-4-1-挙動) のとおり `.err` reducer が起動し、その id は新しいリクエストを指さない。

したがって、入力しながら問い合わせる検索は `debounce` だけで書け、reducer で何も比べなくてよい：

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

- 古いリクエストは、新しい emit までではなく、新しいリクエストが launch されるまで続く。まだ入力している間に届いた応答は表示され、タイマーが発火する前にキャンセルされた emit は、何も道連れにしない。
- 置き換えられた読み取りは、タイマーの発火前に置き換えられた emit と同じ終わり方をする：`.ok` も `.err` も起動せず、`retry` の次の試行も行わず、その episode は `effect-cancel` を記録する（[runtime §10.5.1](./runtime.md#_10-5-1-structure-of-an-episode)）。
- `http.post` で送る検索は書き込みとして扱われる。その reducer は、送ったときの入力で古い応答を見分ける：`reducer shown on=search.ok($text, $q) do= if $q == query then found := $text`。
- 順序が問題になる書き込みには `queue` を使う。どちらも実行中の 2 つの debounce された書き込みがサーバに届く順序を、Kumiki は約束できない。

動く例：[82-debounced-search](https://github.com/kumikijs/Kumiki/blob/main/packages/examples/features/82-debounced-search.kumiki)。

---

## 6.5 リトライ

```kumiki fragment
effect loadCritical cap=http.get
                    in=Text
                    out=Result(Text, HttpError)
                    retry=exponential(5, 500ms, 2.0)
                    map-request={url: $1, decode: Decoder.Text}
```

| retry | 振る舞い |
|---|---|
| `none` | リトライしない（デフォルト） |
| `linear(N, ms)` | 試行は最大 N 回。2 回目以降の各試行の前に ms 待つ |
| `exponential(N, initial-ms, factor)` | 試行は最大 N 回。2 回目の前に initial-ms、それ以降は直前の待ち時間の factor 倍を待つ。待ち時間は 2147483647 ms まで（[言語 §1.5.2](./language.md#_1-5-2-意味)） |

`N` は最初の 1 回を含め、送るリクエストすべてを数える。したがって `N` 回の試行は、リトライとしては最大 `N - 1` 回である。`exponential(3, 200ms, 2.0)` が送るのは最大 3 回で、1 回目はすぐに、2 回目は 1 回目の失敗から 200 ms 後に、3 回目は 2 回目の失敗から 400 ms 後に送る。最後の試行も失敗した effect は、その試行の `.err` を届ける。`N` が 1 または 0 なら、`none` と同じく 1 回だけ送る。

HTTP の effect では、リトライは **5xx と接続エラーのみ**が対象である。4xx はリトライしない（仕様）。本文を読めなかった 2xx（[6.4.1](#_6-4-1-挙動)）、本文が JSON として壊れている 2xx、および decode した値を `T` が拒否した 2xx（[6.1.4](#_6-1-4-decoder-型)）もリトライしない。サーバーはすでにリクエストを受理しているので、リトライは同じ副作用をもう一度起こすだけになる。リクエストを送る前に失敗したリクエストも、`status` は接続エラーと同じ `0` だがリトライしない。`..` でパスから出る URL（[6.1.2](#_6-1-2-standard-effect)）、送れないリクエスト本文（[6.1.3](#_6-1-3-httpbody-型)）、どの decoder でもない `decode`（[6.1.4](#_6-1-4-decoder-型)）は、何度試しても同じように失敗する。

`retry=` は `http.cancel` 以外のどの effect でも受理され、読むのは `.err` に届く形の err である。それに数値の `status` があれば上の規則どおりに決まるので、HTTP またはカスタム capability のホストの provider が返す `{status: 404, …}` はリトライせず、`{status: 503, …}` はリトライする。**数値の `status` を持たない err は、内容にかかわらずリトライする。** ストレージ・セッション・IndexedDB の effect が失敗として渡す `Text`（[6.7](#_6-7-storage-effects)）はすべてこれにあたる。そこではホストの provider の失敗も同じで、err は先に `Text` として読まれるので、中の `status` は数えない。`{message: "denied"}` のようなカスタム capability の err もそうである。そのような err からは、過ぎ去る失敗と繰り返す失敗を見分けられない。したがって、次の試行で結果が変わりうる effect にだけ `retry=` を宣言する：容量が尽きたストレージは N 回すべて失敗し、`.err` は最後の試行まで届かない。例外を投げた invoke と、`{kind, value}` でない答えは、どの capability でもリトライしない（[標準ライブラリ §2.5](./stdlib.md#_2-5-standard-capabilities)）。

試行と試行の間で待機しているリクエストは、キャンセルされるとその場で待機を終える。キャンセルするのは、`http.cancel`（[6.4](#_6-4-cancellation)）、`policy=latest` のもとでの新しい emit、`policy=latest-per-key` のもとでの同じ key への新しい emit である。その `.err` は直ちに発火し、後から emit されたリクエストが自分の結果を届けるより先に届く。それ以上の試行は行わない。`policy=queue` では、次のエントリが残りの間隔を待たずにすぐ始まる。この err は、`http.*` の effect では [6.4.1](#_6-4-1-挙動) の `aborted` な `HttpError`、err が `Text` の capability（[6.7](#_6-7-storage-effects)）では `Text` の `"aborted"`、それ以外の capability では、例外を投げた invoke が届けるのと同じ形の `{message: "aborted"}`（[標準ライブラリ §2.5](./stdlib.md#_2-5-standard-capabilities)）である。アプリのアンマウントも待機を終え、それ以上の試行は行わない。リクエストはアプリが launch した他のすべての effect と同じくキャンセルされ、何も届けない（[runtime §10.4.7](./runtime.md#_10-4-7-dispose)）。キャンセルもアンマウントもされないリクエストは各間隔を最後まで待つ。

---

## 6.6 高レベルラッパ {#_6-6-high-level-wrappers}

URL テンプレートや path パラメータを書きたい場合は、ユーザーがラッパ effect を宣言する：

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

`map-request` はビルトイン effect の入力に変換する純粋関数（式断片）。これにより、高レベル effect 名と実 HTTP リクエストの関係が **1 箇所に集中**する。

### 6.6.1 リクエストのフィールド {#_6-6-1-request-fields}

`map-request` が組み立てるのは、その capability の組み込みハンドラが読むリクエストであり、ハンドラは下表のフィールドだけを読む。これらは [6.1.2](#_6-1-2-standard-effect)・[6.7.2](#_6-7-2-宣言-localstorage)・[6.7.4](#_6-7-4-sessionstorage-indexeddb) が宣言するレコードである：

| capability | リクエストのフィールド | 必須 |
|---|---|---|
| `http.get` | `url`, `params`, `headers`, `query`, `decode` | `base-url` がなければ `url` |
| `http.post`, `http.put`, `http.patch`, `http.delete` | `url`, `params`, `headers`, `query`, `body`, `decode` | `base-url` がなければ `url` |
| `storage.read`, `session.read` | `key`, `decode` | `key` |
| `storage.write`, `session.write` | `key`, `value` | `key` |
| `key` を持つ `indexed.read`（`indexed-read`） | `store`, `key`, `decode` | `store`, `key` |
| `key` を持たない `indexed.read`（`indexed-query`） | `store`, `index`, `range` | `store` |
| `indexed.write` | `store`, `key`, `value` | すべて |
| `indexed.delete` | `store`, `key` | すべて |

`key` を名指す `indexed.read` のリクエストはそのキーでレコードを 1 つ読み、名指さないものは `index` と `range` でクエリを実行する（[6.7.4](#_6-7-4-sessionstorage-indexeddb)）。したがってそのフィールドは、どちらであるかに応じた行のものになる：`key` と並ぶ `index` は読まれず、`key` の無い `decode` も読まれない。

`map-request` が書いたフィールドのうち、その capability の行に無いものは [E0215](./errors.md#e0215-unknown-record-field) になり、そのフィールドの位置に報告される。行に近いフィールドがあればその名前を添え、行が受け付けるフィールドを列挙する：`http.get` の `headrs: {"X": "1"}` は決して送られない header である。メソッドは capability が決め、`timeout` と `credentials` は `app.http` のもの（[6.3.1](#_6-3-1-injecting-global-headers)）なので、3 つともリクエストのフィールドではない。これらの capability に登録したホスト provider（[標準 capability](./stdlib.md#_2-5-standard-capabilities)）も同じリクエストを受け取るので、同じフィールドに従う。

行の必須のフィールドを欠くリクエストは [E0309](./errors.md#e0309-incomplete-request) である。そのまま送れば、ハンドラはキー `undefined` を読んで、一度も書かれていないキーと同じ `Ok(None)` を返すか、ページ自身のアドレスへリクエストしてしまう。`app.http` に `""` と書かれていない `base-url` があれば、`url` の無いリクエストは空の `url` と同じくベースそのものへ送られる（[6.3.1](#_6-3-1-injecting-global-headers)）ので、そこでは `url` を省ける。それ以外のフィールドは省ける。`storage.write` と `session.write` の必須のフィールドには、専用のエラー [E0308](./errors.md#e0308-not-a-storage-write) がある。

フィールドが検査されるのは、リテラルがそれを名指す位置である：`map-request` のレコードそのもの、または `if` の分岐・`match` の腕・`let` の本体がそこに返すレコード（入れ子の深さは問わない）。テキストをキーに持つ map リテラルも同じオブジェクトになるので、その `Text` のキーも検査される。それ以外の方法で計算されるリクエスト — `fn` が返すもの、slot から読むもの、`$1` そのもの — は、`map-request` の無い effect の入力と同じく型に照らされる：必須のフィールドが型に無ければ E0309、別の型で宣言していれば [E0201](./errors.md#e0201-type-mismatch) であり、どちらもリクエストを与える式の位置で報告される。`Text` のように読むべきフィールドを持たない型は、行に必須のフィールドが無くても E0201 になる。その型はほかの用途にも使われうるので、行に無いフィールドを持っていてもよい。例外は、`geo.read` のように行に必須のフィールドが無く、`map-request` も無い effect である：`in=` のフィールドの綴りが、行にあって型に無いフィールドに近ければ E0215 になる。`{timout: Duration}` が `timeout` でないことを知らせるものが、ほかに無いからである。型の分からないリクエストと、必須のフィールドを持ちうる `Map` は、ハンドラに任せる。

リテラルが `decode` を書く位置では、その値はフィールドの型 [`Decoder`](#_6-1-4-decoder-型) に照らされる：ハンドラはそれによって応答を decode し、どの decoder も組み立てていない値はどの decode も名指さない。別の型の値は [E0201](./errors.md#e0201-type-mismatch) であり、値の位置で報告される — `decode: "TEXT"`、`Text` の slot、`in=Text` での `$1` はいずれも `Expected Decoder but got Text` である。値はそれが書かれたスコープで読まれるので、そこで `let` や `match` の腕が束縛する名前はそこでの型を持つ。フィールドはそれぞれの capability の規則に照らされる：キーで読む `indexed.read` は保存されたレコードを読み、`Decoder.Text` も `Decoder.Bytes` もそれを読めない（[6.7.4](#_6-7-4-sessionstorage-indexeddb)）ので、そのどちらかを `decode` として、またはその分岐として書くと、これも E0201 の `Expected Decoder.Json(T) or Decoder.None but got Decoder.Text` になり、`map-request` の無い effect への `emit` の引数では E0202 になる。名前が保持するものは実行時に委ねられる。`indexed.read` のクエリの `range` は、どの型の `K` についても `Option(IndexRange(K))` に照らされ、メッセージはその `K` を `?` と書く（[6.7.4](#_6-7-4-sessionstorage-indexeddb)）：`in=Text` での `range: Some($1)` は、`$1` の位置で E0201 の `Expected IndexRange(?) but got Text` になる。リクエストの `headers` は、`app.http.headers` と同じく `Map(Text, Text)` に照らされ、報告する位置も同じである（[6.3.1](#_6-3-1-injecting-global-headers)）：map リテラルの `Text` でないキーや値はそれが書かれた位置で、それ以外の `Map(Text, Text)` でない値はその値の位置で E0201 になる。キーを裸で書いたレコードも後者であり、`headers: {Content-Type: "text/csv"}` は `Expected Map(Text, Text) but got {Content-Type: Text}` で、map は `{"Content-Type": "text/csv"}` である。`query` も同じく `Map(Text, Text)` に照らされるので、数値はそのテキストで書き（`{"page": $1.show}`）、組み立て済みのクエリ文字列は `url` に書く：`query: "a=b"` は E0201 になる。`url` は `Text` に照らされ、`Url` など `Text` の上に作った型はこれに当たる。`storage.read` と `session.read` の `key` と、`indexed.*` のリクエストの `store` も `Text` に、クエリの `index` は `Option(Text)` に照らされる。`indexed.*` のリクエストの `key` は型を検査されない：ストアが何をキーにしているかで決まる（[6.7.4](#_6-7-4-sessionstorage-indexeddb)）。`map-request` の無い effect の入力はリクエストそのものなので、その `in=` のレコードが宣言するこれらのフィールドも同じ型に照らされる：`http.get` での `in={url: Text, headers: Map(Text, Int)}` は、その `Map(Text, Int)` の位置で E0201 になる。`storage.write` と `session.write` の `key` は、書かれていて `Text` でなければならず、そうでなければ [E0308](./errors.md#e0308-not-a-storage-write) になる。`body` と `value` は型を検査されない。

`.ok` は decoder が渡すものを `out=` の宣言する型で束縛するので、リテラルが書く decoder は effect の `out=` とも照合される。`decode: Decoder.Bytes` に対する `out=Result(Text, HttpError)` は、decoder の位置で [E0310](./errors.md#e0310-wrong-answer-type) になる。リクエストを生むどの分岐の decoder も、`map-request` を持たない effect への `emit` の引数に書いた decoder も同じである。名前が持つ decoder と、`fn` が組み立てるリクエストは照合しない。

`nav.push`・`nav.replace`・`notification.show`・`clipboard.write`・`geo.read` のリクエストも、[標準ライブラリ §2.5](./stdlib.md#_2-5-standard-capabilities) が示すフィールドと同じように照合される。それ以外の capability にはリクエストのスキーマが無く、その `map-request` はホスト provider が読むものを何でも組み立ててよい：カスタム capability と、ホストの provider が必要な標準 capability がこれに当たる。`http.cancel` は `map-request` そのものを取らない（[E0303](./errors.md#e0303-invalid-cancel-target)）。

---

## 6.7 Storage Effects

**err 値は宣言どおりの `Text`。** 以下の capability の effect はすべて `out=Result(T, Text)` を宣言する。別の `E` を宣言すると **E0306** になる。失敗した effect は失敗のメッセージをそのまま `Text` として渡す — 読み取りがバックエンドのブロックに当たれば `"SecurityError: …"`、書き込みなら呼び出しとキーを示すメッセージ（§6.7.2）、`app.indexed-db` の無いアプリで `indexed-*` effect が動けば `"app.indexed-db is not declared"` — それを包むレコードではない。effect の `map-request`、その capability に登録されたホストの provider、または組み込みハンドラが例外を投げた場合も同じ `Text` が渡り、渡るのは1度である：`retry=`（[6.5](#_6-5-リトライ)）はそれを再試行しない。したがって `.err($e, _)` は `$e : Text` を束縛し（[位置束縛](./language.md#_1-6-5-positional-binding)）、`problem := $e` はメッセージを格納し、`$e.message` は E0108 になる。ホストの provider の err 値が何になるかは [標準 capability](./stdlib.md#_2-5-standard-capabilities) にある。

**ok 値はハンドラが渡すもの。** キー指定の read は `Option` を返し、そのキーに何も保存されていなければ `None` である。`indexed.read` のクエリは `List` を、書き込みと削除は `Unit` を返す。`storage.read` の `Result(Draft, Text)` のように、それを受け取れない `.ok` を宣言する `out=` は、read が `decode` を名指すかどうかにかかわらず [E0310](./errors.md#e0310-wrong-answer-type) になる。`decode` を名指す read は、その decoder とも照合する（[6.6.1](#_6-6-1-request-fields)）。

### 6.7.1 capability

| capability | 対応 |
|---|---|
| `storage.read`, `storage.write` | localStorage |
| `session.read`, `session.write` | sessionStorage |
| `indexed.read`, `indexed.write`, `indexed.delete` | IndexedDB |

### 6.7.2 宣言（localStorage）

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

クリアは宣言で決まる。`map-request` を持たず `in=Unit`（直接、または別名を通して）と宣言した effect がストレージを空にする。空になるのはこのアプリが書いたキーだけでなく、**オリジン全体**の localStorage である。それ以外の `storage.write` は書き込みか削除で、リクエスト（effect の入力、または `map-request` が組み立てたもの）で区別される。`key` を持ち `value` フィールドを持たないレコードはそのキーを削除し（以後の `storage-read` は `Ok(None)` を返す）、`value` フィールドを持つレコードはそれを書き込む。値そのものは問わない。`None`・`[]`・レコードはいずれも書き込まれる。

このどれにも当たらないリクエストは `err` になり、何も変更しない。レコードでないもの（空のリクエストを含む）、空でない `Text` でない `key`、フィールドはあるが値を持たない `value`（`undefined`）がこれに当たる。宣言から分かるものは `check` が先に拒否する。`key` の無いリクエストや、型が `Text` でない `key` を持つリクエストは [E0308](./errors.md#e0308-not-a-storage-write) である。Web Storage の呼び出しの失敗（容量超過、`SecurityError`）も `err` で、そのメッセージは呼び出しとキーを示す。`storage.write` のホストプロバイダ（[§2.5](./stdlib.md#_2-5-standard-capabilities)）は、effect の入力または `map-request` が組み立てたとおりのリクエストを受け取り、クリアではリクエストを受け取らない。

どこかに選ばれた `File` を含む `value` も `err` になり、組み込みのハンドラは何も保存しない。ストレージはテキストを保持するが、ファイルのバイト列は書き込みが受け取れるテキストではない（ブラウザはそれを非同期にしか読み出せない）。保存したとすれば、その `File` は名前・サイズ・タイプだけを残してファイルを失い、読み戻したものの `file-url` は `""` になり、それを持つ `FileV` パートはリクエストを失敗させることになる（[6.1.3](#_6-1-3-httpbody-型)）。メッセージはキーと、値の中で最初に見つかった `File` の名前を示す: `storage.write: the value for "f" holds the File "a.txt", and localStorage would keep only its name, size and type, not the file; nothing was stored`。JSON からデコードした `File` のようにファイルを持たない `File` には失うものが無く、その JSON（`_file: {}` を含む）として保存される。

**保存形。** JSON が保持できる値は、その JSON テキストとして保存される。`{n: 1}` は `{"n":1}` として保存される。どこかに `Bytes`、有限でない数（`NaN`・`Infinity`・`-Infinity`）または負のゼロを含む値は **タグ付き形式** で保存される。`~` の後に値の JSON が続き、その中で `Bytes` はそれぞれ `{"$bytes": "<その base64>"}`、そうした数はそれぞれ `{"$float": "NaN"}`（または `"Infinity"`・`"-Infinity"`・`"-0"`）と書かれ、値の中のオブジェクトのキー（タグ自身のキーを除く）のうち `$` で始まるもの（`Map(Text, V)` のキーや `Set(Text)` の要素はそうなり得る）は先頭に `$` をもう1つ付けて書かれる。エスケープされたそのキーは `$$` で始まるので、タグ付き形式で `$` 1つで始まるキーを持つオブジェクトはタグだけである。たとえば `{data: Bytes.from-text("hi"), ratio: 1.0 / 0.0}` は `~{"data":{"$bytes":"aGk="},"ratio":{"$float":"Infinity"}}` として保存され、`storage-read` は同じ2バイトと `Infinity` を返す。`~` で始まる JSON テキストは無いので、read は最初の1文字で2つの形式を見分け、JSON として保存されたエントリは、どのビルドが書いたものでも、その JSON のとおりに読み戻される。保存された `{"$bytes":"aGk="}` は書き込まれたときの1エントリの `Map(Text, Text)` であり、`Bytes` ではない。

read の decoder は、[6.1.4](#_6-1-4-decoder-型) がレスポンス本文を読むのと同じように保存されたテキストを読む。`Decoder.Json(T)` と、`decode` を持たない（または `decode` が `null` の）read は次の段落のとおり保存形をデコードする。`Decoder.Text` は保存されたテキストをそのまま渡すので、タグ付き形式で保存された値は先頭の `~` ごと読まれる。`Decoder.Bytes` は保存されたテキストの UTF-8 のバイトを渡す。`Decoder.None` は `Unit` を渡す。つまり `Decoder.None` の read はキーがあるかどうかだけを答える。ただし `Decoder.Bytes` は、タグ付き形式の単独の `Bytes`（`storage-write` が `Bytes` に対して保存する形）だけは、それが保持するバイトとして読む（`~{"$bytes":"aGk="}` は `hi` の2バイト）。したがって書いた `Bytes` は `Decoder.Bytes` でそのまま読み戻せる。それ以外のテキストは、タグ付きかどうかにかかわらず、デコードできないタグ付きテキストも含めてその UTF-8 として読む。キーが無ければ decoder にかかわらず `Ok(None)` である。`Bytes` を除き、`storage-write` が書いたもの（JSON またはタグ付き形式）は `Decoder.Json` で読み戻す。それが書いた `Text` を `Decoder.Text` で読むと、引用符を含むその JSON（`"dark"`）になる。別の書き手がプレーンテキストで保存したもの（`dark`）は `Decoder.Text` で読む。どの decoder でもない `decode` は、それを示す `Text` を値とする `.err` になる。

`Decoder.Json(T)` と `decode` を持たない read は、保存されたテキストをその形式に従ってデコードする。タグ付き形式では、`$` 1つで始まるキーを持つオブジェクトはタグそのものでなければならない。パディング付きの標準 base64 を持つ `{"$bytes": …}` か、`"NaN"`・`"Infinity"`・`"-Infinity"`・`"-0"` のいずれかを持つ `{"$float": …}` で、ほかのキーは持たない。JSON でない保存テキストや、タグの位置にそれ以外のものがあるタグ付きテキストはデコードできず、read はキーとストレージを示す `decode failed:` で始まる `Text` を値とする `.err` になる。read の `Decoder.Json(T)` がデコードした値を拒否した場合（レスポンスと同じく [6.1.4](#_6-1-4-decoder-型) の検査）も、read は `decode failed:` で始まる `Text` を値とする `.err` になる。したがって、古いビルドが書いた、あるいは手で編集された、いまの型が拒否する storage は、`.err` reducer が扱える失敗としてプログラムに届く。reducer の batch が書き込みを拒否する `.ok` にはならない（[§10.3.3](./runtime.md#_10-3-3-batching)）。そうなると、その reducer でロード状態を終えるアプリはロード画面のまま止まる。値を保存したあとに型へ足したフィールドも、既定値がなければ値を拒否する原因になる（[6.8.4](#_6-8-4-when-a-stored-type-changes)）。

`Decoder.Json(T)` が受け入れた値は、`T` が宣言するものだけを持ってプログラムに届き（[6.1.4](#_6-1-4-decoder-型)）、保存されたテキストは書き込みが置き換えるまですべてのキーを保つ。したがって、書いたときより狭い `T` で読んだ値を書き戻すと、`T` が宣言しないキーを持たずに保存される。フィールドを落とした `T` を持つ後のビルドが、古いビルドの保存した値を読む場合がそうである。そのキーはストレージから消え、それを知らせるものはない。`decode` を持たない read は、すべてのキーを含めて保存されたとおりの値を渡す。

**err 値は宣言どおりの `Text`。** storage / session / indexed の effect が失敗すると、失敗のメッセージをそのまま `Text` として渡す — 読み取りがバックエンドのブロックに当たれば `"SecurityError: …"`、書き込みなら上記の呼び出しとキーを示すメッセージ、`app.indexed-db` の無いアプリで `indexed-*` effect が動けば `"app.indexed-db is not declared"` — それを包むレコードではない。effect の `map-request`、またはその capability に登録されたホストの provider が例外を投げた場合も同じ `Text` が渡る。したがって `.err($e, _)` は `$e : Text` を束縛し（[位置束縛](./language.md#_1-6-5-positional-binding)）、`problem := $e` はメッセージを格納し、`$e.message` は E0108 になる。

### 6.7.3 例

保存はキーの下に値全体を書くので、そこにあるものをすべて置き換える。そこにあるのは、ロードが読めなかった値かもしれない：以前のリリースが別の型で保存した値や、手で編集された値である。そのロードのあと空の状態で始めるプログラムは、最初の保存でそれを失う。そのため、ロードが成功するまで保存につながるものをページに出さない。ロードが失敗したあとに最初からやり直すかどうかは、ユーザだけが決める：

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

保存されている値は、`startOver` が走って保存が続くまで元のままである。型で読むのに失敗を受け取る reducer がない read は [W0229](./errors.md#w0229-unhandled-read-failure-warning) になる。

### 6.7.4 sessionStorage / IndexedDB

`session-*` も同じ形で、保存形も同じ（[6.7.2](#_6-7-2-宣言-localstorage)）であり、`session-read` は `storage-read` と同じように decode する。`session-write` も選ばれた `File` を同じように拒否し、そのメッセージは sessionStorage を示す。`indexed-write` は選ばれた `File` を拒否しない: それが書く構造化複製はファイルを保持する。それ以外の点では、`indexed-*` はキー指定が `{store: Text, key: K}` になる以外は同じ。`K` はストアのキーの型であり、`Text`・`Int`・`Float`・`Time`、またはその上に作った型である。IndexedDB は数値とテキストをそのままキーに取り、`5` と `"5"` を区別するので、レコードは書いたときと同じ型のキーで読み、削除する。`Bool`・レコード・variant のキーは `.err` になる。IndexedDB が保持するのはテキストではなく構造化された値なので、`indexed-read` は何も parse しない。`decode` を持たない read はレコードを保存されたとおりに渡す。`Decoder.Json(T)` はレスポンスと同じく [6.1.4](#_6-1-4-decoder-型) のとおりにレコードを読み、`T` が宣言するものだけを持つ読んだ値を渡すので、拒否された場合は `storage-read` と同じく `indexed-read` でも `.err` になる。ストアのキーのフィールドも例外ではない。`indexed-write` はストアの `key` が示すフィールドに `key` を置いてレコードを書くので、`T` がそのフィールドを宣言しなければ、`Decoder.Json(T)` の `indexed-read` はそのフィールドを除いてレコードを返し、`decode` を持たない `indexed-query` はそれを含めて返す。同じレコードを 2 通りに読んだ結果は `==` にならない。狭い `T` で読んで書き戻したレコードは、`storage-read` と同じく（[6.7.2](#_6-7-2-宣言-localstorage)）`T` が宣言しないキーをストアから失い、ストアのインデックスが読むフィールドを失ったレコードはそのインデックスから外れる。`Decoder.Text` と `Decoder.Bytes` には読むテキストが無いので、どちらかを指定したキー指定の read は、キーがあるかどうかにかかわらず `decode failed:` で始まる `Text` を値とする `.err` になる。リクエストのリテラルが書くものはチェック時に拒否される（[6.6.1](#_6-6-1-request-fields)）。`Decoder.None` は `Unit` を渡し、キーがあるかどうかだけを答える。どの decoder でもない `decode` も `.err` になる。`indexed-*` にタグ付き形式は無い。IndexedDB は `indexed-write` が書くレコードの構造化複製を保持するので、書いたレコードの中の `Bytes`・有限でない数・負のゼロは `indexed-read` からそのまま返る。レコードでない `value` にはストアのキーを置く場所が無く、書いたとおりには返らない。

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

`indexed-query` は読んだレコードを `List(T)` として返す。`T` はプログラムが保存するレコード型であり、`indexed-write` の `value: T` と同じである。クエリには `decode` が無いので、レコードは保存されたとおりに届き、`T` に照らして検査するものは無い。`K` はクエリが範囲をとるキーの型で、`index` が `Some` のときはそれが名指すフィールド、`None` のときはストアの `key` である。`range` は `IndexRange(K)` であり、これは標準ライブラリのレコード（[標準ライブラリ §2.1.3](./stdlib.md#_2-1-3-domain-types-provided-by-the-standard-library)）で、ランタイムは IndexedDB の `IDBKeyRange` として読み、そのフィールド名をそのまま使う。この名前は予約されている（[E0231](./errors.md#e0231-reserved-type-name)）。`map-request` に書かれた（[6.6.1](#_6-6-1-request-fields)）、または `map-request` の無い effect の `in=` で宣言された、それ以外の型の `range` は [E0201](./errors.md#e0201-type-mismatch) である：そこでの `range: Option(Text)` は、境界を持たない `range` と同じくすべてのレコードを読んでしまう。

```kumiki fragment
type IndexRange(K) = {lower: Option(K), upper: Option(K), lowerOpen: Bool, upperOpen: Bool}
```

クエリは、キーが `lower` と `upper` の間にあるレコードを読む。`None` の境界はその側を制限せず、open フラグはその境界自体を除く：`{lower: Some(10), upper: Some(20), lowerOpen: false, upperOpen: true}` は 10 以上 20 未満のキーを読む。`None` の `range`、または境界を持たない `range` は、すべてのレコードを読む。どのキーも含まない範囲 — `lower` が `upper` より上、または両者が等しくどちらかのフラグが open — は IndexedDB が組み立てを拒むもので、クエリはその理由を `DataError:` で始まる `Text` として `.err` を返す。

IndexedDB の `store` は `app.indexed-db` で宣言：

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

データベースは最初に動いた `indexed-*` effect が開き、以降の effect は、開いている途中に始まったものも含めてその接続を共有する。他の接続にブロックされた open（別タブがまだ古い `version` を開いている）はそれらが閉じるまで待つ。この待ちにタイムアウトは無い。それまで open を待つ effect は実行中のままで、ランタイムはブロックをコンソールの警告で知らせる。失敗した open はそれを待っていた effect の `.err` になり、次の effect が開き直す。別タブが新しい `version` を開くと、ページは自分の接続を閉じてそのアップグレードをブロックしない。次の effect はページ自身の `version` で開き直すが、アップグレード済みのデータベースはそれを拒むので、ページを再読み込みするまですべての `indexed-*` effect が `.err`（`VersionError: …`）になる。ブラウザが自ら閉じた接続（サイトデータの消去など）も保持されず、次の effect が開き直す。

---

## 6.8 永続化のパターン

### 6.8.1 起動時ロード

```kumiki fragment
reducer boot   on=app.start            do= emit loadAll()
reducer loaded on=loadAll.ok($data, _) do= state := $data.get-or(empty())
                                           load  := Ready
reducer unread on=loadAll.err($why, _) do= load := Unreadable($why)
```

保存につながるものは、`load` が `Ready` の間だけ表示する（[6.7.3](#_6-7-3-例)）。

### 6.8.2 変更を debounce で保存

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

ページを閉じるか再読み込みする直前、またはアプリを dispose する直前の 300 ms 以内の変更も保存される。待機中のストレージ書き込みは、アプリが止まるときに launch される（[ランタイム §10.4.3](./runtime.md#_10-4-3-policy-処理)）。待機中の `http.*` リクエストは、そのとき送られない。

### 6.8.3 楽観的更新 + サーバ同期 {#_6-8-3-楽観的更新-サーバ同期}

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

- 結果の 2 つ目の引数 `$sent` は、effect に渡した入力の全体である。`$sent.clientId` で行を見つけるので、保存の応答がどの順に届いても、それぞれ自分の行に当たる。
- reducer は、自分がすでに書いた値を読む。`draft := ""` の次の行では `draft` は `""` なので、テキストを先に `let` で取っておき、行とリクエストの両方に渡す。
- 保存に失敗した行は、印と、もう一度送るボタンを付けてリストに残す。いくつ失敗してもテキストは失われず、入力欄は入力中のもののために空けておける。

動作する例：[85-optimistic-update](https://github.com/kumikijs/Kumiki/blob/main/packages/examples/features/85-optimistic-update.kumiki)。

### 6.8.4 保存した型が変わるとき {#_6-8-4-when-a-stored-type-changes}

あるリリースが保存した値は、それ以降のすべてのリリースの型で読まれる。

| 変更 | 書くこと |
|---|---|
| フィールドを足す | フィールドの[既定値](./language.md#a-field-s-default) `starred: Bool = false`、または `Option` |
| フィールドを消す | なし：型が宣言しないキーは、値を読むときに落とされる |
| フィールドの名前か型を変える、または述語を狭くする | 新しい型には別のキーを使い、そこに何もなければ古いキーを古い型で読む |

古い型は別の名前でプログラムに残し、`fn` で新しい型に変える：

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

古いキーはそのまま残るので、以前のリリースに戻しても値が見つかる。保存は [6.7.3](#_6-7-3-例) のように書き、新しいキーに書く。

---

## 6.9 デフォルト設定 {#_6-9-default-settings}

すべての HTTP effect のデフォルト：

| 設定 | 値 |
|---|---|
| `timeout` | 30 秒 |
| `retry` | `none` |
| `Accept` (Json decoder 時) | `application/json` |
| `Content-Type` (Json body 時) | `application/json` |
| `User-Agent` | ランタイムは付与しない（[§6.1.5](#_6-1-5-common-props-auto-applied)） |
| `credentials` | `same-origin` |

ストレージ effect のデフォルト：

| 設定 | 値 |
|---|---|
| `policy` | 並列実行（指定なし） |
| `retry` | `none` |
| エラー時の挙動 | `Result.Err` を返す（throw しない） |

---

## 6.10 セキュリティ

### 6.10.1 CSP / CORS

Kumiki ランタイムは standard fetch を使うので、CORS の挙動はブラウザの fetch と同じ。CSP はサーバ側で設定する（Kumiki は関与しない）。

### 6.10.2 トークンの保存

`localStorage` にアクセストークンを保存するのは XSS 脆弱性のリスク。Kumiki のドキュメントとしては **HTTP-only cookie + `credentials: "include"`** を推奨する。

```kumiki snippet
app App
    ...
    http = {
        ...
        credentials: "include"
    }
```

### 6.10.3 機微情報の slot 注意

episode log は、slot への書き込みと、effect に渡したものとその答えを記録する。パスワードやトークンなどを持つ slot は `volatile` と宣言する：

```kumiki fragment
slot password : Text   volatile   = ""   # episode log に書き込まれない、リロードでも消える
```

`volatile` slot は永続化対象から外れる。ログでは、そのテキストが effect に渡るところと、イベントや答えがそれを運んできたところにも、代わりに `"[volatile]"` が置かれる（[runtime.md §10.5.1](./runtime.md#_10-5-1-structure-of-an-episode)）。それから作ったテキストはそのまま書かれるので、effect にはトークンそのものを渡し、`"Bearer " + $1` はその `map-request` に書く。

---

## 6.11 設計上の判断記録

| 判断 | 理由 |
|---|---|
| HTTP は標準 effect として提供 | 全アプリで再発明されないように |
| capability で許可制 | `http.delete` を持たないアプリで `delete` が呼ばれるのを構造で防ぐ |
| Decoder で型安全 decode | JSON.parse → as でキャストする慣習を排除 |
| 4xx はリトライしない | 4xx はクライアント側の問題なので無意味な再試行を避ける |
| status のない err はリトライする | もう一度試せば結果が変わりうるかを知るのは作者だけであり、それを伝える手段が `retry=` である |
| `params` が url を埋め、`..` を含む url は送らない | データから来た値は値のままにする：`+` で連結すると、id が API の別のリソースを指し、訪問者自身の権限で要求しうる |
| グローバルなヘッダーは 1 つの origin に留まる | ヘッダーはたいていトークンであり、データから来た url はどのホストも指しうる |
| HTTP-only cookie 推奨 | XSS リスクを構造で減らす |
| `volatile` slot | slot への書き込みと、effect へ渡る途中のテキストの両方で、パスワードを log に残さない |

---

## 6.12 次

- 永続化のライフサイクル → [ライフサイクル](./lifecycle.md)
- replay でのモック → [テスト](./testing.md)
