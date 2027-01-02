# 言語コア仕様

Kumiki プログラムを構成する 7 種類の定義と、それらが共有する式・文・パターン。まず [§1.1](#_1-1-プログラムの全体構造) でプログラム全体の形を掴み、あとは今から書く層を読めばよい。

## 1.1 プログラムの全体構造

Kumiki プログラムは **7 種類の定義の集合**である。定義がどのファイルにあるかは、プログラムにとって何の意味も持たない（[§1.1.2](#_1-1-2-the-files-of-a-program)）。2 つの定義を区別するのは、層と名前である：

```
(layer, name, body)
```

プログラムはこのテキストである。`kumiki view` は修飾名 `<layer>.<name>` を受け取ってその定義を出力し、`kumiki view --hash` は定義が述べる内容の hash を出力する。hash は rename で変わらない（[AI 編集](./ai-edit.md)）。

```
program     ::= definition*
definition  ::= type-def | slot-def | effect-def | reducer-def | tile-def | fn-def | app-def
```

定義は順不同で前方参照可能。コンパイラがトポロジカルソートを行う。

### 1.1.1 レイヤ一覧 {#_1-1-1-list-of-layers}

| レイヤ | 役割 | 純粋性 |
|---|---|---|
| `type` | 型・スキーマ | 純粋 |
| `slot` | 名前付きグローバル状態 | 純粋初期値 |
| `effect` | 副作用を表す純粋なレコード値 | 純粋（実行は別） |
| `reducer` | message → slot 変更 + effect emit | 純粋（slot 集合上で） |
| `tile` | slot → UI ツリーの純粋投影 | 純粋 |
| `fn` | 補助の純粋関数 | 純粋 |
| `app` | アプリのエントリ | 宣言 |

この 7 つが**ロジック/データ/UI のコア** — 振る舞いを表現するために学ぶべきもの。Kumiki にはこれに加えて、そのコアを膨らませずに傍らに在る**補助的な表示用・メタ定義**がある：`theme`（[デザイントークン](./style.md#_4-2-design-tokens)）、`motion`（[motion 定義](./style.md#_4-9-1-the-motion-definition)）、`test`（[テスト](./testing.md)）。いずれも実在のトップレベル定義だが 7 レイヤーには数えない。上の生成文法 EBNF はコアのみを列挙する。

### 1.1.2 プログラムのファイル {#_1-1-2-the-files-of-a-program}

プログラムは 1 つの `.kumiki` ファイルに書くか、複数のファイルに分けて書く。複数のファイルとは、**名前が `.kumiki` で終わるディレクトリ**のことである。その中にある `.kumiki` ファイルは、深さを問わずすべてプログラムに含まれる。

ただし、ファイル名か、そのディレクトリの中で途中にあるディレクトリの名前が `.` で始まるものは含まれない。エディタや OS は、ロックやバックアップのファイルにそのような名前を付けるからである。シンボリックリンクは、リンク先のファイルやディレクトリとして扱う。リンク先が無いものは含まれない。

```
app.kumiki/
├── app.kumiki
├── theme.kumiki
└── tasks/
    ├── task.kumiki
    └── filter.kumiki
```

ファイルはモジュールではない。全ファイルを合わせたものが 1 つの定義の集合で、1 ファイルに書いたのと同じ扱いになる：

- **ネームスペースは 1 つ。** 定義はどのファイルからも名前で見える。import も export も書かない。定義を別のファイルへ移しても、その定義への参照もハッシュも変わらない。
- **特別なファイルはない。** `app` はどのファイルにあってもよい。ファイル名とディレクトリ名は、コンパイラにとって何も意味しない。定義をどう分けるかは書き手が決める。
- **定義は 1 つのファイルの中で完結する。** 定義・文字列・コメントが次のファイルへ続くことはない。
- **名前の宣言は、全ファイルを通して 1 度だけ。** 同じ層で同じ名前の 2 つ目の定義は [E0007](./errors.md#e0007-duplicate-definition)、2 つ目の `app` は [E0004](./errors.md#e0004-duplicate-app) である。どちらも後のほうの位置に報告され、メッセージは最初の定義の位置を示す。
- **ファイルはパスの順に読まれる。** 順序は UTF-16 コードユニットの比較で決まる。同じトリガを持つ 2 つの reducer（[§1.6.4](#_1-6-4-不変条件)）のように定義順が結果に現れるところでは、これが定義順になる。

診断の位置は、ディレクトリからのパスで書いたファイルと、そのファイルの中での行と列で示す：`tasks/task.kumiki:3:5`。

`.kumiki` ファイルを取るものは、代わりにこのディレクトリも取る。CLI の verb、MCP ツールの `path`（[AI 編集 §9.10](./ai-edit.md#_9-10-filesystem-compatibility-layer)）、Vite プラグインを通した `import`（[ランタイム §10.8.1](./runtime.md#_10-8-1-vite-plugin-kumikijs-vite)）がそうである。プログラムに付随するファイルは、ファイルの隣に置くのと同じようにディレクトリの隣に置く（`app.kumiki` の隣に `app.scenario.json`）。[`episode-test`](./testing.md#_8-6-episode-replay) の `load` のようにプログラム自身が書くパスは、ディレクトリを基準にする。

名前が `.kumiki` で終わらないディレクトリはプログラムではない。パスを打ち間違えたときに、その下にたまたまある `.kumiki` ファイルをプログラムとして読まず、拒否するためである。

コンパイラはプログラムを 1 つのテキストとして受け取る。複数のファイルのテキストは `@kumikijs/compiler` の `joinFiles` が作り、パスにあるプログラムは `@kumikijs/compiler/node` の `readProgram` が読む。1 ファイルのプログラムのテキストは、そのファイルのテキストである。

---

## 1.2 字句

```
identifier  ::= [a-zA-Z][a-zA-Z0-9_-]*           ; 最大 32 文字、最長一致
qname       ::= identifier ('.' identifier)*     ; ドット区切り完全名
cap-name    ::= identifier ('.' cap-segment)*    ; ケイパビリティ。そのセグメントはこの言語の中の何も指さない
cap-segment ::= identifier | keyword             ; ゆえに `telemetry.out` は構文エラーではない
literal     ::= number | string | bool | unit
number      ::= int | float
int         ::= '-'? [0-9]+
float       ::= '-'? [0-9]+ '.' [0-9]+           ; 小数点以下の数字は必須
string      ::= '"' (escape | non-quote-char)* '"'
escape      ::= '\\' ('n' | 't' | 'r' | '"' | '\\' | 'u{' hex+ '}')
bool        ::= 'true' | 'false'
unit        ::= '()'
tuple       ::= '(' expr ',' expr (',' expr)* ')'  ; Tuple が型を付ける値
comment     ::= '#' until-eol                    ; 1 行コメントのみ
```

**数値リテラルが `Int` か `Float` かは、書き方で決まる。** `int` は `Int`、`float` は `Float` であり、JavaScript がそれをどの数として読むかには依らない。`1.0` は `Float` であり、`1` と読まれる `0.99999999999999999` も `Float` である。定義が式の外で整数をとる場所でも同じである: effect の `retry=` の回数、`300ms` のような `duration` の数（`retry=` の待ち時間、`debounce` / `throttle` の間隔、`timer` の間隔）、`property-test` の `count`、`motion` の `duration` と `iteration`、`len-lt` などの refinement がとる長さはいずれも `int` であり、そこに `1.0` を書くと `0.5` と同じエラーになる。

**カンマ区切りのリストは、どの括弧のものでも最後の要素の後ろにカンマを置ける**：引数・束縛・レコードと Map のリテラル・型・props ブロック・テーマ・`caps`・`routes`・`init`。文法ではこれらを `item (',' item)*` と書き、そのカンマは省いている。`[1,,2]` や `[,]` のように前に要素がないカンマはパースエラーであり、`(1,)` も、タプルは 2 つ以上の値を持つためパースエラーである。

**`-` は識別子の文字でも引き算でもあり、最長一致で決める。** `page-size` / `base-url` / `on-401` / `count-1` はそれぞれ 1 つの名前であり、名前とリテラルの引き算を `count - 1` と書くのはそのためである。

::: details `count-1` の書き分けと、解決しなかった場合
`-` の直後に識別子文字があれば名前が続き、なければそこで名前が終わる。`count- 1` も引き算になる（`-` の続く先が無い）。`count -1` が引き算になる理由は別で、空白が `-` に到達する前に名前を終わらせているからである。どこにも解決されない `count-1` は [E0103](./errors.md#e0103-undef-ref-undef-slot) であり、その旨がメッセージに出る。
:::

**式は大文字で始まる名前を variant として読むので、値の名前は小文字で始める。** 式が値を読むときに使う名前のすべてがそうである：`slot`、`fn` とその引数、`let`、`for` の変数、`for-all` の名前、そしてパターンとエフェクトのトリガの束縛。`fn f(A: Int) -> S = A` の本体は variant `A` であって渡された値ではないので、この引数は書かれた位置で [E0130](./errors.md#e0130-capitalised-bind) になる。tile・reducer・effect・型は、それしか書けない位置で名指すので、大文字でも小文字でもよい。

**負のリテラルの `-` は数字に接する。** `-1` と `-40.0` はリテラルである。文法がリテラルだけを取る位置 —— refinement の引数、duration、retry の回数と係数、`theme` / `motion` の値、property-test の `count` —— では `- 1` は `-` の位置でパースエラーになり、そのメッセージが書くべきリテラルを示す。式の中の `- 1` は `1` に単項 `-` を適用したもので、`-1` である。リテラルは 1 つのオペランドなので、メンバは負の数から読む。`-5.abs` は `5` であり、`-x.abs` は `x` の `.abs` の符号を反転したものである（[§1.2.1](#_1-2-1-演算子)）。

**両側のどちらかに空白がある `#` は常にコメントを開始する。** セレクタ演算子（[§1.6.1](#_1-6-1-構文)）になるのは `SaveBtn#new` の形だけである。

::: details 正確な条件と、`#` がコメントのままになる場所
セレクタ演算子になるのは、直前の文字が値を終える文字（識別子文字、または閉じる `)` / `]` / `}`）であり、**かつ**直後の文字が識別子を開始する場合だけである。行頭の `#TODO` や `= 0# how many` を含むそれ以外では行末までがコメントになる。したがって `#id` の断片は英字または `_` で始まる — `tile-ref` が元から要求していたとおりである。
:::

::: details 位置情報 — 行終端・UTF-16 の列・BOM
行の終端は `\n` または `\r\n` であり、単独の `\r` は行内の空白である。列は UTF-16 コードユニットを数えるので、サロゲートペアの文字は列を 2 進める — Language Server Protocol と同じ規約であり、Kumiki の位置を使う側が必要とする規約でもある（パッチはソース行を `column - 1` で分割する）。先頭の BOM が空白として扱われるのも同じ理由で、テキストの一部ではないが分割される文字列の一部ではあるので、1 列を占める。
:::

### 1.2.1 演算子

```
:=  =  ==  !=  <  >  <=  >=
+  -  *  /  %  ->
&&  ||  !            ; bool 演算子
&                    ; `&&` の alias（他言語からの移植容易性のため）
|                    ; 型 union / match arm 区切り（bool OR ではない — `||` を使うこと）
(  )  {  }  [  ]  ,  ;  :  .  #
```

**Bool 演算子の注意**:
- 短絡 AND: `&&`（推奨）または `&`（alias、内部的に同一）
- 短絡 OR : `||`（推奨）または `|`（alias、ただし match arm との衝突を避けるヒューリスティック付き）
- `|` を bool OR として書く場合、後続が「**pattern + `->`**」（`_`、variant 名または束縛名、`Variant(binds)`、tuple のいずれかに `->` が続くもの。つまり match arm 開始）なら parser は arm separator として扱う。`->` で続く式は無いので、そこから始まりうるのは arm だけである。それ以外の expression が続く場合は bool OR として解釈するので、`a | b`、`a | b.c`、`a | f(x)` はいずれも OR になる。安全策として迷ったら `||` を使うこと

**優先順位**。上にあるものほど強く結び付く。同じ行の演算子は左から、前置の演算子は右からまとまり、それ以外は括弧でまとめる：

| 演算子 | 例 | 読み方 |
|---|---|---|
| リテラル（負のリテラルの `-` を含む） | `-5.abs` | `(-5).abs` |
| `.member` `.member(…)` `[…]` | `-x.abs` | `-(x.abs)` |
| 前置の `-` `!` `not` | `-x * y` | `(-x) * y` |
| `*` `/` `%` | `a + b * c` | `a + (b * c)` |
| `+` `-` | `a - b + c` | `(a - b) + c` |
| `==` `!=` `<` `>` `<=` `>=` | `a + b < c` | `(a + b) < c` |
| `&&` `&` | `a < b && c` | `(a < b) && c` |
| `\|\|` `\|` | `p \|\| q && r` | `p \|\| (q && r)` |

### 1.2.2 予約語

```
type  slot  effect  reducer  tile  fn  app  test
nominal  where  when  for  in  let  if  then  else  match  with
on  do  emit  cap  out  policy  retry
true  false
fresh  self  now  null
```

`null` は予約されているが**プログラム中で使用禁止**である。式の位置に書けば [E0235](./errors.md#e0235-null-value) になり、レコードのフィールド名にもならない（[§1.9](#_1-9-式言語)）。値が無いことがある値は `Option` であり、値の無さは `None` で表す。

`true`・`false`・`now` はそれぞれそれだけで 1 つの値であり、括弧を取らない。式の中でも、`scroll-restoration` のような節が読む `true` / `false` でも、書ける位置で括弧を付けると（`now()`・`now(1)`・`true()`）`(` の位置で parse error になり、そのメッセージはキーワードを名指して括弧なしで書くよう告げる。`Time.now()` は型の名前で書いた呼び出しである（[標準ライブラリ §2.4.2](./stdlib.md#_2-4-2-時刻)）。`null()` も同じ parse error で、そのメッセージは `null` が値でもないことを告げる。

### 1.2.3 設計判断

- **インデント非依存**: 行頭の空白は無視される
- **改行が文区切り**: `do=` 内のみ `;` で複数文
- **識別子は 32 文字以内**
- **式・型・パターン・tile の木は 256 段まで**: 超えるとパーサが位置付きのエラーを報告する。feature の例の 1 つが `for` をその深さまで入れ子にしており、examples と benchmarks のほかのどのプログラムも上限に迫らない。
- **tile の木はユーザー tile を展開した後も 256 段以内**: コード生成はユーザー tile の呼び出しをすべてその場に展開するので、互いを呼ぶ tile の深さは足し合わされる。上限を超えるとチェッカーが、木が上限を超える呼び出しの位置で [E0237](./errors.md#e0237-tile-depth) を報告する。
- **複数行コメント禁止**
- **マクロ禁止**

::: details 256 段は何に対する上限か
自分自身を含みうる構文——括弧式・リスト・レコード・`if`・文ブロック・tile 呼び出し・tile 内の `for` / `when` / `match`・タプルパターン・型適用・theme レコード——はこれ以上深く入れ子にできず、左結合の連鎖（`1 + 1 + 1 + …`、`x.trim().trim()…`、`not` や `-` の連続、1 つの型式に連ねた `where`、代入先 path の `.field` / `[index]` のステップ）もこれを超えるノードを作れない。両者は合算される。連鎖の各ステップは、その連鎖がそれまでに読んだものすべてを下に持つノードなので、先に読んだオペランドが含むもの——括弧で囲んだ連鎖、それ自体が添字の連鎖である添字、引数に `where` を持つ型適用——は後に続くステップ 1 つごとに 1 段深くなる。`1 + (1 + … + 1) + 1 + …` では 2 つの連鎖のステップが別々に数えられるのではなく足し合わされる。二項演算子の右オペランドはその演算子の 1 段下にあり、連ねた `where` の最初の 1 つも、後に続くものと同じく、それが付く型を下に持つノードである。括弧はノードを作らないので、括弧で囲んだオペランドは中身の分だけ数えられる。上限が掛かるのは**出来上がった木**であって、パーサがそこへどう到達したかではない。パース以降の全段階はその木を再帰で辿るため、ループで解析された連鎖であっても下流でスタックを使い切るからである。コンパイラが出力するモジュールも木に沿って入れ子になる。tile 内の `for` はそこで 1 つの呼び出しと 1 つの関数になるので、`for` を上限まで入れ子にした定義も、Windows の V8 が持つ程度に小さいスタックで読み込める。
:::

::: details 展開後の tile の木の数え方
パーサが見るのは一度に一つの定義である。コード生成が出力するモジュールは、ユーザー tile の本体をすべてその呼び出し位置に展開した tile の木と同じ深さに入れ子になり、その深さを制限するものはほかに無い：どれも深くない定義の連鎖が、足し合わされて JavaScript エンジンが読み込みを拒むモジュールになる。そこでその木にも同じ上限を掛け、tile の段で数える:

- tile 自身の本体は、パーサが一つの定義に上限を掛けるとき（上記）と同じに数える：呼び出しと `for`・`when`・`if`・`match`、そしてその中に書いた式も数える
- 裸の識別子で書いた tile（`column(sidebar)`）もその tile の呼び出しとして数える
- ユーザー tile の本体はその呼び出しの 1 段下にぶら下がり、コード生成がそのまわりに置く包みごとにさらに 1 段下がる：呼び出しが引数を渡すときに 1 段、キーが付くときに 1 段。キーは自分で書いた `{key: …}` によっても、それを描画する `for` によっても付く（間に `when` / `if` / `match` があっても付くが、builtin の子の中へは及ばない）。コンテナの子がそこでの場所を key とするとき（[§10.3.10](./runtime.md#_10-3-10-安定タイル-identity)）もその子は包まれ、その中のユーザー tile はどれもさらに 1 段下がる
- `error-boundary` はそれ自体で 1 段: 宣言した tile の呼び出しをすべて包み、その tile の本体とフォールバックの本体はどちらもその下にある

兄弟は足し合わされない（木の深さは最も深い経路の深さ）。`tile T0 = column(T1)`、`tile T1 = column(T2)`、… という連鎖は 1 リンクあたり 2 段なので、末尾が `text("leaf")` なら 127 リンクまで収まる。引数を渡すキー付きの呼び出しの連鎖は 1 リンクあたり 3 段、`for` が描画し引数を渡す呼び出しの連鎖は 4 段である。`tile-test` の期待する木もテストをコンパイルする場所で展開されるので、同じ上限を掛ける。`sub-routes` の子は展開されない（ルーターが `route-outlet` を通して描画する）ので、親の木には数えない。
:::

---

## 1.3 型レイヤ (`type`)

### 1.3.1 構文

```
type-def    ::= 'type' identifier ('(' type-param (',' type-param)* ')')? type-tag? '=' type-expr
type-param  ::= identifier
type-tag    ::= 'tag' '=' text-literal
type-expr   ::= primitive
              | nominal-type
              | record-type
              | union-type
              | generic-type
              | refinement-type
              | identifier
              | type-app

primitive   ::= 'Text' | 'Int' | 'Float' | 'Bool' | 'Unit' | 'Bytes' | 'Time' | 'File' | 'EffectId'
nominal-type ::= 'nominal' type-expr
record-type ::= '{' field (',' field)* '}'
field       ::= field-name ':' type-expr ('=' expr)?   ; §1.9
union-type  ::= '|'? variant ('|' variant)+ | '|' variant
variant     ::= identifier ( '(' type-expr (',' type-expr)* ')' )?
generic-type ::= identifier '(' type-expr (',' type-expr)* ')'
type-app    ::= identifier '(' type-expr (',' type-expr)* ')'
refinement-type ::= type-expr 'where' pred-expr
pred-expr   ::= identifier ('(' literal (',' literal)* ')')?
```

先頭のバリアントにも、ほかと同じように `|` を前置でき、どれも 1 行に 1 つずつ書ける。バリアントが 1 つだけのユニオンは `|` を付けて書く：`type Id = | Only(Int)`。

`variant` は識別子であり、プリミティブ型の名前もその 1 つである：`type SortBy = Name | Time | Size` の `Time` はペイロードを持たない `SortBy` のバリアントであり、`Name` と同じく値・パターン・`==` のオペランドとして書ける。単独で型として読まれるプリミティブの名前は、そのプログラムでもプリミティブを指す：`type Stamp = Time` はプリミティブの別名であり、スロットの型・ペイロード（`At(Time)`）・レコードのフィールドの型・型引数（`Option(Time)`）としての `Time` はプリミティブそのものである。`Time` という名前のバリアントがあっても、`Time.parse(t)` は [stdlib §2.4.3](./stdlib.md#_2-4-3-型変換) の変換である。ユニオンをどこに書いても選択肢はバリアントなので、`Int | Text` はペイロードを持たない 2 つのバリアントであり、「Int または Text」ではない。値を持たせるには、それぞれにペイロードを与える：`I(Int) | T(Text)`。ペイロードを持たないバリアントと同じ綴りの型の値（`slot t : Time | Unset = now`）は [E0201](./errors.md#e0201-type-mismatch)、値がその型のバリアントなら [E0216](./errors.md#e0216-unknown-variant) であり、その名前がそこではバリアントであることをメッセージが述べる。

型が宣言されていない場所——`let`、オペランド、`latest-per-key` の key——では、タグが `Some`・`None`・`Ok`・`Err` のいずれでもないバリアントは、そのタグを宣言するただ 1 つのユニオンの値である：`type Pt = Pt(Float) | Origin` のもとで、`Pt(1.5)` も `Origin` も `Pt` である。ジェネリックなユニオンは、書かれたペイロードがその型パラメータを何にするかで適用され、ペイロードが決めないパラメータや、合わさらない型を与えるパラメータは未決定のまま残る：`type Tagged(A) = Tag(A) | Untagged` のもとで、`Tag(1.5)` は `Tagged(Float)`、`Untagged` は `Tagged(?)` である。標準ライブラリのユニオンだけが宣言するタグも同じくそのユニオンの値である：`Json(1.5)` は `HttpBody(Float)` である。2 つ以上のユニオンが宣言するタグは——標準ライブラリのユニオンも数える——そのバリアントだけからなるユニオンの値であり、書かれたペイロードを運ぶ：`type Mark = Hit(Float) | Miss` と `type Shot = Hit(Float) | Wide` のもとで `Hit(1.5)` はユニオン `Hit(Float)` であり、`Empty` を `HttpBody` と共有する `type Cell = Empty | Full(Int)` のもとで `Empty` はユニオン `Empty` である。その値はユニオンが持つメンバーを持つので、それに対する `.value` は [E0108](./errors.md#e0108-undef-member) になる。その値は、そのタグのバリアントが同じ数のペイロードを持ち、各ペイロードの型が書かれたペイロードを受け入れるユニオンのそれぞれに収まる：`Hit(1.5)` は `Mark` のスロットにも `Shot` のスロットにも収まり、`Int` のスロットや、`Hit` が `Text` を運ぶユニオンは [E0201](./errors.md#e0201-type-mismatch) になる。その値に対する `match` は、どのアームのタグもそのバリアントのものである間はそのユニオンとして読み、アームがほかのタグを名指せば、すべてのアームのタグを宣言しその値を収める最初のユニオン——プログラムのものを書かれた順に、次に標準ライブラリのもの——として読み、ジェネリックなものは書かれたペイロードがその型パラメータを何にするかで適用し、アームはそのユニオンを網羅しなければならない。どのユニオンもそうでなければ、その値はそのバリアントのユニオンのままであり、ほかのタグを名指すアームは [E0209](./errors.md#e0209-pat-unknown-variant) になる。そのような値の場所に入るメンバーの引数——`push` や `contains` の要素、`insert` の値、`concat` の要素、`get-or` の既定値——がほかのタグを名指すときも、同じように読む：List・Set・Map・`Option`・`Result` は、引数のタグも宣言しその値を収める最初のユニオンを持つので、引数はそのユニオンに対して検査され、結果はそのユニオンで型付けされる。どのユニオンもそうでなければ、未決定の型を持つ。`Cell` のもとで `[Empty].push(Full(1))` は `List(Cell)` である。タグを宣言するどのユニオンもそのバリアントに与えない数のペイロードで書かれたバリアントは、型が宣言されている場所と同じくそこで [E0213](./errors.md#e0213-call-arity-mismatch) になり、型を持たない。ただし `Text` のように単独で書かれたプリミティブの名前は報告されない。それは `HttpBody` のタグであると同時にプリミティブの名前でもあるからであり、やはり型を持たない。定義されていない関数（[E0116](./errors.md#e0116-undef-call-undef-variant-undef-qualifier)）に渡したバリアントのペイロードの数も報告されない。その呼び出しはそこに型を意図していたかもしれないからであり、`Decoder.Json(Pt)` はそう読む。型が宣言されている場所では、その型がバリアントがどのユニオンのものかを決める。`Some`・`None`・`Ok`・`Err` の読み方は [§1.3.2](#_1-3-2-ビルトイン汎化型) が定める。

`refinement-type` は再帰的なので、1 つの型が `where` を **2 つ以上**持てる。そのとき述語は**連言**であり、すべてが成り立つ値だけが受理される。

```kumiki fragment
type Handle = nominal Text where len-gt(3) where len-lt(7)
```

`Handle` は 3 文字より長く、**かつ** 7 文字より短い。述語は型が指す連鎖をたどって読まれるので（[§1.3.6](#_1-3-6-不変条件) 不変条件 1）、1 つの型式の上だけでなく名前をまたいでも積み上がる：`type Short = Text where len-lt(7)` に対する `type Handle = nominal Short where len-gt(3)` は両方を持つ。引数をそのまま返すジェネリックも同じ連鎖の一環であり（不変条件 2）、`type NonEmpty(T) = T where nonempty` のもとで `NonEmpty(Short)` は `len-lt(7)`、続いて `nonempty` を持つ。

違反した値は、**連鎖を基底型の側から外側へ読む順**で**最初に失敗した述語**に対して報告される。1 つの型式の中ではそれが書かれた順であり、名前をまたぐ場合は宣言がたどる順である——`Handle` が `Short` の上に宣言されている以上、ファイル内でどちらの定義が先にあろうと `Short` の `len-lt(7)` が `Handle` 自身の `len-gt(3)` より先に来る。書き込みが reducer のバッチを破棄したときに拒否が名指すのはその述語であり（[batching](./runtime.md#a-batch-commits-all-or-nothing)）、`error` tile が描画するのもその述語のメッセージである（[エラー表示](./forms.md#_5-7-1-refinement-violation-of-an-individual-field)）。

`type-param` が指すのは型であって型コンストラクタではないので、引数を取らない：`type H(T) = …` の body の `T(Int)` は [E0210](./errors.md#e0210-type-arity-mismatch) である。型パラメータは同じ綴りのトップレベル名を覆い隠す（[§1.3.6](#_1-3-6-不変条件) 不変条件 5）ので、`type H(List) = …` の body の `List(Int)` も同じ誤りである。

### 1.3.2 ビルトイン汎化型

```
Map(K, V)
Set(T)
List(T)
Option(T)         ; None | Some(T)
Result(T, E)      ; Ok(T) | Err(E)
Tuple(T1, ..., Tn) ; n >= 2
```

プログラム自身の union は、variant に `Some`・`None`・`Ok`・`Err` と名付けてよい。variant 名は識別子であり（[§1.3.1](#_1-3-1-構文)）、この 4 つはどれも予約語ではない（[§1.2.2](#_1-2-2-予約語)）ので、`type Health = Ok | Degraded | Down` も他と変わらない union である。型が宣言されている場所——slot、引数、`fn` の結果、そしてそこに書かれたリテラルの各フィールドと各要素——では、値がどのタグかはその型が決める。何も型を宣言しない場所——`let` と、それが束縛するリテラル——では、この 4 つは `Option` か `Result` であり、その型のメンバー・演算子・fragment を持つ。同時にその値は、プログラムが書く union——`type` に書かれたものでも、どの型の中にインラインで書かれたものでも——のうち、同じ名前で payload の数が同じであり、書かれた payload をそれぞれの型が受け入れる variant を持つものの値でもある。`Some`・`Ok`・`Err` は payload を 1 つ、`None` は 0 個持つので、プログラムの union がそのタグに別の数を与えていなければ、そこに単独で書いた `Some` は [E0213](./errors.md#e0213-call-arity-mismatch) になる。generic の型引数はどんな payload も受け入れ、値が着地する場所で `Box(Int)` のような適用後の型がそれを検査する。値は、どちらかの読み方が合えば着地できる。`let next = Ok` のあとに `health := next` と書けば、`health := Ok` とまったく同じく `Health` の `Ok` が書き込まれ、同じ `next` を `Int` の slot に書けば E0201 になる。`Health` の `Ok` は何も持たないので、`let r = Ok(1)` が着地できるのは `Result` が着地できる場所だけである。`type Outcome = Ok(Int) | Fail` と並んでいれば、`Outcome` の slot にも `Result(Int, Text)` の slot にも着地できる。`if` や `match` がそのような union に着地するのは、どの分岐もその union が保持するタグかその union の値であるときに限る。そのような値に対する `match` は、値を `Option` か `Result` として読む。ただし、その型にないタグをいずれかの arm が名指す場合は、すべての arm のタグを宣言し値を保持する union のうちプログラムが最初に書くものとして読み、arm はその union を網羅しなければならない。

### 1.3.3 登録済み refinement 述語

```
nonempty
len-eq(N)         len-lt(N)         len-gt(N)
between(A, B)
positive          negative
email             url               uuid
regex("pattern")
one-of(v1, v2, ...)
```

いずれも**実行時チェック**である。値は slot へ書き込まれる際に検査され、通らない書き込みは拒否される（[フォーム §5.6](./forms.md#_5-6-バリデーション戦略)、[ランタイム §10.3.3](./runtime.md#_10-3-3-batching)）。各述語が検査する内容：

| 述語 | 成立条件 | 引数 |
|---|---|---|
| `nonempty` | 値がテキストで、1 文字以上ある | — |
| `len-eq(N)` / `len-lt(N)` / `len-gt(N)` | テキストの長さが `= N` / `< N` / `> N` | 0 以上の整数 1 個 |
| `between(A, B)` | 値が数値で `A <= v <= B`（両端を含む） | 数値 2 個、`A` は `B` 以下 |
| `positive` / `negative` | 値が数値で `v > 0` / `v < 0` — 0 はどちらでもない | — |
| `email` | テキストが `local@host` の形で、host にドットがあり、いずれの側にも空白や 2 個目の `@` がない | — |
| `url` | テキストが絶対 URL — スキーム、`://`、ホストの順（`https://kumiki.dev` は可、`kumiki.dev` は不可） | — |
| `uuid` | テキストが 8-4-4-4-12 の 16 進形式（バージョン不問・大文字小文字不問） | — |
| `regex("p")` | `p` が値**全体**にマッチする。パターンは両端がアンカーされるため、`regex("[0-9]{4}")` は `"AB1234"` を拒否する | パターンとして解釈できるテキストリテラル 1 個 |
| `one-of(v1, ...)` | 値が列挙されたリテラルのいずれか | リテラル 1 個以上 |

述語は型そのものの上だけでなく、**型のどこに書かれていても**検査される：レコードのフィールド、union のバリアントのペイロード、コンテナの要素（`List` / `Set` の要素、`Map` のキーと値、`Option` の `Some`、`Result` の `Ok` / `Err`、`Tuple` の各要素）は値の位置であり、値が受理されるのは、その値が持つすべての位置ですべての述語が成り立つときだけである。

```kumiki fragment
type Contact = {email: Text where email, age: Int where between(0, 120)}
slot form : Contact = {email: "ada@example.com", age: 36}
```

のもとで `form.email := "nope"` は `form := {email: "nope", age: 36}` とまったく同じように拒否され、どちらの経路でも `age := 999` も同様である。位置は入れ子にも再帰にもなり — `List(Contact)`、再帰型 `type Tree = {label: Text where nonempty, kids: List(Tree)}` — 検査は有限である値をたどる。slot の宣言時の初期値がその場所に持つ値を持つ場所は、拒否されない（[ランタイム §10.3.3](./runtime.md#a-write-may-put-the-default-back)）。拒否された値は、フィールドの宣言順で最初に失敗した述語に対して、失敗した場所への**パス**付きで報告される：`(email at .email)`、`(nonempty at .kids[1].label)`、バリアントのペイロードなら `(nonempty at .Found)`、リスト要素なら `(len-lt(6) at [1])`。`error` タイルはその述語のメッセージを描画する（[フォーム §5.7.1](./forms.md#_5-7-1-refinement-violation-of-an-individual-field)）。

パスは slot の値から内側へ向かうステップの列（ランタイムの `RefinementFailure.path`）であり、報告は各ステップを次のように書く：

| ステップ | 表記 | 位置 |
|---|---|---|
| フィールド | `.email` | レコードのフィールド |
| インデックス | `[1]` | `List` の要素、`Tuple` の要素 |
| バリアント | `.Found`、`.Pair[1]` | union / `Option` / `Result` のペイロード。バリアントが複数持つときは位置で示す |
| キー | `.keys["k"]` | `Map` のキーそのもの |
| エントリ | `["k"]` | `k` の下に格納された `Map` の値。Kumiki 自身のインデックスと同じ読み方 |
| メンバー | `{"x"}` | `Set` の要素 |

キー・エントリ・メンバーはキーの型が読むとおりの値を持つので、`Int` のキーは `["3"]` ではなく `[3]` と書かれる。表記は読むためのものであり、ステップ自体は区別された値なので、`Map` のキーが `keys` という名前のフィールドと取り違えられることも、キー `1` のエントリがリストのインデックスと取り違えられることもない。

各位置は述語より先に値の形を検査する：レコードと `Map` はオブジェクト、`List` と `Tuple` は配列、union / `Option` / `Result` の値はそのバリアントのいずれかである。そこで形の合わない値 — リストのあるべき場所にデコードされた `{}`、フィールドの欠けたペイロード — は、次の段落があらゆる述語について述べるとおりその位置の述語に `false` を返し、そのうち最初のものに対して報告される。

たどられない位置が二つある。ランタイムが保持するキーから取り出せない型の `Set` の要素 — 型パラメータや `Bytes` — は検査されない。テキスト・数値・真偽値の要素は取り出せ、JSON として保持されるレコード・バリアント・タプルも取り出せる（`Set({n: Text where nonempty})` はたどられる）。また、自分自身を大きくなっていく引数に適用するジェネリック（`type T(A) = {v: A, next: Option(T(List(A)))}`）は段ごとに lowering すべき新しい型になるので、refinement がそれに沿って 32 段より深くにある slot は、途中で止まる検査ではなくビルド時の [E0803](./errors.md#e0803-unimplemented-refinement) になる。互いに異なる名前付き型はいくらでも深く入れ子にできる。

述語は値についての問いなので、形の合わない値に対しては例外を投げず `false` を返す。テキストに対する `positive` は false であり、数値に対する `nonempty` も false である。したがって形の合わない基底型の上に書かれた述語は、slot が保持しうるあらゆる値を拒否する — `Text where positive` — これは [E0804](./errors.md#e0804-refinement-args-invalid) である。`len-*` 系・`nonempty`・`email`・`url`・`uuid`・`regex` は `Text` を、`between`・`positive`・`negative` は `Int`・`Float`・`Time` を必要とする。`one-of` は厳密に比較するので、リテラルがテキストなら `Text`、数値なら `Int`・`Float`・`Time` の基底型を必要とする。ジェネリックの型パラメータは適用箇所で判定される：`type NonEmpty(T) = T where nonempty` は問題なく、`NonEmpty(Int)` は E0804 である。

述語の集合は閉じており、集合外の名前はパースエラーになる。引数も検査される。テキストの境界値、小数や負の長さ、`len-lt(0)`（あらゆるテキストより短い）、コンパイルできないパターン、空の範囲はいずれも [E0804](./errors.md#e0804-refinement-args-invalid) である — どの値も満たせない refinement と、あらゆる値が満たしてしまう refinement は同じ欠陥だからである。登録済みでもツールチェインが lower しない述語は、黙って通るチェックではなくビルド時の [E0803](./errors.md#e0803-unimplemented-refinement) になる。

任意 Boolean 述語は禁止。理由：AI が証明を書く必要が生じるとデバッグループが壊れる。

#### JSON で union のタグを持つキー {#the-key-of-a-union-s-tag-in-json}

いくつかのレコードのどれか 1 つを送る API は、たいていどれであるかをレコード自身のキーで示す：`{"type": "Email", "address": "ann@example.com"}`。union の定義は、そのキーを `tag=` で名指す：

```kumiki fragment
type Contact tag="type" = Email({address: Text})
                        | Phone({number: Text, country: Option(Text)})
                        | Nowhere
```

`Decoder.Json(Contact)` はこのオブジェクトを `Email({address: "ann@example.com"})` として読み、`Json(c)` は同じ形で送り返す。`Nowhere` は `{"type": "Nowhere"}` である（[値の JSON](./http.md#the-json-of-a-value)）。`tag=` を読むのはこの 2 つだけである：プログラムの中では、`Contact` は `tag=` がないときと同じように書かれ、照合され、表示され、比較され、`tag=` のない union からも同じ条件で代入できる。

バリアントのフィールドはタグの隣に並ぶ。そのため、各バリアントは（エイリアス・`nominal`・`where` を通してもよい）レコードを 1 つ持つか、何も持たない。そのレコードはタグと同じ名前のフィールドを持たず、`tag=` はバリアントを並べた定義に書く。キーは `""` と、ランタイムがバリアントに印を付ける `_tag` を除く任意のテキストである。これに反するものは [E0248](./errors.md#e0248-invalid-union-tag) になる。レコードでないペイロードは、包んで名前を付ける：`Circle(Float)` ではなく `Circle({r: Float})`。

#### フィールドの既定値 {#a-field-s-default}

フィールドには、値にその名前のフィールドがないときに何として読むかを書ける。型がそのフィールドを宣言する前に保存した値も、そのまま読める：

```kumiki fragment
type Todo = {id: TodoId, text: Text, done: Bool, starred: Bool = false}
```

`Decoder.Json(Todo)` は `{"id": "a", "text": "milk", "done": true}` を `starred` が `false` の `Todo` として読む（[`Decoder.Json(T)` が検査すること](./http.md#what-decoder-json-t-checks)）。既定値が代わりになるのは、フィールドがないときだけである：フィールドがあってその型の値でなければ、既定値がないときと同じく拒否する。`null` も同じである。`Option` のフィールドがないときに読まれる `None` よりも、既定値が優先する。

既定値を読むのはデコーダだけである。レコードリテラルは今までどおりすべてのフィールドを書く。そのため、フィールドを足したプログラムは、そのレコードを作るすべての場所を見つけられる。

既定値は `type` 定義の一部であり、右辺のどの深さにも書ける。ほかの場所に書いたレコード型には書けない。既定値は、読み込むレコードごとに評価され、slot の初期値と同じく単独で成り立つ（[§1.4.2](#_1-4-2-不変条件)）：slot を読むものは [E0304](./errors.md#e0304-derived-slot) になる。既定値はフィールドの型の値であり、そうでなければ [E0201](./errors.md#e0201-type-mismatch)、フィールドの `where` が拒否するものは [E0249](./errors.md#e0249-refused-default) になる。定義自身の型パラメータを型に持つフィールドには、`Option(T)` の `None` のように、どの型でも成り立つ式を書く。

### 1.3.4 例

```kumiki fragment
type UserId    = nominal Text where len-eq(36)
type Email     = nominal Text where email
type Url       = nominal Text where url
type Percent   = nominal Float where between(0.0, 100.0)
type User      = {id: UserId, name: Text where nonempty, email: Email}
type ApiError  = {status: Int where between(400, 599), message: Text}
type LoadResult(T) = Idle | Loading | Loaded(T) | Failed(ApiError)
```

### 1.3.5 型の一意化

構造的に同一の型は同一 content-hash を持つ。`nominal` のみが新 hash を生む。

`nominal` 型を同定するのは **宣言された名前** である。したがって同じ基底型に対する 2 つの宣言は、body が同一であっても 2 つの型である：

```kumiki fragment
type Cents = nominal Int where positive
type Yen   = nominal Int where positive
```

`Cents` と `Yen` は互いを受理しない。一方を他方の要求される位置に置くことは [E0201](./errors.md#e0201-type-mismatch) であり、`nominal Text where uuid` を 2 つ宣言したうえでの `postId := userId` も同様である。**比較** も同じ誤りであり同じエラーになる：`postId == userId` も `cents < yen` も E0201 である（[§1.9.4](#_1-9-4-演算子の型)）。nominal への別名は同じ型を指し（`type Money = Cents`）、使用位置に直接書かれた `nominal` は名前を宣言しないので、他の型式と同じく構造的に比較される。

この同定は、id を**生成する**呼び出しにも及ぶ。id の出所は通常そこだからである：`TypeName.fresh()` は `TypeName` であり、`TypeName.parse(t)` は `Option(TypeName)` である（[stdlib §2.4.1](./stdlib.md#_2-4-1-id-生成) / [§2.4.3](./stdlib.md#_2-4-3-型変換)）。したがって `postId := UserId.fresh()` は両方の型名を挙げる E0201 であり、`slot found : Option(PostId) = UserId.parse(t)` も同様である。`fresh` が生成するのは uuid なので、§2.4.1 が対象とする `nominal Text` については読まれ、uuid がその値になり得ない qualifier — `nominal Int`・レコード・素の `Int` — では呼び出しはどの型の値でもなく [E0802](./errors.md#e0802-unimplemented-function) になる。そもそも型を指さない qualifier は [E0117](./errors.md#e0117-undef-type) であり、こちらも値については何も言わない。

**自身の nominal 名を持たない**型は、その上に宣言されたどの nominal とも双方向に受理し合う。これが `slot c : Cents = 1` を構築形式なしで成立させており、算術は基底型を返すので（[§1.9](#_1-9-式言語)）`c := c + 1` もそのまま通る。

nominal の上に宣言された nominal は **narrowing** であり、一方向だけ通る：

```kumiki fragment
type Deep = nominal Cents
```

どの `Deep` も `Cents` として宣言されているので、`Cents` が要求される位置に `Deep` は入る。逆に `Deep` が要求される位置の `Cents` は [E0201](./errors.md#e0201-type-mismatch) である。`Int` は依然としてどちらとも通じる。

無関係な 2 つの nominal 間の変換は、両者が共有する基底型を経由する。それを書き留める場所が `fn` であり、戻り型が行き先を表し、body は**基底型に到達していなければならない**：

```kumiki fragment
fn toYen(c: Cents, rate: Int) -> Yen = c * rate
fn toUser(p: PostId) -> UserId       = p + ""
```

前者は算術が `Int` に、後者は `+ ""` が `Text` に着地する。恒等な body はコンパイルできない — `fn toUser(p: PostId) -> UserId = p` は E0201 である。`p` はまだ `PostId` だからである。この `fn` が実際に何かを変換していることは検査されない。記録されるのは意図であり、強制されるのは body の型だけである。

`where` の refinement 自体は同定に寄与せず（`type Positive = Int where positive` は `Int` である）、compile 時ではなく runtime の検査のままである（[Forms §5.6](./forms.md#_5-6-バリデーション戦略)）：`type Volume = nominal Int where between(0, 11)` に対する `volume := level` は、どんな `Int` の `level` についても型としては正しく、範囲を決めるのはバリデーションである。拒否されるしかない場所に書かれたリテラル、`volume := 50` だけを、`check` が [E0247](./errors.md#e0247-refused-literal) として報告する。


### 1.3.6 不変条件

1. **`type` はその body を指す。** 別名（`type A = B`）、`nominal` の被せ、`where` refinement はいずれも下にある型の代わりに立つものであり、たどった先には body が無ければならない。
2. **別名の連鎖は自分自身へ戻ってはならない。** 定義から次の名前へ — 別名、`nominal`、`where`、あるいは型引数をそのまま返す汎化型（`type Alias(T) = T`）を経由して — たどっていったとき、連鎖上にすでに現れた名前へ到達してはならない。`type A = A` および `type A = B` / `type B = A` の組は何も指していない。たどり着く body が無いからである。[E0009](./errors.md#e0009-type-cycle)。
3. **連鎖は構造的な型で終わる。** レコード・ユニオン・コンテナ・プリミティブはそれ自体が型であるため、その内側に書かれたものが連鎖を続けることはない。
4. **再帰型は合法である。** これが、自分自身を用いて書かれた型の受理される形である：

```kumiki fragment
type Node  = {value: Int, next: Node}
type Tree  = {children: List(Tree)}
type Shape = Leaf | Branch(Shape, Shape)
```

いずれも不変条件 3 により、自分自身へ戻るより先に構造的な型へ到達する。2 つを比較したときに停止するのは、この関係が**書かれたとおりの型**に対して**余帰納的**に読まれるからである：比較の途中で同じ組へ再入したら「はい」と答える。これは、比較の有限な部分が下りの途中ですでに検査済みであることから健全である。停止性は値が有限であることには依存しない — 上の `Node` は `next` が optional でもコンテナでもないため値を 1 つも持たないが、それでも合法な型である。

汎化型は、自分の型引数以外のものへ自分自身を適用してもよい：

```kumiki fragment
type Nest(T) = Flat(T) | Deeper(Nest(List(T)))
```

これも自分自身へ戻るより先にユニオンへ到達するので、上の 3 つと同じく合法である。ただし書き出すと有限ではない — 段ごとに別の型になる（`Nest(List(Int))`、次に `Nest(List(List(Int)))`）ため、2 つを展開して比較しても同じ組へ再入することがない。そこで**同じ汎化型**の適用どうしは型引数どうしで比較し、各型引数は body を展開したときにその型引数が読まれるとおりに読む：どの比較もその型引数に届かないとき（body がそれを名指さないとき、または適用した汎化型 —— 自分自身も含む —— が読まない型引数としてだけ名指すとき）は読まず、型引数そのものが `nominal` の内側の型であるところでは正規形で、つまり先頭の alias と nominal をすべて剥がして読み（`type Tagged(T) = nominal T` は `Tagged(Yen)` と `Tagged(Cents)` を `Int` と `Int` として比べるが、`type Tag(T) = nominal {v: T}` は `T` を書かれたとおりに比べる）、それ以外では書かれたとおりに読む。複数の読み方で読まれる型引数は、最も厳しい読み方で読む。したがって `Nest(Int)` は `Nest(Int)` や `Nest(Float)` が要求される位置では受理され、`Nest(Text)` が要求される位置では拒否される — `type Box(T) = Empty | Full(T)` のような正則な汎化型で展開が出す答えと同じである。

それ以外で汎化型の適用を展開する比較 —— 異なる汎化型どうし、または汎化型とそうでない型 —— は、両側を展開する。汎化型が**型引数を深く入れ子にする**とは、型引数が渡される先を body が適用する汎化型越しにたどると、より大きな型引数の内側でその型引数のいずれかへ戻ることをいう（`Nest` は `T` を `List(T)` として戻す）。どちらの側もそのような汎化型を適用していなければ、比較が出会う書かれたとおりの組は有限であり、汎化型が型引数をどう入れ替えたり巡回させたりしても、繰り返された組で終わる。どちらかの側が適用しているときは、下りの途中で、展開中の同じ先頭の組（両側で適用されている名前の組）へ、前回入ったときより大きな合計サイズで再入するたびに、その組について 1 回と数える。1 回の比較では、どのフィールドとペイロードも含めて先頭の組ごとに 64 回まで数え、65 回目以降の再入はたどらない。大きくならなかった再入は数えない。それまでに出会った不一致は、ほかの場合と同じ不一致である。出会わなかったときの答えは**未証明**である：値は合うものとして扱われ、[W0220](./errors.md#w0220-unproven-type-match-warning) が値の位置でそれを報告する。こうした答えで結合される `if` や `match` の分岐、リテラルの要素は最初のものの型を持ち、報告はほかのものの位置に出る。どちらになるかはフィールドの順序で決まることがある：比較が終わらないフィールドがその組の回数を使い切ると、後のフィールドがその組への再入を経てしか届かない不一致には出会わない。

5. **型引数はその定義にスコープされ**、同名のトップレベル定義を覆い隠す：`type Alias(Cents) = Cents` の body は型引数であり、ほかの場所で `Cents` が何と宣言されていようと関係しない。プリミティブの名前は例外であり、型を書く位置ではどこでもプリミティブとして読まれるので、`type Box(Int) = {v: Int}` のフィールドは `Int` である。
6. **どのプログラムでもすでに型を意味している名前は、プログラムが宣言するものではない。** そうした名前は 3 つのグループからなる：プリミティブ（[§1.3.1](#_1-3-1-構文) の `primitive` の名前）、ビルトインの汎化型（[stdlib §2.1.2](./stdlib.md#_2-1-2-汎化型)）、そして値をランタイムまたは標準ライブラリが供給する 10 のドメイン型 — `PanicInfo`・`RouteErrorInfo`・`Route`・`HttpError`・`HttpStatus`・`Duration`・`FormValue`・`Decoder`・`HttpBody`・`IndexRange`（[stdlib §2.1.3](./stdlib.md#_2-1-3-domain-types-provided-by-the-standard-library)）。`type Int = …`・`type Option = …`・`type PanicInfo = …` は [E0231](./errors.md#e0231-reserved-type-name) であり、その名前の使用はすべて組み込みの意味のままで、プログラム自身の型には独自の名前を付ける（`type AppPanic = …`・`type Box(T) = …`）。グループは型検査器自身の表なので、言語にプリミティブや型構築子が加われば、それも同時に予約される。標準ライブラリが宣言するほかのドメイン型 — `Url`・`Email`・`Uuid`・`FormData` — が名指すのは、プログラムだけが値を組み立てる型である（同じ表にある `File` はプリミティブであり、プリミティブとともに予約されている）。プログラムはこれらの名前で独自の型を宣言でき、その場合、名前の使用はプログラムの型を意味する。
7. **`_tag` という名前のレコードフィールドは無い。** 実行時、バリアントは `_tag` フィールドにその名前を持つレコードであり（`Some(1)` は `{_tag: "Some", _0: 1}`）、ランタイムはこのフィールドでバリアントとレコードを見分けるので、これを持つレコードはバリアントとして読まれてしまう。レコード型でもレコードリテラルでも、そう名付けたフィールドは [E0240](./errors.md#e0240-reserved-field-name) である。それ以外の名前は — `tag`・`_tags`・`_Tag`・`_0`・`__proto__` も — プログラムのものである：`__proto__` という名前のフィールドも、ほかのフィールドと同じように保持され、読まれ、表示され、比較される。

---

## 1.4 ストアレイヤ (`slot`)

### 1.4.1 構文

```
slot-def    ::= 'slot' identifier ':' type-expr modifier? '=' init-expr
modifier    ::= 'transient' | 'volatile'
init-expr   ::= literal | record-literal | collection-literal | builtin-call
```

| modifier | 意味 |
|---|---|
| (なし) | ホットリロード時に維持・永続化対象 |
| `transient` | ホットリロード時に破棄 |
| `volatile` | episode log に書かれない（そのテキストを effect やイベントが運ぶところでも書かれない。[Runtime §10.5.1](./runtime.md#_10-5-1-structure-of-an-episode)）、ホットリロード時に破棄 |

modifier は最大 1 つ。`volatile` は `transient` がすることをすべて含むので、両方を並べても `volatile` 単独が言っていない事は何も言わない。

初期値は必須。`=` の無い slot は、プログラムが最初に書き込むまで何かを保持していなければならないが、言語にその値が無い — null も、型ごとのゼロ値も無い。

初期値は app オブジェクトの構築時、マウントより前に一度だけ評価される。`app.init` の引数と同じである（[§1.12.1](#_1-12-1-when-init-arguments-are-evaluated)）。`slot n : Int = [1, 2][5]` のように panic する初期値（[Lifecycle §7.2.2](./lifecycle.md#_7-2-2-unexpected-errors-panic)）は、その slot に開始時の値を残さないので、アプリは開始しない。app オブジェクト自体は構築される。それをマウントすると、panic はスタック付きで、slot を位置として `console.error` に報告され（`[kumiki] panic in slot "n": Index 5 is out of range for a List of length 2`）、アプリの代わりに組み込みの panic 表示が出る（[Lifecycle §7.3](./lifecycle.md#_7-3-エラー境界-タイル単位)）。それ以外は何も走らない。`app.init` のエントリも、`app.start` も、reducer も、`app.error` も走らない。`app.error` の reducer は欠けた値から始まることになるからである。タイルが描画されないので、どの `error-boundary` もそれを見ない。この panic はどの dispatch にも属さない場所で起きるので、`panic` step（`category: "slot"`）として記録されるのは、マウントの時点でホストの episode logger が開いている episode にだけである（[Runtime §10.5.1](./runtime.md#_10-5-1-structure-of-an-episode)）。`kumiki smoke` はそれをマウントの失敗として報告する。`renderToString` はその panic で reject し、初期値から始まる `test` と replay も同じ panic を throw する。panic ではない throw は位置を持たないので、そこでは slot を位置とする panic の `cause` になる。サーバーで描画したページを hydrate するマウントは、ページのスナップショットが持つ slot を初期値ではなくスナップショットから始める（[Runtime §10.6.2](./runtime.md#_10-6-2-hydration)）。したがってそうした slot の初期値の panic は何も止めず、報告もされない。`volatile` な slot はスナップショットから始まらない。スナップショットはそれを持たず、その slot を `volatile` と宣言しないバージョンを動かすサーバーが書いた entry も hydrate は読み飛ばす。したがってその初期値の panic は上のとおりアプリを開始させず、panic 表示がサーバーで描画したページを置き換える。

### 1.4.2 不変条件

1. **全 slot がグローバル**
2. 書き換えは **reducer の `do=` からのみ**
3. 初期値は **純粋式のみ**（effect 実行不可）
4. **派生 slot は禁止**（派生計算は `fn` レイヤを使う）。runtime の `route` slot も含む。直接読んでも `fn` 呼び出し越しに読んでも同じで、route はすべての初期値が評価された後のマウントで設置される（[E0304](./errors.md#e0304-derived-slot)）
5. **`__proto__` という名前の slot も他の slot と同じ**。保持・読み取り・書き込み、テストでの初期値指定と期待値、エピソードへの記録と再生のいずれも他の slot と同じに扱われる。同名のレコードフィールドが他のフィールドと同じであるのと同様である（[§1.3.6](#_1-3-6-不変条件) 不変条件 7）

### 1.4.3 例

```kumiki fragment
slot todos       : Map(TodoId, Todo)              = {}
slot filter      : Filter                         = All
slot draft       : Text where len-lt(280)         = ""
slot session     : Option(SessionId)              = None
slot password    : Text                volatile   = ""
slot toast       : Option(Toast)       transient  = None
```

---

## 1.5 副作用レイヤ (`effect`)

### 1.5.1 構文

```
effect-def  ::= 'effect' identifier
                'cap' '=' capability-name
                'in'  '=' type-expr
                'out' '=' type-expr
                ('policy'      '=' policy-expr)?
                ('retry'       '=' retry-expr)?
                ('map-request' '=' map-expr)?

capability-name ::= identifier ('.' identifier)+
policy-expr     ::= 'latest' | 'latest-per-key' '(' expr ')' | 'queue'
                  | 'debounce' '(' duration ')' | 'throttle' '(' duration ')'
                  | 'once'
retry-expr      ::= 'none' | 'linear' '(' int ',' duration ')'
                  | 'exponential' '(' int ',' duration ',' float ')'
duration        ::= int 'ms' | int 's' | int 'm'   ; 2147483647ms まで
map-expr        ::= record-literal       ; 高レベル effect → 低レベル形式への変換
```

### 1.5.2 意味

- effect は **値**（純粋なレコード）
- reducer は `emit name(args)` で放出
- 実行は **runtime の effect dispatcher**
- 実行前に **capability check**（未宣言なら**コンパイル時エラー**）
- 結果は `effect-name.ok($value, $input)` または `effect-name.err($error, $input)` として reducer に届く。
  `$input` は effect が emit されたときの入力の全体である（[§1.6.5](#_1-6-5-positional-binding)）
- `policy=latest-per-key(<expr>)` と `map-request` は effect 自身の式。どちらも
  effect の入力に適用されるため、`$1` が唯一の束縛であり、slot と `fn` は読めるが
  `$route` はここでは名前ではない
- そこでの `$1` は effect の `in=` が宣言する型を持つ。tile の `$1` がその tile の
  `in=` の型を持つのと同じである：`type UserQuery = {id: Text}` に対する
  `in=UserQuery` では、`$1.id` はフィールドを読み、`$1.idd` は
  [E0108](./errors.md#e0108-undef-member) になる。`in=Unit` と宣言された effect は
  引数なしで放出されるため、そこでは `$1` は束縛されず、読むと
  [E0103](./errors.md#e0103-undef-ref-undef-slot) になる
- 両者とも他の式と同様に検査される — key 中の未定義名は dispatch 時の実行時
  エラーではなく [E0103](./errors.md#e0103-undef-ref-undef-slot)
- effect の capability が [http.md §6.6.1](./http.md#_6-6-1-request-fields) に行を
  持つとき、`map-request` のレコードリテラルまたはマップリテラルが書くフィールドは
  その capability のリクエストに照らされる：リクエストに無いフィールドは
  [E0215](./errors.md#e0215-unknown-record-field)、値がその節の与える型でない
  フィールド（`decode`、http のリクエストの `headers`、`indexed.read` のクエリの
  `range`）と、キーで読む `indexed.read` に書かれた `Decoder.Text` /
  `Decoder.Bytes` は [E0201](./errors.md#e0201-type-mismatch)。`map-request` の
  無い effect は入力をそのままリクエストとしてハンドラに渡すので、その `in=` の
  レコードが宣言するこれらのフィールドも同じ型に照らされる：`storage.read` 上の
  `in={key: Text, decode: Text}` はその `Text` の位置で E0201 になる
- `latest-per-key` の key は `emit` が実行された地点で評価される。key が読む slot は
  reducer 本体のその文までの書き込みを反映し、それ以降の書き込みは反映しない
  （[http.md §6.4](./http.md#_6-4-cancellation)）
- `latest-per-key` の key は、それが走らせるリクエストの名前である：key が実行中の
  リクエストの key と `==`（[§1.9.4](#_1-9-4-演算子の型)）である emit はそのリクエスト
  を中断し、`==` でない emit はそれを走らせたままにする。key は Map の key が格納
  されるのと同じ書き方で書かれ（[標準ライブラリ §2.2.2](./stdlib.md#_2-2-2-set-t)）、
  その書き方は 2 つの型を除くすべての型で値を `==` のとおりに区別する — ただし宣言
  された型が何であれ、有限でない数は例外である。そのいずれかの key、またはフィールド・
  ペイロード・要素・`Map` の値にそのいずれかを持つ型の key は、key の位置で
  [E0233](./errors.md#e0233-policy-key-type) になる：
  - `Float`：`NaN` は 1 つの key だが自身と `==` ではなく、レコード・タプル・`List`・
    `Map` の値・バリアントの中では `NaN`、`Infinity`、`-Infinity` が 1 つの key になる
  - `File`：名前・サイズ・型が同じ 2 つの File は 1 つの key になるが、`==` は File と
    それ自身の間でしか成り立たない

- `Decoder` には `==` が無く（[§1.9.4](#_1-9-4-演算子の型)）、key は
  `Decoder.Json(T)` であるチェックを何も保たないので、`Decoder` である key、または
  `Decoder` を持つ key も E0233 になる
- それ以外の型はすべて key になる：`Text`、`Int`、`Bool`、`Time`、`Bytes`、
  `EffectId`、`Unit`、それらの上の `nominal` や refinement、そしてそれらから作られた
  レコード、タプル、`List`、`Map`、`Option`、`Result`、ユニオン —
  `latest-per-key({user: $1.user, page: $1.page})` はユーザーとページごとに 1 つの
  リクエストを走らせる。`Map` 自身の key も同じ書き方で格納されるので、`Map(Float, V)`
  はその値が key になるなら key になる。`Float` は `.show` を、`File` は
  `{name: $1.name, size: $1.size}` を通して key にする
- `duration` は `2147483647ms`、約 24.8 日までである。`timer` の間隔も同じ：ブラウザは
  それより長い待ち時間を保持できず、待たずに発火させる。そのため、超えるリテラル
  （`timer(3000000s)`）は書かれた位置でパースエラーになる。`exponential` の待ち時間が
  この上限を超えて伸びたときは、上限の長さだけ待つ
- effect は[標準 effect](./stdlib.md#_2-6-標準-effect)の名前（`navigate`・`navigate-replace`・
  `navigate-back`・`scroll-to`・`toast`・`confirm`・`log`）を名乗れない：ランタイムはマウント時に
  それぞれをそれ自身の名前で登録するため、その名前の宣言は決して実行されない
  （[E0234](./errors.md#e0234-reserved-effect-name)）

### 1.5.3 例

```kumiki fragment
effect loadUser  cap=http.get
                 in=UserId
                 out=Result(User, HttpError)
                 policy=latest-per-key($1)
                 retry=exponential(3, 200ms, 2.0)
                 map-request={url: "/api/users/{id}", params: {"id": $1.show}, decode: Decoder.Json(User)}

effect persist   cap=storage.write
                 in=Map(TodoId, Todo)
                 out=Result(Unit, Text)
                 policy=debounce(300ms)
                 map-request={key: "todos", value: $1}
```

---

## 1.6 リデューサレイヤ (`reducer`)

### 1.6.1 構文

```
reducer-def ::= 'reducer' identifier
                'on' '=' event-pattern
                'do' '=' do-block

event-pattern ::= ui-event | effect-event | timer-event | lifecycle-event | route-event
ui-event      ::= 'ui' '.' ui-kind '(' selector ')'
ui-kind       ::= 'click' | 'submit' | 'change' | 'input' | 'focus' | 'blur' | 'key' | 'hover'
selector      ::= tile-ref
tile-ref      ::= identifier ('#' identifier)?    ; TileName または TileName#id
effect-event  ::= identifier '.' ('ok' | 'err') '(' bind (',' bind)* ')'
timer-event   ::= 'timer' '(' duration ')'   ; intervalMs ごとに当該 reducer を発火
lifecycle-event ::= 'app.start' | 'app.stop' | 'app.error'
                  | 'app.visible' | 'app.hidden' | 'app.online' | 'app.offline'
                  | 'app.http-401' | 'app.http-403' | 'app.http-5xx'
                  | 'tile.mount' '(' identifier ')'
                  | 'tile.unmount' '(' identifier ')'
route-event   ::= 'route.enter' '(' string ')'
                | 'route.leave' '(' string ')'
                | 'route.error' '(' string ')'
bind          ::= '$'? identifier | '_'       ; identifier は小文字で始まる

do-block      ::= statement-list
statement-list ::= statement ((';' | newline) statement)*
statement     ::= assign | emit | let-stmt | if-stmt | match-stmt | for-stmt | block
assign        ::= lvalue ':=' expr
emit          ::= 'emit' identifier '(' (expr (',' expr)*)? ')'
let-stmt      ::= 'let' identifier '=' expr
if-stmt       ::= 'if' expr 'then' stmt-body ('else' stmt-body)?
match-stmt    ::= 'match' expr 'with' ('|' pattern '->' stmt-body)+
for-stmt      ::= 'for' identifier 'in' expr stmt-body
block         ::= '{' statement-list '}'
stmt-body     ::= block | statement-list   ; 改行ベース。`else` / `|` / `}` で停止
lvalue        ::= path
path          ::= identifier
                | path '.' field-name        ; field path（Option/Result は自動展開）
                | path '[' expr ']'          ; index/key path
```

**`ui.key`** は、タイルの中で押されたキーごとに reducer を実行し、キーを `$event.key` と `$event.code` で渡す。ただし、ユーザーの IME が受け取るキーは含まない。変換中に押されたキーと、変換を確定する Enter がそれにあたる。そのため Enter で送信するフィールドは、語がフィールドに入るまでは何も送信せず、その次の Enter で全体を送信する。Android のキーボードが受け取るキーはない。Enter はすぐに押され、ほかのキーには名前がなく、`$event.key` は `"Unidentified"` になる（[37-enter-sends-a-message](https://github.com/kumikijs/Kumiki/blob/main/packages/examples/features/37-enter-sends-a-message.kumiki)）。

**`stmt-body` の形**:
- 単一文: `if cond then x := 1 else x := 2`
- 多文 (block): `if cond then { x := 1; y := 2 } else x := 3`
- 多文 (改行): `else` / `|` / `}` / EOF に到達するまで改行/`;` 区切りで連続

block も文であり、文を書ける場所ならどこにでも書ける：`do=` の全体（`do= { x := 1; y := 2 }`）、別の文の後ろ、別の block の中。中の文は前後の文と順に実行され、スロットに書けるのは 1 回という制約（[§1.6.4](#_1-6-4-不変条件) 不変条件 4）でも前後の文と合わせて数える。

つまり 1 行レイアウトと block レイアウトを混在して書ける。改行ベースで書く場合は、後続文が次のキーワード（`else` 等）で止まる位置に来るよう改行を入れるだけで OK。

**`ui.focus`・`ui.blur`・`ui.change` はユーザーのものである。** ブラウザは、フォーカスのあるコントロールがページから取り除かれるとそこで `blur` と `change` を発火し、フォーカスが戻されると `focus` を発火する。コントロールを取り除く描画、隠す描画、動かす描画、作り直す描画は、これらの reducer をどれも走らせない：ユーザーはそこを離れていないからである。したがって、`ui.key` の reducer が Escape で隠す入力欄では、入力を保存する `ui.blur` の reducer は走らない。動かされた欄、隠された欄、作り直された欄にユーザーが入力していた文字は、描画が別の文字を与えない限りそこに残り、その欄の `ui.change` は、ユーザーがそこを離れるか Enter を押したときに一度だけ走る。欄を無効にする描画はユーザーをそこから出すので、その `ui.change` と `ui.blur` はページが描かれた後に走る。`auto-focus`（[フォーム §5.3.3](./forms.md#_5-3-3-auto-focus)）でフォーカスを得たコントロールは、その `ui.focus` を走らせる。

### 1.6.2 セレクタ

セレクタは **`TileName`** または **`TileName#id`** のみ（CSS 属性セレクタは廃止）。

```kumiki snippet
reducer add     on=ui.click(AddBtn)         do= ...
reducer toggle  on=ui.click(TodoRow)        do= ...
reducer login   on=ui.submit(form#login)    do= ... # ❌ 'form' は組み込み要素、tile 名ではない
```

組み込み要素（`button`, `input`, `form` 等）にイベントを直接バインドするには、**ラッパ tile を作る**：

```kumiki snippet
tile LoginForm = form(...) {id: "main"}

reducer doLogin
    on=ui.submit(LoginForm)         # tile 名で参照
    do= emit login({...})
```

**`TileName#id`** は、dispatch された要素の `{id}` プロップが `id` と一致する場合だけ subscription を発火させる。`TileName` だけの reducer は全インスタンスに対して発火するが、`#id` 付き reducer はランタイムが id 一致を確認した時のみ発火する。同じ組み込み要素をラップする tile が複数ある状況で意図を明示し、別の tile が誤って同じ reducer を起動するのを防ぐために使う:

```kumiki snippet
tile NewForm  = form(submit-text="add",  text=draft.new)  {id: "new"}
tile EditForm = form(submit-text="save", text=draft.edit) {id: "edit"}

reducer add  on=ui.submit(NewForm#new)   do= ...   # "new" form のみ
reducer save on=ui.submit(EditForm#edit) do= ...   # "edit" form のみ
```

`{id}` プロップは要素のネイティブ HTML `id` 属性としても出力される。[§1.6.4](#_1-6-4-不変条件) Invariant 3 のマルチ reducer ルールは引き続き適用され、同じイベントにマッチする `TileName` 単体 reducer と `#id` 付き reducer は定義順で実行される。

**コンテナへのセレクタは、そのイベントを reducer に渡す子孫に届く。** コンテナ種別の多くは自分自身では reducer にイベントを渡さない（`box` に `keydown` も `focus` も `submit` もなく、発火する `click` についても renderer は `onClick` を呼ばない）。そのため `ui.<ev>(<Container>)` は、`<ev>` の許可種別（[§W0212](./errors.md#w0212-ui-event-tile-mismatch-warning) の表）に該当する子孫すべてに配線される。`ui.hover` だけは制限がなく、`mouseenter` がバブルしないためコンテナ自身*と*各子孫の両方に配線される。

**コンテナに付けた `#id` は、dispatch する子孫を指す。** id は dispatch した要素と比較されるので、それは子孫の id（`id="save"` と `{id: "save"}` のどちらで書いてもよい）であり、コンテナ自身の id が一致するのはコンテナ自身にも配線されるイベントの場合だけである。`tile Toolbar = row(button(text="Save", id="save")) {id: "toolbar"}` では、`ui.click(Toolbar#save)` は Save ボタンで発火し、`ui.click(Toolbar#toolbar)` は決して発火しない — row をクリックすればそこで `click` は発火するが、row の renderer は `onClick` を呼ばないので、何も dispatch されないためである。`--strict-selector-id` の下では、このセレクタは [E0212](./errors.md#e0212-selector-id-mismatch-strict-selector-id-で-opt-in) になる。

**子孫の書き方は結果を変えない。** 子 tile を名前で参照する本体も、インラインの本体とまったく同じように（何段でも）辿られる。したがって次の 2 つは同じプログラムである:

```kumiki snippet
tile Leaf   = input(placeholder="type")
tile RefBox = box(Leaf)                          # tile 参照
tile Inline = box(input(placeholder="type"))     # 同じ木を直接書いたもの

reducer typed on=ui.key(RefBox) do= ...          # どちらでも input に配線される
```

subscription が届く tile を決めるのは、その子孫が「どの経路で描画されたか」であって子孫そのものではない。`RefBox` の*隣*に描画された `Leaf` はその内側ではないので、ハンドラを受け取らない。1 つの子孫に対して複数の外側 tile が同じイベントを subscribe している場合は、通常どおり [§1.6.4](#_1-6-4-不変条件) Invariant 3 が適用され、マッチしたすべてが定義順で発火する。

同じイベントのハンドラを、その子孫 tile の*呼び出し側*（`Btn {onClick: r}`）に書いた場合、持ち上げられた subscription は置き換えられずに**結合される**：`r` と外側の各 tile の reducer がすべて定義順で発火する（[§1.7.3](#_1-7-3-event-handler-props)）。したがってコンテナへの subscription は、そのイベントを reducer に渡す子孫の*すべて*に届き、自分のハンドラを持つボタンも例外ではない：チェックボックスと削除ボタンを持つ行に対する `ui.click(TodoRow)` は、その両方で実行される。行全体ではなく、そのイベントが意味する最も狭い tile を subscribe すること — `tile TodoCheck = check(...)` に対する `ui.click(TodoCheck)` のように。

### 1.6.3 lvalue の意味論

lvalue は **path** であり、ネストしたフィールドや Option の中身を直接書き換えられる。コンパイラが immutable update に展開する。

path が取れるステップは**閉じた集合**である：フィールド（`.name`）、インデックス（`[key]`）、そして `Option` / `Result` への `.get`、またはすべての variant がそれらのタグであり、それとして読まれるユニオンへの `.get`（[E0108](./errors.md#e0108-undef-member)）の3つ。それ以外は lvalue ではない。特に標準ライブラリのメンバーは lvalue ではなく、`name.length := 9` は書き込みではなく [E0602](./errors.md#e0602-unassignable-member) である。そもそもそうした書き込みには意味が無い：メンバーはレシーバから値を導出するものなので、代入が着地すべき場所がレシーバ内に存在しない。ユニオンにもフィールドは無い。variant はペイロードを位置で持つからである。したがってユニオンへのフィールドのステップは何も指さない：`type U = A(Int) | Z` のもとで、`u.a := v` は読み取り `u.a` と同じく [E0108](./errors.md#e0108-undef-member) であり、そのメンバーを通るステップは他のレシーバと同じく E0602 であり（`u.show := 1`）、`u.length` のようにそのメンバーでない名前も E0108 である。ある variant のペイロードがフィールドとして宣言する名前でも同じである：ステップが読むのは variant でペイロードではないので、`type P = A({x: Int}) | Z` に対する `p.x` は、読んでも書いても E0108 である。ペイロードは `match` で読み、ユニオンは丸ごと書く（`u := A(n)`）。

```kumiki snippet
# これらの reducer 文は:
todos[id].done := true
editor.title := "New"
editor.get.body := "Body"        # Option 経由（コンパイラが Option.map に展開）

# 内部的にこう展開される:
todos := todos.update(id, $1.copy(done=true))
editor := editor.copy(title="New")
editor := editor.map($1.copy(body="Body"))
```

**`.get` 経由は安全**: Option が `None` のときの代入は no-op（panic しない）。明示的に panic させたい場合は `editor := Some(editor.get.copy(body="Body"))` と書く。`.get` は読み取り時と同じ多相 unwrap（[標準ライブラリ §2.2.4](./stdlib.md#_2-2-4-option-t)）であり、`Result` も同様に振る舞う — `Ok` の payload を書き換え、`Err` は素通りする。安全なのは*代入*だけである点に注意: 右辺が `None` の `editor.get` を読めば従来どおり panic する。

**インデックスのステップはレシーバ内の場所を指し**、何を指すかはレシーバによって決まる：

- **`Map(K, V)`** — そのキーのエントリで、インデックスは読み取りでも書き込みでも `K` である（それ以外は [E0201](./errors.md#e0201-type-mismatch)）。キーは `K` の値と同じように受け入れられる（[§1.3.5](#_1-3-5-型の一意化)）：`TodoId` と `PostId` がどちらも `nominal Text` と宣言されていれば、`PostId` は `Map(TodoId, V)` のキーではなく、`TodoId`、`Text`、リテラル `"t1"` はキーである。`m[k] := v` はエントリを挿入または置換し、`m[k].f := v` はエントリのフィールドへ書き込む。`k` が存在しなければ、展開先の `update` と同じく何も書き込まない。存在しない `k` での読み取り `m[k]` は、List の末尾より先のインデックスと同じく **panic** になる（[ライフサイクル §7.2.2](./lifecycle.md#_7-2-2-unexpected-errors-panic)）：それが返せる `V` がないからである。そこで `None` を返す読み取りは `m.get(k)` である。タイルではこの読み取りはレンダー中に走るので、存在しないキーは初回を含めそのレンダーを panic させる：最も近い `error-boundary` が fallback を表示し、無ければ組み込みの panic 表示がページを置き換える（[ライフサイクル §7.3](./lifecycle.md#_7-3-エラー境界-タイル単位)）。存在しないかもしれないキーをタイルで読むには `m.get(k)` か `m.get-or(k, d)` を使う。
- **`List(T)`** — その位置の要素で、インデックスは `Int` である（それ以外は [E0201](./errors.md#e0201-type-mismatch)）。`xs[i] := v` は同じ長さの新しい `List` の中で `i` の要素を置き換え、`xs[i].f := v` はその要素を通して書き込む。どの階層も形を保つ。要素を指さないインデックス — 末尾より先、または負の `i` — は **panic** である（[ライフサイクル §7.2.2](./lifecycle.md#_7-2-2-unexpected-errors-panic)）：その reducer の書き込みはロールバックされ、`app.error` が走る。読み取り `xs[i]` も同じインデックスで panic するので、`:=` の両側は一致する。そこで panic せずに `None` を返す読み取りは `xs.get(i)` である。リストを伸ばすには `xs := xs.push(v)` と書く。
- **`Set(T)`** — 何も指さない。Set にあるのは所属だけで場所は無いので、`s[x] := v` は [E0602](./errors.md#e0602-unassignable-member)、読み取りの `s[x]` は [E0232](./errors.md#e0232-index-into-set) である。所属は `.has` で読み、`.add` / `.remove` / `.toggle` で変える（[標準ライブラリ §2.2.2](./stdlib.md#_2-2-2-set-t)）。
- **それ以外の型** — 何も指さない。レコード、スカラー（`Int`、`Text` など）、`Option`、`Result`、`Tuple`、ユニオンにはインデックスが指す場所が無いので、そこへのインデックスのステップも [E0602](./errors.md#e0602-unassignable-member) であり、そのステップの位置で報告される：レコードへの `r["a"] := v`、`Int` への `n[0] := v`、そして要素が `Int` である `List(Int)` への `xs[0][0] := v`。レコードのフィールドはフィールドのステップ（`r.a := v`）で、`Option` / `Result` のペイロードは `.get` を通して書き、それ以外は値全体を置き換える（`n := v`）。`Text` のリテラルのキーで読むと、レコードと `File` はキーが名指すフィールドになり、フィールドのステップと同じく検査される：`cfg["label"]` は `cfg.label` と同じ型を持ち、`file["name"]` は `Text` であり、`cfg["nope"]` は `cfg.nope` と同じくキーの位置で [E0108](./errors.md#e0108-undef-member) になる。キーが読むのはフィールドだけでメンバーは読まないので、`cfg["show"]` も E0108 である。レコードへのほかのキーは 1 つのフィールドを名指さない：計算された `Text` のキーでの読み出しは型の無い値で、`Text` でないキー — `cfg[0]`・`cfg[true]`・`Int` の `n` による `cfg[n]` — は [E0238](./errors.md#e0238-unindexable-read) である。型が決められないキーは報告しない。ほかのどれにも読み出しが答える値は無い：`Int` への `n[0]`、`Text` への `t[0]`、`Option` への `o[0]`、計算されたキーによる `file[k]` は [E0238](./errors.md#e0238-unindexable-read) である。

この名前は予約語ではなくディスパッチされる: `get` という名前のフィールドを持つレコードに対しては、`rec.get.title := v` はそのフィールドへの書き込みになる。左辺と右辺は `.get` を同じ規則（レコード自身のフィールドが優先、それ以外は unwrap）で解決する。

`Option` か `Result` として読まれるプログラム自身の union ([標準ライブラリ §2.2.3 の dispatch 規則](./stdlib.md#_2-2-3-list-t)) は、`.get` を通した書き込みでもその型と同じに扱われる: 書き込む値は `Some` / `Ok` の payload の型に照らされ、`.get` の後の各ステップはその payload 自身の型に照らされる。`type Job = Ok({done: Int, note: Text}) | Err(Text)` のとき、`job.get.note := 5` は [E0201](./errors.md#e0201-type-mismatch) `Expected Text but got Int` になり、`job.get := {done: "no", note: "x"}` は `"no"` の位置で E0201 になる。`get` という名前のフィールドを宣言する payload は、上の規則どおりそのフィールドとして書き込まれる。どちらとしても読まれない union には書き込みを通す `.get` がない ([E0108](./errors.md#e0108-undef-member))。

`bind=` が `.get` を経由する場合、それは書き込みであると同時に **読み取り** でもあるため、値が空のときは panic する: `draft = None` の状態で `input(bind=draft.get.title)` は初回レンダーで失敗し、アプリはマウントしない。tile の他の `.get` 読み取りと同様に（[W0238](./errors.md#w0238-unguarded-get-warning)）、Option の `match` を通すか `when(draft.is-some, …)` の内側で到達させ、アームの中でも slot のパスを bind すること：`| Some(_) -> input(bind=draft.get.title)`。アームが束縛する名前は値であって場所ではないので、`| Some(d) -> input(bind=d.title)` は [E0229](./errors.md#e0229-bind-target-not-slot) になる。インデックスを通るステップも同じく読み取りである：`i` が `rows` のどの要素も指さない間、`input(bind=rows[i].title)` は読み出し `rows[i].title` と同じく描画を panic させる（[フォーム §5.1](./forms.md#_5-1-個別入力の双方向束縛)）。

**`.copy(field=value, ...)`**: record の immutable update を行うショートカット。method 呼び出しに見えるが、内部的には named-arg を集めて `recordCopy(rec, {field: value, ...})` に展開される。取るのは field だけなので、`p.copy(q)` や `p.copy()` は [E0213](./errors.md#e0213-call-arity-mismatch) になる。複数 field を 1 度に更新できる：

```kumiki snippet
editor := editor.copy(title="New", body="Body", updatedAt=now)
issue.copy(status=Done, priority=High)
```

### 1.6.4 不変条件

1. **純粋関数**: 入力 = (slot 集合, event payload)、出力 = (新 slot 値, emit 集合)
2. **effect の直接実行は不可**。`emit` で放出のみ
3. **同一 event にマッチした複数 reducer は定義順で実行**
4. **同じ lvalue path に対する書き込みは 1 reducer 内で 1 回まで** (path-shape granularity, E0601)
   - 重複判定は path の **形** で行う。`issues[k].status` と `issues[k].updatedAt` は別 path → 共存可
   - 同じ shape を 2 回書くのは違反: `x := 1; x := 2` ✗
   - `if/match` の **排他分岐内では各分岐ごとに独立にカウント**。同じ shape を then と else の両方で書いても OK（実行時はどちらか一方しか走らない）
   - 例:
     - `issues[iid].status := s; issues[iid].updatedAt := now` ✓ (異なる field path)
     - `if cond then x := 1 else x := 2` ✓ (排他分岐)
     - `x := 1; x := 2` ✗ (同 path シーケンシャル)
     - `if cond then x := 1 else x := 2; x := 3` ✗ (排他分岐合算後にさらに同 path)
   - 同じ shape でも index 値が違う (`m[k1]` と `m[k2]`) のは静的判定不能なため 1 write として扱う（厳しい側）。複数 key を更新したい場合は `for` ループを使う
5. **`fn` 呼び出しは可能**（純粋なので安全）
6. **バッチは全部通るか全部通らないか**: どれか 1 つの slot の新しい値が、slot の宣言時の初期値と同じところを除いて、その型の refinement に違反したら、その reducer 適用は丸ごと破棄される — slot 書き込みなし、`emit` なし、`stop-timer` なし — そして拒否が報告される（[batching](./runtime.md#a-batch-commits-all-or-nothing) 参照）。到達しうる境界はプログラム側の責任である。ガードは自分で書く
   - `Volume = nominal Int where between(0, 11)` に対する `volume := volume + 1` は 11 で ✗（拒否され、報告される）
   - `if volume < 11 then volume := volume + 1` ✓
7. **slot の読みは、同じ本体がその slot に最後に書き込んだ値を読む。** 読みがどこにあっても同じ：`match` の arm、文としての `if` / `match`、`let … in` の本体、メソッドの述語や要素ラムダ（`names.filter($1 == noteKey)`）、本体の直下。`noteKey := "b"` の後に実行される `noteKey` の読みは、その適用の中ではすべて `"b"` になる。その適用の中でその slot への書き込みがまだ一つも実行されていないうちに実行される読みは、reducer が始まったときに slot が持っていた値を読む。

### 1.6.5 positional binding

| 構文 | 意味 |
|---|---|
| `$1`, `$2`, ... | `effect-event` の bind 順、`fn` 内では引数順、**tile 内ではその tile の `in=` 引数**（`$1` のみ — tile が取る positional 引数は1つ）、effect の `map-request` と `latest-per-key` の key 内ではその effect の `in=` の入力（`$1` のみ、[§1.5.2](#_1-5-2-意味)） |
| `$el` | `ui.*` イベントの発火元 tile の `{...}` props と、イベントがそれに加えるもの（[標準ライブラリ §2.3.12](./stdlib.md#_2-3-12-what-an-event-carries)） |
| `$event` | `app.error`、`route.error` のペイロード。`ui.*` イベントでは `$el` と同じレコード |
| `$route` | route.enter / route.leave / route.error 時の Route と、link のプリフェッチ対象 — それ以外では束縛されない（[ルーティング §3.4](./routing.md#_3-4-ルートライフサイクル)）。他の reducer は `route` slot を読む |

後ろの 3 つのうちどれが束縛されるかは、reducer のトリガで決まる：

| トリガ | `$el` | `$event` | `$route` |
|---|---|---|---|
| `ui.<event>(<Tile>)` | あり | あり | — |
| `<effect>.ok` / `<effect>.err` | — | — | — |
| `timer(<duration>)` | — | — | — |
| `app.error` | — | あり | — |
| それ以外の `app.*`、`tile.mount`、`tile.unmount` | — | — | — |
| `route.enter`、`route.leave` | — | — | あり |
| `route.error` | — | あり | あり |

トリガが束縛しない `$el` / `$event` の読み取りは **E0245**、`$route` の読み取りは **E0119** である。effect が渡す値は、代わりにトリガで名前を付ける：`on=load.ok($value, $input)`。トリガ以外からも呼ばれる reducer は、その呼び出し元にも合わせて検査される：tile のハンドラ prop は `$el` と `$event` を渡して `$route` を渡さず、[`confirm`](./stdlib.md#_2-6-標準-effect) の `onYes` / `onNo` はどれも渡さず、link の[プリフェッチ](./routing.md#_3-8-prefetch)は `$route` だけを渡す。

これ以外の `$` の名前は束縛されない。現在時刻は `now` である（[stdlib.md §2.4.2](./stdlib.md#_2-4-2-時刻)）ので、`$now` は未定義の参照（**E0103**）になる。

> **`effect-event` のトリガはこれらの名前を束縛できない。** コンパイラは `$el` / `$event` / `$route` をどの reducer の body でも予約し、body が名指ししたものにトリガのペイロードが持っている値を種として与える。したがってこの名前を取る束縛は同じ名前の2つ目の宣言になり、`on=load.ok($el, _)` は **E0121** である。番号付きの束縛はこれまでどおり束縛できる — 他に宣言する者がいないからである。

> **bind list の名前は互いに異なっていなければならない。** bind list はペイロードの positional を順に名指すので、2つの束縛が同じものを名指すと、もう一方の positional は読む手段を失う — `on=load.ok(dup, dup)` は **E0123** である。`_` は何度書かれても対象外であり、位置を飛ばすのではなく占める：reducer が読まない positional のための綴りがそれである。

> **束縛は小文字で始まる。** 束縛はその位置にあるものに名前を付けるだけで、何も検査しない。そこに variant を書いた `on=load.ok(None, _)` はすべての `ok` で動いてしまうので、**E0130** である。ペイロードを束縛し、body で `match` する。

> **最初の束縛は effect の `out=` が宣言する型を持つ。** `out=Result(T, E)` なら `load.ok($v, _)` は `$v : T` を束縛し、`Result` 以外の `out=` では `.ok` の値全体になる。したがって別の型の slot への `session := $v` は **E0201** であり、`$v` へのメンバ呼び出しはその型の slot に対するのと同じく `T` から答えが決まる。リクエストの `decode` が `Decoder.Bytes` であるときの `Text` のように、capability の組み込みハンドラが渡さない `T` は **E0310** である。`.err` では、storage / session / indexed の capability の effect が `$e : Text` を束縛する。これらの effect は失敗のメッセージを渡す（`map-request` やホストの provider が例外を投げた場合も同じ。[ストレージ Effect](./http.md#_6-7-storage-effects)）ので、`problem := $e` はそれを格納し、`$e.message` は **E0108** になる。その `out=` もそう宣言しなければならない — `Result(T, Text)` であり、それ以外の `E` は **E0306** である。それ以外の capability の `.err` は `out=` から型付けされない。HTTP ハンドラは `{status, message, body}` レコードを渡し（HTTP のリクエストを送る effect の `out=` はそれを、`HttpError` に代入可能な `E` を持つ `Result(T, E)` として宣言し、そうでなければ **E0307** である）、カスタム capability の値はその provider が決める（[標準 capability](./stdlib.md#_2-5-standard-capabilities)）ため、そこでの `$e` の読み取りは検査されない。標準 effect は `Unit` を返し、`{message: Text}` で失敗するので、その束縛はこの 2 つの型を持つ（[標準ライブラリ §2.6](./stdlib.md#_2-6-標準-effect)）。

> **2つ目の束縛は effect が emit されたときの入力であり、`in=` が宣言する型を持つ。** 標準 effect のものは、[標準ライブラリ §2.6](./stdlib.md#_2-6-標準-effect) が与える `in=` である。入力の全体であって、`latest-per-key` policy がそこから読むキーではない。`effect updateNote … in=Note … policy=latest-per-key($1.id)` なら `updateNote.ok(_, $note)` は `$note : Note` を束縛し、ノートの id は `$note.id` である。`Map(NoteId, Note)` に対する `notes.has($note)` は **E0201**、`$note.idd` は **E0108** になる。id を束縛するのは、入力が id そのものである effect（`in=NoteId`）だけである。何も渡さない emit（`in=Unit` の effect）の入力は `()` である。

> **`$route` は `Route` であり、panic の `$event` は型を持つ。** `route.enter` / `route.leave` / `route.error` の reducer では、`$route` は標準の `Route` 型を持つ —— `route` slot がどこでもそうであるように（[ルーティング §3.2](./routing.md#_3-2-current-route-state)）。それ以外のトリガの[プリフェッチ](./routing.md#_3-8-prefetch)対象は、それを宣言された型なしで読む：自分のトリガで発火したときは空だからだ。`app.error` reducer の `$event` は標準の `PanicInfo` であり、`route.error(<pattern>)` reducer のものは `RouteErrorInfo` —— 同じフィールドに、その reducer が指す `pattern` が乗ったもの —— である（[ライフサイクル §7.2.3](./lifecycle.md#_7-2-3-the-app-error-reducer)）。したがって `Int` の slot への `n := $route.path` は **E0201** であり、`$event.mesage` は **E0108** である。

> **`ui.*` トリガの `$el` と `$event` は tile が型を与える。** どちらも同じ 1 つのレコードを指す：イベントが発火した要素のデータ prop と、イベントが加えるフィールドであり、後者は tile の種類とイベントごとに [標準ライブラリ §2.3.12](./stdlib.md#_2-3-12-what-an-event-carries) に挙げる。したがってテキストの `input` に対する `ui.input(Field)` では、`Int` の slot への `n := $event.value` は **E0201** であり、`$event.vaule` は **E0108** である。どの要素も何も渡さない reducer、たとえばどのハンドラ prop も名指さない `ui.click(_)` の reducer は、どちらも宣言された型なしで読む。

> **`fn` 内の positional は引数である。** `$1` は1番目の引数、`$2` は2番目の引数で、値も型もその引数が宣言するものと同じである。したがって `fn plus(a: Int, b: Int) -> Int = $1 + $2` は `a + b` である。positional は引数1つにつき1つだけあり、引数を持たない `fn` の `$1` や、引数が1つの `fn` の `$2` は未定義参照（**E0103**）になる。body 内のフラグメントは自分の `$1` / `$2` を束縛し、それが `fn` のものを隠す：`fn dbl(xs: List(Int)) -> List(Int) = $1.map($1 * 2)` では、レシーバは `xs` で、フラグメントの `$1` は各要素である。

### 1.6.6 例

```kumiki fragment
reducer addTodo
    on=ui.submit(NewTodoForm)
    do= let id = TodoId.fresh()
        todos[id] := {id, text=draft, done=false, createdAt=now}
        draft := ""
        emit persist(todos)

reducer toggle
    on=ui.click(TodoCheck)
    do= todos[$el.todoId].done := not todos[$el.todoId].done
        emit persist(todos)

reducer loaded
    on=loadUser.ok($user, $id)
    do= users[$id] := Loaded($user)

reducer editTitle
    on=ui.input(TitleInput)
    do= editor.get.title := $event.value
```

### 1.6.7 スコープとシャドーイング {#_1-6-7-scoping-and-shadowing}

すでにスコープにある名前の上に宣言された名前は、それを**シャドーイング**する。宣言より下のすべての読みは内側の束縛であり、内側を宣言したスコープが終われば外側が戻る。束縛するすべての形がこの規則に従う — `let` 文、`for` の束縛、match のアームのパターン、そして `let … in` 式（[§1.9](#_1-9-式言語)）である。シャドーイングする束縛の型は、それ自身の値だけから決まる。その型が決められないとき、その束縛を読む式の型は決められないままであり、シャドーイングされた slot や束縛の型になることはない。

スコープは reducer の body と、その中の入れ子になった各文の body である：`for` の body、`if` の各分岐、catch-all の `_` を含む match の各アーム、そして文として書いた block。そこで宣言された束縛はそのスコープとともに終わる。

名前を束縛する式も、どこに書かれていてもそれ自体がひとつのスコープである：`let … in` の body、`match` 式の各アーム — 値のものも tile のものも — 、そして tile の `for` の body。束縛は式とともに終わるので、その後での読み — 後の文やオペランド、tile の兄弟の引数の中 — は [E0103](./errors.md#e0103-undef-ref-undef-slot) である。読みを式の中へ移す。`let … in` が束縛する値は、代わりに両方の読みから見える場所で束縛してもよい：reducer では `let` 文で、`fn` や slot の初期化式では両方の読みを囲む 1 つの `let … in` で、tile では両方の読みを `in=` を宣言した tile の中へ移してその値を渡すことで。`app.init` の各要素は式を共有しないので、そこでは読みを `let … in` の中へ移すしかない。

宣言の右辺は、それが宣言する名前がスコープに入る**前**に評価される。したがって `let n = n + 1` は、宣言しようとしている束縛ではなく、シャドーイングする側の束縛を読む。

**横に並んだ**束縛どうしは、シャドーイングの関係ではなく対等である。入れ子にするものが何もないからである：ひとつのパターンの2つの束縛（`Both(a, a)`）は [E0122](./errors.md#e0122-duplicate-pattern-bind) であり、`effect-event` の束縛リストも同じ形である（[E0123](./errors.md#e0123-duplicate-effect-bind)）。そこで繰り返された名前はシャドーイングではなく、パターンやトリガが読めなくしてしまった値である。

`let` は [positional binding](#_1-6-5-positional-binding) の名前を取ってよい。これらも他と変わらない宣言なので、`let` が下のすべての読みで勝つ — トリガが `$route` を束縛しない reducer での `$route` も含めて、それはペイロードの読みではなくその `let` の値である（[E0119](./errors.md#e0119-route-bind-out-of-scope)）。この名前を取れない唯一の位置が `effect-event` の束縛である（[E0121](./errors.md#e0121-reserved-bind-name)）。束縛リストはペイロードの positional に名前を与えるものなので、`$el` を取る束縛には、それが表す positional を置く場所が残らない。

```kumiki fragment
reducer shadowing
    on=ui.click(Btn)
    do= let $el   = "chosen"                # positional binding に勝つ
        let label = "first"
        let label = label + "+second"       # 右辺は上の `let` を読む
        for label in tags { hits := hits + 1 }   # 束縛はループの内側だけ
        note := label + "/" + $el           # "first+second/chosen"
```

---

## 1.7 ビューレイヤ (`tile`)

### 1.7.1 構文

```
tile-def     ::= 'tile' identifier
                 ('in' '=' type-expr)?
                 ('sub-routes' '=' route-map)?
                 ('error-boundary' '=' identifier)?
                 ('scroll-restoration' '=' bool)?
                 '=' tile-expr

tile-expr    ::= tile-call
               | match-expr
               | control-flow
               | '()'                        ; 何も描画しない

tile-call    ::= identifier '(' (tile-arg (',' tile-arg)*)? ')' ('{' prop (',' prop)* '}')?
tile-arg     ::= (identifier '=')? expr
prop         ::= identifier ':' expr

control-flow ::= when-expr | for-expr | if-expr
when-expr    ::= 'when' '(' expr ',' tile-expr ')'
for-expr     ::= 'for' identifier 'in' expr tile-expr
if-expr      ::= 'if' expr 'then' tile-expr 'else' tile-expr

match-expr   ::= 'match' expr 'with' match-arm+
match-arm    ::= '|' pattern '->' tile-expr
pattern      ::= identifier
               | identifier '(' bind (',' bind)* ')'
               | '_'
```

**名前付き引数と `{ … }` — 1 つの prop**:
- 同じ名前の名前付き引数と `{ … }` の項目は、どちらで書いても**1 つの prop** である：`modal(text("x"), open=false)` と `modal(text("x")) {open: false}` は同じに描画される。これはどの builtin でも、その builtin が読むどの prop でも成り立つ —— 種類が自分で取るもの（`modal` の `open`、`select` の `options` と `bind`、`list` の `ordered`、`button` の `text` と `type`、`link` の `prefetch` など）も、[標準ライブラリ §2.3.10](./stdlib.md#_2-3-10-props-の共通仕様) の共通 prop と同じである —— そして `kumiki check` も描画と同じ読み方で prop を読む。1 つの呼び出しが両方を書いたときに読まれるのはブロックの値である。builtin の内容は prop ではない：位置引数の内容は `( … )` からだけ読まれ、値 builtin がそれ以外に内容を取る名前付き引数は、次に述べるとおり prop と同じに読まれる。`button` のラベルも同じに読まれ、`button` の呼び出しそのものでは、その `text` はどちらの書き方でも 1 つの prop なので、`button() {text: "Save"}` も `button(text="Save")` と同じく `Save` を表示する。ただし user tile の呼び出し側が、その tile が描画するボタンのラベルを変えることはない：`tile Ghost = button(text="Ghost")` に対して `Ghost {text: "Other"}` も `Ghost(text="Other")` も `Ghost` と表示する（[§1.7.3](#_1-7-3-event-handler-props)）。tile-test の `expect` ツリーではブロックは比較されないので、`kumiki check` もそのツリーの prop を名前付き引数だけから読む（[テスト §8.4](./testing.md#_8-4-tile-snapshot-tests)）。値 builtin の名前付きの内容は prop ではなく内容なので例外である：そこでの `label() {text: "A"}` は `text: "A"` を主張し、builtin が読まないブロックの `text` は `text=` と同じくそこでも E0129 になる。

**builtin の内容 — 位置引数**:
- テキスト系 builtin（`text("Home")`, `heading("Hi")`, `code("…")`）の内容は `( … )` に書く最初の**位置**引数である。名前付き引数はどこに書いても prop である — `heading(level=2, title)` が表示するのは `title` で、`level` は prop のまま。
- `button` のラベルは名前付き引数 `text=` である。（`button` は props ブロックの `{text: "Save"}` も受け付け、どちらも同じノードにコンパイルされる。）`link` と `label` はどちらでも取る：最初の位置引数（`link("Home", to="/x")`、`label("Name")`）、それが無ければ `text=`（`link(to="/x", text="Home")`）。したがって `editable` と同じく、位置引数と並べた `text=` は読まれない。この `text=` は、`image` の `src=`、`icon` の `name=` と同じく、同じ名前の `{ … }` の項目と 1 つの引数である：`label() {text: "Name"}`、`link(to="/x") {text: "Home"}`、`image(alt="Logo") {src: "logo.png"}`、`icon() {name: "plus"}` は `text=`・`src=`・`name=` で書いたときと同じに描画され、1 つの呼び出しが両方を書いたときに内容になるのはブロックの値である。builtin が読まない引数を内容として書くと —— 2 つ目の位置引数、位置引数の無いテキスト系 builtin の `text=`、`link` / `label` / `editable` で位置引数と並べた `text=`、または `bind=` を持ち slot を表示する `editable` の内容（`text` は `text=` で書いてもブロックに書いても同じ）—— [E0129](./errors.md#e0129-unrendered-arg) になる：`text=` は `button` / `link` / `label` / `editable` のラベル引数であり、テキスト系 builtin では prop である。
- 位置引数を子として描画する builtin はコンテナである：`page`・`region`・`row`・`column`・`stack`・`overlay`・`grid`・`box`・`card`・`panel`・`scroll`・`form`・`fieldset`・`list`・`list-item`・`table`・`table-head`・`table-body`・`table-row`・`table-cell`・`modal`・`drawer`・`tooltip`・`popover`・`details`。値 builtin（`text`・`heading`・`markdown`・`code`・`editable`・`label`・`link`・`image`・`icon`）でもないそれ以外の builtin —— `button`・`input`・`progress`・`divider` など —— は位置引数を tile でも値でも描画しないので、そこに書いたものは [E0129](./errors.md#e0129-unrendered-arg) になり、builtin が代わりに表示するものを名指す（`button(text="Go")`、`progress(value=…)`）。tile はコンテナの中でその隣に置く。コンテナの位置引数は、tile —— `tile-expr` か、定義済み tile の名前（名前だけでも呼び出しでもよい：`leaf`、`leaf()`）—— のときにだけ描画される。プログラムが定義する tile の名前は、大文字小文字にかかわらず、また同じ名前を持つものが他にあっても、そこではその tile である：同じ名前の slot や `fn`（[E0007](./errors.md#e0007-duplicate-definition) は層ごとに定義を数えるので許される）、あるいはスコープにある `let` / `for` / `match` の束縛である。したがって `slot leaf` の横でも `column(leaf)` は tile を描画し、`column(Leaf)` が `Leaf` を描画するのと同じである。束縛が定義をシャドーしない唯一の場所である（[§1.6.7](#_1-6-7-scoping-and-shadowing)）：そこに書いた値は何であれ何も描画せず E0128 になるので、tile がその名前の成り立つ唯一の読みだからである。名前は何も渡さずに呼んだ tile なので、`in=` を宣言する tile はそこで [E0213](./errors.md#e0213-call-arity-mismatch) になり、その本体は呼び出しと同じく自分のスコープを読み、子の周りの束縛は読まない。値の位置（`text(leaf)`・`Card(leaf)`・名前付き引数）では名前は値である。そこに書いた値 —— `column(text("a"), 42)`、slot、`column(let x = 42 in Card(x))` —— は何も描画せず [E0128](./errors.md#e0128-value-as-child) になる：tile で表示する（`text(n.show)`）か、値を使う位置に直接書く。それを計算する `fn` も、呼び出しが値なので同じ位置で呼ぶ：`column(greeting())` は E0128 で、`column(text(greeting()))` や `column(Card(f()))` なら描画される。値の位置（値 builtin の内容、ユーザー tile の入力、名前付き引数）では `let` は値であり、値として検査される。tile 本体と `when` / `if` / `for` / `match` の腕はそれ自体が `tile-expr` なので、そこでの `let` はパースエラーになり、そこに書いた名前は tile 呼び出しとして読まれる：そこで名指した値 —— `when(c, total)`、`if c then greeting() else Header`、`for x in xs x` —— も E0128 になる。組み込み tile の名前はコンテナの中では値なので、`column(divider)` は何も描画せず E0128 になる（`divider()` と書く）。腕や本体の中では呼び出しとして読まれる（`when(c, divider)`）。スコープ内に同じ名前の値があれば、どちらの位置でもその値である（[§1.6.7](#_1-6-7-scoping-and-shadowing)）：`for spinner in xs when(c, spinner)` も E0128 になり、`spinner()` は builtin である。

**`when(cond, tile)` のセマンティクス**:
- `cond` が真 → `tile` をレンダリング
- `cond` が偽 → **当該子要素を tree から省略**（兄弟への影響なし）
- 親 tile が `column(A, when(c, B), C)` の場合、`c=false` なら `[A, C]` がレンダリングされる
- ランタイムは null/undefined 子を skip するため、`when` で「空欄」を生む安全な手段

**`if` と `match` の値文脈 vs tile 文脈**:
- tile 引数が tile になるのは、**位置引数を内容として読まない builtin の位置引数**だけである —— `text`・`heading`・`markdown`・`code`・`editable`・`label`・`link` 以外のすべての builtin。それを描画するのはコンテナ（`column`, `row`, `card`, `box` 等）だけで、それ以外（`button`, `progress`, `image` 等）では tile でも値でも [E0129](./errors.md#e0129-unrendered-arg) になるが、どの tile もそこで構文解析できるように tile として読む。そこでは `if` と `match` は tile 式（`TileIf` / `TileMatch`）で各 arm は tile を返し、`(` か `{` が続く builtin 名はその builtin の呼び出し、大文字始まりの名前は user tile になる —— ただし tile がその名前を持たないところでは、下のコンストラクタの項のとおり、その名前の変種のコンストラクタである。`(` が続くそれ以外の小文字始まりの名前はそこでは式として構文解析されるが、コンテナの中では、名前だけで書いたときと同じく、同じ名前の値や `fn` があっても、プログラムがその名前で定義する tile の呼び出しである：`column(leaf())` は `column(Leaf())` が `Leaf` を描画するのと同じく `leaf` を描画し、`column(needs(n))` は `n` を tile の入力として渡し、同名の `fn` が呼ばれるのは値の位置（`text(leaf())`）だけである。そうなるのはこの呼び出しの形だけで、prop ブロックや名前付き引数を付けたもの（`leaf() {pad: "lg"}`、`leaf(onClick=r)`）はパースエラーになるので、それらを渡す tile は大文字始まりの名前で定義する。組み込み tile の名前の呼び出しは、プログラムがその名前の tile を定義していても、そこではその builtin の呼び出しである：`tile divider` があるとき、`column(divider)` はプログラムの tile を、`column(divider())` は builtin を描画する。tile を名指さない小文字の呼び出しは値であり、コンテナの中では [E0128](./errors.md#e0128-value-as-child) になる。
- それ以外の tile 引数はすべて値である：値 builtin が位置引数から読む内容、user tile の入力、そして名前が何であれ**すべての名前付き引数**。そこでは `if` と `match` は値式（`IfExpr` / `MatchExpr`）で各 arm は値（Text, Int, variant 等）を返し、呼び出しは呼び出しであり（`Say(label("x"))` は `fn` `label` の戻り値を渡す。同名の `fn` が無いところで builtin tile の名前を呼ぶと [E0116](./errors.md#e0116-undef-call-undef-variant-undef-qualifier)、値 builtin の内容では [E0236](./errors.md#e0236-tile-as-content) になる）、大文字始まりの名前で始まる式は式である（`selected=All == filter`）。これ以外の形は [§1.7.3](#_1-7-3-event-handler-props) のものだけである：位置引数を内容として読まない builtin のイベントハンドラとして書いた大文字始まりの名前は tile call になり、どの tile でも、引数か props を伴う brace 形式で書いたハンドラ（`Bump {x: 1}`、`Bump(1) {}`）もまた tile call であり、[E0201](./errors.md#e0201-type-mismatch) になる。
- `when` と `for` には値の形が無いので、どこに書いても tile である。値の位置ではそれを何も描画しない：値 builtin の内容では [E0236](./errors.md#e0236-tile-as-content)、ユーザー tile の入力やほかの名前付き引数では、そこに挙げる例外を除いて [E0201](./errors.md#e0201-type-mismatch)（`progress(max=when(c, …))`、`box(header=when(c, …))`）である。
- tile は持たないが変種のコンストラクタが持つ大文字始まりの名前 —— `None`・`Some`・`Ok`・`Err`、またはほかの union のタグ（標準ライブラリのもの（`HttpBody` の `Empty`・`Text` など）、プログラムの `type` のもの、`slot mode : Light | Dark` のようにインラインで書いたもの）—— は、tile の位置でもそのコンストラクタであり、名前だけでも適用しても値である。したがって `column(text("a"), None)`、`when(c, Some(1))`、`column(Empty)` は何も描画せず、`column(42)` と同じく [E0128](./errors.md#e0128-value-as-child) になる。値は tile で表示する（`text(…)`）。tile の位置では、タグと同じ名前の tile をプログラムが定義していればその tile であり、tile でもコンストラクタでもない大文字始まりの名前は [E0105](./errors.md#e0105-undef-tile) になる。値 builtin の内容では逆で、名前はまずそれが名指す値なので、タグが同じ名前の tile より優先され、[E0236](./errors.md#e0236-tile-as-content) にはならない。
- 例: `text(match m with | A -> "a" | B -> "b")` ← 値 match
- 例: `button(text="Save", disabled=if busy then true else false)`、`Row(if wide then 2 else 1)` ← 値 if
- 例: `column(match xs with | Loaded(ys) -> ... | None -> spinner())` ← tile match
- 値 builtin の内容は値であり、そこに書いた tile は決して描画されない：`when` / `for`、tile の呼び出し、プログラムが定義する tile の名前（`text(column(…))`、`text(Header)`）は、内容そのものでも、値の `if` / `match` の腕（`text(if c then Header else "b")`）や `let … in` の本体でも [E0236](./errors.md#e0236-tile-as-content) である。tile はコンテナの子として書く —— `column(when(c, …))` —— か、値を表示する —— `text(x.show)`。

### 1.7.2 不変条件

1. **純粋関数**: 入力 = (slot 集合, in 引数)、出力 = UI ツリー
2. slot 書き込み不可
3. effect emit 不可
4. **直接再帰禁止**。相互再帰は型レベルで深さ証明できるときのみ
5. `for` のイテレート対象は `Map.keys`, `Set.to-list`, `List` のみ
6. tile プロパティ `{...}` の値式中で **slot を読むのは可**（イベントハンドラ引数の固定キャプチャ用途）
7. **`fn` 呼び出し可**

### 1.7.3 イベントハンドラ props {#_1-7-3-event-handler-props}

イベントハンドラは **reducer 名を渡す**。builtin だけでなく user tile にも書ける。user tile に書いた場合は他の prop と同じ扱いで、その tile が描画するノード（本体が一覧を描画する `for` なら、その各ノード）にマージされる — つまり `Btn(onClick=tap)` と `Btn() {onClick: tap}` は同じ配線であり、実際に発火するかどうかは `Btn` が何を描画するかの問題である。ここでのマージは**結合**を意味する：そのハンドラは、そのノードが同じイベントに対して既に持っているもの — builtin 自身に書かれたハンドラ、そのノードをルートとする別の呼び出し側に書かれたハンドラ、そのノードに持ち上げられたすべての `ui.<ev>(<Tile>)` subscription（[§1.6.2](#_1-6-2-セレクタ)）— に加わる。マッチした各 reducer は 1 回ずつ、すべて**定義順**で実行される。これは [§1.6.4](#_1-6-4-不変条件) Invariant 3 が同じイベントにマッチする reducer 一般について述べていることであり、ハンドラがどこに書かれたかは実行順を決めない。[W0213](./errors.md#w0213-handler-on-inert-tile-warning) はその問いを両方の呼び出し位置で立てる：tile の描画ツリーを辿り、そのハンドラを発火できる種類が 1 つも無い user tile に書かれたハンドラは、発火しない builtin に書かれたものと同じように報告される。名前付き引数が tile の入力になることはない — 入力は位置引数の方である — ので、`in=` を宣言した tile はそれを受け取り続ける：`Row(onClick=tap, label)` は `label` を `$1` として渡す。

```kumiki snippet
button(text="Save", onClick=saveTodo) {todoId: $1}
```

`onClick=saveTodo` で reducer `saveTodo` がクリック時に呼ばれる。`{todoId: $1}` は `$el.todoId` として reducer に届く。

user tile の呼び出し側に書いたデータ prop は、その tile がルートに描画するノードへ 1 つずつマージされる：そのノードの同名の prop を置き換え、呼び出し側が書かなかった prop — `aria-*` 属性と `data-*` 属性は 1 つずつ別の prop として数える — は、描画される要素でも `$el` でも tile が書いたまま残る。したがって `tile Ghost = button(text="Ghost", id="three")` に対して `Ghost {variant: "ghost"}` は id `three` を保ち、`ui.click(Ghost#three)`（[§1.6.2](#_1-6-2-セレクタ)）はそのボタンで発火する。一方 `Ghost {id: "x"}` と `Ghost(id="x")` はその id を `x` に置き換える。要素は `id` を props から受け取るので、`id=` をノードにも持つコントロールも呼び出し側に従う：`tile Field = input(id="name", bind=q)` に対して `Field {id: "other"}` は input を `#other` として描画する。builtin が自身の引数から描画するものは prop ではなく、マージされない：`Ghost(text="Other")` も `Ghost {text: "Other"}` も `Ghost` と表示したままで、呼び出し側の `text` は `$el` にだけ届く。input の `value` や `placeholder` も同じである。`bind=` もそのような引数だが、呼び出し側ではデータとしての用途も無いので、そこに書くと [E0243](./errors.md#e0243-bind-on-no-control) になる。

名前が解決される名前空間は reducer だけであり、これは大文字始まりでも変わらない：`onClick=Bump` は reducer `Bump` を束縛し、どの reducer も指さない名前は [E0102](./errors.md#e0102-undef-reducer) になる — そこに書かれた tile 名も含めて。大文字か小文字かが決めるのはパーサが与える形だけであって、どの層を指しているかを言い分ける手段ではない。イベントハンドラ（`onClick=` / `onChange=` 等）として書いた大文字始まりの名前は、位置引数を内容として読まない builtin（`box` / `button` / `check` / `radio` / `column` / `image` 等）では *tile call* に、それ以外——props ブロック、`link` のように位置引数から内容を読む値 builtin、user tile——では variant タグになる。

これらの形は引数を持たないため、裸の名前と引数なしの呼び出しは解析後には同一である — `onClick=Bump` / `onClick=Bump()` / `onClick=Bump {}` は同じノードであり、3 つとも reducer を束縛する。これはハンドラを名前付き引数として書くどの tile でも成り立つ：位置引数から内容を読む値 builtin と user tile では、何も伴わない呼び出し形式 `Bump()` / `Bump {}`（あるいは `Bump() {}`）は、そこで `Bump` が表す variant タグである。引数か props を伴う値（`onClick=Some(1)`、`onClick=Bump {x: 1}`）は名前ではなく、[E0201](./errors.md#e0201-type-mismatch) になる。

### 1.7.4 例

```kumiki fragment
tile TodoCheck in=TodoId = check(value=todos[$1].done) {todoId: $1}

tile TodoRow  in=TodoId
              = row(
                  TodoCheck($1),
                  text(todos[$1].text) {strike: todos[$1].done},
                  button(text="x", onClick=remove) {todoId: $1})

tile TodoList = column(
                  for id in todos.keys
                    when(matchFilter(todos[id], filter),
                      TodoRow(id) {key: id.show}))

tile App      = page(
                  heading("Todos"),
                  NewTodoForm,
                  TodoList,
                  text(itemsLeft.show + " items left"))
```

---

## 1.8 関数レイヤ (`fn`)

### 1.8.1 目的

純粋な補助計算を名前付きで再利用する。tile / reducer / 他 fn から呼べる。

### 1.8.2 構文

```
fn-def      ::= 'fn' identifier
                '(' (fn-param (',' fn-param)*)? ')'
                ('->' type-expr)?               ; 戻り値型（省略時は推論）
                '=' expr

fn-param    ::= identifier ':' type-expr
```

**`->` を省いた `fn` は本体の型を返す**。本体は、各引数をその宣言型として読む。その `fn` の呼び出しは、置かれたどの位置でも、同じ型を宣言した `fn` の呼び出しと同じく検査される：`fn greeting() = "hello"` に対して `slot n : Int = greeting()` は [E0201](./errors.md#e0201-type-mismatch) であり、呼び出しから読むメンバもその型から答えが決まる。`->` を持たない `fn` のうち 2 種類は結果の型を持たず、その呼び出しの結果は何とも照合されない（呼び出しの引数は引き続きパラメータと照合される）：型検査器が本体自身の型を決定できないもの — 空の `{}` と、計算したキーで読むレコード — と、直接または他の `fn` を経由して自分に戻る、呼び出しのループ上のもの（[E0006](./errors.md#e0006-fn-cycle)）である。そのループ上の `fn` は、呼び出しがどれに先に届いても、`->` を宣言していない限りすべて型を持たない。ループの外からループを呼ぶ `fn` は、ループ上の `fn` を型の無いものとして、他の `fn` と同じく本体から読まれる。

### 1.8.3 不変条件

1. **純粋関数**: 入力 = 引数のみ、出力 = 値のみ
2. **slot 読み書き禁止**（`fn` 引数を経由して受け取る）
3. **effect emit 禁止**
4. **lvalue 不可**（代入なし）
5. **他の fn の呼び出しは可**、**直接再帰は禁止**、相互再帰は型レベルで深さ証明できるときのみ

### 1.8.4 例

```kumiki fragment
fn matchFilter(t: Todo, f: Filter) -> Bool
   = match f with
       | All     -> true
       | Active  -> not t.done
       | Done    -> t.done

fn itemsLeft(ts: Map(TodoId, Todo)) -> Int
   = ts.filter(not $2.done).size

fn visiblePosts(posts: Map(PostId, LoadResult(Post)), tag: Option(Text)) -> List(PostId)
   = posts.entries
          .filter(matchPostTag($2, tag))
          .sort-by(loadedAt($2))
          .map($1)

fn matchPostTag(lr: LoadResult(Post), tag: Option(Text)) -> Bool
   = match (lr, tag) with
       | (Loaded(p), Some(t)) -> p.tags.find($1 == t).is-some
       | (Loaded(_), None)    -> true
       | _                    -> false
```

### 1.8.5 tile / reducer からの呼び出し {#_1-8-5-calling-from-tile-reducer}

```kumiki fragment
tile TodoList = column(
                  for id in todos.keys
                    when(matchFilter(todos[id], filter), TodoRow(id)))

tile Counter  = text("Left: " + itemsLeft(todos).show)

reducer normalize
    on=ui.click(NormalizeBtn)
    do= todos := normalizeAll(todos)

fn normalizeAll(ts: Map(TodoId, Todo)) -> Map(TodoId, Todo)
   = ts.map($2.copy(text=$2.text.trim))
```

**宣言した `fn` は同名のビルトイン関数に優先する。** 呼び出し `name(…)` は、プログラムがその名前で `fn` を宣言していればその `fn` の呼び出しであり、していなければ[ビルトイン関数](./stdlib.md#_2-4-builtin-functions)の呼び出しである。qualifier を付けずに呼び出すビルトインすべてがこれに従う：`random`、`fmt`、`panic`、`file-url`、`prefers-dark`、`trace`、そして [property-test の invariant](./testing.md#_8-3-property-tests) における `run-reducer`。`now` は予約語なので、その名前の `fn` は宣言できない。`fn` を宣言すると、その名前の呼び出しはすべて `fn` のシグネチャで検査され、`fn` の本体を実行する：tile、reducer、別の `fn`、テスト本体、そして `fn` を名指す式断片の位置（[§1.8.6](#_1-8-6-部分適用と高階関数)）のいずれでも同じである。連鎖して書く `….run-reducer(r)` もビルトインではなくなり、どの型にも無いメソッドになる（[E0801](./errors.md#e0801-unimplemented-method)）。下の reducer 文を除けば、そのプログラムからビルトインには届かなくなるので、両方が要るプログラムは `fn` に別の名前を付ける。

effect や型は事情が異なる。標準の effect や型の値はランタイム自身が供給するので、その名前でプログラムが宣言しても、`fn` のようには効力を持てない。ビルトイン関数は検査も lowering もコンパイラが受け持つので宣言を尊重でき、後から加わったビルトインが、その名前の `fn` を既に持つプログラムを壊すこともない。

**同名の束縛も `fn` を隠さない。** `for tag in names` の中でも、match の腕の `Some(tag)`、`let tag`、引数 `tag` のもとでも、呼び出し `tag(…)` は `fn` `tag` の呼び出しのままである。束縛が持つのは値であり、呼び出せる値は無いからである。括弧の無い名前は束縛であり、フラグメントの位置でも同じである：そこでの `xs.map(tag)` は、各要素を束縛の値に写す。

reducer の文として単独で書いた `panic(message)` は呼び出しではなく文の形である。そこでは `fn` の値の行き先が無いからである。プログラムが何を宣言していても、reducer を停止する。

### 1.8.6 部分適用と高階関数

ラムダがないため、高階関数渡しは「fn 名」または「式断片」を使う：

```kumiki snippet
items.map(double)         # 登録済み fn 名
items.map($1 * 2)         # 式断片（$1 は要素）
items.filter(matchFilter($1, filter))  # fn 呼び出しを式断片に埋め込む
```

部分適用は **明示的に書く**（カリー化なし）：

```kumiki snippet
fn isActiveOnly(t: Todo) -> Bool = matchFilter(t, Active)
items.filter(isActiveOnly)
```

式断片の位置に置いた fn 名は、メソッドが式断片の positional で行う呼び出しである：`items.map(double)` は `items.map(double($1))`、`xs.fold(0, add)` は `xs.fold(0, add($1, $2))` である。括弧のない fn 名が正しいのは**この位置だけ**である — fn は値ではないので、値の位置に書いた `label` は [E0127](./errors.md#e0127-fn-as-value) であり、呼び出しは `label()` と書く。位置の一覧と、それぞれが束縛する positional の数は E0127 の項に挙げてある。

**各 positional の型**は、メソッドが式断片に渡すものの型であり、レシーバの型から読み取る。`fold` のアキュムレータだけは init の型と式断片の結果から読み取る：

| メソッド | レシーバ | `$1` | `$2` |
|---|---|---|---|
| `filter`, `map`, `find`, `sort-by`, `to-map`, `group-by` | `List(T)` | 要素、`T` | — |
| `filter`, `map` | `Option(T)` | 値、`T` | — |
| `map` | `Result(T, E)` | `Ok` の値、`T` | — |
| `filter`, `map` | `Map(K, V)` | キー、`K` | 値、`V` |
| `filter` | `Set(T)` | メンバー、`T` | — |
| `fold(init, f)` | `List(T)` | アキュムレータ、init の型と `f` の結果のうち広いほう | 要素、`T` |
| `flat-map` | `Option(T)`, `Result(T, E)` | 値、`T` | — |
| `update(k, f)` | `Map(K, V)` | 現在の値、`V` | — |
| `map-err` | `Result(T, E)` | エラー、`E` | — |

`filter`・`map`・`find`・`sort-by`・`to-map`・`group-by` では、`Tuple(A, B)` である `T`——`.entries` が返すもの——は分解され、`$1` が `A`、`$2` が `B` になる（[標準ライブラリ §2.2.3](./stdlib.md#_2-2-3-list-t)）。`Set` のメンバーは分解されない：`Map` のキーと同じく、丸ごと `$1` になる。positional はその型の値として検査され、fn 名は自身が表す呼び出しとして検査される：`fn loud(t: Text)` に対して、`List(Int)` 上の `xs.map(loud($1))` は [E0201](./errors.md#e0201-type-mismatch) であり、`xs.map(loud)` も同じである。`xs.fold(0, f)` は `f` の第 1 パラメータをアキュムレータと、第 2 パラメータを要素と照合する。アキュムレータの型は init の型と式断片の結果の型のうち広いほう——もう一方がそこに収まるほう、互いに収まるなら init の型。ただし init の型が残す `?` を結果が埋めるときは結果の型（`[]` は `List(?)`、`None` は `Option(?)`）——であり、`$1` はどの回でもその型をもつ：`List(Float)` の上の `ps.fold(0, $1 + $2)` のアキュムレータは `Float` であり、`Int` は `Float` に広がる。どこまで広がるかは [標準ライブラリ §2.2.3](./stdlib.md#_2-2-3-list-t) にある。どちらももう一方に収まらないときは、アキュムレータは init の型をもち、式断片は [E0201](./errors.md#e0201-type-mismatch) となる。報告されるのは式断片の位置、名前だけで書いた `fn` ならその名前の位置である：`Int` の init からの `xs.fold(0, $1.show)` も、`fn f(acc: Int, x: Int) -> Text` に対する `xs.fold(0, f)` も E0201 である。結果の型を型検査器が決められない式断片は何とも照合されないので、後の回に別の型が渡ることはなおありうる：計算したキーで読むレコードには型がないので、`xs.fold(0, r[k])` は通る。init の `{}` の型は、`fold` が置かれた位置か、式断片が `$1` に対してすることから決まり、どちらからも決まらなければ [E0246](./errors.md#e0246-untyped-fold-init) になる（[標準ライブラリ §2.2.3](./stdlib.md#_2-2-3-list-t)）。

型検査器が型を決められない positional には型がなく、何とも照合されない：型の決まらないレシーバの上（型パラメータ、`->` を持たず本体の型も決まらない `fn` の結果）と、型として読み戻されない `Map` のキーや `Set` のメンバー（`Bytes` のものや、型が型パラメータであるものは、格納されている文字列のまま渡される）がそれにあたる。

**呼び出しの型**は、レシーバの型と式断片の結果の型から作られる。`map` はレシーバのコンテナの、式断片が置き換える値の位置に結果を入れたものを返す。それぞれの型は次のとおりである：

| 呼び出し | レシーバ | その型 |
|---|---|---|
| `map(f)` | `List(T)`、`Option(T)` | `f` の結果が `R` なら `List(R)`、`Option(R)` |
| `map(f)` | `Result(T, E)`、`Map(K, V)` | `Result(R, E)`、`Map(K, R)` |
| `map-err(f)` | `Result(T, E)` | `Result(T, R)` |
| `flat-map(f)` | `Option(T)`、`Result(T, E)` | `f` が返すコンテナ、`Option(R)` または `Result(R, E)` |
| `fold(init, f)` | `List(T)` | アキュムレータの型 |
| `zip(other)` | `List(T)` | `other` が `List(U)` なら `List(Tuple(T, U))` |
| `to-map(f)`、`group-by(f)` | `List(T)` | `Map(R, T)`、`Map(R, List(T))` |

したがって呼び出しは置かれた位置の型と照合され、その後に続くメンバーは呼び出しの型と照合される。`List(Int)` の slot に入る `xs.map($1.show)` は、答えが書かれている `$1.show` で [E0201](./errors.md#e0201-type-mismatch) になり、`xs.zip(ts)` は呼び出しの位置で E0201 になる。`xs.map($1 * 2).push("w")` は `"w"` で E0201 になる。`map`・`map-err`・`flat-map`・`to-map`・`group-by` の式断片は、結果の型を型検査器が決められないとき、その位置に `?` を残す：呼び出しは `List`・`Option`・`Result`・`Map` のままである。型を決められない `zip` の `other` も同じである。`List` でないとわかっている `other` は、`xs.zip(5)` のように引数の位置で E0201 になる。`fold` がアキュムレータの型をもつのは、式断片がそれを返すとわかっているときだけである：式断片の結果の型を型検査器が決められない `fold`、式断片自身が報告される `fold` には型がない。したがって `k` が `Text` である `xs.fold(0, r[k])` は、`Int` にも `Text` にも入る。`Option` や `Result` として読まれるプログラム自身の union（[標準ライブラリ §2.2.3](./stdlib.md#_2-2-3-list-t)）の上では、`flat-map` は union を返し、`map` と `map-err` はそれが読まれる `Option` や `Result` を返す。`map` と `map-err` が作るのは `Some`・`None`・`Ok`・`Err` なので、書き出されたバリアントと同じく、そのバリアントを持つそれぞれの union の値でもある：`type Pick = Some(Int) | None` の上の `pick.map($1 + 1)` は、`Option(Int)` にも `Pick` にも入る。`fold` が返すのは init か式断片の答えなので、そのどちらかが書かれたすべてのバリアントを持つそれぞれの union の値である：`xs.fold(None, Some($2))` は `Pick` に入り、`None` を持たない `type Slot = Some(Int) | Nope` に入れると E0201 になる。型のどれかを決めないレシーバ（[標準ライブラリ §2.2](./stdlib.md#_2-2-コレクションメソッド)）への呼び出しが返すのは、レシーバの値か、呼び出しがそこに置いた値なので、同じように入る：`o` が `None` のとき、`o.or(Some(1))` は `Pick` に入り、`Slot` に入れると E0201 になる。

---

## 1.9 式言語

reducer の `do=` 右辺、tile の中、fn の本体で使う共通式。

```
expr        ::= literal
              | qname                          ; slot, let-binding, fn-arg, builtin 参照
              | expr '.' field-name            ; field access
              | expr '[' expr ']'              ; index
              | expr binop expr
              | unop expr
              | 'if' expr 'then' expr 'else' expr
              | 'match' expr 'with' match-arm+
              | 'let' identifier '=' expr 'in' expr
              | call
              | expr '.' 'copy' '(' field-name '=' expr (',' field-name '=' expr)* ')'
              | record-lit
              | collection-lit
              | '(' expr ')'

call        ::= qname '(' (expr (',' expr)*)? ')'
record-lit  ::= '{' (field-init (',' field-init)*)? '}'
field-init  ::= field-name ('=' | ':') expr | field-name
field-name  ::= identifier | reserved-word     ; §1.2.2 のうち true / false / now / null 以外
collection-lit ::= '[' (expr (',' expr)*)? ']'
                 | '{' (entry (',' entry)*)? '}'
entry       ::= expr ':' expr

match-arm   ::= '|' pattern '->' expr
pattern     ::= identifier                            ; union の variant、または束縛名
              | identifier '(' bind (',' bind)* ')'   ; variant。各 bind は任意のペイロードを受け取る
              | '(' pattern (',' pattern)* ')'        ; tuple
              | '_'

binop       ::= '+' | '-' | '*' | '/' | '%'
              | '==' | '!=' | '<' | '>' | '<=' | '>='
              | '&' | '|'
unop        ::= '-' | '!'
```

**`{ … }` リテラルは、最初のキーがフィールド名ならレコード、そうでなければ Map である。** フィールド名は、識別子か、単独で式になる 4 つ — 値である `true`・`false`・`now` と、値ですらない `null` — を除く予約語である。レコードのフィールドを書く位置ならどこでも同じ名前であり、リテラルだけでなくレコード型、代入先のパス（`rec.type := v`）、`.copy(type=v)` にも書ける。したがって `type Event = {id: Int, type: Text}` は `type` キーを持つ JSON オブジェクトを表す。`{type: ui.click, target: Go}` や `{for: "name"}` はレコードであり、除いた 4 つはキーである。`{true: "on", false: "off"}` は `Map(Bool, Text)` で、`{(true): "on", false: "off"}` が書くのと同じ Map になり、`{now: "start"}` は `Map(Time, Text)` になる。`{null: 1}` も Map であり、そのキーは [E0235](./errors.md#e0235-null-value) になる。それ以外の最初のキー — 文字列、数値、`Some(1)`、括弧で囲んだ名前 `(k)` — もリテラルを Map にする。リテラル全体の読み方は最初のキーが決める。`{a: 1, true: 2}` は `true` の位置で構文エラーになる。`true` は値であり、レコードのフィールド名ではないからである。`{true}` や `{true = 1}` も同じ構文エラーになる。Map のキーには `:` が続くので、`,`・`=`・`}` が続く `true` はフィールド名の位置にある。これらの位置の `null` も構文エラーになり、そのメッセージは `null` が値でもないことを述べる。

`if` と `match` の値はいずれかの分岐の値なので、**どの分岐も式の行き先に合っていなければならない**。`ou` が `Option(UserId)`、`p` が `PostId` のとき、`p := match ou with | Some(id) -> id | None -> p` は `Some` の arm で [E0201](./errors.md#e0201-type-mismatch) になる。各 arm はそのパターンが束縛する型で読まれ、`p := ou.get-or(p)` と同じ扱いになる。型を宣言する側がない位置（`let`、演算子のオペランド）では、式の型は分岐の共通の型になる。分岐どうしが食い違う場合、共通の型は分岐が共有する基底型で、nominal は落ちる。`UserId` の分岐と `PostId` の分岐なら `Text` になる。`Int` の分岐と `Float` の分岐なら、`Int` が広がる先の `Float` になる。`1 + 1.5` が `Float` であるのと同じである。`List` リテラルの要素、`Map` リテラルのキーと値も同じように合わさる：`[1, 1.5]` は `List(Float)` である。`?` を残す分岐とそれを決める分岐は、どちらが先に書かれていても決まった型で合わさる：`if b then None else Some(1.5)` も `if b then Some(1.5) else None` も `Option(Float)` であり、`[None, Some(1.5)]` は `List(Option(Float))` である。プログラム自身の union が保持するタグとして書かれた分岐は、その union の値でもある（[§1.3.2](#_1-3-2-ビルトイン汎化型)）ので、その union の値を持つ分岐と並べば、その union として合わさる。`pick` が `Pick`（`type Pick = Some(Int) | None`）のとき、`if b then pick else None` も `if b then None else pick` も `Pick` であり、`[None, pick]` は `List(Pick)` である。どの分岐もタグとして書かれているとき、その値は、分岐の値そのものでも record やコンテナの中でも、それらのタグをすべて持つそれぞれの union の値である：`if b then {at: Some(1)} else {at: None}` は `{at: Pick}` の値であり、`None` を持たない union を持つ record の値ではない。このとき `if` は `Pick` のメンバーを持つので、`(if b then pick else None).get-or(7, 9)` は `pick.get-or(7, 9)` と同じく [E0213](./errors.md#e0213-call-arity-mismatch) になる。`Option(Int)` の slot のように、タグとして書かれていない `Option(Int)` を持つ分岐は、`pick` と基底型を共有しない。generic な union の型引数をその値が決めないままにしているとき、型引数は並んで書かれたタグが決める。`type Tri(T) = Some(T) | None | Other` のとき、`if b then Other else Some(1)` は `Tri(Int)` であり、タグが型引数を合わさらない 2 つの型にする `[Other, Some(1), Some("x")]` や、タグが型引数を決めない `[Other, None]` は要素の型を持たない。`Set` と並ぶリストリテラルは `Set` として読まれるので、`tags` が `Set(Text)` のとき `if b then [] else tags` も `Set(Text)` である。それより前の分岐と型を共有しない分岐は [E0201](./errors.md#e0201-type-mismatch) である。型を決められない分岐があるとき、式は型を持たず、何も報告されない。エフェクトの `map-request`、組み込みタイルの prop、組み込みタイルの中身に書いた値は 1 つずつ読まれるので、それぞれが別の型でよい。

`let x = v in body` の値は本体の値であり、本体は `x` を `v` の型に束縛して読まれる。したがって式の行き先に入るのは本体である。`fn label(n: Int) -> Text = let m = n + 1 in m` は `m` で [E0201](./errors.md#e0201-type-mismatch) になり、`… in m.show` は通る。型を宣言する側がない位置では、式の型は本体の型であり、そこから読むメンバはその型のメンバになる。`size` フィールドを持つレコードに対する `(let b = box in b).size` はそのフィールドを読む。

`match` はいずれかの arm の値に評価されるので、**scrutinee の型のすべての値に arm がいる**。union の各 variant（`Option` なら `None` と `Some`、`Result` なら `Ok` と `Err`）と、tuple の要素の組み合わせのそれぞれに arm がいる。variant パターンの bind はどのペイロードも受けるので `Some(v)` はすべての `Some` を覆い、`_` と名前はすべてを覆う。`Bool`・`Int`・`Text`・レコード・リストには名指せる variant がなく、リテラルパターンもない（[§1.9.1](#_1-9-1-禁止事項)）ので、これらを覆うのは `_` か名前である。arm が値を取りこぼす `match` は [E0227](./errors.md#e0227-non-exhaustive-match) になり、取りこぼした値をそれぞれ、それに一致するパターンとして挙げる（`Blue`、`None`、`(Some(_), Green)`）。scrutinee の型が決められない場合（たとえばチェッカーが props に型を付けない `$el` や、計算したキーで読むレコード）、どの arm にも一致しない値は **panic** になる（[ライフサイクル §7.2.2](./lifecycle.md#_7-2-2-unexpected-errors-panic)）。reducer の中なら、その書き込みはロールバックされ `app.error` が走る。描画の中なら、いちばん近い `error-boundary` が受け取る。それがなければ、アプリはページの代わりに panic を表示し、`app.error` は走らない。値としての `match` が、いずれかの arm の値以外に評価されることはない。

**ペイロードの位置は束縛だけをする。** `Wrap(c)` はすべての `Wrap` に一致し、そのペイロードを `c` と名付ける。そこに variant を書いた `Wrap(Red)` も名前が 1 つ増えるだけで、すべての `Wrap` に一致してしまう。そのため、大文字で始まる束縛は [E0130](./errors.md#e0130-capitalised-bind) である。ペイロードの variant は、束縛した名前に対する `match` で見分ける。後ろに別の arm が続くときは括弧で囲む。tuple の各項目はそれ自体がパターンなので、tuple を使えば複数のペイロードを一度に見分けられる：

```kumiki snippet
match w with
  | Wrap(c) -> (match c with | Red -> "red" | _ -> "another color")
  | Empty   -> "empty"

match p with
  | Both(a, b) -> (match (a, b) with | (Red, Red) -> "both red" | _ -> "not both red")
  | Neither    -> "neither"
```

reducer 本体の `match` 文（[§1.6.1](#_1-6-1-構文)）とタイル位置の `match`（[§1.7.1](#_1-7-1-構文)）は値ではなく、値を取りこぼしてよい。どの arm にも一致しない `match` 文は、条件が偽のときの `else` なし `if` 文と同じく何も実行せず、どの arm にも一致しないタイルの `match` は空の `text` を描画する。ただし、取りこぼしは意図よりも書き忘れのことが多いので、`check` は E0227 と同じように値をそれぞれ挙げて警告する（[W0232](./errors.md#w0232-partial-match-warning)）。union に variant を足すと、その arm がない `match` がすべて報告される。残りを意図して取りこぼすときは、`match` を `| _ -> ()` で終える。`()` は、何もしない文であり、何も描画しないタイルである。

**arm の終わりにある `match` は、その後に書かれたすべての arm を取る。** その `match` の arm は `|` が続くかぎり続き、レイアウトでは終わらない。改行もインデントも読まれない。`match x with | Red -> match y with | Small -> 1 | Large -> 2 | _ -> 3` では、`| _ -> 3` は `match y` の 3 つ目の arm であり、`match x` の arm は `Red` の 1 つだけである。内側の `match` が arm の最後に書かれたものであれば、どこでも同じである。たとえば演算子の右オペランド、前置の `-` や `!` のオペランド、`else` 分岐、`else` のない `if` 文の `then`、`let … in` の本体、波括弧なしで書いた `for` の本体、文の右辺（`n := match …`、`let v = match …`）、arm の最後の文がそうである。後に書かれた arm を外側の `match` に渡すには、その前で内側を閉じる。値なら括弧に入れる。`| Red -> (match y with | Small -> 1 | Large -> 2) | _ -> 3`。文なら、内側の `match` で終わる arm の文全体を波括弧に入れる。`| Red -> { m := 0  match s with | Small -> n := 1 | Large -> n := 2 } | _ -> n := 3`。ブロックも文なので、内側の `match` だけを波括弧で囲んでも閉じられる。タイルには括弧がないので、内側の `match` を独自のタイルに移し、arm でそのタイルを名指す。上の arm がすでにすべての値に一致した後で内側の `match` が取る arm には決して到達せず、`check` はその最初の arm で警告する（条件は [W0219](./errors.md#w0219-unreachable-nested-arm-warning) を参照）。これによってある値の arm を欠いた値としての `match` は [E0227](./errors.md#e0227-non-exhaustive-match) になり、そのメッセージは、最後の arm を終える `match` がその後に書かれた arm を取ることを告げる。

### 1.9.1 禁止事項

- **ラムダ式禁止**
- **`try/catch` 禁止**
- **`null` / `undefined` 禁止** — `null` は [E0235](./errors.md#e0235-null-value)。値が無いことがある値は `Option` である
- **`while` ループ禁止**
- **代入式禁止**（`:=` は statement、式中で使えない）
- **リテラルパターン禁止。** `match` のパターンは union の variant、`Variant(binds)`、tuple、束縛名、`_` の **いずれか**だけ。リテラル値に対するパターン（`match s with | "Overdue" -> … | "Today" -> …` や数値・真偽値リテラル）は **サポートされず**、パースに失敗する。`match` は *union / variant* を分解するためのものであり、`Text` / `Int` / `Bool` の値で分岐するためのものではない。値で分岐するなら `if/else`（あるいは `if` の連鎖）を使うか、ケースを union 型として表して variant に対して match する：

```kumiki snippet
# ❌ リテラルパターン — サポートされない
match label with | "Overdue" -> red | "Today" -> amber | _ -> gray

# ✅ if/else で値によって分岐する
if label == "Overdue" then red else if label == "Today" then amber else gray

# ✅ あるいはケースを union に持ち上げて variant に match する
type Urgency = Overdue | Today | Later
match urgency with | Overdue -> red | Today -> amber | Later -> gray
```

### 1.9.2 高階関数の代わり

```kumiki snippet
items.map($1 * 2)                          # 式断片
items.map(formatPrice)                     # fn 名
items.filter(matchFilter($1, filter))      # fn 呼び出し
items.fold(0, $1 + $2.price)               # ($1: acc, $2: elem)
```

### 1.9.3 短絡評価

`&` と `|` は短絡評価。

### 1.9.4 演算子の型

各演算子のオペランド型と結果型。コンパイラが検査する（[E0201](./errors.md#e0201-type-mismatch)）：

| 演算子 | オペランド | 結果 |
|---|---|---|
| `+` | どちらか一方が `Text` | `Text` — 連結。もう一方は文字列化される |
| `+` `-` `*` `%` | 両方が数値 | どちらかが `Float` なら `Float`、そうでなければ `Int` |
| `/` | 両方が数値 | **常に `Float`** |
| `<` `>` `<=` `>=` | 両方が数値、両方が `Text`、または両方が `Time` | `Bool` |
| `&` `\|` | 両方が `Bool` | `Bool` |
| `==` `!=` | 任意の 2 値。ただし `Set` と `List` の組と、互いに異なる nominal 同一性を持つ 2 値を除く | `Bool` |
| 単項 `-` | 数値 | オペランドと同じ型 |
| 単項 `!` | `Bool` | `Bool` |

`/` は `Int` 同士でも `Float` である。runtime では JavaScript の `/` そのもので、`5 / 2`
は `2` ではなく `2.5` になる — 結果型を `Int` と宣言することは runtime が守らない約束をす
ることであり、`fn half(x: Int) -> Int = x / 2` は拒否される。整数が欲しい箇所では `.to-int`
（切り捨て。[stdlib §2.2.7](./stdlib.md#_2-2-7-int-float)）を取るか、`Float` を宣言する。

`==` は **値で** 比較する。Kumiki の値は不変である
（[§1.6.3](#_1-6-3-lvalue-の意味論)）から、プログラムが比較しようとする参照の同一性はそもそも
存在しない：2 つの List・タプル・レコード・Map・バリアントは、保持するものが最後まで
等しければ等しい — 空リストに対する `xs == []`、`(0, 0) == (0, 0)`、
`Some({x: 1}) == Some({x: 1})` は `true` であり、`[1, 2] == [2, 1]` は `false` である。
レコードのフィールドと Map のエントリは書かれた順序によらず比較される。`NaN` は自身を含む
何とも `==` でなく、フィールド・要素・ペイロード・`Map` の値に、どれほど深くでも `NaN` を
持つ値も同じである：`{k: 0.0 / 0.0}` を持つ slot `s` で `s == s` は `s.k == s.k` と同じく
`false` である。`Map` のキーにある `NaN` は格納されているキーとして比較されるので、
`0.0 / 0.0` をキーとする `Map` は自身と `==` である。`!=` はその否定である。
`List.contains` と `List.unique` も同じ問いを立てる
（[stdlib §2.2.3](./stdlib.md#_2-2-3-list-t)）。テスト層の比較も同じ問いを立てるが、
テストは `NaN` を `NaN` と同じ値とみなす（[testing.md §8.2.2](./testing.md#_8-2-2-wildcards)）。

2 つの `Set` は、加えた順序によらず、同じ要素を持つとき等しい。もう一方のオペランドが `Set` を
持つ位置のリストリテラルは `Set` として読まれる（[stdlib §2.2.2](./stdlib.md#_2-2-2-set-t)）：
`selected == []` は `Set` である `selected` が空かどうかを、`Some(selected) == Some(["a"])` は
その要素が `"a"` 1 つかどうかを問う。`Set` は `List` であるどの値とも等しくないので、その 2 つの
比較は [E0201](./errors.md#e0201-type-mismatch) である。`Set` は List の `.to-set` と比較する。

`==` はあらゆる *形* に対して全域である — `Int` と `Text`、`Option` とその `None` —
が、`Set` と `List` の組と、`nominal` が例外である。1 つの基底型に対する 2 つの宣言は 2 つの型であり
（[§1.3.5](#_1-3-5-型の一意化)）、それらを比較することは一方を他方に代入するのと同じ誤り
で、同じエラーになる：`postId == userId` は `postId := userId` とまったく同様に
[E0201](./errors.md#e0201-type-mismatch) である。順序比較は族の理由に加えてこの理由でも
その組を拒否する — `cents < yen` は number 族を共有するがそれでも E0201 である。

比較が拒否されるのは **両辺** が nominal 名を持ち、かつどちらも他方として宣言されていない
場合だけである。これは代入の規則を対称に読んだものである：自身の同一性を持たない値はその
上に宣言されたどの nominal とも比較でき、代入と同じく `cents == 0` と `postId == ""` は通
り、`nominal Cents` として宣言された `Deep` は `Cents` とどちらの順でも比較できる。変換に
必要なのは、代入の場合と同じ、共有する基底型を経由する `fn` である。

同一性が読まれるのは各オペランドの **最上位** だけである。型引数・コンテナ・レコードの
フィールドの内側にある nominal はここからは見えず、そこが演算子と代入の分かれ目である：
`List(Cents) := List(Yen)` は [E0201](./errors.md#e0201-type-mismatch) だが、同じ組に対する
`lc == ly` は報告されない。この沈黙は誤った診断ではなく欠けた診断であり、それが検査の
すべての規則が保つ読み方である。

`EffectId` はこの表の外にある：適用できるのは `==` と `!=` だけである
（[E0204](./errors.md#e0204-effect-id-misuse)）。

`Decoder` もこの表の外にある：`Decoder` に適用できる演算子は無く、`Decoder` を
持つ値にも `==` と `!=` は適用できない。`Decoder.Json(T)` はその `T` のチェックで
あり、同じ `T` には同じ関数、型を名指さない引数にはどれも文字列 `"json"` であるため、
`Decoder.Json("a") == Decoder.Json("b")` は `true`、
`Decoder.Json(Int) == Decoder.Json(Text)` は `false` になってしまう。いずれも
[E0201](./errors.md#e0201-type-mismatch) である：`d == Decoder.Text` は
`Operator "==" cannot compare Decoder with Decoder: a Decoder has no equality` で
あり、`{d: Decoder}` ではメッセージがそれを持つ型を名指す。`Option(Decoder)` には
`.is-some` か `.is-none` を、`List(Decoder)` には `.is-empty` を問う。
`List.contains` と `List.unique` は `==` と同じように要素を比較するため、要素の型が
`Decoder` である、または `Decoder` を持つ `List` ではどちらも E0201 になる：
`ds.contains(d)` は
`".contains" cannot compare elements of type Decoder: a Decoder has no equality` である。
`Set` と `Map` のメンバはキーを比較するが、`Decoder` を持つキーの型は無い：書かれたものは
[E0204](./errors.md#e0204-effect-id-misuse) であり、`{Decoder.Text: 1}` のように `Decoder` を
キーとする Map リテラルも同じである（[標準ライブラリ §2.2.2](./stdlib.md#_2-2-2-set-t)）。

---

## 1.10 名前空間と参照解決

- **フラットなグローバル名前空間**
- レイヤごとに別名前空間
- 参照は **名前で書き**、その位置が求めるレイヤの中で解決する。定義は content-hash も持ち、その計算では参照を参照先の hash として数える
- リネーム = 定義に新しい名前を付け、それへの参照を更新する op。その定義と、それを参照するすべての定義の hash は変わらない

→ [AI 編集](./ai-edit.md)

---

## 1.11 content-hash 計算

```
hash(def) = sha256(
    canonical(def.body)
  ⊕ hash(direct-dependency-1)
  ⊕ hash(direct-dependency-2)
  ⊕ ...
)
```

---

## 1.12 アプリエントリ (`app`)

```
app-def    ::= 'app' identifier
               'caps'   '=' '[' (capability-name (',' capability-name)*)? ']'
               'routes' '=' route-map
               ('init'  '=' '[' emit-list ']')?
               ('theme' '=' identifier)?
               ('http'  '=' http-config)?
               ('meta'  '=' meta-config)?
               ('indexed-db' '=' idb-config)?
               ('analytics'  '=' analytics-config)?

route-map  ::= '{' route-entry (',' route-entry)* '}'
route-entry ::= string '->' identifier        ; tile 名へ
              | string '->>' string           ; 静的リダイレクト
emit-list  ::= (effect-call (',' effect-call)*)?
effect-call ::= identifier '(' (expr (',' expr)*)? ')'   ; `emit` の後と同じく、名前の大文字小文字によらない
```

→ [ルーティング](./routing.md), [HTTP / Storage](./http.md)

```kumiki fragment
app TodoApp
    caps   = [storage.read, storage.write, http.get]
    routes = {"/" -> TodoList, "/todo/:id" -> TodoDetail, "/404" -> NotFound}
    init   = [loadTodos()]
    theme  = DefaultTheme
```

`init` のエントリは、名前が大文字で始まるかどうかによらず effect を呼び出す。`init = [Audit(n)]` は `emit Audit(n)` と同じく effect `Audit` を呼び出し、variant を作らない。`Audit()` は `in=` が `Unit` の effect を呼び出す。裸で書いた名前（`Audit` や `loadTodos`）は呼び出しではない（[E0104](./errors.md#e0104-undef-effect-init-not-effect-call)）。

### 1.12.1 `init` の引数が評価されるタイミング {#_1-12-1-when-init-arguments-are-evaluated}

`init` の各エントリは effect 呼び出しであり、その引数は通常の式である。slot 参照も書ける。引数は app オブジェクトの構築時に**一度だけ**評価され、得られた値が読み直されることはない。後から slot が変わっても、すでに捕捉された引数には反映されない。

その時点で slot 参照が見るのは**宣言時の初期値**である。`route` だけは例外で、runtime が管理していてまだ存在しないため、`init = [load(route.path)]` はコンパイルエラーになる（[E0120](./errors.md#e0120-route-in-app-init)）。`$route` も同様に、ここでは runtime が束縛しない。route が必要なら `route.enter` reducer 側で受け取ること。

制約がかかるのは引数が**到達する先**であって、書き方ではない：`fn here() -> Text = route.path` に対する `init = [load(here())]` も同じエラーであり、呼び出し位置に、ルートまでの連鎖を添えて報告される。ルートを読む `fn` 自体は他のどの位置でも合法である — tile も reducer も effect の `map-request` も、ルートを用意するマウントの後に走る。

`now` は使えるが、捕捉のされ方は同じ — app オブジェクトが構築された瞬間に評価され、effect が走る瞬間ではない。dispatch 時点の時刻が要るなら、結果を受ける reducer 側で取ること。

引数の周りに reducer も無いので、`emit` 式もここでは使えない（[E0305](./errors.md#e0305-fn-impurity)）。エントリそのものが dispatch である。

引数が panic しても、app オブジェクトの構築は止まらない。エントリは引数の代わりにその panic を持ち、マウントはそのエントリを dispatch するはずの位置で、エントリの `latest-per-key` の key の panic と同じように報告する（[HTTP §6.4](./http.md#_6-4-cancellation)）。報告先は `console.error` と `app.error` で、`category: "effect"`、`location` は `effect "<name>"` である。`episode-id` は、マウントの時点でホストの episode logger が episode を開いていない限り `None` である（[Lifecycle §7.2.3](./lifecycle.md#_7-2-3-the-app-error-reducer)）。そのエントリのリクエストは走らないが、他のエントリは dispatch され、アプリはマウントされる。`renderToString` も同じように報告し、bootstrap episode に `panic` step として記録する。そのページを hydrate するマウントは `app.init` を走らせないので、もう一度報告することはない。

---

## 1.13 反例

```kumiki snippet
# ❌ ローカル状態
tile Foo = let x = 0 in button(text=x.show)   # tile 本体に `let` はない：ここではパースエラー、子としては E0128

# ❌ effect の直接呼び出し
reducer r on=ui.click(B) do= http.get("/")   # emit 必須

# ❌ ラムダ
button(onClick=(() -> count + 1))            # 不可、reducer 名のみ

# ❌ null
type User = {name: Text | null}              # Option(Text) を使う

# ❌ 任意述語
type Even = Int where ($1 % 2 == 0)          # 登録済み述語のみ

# ❌ fn 内で slot 読む
fn current() = todos                          # fn 引数で受け取れ

# ❌ CSS 属性セレクタ
reducer r on=ui.change(input[type=file]) do= ...   # tile 名で書け

# ❌ arm のない match
tile Width = match size with                  # どの位置の match も `| pattern -> …` の arm を 1 つ以上とる：`match` の位置でパースエラー
```

---

## 1.14 完全例: Counter

```kumiki
type N      = nominal Int where between(0, 999)
slot count  : N    = 0

reducer inc   on=ui.click(IncBtn)   do= if count < 999 then count := count + 1
reducer dec   on=ui.click(DecBtn)   do= if count > 0   then count := count - 1
reducer reset on=ui.click(ResetBtn) do= count := 0

tile IncBtn   = button(text="+")
tile DecBtn   = button(text="-")
tile ResetBtn = button(text="reset")

tile App = column(
             heading("Count: " + count.show),
             row(DecBtn, ResetBtn, IncBtn) {gap: "sm"})

app Counter
    caps   = []
    routes = {"/" -> App, "/404" -> App}
    init   = []
```

→ [標準ライブラリ](./stdlib.md), [ルーティング](./routing.md), [01-counter](https://github.com/kumikijs/Kumiki/blob/main/packages/examples/apps/01-counter/app.kumiki)
