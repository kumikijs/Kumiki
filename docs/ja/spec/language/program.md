# 1.1 プログラムの構造 {#program}

Kumiki のプログラムは**定義**の集まりです。定義は 1 つのキーワードで始まり、名前と中身を持ちます。次のプログラムは 5 つの定義からできています。

```kumiki
slot count : Int = 0

reducer increment on=ui.click(IncButton) do= count := count + 1

tile IncButton = button(text="+1")
tile Home      = column(text(count.show), IncButton)

app Counter
    caps   = []
    routes = {"/" -> Home}
```

1 行目の定義は、次の 3 つの部分に分かれます。ほかの定義も同じ形です。

| 部分 | 1 行目での値 | 役割 |
|---|---|---|
| キーワード | `slot` | 定義の種類を決める |
| 名前 | `count` | ほかの定義から参照するときに使う |
| 中身 | `: Int = 0` | 書式は定義の種類ごとに決まっている |

定義を書く順序は自由です。後ろに書いた定義も参照できます。

## 1.1.1 定義の種類 {#kinds}

定義には次の 10 種類があります。`type` から `app` までの 7 種類を**レイヤ**と呼びます。

| キーワード | 定義するもの | 詳細 |
|---|---|---|
| `type` | 値の型 | [1.3](./types.md) |
| `slot` | アプリの状態を持つ変数 | [1.4](./slots.md) |
| `effect` | HTTP 通信や保存など、アプリの外へのリクエスト | [1.5](./effects.md) |
| `reducer` | イベントが起きたときの状態の更新と、`effect` の発行 | [1.6](./reducers.md) |
| `tile` | 画面の部品 | [1.7](./tiles.md) |
| `fn` | 引数から値を計算する関数 | [1.8](./functions.md) |
| `app` | アプリの入口。ルートと、使う権限を宣言する | [1.10](./app.md) |
| `theme` | 色・余白・文字などのデザイントークン | [4.1](../style/theme.md) |
| `motion` | アニメーション | [4.5](../style/motion.md) |
| `test` | テスト | [8.1](../testing/tests.md) |

## 1.1.2 定義ごとにできること {#abilities}

状態を変えられるのは `reducer` だけです。違反するプログラムはコンパイルできません。

| 定義 | `slot` を読む | `slot` を書き換える | `effect` を発行する |
|---|---|---|---|
| `slot` の初期値 | できない（[E0304](../errors/reducers.md#e0304)） | できない | できない |
| `effect` | できる | できない | できない |
| `reducer` | できる | できる | できる |
| `tile` | できる | できない | できない |
| `fn` | できない（[E0305](../errors/expressions.md#e0305)） | できない | できない |
| `app` の `init` | できる（初期値を読む） | できない | できる（起動時に発行する） |

## 1.1.3 名前の一意性 {#uniqueness}

名前は、定義の種類ごとに一意です。`slot` の `user` と `fn` の `user` は同時に定義できます。

| 条件 | 違反したとき |
|---|---|
| 同じ種類に、同じ名前の定義は 1 つまで | [E0007](../errors/program.md#e0007) |
| `app` は、プログラム全体でちょうど 1 つ | 無いと [E0003](../errors/program.md#e0003)、2 つ以上あると [E0004](../errors/program.md#e0004) |

## 1.1.4 プログラムのファイル {#files}

プログラムは、次のどちらかの形で置きます。

| 形 | コンパイルの対象 |
|---|---|
| 名前が `.kumiki` で終わるファイル | そのファイル |
| 名前が `.kumiki` で終わるフォルダ | その中にあるすべての `.kumiki` ファイル。階層の深さは問いません |

次の例では、フォルダ `app.kumiki` が 1 つのプログラムです。

```text
app.kumiki/
├── app.kumiki
├── theme.kumiki
└── tasks/
    ├── task.kumiki
    └── filter.kumiki
```

- `.kumiki` で終わる必要があるのは、プログラムにするフォルダの名前だけです。中のフォルダ（`tasks/`）には自由に名前を付けられます。
- 名前が `.` で始まるファイルと、名前が `.` で始まるフォルダの中は対象外です。
- 分割したファイルは、1 つのファイルに続けて書いた場合と同じ意味です。別のファイルの定義も、`import` などを書かずに名前で参照できます。[名前の一意性](#uniqueness)は全ファイルを通して判定します。
- どの定義をどのファイルに書いてもかまいません。ただし、1 つの定義を 2 つのファイルにまたがって書くことはできません。
- 定義の順序に意味がある場合（[同じイベントで動く `reducer`](./reducers.md#order)）は、ファイルをパスの昇順に並べた順序になります。

CLI のコマンド、MCP のツール、Vite プラグインは、どちらの形のパスも受け取ります。

### フォルダの中の 1 ファイル {#one-file}

ファイルの定義は、ほかのファイルの定義を参照します。そのため、フォルダの中の 1 ファイルを指定すると、コマンドとツールは拒否し、代わりに指定するフォルダを示します。

```
$ kumiki check app.kumiki/theme.kumiki
"/work/app.kumiki/theme.kumiki" is one file of the program "/work/app.kumiki": name that directory in its place
```

次の場合は、フォルダの中のファイルを独立したプログラムとして受け取ります。

- そのファイルに `app` があり、フォルダのほかのファイルにも `app` がある
- そのファイルに `app` があり、フォルダにほかの `.kumiki` ファイルが無い
- フォルダに `package.json` がある

ただし、定義を[編集](../tools/editing.md)したり[予約](../tools/log.md#lock)したりするコマンドは、フォルダに 1 つしか無いファイルも拒否します。[編集ログ](../tools/log.md)と予約は、フォルダのものを使うためです。

## 1.1.5 記法 {#notation}

この仕様書は、構文を EBNF で示します。記号の意味は次のとおりです。

| 記号 | 意味 |
|---|---|
| `名前 ::= …` | `名前` を右辺の形と定義する |
| `'…'` | 引用符の中の文字をそのまま書く |
| `[…]` | 括弧の中のどれか 1 文字。`a-z` は `a` から `z` までの文字 |
| `a \| b` | `a` か `b` のどちらか |
| `a?` | `a` を省略できる |
| `a*` | `a` を 0 回以上くり返す |
| `a+` | `a` を 1 回以上くり返す |
| `( … )` | まとめて 1 つとして扱う |
| `; …` | 行末までのコメント |

`,` で区切る並びでは、最後の要素の後にも `,` を書けます。構文では省略しています。`[1,,2]` のように前に要素の無い `,` は [E0000](../errors/program.md#e0000) になります。

次の名前は、どの節でも同じものを表します。

| 名前 | 表すもの | 定義 |
|---|---|---|
| `identifier` | 定義・引数・変数の名前 | [識別子](./lexical.md#identifiers) |
| `name` | `identifier` か、`true`・`false`・`now`・`null` 以外の予約語 | [予約語](./lexical.md#reserved-words) |
| `type-name` | 型の `identifier` | [`type` レイヤ](./types.md) |
| `text-literal`、`int-literal`、`number-literal`、`bool-literal` | `Text`、`Int`、`Int` か `Float`、`Bool` | [リテラル](./lexical.md#literals) |
| `literal` | 上の 4 つのどれか | [リテラル](./lexical.md#literals) |
| `operator` | 2 つの式をつなぐ記号 | [演算子](./expressions.md#operators) |
| `pattern` | `match` の分岐が受け取る値の形 | [パターン](./expressions.md#patterns) |
| `type-expr` | 型 | [`type` レイヤ](./types.md#syntax) |
| `expr`、`record` | 式、レコード | [式](./expressions.md) |
| `tile-expr` | 画面の部品 | [`tile` レイヤ](./tiles.md#syntax) |
| `duration` | `300ms` のような時間の長さ | [時間の長さ](./effects.md#duration) |

プログラム全体の構文は次のとおりです。

```ebnf
program    ::= definition*
definition ::= type-def | slot-def | effect-def | reducer-def | tile-def | fn-def | app-def
             | theme-def | motion-def | test-def
```

「Kumiki」と付いたコード例のうち、`app` を含まないものは定義だけを抜き出したものです。動かすには `app` を足します。
