# 標準ライブラリ

Kumiki の標準ライブラリは「**最小完備**」を目標に設計されている。同じ目的の関数を複数提供しない（AI の選択を曖昧にしないため）。

## 2.1 ビルトイン型

### 2.1.1 プリミティブ {#_2-1-1-primitives}

| 型 | 表現 | リテラル例 |
|---|---|---|
| `Text` | UTF-8 文字列 | `"hello"` |
| `Int` | 64bit 整数 | `42`, `-7` |
| `Float` | 64bit 浮動小数 | `3.14`, `-0.5` |
| `Bool` | 真偽値 | `true`, `false` |
| `Unit` | 単一値 | `()` |
| `Bytes` | バイト列 | リテラルなし、`Bytes.from-text(text)` / `Bytes.from-base64(text)` / `Bytes.from-bytes(list)` で生成（[§2.2.10](#_2-2-10-bytes) 参照） |
| `Time` | Unix エポックからのミリ秒 | リテラルなし、`now` または `Time.parse(text)` |
| `EffectId` | `emit` が返す不透明ハンドル（[§2.1.1.1](#_2-1-1-1-effectid) 参照） | リテラルなし、`EffectId.none` |
| `File` | ファイル入力で選ばれた 1 つのファイル（[§2.1.3](#_2-1-3-domain-types-provided-by-the-standard-library) 参照） | リテラルなし、ファイル入力が報告する |

#### 2.1.1.1 `EffectId`

`EffectId` は dispatched effect を 1 件指す不透明ハンドル。`emit` を式として使うと返ってくる:

```
let id = emit fetchQuote()
```

同じ effect の 2 回の emit は異なる 2 つの id を返し、一方が開始したリクエストを cancel しても、他方のリクエストはそのままである。policy が捨てた emit の id は、それを吸収したリクエストを指す。例外は key ごとに 1 つのリクエストを実行する `policy=latest` / `policy=latest-per-key(...)` で、ある key の emit はすべてその key の id を返し、その id はその key で現在実行中のリクエストを指す（[HTTP §6.4](./http.md#_6-4-cancellation)）。

`EffectId` 上で定義されている操作は等価比較（`==` / `!=`）、`EffectId` 型 slot への代入、`in` 型が `EffectId` の effect への引数渡し、tile の `key` になること（[§2.3.10](#_2-3-10-props-の共通仕様)）のみ。算術・順序比較・テキストとしての描画はコンパイル時に拒否される（場所は [E0204](./errors.md#e0204-effect-id-misuse) が列挙している）：すべての値 builtin の内容（`text(h)`、`heading(h)`、…）、`button(text=h)`、引数に `h` を含む `fmt(…)`、そして `.show`。`show` はすべての値が持つメンバーだが（[§2.2.7](#_2-2-7-int-float)）、`EffectId` に対してはどの書き方でも E0204 になる：`h.show`・`h.show()`・`T.show(h)` のいずれも。`EffectId` はほかにメンバーを持たない。ハンドルを保持しているかどうかを表示するには、比較の答えを描画する：`text(if h == EffectId.none then "idle" else "loading")`。

`EffectId.none` はセンチネル値（空ハンドル）。`EffectId` 型 slot の安全な初期値で、`emit cancel(...)` に渡しても実行時エラーではなく no-op になる。slot を実 `EffectId` で上書きしたあとは、その slot を `cap=http.cancel` の effect に渡すことで対応 effect をキャンセルできる（[HTTP §6.4](./http.md#_6-4-cancellation) 参照）。

### 2.1.2 汎化型

| 型 | 用途 |
|---|---|
| `Map(K, V)` | キーは Eq、値は任意 |
| `Set(T)` | T は Eq |
| `List(T)` | 順序あり、インデックスアクセス可 |
| `Option(T)` | `None` または `Some(T)` |
| `Result(T, E)` | `Ok(T)` または `Err(E)` |
| `Tuple(T1, ..., Tn)` | 固定長（2 以上） |

これらの名前と [§2.1.1](#_2-1-1-primitives) のプリミティブは、どのプログラムでも同じ型を意味する：これらの名前で宣言した `type` は [E0231](./errors.md#e0231-reserved-type-name) であり、名前の使用はすべてここに書いた意味を保つ（[言語 §1.3.6](./language.md#_1-3-6-不変条件) 不変条件 6）。

### 2.1.3 ドメイン型（標準提供） {#_2-1-3-domain-types-provided-by-the-standard-library}

| 型 | 定義 |
|---|---|
| `HttpStatus` | `nominal Int where between(0, 599)` — レスポンスのステータス。レスポンスそのものが無かったリクエスト（中断・キャンセル・タイムアウト・ネットワーク障害・送れないリクエスト本文: [HTTP §6.4.1](./http.md#_6-4-1-挙動)）では `0`。「`0` または `100`〜`599`」を表す述語は無いため、refinement 層で書ける最も狭い範囲をとる |
| `HttpError` | `{status: HttpStatus, message: Text, body: Option(Text)}` — `body` は届いたレスポンスの本文テキストの `Some`（空の本文なら `Some("")`）。レスポンスが届かなかったとき、または本文を読めなかったときは `None`（[HTTP §6.4.1](./http.md#_6-4-1-挙動)） |
| `Url` | `nominal Text where url` |
| `Email` | `nominal Text where email` |
| `Uuid` | `nominal Text where uuid` |
| `Duration` | `nominal Int` (ミリ秒) |
| `Decoder` | 不透明：`Decoder.Json(T)`・`Decoder.Text`・`Decoder.Bytes`・`Decoder.None` が組み立てるものであり、それ以外のものではない — リテラルは `Decoder` にならず、テキストとしての読み方も持たない。メンバも演算子も持たず、`==` も無く、`Decoder` を持つ `List` への `List.contains` / `List.unique` も E0201 である（[言語 §1.9.4](./language.md#_1-9-4-演算子の型)）。描画すること（`.show` を含む）は [E0204](./errors.md#e0204-effect-id-misuse) であり、`Decoder` である、または `Decoder` を持つ `Map` のキーや `Set` の要素も同じである（Map リテラルのキーを含む、[§2.2.2](#_2-2-2-set-t)）。リクエストの `decode` はこれである（[HTTP §6.1.4](./http.md#_6-1-4-decoder-型)） |
| `Route` | `{path: Text, pattern: Text, params: Map(Text, Text), query: Map(Text, Text), hash: Option(Text)}` — [ルーティング §3.2](./routing.md#_3-2-current-route-state) 参照 |
| `FormData` | `Map(Text, FormValue)` |
| `FormValue` | `TextV(Text) \| NumberV(Float) \| BoolV(Bool) \| FileV(File)` |
| `HttpBody(T)` | `Json(T) \| Form(Map(Text, Text)) \| Multipart(Map(Text, FormValue)) \| Text(Text) \| Bytes(Bytes) \| Empty` — リクエスト本文。`Json` はプログラムの `T` を運ぶ。ランタイムは各 variant をその名前が示すものとして送る（[HTTP §6.1.3](./http.md#_6-1-3-httpbody-型)） |
| `IndexRange(K)` | `{lower: Option(K), upper: Option(K), lowerOpen: Bool, upperOpen: Bool}` — `indexed-query` が読むキーの範囲。キーはプログラムの `K` の値である。ランタイムはこれを IndexedDB の `IDBKeyRange` として読む（[HTTP §6.7.4](./http.md#_6-7-4-sessionstorage-indexeddb)） |
| `File` | `{name: Text, size: Int, type: Text}` — ファイル入力が、選ばれたファイル 1 つについて報告する値。名前、バイト単位のサイズ、MIME タイプ（ブラウザが判別できなければ `""`）を持つ。ファイルのバイト列はフィールドではない: ブラウザはそれを非同期にしか読み出せないため、`change` イベントが届けるレコードには入らない。サーバーへは `Multipart` ボディの `FileV` パートとして送る（[HTTP §6.1.3](./http.md#_6-1-3-httpbody-型)、[フォーム §5.10](./forms.md#_5-10-file-upload)）。localStorage と sessionStorage はテキストしか保持しないため、`storage.write` と `session.write` は選ばれた `File` を含む値を拒否する（[HTTP §6.7.2](./http.md#_6-7-2-宣言-localstorage)）。このレコードは、選ばれたファイルへのランタイムのハンドル `_file` も持つ。これには表示するフィールドがないため、`File` の `show`（[§2.2.7](#_2-2-7-int-float)）は `{name: "a.txt", size: 3, type: "text/plain", _file: {}}` である |
| `PanicInfo` | `{message: Text, location: Text, episode-id: Option(Text), cause: Option(Text), category: Text}` — `app.error` と `error-boundary` tile の `in=` に渡る値（[ライフサイクル §7.2.3](./lifecycle.md#_7-2-3-the-app-error-reducer)） |
| `RouteErrorInfo` | `{message: Text, location: Text, episode-id: Option(Text), cause: Option(Text), category: Text, pattern: Text}` — `route.error(<pattern>)` に渡る値：`PanicInfo` のフィールドと、その reducer が指す `pattern` |

プログラムはこれらの名前を宣言せずに使う。`PanicInfo`・`RouteErrorInfo`・`Route`・`HttpError`・`HttpStatus`・`Duration`・`FormValue`・`Decoder`・`HttpBody`・`IndexRange` は**予約**されている：その値をランタイムまたは標準ライブラリが組み立てる、あるいは読むので、これらの名前で宣言した `type` は [E0231](./errors.md#e0231-reserved-type-name) であり、名前は上の定義を保つ。`Url`・`Email`・`Uuid`・`FormData` が名指すのは、プログラムだけが値を組み立てる型である。プログラムはこれらの名前で独自の型を宣言でき、その場合、名前の使用はその型を意味する（[言語 §1.3.6](./language.md#_1-3-6-不変条件) 不変条件 6）。`File` はプリミティブの名前であり — 型の位置ではそれ自身として読まれる — プリミティブとともに予約されている。

---

## 2.2 コレクションメソッド

**引数はそのパラメータの型を持つ**。§2.2.1〜§2.2.5 のシグネチャでは、`K` と `V` は `Map(K, V)` のキーと値の型、`T` は `Set(T)` や `List(T)` の要素型、および `Option(T)` の `Some` や `Result(T, E)` の `Ok` のペイロードの型、`E` は `Result(T, E)` の `Err` のペイロードの型である。これらの型のパラメータはその型の値を取り、`merge` / `union` / `intersect` / `diff` / `concat` / `or` の `other` はレシーバと同じ型の別の値である。`Text` と `Time` のメンバーのパラメータの型は、`List` のメンバーの `Int` や `Text` と同じく、レシーバによらず 1 つに決まっている。`Int` と `Float` のメンバーのパラメータは数である：

| レシーバ | パラメータ | メンバー |
|---|---|---|
| `Map(K, V)` | キー `K` | `has` / `get` / `get-or` / `insert` / `remove` / `update` |
| | 値 `V` | `insert`、およびエントリの新しい値を返す `update` の式（名前で渡した `fn` はその呼び出しと同じ型 — `->` の型、`->` が無ければ本体の型 — を返す） |
| | `other`（`Map(K, V)`） | `merge` |
| `Set(T)` | 要素 `T` | `has` / `add` / `remove` / `toggle` |
| | `other`（`Set(T)`） | `union` / `intersect` / `diff` |
| `List(T)` | 要素 `T` | `push` / `prepend` / `contains` |
| | `other`（`List(T)`） | `concat` |
| | `Int`（`xs[i]` の添字と同じ） | `get` / `chunk` / `slice`（両方の引数） |
| | `Text` | `join` |
| `Option(T)` | `other`（`Option(T)`） | `or` |
| `Result(T, E)` | `other`（`Result(T, E)`） | `or` |
| `Text` | `Text` | `starts-with` / `ends-with` / `contains` / `split` / `replace`（両方の引数） |
| | `Int` | `slice`（両方の引数） |
| `Time` | `Duration` | `plus` / `minus` |
| | `Time` | `diff` |
| | `Text` | `format` |
| `Int`、`Float` | レシーバと比較できる数 | `min` / `max` / `clamp`（両方の引数） |
| | `Float` | `pow` |

レシーバと比較できる数とは、`<` がレシーバの隣に取る数である（[言語 §1.9.4](./language.md#_1-9-4-演算子の型)）：レシーバがどちらであっても `Int` か `Float` で、別の `nominal` の数ではないもの。`type Cents = nominal Int` と `type Yen = nominal Int` のもとで、`cents.max(0)`・`cents.max(cents)`・`cents.max(0.5)` は受け入れられ、`cents.max(yen)` は `Expected Cents but got Yen` である。ビルトイン関数の引数も同じようにその型と照合される：`Duration` の構築子は `Float`（[§2.2.9](#_2-2-9-duration)）、`Bytes` の構築子は `Text` か `List(Int)`（[§2.2.10](#_2-2-10-bytes)）、`fmt` のテンプレートと `T.parse` と `panic` は `Text`、`file-url` は `File` を取る。`fmt` の残りの引数と `T.show` の引数はどの型の値も取る。

呼び出しはシグネチャが挙げる引数を過不足なく渡す（[E0213](./errors.md#e0213-call-arity-mismatch)）。省けるのは `slice` の `end` だけである。引数はその型の場所へ書き込まれる値と同じようにその型と照合されるので、合わなければ引数の位置で [E0201](./errors.md#e0201-type-mismatch) になる：`List(Int)` に対する `xs.push("3")` は `xs := ["3"]` と同じく `"3"` で報告され、`Map(Text, Int)` に対する `m.insert(1, 0)` は `1` で報告される。`Text` に対する `s.replace("-", 3)` は `3` で、`Time` に対する `t.plus("1")` は `"1"` で報告される。`[]`・`None`・`Err("x")` のようにこれらの型のどれかを決めないレシーバは、そこにどの型の値も取り、呼び出しが返すものの型はその値が決める：`[].push("a")` は `List(Text)`、`Err("x").or(Ok(1))` は `Result(Int, Text)` である。したがって `Err("x").or(Ok("a"))` を `Result(Int, Text)` に書けば呼び出しの位置で E0201 になり、`[].push(1).push("a")` は `"a"` で E0201 になる。同じ規則は slot が受け入れるものを受け入れる — 要素が `Float` の位置への `Int`、`Option(T)` の位置への `None`、キーが `nominal Text` と宣言された位置への `Text`。コレクションのそれ以外のパラメータはレシーバが型を与えるものではない。`fold` の初期アキュムレータと、`map` / `map-err` のフラグメントが返す値はどの型でもよい。`zip` の `other` の要素もそうで、`other` はどの `List(U)` でもよい（`List` でなければ引数の位置で E0201 になる）。`filter` と `find` の述語は `Bool` を、`flat-map` のフラグメントは受け手自身のコンテナを返す（[§2.2.3](#_2-2-3-list-t)、[§2.2.5](#_2-2-5-result-t-e)）。`sort-by` のキーは数・`Text`・`Time` のいずれかであり、`fold` のフラグメントは次のアキュムレータを返し、`get-or` の `default` は呼び出しが返す型と照合される。型検査器がレシーバの型を決定できない場所では、どの引数もパラメータの型と照合されない（各引数の式そのものは検査される）。そうした場所は、`k` が `Text` の slot である `r[k]` のように計算したキーで読むレコードと、`->` を持たず本体の型も決まらない `fn` の結果である。したがって `r[k].push("w")` は、`k` が名指すフィールドが何を持っていても `check` を通る。これはチェッカーが解決できる範囲の欠落であって、プログラムが頼ってよい規則ではない。それ自身が呼び出しであるレシーバの型は、その呼び出しが返すものの型である（[言語 §1.8.6](./language.md#_1-8-6-部分適用と高階関数)）：`xs.map($1 * 2).push("w")` は `"w"` で E0201 になる。

### 2.2.1 Map(K, V)

```
keys                        : List(K)
values                      : List(V)
entries                     : List(Tuple(K, V))  ; 実装上 [[k, v], ...] の配列
size                        : Int
is-empty                    : Bool
has(k)                      : Bool
get(k)                      : Option(V)
get-or(k, default)          : V
insert(k, v)                : Map(K, V)        ; 純粋。新 Map を返す
remove(k)                   : Map(K, V)
update(k, expr)             : Map(K, V)        ; expr の中で $1 が現在値
merge(other)                : Map(K, V)
filter(pred)                : Map(K, V)        ; pred の中で $1=key, $2=value
map(expr)                   : Map(K, V')       ; expr の中で $1=key, $2=value
```

返されるキー — `keys`・`entries`、および `filter` と `map` の `$1` — は、保存されている文字列ではなくキーの型 `K` を持つ。それがどう決まるかは [§2.2.2](#_2-2-2-set-t) を参照。

`map(expr)` は同じキーを持つ Map を返し、各値をそのエントリについて評価した `expr` で置き換える。`{3: "c", 4: "d"}` への `m.map($2 + "!")` は `{3: "c!", 4: "d!"}` であり、`Map(Int, Int)` への `m.map($1 * 10)` は数値のキーから計算する。式として名指した `fn` はキーと値を受け取る（`m.map(label)` は `m.map(label($1, $2))`）。パラメータを 1 つだけ宣言していればキーだけを受け取る。

`.entries` は `List(Tuple(K, V))` として **2 要素配列の列**を返す。後続の `map` / `sort-by` / `filter` lambda は各ペアを分解して `$1=key, $2=value` で扱う（[§2.2.3](#_2-2-3-list-t)）：

```kumiki fragment
fn sortedByCreatedAt(m: Map(Id, Item)) -> List(Id)
   = m.entries.sort-by($2.createdAt).map($1)
```

`get-or` は **Option 用にも使える** polymorphic method:

```kumiki snippet
m.get-or(k, default)         # Map: 値がなければ default
opt.get-or(default)          # Option: None なら default、Some(v) なら v
```

`Option` か `Result` として読まれるプログラム自身の union（[§2.2.3](#_2-2-3-list-t) の dispatch 規則）では、`get-or` の既定値はその `Option` / `Result` 上と同じく `Some` / `Ok` の payload の型に縛られる：`type Reading = Some(Int) | None` なら、`Option(Int)` 上の `opt.get-or("none")` と同じく `reading.get-or("none")` は [E0201](./errors.md#e0201-type-mismatch) `Expected Int but got Text` である。

`.filter` は **List・Map・Option のいずれに対しても使え**、ランタイムが受信側の型を見て自動振り分けする (polymorphic dispatch)：
- 受信側が List → 各要素について `pred($1)` を評価、`true` の要素だけ残す
- 受信側が Map  → 各エントリについて `pred($1, $2)` (key, value) を評価、`true` のエントリだけ残す
- 受信側が Option → `Some(v)` なら `$1=v`（`v` が `Tuple(A, B)` なら分解して `$1` / `$2`、[§2.2.3](#_2-2-3-list-t)）で `pred` を評価し、`true` ならその `Some(v)`、`false` なら `None`。`None` は `pred` を評価せず `None` のまま ([§2.2.4](#_2-2-4-option-t))

例えば `m.keys.filter(...)` のようにチェーンしたとき、`m.keys` は `List(K)` を返すため `filter` は List のシグネチャで動く。混在チェーンを書いても型に応じた挙動になる。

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

**Set リテラルは Set である**。Set は空なら `{}` と書き、`Set` が宣言された位置ならどこでもリストリテラルで書ける：`slot s : Set(Int) = [5, 5]` は要素 `5` 一つの Set である。これは `{}.add(5).add(5)` が作るのと同じ値なので、`s.has(5)` は `true`、`s.size` は `1`、`s.add(5)` の要素も一つのままである。「宣言された位置」とはチェッカーが型に照らして読む位置すべてを指す——たとえば slot、レコードのフィールド、`fn` の引数や戻り値、reducer の書き込み、`let … in` の本体、`List(Set(T))` の要素、`Map(K, Set(T))` の値や `Map(Set(T), V)` のインデックス、パラメータが `Set` 型である引数（[§2.2](#_2-2-コレクションメソッド)。`List(Set(T))` に対する `List.push` / `contains` の要素、Set を持つ `Map` に対する `Map.insert` のキーや値）、テストの slot の値・期待する effect の引数・モックの結果。もう一方のオペランドが `Set` を持つ `==` と `!=` のオペランド（[言語 §1.9.4](./language.md#_1-9-4-演算子の型)）と、`Set` を持つ分岐・要素・エントリと並ぶ分岐・要素・エントリ（[§1.9](./language.md#_1-9-式言語)）もそうである。`union` / `intersect` / `diff` の引数はレシーバと同じ型の `Set(T)` なので、そこに `List`、要素型の違う `Set`、`Option(Set(T))` を渡すと [E0201](./errors.md#e0201-type-mismatch)。空の Map リテラルは Set でもあるが、エントリを持つものは `Map` なので、`Set(Text)` が宣言された位置の `{"a": 5}` は、値が何であれ、リテラルの位置で E0201 `Expected Set(Text) but got Map(Text, Int)` になる。`["a"]` と書く。

チェッカーがレシーバの型を決められない位置では、どちらの規則も適用されない：計算したキーで読むレコード `r[k]` には型がないので、`r[k].union([2])` の引数は検査されず Set としても組み立てられず、配列のままである。これはチェッカーが解決できる範囲の欠落であって、プログラムが頼ってよい規則ではない。`fold` のアキュムレータには必ず型がある（[§2.2.3](#_2-2-3-list-t)）：`Set(Int)` の slot `seen` から始める `nums.fold(seen, $1.union([2]))` は引数を Set として組み立て、`nums.fold({}, $1.union([2]))` も同じである。`List(Set(T))` に対するフラグメントはそうした位置ではない：そこでの `$1` は `Set(T)` 型の要素であり（[§2.2.3](#_2-2-3-list-t)）、`groups.map($1.union([2]).to-list)` は引数を Set として組み立て、キーを `T` として読み戻す。要素は `add` と同じ方法でキー化されるので、レコードやバリアントのリテラルは同じ要素の `add` 連鎖とちょうど同じものを保持する。それらのキー化は以下の段落のとおりである。

**キーは宣言された型で読み戻される**。実装では Set の要素と Map のキーは JavaScript のオブジェクトキー — 文字列 — として保存されるが、キーを返すメンバー（`Set(T).to-list` / `Map(K, V).keys` / `Map(K, V).entries`、`Set(T).filter` の述語が各要素について受け取る `$1`、および `Map(K, V).filter` の述語と `map` の式が各エントリについて受け取る `$1`）は型が示す値を返す：キーの型が `Int` / `Float` / `Time`（およびそれらの上の `nominal` / `where`）なら数値、`Bool` なら真偽値、`Text` なら文字列そのもの。したがって `tags.add(7).to-list` は `[7]` であり、その後の `contains(7)` / `sort` / 算術はリストの型と一致し、`Map(Int, V)` に対する `m.filter($1 == 3)` は `3` のエントリを残す。レコード・バリアント・タプル・`Option` のキーは JSON（レコードのフィールドは名前順）として保存され、書き込んだ値として読み戻される。Map リテラルに書いたキー（`{Some(1): "o"}`）も同じ形で保存される。`Map` の `filter` は各エントリを 1 つの `(key, value)` の組として述語に渡すので、キーの形によらず `$1` はキー全体、`$2` は値である：`{(1, 2): 10, (3, 4): 0}` に対する `filter($2 > 0)` は `(1, 2)` を残す。構造化キーの型が読み戻す JSON ではない保存済みキー — キーがエンコードされる前に永続化されたレコードキーや、キーが裸のバリアント名である `Map(Color, Int)` — は、[`Decoder.Json`](./http.md#_6-1-4-decoder-型) がその map を decode するときに拒否し、別の経路で届いたものは読み出しがそこに達すると panic になる。そのまま読み戻されない例外が 2 つある：構造化キーの中の有限でない `Float`（`NaN` / `Infinity` / `-Infinity`）は JSON の `null` になるため 1 つのキーを共有し `null` として読み戻され、構造化キーの中の `Bytes` はプレーンなオブジェクトとして読み戻される。`Float` 単独のキーでは `NaN` と無限大は区別される。`Decoder` はそもそも読み戻されない：キーは `Decoder.Json(T)` であるチェックを何も保たないので、`Decoder` である、または `Decoder` を持つキーや要素の型 — `Set(Decoder)`、`Map({d: Decoder}, V)`、`type Bag(T) = Set(T)` を `Bag(Decoder)` と適用したもの — は、それが書かれた位置で [E0204](./errors.md#e0204-effect-id-misuse) になり、宣言された型が判定しない位置の、`{Decoder.Text: 1}` のように `Decoder` をキーとする Map リテラルも同じである。

**値ごとに一つのキー**。エントリを書き込み・探し・取り除くすべてのメンバー — `add` / `remove` / `toggle` / `has`、`get` / `get-or` / `insert` / `remove` / `update`、インデックス読み取り `m[k]`、インデックス書き込み `m[k] := v` — はキーを同じ方法で保存し検索する。したがって二つのキーが一つのエントリになるのは、それらが `==` で等しいときに限る（[language §1.9.4](./language.md#_1-9-4-演算子の型)）。`picked.add(Red).has(Blue)` は `false` であり、`votes[Red] := 1` と `votes.insert(Green, 1)` は二つのエントリを書き、`Map(Int, V)` に対する `m.remove(1)` は `1` のエントリを取り除く。

何を変換するかは、受信側がどこから来たものであっても、その型から決まる：slot、`let`、レコードのフィールド、`fn` の引数、`fn` の呼び出し（その `->` が宣言する型、`->` が無ければ本体の型 — [言語 §1.8.2](./language.md#_1-8-2-構文)）、フラグメントが受け取る `$1` / `$2`（`List` や `Option` の要素、`.entries` のタプルや `Map.filter` / `Map.map` のキーと値、`Set.filter` のメンバー、`Map.update` の値、[§2.2.3](#_2-2-3-list-t) の型をもつ `fold` のアキュムレータ）、そして property テストの invariant が `run-reducer` を通して読む状態（[テスト §8.3](./testing.md#_8-3-property-tests)）。式断片が結果を決める呼び出しもその 1 つである：`Set(Int)` の slot `picked` からの `nums.fold(picked, $1.add($2)).to-list` は `Int` を返す。型検査器が受信側の型を決定できない場合 — 計算したキーで読むレコード、`->` を持たず本体の型も決まらない `fn` の呼び出し — キーは文字列のままであり、`Option`（`map` は `Result` も）にもある `filter`・`map`・`to-list` は `"_tag"` を持つ Map や Set をバリアントとみなしうる。これは型検査器が解決できる範囲の欠落であり、プログラムが依存してよい規則ではない：それらの型が決定できるようになるにつれて閉じる。

**どんな `Text` も普通のキーである**。`Object.prototype` のメンバーと同じ綴りのキー — `constructor` / `toString` / `valueOf` / `hasOwnProperty` / `__proto__` など — や、バリアントを保持するフィールドと同じ綴りのキー — `_tag` / `_0` — も、ほかのキーと同じく書き込まれてはじめて保持される：空の `Map(Text, Int)` では `has("constructor")` は `false`、`get("constructor")` は `None`、`get-or("constructor", 0)` は `0` であり、空の `Set(Text)` への `toggle("toString")` はそれを加える。書き込まれたそのエントリはどのメンバーからも読み戻せ、別のキーの `remove`、`intersect`、`diff`、`filter`、`map` はほかのエントリと同じくそれを残す。型検査器が型を決定する、`"_tag"` を持つ Map や Set も、`Option` にもあるメンバーからは Map や Set として読まれる：それを持つ `Set(Text)` の `to-list` はそれを並べ、`Map(Text, Text)` の `{"_tag": "Some", "_0": "x"}` に対する `filter($2 == "z")` は `{}`、`map($2 + "!")` は `{"_tag": "Some!", "_0": "x!"}` である。動く例：[tag-key-in-map-and-set](https://github.com/kumikijs/Kumiki/blob/main/packages/examples/regressions/tag-key-in-map-and-set.kumiki)。

### 2.2.3 List(T)

```
length                      : Int
is-empty                    : Bool
get(i)                      : Option(T)        ; i は Int
head                        : Option(T)
tail                        : List(T)
last                        : Option(T)
push(x)                     : List(T)
prepend(x)                  : List(T)
concat(other)               : List(T)
slice(start, end)           : List(T)          ; start と end は Int。end を省くとリストの末尾まで
reverse                     : List(T)
sort                        : List(T)          ; T は Ord、昇順（< の順）
sort-by(expr)               : List(T)          ; expr の昇順（< の順）、安定
unique                      : List(T)
map(expr)                   : List(T')
filter(pred)                : List(T)
contains(x)                 : Bool
find(pred)                  : Option(T)
fold(init, expr)            : Acc              ; expr の中で $1=acc, $2=elem
join(sep)                   : Text             ; T も sep も Text
chunk(n)                    : List(List(T))    ; n は Int
zip(other)                  : List(Tuple(T, U))
to-map(expr)                : Map(K, T)        ; K は expr の結果の型
group-by(expr)              : Map(K, List(T))  ; K は expr の結果の型
to-set                      : Set(T)
```

`to-map(expr)` はリストに索引を付ける：各要素は、その要素について `expr` が返すキーの値になり、同じキーになる要素が複数あれば最後のものが残る。`group-by(expr)` はすべての要素を残し、同じキーの要素はリストの順に並ぶ。どちらのキーも、リストに最初に現れた順に加わる。ただしどの `Map` も、キーのうち 0 から 4294967294 までの整数を、`"10"` のような `Text` も含めて、先に小さい順に並べる：2026・2024・2025 年の投稿に対する `posts.group-by($1.year).keys` は `[2024, 2025, 2026]` である。グループを決まった順に見せるには、その `.entries` を並べ替える。`to-set` は同じ値を 1 つだけ残す。`users : List(User)` なら、`users.to-map($1.id)` は `Map(UserId, User)`、`users.to-map($1.id).map($2.name)` は `Map(UserId, Text)`、`users.map($1.team).to-set` は `Set(Text)` である。`Decoder` であるか `Decoder` を持つキーや要素は、型に書いたときと同じく [E0204](./errors.md#e0204-effect-id-misuse) になる。動く例：[14-index-a-list](https://github.com/kumikijs/Kumiki/blob/main/packages/examples/features/14-index-a-list.kumiki)。

`contains(x)` と `unique` は要素を `==` で比較し、これは値による比較である
（[language §1.9.4](./language.md#_1-9-4-演算子の型)）：`[Admin, Editor].contains(Admin)`
は `true`、`[Some(1), Some(1), None].unique` は `[Some(1), None]` である。`unique` は各値の
最初の出現を順序どおりに残す。`Decoder` には `==` が無いため、要素の型が `Decoder` である、
または `Decoder` を持つ `List` ではどちらも [E0201](./errors.md#e0201-type-mismatch) である。

`join(sep)` は各要素をそのままつなぐので、`List(Text)` を取る（`Text` を基底とする `nominal` や
`where` も含む）。それ以外のリストでは呼び出しの位置で [E0201](./errors.md#e0201-type-mismatch)
になる（`[]` のように要素の型が決まっていないリストは照合しない）：`nums : List(Int)` での
`nums.join(", ")` は `nums.map($1.show).join(", ")` と書く。`map` は対を分解するので、対は両方の
要素を書く：`m.entries.map($1.show + " " + $2.show).join(", ")`。メッセージが `map` の例を示すのは
それが何も落とさない場合だけであり、`show` がタグだけになる `Option` のリストには示さない。

**括弧なしショートカット**: 引数なしメソッド（`is-empty` / `length` / `reverse` / `sort` / `unique` / `head` / `tail` / `last` / `to-set`）は **`()` を省略して field のように書ける**：

```kumiki fragment
slot todos : List(Todo) = []
fn count() -> Int = todos.length              # 括弧なし OK
fn empty() -> Bool = todos.is-empty           # 同上
fn norm() -> List(Todo) = todos.reverse       # 同上
```

> **dispatch 規則.** `recv.m` は名前ではなく `recv` の**推論型**で dispatch される：`recv` が `m` という名のフィールドを持つ record ならフィールドを読み、`m` メソッドを持つ stdlib 型ならショートカットを使う。よってメソッドと同名の record フィールド（`{head, …}` への `node.head`）はフィールドとして読まれ、shadow されない。受け手型が**既知**で `m` がフィールドでもメンバーでもないときはコンパイルエラー（[エラー E0108](./errors.md#e0108-undef-member)）。メンバーとは §2.2.1–§2.2.10 で**その**受け手に列挙された名前（と、すべての値が持つ `show`。ただし `EffectId` に対しては E0108 ではなく [E0204](./errors.md#e0204-effect-id-misuse) になる、§2.2.7）であり、別の受け手に列挙された名前はメンバーではない：`List` にあるのは `length` で `size` ではなく、`Map` に `filter` があっても `Result` に `filter` はない。`Duration` は `nominal Int` なので、`Int` のメンバーと `to-ms` を持つ。union にはメンバー表が無く、ランタイムはメンバーを値が持つ variant のオブジェクトから読む。union が持つメンバーは、`show`、`is-some` / `is-none`（§2.2.4）と `is-ok` / `is-err`（§2.2.5）のうち union がそのタグを名付けているもの（タグだけを調べる `Bool`）、そしてすべての variant が `Option` か `Result` のタグであり、タグがペイロードを持つところでペイロードを持つ（`Some(T)` と `None`、`Ok(T)` と `Err(E)`）ときの、その型の他のメンバーである。後者は union をその型として読み、結果もその型の上と同じく型付けされるが、受け手自身の型である結果は union そのものになる：`type Pick = Some(Int) | None` は `Option(Int)` として読まれるので、それに対する `.get-or(0)` は `Int`、`.get-or(0, 1)` と `.get(0)` は `Option(Int)` 上と同じく [E0213](./errors.md#e0213-call-arity-mismatch) であり、`.filter($1 > 0)` と `.or(None)` は `Option(Int)` ではなく `Pick` であり、`.or` の `other` も `Pick` である。それ以外の名前は、フィールドでも `List` や `Map` のメンバーでも、variant のペイロードが何を宣言していても E0108 になる（[E0108 の union の段落](./errors.md#e0108-undef-member)）：`type Box(T) = Full(T) | Empty` に対する `.filter` は、ランタイムが variant のオブジェクトを `Map` として読んでしまうので拒否され、`type Health = Ok | Degraded | Down` に対する `.get` も、`Degraded` をペイロードとして返してしまうので拒否される。受け手型が推論できないとき（例：型のない reducer payload）は従来の名前ベース dispatch を使う。

**`map` / `filter` / `find` / `sort-by` / `to-map` / `group-by` の lambda 引数**は、実行時の値ではなく受信側の**型**で決まる：
- `Tuple(A, B)` である要素 — `.entries` が作る `[k, v]` ペア — は分解される：`$1` が前半、`$2` が後半。例: `m.entries.sort-by($2.createdAt).map($1)` で `$1=key`, `$2=value`。`Tuple(A, B)` を持つ `Option` / `Result` も同じく分解される。
- `Map(K, V).filter` の述語と `Map(K, V).map` の式は各エントリを受け取る：`$1=key`, `$2=value`（[§2.2.1](#_2-2-1-map-k-v)）。
- `Set(T).filter` の述語は、型どおりに読み戻した各メンバーを受け取る（[§2.2.2](#_2-2-2-set-t)）：`$1` はメンバー、`T` で、**丸ごと**である——`Map` のキーと同じく、`Tuple(A, B)` であるメンバーも分解されない——そしてこのフラグメントは `$2` を束縛しない：書けば [E0103](./errors.md#e0103-undef-ref-undef-slot) になる。型として読み戻されないメンバー——`Bytes` のメンバーや、型が型パラメータであるメンバー——では、`$1` は型をもたない。
- それ以外の `List` の要素、`Option`（`map` / `filter`）や `Result`（`map`）の値は、**丸ごと** `$1` になる — 2 要素の `List` である要素も同じ：`[[1, 2], [3, 4, 5]].map($1.length)` は `[2, 3]`、`Some([1, 2]).filter($1.length > 1)` は `Some([1, 2])`。このようなフラグメントは `$2` を束縛しない：書けば添字や `$1` の複製ではなく [E0103](./errors.md#e0103-undef-ref-undef-slot)（`"$2" is not bound here — …`）になる。これはフラグメントの中のどこでも同じで、別のメソッドの引数の中の `$2` も含む：positional を束縛するのはフラグメントだけで、その引数はフラグメントのものを読むので、`nums.map($1.min($2))` も E0103 である。
- `Option` か `Result` として読まれるプログラム自身の union（上の dispatch 規則）では、フラグメントにはその `Option` か `Result` のときと同じものが渡される：`$1` はその `Some` / `Ok` の payload（`map-err` では `Err` の payload）で、その variant が宣言する型を持つ。`map` / `filter` では、上と同じく分解される `Tuple(A, B)` でない限り丸ごとであり、`flat-map` / `map-err` では `Tuple(A, B)` も丸ごとである。`type Pair = Some(List(Int)) | None` が `Some([3, 4])` を持つとき、`pair.map($1.reverse)` は `Some([4, 3])`、`pair.map($2)` は E0103 である。
- それ以外の場所では、lowering は値を見て判断する：2 要素の配列は分解して `$1` / `$2` とし、それ以外は `$1` とし、`$2` は添字（`map` / `find` / `to-map` / `group-by`）か再び `$1`（`filter` / `sort-by`）になる。型検査器が要素の型を決定できない場所（型パラメータ、型のない payload — `nums.fold([], $1.push([$2, $2])).map(…)`）がこれにあたる。受信側がそもそも持たないメソッド — `Map.find` / `sort-by`、`Option.find` / `sort-by`、`Result.filter` / `find` / `sort-by`、コレクションでない受信側の上のそれら — は、上の dispatch 規則により代わりに [E0108](./errors.md#e0108-undef-member) になる。そこにフラグメントとして名指した `fn` が 2 つ目のパラメータを取れるのは、型検査器が決定できない受信側の上だけであり、決定できる受信側の上では [E0213](./errors.md#e0213-call-arity-mismatch) になる。これらは欠落であってプログラムが頼ってよい規則ではなく、型が決定できるようになるにつれて閉じる。

**`fold(init, expr)` のラムダ引数**は、アキュムレータ `$1` と要素 `$2` であり、要素は丸ごと渡される——`Tuple(A, B)` である要素も分解されない。`$1` はアキュムレータの型を、`$2` は要素の型をもつ（[言語 §1.8.6](./language.md#_1-8-6-部分適用と高階関数)）。アキュムレータの型は init の型と式断片の結果の型のうち広いほう——もう一方がそこに収まるほう、互いに収まるなら init の型。ただし init の型が残す `?` を結果が埋めるときは結果の型（`[]` は `List(?)`、`None` は `Option(?)`）——である。`nums.fold("", $1 + $2.show)` ではそれは `Text` である。`nums.fold(0, f)` は、`f` が `Int` を返すときは `f` の第 1 パラメータを `Int` と、`Float` を返すときは `Float` と照合するので、`fn grow(acc: Int, p: Float) -> Float` は `grow` の位置で [E0201](./errors.md#e0201-type-mismatch) になる。`List(Float)` の上の `ps.fold(0, $1 + $2)` は `Int` の init を `Float` のアキュムレータに広げ、`fn step(acc: List(Text), x: Int) -> List(Int)` に対する `xs.fold([], step)` のアキュムレータは `List(Int)` なので、`step` はその名前の位置で E0201 になる。広がった型は次の `$1` なので、式断片はそれ以上広い型を返さなくなるまで、最大 4 回、その型で読み直される：`ps.fold({a: 0, b: 0}, let r = $1 in {a: r.b, b: r.a + $2})` は `{a: Int, b: Float}` に、続いて `{a: Float, b: Float}` に広がる。結果と init の型がどちらの向きにも収まらない式断片は [E0201](./errors.md#e0201-type-mismatch) であり、式断片の位置、名前だけで書いた `fn` ならその名前の位置で報告される：`Int` の init からの `xs.fold(0, $1.show)` は、2 回目に `Text` を渡すことになるので E0201 である。init の `{}` は空の Map でも空の Set でも空のレコードでもあるので、アキュムレータの型は次の順に決まる：

- `fold` が置かれた位置に宣言された型があれば、その型。`fn` の `->`、slot、引数、レコードのフィールドがそれにあたり、どの値とも同じく `if`・`let … in`・`match`・リテラルを通って届く。`fn index(xs: List(Item)) -> Map(Text, Int) = xs.fold({}, $1.insert($2.cat, "x"))` では `"x"` が E0201 になる。
- 式断片が `$1` を渡す `fn` の引数の型。`xs.fold({}, step)` なら `step` の、`xs.fold({}, if $2.on then bump($1, $2.cat) else $1)` なら `bump` の第 1 パラメータの型である。
- Map と Set のうち、式断片が `$1` に呼ぶメンバーを持つほうで、それらがそこに入れるすべてを持つ型。`xs.fold({}, $1.insert($2.id, true))` は `Map(Int, Bool)` なのでその `.keys` は `List(Int)` であり、`xs.fold({}, $1.add($2.id))` は `Set(Int)` である。`let` や `match` が `$1` に付けた名前、`$1` を返す `if` や `match`、`remove` や `filter` のようなメンバーが `$1` から残したものは、`$1` と同じに読まれる：`xs.fold({}, $1.remove($2.cat).insert($2.cat, $2.id))` は `Map(Text, Int)` である。
- 式断片が `$1` の代わりに返すものの型。`xs.fold({}, if $2.on then m else $1)` なら slot `m` の型である。

レコードの init のフィールドにある `{}`（`xs.fold({byId: {}, n: 0}, …)`）や tuple の init の要素にある `{}` も、式断片が `$1.byId` や tuple パターンが要素に付けた名前に対してすることと、`.copy` やレコードリテラルが書くフィールドから、同じように読まれる。どれからも決まらない `{}` は [E0246](./errors.md#e0246-untyped-fold-init) になる：slot や `fn empty() -> Map(Text, Int) = {}` のように、型を持つ値から始める。

Set への fold は `{}` か型の決まった Set から始める：`[]` は `List` なので、`xs.fold([], $1.add($2))` は [E0108](./errors.md#e0108-undef-member) であり、アキュムレータのパラメータが `Set(Int)` である `fn` をそこに渡すと [E0201](./errors.md#e0201-type-mismatch) になる。結果の型を型検査器が決められない式断片は何とも照合されない：`k` が `Text` の slot であれば、`xs.fold(0, r[k])` は `k` が名指すフィールドが何を持っていても通る。

**`sort-by(expr)` はキーを `<` が 2 値を並べる順で並べる**（[言語 §1.9.4](./language.md#_1-9-4-演算子の型)）。数値と `Time` は数値として、`Text` は `<` が 2 つの `Text` を比べる順で並べる。キーが等しい要素は元の順を保つ。順序を持たないキー（record、variant、`Bool`、`Option`、コンテナ）は、同じ 2 値の `a < b` と同じく [E0201](./errors.md#e0201-type-mismatch)。キーは名前で渡した `fn`（`xs.sort-by(keyOf)`）でもよく、その呼び出しが返す型 — `->` が宣言する型、`->` が無ければ本体の型（[言語 §1.8.2](./language.md#_1-8-2-構文)）— がキーの型になる。

- **`Text` の順序は UTF-16 コード単位の順**で、ロケールの照合順ではない：`"Z" < "a"`、`"B" < "a"` であり、かなや漢字は辞書（読み）順ではなくコードポイント順に並ぶ。
- **キーは実行時の値として並べる。** 数値や `Time` と宣言されたフィールドでも、値が `Text` として届いたもの（たとえば宣言された型へ変換されない HTTP の JSON 本文）は `Text` として並ぶ：`"10"` が `"9"` より前になる。
- **並べる値のないキー（欠落、または `NaN`）は他のすべてのキーの後ろに並び**、互いの順を保つ。数値のキーは算術が `NaN` を生むところで `NaN` になり（`0.0 / 0.0`、`(-1.0).sqrt`、`(-1.0).sqrt.floor`）、キーが欠落するのは値がそれを持たずに届いたところ（HTTP の JSON 本文が省いた、または `null` で送ったフィールド）か、checker が型を決められなかったところである。すべてのキーと「等しい」と比べると、1 つあるだけで残りが並ばなくなるため。

**`sort` は順序を持つ要素のリストを取る**。`T は Ord` とは、`sort-by` のキーと同じく、2 つの要素に `<` が順序を与えること、すなわち `T` が数値・`Text`・`Time`、またはそれらを基底とする `nominal` や `where` であることをいう。それ以外 — record・variant・`Bool`・`Option`・コンテナ — のリストでは、`xs.sort` も `xs.sort()` も呼び出しの位置で [E0201](./errors.md#e0201-type-mismatch) になる。そうしたリストは `sort-by` がキーで並べる。

**`sort` は、要素がすべて数値かすべて `Text` なら、要素そのものを同じ順で並べる**。判断するのは各要素の実行時の型で、欠落した要素は数えない：`List(Int)` / `List(Float)` / `List(Time)` は数値として、`List(Text)` は UTF-16 コード単位の順に並べる。したがって `[3, 1, 2, 10].sort` は `[1, 2, 3, 10]`、`["9", "10"].sort` は `["10", "9"]` である。欠落した要素は、`sort-by` で欠落したキーが並ぶのと同じく、他のすべての要素の後ろに互いの順を保って並ぶ。有限でない `Float` の値——[§2.2.7](#_2-2-7-int-float) の関数が定義域の外で与える値と、`/` が 0 の除数に与える値（[言語 §1.9.4](./language.md#_1-9-4-演算子の型)）——もほかと同じ数値である：`-Infinity` はすべての有限値の前に、`Infinity` は後ろに並ぶので、`[10.0, 9.0, 1.5, 1.0 / 0.0].sort` は `[1.5, 9.0, 10.0, Infinity]` である。`<` がどの値とも順序づけない `NaN` は、`Infinity` も含めて他のすべての要素の後ろに並ぶ。`sort-by` で `NaN` のキーが並ぶのと同じ位置である：`[(-1.0).sqrt, 2.0, 1.0].sort` は `[1.0, 2.0, NaN]`。数値と `Text` の両方を持つリスト（たとえば一部の値が `Text` として届いた `List(Float)`）は、代わりに各要素のテキストの順に並び、欠落した要素はやはり最後になる。数値と `Text` の間の `<` は順序にならないためである：`10`、`"9"`、`2` を持つそのようなリストは `10`、`2`、`"9"` の順になり、同じキーに対する `sort-by` は `2`、`"9"`、`10` の順になる。

**`filter` と `find` の述語は `Bool` を返す**。`filter` では `List`・`Option`・`Map`・`Set` のいずれの上でも、上で述べたように `Option` として読まれるプログラム自身の union の上でも同じである。`filter` は述語が成り立つ要素を残し、`find` はその最初の 1 つを答える。それ以外を返す述語は、述語の位置で [E0201](./errors.md#e0201-type-mismatch) になる——`List(Int)` 上の `xs.filter($1 + 1)` は `Expected Bool but got Int` であり、`xs.find($1 + 1)` も、`fn f(n: Int) -> Int` に対する `xs.filter(f)` も、`type Score = Some(Int) | None` 上の `score.filter($1 + 1)` も同じである。返す値の型を型検査器が決められない述語は、何とも照合されない。

### 2.2.4 Option(T)

```
is-some                     : Bool
is-none                     : Bool
get                         : T               ; None なら panic
get-or(default)             : T
map(expr)                   : Option(T')
flat-map(expr)              : Option(T')
filter(pred)                : Option(T)
or(other)                   : Option(T)
to-list                     : List(T)
```

`Option` の `get` は引数を取らず、`Result` の `get`（[§2.2.5](#_2-2-5-result-t-e)）も同じなので、括弧を省いて `o.get` と書ける。`Map` の `get` はキーを、`List` の `get` はインデックスを取る（[§2.2.1](#_2-2-1-map-k-v) / [§2.2.3](#_2-2-3-list-t)）ので、そこでの括弧なしの `m.get` は 0 引数の呼び出し `m.get()` であり、同じ [E0213](./errors.md#e0213-call-arity-mismatch) になる。Map 全体を読むことにはならない。

### 2.2.5 Result(T, E)

```
is-ok                       : Bool
is-err                      : Bool
get                         : T               ; Err なら panic
get-err                     : E               ; Ok なら panic
get-or(default)             : T
map(expr)                   : Result(T', E)
map-err(expr)               : Result(T, E')
flat-map(expr)              : Result(T', E)
or(other)                   : Result(T, E)
to-option                   : Option(T)
```

**`flat-map` の式断片は受け手自身のコンテナを返す。** `Some` / `Ok` の上では、呼び出しの結果は式断片が返したものそのままなので、`Option(T)` の上では式断片は `Option` を、`Result(T, E)` の上ではエラーが `E` である `Result` を返す。中の値は式断片が決めてよい。`Some(…)`・`None`・`Ok(…)`・`E` の `Err(…)`、`->` がそのいずれかである `fn`、すべての分岐がそのいずれかである `if` や `match` は、どれもこれにあたる。それ以外を返すと、書いた位置で [E0201](./errors.md#e0201-type-mismatch) になる：`Option(Int)` 上の `o.flat-map($1 + 1)` は `Expected Option(?) but got Int`、`o.flat-map({n: $1})` は `Expected Option(?) but got {n: Int}` であり、`o.flat-map(Some($1 + 1))` が正しい。`Result(Int, Text)` 上の `r.flat-map(Err($1))` は `Expected Text but got Int` である。`Option` か `Result` として読まれるプログラム自身の union の上では、式断片は union そのものを返す。`None` / `Err` のときは受け手がそのまま返されるからである：`type Score = Some(Int) | None` では `score.flat-map(if $1 > 5 then Some($1 - 5) else None)` が正しく、`score.flat-map($1.show.parse-int)` は `Expected Score but got Option(Int)` になる。`Some` / `Ok` の payload だけが持つ型引数は、`Option(T)` の上の `T` と同じく式断片が決めてよい：`type Maybe(T) = Some(T) | None` を `Maybe(Int)` として使うとき、式断片は `Maybe(?)` を返し、`type Score = Maybe(Int)` のようなその別名の上でも同じである。返す値の型を型検査器が決められない式断片——`->` のない `fn` で本体の型が決まらないもの——は、何とも照合されない。

> **panic 意味論.** `Option.get` / `Result.get`（多相 unwrap、カッコ無しで `value.get` とも書ける）は空ケース（`None` / `Err`）で panic し、`Result.get-err` は `Ok` で panic する。いずれも live runtime が扱う唯一の制御された panic シグナルを送出する — [エラー処理](./lifecycle.md#_7-2-error-handling) を参照。reducer では、panic はその reducer の書き込みを取り消す。tile では、ページか、最も近い `error-boundary` の位置に panic の表示が出る（[ライフサイクル §7.3](./lifecycle.md#_7-3-エラー境界-タイル単位)）。そこで tile では、`match` か `get-or(default)` で読むか、`when(o.is-some, text(o.get))` のように確かめた内側で `.get` を読む。どこでも確かめていない tile の `.get` は `check` が警告する（[W0238](./errors.md#w0238-unguarded-get-warning)）。

### 2.2.6 Text

```
length                      : Int
is-empty                    : Bool
upper                       : Text
lower                       : Text
trim                        : Text
starts-with(s)              : Bool             ; s は Text
ends-with(s)                : Bool             ; s は Text
contains(s)                 : Bool             ; s は Text
split(sep)                  : List(Text)       ; sep は Text
replace(from, to)           : Text             ; from と to は Text
slice(start, end)           : Text             ; start と end は Int。end を省くとテキストの末尾まで
url-encode                  : Text
parse-int                   : Option(Int)
parse-float                 : Option(Float)
```

`replace(from, to)` は、プレーンテキストとして照合した `from` の出現箇所をすべて、書かれたとおりの `to` に置き換える：`"a-b-c".replace("-", "+")` は `"a+b+c"`、`"a.b.c".replace(".", "/")` は `"a/b/c"` である。`to` に置換構文はない。`to` の中の `$` は後に何が続いてもただの文字であり、`"cost: X".replace("X", "$$5")` は `"cost: $$5"`、`"a-b".replace("-", "$&")` は `"a$&b"` になる。`to` がリテラルでも slot から読んだ値でも同じである。出現箇所は左から重ならないように探すので、`"aaa".replace("aa", "b")` は `"ba"` になる。空の `from` は末尾を含む UTF-16 コード単位のすべての位置に一致し、`"abc".replace("", "-")` は `"-a-b-c-"` になる。

`text.url-encode` は、`text` を URL の 1 つの部分（パスセグメントかクエリの値）としてパーセントエンコードしたものである：ASCII の英数字と `-_.!~*'()` 以外の文字は、UTF-8 のバイト列の `%XX` で書かれるので、`"a/b & c".url-encode` は `"a%2Fb%20%26%20c"` になる。UTF-8 で表せないサロゲートペアの片割れは `U+FFFD` として書かれる。`link`・`navigate`・リクエストは、`params` か `query` に値をそのまま受け取り（[ルーティング §3.3.3](./routing.md#_3-3-3-動的パス構築)、[HTTP §6.1.2](./http.md#_6-1-2-standard-effect)）、自分でエンコードする。このメンバーは、`image(src="/avatars/" + name.url-encode + ".png")` のように、それ以外の場所に書く URL のためのものである。

`text.parse-int` は [`Int.parse(text)`](#_2-4-3-型変換) と、`text.parse-float` は `Float.parse(text)` と同じように `text` を読む。読み方は一つなので、2 つの綴りが同じテキストから違う値を作ることはない。読むのは 10 進のテキストだけで、しかもその全体である：`"3.7".parse-int`・`"1e3".parse-int`・`"0x10".parse-int`・`" 12 ".parse-int` はいずれも `None` であり、`"3.7".parse-float` は `Some(3.7)`、`"1e3".parse-float` は `Some(1000)` である。小数は `Int` に切り捨てられない——切り捨てたいなら `text.parse-float.map($1.to-int)` と書く。前後の空白も読み飛ばさない：空白があり得るテキストは `text.trim.parse-int` で読む。refinement のある型の `Option` を持つ位置では、テキストをその型として、その型自身の `parse` で読む：`type Cents = nominal Int where positive` のもとで `Option(Cents)` に書いた `t.parse-int` は [E0242](./errors.md#e0242-parse-skips-refinement) であり、読み取りは `Cents.parse(t)` である。

### 2.2.7 Int / Float

```
abs, neg, min(b), max(b), clamp(lo, hi)       ; b、lo、hi はレシーバと比較できる数
floor, ceil, round                            ; -> Int
sqrt, log, exp, pow(n)                        ; -> Float。log は自然対数。n は Float
show, to-float (Int), to-int (Float, 切り捨て)
```

`floor` / `ceil` / `round` は受け手が何であれ `Int` に**型付けされる**。`round` の中間値は上（+∞ 方向）へ丸める——`(-2.5).round` は `-2` である。`sqrt` / `log` / `exp` は `Float` に型付けされる。`abs` と `neg` は単項 `-` と同じく受け手の型を持つので、`nominal` はその名前を保つ：`type Cents = nominal Int` のもとで `c.neg` は `Cents` である。`where` を持つ受け手は、その素の `Int` か `Float` を答える。`neg` は `positive` を、`abs` は `negative` を破るからである。`min`・`max`・`clamp` は渡された数のいずれかを答えるので、受け手か引数のどれかが `Float` なら `Float`、すべてが `Int` なら `Int` である：`Int` の `n` について、`n.max(1)` は `Int`、`n.max(0.5)` は `Float` である。受け手が `Int` で、どの引数も `Float` でなく、型を検査器が決められない引数があるとき、答えは型を持たない。`pow` は `/` と同じく常に `Float` である（[言語 §1.9.4](./language.md#_1-9-4-演算子の型)）：`2.pow(-1)` は `0.5` なので、`Int` の受け手は `Int` を約束しない。整数がほしいところでは `.to-int` か `.round` を取る：`n := n.pow(2).to-int`。

Kumiki の算術はこれで全部である。`math` 名前空間は存在しない：修飾子は大文字始まりの名前なので、`math.abs(x)` は `math` という名前への参照になり [E0103](./errors.md#e0103-undef-ref-undef-slot) を報告する。

定義域の外を渡せばプラットフォームの答えがそのまま出る——`(-1.0).sqrt` は `NaN`、`(0.0).log` は `-Infinity`——そして `.show` はそれぞれ `"NaN"` / `"-Infinity"` と描画する。有限でない `Float` の値——これらの関数が定義域の外で与える値と、`/` が 0 の除数に与える値（`1.0 / 0.0` は `Infinity`。[言語 §1.9.4](./language.md#_1-9-4-演算子の型)）——もほかと同じ数値である：`sort` は `-Infinity` をすべての有限値の前に、`Infinity` を後ろに、`NaN` を他のすべての要素の後ろに並べる（[§2.2.3](#_2-2-3-list-t)）。Kumiki に非数を表す別の型はない。上の `Int` は型であって値の保証ではない：`(-1.0).sqrt.floor` は `Int` に型付けされ、値は `NaN` である。slot がそれを拒むための道具は refinement（`where between(…)`）である。

`x.show` は **全型共通**の文字列化メソッド。record も含め、すべての値が `.show : Text` を持つ。`show` というフィールドを宣言した record では、そのフィールドを読む。Kumiki には `to-text` という名前は存在しない。`EffectId` に対する `.show` は [E0204](./errors.md#e0204-effect-id-misuse) になる。不透明なハンドルであり、その文字列表現はランタイムが決めるからである（[§2.1.1.1](#_2-1-1-1-effectid)）。

値をテキストに入れる形もこの1つである：`Text` との `+`（[§2.4.5](#_2-4-5-文字列フォーマット)）、`fmt`、`TypeName.show(v)`（[§2.4.3](#_2-4-3-型変換)）、tile のテキストは、どれも値をその `show` で描画する。null 相当は空文字、バリアントはタグ、数値・`Bool`・`Text` はその文字列である。record とコレクションは、プログラムがそれを書くリテラルの形で書かれる：

| 値 | `show` |
|---|---|
| record | `{name: "ada", age: 3}` — 各フィールドを `name: value` として、record が保持している順に |
| `List(T)` | `[1, 2]` |
| `Tuple(T1, …, Tn)` | `(1, "a")` |
| `Map(K, V)` | `{"a": 1}` — 各エントリを `key: value` として、`keys` が答える順に |
| `Set(T)` | `[1, 2]` — Set リテラルが並べるとおりにメンバーを、`to-list` が答える順に（[§2.2.2](#_2-2-2-set-t)） |

その各部分も同じ規則で書かれるが、違いが1つある：record やコレクションの中の `Text` は引用符で囲まれ、JSON が文字列をエスケープするとおりにエスケープされる（`["a", "say \"hi\""]`）。単独の `Text` はその文字列のままである。中のバリアントはタグ（`[Some, None]`、`{role: Admin}`）、空の List と Set は `[]`、空の Map は `{}` である。Map のキーと Set のメンバーは `keys` / `to-list` が返す値である：`Map(Int, Text)` なら `{3: "c"}`、`Map(Pt, Text)` なら <code v-pre>{{x: 0, y: 0}: "o"}</code>。`Bytes` はその base64（`aGk=`、[§2.2.10](#_2-2-10-bytes)）、`Time` と `Duration` は保持しているミリ秒の数（[§2.2.9](#_2-2-9-duration)）であり、単独でも構造の中でも同じである。

実行時の Map は record と同じくオブジェクト、Set はメンバーをキーとするオブジェクト、Tuple は List と同じく配列なので、値をそのどれとして書くかを決めるのは**型**である。checker は、Map・Set・Tuple を含む型の式を show するすべての箇所で、その型を `show` に渡す——エイリアス、ジェネリクス、自分自身を含む型を通しても同じである。checker が型を決められない場所——計算したキーで読むレコード、本体の型を checker が決められない、`->` のない `fn` の結果、ジェネリック型がそれより小さくない引数で自分自身を最初に繰り返す箇所より下の部分（`type N(T) = {v: T, kids: List(N(List(T)))}`）——では、Map は格納されたキーの record として、Set は `true` の record として、Tuple は List として書かれ、`_tag` キーを持つ Map はバリアントとして読まれて、そのキーの値として書かれる。これは checker が解決できる範囲の穴であり、プログラムが頼ってよい規則ではない。

### 2.2.8 Time

```
Time.now                    : Time            ; 現在時刻 — 組み込みの now（§2.4.2）
Time.parse(text)            : Option(Time)    ; ISO8601
plus(duration)              : Time            ; duration は Duration
minus(duration)             : Time            ; duration は Duration
diff(other)                 : Duration        ; other は Time。レシーバから other を引いた値
format(pattern)             : Text            ; pattern は Text、"yyyy-MM-dd HH:mm"
to-ms                       : Int             ; Unix エポックからのミリ秒
```

`a.diff(b)` は `a` から `b` を引いたもの、すなわち `b` から `a` までの時間なので、どちらが先でも `b.plus(a.diff(b))` は `a` である。`a` の方が後の時刻なら正、前の時刻なら負、同じ時刻なら 0 になる。`due.diff(now)` は `due` を過ぎると負になり、`now.diff(start)` は `start` からの経過時間である（[§2.2.9](#_2-2-9-duration)）。どちらが後かを問わない 2 つの時刻の隔たりは `a.diff(b).to-ms.abs` である。

`format` は以下のトークンをその時刻のフィールドに置き換え、パターンの残りはそのまま出力する。

| トークン | フィールド |
|---|---|
| `yyyy` | 年（4 桁） |
| `MM` | 月（`01`–`12`） |
| `dd` | 日（`01`–`31`） |
| `HH` | 時（`00`–`23`） |
| `mm` | 分（`00`–`59`） |
| `ss` | 秒（`00`–`59`） |

トークンは語の内部にあっても置換される。`format("summer dd")` は `su05er 14` になる — `mm` はどこに現れてもトークンだからである。エスケープは無い。パターンはトークンと区切り（`-` `/` `:` 空白、そして `ddTHH` の `T`）で書くものであって、文ではない。語はパターンの外に書く：`"on " + at.format("dd")`。直接書かれたパターンにほかの英字があれば警告する（[W0237](./errors.md#w0237-unknown-time-token-warning)）。

フィールドは**ローカル**のものである。結果の文字列はタイムゾーンを含まないので読み手の壁時計として読まれる。UTC のフィールドを出すと、その瞬間のローカル日付が UTC 日付と食い違う読み手全員に誤った日が表示される — グリニッジより東では深夜過ぎ、西では夕方である。

`Time.parse` は [§2.2.9](#_2-2-9-duration) が `Time` に与えているのと同じ表現、すなわちミリ秒数を返す。時刻を指さないテキスト（空文字列を含む）は `None` になる。読む形は一つ、ISO 8601 の暦日付に省略可能な時刻とゾーンを続けたものだけであり、それ以外はすべて拒否する：

```
YYYY-MM-DD ( [Tt ] HH:MM ( :SS ( .fraction )? )? )? ( Z | z | ±HH:MM )?
```

| 部分 | 受け付けるもの |
|---|---|
| 日付 | ちょうど 4 桁の年、続いてそれぞれ 2 桁の `-MM-DD`。暦にある日であること |
| 区切り | `T`・`t`・空白 1 つ |
| 時刻 | `HH` は `00`–`23`、`MM` は `00`–`59`、省略可能な `:SS` は `00`–`59`、省略可能な `.` と 1 桁以上の数字（ミリ秒まで読み、それより細かい桁は捨てる） |
| ゾーン | `Z`・`z`、または `+HH:MM` / `-HH:MM`（`HH` は `00`–`23`、`MM` は `00`–`59`） |

ゾーンがなければテキストは**ローカル**の時計で読む。日付のみの文字列も同じで、`"2026-08-14"` はプラットフォーム標準のパーサが与える UTC 深夜ではなくローカルの深夜である。`format` はローカルのフィールドを出すので、`"2026-08-14"` を UTC として読むとグリニッジより西では `2026-08-13` が返る。そして `type="date"` の input が生成するのはまさにその文字列である（`type="datetime-local"` の input は `"2026-08-14T21:05"` を生成し、これもローカルである）。ゾーンがあればテキストはその時刻を指す：`"2026-08-14Z"` は UTC の深夜、`"2026-08-14T21:05+09:00"` は UTC の `12:05` である。年は書かれたとおりなので、`"0050-01-01 10:00"` は 1950 年ではなく 50 年である。

暦にない日付は時刻を指さないので、`Time.parse("2026-02-30")`・`Time.parse("2026-13-01")`・`Time.parse("2026-00-10")` は `None` であり、`"2026-02-30T10:00"` と `"2026-02-30Z"` も同じく `None` になる。プラットフォームのパーサはこうした日付を翌月に繰り越す（`2026-02-30` を 3 月 2 日とする）ので、そのまま使うと別の日になってしまう。上の形に当てはまらないものも、プラットフォームのパーサがどう読むか（その読み方はエンジンごとに異なる）に関係なくすべて `None` である。`"1"`・`"hello 12"`・`"March 7"`・`"Tue 5"`・`"2026-2-30"`・`"2026/02/30"`・`"Aug 14 2026"` は `None` であり、文法が外している ISO 8601 の形も同じく `None` である：`"2026-08-14T24:00"`・うるう秒（`"2016-12-31T23:59:60Z"`）・分のない時（`"2026-08-14T21"`）・小数部の前のカンマ（`"21:05:09,5"`）・コロンのないオフセット（`"+0900"`）や分のないオフセット（`"+09"`）・区切りのない基本形式（`"20260814"`）・日のない日付（`"2026-08"`・`"2026"`）・週日付と通日日付（`"2026-W33-5"`・`"2026-226"`）・拡張年形式（`"+002026-08-14"` など、4 桁でない年）。読み方は [§2.4.3](#_2-4-3-型変換) のどの基底型とも同じく厳密であり、`" 2026-02-28"` のように前後に空白のあるテキストは `None` になる。空白があり得るならテキストを先に trim する。

基底型が `Time` である型の [`T.parse`](#_2-4-3-型変換) はテキストをこの文法で読み、`Time` に bind した `input`（[フォーム §5.1.1](./forms.md#_5-1-1-elements-that-support-bind)）も同じである。[`Decoder.Json`](./http.md#_6-1-4-decoder-型) もテキストで渡された `Time` のフィールドをこれで読み、`format` も、渡された `Time` がテキストとして保持されているとき（リクエストの `decode` が読んだ値の代わりにホスト provider が届けた値など）はこれで読む。`format` はそうしたテキストの前後の空白を無視し、残りを `Time.parse` と同じように読む。`Time.parse` が拒否するテキストはそこでも時刻を指さないので、`"1"`・`"2026"`・`"1772877600000"` はエポックからその数だけ後のミリ秒ではなく、時刻を指さない。数値である `Time` は、それが数える時刻である。時刻を指さない値を渡された `format` は、`.show` が `NaN` を描画するのと同じく各フィールドを `NaN` とし、`yyyy` は `0NaN` に詰める：`"yyyy-MM-dd HH:mm"` は `0NaN-NaN-NaN NaN:NaN` になる。プラットフォームの時計が扱える範囲を超える数値、つまりエポックの前後 8.64e15 ミリ秒より外の数値も時刻を指さない。`format` は時刻を指さない値をすべて、呼び出しのたびに `console.error` で報告し、値とパターンを名指す（`[kumiki] Time.format("yyyy-MM-dd HH:mm") was given "next tuesday", which names no instant, so each field renders as NaN`）。そのため、それを表示するページは検証 tier（`console.error` を捕捉する `smoke` / `runScenario` / e2e、[テスト §8.10](./testing.md#_8-10-the-three-layers-of-tooling-verification)）が検知する。`Time` に bind した `type="date"`・`type="datetime-local"` の `input`（[フォーム §5.1.1](./forms.md#_5-1-1-elements-that-support-bind)）も同じで、値を同じ書式で表示し、そうした値ではフィールドが空になる。その報告は、プログラムに書かれたとおりにフィールドを名指す：`[kumiki] input(bind=day, type="date") was given "next tuesday", which names no instant, so the field shows nothing`。算術と比較はテキストを読まない：`plus`・`minus`・`diff`・`to-ms` と比較演算子は数値である `Time` を前提とし、テキストとして保持された `Time` に対する結果は定めない。

### 2.2.9 Duration

```
Duration.ms(n)              : Duration   ; n は Float なので Int も可
Duration.s(n)               : Duration
Duration.m(n)               : Duration   ; min と書いても可
Duration.h(n)               : Duration
Duration.d(n)               : Duration   ; days と書いても可
to-ms                       : Int
```

Time / Duration はランタイム上では **raw ミリ秒数**として表現される。`time.plus(Duration.h(72))` のような演算は単なる ms 加算に展開される。`Duration` は符号を持ち、`a` の方が前の時刻なら `a.diff(b)` は負になる（[§2.2.8](#_2-2-8-time)）。

プログラムから見える単位もミリ秒である。`now` は Unix エポックからのミリ秒を返し、1 秒離れた二つの時刻の `diff` は `Duration.s(1)` で、その `to-ms` は `1000` である。

構築子はいずれも大きさを引数に取り、括弧を落としても値にはならない。`Duration.h` は引数のない呼び出しとして読まれ、`Duration.h()` と同じ [E0213](./errors.md#e0213-call-arity-mismatch) になる。下の `Bytes.*` も同じ読み方をする。それ以前は括弧なしの表記はフィールド読みで、何も持たない値に評価されていた——そして何も無い duration は 0 の duration であり、それを報告するものは何もなかった。

```kumiki fragment
fn isSoon(due: Time) -> Bool = due < now.plus(Duration.h(72))
fn elapsed(start: Time) -> Duration = now.diff(start)
```

### 2.2.10 Bytes

`Bytes` は生のバイト列で、ランタイム上は `Uint8Array` として表現される。v0.x ではコレクション系メソッドは持たず、構築子のみを提供する。

```
Bytes.from-text(text)       : Bytes        ; UTF-8 エンコード。text は Text
Bytes.from-base64(text)     : Bytes        ; 標準 base64 デコード。text は Text
Bytes.from-bytes(list)      : Bytes        ; List(Int) から（各値は下位 8bit にマスク）
```

`b.show`（すべての値が持つ `show`、[§2.2.7](#_2-2-7-int-float)）は、バイト列を `=` パディング付きの**標準 base64** で表したテキスト、つまり `Bytes.from-base64` がデコードするテキストである。したがって UTF-8 でないバイト列や空の `Bytes` も含め、すべての `Bytes` について `Bytes.from-base64(b.show) == b` が成り立つ。`Bytes.from-text("hi").show` は `"aGk="`、`Bytes.from-bytes([255, 0, 128]).show` は `"/wCA"` であり、空の `Bytes` は `""` と表示される。`show` を通して値を描画するものはすべて `Bytes` をこの形で描画する：`Bytes.show(b)`、片側が `Text` の `+` と `fmt`（[§2.4.5](#_2-4-5-文字列フォーマット)）、タイルのテキスト、`check` や `radio` の `label`、`fieldset` の `legend`、ARIA 属性の値（[§2.3.10](#_2-3-10-props-の共通仕様)）。`Bytes.parse` は `show` の逆ではない。テキストを UTF-8 として読む（[§2.4.3](#_2-4-3-型変換)）ので、表示した `Bytes` は `Bytes.from-base64` で読み戻す。

---

## 2.3 tile プリミティブ要素

Kumiki の組み込みタイル。**意味タグ**であり HTML タグの直訳ではない。

### 2.3.1 構造要素

| 要素 | 役割 | 主な props |
|---|---|---|
| `page` | アプリのルート画面。`pad` で変えるまで 24px の余白を持つ（[スタイル §4.10](./style.md#_4-10-global-css-reset)） | `title`, `class` |
| `region` | 名前付きセクション | `aria-label`, `class` |
| `row` | 水平レイアウト | `gap`, `align`, `justify` |
| `column` | 垂直レイアウト | `gap`, `align`, `justify` |
| `stack` | 重ね配置 | `align` |
| `grid` | グリッド | `cols`, `gap` |
| `box` | 汎用コンテナ | `class`, `style` |
| `card` | カード | `class` |
| `panel` | パネル | `class` |
| `divider` | 区切り | `orientation` |
| `scroll` | スクロールコンテナ | `direction`, `max-height` |

`divider` 以外はどれも `<div>` を描画し、`as` で別の要素を選べる：`section`・`header`・`nav`・`main`・`footer`・`aside`・`article`・`output`、あるいは `div` そのものである。`section.calculator > output` に対して書かれたスタイルシートやテストのように、ほかの誰かが決めた要素で描画しなければならないページのためにある：

```kumiki fragment
tile Calculator = region(box(text(shown.show)) {as: "output"}) {as: "section", class: "calculator"}
```

`as` が変えるのは要素だけである。レイアウトもパッチも同じ tile のままで、ブラウザがその要素に与えるものが加わる：ランドマークのロールや、`output` ならライブリージョンである。`output` は、`class` か `style` が `display` を与えないかぎり行の中に流れる。`output` はそれを囲むフォームのコントロールにはならない：フォームのリセットは `output` の子をそのテキストに置き換えてしまうので、`form=""` を付けてどのフォームにも属さないようにする。タグはその場で変えられないので、レンダー間で `as` が変わると要素を子ごと作り直す。リテラルで書いた `as` が一覧にない名前なら [E0201](./errors.md#e0201-type-mismatch) であり、データとして届いた一覧にない名前は `<div>` を描画するので、データが `script` のような要素を選ぶことはできない。

`page` の `title` は、そのページが表示されている間の文書の名前であり、`app.meta` の `title` より優先される（[スタイル §4.10](./style.md#_4-10-global-css-reset)）：ブラウザはそれをタブ・履歴・ブックマークに表示する。ルートにも、計算に使った状態にも追従する。サブルートのページのように別の `page` の中にある `page` では内側の `title` が使われ、内側になければ外側の `page` の `title` が使われる。`page` にも `app.meta` にも `title` がない間は、アプリが名前を付ける前の文書のタイトルに戻る。サーバーがページ自身の `title` を書き込んでいた文書では空になり、ホストがその後に別のタイトルを書いていれば、それを残す。

```kumiki snippet
page(heading("Inbox"), title="Inbox (" + unread.show + ")")
```

`scroll` は縦横どちらにもスクロールし、`direction` を書くとその向きだけになる：`"vertical"` か `"horizontal"` である。`max-height` は `max-h` と同じ長さを取り、その高さを超えるとスクロールする。

### 2.3.2 テキスト要素

| 要素 | 役割 | 主な props |
|---|---|---|
| `text` | テキスト表示 | `strike`, `bold`（Bool）, `italic`（Bool）, `weight`, `size`, `color` |
| `heading` | 見出し | `level` (1-6) |
| `link` | リンク | `to`, `external` |
| `code` | コード | `lang` |
| `markdown` | Markdown 描画（[下記](#_2-3-2-1-markdown)） | （内容は引数） |

値 builtin はそれぞれ内容を 1 か所から読む（[言語 §1.7.1](./language.md#_1-7-1-構文)）：`text`・`heading`・`code`・`markdown` は最初の位置引数から、`link`・`label`・`editable` は最初の位置引数から、それが無ければ `text=` から、`image`・`icon` は `src=`・`name=` から。この `text=`・`src=`・`name=` は prop と同じく `{ … }` ブロックにも書け（`label() {text: "Name"}`、`icon() {name: "plus"}`）、1 つの呼び出しが両方を書いたときに内容になるのはブロックの値である。builtin が読まない引数を内容として書くと —— 2 つ目の位置引数、`image` / `icon` への位置引数、位置引数の無いテキスト系 builtin の `text=`、`link` / `label` / `editable` で位置引数と並べた `text=`、`bind=` を持つ `editable` の内容（後の 3 つはどちらの書き方でも）—— 決して描画されず、[E0129](./errors.md#e0129-unrendered-arg) になる。

`heading` は `level` に応じて `<h1>` … `<h6>` を描画する。クライアントでもサーバーレンダリングでも同じで、`level` が無ければ `<h1>` である。小数の `level` は小数部を切り捨て、1-6 の外にあるものは近い方の端で描かれる（`0` は `<h1>`、`9` は `<h6>`）。描画の間に `level` が変わると、タグはその場で変えられないため要素を作り直す。

`link` の `external` はリンクを新しいブラウジングコンテキストで開き（`target="_blank"` と、それに伴って必要な `rel="noopener noreferrer"`）、ルーターではなくブラウザに委ねる。

別オリジンの `to` は `external` の有無にかかわらずブラウザに委ねられる。ルーターが扱えるのは同一オリジンの宛先だけである（[routing §3.3.1](./routing.md#_3-3-1-link-要素-推奨)）。`external` が選ぶのは新しいブラウジングコンテキストであって、別オリジンのリンクを動かすためのものではない。

#### 2.3.2.1 `markdown`

`markdown` は Markdown のテキストを要素として描く。ページでもサーバーレンダリングでも同じである。次の書き方を [CommonMark](https://spec.commonmark.org/) と同じに読む：

| 書き方 | 記法 | 描かれるもの |
|---|---|---|
| 段落 | 空行までの行 | `<p>`、その中の改行は `<br>` |
| 見出し | `# …` から `###### …`、または次の行に `===` か `---` | `<h1>` … `<h6>` |
| 強調 | `*…*` か `_…_`、`**…**` か `__…__` | `<em>`、`<strong>` |
| インラインコード | `` `…` `` | `<code>` |
| コードブロック | ```` ``` ```` か `~~~` で挟んだ行、または空白 4 つの字下げ | `<pre><code>`、開始行の言語名は `data-lang` |
| 引用 | `> …` | `<blockquote>` |
| リスト | `- …`、`* …`、`+ …`；`1. …`、`1) …` | `<ul>`、`<ol>`、字下げで入れ子 |
| 区切り線 | `---`、`***`、`___` だけの行 | `<hr>` |
| リンク | `[文字](宛先 "題名")`、`<https://…>`、`<name@host>` | `link` の tile |
| 画像 | `![代替文字](宛先)` | 代替文字を名前とする、画像へのリンク |
| エスケープ | 記号の前の `\` | その記号そのもの |

CommonMark と違うのは 2 点である：段落の中の改行は改行として表示し、日本語・中国語・韓国語の文字に接する強調は、まわりに空白を要しない（`これは**「重要」**です`）。

それ以外は書かれたまま表示する。生の HTML、文字参照（`&amp;`）、参照によるリンク（`[文字][名前]`）、表、取り消し線、タスクリスト、脚注、記号で囲まない `https://…` がそれにあたる。テキストは訪問者が書いたものかもしれないので、上に挙げたもの以外は要素にも属性にもならず、描いただけで何かを読み込むこともない：画像がリンクになるのはそのためである。ブロックと、行の中の強調は 100 段まで、宛先の中の括弧は 32 段まで入れ子にでき、それより深いものは文字になる。

テキストの中のリンクは `link` の tile の規則に従う。パスはアプリの中を移動し（[routing §3.3.1](./routing.md#_3-3-1-link-要素-推奨)）、`javascript:` のようなスキームの宛先はどこへも行かず、別オリジンの宛先は、テキストからは書けない `external: true` を付けて描かれる。1 ページだけのアプリでは、`route` を読むかどうかによらず、パスはそのページを読み込む。

テキストが変わったとき、変わったところの前後のブロックの要素はそのまま残る。したがって、チャットに流れてくる答えのように伸びていくテキストでも、その中の選択範囲とフォーカスは失われない。

### 2.3.3 メディア要素

| 要素 | 役割 | 主な props |
|---|---|---|
| `image` | 画像 | `src`, `alt`, `width`, `height`, `loading` |
| `icon` | アイコン | `name`, `size` |
| `video` | 動画 | `src`, `controls`, `autoplay` |

`image` の `width` / `height` は属性として書かれる——画像が到着する前に領域を確保するのはこれである。

### 2.3.4 入力要素

| 要素 | 役割 | 主な props |
|---|---|---|
| `button` | ボタン | `text`, `onClick`, `variant`, `disabled`, `loading` |
| `input` | テキスト入力 | `bind`, `placeholder`, `type` (text/email/password/...), `min`, `max`, `step`, `pattern`, `disabled` |
| `textarea` | 複数行入力 | `bind`, `rows`, `placeholder` |
| `check` | チェックボックス | `value`, `onClick`, `onChange`, `label` |
| `radio` | ラジオボタン | `group`, `value`, `selected`, `onClick`, `onChange`, `label` |
| `select` | セレクト | `bind`, `options` (List of `{label, value}`), `placeholder`, `onChange` |
| `slider` | スライダー | `bind`, `value`, `min`, `max`, `step`, `onChange` |
| `switch` | トグル | `value`, `onClick`, `onChange`, `label` |
| `editable` | テキストの大きさに合わせて広がるテキストフィールド —— `<div contenteditable="plaintext-only">` で、`input` のたびに書き戻す | `bind`, `text`（位置引数でも名前付きでも。`bind` が無いときだけ読む）, `id` |

`button` の `text` はラベルで、ほかと同じくどちらで書いても 1 つの prop である（[言語 §1.7.1](./language.md#_1-7-1-構文)）：`button() {text: "Save"}` は `Save` を表示する。`button` の `loading` はボタンを無効化し、`aria-busy` を付け、ラベルの手前にスピナーを置く（[フォーム §5.8](./forms.md#_5-8-ui-during-submission)）。`disabled` は単独で無効化する。`variant` は `data-kumiki-variant` 属性になる——ページの CSS が選択するためのフックで、`[data-kumiki-variant="ghost"]` の規則は theme に勝つ（[スタイル §4.1](./style.md#_4-1-方針)）。Kumiki はどの variant 名にも見た目を同梱しない：「ghost」ボタンがどう見えるべきかはデザインの決定であり、ここで発明すればそれは言語機能になってしまう。

`check`・`radio`・`switch` は、クライアントでもサーバーレンダリングでも、`<label>` の中の `<input>` である。コントロールは `<input>` の方で、タイルの `id`・`role`・`test-id`・`aria-*`・`data-*` はそこに付く。そのため `label {for: …}` で名付けて切り替えることができ、`switch` は `role` が `switch` のチェックボックスになる。タイルの `class` とスタイルは `<label>` に付く。3 つの `label` はボックスの横に出るテキストで、`<input>` の後ろの `<span>` になり、空なら何も出さない。ラベルはタイルのテキストと同じくその値の `show`（[§2.2.7](#_2-2-7-int-float)）であり、`Bytes` はその base64、バリアントはそのタグになる。`radio` の `group` はその `<input>` の `name` 属性であり、それを共有するラジオが 1 つの組になるのはこのためである（[フォーム §5.5.2](./forms.md#_5-5-2-radio)）。`slider` の `value` は[フォーム §5.3](./forms.md#_5-3-入力要素の共通-props) の一方向の値である：スライダーはそれを表示し、reducer が変えればそれに追従する。`bind` が併記されていればそちらが読まれる（[W0216](./errors.md#w0216-selection-beside-bind-warning)）。`group` も `value` も、引数としても props ブロックにも書ける。

`editable` が保持するのはテキストだけである。Enter を押すと、画面と同じように slot でも行が始まり、`"\n"` として入る。テキストは改行と空白をそのまま表示し（`white-space: pre-wrap`）、これはクライアントでもサーバーレンダリングでも同じである。ブラウザは書式のショートカットを受け付けず、貼り付けやドロップではマークアップを除いたテキストだけを入れる。動く例：[44-editable-lines](https://github.com/kumikijs/Kumiki/blob/main/packages/examples/features/44-editable-lines.kumiki)。`plaintext-only` を持たないブラウザ（136 より前の Firefox）には、代わりに `contenteditable="true"` を渡す。そこでは次に描画されるまで書式が画面に残るが、slot に入るのは改行も含めてテキストだけである。

### 2.3.5 フォーム

| 要素 | 役割 | 主な props |
|---|---|---|
| `form` | フォーム（form をラップする tile に `ui.submit(WrapperTile)` で届く） | `id`, `auto-complete`, `novalidate` |
| `label` | ラベル | `for` |
| `fieldset` | フィールド集合 | `legend` |
| `error` | バリデーションエラー表示 | `field` |

`fieldset` の `legend` はグループの見出しで、子の前に置かれる `<legend>` になる。クライアントでもサーバーレンダリングでも同じで、legend が空なら何も出さない。`check` のラベルと同じく、その値の `show` である。

### 2.3.6 リスト・表

| 要素 | 役割 | 主な props |
|---|---|---|
| `list` | リスト | `ordered` |
| `list-item` | リスト項目 | |
| `table` | 表 | |
| `table-head` | 表ヘッダ | |
| `table-body` | 表本体 | |
| `table-row` | 表行 | |
| `table-cell` | 表セル | `colspan`, `rowspan` |

### 2.3.7 オーバーレイ

| 要素 | 役割 | 主な props |
|---|---|---|
| `overlay` | z 軸のスタック。最初の子がベース層、以降の子はその上に重ねて置かれる — この表の他が乗る土台（[スタイル §4.4.3](./style.md#_4-4-3-stack)） | `align` |
| `modal` | モーダル | `open`, `onClose`, `title` |
| `drawer` | ドロワー | `open`, `onClose`, `side` |
| `tooltip` | ツールチップ | `text`, `placement` |
| `popover` | ポップオーバー | `open`, `onClose`, `title`, `placement` |
| `toast` | トースト通知 | `kind`（`data-level` として載るだけで、組み込みの見た目は持たない）、`text` |
| `details` | ネイティブの `<details>` 開閉（#190） — `summary` がヘッダのラベル、子要素が折りたたまれるパネルになる | `summary`, `open` |

`placement` を書いた `popover` は、それが書かれた tile のその側に、場所を取らずそこにあるものの上に重なって表示される。上下では tile の左端に、左右では tile の上端に揃う。`placement` がなければ兄弟の間に配置される。自分の `class` や `style` はこの配置より優先される。

```kumiki snippet
box(button(text="More"), popover(Menu(), open=menuOpen, placement="bottom"))
```

開いている `modal` はページのほかのすべての上に表示され、その背後にはポインタでもキーボードでもスクリーンリーダーでも届かない。開くときにフォーカスを取る。取るのは [`auto-focus`](./forms.md#_5-3-3-auto-focus) を持つコントロール、なければ最初のコントロール、それもなければダイアログ自身である。閉じるか、ページからなくなると、フォーカスは直前に持っていたコントロールに戻る。そのコントロールが描き直されていれば、同じ `id` を持つものに戻る。開いている `modal` があるときに開いたものはその上に重なり、フォーカスを下の `modal` に返す。トーストと [`confirm`](./lifecycle.md#_7-6-confirmation-dialogs) は、プログラムがどちらを先に出しても、どの `modal` よりも上に表示され、そこで操作できる。

フォーカスを `modal` の中へ、または外へ移したキー入力は、それ以上何もしない。reducer が Enter で `modal` を開いても、その Enter が最初のボタンを押すことはなく、Escape で開いても、その Escape が `modal` を閉じることはない。

ウィンドウより大きい `modal` と `drawer` はスクロールでき、先頭から表示される。開いている `modal` の背後のページはスクロール位置を保つ。`drawer` はウィンドウより広くならず、その `w` は `pad` を含む。

`modal`・`drawer`・`popover` を閉じるのはプログラムで、`open` を `false` にして閉じる。ユーザーが閉じようとする操作は `onClose` を実行する。`onClose` が何も変えなければ開いたままである。

| ユーザーの操作 | `modal` | `drawer`, `popover` |
|---|---|---|
| Escape を押す | いちばん上にあれば `onClose` | いちばん上にあれば `onClose` |
| 外側をクリックする | 背景のクリックで `onClose` | `onClose` |
| 内側をクリックする（何もない場所を含む） | 何もしない | 何もしない |

いちばん上とは、`onClose` を持つもののうち最後に開いたものである。Escape は開いている `modal` より下には届かない。外側のクリックは、クリックした場所にあるものの動作も行う。クリックが外側に当たる `drawer` と `popover` はすべて閉じるよう求められるが、`modal` の下にあるものは求められず、トーストのクリックではどれも求められない。開いたクリックがそのまま閉じることはなく、`ui.focus` で開く場合のように、押し始めたあとで開いたものをそのクリックが閉じることもない。自分の reducer で開閉するコントロールは `onClose` を実行しない。テキストを選択するときのように、内側で始まるか終わるプレスは外側のクリックではない。フォーカスを中に持ったまま閉じると、開いたときにフォーカスを持っていたコントロールに戻る。

`toast` tile はレンダーされている間ずっと表示される。`duration` が過ぎると自分で消えるのは [`toast` effect](./lifecycle.md#_7-7-トースト) である。

### 2.3.8 フィードバック

| 要素 | 役割 | 主な props |
|---|---|---|
| `spinner` | スピナー | `size` |
| `progress` | プログレスバー | `value`, `max` |
| `skeleton` | スケルトン | `kind`, `h` |

`spinner` はアニメーションするローディングインジケータをレンダーする（`role="status"` を持つアクセシブルな要素。アニメーションは `prefers-reduced-motion` 下で無効化される）。`size` はトークン `sm` / `md` / `lg` / `xl` のいずれかを取り、指定がなければ周囲のテキストサイズに追従する。

`skeleton` は読み込み中のものの代わりに置く。`kind` は、既定の `"box"`（高さは 60px 以上）、1 行分の `"text"`（高さ 1em）、`"circle"`（直径 40px）のいずれかである。`h` を書くとそれが高さになり、`circle` では幅にもなる。

### 2.3.9 制御要素

| 要素 | 役割 |
|---|---|
| `when(cond, tile)` | cond が true なら tile を表示 |
| `if cond then tA else tB` | 条件分岐 |
| `for x in coll tile` | 反復 |
| `route-outlet` | ネストルートの出力位置 |
| `link(to=..., params=..., query=...)` | ルート遷移リンク（[ルーティング §3.3.1](./routing.md#_3-3-1-link-要素-推奨)） |

### 2.3.10 props の共通仕様

すべての tile は次の共通 props を受ける（ビルトイン）：

| prop | 型 | 何になるか |
|---|---|---|
| `class` | `Text` | class トークン。ランタイム自身が付ける class に**追加**される |
| `style` | レコード、または `Text` をキーとする `Map`。値は `Text` か数値 | インラインスタイル宣言。キーが CSS プロパティ名で、数値は px なので、単位のないプロパティには `Text` を書く（`opacity: "0.5"`。`opacity: 0.5` は `0.5px` と書かれ、ブラウザが捨てる）。略記のあとに適用されるので競合時はこちらが勝つ（最小限の使用を推奨） |
| `aria` | `Map(Text, V)` またはレコード。値は任意の型 | エントリごとに `aria-*` 属性で、値はその `show`。すでに `aria-…` で始まるキーは二重に付けない |
| `key` | 任意の型 | レンダーをまたいだ tile の同一性。props から引き上げられ、属性にはならず、値の `show` として書かれる（[ランタイム §10.3.10](./runtime.md#_10-3-10-安定タイル-identity)）。ソースでは `.show` が [E0204](./errors.md#e0204-effect-id-misuse) になる `EffectId` もそのまま key になるので、ハンドルのリストにも key を付けられる。ただし `show` が空の key（`""` や `EffectId.none`）は tile の描画時に拒否されるので、`EffectId.none` を含むリストにはハンドルで key を付けられない |
| `test-id` | `Text` | `data-kumiki-test` 属性（[テスト §8.8](./testing.md#_8-8-integration-tests-browser-driven)） |
| `id` | `Text` | 要素の `id`。reducer セレクタの `#id` 部分でもある（[§1.6.2](./language.md#_1-6-2-セレクタ)） |
| `role` | `Text` | `role` 属性。tile の種別が前提とする値を上書きする |
| `hidden` | `Bool`、またはブレークポイントごとに `Bool` を 1 つずつ持つブロック | `true` の間、ページに tile を何も表示しない（[スタイル §4.5.1](./style.md#_4-5-1-hiding-a-tile)）。`open` で表示を切り替える `modal`・`drawer`・`popover` には使えない |
| `aria-*` | `aria-label` は `Text`。それ以外は任意の型 | その ARIA 属性で、値はその `show`。`aria` マップを介さず単体で書く形 |
| `data-*` | 任意の型 | その属性で、値はその `show`。`data-kumiki-` で始まる名前はランタイムのもの（[E0244](./errors.md#e0244-reserved-attribute)） |

ARIA の値はタイルのテキストと同じくその `show`（[§2.2.7](#_2-2-7-int-float)）として書かれる。したがって `Bool` の `open` に対する `aria: {expanded: open}` は ARIA が読む `aria-expanded="true"` か `"false"` になり、`Bytes` はその base64 になる。どちらの prop も型に照らして検査しない。ただし `aria-label` は要素の名前であり、あらゆる tile で `Text` を取る（[§2.3.11](#_2-3-11-prop-types)）：型検査器はそれ以外のどの値も受け付け、マップでもレコードでもない `aria`（`Text` や `List` など）は属性を書かない。HTTP の JSON 本文が省いたフィールドのように nullish で届いた値は、どちらの書き方でも属性を書かない。ユーザータイルの呼び出し側では、それでもルートが同じ `aria` キーに与える値を置き換えるので、その属性も書かれない。

`data-*` の値も同じように書かれる。したがって `data-active: pending == op` は `data-active="true"` か `"false"` になり、nullish な値は属性を書かず、user tile の呼び出し側では `data-*` を 1 つずつマージする。これはデータ prop でもあり、reducer は書いたとおりの値を読む：`$el.data-active` は `Bool` である。tile が知らないそれ以外の prop は、`data` という名前のものも含めて `$el` のデータでしかなく（[言語 §1.7.3](./language.md#_1-7-3-event-handler-props)）、属性にはならない。

`class` / `style` は [スタイル §4.1](./style.md#_4-1-方針) が述べる逃げ道である。上記はすべて**どの種別にも**適用され、スタイルの略記（[§4.3.1](./style.md#_4-3-1-shorthand-properties)）とサイズの props（[§4.4.7](./style.md#_4-4-7-sizing)）も同様である——ランタイムはこれらを種別ごとのレンダラの外側で書くため、`image` の `max-w` も `button` の `bg` も届き、ホストが登録した tile（[§10.3.10](./runtime.md#_10-3-10-安定タイル-identity)）にも適用される。

`class`・`test-id`・`id`・`role`・`style` はそれぞれ表が与える型の値を取り、それ以外は [E0201](./errors.md#e0201-type-mismatch) で、[§2.3.11](#_2-3-11-prop-types) がその props を検査するのと同じく、どちらの書き方でもその値の位置で報告する：ランタイムは `class: 7` には class を、`role: true` には role を、`style: 7` には style を書かない。`style` のレコードリテラルやマップリテラルは宣言ごとに判定するので、ブラウザが `true` を捨てる `style: {color: true}` は `true` で報告し、宣言の値として書いた空の `{}` も同じく報告する（`style: {}` そのものは何も宣言せず、受け付ける）。`@colors.surface` のようなトークン参照（[スタイル §4.3](./style.md#_4-3-トークン参照)）は書いたとおりの宣言である。ランタイムはどの種別にもこの 5 つを書くので、user tile の呼び出し側でも、ルートが何を描画するかにかかわらず検査し、`aria-label` も同じである。

その prop を自分で写像する種別はそちらが優先する：`spinner` と `icon` の `size` はタイポグラフィトークンではなくそのものの大きさを選び、`skeleton` の `h` はプレースホルダの高さである。

両方のレンダリング経路がこれらを書く——マウントされた要素が持つものは、配信されたページも持つ。例外は class を介す層（`transition`、状態のブロック（[スタイル §4.7](./style.md#_4-7-状態スタイル-hover-focus-etc)）、`motion`）で、これらは注入 CSS でありハイドレーション後にのみ存在する。

### 2.3.11 props の型 {#_2-3-11-prop-types}

下表の各 prop は表が与える型の値を取り、その型を持ちえない値は [E0201](./errors.md#e0201-type-mismatch) である。builtin 自身の呼び出しに prop を名前付き引数で書いても `{…}` ブロックに書いても、その値の位置で報告する：名前付き引数はどこに書かれても prop である（[言語 §1.7.1](./language.md#_1-7-1-構文)）。user tile に書いた prop は、その tile が描画する要素に届くところで型に照らす（後述）。テキストはそれが綴る値としては読まれない——`"false"` は `Bool` ではなく、`"2"` は数値ではない——うえ、選択肢は `label` と `value` だけで読まれるので、別の型の値は失敗せずに別のものを描画する：`open="false"` は空でないテキストなのでモーダルを開いた状態で描画し、`disabled="true"` は `true` ではないのでボタンを有効のままにし、`level="2"` は数値ではないので `<h1>` になる。

| prop | 型 | 要素 |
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
| `as` | `Text`。[§2.3.1](#_2-3-1-構造要素) が挙げる要素のいずれか | `page`, `region`, `row`, `column`, `stack`, `grid`, `box`, `card`, `panel`, `scroll` |
| `external` | `Bool` | `link` |
| `params`, `query`, `prefetch-args` | `Map(Text, Text)` | `link` |
| `controls`, `autoplay` | `Bool` | `video` |
| `ordered` | `Bool` | `list` |
| `open` | `Bool` | `modal`, `drawer`, `popover`, `details` |
| `value`, `max` | `Float` | `progress` |
| `alt` | `Text` | `image` |

`text` の `bold` と `italic` は `Bool`、またはブレークポイントごとに `Bool` を 1 つずつ持つブロックを取る（[スタイル §4.5](./style.md#_4-5-responsive)）。どの tile の `wrap` も同じである。

次の prop は、決まった語のどれかである `Text` を取る：

<!-- words:start -->
| prop | 要素 | 語 |
|---|---|---|
| `align` | overlay 以外のすべての tile | `start`, `center`, `end`, `stretch`, `baseline` |
| `align` | `overlay` | `center`, `top`, `bottom`, `left`, `right`, `top-left`, `top-right`, `bottom-left`, `bottom-right` |
| `justify` | すべての tile | `start`, `center`, `end`, `between`, `around`, `evenly` |
| `direction` | `scroll` | `vertical`, `horizontal` |
| `orientation` | `divider` | `horizontal`, `vertical` |
| `side` | `drawer` | `left`, `right` |
| `placement` | `tooltip`, `popover` | `top`, `bottom`, `left`, `right` |
| `kind` | `toast` | `info`, `success`, `warn`, `error` |
| `kind` | `skeleton` | `box`, `text`, `circle` |
| `loading` | `image` | `lazy`, `eager` |
<!-- words:end -->

`align` と `justify` は、ブレークポイントごとに 1 つずつ書ける。ただし `overlay` の `align` には書けない。どちらも CSS の `align-items` と `justify-content` の値（`space-between` や `safe center` など）を、書かれたまま渡す。それ以外のテキストは何も起こさず、[W0234](./errors.md#w0234-unknown-prop-value-warning) になる。計算された値は型だけを検査する。

最初の 5 行は [フォーム §5.3](./forms.md#_5-3-入力要素の共通-props) の共通 props を、その行が挙げる各要素について型付けするものであり、`form` の 2 行は [フォーム §5.2.1](./forms.md#_5-2-1-form-props) である。`check` / `switch` の `value` と `radio` の `selected` は、`bind=` なしで書かれたコントロールの選択状態である（[フォーム §5.1.1](./forms.md#_5-1-1-elements-that-support-bind)）。`Float` の prop は、あらゆる `Float` の位置と同じく `Int` も取る（[E0201](./errors.md#e0201-type-mismatch)）。`List({label: Text, value})` は、選択肢が表示する `Text` である `label` と、選んだときに書き込まれる `value` をそれぞれ持つレコードの `List` である。レコードはほかのフィールドを持ってもよく、それらは読まれない。したがって `options=["apple", "pear"]` は各要素で拒否され、`label` か `value` の無い要素や、`label` が `Text` でない要素（`{label: 7, value: "a"}`。数値は `.show` で表示する）も同様に拒否される。`if`・`match`・`let` で書いた値は分岐ごとに、リテラルは要素ごとに判定するので、報告は誤っている分岐や要素の位置に出る。

`aria-label` も `Text` であり、どの tile でも、どちらの書き方でも、user tile の呼び出し側で書いたものも含めてそうである：それが付く要素の名前、つまりスクリーンリーダーが読み上げる名前であり、`--strict-a11y` は `button` と `link` でそれを読む（[E0701](./errors.md#e0701-a11y-button)、[E0703](./errors.md#e0703-a11y-link)）。`alt` は `image` にとってのその名前であり（[E0702](./errors.md#e0702-a11y-image)）、ほかの tile はこれを描画しない。そこに書いた数値やバリアントは、誰も名前として書いていないもので要素を名付けることになり、`image` は `Text` でない `alt` を捨てる。したがって `button(aria-label=42)` も、`size` が union のスロットである `image(src=u) {alt: size}` も、それぞれ値の位置でこのエラーになる。`aria` マップの `label` はほかの ARIA の値と同じく表示され（[§2.3.10](#_2-3-10-props-の共通仕様)）、ここでは検査しない。

user tile の呼び出し側に書いた prop は、その tile がルートで描画する要素にマージされ、ルートが与えるものを置き換える（[言語 §1.7.3](./language.md#_1-7-3-event-handler-props)）。`tile SaveBtn = button(text="Save")` のとき `SaveBtn(disabled="true")` はボタンを有効のままにし、`tile Pic = image(src=u, alt="Logo")` のとき `Pic {alt: size}` は画像の名前を無くすが、それでも E0702 はルートの `alt` で満たされる。そこで `disabled`・`readonly`・`auto-focus`・`required`・`auto-complete`・`novalidate`・`loading`・`level`・`as`・`external`・`alt` と、上の決まった語を取る prop（`side`・`placement` と `toast` の `kind` を除く）は、呼び出し側でも、ルートの要素で持つ型に照らし、そうでなければどちらの書き方でも値の位置でこのエラーになる。ルートとは、`when`・`for`・`if` や `match` の分岐・そこで呼ぶ tile・その代わりに描画される、呼んだ tile の `error-boundary` のフォールバックを通して、その tile がそこに描画しうるもののことである。その tile 自身のフォールバックは、呼び出し側の prop を受け取らない。`disabled` には `button` を描画する分岐が 1 つあれば足りる。ルートは、`button` では `Bool`、`image` では `Text` である `loading` のように、同じ prop に別の型を与える 2 つの種別を描画しうる。そこではどちらの型の値も受け付け、もう一方の型の種別はそれを無視する。ルートが、表がその prop を載せている要素を 1 つも描画しない user tile では、その prop は検査しない。

表のそれ以外の prop は、要素の prop からは読まれない：builtin が自身の呼び出しから読むか、何も読まない。user tile に書いたときは `$el` に届くだけで、描画するものには届かない（[言語 §1.7.3](./language.md#_1-7-3-event-handler-props)）。`check` をルートに持つ `Row {value: t.id}` がそうで、そこでは任意の型のデータであり、検査しない。

builtin が取らない prop は何も描画しない。reducer が `$el` から読まないかぎり [W0222](./errors.md#w0222-unread-prop-warning) になるので、綴りを誤った `disable=true` は、黙ってボタンを有効なままにせず報告される。

この表もほかの節も型を与えない prop は、型に照らして検査しない：`title`・`text`・`summary`、`check` や `radio` の `label`、`fieldset` の `legend` はどの値も `show` と同じく表示し、`rows` や `colspan` のような属性はその値のテキストを取る。

### 2.3.12 イベントが運ぶもの {#_2-3-12-what-an-event-carries}

`ui.*` の reducer は 1 つのレコードを渡され、`$el` も `$event` もそれを読む（[言語 §1.6.5](./language.md#_1-6-5-positional-binding)）。レコードは、イベントが発火した tile のデータ prop（[言語 §1.7.3](./language.md#_1-7-3-event-handler-props)）を、それぞれ書かれた値の型で持ち、さらにイベントが加えるフィールドを持つ：

| イベント | 要素 | 加わるフィールド |
|---|---|---|
| `ui.input` | `input`, `textarea`, `editable` | `value: Text`。いま入っているテキスト |
| `ui.change` | `input`, `textarea` | `value: Text`。input の `type` によらない：`type="number"` も入力されたテキストを渡す |
| `ui.change` | `input(type="file")` | `files: List(File)`。`value` はない |
| `ui.change` | `select` | `value`。選ばれた option 自身の `value` で、型は options が与える |
| `ui.change` | `slider` | `min` と `step` が `Int` か書かれていないとき `value: Int`、それ以外は `value: Float` |
| `ui.change` | `check`, `switch`, `radio` | `checked: Bool` |
| `ui.key` | キーを受け取るすべての要素 | `key: Text`（`"Enter"` のようなキーの名前）と `code: Text`（`"KeyA"` のような物理キー） |
| `ui.click`, `ui.submit`, `ui.hover`, `ui.focus`, `ui.blur` | それを発火するすべての要素 | なし |

イベントが加えるフィールドは、同じ名前のデータ prop を置き換える。prop は描画された要素のものである：tile 自身の body が書いたものに、各呼び出し側が書いたものを重ねる。`tile Row = button(text="x") {todo: "none"}` を `Row {todo: t.id}` として使うとき、`ui.click(Row)` の reducer は `$el.todo` を `t.id` の型として読む。`bind=`・ハンドラ prop・`key`・`style` など、ランタイムが要素に適用する prop はデータではなく、レコードには入らない。

レコードが持たないフィールドの読み取りは [E0108](./errors.md#e0108-undef-member) なので、`$event.vaule` やテキスト入力の `$event.files` は報告される。フィールドを別の型として使うのは [E0201](./errors.md#e0201-type-mismatch) なので、テキスト入力の `n := $event.value` を `Int` の slot に書くと報告される。トリガは、イベントを発火する要素を複数持つ tile を名指すことがあり、tile のハンドラ prop も同じ reducer を名指せる。そのときのフィールドは、それらの要素のすべてが渡すものである。セレクタの `#id` は、その id を持つ要素だけを残す。要素ごとに型の異なるフィールドと、チェッカーが型を推論できない値は、型に照らして検査しない。`type` を計算で決める `input` は `value` と `files` のどちらも渡しうるので、どちらも検査しない。

---

## 2.4 ビルトイン関数 {#_2-4-builtin-functions}

プログラムは `random`、`fmt`、`trace`、`panic`（以下）、または `file-url`（[フォーム §5.10](./forms.md#_5-10-file-upload)）/ `prefers-dark`（[スタイル §4.6.1](./style.md#_4-6-1-os-設定への追従)）という名前の `fn` を宣言してよい。その場合、その名前の呼び出しはその `fn` に届き、`fn` のシグネチャで検査されて `fn` の本体を実行する。ただし reducer の `panic(message)` 文はビルトインのままである（[言語 §1.8.5](./language.md#_1-8-5-calling-from-tile-reducer)）。`now` は予約語であり宣言できない。

### 2.4.1 ID 生成

```
TypeName.fresh()           : T            ; nominal 型の新 ID（UUIDv7）
```

`TypeName` は引数を取らない型である。型引数なしで書かれた型コンストラクタ — `List`、`Map`、`Tuple`、`type Box(T) = …` に対する `Box` — は `fresh` が生成すべき型を指しておらず、`Box.fresh()` は [E0124](./errors.md#e0124-type-constructor-qualifier) になる。先に適用を名付け、その名前で修飾する: `type Tagged(T) = nominal Text` に対して `type OrderId = Tagged(Int)` とし、`OrderId.fresh()` と書く。[§2.4.3](#_2-4-3-型変換) の `parse` と `show` の qualifier についても同じである。

id は uuid の `Text` なので、`TypeName` は `Text` が入る型である：`Text` 自身、またはその上の `nominal` / `where` — `PostId`、標準ライブラリの `Url` / `Email` / `Uuid`。それ以外の `TypeName` — `Int`、`nominal Int`、レコード、ユニオン — は [E0802](./errors.md#e0802-unimplemented-function) になる：数値である uuid は存在せず、こうして生成された `nominal Int` の id はどこへ行っても文字列であり、それを要素とする `Set` はそれを `NaN` として読み戻していた。

この uuid は小文字 16 進で書かれたバージョン 7（[RFC 9562 §5.7](https://www.rfc-editor.org/rfc/rfc9562#section-5.7)）である：先頭 48 ビットはミリ秒単位の Unix 時刻、3 番目のグループはバージョン `7` で始まり、4 番目のグループはバリアント（`8`、`9`、`a`、`b` のいずれか）で始まり、残りはカウンタとランダムビットである。どの uuid とも同じく `uuid` refinement（[言語 §1.3.3](./language.md#_1-3-3-登録済み-refinement-述語)）を通る。実行中の 1 つのアプリが生成した id は、`Text` として（[§2.2.3](#_2-2-3-list-t)）並べ替えると生成した順になる：同じミリ秒に生成した複数の id も、時計が巻き戻った後に生成した id もそうである。この順序を保つため、id が時計のミリ秒を持つのは時計が直前の id のミリ秒を過ぎているときだけであり、そうでなければ直前の id のミリ秒を、少なくとも 2,049 個の id がそれを共有した後はその次のミリ秒を持つ。2 回の実行や 2 つのアプリ — リロードの前後、2 つのタブ、2 台の端末、またはページを描画したサーバーとそれを hydrate するクライアント — の id の間には、それぞれが読んだ時計のほかに順序を決めるものはない。replay される episode は、新たに生成する代わりに記録した id を返す（[ランタイム §10.5.1](./runtime.md#_10-5-1-structure-of-an-episode)）。

### 2.4.2 時刻

```
now                        : Time          ; 現在時刻
```

`Time.now`（[§2.2.8](#_2-2-8-time)）はこの組み込みを型の名前で書いたものであり、`Time.now()` は括弧を書いた同じ呼び出しである。どちらも同じ `Time` で、評価された場所で時計から読まれ、環境読み取りとしても同じである——それを読む reducer は `now` の記録を残し（[ランタイム §10.5.1](./runtime.md#_10-5-1-structure-of-an-episode)）、リプレイはその記録から答える（[§10.5.3](./runtime.md#_10-5-3-replay)）。`now` 自体はキーワードであり、括弧を取らない。qualifier は `Time` そのものである：`now` はあらゆる型名が持つメンバ（[§2.4.1](#_2-4-1-id-生成)・[§2.4.3](#_2-4-3-型変換)）ではないため、`Time` の上に宣言された型（`type Stamp = nominal Time`）では `Stamp.now` は括弧の有無によらず [E0116](./errors.md#e0116-undef-call-undef-variant-undef-qualifier) になる。

### 2.4.3 型変換

```
TypeName.parse(text)       : Option(T)    ; nominal 型の文字列パース
TypeName.show(value)       : Text         ; 値の文字列表現
```

[§2.4.1](#_2-4-1-id-生成) と同じく、`TypeName` は引数を取らない型である。型引数なしで書かれた型コンストラクタは、`parse` でも `show` でも [E0124](./errors.md#e0124-type-constructor-qualifier) になる。

`TypeName.show(value)` は [§2.2](#_2-2-コレクションメソッド) の `.show` メソッドを修飾子付きで書いたものであり、修飾子は捨てられる。`Duration.show(d)` と `d.show` は同じ式であり、同じ `Text` である。これは [`Duration`](#_2-2-9-duration) や [`Bytes`](#_2-2-10-bytes) を含むすべての `TypeName` について成り立つ。これらの他のメンバはコンストラクタだが `show` はそうではなく、コンストラクタとして読んだために `Text` スロットへの代入が [E0201](./errors.md#e0201-type-mismatch) で拒否されていた。`parse` は逆で、その `Option(T)` は修飾子の型そのものである。両者を分けて書いているのはそのためである。

`parse` は書かれた名前ではなく `T` が解決される**基底型**によってテキストを読む。したがって `nominal` は宣言の元になった型と同じようにパースされる。`type Cents = nominal Int` なら `Cents.parse("12")` は `Some(12)` であり、[`Duration`](#_2-2-9-duration) はミリ秒の `nominal Int` なので `Duration.parse("500")` は `Some(500)` である。テキストに読み方がある基底型は次のとおり:

| 基底型 | `Some` の中身 | `None` になるテキスト |
|---|---|---|
| `Int` | 表す数値: 省略可能な `+` / `-` と 10 進数字 | それ以外 — 小数、指数、`0x` / `0b` 接頭辞、前後の空白、空 — または安全な範囲 ±(2^53 − 1)（`Int` がすべての整数を正確に保持し、ほかのどの整数もその整数として読まれない範囲）の外の数値（リテラルも [E0217](./errors.md#e0217-int-literal-precision) で同じ範囲に制限される） |
| `Float` | 表す数値: 省略可能な `+` / `-`、10 進数字、省略可能な `.` と数字、省略可能な `e` / `E` 指数 | それ以外 — `.5`、`1.`、`0x10`、`Infinity`、前後の空白、空 — または有限に収まらない大きさの数値 |
| `Time` | [`Time.parse`](#_2-2-8-time) が読む時刻 | [`Time.parse`](#_2-2-8-time) の文法から外れる、または暦にない日付（`2026-02-30`）を指す — `2026/02/30`、`+002026-08-14`、`2026-08-14T24:00`、前後の空白、空 |
| `Bool` | `"true"` なら `true`、`"false"` なら `false` — `.show` が生成する 2 つの綴り | それ以外 |
| `Text` | テキストそのもの | 空 |
| `Bytes` | `Bytes.from-text` と同じ UTF-8 バイト列 | 空 |

読み方は `Bool` と同じく厳密である: `Int.parse(" 12 ")` や `Int.parse("0x10")` は `Some(12)` / `Some(16)` ではなく `None` になる。空白があり得るならテキストを先に trim する。`Int` と `Float` の読み方は、`text.parse-int` と `text.parse-float`（[§2.2.6](#_2-2-6-text)）が読む読み方でもあり、`Int` や `Float` に bind された `input` がテキストを読む読み方（[フォーム §5.1.1](./forms.md#_5-1-1-elements-that-support-bind)）でもある。

`Bytes` では `parse` は `show` の逆ではない。`b.show` は base64（[§2.2.10](#_2-2-10-bytes)）で、`Bytes.parse` は UTF-8 として読むので、`Bytes.parse(b.show)` が `Some(b)` になることはない。その base64 テキストのバイト列の `Some` であり、`show` が `""` である空の `Bytes` では `None` になる。`Bytes` の `show` の逆は `Bytes.from-base64` であり、`Bytes.from-base64(b.show)` は `b` である。

読んだ値はその後 `T` が持つすべての `where` refinement（[言語 §1.3.3](./language.md#_1-3-3-登録済み-refinement-述語)）に照らされ、どれかを満たさない値は `None` になる: `type Cents = nominal Int where positive` なら `Cents.parse("-5")` は `None` である。したがって `parse` は自身の型が拒否する値を決して生成しない。そのため `Option(T)` を持つ位置に書く読み取りは `T.parse` である：`Option(Cents)` を持つ slot は書き込みのたびに `Some` のペイロードを照らす（[ランタイム §10.3.3](./runtime.md#_10-3-3-batching)）ので、`"-5".parse-int` が読む `Some(-5)` は reducer のバッチ全体を拒否させるが、`Cents.parse` は `None` を答え、書き込みは通る。`U` の持つ refinement を持たない型による読み取りを `Option(U)` に書くと — `Option(Cents)` への `t.parse-int` や `Int.parse(t)` — 書いた位置で [E0242](./errors.md#e0242-parse-skips-refinement) である。

引数は `Text` であり、それ以外は [E0201](./errors.md#e0201-type-mismatch) になる。

それ以外の基底型 — レコード、ユニオン、コンテナ、`File`、`EffectId`、`Decoder`、`Unit`、またはそれらの上の `nominal` — にはテキストの読み方がなく、それに対する `T.parse` は [E0802](./errors.md#e0802-unimplemented-function) になる。型引数なしで書かれた型コンストラクタ（`List`、`type Box(T) = …` に対する `Box`）はそもそも型ではなく、それに対する `T.parse` はこれではなく [E0124](./errors.md#e0124-type-constructor-qualifier) になる。以前は生のテキストを `Some` で包んで返しており、呼び出し自身の型はそれを `T` だと主張していた。

### 2.4.4 乱数

```
random()                   : Float        ; 0 <= x < 1
```

残りの算術は [§2.2.7](#_2-2-7-int-float)、数値のメソッドとして提供する。

`random()` は `now` と同じく環境を読む。`now` と同じく、式が書ける場所ならどこでも呼べる。読むたびに答えが変わるので、括弧は省略できない。

### 2.4.5 文字列フォーマット

```
fmt(template, ...args)     : Text         ; "Hello {0}, you have {1}"
```

**プレースホルダ**は `{`・10進数字1文字以上・`}` である。各プレースホルダは、その番号の引数——`{0}` はテンプレートの次の第1引数——で置き換えられる。描画は `+` と同じ（その `show`、[§2.2.7](#_2-2-7-int-float)：バリアントはタグ、null 相当は空文字、record やコレクションはそのリテラル、`Bytes` はその base64（[§2.2.10](#_2-2-10-bytes)）、それ以外はその文字列表現）で、`fmt("{0}-{1}", "a", "b")` は `"a-b"` になる。同じ番号を繰り返してよく、番号の並び順も自由である：`fmt("{1} {0} {1}", "a", "b")` は `"b a b"` になる。置換はテンプレートを左から右へ1回走査するだけである：置き換えた値の*中*に現れた `{0}` はテキストであり、もう一度埋める対象にはならない。

数字は10進の番号としてまとめて読むので、先頭の 0 は桁としてのみ意味を持つ：`{01}` は番号 1 である。

次の3つは実装任せにせず、ここで決める：

- **引数が届かない番号**——`fmt("{0} {1}", "a")`——は、そのプレースホルダを書かれたまま残す：`"a {1}"`。エラーでもなければ空文字でもない。プレースホルダが引数を追い越したテンプレートは書き間違いであり、*どの番号*が欠けたのかを見せる描画こそが、その間違いを書いた本人の目に触れる場所へそれを置く。
- **どのプレースホルダも指さない引数**——`fmt("{0}", "a", "b")`——は捨てられ、結果は `"a"` になる。結果のどこにも出しようがない——だからこそ下の検査がある：余った引数は、この対の中で痕跡をまったく残さない側である。
- **プレースホルダを開かない `{`** はそのまま出力され、何も閉じない `}` も同じである：`{}`・`{a}`・`{ 0 }`・閉じていない `{01` はいずれもただのテキストになる。`Time.format`（[§2.2.8](#_2-2-8-time)）と同じく**エスケープは無い**：`fmt("{{0}}", "a")` は `"{a}"` である——内側の `{0}` がプレースホルダで、外側の波括弧はテキストだからだ。リテラルの `{0}` を出したいテンプレートは `+` で組み立てる。

前の2つはいずれもプログラムを止めないが、見える場所では黙ってもいない：テンプレートが**リテラル**なら、そのプレースホルダを呼び出しの引数と突き合わせ、どちらの向きの食い違いも [W0214](./errors.md#w0214-fmt-placeholder-argument-mismatch-warning) になる。式であるテンプレートには突き合わせる個数が無いので、実行時に上の規則が答える。

個数の検査（[E0213](./errors.md#e0213-call-arity-mismatch)）は上のシグネチャに対して行われる。必須なのはテンプレートだけである——プレースホルダの無いテンプレートは引数を取らないからだ。テンプレートは `Text` であり、そこに書かれたそれ以外のものは [E0201](./errors.md#e0201-type-mismatch) になる：`n : Int` での `fmt(n, "{0} items")` は、2 つの引数が逆になっている。その後ろの引数は、描画されるだけなので型を問わない。opaque handle は、そこでもテンプレートでも [E0204](./errors.md#e0204-effect-id-misuse) になる。

`+` で `Text` と他型を結合した場合、自動で `show` 相当が呼ばれる（[§2.2.7](#_2-2-7-int-float)）：`"p: " + {name: "ada"}` は `p: {name: "ada"}` である。

### 2.4.6 デバッグ補助

```
trace(label, value)        : T            ; episode log にラベル付きで記録、値はそのまま返す
panic(message)             : never        ; message（Text）を伴って panic する
```

`trace` は**未実装**である。lowering された式から mount の episode logger へ到達する経路が無く、記録するには存在しないランタイム接続点が要る。`check` は `fn trace` を宣言していないプログラムでのこの呼び出しに対して [E0802](./errors.md#e0802-unimplemented-function) を報告し、名前が評価時に未定義グローバルへ落ちることを防ぐ。`panic` は実装済み。

---

## 2.5 標準 capability {#_2-5-standard-capabilities}

`app.caps` で宣言できる capability の標準セット：

| capability | 用途 | 答えるもの |
|---|---|---|
| `http.get`, `http.post`, `http.put`, `http.patch`, `http.delete` | HTTP リクエスト | ランタイム |
| `http.cancel` | 進行中の HTTP リクエストを `EffectId` でキャンセル（[Cancellation](./http.md#_6-4-cancellation) 参照） | ランタイム |
| `storage.read`, `storage.write` | localStorage | ランタイム |
| `session.read`, `session.write` | sessionStorage | ランタイム |
| `indexed.read`, `indexed.write`, `indexed.delete` | IndexedDB | ランタイム |
| `nav.push`, `nav.replace`, `nav.back` | ルート遷移 | ランタイム |
| `clipboard.write` | テキストをクリップボードに置く | ランタイム |
| `geo.read` | デバイスの位置 | ランタイム |
| `notification.show` | ページ内のトーストとダイアログ | ランタイム |
| `log.write` | ログ出力 | ランタイム |
| `analytics.send` | 計測イベント送信 | `app.analytics`。イベントを記録するか（`provider: "console"`）、捨てる（`"noop"`）。無ければホストの provider が必要 |
| `clipboard.read` | クリップボードを読む | ホストの provider が必要 |
| `crypto.random`, `crypto.hash` | 暗号 | ホストの provider が必要 |
| `media.camera`, `media.microphone` | メディアデバイス | ホストの provider が必要 |
| `socket.connect`, `socket.send` | WebSocket | ホストの provider が必要 |

**ホストの provider が必要**な capability には、名前だけがあって実装がない。アプリをマウントするページが [provider](#host-capability-providers) を渡すまで、それに対する呼び出しはすべて `{message: "Capability <name> has no provider"}` で失敗する。`check` はそのような capability を使う effect を警告し（[W0230](./errors.md#w0230-capability-without-provider-warning)）、`smoke` は `.err` reducer が受け取るかどうかによらず、その呼び出しで失敗する。どちらも、名前を `kumiki.caps.json`（下記）に載せれば止まる。載せることは、ホストがそれを持つと述べることである。

標準でも登録済みでもない capability を `app.caps` に書くとコンパイルエラー（[E0302](./errors.md#e0302-unknown-capability)）。

#### カスタム capability の登録（`kumiki.caps.json`）

プロジェクトは **`kumiki.caps.json`** マニフェストを置くことで、受理される集合を拡張できる：

```json
{
  "capabilities": [
    { "name": "telemetry.track", "description": "..." }
  ]
}
```

各エントリは `group.action` 形式（小文字・ドット区切り）の capability 名で、裸の文字列でも `description` を持つオブジェクトでもよい。登録された名前は `app.caps` で受理され、それに紐づく effect（`effect track cap=telemetry.track …`）は emit 可能になり、capability 境界で dispatch される — 標準 effect と全く同様に scenario でモックできる。ホストの provider が必要な標準 capability も、ホストがそれを渡すと述べるために同じように載せる。ランタイムが答える標準 capability は載せてはならない。

**マニフェストを探す場所。** マニフェストは*プロジェクト*に対して capability を登録するものなので、`.kumiki` ファイルのあるディレクトリ、または[プログラムのディレクトリ](./language.md#_1-1-2-the-files-of-a-program)自身から 1 階層ずつ上へ、プロジェクトルート（最も近い `package.json` を持つディレクトリ。無ければファイルシステムのルート）まで含めて探索する。この上限はどのツールでも同じで、ホスト側のプロジェクトルート（Vite の `root`。`kumiki dev` では `.kumiki` ファイル自身のディレクトリ）で狭められることはない — 1 つのファイルは、どのツールが読んでも 1 つのマニフェストに解決されなければならない。読まれるのは**最も近い**マニフェスト 1 つだけで、それより上は参照しない。探索経路上に存在するが壊れているマニフェストは、そのファイル名を挙げたエラーになる — 黙って上のマニフェストへ落ちることはない。それでも `app.caps` の名前が未登録なら [E0302](./errors.md#e0302-unknown-capability) が報告され、そのメッセージが読まれたマニフェスト、または探索したディレクトリを示す。プロジェクトに属さないファイルが、`package.json` で結び付いていない上のマニフェストからケイパビリティを受け取っているときは、プログラムが通っても [W0225](./errors.md#w0225-manifest-outside-project-warning) がそのマニフェストを名指す。

これは **capability 境界の登録、すなわち宣言的マニフェストであって、新しい構文や任意コードではない** — Kumiki の非ゴール「マクロ/DSL 拡張をしない」と整合する。動く例：[91-custom-capability](https://github.com/kumikijs/Kumiki/blob/main/packages/examples/features/91-custom-capability.kumiki)（+ その `kumiki.caps.json`）。

#### 実装を与える（ホストの provider） {#supplying-the-implementation-host-capability-providers}

カスタム capability に**組み込みの実装はない** — マニフェストは名前を*宣言できる*ようにするだけである。アプリをマウントするホストが、`mount` のオプションで capability 境界に実装を与える：

```ts
import { mount } from "@kumikijs/runtime";
import { stripe } from "./stripe.ts"; // npm のライブラリはここ、ホスト側に置く

mount(App, root, {
  providers: {
    // capability 名をキーとし、（map-request を経た）effect の入力を受け取る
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

`types: true` を与えた Vite プラグインは、これらの provider の[型をプログラムから生成する](./runtime.md#_10-8-1-vite-plugin-kumikijs-vite)。provider は入力のほかに、マウントの capability と、リクエストが取り消されるか、置き換えられるか、dispose で置き去りにされたときに中断する `AbortSignal` を渡される。サーバレンダリングが渡すものは中断しない。返すのは `EffectResult`（`{kind:"ok"|"err", value}`）で、同期でも非同期でもよい。投げられたエラーは `err` に正規化され、`undefined` を含むそれ以外の戻り値も同じである（capability ごとにどの err 値になるかは下に述べる）。これが **Kumiki が外のエコシステムを受け入れる継ぎ目**である：任意の JS と npm ライブラリは provider の中に閉じ込められ、型を持ち、モックでき、episode に記録される境界の向こうに置かれるので、言語のコアに FFI は要らない。provider の登録がないカスタム capability の effect が発火すると、`err {message: "Capability <name> has no provider"}` に解決する。`kumiki run` の scenario では、台本に書いた effect の結果が provider に優先する（ランナーは同じ境界でモックする）ので、テストは外部に依存しない。

コンパイルされたバンドルは `#root` に自動でマウントする。バンドルを埋め込むホストは、モジュールを読み込む前に `globalThis.__kumikiProviders` へ代入することで provider を登録できる。

#### クリップボードと位置

```kumiki fragment
effect copy   cap=clipboard.write
              in=Text
              out=Result(Unit, {message: Text})

effect locate cap=geo.read
              in=Unit
              out=Result({latitude: Float, longitude: Float, accuracy: Float}, {message: Text})
              map-request={high-accuracy: true, timeout: Duration.s(10), max-age: Duration.m(1)}
```

`clipboard.write` はコピーする `Text` を取る。effect の入力か、`map-request` が作るものである。`geo.read` はレコードを取り、どのフィールドも省略できる。`map-request` のない `in=Unit` は、すべてを省略したものである：

| フィールド | 型 | 省略したとき |
|---|---|---|
| `high-accuracy` | `Bool` | `false`：いちばん早く分かる位置 |
| `timeout` | `Duration` | デバイスが答えるまで待つ |
| `max-age` | `Duration` | `Duration.ms(0)`：ブラウザが覚えている位置は使わない |

答えは度で表した緯度と経度と、それがどれだけずれうるかをメートルで表した `accuracy` である。別の答えを宣言した `out=` は [E0310](./errors.md#e0310-wrong-answer-type)、`{message: Text}` でないエラーを宣言した `out=` は [E0311](./errors.md#e0311-err-type-not-message) になる。`message` は次のどれかなので、プログラムはそれを比べられる：

| `message` | いつ | `retry=` の再試行 |
|---|---|---|
| `"permission denied"` | 訪問者が、またはブラウザ自身が拒んだ | しない |
| `"unavailable"` | ページにクリップボードや位置情報がない。またはデバイスが位置を特定できなかった | 位置を特定できなかったときだけ |
| `"timeout"` | `geo.read` が `timeout` のうちに位置を得られなかった | する |
| `"aborted"` | `geo.read` がキャンセルされたか、新しい emit に置き換えられた（[Cancellation](./http.md#_6-4-cancellation)） | しない |

クリップボードのそれ以外の失敗は、ブラウザ自身のテキストになる。どちらも、HTTPS か `localhost` で配信したページでだけ動く。クリック、タップ、キー入力をきっかけとしない effect がクリップボードに書くことを、ブラウザは拒むことがある。サーバーパス（[SSR](./runtime.md#_10-6-1-ssr)）はどちらも実行せず、ページに任せる。そのためにページには入力の全体が配信され、`map-request` がリクエストに入れなかったものも含まれる。訪問者に読まれてはならないものを入力に書いてはならない。どこからも読まれないフィールドがあれば、`check` が警告する（[W0231](./errors.md#w0231-unread-input-served-warning)）。動く例：[89-copy-a-text](https://github.com/kumikijs/Kumiki/blob/main/packages/examples/features/89-copy-a-text.kumiki)、[90-where-the-device-is](https://github.com/kumikijs/Kumiki/blob/main/packages/examples/features/90-where-the-device-is.kumiki)。

#### `nav.*`・`log.write`・`notification.show` に対するプログラム自身の effect

標準 effect（[§2.6](#_2-6-標準-effect)）は `policy` も `retry` も `map-request` も取らない。それらが欲しいプログラムは、同じ capability に対する自身の effect を、自身の名前で宣言する。ランタイムは標準 effect と同じようにそれに答える：

```kumiki fragment
effect showResults cap=nav.replace
                   in=Text
                   out=Result(Unit, {message: Text})
                   policy=debounce(200ms)
                   map-request={path: "/search", query: {"q": $1}}
```

| capability | 同じ答え方をするもの | リクエスト |
|---|---|---|
| `nav.push` | `navigate` | `{path: Text}`。`params`・`query`・`external` も書ける |
| `nav.replace` | `navigate-replace` | 同上 |
| `nav.back` | `navigate-back` | 読まれない |
| `log.write` | `log` | 任意の値。そのまま出力する |
| `notification.show` | `toast` | `{kind: Text, text: Text}`。`duration: Option(Duration)` も書ける |

どれも `Unit` を答える。拒まれた `nav.push` と `nav.replace` は、`navigate` と同じく `{message: Text}` で失敗する。リクエストは上のフィールドと照合され（[E0215](./errors.md#e0215-unknown-record-field)、[E0309](./errors.md#e0309-incomplete-request)）、`path` の中の `{name}` は `params` と照合される（[W0223](./errors.md#w0223-unfilled-path-param-warning)）。`confirm` に当たる effect はない。`confirm` が名指す reducer がその答えだからである。サーバーの描画がページに任せたものは、前の節のものと同じく、入力の全体とともに配信される（[W0231](./errors.md#w0231-unread-input-served-warning)）。動く例：[navigation-with-a-policy](https://github.com/kumikijs/Kumiki/blob/main/packages/examples/regressions/navigation-with-a-policy.kumiki)、[only-what-the-page-reads](https://github.com/kumikijs/Kumiki/blob/main/packages/examples/regressions/only-what-the-page-reads.kumiki)。

#### 実装の供給（ホストの provider） {#host-capability-providers}

カスタム capability と、ホストの provider が必要な標準 capability には、組み込みの実装がない。アプリをマウントするホストが、`mount` の `providers` に capability 名をキーとして実装を渡す。provider は effect のリクエスト（`map-request` 適用済み）を受け取り、`{kind: "ok" | "err", value}` を同期または非同期に返す。

**標準 capability の上書き。** ホストの provider は*標準* capability（`http.*`、`storage.*`、`nav.*`、`notification.show`、`log.write` など）にも登録でき、capability に結び付いた effect は、標準のものも宣言されたものも、`confirm` を除いてすべて組み込み実装より先に `caps.provider(cap)` を参照する。これによりホストは Kumiki のソースを変えずに、HTTP トランスポートの差し替え、認証ヘッダの注入、フレームワークのルーターの接続、トースト UI の置き換えができる。`confirm` は常にランタイム自身のダイアログを描画する（[§2.6.5](#_2-6-5-confirm)）。その答えは `onYes` または `onNo` の reducer を dispatch することで、leave ガードの下ではさらにガードが保留している遷移を確定することで届けられるが（[ルーティング §3.5.2](./routing.md#_3-5-2-leave-ガード)）、`EffectResult`（`{kind:"ok"|"err", value}`）を返す provider にはそのどちらもできない。したがって `notification.show` の provider が置き換えるのは `toast` だけである。provider は effect のリクエスト（`map-request` 適用済み）を受け取り、登録が無ければ組み込みの動作がそのまま走る。`http.*` の provider は `url`・`params`・`query` をプログラムが書いたまま受け取る。`@kumikijs/runtime` の `requestUrl(request, base)` は、それらが `base` の下で作る 1 つの URL を、組み込みのハンドラと同じエンコードで返し、そのハンドラが拒否するリクエストでは throw する（[HTTP §6.1.2](./http.md#_6-1-2-standard-effect)）。

**標準 capability の provider が返す err 値。** storage / session / indexed capability の provider は、組み込みハンドラと同じく、それらの effect が宣言する `Text` を err 値として返す。それ以外の err 値を返した場合も例外を投げた場合も、両者に共通の読み方で `Text` として配送される：`Error` は `Name: message`、`Text` の `message` フィールドを持つレコードはそのフィールド、それ以外はその JSON テキスト（`undefined` のように JSON が無いときは `String` 形）になる。`{kind, value}` でない結果は err になり、その `Text` は、HTTP やカスタムの effect でそうした結果の `{message}` が持つのと同じメッセージ（下記）になる。

**`.err` reducer が受け取る値。** storage / session / indexed の effect は、`out=Result(T, Text)` が宣言する `Text`、つまり失敗のメッセージで失敗する（[ストレージ Effect](./http.md#_6-7-storage-effects)）。HTTP effect は `out=` が宣言する `HttpError` レコードで失敗する（[HTTP 共通](./http.md#_6-1-http-共通)）。`nav.push`・`nav.replace`・`clipboard.write`・`geo.read` は `{message: Text}` で失敗し、それらに対するプログラム自身の effect はそれを宣言する（[E0311](./errors.md#e0311-err-type-not-message)）。カスタム capability の err 値はその provider が返す err の `value` であり、provider が未登録なら `{message: "Capability <name> has no provider"}` になる。ホストの provider が必要な標準 capability でも同じで、`retry=` はそれを再試行しない。HTTP やカスタムの effect で invoke が例外を投げた場合（`map-request` が panic した、provider が throw した）は、投げられた値のテキストを持つ `{message: Text}` として配送される。provider の答えが `{kind, value}` でない場合（`undefined` を含む）も同じで、`retry=` はそれを再試行しない。その `message` は `Error: effect "<name>" (<cap>) resolved to <答え>, not {kind, value}` になる。`kumiki run` の scenario が台本に書いた結果も同じように読まれるので、provider ではなく effect を名指す。答えが `Error` なら `Name: message` と書かれる。それ以外はその JSON テキストで書かれ、JSON が無いとき（`undefined`、`Symbol`、関数）や JSON に書けないとき（循環、`BigInt`）は `String` 形、`String` も書けないときは `[object Object]` のような `Object.prototype.toString` のタグになる。こうして書かれたテキストが 200 文字を超えるときは、先頭の 200 文字に `…` を続けたものになる。`retry` の試行間の待機中にキャンセルされたカスタム effect も、同じ形の `{message: "aborted"}` として配送される（[HTTP §6.5](./http.md#_6-5-リトライ)）。動く例：[provider-result-checked](https://github.com/kumikijs/Kumiki/blob/main/packages/examples/regressions/provider-result-checked.kumiki)。

**未処理の effect エラーは surface され、決して silent にならない。** `err` に解決した effect は、対応するすべての `.err` reducer へ配送される。エラーを受け取る reducer が**一つもない**場合（その effect に配線された `.err` reducer も、`HttpError` で失敗すると宣言した effect なら、エラーの status に対して `app.http` が名指す reducer（`on-401` / `on-403` / `on-5xx`、[認証](./http.md#_6-3-認証)）もない場合）、捨てられたエラーは `console.error`（`[kumiki] effect "<name>" returned an error with no .err reducer: …`）で報告され、検証 tier（`console.error` を捕捉する `smoke` / `runScenario`）が検知する — live panic モデル（[エラー処理](./lifecycle.md#_7-2-error-handling)）と整合する。これらの reducer はどれも、本体が何をしてもそのエラーを受け取る：panic した reducer はその panic として、refinement にバッチを拒否された reducer はその拒否として報告され、捨てられたエラーとしても報告されることはない。ホストの episode logger がリクエストの `effect-end` を記録するときに throw した `err` は、どの reducer にも届かず、捨てられたエラーとしても報告されない：代わりに logger の throw が、アプリのエラーとして報告される（[結果の配送](./runtime.md#_10-4-5-delivery-of-results)）。サーバーパス（[SSR](./runtime.md#_10-6-1-ssr)）もこれらの reducer をマウントと同じく数える。失敗した capability が no-op に見えてはならない：storage 利用不可ケース（opaque-origin サンドボックス、プライベートモード）がまさにこれで、`storage.read` / `storage.write` は `err` を返し、`.ok` だけを扱うアプリは黙って何もしないことになる。よってデフォルト契約は **`err` + surface された報告**であり、プログラムは `.err` reducer（空でもよい）を配線してエラーを処理（または意図的に無視）することを選ぶ。in-memory storage フォールバックはデフォルト挙動では**ない**（契約を覆い隠すため）；欲しいホストは `storage.*` provider で明示的に供給する。

**1 つのリクエストに結果は 1 つ。** 各リクエストが配送する結果は 1 つなので、`.ok` を受け取ったリクエストに対して `.err` reducer が実行されることはない。その `.ok` を配送している最中に、それが実行する reducer の本体の外で起きた throw はアプリのエラーであり、`.err` reducer ではなく `category: "effect"` の `app.error` に届く（[runtime.md §10.4.5](./runtime.md#_10-4-5-delivery-of-results)）。

---

## 2.6 標準 effect

ランタイム自身が宣言する effect。併記した capability が `app.caps` にあれば使える。それ以外の capability には、プログラムが自身の effect を宣言する。

逆向きも検査される：これらを capability 無しで emit すると [E0301](./errors.md#e0301-missing-capability) になる。これらには `cap=` を読み取る `effect` 宣言が無い — ランタイム自身が登録するものだからである — ので、要求元は各 effect が登録されているケイパビリティであり、以下の各 effect に併記してある。この節はその全件であり、コンパイラが保持している一覧そのものである。

各 effect に併記した `in=` も、宣言された effect のものと同じように照合される：`emit` は引数を 1 つ渡す（`in=` が `Unit` なら渡さない —— [E0213](./errors.md#e0213-call-arity-mismatch)）、そして引数は `in=` と照合される（[E0202](./errors.md#e0202-emit-arg-type-mismatch)）—— `emit navigate("/about")` はレコードを取る位置への `Text` である。レコードの引数は、型が `Option(T)` のフィールドを省略してよく、その場合 effect はそれを `None` として扱う（`toast({kind: "info", text: "Saved"})`）。この節またはこの節が指す先で既定値が与えられているフィールドも省略してよい：`navigate` と `navigate-replace` の `params` と `query` は `{}`（[ルーティング §3.7](./routing.md#_3-7-query-parameters)）、`external` は `false`（[ルーティング §3.3.2](./routing.md#_3-3-2-effect-として書く)）、`confirm` の `message` は `""` で、メッセージは表示されない。それ以外のフィールドは必須であり、省略すると [E0214](./errors.md#e0214-missing-record-field) になる（`toast({kind: "info"})` など）。`in=` に無いフィールドは [E0215](./errors.md#e0215-unknown-record-field) である。

引数が何を省略しているかは、書かれた場所で読まれる：`if` や `match` の各分岐と `let` の本体は、それぞれ自分が省略したフィールドで判定され、既定値のあるフィールドを型として持たないレコード型の値（`slot target : {path: Text}` に対する `emit navigate(target)`）は、同じ形のリテラルと同様に通る。effect 呼び出しが書かれるどの位置でも引数は同じように照合される —— `emit`、`app.init` の要素、テストの `expect.effects` の引数（[テスト §8.2](./testing.md#_8-2-reducer-テスト)）。

省略したフィールドは、reducer が入力を読むところでも既定値を持つ：`emit toast({kind: "info", text: "Saved"})` のあと、`on=toast.ok(_, $in)` での `$in.duration` は `None` である。その入力を `given.event` の `key` として書くテストも、同じフィールドを省略してよい。

これらの省略は標準 effect だけのものである。宣言された effect の `in=` レコードは、`Option(T)` のものも含めて全フィールドを要求する —— 他のレコードリテラルと同じである。

**それぞれが渡すもの。** 標準 effect は `Unit` を返す：`on=log.ok($r, _)` は `$r : Unit` を束縛するので、`Text` の slot への `s := $r` は [E0201](./errors.md#e0201-type-mismatch) である。失敗したときは、どの標準 effect も `{message: Text}` を渡す：`on=navigate.err($e, _)` は、移動が拒まれた理由を `$e.message` で読む。標準 effect に代わって答えるホストの provider は、同じ 2 つを渡さなければならない。どちらの 2 つ目の束縛も入力であり、下の `in=` が与える型を持つ。そこにある `ReducerRef` は reducer の名前、つまり `Text` として読まれる。テストの mock も同じ型と照合される（[テスト §8.5](./testing.md#_8-5-effect-mock)）。動く例：[standard-effect-binds](https://github.com/kumikijs/Kumiki/blob/main/packages/examples/regressions/standard-effect-binds.kumiki)。

以下の名前はランタイムのものである。ランタイムはアプリのマウント時に各標準 effect をそれ自身の名前で登録し、プログラムがその名前でコンパイルしたものを上書きする。そのためプログラムはこれらの名前で `effect` を宣言できない（[E0234](./errors.md#e0234-reserved-effect-name)）。プログラム自身の effect には別の名前を付け、標準 effect はそれ自身の名前で emit する。

→ 詳細仕様は [HTTP / Storage](./http.md)。

### 2.6.1 ナビゲーション

```kumiki fragment
effect navigate    cap=nav.push     in={path: Text, params: Map(Text, Text), query: Map(Text, Text), external: Bool}  out=Unit
effect navigate-replace cap=nav.replace in={path: Text, params: Map(Text, Text), query: Map(Text, Text), external: Bool} out=Unit
effect navigate-back   cap=nav.back  in=Unit  out=Unit
```

### 2.6.2 トースト

ランタイムが描画するバナーは `data-kumiki-toast`（テストが選択に使うマーカ）と `data-level` を持つ。その閉じるボタンは `data-kumiki-toast-dismiss` を持ち、同時に画面にあるバナーは 1 つの要素 `data-kumiki-toast-stack` に収まる（[ライフサイクル §7.7](./lifecycle.md#_7-7-トースト)）。

```kumiki fragment
effect toast       cap=notification.show
                   in={kind: Text, text: Text, duration: Option(Duration)}
                   out=Unit
```

### 2.6.3 ログ

```kumiki fragment
effect log         cap=log.write    in={level: Text, message: Text, data: Map(Text, Text)}  out=Unit
```

### 2.6.4 スクロール

```kumiki snippet
effect scroll-to   in={x: Int, y: Int}  out=Unit
```

ケイパビリティを要求しない唯一の標準 effect。ユーザーが既に見ているページのビューポートを動かすだけで、その外側には何も届かないからである。→ [ルーティング §3.9](./routing.md#_3-9-スクロール復元)。

### 2.6.5 確認ダイアログ {#_2-6-5-confirm}

ランタイムが描画するダイアログは `data-kumiki-confirm`（テストが選択に使うマーカ）を持ち、その Yes と No のボタンは `data-kumiki-confirm-action` に `yes` と `no` を持つ。

```kumiki fragment
effect confirm     cap=notification.show  in={title: Text, message: Text, onYes: ReducerRef, onNo: ReducerRef}  out=Unit
```

`ReducerRef` は reducer の名前をそのまま書いたもの（`onYes: doDelete`）で、ランタイムが名前で dispatch する。呼び出しを書く場所が `emit`、`app.init` の要素、`expect.effects` の引数のどれであっても、またレコードが `if`・`match`・`let … in` の分岐に書かれていても、reducer の名前として読むので、同名の slot を指すことはない。プログラムが書ける型ではなく、この `in=` にだけ現れる。reducer の名前でない裸の名前は [E0103](./errors.md#e0103-undef-ref-undef-slot)、それ以外の値は [E0202](./errors.md#e0202-emit-arg-type-mismatch) である。

ネイティブの `confirm` ではなくモーダルダイアログの tile として描画され、答えは戻り値ではなく reducer に届く。ダイアログは常にランタイム自身のものである。`notification.show` のホスト provider が置き換えるのはトーストであり、`confirm` には届かない（[§2.5](#_2-5-standard-capabilities)）。→ [ライフサイクル §7.6](./lifecycle.md#_7-6-confirmation-dialogs)。

---

## 2.7 数値・通貨など、よく欲しがる型は意図的に未提供

`Money`, `Percent`, `Decimal` などはアプリ側で `nominal` を使って定義する。Kumiki は意見を持たない。

```kumiki fragment
type Cents = nominal Int where positive
type Yen   = nominal Int where positive
```
