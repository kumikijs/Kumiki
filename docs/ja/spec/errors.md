# エラーコード仕様

Kumiki のコンパイラ（`@kumikijs/compiler`）が報告する診断は、**パースエラー**と**型検査エラー**の 2 系統に分かれる。本書は両者を正規（normative）に列挙する。実装側でコードを追加・変更した場合は、本書も同時に更新しなければならない。

## エラーの形

型検査エラーは `KumikiError` として表現される：

```ts
type KumikiError = {
  code: string;     // "E0103" のような安定識別子
  kind: string;     // "undef-slot" のような機械可読な分類
  message: string;  // 人間向けメッセージ（対象名を含む）
  pos: Pos;          // { line, col }。複数ファイルのプログラムでは `file` も持つ
  severity?: "error" | "warning"; // 省略時は "error"
  unrendered?: "positional" | "text-prop" | "text-shadowed" | "positional-bound" | "text-bound"; // E0129 のみ
  accessor?: "keys" | "to-list";  // E0218 のみ
  endedScope?: NestedScopeKind;   // E0103 のみ：名前を宣言したスコープが、参照より前に終わっている
  laterScope?: NestedScopeKind;   // E0103 のみ：名前を宣言するスコープが、参照より後に始まる
  namesInScope?: readonly string[]; // E0103 のみ：未定義の名前が書かれた位置で束縛されている名前
  untaggedType?: string;          // E0116 の `undef-variant` のみ：タグが書かれた位置で宣言された、union でない型
  nearestSection?: string;        // E0714 のみ：キーを書き換える先の、ただ 1 つのセクション
  missingArms?: readonly string[]; // W0232 のみ：どの arm にも一致しない値それぞれのパターン
  decoder?: string;                // W0236 のみ：`pos` のリクエストに書く decoder
  didYouMean?: readonly string[];  // E0103・E0105・E0108・E0117・E0801 のみ：書かれた名前が指していると考えられる名前
  followsFrom?: string;           // `check --json` の E0801 のみ：絞り込みフラグが外した、この診断と同じことを述べる診断のコード
};

type NestedScopeKind = "if" | "for" | "match" | "let-in" | "for-expr" | "match-expr";
```

`code` は永続的な契約であり、一度割り当てたら意味を変えない。`kind` は同一 `code` 配下の細分類で、診断ロジックの分岐に使う。`severity` は省略時 `"error"`（既存の診断との後方互換のため、未指定 = error 扱い）。`"warning"` は非致命的で、CLI では stderr、Vite では Rollup の `this.warn` に流れるが、終了コードを変えずビルドも止めない。

`kumiki fix` が別の名前を書いて直す診断（`E0102`〜`E0107`、`E0116`〜`E0118`、`E0209`、`E0211`、`E0216`）の `pos` は、対象の名前がどこに書かれていても、その名前の最初の文字にある：`test` の行の下に書いた `reducer-test` の対象、`user.name := …` の slot、`motion: "fadeIn"` の引用符の内側である。だからエディタはその名前に下線を引け、`kumiki fix` は `pos` にあるテキストだけを置き換える。メンバー（`E0108`、`E0801`）は、それを読む式の先頭で報告され、パッチはメンバーの名前を置き換える。ほかのコードの `pos` は、そのコードの項に書いてある位置か、名前を持つ式・節・定義にある：未知の capability（`E0302`）はその `app` で報告される。

`kumiki check` は各診断を、重大度で始まる 1 行で出力する：`<severity> <code> <kind> at <line>:<col>: <message>`。たとえば `error E0103 undef-ref at 4:30: Reference to undefined name "totl"` や `warning W0212 ui-event-tile-mismatch at 2:17: …`。複数ファイルのプログラム（[言語コア §1.1.2](./language.md#_1-1-2-the-files-of-a-program)）では位置が `at tasks/task.kumiki:4:30` のようにファイルで始まり、行はそのファイルの中での行である。重大度の語は `severity` フィールドそのものなので、読み手はコードの先頭文字が何を表すかを知らなくても、助言の診断と失敗とを見分けられる。`build`・`test`・`smoke`・`run`・`replay` も同じ形で診断を出力する。`fix` も、一覧にする診断をすべてこの形で行頭から出力する。パッチを提案する診断（その下に字下げした `fix: …` の行で編集を示す）、パッチのないエラー（後ろに `[<reason>]` が付く）、残ったエラー、警告、そして `--auto-patch` ではコンパイルエラーと、拒否したパッチが持ち込むはずだったエラーである。MCP の `kumiki_fix` のドライランも同じ形で一覧にし、パッチのないエラーの後ろには `(no auto-patch)` が付く。JSON で答える MCP ツールは、代わりに各診断に `severity` を載せる。

パースエラーは `ParseError`（`message` + `pos`）、字句エラーは `LexError` として `throw` される。どちらも `code` を持たない — その段は最初のエラーで停止するので、コードが指し示すべき診断の集合が存在しない。出力そのものが診断の集合であるツール（ビルドの報告 — `kumiki build` はそれをチェッカの診断と同じ形で表示する — 、`kumiki fix` のロールバック報告、MCP ツールの JSON エンベロープ）は、「診断ゼロ = クリーン」が保たれるように [E0000](#e0000-parse-error) を合成する。`kumiki check --json` と MCP ツールの JSON に含まれる診断はすべて `severity` を持ち、省略されないので、クライアントは上記の既定値を知らなくてよい。位置は `line` と `col` で持つ。`kumiki check --json` は、診断のある `file` と `definition` を加える（[AI 編集 §9.6](./ai-edit.md#_9-6-error-codes-and-automatic-repair)）。

チェッカのコードは `packages/compiler/src/typecheck.ts` と `packages/compiler/src/typecheck/` 配下のモジュールから発行され、`E0000` は `packages/compiler/src/compile.ts` の `parseFailure` が組み立て、上記のツールがそれを呼ぶ。

診断のなかには、どの修正が当てはまるか、あるいはどれも当てはまらないかを示すフィールドを持つものがあり、`kumiki fix` はメッセージではなくそのフィールドを読んで修正を選ぶ：[E0129](#e0129-unrendered-arg) の `unrendered`、[E0218](#e0218-for-over-non-list) の `accessor`、[E0103](#e0103-undef-ref-undef-slot) の `endedScope` または `laterScope`、[E0116](#e0116-undef-call-undef-variant-undef-qualifier) の `undef-variant` の `untaggedType`、[E0714](#e0714-test-section-unknown) の `nearestSection`、[W0232](#w0232-partial-match-warning) の `missingArms`、[W0236](#w0236-unchecked-answer-warning) の `decoder`、[E0103](#e0103-undef-ref-undef-slot)・[E0105](#e0105-undef-tile)・[E0108](#e0108-undef-member)・[E0117](#e0117-undef-type)・[E0801](#e0801-undef-method) の `didYouMean` である。どれも当てはまらない診断には現れないので、フィールドがないことにも意味がある。たとえばスコープのフィールドをどちらも持たない E0103 は、ただの綴り間違いとして読まれる。`kumiki check --json` と MCP ツールは、そのフィールドを診断にそのまま載せるので、クライアントはメッセージの文面を照合せず、フィールドからどの修正が当てはまるかを見分けられる。

## コード体系

| 帯 | 領域 |
|---|---|
| `E00xx` | アプリ構造（ルーティングの必須要件など） |
| `E01xx` | 名前解決（未定義の参照・予約名との衝突） |
| `E02xx` | 型の不一致 |
| `E03xx` | ケイパビリティと純粋性 |
| `E04xx` | モーション |
| `E06xx` | reducer の書き込み規則 |
| `E07xx` | オプトイン検査：a11y／strict-icons／テスト DSL 不変条件 |
| `E08xx` | ランタイムハザード（コンパイルは通るが実行で壊れる書き方） |
| `W02xx` | 非致命的な警告（ビルドは成功する） |

## 自動修正のカバレッジ {#auto-patch-coverage}

`kumiki fix`（および `kumiki fix --apply`）は、診断の一部についてソースを決定的に書き換える。適用されたパッチはすべて回帰ゲートを通る：合成後のソースを再パース・再型検査してから書き込みを確定し、結果に新しい失敗が入るか、既存の失敗を 1 つも解消できなかった場合はロールバックする。

警告は、`kumiki fix app.kumiki W0232` のようにそのコードを指定したときだけ修復する。プログラムは書かれたとおりに動き、パッチが書くものに同意するか中身を埋めるかは作者が決めることだからである。コードを指定しなければ、`fix` は、警告のうち修復のあるコードを挙げる。このときゲートが求めるのは、指定した警告が 1 つは解消され、エラーが増えないことである。

パッチは診断の位置だけに書く。同じ行のほかの場所にある同じ語（本体が slot を綴り間違えた名前と同じ名前の reducer など）はそのまま残る。その位置のテキストがメッセージの引用する名前でなければ、パッチは無い。

チェッカーは、未知の名前が受け取るもの（effect の引数や capability など）を読まない。そのため、正しい名前を書くと、そこにあるエラーが初めて見えることがある。そうなるパッチはスキップ理由 `repair-shows-an-error`（`E0714` では `e0714-section-has-errors`）で外し、残りのパッチを書き込む。

ゲートが問うのは修復が**失敗を持ち込んだか**であって何かが動いたかではない。そのため診断の同一性は**コード・kind・メッセージ**で取り、2 つの集合を多重集合として比較する。位置は意図的に含めない：置換後が置換前より短ければ同じ行の右にある診断はすべてずれ、行を挿入する修復はその下の診断をすべてずらすので、位置で照合すると触れてもいない診断が「修復が作ったもの」として読まれてしまう。メッセージ自体が書く位置も同じく含めない：`E0103` の「declared later, at 8:28」は宣言の位置を書いており、行や列を動かす修復はその位置も動かすので、ゲートはメッセージ中の `行:列` をどれも任意の位置として読む。1 つのコードを持つ 2 つの診断を区別するのはメッセージである。これが効くのは、別の修復が件数の帳尻を合わせてしまう場合である：1 つの `E0211` を言い換え、同時に 1 つの `E0119` を解消すると、コード別の件数だけでは綺麗な修復に見えるのに、言い換えられた診断はファイルに残ったままになる。集合の所属ではなく件数で比べるのは、同一の 2 つのうち 1 つを解消済みと数えられるようにするためである。`E0301 → E0302` のような 1 対 1 の入れ替わりは、コードが違うので従来どおり捕まる。

| コード | 自動修正 | 方針 |
|---|---|---|
| `E0001` | なし | リダイレクトの代わりに `/404` が描画する tile、`sub-routes` から外すエントリを別の場所で使うかどうか、`/` が表示する tile は、いずれも作者の意図。 |
| `E0102` | あり | 既知の reducer 名に対する近傍名の提案（Levenshtein ≤ 2 または ≤ 25%）。 |
| `E0103` | あり | 診断の `didYouMean` にある、ただ 1 つの variant のタグ。なければ、既知の slot 名に対する近傍名の提案。値を読む位置では `fn` 名（`xs.map(dobule)`）と、その周りで束縛された名前（`let`・`for`・仮引数・パターン）も候補になる。診断は束縛された名前を `namesInScope` に持つ。代入先が束縛された名前であるか、どの slot にも劣らず束縛された名前に近いときは、パッチを出さない。名前を宣言するスコープ — reducer の `if` の枝・`for` の本体・match arm・block、`let … in` の本体、tile の `for` の本体、`match` 式の arm — の外で、つまりそのスコープが終わった後か始まる前に、同じ定義の中でその名前を読んでいる場合（診断の `endedScope` か `laterScope` が設定されている）はパッチを出さない：読み出しは綴りの誤りではなくスコープ外であり、名前を置き換えた読み出しは型検査を通って別の値を読むことがある。宣言と読み出しのどちらを動かすかはユーザの意図である。`$` で始まる名前（`$1`、`$2`、`$e` など）にもパッチを出さない：読む位置でスコープ内の何も束縛していないもの（束縛した fragment の後の `$1`、`in=` を宣言しない tile や引数のない `fn` の `$1` など）と、代入先の根に書いたもの（`$el.x := …`）である。`$` で始まる名前を与えるのはスコープ内の束縛だけで、`$` で始まるトップレベル定義はないので、最も近い宣言済みの名前は別の値である。 |
| `E0104` | あり | 宣言済みの `effect` 名と、プログラムが宣言しない[標準 effect](./stdlib.md#_2-6-標準-effect) に対する近傍名の提案（スコープ限定 — 名前の近い tile や slot は候補にならない）。 |
| `E0105` | あり | 診断の `didYouMean` にある、ただ 1 つの名前。プログラムが定義する tile か、組み込み tile を書ける位置では組み込み tile で、プログラム自身の tile が優先する。名前が variant のタグであるところでは、綴りは正しいのでパッチを出さない。 |
| `E0106` | あり | `on=timer(d, name=N)` から収集したタイマー名に対する近傍名の提案（スコープ限定 — トップレベル定義は候補にならない）。 |
| `E0107` | あり | 宣言済み motion 名に対する近傍名の提案。 |
| `E0108`、`E0801` | あり | 診断の `didYouMean` にある、ただ 1 つの名前。受け手のフィールドか、書かれた引数を取るメンバーである。 |
| `E0116` | あり | 宣言済み `fn` 名と組み込み呼び出しに対する近傍名の提案（スコープ限定 — 名前の近い slot や tile は候補にならない）。`undef-variant` はプログラムが書くすべての union のタグと標準ライブラリのタグに対して、`undef-qualifier` はそれらのタグ・型名・組み込み呼び出しの名前空間に対して提案する——メッセージ自身の提案が選ばれる候補と同じである。宣言された型が union でない位置に書かれた `undef-variant`（診断の `untaggedType` が設定されている）にはパッチを当てない：そうした型はタグを名指さないので、そこに書いたどのタグも [E0201](#e0201-type-mismatch) になる。プログラムのいずれかの定義が持つ名前——値として書かれた tile の名前など——の `undef-variant` にも当てない：名前の綴りは正しく、それに近いタグは別のものを指す。 |
| `E0117` | あり | 診断の `didYouMean` にある、ただ 1 つの型名。プログラム自身の `type` 定義を先に、続いてプリミティブ・標準ライブラリのドメイン型・generic コンストラクタ（スコープ限定 — 名前の近い slot や fn は候補にならない）。 |
| `E0118` | あり | 宣言済みの theme 名と slot 名に対する近傍名の提案 — `app.theme` が受け付ける 2 つの名前空間（スコープ限定 — 名前の近い tile や reducer は候補にならない）。 |
| `E0209` | あり | scrutinee union の variant タグに対する近傍名の提案（組み込みの `Option` / `Result` と、別名を辿ったユーザ `TypeDef` の body）。 |
| `E0211` | あり | セレクタの対象について、宣言済み tile 名に対する近傍名の提案。 |
| `E0216` | あり | 宣言された union の variant タグに対する近傍名の提案。解決方法はパターン側の E0209 と同じ。 |
| `E0119` | あり | 報告位置の `$route` を `route` に書き換える — slot が現在のルートを保持し、どの reducer からも読める。 |
| `E0121` | なし | 代わりの名前を選び、body 内のすべての読みを書き換えるのは作者の意図であり、静的修復の外。 |
| `E0122` | なし | 2つの束縛のどちらが誤りで、もう一方を何と呼ぶべきかは作者の意図。 |
| `E0123` | なし | 2つの束縛のどちらが誤りで、もう一方を何と呼ぶべきかは作者の意図 — E0122 と同じであり、その規則をトリガに適用したものだからである。 |
| `E0130` | なし | 束縛をペイロードに一致させたかったのか名前を付けたかっただけなのか、また宣言した名前をどう付け直すかは作者の意図。 |
| `E0218` | あり | 反復対象に欠けているリストアクセサを付ける（`Map` なら `.keys`、`Set` なら `.to-list`）。反復する式が裸の名前のときのみ。それ以外の対象には修正を出さない：`Option` の `None` や `Result` の `Err` で何を反復するか、`Text` をどこで区切るかは作者の意図である。 |
| `E0129` | あり | テキスト系 builtin の `text=` を位置引数の内容にする。または、位置引数に隠れた `text=` と、`editable` の `bind=` に置き換えられる内容を取り除く。それ以外の捨てられる位置引数には一意の修正が無く、`{ … }` ブロックの `text` は書き換えないので、どちらもパッチしない。 |
| `E0243` | なし | bind を tile の中のコントロールに移すのか、builtin の代わりにコントロールを呼ぶのか、値を内容として渡すのかは作者の意図。 |
| `E0244` | なし | その属性の名前はページのスタイルシートやテストが選択に使うものなので、別の名前を選べるのは作者だけである。 |
| `E0245` | なし | body が代わりに何を読むか、slot なのかトリガが束縛する名前なのかは作者の意図である。 |
| `E0246` | なし | `{}` を `Map`・`Set`・レコードのどれとして、何を入れるつもりで書いたのかは作者の意図。 |
| `E0247` | なし | 別の値を書くか、この値を slot の初期値にするか、専用の slot に置くかは、ユーザの意図である。 |
| `E0248` | なし | JSON がタグをどのキーに持つか、ペイロードを包むレコードがそれを何と呼ぶかは、API が決めることである。 |
| `E0249` | なし | ない値の代わりにどの値を使うかはユーザの意図である。 |
| `E0220` | なし | フォールバックの `in=` は決まっているが、その body が `PanicInfo` の与える形で panic を読むかは作者の意図である。 |
| `E0301` | あり | 必要なケイパビリティをアプリの `caps = [...]` 配列の最後の要素の直後へ追記する。その要素の後ろのコメントはコメントのまま残る。 |
| `E0003` | なし | エントリポイントの合成は root tile・ルートテーブル・ケイパビリティ集合の選択を伴う。静的修復ではなくユーザの意図である。 |
| `E0004` | なし | どちらの app が意図されたものか、もう一方の routes を統合すべきかはユーザの意図である。 |
| `E0005` | なし | 循環のどの辺が誤りで、そこに何を描くべきかはユーザの意図である。 |
| `E0006` | なし | 再帰をデータに対する畳み込みへ書き換えるのは置換ではなくアルゴリズムの変更である。 |
| `E0007` | なし | 2 つの定義のどちらが意図されたものかはユーザの意図であり、誤った方を消すと挙動が無言で変わる。 |
| `E0008` | なし | 同様に、どの出現を残すかはユーザの意図であり、`caps` の場合はケイパビリティの判断そのものである。 |
| `E0009` | なし | 連鎖上のどの名前がレコード・ユニオン・プリミティブであるべきで、その本体が何かはユーザの意図である。 |
| `E0304` | なし | 導出値をどこで計算するか（`fn` か、入場時に 1 度だけ走る reducer か）はユーザの意図である。 |
| `E0306` | なし | `E` を `Text` に書き換えること自体は機械的だが、古い `E` に合わせて書かれた `.err` の読み取り（`$e.message`、`$e.code`）もメッセージに合わせて書き直す必要があり、それらのフィールドで何を得たかったかはユーザの意図である。 |
| `E0307` | なし | `out=` を `Result(T, HttpError)` に書き換えること自体は機械的だが、古い `E` に合わせて書かれたテストの mock（`Text` に対する `err("boom")`）も `HttpError` に書き直す必要があり、プログラムが自身の `E` に何を持たせたかったかはユーザの意図である。 |
| `E0310` | なし | メッセージは答えを受け取れる `out=` を示すが、間違っているのが `out=` と `decode` のどちらかはユーザの意図であり、古い型に合わせて書かれた `.ok` の読み取りも書き直す必要がある。 |
| `E0311` | なし | `E` を `{message: Text}` に書き換えること自体は機械的だが、古い `E` に合わせて書かれた `.err` の読み取りも `message` に合わせて書き直す必要があり、古い `E` から何を得たかったかはユーザの意図である。 |
| `E0210` | なし | 型引数の追加はユーザの意図の合成であり、静的修復の外側にある。 |
| `E0714` | あり | キーを、メッセージが提案するセクションに書き換える。候補はテストの種別と節ごとの閉じた一覧である。診断はそのセクションを `nearestSection` に持ち、これがなければ修正を出さない：近いセクションがないか同じ近さのものが 2 つあるとき、キーがセクションの名前で始まるもっと長い名前（`slots-not`）であるとき、キーがテストのもう一方の節のセクションであるとき、その節がそのセクションをすでに書いているか 2 度綴り間違えているとき、`panic` が別のセクションと並ぶことになるとき。 |
| `W0232` | 指定時のみ | メッセージが挙げる値ごとに、arm `\| <pattern> -> ()` を `match` の最初の arm の上に書く。中身は作者が埋める。診断はパターンを `missingArms` に持ち、これがなければ修正を出さない：メッセージが挙げる数より多くの値があるとき、書くべき arm は `_ -> …` である。 |
| `W0236` | 指定時のみ | リクエストの最後のフィールドとして `decode: Decoder.Json(T)` を書く。`T` は `out=` が宣言する型である。診断は decoder を `decoder` に持ち、これがなければパッチもない。計算されたリクエストと、decoder に書ける名前のない `T` がこれにあたる。 |
| その他 | なし | 現時点では自動修復の対象外（よくある形が見つかれば issue を立てること）。 |

<a id="names-of-other-languages"></a>`E0103`・`E0105`・`E0108`・`E0117`・`E0801` が報告する名前は、その位置に書ける名前の中から次の順に探す。見つかったものをメッセージが提案し、診断がその名前を `didYouMean` に持ち、1 つだけなら `kumiki fix` がそれを書く。

1. 大文字小文字や区切りだけが違う同じ名前：`startsWith` と `starts_with` は `starts-with` である。
2. 下の表にある名前。照合の仕方は 1 と同じ。
3. 最も近い名前。3 文字につき 1 編集まで、または文字の入れ替わりだけのもの。`E0103` には使わない（`kumiki fix` が後述の順位付けで候補を選ぶ）。ほかの受け手が持つメンバーにも使わない（綴りは正しい）。

右の列の式は、提案するだけで `kumiki fix` は書かない。書かれたものと違う引数を取るメンバーも同じである：`o.unwrap()` には `.get-or(…)` を示し、その引数は書き手が選ぶ。

| 書いた名前 | Kumiki での名前 |
|---|---|
| `.toLowerCase` `.toLower` `.lowercase` `.downcase` | `.lower` |
| `.toUpperCase` `.toUpper` `.uppercase` `.upcase` | `.upper` |
| `.hasPrefix` · `.hasSuffix` | `.starts-with` · `.ends-with` |
| `.strip` · `.substring` `.substr` | `.trim` · `.slice` |
| `.toString` `.toText` `.str` | `.show` |
| `.toNumber` | `.parse-int`, `.parse-float` |
| `.toInt` · `.toFloat` | `.to-int`, `.parse-int` · `.to-float`, `.parse-float` |
| `.encodeURIComponent` | `.url-encode` |
| `.append` `.pushBack` · `.unshift` `.pushFront` | `.push` · `.prepend` |
| `.extend` `.concatenate` | `.concat` |
| `.reduce` `.foldl` `.foldLeft` `.inject` | `.fold` |
| `.includes` `.include` `.contains` `.has` `.member` | `.contains`, `.has` |
| `.first` · `.rest` | `.head` · `.tail` |
| `.distinct` `.uniq` `.dedupe` | `.unique` |
| `.count` `.len` `.length` `.size` | `.length`, `.size` |
| `.toArray` `.collect` | `.to-list` |
| `.andThen` `.chain` `.bind` | `.flat-map` |
| `.set` `.put` · `.delete` `.del` | `.insert` · `.remove` |
| `.intersection` · `.difference` | `.intersect` · `.diff` |
| `.unwrap` `.unwrapOr` `.getOrElse` `.orElse` `.valueOr` `.withDefault` | `.get-or` |
| `.unwrapErr` | `.get-err` |
| `.isPresent` `.isJust` · `.isAbsent` `.isNothing` | `.is-some` · `.is-none` |
| `.any` `.some` `.exists` | `.find(…).is-some` |
| `.every` `.all` | `.find(!(…)).is-none` |
| `.take` · `.drop` `.skip` | `.slice(0, n)` · `.slice(n)` |
| `String` `Str` · `Boolean` | `Text` · `Bool` |
| `Integer` `Long` · `Double` `Decimal` · `Number` | `Int` · `Float` · `Int`, `Float` |
| `Void` | `Unit` |
| `Array` `Vec` `Vector` `Seq` · `Dict` `Dictionary` `HashMap` · `HashSet` | `List` · `Map` · `Set` |
| `Maybe` `Optional` · `Either` | `Option` · `Result` |
| `Date` `DateTime` `Timestamp` `Instant` | `Time` |
| `none` `nothing` `nil` | `None` |
| `checkbox` · `toggle` · `range` | `check` · `switch` · `slider` |
| `textfield` `textinput` `textbox` · `dropdown` `combobox` · `btn` | `input` · `select` · `button` |
| `div` `container` `view` `wrapper` | `box` |
| `col` `vstack` · `hstack` | `column` · `row` |
| `section` `header` `footer` `main` `nav` `aside` `article` | `region` |
| `p` `span` `paragraph` · `h1` … `h6` `title` | `text` · `heading` |
| `a` `anchor` · `img` `picture` · `hr` `separator` | `link` · `image` · `divider` |
| `ul` `ol` · `li` | `list` · `list-item` |
| `thead` · `tbody` · `tr` · `td` `th` | `table-head` · `table-body` · `table-row` · `table-cell` |
| `dialog` · `sheet` `sidebar` · `snackbar` | `modal` · `drawer` · `toast` |
| `accordion` `disclosure` · `loader` `loading` | `details` · `spinner` |
| `outlet` `routerOutlet` | `route-outlet` |

上のそれ以外の近傍名の提案は、すべて 1 つの順位付けである（`E0714` は短い閉じた一覧から独自の規則で選ぶ。省略形も受け付け、同点のときは候補を挙げずにスキップする）。書かれた名前から Levenshtein 距離で最も近い候補を、その距離が 2 以下、または名前の長さの 4 分の 1（切り上げ）以下であるときに残す。名前空間がプログラム自身の名前と並べて組み込みの名前を持つ場合は、ここでも上の 3 でも、同じ距離ならプログラムが宣言した名前が組み込みの名前に優先する：`Filtre` は宣言された `Filter` からも組み込みの `File` からも 2 編集であり、パッチは `Filter` を書く。パッチを書くのは候補が 1 つだけ残ったときに限る。2 つ以上残れば**同点**である — `count` は `countA` からも `countB` からも 1 編集 — どちらを意図したかはプログラムのどこにも書かれていないので、`kumiki fix` はどちらも書かず、その診断を理由 `close-names-tied` 付きのスキップとして報告し、同点の候補をソート順でスキップの `candidates` に挙げる。それが最初のスキップなら、`kumiki_auto_patch` の `no-patch` の結果も同じ `reason` と `candidates` を持つ。検証ティアの未知の reducer のメッセージは、代わりに同点の候補をすべて挙げる：どの reducer も指さない `{dispatch}` ステップ（[テスト §8.10](./testing.md#_8-10-the-three-layers-of-tooling-verification)）は `no reducer named "add" — did you mean "addA" or "addB"?` で失敗する。

失敗した `test` からの振る舞い修復（`kumiki fix --auto-patch <test-name>`）は別のティアで、失敗した leaf を一意のソース位置まで辿れる場合に機能する：

- 文字列 / 数値 / 真偽値リテラルの完全一致。**スコープを考慮した曖昧性解消**付き：対象 tile / reducer 自身の行範囲を優先し、次にその依存、最後に無関係なコードの順で選ぶ。
- **文字列の前後一致修復**：`actual` と `expected` が共通の接頭辞・接尾辞を持つとき、食い違う中間部分だけを差し替える。
- **reducer の算術修復**：失敗した slot を書く reducer がちょうど 1 つのとき、`slot := slot ± N` を期待される差分に合わせて書き換える（符号の反転・オペランドの変更）。

## E00xx — 構造

### E0000 `parse-error`

ソースを字句解析／構文解析できなかった。チェッカは生成しない — parser は throw するので、診断の*リスト*を返さなければならないツールが、空のリスト = クリーンという意味を保つためにこのコードを合成する。`message` は parser 自身の文言、`pos` は停止したトークンの位置。

> `Parse error at <line>:<col>: <what was expected>`

文字列は複数行にわたってよいので、`"` が 1 つ抜けると、それより後の文字列はすべて内と外が逆に読まれ、parser は離れた場所で止まる。エラーより前にそうした文字列が見つかれば、メッセージの末尾に `— does the string that starts at <line>:<col> lack its closing quote?` という問いが付く。まずその位置を見る。意図して複数行に書いた文字列については尋ねない。

**修正**：報告された位置の構文を直す。この文書の他のコードはすべて、パースできるファイルを前提にしている。

### E0001 `404-is-redirect` / `404-in-sub-routes` / `404-spelling` / `no-route`

`/404` はどのルートにもマッチしないパスのフォールバックである。`app.routes` に属し、tile を描画する。書かないアプリはそこに組み込みのページを表示する（[ルーティング §3.1.3](./routing.md#_3-1-3-404-is-reserved)）。

- `404-is-redirect`：`app.routes` の `/404` のエントリがリダイレクト（`"/404" ->> "/"`）であり、フォールバックが描画する tile ではない。リダイレクトの位置で報告する。`/404` の tile と並んだ `/404` のリダイレクトは [E0008](#e0008-duplicate-clause-duplicate-key-duplicate-field-duplicate-param-duplicate-variant) だけになる：tile がフォールバックを担うからである。
  > `Route "/404" is a redirect, but "/404" is the fallback for paths no route matches and has to render a tile — write "/404" -> <Tile>`
- `404-in-sub-routes`：tile の `sub-routes` マップに `/404` のエントリがある。tile を指名していてもリダイレクトでも同じである。エントリの位置で報告し、それがそのエントリの唯一の報告になる：指名するターゲットも、そのエントリを通るリダイレクトのループも、重ねて検査することはない。1 つのマップに `/404` のエントリが 2 つあれば、それぞれを報告し、その組は [E0112](#e0112-duplicate-sub-route) にもなる。`/404` に対してマッチされるサブルートはないので、エントリは決して使われない。どのサブルートにもマッチしない子のパスは、親自身のパスにサブルートの tile があればそれを、なければ app の `/404` を描画する（[ルーティング §3.6.3](./routing.md#_3-6-3-matching-rules)）。
  > `Tile "<tile>" has a sub-route at "/404", which is reserved for the app's fallback — no sub-route is matched against it. Remove it: a child path that no sub-route matches renders the sub-route tile at the parent's own path if there is one, or else the app's "/404"`
- `404-spelling`：`app.routes` のキーが `"/404/"` のように `/404` を別の書き方で書いている。何に向けたエントリでも、キーの位置で報告する。ほかのキーは末尾のスラッシュの有無にかかわらずマッチするが、フォールバックになるのは `"/404"` と書いたエントリだけである。このエントリがマッチするのはパス `/404` だけで、マッチするルートのないほかのパスは組み込みのページを表示してしまう。
  > `Route "/404/" is not the page for the paths no route matches, which only an entry written "/404" is — write "/404"`
- `no-route`：`app.routes` に tile を描画するエントリがない。節がないか、マップが空か、すべてのエントリがリダイレクトである。app の位置で報告し、`404-is-redirect` とは重ねない。
  > `app.routes renders no tile, so every path would show the built-in "Not found" page — write "/" -> <Tile>`

**修正**：`/404` のリダイレクトは、app 自身の `routes` で tile に置き換える（`"/404" -> NotFound` など）か、削除して組み込みのページのままにする。マッチしないパスを別のページへ送るには、ワイルドカードをリダイレクトする（`"/*" ->> "/"`）。`sub-routes` マップの `/404` のエントリは削除する。フォールバックのキーは `"/404"` と書く。ルートのない app には最初のページを書く：`"/" -> App`。詳細は [ルーティング](./routing.md)。

### E0002 `duplicate-timer-name`

2 つ以上の `timer(d, name=N)` トリガーが、同じタイマー名 `N` を宣言している。タイマー名は単一のネームスペースを共有し、`stop-timer(N)` が一意に定まるようアプリ内で一意でなければならない。

> `Timer name "<name>" is declared more than once`

**修正**：いずれかのタイマーを改名し、各 `name=` を一意にする。詳細は [timer](./lifecycle.md#_7-1-5-timer)。

### E0003 `missing-app`

プログラムに `app` 定義が 1 つも無く、エントリポイントが存在しない。ルートテーブルも、マウントすべきルート tile も決まらない。空ファイルもこのケースに含まれる。位置は `1:1`——欠けているものには位置が無いため。

> `Program has no app definition`

これを判定するのはコード生成ではなく検査である。**絞り込み無しの** `check` が `ok` と報告したものは必ずビルドできなければならない（`--types` / `--refs` / `--effects` は報告を 1 つの帯に絞るため、より小さい問いに答える。ただし `E00xx` はどの絞り込みも選ばないため常に残る）。詳細は [アプリエントリ](./language.md#_1-12-アプリエントリ-app)。

唯一の例外は構築途中のプログラムである。[AI 編集](./ai-edit.md)の動詞は定義を 1 つずつ追加していくため、この要求を課すと `app` が入るまでの全編集がロールバックされてしまう。したがって編集時は要求を外して検査し、未完成であることは `kumiki check` が報告する。

**修正**：`caps` / `routes` / `init` を持つ `app` 定義を追加する。

### E0004 `duplicate-app`

プログラムが `app` 定義を 2 つ以上宣言している。エントリポイントは 1 つであり、コード生成は最初の 1 つを読んで残りを捨てる。つまり 2 つ目の `app` が持つ routes / caps / init / theme は、どこにも現れないまま成果物から消える。2 つ目以降の各定義位置で 1 件ずつ報告する。

> `Program declares more than one app definition ("<name>"), the first at <place>`

`E0003` と違い、構築途中のプログラムでも緩和されない — app が 1 つ足りないのは未完成だが、1 つ多いのは誤りである。

**修正**：余分な定義を削除するか統合する。app を差し替えるなら `replace` するか、新しいものを追加する前に古いものを `remove` する。

### E0005 `tile-cycle`

tile が、直接またはほかの tile を経由して自分自身へ展開している（[tile 層の不変条件](./language.md#_1-7-2-不変条件) 不変条件 4）。コード生成は子をすべてインライン展開するため、循環は無限の木になる。これが無かった頃は、位置も無く関係する tile の名前も出ないままスタックを使い切っていた。1 つの循環につき 1 件、その循環の最初の辺——メッセージが名指しする tile の中——で報告する。

> `Tile "<name>" expands into itself (<A> → <B> → <A>)`

辺はコード生成がたどるものと同じである：本体が描画する tile 呼び出し——本体の先頭にあるもの、または位置引数を子として描画する builtin の位置引数にあるもの（`column(B)`）——とそうした位置に書かれた tile の名前（`column(leaf)`）、`for` / `when` / `if` / `match` の各分岐、そしてその tile 自身の `error-boundary`——boundary の本体は、それを宣言した tile が描画されるあらゆる位置、すなわち呼び出し箇所、ルートのターゲット、ほかの tile のフォールバックで `catch` の中へインライン展開される（[ライフサイクル §7.3](./lifecycle.md#_7-3-エラー境界-タイル単位)）。したがって戻ってくる boundary はほかの子と同様に循環を閉じ、自分自身へ戻ってくるフォールバックの連鎖も同じである：`tile Oops in=PanicInfo error-boundary=Oops` は `Oops → Oops` として、その `error-boundary` 節で報告される。`sub-routes` は辺ではない：サブルートは `route-outlet` を通じてルーターが選択し、インライン展開されることはない。値の位置も辺ではない：値 builtin の内容（`text(leaf)`）とユーザー tile の入力（`Card(leaf)`）は値なので、そこに書かれた名前はその名前が指す値として読まれ——slot は tile と名前を共有してよい（[E0007](#e0007-duplicate-definition)）——何もインライン展開されない。`tile leaf = column(text(leaf))` は slot `leaf` を表示し、自分自身へは展開しない。位置引数を描画しない builtin（`button`、`spinner` など）も、そこに書かれたものを何もインライン展開しないので、`tile A = column(spinner(A))` は循環ではない：その引数は [E0129](#e0129-unrendered-arg) だけになる。

**修正**：循環を断つ。繰り返しはコレクションに対する `for` に、描き分けは `when` / `match` に属し、いずれも tile が自分自身を含む必要はない。

### E0006 `fn-cycle`

`fn` が、直接またはほかの関数を経由して自分自身を呼んでいる（[fn 層の不変条件](./language.md#_1-8-3-不変条件) 不変条件 5）。直接再帰は明確に禁止されており、相互再帰も「深さを型レベルで証明できる場合」に限って認められる——その証明を書く形式が言語に無いため、呼び出しグラフの循環はすべて報告する。1 つの循環につき 1 件、その循環の最初の呼び出し位置で報告する。

> `fn "<name>" calls itself (<f> → <g> → <f>)`

**修正**：繰り返しをデータ側で表現する。`List` に対する `fold` / `map` / `filter` は構成上必ず停止し、それこそがこの不変条件が守ろうとしているものである。

### E0007 `duplicate-definition`

同じ層の定義が 2 つ以上、同じ名前を共有している。シンボル収集は名前ごとに 1 エントリしか保持しないため、後の宣言が先の宣言を置き換え、**実行されたプログラムは書かれたプログラムと別物になっていた**。最初のもの以降の各宣言位置で 1 件ずつ報告する。

> `<layer> "<name>" is declared more than once, first at <place>; only one of the two declarations takes effect`

複数ファイルのプログラム（[言語コア §1.1.2](./language.md#_1-1-2-the-files-of-a-program)）では、2 つの宣言が別々のファイルにあることもある。そのとき `<place>` は、`tasks/task.kumiki:3:1` のように最初の宣言のファイルで始まる。

どちらの宣言が生き残るかは一様ではないため、メッセージはそれを述べない。シンボル収集は**最後**を保持するので型検査が見たのはそれだが、同名の `reducer` は両方とも成果物に到達し、ランタイムは**最初**を dispatch する。つまりツールチェーンの両半分が「どの定義が存在するか」について食い違っていた。

ネームスペースは層ごとであり、層内でのみ効く：`slot` と `tile` が名前を共有するのは合法である（コード生成は裸の識別子の子を何よりも先に tile として解決する）。標準ライブラリのドメイン型と同じ名前の `type` も、その 2 つ目の宣言としては扱わない：プログラム自身の `type Email = …` はそのプログラムにおいて標準ライブラリのものを置き換え、予約された名前の宣言（`type Route = …`・`type Option = …`）は [E0231](#e0231-reserved-type-name) である。2 つ目の `app` はこれに先行する `E0004` が担当し、独自のコードを保つ。

**修正**：片方を削除するか改名する。`kumiki rename` は重複の生成を拒否し、`kumiki add` は重複が生じるとロールバックする。

### E0008 `duplicate-clause` / `duplicate-key` / `duplicate-field` / `duplicate-param` / `duplicate-variant`

1 つの構文の内側で、名前が 2 回書かれている。後の出現位置——削除すべき方——で報告する。

> `<what> "<name>" is written more than once`

| `kind` | 対象 |
|---|---|
| `duplicate-clause` | `app` / `effect` / `tile` の句（`caps = … caps = …`、`cap=… cap=…`、`in=… in=…`） |
| `duplicate-key` | レコードリテラルのフィールド、リテラルの Map キー、`theme` / `motion` の項目（任意の深さ）、tile の名前付き引数、tile の prop、`app.routes` および tile の `sub-routes` のルートパターン |
| `duplicate-field` | レコード**型**のフィールド（レコード型が書かれるあらゆる場所） |
| `duplicate-param` | `fn` の引数、`type` の型引数、`property-test` の `for-all` ジェネレータ |
| `duplicate-variant` | ユニオンのバリアントタグ |

探索は構造的である：各定義から、それが含むすべての式・型・tile・test 本体へ降りる。したがって `app.meta = {title: …, title: …}`、`reducer-test` の `given` 内の重複キー、2 度書かれた tile prop——いずれもほかのどの検査の経路上にも無いもの——にも到達する。

これが些細でない理由は `caps` にある：句は 1 つのフィールドへ組み立てられるため後勝ちになり、2 つの `caps` 句の順序を入れ替えるとケイパビリティ集合が無言で変わる——**セキュリティ境界が行順で決まる**うえ、エージェントが行を追記していくワークフローでは検出しようがない。ルートパターンの重複は両方のエントリを出力し、ルーターは最初にマッチするため 2 つ目の tile へは到達できない。バリアントタグの重複は、そのユニオンに対するすべての `match` のいずれかの腕を到達不能にする。

計算されたキーの Map は比較しない：2 つが衝突するかどうかはランタイムの問いであり、ここではその答えを持たない。

**修正**：後の方を削除する。両方を意図していたなら改名する。

### E0009 `type-cycle`

`type` が自分自身へ解決している：body を定義から定義へたどっていくと、body に一度も到達しないまま、連鎖上にすでに現れた名前へ戻ってくる（[型レイヤの不変条件](./language.md#_1-3-6-不変条件) 不変条件 2）。`type A = A` と、`type A = B` / `type B = A` の組がその 2 つの形である。この定義は何も指していない——たどり着く body が無い——ため、それで宣言された slot は無言で型を持たず、その値に対する検査がすべて黙っていた。これは、綴りを誤った型名が [E0117](#e0117-undef-type) 以前に生んでいたのと同じ沈黙である。1 つの循環につき 1 件、その循環の最初の辺——メッセージが名指しする定義の中——で報告する。

> `type "<name>" resolves to itself (<A> → <B> → <A>)`

たどる連鎖は正規化がたどるものと同じであり、正規化が止まる場所で止まる。別名（`type A = B`）、`nominal` の被せ、`where` refinement、そして**型引数をそのまま返す汎化型**はいずれも次の名前へ導く。最後のものはその位置に書かれた引数を経由して導く — 正規化が代入するのがそれだからであり、`type Alias(T) = T` のもとで `type A = Alias(A)` は循環を閉じる。一方で**レコード・ユニオン・プリミティブ・コンテナ**はそれ自体が型であるため、その**内側**に書かれた名前は辺ではない。これが**再帰型を合法に保つ**ものであり（[§1.3.6](./language.md#_1-3-6-不変条件) 不変条件 4）、そうあり続けなければならない：

```kumiki fragment
type Node    = {value: Int, next: Node}
type Tree    = {children: List(Tree)}
type Shape   = Leaf | Branch(Shape, Shape)
```

いずれも自分自身へ戻るより先に構造的な型へ到達する。2 つを比較したときに停止するのは、この関係が**書かれたとおりの型**に対して余帰納的に読まれるからであって、値が有限だからではない — 上の `Node` は `next` が optional でもコンテナでもないため値を 1 つも持たないが、仕様自身が挙げる合法な再帰型の代表例である。`type A = Option(A)` や `type A = Alias(Option(A))` が合法なのも同じ理由で、コンテナがその型だからである。

`type` 定義を指さない名前は、循環を閉じるのではなく連鎖を終わらせる：汎化型構築子（`List`・`Option`・`Map`）には戻ってくる body が無く（プログラムが body を与えることもできない。[E0231](#e0231-reserved-type-name) なので、`type List(T) = List(T)` の body が名指すのはビルトインの構築子である）、未宣言の名前は [E0117](#e0117-undef-type) が報告すべきものであって、1 つの誤りに 2 つの名前を与えるべきではない。標準ライブラリの**ドメイン型**はほかと同じ定義であり、同じように辿られる。宣言してよいものを再宣言したプログラム（`type Email = Email`）はそれを置き換えており、自分自身の定義で循環を閉じる。予約されたものは宣言できない（[E0231](#e0231-reserved-type-name)）ので、`type Route = Route` の body が名指すのは標準ライブラリのレコードであり、循環は閉じない。型引数は型引数として読まれ、同じ綴りのグローバル定義として読まれることはない（[§1.3.6](./language.md#_1-3-6-不変条件) 不変条件 5）。

**修正**：連鎖上のどれか 1 つの名前に body を与える。再帰を意図していた型は、自分自身を名指す位置にレコードかユニオンを求めている（`type A = {next: A}`）。別名を意図していた型は、別名の対象となる定義を求めている。

### E0010 `redirect-cycle`

リダイレクトがパスを自分自身へ送り返している（[ルーティング §3.10](./routing.md#_3-10-redirects-static)）：1 つのルートマップ（アプリの `routes`、または 1 つの tile の `sub-routes`）の中でターゲットからターゲットへたどると、連鎖がすでに通ったパスへ戻ってくる。`"/a" ->> "/b"` と `"/b" ->> "/a"` がその形で、`"/a" ->> "/a"` が最短の形である。ランタイムは、さらにリダイレクトされるターゲットを、それへの `navigate-replace` と同じくたどるので、このような連鎖はどのページにも行き着かない：ランタイムは `[kumiki] redirect loop` を報告して止め、要求されたパスをどのリダイレクトにもマッチしなかったものとして描画することになる。1 つの循環につき 1 件、その循環上で最初に宣言されたエントリ——メッセージが名指しするもの——の位置で報告し、循環はそこから読む。

> `Redirect "<path>" comes back to itself (<a> ->> <b> ->> <a>)`

check がターゲットをたどるのは、どのエントリがそれを持つかを表だけで決められる場合に限る：同じマップの中にそのパスに対して書かれたリダイレクトがある静的パス（`:name` も `*` も含まない）である。パスはランタイムがマッチするのと同じくセグメントごとに比べるので、`"/a/"` と `"/a"` は同じパスであり、相対的なターゲットはリダイレクト元のパスに対して解決する：`"/docs/a" ->> "b"` と `"/docs/b" ->> "a"` は循環である。ターゲットのクエリやハッシュは関係せず、それ自身のオリジンを名指すターゲットで連鎖は終わる：それはマップのパスではなく [E0125](#e0125-redirect-unbound-param-redirect-off-origin) である。静的なパターンは、同じパスにマッチするどのパラメータやワイルドカードよりも優先される（[ルーティング §3.1.2](./routing.md#_3-1-2-マッチ順序)）ので、1 つのマップの中で適用されるのはそのリダイレクトである。1 つのパスに 2 つのエントリがある場合（[E0008](#e0008-duplicate-clause-duplicate-key-duplicate-field-duplicate-param-duplicate-variant) / [E0112](#e0112-duplicate-sub-route)）は、ランタイムと同じく先のものがそのパスを持つ。アプリの `routes` のエントリが親より先に取るパスは `sub-routes` マップからは見えない：親の `/*` より優先されるそのパスの静的ルートか、キーのマッチするすべてのパスを取るエントリである。そのパスに対して書かれた `sub-routes` のリダイレクトは適用されず（[W0218](#w0218-shadowed-sub-route-warning) が報告する）、マップ内の連鎖はそこに着いたところで終わる。`/404` に書かれたエントリは何も持たない——`/404` のエントリはフォールバックであり、マッチすることがない——うえ、ターゲットがパス `/404` なら連鎖はそこで終わる（[ルーティング §3.10](./routing.md#_3-10-redirects-static)）ので、どの循環もそこを通らない。パラメータやワイルドカードを経由するループ（`"/p/:x" ->> "/q/:x"` と `"/q/:x" ->> "/p/:x"`）や、アプリの `routes` と `sub-routes` マップの間をまたぐループは、どのエントリが URL を持つかに依存するので、止めるのはランタイムである。

**修正**：循環上のリダイレクトのどれか 1 つを、ルートが描画するパスへ向ける。

## E01xx — 名前解決

### E0102 `undef-reducer`

reducer 名がどの `reducer` 定義も指していない。名指す箇所は 3 つある：イベントハンドラの引数または prop、`link` の `prefetch`、そして [`app.http`](./http.md#_6-3-認証) の `on-401` / `on-403` / `on-5xx` — 最後のものは、解決されない名前があるとそのレスポンスにハンドラが無い状態になり、「アプリが敢えて処理しないことにしたレスポンス」と区別がつかない。

> `Reference to undefined reducer "<name>"`

ハンドラに書かれた **tile** 名は [E0201](#e0201-type-mismatch) ではなくこのエラーになる：この位置が解決する名前空間は reducer であり、tile 層はそこに無いので、定義済みの `tile Card` に対する `onClick=Card` は reducer `Card` が未定義だと報告される。そこで確認すべきは綴りではなく層である。

**修正**：reducer 名の綴りを確認する。綴りが正しく他の層に定義がある場合は、その位置が求めているのが reducer であることを確認する。`kumiki fix` が近い名前を提案できる（→ [AI 編集](./ai-edit.md)）。

### E0103 `undef-ref` / `undef-slot`

- `undef-ref`：式中で未定義の名前を参照した。
  > `Reference to undefined name "<name>"[ — did you mean "<tag>"?]`

  提案するのは、大文字小文字だけが違う variant のタグか、[ほかの言語の名前](#names-of-other-languages)が指すタグである：`none` には `None`。
- `undef-slot`：reducer 本体で未定義の slot へ代入した。
  > `Assignment to undefined slot "<name>"`

`count-1` と書いた名前は引き算ではなく 1 つの名前である：`-` は直後に識別子文字があれば名前を続け（[§1.2](./language.md#_1-2-字句)）、`on-401` もまったく同じ書き方の中核構文である。ハイフンの前の部分が何かに解決される場合は、代わりにどう書くべきかをメッセージが示す。

> `Reference to undefined name "count-1" — "-" continues an identifier, so this is one name. Write "count - 1" with spaces for subtraction.`

1 つの値を受け取る `filter` / `map` / `find` / `sort-by` / `to-map` / `group-by` のフラグメント — ペアでない要素、`Option` の値、`Set` のメンバー — は `$1` だけを束縛する（[標準ライブラリ §2.2.3](./stdlib.md#_2-2-3-list-t)）ので、その中の `$2` は理由を添えて報告される：

> `"$2" is not bound here — the .filter fragment is handed one value, "$1"; "$2" is bound only over a Map's filter or map, or a pair (Tuple(A, B), e.g. from .entries)`

`Set` の `filter` は各メンバーを、ペアのメンバーも含めて丸ごと渡すので、そこではメッセージはペアを示す代わりにそう述べ、式断片に 2 引数の `fn` を渡したときの [E0213](#e0213-call-arity-mismatch) も同じく述べる（`… .filter on "Set(Tuple(Int, Int))" supplies 1 — a Set's .filter hands each member whole, as "$1"`）：

> `"$2" is not bound here — a Set's .filter hands each member whole, as "$1"`

これはフラグメントの中のどこでも同じで、別のメソッドの引数の中の `$2` も含む（`xs.map($1.min($2))`）：positional を宣言するのはフラグメントだけなので、そうした引数はフラグメントのものを読む。フラグメントを囲むスコープが自分の `$2` — `fn` の第 2 引数、外側のペアの値 — を束縛している場合、フラグメントはそれを隠し、メッセージはそこへの届き方を示す：

> `"$2" is not bound here — the .map fragment is handed one value, "$1", and its positionals hide the enclosing "$2": refer to that value by its name`

`let` は書かれたスコープに宣言され（[言語 §1.6.7](./language.md#_1-6-7-scoping-and-shadowing)）、`if` の各枝・`for` の本体・match の各 arm・各 block はそれぞれ独立したスコープである。したがって `if` の一方の枝で宣言した名前は、もう一方の枝でも `if` の後のどの文でも未定義であり、`for` の本体や match arm、block で宣言した名前もその後では未定義である。条件で値を選ぶなら、`if` の前で `if` 式を使って一度だけ宣言する — `let n = if c then "a" else "b"` — か、読み出しを枝の中へ移す。

名前を束縛する式 — `let … in`、tile の `for`、値のものも tile のものも含む `match` 式の各 arm — はその名前を自分の本体だけに束縛するので、名前は式の後でも未定義である：後の文やオペランドの中でも、tile の兄弟の引数の中でも同じで、`column(for idx in xs text(idx.show), text(idx.show))` の 2 つ目の `idx` がそれにあたる。

同じ定義の中でそれより前に、そうしたスコープの中で名前が宣言されていた場合 — 本体の中の `let`、`for` の束縛、match arm のパターン、`let … in` — 診断の `endedScope` フィールドがそのスコープの種類を示し — reducer の文の本体なら `if`・`for`・`match`・`block`、式なら `let-in`・`for-expr`（tile の `for`）・`match-expr`（`match` 式の arm）— メッセージはその種類に合った直し方を示す。複数のスコープがその名前を宣言していた場合、メッセージは最後に終わったスコープを名指す。入れ子の文の本体なら、読み出しより前に終わったもののうち最も外側の本体である。文の本体の中にある式は、その本体の中でそれより前に入れ子の文が同じ名前を終わらせていても、それでも式自身が名指される：読み出しをその本体の中へ移しても、式の後であることに変わりはないからである。名前はループの外へ値を持ち出せないので、`for` の後の読み出しはその本体の中へ移すか、本体の中で値を slot に書き込む：

> `Reference to undefined name "idx" — it was declared in a "for" loop, and a name carries no value out of a loop: move the read into the loop's body, or write the value to a slot there (see docs/spec/language.md)`

`if` や match の後では、その前で `if` 式または match 式を使って名前を一度だけ宣言するか、読み出しをその枝・arm の中へ移す。前に `let n = 0` と書いても直らない：本体の中の `n` はそれを隠すだけである。

> `Reference to undefined name "n" — it was declared in an "if" branch, which ended before this read: declare it once before the "if" with an "if" expression (let n = if c then … else …), or move the read into that branch (see docs/spec/language.md)`

同じ `if` のもう一方の枝や、同じ match・同じ `match` 式の後続の arm での読み出しは、すでに枝・arm の中にあるので、メッセージは名前を宣言している側を指す：`if` なら `it was declared in the other branch of this "if"` … `the branch that declares it`、match なら `another arm of this match` … `the arm that declares it`、`match` 式なら `another arm of this "match" expression` … `the arm that declares it` となる。

式の後では、読み出しを式の中へ移す：`let … in` の本体、tile の `for` の本体 — このループの外へも名前は値を持ち出せない — 、`match` 式の arm である。`let … in` が束縛する値は、メッセージが示すとおり、代わりに両方の読みから見える場所で一度だけ束縛してもよい：reducer では `let` 文で、`fn`、slot の初期化式、effect 自身の式では両方の読みを囲む 1 つの `let … in` で、tile では両方の読みを `in=` を宣言した tile の中へ移してその値を渡すことで。`app.init` の各要素、app の `http` ブロックの各フィールド、テストの各セクションは式を共有しないので、そこでは読み出しを `let … in` の中へ移すしかない。

スコープの**前**での読み出しも同じように報告される。読み出しがその内側にないそうしたスコープの中で、同じ定義が名前をより後で宣言している場合 — 後の文、tile の後の兄弟の引数、後の枝や arm、あるいは条件や対象がその名前を読む `if` や `match` の枝や arm — メッセージは名前が宣言される位置を示し（`it is declared later, at 3:39, in a tile's "for"`）、それは名前の位置、variant パターンが束縛する名前ならそのパターンの位置である。診断の `laterScope` フィールドがスコープの種類を `endedScope` と同じ一覧から示す。読み出しはその後で計算される値を見られないので、修正は読み出しをそのスコープの中の宣言の後へ移すことである。`let … in` が束縛する値は、代わりに両方の読みから見える場所で一度だけ束縛してもよい。そうしたスコープが複数あればメッセージは最初に始まるものを名指し、同時に始まる 2 つなら先にある宣言を名指す。宣言を囲むだけのスコープは名指さない。2 つのフィールドのうち設定されるのは多くとも 1 つで、読み出しの前に終わったスコープと後に始まるスコープの両方で宣言された名前は前者として報告される。

同じ本体の中で名前を宣言する `let` より前にある読み出しと、宣言自身の右辺（[言語 §1.6.7](./language.md#_1-6-7-scoping-and-shadowing)）— `for` が反復するリスト、`let … in` が束縛する値、arm のパターンが名前を束縛する `match` の対象 — の中の読み出しについては、メッセージはスコープを名指さない。名前はその右辺から束縛されるので、そこでは名前がスコープに入る前に読まれる。スコープが名指されないので、`kumiki fix` は綴りの誤りと同じように置き換えを提案しうる。

スコープ内に近い名前がいくらあってもスコープは名指される：読み出しは綴りの誤りではなくスコープ外なので、`kumiki fix` は名前の置き換えを提案しない。`for idx in xs` の後や前の `idx` の読み出しを slot `id` に置き換えると、型検査を通ってその slot を読んでしまう。

**修正**：参照先の slot / 束縛が宣言済みか確認する。

### E0104 `undef-effect` / `init-not-effect-call`

`emit` の対象、または reducer が `on=<effect>.ok(…)` / `.err(…)` で待ち受ける effect が、未定義の effect を指している。セレクタの綴りを間違えると、その reducer は誰も生成しない結果を待ち続けることになり、完了しない effect と区別がつかない。`app.init` のエントリも同じ経路で検証される — 文法上これは effect 呼び出しであり（[§1.12](./language.md#_1-12-アプリエントリ-app)）、ケイパビリティ検査も引数型検査も同様に適用され、組み込み effect（`toast` / `navigate` / `log` 等）も同じく使える。テストの `given.event.type` を effect の結果として書いたもの（`type: persist.err`）も、トリガと同じくその effect を名指し、effect の名前の位置で同じ検査を受ける（[テスト §8.1.1](./testing.md#_8-1-1-the-names-a-test-body-writes)）。この検査が無ければ、そこで綴りを間違えた effect や改名された effect も `ok` になっていた。テストの `mocks` のキーも effect を名指す。プログラムが宣言したものでも[標準 effect](./stdlib.md#_2-6-標準-effect) でもよく（[テスト §8.5](./testing.md#_8-5-effect-mock)）、メッセージは専用のものになる。

> `Reference to undefined effect "<name>"`
>
> `Mock targets undefined effect "<name>"`

init エントリは名前が大文字で始まるかどうかによらず effect を呼び出すので、大文字始まりの名前を括弧付きで書いたもの（`Audit(0)`、`Audit()`）は `emit` の後と同じくその名前の effect であり、effect を名指さないものは `Some(1)` も含めて `nope(1)` と同じく `undef-effect` になる。そもそも呼び出しですらない init エントリは、裸で書いた名前（`Audit`、`None`、`load`）も含めて kind `init-not-effect-call` になる。コード生成には落とす先が無く、この診断が無かった頃は init 配列に `null` を出力し、dispatcher が mount 時にそこから `.effect` を読んで、位置情報の無い生の `TypeError` でアプリが死んでいた。

> `app.init entries must be effect calls`

### E0106 `undef-timer`

`stop-timer(N)` 文が、どの `timer(d, name=N)` トリガーも宣言していないタイマー名 `N` を参照している。

> `stop-timer refers to undefined timer name "<name>"`

**修正**：綴りを確認するか、`timer(d, name=N)` でタイマーを宣言する。詳細は [timer](./lifecycle.md#_7-1-5-timer)。

### E0105 `undef-tile`

tile 参照、またはルート・サブルート・`error-boundary` のターゲットが未定義の tile を指している。

> `Reference to undefined tile "<name>"`
>
> `Route "<path>" targets undefined tile "<name>"`
>
> `Tile-test target "<name>" is a built-in tile — a tile-test can only name a tile the program defines`
>
> `<event>(…) names "<name>", a built-in tile — a tile lifecycle event can only name a tile the program defines`
>
> `Sub-route "<path>" in tile "<tile>" targets undefined tile "<name>"`
>
> `Tile "<tile>" declares error-boundary "<name>", which is not a tile`

どの形も、その名前の位置で報告される。名前の近い tile があるか、[ほかの言語の名前](#names-of-other-languages)が指す tile があれば、末尾に ` — did you mean "<name>"?` が付く：`checkbox` には `check`、`div` には `box`。プログラムの tile だけを書ける位置（ルート、サブルート、`error-boundary`、`tile-test`、ライフサイクルイベント）では組み込み tile を提案しない。コンテナが呼び出しの形でだけ受け取る組み込み tile は、`divider()` のように呼び出しで提案する。

tile が期待される位置 —— コンテナの子、`when` / `if` / `for` / `match` の腕、tile 本体、tile-test の `expect` —— では、値を名指す名前（slot、`fn`、ループ変数、`match` の束縛、名前だけか適用した変種のコンストラクタ（`None`、`Some(1)`））は [E0128](#e0128-value-as-child) であり、その修正は値を表示することである。そこでの E0105 は tile でも値でもない名前で、綴り違いの tile（`when(c, Hedaer)`、`column(chekbox(bind=done))`）などがこれに当たり、`kumiki fix` が近い名前を提案するのはこちらである。

未定義の tile の呼び出しでは、その位置引数を検査しない。位置引数が tile か値かは渡す先の tile が決め（[言語 §1.7.1](./language.md#_1-7-1-構文)）、未定義の名前はどちらも決めないからである。したがって綴りを誤った `colum(text("a"), heading("b"))` はこの診断 1 つだけになり、引数は名前が解決してから検査される。

**`tile-test` のターゲット**には、存在すること以上が求められる：プログラムが定義した tile でなければならない。他の場所では組み込み tile も普通の tile と同じだが、生成されるテストはターゲットを `App._tilesById` 経由で適用し、これはユーザ定義の tile だけから作られる——したがって `tile-test text` は、何を与えられようと動きようのない唯一の名指しだった。`check` は通り、モジュールは `App._tilesById.text is not a function` で死ぬ。これを捕まえるものは無いので、同じファイルの他のテストも結果ごと失われていた。

### E0107 `undef-motion`

tile の `motion: "<name>"` プロップが、`motion <name> = {…}` 定義の無い motion を指している。

> `Reference to undefined motion "<name>"`

**修正**：綴りを確認するか、motion を宣言する。詳細は [`motion` 定義](./style.md#_4-9-1-the-motion-definition)。

### E0108 `undef-member`

`recv.member` アクセスで、`recv` の**推論型**が既知なのに `member` がその型のフィールドでも stdlib のメソッド/ショートカットでもない（ADR-002）。タイポ（`list.frist`）、形状違いのメンバー使用（`head` フィールドの無い record への `record.head`）、別の受け手のメンバー（`Result` への `res.filter(…)`、`List` への `xs.size`）を捕捉する。受け手が持つメンバーは標準ライブラリ §2.2 のその受け手自身の一覧であり、いずれかの受け手が持つ名前すべてではない（[§2.2.3 の dispatch 規則](./stdlib.md#_2-2-3-list-t)）。フィールドは読むものであって、呼び出すものではない：`rec : {size: Int}` に対する `rec.size(1)` や `file.size()` もこのエラーになる。呼び出しは、レコードの上でその名前のメンバーを実行し、渡された引数を捨ててしまうからである。`recv.m` と `recv.m(…)` のどちらの書き方でも、引数がいくつであっても同じである。引数の数は受け手が持つメンバーについての問いなので、持たないメンバーの呼び出しはこのエラーだけになり、[E0213](#e0213-call-arity-mismatch) が併せて出ることはない — `Text` に対する `.get`、`.get()`、`.get(k)`、`.get(1, 2)` はどれも E0108 が 1 つである。受け手型が推論できないときはエラーにならず、名前ベースのショートカット dispatch が使われる。

union にはメンバー表が無く、フィールドも無い：variant はペイロードを位置で持ち、それを読むのは `match` である。ランタイムはメンバーを値が持つ variant のオブジェクトから読み、[`Option`](./stdlib.md#_2-2-4-option-t) と [`Result`](./stdlib.md#_2-2-5-result-t-e) のメンバーはそのオブジェクトをタグで読む。よって union が持つメンバーは、すべての値が持つ `show`、union がそのタグを名付けている `is-` メンバー（タグだけを調べる。`type Health = Ok | Degraded | Down` に対する `.is-ok` は `Ok` かどうかを調べる）、そしてすべての variant がその型のタグであり、タグがペイロードを持つところでペイロードを持つときの `Option` か `Result` の他のメンバーである（`type Pick = Some(Int) | None` は `.get-or` を持ち、`Option(Int)` の上と同じく型付けされる）。これらの読み取りは報告せず、`.get` 以外への書き込みは [E0602](#e0602-unassignable-member) になる。それ以外の名前は、union に対してはこのエラーになる。`:=` のどちら側でも、その後に何が続いても同じであり、どの variant も答えないフィールドのステップでも、他の受け手のメンバーでも、`Health` に対する `.is-err` や `.get` のように union のタグが与えない `Option` や `Result` のメンバーでも同じである。この検査が無いと、そうしたメンバーは variant のオブジェクトをその受け手の値として読んでいた：`type Foo(T) = A(T) | B` のもとで、`fn f(x: Foo(Int)) -> Int = x.filter(1)` は `check` を通り、variant のキーを `Map` のエントリとして読んで `Int` のところに `{"_tag": "A", "_0": 1}` を返し、`x.keys` は `["_tag", "_0"]` を返し、`Health` に対する `.get` は `Degraded` そのものを返していた。`type U = A(Int) | Z` のもとで、`u.a`・`u.a := v`・`u.a["k"] := v`・`u.a[0] := v` はどれも E0108 が 1 つで、書き込みならフィールドの位置、読み取りならアクセスの先頭に出る。この検査が無いと、書き込みは `check` を通り、variant の形を変えていた：`u = Z` から、`u.a["k"] := "x"` は `u` を `{"_tag": "Z", "a": {"k": "x"}}` にし、`u.a[0] := "x"` は reducer の中で panic した。variant のペイロードが何を宣言していても変わらない。ステップが読むのは variant のオブジェクトで、ペイロードには届かないからである。ペイロードがフィールドとして宣言する名前（レコードのものか、`File` のもの）も、他の名前と同じくこのエラーになる。この検査が無いと、`type P = A({x: Int}) | Z` のもとで、`text(p.x.show)` は `p` が `A({x: 5})` を持つときも何も描画せず、`p = Z` から、`p.x := 1` は `p` を `{"_tag": "Z", "x": 1}` にしていた。`FileV` が `File` を持つ標準ライブラリの `FormValue` に対する `fv.name` も同じであり、`fv.size` も同じである：`FormValue` は上のどのタグも名付けていないので、持つメンバーは `show` だけである。型名が何にも解決しないペイロードは書かれた位置で [E0117](#e0117-undef-type) になり、その union へのフィールドのステップも併せてこのエラーになる。

`Tuple` にはフィールドが無く、メンバーも `show` だけである：要素に名前は無く、tuple のパターンを書いた `match` がそれを読む（`match p with | (a, b) -> a`）。

> `Record type has no field or method ".<member>"` / `Type "<T>" has no member ".<member>"`
>
> `Type "Tuple" has no member ".<member>" — a Tuple has no fields; read its items with a match`
>
> `".<field>" is a field of "<T>", not a method — read it without parentheses`

受け手に名前の近いメンバーがあるか、[ほかの言語の名前](#names-of-other-languages)が指すメンバーがあれば（`xs.lenght`、`u.isSome`）、メッセージの末尾に ` — did you mean ".<member>"?` が付く。式で書くものなら ` — write "<expression>"` が付く。その名前が他の受け手のメンバーであるとき、メッセージの末尾はそれらを挙げる `— it is a member of <receivers>` になる（`Type "Result" has no member ".filter" — it is a member of Map / Set / List / Option`）。レコードや `File` のどのフィールドも指さない `Text` のリテラルのキーも、キーの位置で報告される同じメッセージの同じエラーである：`cfg["nope"]` は `cfg.nope` と同じく報告される（[言語 §1.6.3](./language.md#_1-6-3-lvalue-の意味論)）。キーが読むのはフィールドだけなので、`cfg["show"]` や `file["show"]` のメッセージは `<Record type | Type "<T>"> has no field "show" — it is a member, written ".show", and a key reads a field` になる。`<T>` はメンバー表が読む受け手で、別名・`where`・`nominal` を通した先の型。`Duration` は、その下の `Int` ではなく `Duration` と書かれる（`Type "Duration" has no member ".ms"`）。union に対しては、名前の後に `— a union has no fields; read a variant's payload with a match` が続き、`— it is a member of <receivers>` はその後に置かれる（`Type "Foo(Int)" has no member ".keys" — a union has no fields; read a variant's payload with a match — it is a member of Map`）。`<T>` はプログラムが書いたとおりの union である：`U` と宣言した slot なら `"U"`、union をその場に書いて宣言した slot なら `"A(Int) | Z"`。

`ui.*` の reducer は `$el` と `$event` を、イベントが発火する要素に [標準ライブラリ §2.3.12](./stdlib.md#_2-3-12-what-an-event-carries) が与えるレコードとして読み、それ以外の名前は、body でもテストの `given.event` でもこのエラーになる。メッセージはイベントが渡すものを挙げる。これがなければ、`t := $event.vaule` は `Text` の slot に `undefined` を書いていた。

> ``"$event" has no field "vaule" — did you mean "value"? `ui.input(Field)` hands over "id" and "value" (see docs/spec/stdlib.md)``
>
> `"$el" has no field "act" where the event comes from the switch at 9:42, which writes none: write "act" on it as well, or subscribe to a tile whose every element does`
>
> ``Reducer "sent" is handed no field "keyy" — did you mean "key"? `ui.key(Field)` hands over "id", "key" and "code" (see docs/spec/stdlib.md)``

2 つ目の形は、イベントの発火元になりうる要素のうち一部だけが渡すフィールドである。

テストの `given.event.type` を effect の結果として書いたものは、トリガ `on=<effect>.ok(…)` / `.err(…)` と同じくそのメンバーを結果として読み、effect の結果は `ok` と `err` の 2 つである。それ以外（`type: persist.done`）は effect の名前の位置でこのエラーになる（[テスト §8.1.1](./testing.md#_8-1-1-the-names-a-test-body-writes)）。

> `Effect "<name>" has no outcome "<member>": its result is <name>.ok or <name>.err`

effect の結果がトリガの reducer に渡すテストの `given.event` のフィールドは、その結果の位置の名前である: `.ok` では `value`、`.err` では `error`、そして `key`（[テスト §8.1.1](./testing.md#_8-1-1-the-names-a-test-body-writes)）。それ以外は `el` も含めて、そのフィールドの位置でこのエラーになる。reducer に届くのは 2 つの位置だけなので、この検査が無ければ `{type: persist.err, el: "disk full"}` は `on=persist.err($e, _)` を `$e` が未定義のまま走らせてしまう。

> `Reducer "<reducer>" runs on <effect>.<outcome>, which hands it no field "<name>": a test's given.event writes the result as "<value|error>" and the input the effect was emitted with as "key"`
>
> `Reducers "<a>" and "<b>" read given.event, and neither has a field "<name>" ("<field>" / …)`

2 つ目の形は、invariant が複数の reducer を走らせ、そのうち 1 つが effect の結果の reducer で、どれもそのフィールドを持たない `property-test` である。`$event` の型を宣言しないトリガの reducer はどのフィールドも読むので、invariant がそれを走らせ、`$event` の型を宣言するトリガの reducer を走らせないときは、`el` だけが報告される。

**修正**：メンバー名を直す。`recv` が record なら、存在するフィールドを使い、括弧を付けずに読む。詳細は [List(T)](./stdlib.md#_2-2-3-list-t)。union なら、ペイロードは `match` で読み（`match u with | A(n) -> n | Z -> 0`）、値は丸ごと書く（`u := A(n + 1)`）。ペイロードが宣言するフィールドは、ペイロードを束縛する arm で読み、variant を作り直して書く：`match p with | A(r) -> r.x | Z -> 0`、`p := match p with | A(r) -> A(r.copy(x=r.x + 1)) | Z -> Z`。テストの `given.event.type` では、reducer が待ち受ける結果 `ok` か `err` を書く。effect の結果がトリガの reducer の `given.event` では、結果を `value` か `error` として、effect が emit されたときの入力を `key` として書く。

### E0110 `unknown-token-group`

`@<group>.<name>` 形式のテーマトークン参照（[スタイル §4.3](./style.md#_4-3-トークン参照)）の `<group>` が、閉じたテーマ名前空間（`colors`・`spacing`・`radius`・`shadow`・`typography`・`breakpoints`）のいずれでもない。

> `Unknown theme token group "@<group>" (allowed: …)`

**修正**：列挙されたグループを使う（`@colors.surface`、`@spacing.md` など）。素の識別子のつもりだったなら `@` 接頭辞を外す。

### E0109 `test-wildcard-misuse`

テスト用ワイルドカード（`<any-id>` / `<slots.X>`）が `reducer-test` の `expect` 以外の場所 — reducer / tile / fn / app の本体、あるいはテストの `given` — に出現している。ワイルドカードは期待結果側の照合構文（[ワイルドカード](./testing.md#_8-2-2-wildcards)）であり、計算する値としても、入力として与える値としても意味を持たない。

> `` Test wildcard "<any-id>" is only valid inside a reducer-test `expect` ``

`reducer-test` の `expect` の中でも、構造を持つ Set の要素や map のキーの内側に入れ子になったワイルドカード（`[{id: <slots.pick>}]`、`{ {x: <any-id>}: 1 }`）は E0109 になる。Set の要素や map のキーはその値全体でキー付けされるので、ワイルドカードが代わりになれるのは要素やキーの全体だけで、それより小さい部分にはなれない。内側に入れ子になったものはワイルドカード自身の形でキー付けされ、そのテストは決して通らない。

> `Test wildcard "<slots.pick>" cannot stand inside a Set member or map key: the member or key is keyed by its whole value, so a wildcard there can only be the whole member or key`

`reducer-test` の `expect` の中でも、テストが値全体を比較しない場所にあるワイルドカードは E0109 になる。式の一部になっているもの——演算子のオペランド、メソッドのレシーバ、呼び出しの引数、`if`・`let`・`match` のどの部分であれ（`{count: <slots.step> + 5}`、`{label: <slots.count>.show}`）——は、テストが照合する目印として lowering されるので、式に渡るのはワイルドカードが表す値ではなくその目印である。目印をそのまま返す式は照合に通ることもある（`if true then <slots.n> else 0`）が、見かけどおりの値を検査するものは無い：`if <any-id> then 5 else 0` は何も検査しない。期待される `panic` は panic のメッセージが含むべきテキストであり、`expect.effects` の要素は effect を名指すので、ワイルドカードはどちらにもなれない。ここで報告されるワイルドカードは型を持たないので、それ自身の型エラーは出ない。

> `Test wildcard "<slots.step>" cannot be part of an expression: the expression is handed the wildcard itself, not the value it stands for`

> `Test wildcard "<any-id>" cannot stand for the expected panic: the test looks for that text in the panic's message, and a wildcard is no text, so it never matches`

> `Test wildcard "<any-id>" cannot stand for an expected effect: an expected effect is written by its name, and only its arguments can be wildcards`

**修正**：ワイルドカードを削除するか、`reducer-test` の `expect` 内に移す。入れ子になったものは、要素やキーを省略せずに書き下すか、ワイルドカードを要素やキーの全体の位置に置く（slot `pick` がレコード全体を保持するなら `[<slots.pick>]`）。式の一部になっているものは、値を書き下す（`step` が 3 を保持するなら `count: 8`）。残すワイルドカードは別の slot の値全体を表すように書く（`last: Some(<slots.count>)`）。`count: <slots.count>` は `count` を自分自身と比較するので何も検査しない。期待される panic にはメッセージが含むテキストを、期待される effect にはその名前を書く。

### E0111 `orphan-sub-routes`

`sub-routes` を持つ tile が `app.routes` のどのエントリからも参照されていない。ネストルートテーブルに到達経路が無い。

> `Tile "<name>" declares sub-routes but is not the target of any route in app.routes`

**修正**：その tile を target とする `/*` 付きルートを `app.routes` に追加するか、`sub-routes` を削除する。

### E0112 `duplicate-sub-route`

同じ tile の `sub-routes` 内で同一 path が複数回出現している。同一パターンは具体度が同じなので（[ルーティング §3.1.2](./routing.md#_3-1-2-マッチ順序)）常に先のものが勝ち、残りはデッドコードかタイポ。

> `Sub-route path "<path>" is declared more than once in tile "<name>"`

これは古いコードのもとにある `E0008` の規則そのものである。先に存在していたコードであり、コードの意味は恒久であるため、サブルートパスの重複は 2 件報告されるのではなくここに留まる。`E0008` が**どのように**報告するかについて述べていることはすべて当てはまる——後の側のエントリで、最初以降のエントリごとに 1 件ずつ。

**修正**：重複を削除する。別パスを表現したいなら綴りを直す。

### E0113 `sub-routes-without-outlet`

`sub-routes` を宣言した tile が、その body にも、それが描画するどの tile にも `route-outlet` を描画しない。コンパイルは通るが、マッチした子ルートをどこにも描画できないので「ビルドは成功するが何も起きない」という Kumiki が一番嫌う失敗モードになる。

> `Tile "<name>" declares sub-routes but renders no "route-outlet", in its body or in any tile it renders — the matched child would have nowhere to render`

outlet は tile 自身の body に書かれている必要はない。ランタイムは tile が描画する木の中で最初に見つかった `route-outlet` を埋め（[ルーティング §3.6.3](./routing.md#_3-6-3-matching-rules)）、コード生成はその木を body から組み立てる：body が呼び出す（`Outlet()`）か名前で書く（`Outlet`）tile、`for` / `when` / `if` / `match` の各分岐、そして `column`・`card`・`modal` のように子を描画する builtin の位置引数をインライン展開する。したがってレイアウト用の補助 tile に置いた outlet は何段下であっても数え、body がその補助 tile そのもの（`= Outlet`）であっても数える。自身も `sub-routes` を宣言している tile も数える：この tile にインライン展開されたその outlet は、この tile にマッチした子を映す。入れ子の tile 自身の `sub-routes` が使われるのは、それ自体がルートのターゲットになっている場所だけである。分岐の中の outlet は、body に直接書いた場合と同じく数える。分岐が描画されないときは、捨てた子をランタイムが報告する。

たどるのは body が描画する tile だけである。子を描画しない builtin に位置引数として渡した outlet は数えない。`button`・`input`・`textarea`・`check`・`radio`・`switch`・`select`・`slider`・`spinner`・`progress`・`skeleton`・`toast`・`video`・`divider`・`error`・`route-outlet` は位置引数を捨てるので、`spinner(Outlet)` は outlet を描画しない。名前付き引数として書いた outlet も、何もそれを描画しないので数えない（`column(x=when(c, route-outlet()))`。これ自体が [E0201](#e0201-type-mismatch) である）。`error-boundary` のフォールバックにだけ現れる outlet も、その tile 自身のものでも描画する tile のものでも数えない：フォールバックは body の一部ではない。

**修正**：子を表示したい場所——tile の body か、それが描画する tile の中——に `route-outlet()` を 1 つ置く。要らないなら `sub-routes` を外す。

### E0114 `sub-routes-without-wildcard-parent`

`sub-routes` を宣言した tile を `app.routes` から指している親エントリの pattern が wildcard（`/*`）で終わっていない。親が wildcard でないと runtime はネストマッチャに到達せず、sub-routes は永遠に発火しない。詳細は [Nested Routes](./routing.md#_3-6-nested-routes)。

> `Tile "<name>" declares sub-routes but its parent route "<path>" is not a wildcard pattern (must end with "/*")`

**修正**：親 pattern を `/*` で終わるように変える（`/settings` → `/settings/*`）か、`sub-routes` ブロックを外す。

### E0115 `reserved-slot-name`

コンパイラが slot テーブルを参照する前に解決してしまう名前で `slot` を宣言している。そのため、その slot は誰からも読めない。該当するのは router が管理する route slot（[Routing](./routing.md#_3-2-current-route-state)）の `route` のみ — `now` や `self` など他の予約名は lexer が先に弾く。この診断がないと宣言はコンパイルを通り、slot は自分の値ではなく route オブジェクトを黙って描画する。

> `Slot "<name>" collides with <what it collides with>; reads of it never see this slot`

**修正**：slot の名前を変える。

### E0116 `undef-call` / `undef-variant` / `undef-qualifier`

名前が何も指していない：呼び出し先（`undef-call`）、variant コンストラクタ（`undef-variant`）、qualifier（`undef-qualifier`）のいずれかである。呼び出し先を先に述べ、残る 2 つはその後に続く。

呼び出し `f(...)` がどの関数も指していない。候補集合はプログラム内の `fn` 定義と組み込み呼び出しで、後者は 3 つの文書に分かれている。

| callee | 規定箇所 |
|---|---|
| `now`（`Time.now` とも書く）/ `random` / `fmt` / `panic` | [標準ライブラリ §2.4](./stdlib.md#_2-4-builtin-functions) |
| `Duration.*` / `Bytes.*` / `<T>.fresh` / `.parse` / `.show` | [標準ライブラリ §2.2](./stdlib.md#_2-2-コレクションメソッド)・[§2.4](./stdlib.md#_2-4-builtin-functions) |
| `Decoder.*` / `EffectId.none` | [HTTP / Storage §6.1.4](./http.md#_6-1-4-decoder-型)・[標準ライブラリ §2.1.1.1](./stdlib.md#_2-1-1-1-effectid) |
| `file-url` | [フォーム §5.10](./forms.md#_5-10-file-upload) |
| `prefers-dark` | [スタイル §4.6.1](./style.md#_4-6-1-os-設定への追従) |

`Decoder` / `EffectId` / `Duration` / `Bytes` のメンバーを**括弧なし**で書いたものは値ではなく、引数を渡さない呼び出しである。`Decoder.Text` や `EffectId.none` はそう書かれ、`Duration.s` / `Bytes.from-text` も——後者 2 つの名前空間に 0 引数のメンバーは無いが——同じ読み方をする。したがってその名前空間が宣言していないメンバーは何も持たない値に評価されるのではなくここで報告され（`Duration.nope` は E0116）、実在するメンバーに引数を渡さなかった場合は [E0213](#e0213-call-arity-mismatch) になる。この 4 つは、どのメンバーも組み込み呼び出しである名前空間である。`Time` も同じ読み方をする。`Time.now`——上の `now` を型の名前で書いたもの（[標準ライブラリ §2.4.2](./stdlib.md#_2-4-2-時刻)）——が括弧なしで書かれるそのメンバーだからである：`Time.nope` は E0116、テキストを渡さない `Time.parse` は [E0213](#e0213-call-arity-mismatch) になり、括弧の有無によらず同じである。4 つと違い、`Time` はあらゆる型が持つ `fresh` / `parse` / `show` をすべて保つ。したがって `fresh` と引数のない `parse` / `show` は、4 つが与える E0116 ではなく型メンバーとしての報告（[E0802](#e0802-unimplemented-function)・E0213）を受ける（[E0117](#e0117-undef-type)）。ほかの型の名前に対しても規則は同じで、括弧を書いた呼び出しと同じ報告を受ける：`type Stamp = nominal Time` と `type T2 = Time` のもとで、`Stamp.now` と `T2.now` は E0116、`Int.parse` と `Stamp.show` は E0213 になり、`type NoteId = nominal Text` に対する `NoteId.fresh` は呼び出し `NoteId.fresh()` である。名前を囲む括弧は何も変えない：`(Time).now` は `Time.now` である。ペイロードの無いタグの名前は、そのタグの値である。`type Color = Red | Green(Int)` のもとで `Red.show` と `Red.show()` は値の `show` を読み、`None.or(Some(1))` は `Option(Int)` である。`type Mood = Mood | Calm` のように同じ名前の型があるとき、`Mood.show` は値の `show` を読み、呼び出しの括弧を書いた `Mood.show()` は型のメンバーなので E0213 になる。`fresh` と `parse` を持つ値は無いので、タグの名前に書いたこの 2 つも型のメンバーである。何も指さない qualifier に括弧なしで書いたメンバーは `undef-qualifier`（後述）になり、`fresh` と `parse` ではその呼び出しの E0117 になる：綴りを誤った `Tim.now` は `Tim` で報告される。

`run-reducer` は候補に含まれない。生成された property-test の trial 内でしか lowering されず、property-test の invariant は本検査ではなく専用の走査で解決されるためである。`fn run-reducer` を宣言していないプログラム（[言語 §1.8.5](./language.md#_1-8-5-calling-from-tile-reducer)）では、それ以外の場所に書けば E0116 になる。テスト本体の中では専用の文面を持つ——誤っているのは名前ではなく位置だからである：

> `Call to "run-reducer" outside a property-test invariant`

lowering が読む `_init` / `_event` は trial の中でしか束縛されないため、`given` や `expect` から生成されたモジュールは、どのテストも結果を出す前に `_init is not defined` で死ぬ。

builtin tile の名前も候補に含まれない。tile は関数ではなく、その呼び出しが tile になるのは tile が描画される位置——コンテナの位置引数（[言語 §1.7.1](./language.md#_1-7-1-構文)）——だけである。位置引数を内容として読まないそれ以外の builtin では、何も描画しない tile であり [E0129](#e0129-unrendered-arg) になる。同名の `fn` が無いところでそれ以外の位置——名前付き引数、user tile の入力、任意の式——で呼ぶと E0116 になり、専用の文面を持つ。ここでも誤っているのは名前ではなく位置だからである：

> `"<name>" is a tile, and a tile renders only as a positional argument of a container`

値 builtin の内容で呼んだ場合は代わりに [E0236](#e0236-tile-as-content) になる。

> `Call to undefined function "<name>"`

コード生成は未知の callee を同名バインディングの呼び出しへ落とすため、この検査が無いと綴り間違いが check も build も通り、最初の評価時に `<name> is not defined` を投げる。受理集合はコード生成が落とせる集合とちょうど一致させている — 守る対象より緩い検査がその失敗を生んだのであり、厳しすぎる検査は動くプログラムを拒否する。

`obj.method(...)` に対する同じ関係が `E0801` であり、式の形が異なるため別々に解決される。

**variant コンストラクタ**とは、式の中の大文字で始まる名前すべてである（ペイロードの有無を問わない）。どの union も宣言していないタグを指すと `undef-variant` になる：

> `Reference to undefined variant "<name>"`

タグとは、プログラムが書くすべての union のタグ——`type` の本体か、slot の型・レコードのフィールド・`fn` の引数や戻り値・`effect` の `in=` / `out=`・property test の `for-all` にインラインで書かれた union のもので、ファイル内のどこに書かれていてもよい——と、標準ライブラリのタグである：`Some` / `None`、`Ok` / `Err`、`FormValue` の `TextV` / `NumberV` / `BoolV` / `FileV`、`HttpBody` の `Json` / `Form` / `Multipart` / `Text` / `Bytes` / `Empty`（[HTTP / Storage §6.1.3](./http.md#_6-1-3-httpbody-型)）。コード生成はどんな綴りからも variant を作るため、どの union も宣言していないタグは `{_tag: "<name>"}` へ落ちる：どの `match` arm にも一致せず、他のどの値とも等しくならず、どのフィールドも `undefined` である値である。

宣言された型が variant を判定する位置では、その型を名指してその位置で報告される：`slot s : Status = Zork` は [E0216](#e0216-unknown-variant)、いずれかの union が宣言するタグを union でない型に与えたもの（`slot n : Int = Idle`）は [E0201](#e0201-type-mismatch)——`emit` の引数なら [E0202](#e0202-emit-arg-type-mismatch)——である。union でない型はタグを名指さないので、どの union も宣言していないタグは判定しない：`slot n : Int = Zork` は `undef-variant` であり、型が宣言されていない位置と同じく、すべての union のタグから引いた候補をメッセージに添え、診断の `untaggedType` が宣言された型（`"Int"`）を示す。`undef-variant` は、union が宣言されていない位置に書かれた、どの union も宣言していないタグと、宣言された型が判定しない位置——`let`、`effect` の `map-request`（型に照らされるフィールドを除く。[HTTP §6.6.1](./http.md#_6-6-1-request-fields)）、`==` のオペランド——のためのものであり、1 つの誤りは 1 つの診断になる。

**qualifier** とは、引数リストなしで書かれた `Q.member` の `Q` である。タグ（メンバはそのタグが作る値から読まれる：`Idle.show`）、型（`Time.now`）、上の名前空間（メンバは呼び出し）のいずれかを指せる。どれも指さないものは `undef-qualifier` であり、その名前の variant のメンバが `undefined` に評価されるのではなく、qualifier の位置で報告される：

> `Reference to undefined qualifier "<name>" in "<name>.<member>"`

したがって `decode: Decodr.None` は `Decodr` で報告される。引数リスト付きで書かれた qualifier は呼び出しであり、上の `undef-call` になる。

どちらのメッセージも、近い候補があれば ` — did you mean "<name>"?` で終わる：variant ならタグ、qualifier ならタグ・型名・名前空間から選ばれる。プログラムのいずれかの定義が持つ名前の variant——たとえば値として書かれた tile の名前——には候補を添えない：名前の綴りは正しく、誤っているのは書かれた位置である。

値ではなく名前を取る位置の大文字の名前はコンストラクタではなく、その位置自身の検査が解決する：イベントトリガのタイル、ハンドラ、テストイベントの対象、`expect.effects` の要素、`confirm` の `onYes` / `onNo`、ルートの対象、パターン中のタグ（[E0209](#e0209-pat-unknown-variant)）、`Decoder.Json(T)` がデコードする先の型。

**修正**：綴りを直すか、`fn` を宣言するか、タグを union に加える。`kumiki fix` が最も近い名前を提案するが、宣言された型が union でない位置ではタグを提案せず、定義が持つ名前にも提案しない。

### E0117 `undef-type`

型名が何も指していない：`type` 定義にも、[標準ライブラリの型](./stdlib.md#_2-1-ビルトイン型)にも、外側の `type` 定義の型パラメータにも該当しない。

> `Reference to undefined type "<name>"[ — did you mean "<type>"?]`

提案するのは、名前の近い型か、[ほかの言語の名前](#names-of-other-languages)が指す型である：`String` には `Text`。

解決できない名前は**不透明型**であり、不透明型はあらゆる値を受理する — したがってこの検査が無い状態では `slot v : NoSuchType = 1` が通り、以降 `v` を使うすべての箇所でも値検査が効かなかった。綴り間違い 1 つが、その下流全体の型検査を無効化していた。

誤りは名前 1 つなので、それについての報告も E0117 の 1 つである：それ以降その名前は不透明型であり、それに対して書かれた値も、その値の使用も、存在しない型に対する [E0201](#e0201-type-mismatch) にはならない。名前の**適用**も同じく不透明である — `slot y : Foo(Int) = 1` は E0117 だけで、`1` に E0201 は付かない — `Lst(Int)` のような綴り間違いのコンストラクタの適用も同様であり、適用がどこに書かれていても変わらない：レコードのフィールド、`List(…)`、エイリアス、`nominal`、`where`。標準ライブラリのコンストラクタの適用（`List(Int)` / `Option(Text)`）とプログラム自身のジェネリクスの適用（`type G(T) = …` に対する `G(Int)`）は型であり、値は通常どおりその引数に対して検査される。

型パラメータはそれを宣言した定義の body の中だけでスコープに入る：`type Box(T) = {v: T}` は正しく、`type Box(T) = {v: U}` は誤り。引数付きで書かれた型パラメータ（`T(Int)`）もスコープには入っており、これではなく [E0210](#e0210-type-arity-mismatch) になる。他の宣言箇所（`slot` / `fn` / `effect` / `tile in=`）は型パラメータを持たないので、そこでの未解決名は常にエラーである。

**呼び出しの qualifier** も型名である。`T.fresh()` / `T.parse(t)` / `T.show(v)` は大文字で始まる任意の `T` に対して lowering される——codegen が正規表現で形だけを見ている——ため、どの型も指さない qualifier はここで拒否しなければそのまま lowering される。`parse` は qualifier が解決される基底型によってテキストを読み（[標準ライブラリ §2.4.3](./stdlib.md#_2-4-3-型変換)）、どの型にも解決されない名前には読むための基底型がない。`parse` が qualifier の名前で分岐していた頃は、綴り間違いは失敗ではなく分岐の変更になっていた：`Itn.parse("12")` は `Some("12")` を返し、それを `Int` slot が保持して以降の加算はすべて文字列連結になっていた。`fresh` と `show` は qualifier を捨てるので、そこでの綴り間違いは同じ値を返す——それでも名前を報告するのは、どの型も指さない qualifier がそれ自体として誤りだからであり、この 2 つについては検査が lowering より意図的に厳しい。qualifier は他の型名と同じ名前空間（プリミティブを含む）に対して解決され、qualifier として綴られている必要がある：ハイフンを含む名前は qualifier ではなく、それで書かれた呼び出しはこれではなく [E0116](#e0116-undef-call-undef-variant-undef-qualifier) になる。型**コンストラクタ**に解決される qualifier — `List` や `type Box(T)` — は型を指しているが型そのものではなく、[E0124](#e0124-type-constructor-qualifier) になる。

`Decoder` / `EffectId` / `Duration` / `Bytes` はその例外であり、括弧の有無にかかわらず、またその名前が型でもあるかどうかにかかわらず適用される：これらのメンバは [E0116](#e0116-undef-call-undef-variant-undef-qualifier) が挙げる組み込み呼び出しちょうどであり、`fresh`（および引数なしで書かれた `parse` / `show`）はその中では解決されず、これではなくその E0116 になる。引数を与えられた `parse` / `show` は、他の qualifier と同様にこれらの上でも [標準ライブラリ §2.4.3](./stdlib.md#_2-4-3-型変換) の型メンバである: `Duration.parse(t)` は `Option(Duration)`、`Duration.show(d)` は `Text` である。例外がある理由は、`fresh` が書かれた qualifier を無視し、引数なしで書かれた `parse` / `show` がこれらの名前空間のメンバではないからである——`EffectId.fresh()` も `Duration.fresh()` も新しい id の生成へ lowering され、片方は著者が空のセンチネルを書いた場所に、もう片方は `Duration` slot にそのまま入っていて、どちらも報告されていなかった。`Duration` は標準ライブラリ型、`Bytes` はプリミティブなので、実在する型名が `fresh`、および引数なしの `parse` / `show` について答えない唯一の場所がここである。

**`Decoder.Json(T)` の引数**も型である。値の位置に書かれ、値として parse されるが（[HTTP §6.1.4](./http.md#_6-1-4-decoder-型)）、lowering はそれによって decode する。そのため、その中の各名前——型そのもの、適用の先頭とその引数、その場に書かれたレコードの各フィールドの型——は、呼び出しがどこに書かれていても（`map-request`、リクエストを組み立てる `fn`、`let`）宣言の中と同じく解決される。そこでの綴り間違いは上で述べた不透明型であり、build がそれに対して lowering した decoder はその位置で何も検査していなかった：`Decoder.Json(Map(TodoIdd, Todo))` は `check` を通り、キーの uuid 検査を落としていたので、キーが uuid でない保存済みの map が `.ok` で返っていた。引数は宣言された型とまったく同じく、型引数の個数も適用も含めて解決されるので、`Decoder.Json(List(Item, Int))` は [E0210](#e0210-type-arity-mismatch) になる。全体では型を綴っていない引数——テキストリテラルや slot のような値、あるいは内側のどこかに値を持つ適用やレコード——は型を名指さず、`"json"` センチネルへ落ちる。それでもその内側で型を綴っている引数やフィールドはそれぞれ型として解決されるので、`Decoder.Json({note: Notte, n: 1})` は `Notte` での E0117 になる。その中の値は値として検査され、値を持つ適用の先頭は解決されない。タプルもそうした値であり、その要素も同じように解決される：タプル型は `Tuple(A, B)` と書くので、`(Note, Int)` はその型を持つタプルの値であり、要素がすべて型なら [E0241](#e0241-tuple-as-type) になる。2 つ目以降の引数も解決されず、それは [E0213](#e0213-call-arity-mismatch) になる。

**修正**：綴りを直すか、型を定義するか、外側の定義のパラメータ列に名前を加える。`kumiki fix` が最も近い型名を提案する。

### E0241 `tuple-as-type`

`Decoder.Json(T)` の引数が、要素がすべて型であるタプルになっている（`Decoder.Json((Note, Int))` など。要素にそうしたタプルを含んでもよい）。`T` は型であり（[E0117](#e0117-undef-type)）、タプル型は `Tuple(T1, ..., Tn)` と書く（[言語 §1.3.2](./language.md#_1-3-2-ビルトイン汎化型)）：`(a, b)` はタプルの*値*の書き方であり、そう綴る宣言された型はない（`slot p : (Int, Text)` は `(` での parse エラーになる）。そのため引数は型を名指さず、decoder は要素が示すことを何も検査しないことになる。

> ``The tuple `(<type>, <type>)` is a value, and Decoder.Json decodes by a type: write the tuple type as `Tuple(<type>, <type>)` ``

引数の中のどこにタプルがあっても、そのタプルの `(` で報告される：`Decoder.Json(List((Note, Int)))` も `Decoder.Json({pair: (Note, Int)})` も内側のタプルでの E0241 になる。そうしたタプルの中のタプルは、こう書かれた 1 つのタプル型の一部であり、外側の `(` で 1 度だけ報告される：`Decoder.Json(((Note, Int), Text))` は `Tuple(Tuple(Note, Int), Text)` を示す。外側のタプルが値を持つとき（`((Note, Int), 1)` など）は、内側のタプルだけが報告される。各要素はそれでも型として解決されるので、綴りを間違えた要素はその名前での E0117 としてこれの後に報告され、以前の `check` が報告していた未定義バリアントの [E0116](#e0116-undef-call-undef-variant-undef-qualifier) になることはない。要素に値を含むタプル（`(Note, 1)` など）は他の値と同じく型を名指さず、報告されないが、型を綴る要素は解決される。2 つ目以降の引数にあるタプルは [E0213](#e0213-call-arity-mismatch) に任せる。

**修正**：メッセージが示す型を書く：`Decoder.Json(Tuple(Note, Int))`。この decoder は各要素をその添字の位置でそれぞれの型に照らして検査する。

### E0118 `undef-theme`

`app.theme = <name>` の `<name>` が、`theme` 定義でも slot でもない。どちらも正しい書き方であり、theme 名ならその theme を選び、slot ならその値が名指す theme を選ぶ — つまり実行中に theme を切り替えられる（[スタイル §4.6](./style.md#_4-6-dark-mode)）。

> `Reference to undefined theme "<name>"`

どちらにも解決されない名前は、登録されていない theme をランタイムが引くことになる。ランタイムは組み込みの既定値にフォールバックして描画するので、設定を誤ったアプリではなく、単にスタイルが当たっていないだけのアプリに見える。

**修正**：綴りを直すか、theme を宣言する。`kumiki fix` が最も近い theme 名または slot 名を提案する。

### E0119 `route-bind-out-of-scope`

reducer が `$route` を読んでいるが、その reducer のペイロードにランタイムはルートを入れない。`$route` が束縛されるのは `route.enter` / `route.leave` / `route.error` の reducer と、link が `prefetch` に指名した reducer — プリフェッチと実際の遷移で 1 つの body を共有できるよう、後者は前者と同じ束縛で発火する（[ルーティング §3.4](./routing.md#_3-4-ルートライフサイクル)、[§3.8](./routing.md#_3-8-prefetch)）。それ以外のトリガは、ルートを含まないペイロードで reducer を適用する。tile のハンドラ prop と `confirm` の `onYes` / `onNo` も同じなので、それらからも名指しされる route の reducer は `$route` を読めず、メッセージはどれが呼んでいるかを示す。

> `"$route" is only bound in a route.enter / route.leave / route.error reducer and in a link's prefetch target; nothing binds one here, so every field off it reads undefined. Read the "route" slot instead — it holds the current route and is in scope everywhere`

この検査がないと、読みは空オブジェクトに落ちる：`$route.params.get-or("id", "")` はフォールバックを返し、`$route.pattern` は `undefined` を返す。それらとの比較はすべて false になり、reducer の body 全体が黙って何もしない。`fn` や tile の body はそもそもペイロードで適用されないので、そこでの `$route` はこれではなく未定義の名前（[E0103](#e0103-undef-ref-undef-slot)）である。`app.init` の引数は [E0120](#e0120-route-in-app-init) を報告する — 上のメッセージが `route` slot を無条件に薦められるのはそのためで、その助言が成り立たない唯一の位置はこの検査に到達しない。`let` やパターンが束縛した名前はその束縛であってペイロードではないので、そもそも報告されない。

**修正**：`route` slot を読む（[ルーティング §3.2](./routing.md#_3-2-current-route-state)）。ランタイムが保守しており、どの層からも読める。`kumiki fix` が書き換えを提案する。リンクがその reducer を prefetch もする場合、`$route` はリンク先のルートであり、slot はまだそれを保持していない。その場合は、slot を読む別の reducer を用意し、ハンドラ prop や `confirm` にはそちらを書く。メッセージもそう案内し、`kumiki fix` は読み取りを書き換えない。

### E0120 `route-in-app-init`

`app.init` の引数が `route` あるいは `$route` を読んでいる、もしくはそれを読む `fn` を呼んでいる。init の引数が評価されるのは app オブジェクトの構築時に**一度だけ**であり（[言語 §1.12.1](./language.md#_1-12-1-when-init-arguments-are-evaluated)）、ランタイムが `app.live.route` を用意するのはその後に続くマウントの中である。つまり引数が捕捉される時点に読めるルートは存在しない。

> `"<name>" is not available in an app.init argument: these arguments are evaluated once, while the app object is being built, and the runtime installs the route during the mount that follows. Take the route from a route.enter reducer, which runs with the route the app landed on`
>
> `"<name>" is not available in an app.init argument through "<fn>" (<fn> → … → <name>): …`

この検査がないと、引数は `_live["route"]` に落ちて `undefined` を捕捉する。`init = [load(route.path)]` は綺麗にコンパイルが通り、マウント時に `Cannot read properties of undefined (reading 'path')` を投げる — アプリは一度も描画されない。`$route` は同じ穴の裏側で、ここでは何もそれを束縛せず、[E0119](#e0119-route-bind-out-of-scope) の助言はこの検査が弾く `route` の綴りへ作者を送り込んでしまう。

**制約がかかるのは引数が到達する先であって、綴り方ではない。** ルートを読む `fn` 自体は正しい — slot テーブルに無いので純粋性の規則の対象にならず、他のどの呼び出し元もルートを用意するマウントの後に走る。誤っているのは `app.init` からの呼び出しだけであり、しかも直接読むより騒がしく壊れる：呼び出しは app オブジェクトのリテラルに落ちるので、モジュールは**インポート中**に例外を投げ、何一つロードされない。呼び出しは何段でも追跡し、到達までの連鎖をメッセージに載せる — 呼ばれた `fn` の名前だけを出す報告は、それ自体は誤っていない定義へ作者を送り込むからである。

**修正**：`route.enter` reducer 側でルートを受け取る（[ルーティング §3.4](./routing.md#_3-4-ルートライフサイクル)）。ランタイムはアプリが着地したルートで reducer を適用する。ルートを必要としない `init` エントリはそのままでよく、別の用途で `fn` を呼んでいるエントリはそのまま呼び続けてよい。

### E0121 `reserved-bind-name`

`effect-event` のトリガがペイロードの positional を `$el` / `$event` / `$route` に束縛している。この3つは [positional binding](./language.md#_1-6-5-positional-binding) であり、コンパイラはそのすべてをどの reducer の body にも宣言する — 種になるのはトリガのペイロードが持っている値だけで、effect イベントのペイロードは `{$1, $2}` なので3つのどれも持たない。したがってこの名前を取る束縛は、同じ名前の2つ目の宣言になる。

> `"<name>" is a positional binding the compiler declares in every reducer body, so an effect-event bind cannot also take the name — the two declarations collide and the module does not load. Rename the bind`

この検査がないと、reducer は同じ `const` を二度宣言する body に落ちる。モジュール全体がロード時に `SyntaxError: Identifier '<name>' has already been declared` を投げ、アプリは一度も描画されない — `check` も `build` も、出力されたソースの見た目も綺麗なままで。`$1` が報告されないのは、他に宣言する者がいないからである。数字が位置を決めるわけではない（`on=load.ok(_, $1)` は*2つ目*の positional をそれに束縛する）。`$now` も同様で、こちらはそもそも誰も宣言しない。

**検査されるのは `effect-event` の束縛だけである。** body の `let` は依然としてこの名前を取れるし、取ってよい：すでにスコープにある名前の上の宣言はそれをシャドーイングするので（[言語 §1.6.7](./language.md#_1-6-7-scoping-and-shadowing)）、`let` は下のすべての読みで勝ち、[E0119](#e0119-route-bind-out-of-scope) はそのどれも報告しない。ここでの規則が名前についてではなく束縛リストについてのものである理由がこれである：束縛はペイロードの positional に名前を与えるので、`$el` を取る束縛にはそれが表す positional を置く場所が残らないが、`let` にはシャドーイングする外側の束縛があり、そこに置く自分自身の値がある。

`$route` はこれだけを報告する。束縛は依然として reducer のスコープに入るので、body の読みはトリガのスコープ外のペイロードフィールドではなくその束縛に解決される — さもなければ [E0119](#e0119-route-bind-out-of-scope) が読みのたびに発火し、作者が自分で付けた名前について `route` slot へ誘導してしまう。

**修正**：束縛の名前を変える。

### E0122 `duplicate-pattern-bind`

ひとつのパターンが同じ名前を二度束縛している — `Both(a, a)` や `(dup, dup)`。パターンの束縛は**対等**である：それらを入れ子にするものは何もないので、2つ目が1つ目をシャドーイングするためのスコープがそこには存在せず（[言語 §1.6.7](./language.md#_1-6-7-scoping-and-shadowing)）、パターンが名前を与えた2つの値の一方は読む手段を失う。パターン全体がひとつの名前空間なので、タプルの要素どうしも互いに検査される。

> `"<name>" is bound twice in this pattern. The two binds are peers — nothing nests them, so the second does not shadow the first — and one of the two values the pattern names would be unreadable. Rename one`

この検査がないとアームはコンパイルされてしまう：2つ目の束縛は自分専用の識別子を取り、body 内のその名前の読みはすべて黙って*後ろ*の値に解決される — `check` も `smoke` も綺麗なままで。シャドーイングの規則がパターンに届く前は、ロード時に `SyntaxError: Identifier '<name>' has already been declared` を投げるモジュールだった。そちらのほうが騒がしいだけで有用さは変わらない — どちらにせよアームは書かれたとおりの意味を持たない。`_` は何度書かれても対象外である：何も名指ししないし、パターンが複数持つのは当然だからである。

2つの*アーム*が同じ名前を束縛するのは対象外 — それらは選択肢であり、それぞれ自分のスコープを持つ。パターンの外の名前をシャドーイングする束縛も同様で、こちらは [§1.6.7](./language.md#_1-6-7-scoping-and-shadowing) が述べる規則がそのまま働いている。

**修正**：2つの束縛のどちらかの名前を変えるか、アームが読まない値には `_` を書く。

### E0123 `duplicate-effect-bind`

`effect-event` のトリガが、ペイロードの2つの positional をひとつの名前に束縛している — `on=load.ok(dup, dup)`。

> `"<name>" is bound twice in this trigger: it names $<i> and then $<j>, so the two binds are peers — nothing nests them, the second does not shadow the first, and $<i> has no name left to read it by. Rename one, or write "_" for a positional the reducer does not read`

これは [E0122](#e0122-duplicate-pattern-bind) の規則をパターンではなくトリガに適用したものであり、[E0121](#e0121-reserved-bind-name) と同じ衝突を反対側から見たものである：あちらは束縛がコンパイラの宣言する名前を取り、こちらは別の束縛が宣言した名前を取る。codegen は束縛ごとに `const` をひとつ出力するので、reducer の body は同じ名前を二度宣言し、モジュール全体がロード時に `SyntaxError: Identifier '<name>' has already been declared` を投げて何も描画されなかった — `check` も `build` も綺麗なまま、出力されたソースも正しそうに読めるままで。

bind list はペイロードの positional を**順に**名指すので、2つの束縛が同じものを名指すことは何かの省略ではない：その名前がどちらの値に解決されようと、もう一方の positional は読む手段を失う。メッセージ中の番号は位置である — `_` は位置を飛ばすのではなく占めるので、`on=load.ok(_, x, x)` は `$2` と `$3` の衝突になる。

`_` 自身は何度書かれても対象外である：何も名指ししないし、reducer が読まない positional のための綴りがそれだからである。

**繰り返された名前が予約名でもある場合は E0121 だけになる。** `on=load.ok($el, $el)` は束縛ごとに E0121 を1件ずつ集め、E0123 は出ない：それらの報告が既に「束縛の名前を変えよ」と言っており、そうすれば重複も解消するので、3件目は別の誤りを名指すのではなくひとつの誤りを繰り返すだけになる。どちらの場合も束縛は reducer のスコープに入るので、body の読みはそこへ解決され、それ以上何も集めない。

**修正**：2つの束縛のどちらかの名前を変えるか、reducer が読まない positional には `_` を書く。

### E0124 `type-constructor-qualifier`

型メンバ呼び出し — `T.fresh()`、`T.parse(t)`、`T.show(v)` — の qualifier が型ではなく型**コンストラクタ**である: `List`、`Map`、`Tuple`、`type Box(T) = …` のように、まだ型引数を必要とする名前。

> `Type "<name>" takes <n> type argument(s), so it is not a type on its own — "<name>.<member>" needs one that takes none`
>
> `Type "<name>" takes <n> type argument(s), so it is not a type on its own — "<name>.parse" needs one that takes none and whose base has a reading of a text (Int, Float, Time, Bool, Text or Bytes)`
>
> `Type "<name>" takes <n> type argument(s), so it is not a type on its own — "<name>.fresh" needs one that takes none and that a Text goes into`

`Tuple` は任意個の引数を取るため、メッセージは個数なしで `type arguments` と書く。可変長であってもゼロではない。2 行目は `parse` のときのメッセージである: そこでは適用を名付けるだけでは修復が終わらないため、テキストに読み方がある基底型を挙げる。3 行目は同じ理由による `fresh` のものである: 適用した型も uuid の `Text` が入る型でなければならず、そうでなければ呼び出しは [E0802](#e0802-unimplemented-function) になる。

名前は型のものなので [E0117](#e0117-undef-type) には当たらず、呼び出し先は型メンバなので [E0116](#e0116-undef-call-undef-variant-undef-qualifier) にも当たらず、呼び出しが持つべき型が無いので [E0201](#e0201-type-mismatch) にも届かない。それぞれの検査はそれ自体としては正しく、呼び出しはその間に落ちていた: `slot n : Int = Box.fresh()` は何も報告されずに `Int` slot へ uuid 文字列を格納していた。`parse` でも報告はこれ 1 つであり、[E0802](#e0802-unimplemented-function) より先に出る: 型でない qualifier には問うべき読み方がない。

**修正**：適用を型として名付け、その名前で呼び出しを修飾する — `type Tagged(T) = nominal Text` に対して `type OrderId = Tagged(Int)` とし、`OrderId.fresh()` と書く。`fresh` の場合、適用した型は `Text` が入る型でなければならない（[標準ライブラリ §2.4.1](./stdlib.md#_2-4-1-id-生成)）: `type Box(T) = nominal List(T)` に対する `type IntBox = Box(Int)` は型を名付けるが、`IntBox.fresh()` は [E0802](#e0802-unimplemented-function) になる。`parse` の場合、適用した型はさらにテキストの読み方がある基底型を持たなければならない（[標準ライブラリ §2.4.3](./stdlib.md#_2-4-3-型変換)）: `type Tagged(T) = nominal Text` に対する `type OrderId = Tagged(Int)` は `Text` として読むが、コンテナには読み方がない — `type IntList = List(Int)` に対する `IntList.parse(t)` は [E0802](#e0802-unimplemented-function) になる — ので、`List.parse` や `Map.parse` などは、部品を `Int`、`Text` … にパースして `fn` で値を組み立てる。`kumiki fix` はこれを修復しない: どの引数を適用するかは作者が決めることであり、skip 理由がそう伝える。

### E0125 `redirect-unbound-param` / `redirect-off-origin`

リダイレクトのターゲットが、そのリダイレクトが届けられるこのアプリのパスではない（[ルーティング §3.10](./routing.md#_3-10-redirects-static)）。リダイレクトのエントリの位置で報告する。アプリの `routes` でも tile の `sub-routes` でも同じである。`/404` に書かれたエントリは検査しない：それがたどられることはなく、[E0001](#e0001-404-is-redirect-404-in-sub-routes-404-spelling-no-route) として、または `app.routes` で `/404` の tile と並ぶときは [E0008](#e0008-duplicate-clause-duplicate-key-duplicate-field-duplicate-param-duplicate-variant) として報告される。

- `redirect-unbound-param`：ターゲットが、ソースの束縛しないパラメータ、またはワイルドカード `*` を名指している。ランタイムはソースがマッチしたもの——各 `:name` にはそれがマッチしたセグメント、`*` にはパスの残り——をターゲットに入れ、それ以外のセグメントは書かれたとおりに残すので、ソースが束縛しない名前は書かれたまま URL に届いてしまう：`"/old" ->> "/items/:id"` はパス `/items/:id` に行き着き、`route.params.id` は `":id"` を読む。名前ごとに 1 件報告する。ソースが束縛するのは、そこに書かれた各 `:name` セグメントと、ワイルドカードを含むときの `*` である。`*` より後に書かれたものは何も束縛しない：その時点でワイルドカードがパスの残りを取ってしまっているからである。名前は書かれたとおりに比べるので、`"/old/:id" ->> "/items/:key"` は、ソースがパラメータを束縛していてもこのエラーになる——ターゲットが求めるのはそれとは別のパラメータだからである。ターゲットのクエリやハッシュからは名前を読まない：`"/old/:id" ->> "/items/:id?ref=old"` が名指すのは `:id` だけである。
  > `Redirect "<source>" ->> "<target>" names "<segment>", which "<source>" does not bind`
- `redirect-off-origin`：ターゲットがパスではなく、それ自身のオリジンを名指している——`https://example.com/away`・`mailto:me@example.com`・`tel:+81-3-0000-0000` のようにスキームを書くか、`//cdn.example.com/a` のようにホストを書いている。リダイレクトは `navigate-replace` と同じくアプリ自身の履歴の中で URL を置き換え、ブラウザはそこで別のオリジンの URL を拒む（`history.replaceState` が `SecurityError` を投げる）ので、そのようなリダイレクトは適用できない：ランタイムはそれを止め、報告し、その連鎖のどれも適用しない（[ルーティング §3.10](./routing.md#_3-10-redirects-static)）。ルート表はターゲットと比べるオリジンを持たないので、どのオリジンを名指すターゲットも報告する。アプリ自身のオリジンでも同じである。スキームで始まるターゲットは、その後に何が続いても、アプリがどのスキームで配信されていてもオリジンを名指す。`http:b` や `HTTP:/x` も同じである。URL パーサーが読めないホストを名指すもの（`http://[`・`//[`・`//a:99999`）も同じく報告する。ターゲットは、ランタイムが解決するのと同じくソースに対して解決してから判定するので、`/old` からの `".//evil.com"` は、このアプリのパス `//evil.com` に解決され、報告されない。パラメータやワイルドカードで始まるターゲット（`"/go/:x" ->> ":x"`）は値を訪問者の URL から取り、check はそれを見ない：その値が別のオリジンを名指すなら、ランタイムがそこで止める。これがそのエントリの唯一の報告である：そこに書かれた、ソースの束縛しない名前は重ねて報告せず、静的なリダイレクトの連鎖はそこで終わるので、どのパスを名指していても [E0010](#e0010-redirect-cycle) の循環にもならない。
  > `Redirect "<source>" ->> "<target>" leaves the app: a redirect lands on a path this app serves, and "<target>" names an origin of its own — to send a visitor there, render a link(to="<target>")`

**修正**：ソースが束縛するものをターゲットで名指す（`"/old/:id" ->> "/items/:id"`）か、ターゲットが必要とするものをソースで束縛する——ターゲットの `*` にはワイルドカードのソースが要る（`"/docs/*" ->> "/help/*"`）。ソースがマッチするどのパスでも同じであるべきターゲットは、何も名指さない：`"/old/:id" ->> "/items"`。`redirect-off-origin` には、このアプリのパスを書く（`"/old" ->> "/new"`）。訪問者を別のサイトへ送るには `link(to="https://example.com/away")` を描画する：そのクリックはブラウザ自身がたどる（[ルーティング §3.3.1](./routing.md#_3-3-1-link-要素-推奨)）。

### E0127 `fn-as-value`

値が来る位置に `fn` の名前が括弧なしで書かれている。`fn` は値ではない — ラムダは無い（[言語 §1.9.1](./language.md#_1-9-1-禁止事項)）— ので、括弧のない名前はいつも同じ誤り、すなわち呼び出しの書き忘れである。

> `"<name>" is a fn, and a fn is not a value — write the call: <name>(<params>)`

このチェックがなければ、名前は生成された関数そのものへ lowering されていた。`emit load(label)` は、effect が `in=Text` と宣言している位置へ *関数* を渡して dispatch した：storage のキーは関数のソース文字列になり、HTTP の body は `undefined` にシリアライズされたままリクエストが送られた。どの層もこれを報告しなかった — 値の型をチェッカが決められず、すべての比較が沈黙した — し、`app.init = [load(label)]` はアプリがマウントされる前に同じ場所へ到達した。

同名のローカル束縛（[言語 §1.6.7](./language.md#_1-6-7-scoping-and-shadowing)）・パラメータ・slot がシャドーイングしている名前はその値であり、`fn` ではなく、報告されない。

**括弧のない `fn` 名が正しい唯一の位置**は、高階メソッドの式断片の引数である（[言語 §1.8.6](./language.md#_1-8-6-部分適用と高階関数)）。そこでは値ではなく、メソッドが自身の positional で行う呼び出しを表し、その呼び出しへ lowering される：

| メソッド | 式断片の引数 | 束縛する positional |
|---|---|---|
| `filter`, `map`, `find`, `sort-by`, `to-map`, `group-by` | 唯一の引数 | `$1`（要素）。`Map` または対の `List`（`.entries`）の上では `$1`（キー）と `$2`（値） |
| `fold(init, f)` | 2 番目 | `$1`（アキュムレータ）, `$2`（要素） |
| `flat-map`, `map-err` | 唯一の引数 | `$1` |
| `update(k, f)` | 2 番目 | `$1`（現在の値） |

`xs.map(double)` は `xs.map(double($1))` であり、`xs.fold(0, add)` は `xs.fold(0, add($1, $2))` である。名指された `fn` はそれらの positional を先頭から、自身が宣言する数だけ受け取るので、1 つ以上、かつメソッドが束縛する数以下を宣言していなければならない — そうでなければ [E0213](#e0213-call-arity-mismatch) である。`fold` の `fn` はちょうど 2 つを宣言する。要素は 2 番目だからであり、1 つの `fn` は何も畳み込まない。`filter` / `map` / `find` / `sort-by` の `fn` が 2 つを宣言できるのは、フラグメントが各値を分解する場合 — Map の filter と map、ペア（[標準ライブラリ §2.2.3](./stdlib.md#_2-2-3-list-t)）— だけである。チェッカが型を決められるそれ以外のレシーバの上では、2 番目のパラメータは何も受け取らないか、lowering がフォールバックする場合は JS のインデックスか要素そのものを再び受け取るので、これも E0213 である。`fold` の 1 番目を含むそれ以外の引数はすべて値であり、このチェックを受ける。

数が合えば、名前は自身が表す呼び出しとして、式断片が束縛するスコープの中で検査される：各パラメータは渡される positional と照合され、その型は [言語 §1.8.6](./language.md#_1-8-6-部分適用と高階関数) が与えるものである。`fn` の結果は、メソッドが式断片の結果を検査する位置で検査される——`sort-by` のキー、`update` の新しい値、`fold` の次のアキュムレータ。したがって `fn loud(t: Text)` に対して `List(Int)` の上の `xs.map(loud)` は `loud` の位置で [E0201](#e0201-type-mismatch) となり、`xs.map(loud($1))` が `$1` の位置でそうなるのと同じである。`Map(Text, Int)` の上の `m.filter(keep)` は `fn keep(k: Text, v: Int)` を受け付け、`fn keep(k: Int, v: Int)` を報告する。`xs.fold(0, f)` は `f` の第 1 パラメータをアキュムレータ——`Int`、または `f` が返すより広い型——と照合する。チェッカが型を決められない positional は何とも照合されない。

**修正**：呼び出しを書く — `label()`、あるいは宣言された引数を渡して `greet(first, last)`。

### E0128 `value-as-child`

tile が期待される位置に値が書かれている。tile を期待する位置は 2 種類ある（[言語 §1.7.1](./language.md#_1-7-1-構文)）：

- 位置引数を子として描画する builtin —— コンテナ：`column`・`row`・`card` など（[言語 §1.7.1](./language.md#_1-7-1-構文) が列挙する）—— の位置引数。そうした builtin は位置引数を tile のときにだけ描画する：`tile-expr` か、プログラムが定義する tile の名前（名前だけでも呼び出しでもよい：`leaf`、`leaf()`）。値 builtin は位置引数を値として読み、それ以外の builtin（`button`・`progress` など）は位置引数を tile でも値でも描画しない：そこに書いたものは [E0129](#e0129-unrendered-arg) になる。
- `tile-expr` 全体：`when` / `if` / `for` / `match` の腕、tile 本体、tile-test の `expect`。パーサはそこに書かれた名前を tile 呼び出しとして読むので、そこで名指した値 —— slot、`fn` 呼び出し、ループ変数、`match` の束縛、変種のコンストラクタ —— は存在しない tile の呼び出しになる。

どちらの位置でも、tile でも値でもない名前は代わりに [E0105](#e0105-undef-tile) になる。変種のコンストラクタは、名前だけでも適用しても、そこでは値である —— `None`、`Some(1)`、`Ok(x)`、またはほかの union のタグ（標準ライブラリの `HttpBody` の `Empty`、プログラムの `type` のもの、`slot mode : Light | Dark` のようにインラインで書いたもの）—— ので、`column(text("a"), None)` も `when(c, Circle)` も E0128 になる。ただし同じ名前の tile をプログラムが定義していれば、それはその tile である。宣言したスコープが終わった後に読んだ名前 —— ループの後の `for` ループ変数、兄弟の腕での `match` の腕の束縛 —— は、ほかの場所と同じく、そのスコープを持つ [E0103](#e0103-undef-ref-undef-slot) になる。腕の中の組み込み tile の名前は例外で、スコープ内にその名前の値は無いので、名前だけで書けば、何もその名前を持たないときと同じく builtin の呼び出しである（`match pick with | Some(spinner) -> Header | None -> spinner` は `None` のとき spinner を描画する）。

> ``A value is not a tile: <builtin> renders a positional argument only when it is a tile, so this one renders nothing. Show the value with a tile — `text(…)` ``
>
> ``A value is not a tile: <place> has to be a tile. Show the value with a tile — `text(…)` ``
>
> `` `<name>` is a builtin tile named without its call: <builtin> renders a positional argument only when it is a tile, so this one renders nothing. Call it — `<name>()` ``

1 つ目は位置引数にある値で、それが `fn` 呼び出しか `let` なら、代わりに書く位置を述べる `` — or write it where it is used, a `fn` call as `Card(f())` and a `let`'s value in place of its name `` が続く。2 つ目は `tile-expr` 全体の位置にある値で、`<place>` がその位置を名指す：``a `when` arm``、``an `if` arm``、``a `for` arm``、``a `match` arm``、`a tile's body`、`` a tile-test's `expect` ``。3 つ目は、組み込み tile の名前を呼び出さずに位置引数に書いたもの：`column(divider)` は `divider` を名指すだけで何も描画せず、`column(divider())` なら描画する。腕や本体ではパーサが同じ名前を呼び出しとして読むので、`when(c, divider)` は divider を描画し、報告されない。組み込み tile の名前がスコープ内の値の名前でもあるとき —— `spinner` という名のループ変数など —— その名前は、名前だけで書かれていればどこでもその値である（[言語 §1.6.7](./language.md#_1-6-7-scoping-and-shadowing)）：コンテナの中では 1 つ目の形に、腕・本体・`expect` では 2 つ目の形になるので、`for spinner in xs when(c, spinner)` は ``a `when` arm`` になる。呼び出しや prop ブロックを付けて書けば（`spinner()`、`divider {id: "d"}`）、どちらでも builtin である。コンテナの中の小文字の呼び出しは、プログラムが宣言する `fn` か組み込み関数を呼んでいるか、より長い式の一部であれば値である：`column(greeting())` と `column(greting().show)` は 1 つ目の形になる。それ以外の、どの tile も持たない名前の呼び出しは、腕の中と同じく [E0105](#e0105-undef-tile) になる：`column(greting())`、`column(checkbox(bind=done))`。組み込み tile に無い名前でプログラムが定義する tile の呼び出しは、名前だけで書いたときと同じく、同じ名前の値や `fn` があってもそこではその tile である：`column(leaf())` は `fn leaf` があっても `leaf` を描画し、`in=` を宣言する tile なら `column(needs())` は `column(Needs())` と同じく [E0213](#e0213-call-arity-mismatch) になる。組み込み tile の名前の呼び出しは、プログラムがその名前の tile を定義していても、そこではその builtin の呼び出しである：`tile divider` があるとき、`column(divider)` はプログラムの tile を、`column(divider())` は builtin を描画する。

codegen は位置引数の値を捨てる。そのため `column(text("a"), 42)` は `text` だけを描画し、`n` が slot の `column(text("a"), n)` は子のリストに `null` を入れ、`column(let x = 42 in Card(x))` は空のルートをマウントしていた。`let` は tile を検査からも隠していた：`Card` の引数は `in=` と照合されず、その下に書いた builtin は `fn` として探された（E0116）。診断は値の位置に出し、値の中身は検査しない —— その中の診断は、誤ったものも正しいもの（未定義の名前）も、値を本来の位置に移したときに出る。

値の位置にある値は報告しない：値 builtin の内容（`text(let x = 1 in x.show)`）、ユーザー tile の入力（`Card(let x = "a" in {label: x})`）、名前付き引数。値 builtin の内容にある tile は [E0236](#e0236-tile-as-content)、ユーザー tile の入力やほかの名前付き引数にある `when` / `for` は、そこに挙げる例外を除いて [E0201](#e0201-type-mismatch) である。`tile-expr` が本体全体である位置 —— tile 本体、`when` / `if` / `for` / `match` の腕 —— では、`let` は代わりにパースエラーになる（`tile Foo = let x = 0 in …`、`when(c, let x = 1 in …)`）。名前でも呼び出しでもない他の値 —— リテラル（`when(c, 42)`）やメンバ読み出し（`when(c, total.show)`）—— も同じくパースエラーになる。

**修正**：値を tile で表示する —— `column(text(n.show))`、`when(c, text(total.show))` —— か、値を使う位置に直接書く —— `column(Card({label: "a"}))`。`fn` が計算する値も、呼び出しが値なので同じ位置に置く：tile で表示する —— `column(text(greeting()))` —— か、値を使う位置で `fn` を呼ぶ —— `column(Card(f()))`。名指した組み込み tile は呼び出しを書く —— `column(divider())`。

### E0129 `unrendered-arg`

builtin に、決して描画されない引数が書かれている。値 builtin は内容を 1 か所から読む（[標準ライブラリ §2.3.2](./stdlib.md#_2-3-2-テキスト要素)）：`text`・`heading`・`code`・`markdown` は最初の位置引数から、`link`・`label`・`editable` は最初の位置引数から、それが無ければ `text=` から、`image`・`icon` は `src=`・`name=` から。それ以外の builtin は、位置引数を子として描画する —— [言語 §1.7.1](./language.md#_1-7-1-構文) が列挙するコンテナ —— か、位置引数をまったく描画しない。それ以外に書いたものはどこにも行かない：

- 値 builtin が読む分を超える位置引数。`text("A", "B")` は `A` を描画し、`B` は捨てられる。
- 位置引数を描画しない builtin への位置引数（tile でも値でも）：`image`・`icon`、および値 builtin でもコンテナでもないすべての builtin —— `button`・`input`・`textarea`・`check`・`radio`・`select`・`slider`・`switch`・`video`・`toast`・`progress`・`spinner`・`skeleton`・`error`・`divider`・`route-outlet`。`button(Header, text="Go")` は `Go` と書かれたボタンを描画し、`Header` は描画しない。`progress(text("a"))` はバーを描画し、`a` は描画しない。
- 位置引数の無い `text` / `heading` / `code` / `markdown` の `text=`。`text=` は `button`・`link`・`label`・`editable` のラベル引数であり、テキスト系 builtin では prop なので、`heading(text=title)` は空の見出しを描画する。
- `link` / `label` / `editable` で位置引数と並べた `text=`。これらは位置引数が無いときだけ `text=` を読むので、`label(text="A", "B")` は `B` を描画し、`A` は捨てられる。
- `bind=` を持つ `editable` の内容の引数すべて。フィールドが表示するのは slot なので、`editable(bind=name, "init")` は `name` の値を描画し、`editable(bind=name, text="init")` も同じであり、`init` は捨てられる。フィールドが最初に表示するものは slot の初期値である。

> `` <builtin> renders its first positional argument only — positional argument <n> is never rendered. Join the values (`a + b`, `fmt(…)`) or give each its own <builtin> ``
>
> `` <builtin> renders no positional argument, so this one is never rendered. Write it as <args>, or show it beside the <builtin> ``
>
> `` <builtin> renders no positional argument, so this one is never rendered. Show it beside the <builtin> ``
>
> `` content is positional: write `<builtin>("…")` — `text=` is a prop on <builtin> and never renders (it is the label argument of button, link, label and editable) ``
>
> `` <builtin> renders its positional argument, so `text=` is never rendered — it is read only when no positional argument is written. Remove `text=` or the positional argument ``
>
> `` editable renders the value its `bind=` names, so `text=` is never rendered. Remove it, or make it the slot's initial value ``

位置引数を描画しない builtin では、`<args>` はその代わりに表示するものを 1 つの表から名指す：`image` と `video` は `src=`、`icon` は `name=`、`button` と `toast` は `text=`、`input` と `textarea` は `bind=`・`value=`・`placeholder=` のいずれか、`select` は `options=`・`bind=`・`value=`・`placeholder=` のいずれか、`check` は `label=`・`bind=`・`value=` のいずれか、`switch` は `bind=`・`value=` のいずれか、`radio` は `label=`・`bind=`・`selected=` のいずれか、`slider` は `bind=`・`value=` のいずれか、`progress` は `value=`・`max=` のいずれか、`error` は `field=`。`divider`・`spinner`・`skeleton`・`route-outlet` は引数から表示するものが無く、3 つ目の形になる。引数は丸ごと報告し、その中身 —— tile、`let`、綴り違いの名前 —— は検査しない。コンテナの中の値（[E0128](#e0128-value-as-child)）と同じく、その中の診断は引数を描画される位置に移したときに出る。

どれも捨てられる引数の位置で報告し、診断の `unrendered` フィールドがどの形かを示す：最初の 3 つの形は `positional`、続いて `text-prop`・`text-shadowed`、最後の形は `positional-bound` か `text-bound` で、位置引数のときメッセージは `this argument` と言う。`bind=` に置き換えられる内容は丸ごと取り除くものなので、その中身は検査せず、ほかの形としても報告しない。ほかに報告するものはない：引数はパースされビルドされるがページには届かないので、`smoke` もそれを通す。位置引数も書かれていれば、テキスト系 builtin の `text=` は普通の prop であり報告しない。

`text=` とブロックの `text` は 1 つの引数なので、`text=` が取りうる形はどれも、どちらの書き方でも報告する：`heading() {text: title}`、`label("B") {text: "A"}`、`editable(bind=name) {text: "A"}` はブロックの項目の位置で E0129 になり、メッセージは上の `` `text=` `` の代わりに ``the block's `text` `` と言う。この診断には `unrendered` フィールドが無い。`kumiki fix` は `{ … }` ブロックを書き換えないからである。項目を消すか、その値を builtin が読む位置へ移す。builtin がその引数を読む場合は、ブロックの項目がその内容であり（`label() {text: "A"}`、`image(alt="…") {src: url}`、[言語 §1.7.1](./language.md#_1-7-1-構文)）、何も報告しない。

**修正**：builtin が読む位置に内容を書く —— `heading(title)`、`image(src=url, alt=…)`、`button(text="Go")` —— 一緒に表示したい値はつなげる（`text(a + " " + b)`）。位置引数を描画しない builtin には、tile をコンテナの中でその隣に置く：`row(button(text="Go"), Header)`。`kumiki fix` は位置引数の無いテキスト系 builtin の `text=` を取り除いてその値を内容にし、`link` / `label` / `editable` で位置引数に隠れた `text=` を取り除き、`bind=` を持つ `editable` の位置引数と `text=` を取り除く —— どれも描画を変えない。それ以外の捨てられる位置引数には一意の修正が無いので手で直す。

### E0130 `capitalised-bind`

束縛が大文字で始まっている：variant パターンのペイロード（`Wrap(Red)`）、またはエフェクトの結果のペイロード（`on=load.ok(None, _)`）である。どちらの位置も束縛だけをする（パターンは[言語 §1.9](./language.md#_1-9-式言語)、トリガは [§1.6.5](./language.md#_1-6-5-positional-binding)）ので、そこに書いた名前は新しい名前であり、その位置にあるものを何でも受け取る。

> ``"<name>" is a bind here, not a variant: it takes any payload, and a read of "<name>" is the variant, not what it took. Bind a lowercase name, and match that name to tell its variants apart: `<head>(c)`, then `match c with | … -> …` ``

`<head>` は variant、トリガではエフェクトの結果（`load.ok`）であり、ほかの束縛は `c` と並べて示す。

この検査がないと、「`Red` を持つ `Wrap`」と読めるアームがすべての `Wrap` に一致し、「値が無いときだけ」と読めるトリガがすべての `ok` で動く。`check` も `smoke` も問題を報告せず、網羅性の検査はこのアームが variant 全体を覆うと数える。束縛は名前としても役に立たない：式の中に単独で書いた大文字の名前は variant なので、`Wrap(Red) -> Red` はペイロードではなく variant `Red` になる。これは大文字で始まるどの名前でも同じなので、どの union も宣言していない名前（`Wrap(Rde)`）も報告する。報告する位置は、E0122 と同じく variant パターンであり、トリガでは束縛である。

**同じ大文字の名前を繰り返しても E0130 は 1 件**で、その名前の最初の束縛に出る。[E0122](#e0122-duplicate-pattern-bind) と [E0123](#e0123-duplicate-effect-bind) は出ない：`Both(Red, Red)` と `on=load.ok(None, None)` はどちらも 1 件である。名前が重複しているかどうかによらず、束縛の名前は変えなければならないからである。

パターン全体として、または tuple の項目として書かれた大文字の名前は、ペイロードの無い variant であり、束縛ではない。

**式が値を読むときに使うほかの名前もすべて**、宣言した位置で同じ規則に従う：`slot`、`fn`、`fn` の引数、`let`、`for` の変数、`for-all` の名前である（[言語 §1.2](./language.md#_1-2-字句)）。

> `"<name>" starts with a capital letter, so a read of it is the variant "<name>" and not the <slot, parameter, …>. Start the name with a lowercase letter, here and where it is read`
>
> `"<name>" starts with a capital letter, so a call to it is the variant "<name>" and not the fn. Start the name with a lowercase letter, here and where it is called`

union がそのタグを持つとき、ほかに報告するものは無い：`type S = A | B` のもとで `fn f(A: Int) -> S = A` は、どの引数にも variant `A` を返す。どの union も持たないときは、綴りの正しい名前なのに、読む箇所ごとに [E0116](#e0116-undef-call-undef-variant-undef-qualifier) になってしまう。報告は E0130 の 1 件であり、その名前を読んだ式は型を持たない。

**修正**：小文字の名前に束縛し、それに match する：`| Wrap(c) -> (match c with | Red -> … | _ -> …)`。アームが読まないペイロードには `_` を書く。ほかの名前は、宣言した位置と読む位置の両方で小文字で始める。

## E02xx — 型

### E0201 `type-mismatch`

値が、その位置の要求する型を持っていない。

> `Expected <declared> but got <actual>`
>
> `Expected <declared> but got <type>: "<name>" in this union is a variant with no payload, not the type <name> — to hold a value of that type, give the variant a payload, as in Of<name>(<name>)[, or use Option(<name>)]`
>
> `Expected <declared> but got Text: the variant "<tag>" is written without quotes`
>
> `Expected <declared> but got a tuple of <n> item(s)`
>
> `Expected <type>, the type of the <branch | arm | item | key | value> before it, but got <type>: where no type is declared, <branches | arms | items | keys | values> share one`
>
> `Operator "<op>" expects a number but got <type>`
>
> `Operator "<op>" expects Bool but got <type>`
>
> `Operator "<op>" cannot compare <type> with <type>`
>
> `Operator "<op>" cannot compare <type> with <type>: a Set is equal to no List — compare it with the List's .to-set`
>
> `Operator "<op>" cannot compare <type> with <type>: a Decoder has no equality`
>
> `Operator "<op>" cannot compare <type> with <type>: <type> holds a Decoder, which has no equality`
>
> `".<member>" cannot compare elements of type <type>: a Decoder has no equality`
>
> `".<member>" cannot compare elements of type <type>: <type> holds a Decoder, which has no equality`
>
> `Condition of "<form>" must be Bool but got <type>`
>
> `Expected <declared> but got variant "<name>"`
>
> `Expected <declared> but got {}, an empty Map, Set or record[: "<name>" in this union is a variant with no payload, …]`
>
> `Tile "<name>" expects a value of type <type> but got a tile`
>
> `` Named argument "<name>" on tile "<tile>" is a prop, and a prop's value cannot be a tile — nothing renders it. Write the tile as a positional child of a container — `column(when(c, …))` — or pass a value — `<tile>(<name>=…)` ``
>
> `Event handler arg "<name>" must be a reducer name`
>
> `Event handler prop "<name>" must be a reducer name`
>
> `link prefetch must be a reducer name`
>
> `credentials "<mode>" is not one of omit / same-origin / include; a browser refuses the request`
>
> `timeout <n> is not a number of milliseconds from 1 to 2147483647; every request is aborted before it can answer`
>
> `<tile>(bind=…) writes a Bool, but the bound value is <type> (see docs/spec/forms.md)`
>
> `select(bind=…) writes the chosen option's value, which is <type>, but the bound value is <type> (see docs/spec/forms.md)`
>
> `input(<min|max>=…) is a Time, which limits a field with type="date" / type="datetime-local" (see docs/spec/forms.md)`
>
> `"<prop>" of <tile> takes one value, and not one for each breakpoint (see docs/spec/style.md)`
>
> `".sort-by" orders by its key as "<" does, which needs a number, Text or Time, but the key is <type>`
>
> `".sort" orders its elements as "<" does, which needs a number, Text or Time, but these are <type> — sort-by orders them by a key`
>
> `".sort" orders its elements as "<" does, which needs a number, Text or Time, but these are <handle>`
>
> `".join" joins Text elements, but these are <type> — map each to its text first, as .map(<text>).join(sep) does`
>
> `".join" joins Text elements, but these are <type> — map each to its text first`
>
> `".join" joins Text elements, but these are <handle>`
>
> `Expected <declared> but got <type>: with no map-request, effect "<name>"'s input is the <cap> request`
>
> `Expected <declared> but got <type>: it is the "<field>" of the <cap> request effect "<name>"'s map-request builds`
>
> `Expected {slots: {…}} but got <type | {} | a value whose type cannot be decided>: a chained ".run-reducer" starts from its receiver, which has to be a whole state as "run-reducer" answers it`
>
> `Expected {slots: {…}} with exactly the declared slots and "route" but got a table that <leaves out "<slot>", … | also names "<name>", … | leaves out "<slot>", … and also names "<name>", …>: a chained ".run-reducer" starts from its receiver, which has to be a whole state as "run-reducer" answers it`
>
> `Expected Decoder.Json(T) or Decoder.None but got <call>: an indexed.read by key reads a stored record, which has no text to read`
>
> `Expected Int but got Float: argument <i> of refinement "<pred>" is <literal>, written with a point, but it is written over Int`
>
> `Expected Int but got Float: argument <i> of refinement "<pred>" is <literal>, written with a point, but <G(args)> applies it over Int`
>
> `Expected HttpError but got <type>: on-<401 | 403 | 5xx> calls reducer "<name>" with the HttpError a <401 | 403 | 5xx> response fails with, but its trigger <trigger> types <bind | $event | $route> as <type> — name a reducer that does not read <bind | $event | $route>, such as one on=app.http-<401 | 403 | 5xx>`
>
> `Expected <type> but got <type>: on-<401 | 403 | 5xx> calls reducer "<name>" with the input of the effect that failed, and effect "<effect>" takes <type>, but its trigger <trigger> types <bind> as <type> — name a reducer that does not read <bind>, such as one on=app.http-<401 | 403 | 5xx>`
>
> `Expected HttpError but got <$event | $el | $route>: on-<401 | 403 | 5xx> calls reducer "<name>" with the HttpError a <401 | 403 | 5xx> response fails with, but its body reads <$event | $el | $route>, which that call does not fill — name a reducer that does not read <$event | $el | $route>, such as one on=app.http-<401 | 403 | 5xx>`

名前付き引数は builtin でもプログラムが定義する tile でも prop なので、値を取る（[言語 §1.7.1](./language.md#_1-7-1-構文)）。`when` と `for` には値の形が無いので、そこに書いたものは tile であり、何もそれを描画しない：`progress(value=1, max=when(busy, text("x")))` は `max` の無いバーを描画し、`box(header=when(c, text("x")))` はヘッダを捨てていた。`when` / `for` の位置で報告し、その中は何も検査しない：それは丸ごと、コンテナの位置引数へ（`box(when(c, text("x")))`）移すか、値に置き換えるものだからである。そこにある値の `if` / `match` は値であり（`button(disabled=if busy then true else false)`）、そこで呼んだ builtin tile は [E0116](#e0116-undef-call-undef-variant-undef-qualifier)、値 builtin の名前付きの内容（`label(text=…)`、`image(src=…)`）にある tile は [E0236](#e0236-tile-as-content)、決して描画されない `text=`（`text(text=…)`、`link("a", text=…)`）にある `when` / `for` は [E0129](#e0129-unrendered-arg)、`error` の `field=` にある `when` / `for` は、`field=` がスロットかその中へのパスを指すとメッセージで示す [E0230](#e0230-error-field-not-path)（`{…}` ブロックにも `field` を書いた場合は、E0230 が判定するのはそちらで、`when` / `for` は E0201 である）であり、イベントハンドラとして書いた `when` / `for` は、ハンドラの `must be a reducer name` として 1 度だけ報告する（下記）。

builtin の共通 prop にも型がある（[stdlib §2.3.10](./stdlib.md#_2-3-10-props-の共通仕様)）：builtin 自身の呼び出しでも user tile の呼び出しでも、どちらの書き方でも `class`・`test-id`・`id`・`role` を `Text` に照らし、`style` を `Text` か数値を値とするレコードまたは `Text` キーの `Map` として検査するので、`text("x") {class: 7}` は `7` でこのエラーになる。コンテナの `as`（[stdlib §2.3.1](./stdlib.md#_2-3-1-構造要素)）は `Text` であり、選べる要素のどれでもない名前を書くと、その名前の位置で、`if` や `match` の分岐ごとに報告する：`as="script" is not one of div / section / header / nav / main / footer / aside / article / output; the tile would render a <div>`。`style` のレコードリテラルやマップリテラルは宣言ごとに判定するので、`style: {color: true}` は `true` で、`style: {color: {}}` は `{}` で報告する。

イベントハンドラが束縛するのは **reducer** であり、これは `f(onX=r)` と `f() {onX: r}` のどちらの形でも変わらない。reducer の名前空間で解決される唯一の引数位置であり、そこに書かれた裸の識別子の意味は形ではなくこの位置が決める。

到着する形は一様でなく、それが値の形より先にハンドラであるかを問う理由である。小文字始まりの名前は参照として解析される。大文字始まりの名前は、位置引数を内容として読まない builtin での引数形式では *tile call* として（`box(text("x"), onClick=Card)`、`image(src=…, onClick=Card)`）、それ以外——props ブロック、`link` のように位置引数から内容を読む値 builtin、user tile——では variant タグとして解析される。3 つとも「担っている名前」として読むので、名前自体が大文字始まりの reducer も他と同じように束縛できる：形が記録しているのは大文字か小文字か、そしてその引数がどの tile に載っているかであって、どちらもこの位置で書き手が言い分けていることではない。引数形式は以前は形を先に見ていたため、その位置に書かれた tile 名はリスナのない要素にコンパイルされていた。

裸の名前・引数なしの呼び出し・空の brace 形式に、パーサはハンドラを名前付き引数として書くどの tile でも同一のノードを与える — `onClick=Bump` / `onClick=Bump()` / `onClick=Bump {}` は解析後に区別がつかず、位置引数を内容として読まない builtin では tile call、位置引数から内容を読む値 builtin と user tile では variant タグである — ので、3 つとも reducer を名指す。見分ける材料が残っておらず、どれか 1 つだけを指す診断も出せない。

したがってこのエラーが報告するのは、そもそも名前でない値である：リテラル、呼び出し（`onClick=box(text("z"))`）、引数か props を伴う大文字始まりの名前（`onClick=Some(1)`、`onClick=Card {x: 1}`）。裸の名前がどの reducer も指さない場合は、大文字始まりかどうかによらず [E0102](#e0102-undef-reducer) になる — そこに書かれた tile 名も含めて。ハンドラ位置が解決する名前空間は 1 つであり、tile 層はそこに無いからである。

照合すべき宣言型を持つ位置は次のとおり：`slot` の初期値、代入の右辺（`.field` / `[k]` のパスを辿った先も含む）、`List` のインデックス（`xs[i]`・`xs[i] := v`・`xs.get(i)` のいずれでも `Int`）と、`xs.slice(start, end)` の両端および `xs.chunk(n)` の大きさ（これらも `Int`。[言語 §1.6.3](./language.md#_1-6-3-lvalue-の意味論)、[標準ライブラリ §2.2.3](./stdlib.md#_2-2-3-list-t)）、宣言済み `fn` への引数、`fmt` のテンプレートと `T.parse(text)` のテキスト（`Text`。[標準ライブラリ §2.4.5](./stdlib.md#_2-4-5-文字列フォーマット)、[§2.4.3](./stdlib.md#_2-4-3-型変換)）、`file-url` のファイル（`File`。[Forms §5.10](./forms.md#_5-10-file-upload)）、`fn` の body とその `->` 戻り型、`in=` を宣言した user tile への引数、[stdlib §2.3.11](./stdlib.md#_2-3-11-prop-types) が型を与える builtin tile の prop（`modal(open=…)`、`select(options=…)` — builtin 自身の呼び出しに、名前付き引数でも `{…}` ブロックでも書いたもの）、ルートがその builtin を描画しうる user tile の呼び出し側に書いた、そこにマージされる同じ prop（`disabled`・`alt` など、[stdlib §2.3.11](./stdlib.md#_2-3-11-prop-types)）、あらゆる tile の `class`・`id`・`role`・`test-id`・`style`・`aria-label`（user tile の呼び出し側を含む）、`.get-or` のフォールバック、`Map` / `Set` / `List` のメンバーの引数のうち、パラメータがレシーバのキー・値・要素の型か、レシーバと同じ型の別のコンテナであるもの（`xs.push(x)`、`m.insert(k, v)`、`s.add(x)`、`xs.concat(ys)`。[stdlib §2.2](./stdlib.md#_2-2-コレクションメソッド)）、`Option` と `Result` の `or` の `other`（[stdlib §2.2.4](./stdlib.md#_2-2-4-option-t)、[§2.2.5](./stdlib.md#_2-2-5-result-t-e)）、`Text` と `Time` のメンバーの引数（`txt.split(sep)`、`t.plus(duration)`。[stdlib §2.2.6](./stdlib.md#_2-2-6-text)、[§2.2.8](./stdlib.md#_2-2-8-time)）、`app.http` の `base-url` / `headers` / `timeout` / `credentials`（[HTTP §6.3.1](./http.md#_6-3-1-injecting-global-headers)）、`map-request` のレコードリテラルまたはマップリテラルが書く `decode`、http のリクエストの `headers`、`indexed.read` のクエリの `range`（それぞれ [HTTP §6.6.1](./http.md#_6-6-1-request-fields) が与える型に照らす）、`map-request` の無い effect の `in=` のレコードが宣言する同じフィールド、`check` / `switch` の `bind=`（`Bool`）、`bind=` に対する `radio` の `value=` と `select` の各選択肢の `value`（[Forms §5.1.1](./forms.md#_5-1-1-elements-that-support-bind)）、`List(T).sort-by` のキー（`<` が順序を与える数値・`Text`・`Time` のいずれかでなければならない。fragment で書いても、名前で渡した `fn` でもよく、後者はその `fn` の結果の型がキーの型になる。[stdlib §2.2.3](./stdlib.md#_2-2-3-list-t)）、`sort` を呼ぶ `List` の要素（これも `<` が順序を与えるもの）、`join` を呼ぶ `List` の要素（`Text` でなければならない）とその区切り（これも `Text`。[stdlib §2.2.3](./stdlib.md#_2-2-3-list-t)）、そしてすべての演算子のオペランド。`emit` の引数も検査するが、そちらは [E0202](#e0202-emit-arg-type-mismatch) を報告する。

property-test の invariant では、連鎖して書く `.run-reducer(name)` のレシーバを `run-reducer(name)` が返す状態——宣言された slot と `route` をちょうど持つ `{slots: {…}}`——と照合する（[テスト §8.3.1](./testing.md#_8-3-1-構文)）。直前の手順はその型を持ち、テーブル全体を書いたレコードも持つ。`n: Int` での `n.run-reducer(inc)` は持たず、slot の一部だけを書いたレコードも持たない——それらは `given.slots` で seed する。slot を書き漏らしたテーブルや、プログラムが宣言していない slot を書いたテーブルは、その slot を挙げて一度だけ報告され、その上で書かれた各値が `given.slots` の seed と同じく検査される。`if`・`match`・`let … in` は分岐ごとに検査されるので、状態でない分岐の位置で報告される。

`Int` を基底とする `between` と `one-of` の数値引数も `Int` であり、リテラルと同じく書かれ方で判定される（[§1.2](./language.md#_1-2-字句)）。小数点を付けて書かれたものは、どの数として読まれても `Float` なので、`Int where between(0, 0.5)`・`Int where one-of(1, 2.5)`・`Int where between(0, 9007199254740993.5)` はいずれもリテラルの位置でこのエラーになり、メッセージはリテラルを書かれたとおりに示す。generic の適用で `Int` になる基底も `Int` の基底であり、generic が `Int` の上に何度適用されても、リテラルの報告は 1 回である。`Float` または `Time` を基底とする境界は小数点を付けて書いてよく、小数点は報告されない。[E0804](#e0804-refinement-args-invalid) が報告する refinement はこのエラーにもならない。そのメッセージが各リテラルを書かれたとおりに示す。

インデックス `[k]` も、読み取りでも書き込みでも、レシーバがインデックスとして取る型と照合する：`List` では `Int`、`Map(K, V)` ではキー型 `K` である（[言語 §1.6.3](./language.md#_1-6-3-lvalue-の意味論)）。`TodoId` と `PostId` がどちらも `nominal Text` と宣言されていれば、`Map(TodoId, Text)` に対する `notes[postId]` は読み取りでも `notes[postId] := v` でも、`Map(TodoId, Todo)` に対する `todos[postId].done := v` も、インデックスの位置で `Expected TodoId but got PostId` を報告する。

宣言型に照らすとき、`if`・`match`・`let … in` で書いた値は、その値になる式で検査され、そこで報告される：各分岐、各 arm、`let` の本体である（[言語 §1.9](./language.md#_1-9-式言語)）。演算子のオペランドは例外で、演算子の式かオペランド全体で報告される。そのため `n := 1 + (let m = t in m)` は `m` ではなく `1 + …` で報告される。

`app.http` の `on-401`・`on-403`・`on-5xx` が名指す reducer は、応答が失敗した `HttpError` を `$1` として、それ以外は何も渡されずに呼び出される（[HTTP §6.3.2](./http.md#_6-3-2-global-handling-of-401)）。そのため、その reducer が読むものをこの呼び出しと照合し、この呼び出しが渡さない値をフィールドが書く名前の位置で報告する。`$1` を名前に束縛する effect の `.ok` または `.err` は、それが `$1` に与える型 — `.ok` の `out=Result(T, E)` の `T`、または storage・session・indexed effect の `.err` の `Text` — に `HttpError` が代入可能でないとき、本体がその束縛を読むかどうかにかかわらず、trigger と束縛名とともに報告される。`$1` を束縛しないもの（`.ok(_, _)` や `.ok()`）は報告されない。`$event`・`$el`・`$route` を読む本体は、この呼び出しがそのどれも埋めないので、trigger が何であれ報告される：trigger が型を与える場合はその型とともに（`app.error` の `$event` は `PanicInfo`、`route.error` のものは `RouteErrorInfo`、`route.enter`・`route.leave`・`route.error` の `$route` は `Route`）、与えない場合（`ui.*` イベント、`tile.mount`、effect、`app.start`、`timer`、`app.http-*` trigger）は、この呼び出しが埋めない読み取りとして報告される。`let $event = …` のように本体が自ら宣言した名前は、本体自身のものである。それ以外の reducer はこの呼び出しを受けられ、`app.http-401`・`app.http-403`・`app.http-5xx` の上の reducer はどのステータスの呼び出しも受けられる：3 つのフィールドのそれぞれが、3 つのどれで宣言した reducer を名指してもよい。

このコードのメッセージのうち 2 つは型についてのものではない。Fetch のモードを名指さない `credentials` のリテラルは、位置の要求する型 — `Text` — をまさに持っており、誤っているのは値だけである。1 から 2147483647 の範囲外の `timeout` のリテラルも同様で、`Int` である：3 つのモードとタイマーが保持できるミリ秒数はそれぞれのフィールドの値域の制約であり、同じ位置での同じ誤り — その位置が取れない値 — なのでこのコードで報告する。どちらも型の後に、フィールドに届くすべてのリテラルについて、書かれた位置で検査される（[HTTP §6.3.1](./http.md#_6-3-1-injecting-global-headers)）。

`.get-or` のフォールバックはレシーバではなく**呼び出しが返す型**と照合する：空のケースで呼び出しが返す値そのものだから、結果型を担うのはフォールバックである。その結果型はレシーバの型引数から出る — `Option(T)` と `Result(T, E)` は `T`、`Map(K, V)` は `V` — ものであり、だからこそ `Option(S)` の slot に対する `opt := opt.get-or(None)` は 2 回報告される：フォールバックが `S` でないこと、そして `S` は `Option(S)` ではないこと。2 つの読みのどちらを取るかは引数の個数が決める（[Runtime §10.3.7](./runtime.md#_10-3-7-polymorphic-collection-methods)）。したがってレシーバに合わない個数の呼び出しは**ここでは**解決せず、照合する相手も持たない。ただし下げは行われる — 与えられたレシーバに対し、個数が名指す方の読みで — ので、これは沈黙ではなくそれ自体が欠陥である。

式断片が返す値は、メソッドのシグネチャがそれを定める位置で照合される。`filter` と `find` の述語は `Bool` を返し（[stdlib §2.2.3](./stdlib.md#_2-2-3-list-t)）、`flat-map` の式断片は受け手自身のコンテナ——`Option`、またはエラーの型が受け手と同じ `Result`——を返す（[stdlib §2.2.5](./stdlib.md#_2-2-5-result-t-e)）。中の値は式断片が決めてよく、メッセージはそれを `?` と示す：`Option(Int)` 上の `o.flat-map($1 + 1)` は `$1 + 1` で `Expected Option(?) but got Int` になり、`Result(Int, Text)` 上の `r.flat-map($1 + 1)` は `Expected Result(?, Text) but got Int` になる。そのどちらかとして読まれるプログラム自身の union の上では、式断片は union そのものを返す：`type Score = Some(Int) | None` では、`score.flat-map($1 + 1)` は `Expected Score but got Int` になる。返す値の型を型検査器が決められない式断片は、何とも照合されない。

`.map` の式断片が返す値は、呼び出しがそれの写すコンテナに入る位置で、リストリテラルの要素と同じように読まれる：受け手と宣言された位置がともに `List`・`Option`・`Result`・`Map` のいずれか同じものであるとき、それぞれの答えは宣言された型がそこに持つもの——`List(T)` なら `T`——と照合されるので、合わなければ答えの位置で報告され、バリアントのペイロード、数値リテラル、`parse`（[E0242](#e0242-parse-skips-refinement)）はそこで判定される。`Option` として読める自作の union（[stdlib §2.2](./stdlib.md#_2-2-コレクションメソッド)）は、どちらの側でもここではその `Option` である：`type Maybe(T) = Some(T) | None` と `type Color = Red | Blue(Int)` のもとで、`a := v.map(Blue("x"))` は、`v` が `Option(Int)` でも `Maybe(Int)` でも、`a` が `Option(Color)` でも `Maybe(Color)` でも、`"x"` で `Expected Int but got Text` になる。また `Maybe(Float)` に入る `v.map(9007199254740993)` は、そのリテラルを安全な範囲の外の `Int`（[E0217](#e0217-int-literal-precision)）ではなく `Float` として読む。したがって `Maybe(Int)` 上の `v.map($1 + 1)` を `Maybe(Text)` に入れると、`$1 + 1` で `Expected Text but got Int` になる。`.map-err` の答えも同じように、宣言された `Result` のエラーとして読まれ、`.flat-map` の答えは宣言された値そのものとして読まれる。呼び出しが宣言されたものと違うコンテナを返すとき、またはコンテナのほかの型引数が違うときは、呼び出しそのものが不一致である：`Map(Text, Int)` 上の `m.map($2 + 1)` を `Map(Int, Int)` に入れると `Expected Map(Int, Int) but got Map(Text, Int)` になる。

代入可能性は構造的で、暗黙変換は 1 つだけ — `Int` は `Float` の位置へ流れ、その逆は流れない。別名と generic の具体化は辿り、`where` の refinement は透過する：この検査が refinement を評価することはない。`type Volume = nominal Int where between(0, 11)` に対する `volume := level` は、`Int` の `level` が何を持っていてもこのエラーではなく、値が範囲内かどうかはバリデーションが決める（[Forms §5.6](./forms.md#_5-6-バリデーション戦略)を参照）。範囲外のリテラル `volume := 50` は [E0247](#e0247-refused-literal) である。

`Tuple` の長さは型の一部である（[stdlib §2.1.2](./stdlib.md#_2-1-2-汎化型)）：`Tuple(Int, Text)` と `Tuple(Int, Text, Int)` は、どの深さでも —— `List` / `Map` / `Option` / レコード / 別のタプルの内側でも同じく —— どちらの向きにも互いを拒否する。タプルパターンは自身と同じ長さの値にしか一致しないので（[E0207](#e0207-pat-arity-mismatch)）、3 要素の位置に置かれたペアは 3 要素のアームをすべて素通りすることになる。長さの異なるタプルリテラルはリテラルの位置で 1 回だけ — `Expected Tuple(Int, Text, Int) but got a tuple of 2 item(s)` — 報告され、長さが合うものは要素ごとに検査される。

`()` も他の値と同じく扱われる。`()` は `Unit` の唯一の値であり（[stdlib §2.1](./stdlib.md#_2-1-ビルトイン型)）、`Unit` が宣言された位置では受け入れられ、それ以外の宣言型に対してはこのエラーになる（`emit` の引数では E0202 を報告し、`in=Unit` の effect への `emit e(())` はその effect が引数を取らないので E0213 になる）。`tile Card in={label: Text}` に対する `Card(())` は `()` の位置で `Expected {label: Text} but got Unit` を報告する：`()` は実行時に `null` であり、`$1.label` を読むタイルはそれを使えない。

`{}` は同時に 3 つの値である — 空の `Map`、空の `Set`、空のレコード。したがって `Map` か `Set` が宣言された位置では受け入れられる。レコード型に対しては、フィールドを 1 つも名指さないレコードリテラルであり、型が要求する各フィールドが、どのレコードリテラルとも同じく `{}` の位置で [E0214](#e0214-missing-record-field) になる。型検査器が読めるそれ以外のすべての型に対してはこのエラーになる：`slot n : Int = {}` は `{}` の位置で `Expected Int but got {}, an empty Map, Set or record` を報告し、宣言型が届く `if` の分岐・リストの要素・レコードのフィールドに書いた `{}` も同様である。演算子のオペランドも同じ規則に従う：`{} * 3` は `Operator "*" expects a number but got {}, an empty Map, Set or record` を報告し、`{}` は条件にならず、順序も持たない。`==` はコレクションとの比較に、`+` は `Text` との連結に使える。

`fn` の呼び出しは、その `->` が宣言する型を持ち、`->` が無ければ本体の型を持つ（[言語 §1.8.2](./language.md#_1-8-2-構文)）：`fn greeting() = "hello"` に対して `slot n : Int = greeting()` はこのエラーである。`->` を持たず本体の型も決まらない `fn` と、呼び出しのループ上にある `->` を持たないすべての `fn`（[E0006](#e0006-fn-cycle)）は結果の型を持たず、その呼び出しの結果は何とも照合されない（呼び出しの引数は引き続きパラメータと照合される）。`Text` のリテラルのキーで読むレコードや `File` は、`cfg["label"]` が `cfg.label` と同じ型を持つように、キーが名指すフィールドの型を持つ。レコードへの計算された `Text` のキーは 1 つのフィールドを名指さないので、その読み出しは検査されない。

`nominal` はその例外であり、このコードの中で唯一、**実型のあらゆる値が宣言型の値として妥当である**ケースを報告する規則である：`1.5` は `Int` ではなく `{a, b}` は `{a: Int}` ではないが、どの `Yen` も申し分ない `Cents` である。nominal 型を同定するのは宣言された名前であり（[§1.3.5](./language.md#_1-3-5-型の一意化)）、同じ基底型に対する 2 つの宣言は互いを拒否する — `Cents := Yen`、`postId := userId`。自身の nominal 名を持たない型は、その上に宣言されたどの nominal とも双方向に受理し合うので、`slot c : Cents = 1` と `c := c + 1` は成立したままである。nominal の上に宣言された nominal は、自身が宣言された側へ向かう一方向だけ通る。

比較演算子はこの規則の内側にある。`==` はあらゆる *形* に対して全域であり — `Int` と `Text`、`Option` とその `None` — 2 つの nominal 同一性だけが拒否される。`postId == userId` は `postId := userId` と同じ誤りであり、しかもルータや検索が書かれるときの綴りだからである（[§1.9.4](./language.md#_1-9-4-演算子の型)）。順序比較は、同一性を見ることのできない族の問いを越えて同じ組を拒否する — `Int` を基底型に持つ 2 つの nominal はどちらも number である。したがって `cents < yen`、`cents == yen`、`postId == userId` はいずれも報告され、型を書かれたとおりの名前で示す：`Operator "==" cannot compare Cents with Yen`。診断は辺ごとではなく 1 つだけである — 比較には宛先がないのでどちらのオペランドも単独では誤りではなく、二度言うべきことがない。報告位置は比較式そのもので、それは左オペランドの位置である。

拒否されるのは **両辺** が nominal 名を持ち、かつどちらも他方として宣言されていない場合だけである — 代入の規則を対称に読んだものであり、比較には一方を実型と呼べる宛先がないからである。よって `cents == 0` と `postId == ""` は代入と同じく比較でき、`nominal Cents` として宣言された `Deep` は `Cents` とどちらの順でも比較できる。族を共有せず *かつ* 2 つの同一性を持つ順序比較は 1 回だけ報告される：`nominal Bool` 2 つに対する `flag < mark` は単一の `Operator "<" cannot compare Flag with Mark` になる。

同一性が読まれるのは各オペランドの **最上位** だけであり、ここが演算子と代入の分かれ目である：`List(Cents) := List(Yen)` は代入可能性が型引数へ降りていくためこのエラーになるが、同じ組に対する `lc == ly` は報告されない。コンテナ・レコードのフィールド・その他あらゆる型引数の内側にある nominal は、比較からは見えない。この沈黙は誤った診断ではなく欠けた診断であり、それがこのコード全体が保つ読み方である。

`Decoder` にも、`Decoder` を持つ値にも、もう一方の辺が何であれ `==` と `!=` は定義されていない（[言語 §1.9.4](./language.md#_1-9-4-演算子の型)）：`d == Decoder.Text` は `Operator "==" cannot compare Decoder with Decoder: a Decoder has no equality` を報告し、`{d: Decoder}` に対する `r == {d: Decoder.Text}` はそれを持つ型を `{d: Decoder} holds a Decoder, which has no equality` と名指す。`List.contains` と `List.unique` も同じように要素を比較するため、要素の型が `Decoder` である、または `Decoder` を持つ `List` ではどちらも呼び出しの位置で報告され、`<member>` はその名前である：`List(Decoder)` に対する `ds.contains(d)` は `".contains" cannot compare elements of type Decoder: a Decoder has no equality` を報告する。

リクエストのフィールドはその capability の規則に照らされる（[HTTP §6.6.1](./http.md#_6-6-1-request-fields)）。キーで読む `indexed.read` は保存されたレコードを読み、そこに読むテキストは無いので、その `decode` として、またはその分岐として書かれた `Decoder.Text` / `Decoder.Bytes` は、`Decoder` ではあってもこのエラーになる（`emit` の引数では E0202）。名前が保持するものは実行時に委ねられる。http のリクエストの `headers` と `query` は `Map(Text, Text)` に、`url` は `Text` に照らされる：`headers: 42` は `Expected Map(Text, Text) but got Int`、`query: "a=b"` は `Expected Map(Text, Text) but got Text`、`url: 5` は `Expected Text but got Int` である。`storage.read` と `session.read` の `key` と、`indexed.*` のリクエストの `store` は `Text` に照らされる。`fn` の呼び出しのように、型だけでリクエストを与える `map-request` は、その式の位置で同じ型に照らされる：`fn page(u: Text) -> {url: Text, query: Map(Text, Int)}` があるとき、`map-request=page($1)` は `Expected Map(Text, Text) but got Map(Text, Int): it is the "query" of the http.get request effect "r"'s map-request builds` を報告する。`map-request` の無い effect は入力をそのままリクエストとしてハンドラに渡すので、その `in=` のレコードが宣言する `decode` は `Decoder` に照らされる：`effect r cap=storage.read in={key: Text, decode: Text} …` はその `Text` の位置で、`in=` がエイリアスを名指すときはその名前の位置で、`Expected Decoder but got Text: with no map-request, effect "r"'s input is the storage.read request` を報告する。クエリが宣言する `range` も同じように `Option(IndexRange(?))` に照らされ、`?` はどの型のキーでもよいことを表す：`indexed.read` での `in={store: Text, index: Option(Text), range: Option(Text)}` は `Option(Text)` の位置で `Expected Option(IndexRange(?)) but got Option(Text): …` を報告する。宣言された `headers` も同様で、`http.get` での `in={url: Text, headers: Map(Text, Int)}` は `Map(Text, Int)` の位置で `Expected Map(Text, Text) but got Map(Text, Int): …` を報告する。

**この検査は片側だけを主張する。** 確実に誤っているものだけを報告し、解決できないものについては黙る — 未知の型名、結果型を何も解決できないメソッド（[§2.2](./stdlib.md#_2-2-コレクションメソッド) のメンバーはレシーバから答えを決める — `List(T)` の `xs.head` は `Option(T)`、`Map(K, V)` の `m.keys` は `List(K)`、`.get` と `.get-or` は `Option(T)` / `Result(T, E)` を `T` に、`Map` の索きを `Option(V)` またはフォールバック付きで `V` にアンラップする。`.copy` はレシーバをそのまま返し、`show` / `to-int` / `floor` などの固定表はプリミティブを返す。`.map` や `.fold` のように式断片が決めるメンバーは、その結果から作られる型を返す（[言語 §1.8.6](./language.md#_1-8-6-部分適用と高階関数)）。計算したキーで読むレコードと、レシーバ自身の型が決まらない場合は動的なまま）、解決できない式の `let` 束縛など。誤った診断は動くプログラムを拒否するが、報告漏れは元から存在しなかった診断が増えないだけである。したがって check が緑であることは型の正しさの証明ではなく、名前の存在そのものは引き続き [E0801](#e0801-undef-method) / [E0116](#e0116-undef-call-undef-variant-undef-qualifier) が担保する。

**修正**：値を直すか、宣言型を広げる。nominal どうしの不一致が意図的なものであれば、2 つの型が共有する基底型を経由して変換し、それを戻り型が行き先を表す `fn` として書く — `-> UserId = p + ""` であって、`-> UserId = p` ではない（後者はこのエラーそのものである）。`fn` は意図を記録するだけで、強制されるのは body が基底型に到達していることだけである。

### E0202 `emit-arg-type-mismatch`

`emit` の引数が、その effect の宣言する `in=` 型と一致しない。標準 effect（`navigate`・`toast`・`log` など）には `effect` 宣言が無く、[標準ライブラリ §2.6](./stdlib.md#_2-6-標準-effect) が与える `in=` と、その節が省略を認めるフィールドとで照合される：`emit navigate("/about")` はこのコードであり、reducer の名前をそのまま書いたもの（`ReducerRef`）でない `confirm` の `onYes` / `onNo` もそうである。メッセージは、呼び出しが何を省略したかに関わらず `in=` 全体を示す。

> `Expected <in-type> but got <actual>`
>
> `Expected <in-type> but got variant "<name>"`
>
> `Expected <in-type> but got {}, an empty Map, Set or record`
>
> `emit "<effect>" expects an EffectId argument`
>
> `Expected Decoder.Json(T) or Decoder.None but got <call>: an indexed.read by key reads a stored record, which has no text to read`

`EffectId` の場合だけ文言を分けているのは、修正の種類が違うからである。これはキャンセルの配線ミスの典型形で、`emit stopSearch(searchId)`（`searchId : EffectId`）は正しく、`emit stopSearch(42)` や `emit stopSearch("id")` は誤り。codegen は `EffectId` でない値をそのまま渡し、cancel パスは静かに no-op となる — 成功したキャンセルと見分けがつかない。

引数の**個数**はこのコードではなく [E0213](#e0213-call-arity-mismatch) が扱う。

**修正**：宣言された `in=` 型の値を渡す（`EffectId` なら、以前に fire-and-track した同じ effect が返したハンドル）。もしくは effect の `in=` を実態に合わせる。詳細は [EffectId](./stdlib.md#_2-1-1-1-effectid) と [emit](./lifecycle.md)。

### E0204 `effect-id-misuse`

不透明なハンドル（`EffectId` か `Decoder`）が、定義されていない位置で使われている。`EffectId` 型の値が定義されていない操作に使われている。`EffectId` で定義された操作は等価比較（`==` / `!=`）、`EffectId` 型 slot への代入、`in` 型が `EffectId` の effect への引数渡し、tile の `key` になること（[標準ライブラリ §2.3.10](./stdlib.md#_2-3-10-props-の共通仕様)）のみ。算術・順序比較・テキストとしての描画は拒否する — `EffectId` は不透明型なのでランタイムが表現を変えてもアプリが壊れないようにするため。

ハンドルは、次の場所でテキストとして描画されるときに拒否される：

- 値 builtin の内容：`text`・`heading`・`markdown`・`code`・`label`・`link`・`editable`、そして内容が `src=` / `name=` である `image` / `icon`（[標準ライブラリ §2.3.2](./stdlib.md#_2-3-2-テキスト要素)）。名前付きの内容はどちらの書き方でもよく、`label(text=h)` も `label() {text: h}` も拒否される。
- `button` の `text`（どちらの書き方でも）、`editable` が束縛する値。
- テンプレートを含む `fmt(...)` の引数。
- `.show`。`show` はすべての値が持つメンバーであり（[標準ライブラリ §2.2.7](./stdlib.md#_2-2-7-int-float)）、ハンドルに対しては [E0108](#e0108-undef-member) ではなくこのエラーになる。どの書き方でも同じである：`h.show`、`h.show()`、そして修飾子は捨てられるので `T` が何であれ `T.show(h)`（[標準ライブラリ §2.4.3](./stdlib.md#_2-4-3-型変換)）。ハンドルはほかにメンバーを持たないので、`h.upper` は E0108 になる。

値の型はエイリアス・`nominal`・`let` を通して読まれるので、`type Handle = EffectId` は演算子と描画のどちらについてもハンドルであり、`let x = h in x` もハンドルである。ハンドルに演算子を適用したものは、演算子の位置で 1 回だけ報告される：その結果 —— `Text`・数・`Bool` —— はハンドルではない。

ハンドルを保持するだけでハンドルそのものではない値は、中まで読まれない：`Option(EffectId)` はタグ（`Some` か `None`）を描画し、record はフィールドを描画しない。ただし次のものは表現をそのまま表示し、報告もされない。これは規則ではなく既知のギャップである：

- ハンドルを含む `List` やタプルを、そのまま描画したもの：`text(hs)`、`text((h, 1))`、`Map(Text, EffectId)` に対する `text(m.entries)`。
- テキストを描画する、上記以外の名前付き引数や prop に渡したハンドル。例えば `tooltip(…, text=h)`、`details(…, summary=h)`、`modal` / `drawer` / `popover` の `title=`、`toast(…, text=h)`、`input(value=h)`、`textarea(value=h)`、`textarea(bind=h)`、`link(…, to=h)`、`{title: h}`。
- `panic(h)`。

`Decoder` はもう 1 つのハンドルである（[標準ライブラリ §2.1.3](./stdlib.md#_2-1-3-domain-types-provided-by-the-standard-library)）。実行時にはセンチネルか、`Decoder.Json(T)` が lower されたチェックなので、それを描画するページはその lower 結果を表示してしまう。上記のどの位置でも拒否され、`Text` と連結する `+` のオペランドとしても拒否される。上記のギャップも同じく当てはまる。メンバーは 1 つも持たない。それ以外の演算子はこのエラーではない：`Decoder` には `==` を含めどの演算子も定義されておらず、いずれも [E0201](#e0201-type-mismatch) になる（[言語 §1.9.4](./language.md#_1-9-4-演算子の型)）。

型が `Decoder` である、または `Decoder` を持つ `Map` のキーや `Set` の要素も、その型が書かれた位置でこのエラーになる：キーは `Decoder.Json(T)` であるチェックを何も保たないので、`keys` や `to-list` から読み戻したものは入れたものではなく、`decode` として渡すとどの decode も行わない（[標準ライブラリ §2.2.2](./stdlib.md#_2-2-2-set-t)）。`Set(Decoder)` はその `Decoder` の位置で、`Map({d: Decoder}, Int)` はキーの型の位置で報告され、`Decoder` に適用されたジェネリックは、その本体がパラメータでキーを作るとき適用の位置で報告される — `type Bag(T) = Set(T)` に対する `Bag(Decoder)`。本体そのものが `Decoder` でキーを作るものは定義の中で 1 回報告される。`{Decoder.Text: 1}` のように `Decoder` をキーとする Map リテラルは、宣言された型がそのリテラルを判定しない位置では、そのような最初のキーの位置で報告される。判定する位置では、その型自身の報告だけが残る：`Map(Decoder, Int)` は書かれた位置で拒否され、`Map(Text, Int)` はキーに `Expected Text but got Decoder` を与える。

`Decoder.Json(T)` が decode する型の中のどこにあるハンドル（`EffectId` か `Decoder`）もこのエラーになる：JSON の本文はデータを持ち、ハンドルはランタイムだけが作るもの —— `EffectId` は 1 つの dispatch された effect を指し、`Decoder` はコンパイラが組み立てるチェックである —— なので、どの本文もそれには decode されない（[HTTP §6.1.4](./http.md#_6-1-4-decoder-型)）。`T` が書く 1 つ 1 つが、書かれた位置で 1 回ずつ報告される：`Decoder.Json(Decoder)`・`Decoder.Json(EffectId)`・`Decoder.Json({d: Decoder})` はそのハンドルの位置で、`List`・`Option`・`Map` の値・`Tuple`・`Result` の中でも同じであり、ハンドルを持つエイリアスやジェネリックはその名前の位置で報告される — `type Holder = {d: Decoder}` に対する `Holder`、`type Box(T) = {v: T}` に対する `Box(EffectId)`。そこで `Decoder` を持つ `Map` のキーや `Set` の要素には、上記のキーの報告だけが残る。`EffectId` である、または `EffectId` を持つキーは、ほかの位置ではキーになれるので、ここで報告される：`Map(EffectId, Int)` はその `EffectId` の位置で報告される。データを読む、または送る組み込みハンドラを持つ capability で `out=` が宣言する `.ok` の型にも同じ規則が当てはまる：`storage.read` の `out=Result(Option(EffectId), Text)` はその `EffectId` の位置で報告される。

> `Operator "<op>" cannot be applied to EffectId — only "==" / "!=" are defined`
>
> `<builtin>(...) cannot render <handle> — it is an opaque handle`
>
> `.show cannot render <handle> — it is an opaque handle`
>
> `Operator "+" cannot render Decoder — it is an opaque handle`
>
> `A Decoder cannot be a <Map key | Set element> — it is an opaque handle`
>
> `A <Map key | Set element> of type <T> cannot hold a Decoder — it is an opaque handle`
>
> `<G>: a Decoder cannot be a <Map key | Set element> — it is an opaque handle`
>
> `<G>: a <Map key | Set element> of type <T> cannot hold a Decoder — it is an opaque handle`
>
> `<A Decoder | An EffectId> cannot be decoded from JSON — it is an opaque handle`
>
> `<N> holds <a Decoder | an EffectId>, which cannot be decoded from JSON — it is an opaque handle`

`<builtin>` はハンドルを描画する呼び出しを書かれたとおりに示す：`text`、`heading`、`button`、…、または `fmt`。`<handle>` は `EffectId` か `Decoder`、`<G>` は `Bag(Decoder)` のようなジェネリックの適用、`<N>` は `T` が書くエイリアスかジェネリックの適用（`Holder` や `Box(EffectId)` など）で、それが持つ最初のハンドルを示す。

**修正**: `EffectId.none` との `==` / `!=` 比較に置き換えるか、cancel 用 effect に渡す。ハンドルを保持しているかどうかを表示するには、比較の答えを描画する —— `text(if h == EffectId.none then "idle" else "loading")`、または `(h != EffectId.none).show`。詳細は [EffectId](./stdlib.md#_2-1-1-1-effectid)。`Decoder` については、それを選んだもの — `fn` が decoder を選ぶ元のフラグや名前 — を代わりに描画し、それでキーを作り、それを JSON から decode して decoder を選ぶ。

### E0205 `bind-on-file-input`

`input(type="file")` には `bind=` でスロットを束ねられない。`bind=` の双方向束縛の互換型テーブル（[Forms §5.1.1](./forms.md#_5-1-1-elements-that-support-bind)）にファイルを受け入れる型が無く、ファイルは change イベントの payload 経由でのみ受け取れる（[Forms §5.10](./forms.md#_5-10-file-upload)）。

> `input(type="file") does not support bind=<target>; receive files via a ui.change reducer with $event.files.head (see docs/spec/forms.md)`

`<target>` は書かれたとおりのターゲットである：名前と、そこからのフィールド・インデックス・呼び出しのパスは引用符なしで（`bind=form.name`）、リテラルとバリアントは書かれた綴りで（`bind=()`、`bind=None`）、その前に書かれた `-` や `!` も含めて（`bind=-1`）、テキストリテラルは [E0229](#e0229-bind-target-not-slot) と同じく引用符付きで（`bind="title"`）示される。呼び出しの引数とバリアントのペイロードは `…` と示され（`bind=Some(…)`）、`1 + 2` のようなそれ以外のターゲットも `…` になる（`bind=…`）。

```kumiki invalid
slot avatar : Option(File) = None
tile AvatarPicker = input(type="file", bind=avatar)
```

**修正**: `bind=` を外し、change イベントからファイルを取り出す reducer を追加する：

```kumiki fragment
slot avatar : Option(File) = None
tile AvatarPicker = input(type="file", accept="image/*")
reducer pickFile on=ui.change(AvatarPicker) do= avatar := $event.files.head
```

### E0206 `file-only-prop`

`input` の `accept` / `multiple` prop は `type="file"` のときのみ有効。これらは下層の `<input>` 要素にそのまま流し込まれるため、HTML 仕様としてファイルピッカーに対してのみ意味を持つ（[Forms §5.10](./forms.md#_5-10-file-upload)）。他の `type` で使う場合 — あるいは `type` を省略した場合（デフォルトは `"text"`）— は無効な HTML となり、潜在バグになる。診断は `type` が静的に `"file"` でないと確定できる場合のみ発火し、非リテラルの `type=` 式には触らない。

> `input prop "accept" requires type="file" (got type="text"); accept/multiple are only valid on file inputs (see docs/spec/forms.md)`
>
> `input prop "multiple" requires type="file" (got no type, defaults to "text"); accept/multiple are only valid on file inputs (see docs/spec/forms.md)`

```kumiki invalid
slot draft : Text = ""
tile Picker = input(type="text", bind=draft, accept="image/*")
```

**修正**: `type="file"` を付けてファイルピッカーにするか、`accept` / `multiple` prop を取り除く：

```kumiki fragment
slot avatar : Option(File) = None
tile AvatarPicker = input(type="file", accept="image/*", multiple=true)
reducer pickFile on=ui.change(AvatarPicker) do= avatar := $event.files.head
```

### E0207 `pat-arity-mismatch`

`match` の arm パターンの要素数が、scrutinee の静的型と食い違っている。tuple パターンは `Tuple(...)` scrutinee と同じ arity でなければならず、variant パターンはその variant のペイロード arity と同じ bind 数でなければならない。この検査が無いと codegen は常に false のガードを吐き、その arm が実行時に一度も発火しない（「コンパイルは通るが誤った分岐が走る」）静かな失敗になる。

> `Tuple pattern has <m> item(s) but scrutinee type "Tuple(<…>)" has <n>`
>
> `Variant "<tag>" pattern has <m> bind(s) but the variant carries <n> payload(s)`

**修正**：パターン要素数を型に合わせて増減する。`Tuple(Int, Int)` なら `(a, b)`、`Some(T)` なら `Some(x)`（1 bind）にする。

### E0208 `pat-type-mismatch`

`match` の arm パターンの形状が、scrutinee の静的型と食い違っている — 例えば `Int` scrutinee に対する tuple パターン `(a, b)`、record 型に対する variant パターン `Some(x)`。パターンが構造的にどうやっても一致しないため、その arm はコンパイル時点で dead。

> `Tuple pattern cannot match scrutinee of type "<T>"`
>
> `Variant pattern "<tag>" cannot match scrutinee of type "<T>"`

**修正**：scrutinee 型に合うパターン形状に直す。scrutinee 側が本当に union / tuple であるべきなら、宣言型を先に直す。

### E0209 `pat-unknown-variant`

`match` の arm が、scrutinee union 型に宣言されていない variant tag を指している。組み込み union（`Option(T)` は `Some` / `None`、`Result(T, E)` は `Ok` / `Err`）とユーザ宣言の `type X = A | B(…) | …` の両方が対象。

> `Variant "<tag>" is not a member of scrutinee type "<T>"`

**修正**：tag の綴りを直すか、union 定義に variant を追加する。`kumiki fix` が近い名前を提案できる（→ [AI 編集](./ai-edit.md)）。

### E0210 `type-arity-mismatch`

ユーザ宣言のジェネリック型の型レベル適用 `T(...)` が、宣言側パラメータと異なる数の型引数を受けている。あるいはビルトインの型構築子（`List`・`Option`・`Map` など）に、それが取る数と異なる数の型引数を与えている（[標準ライブラリ §2.1.2](./stdlib.md#_2-1-2-汎化型)。`Tuple` は 2 つ以上の任意の数を取る）。この検査が無いと、後段の型パラメータ置換が短い写像しか作らずペイロードに未解決 `TypeRef` を残し、パターン検査は no-op に劣化する — まさにこの帯（と静的検査全般）が捕まえたい「静かな失敗」形。

> `Type "<name>" expects <m> type argument(s) but got <n>`
>
> `Type parameter "<param>" of "<type>" takes no type arguments, but is written "<application>"`

型パラメータは型引数を 1 つも取らない。型パラメータが指すのは型 — そのジェネリックが適用された型 — であって型コンストラクタではないので、`type H(T) = …` の中では裸で書く：`T(Int)`・`T(Int, Text)`・`T()` はいずれも、body のどこに書かれていても — レコードのフィールド、`List(…)`、バリアントのペイロード、`nominal`、`where` — その適用の位置でここに報告される。型パラメータは同名のトップレベル型を覆い隠す（[言語 §1.3.6](./language.md#_1-3-6-不変条件) 不変条件 5）ので、`type H(List) = …` の body の `List(Int)` もこれになる。報告はこの 1 つである：それ以降その適用は、[E0117](#e0117-undef-type) のもとでの未定義名の適用と同じく不透明であり、`H(Text)` に対して書かれた値がそれについて [E0201](#e0201-type-mismatch) になることはない。

`Tuple` は任意個の型引数を取るが、少なくとも 2 つは要る：裸の `Tuple` はどの型も表さず、要素が 1 つのタプルには、それを書くリテラルも要素を読むパターンも無い。値が 1 つなら、その型をそのまま書く：`Decoder.Json(Int)`、要素が 1 つの JSON 配列なら `Decoder.Json(List(Int))`。

> `Type "Tuple" expects at least 2 type arguments but got <n>`

**修正**：呼び出し側で宣言の型引数数に合わせるか、宣言側パラメータリストを変える。型パラメータは裸（`T`）で書くか、それのコンテナを意図していたならジェネリックをそれに適用する（`List(T)`）。

### E0211 `undef-tile-in-selector`

reducer が宣言されていない tile を指している。tile を名指すトリガは 2 つあり、どちらも対象になる：`ui.*` セレクタと、`tile.mount(<Tile>)` / `tile.unmount(<Tile>)`。この検査がないと、`ui.click(SaveBtn)` を `ui.click(SaveBtnn)` と打ち間違えてもコンパイルが通り、どこにも bind されない reducer（= 意図的に未使用の reducer）と区別がつかない。

> `Reducer "<name>" subscribes to ui.<ev>(<Tile>) but tile "<Tile>" is not declared`
>
> `Reducer "<name>" subscribes to tile.mount(<Tile>) but tile "<Tile>" is not declared`

**修正**: `tile <Tile> = …` を宣言するか、tile 名を既存のものに直す。`emit confirm({onYes: r, …})` 等のコールバックとして間接的に dispatch される reducer 用のワイルドカード `_`（[Lifecycle §7](./lifecycle.md) 参照）は `ui.*` セレクタでのみ受理され、解決すべき tile を持たない。lifecycle イベントにその形は無い — 名前を持つ tile が描画ツリーに出入りしたときに発火するイベントだからである。

### E0212 `selector-id-mismatch`（`--strict-selector-id` で opt-in）

reducer の `ui.<ev>(Tile#id)` セレクタが指す `#id` を、その subscription が配線される要素のどれも持っていない。E0211 は tile 名のタイポを捕まえるが、この検査は `#id` 側のタイポを捕まえる — 例えば `tile NewForm = form(...) {id: "new"}` に対する `on=ui.submit(NewForm#nw)`。runtime `_dispatch` のフィルタ（spec [§1.6.2](./language.md#_1-6-2-セレクタ)）は不一致を静かにスキップするため、この検査がなければ reducer は発火せず、開発者はエラーを目にすることができない。`kumiki check --strict-selector-id` または `compile({ strictSelectorId: true })` で opt-in する。

> `Reducer "<name>" subscribes to ui.<ev>(<Tile>#<id>) but every element of tile "<Tile>" that hands "<ev>" to a reducer has id "<a>" | "<b>" — this selector can never match`

`#id` は dispatch した要素と比較される（[§1.6.2](./language.md#_1-6-2-セレクタ)）ので、id 集合は subscription が配線される要素の id である:

- **tile 配下で `<ev>` を reducer に渡す種別の要素すべて**（深さを問わない） — 種別は [W0212](#w0212-ui-event-tile-mismatch-warning) の表のもので、W0212 と同じ walk で辿る: 名前で参照された子 tile、`for` / `when` / `if` / `match` の全分岐、そして本体内で呼ばれた tile の `error-boundary` フォールバック（その tile の位置に描画される）。`<ev>` を発火しても reducer に渡さない要素は集合に入らず、`click` ではそれが大半である: どの要素も `click` を発火するが、`onClick` を呼ぶのは W0212 が click に挙げる種別の renderer だけである。したがってコンテナ自身の id が集合に入るのは、コンテナ自身にも配線されるイベントの場合だけである: `tile Toolbar = row(button(text="Save", id="save"), text("label", id="label")) {id: "toolbar"}` に対して、`ui.click(Toolbar#toolbar)` と `ui.click(Toolbar#label)` は E0212（集合は `"save"`）、`ui.hover(Toolbar#toolbar)` は E0212 にならない — `hover` は row 自身にも配線されるためである。tile 自身のフォールバックは集合に入らない: それは tile が描画した木を tile の外側から置き換える。
- **id はどちらの書き方でもよい**: `{id: "x"}` と `id="x"` は同じ prop である（[§1.7.1](./language.md#_1-7-1-構文)）。1 つの要素が両方書いた場合は props ブロックの方が dispatch される。
- **tile の各使用箇所が残したとおりに読む**: user tile の呼び出し側に書いた props は、その tile がルートに描画する要素へマージされる。その tile をルートに描画する tile の連鎖をさらに上った各呼び出し側の props も同じ要素へマージされ、最も外側のものが最後に効く。したがって `Btn(id="b")` や `Btn {id: "b"}` は `Btn` がルートに描画する要素に id `"b"` を与え、`tile Outer = Btn` のもとでは `Outer(id="x")` がその要素に `"x"` を与える。tile のルートに描画されるフォールバックは、その tile より上の呼び出し側の props を受け取るが、自分が置き換える呼び出しの props は受け取らない。要素に書かれた id が数えられるのは、どこかの使用箇所がそれをそのまま残す場合だけである: route がその tile を描画する場合と、連鎖を上ったどの呼び出し側も id を書かない場合。

`tile T = if c then button(...) {id: "a"} else button(...) {id: "b"}` は `"a" | "b"` を持ち、`--strict-selector-id` の下では `T#c` セレクタが E0212 を発火する。

**E0212 が沈黙する場合（runtime フィルタが権威となる）**:

- subscription が配線される要素に id がない。`focus` と `blur` では `scroll` がそうした要素で、id を持つことは少ない：`tile Page = column(scroll(text("x")), input(bind=n) {id: "name"})` に対する `ui.focus(Page#typo)` は何も出ず、`scroll` を `box` に置き換えると E0212 になる。
- その id の値がリテラル文字列ではない式（`Ref`, method call など） — 実行時の値が check 時にはわからない。
- ハンドラがその reducer を名指している（どこに書かれていても `onClick=r`）: ハンドラが dispatch する reducer も同じ `#id` でフィルタされ、その対象はハンドラを持つ要素である。
- tile 配下に `<ev>` を reducer に渡す要素がない — それは [W0212](#w0212-ui-event-tile-mismatch-warning) の扱う場合であり、W0212 は走査が要素を 1 つも見つけられない場合を除いて報告する。
- セレクタに `#id` がない。
- セレクタがワイルドカード `_`。
- 対象 tile 自体が未宣言（E0211 が既に発火するので、E0212 は抑制して単一の根本原因を提示する）。

**修正**: セレクタの `#id` を reducer を発火させたい要素の id に合わせるか、その要素の id を直す。コンテナの場合、それはコンテナ自身の id ではなく、イベントを reducer に渡す子孫の id である。

### W0212 `ui-event-tile-mismatch`（warning）

reducer の `ui.<ev>(<Tile>)` セレクタの対象 tile 配下に、`<ev>` がその reducer に届く要素が一つも無い — 例: `tile Card = box(...)` に対する `ui.focus(Card)`。codegen は静かに handler を捨てるため reducer は死にコードになる。これを check 時の警告として浮上させ、ビルドは止めずにサイレント失敗を可視化する。検査は tile 配下（子 tile を含む）を walk するため、`TodoRow = row(check(...), …)` + `ui.click(TodoRow)` のような cascade パターンでは警告は出ない — codegen は focusable な子孫に handler を配線する。「子 tile を含む」は両側で効いている: 子孫を名前で参照する本体（`tile Row = box(Leaf)`）も、インラインの `box(input(...))` とまったく同じように walk され、codegen も同じ辺を辿って handler を持ち上げる（[§1.6.2](./language.md#_1-6-2-セレクタ)）。かつては検査だけが参照を辿り codegen は辿らなかったため、この警告が報告するはずのサイレントな取りこぼしが、警告なしで起きていた。辺は [E0005](#e0005-tile-cycle) が挙げるものと同じなので、位置引数を描画しない builtin の下に書かれた tile（`tile Row = row(spinner(Btn))`）は walk されない: codegen はそれを捨てる（[E0129](#e0129-unrendered-arg)）ので、`Btn` は `Row` の木に無い。同じハンドラ prop を書いた呼び出し側（`RemoveBtn {onClick: remove}`）を経由して子孫に届く場合も codegen は同じ辺を辿り、その prop は持ち上げられた subscription と結合され、コンテナ側の reducer もその横で定義順に発火する（[§1.7.3](./language.md#_1-7-3-event-handler-props)）。

> `Reducer "<r>" subscribes to ui.<ev>(<Tile>) but tile "<Tile>" has no descendant that fires "<ev>" (DOM-allowed: …; observed in body: …). The handler is silently dropped.`

`<ev>` が `focus` か `blur` で、body に `check` / `radio` / `switch` / `details` がある場合、その kind の中で focus を受ける要素 — control の `<input>`、details の `<summary>` — はイベントを発火するので、メッセージは代わりに成り立つ理由を述べる（下の `key` / `focus` / `blur` についての注記を参照）。`<kinds>` は body にある kind のうち同じ包みを持つものを ` / ` でつないだもの。`<wrapper>` と `<focused>` は、`check` / `radio` / `switch` なら `<label>` と `<input>`、`details` なら `<details>` と `<summary>` と出力される。両方を含む body ではそれぞれに 1 つずつ節があり、`; ` でつなぐ:

> `Reducer "<r>" subscribes to ui.<ev>(<Tile>) but "<ev>" never reaches a listener in tile "<Tile>": the runtime listens for "<ev>" on a <kinds>'s <wrapper>, and the "<ev>" its <focused> fires does not bubble to the <wrapper> (DOM-allowed: …; observed in body: …). The handler is silently dropped.`

`<ev>` が `key` で body に `details` がある場合、その `<summary>` が発火する `keydown` は `<details>` までバブルする。それをリスナから遠ざけているのは、`<details>` が併せて持つパネルである（同じ注記を参照）。メッセージは、subscription が代わりにどこへ行くかと、summary 上のキーをどのハンドラが受け取るかを述べる:

> `Reducer "<r>" subscribes to ui.key(<Tile>) but "key" never reaches a listener in tile "<Tile>": a details takes no "key" listener on the <details> around its <summary>, since a control in its panel takes the subscription instead — write onKeyDown= on the details to hear a "key" on its <summary> (DOM-allowed: …; observed in body: …). The handler is silently dropped.`

`<ev>` が `key` で body に `scroll` がある場合、scroll が描画する `<div>` は自身が focus を受ける要素であり、その中にあるすべての tile の `keydown` もそこへバブルしてくる（下の `key` / `focus` / `blur` についての注記を参照）。メッセージはそれについても同じことを、details の節とは別の節で述べる:

> `Reducer "<r>" subscribes to ui.key(<Tile>) but "key" never reaches a listener in tile "<Tile>": a scroll takes no "key" listener on its <div>, since a control inside it takes the subscription instead — write onKeyDown= on the scroll to hear a "key" on its <div> (DOM-allowed: …; observed in body: …). The handler is silently dropped.`

kind の要素が `<ev>` を発火するのに、そのレンダラがハンドラを呼ばない場合 — 要素の性質ではなく runtime の方針である — メッセージはそう述べ、レンダラが代わりにすること（`<instead>`）が記録されていればそれも述べる。どの要素も `click` を発火するので、`click` の行に載らない kind はすべてこれに当たる：`link`（レンダラはナビゲーションのためだけに listen する。下の `link` についての注記を参照）と、レンダラが `onClick` を呼ばないそれ以外のすべての kind である。`input` では次の kind で、その要素はいずれも `input` を発火する：`slider` はレンダラが bind の書き込みのためだけに listen し、`check` / `radio` / `switch` / `select` はレンダラが代わりに `change` を listen する。レンダラが同じことをする kind は ` / ` でつなぎ、先頭の kind に合わせて `a` か `an` を前に置く。異なるものの節は `; ` でつなぐ:

> `Reducer "<r>" subscribes to ui.<ev>(<Tile>) but "<ev>" never reaches a reducer in tile "<Tile>": a <kinds> fires "<ev>", and its renderer <instead>, never calling <handler> (DOM-allowed: …; observed in body: …). The handler is silently dropped.`

`click` で `<instead>` の無い kind の節は `a <kinds> fires "click", and its renderer never calls onClick` である。`tile Label = text("click me")` なら:

> `Reducer "hit" subscribes to ui.click(Label) but "click" never reaches a reducer in tile "Label": a text fires "click", and its renderer never calls onClick (DOM-allowed: button, check, switch, radio; observed in body: text). The handler is silently dropped.`

body に route が埋める `route-outlet` がある場合、route がそこに表示する tile はアプリの実行時には子孫であり、その要素は `<ev>` を発火しうる。route が outlet を埋めるのは、その tile か、それを描画する tile が `sub-routes` を宣言している場合である（[ルーティング §3.6.2](./routing.md#_3-6-2-child-route-map)）。表示する tile は route が実行時に選び、コード生成はその tile をそれ自身の route の対象としてコンパイルするので、subscription はそこへ持ち上げられず、その中の何に対しても reducer は実行されない。メッセージはまずその節を述べ、続けて `route-outlet` を含む body のすべての kind について上の節を `; ` でつないで述べる。そのいずれかが包みの節であれば `"<ev>" never reaches a listener` で、そうでなければ `"<ev>" never reaches a reducer` で始まる。`tile Shell sub-routes = {"/s/child" -> Child, "/s" -> Home} = column(text("shell"), route-outlet())` なら:

> `Reducer "shellKey" subscribes to ui.key(Shell) but "key" never reaches a reducer in tile "Shell": the tile its route-outlet shows is picked by the route at runtime and compiled as its own route target, so ui.key(Shell) is not lifted onto it — subscribe to that tile instead (DOM-allowed: …; observed in body: column, route-outlet, text). The handler is silently dropped.`
>
> `Reducer "shellClick" subscribes to ui.click(Shell) but "click" never reaches a reducer in tile "Shell": the tile its route-outlet shows is picked by the route at runtime and compiled as its own route target, so ui.click(Shell) is not lifted onto it — subscribe to that tile instead; a column / route-outlet / text fires "click", and its renderer never calls onClick (DOM-allowed: button, check, switch, radio; observed in body: column, route-outlet, text). The handler is silently dropped.`

route が埋めない outlet には何も表示されないので、その節は付かない：`T` も `T` を描画する tile も `sub-routes` を宣言しないなら、`tile T = column(text("x"), route-outlet())` に対する `ui.key(T)` は最初の形になる。`sub-routes` を宣言した tile を描画する tile も同じで、その tile 自身の sub-routes はそれが route の対象であるときにだけ働く。

body にそのイベントの行に載る kind もある場合も同じことが成り立ち、そのとき W0212 は出ない：`ui.click(Shell)` は Shell 自身の body にある button では実行され、route された tile の中の button では決して実行されない。route された tile への subscription（`ui.click(Child)`）は、route がそれをどこに表示しても実行される。

`<ev>` が `focus` か `blur` で、body のどの `scroll` も、内容がどう描画されても `check`・`radio`・`switch`・`details` のいずれかを含む場合、行に載る kind として数える scroll はない：含むものがその `<div>` を Tab 順から外し、アプリの中にその `<div>` に focus を移すものはない（下の `scroll` の注記を参照）。メッセージは中の control についての節に続けて、そのための節を述べる：

> `Reducer "<r>" subscribes to ui.<ev>(<Tile>) but "<ev>" never reaches a listener in tile "<Tile>": the runtime listens for "<ev>" on a check's <label>, and the "<ev>" its <input> fires does not bubble to the <label>; the runtime listens for "<ev>" on a scroll's <div>, which is out of the tab order while it holds an element that takes focus, and the "<ev>" fired inside it does not bubble to the <div> (DOM-allowed: …; observed in body: check, scroll). The handler is silently dropped.`

子孫がイベントを発火しないという最初の形は、要素がそのイベントを発火しない kind に対するメッセージである：`box` への `ui.focus`、`editable` への `ui.change`、`text` への `ui.input`。

各イベントが許容する root builtin tile は以下（現状ツールチェーンの coverage。載っている kind にはいずれもそのイベントが届き、空白が規則であるのは下の注記がそう述べる箇所だけである。実装側の source of truth は `packages/compiler/src/ui-lifts.ts` の `UI_LIFTS` で、`packages/compiler/src/codegen/selector.ts` の `propsFor`（ハンドラ生成ゲート）、`packages/compiler/src/typecheck/reducer.ts` の W0212 検査、`typecheck/tile-collect.ts` の E0212、`typecheck/tile.ts` の W0213 がいずれもこれを参照する。runtime 側の DOM イベント面は `packages/runtime/src/tiles/input/` 配下の tile モジュール群（共有のリスナ登録は `_shared.ts`、`tiles-input.ts` はファミリの集約にすぎない）と `packages/runtime/src/tiles/text/link.ts` が持ち、加えて `packages/runtime/src/core/ui-events.ts` の `applyUiEventHandlers` が普遍的に配線する）:

| `ui.<ev>` | 許容される root tile |
|---|---|
| `click`  | `button`, `check`, `switch`, `radio` |
| `submit` | `form` |
| `change` | `select`, `input`, `textarea`, `check`, `radio`, `switch`, `slider` |
| `input`  | `input`, `textarea`, `editable` |
| `key`    | `input`, `textarea`, `button`, `select`, `slider`, `editable`, `link`, `video`, `check`, `radio`, `switch` |
| `focus`  | `input`, `textarea`, `button`, `select`, `slider`, `editable`, `link`, `video`, `scroll` |
| `blur`   | `input`, `textarea`, `button`, `select`, `slider`, `editable`, `link`, `video`, `scroll` |
| `hover`  | 任意の tile |

**修正**: 許容集合に含まれる root を持つ tile にセレクタを切り替えるか、focusable な要素に対して `input(onFocus=r)` のように明示配線する。ワイルドカード `_` セレクタと `ui.hover` は対象外。

検査は `for` / `when` / `if` / `match` の body も descend する: `if` の then/else 両分岐、`match` の全 arm が観測 root 集合に寄与する。したがって `tile Dyn = for n in xs box(...)` は W0212 を発火（到達可能な root は `box` のみ）、一方 `tile T = if c then input(...) else button(...)` は警告しない（両分岐とも allowed root を寄与）。本体内で呼ばれた tile の `error-boundary` フォールバックも walk する: それはその tile の位置に描画され、subscription は木の他の部分と同様にそこへ配線される。tile 自身のフォールバックは walk しない — それは tile の木を tile の外側から置き換えるためである。tile body 全体が解決不能（循環、未定義名）の場合は観測集合が空になり、警告は抑制される — 偽陽性より「警告しない」を優先する。

**`link` についての注記**: `<a>` は native に click を発火するが、`link` は `click` の許容リストに意図的に含めていない — runtime は link 上の click イベントをナビゲーション割込みに予約しており、ユーザ定義 `onClick` reducer を呼ばない。`button` に切り替える。親 tile に書いた `onClick=` が届くのは、`click` の行に載る子孫だけである。この予約は `click` だけの話である：`<a href>` は focusable でタブ順にも入るので、`link` は `key` / `focus` / `blur` に載る。link 上の keydown は、ブラウザがそのキーを処理する**前に** `ui.key` の reducer を実行する。Enter ならその後ブラウザが link を活性化し、router はいつもどおり遷移する。reducer はキーを受け取るが、遷移を取り消すことはできない。

**`editable` と `change` について**: `editable` は `input` / `key` / `focus` / `blur` に載り、`change` にだけ**載らない**。この 1 つの欠落は漏れではなく規則である。`<div contenteditable="plaintext-only">` は編集ホストなので `tabindex` 無しで focusable であり、`focus` / `blur` / `keydown` / `input` はいずれもブラウザが発火する。違うのは listen する層だけで、前 3 つは `applyUiEventHandlers`、`input` は `editable` レンダラ自身のリスナである。一方 `change` イベントは一切発火せず、これは表の行では埋められない。したがって `ui.change(<editable の tile>)` の W0212 は理由が正しい警告である — `ui.input` を購読して新しいテキストを直前の値を持つ slot と比較するか、編集の終了を捉えたいなら `ui.blur` を使う。

**`key` / `focus` / `blur` について**: runtime はこの 3 つをレンダラが返した要素そのものに付けるので、載っている kind はいずれもその要素にイベントが届くものである。要素自体が focusable で、中に tile を描画しない kind — `input` / `textarea` / `button` / `select` / `slider`（素の `<input type="range">`）/ `editable` / `link` / `video`（`controls` 付きで描画された `<video>`）— は 3 行すべてに載る。自身が focus を受け、中に tile を描画する `scroll` は `focus` と `blur` にだけ載る（下を参照）。`check` / `radio` / `switch` は `key` に載り、`focus` / `blur` には**載らない**。3 つは 1 つのケースに見えるが答えは 2 つに分かれる：いずれも `<input>` を `<label>` で包んで描画し、リスナは label 側にある。`keydown` は focus された input から label へバブルするので `ui.key` は届くが、`focus` / `blur` はバブルしないので label 上のリスナは決して実行されず、それらに W0212 を出すのは正しい。control 自身に `onFocus=` / `onBlur=` を書いても、リスナは同じ `<label>` に付くので、やはり実行されず、[W0213](#w0213-handler-on-inert-tile-warning) が同じ記録から読んだ同じ理由でそれを報告する。そこに書いた `onKeyDown=` は `ui.key` と同じく実行される。

`details` は 3 行のどれにも載らず、どの空白も規則である。`details` は focus を受ける `<summary>` を `<details>` で包んで描画し、リスナが付くとすれば `<details>` である。summary の `focus` / `blur` は、check の label の場合と同じく、そこへバブルしない。`keydown` はバブルするが、パネルにあるすべての tile の keydown も同じくバブルしてくる。パネルにある control のうち `key` 行に載るものには同じ subscription がすでに持ち上げられているので、`<details>` にもリスナを付けると、その control で押したキーごとに reducer が 2 回実行される。したがって 3 つとも W0212 を出すのは正しく、メッセージはそれぞれの理由を述べる。summary 上のキーは、details 自身に書いたハンドラ（`details(…, onKeyDown=r)`）には届き、そのハンドラはパネルからのキーもすべて受け取るので、W0213 はこれを報告しない。そこに書いた `onFocus=` / `onBlur=` も、上で check について述べたのと同じ理由で実行されず、W0213 が報告する。

Chromium では、`controls` があれば Tab は `<video>` に止まり、`focus` / `blur` は focus がそこに入るとき・出るときに発火する。`<video>` が focus を持つ間に押したキーは `ui.key` の reducer に届く。`controls` が無ければ focusable ではない：Tab は素通りし、`.focus()` やクリックでも focus は移らないので、3 つのどれも発火しない。`video` が `controls` を持つかはインスタンスの性質で、コンパイル時の表には見えないため、行はどちらの場合も `video` を載せる。`disabled` な control も同様で、その kind は載っているが focusable ではない。

`scroll` は `focus` と `blur` に載り、`key` には**載らない**。`scroll` は `overflow: auto` の `<div>` を描画する。Chromium では、その内容があふれていて focusable なものを何も含まないとき、Tab はその `<div>` に止まり、`focus` / `keydown` / `blur` は `<div>` 自身で発火する。`.focus()` でも focus が移る。内容が収まっている scroll は Tab が素通りし、`.focus()` でも focus は移らない。focusable な control を含む、あふれた scroll も Tab は素通りしてその control に止まる。scroll をクリックしてもどちらの場合も focus は移らず、ランタイムが `.focus()` を呼ぶのは `input`・`textarea`・`select`・`editable` と確認ダイアログのボタンだけなので、そうした scroll の `<div>` にアプリの中で focus を移すものはない。ただしアプリの外のスクリプトがそれに `.focus()` を呼べば focus は移る。W0212 は、内容のどの分岐にも `check`・`radio`・`switch`・`details` のいずれかを含む scroll を数えず、何も含まないことがありうる scroll があれば何も出さない：`when`、`for`、それを含まない分岐、開いている間だけ表示される overlay の内容、`disabled` と書いた control、`error-boundary` のフォールバックが何も含まない tile。`input` など行に載る kind を含む scroll も Tab 順から外れるが、その kind が subscription を自分で受ける。scroll があふれるかはインスタンスの性質で、`video` の `controls` と同じなので、`focus` と `blur` の行はどちらの場合も `scroll` を載せる。中にある tile の `focus` / `blur` は `<div>` へバブルしないので、そこにあるリスナは scroll 自身に対してだけ実行される。`keydown` は、`<details>` の場合と同じく、中にあるすべての tile からそこへバブルし、そこにある control のうち `key` 行に載るものには subscription がすでに持ち上げられているので、`<div>` にもリスナを付けると、その control で押したキーごとに reducer が 2 回実行される。W0212 は `ui.key` についてそう述べる。scroll 自身に書いたハンドラ（`scroll(…, onKeyDown=r)`）は、その `<div>` 上のキーにも中からのすべてのキーにも実行されるので、W0213 は scroll 上の 3 つのどれも報告しない。W0213 は scroll が何を含むかを問わないので、ハンドラが実行されることのない `scroll(check(value=d), onFocus=r)` も報告しない。

### E0213 `call-arity-mismatch`

適用が、適用される側の宣言する個数と異なる個数の引数を渡している。Kumiki には部分適用もデフォルト引数も無いため、個数の不一致は狭い型ではなくエラーである。

| 適用の形 | 宣言する側 | メッセージ |
|---|---|---|
| `fn` への `f(...)` | 仮引数列 | `Function "<name>" expects <n> argument(s) but got <m>` |
| 組み込み呼び出しへの `b(...)` | 呼び出し側が渡すべき引数の数 | `Function "<name>" expects [at least ]<n> argument(s) but got <m>` |
| `emit E(...)` | 引数 1 つ、`in=Unit` なら 0 —— 標準 effect では [標準ライブラリ §2.6](./stdlib.md#_2-6-標準-effect) が与える `in=` | `Effect "<name>" expects <n> argument(s) but got <m>` |
| `reducer-test` の `expect.effects` の `E(...)`（[テスト §8.2](./testing.md#_8-2-reducer-テスト)） | effect が大文字始まりかどうかによらず `emit E(...)` と同じで、大文字始まりの `E()` も `e()` と同じく引数のない呼び出しである。裸の `E` は引数を固定しない | `Effect "<name>" expects <n> argument(s) but got <m>` |
| テストのモックの `ok(...)` / `err(...)` / `delay(...)`（[テスト §8.5](./testing.md#_8-5-effect-mock)） | `ok` / `err` は payload 1 つ（`Unit` の側では `()`）、`delay` はミリ秒と outcome 1 つ | `Mock "<form>" for "<effect>" expects <n> argument(s) but got <m>` |
| user tile への `T(...)` | `in=` を宣言していれば 1 つ、無ければ 0 | `Tile "<name>" expects <n> argument(s) but got <m>` |
| 子として書いた user tile の名前（`column(t)`、[言語 §1.7.1](./language.md#_1-7-1-構文)） | 同上。子は何も渡さない | `Tile "<name>" expects 1 argument(s) but got 0` |
| union variant の `V(...)` | その variant の payload 列。型が宣言されていない場所では、そのタグを宣言する各 union（`Option` と `Result` も含む）のその variant の payload 列。単独で書いた `Some`・`Ok`・`Err` は、slot に書いたときと同じく `match` の対象や `let` やオペランドでも報告される（[言語 §1.3.1](./language.md#_1-3-1-構文)） | `Variant "<name>" carries <n> payload(s) but got <m>`。union が与える数が複数あれば `or` でつなぐ（`carries 0 or 1 payload(s)`） |
| 標準ライブラリのメソッドへの `x.m(...)` | そのシグネチャが挙げる引数の数 | `Method ".<m>" expects <n>[ or <k>] argument(s) but got <m>` |
| record への `r.copy(...)` | 置き換えるフィールド `name=value`（[言語 §1.6.3](./language.md#_1-6-3-lvalue-の意味論)） | `Method ".copy" takes the fields it replaces, as in .copy(done=true), but got <none, or <m> positional argument(s)>` |
| 式断片に `fn` 名を渡す `x.m(f)`（[E0127](#e0127-fn-as-value)） | 式断片が束縛する positional の数、ただし 1 つ以上 | `Function "<name>" expects <n> argument(s) but .<m> supplies at most <k>`（または `needs at least 1`、`.fold` では `supplies exactly 2 — the accumulator and the element`、キーと値の対ではないレシーバの上では `on "<T>" supplies 1 — …`） |
| `x.get-or(...)` | **レシーバ**（どの読みかを選ぶ） | `Method ".get-or" on "<T>" expects <n> argument(s) (…) but got <m> — "…" is the "<U>" reading` |
| `x.get(...)`、括弧なしの `x.get` | **レシーバ**（どの読みかを選ぶ） | `Method ".get" on "<T>" …, but got <m> — "…" is the "<U>" reading` |
| `app.routes` の `"/p" -> T` | 引数無し、したがって `in=` も無し | `Route "<path>" targets tile "<name>", which expects 1 argument(s) — a route target is rendered with none` |
| tile の `sub-routes` の `"/p" -> T` | 同上 | `Sub-route "<path>" in tile "<parent>" targets tile "<name>", which expects 1 argument(s) — a route target is rendered with none` |
| `tile-test` の `given.in` | ターゲットの `in=`、すなわち宣言していれば 1 つ、無ければ 0 | `Tile "<name>" expects <n> argument(s) but got <m>` |

**`.get-or` と `.get`** は、引数の個数を**レシーバ**が決めるメンバーである。いずれも1つの名前に2つの読みがあり、引数の個数で区別されるからである：`Option(T).get-or(d)` / `Result(T, E).get-or(d)` と `Map(K, V).get-or(k, d)`、そして引数を取らずアンラップする `Option(T).get` / `Result(T, E).get` と `Map(K, V).get(k)` / `List(T).get(i)`（[標準ライブラリ §2.2.1](./stdlib.md#_2-2-1-map-k-v) / [§2.2.4](./stdlib.md#_2-2-4-option-t)、[ランタイム §10.3.7](./runtime.md#_10-3-7-polymorphic-collection-methods)）。名前そのものにとってはどちらの個数も正しいので、個数が誤りになるのはレシーバに対してだけであり、メッセージは数だけでなくもう一方の読みを示す。そうでなければ、2行上の呼び出しとなぜ違うのかが読み手に分からない。

報告されなかった場合、呼び出しは与えられたレシーバの上で、**個数**が名指す読みへ lower されていた。`m.get-or("k")` はアンラップ側のヘルパへ届き、そのヘルパは `_tag` を持たない値をそのまま返すので、slot は Map 全体を受け取っていた。`opt.get-or("k", 0)` は Map 側のヘルパへ届き、そこでは持っていないキーで Option オブジェクトを索いてしまうため、`Some` に対しても fallback が答えになっていた。後者のほうが厄介である —— 型は正しく値だけが誤っているので、後続のどこもつまずかない。

`Option` か `Result` として読まれる**プログラム自身のユニオン**（[標準ライブラリ §2.2.3 の dispatch 規則](./stdlib.md#_2-2-3-list-t)）は、`.get-or` がそこで取るのと同じ1つの引数を取り、`.get` は引数を取らない。メッセージはユニオンの名前を示す：`type Pick = Some(Int) | None` 上の `pick.get-or(1, 2)` は `Method ".get-or" on "Pick" expects 1 argument(s) (default) but got 2 — ".get-or(key, default)" is the "Map" reading` であり、`pick.get(1)` は `Method ".get" on "Pick" takes no arguments and unwraps, but got 1 — ".get(key)" is the "Map" reading and ".get(index)" the "List" one` である。どちらとしても読まれないユニオンは `.get-or` も `.get` も持たず、[E0108](#e0108-undef-member) になる。

型が決定できないレシーバでは、**どちらの読みを意図したか**については何も報告しない：個数は読みを選ぶだけで、それが正しい読みかどうかは決めないからである。動的なレシーバに対する誤ったエラーは沈黙より悪い。ただし**どちらの読みにも収まらない**個数は、レシーバが決定できるかどうかに関わらず報告する — 引数を2つより多く取る読みは存在せず、lowering はちょうど2つしか読まないので、3つ目は何も言われずに捨てられてしまう。

**ルートのエントリ**は、何も渡せない唯一の適用である：`tile: () => …` へ落ちる —— `sub-routes` を持つ親は `tile: (_fill) => …` へ落ちるが、その唯一の引数は runtime の outlet fill（[ライフサイクル §7.3](./lifecycle.md#_7-3-エラー境界-タイル単位)）であってターゲットが読める引数ではない —— ため、`in=` を宣言したターゲットは `$1` が束縛されないまま残り、`check` も `build` も ok と言ったあとで mount が `_d_1 is not defined` で死んでいた。サブルートのエントリ — したがって `route-outlet` が描画するもの — も同じ規則である。どちらも [ルーティング §3.1.4](./routing.md#_3-1-4-a-route-target-takes-no-argument) にあり、この規則で何も失われない理由もそこにある：描画されているルートは `route` slot にあり、どの tile も引数無しで読める。

tile と effect とルートの形は、これまで報告されていなかったものである：`in=` の宣言する引数無しで呼ばれた tile は `$1` が束縛されないまま mount し `_d_1 is not defined` で死ぬ。入力無しで emit された effect は最初の dispatch で `Cannot destructure property … of 'input'` を投げる。そして `in=` を宣言していない tile に引数を*渡した*場合は、mount も描画も正常に通り、呼び出し側が渡したつもりの値だけが静かに捨てられる。ルートのエントリは、どこにも呼び出しが書かれていないまま最初の死に方に到達する：ターゲットを適用するのはエントリ自身であり、それが何も渡せないからである。

**`tile-test`** もターゲットを tile 本体と同じように適用する——lowering は `App._tilesById["<T>"]` を `given.in` に適用する（[テスト §8.4](./testing.md#_8-4-tile-snapshot-tests)）——ので、`given.in` はその適用の引数であり、書かれていれば 1 つ、無ければ 0 と数え、メッセージは tile の形のものである。無い場合、ターゲットは `undefined` に適用され、それを最初に読んだ時点で素の `TypeError: Cannot read properties of undefined` が投げられていた——テスト名も位置も code も無い、この帯が下の `t.format()` について指弾しているのと同じ形である。これを捕まえるものは無く、そのまま CLI に届いて素の 1 行として印字され、同じファイルの他のテストも結果ごと失われていた。逆に `in=` を宣言していないターゲットに書いた場合は捨てられ、テストはその値を一度も見ていない描画を主張していた。

個数はこの適用の半分でしかなく、もう半分——より静かな方——が型である：`show` は値が無い場合も型が違う場合も等しく空文字列として描画する（[標準ライブラリ §2.4](./stdlib.md#_2-4-builtin-functions)）ので、snapshot は「中身が空のラベル」と区別の付かないものと比較して*通ってしまう*。そこで `given.in` は、tile 呼び出しの引数とまったく同じように宣言された `in=` と照合し、同じ code で値自身の位置に報告する——型が合わなければ [E0201](#e0201-type-mismatch)、レコードのフィールドなら [E0214](#e0214-missing-record-field) / [E0215](#e0215-unknown-record-field)。組み込み tile を名指した `tile-test` は、どちらの問いより前に [E0105](#e0105-undef-tile) が退ける。

この個数は、`given` のすべてのセクションが読まれるまで数えない。そもそもレコードでない `given` は [E0713](#e0713-test-shape-invalid)、語彙に無いキーは [E0714](#e0714-test-section-unknown) であり、そういう名前の下に書かれた入力——`given = {slots: {}, input: "Ada"}`——は引数の欠落ではなくそちらの間違いである（セクション名を直した瞬間に消える位置で報告することになる）。lowering が実際に読む `in` は、`given` が他に何を綴り間違えていても書かれた引数なので、もう一方の向きはいずれにしても報告する：削除すべきテキストであるセクション自身の位置で。欠落の側は、位置を持たないのでテストの位置で要求する。

組み込み呼び出しも同じように数える。この個数が表すのは*呼び出し側が渡すべき*数であって、lowering が読む数とは限らない：`Decoder.Json(User)` は引数を、本文を照らし合わせる型として、その形とそれが持つすべての述語のために読み（[HTTP §6.1.4](./http.md#_6-1-4-decoder-型)）、JSON の構文より先を何も検査しない `"json"` センチネルへ落ちるのは、引数が型を名指さないときだけである。全体が型を綴る引数は型として解決されるので、その中の何も指さない名前は [E0117](#e0117-undef-type) になる。それ以外の引数——テキストリテラルや slot のような値、あるいは内側のどこかに値を持つ型——は型を名指さずにそのセンチネルへ落ち、その中で解決されるのは型を綴っている部分だけである（[E0117](#e0117-undef-type)）。それでも `Decoder.Json` が引数 1 つを要求し `Decoder.Text` / `Decoder.Bytes` / `Decoder.None` が 0 なのは、その型こそが decode を型安全にするものだからである（[HTTP §6.1.4](./http.md#_6-1-4-decoder-型)）——型を書き忘れた decoder は、書いてある decoder とソース上も出力上も区別が付かなかった。個数を強制する前は、組み込みの引数列は lowering がたまたま読むものでしかなかった：`Duration.s()` は `((0) * 1000)` へ落ち、空の duration で書かれた timer は即座に、そして永久に発火し、`Duration.s(1, 2, "x")` は末尾を黙って捨てていた。呼び出しにしているのは括弧ではなく、したがって数えられる理由も括弧ではない：括弧なしの `Duration.s` も同じ 0 引数の呼び出しであり同じ E0213 で、個数を強制した後もその timer に届いていた唯一の書き方がこれだった。

範囲を持つ組み込みは `fmt` だけである。シグネチャが `fmt(template, ...args)`（[標準ライブラリ §2.4.5](./stdlib.md#_2-4-5-文字列フォーマット)）なので要求できるのはテンプレートだけで、メッセージは最小個数を名指す — `expects at least 1 argument(s) but got 0`。`now` は 0 個ちょうどに縛られているが、それを破る呼び出しは書けない：名前ではなくキーワードであり、0 引数の呼び出しを parser 自身が組み立てるため、`now(1)` はここに届く前に、その `(` の位置で `now` が括弧を取らないことを告げる parse error になる（[言語 §1.2.2](./language.md#_1-2-2-予約語)）。

**メソッド**は、[標準ライブラリ §2.2](./stdlib.md#_2-2-コレクションメソッド) のシグネチャが挙げる引数を過不足なく取る：`t.format()`・`xs.push(1, "a")`・`xs.reverse(1)` は、いずれも呼び出しの位置で報告される。lowering はシグネチャにある引数だけを読むので、余分な引数は何も言われずに捨てられ、足りない引数は位置情報を持たない素の `TypeError` で `build` を殺していた。範囲を持つメソッドは `slice` だけで、`slice(start)` は末尾までを返す。そのメッセージは両方の個数を示す：`Method ".slice" expects 1 or 2 argument(s) but got 0`。引数を取るメソッドを括弧なしで書いたものは引数 0 個の呼び出しなので、`xs.push` も同じエラーになる。型を決定できないレシーバでは、呼び出しの個数が、そのメソッドを持つレシーバの取る最小と最大の外にあるときに報告される。括弧なしの名前はそこではフィールドかもしれないので、何も報告しない。それ自身が報告され型を持たないレシーバでは、そのエラーのほかに個数を報告しない：`math` という名前が無いところでの `math.abs(x)` は [E0103](#e0103-undef-ref-undef-slot) だけになる。`.copy` が取るのは置き換えるフィールドだけである：`p.copy(q)` のように値を渡したとき、またはフィールドを 1 つも渡さないとき、lowering はフィールドを何も読まず、元のままのレコードを返す。

`.get` は名前ごとに 1 つの個数で検査することができない。2つの読みが個数について食い違うからである：1 個という数は `Map` / `List` の読みのものなので、名前に対する個数で検査すれば、引数を取らないレシーバに対する `o.get()` に "expects 1 argument(s)" と告げ、`o.get(1)` を通してしまう。結果型も助けにならない — レシーバが取らない個数は何にも解決せず、したがって照合相手を持たないからである。

括弧なしで書いても `.get` はその呼び出しである。`o.get` が括弧を省けるのは `Option` / `Result` の読みが引数を取らないからであり、`Map` や `List` の上の括弧なしの `m.get` / `xs.get` はそのレシーバに対する 0 引数の `.get()` なので、同じ個数で検査し、同じメッセージで報告する：`Method ".get" on "Map" expects 1 argument (key) but got 0 — ".get" with no arguments is the "Option" / "Result" reading`。報告されなかった場合、これはアンラップ側のヘルパへ届き、そのヘルパは `_tag` を持たない値をそのまま返すので、`v := m.get` は `Option(Int)` の slot `v` に Map 全体を入れ、`xs.get` は List 全体を入れていた。`Option`、`Result`、およびそのどちらかとして読めるプログラムの union の上では、括弧なしの `.get` はこれまでどおりアンラップであり、型が決定できないレシーバでは上記のとおり何も報告しない。

**修正**：宣言どおりの個数を渡すか、宣言の側を変える。

### E0214 `missing-record-field`

record リテラルが、宣言型の要求するフィールドを欠いている。Kumiki の record に省略可能フィールドは無い — 欠けうるフィールドは `Option(T)` であり、それでも書く必要がある。例外は 2 つある。1 つは標準 effect の引数で、`Option(T)` のフィールドと [標準ライブラリ §2.6](./stdlib.md#_2-6-標準-effect) が既定値を与えるフィールドは省略してよい。それ以外のフィールドが欠ければこのコードである —— `emit toast({kind: "info"})` には `text` が無い。もう 1 つはテストの `given.slots` に書く `route` の seed で、これもフィールドを省略してよい: ハーネスが空 route で補完する（[テスト §8.2.5](./testing.md#_8-2-5-the-route-slot)）。

> `Record literal is missing field "<name>" of type <type>`
>
> `Record literal is missing field "<name>" of type <type> — an expected "route" is matched on every field, unlike a seed`
>
> `given.event is missing field "<field>", which reducer "<reducer>" binds as <bind> on <effect>.<outcome>`

欠けたフィールド 1 つにつき 1 件、リテラルの位置に報告する。2 つ目の形は、テストが書く `route` slot の期待値（`expect.slots` や `slots-equal`）である: ハーネスは `given.slots` の route の seed を空 route で補完するが、期待値は書いたとおりに比較するので、フィールドを欠いたレコードは決して一致しない（[テスト §8.2.5](./testing.md#_8-2-5-the-route-slot)）。

3 つ目の形は、effect の結果がトリガの reducer に渡すテストの `given.event` である。その reducer には結果が `.ok` では `value`、`.err` では `error` として、effect が emit されたときの入力が `key` として渡される（[テスト §8.1.1](./testing.md#_8-1-1-the-names-a-test-body-writes)）。トリガが名前で束縛する位置は reducer が読むので、モックの結果がその値を持つのと同じく、テストはそれを書く。`_` で束縛する位置は省いてよい。エラーは `given.event` のレコードの位置、テストが event を書かないときは `given` の位置に報告する。これが無ければ `on=persist.err($e, _)` は `$e` が未定義のまま走るので、error を書かなかったテストは、reducer が何も無いところから作るものを期待することで通ってしまう。

**修正**：フィールドを与えるか、型を変える。route の期待値ではすべてのフィールドを書く。`reducer-test` では、表明しないフィールドに `<any-id>` を書ける。effect の結果では、reducer が束縛する結果を書く: `given.event: {type: persist.err, error: "disk full"}`。

### E0215 `unknown-record-field`

record リテラル、または `.copy(f=v)` の record 更新が、宣言型に無いフィールドを名指している。あるいは effect の `map-request` が、その capability のリクエストに無いフィールドを書いている（[HTTP §6.6.1](./http.md#_6-6-1-request-fields)）。あるいは `map-request` の無い effect の `in=` が、`geo.read` の `timout` のように、必須のフィールドが無いリクエストのフィールドに綴りの近いものを宣言している。

> `Record type has no field "<name>"`
>
> `The <cap> request has no field "<name>" — did you mean "<field>"? (accepted: <fields>)`
>
> `The <cap> request has no field "<name>" (accepted: <fields>)`

record の 2 つの形はどちらも素のオブジェクト spread へ落ちるため、拒否しなければ、宣言されていないフィールドは「誰も読まないプロパティ」になり、値は静かに捨てられてしまう。リクエストは capability の組み込みハンドラに渡され、ハンドラは自分のフィールドだけを読むので、それ以外のフィールドも同じく捨てられてしまう：`http.get` の `headrs: {"X": "1"}` は決して送られない header になる。リクエストのメッセージはそのフィールドの位置に報告される。リクエストに近いフィールドがあればその名前を添え、無ければ上の最後の形になり、どちらでもリクエストのフィールドを列挙する。`indexed.read` のリクエストは、キーで読むものとクエリとでフィールドが違うので、キーを持つかどうかで名指される（`The indexed.read request with a key has no field "index"`）。

**修正**：フィールド名を直すか、型に宣言する。`map-request` では、メッセージが列挙するフィールドを使う：メソッドは capability が決め、`timeout` と `credentials` は `app.http` で設定する。ホスト provider が読むフィールドは、provider がリクエストを定めるカスタム capability に置く。

### E0216 `unknown-variant`

variant コンストラクタが、宣言された union 型に無いタグを名指している — `type Status = Idle | Busy` に対する `slot s : Status = Zork`。

> `Variant "<name>" is not a member of type "<type>"[: "<name>" in this union is a variant with no payload, …]`

タグは `{_tag: "Zork"}` へ落ち、どの `match` arm にも一致しない。UI は静かに何も描かず、runtime エラーも出ない。パターン側の同じ誤りが [E0209](#e0209-pat-unknown-variant) である。

どの union も宣言していないタグもここで報告される。宣言された型が、その位置が取るタグを名指すからである。宣言された型が判定しない位置や、宣言された型が union でなくタグを名指さない位置では、同じタグは [E0116](#e0116-undef-call-undef-variant-undef-qualifier) `undef-variant` になる。1 つのタグが両方で報告されることはない。

union の variant の 1 つがペイロードを持たず、書かれた variant を値に持つ型と同じ綴りである場合（`slot s : Status | Nothing = Idle`）、メッセージの末尾には [E0201](#e0201-type-mismatch) がその場合に付ける文が続く。

**修正**：宣言済みのタグを使うか、そのタグを union に加える。`kumiki fix` が最も近いタグを提案する。

### E0217 `int-literal-precision`

`Int` の位置に、安全な範囲（-9007199254740991 から 9007199254740991 まで、`Number.MIN_SAFE_INTEGER` から `Number.MAX_SAFE_INTEGER`）を外れるリテラルが与えられた。安全な範囲とは、JavaScript がすべての整数を正確に保持し、ほかのどの整数もその整数として読まれない範囲である。その外では、ほとんどのリテラルが AST に載る時点で丸められるため、そのまま実行すれば書かれた値とは違う値で動く。その外でも JavaScript が正確に保持するリテラル、たとえば 9007199254740992（2^53）には、保持されない隣の整数がある。9007199254740993 も 9007199254740992 と読まれるので、プログラムは両者を区別できず、そのリテラルに対する算術は丸められうる。

リテラルが `Int` の位置にあるのは、`Int` が宣言されている位置と、型を宣言するものが何もない位置 — `let` の値、演算子のオペランド、`->` のない `fn` の本体、レシーバ、型が宣言されていないリストの要素、型が何からも決まらない引数 — である。後者ではリテラルは書かれたとおりの型を持つからである（[§1.2](./language.md#_1-2-字句)）。小数点のないリテラルは `Int` であり、小数点のあるリテラルはどんな値を持っていても `Float` である。`Float` が宣言されている位置ではリテラルは `Float` であり、もともと近似値を持つものなので、この範囲には照らさない。それ以外の型が宣言されている位置では、その型がリテラルを判定する（[E0201](#e0201-type-mismatch)）。宣言された型が何も指していない位置では、その [E0117](#e0117-undef-type) だけが報告される。2 つ目の符号があっても変わらない。`- -9007199254740993` では、宣言された型が（宣言がなければそのことが）、外側の符号が反転するリテラル `-9007199254740993` を判定する。各リテラルは書かれた位置で 1 回だけ報告される。

> `Int literal <literal> is outside the safe range -9007199254740991 through 9007199254740991 and was rounded to <value>`
>
> `Int literal <literal> is outside the safe range -9007199254740991 through 9007199254740991: it is held exactly, but an integer next to it is not`

リテラルは書かれたとおりに示される。1 つ目のメッセージは丸められたリテラルのもので、丸められた先の値をすべての桁で示す。2 つ目は正確に保持されるリテラルのもので、それでも範囲の外にあることに変わりはない。

refinement の数値引数も、`Int` を表す位置では同じ範囲に照らして判定される。`Int` を基底とする `between` と `one-of` の数値引数すべてと、どの基底でも `len-eq` / `len-lt` / `len-gt` の文字数がそれにあたる（[§1.3.3](./language.md#_1-3-3-登録済み-refinement-述語)）。refinement が組み込まれる検査は、リテラルが読まれた数と比べるので、`Int where between(0, 9007199254740993)` は `v <= 9007199254740992` を判定することになる。リテラルは書かれた位置で報告される。generic の適用で `Int` になる基底も `Int` の基底である。`type R(T) = T where between(0, 9007199254740993)` は `R(Int)` に対してリテラルの位置で報告され、generic が `Int` の上に何度適用されても報告は 1 回で、`R(Float)` に対しては報告されない。`Float` を基底とする境界は `Float` であり、もともと近似値を持つものなので、`Float` の slot の値と同じく、この範囲には照らさない。[E0804](#e0804-refinement-args-invalid) が報告する refinement も、この範囲には照らさない。そのメッセージがリテラルを書かれたとおりに示す。

符号はリテラルの一部である（[§1.2](./language.md#_1-2-字句)）。そのため負のリテラルも、正のリテラルが判定されるすべての位置で同じ範囲に照らして判定され、`-` の位置で、符号付きで報告される。`-9007199254740993` は `-9007199254740992` に丸められたと報告され、`-9007199254740992` は正確に保持されると報告される。

小数点を付けて書かれたリテラルは、どの数として読まれても `Float` である（[§1.2](./language.md#_1-2-字句)）。`1.0` も、`1` と読まれる `0.99999999999999999` もそうである。そのため式の中で `Int` が求められる位置と、`Int` を基底とする境界では、精度ではなく型の誤りとして [E0201](#e0201-type-mismatch) を報告する。定義が式の外で整数をとる位置では、その位置のエラーになる：`retry=` の回数、duration、`property-test` の `count` ではパースエラー、`motion` の `duration` と `iteration` では [E0402](#e0402-motion-invalid-timing)、`len-lt` などの refinement がとる長さでは [E0804](#e0804-refinement-args-invalid) である。

**修正**：安全範囲内の値を使うか、その数値を `Text` として持つ。

### E0218 `for-over-non-list`

`for` が、型が決定していて `List` ではないものを反復している。`for` の反復対象はリストである（[タイル層の不変条件](./language.md#_1-7-2-不変条件) inv. 5）— `Map.keys`、`Set.to-list`、または別名・ジェネリクス・`nominal` をたどった型が `List` になる任意の式。それ以外はループが実行される場所で誤動作する：タイルの `for` は値に対して `.map` を呼び、reducer の `for` は `for … of` で値をたどるので、`Map`・`Set`・`Option`・レコードは投げ（タイルなら `.map is not a function`、reducer なら `object is not iterable`）、reducer の中の `Text` は 1 文字ずつたどられる。

> `"for" iterates a List, but this is <a Map|type> — iterate its .keys (or .values, which binds the value)`
>
> `"for" iterates a List, but this is <a Set|type> — iterate its .to-list`
>
> `"for" iterates a List, but this is <type> — iterate its .get-or([]), or match on <Some / None|Ok / Err>`
>
> `"for" iterates a List, but this is <type> — match on <Some / None|Ok / Err> to take out its value`
>
> `"for" iterates a List, but this is <type> — .split(sep) breaks it into a List(Text)`
>
> `"for" iterates a List, but this is <type>`

型はプログラムが書いたとおりに示されるので、別名はその名前で現れ（`Box` であって、それが表すものではない）、`Map` や `Set` と書かれた型は *a Map* / *a Set* と現れる。修正の案は別名が表すものから選ぶ：

| 対象 | 修正の案 |
|---|---|
| `Map(K, V)` | `.keys`、または `.values` |
| `Set(T)` | `.to-list` |
| `Option(List(T))`、`Result(List(T), E)` | `.get-or([])`、または `match` |
| それ以外の `Option` / `Result` | `match` |
| `Text` | `.split(sep)` |
| `Int`・`Float`・`Bool`・`Time`・`Bytes`・レコード・union・`Tuple` など | なし — メッセージは型を示すだけ |

`Map` は 2 つのリストを持ち、束縛するものが違う：`for k in m.keys` はキーを、`for v in m.values` は値を束縛する。メッセージが `.keys` を先に出すのは [§1.7.2](./language.md#_1-7-2-不変条件) inv. 5 が挙げている形がそれだからであり、`kumiki fix` もそちらを提案する — ループ本体がどちらを求めていたかは確認すること。`Map` と `Set` では、診断の `accessor` フィールドが `kumiki fix` の付け足すメンバー（`keys` / `to-list`）を示す。それ以外の対象はこのフィールドを持たない。`.get-or([])` は `None` や `Err` に対して何も反復しない。そこで別のことをするのは `match` の形である。

ループの両方の形 — タイルの中と reducer の `do=` ブロックの中 — で報告される。型が決定できない対象は報告しない：`->` を持たず本体の型も決まらない `fn` の結果、型を持たない reducer のペイロード、型引数、何も指さない型（[E0117](#e0117-undef-type)）。その位置ですでにエラーが報告された対象 — 引数の数が合わない呼び出し、何にも解決しない名前 — も報告しない：それは 1 つの誤りであり、報告は 1 度である。`idx(rws)` の綴り違いの引数のように、対象の内側のエラーは対象の型を決定したままにするので、E0218 はその隣に報告される。

**修正**：`Map` なら `m.keys`、`Set` なら `s.to-list` を反復する — `kumiki fix` が接尾辞を提案する。`Option` や `Result` は先に取り出す：`None` / `Err` で何も反復しないなら `xs.get-or([])`、そうでなければ `match xs with | Some(ys) -> for y in ys … | None -> …`。`Text` なら `t.split(sep)` を反復する。それ以外の型では、プログラムが意図したリスト — たとえばレコードのフィールド — を反復する。

### E0219 `bind-strict-prop`

`bind` が書き戻すコントロール — `input`・`textarea`・`select`・`slider`・`check`・`switch`・`radio`・`editable` — に、引数または props ブロックとして `strict` prop が書かれている。

> `"strict" is not a prop of <tile>: a value its refinement refuses is always refused, and error(field=…) shows why (see docs/spec/forms.md)`

[フォーム §5.1.2](./forms.md#_5-1-2-refinement-の扱い) の以前の版は、第 2 のモードとして `strict=false` を規定していた：refinement が拒否する値を受け取り、フォーム単位の `valid` フラグを false にする。これを実装したものはなく、そのフラグを読むものも言語のどこにもなかったので、この prop は `check` を通り、何もしなかった — フィールドを緩めるつもりでこれを書いた作者は、その兆候もないまま厳格な挙動を得ていた。現在の章のモードは 1 つである：refinement に拒否された bind は slot をそのままにし、フィールドは入力されたものを表示し続け、`error(field=…)` がそのメッセージを出す。

**修正**：prop を取り除き、値が受け取られなかった理由をユーザーに示すため `error(field=<slot>)` をコントロールの隣に置く。そのような値を slot に保持させたいなら、slot の型を緩めて reducer で検証する（[§5.6](./forms.md#_5-6-バリデーション戦略)）。

### E0220 `boundary-fallback-input`

tile が `error-boundary` に指定したフォールバックが、`PanicInfo` の当てはまらない `in=` を宣言しているか、`in=` をまったく宣言せずに body で `$1` を読んでいる。

> `Tile "<tile>" uses "<fallback>" as its error-boundary, which declares in=<type> — a fallback is applied to the panic, so it receives a PanicInfo as $1 and must declare in=PanicInfo`
>
> `Tile "<tile>" uses "<fallback>" as its error-boundary, which declares no in= but reads $1 — a fallback is applied to the panic, so it receives a PanicInfo as $1 and must declare in=PanicInfo`

フォールバックは panic に適用される（[ライフサイクル §7.3](./lifecycle.md#_7-3-エラー境界-タイル単位)）：codegen はフォールバックが何を宣言していても、その `$1` にランタイムが組み立てた `PanicInfo` を束縛する。したがって型は作者が選ぶものではない。`in=Text` を宣言したフォールバックでは、値がレコードであるのに `$1` が `Text` として検査されていた — `text("recovered: " + $1)` は `check` も `smoke` も通り、`recovered: [object Object]` を描画した。`in=` を宣言しないフォールバックは、読んでいる panic を名指すことができない：その `$1` は [E0103](#e0103-undef-ref-undef-slot) であり、そのヒント — `in=` を宣言せよ — に従うと最初の形に行き着いた。この E0103 は本エラーと並んで引き続き報告される。

これは [E0119](#e0119-route-bind-out-of-scope) が `$route` に適用するのと同じ理屈を `$1` に適用したものである：名前が何を保持するかは tile がどこで適用されるかで決まり、境界は tile を作者が書いたことのない値に適用する唯一の位置である。

`PanicInfo` は宣言された型に代入可能でなければならない — すべての `assignable` 呼び出しと同じく片側だけの条件である。この名前は常に標準ライブラリのものである：プログラムが独自の `PanicInfo` を宣言することはできない（[E0231](#e0231-reserved-type-name)）。具体的に受け入れられるのは、`PanicInfo` そのもの、その別名（`type Crash = PanicInfo`）、それに対する `nominal`、またはその 5 つのフィールドをちょうど宣言したレコード（[ライフサイクル §7.2.3](./lifecycle.md#_7-2-3-the-app-error-reducer)）である。`{message: Text}` のようなより狭いレコードは受け入れられない：レコード型は同じフィールド集合とのみ一致する。どの型も名指さない `in=` は [E0117](#e0117-undef-type) のみとなる。

`in=` を宣言せず `$1` も読まないフォールバックは報告されない。適用される値は読まれず、その tile は何も渡されずに描画される tile のままである —— route や `sub-routes` のターゲットはそうでなければならない（[E0213](#e0213-call-arity-mismatch)）ので、1 つの tile が両方を兼ねられる。

報告は tile ではなく句に付く：同じフォールバックを名指す 2 つの句は 2 つの報告になる。

**修正**：フォールバックに `in=PanicInfo` を宣言し、panic は `$1.message`、`$1.location` など [ライフサイクル §7.2.3](./lifecycle.md#_7-2-3-the-app-error-reducer) が定めるフィールドで読む。

### E0225 `radio-bind-without-value`

`radio` に `bind=` があり、`value=` がない。

> `radio(bind=…) has no value= — a bound radio writes its own value when it is chosen, so it needs one (see docs/spec/forms.md)`

bind した radio が選ばれたときに書き込むものは 1 つ — 自分の値である（[フォーム §5.1.1](./forms.md#_5-1-1-elements-that-support-bind)）。`value=` がなければ書くものがない。これを報告するものはほかにない：checker が radio の `value=` を bind 先の slot と照合するのは `value=` があるときだけであり、プログラムはコンパイルされ、マウントされ、クリックにも耐える。そのクリックがしたのは slot への `undefined` の書き込みで、refinement のない slot は型によらずそれを受け取る。すると slot がその値と等しいときに選択される radio は、`undefined` が `undefined` と等しいので選択状態で表示され、一方で slot に対するタイルの `match` はどの arm にも一致せず、それが描画していたブロックは何も言わずに消える。

警告ではなくエラーである：書くもののない radio は選ばれても何も主張せず、それを意図するプログラムはない。bind 先の型が読めるかどうかによらず報告する。

**修正**：radio にそれが表す値を与える — `radio(group="f", bind=filter, value=Active)` のように、slot が取りうる値ごとに radio を 1 つ置く。

### E0226 `input-bind-type`

`input`・`textarea`・`editable`・`slider` が自分の書き込めない型を bind している、または `input` がそのフィールド種別と組み合わせられない型を bind している（[フォーム §5.1.1](./forms.md#_5-1-1-elements-that-support-bind)）。

> `input(bind=…) with type="<kind>" cannot bind a value of type <T>: a <base> binds with type="…" / … (see docs/spec/forms.md)`
>
> `input(bind=…) cannot bind a value of type <T>: an input binds a Text, Int, Float or Time[ — bind its payload with ".get"] (see docs/spec/forms.md)`
>
> `<textarea|editable>(bind=…) cannot bind a value of type <T>: <a textarea|an editable> binds a Text[ — bind its payload with ".get"] (see docs/spec/forms.md)`
>
> `slider(bind=…) cannot bind a value of type <T>: a slider binds an Int or Float[ — bind its payload with ".get"] (see docs/spec/forms.md)`
>
> `slider(bind=…) writes its <min|step>= into an Int, and <min|step>= is a Float: give it an Int, or bind a Float (see docs/spec/forms.md)`

bind した `input` はテキストを bind 位置の基底型として読み、その基底型の値を表示し返すので、`Int` / `Float` / `Time` はテキストが往復できるフィールド種別とだけ組み合わせられる：`Int` / `Float` は `type="number"`、`Time` は `type="date"` か `type="datetime-local"`。それ以外のフィールド種別では、往復が何も言わずに壊れる。`type="time"`（あるいは `month`、`week`、`type` なし）のフィールドの `Time` にはミリ秒の数値が表示され、編集のたびに `Time.parse` がそれを拒否するので、フィールドは決して書き込めない。date フィールドの `Int` は、日付ピッカーが保持できない数値を表示する。`Text` は入力されたとおりに書き込まれるので、値が入力されたテキストそのものであるどのフィールドとも組み合わせられる — date フィールドの `Text` は `"2026-03-04"` を保持してそのまま表示する — ので、そのようなテキストを持たないフィールド（`type="checkbox"` など）でだけ報告される。

2 つ目の形は、bind した型が表にまったく現れない場合である：`Bool`（`check` に bind する）、レコード、あるいは丸ごと bind した `Option` / `Result`。以前はフィールドの文字列がそこに書き込まれていた — `Option(Int)` の slot が `"5"` を保持し、それに対するどの `match` もそれを読めなかった。ペイロードを通して bind する位置、`bind=limit.get` は `Int` であり、`Int` として読まれる。そのため、丸ごと bind した `Option` / `Result` と、そのどちらかとして読まれるプログラム自身の union（[標準ライブラリ §2.2.3 の dispatch 規則](./stdlib.md#_2-2-3-list-t)）には、メッセージに ` — bind its payload with ".get"` が付く：`type Pick = Some(Int) | None` を丸ごと bind したときも、`bind=pick.get` が同じように `Int` を bind するので付く。

bind した型は先にエイリアスを解くので、`type Qty = Int where positive` や `nominal Int` はここでは `Int` である。それと照合されるのはリテラルの `type=` だけである。式で書かれた `type=` はここでは分からないので、その隣では 2 つ目の形だけが適用される。型が読めない bind は報告しない（[E0103](#e0103-undef-ref-undef-slot) など、それ自身のコードが示す）。根がスロットでない bind も報告しない（[E0229](#e0229-bind-target-not-slot)）。bind 付きの `type="file"` は [E0205](#e0205-bind-on-file-input) である。

`textarea` と `editable` は入力されたテキストを、`slider` は動かした先の数を、slot が何を持つかによらず書き込む：`Int` に対する `editable(bind=n)` は `"41"` を入れてしまい、`n + 1` は `411` と表示されていた。したがって前の 2 つが bind するのは `Text`、`slider` が bind するのは `Int` か `Float` である。`slider` は `min` と、そこから `step` ごとの位置で止まるので、`Int` を bind した `slider` はその両方に `Int` を取る。`max` は範囲を決めるだけなので `Float` でもよい。

**修正**：コントロールが書き込む型の slot を bind するか、slot の型を書き込むコントロールを使う（入力する数なら `input(bind=age, type="number")`）。`input` には型と組み合わせられるフィールド種別を与える — `input(bind=age, type="number")`、`input(bind=due, type="date")` — か、フィールドが保持する型の slot を bind する。時刻だけなら `type="time"` のフィールドで `Text` として保持するか、`type="datetime-local"` のフィールドで `Time` を使う。`Option` / `Result`、またはそのどちらかとして読まれる union は、ペイロードを `.get` で bind する。

### E0227 `non-exhaustive-match`

値として使う `match` に、scrutinee の型のある値に対する arm がない（[言語 §1.9](./language.md#_1-9-式言語)）。値としての `match` はいずれかの arm の値に評価されるので、どの arm にも一致しない値があると、評価される値がなくなる。

> ``This match on "<T>" has no arm for <values>[, among others], and a match used as a value has to evaluate to one of its arms. Add the missing arms, or end with `_ -> …`[. The match that ends this match's last arm takes every arm written after it: put the inner match in parentheses: `(match … with …)`, for an arm after it to be this match's] ``

取りこぼした値はそれぞれ、それに一致するパターンとして、型が variant を宣言した順（`Some` より `None`、`Err` より `Ok` が先）に書かれる。ペイロードのない variant は `Blue`、ペイロードのある variant は `Some(_)`、tuple の要素の組み合わせは `(None, Green)` である。`_` は、variant を持たない型の要素のすべての値と、どの arm も当てはまらなくなった位置より後の要素を表す。`None` を受ける arm が 1 つもなければ `(None, _)` になる。メッセージが挙げる値は 8 個までで、それより多いときは一覧が `, among others` で終わる。variant パターンの bind はどのペイロードも受けるので `Some(v)` はすべての `Some` を覆い、入れ子になるパターンは tuple だけである。`Bool`・`Int`・`Text`・レコード・`List` には variant がなく、リテラルパターンもない（[言語 §1.9.1](./language.md#_1-9-1-禁止事項)）ので、これらを覆う arm は `_` か名前である。

網羅は、すべての arm のパターンが scrutinee に合っているときに判定する。合わない arm は [E0207](#e0207-pat-arity-mismatch)・[E0208](#e0208-pat-type-mismatch)・[E0209](#e0209-pat-unknown-variant) であり、それだけが報告される。scrutinee の型が決められない場合（たとえばチェッカーが props に型を付けない `$el`、計算したキーで読むレコード、`map-request` の `$1`）、ここでは何も報告せず、どの arm にも一致しない値は実行時に panic になる（[ライフサイクル §7.2.2](./lifecycle.md#_7-2-2-unexpected-errors-panic)）。そうした要素を 1 つ含む tuple も、ほかの要素では判定され、型のその位置は `?` と書かれる。`match (r[k], c) with | (_, Red) -> 1 | (_, Green) -> 2` は `Tuple(?, Color)` について `(_, Blue)` を報告する。チェッカーが挙げられる値は、ほかの値が決められない要素に左右されるときでも報告する。reducer 本体の `match` 文とタイル位置の `match` は値ではなく、その取りこぼしは [W0232](#w0232-partial-match-warning) である。

角括弧内の文は、最後の arm が、何にも閉じられていない `match` で終わるときに加わる（[言語 §1.9](./language.md#_1-9-式言語)）。その `match` はその後に書かれたすべての arm を取るので、末尾に足した `_ -> …` はこの `match` ではなくその `match` の arm になる。`match x with | Red -> match y with | Small -> 1 | other -> 3` は `Color` について `Green, Blue` を報告し、この文を加える。内側の `match` が決して到達しない arm も取るときは、その arm は [W0219](#w0219-unreachable-nested-arm-warning) にもなる。

**修正**：メッセージが挙げる値ごとに arm を足すか、ほかの arm が取りこぼす値すべてのために `match` を `_ -> …` で終える。メッセージがこの文を加えるときは、先に最後の arm を終える `match` を括弧に入れる。

### E0228 `undef-route-pattern`

`route.enter` / `route.leave` / `route.error` の reducer が、アプリが描画するルートではないパターンを指している（[ルーティング §3.4](./routing.md#_3-4-ルートライフサイクル)）。

> `Reducer "<name>" subscribes to route.<ev>("<pattern>"), but no route is declared at "<pattern>", so the subscription never fires: the argument is compared to the keys of app.routes and of every sub-routes map character for character. Declared routes: "<p>", …`
>
> `Reducer "<name>" subscribes to route.<ev>("<pattern>"), but "<pattern>" is a redirect (->>), which the router follows before any route is shown, so the subscription never fires. Declared routes: "<p>", …`

runtime はルートライフサイクルのイベントを、表示中のルートがマッチしたパターン — トップレベルのパターンと、その下でマッチしたサブルートのパターン — ごとに発火し、reducer の引数を書かれたとおりにそれらと比較する。したがって引数は `app.routes` か `sub-routes` マップの中で tile を描画するエントリ（`->>` ではなく `->`）のキーか、宣言の有無にかかわらずどのアプリもマッチしないパスに表示する `"/404"`（[ルーティング §3.1.3](./routing.md#_3-1-3-404-is-reserved)）でなければならず、それ以外は何も発火させない購読になる：`route.enter("/*")` が指すのは `"/*"` として宣言されたルートであり、すべてのルートではない。宣言済みの `"/b"` の隣の `route.enter("/bb")` はタイポである。宣言済みの `"/users/:id"` の隣の `route.enter("/users/:userId")` はキーの綴りが違う。`->>` リダイレクトのキーは、ルートが表示される前にルーターが辿るパスである。どれも決して走らない reducer にコンパイルされる — tile 名について [E0211](#e0211-undef-tile-in-selector) が報告するのと同じ、死んだ購読である。ルーターが行き着かない `sub-routes` のキーも、ここでは宣言済みのキーである：[W0218](#w0218-shadowed-sub-route-warning) がそのキーの位置で報告し、別のエントリが同じキーを宣言していなければ、それを購読する reducer を名指す。位置はパターンの文字列リテラルであり、メッセージは宣言済みのルートを宣言順（`app.routes` が先）に列挙する。`app` の無いプログラムには比較するルートが無い：それは [E0003](#e0003-missing-app) であり、この検査は何も言わない。

**修正**：reducer が対象とするルートのキーを、`app.routes` か `sub-routes` マップに書かれているとおりに書く。すべてのルートで走らせたいなら、トップレベルのパターンをそれぞれ購読するか、処理を行う場所で [`route` slot](./routing.md#_3-2-current-route-state) を読む。

### E0229 `bind-target-not-slot`

`bind=` のターゲットの根が、ターゲットを書いた位置で slot ではない（[フォーム §5.1](./forms.md#_5-1-個別入力の双方向束縛)）。

> `<tile>(bind=…) cannot write to "<name>": it is <what>, not a slot — a bind writes back to a slot or a path into one. <fix> (see docs/spec/forms.md)`
>
> `<tile>(bind=…) cannot write to the literal <v>: a literal is a value, not a slot — … (see docs/spec/forms.md)`
>
> `<tile>(bind=…) cannot write to this expression: it computes a value, not a slot — … (see docs/spec/forms.md)`
>
> `<tile>(bind=…) cannot write to "route": it is the route slot, which only navigation writes. Move it with link(to=…) or emit navigate(…) (see docs/spec/routing.md)`

コントロールは、ターゲットの根が指す slot へ、根より下のパスを通して書き戻す。`for` が束縛する名前、`match` のアームが束縛する名前、tile の入力 `$1` はローカルであり、その背後に slot はない。この検査がないと、lowering はコントロールの編集をライブの slot テーブルにローカルの名前で書き込み、誰も読まない独立した slot にしてしまう：フィールドはすべての編集を受け付けるが、行の元のリストも、呼び出し側が渡した slot も変わらない。リテラルやその他の式は場所を指さず、bind は捨てられる。根が slot でないことは、ほかのどの検査も報告しない — プログラムは check、build、マウントを通り、どの編集にも耐える。

`<what>` は checker が知っている根の正体である：`the variable of a for`、`this tile's input`（`in=` を宣言した tile の `$1`）、それ以外のローカル（`match` の束縛）には `a local name`。テキストリテラルは `the text literal "<v>"` と呼ばれる。`"<v>"` は同じテキストのテキストリテラルで、引用符・バックスラッシュ・制御文字はエスケープで書かれる（`"a\"b"`、`"\u{1}"`）。そのためプログラムに貼り戻すと同じテキストとして読まれる。[E0205](#e0205-bind-on-file-input) と [E0230](#e0230-error-field-not-path) もテキストリテラルを同じように引用する。`route` は slot だが、ランタイムが管理し（[ルーティング §3.2](./routing.md#_3-2-current-route-state)）、ナビゲーションだけが動かす。そのためメッセージはそれを route slot と呼び、編集を `link(to=…)` か `navigate` へ向ける。slot と同名のローカルは、どの読み出しでもそうであるように slot を隠すので、`for title in titles input(bind=title)` は slot `title` があっても報告される。検査されるコントロールは bind から書き戻すもの、つまり `input`、`textarea`、`select`、`slider`、`check`、`switch`、`radio`、`editable` である。

ほかのコードが報告する根は重ねて報告しない：何にも解決されない名前は [E0103](#e0103-undef-ref-undef-slot)、`fn` は [E0127](#e0127-fn-as-value) であり、`input(type="file")` はそもそも bind を受け取らないので、ターゲットが何を指していても [E0205](#e0205-bind-on-file-input) になる。呼び出しとして書いたステップはその呼び出しで [E0602](#e0602-unassignable-member) になり、根はここで引き続き検査される。

```kumiki invalid
type Todo = {text: Text}
slot todos : List(Todo) = [{text: "milk"}]
tile Rows = column(for t in todos input(bind=t.text))
```

**修正**：slot そのもの、またはその中へのパスを bind する。slot の名前を綴ったテキストリテラルは、その slot を引用符付きで書いたものである：`bind=title` と書く。その名前のローカルが slot を隠している位置では、引用符を外した名前はそのローカルを指すので、メッセージは一般的な修正を示す。1 行を編集するには、slot を通して bind する — `Map` のエントリはそのキーで（`Map(Text, Todo)` に対する `for k in todos.keys input(bind=todos[k].text)`）、`List` の要素はページが保持するインデックスで（`input(bind=todos[i].text)`）— か、行を `value=` で表示し、props にキーを持たせ、行のイベントに対する reducer でリストを更新する（[フォーム §5.1](./forms.md#_5-1-個別入力の双方向束縛)）：

```kumiki fragment
type Todo = {text: Text}
slot todos : Map(Text, Todo) = {"a": {text: "milk"}}
tile TodoText in=Text = input(value=todos[$1].text) {todoId: $1}
tile Rows = column(for k in todos.keys TodoText(k) {key: k})
reducer editTodo on=ui.input(TodoText) do= todos[$el.todoId].text := $event.value
```

呼び出し側が選ぶ slot を編集する tile も同じである：キーを入力として受け取り、reducer がそのキーで slot に書き込むか、tile が slot をその名前で bind する。

### E0230 `error-field-not-path`

`error` tile が slot も、slot の中へのパスも指していない（[フォーム §5.7.1](./forms.md#_5-7-1-refinement-violation-of-an-individual-field)）。

> `error(field=…) cannot show the failure of <what>: <why>. field= names a slot, or a path into one[ — write the slot's name without quotes: error(field=<slot>)] (see docs/spec/forms.md)`
>
> `error() names no field, so it has no failure to show: field= names a slot, or a path into one (see docs/spec/forms.md)`
>
> `error() {field: …} is not read in a tile-test's expect, which compares named arguments only — write error(field=…) (see docs/spec/forms.md)`
>
> `error(field=…) cannot step through ".<member>": it is a member of "<T>", not a field. A path's steps are fields, ".get", and indices (see docs/spec/forms.md)`
>
> `error(field=…) cannot step through ".<name>": "<T>" has no fields. A path's steps are fields, ".get", and indices (see docs/spec/forms.md)`
>
> `error(field=…) cannot step through ".<method>()": a call is not a step of a path. A path's steps are fields, ".get", and indices (see docs/spec/forms.md)` — 呼び出しに引数があるときは `".<method>(…)"`
>
> `error(field=…) cannot step through an index into "<T>": a path's index names a List element or a Map entry (see docs/spec/forms.md)`

この tile が描画するのは、ある場所の失敗である：field の根が指す slot の、field のステップが辿るパスかそれより下の失敗。1 つ目の形は、根が slot でないもの — リテラル、ローカルな名前（`for` の変数、tile の `$1`）、型が失敗しうる refinement を持たない `route` slot、値を計算する式、あるいは名前付き引数が tile として持つ `for` や `when`。2 つ目は `field=` をまったく持たない `error()` である。`{…}` ブロックに書かれた `field` は同じ prop であり、`field=` と同じように読まれ、判定される。ただし tile-test の `expect` では違う：expected ツリーは名前付き引数だけを比較するので（[テスト §8.4](./testing.md#_8-4-tile-snapshot-tests)）、そのブロックの `field` は読まれず、3 つ目の形になる。残りは、パスのステップでないステップである：値を導出するメンバー（`.length`、あるいは `Map` の `.keys`）、union へのメンバーのステップ（`Option` / `Result` として読まれる union への `.get` を除く。[フォーム §5.7.1](./forms.md#_5-7-1-refinement-violation-of-an-individual-field)）、呼び出し、キーがフィールドの 1 つを名指すレコードや `File` へのインデックス、計算された `Text` によるレコードへのインデックス。いずれも失敗がありうる場所を指さないので、slot が何を保持していても tile はメッセージを決して描画できない。slot の名前を綴ったテキストリテラルには修正案が付く。意図したのはおそらくその slot だからである。ただし、その場所で同じ名前のローカルが slot を隠しているときは付かない。報告するのは、場所を指さない最初のステップだけである。

field が持ちうるほかのコードは E0230 として重ねて報告しない：何にも解決しない名前は [E0103](#e0103-undef-ref-undef-slot)、呼び出さずに名指した `fn` は [E0127](#e0127-fn-as-value)、フィールドのステップや `Text` のリテラルのキーが指す、レコードや `File` にないフィールドや、ユニオンか `Tuple` へのフィールドのステップは [E0108](#e0108-undef-member)、取る引数なしで名指したメンバーは、`Map` や `List` の `.get` も含めて [E0213](#e0213-call-arity-mismatch)、`Int` でない `List` のインデックスや型の違う `Map` のキーは [E0201](#e0201-type-mismatch)、`Set` へのインデックスは [E0232](#e0232-index-into-set)、スカラー・`Option`・`Result`・`Tuple`・union へのインデックスや、`Text` でないキーによるレコードへのインデックス、`Text` のリテラル以外のキーによる `File` へのインデックスは [E0238](#e0238-unindexable-read)、どの `fn` も定義しない名前の呼び出し（値として書かれた tile、`error(field=text("form"))` など）は [E0116](#e0116-undef-call)、型が何も指さない slot へのステップは [E0117](#e0117-undef-type) である。

**修正**：slot か、メッセージをここに出したいそのフィールドを指す — `form` のどこかの失敗なら `error(field=form)`、email の失敗だけなら `error(field=form.email)`。要素はそのインデックスかキーで指す：`error(field=rows[0].email)`、slot `i` が指す要素なら `error(field=rows[i].email)`。

### E0232 `index-into-set`

型が `Set` だと分かるレシーバから、インデックスで読んでいる — どう到達したかは問わない：直接の宣言、エイリアスや `nominal`、フィールド・`List` の要素・`Map` の値・`.get`、`s.add(x)` のように Set を返す呼び出し。

> `Cannot read through an index into "<T>": a Set has members, not places — use .has`

メッセージは、E0602 と同じく、レシーバの型をプログラムが書いたとおりに示す：`type Tags = Set(Text)` のもとで `Tags` と宣言した slot なら `"Tags"` である。報告する位置はインデックスのキーなので、`sets[0][1]` では Set へのステップの `1` を指す。

インデックスは場所 — `Map` のエントリ、`List` の位置 — を指す（[言語 §1.6.3](./language.md#_1-6-3-lvalue-の意味論)）が、Set にあるのは所属だけで場所は無いので、`tags[x]` には答える値が無い。これは `:=` の左辺で [E0602](#e0602-unassignable-member) が拒否するステップを、読み取りが踏んだものである。Set がある値について言えるのはそれを含むかどうかであり、それを尋ねる読み取りが `tags.has(x)` である。場所を持たないほかのレシーバへのインデックスでの読み取りは [E0238](#e0238-unindexable-read) である。例外は、`Text` のリテラルのキーで読むレコードと `File`（キーが指すフィールド。どのフィールドも指さなければ [E0108](#e0108-undef-member)）と、計算された `Text` のキーで読むレコード（型の無い値）である。

この読み取りには型が無いので、1 つの誤りは 1 度だけ報告される：型を期待する位置 — `n := tags[x]`、`if tags[x] then …`、`->` と照合される `fn` の本体 — も、その後に続くステップ（`tags[x].foo` など）も、その隣に何も足さない。`bind=` の対象は、値を書き込む前にその位置の値を表示するので、`input(bind=tags[x])` や `check(bind=tags[x])` もこのコードになる。`error` tile の field も同じである：`error(field=tags[x])` はまず値として読まれ、そのステップは [E0230](#e0230-error-field-not-path) ではなく E0232 になる。型が決定できないレシーバ — 計算したキーで読むレコード `r[k]` など — は報告しない。

**修正**：所属を尋ねる — `tags.has(x)` は `Bool` である。`check` でそれを表示するなら `value=tags.has(x)` を与え、そのクリックで動く reducer が `tags := tags.toggle(x)` を書く（[標準ライブラリ §2.2.2](./stdlib.md#_2-2-2-set-t)）。キーの下に値を保持したいなら、代わりに `Map(K, V)` を宣言する。`error(field=…)` では、Set の失敗を出すために Set の slot そのものを指す：`error(field=tags)`。

### E0238 `unindexable-read`

型が分かっていて、`Map`・`List`・`Set`・レコードのいずれでもないレシーバから、インデックスで読んでいる：スカラー（`Int`・`Float`・`Text`・`Bool` など）・`Text` のリテラル以外のキーで読む `File`・`Option`・`Result`・`Tuple`・union。どう到達したかは問わない — 直接の宣言、エイリアスや `nominal`、フィールド・`List` の要素・`Map` の値・`.get`。

> `Cannot read through an index into "<T>": an index names a place only in a Map or a List`

または、`Text` でないキーでレコードを読んでいる。例えば `cfg[0]`、`cfg[true]`、`Int` の `n` による `cfg[n]` である：

> `Cannot read through an index into "<T>": a key names a field of a record by its Text, but this key is <K>`

メッセージは、E0602 や E0232 と同じく、レシーバの型をプログラムが書いたとおりに示す：`type Count = Int` のもとで `Count` と宣言した slot なら `"Count"` である。`<K>` はキーの型で、これもプログラムが書いたとおりに示す。報告する位置はインデックスのキーなので、`List(Int)` に対する `xs[0][1]` では `Int` へのステップの `1` を指す。

インデックスは場所 — `Map` のエントリ、`List` の位置 — を指す（[言語 §1.6.3](./language.md#_1-6-3-lvalue-の意味論)）が、これらのどれにも場所は無いので、`n[0]` には答える値が無い。これは `:=` の左辺で [E0602](#e0602-unassignable-member) が拒否するステップを読み取りが踏んだものであり、Set について E0232 が言うことと同じである。この検査が無いと、読み取りは型の無いまま `check` を通った。スカラー・`Option`・`Result`・union では、実行されると、プログラムが持ったことのない Map についてのメッセージで panic していた：`Text` に対する `text(word[0])` は `Key 0 is not in the Map` で描画を止めた。`Tuple` では型の無いまま動いていた：実行時の Tuple は `List` なので `p[0]` は最初のメンバーを読んだ。いまはこれも拒否される。レコードと `File` を `Text` のリテラルのキーで読めば、キーが指すフィールドであり、どのフィールドも指さなければ [E0108](#e0108-undef-member) になる。レコードを計算された `Text` のキーで読めば型の無い値である（[言語 §1.6.3](./language.md#_1-6-3-lvalue-の意味論)）。

この読み取りには型が無いので、1 つの誤りは 1 度だけ報告される：型を期待する位置 — `t := n[0]`、`if o[0] then …`、`(n[0] + 1).show` の `+` のオペランド、`->` と照合される `fn` の本体 — も、その後に続くステップ（`n[0].foo` など）も、その隣に何も足さない。`bind=` の対象は、値を書き込む前にその位置の値を表示するので、`input(bind=n[0])` も E0602 ではなくこのコードになる。`error` tile の field も同じである：`Tuple` に対する `error(field=pair[0])` はまず値として読まれ、そのステップは [E0230](#e0230-error-field-not-path) ではなく E0238 になる。型が決定できないレシーバ — 書かれた位置で [E0117](#e0117-undef-type) になる、何にも解決しない型名や、計算したキーで読むレコード `r[k]` — は報告せず、型が決定できないキーでのレコードの読み取りも報告しない。そうした読み取りは実行されるので、キーの位置に何も持たない値へのインデックスは、届いた値を示すメッセージで panic する：`Text` のようにオブジェクトでない値なら `Index 0 reaches no List or Map, but "abc"`、オブジェクトなら `Key "zz" is not in {"a":1}` である。実行時には `Map`・レコード・variant はどれもオブジェクトなので、キーにエントリの無い `Map` もこのメッセージになる（[ライフサイクル §7.2.2](./lifecycle.md#_7-2-2-unexpected-errors-panic)）。`Tuple` は `List` と同じように読まれる。

**修正**：インデックスで答えさせたかったものを、別の方法でレシーバから読む：`Option` / `Result` のペイロードはメンバー `.get-or(d)`・`.map(…)` か `match` で、`Text` の一部はメンバー `.slice(start, end)` や `.split(sep)` で、レコードや `File` のフィールドはフィールドのステップ（`cfg.label`、`f.name`）で、`Tuple` のメンバーや variant のペイロードはそれを分解する `match`（`match p with | (a, b) -> …`）で読む。キーの下に値を保持したいなら `Map(K, V)` を、位置に保持したいなら `List(T)` を宣言する。

### E0233 `policy-key-type`

`policy=latest-per-key(<key>)` の key が、key が値を `==` のとおりに区別しない型を持つ（[言語 §1.5.2](./language.md#_1-5-2-意味)）。

> `A latest-per-key key of type <T> is not keyed by its value: it is a Float, and NaN is one key though NaN == NaN is false (see docs/spec/language.md)`
>
> `A latest-per-key key of type <T> is not keyed by its value: it holds a Float, and inside it NaN, Infinity and -Infinity are one key (see docs/spec/language.md)`
>
> `A latest-per-key key of type <T> is not keyed by its value: it holds a File, and two Files with the same name, size and type are one key, while == holds only of a File and itself (see docs/spec/language.md)`
>

> `A latest-per-key key of type <T> is not keyed by its value: it is a Decoder, and a key keeps none of the check a Decoder.Json(T) runs (see docs/spec/language.md)`

dispatcher は各リクエストをその key で実行し、同じ key で別のリクエストが始まると実行中のリクエストを中断する（[HTTP §6.4](./http.md#_6-4-cancellation)）。key は Map の key が格納されるのと同じ書き方で書かれ（[標準ライブラリ §2.2.2](./stdlib.md#_2-2-2-set-t)）、その書き方では 2 つの型を除いて、2 つの key が 1 つの key になるのはそれらが `==` であるときに限られる — ただし宣言された型が何であれ、有限でない数は例外である。`==` が異なるとする 2 つの値を 1 つの key にする key は、プログラムからは見えない理由でリクエストを中断する：

- `Float`：`NaN` は 1 つの key だが `NaN == NaN` は `false` である。また、レコード・タプル・`List`・`Map` の値・バリアントの中では `NaN`、`Infinity`、`-Infinity` がすべて 1 つの key になる
- `File`：名前・サイズ・型が同じ 2 つの File は 1 つの key になるが、`==` は File とそれ自身の間でしか成り立たない

`Decoder` も報告する：`==` を持たず、その key は `Decoder.Json(T)` であるチェックを何も保たない。

メッセージは、key の型がそのいずれかであれば `it is`、エイリアス・ジェネリクス・`nominal` を通して、レコードのフィールド・バリアントのペイロード・コンテナの要素・`Map` の値にそのいずれかを持つ場合は `it holds` と言う：`$1` で key にした `type Spot = {lat: Float, lng: Float}` は報告され、`List(Float)` も、`type Box(A) = {v: A}` に対する `Box(Box(Float))` も報告される。`Map` 自身の key と `Set` の要素も同じ書き方で格納されるので、その `==` は key と一致し、`Map(Float, Text)` も `Set(Float)` も報告しない。key はほかの式と同じく型付けされるので、`type Pt = Pt(Float) | Origin` のもとでの `Pt($1.lat)` は Float を持つ `Pt`、`$1.lat.abs` は Float であり、どちらも報告される（[言語 §1.3.1](./language.md#_1-3-1-構文)、[標準ライブラリ §2.2.7](./stdlib.md#_2-2-7-int-float)）。2 つ以上のユニオンが宣言するタグのバリアントは、そのバリアントだけからなるユニオンの値なので、`type Mark = Hit(Float) | Miss` と `type Shot = Hit(Float) | Wide` のもとでの `Hit($1.lat)` は Float を持つ `Hit(Float)` であり、これも報告される。`{}` からの `fold` の結果のように型を検査器が決められない key は報告せず、`Int` も報告しない。ただし `Int` も有限でない数（`n % 0`、あふれた `*`、有限でない Float の `.round`）を持つことがあり、そのときは Float と同じく key になる。

**修正**：別の型の値を key にする — リクエストを識別する入力のフィールド（`latest-per-key($1.id)`）、Float の `.show`、File の `{name: $1.name, size: $1.size}`、あるいはそのようなフィールドのレコード（`latest-per-key({user: $1.user, page: $1.page})`）。

### E0235 `null-value`

式の位置に `null` が書かれている。`null` は予約語（[言語 §1.2.2](./language.md#_1-2-2-予約語)）であって値ではない。Kumiki に null は無い（[§1.9.1](./language.md#_1-9-1-禁止事項)）。値が無いことがある値は `Option(T)` であり、値の無さは `None` で表す。

> `` `null` is not a value — Kumiki has no null. Where a value may be absent, declare Option(T) and write None for no value, Some(x) for one ``

パーサは式の位置ならどこでも `null` を読み、チェッカがその位置で修正方法とともに報告できるようにする：slot の初期値、レコードリテラルのフィールド、リストの要素、Map のキーや値、引数、オペランド（`x == null`）、分岐、reducer の書き込み、テストの `given` や `expect`。報告は `null` の位置に 1 つだけ出る。式は型を持たないので、それが置かれた位置が独自の不一致を報告することはない。それ自体で不一致になる周囲の式は、その欠けた型を `?` と表示する：レコード型に対する `{"a": null}` は E0201 `Expected {a: Option(Int)} but got Map(Text, ?)` になる。`{null: 1}` は Map なので（[言語 §1.9](./language.md#_1-9-式言語)）、このエラーはそのキーで報告される。

このコードにならない場所が 2 つある。レコードのフィールド名の位置 — `{null = 1}`、`{a, null}`、`{a: 1, null: 2}` — では、`true` と同じく `null` の位置で構文エラーになる。値ビルトインでないビルトインの位置引数（`column(null)`）では [E0128](#e0128-value-as-child) になり、値の中身は検査されない。

**修正**：型を `Option(T)` と宣言し、値が無いところには `None`、あるところには `Some(x)` を書く — `slot picked : Option(TodoId) = None`。値があるかどうかは `== null` ではなく、`.is-none` / `.is-some`、`.get-or(d)`、あるいは `match` で問う。

### E0236 `tile-as-content`

値 builtin の内容に tile が書かれている。値 builtin は値を内容として表示する（[言語 §1.7.1](./language.md#_1-7-1-構文)）—— `text`・`heading`・`markdown`・`code` は最初の位置引数から、`link`・`label`・`editable` はそれか `text=` から、`image` は `src=` から、`icon` は `name=` から読み、これらの名前付き引数はそれぞれ同じ名前の `{…}` の項目としても書け、両方を書いたときに読まれるのはその項目である（[E0129](#e0129-unrendered-arg)）—— ので、そこに書いた tile は決して描画されない：`text(when(c, column(…)))` は何も表示しない。逆向き、tile の位置にある値は [E0128](#e0128-value-as-child) である。ユーザー tile の入力やほかの名前付き引数にある `when` / `for` は、そこに挙げる例外を除いて [E0201](#e0201-type-mismatch) である。

> ``A tile is not a value: <builtin> shows a value as its content, so this tile is never rendered. Write the tile as a child of a container — `column(when(c, …))` — or show a value — `<content>` ``

`<content>` は、builtin が内容を読む位置に値を書いた形である：`text(x.show)`、内容を名前付き引数で書いた場合は `image(src=x.show)` / `label(text=x.show)`、`{…}` ブロックに書いた場合は `link {text: x.show}`。

そこにある tile とは次のいずれかである：

- `when` か `for`。これらは `tile-expr` にしかない。
- builtin の呼び出し（`text(column(…))`）か、プログラムが定義する tile の呼び出し（`text(Card({label: "a"}))`、`text(lower())`）、またはプログラムが定義する tile の名前（`text(Header)`）。
- 値の `if` / `match` の腕にある tile —— `text(if c then Header else "b")`。その腕が選ばれたときの内容はそれである。tile の腕はそれぞれ報告する。
- `let … in` の本体にある tile —— `text(let x = 1 in Header)`。内容はそれである。

見るのは内容そのものと、値の `if` / `match` の腕、`let … in` の本体だけである。式のさらに内側にある tile（`text(Header + "!")`）は、その式の一部として検査する。

内容は式として読まれるので、名前は、tile がその名前を持つところでも、まずそれが名指す値である：slot、`let` やループ変数、`match` の束縛、`fn`（`fn label` がある場合の `heading(label(x))`）は値であり、union がタグとして持つ大文字の名前も、標準ライブラリのもの（`HttpBody` の `Empty`）を含めて値である。呼び出しが値になるのは、その名前の `fn` があるところだけである：`slot code` があっても `text(code("x"))` は builtin の呼び出しである。呼び出しを書かない builtin の名前（`text(code)`）は何も呼ばず、未定義の名前（[E0103](#e0103-undef-ref-undef-slot)）である。ループの後で読んだ、tile と同じ名前のループ変数（`column(for lower in xs text("a"), text(lower))`）も同じで、その E0103 はループが終わったことを告げる。腕が値である値の `if` / `match`（`text(match m with | A -> "a" | B -> "b")`）は値である。

tile はそれぞれ書かれた位置で報告し、内容のそれ以外 —— tile 自身の引数、`if` の条件、もう一方の腕 —— は検査しない：内容は丸ごと、コンテナの中へ、あるいは値と入れ替えて移すものであり、その中の診断は移したときに出る。

**修正**：tile をコンテナの子として書く —— `column(when(c, column(…)))`、`column(Header)`、`column(if c then Header else text("b"))` —— か、builtin で値を表示する —— `text(x.show)`。

### E0237 `tile-depth`

tile の木が、その中のユーザー tile を展開すると 256 段より深く入れ子になる（[§1.2.3](./language.md#_1-2-3-設計判断)）。コード生成はユーザー tile の呼び出しをすべてインライン展開するので、互いを呼ぶ tile の深さは足し合わされ、一度に一つの定義しか見ないパーサはその和を何も制限しない。次の定義を呼ぶ定義の連鎖は、どの定義も深くないのに、JavaScript エンジンが読み込めないモジュール（V8 はパース中にスタックを使い切る）に達し、さらに長ければコード生成そのものを溢れさせる。上限はパーサ自身のもので、それをモジュールの元になる木に掛ける。

> `Tile "<root>" nests <depth> levels deep once the tiles in it are inlined, past the limit of 256; it goes over where "<from>" expands into "<to>"`
>
> `The expected tree of tile-test "<test>" nests <depth> levels deep once the tiles in it are inlined, past the limit of 256; it goes over where <from> expands into "<to>"`

段の数え方は [§1.2.3](./language.md#_1-2-3-設計判断) のとおりである。tile 自身の本体は、パーサが一つの定義に上限を掛けるときと同じに数え、その中の式も含める。ユーザー tile の本体はその呼び出しの下にぶら下がり、コード生成がそのまわりに置く包みごとにさらに 1 段下がる：呼び出しが引数を渡すときに 1 段、呼び出しにキーが付くときに 1 段——自分で書いた `{key: …}` によっても、それを描画する `for` によっても（間に `when` / `if` / `match` があっても）キーは付く。下りていく途中に、コンテナでの場所を key とする子（[§10.3.10](./runtime.md#_10-3-10-安定タイル-identity)）があれば、その子ごとにさらに 1 段下がる。`error-boundary` はさらに 1 段で、フォールバックの本体は tile 自身の本体と並んでその下にある。`tile T0 = column(T1)`、`tile T1 = column(T2)`、… という連鎖は 1 リンクあたり 2 段、末尾の `text("leaf")` が 3 段なので、127 リンクまでは収まり、128 番目のリンクで上限を超える。引数を渡すキー付きの呼び出しの連鎖（`tile T0 = T1(0) {key: "k"}`、…）は 1 リンクあたり 3 段、`for` が描画し引数を渡す呼び出しの連鎖（`tile T0 = for x in xs T1(x)`、…）は 4 段である。コード生成が何も描画しない位置——値の位置、あるいは位置引数を描画しない builtin の位置引数（[E0005](#e0005-tile-cycle) のとおり）——に書かれた tile は木に無く、段を足さない。

深さを持つどの tile も展開しない tile——ルートの対象、あるいはどこからも名指されない tile——ごとに 1 件報告する。その木を浅くすれば、その中のどの木も浅くなるからである。ループに届く tile には深さが無く、[E0005](#e0005-tile-cycle) に任せる。その下にある深い木はそれ自体として報告される。`tile-test` の期待する木も、テストをコンパイルする場所で同じように展開されるので、同じ上限を掛けてテストについて報告する（2 つ目のメッセージ）。ただしその木が展開する tile がループに届くか、それ自体で上限を超えるときは、その tile の報告に任せる。位置は木が上限を超える箇所である：`<root>`（あるいは期待する木）から最も深い経路をたどって下り、対象の本体が 256 段目より下へ届く、`<from>` の中の呼び出し（または `error-boundary` 節）。2 つ目のメッセージの `<from>` は、期待する木そのものなら `the expected tree`、そこへ展開された tile なら `"<tile>"` である。

**修正**：木を浅くする。定義の連鎖で 1 段ずつ書き下している繰り返しはコレクションに対する `for` に、描き分けは `when` / `match` に属し、いずれも描画する要素や分岐がいくつあっても同じ数段で済む。木の一部を別の tile に移しても助けにならない：呼び出された場所へ再びインライン展開される。

### W0213 `handler-on-inert-tile` (warning)

ハンドラ prop が、そのレンダラが決して読まないタイルに書かれている — `row(text("card"), onClick=open)`、`card(...) {onChange: r}` など — か、そのイベントが要素に決して届かないタイルに書かれている（`check(onFocus=r)`、後述）。対応する DOM イベントを持つタイルだけが配線する：`onClick` は `button` / `check` / `radio` / `switch`、`onChange` は input 系、`onInput` は input 系と `editable`、`onSubmit` は `form`、`onClose` はオーバーレイ系。それ以外はハンドラを痕跡なく捨てるので、その reducer は死んだコードになる。

> `"<handler>" on <tile>() is dropped — <tile> does not fire it. Put it on <tiles>, or subscribe with a reducer's on=ui.<event>(<Tile>)`

タイルの要素がハンドラのイベントを発火するのに、そのレンダラがハンドラを呼ばない場合、理由は [W0212](#w0212-ui-event-tile-mismatch-warning) がその kind について述べる節であり、同じ記録から読む。どの要素も `click` を発火するので `onClick` では上の一覧に無いすべてのタイルが、`onInput` では `slider` / `check` / `radio` / `switch` / `select` がこれに当たる:

> `"onClick" on link() is dropped — a link fires "click", and its renderer listens for it only to navigate, never calling onClick. Put it on button / check / radio / switch, or subscribe with a reducer's on=ui.<event>(<Tile>)`
>
> `"onClick" on row() is dropped — a row fires "click", and its renderer never calls onClick. Put it on button / check / radio / switch, or subscribe with a reducer's on=ui.<event>(<Tile>)`

`onFocus` / `onBlur` はタイルが描画した要素にそのまま付くが、`check` / `radio` / `switch` / `details` ではその要素は focus を受ける要素を包むものである：control の `<input>` を包む `<label>`、`<summary>` を包む `<details>`。どちらのイベントも包む要素へはバブルしないので、ハンドラは決して実行されない。理由は W0212 が同じ kind への `ui.focus` / `ui.blur` について述べる節であり、同じ記録から読む（そちらの `key` / `focus` / `blur` についての注記を参照）。移す先として名指すタイルは、その `focus` / `blur` 行に載るものである。同じタイルへの購読は W0212 になるので、勧める購読は自身が focus を受けるタイルへのものである:

> `"onFocus" on check() is dropped — the runtime listens for "focus" on a check's <label>, and the "focus" its <input> fires does not bubble to the <label>. Put it on button / editable / input / link / scroll / select / slider / textarea / video, or subscribe with a reducer's on=ui.focus(<Tile>) on a tile that takes focus itself`
>
> `"onBlur" on details() is dropped — the runtime listens for "blur" on a details's <details>, and the "blur" its <summary> fires does not bubble to the <details>. Put it on button / editable / input / link / scroll / select / slider / textarea / video, or subscribe with a reducer's on=ui.blur(<Tile>) on a tile that takes focus itself`

focus を受けないほかのタイルも、`onFocus` / `onBlur` を同じく捨てる。コンテナの中の control は focus を受けるが、どちらのイベントもコンテナへはバブルしないので、`box(Field, onFocus=r)` が `r` を実行することはない。ここでは `route-outlet` もコンテナである。route が名指すタイルは、outlet 自身の要素の中に描画される:

> `"onFocus" on box() is dropped — a box takes no focus, and the "focus" of a tile inside it does not bubble to it. Put it on button / editable / input / link / scroll / select / slider / textarea / video, or subscribe with a reducer's on=ui.focus(<Tile>) on a tile that takes focus itself`
>
> `"onBlur" on text() is dropped — a text takes no focus. Put it on button / editable / input / link / scroll / select / slider / textarea / video, or subscribe with a reducer's on=ui.blur(<Tile>) on a tile that takes focus itself`

`keydown` はバブルするので、`onKeyDown` は、control・`check`・`details`・`scroll` のように focus を受けるものがどの深さにでもあるタイルで実行される。focus を受けるものを何も描画しないタイルに書いたときに報告する:

> `"onKeyDown" on <tile>() is dropped — <tile> renders nothing that takes focus, so no key is pressed in it (observed in it: <kinds>). Put it on button / check / editable / input / link / radio / select / slider / switch / textarea / video, or subscribe with a reducer's on=ui.key(<Tile>) on a tile that takes focus itself`

**user tile** にも同じ問いを立て、2 つ目の形で答える。user tile に書かれたハンドラは、その tile が描画するノードにマージされる（[§1.7.3](./language.md#_1-7-3-event-handler-props)）ので、発火するかどうかは何を描画するかで決まる — `tile Inner = box(text("clickme"))` に対する `Inner(onClick=open)` は、描画はされるが何も配線されない。まさにこの警告が存在する理由の失敗である。ほかに気づける層が無い：この警告は非致命なので `check` は 0 で終了し（`ok (1 warning)`）、`build` も emit を出し、`smoke` から見えるのは「正しく描画され、クリックする対象が無い」タイルでしかない。

> `"<handler>" on <tile>() is dropped — <tile> renders nothing that fires it (observed in body: <kinds>). Put it on <tiles>, or subscribe with a reducer's on=ui.<event>(<Tile>)`

body の kind がイベントを発火するのに、そのレンダラがハンドラを呼ばない場合は、代わりにそれらについての W0212 の節を `; ` でつないで述べる。`tile Inner = box(text("clickme"))` に対する `Inner(onClick=open)` なら:

> `"onClick" on Inner() is dropped — Inner renders nothing that calls it: a box / text fires "click", and its renderer never calls onClick (observed in body: box, text). Put it on button / check / radio / switch, or subscribe with a reducer's on=ui.<event>(<Tile>)`

`onFocus` / `onBlur` で、root のどの kind も自身では focus を受けない場合は、それらについての上の節を 3 つ目の形で述べる:

> `"<handler>" on <tile>() is dropped — <tile> renders nothing at its root where "<event>" reaches it: <clauses> (observed at its root: <kinds>). Put it on <tiles>, or subscribe with a reducer's on=ui.<event>(<Tile>) on a tile that takes focus itself`

`tile Inner = check(value=done)` に対する `Inner(onFocus=r)` なら:

> `"onFocus" on Inner() is dropped — Inner renders nothing at its root where "focus" reaches it: the runtime listens for "focus" on a check's <label>, and the "focus" its <input> fires does not bubble to the <label> (observed at its root: check). Put it on button / editable / input / link / scroll / select / slider / textarea / video, or subscribe with a reducer's on=ui.focus(<Tile>) on a tile that takes focus itself`

`<kinds>` は tile の描画ツリーを辿って集めたもので、これは [W0212](#w0212-ui-event-tile-mismatch-warning) が使うのと同じ走査である。ただし本体内で呼ばれた tile の `error-boundary` フォールバックには入らない: そのフォールバックは、呼び出し側に書いたハンドラなしで描画される。報告するのは、そのツリーのどこにもハンドラを呼ぶ種類が無い場合だけ。これは意図的に控えめである：prop が着地するのはその tile の **root** ノードなので、`tile Card = box(button(...))` もハンドラを捨てるが、この検査は root かその下かを問わずツリーのどこかの種類がハンドラを呼ぶかを問うため報告しない。`onFocus` / `onBlur` は root だけに問う。ランタイムはそれらを root の要素に付け、`focus` と `blur` は内側のどこからもそこへバブルしないので、root より下の種類はそれらを実行できない。root のどの種類も自身では focus を受けないとき報告する：`tile Faq = details(summary="Q", text("a"))` は `Faq(onFocus=r)` で、`tile Row = row(input(bind=name))` も `Row(onFocus=r)` で報告する。`onKeyDown` は、中にある tile のフォールバックも含めて、その tile が描画するものすべてに問う。どこで押したキーも root へバブルするからである。逆に、報告するものはすべて確実に捨てられる。

走査が種類を 1 つも見つけられなかった場合は報告しない — その tile の root 自体が、builtin でも宣言済み tile でもない名前である場合（`tile Inner = Nope()`、あるいは循環 `tile Inner = Inner()`）で、走査は何も学べていない。W0212 も同じ空の答えを前にして黙る。これらの形にはそれぞれの符号がある（[E0005](#e0005-tile-cycle)、[E0105](#e0105-undef-tile)）。そのような名前が root の分岐の 1 つである場合（`tile Inner = if open then box(Field) else Nope()`）も、ハンドラがそこで何に着地するかが分からないので報告しない。`onKeyDown` では、フォールバックも含めて、タイルが描画するもののどこにあっても（`box(Nope(), onKeyDown=r)`）報告しない。キーがその中で押されうるからである。ほかのハンドラでは、解決できない名前が解決可能な body の**内側**にある場合（`tile Inner = box(Nope())`）は別の話で、その周囲の種類は root についての正しい答えなので、W0213 は解決できない部分を名指す符号と並んで報告される。

`onMouseEnter` はどの要素も発火するので報告しない。focus を受けるかどうかは kind から読む。タイルの要素をフォーカス可能にする prop は無いからである。`onKeyDown` を決して捨てない kind が 2 つある。`route-outlet` は route が名指すタイルを表示し、それは focus を受けうる。`scroll` は、内容があふれていて、その中に focus を受けるものが無いとき、タブ順に入るので、`onFocus` / `onBlur` でも報告しない。ページ自身のスタイルシートがスクロールさせるコンテナもタブ順に入りうるが、それでも報告する。そのようなコンテナは `scroll` で書く。

[W0212](#w0212-ui-event-tile-mismatch-warning) は同じ黙殺を反対側から見たもの — 対象のタイルが `<ev>` をどの reducer にも渡さない `ui.<ev>(Tile)` 購読である。こちらは捕まえられない：コンテナはクリック可能な子孫が 1 つでもあれば通過し、ボタンを含むカードのレイアウトはすべてそれに当たる。

**修正**：イベントを発火するタイルにハンドラを移すか、内容を `button` で包む — user tile なら、呼び出し側でも、その tile の中で root が発火するタイルになるようにしてもよい。領域内のどこかのクリックに反応させたい場合は、`on=ui.click(<クリック可能な子>)` で reducer を購読する。`check` / `radio` / `switch` / `details` はどちらの形でも `focus` / `blur` を届けない — それらへの `ui.focus(<Tile>)` も W0212 である — ので、focus で実行すべき reducer は、自身が focus を受けるタイルに置く。

### W0214 `fmt-placeholder-argument-mismatch` (warning)

`fn fmt` を宣言していないプログラム（[言語 §1.8.5](./language.md#_1-8-5-calling-from-tile-reducer)）で、**リテラル**のテンプレートと引数リストが食い違うビルトイン `fmt` の呼び出し——その番号の引数が無い `{n}`、どのプレースホルダも指さない引数、あるいはその両方。どちらも実行時エラーではない（[標準ライブラリ §2.4.5](./stdlib.md#_2-4-5-文字列フォーマット)）：引数が届かないプレースホルダは書かれたまま描画され、どのプレースホルダも指さない引数は捨てられる。

> `fmt template and arguments disagree: {1} has no argument`
>
> `fmt template and arguments disagree: argument 3 is named by no placeholder`
>
> `fmt template and arguments disagree: {2} has no argument; argument 2 is named by no placeholder`

この警告が在る理由は2つめの形にある。`fmt("Hello {0}", name, count)` は正しい呼び出しとまったく同じ文字列を描画するので、捨てられた `count` は出力にも状態にも DOM にも何も残さない——最初から渡していないプログラムと、どの層も区別できない。1つめの形は画面に `"Hello {1}"` という痕跡を残すが、1つの間違いの両半分が別々に（片方は警告、片方はバグ報告として）届かないよう、ここで一緒に報告する。

引数の番号は呼び出しに書かれた通りに数えるので、テンプレートが第1引数であり、`{0}` は第2引数である。

検査するのはリテラルのテンプレートだけである。slot やフィールドを渡す `fmt(tpl, x)` にはコンパイル時のプレースホルダ集合が無く、その slot を初期化したリテラルの形は呼び出しが実際に見る形ではない。個数そのもの——`fmt` にテンプレートがあるか——は [E0213](#e0213-call-arity-mismatch) であり、これは致命的で、その場合はこの警告の代わりに報告される。

**修正**: 足りない引数を足す、足りないプレースホルダを足す、あるいは要らない引数を消す。余った値を文の別の場所に置きたいなら、`+` はプレースホルダ無しで連結できる。

### W0216 `selection-beside-bind` (warning)

bind していないコントロールが選択状態を読む prop — `check` / `switch` / `slider` の `value`、`radio` の `selected` — が `bind` の隣に書かれている。これらのどのコントロールでも、`bind` についてもその prop についても、名前付き引数と props ブロックの項目のどちらの書き方も数える。1 つの呼び出しがその prop を両方の書き方で書くと、それぞれに警告する。

> `"<arg>" on <tile>() is not read beside bind= — the bound value decides whether it is <ticked|chosen>. Remove it (see docs/spec/forms.md)`
>
> `"value" on slider() is not read beside bind= — the bound value is what it shows. Remove it (see docs/spec/forms.md)`

`bind=` があれば、ボックスにチェックが入るか、radio が選ばれるかは bind した値だけが決める（[フォーム §5.1.1](./forms.md#_5-1-1-elements-that-support-bind)）。もう一方の引数は同じ問いへの 2 つめの答えであり、読まれない。[W0214](#w0214-fmt-placeholder-argument-mismatch-warning) が報告する引数と同じく、それは何の痕跡も残さない — 引数が何を言っても、コントロールは bind の言うとおりに表示される — ので、最初から渡していないプログラムとどの層も区別できない。radio 自身の `value=` はこの引数ではない：選ばれたときに書き込む値であり、読まれる。slider の `value=` はこの引数である：bind していない slider が表示する一方向の値であり（[フォーム §5.3](./forms.md#_5-3-入力要素の共通-props)）、bind した slider は代わりに bind した値を表示する。

**修正**：その引数を取り除く。書き戻す slot ではなく式からボックスのチェックやつまみの位置を決めたいなら、代わりに `bind=` を外し、`value=` と `onClick` / `onChange` の reducer を使う。

### W0217 `name-beside-group` (warning)

`radio` が `group` と `name` の両方を、引数または props ブロックに書いている。

> `"name" on radio() is not read beside group= — group= names the set the radio is in. Remove one (see docs/spec/forms.md)`

`name` は radio の `group` の別の書き方である。グループはその `<input>` の `name` 属性だからである（[フォーム §5.5.2](./forms.md#_5-5-2-radio)）。両方あれば読まれるのは `group` なので、`name` はラジオがどの組に入るかという問いへの 2 つめの答えであり、[W0216](#w0216-selection-beside-bind-warning) が報告する引数と同じく何の痕跡も残さない。

**修正**：どちらかを取り除く。この仕様が使う書き方は `group` である。

### W0218 `shadowed-sub-route` (warning)

`sub-routes` のキーがマッチするのは、`app.routes` のあるエントリがそのキーの親より先に取るパスだけであり（[ルーティング §3.6.3](./routing.md#_3-6-3-matching-rules)）、ルーターがそのキーに行き着くことはない。

> `Sub-route "<key>" in tile "<name>" is never matched: every path it matches is matched by "<sibling>" in app.routes, which ranks ahead of its parent "<parent>", so the router renders that route there, without the parent`
>
> `… which ranks ahead of its parents "<parent>", "<parent>", so …`
>
> `… so the router follows that redirect there instead`
>
> `…. Reducer "<reducer>" subscribes to it and never runs`
>
> `…. Reducers "<reducer>", "<reducer>" subscribe to it and never run`

ルーターが tile の `sub-routes` マップを引くのは、マッチ順序（[ルーティング §3.1.2](./routing.md#_3-1-2-マッチ順序)）のもとでそのパスを持つのが、その tile を対象とするルートであるときだけである。`app.routes` の別のエントリがそうした親のすべてより上位にあり、キーが描画されうるすべてのパスにマッチするなら、それらのパスはどれもそのエントリが持ち、子は決して描画されない：兄弟は親を介さず自分のターゲットを描画するか、`->>` リダイレクトであればパスを別の場所へ送る。`"/settings/*"` と並ぶ `"/settings/:section"` はレイアウトの `"/settings/account"` をそうするし、キーと同じパスに書かれた静的な兄弟はもっとも単純な場合である。報告はキーの位置で、キーごとに 1 件である。キーのパスを取るエントリ（複数あればマッチ順序で最初のもの）と親を名指す。2 つのルートが対象とする tile では両方を名指し、1 つのエントリが両方より上位にあるときにだけ報告する。`->>` のキーも、決して適用されないので同じように報告する。

キーが描画されうるパスは、そのキーがマッチするパスと、親の bare パスにある `->` のキー（`"/settings/*"` の下の `"/settings"`、`"/*"` の下の `"/"`）ではさらに親のすべてのパスである：ルーターはそのキー、すなわち親のデフォルトの子を、他のどのサブルートもマッチしないところで描画し（[ルーティング §3.6.3](./routing.md#_3-6-3-matching-rules)）、そこでそのルートイベントを発火する。したがってデフォルトの子は、兄弟が親そのもののすべてのパスを取るときにだけ報告する。`"/*" -> Shell` と並ぶ `"/" -> Home` はパス `/` を取るが、Shell の `"/"` の子は `/nowhere` でなお描画されるので、何も報告しない。`"/:b/*" -> Layout` より前に宣言された `"/:a/*" -> Other` は親と引き分けて親のすべてのパスを取るので、レイアウトの `"/:b"` は報告する。bare パスにある `->>` のキーはデフォルトの子ではない——ルーターはデフォルトを tile を描画するエントリから選ぶ——ので、それがマッチするパスだけで読む。

順位付けはルーターのものである：セグメントごとに、静的セグメントがパラメータより、パラメータがワイルドカードより先で、引き分けたパターンの間では定義順である。「すべてのパス」は、ルーターがパスをマッチするのと同じに読む：パラメータは任意の 1 セグメントに、`*` はパスの残り（何も残っていない場合も含む）にマッチする。check は 2 つの静的セグメントを綴りが同じときだけ同じものと読むので、URL パーサが同じに書く組は報告しない。親を通ってまだ届くパスがあるキーは、兄弟がそのパスをいくつ取っていても報告しない：同じマップの `"/settings/*"` は `/settings` と `/settings/a/b` にマッチし、`"/settings/:section"` はそれらにマッチしない。`/404` のエントリはマッチすることがないのでどのパスも取らず、`/404` に書かれたキーはどのパスにもマッチしない：そのキーは [E0001](#e0001-404-is-redirect-404-in-sub-routes-404-spelling-no-route) としてだけ報告する。`->>` の兄弟は、その連鎖が通ったパスに戻ってきてランタイムがどれも適用せずに止め、結局は親がそのパスを取る場合でも、マッチするパスを持つものとして扱う：その表はすでに壊れており、警告はそれでもそのリダイレクトを名指す。

この報告はキーのルートイベントもカバーする。そのキーの `route.enter` / `route.leave` / `route.error` がこのエントリを通じて発火することはなく、メッセージはそれを購読する reducer をそれぞれ名指す。ただし別のエントリが同じキーを宣言しているとき——そのパスのトップレベルのルートや、別の tile のマップのキー——は、それがまだ発火させうるので名指さない。それらの reducer のパターンは宣言済みのキーなので、[E0228](#e0228-undef-route-pattern) が重ねて報告することはない。

他の警告と同じく、`check` もビルドも失敗させない。ルーターは表に何が書かれていても自分の順序に従うのでプログラムは動く。警告は表のうち決して使われない部分を名指す。

**修正**：キーを取り除くか、それが描画するものをルーターが届く場所に置く：兄弟がマッチしないパス、あるいは兄弟自身のターゲットの中である。兄弟の方が誤りなら、それを狭めるか取り除く。デフォルトの子が報告されるのは親に届くパスが無いときだけなので、それを取り除いても描画されるページは変わらない。

### W0219 `unreachable-nested-arm` (warning)

ほかの `match` の arm を終える `match` が、自身の上の arm がすでに覆っている arm を取っている（[言語 §1.9](./language.md#_1-9-式言語)）。外側の次の arm の前で内側の `match` を閉じるものがないので、内側はその後に書かれたすべての arm を、外側の `match` のために並べられたものも含めて取る。arm がすでにすべての値に一致した後に書かれた arm は決して実行されない。

```kumiki invalid
fn f(x: Color, y: Size) -> Int = match x with | Red -> match y with | Small -> 1 | Large -> 2 | _ -> 3
```

では、`| _ -> 3` は `Small` と `Large` がすべての `Size` に一致した後の、`match y` の 3 つ目の arm であり、`match x` には `Green` にも `Blue` にも arm がない。同じ arm を文として書くとビルドは通り、`n := 3` を実行するはずのクリックはどの arm も実行しない。

> ``The arm `<pattern>` can never be reached: it belongs to the match at <line>:<col>, whose arms above it already match every value. That match ends an arm of the match at <line>:<col>, so it takes every arm written after it. To give this arm to the match at <line>:<col>, <fix>``

`<fix>` は、その形で内側の `match` を閉じる方法である。

- 値：``put the inner match in parentheses: `(match … with …)` ``
- 文：``put the arm's statements in braces, ending with the inner match: `-> { … match … with … }` ``。波括弧がブロックを開くのは arm の本体の先頭だけなので、内側の `match` だけでなく、その arm の文全体を囲む。
- 括弧を持たないタイル：`move the inner match into a tile of its own and name that tile in the arm`

プログラムは構文解析されたとおりに動くので、これは警告である。文やタイルの `match` は値を取りこぼしてよい（[言語 §1.9](./language.md#_1-9-式言語)）ので、そうした arm を持つ文やタイルの `match` は `check` を通り、アプリはビルドされる。W0219 は、内側の `match` が決して到達しない最初の arm の位置で、そのパターンとして書いて、内側の `match` ごとに 1 件報告する。arm は、E0227 と同じく、すべての arm のパターンが scrutinee に合っているときに判定する。内側の scrutinee に該当する variant がない、外側のための variant（`Size` の scrutinee の下の `| Green -> …` など）は代わりに [E0209](#e0209-pat-unknown-variant) になり、その `match` では W0219 は動かない。`match` が入れ子になって arm を終えるときは、メッセージは、内側の `match` が arm を終える `match`、つまりすぐ外側のものを名指し、いちばん外側のものではない。内側の `match` によってある値の arm を欠いた値としての `match` は、引き続き [E0227](#e0227-non-exhaustive-match) になり、ビルドされない。文やタイルの `match` は [W0232](#w0232-partial-match-warning) にもなる。レイアウトは読まれない。arm は、内側の `match` の行に書かれていても、外側の下にインデントされていても報告される。括弧か波括弧で閉じた `match` と、ほかの `match` の arm を終えない `match` は、どんな arm を持っていてもここでは報告されない。

**修正**：メッセージのとおりに内側の `match` を閉じて、arm を外側の `match` のものにするか、内側のための arm だったならその arm を削除する。

### W0232 `partial-match` (warning)

reducer 本体の `match` 文、またはタイル位置の `match` に、scrutinee の型のある値に対する arm がない（[言語 §1.9](./language.md#_1-9-式言語)）。

> ``This match on "<T>" has no arm for <values>[, among others], and runs nothing for it. Add the missing arms, or end with `_ -> ()` to do nothing on purpose[. The match that ends this match's last arm takes every arm written after it: <fix>, for an arm after it to be this match's]``
>
> ``This match on "<T>" has no arm for <values>[, among others], and shows nothing for it. Add the missing arms, or end with `_ -> ()` to show nothing on purpose[. …]``

```kumiki snippet
type State = Idle | Busy | Failed(Text)
slot s : State = Failed("offline")

tile Home = match s with
  | Idle -> text("idle")
  | Busy -> text("busy")
```

`s` が `Failed` のあいだページは空になり、そのことは何も知らせない。見落とさないために union に宣言した状態が、誰にも見えない状態になる。union に variant を足すと、その arm がない `match` ごとに報告されるので、警告がそのまま直す場所の一覧になる。

値の判定と書き方は [E0227](#e0227-non-exhaustive-match) と同じで、挙げるのは 8 個までである。scrutinee の型が決められないときと、型に合わない arm があるときは報告しない。`<fix>` は、[W0219](#w0219-unreachable-nested-arm-warning) と同じく、内側の `match` を閉じる方法である。メッセージが挙げる数より多くの値がある場合を除き、診断はパターンを `missingArms` に持つ。

プログラムは動くので、これは警告である。取りこぼした値に対して、`match` 文は何も実行せず、タイルの `match` は空の `text` を描画する。

**修正**：メッセージが挙げる値ごとに arm を足す。することも見せるものもない値には、そうと `()` で書く。1 つだけなら `| Busy -> ()`、残りすべてなら末尾に `| _ -> ()` と書く。後者は、あとから足した variant も受ける。`kumiki fix app.kumiki W0232` は、足りない arm を `()` で書く。中身はあとから埋める。

### W0220 `unproven-type-match` (warning)

型が宣言された場所に値が置かれ、2 つの型の比較は不一致を見つけなかったが、最後まで進まずに打ち切られた。打ち切った先に不一致があるかもしれない。これが起きるのは、一方が型引数を段ごとに深く入れ子にする汎化型を適用している、異なる 2 つの型の間だけである。段ごとにまだ出会っていない型の組になり、比較が数える段数には上限がある（[言語 §1.3.6](./language.md#_1-3-6-不変条件)）。

```kumiki
type G(T) = Leaf(T) | Node(G(List(T)))
type H(T) = Leaf(T) | Node(H(List(T)))

fn convert(g: G(Int)) -> H(Int) = g
```

では、`G(Int)` と `H(Int)` は比較したすべての段で一致するが、常に次の段がある。

> `Cannot prove that <actual> fits <declared>: they nest their type arguments deeper at every level, and comparing them stopped after 64 levels with no mismatch found`

誤りは見つかっていないので、これは警告である。値は合うものとして扱われ、プログラムはビルドされる。[E0201](#e0201-type-mismatch) や [E0202](#e0202-emit-arg-type-mismatch) が出る場所ならどこでも、値の位置で報告され、手で見比べるべき 2 つの型を示す。上限より前に出会った不一致は、ほかの 2 つの型の場合と同じく、そのエラーになる。分岐やリストの要素に宣言された型がないときは互いに比べられ、最初のものとの比較が打ち切られた分岐や要素は、最初のものの型を与えられたうえで、同じ文面で報告される。すべての arm のタグを持つ union として読まれた scrutinee と、フラグメントの答える型として読まれた `fold` の初期値も同様である。

**修正**：両方の場所を 1 つの汎化型で宣言する。同じ汎化型の 2 つの適用は型引数どうしで比べられ、必ず終わる。2 つを別の型にしておきたい場合は、すべての段で一致することを手で確かめる。

### W0221 `test-verifies-nothing` (warning)

`episode-test` の `expect` が何も比較していない。`{}` であるか、唯一のキーが slot を 1 つも挙げない `slots-equal` である。replay は走るが、どの slot で終わっても、その中で何が panic しても失敗しても、テストは通る。`expect` の位置で報告する。

```kumiki
test replay-checkout =
    episode-test
        load   = "checkout.jsonl"
        mocks  = {}
        expect = {}
```

> `` This test verifies nothing: its `expect` compares no slot and asks for neither `no-panics` nor `no-errors`, so it passes whatever the replayed episodes do — write `slots-equal: from-log`, `no-panics: true` or `no-errors: true` ``

空のレコードは `expect` も `slots-equal` も受け取る値であり、このテストも、エピソードを 1 つも持たないログや replay が追えないログでは失敗する（[テスト §8.6](./testing.md#_8-6-episode-replay)）ので、これは警告である。`no-panics: false` のように、何も検査しない書き方のキーは [E0718](#e0718-test-expects-nothing) だけになる。

**修正**：replay がどう終わるべきかを書く。`slots-equal: from-log` は、すべての slot をログの記録に照らす。

### W0222 `unread-prop` (warning)

builtin が取らず、どの reducer も `$el` から読まない prop が、その builtin に書かれている。

> `"<prop>" is no prop of <tile>(), and no reducer reads $el.<prop> (see docs/spec/stdlib.md)`
>
> `"<prop>" is no prop of <tile>(), and no reducer reads $el.<prop>; did you mean "<near>"? (see docs/spec/stdlib.md)`
>
> `"<prop>" is no prop of <tile>(), and no reducer reads $el.<prop>; it is a prop of <tile> / <tile> (see docs/spec/stdlib.md)`
>
> `"hidden" is no prop of <tile>(), which its "open" shows and hides (see docs/spec/style.md)`
>
> `<tile> is never in the state "<state>", so its style is never used; it is a state of <tile> / <tile> (see docs/spec/style.md)`
>
> `a "<state>" style takes no "<prop>"[; did you mean "<near>"?] (see docs/spec/style.md)`

```kumiki invalid
tile Save = button(text="Save", disable=true) {calss: "muted"}
```

は、class のない有効なボタンを描画する。名前付き引数も `{…}` ブロックのエントリもすべて prop なので、綴りを誤ったものも prop である。要素まで運ばれるが、そこで読むレンダラーがない。

builtin が取るのは、すべての tile が取る prop（[標準ライブラリ §2.3.10](./stdlib.md#_2-3-10-props-の共通仕様)）、スタイルのショートハンドとサイズの prop と状態スタイル（[スタイル §4.3.1](./style.md#_4-3-1-shorthand-properties)）、ハンドラ（[言語 §1.7.3](./language.md#_1-7-3-event-handler-props)）、そして仕様の各節がその builtin に与える prop である。別の builtin の prop を書いたとき、メッセージはそれを取る builtin を名指す（`row(…) {cols: 2}` は `grid` の `cols` である）。それ以外で近い名前があれば、最も近い名前を挙げる。

どんな名前の prop もデータである。その tile のイベントが届く reducer は `$el.<prop>` として読む（[言語 §1.7.3](./language.md#_1-7-3-event-handler-props)）。したがって、プログラムのどれかの reducer が `$el.todoId` か `$el["todoId"]` として読む prop はどの tile でも報告せず、`let props = $el` や `$el.show` のように `$el` を丸ごと読む reducer があれば何も報告しない。`ui.*` のように、トリガーが `$event` に型を与えない reducer には、同じ要素が `$event` としても渡されるので、そこから読む prop も同じに扱う。user tile の呼び出し側に書いた prop も報告しない。その tile が描画するものにマージされるからである。[状態のスタイル](./style.md#_4-7-状態スタイル-hover-focus-etc)は `$el` のデータではないので、どちらの例外にも当たらない。`Card` のルートがどれもフォーカスを持たない `box` なら、`Card {focus: {shadow: "md"}}` は報告する。そのブロックの中では、スタイルの prop でないエントリをそれぞれ報告する。警告の位置は prop の名前である。

プログラムはその prop がないときと同じように動くので、これは警告である。ただし、ホストが builtin の代わりに自前のレンダラー（[ランタイム §10.3.12](./runtime.md#_10-3-12-reconcile-の診断)）を置き、それが prop を読む場合は別である。`check` が読むのはソースだけなので、そのようなレンダラーのために書いた prop も報告する。そのときは、警告されても削除する理由にはならない。

**修正**：builtin が取る名前を書くか、その prop を取る builtin に移すか、削除する。reducer のためのデータなら、reducer で `$el.<prop>` として読む。

### W0223 `unfilled-path-param` (warning)

パスか URL に、並んで書かれた `params` が埋めない `{name}` がある：`navigate` か `navigate-replace` の `path`、`nav.push` か `nav.replace` に対するプログラム自身の effect の `path`、`link` の `to`（[ルーティング §3.3.3](./routing.md#_3-3-3-動的パス構築)）、または HTTP リクエストの `url`（[HTTP §6.1.2](./http.md#_6-1-2-standard-effect)）である。リクエストは、effect の `map-request` が書いたものでも `emit` が書いたものでもよい。アプリは波括弧が残ったままのパスへ移動し、または URL へリクエストするが、それに応えるルートやサーバーはまずない。

> `<effect> goes to "<path>" with "{<name>}" left in it: params has no "<name>" (see docs/spec/routing.md)`
>
> `effect "<effect>" goes to "<path>" with "{<name>}" left in it: params has no "<name>" (see docs/spec/routing.md)`
>
> `link leads to "<path>" with "{<name>}" left in it: params has no "<name>" (see docs/spec/routing.md)`
>
> `effect "<effect>" requests "<url>" with "{<name>}" left in it: params has no "<name>" (see docs/spec/http.md)`

```kumiki invalid
emit navigate({path: "/todos/{id}", params: {}})
```

パスか URL の位置で、名前ごとに 1 件報告する。どちらの側も、書かれたとおりに読めるときだけ読む。つまり、テキストリテラルのパスと、キーがテキストのマップリテラルか省略された `params` の組である。計算されたパス（`"/todos/" + id`）、計算された `params`、計算されたキーを持つマップは報告しない。[E0704](#e0704-unknown-icon) がアイコン名に適用する、リテラルだけを見る規則と同じである。

**修正**：パスと同じ綴りの名前を `params` に加える：`params: {"id": id}`。

### W0233 `unmatched-path` (warning)

プログラムの移動先のパスに、`app.routes` のどのルートも一致しない。そこへ移動した利用者には `/404` のページが表示される。

> `No route matches "<path>"[; did you mean "<pattern>"?] (see docs/spec/routing.md)`
>
> `No route matches a path that begins with "<prefix>"[; did you mean "<pattern>"?] (see docs/spec/routing.md)`

```kumiki invalid
tile Home = page(link("Post", to="/psots/1"))
tile Post = page(text("post"))
app A caps=[] routes={"/" -> Home, "/posts/:id" -> Post} init=[]
```

`link` の `to`、`navigate` と `navigate-replace` の `path`、`nav.push` か `nav.replace` に対する effect の `path`、そして `app.routes` と `sub-routes` のリダイレクトの移動先について報告する。パスは書かれているところまで読む：リテラル、`{name}` を任意の 1 セグメントとみなしたテンプレート、`+` や `fmt` で最初の値が入る手前までのテキスト、`if` と `match` の各分岐である。先頭から計算されるパスは報告しない。

次のものも報告しない：`/*` のルートが一致するパス（その `sub-routes` によらない）、`/404`、スキームかホストを持つ URL、`#faq` のようなページに対する相対の移動先、ブラウザに任せる `external` つきの移動先（[ルーティング §3.3](./routing.md#_3-3-ルート遷移)）。

**修正**：宣言したルートのパスを書くか、ルートを宣言する。`/manual.pdf` のようにサーバーが応えるパスには `external=true` を書く。

### W0234 `unknown-prop-value` (warning)

決まった語のどれかを取る prop に、ほかのテキストが書かれている。その値は何も起こさない。

> `"<prop>" of <tile> takes no "<text>", but <word> / …[, or a value of CSS <property>][; did you mean "<word>"?] (see docs/spec/stdlib.md)`

```kumiki invalid
tile Home = column(text("a")) {align: "centre"}
```

対象の prop とその語は[標準ライブラリ §2.3.11](./stdlib.md#_2-3-11-prop-types) の表にある。prop に直接書いたテキストのほか、`if` や `match` の分岐、ブレークポイントごとの値、状態のブロック、そして描画するものへ prop を渡す user tile の呼び出しに書いたテキストも報告する。その tile が描画しうる 2 つの要素で語が違うときは、どちらの語も取れる。空のテキストは「なし」を表す。計算されたテキスト（`align: where`）は報告しない。`Text` でない値は [E0201](#e0201-type-mismatch) になる。

**修正**：メッセージが挙げる語のどれかを書く。

### W0235 `unknown-breakpoint` (warning)

ブレークポイントごとの値に、ブレークポイントでないキーがある。その値は使われない。

> `"<key>" is no breakpoint, so "<prop>" never has its value: the keys are base / sm / md / lg / xl / …[; did you mean "<key>"?] (see docs/spec/style.md)`

```kumiki invalid
tile Home = grid(text("a"), text("b")) {cols: {base: 1, mdd: 2}}
```

キーは、`base`、組み込みのブレークポイント、そしてプログラムのすべての theme の `breakpoints` である。どの theme で描画するかにはよらない（[スタイル §4.5](./style.md#_4-5-responsive)）。計算されたマップは報告しない。

**修正**：メッセージが挙げるキーのどれかを書くか、theme でブレークポイントを宣言する：`theme Wide = {breakpoints: {wide: "1800px"}}`。

### W0236 `unchecked-answer` (warning)

`http.get`・`http.post`・`http.put`・`http.patch`・`http.delete` の effect が `decode` のないリクエストを送り、その `out=` は答えを宣言している。本文は JSON として parse され、何も検査されずにその型として `.ok` に渡る（[HTTP §6.1.4](./http.md#_6-1-4-decoder-型)）。

> `Effect "<name>" sends a request with no decode, so .ok is handed whatever the server sends as <T>: add decode: Decoder.Json(<T>) to the request (see docs/spec/http.md)`
>
> `Effect "<name>" …: declare decode: Decoder in its in=, and emit it with Decoder.Json(<T>) (see docs/spec/http.md)`

```kumiki invalid
type User = {id: Int, name: Text}
effect load cap=http.get in=Unit out=Result(User, HttpError)
            map-request={url: "/api/user"}
```

`{"id": "7", "name": "a"}` が返ると、`$u.id + 1` は `Int` の中のテキスト `"71"` になり、そのことは何も知らせない。decoder があれば effect は `decode failed: expected Int at .id` で失敗する。

`map-request` に書かれた `decode` のないリクエストそれぞれと、計算されたリクエストのうち型が `decode` のないレコードであるものを報告する。2 つ目のメッセージは、`map-request` がなく入力がそのままリクエストになる effect のものである。その場に書かれた union の `T` は、名前を付けないと decoder が読めない。そのときはメッセージがそう伝える。答えが `Unit` の effect は報告しない。

**修正**：decoder を書く。`Decoder.Json(T)` か、JSON でない本文なら `Decoder.Text` か `Decoder.Bytes` である。`kumiki fix app.kumiki W0236` は `Decoder.Json(T)` を書く。

### W0237 `unknown-time-token` (warning)

`Time.format` のパターンに、トークンでない英字がある。その英字は書かれたまま表示される。

> `"<pattern>" has letters that format has no token for: "<letters>", …. The tokens are yyyy / MM / dd / HH / mm / ss[; write "<token>" for "<letters>", …] (see docs/spec/stdlib.md)`

```kumiki invalid
slot due : Time = now
tile Due = text(due.format("YYYY-MM-DD"))
```

これは `YYYY-08-DD` と表示される。続けて書かれた英字はまとめて読む。全体がトークンであるか（`yyyyMMdd`）、そうでなければ報告する。`dd` と `HH` の間の `T` は区切りである。`a`–`z` 以外の文字は報告しない（`yyyy年`）。読むのは、`format` の引数に直接書かれたパターンと、そこにある `if` と `match` の各分岐である。計算されたパターンは報告しない。

**修正**：[標準ライブラリ §2.2.8](./stdlib.md#_2-2-8-time) のトークンを書き、語はパターンの外に書く：`"on " + due.format("dd")`。月や曜日の名前と 12 時間表記のトークンは無い。

### W0238 `unguarded-get` (warning)

tile が `None` か `Err` でありうる値の `.get` を描画し、その周りに値を確かめるものがない。値が空の間、ページの描画は panic する（[ライフサイクル §7.2.2](./lifecycle.md#_7-2-2-unexpected-errors-panic)）。

> `Drawing "<page>" panics while <value> is <None|Err>: "<value>.get" needs a match on <value>, a check of <value>.<is-some|is-ok> around it, or <value>.get-or(…) in its place (see docs/spec/stdlib.md)`
>
> `Drawing "<page>" panics while <value> is Ok: "<value>.get-err" needs a match on <value> or a check of <value>.is-err around it (see docs/spec/stdlib.md)`

```kumiki invalid
slot o : Option(Text) = None
tile Home = text(o.get)
```

`<page>` は、ルートが表示する tile か、ほかのどの tile も描画しない tile である。`.get` は、その tile、それが描画する tile、どちらかが呼ぶ `fn` のどこにあってもよく、ページからそこへ至るすべての道に確認がいる。確認と読むのは次のものである：

- その値に対する `match` の `Some` か `Ok` の arm と、`None` か `Err` の arm より後の `_` の arm
- `when` と `if` の条件、および `&&` と `||` の左辺：`o.is-some`、`!o.is-none`、`o != None`、`r.is-ok`。`m.has(k)` は `m.get(k)` の、`!xs.is-empty` と `xs.length > 0` は `xs.head` と `xs.last` の確認になる
- 本体がそうした条件である `fn` の呼び出し
- `xs.filter($1.due.is-some)`。残った各要素の `$1.due` の確認になる

`when(state == Ready, …)` のように、プログラムの組み立てによって値があるときだけ真になる条件は、確認とは読まない。

1 つの tile の 1 つの値につき 1 度報告する。次のものは報告しない：reducer の `.get`、panic したときの表示を決めている `error-boundary` の下の `.get`、`Some` か `Ok` しか書き込まれない slot の `.get`、`Time.parse("2026-01-01")` のように何も読まない値の `.get`、`error(field=…)` のパス。

**修正**：`match` で読む。値がないときの表示もそこで決まる。あるいは `o.get-or(default)` と書く。値があるときだけ描画する tile なら、確認で囲む：`when(o.is-some, text(o.get))`。既定値は書き込める場所ではないので、`bind=` には確認を使う。

### W0224 `unknown-style-token` (warning)

スタイルの prop が存在しないトークンを名指し、CSS にもそこでその綴りの値がない。ブラウザはその宣言を捨て、タイルはそれなしで描画される。

> `<prop>: "<word>" names no <kind> token and CSS reads no such value there, so the browser drops it[; did you mean "<token>"?] (see docs/spec/style.md)`
>
> `@<group>.<name> names no token, so the browser drops what it is written for[; did you mean "<token>"?] (see docs/spec/style.md)`

```kumiki invalid
tile Save = button(text="Save") {bg: "primry", style: {border-color: @colors.primry}}
```

1 つ目の形は、トークン名を取る[短縮プロパティ](./style.md#_4-3-1-shorthand-properties)、つまり `bg`・`color`・`pad`・`pad-x`・`pad-y`・`gap`・`gap-x`・`gap-y`・`radius`・`shadow`・`size`・`weight` である。builtin でも user tile の呼び出し側でも、単独でも、[状態のブロック](./style.md#_4-7-状態スタイル-hover-focus-etc)（`hover: {bg: "primry"}`）の中でも、[レスポンシブな値](./style.md#_4-5-responsive)の各ブレイクポイントでも検査する。短縮プロパティはトークンでない値を CSS としてそのまま渡すので、報告するのは 1 つの単語で、しかも CSS がそこで読まないものだけである。名前付きの色（`"teal"`）、そのプロパティが取るキーワード（`gap: "normal"`）、どのプロパティも取るキーワード（`"inherit"`）、1 つの単語でないもの（`"#fff"`、`"4px 8px"`、`"var(--ink)"`）は報告しない。`icon` と `spinner` の `size` はそれ自身の目盛りなので検査しない。2 つ目の形は [`@` 参照](./style.md#_4-3-トークン参照)で、CSS を意味することはないので、何にも解決されないものはすべて報告する。

トークンが存在するとは、アプリが描画に使うテーマが宣言しているか、組み込みの既定値の 1 つであることをいう。そのテーマは、`app.theme` が名指すテーマ、それがスロットを名指すときはプログラムのどのテーマでも、句を省略したときは最初に宣言されたテーマである。検査するのはリテラルで書かれた名前だけで、`if` や `match` の枝に書かれたものを含む。計算されたもの（`color: tone`）は検査しない。

プログラムは動き、失われるのはその宣言だけなので、これは警告である。

**修正**：名前を直すか、テーマでトークンを宣言するか、CSS の値を書く。

### W0226 `required-radio-without-group` (warning)

`required` の `radio` に、`group` も、その別の書き方である `name` もない。

> `"required" on radio() is not enforced without group= — the browser asks a group for its choice, and this radio is in none. Give every radio of the set the same group= (see docs/spec/forms.md)`

```kumiki fragment
column(
    radio(bind=plan, value="free", required=true) {label: "Free"},
    radio(bind=plan, value="pro") {label: "Pro"})
```

は、どちらも `plan` に bind しているので 1 つの選択として描画されるが、どちらも選ばれていなくても送信される。ブラウザが送信を止めるのは radio のグループ、つまり同じ `name` を持つ組に対してであり（[フォーム §5.5.2](./forms.md#_5-5-2-radio)）、グループに入っていない radio は確かめられない。`bind` はグループを作らない。1 つのスロットをページ上の 2 組の radio が表示することもあり、1 つのグループの中で選ばれる radio は 1 つだけだからである。

`required=false` は報告しない。`tile-test` の `expect` に書いた radio も、確かめる prop だけを書くものなので報告しない。

**修正**：組のすべての radio に同じ `group` を書く。

### E0231 `reserved-type-name`

どのプログラムでもすでに型を意味している名前で `type` を宣言している。宣言の位置で、宣言ごとに 1 件報告する。予約された名前は型検査器自身の表であり、3 つのグループに分かれる。メッセージはグループを名指す：

| グループ | 名前 | その名前に意味を与えるもの |
|---|---|---|
| プリミティブ | [言語 §1.3.1](./language.md#_1-3-1-構文) の `primitive` の名前（`Int`・`Text`・`File` など） | パーサ。型を書く位置ではどこでもプリミティブとして読む |
| ビルトインの型構築子 | [標準ライブラリ §2.1.2](./stdlib.md#_2-1-2-汎化型) の汎化型（`Option`・`List`・`Map` など） | 型検査器。定義なしにその値・メンバー・引数の数を知っている |
| ランタイム供給 | 下の 10 のドメイン型（[標準ライブラリ §2.1.3](./stdlib.md#_2-1-3-domain-types-provided-by-the-standard-library)） | ランタイムまたは標準ライブラリ。その値を組み立てる、あるいは読む |

> `Type "<name>" collides with the primitive type <name>; uses of it never see this type`
>
> `Type "<name>" collides with the built-in type constructor <name>; uses of it never see this type`
>
> `Type "<name>" collides with the standard library's <name>; uses of it never see this type`

言語にプリミティブや型構築子が加われば、それも同時に予約される：これらの名前を別に並べた一覧を同期させる必要はない。

| ランタイム供給の名前 | その値を供給する、あるいは読むもの |
|---|---|
| `PanicInfo` | ランタイム：`error-boundary` フォールバックの `$1` と `app.error` reducer の `$event` に束縛されるレコード |
| `RouteErrorInfo` | ランタイム：`route.error(<pattern>)` reducer の `$event` に束縛されるレコード |
| `Route` | ランタイム：ランタイムが管理する `route` slot |
| `HttpError` | ランタイム：失敗した `http.*` effect が届けるレコード |
| `HttpStatus` | ランタイム：そのレコードの `status`。`HttpError` がこの名前を名指す |
| `Duration` | 標準ライブラリ：`Duration.ms(…)` などが組み立てる値、および toast effect の `duration` |
| `FormValue` | ランタイム：`Multipart` の body は `FileV` のエントリをファイルとして送る |
| `Decoder` | 標準ライブラリ：`Decoder.Json(T)`・`Decoder.Text`・`Decoder.Bytes`・`Decoder.None` が組み立てるもの。ランタイムはリクエストの応答をこれによって decode する |
| `HttpBody` | ランタイム：`http.*` effect は `body` をそのタグで送る |
| `IndexRange` | ランタイム：`indexed-query` はその `range` を IndexedDB のキー範囲として読む |

これらの名前でのプログラム独自の定義は、半分しか適用されえない。プリミティブは型を書く位置ではどこでもそれ自身として読まれるので、`type Int = Text` はどの使用にも届かず、`slot t : Int = "x"` はプログラムが何を宣言していてもプリミティブに対する `Text` である。型構築子の値・メンバー・引数の数は組み込みなので、その名前での定義はある問いには答え、別の問いには答えない：`type List(T) = {v: T}` のもとでは `List(Int)` が `{v: 1}` と `[1, 2]` の両方を受け入れつつ `.length` はレコードで引かれることになり、`type Option = Int` のもとでは `Option(Int)` が引数の数の誤りになってしまう。ランタイム供給の名前では、型検査が推論する対象が変わるだけで、ランタイムが供給するものは何も変わらない：仮に `type PanicInfo = Text` がその名前を取ったとすれば、`in=PanicInfo` を宣言したフォールバックの `$1` は、ランタイムが panic レコードを束縛するのに `Text` として検査されることになる — [E0220](#e0220-boundary-fallback-input) の修正が勧めるとおり `$1.message` を読むと `Text` にないメンバーとして拒否され、E0220 が捕らえるための `in=Text` のフォールバックが `PanicInfo` という名前で通ってしまうことになる。

宣言は拒否され、名前は組み込みの意味を保つ。したがってその名前の使用はすべて、プリミティブ、ビルトインの型構築子、あるいはランタイムが供給する値に対して検査される。プログラムが自分の型を意図していたことから生じる報告は本エラーと並んで報告される：その型のつもりで書いた値への `E0201`（`slot a : List(Int) = {v: 1}`）や、引数を取らないつもりで書いた裸の `Option` への [E0210](#e0210-type-arity-mismatch) など。これは [E0115](#e0115-reserved-slot-name) が `route` slot に課す規則を型名に適用したものである（[言語 §1.3.6](./language.md#_1-3-6-不変条件) 不変条件 6）。

標準ライブラリが宣言するほかのドメイン型 — `Url`・`Email`・`Uuid`・`FormData` — が名指すのはプログラムだけが値を組み立てる型であり、予約されていない：プログラムは独自の型を宣言でき（`type Email = {address: Text}`）、その場合、名前の使用はその型を意味する。同じ表にある `File` はプリミティブであり、上の最初のグループで予約されている。

拒否されるのは宣言だけである。予約された名前を書くことは、プログラムがその名前の型を使う方法そのものである — 注釈、tile の `in=`、レコードのフィールド、別名（`type Crash = PanicInfo`）、それに対する refinement（`type Short = Duration where between(0, 1000)`）。同じ綴りの slot・`fn`・tile は別のネームスペースにあり、これらの名前と同じ綴りのバリアントタグも同様である（`type SortBy = Name | Time | Size`）。型構築子やランタイム供給の名前と同じ綴りの型引数はその定義にスコープされる（[言語 §1.3.6](./language.md#_1-3-6-不変条件) 不変条件 5）：`type Box(List) = {v: List}` のフィールドは型引数の型を持つ。プリミティブの綴りはそうではない：型を書く位置ではどこでもプリミティブとして読まれるので、`type Box(Int) = {v: Int}` のフィールドは、`Box` に何を適用しても `Int` である。名前がこれらで始まる、あるいは終わるだけの型（`PanicInfoView`・`AppRoute`・`IntRange`・`TodoList`）はそれ自身の名前である。

**修正**：プログラムの型を改名する — `type AppPanic = {…}`・`type Box(T) = {v: T}` — とともに、その型を意図していた使用箇所もすべて改める。組み込みの型そのものを意図した宣言は不要なので、取り除く。

### E0234 `reserved-effect-name`

[標準 effect](./stdlib.md#_2-6-標準-effect) — `navigate`・`navigate-replace`・`navigate-back`・`scroll-to`・`toast`・`confirm`・`log` — の名前で `effect` を宣言している。宣言の位置で、宣言ごとに 1 件報告する。

> `Effect "<name>" collides with the built-in effect <name>; emits of it never run this effect`

ランタイムはアプリのマウント時に各標準 effect をそれ自身の名前で登録し、プログラムの宣言からコンパイルされたレコードを上書きする — ケイパビリティもリクエストも `policy` もまとめて。宣言された `effect log cap=http.get …` はリクエストを一度も送らない：`emit log("x")` が実行するのは組み込みの `log` であり、それは `log.write` を必要とし、コンソールに書き出す。宣言した `policy` もレコードごと失われる：emit が返す `EffectId` は組み込みの既定 policy で発行されるので、プログラムが宣言した `latest-per-key` による cancel は起きない。

名前の使用はすべて、引き続き宣言に対して検査される — `emit` の引数はその `in=` に、`.ok` の bind はその `out=` に、ケイパビリティはその `cap=` に。それらはプログラムがその宣言のために書いた使用だからである。したがって使用がすべて宣言のために書かれたプログラムでは、報告はこの 1 件である。組み込みのために書かれた使用も宣言に対して検査され、この報告と並んで報告される（組み込みのレコードを渡す `emit` の `E0202`）。

拒否されるのは `effect` 宣言だけである。標準 effect を emit するのに宣言は要らない。同じ綴りの reducer・slot・`fn` は別のネームスペースにあり、名前がこれらで始まる、あるいは終わるだけの effect（`logger`・`toasts`・`navigate2`）はそれ自身の名前である。

**修正**：effect を、それを意図していたすべての `emit`・`app.init` のエントリ・`on=<name>.ok` / `.err` の reducer とともに改名する — `kumiki rename <file> effect.log logRequest` がそれらをすべて書き換える。組み込みを意図していた箇所では、標準 effect をそれ自身の名前で emit する。`kumiki rename` はどの effect のために書かれたかを問わずすべての使用を書き換えるので、組み込みのために書かれた `emit` も改名後の effect を指すようになる。その `E0202` は残り、rename は前からあったエラーとして一覧に並べる。その `emit` では組み込みの名前に書き戻す。標準 effect を書き写しただけの宣言（`effect navigate cap=nav.push in={path: Text, …}`）は改名せずに削除する。標準 effect に宣言は要らないからである：`kumiki remove <file> effect.navigate` は宣言だけを削除してその使用を残し、それらは以後組み込みのものになる（[AI 編集 §9.4.1](./ai-edit.md#_9-4-1-pre-check-at-op-issuance)）。組み込みが受け取らない引数を渡す `emit` か `app.init` のエントリがあるとき、または `app.caps` に組み込みの capability が無いときは拒否する。標準 effect の名前で複数の effect を宣言したプログラムでは、1 つずつ改名するか削除する。残りの宣言の `E0234` は編集を妨げない。

### E0239 `negative-theme-length`

`theme` が、`spacing` トークン・`radius` トークン・`typography.size` トークン・`breakpoints` の幅のいずれかとして負の数値を書いている（[スタイル §4.2](./style.md#_4-2-design-tokens)）。その数値の位置（`-` から始まる）で、数値ごとに 1 件報告する。

> `theme "<name>": spacing "<key>" is <n>, but a spacing token is 0 or more — pad and gap drop a negative length; write a negative margin in the tile's own style block (see docs/spec/style.md)`
>
> `theme "<name>": radius "<key>" is <n>, but a radius token is 0 or more — radius drops a negative length; write a length of 0 or more (see docs/spec/style.md)`
>
> `theme "<name>": typography size "<key>" is <n>, but a font size token is 0 or more — size drops a negative font size; write a font size of 0 or more (see docs/spec/style.md)`
>
> `theme "<name>": breakpoint "<key>" is <n>, and a minimum viewport width cannot be negative, so "<key>" is not a breakpoint at all — write a width of 0 or more (see docs/spec/style.md)`

`spacing`・`radius`・`typography.size` のトークンとブレイクポイントの幅は 0 以上であり、この 4 つのどれでも数値は px である。`pad`・`pad-x`・`pad-y`・`gap`・`gap-x`・`gap-y` は spacing トークンをパディングかギャップに、`radius` は radius トークンを角の半径に、`size` はフォントサイズのトークンをフォントサイズに解決し、どれも負にはなれない：`nudge: -4` は `pad: "nudge"` に `padding: -4px` という宣言を与えるが、これは正しい CSS ではないのでブラウザはそれを捨て、タイルにはパディングが付かない。同じように、`soft: -4` に対する `radius: "soft"` はその prop が無いときの角のまま、`tiny: -4` に対する `size: "tiny"` はその prop が無いときのフォントサイズのままになる。`style` ブロックは同じ spacing トークンを `@spacing.nudge` として読める（[スタイル §4.3](./style.md#_4-3-トークン参照)）。そこでは `-4px` は正しい `margin-top` になるが、この規則はどこで読まれるかによらずトークンのものである：負の長さは `style` ブロックそのものに書く。`@radius.soft` や `@typography.size.tiny` として読む radius やフォントサイズのトークンも同じである。負のブレイクポイント幅はブレイクポイントではない（[スタイル §4.5](./style.md#_4-5-responsive)）。それでもそのキーでは既定値に取って代わるので、`md: -500` は `md` を動かすのではなく消し、`{base: …, md: …}` のマップは `md` の値に解決されることがなくなる。いずれも実行時のエラーではなく、ページが少しずれて見えるだけなので、`check` 以外にこれを名指すものは無い。

検査するのは `spacing`・`radius`・`typography.size`・`breakpoints` の直下の数値だけである。`breakpoints` の下でそれより深く入れ子になった数値は幅ではない。ほかの 3 つの下でそれより深く入れ子になった数値（`spacing: {tight: {x: -4}}`）は prop が名指せるトークンではないが、`style` ブロックからは `@spacing.tight.x` としてなお届き、この検査はそれを読まない。`typography` のそれ以外（`family`、`weight`、`line-height`）は長さを持たないので検査しない。文字列も読まないので、`nudge: "-4px"` と `md: "-500px"` は同じ誤りだが報告されない。アプリが名指しているかどうかにかかわらず、すべての `theme` を検査する。`app.theme` の slot は実行中にそのどれでも選べるからである（[スタイル §4.6](./style.md#_4-6-dark-mode)）。

**修正**：長さ・サイズ・幅を 0 以上で書く（`nudge: 4`、`soft: 4`、`tiny: 11`、`md: 500`）か、キーを省いて既定値を残す。外側へ引き寄せたいタイルは、負の長さを自身の `style` ブロックに書く（`style: {margin-top: -4}`）。そこではそれはトークンではなく CSS プロパティそのものの値なので、theme とともには変わらなくなる。

### E0240 `reserved-field-name`

レコードのフィールドが `_tag` という名前である。レコード型でもレコードリテラルでも同じである：`type R = {_tag: Text, n: Int}`、ペイロード・slot・`fn`・effect・tile・property-test の `for-all` のレコード型、そして式がレコードを作るどの位置の `{_tag="a", n=1}` も（`.copy(_tag="b")` を含む）。そのフィールドの位置で、そう名付けたフィールドごとに 1 件報告し、同じ名前を 2 回書いたときは [E0008](#e0008-duplicate-clause-duplicate-key-duplicate-field-duplicate-param-duplicate-variant) と並んで報告する。

> `Record field "_tag" is reserved: the runtime marks a variant with a field of that name, so a record that has one is read as a variant. Name the field something else — "tag"`

実行時、バリアントは `_tag` フィールドにその名前を持つレコードであり — `Some(1)` は `{_tag: "Some", _0: 1}` — ランタイムはこのフィールドでバリアントとレコードを見分ける。そのため、このフィールドを持つように書かれたレコードはバリアントとして読まれる。`show` はバリアントをそのタグとして描画し（[stdlib.md §2.2.7](./stdlib.md#_2-2-7-int-float)）、`show` を通して値を描画するものはすべてこの形で描画する：片側が `Text` の `+`、tile のテキスト。そのため `{_tag="a", n=1}.show` は `a` になってしまう。`{tag="a", n=1}.show` は `{tag: "a", n: 1}` である。

プログラムが書いていないデータはここでは検査しない：`Decoder.Json(T)` はレコードを、その型が宣言しないキーを `_tag` も含めてすべて除いて読むので（[http.md §6.1.4](./http.md#_6-1-4-decoder-型)）、`Decoder.Json(T)` が読むレスポンスや保存された値は、それを持っていてもレコードとして読まれる。

拒否されるのは `_tag` という名前だけである。`tag`・`_tags`・`_Tag`・`_0` はそれぞれ別の名前であり、キーがテキスト `"_tag"` の Map はフィールドを名付けていない。

テストのキーのうち、テストのセクション・アプリの slot・effect を名付けるものもフィールドではない。`given` と `expect`、そして `given.slots`・`expect.slots`・`expect.slots-equal`・`mocks`・`given.mocks` のキーはそうした名前なので、`_tag` という名前の slot や effect もその名前でテストできる。それらのキーの下の値は他の場所と同じく検査される。`given.in` と `given.event` のペイロードはテストが作るレコードなので、そこで `_tag` と名付けたフィールドは E0240 である。

**修正**：フィールドを改名する — `tag`・`kind`、あるいは何を持つかを言う名前に — 型の中でも、それを意図していたすべてのリテラルとフィールドの読み出しでも。

### E0242 `parse-skips-refinement`

`Option(U)` が宣言された位置に `parse` が書かれ、それがテキストを、`U` の持つ refinement を持たない型として読む：`type Cents = nominal Int where positive` のもとで `slot p : Option(Cents)` に `p := t.parse-int` と書いた場合である。読み取りとは `T.parse(t)`（[stdlib.md §2.4.3](./stdlib.md#_2-4-3-型変換)）と、`Int.parse`・`Float.parse` と同じに読む `t.parse-int` / `t.parse-float`（[stdlib.md §2.2.6](./stdlib.md#_2-2-6-text)）であり、後ろに引数を書いても書かなくても同じである。宣言された型が届く位置であればどこでも、読み取りの位置で報告する：slot への書き込み、フィールドパスへの書き込みや slot の初期値、`if` の分岐、`match` の arm、`let … in` の本体、レコードのフィールド、リストの要素、答えが要素になる `List` や `Option` の `.map` のフラグメント（`Option` として読める自作の union もその `Option` として扱う。[E0201](#e0201-type-mismatch) を参照）、バリアントのペイロード、`fn` の引数や結果、`emit` のペイロード、tile の `in`、テストの `given`。引数が `Text` でない `T.parse` は引数の位置の [E0201](#e0201-type-mismatch) であり、これではない。

> `This parse reads its text as <T>, but an Option(<U>) is required here, and <T> does not carry the refinement "<refinement>" of <U>, so it can answer Some for text that <U> refuses, and a <U> would hold a value its type refuses. Read it with <U>.parse, which answers None for that text`

名前を挙げる refinement は、`U` の連鎖に書かれた順で最初の、`T` が持たないものである。refinement を持つとは書かれたとおりに持つこと、つまり同じ述語を同じ引数で持つことなので、`type Upto = Int where between(1, 50)` による読み取りは、それが読む値がすべて通るとしても、`Int where between(1, 99)` が必要な位置では報告する。そこでの `Upto` のように、`T` が同じ述語の refinement を別の引数で持つとき、`U.parse` は `T.parse` とは別のテキスト（広いことも狭いこともある）を読むので、最後の文は両方を示す：`Upto carries "between(1, 50)" instead: declare this place as Option(Upto) to keep that reading, or read it with <U>.parse, which answers None for that text`。`U` に `.parse` を書ける名前がないとき — `Option(Int where positive)` のように宣言された型の中に書いた `where`、またはジェネリックの適用 — メッセージは `for text that type refuses, and that type would hold a value it refuses` と言い、`read it with <U>.parse` の代わりに ``declare the type with `type` and read it with that name's parse`` を求める。

`t.parse-int` が `"-5"` から読む `Some(-5)` がその後どうなるかは、入る位置による。`Option(U)` を持つ slot は、書き込みのたびに `Some` のペイロードを `U` の refinement に照らす（[runtime.md §10.3.3](./runtime.md#_10-3-3-batching)）ので、slot への書き込みでは reducer のバッチ全体を拒否させる：どの slot も書かれず、`emit` もされない。それ以外では何も照らさない：slot の初期値は照らされず（同じ節）、`emit` のペイロード、tile の `in`、`fn` の引数や結果、テストの `given` には照らすものがないので、そこでは `-5` を持つ `Cents` が、その型が受け取ったかのように先へ渡される。どちらの場合も、`Cents.parse(t)` は読んだ値を `positive` に照らし、そのテキストには `None` を答える（[stdlib.md §2.4.3](./stdlib.md#_2-4-3-型変換)）ので、その位置は自身の型が受け取る値を得る。どちらの書き方も型は合っており、そうなるのは一方だけなので、もう一方を書いた位置で拒否する。

ここで拒否するのは読み取りだけである。すでに `Option(Int)` である値 — slot、`fn` の結果、`let` の名前、`.map` が先へ運んだ読み取り（`t.parse-int.map($1 + 1)`）— は、`Int` が `Cents` に入るのと同じく `Option(Cents)` に入り（[language.md §1.3.5](./language.md#_1-3-5-型の一意化)）、その refinement は書き込みのときに判定される（[language.md §1.6.4](./language.md#_1-6-4-不変条件) 不変条件 6）。読み取りの型が `U` の持つ refinement をすべて持つとき — `U.parse` 自身や、`type Pos = Int where positive` のもとでの `Pos.parse` — や、`U` が refinement を持たないとき — `Option(Int)` への、あるいは `type Plain = nominal Int` のもとで `Option(Plain)` への `t.parse-int` — も報告しない。

**修正**：テキストを、その位置が持つ型として読む：`p := Cents.parse(t)`。型の中に書いた refinement には、先に `type` で型を宣言する。同じ述語による読み取りを保つには、その位置を読み取りの型で宣言する。

### E0243 `bind-on-no-control`

`bind=` が、それを lower しない呼び出しに書かれている。slot を bind するのは書き戻しを行うコントロール —— `input`・`textarea`・`select`・`slider`・`check`・`switch`・`radio`・`editable`（[フォーム §5.1.1](./forms.md#_5-1-1-elements-that-support-bind)）—— だけなので、それ以外の builtin でも、プログラムが定義する tile でも、この引数はどこにも届かない。

> `"bind" on <builtin>() is dropped: only input, textarea, select, slider, check, switch, radio and editable write to a slot. Remove it, or bind one of those (see docs/spec/forms.md)`
>
> `"bind" on <Tile>() is dropped: a call does not pass it on to the control the tile renders. Write it on the control in the body of <Tile> (see docs/spec/forms.md)`

2 つ目の形は、tile が何を描画するかにかかわらず成り立つ。`bind=` は builtin が描画に使う自身の引数の 1 つであり、それらは呼び出し側からマージされない（[言語 §1.7.3](./language.md#_1-7-3-event-handler-props)）：`tile EmailField = input(type="email")` に対する `EmailField(bind=email)` のフィールドは空のまま描画され、入力しても何も書き込まれない。そこに書いた `value` や `placeholder` と違い、データとして `$el` に届くこともない。

名前付き引数でも `{…}` ブロックでも、呼び出しが書いた `bind` のそれぞれの位置で報告する。引数は丸ごと移すか取り除くものなので、その中身は検査しない。

**修正**：`bind=` をコントロールに書く：`tile EmailField = input(bind=email, type="email")`。同じフィールドを複数の場所に対して表示する tile は、キーを入力に取り、それを通して bind する：`tile TitleField in=Text = input(bind=notes[$1].title)` を `TitleField("a")` と呼ぶ。編集せずに値を表示するだけなら、内容として渡す：`text(email)`。

### E0244 `reserved-attribute`

prop が `data-kumiki-…` と綴られている。`data-*` と綴った prop はその要素の属性になり（[stdlib §2.3.10](./stdlib.md#_2-3-10-props-の共通仕様)）、`data-kumiki-` で始まる名前は、ランタイムが書いて読み戻すものである：`data-kumiki-tile` はページの中で tile の種別を見分けるもの、`data-kumiki-test` は `test-id`、`data-kumiki-variant` はボタンの `variant` を持つ。プログラムが書くと、ランタイムのものを置き換えてしまう。

> `"data-kumiki-tile" is named as the attributes the runtime writes and reads back are: name it without "kumiki-" (see docs/spec/stdlib.md)`

builtin の呼び出しでも user tile の呼び出しでも、どちらの書き方でも、名前の位置で報告する。HTML は `data-Kumiki-tile` を同じ名前として読むので、大文字小文字は区別しない。`data-kumiki` そのものは自由に使える。

**修正**：属性に自分の名前を付ける：`data-tile`。テストが選択に使うものなら `test-id` を、ボタンの `data-kumiki-variant` なら `variant` を書く。

### E0245 `event-bind-out-of-scope`

reducer が `$el` または `$event` を読んでいるが、その reducer を呼ぶものの中に、それを渡さないものがある。`ui.*` のトリガは両方を束縛し、`app.error` と `route.error` は `$event` を束縛する。それ以外のトリガはどちらも束縛しない（[言語 §1.6.5](./language.md#_1-6-5-positional-binding)）。

> ``"$event" is the payload of a ui event, an app.error or a route.error, and `load.ok` carries none, so every field off it reads undefined. Name what the effect hands over in the trigger: on=load.ok($value, $input)``
>
> ``"$el" is the props of the tile a ui event fired on, and a link's `prefetch` calls this reducer without one, so every field off it then reads undefined``

この検査がないと、読みは空オブジェクトに落ちる：`load.ok` の reducer の `label := $event.value` は `Text` の slot に `undefined` を格納し、`timer` の reducer の `todos[$el.id]` は `undefined` というエントリに書き込む。

reducer の body は 1 つしかないので、呼び出すものすべてに合わせて検査される。`onYes` か `onNo` でその reducer を名指しする `confirm` はどちらも渡さず、link の `prefetch` は `$route` だけを渡す。tile のハンドラ prop は両方を渡すが、それで束縛しないトリガの分が埋まるわけではない。`let` やパターンが束縛した名前はその束縛であり、報告されない。

**修正**：effect の reducer では、結果と入力にトリガで名前を付ける：`on=load.ok($value, $input)`。それ以外では slot を読む：イベントが運ぶ値を `ui.*` の reducer で `emit` や `confirm` の前に slot へ書き、ここではそれを読む。

### E0246 `untyped-fold-init`

`fold` が、何も型を与えない `{}` から始まっている。`{}` は空の `Map` でも空の `Set` でも空のレコードでもあるので、アキュムレータがそのどれなのかは、`fold` が置かれた位置、式断片が `$1` に対してすること、式断片がその代わりに返すもののどれかから決まる（[stdlib §2.2.3](./stdlib.md#_2-2-3-list-t)）。`xs.fold({}, if $2 > 9 then $1.remove($2) else $1).size` ではどれからも決まらない：`.remove` も `.size` も、`Map` と `Set` の両方にある。

> `` `fold` starts from {}, the empty Map, Set and record alike, and nothing says which this one is — start from a value with a type, such as `empty()` with `fn empty() -> Map(Text, Int) = {}` ``

`[].fold({}, $1.insert($2, 1))` のように、Map か Set であることはメンバーから決まり、キーの型だけが決まらないときは、メッセージがそう述べる：キーはテキストとして格納され、その型の値として読み戻されるのは、型がわかっているときだけである。

> `` `fold` starts from {}, and nothing says what the keys of this Map are — start from a value with a type, such as `empty()` with `fn empty() -> Map(Text, Int) = {}` ``

報告されるのはそうした `{}` のそれぞれの位置であり、init そのもののことも、そのフィールドや要素のこともある。レシーバか式断片が自身で報告される `fold` には、これを加えない。

**修正**：空の値を宣言し、そこから始める：`fn empty() -> Set(Int) = {}` と `xs.fold(empty(), …)`。`fold` が `fn` の結果そのものなら、`fn` の `->` を書けば足りる。

### E0247 `refused-literal`

reducer が、場所の refinement が拒否するリテラルをその場所に書いている：`slot volume : Int where between(0, 11) = 5` に対する `volume := 50`。この書き込みに届いた実行は、プログラムがそのとき何を持っていても、書いた slot と発行した effect ごと丸ごと破棄される（[runtime.md §10.3.3](./runtime.md#a-batch-commits-all-or-nothing)）。

> `Slot "<slot>" cannot hold <literal> here (<refinement>), so this write discards all the reducer writes and emits. Write a value the refinement takes (see docs/spec/forms.md)`

リテラルとは、代入の中に書かれたテキストまたは数値である。それが届く場所で判定する：書かれた slot またはパス、書かれたエントリのキー、リテラルのフィールド・ペイロード・要素・エントリ、`if` や `match` の枝、`let … in` の本体、そして `push`・`add`・`concat`・`union`・`merge`・`insert`・`update`・`copy` が値に入れるもの。読むのはリテラルだけである：名前・呼び出し・演算子から来る値（`volume := level`、`volume := volume + 1`）は、書かれるときに判定される。

slot の宣言時の初期値が同じ場所に持つ値は拒否されない（[runtime.md §10.3.3](./runtime.md#a-write-may-put-the-default-back)）ので、`slot title : Text where nonempty = ""` に対する `title := ""` はエラーではない。そこにある初期値が別の値なら、メッセージは最後にそれを挙げる：`…, or put back "x", which the slot's declared default holds here`。初期値をプログラムが計算するところでは、何も報告しない。List・Set・Map の行には戻るべき初期値がないので、空の行は報告され、メッセージはその置き場所を示す：`An entry that starts out empty is kept in a slot of its own, as that slot's default, and added once it is filled in`。

**修正**：型が受け取る値を書く。空の値から始めてそこに戻るなら、それを slot の初期値にする。空で始まる行については [forms.md §5.2.3](./forms.md#_5-2-3-clearing-a-form-and-adding-an-empty-row) を参照。

### E0248 `invalid-union-tag`

型の `tag=` は、JSON でバリアントの名前を持つキーを、そのバリアントが持つレコードのフィールドの隣に置く（[型レイヤ](./language.md#the-key-of-a-union-s-tag-in-json)）。この定義にはその場所がない：union でない、バリアントがレコード 1 つ以外のものを持つ、持っているレコードに同じ名前のフィールドがある、またはキーが `""` かランタイム自身の `_tag` である。

> `tag= names the key that holds a union's variant, but "<type>" is <T>: write it on the definition that lists the variants`
>
> `Variant "<tag>" of "<type>" carries <T>, which has no fields to stand beside the "<key>" that tag= names: carry one record, or nothing`
>
> `Variant "<tag>" of "<type>" carries a record with a field "<key>", the key tag= names for the variant`
>
> `tag="<key>" on "<type>" is the key the runtime marks a variant with`

キー、またはバリアントの位置で報告する。型パラメータは、レコードでない型にも適用できるのでレコードではない：`Added({item: T})` のようにレコードに入れて持つ。

**修正**：ペイロードにフィールドを与え（`Circle(Float)` は `Circle({r: Float})`）、`tag=` は右辺にバリアントを並べた `type` に書く。どの API も読まない union なら `tag=` を外す。

### E0249 `refused-default`

フィールドの既定値（[型レイヤ](./language.md#a-field-s-default)）が、そのフィールド自身の `where` に拒否されるリテラルである。デコードしたレコードはその述語で検査されるので、そのフィールドを持たないレコードはどれもデコードに失敗する。それを防ぐのが既定値の役目である。

> `The default of "<field>" is refused by its type, <T> (<predicate>), so every record without the field fails to decode. Give a value the type takes, or make the field an Option`

```kumiki fragment
type Todo = {id: Text, title: Text where nonempty = ""}
```

既定値の位置で報告する。`fn` 呼び出しのように計算される既定値は、読むときに述語で検査される。

**修正**：述語が受け入れる値を書く：`title: Text where nonempty = "untitled"`。ない値の代わりになる値がなければ、フィールドを `Option` にする。`Option` は既定値がなくても `None` として読まれる。

### E0250 `undecided-json`

HTTP effect が送る値が 2 つの型のものであり、JSON がそれを一方では別の形で書く（[値の JSON](./http.md#the-json-of-a-value)）：`Json({level: None})` の `None` は、`Option` なら `null`、プログラム自身の `type Level = None | Rough` なら `"None"` である。2 つの union が宣言するバリアントを本文に書いたときと、`let both = [a, b] in both` の要素のように、`tag=` だけが違う 2 つの union のどちらでもありうる値で報告する。

> `JSON writes "None" one way for Option and another for Level, and nothing here says which it is: build it in a fn whose result type is the one meant (see docs/spec/http.md)`

```kumiki fragment
type Level = None | Rough
fn noLevel() -> Level = None

effect save cap=http.post in=Unit out=Result(Unit, HttpError)
    map-request={url: "/levels", body: Json({level: noLevel()})}    # {"level": "None"} を送る
```

**修正**：どちらであるかを言う型から値を取る：その型を結果に持つ `fn`、または effect の `in=` のフィールドである。2 つの union の値を並べるリストは、`Json([a, b])` のように本文に書き下せば、要素がそれぞれ自分の型で書かれる。

## E03xx — ケイパビリティと純粋性

### E0301 `missing-capability`

effect が要求するケイパビリティが `app.caps` で宣言されていない。要求元は effect 自身の `cap=`、または `navigate` / `toast` のような[標準 effect](./stdlib.md#_2-6-標準-effect)（プログラム側で宣言しないもの）が登録されているケイパビリティである。DOM ランタイムはどちらも同じように制限する — 宣言されていないケイパビリティの effect は拒否され、拒否は報告される（[runtime.md §10.4.2](./runtime.md#_10-4-2-capability-check)）。この検査がないと emit はコンパイルもマウントも通り、プログラムが動かないことは実行時の panic で初めて分かる。

> `Effect "<effect>" requires capability "<cap>" which is not declared in app.caps`

**修正**：`app.caps` に必要なケイパビリティを追加する。能力モデルの詳細は [ライフサイクル](./lifecycle.md)。

### E0302 `unknown-capability`

`app.caps` のエントリが、標準ケイパビリティ（[標準ケイパビリティ](./stdlib.md#_2-5-standard-capabilities)）でも `kumiki.caps.json` マニフェストで登録されたものでもない。

> `Unknown capability "<name>" in app.caps — use a standard capability or register it in kumiki.caps.json (registered capabilities come from <マニフェスト>)`
>
> `… (no kumiki.caps.json found; searched: <ディレクトリ>, <ディレクトリ>)`

括弧の中は、読まれたマニフェスト、または見つからなかった場合に探索したディレクトリを近い順に挙げる。メッセージの一部なので、このエラーを報告するどのツールも同じことを言う。MCP ツールや playground にテキストとして渡したソースには探索するディレクトリがなく、メッセージは括弧の前で終わる。

**修正**：標準ケイパビリティを使うか、綴りを直すか、`kumiki.caps.json` にカスタムケイパビリティを登録する（`.kumiki` ファイルの隣でも、プロジェクトルートまでの任意の階層でもよい）。詳細は [標準ケイパビリティ](./stdlib.md#_2-5-standard-capabilities)。

### W0225 `manifest-outside-project` (warning)

`app.caps` が名指すケイパビリティを、どのプロジェクトにも属さない `kumiki.caps.json` だけが登録している：マニフェストは `.kumiki` ファイルより上のディレクトリにあり、そのディレクトリにもそれより上にも `package.json` がない。

> `app.caps takes "<name>", "<name>" from <マニフェスト>, which belongs to no project: there is no package.json beside it or above it — add one beside it if the manifest is this program's, or write the program's own manifest beside the .kumiki file`

マニフェストの探索はプロジェクトルートで止まるが、プロジェクトに属さないファイルにはルートがないので、ファイルシステムのルートまで続く（[標準ライブラリ §2.5](./stdlib.md#_2-5-standard-capabilities)）。そのため、ホームディレクトリに置き忘れたマニフェストは、その下にある単独の `.kumiki` ファイルすべてにケイパビリティを登録する。ファイルはここでは通り、別のマシンでは [E0302](#e0302-unknown-capability) で失敗する。

報告は `app` の位置で 1 度だけ行い、そのマニフェストから受け取っているケイパビリティをすべて挙げる。`app.caps` がどれも受け取っていなければ、マニフェストがなくてもプログラムは同じに読まれるので、何も報告しない。プロジェクトの中にあるマニフェストと、プログラムの隣にあるマニフェスト（`.kumiki` ファイルの隣。複数のファイルに分けたプログラムなら、そのディレクトリの中か隣）についても報告しない。

他の警告と同じく、`check` もビルドも失敗させない。

**修正**：このプログラムのためのマニフェストなら、その隣に `package.json` を置く。そのディレクトリがプロジェクトルートになる。そうでなければ、プログラム自身の `kumiki.caps.json` を `.kumiki` ファイルの隣に置く。

### E0303 `invalid-cancel-target`

`cap=http.cancel` を持つ effect の宣言が必要な形（`in=EffectId out=Unit`）になっていない、または cancel パスでサイレントに無視される属性（`policy` / `retry` / `map-request`）を宣言している。cancel capability は id でキャンセルし何も返さないため、リクエスト単位の挙動を宣言するのはユーザ意図と挙動の乖離になる。

> `effect "<name>" with cap=http.cancel must declare in=EffectId out=Unit`
>
> `effect "<name>" with cap=http.cancel cannot declare a policy`
>
> `effect "<name>" with cap=http.cancel cannot declare retry`
>
> `effect "<name>" with cap=http.cancel cannot declare map-request`

**修正**: `in=` / `out=` を `in=EffectId out=Unit` に直し、`policy=` / `retry=` / `map-request=` 句があれば削除する。あるいは `cap=http.cancel` を外す。[HTTP Cancellation](./http.md#_6-4-cancellation) を参照。

### E0304 `derived-slot`

slot の初期値がほかの slot——あるいは自分自身、あるいは runtime の `route` slot（直接でも `fn` 呼び出し越しでも）——を読み取っている。導出 slot は禁止されており（[store 層の不変条件](./language.md#_1-4-2-不変条件) 不変条件 4）、`init-expr`（[store 層の構文](./language.md#_1-4-1-構文)）が受け付けるのはリテラル・レコードリテラル・コレクションリテラル・組み込み呼び出しのいずれかで、そのどれも slot を名指ししない。

> `Slot "<name>" reads slot "<other>" in its initial value; derived slots are prohibited — compute it in a fn instead`
>
> `Slot "<name>" reads "route" in its initial value; derived slots are prohibited, and this one cannot be computed at all: initial values are evaluated while the module loads, and the runtime installs the route during the mount that follows. Take the route from a route.enter reducer, which runs with the route the app landed on`
>
> `Slot "<name>" reads "<read>" through "<fn>" (<fn> → … → <read>) in its initial value; …`

型のフィールドの既定値（[型レイヤ](./language.md#a-field-s-default)）にも同じ規則を適用する。その型を読む場所ならどこでも、デコーダが既定値を読むからである：

> `Type "<name>" reads slot "<other>" in the default of a field; a default is part of the type, so it stands on its own: write a literal, or set the field in the reducer that takes the decoded value`

低水準化もこの不変条件と一致している：slot の読み取りはライブ値テーブルの参照として出力されるが、そのテーブルは slot テーブルより先ではなく、slot テーブルから作られる。したがって slot を読む初期値は、2 つの slot をどちらの順で宣言しても例外になる——宣言順が決め手ではない。どこで例外になるかは、初期値がどれだけ計算するかによる。`slot b : Int = a` のような素の読み取りはそのまま slot テーブルに書かれるので、モジュールのインポート中に例外になり、何もマウントされない。`a + 1` のようにそれ以上を計算する初期値は、その throw を保持する場所で計算される。マウントがその throw を slot の位置で報告し、アプリは開始しない（[store 層の構文](./language.md#_1-4-1-構文)）。どの初期値も slot を読めない以上、初期値どうしの循環は書きようがなく、専用のコードも持たない。

**`route` もここでは slot であり、そもそも計算できない。** runtime は `route` をマウント中に、つまりすべての初期値が評価された後にライブ値テーブルへ設置する。したがって初期値が何かを導出しようにも、まだ route が無い。通常の導出 slot への助言も役に立たない：初期値から呼んだ `fn` は同じ slot テーブルの中で評価されるので、同じく存在しない route に行き着く。route を読む `fn` は、マウント後に走る場所ならどこでも正しい——それが成り立たないのはここと `app.init` の引数だけである（[E0120](#e0120-route-in-app-init)。同じ規則の隣の位置）。初期値からそうした `fn` を呼ぶと、E0120 と同じく呼び出し位置で、読み取りに至る `fn` の連鎖とともに報告される。`<read>` は連鎖の最後の本体が読む綴り、`route` または `$route` である。そのためメッセージは「compute it in a fn」を省き、`route.enter` の reducer を案内する。この検査がないと、`slot at : Text = route.path` も、`fn here() -> Text = route.path` を伴う `slot at : Text = here()` も綺麗にコンパイルが通り、初期値の計算が `Cannot access '_live' before initialization` を投げ、マウントがその throw を slot の位置で報告して組み込みの panic 表示を出すので、アプリは開始しない（[store 層の構文](./language.md#_1-4-1-構文)）。初期値に書いた `$route` は未定義の名前（[E0103](#e0103-undef-ref-undef-slot)）である——初期値をペイロード付きで適用するものはない。`route` という名前のローカル束縛や `fn` 引数はその束縛であって slot ではない。`now` は slot ではなくモジュールのインポートから来るので、初期値から読んでよい。

**修正**：slot 自体は単独で成り立つ値にし、導出形は導出計算のための層である `fn` で計算する。起動時に 1 度だけ導出したい値なら `route.enter` の reducer に置く——route の場合はそこが唯一の場所である。その reducer は着地した route で走り、以後の到着のたびにも走る。

### E0305 `fn-impurity`

`fn`（純粋関数）が slot を読み取っている。`fn` は引数のみに依存しなければならない。

> `fn "<name>" must not read slot "<name>"`

**修正**：必要な slot 値を引数として渡す。

同じコードは純粋性のもう一方も扱う：reducer の body **以外のどこか**に式として書かれた `emit` である — `fn`、tile、slot の初期値、`effect` の `map-request`、`app.init` の引数（[言語 §1.12.1](./language.md#_1-12-1-when-init-arguments-are-evaluated)）。いずれも effect キューを持たない文脈で評価されるので、dispatch の行き先が無い。

> `emit "<name>" used as an expression is only allowed inside a reducer body`

**修正**：`emit` を reducer の中へ移す。`app.init` のエントリはそれ自体が dispatch なので、effect を引数ではなくエントリそのものとして書く。

### E0306 `err-type-not-text`

storage / session / indexed の capability の effect が、`Text` でない `E` を持つ `out=Result(T, E)` を宣言している。これらの effect は `E` の宣言にかかわらず失敗のメッセージ、つまり `Text` で失敗し（[ストレージ Effect](./http.md#_6-7-storage-effects)）、`.err($e, _)` は `$e : Text` を束縛する（[位置束縛](./language.md#_1-6-5-positional-binding)）。`E` が `{message: Text}` なら `$e.message` は `undefined` を読み、`E` が `Int` なら `n := $e` は `Int` の slot に文字列を格納することになる。alias 越しに `Text` を名指す `E` は `Text` である。2引数の `Result` でない `out=` は失敗について何も主張しないので、この検査の対象ではない。

> `effect "<name>" with cap=<cap> declares its error as <E>, but <cap> delivers a failure as its message, a Text — declare out=Result(<T>, Text)`

**修正**：エラーを `Text` として宣言し（`out=Result(T, Text)`）、`$e` をそのメッセージとして読む。構造化された失敗が必要なプログラムは、`.err` reducer の中でメッセージから組み立てる。

### E0307 `err-type-not-http-error`

HTTP のリクエストを送る capability — `http.get`・`http.post`・`http.put`・`http.patch`・`http.delete` — の effect が、`HttpError` に代入可能な `E` を持つ `Result(T, E)` でない `out=` を宣言している。リクエストは `out=` が何を言っていても `HttpError` で失敗する（[標準 effect](./http.md#_6-1-2-standard-effect)）。`E` が `Text` なら、テストが mock した失敗を、実行が決して渡さない `Text` として型付けることになり、`app.http` は `HttpError` で失敗すると宣言した effect からしか status を振り向けないので、この effect の 401 で `on-401` の reducer が走ることもない（[401 のグローバル処理](./http.md#_6-3-2-global-handling-of-401)）。`out=Me` のような `Result` でない `out=` は、失敗をまったく宣言していない。別名を介した `HttpError` や、`HttpError` のフィールドのレコードである `E` はこれに当たり、そうした `Result` を別名で名指す `out=` も同じである。どのプログラムも宣言していない型を名指す `out=` は [E0117](#e0117-undef-type) のものでこの検査の対象ではなく、リクエストを送らない `http.cancel` は [E0303](#e0303-invalid-cancel-target) のものである。

> `effect "<name>" with cap=<cap> declares its error as <E>, but <cap> fails with an HttpError — declare out=Result(<T>, HttpError)`
>
> `effect "<name>" with cap=<cap> declares out=<out>, which is no Result, but <cap> fails with an HttpError — declare out=Result(<out>, HttpError)`

**修正**：エラーを `HttpError` として宣言し（`out=Result(T, HttpError)`）、失敗の `status`・`message`・`body` をそこから読む。テストはこの effect の失敗を `HttpError` として mock する：`err({status: 401, message: "HTTP 401", body: None})`。

### E0308 `not-a-storage-write`

`storage.write` または `session.write` の effect が作るリクエストが、ハンドラの受け取る 3 つの形のどれでもない。書き込みの `{key: Text, value: T}`、削除の `{key: Text}`、そして `map-request` を持たず `in=Unit` と宣言した effect であるクリアの 3 つである（[宣言](./http.md#_6-7-2-宣言-localstorage)）。ハンドラはそれ以外のリクエストではすべて失敗し、何も変更しないので、その effect は役目を一度も果たさない。リクエストは effect の入力か、`map-request` が組み立てたものである。

```kumiki
effect persist cap=storage.write in=Map(ItemId, Item) out=Result(Unit, Text)
```

> `effect "<name>" with cap=<cap> is no write, remove or clear: <reason> — a write is {key: Text, value: T}, a remove is {key: Text}, and a clear is in=Unit with no map-request`

`<reason>` は次のどれかである。

- `its input is <type>, which has no field "key"`：`map-request` を持たない effect で、`in=` の位置。
- `its map-request is <type>, which has no field "key"`：それを与える式の位置。`in=Text` での `$1` や、結果が `key` を持たない `fn` がこれに当たる。
- `its map-request names no "key"`：レコードリテラルまたはマップリテラルの位置。`{value: $1}` や `{}` がこれに当たる。
- `its key is <type>, not Text`：キーの値の位置、または型が書かれている位置。`Text` の `nominal` はここでは `Text` である。

`if` や `match` の各分岐と `let` の本体は、それぞれが 1 つのリクエストである。リクエストに無いフィールドは、あるフィールドを列挙する [E0215](#e0215-unknown-record-field) になるので、`{k: $1}` はそのエラーだけになる。キーを計算するマップリテラルのように、ここで型の分からないリクエストはハンドラに任せる。実行時に空になる `key` も同じである。`key` に `Text` を持ちうる `Map` も、実行時にはレコードと同じオブジェクトなのでハンドラに任せる。`Map(Text, Text)` はハンドラに任せ、`Map(ItemId, Item)` は拒否する。

**修正**：値を保存するキーを名指す `map-request` を書く。`map-request={key: "items", value: $1}` のようにする。

### E0309 `incomplete-request`

`storage.read`・`session.read`・`indexed.read`・`indexed.write`・`indexed.delete`・`nav.push`・`nav.replace`・`notification.show`、またはリクエストを送る `http.*` の capability の effect が、ハンドラに必要なフィールドを欠くリクエストを作っている（[リクエストのフィールド](./http.md#_6-6-1-request-fields)）。`app.http` に `base-url` の無いアプリの HTTP のリクエストなら `url`、読み取りなら `key`、IndexedDB を使うものなら `store`、移動なら `path`、トーストなら `kind` と `text` がこれに当たる。ハンドラがそのすべてで失敗するわけではない。キーの無い読み取りは、一度も書かれていないキーの読み取りと同じ `Ok(None)` を返し、`base-url` も `url` も無いリクエストはページ自身を取得する。リクエストは effect の入力か、`map-request` が組み立てたものである。

```kumiki
effect load cap=storage.read in=Text out=Result(Option(Int), Text)
```

> `effect "<name>" with cap=<cap> makes an incomplete request: <reason> — the <request> needs {<field>: <type>, …}`

`<reason>` は次のどれかで、欠けているフィールドをすべて `or` でつないで挙げる。

- `its input is <type>, which has no field "<field>"`：`map-request` を持たない effect で、`in=` の位置。`in=Unit` と宣言した effect もこれに当たる。
- `its map-request is <type>, which has no field "<field>"`：それを与える式の位置。`in=Text` での `$1` や、結果がそのフィールドを持たない `fn` がこれに当たる。
- `its map-request names no "<field>"`：レコードリテラルまたはマップリテラルの位置。`{decode: Decoder.Text}` や `{}` がこれに当たる。

`if` や `match` の各分岐と `let` の本体は、それぞれが 1 つのリクエストである。リクエストに無いフィールドは、あるフィールドを列挙する [E0215](#e0215-unknown-record-field) になるので、`{urll: $1}` はそのエラーだけになる。フィールドはあるが型が違うものは [E0201](#e0201-type-mismatch) である。キーを計算するマップリテラルのように、ここで型の分からないリクエストはハンドラに任せる。そのフィールドを持ちうる `Map` も、実行時にはレコードと同じオブジェクトなのでハンドラに任せる。`key` の無い `storage.write` と `session.write` は [E0308](#e0308-not-a-storage-write) である。

**修正**：そのフィールドを名指す `map-request` を書く。`map-request={key: $1, decode: Decoder.Json(Int)}` や `map-request={url: "/api/notes/{id}", params: {"id": $1}, decode: Decoder.Json(Note)}` のようにする。入力がリクエストそのものである effect は、`in=` でそのフィールドを宣言する：`in={key: Text, decode: Decoder}`。

### E0310 `wrong-answer-type`

effect の `out=` が、その capability の組み込みハンドラが渡さない `.ok` を宣言している。`.ok($v, _)` は `$v` を `out=` が宣言する型で束縛する（[位置束縛](./language.md#_1-6-5-positional-binding)）ので、`Decoder.Text` に対して `Int` を宣言すると、それを読むどの位置でも型検査を通り、本文が `7` のとき `n + 1` は `71` と表示される。各ハンドラが渡すものは次のとおり：

| capability | `.ok` |
|---|---|
| `http.get`・`http.post`・`http.put`・`http.patch`・`http.delete` | `decode` が渡すもの |
| `storage.read`・`session.read`・`key` を持つ `indexed.read` | `decode` が渡すものの `Option`。そのキーに何も保存されていなければ `None` |
| `key` を持たない `indexed.read` | 読んだレコードの `List` |
| `storage.write`・`session.write`・`indexed.write`・`indexed.delete` | `Unit` |
| `nav.push`・`nav.replace`・`nav.back`・`clipboard.write`・`notification.show`・`log.write` | `Unit` |
| `geo.read` | `{latitude: Float, longitude: Float, accuracy: Float}` |

`Decoder.Json(T)` は `T`、`Decoder.Text` は `Text`、`Decoder.Bytes` は `Bytes`、`Decoder.None` は `Unit` を渡す（[Decoder 型](./http.md#_6-1-4-decoder-型)）。

```kumiki
effect avatar cap=http.get in=Url out=Result(Text, HttpError)
              map-request={url: $1, decode: Decoder.Bytes}
effect draft  cap=storage.read in=Text out=Result(Draft, Text)
              map-request={key: $1, decode: Decoder.Json(Draft)}
```

> `effect "avatar" declares its answer as Text, but http.get with Decoder.Bytes answers Bytes — declare out=Result(Bytes, HttpError)`
>
> `effect "draft" declares its answer as Draft, but storage.read answers an Option, None when nothing is stored under the key — declare out=Result(Option(Draft), Text)`

ハンドラが `Option`・`List`・`Unit`・位置を渡すところでそうでない型を宣言すると、`decode` の有無にかかわらず `out=` の位置で報告される。それ以外では、リテラルのリクエストが書く decoder の 1 つ 1 つを `out=` と照合し、decoder が書かれた位置で報告する。リクエストやその `decode` を生む `if` や `match` の各分岐と、`map-request` を持たない effect への `emit` の引数も対象になる。名前が持つ decoder、`fn` が返す decoder、`fn` が組み立てるリクエストは読まない。どこにも宣言されていない型を名指すものなど、それ自体が報告される型は、もう一方とは照合しない。

**修正**：メッセージが示す `out=` を宣言し、キー指定の read が返す `Option` を `match` か `.get-or(…)` で読む。または、宣言した型を渡す decoder を書く。

### W0229 `unhandled-read-failure` (warning)

`storage.read`・`session.read`・`indexed.read` の effect が型で読み（`Decoder.Json(T)`）、読んだ値を受け取る reducer があるのに、`.err` を受け取る reducer がない。

> `Effect "<name>" reads what <cap> holds by a type, and no reducer takes its .err: a value the type refuses, such as one an earlier release stored, looks to the program like none, and the next write replaces it. Add a reducer on=<name>.err($why, _) that keeps the program from writing`

保存されている値は以前の実行が書いたものであり、`T` が今と違う以前のリリースが書いたものかもしれない。今の `T` が拒否する値もストレージには残っている。しかし `.ok` だけを受け取るプログラムは開始時のまま、たいていは空のままになり、最初の保存がそのキーの内容をすべて置き換える（[HTTP §6.7.3](./http.md#_6-7-3-例)）。

effect の位置で報告する。`decode` のない read と `Decoder.Text` の read は、値を拒否する型がないので報告しない。`.ok` を受け取る reducer がない read も報告しない。

**修正**：失敗を受け取り、保存されている値をどうするかをユーザが決めるまで、保存につながる操作を出さない：`reducer failed on=loadTodos.err($why, _) do= load := Unreadable($why)`。型を変えても失敗しないようにするには [HTTP §6.8.4](./http.md#_6-8-4-when-a-stored-type-changes) を参照。

### E0311 `err-type-not-message`

`nav.push`・`nav.replace`・`clipboard.write`・`geo.read` の effect が、`{message: Text}` でない `E` を持つ `out=Result(T, E)` を宣言している。ランタイムは `E` の宣言にかかわらず、`message` だけを持つレコードでこれらを失敗させる（[標準 capability](./stdlib.md#_2-5-standard-capabilities)）。`E` が `Text` なら `why := $e` は `Text` の slot にレコードを格納し、`E` が `HttpError` なら `$e.status` は `undefined` を読むことになる。alias 越しに `{message: Text}` を名指す `E` は、そのレコードである。2引数の `Result` でない `out=` は失敗について何も主張しないので、この検査の対象ではなく、`.err($e, _)` は `$e : {message: Text}` を束縛する。

```kumiki
effect copy cap=clipboard.write in=Text out=Result(Unit, Text)
```

> `effect "<name>" with cap=<cap> declares its error as <E>, but <cap> delivers a failure as {message: Text} — declare out=Result(<T>, {message: Text})`

**修正**：エラーを `{message: Text}` と宣言し、`$e.message` を読む。

### W0230 `capability-without-provider` (warning)

ランタイムが名前だけを持ち、実装を持たない標準 capability（[標準 capability](./stdlib.md#_2-5-standard-capabilities)）を使う effect がある。`clipboard.read`・`crypto.random`・`crypto.hash`・`media.camera`・`media.microphone`・`socket.connect`・`socket.send` と、`app.analytics` のないアプリの `analytics.send` がこれに当たる。アプリをマウントするページがその provider を渡さない限り、呼び出しはすべて `{message: "Capability <cap> has no provider"}` で失敗する。

> `effect "<name>" fails on every call: the runtime has no <cap> of its own — give mount() a provider for it and list "<cap>" in kumiki.caps.json (see docs/spec/stdlib.md)`
>
> `effect "<name>" fails on every call: the runtime has no analytics.send of its own — give mount() a provider for it and list "analytics.send" in kumiki.caps.json, or set app.analytics (see docs/spec/stdlib.md)`

```kumiki snippet
effect paste cap=clipboard.read in=Unit out=Result(Text, {message: Text})
```

effect ごとに 1 件、`cap=` の位置で報告する。コンパイラにはアプリをマウントするページが見えないので、そのページが provider を持つことはマニフェストで述べる。`kumiki.caps.json` に載っている capability については何も報告しない。カスタム capability は必ずマニフェストに載っているので、報告されることはない。

他の警告と同じく、`check` もビルドも失敗させない。`smoke` は、そのような effect を呼び出すと失敗する。

**修正**：`mount` にその capability の provider を渡し（[実装の供給](./stdlib.md#host-capability-providers)）、名前を `kumiki.caps.json` に載せる。`analytics.send` には `app.analytics` でもよい。ページにそのような provider がないなら、effect を取り除く。

### W0231 `unread-input-served` (warning)

サーバーの描画がページに実行を任せる effect の入力に、どこからも読まれないものがある。

> `Effect "<name>" runs only in the page, so a server render sends the page its whole input, where a visitor can read it, and nothing reads <parts>. Leave it out of in=, and emit it with only what is read`
>
> `Effect "<name>" runs only in the page, so a server render sends the page its whole input, where a visitor can read it, and nothing reads $1. Declare in=Unit, and emit it with none`

```kumiki snippet
type Account = {name: Text, token: Text}

effect greet cap=notification.show
             in=Account
             out=Unit
             map-request={kind: "info", text: "Welcome back, " + $1.name}

reducer loaded on=loadMe.ok($me, _) do= emit greet($me)
```

サーバーの描画は `app.init` の連鎖を実行し、`nav.*`・`log.write`・`notification.show`・`clipboard.write`・`geo.read` の effect は、ホストがサーバーにその provider を渡していない限り、ページに任せる（[ランタイム §10.5.1.1](./runtime.md#_10-5-1-1-bootstrap-episode-ssr-hydration)）。そのためにページへ入力を送る。結果の reducer も入力を受け取るので、送るのは入力の全体である。`map-request` が使わないものは画面には出ないが、訪問者はページのソースで読める。上の例では、アカウントの token がそうなる。

effect ごとに 1 件、`in=` の位置で、どこからも読まれない部分（`$1.token`、入力の中のレコードなら `$1.owner.token`）とともに報告する。次のすべてが成り立つときである：

- effect に `map-request` がある。なければ、入力がそのままリクエストになる。
- 連鎖がその effect を emit する。つまり、`app.init` がそれを挙げているか、サーバー自身が実行する effect の結果の reducer がそれを emit する。`app.http` がステータスに対して名指す reducer も含む。クリックだけが emit する effect の入力は、サーバーから送られることがない。
- `map-request` も、`latest-per-key` のキーも、その effect 自身の結果の reducer も（2 つ目の引数を通して）、その部分を読まない。

入力をまるごと渡すところ（`fn` の引数、`let` の値、`.copy` を呼ぶ相手）があれば、全体を読んだものとみなす。入力の中の List・Map・union の値も、読まれていれば全体を読んだものとみなす。したがって、警告がないことは、その入力を配信してよいことを意味しない。読まれる部分もまた配信される。

他の警告と同じく、`check` もビルドも失敗させない。

**修正**：effect が読むものだけを `in=` に宣言し、それだけを渡して emit する。`in={name: Text}` と `emit greet({name: $me.name})` のように書く。入力をどこからも読まないなら、`in=Unit` と宣言する。

## E04xx — モーション

`motion` 定義の閉じた文法の妥当性（[`motion` 定義](./style.md#_4-9-1-the-motion-definition)）。

### E0401 `motion-unknown-property`

keyframe ストップが閉じたアニメ可能集合（`opacity`, `translate-x`, `translate-y`, `scale`, `rotate`）外のプロパティを使うか、数値でない値を与えている。

> `motion "<name>": unknown keyframe property "<prop>" (allowed: …)`

**修正**：対応プロパティを使うか、それで表現する。

### E0402 `motion-invalid-timing`

タイミングフィールドが閉じた集合外：`duration`（ms を表す正の Int か `fast`/`normal`/`slow`）、`easing`（`linear`/`ease`/`ease-in`/`ease-out`/`ease-in-out`）、`iteration`（正の Int か `infinite`）、`direction`（`normal`/`reverse`/`alternate`/`alternate-reverse`） — またはフィールド名自体が未知。小数点つきで書いた数は `Float` なので（[language.md](./language.md)）、`duration: 300.0` や `iteration: 2.0` も `1.5` と同じく集合外である。

> `motion "<name>": easing must be one of …`

**修正**：閉じた集合内の値（またはフィールド）を使う。

### E0403 `motion-malformed`

`motion` に `keyframes` レコードが無いか、keyframes に `from` / `to` ストップが無い（または `from` / `to` 以外のストップを使っている）。

> `motion "<name>" keyframes must include a "to" record`

**修正**：`keyframes: {from: {…}, to: {…}}` を与える。

### W0227 `transition-without-key` (warning)

`for` の行が `transition` を持ち、並び順でしか見分けられない。

> `The rows of this "for" have a transition and no key, so they are told apart by their order: whichever is removed, the last one plays out. Give the row a key of its own, such as {key: <bind>.id.show} (see docs/spec/style.md)`

```kumiki
tile Todos = column(for t in todos card(text(t.title)) {transition: "fade"})
```

ループは、要素が示す文字から各行の key を作る（[ランタイム §10.3.10](./runtime.md#_10-3-10-安定タイル-identity)）。レコード・`Map`・`Set`・variant のペイロードは何も示さないので、そこだけが違う行は「1 番目」「2 番目」「3 番目」としか見分けられない。3 行のうち先頭を消すと、残る 2 行が前から 2 つの要素を使う。文字は上に詰まり、フェードアウトするのは 3 番目の要素になる（[Style §4.9](./style.md#_4-9-アニメーション)）。

報告は `for` の位置で行う。対象は行そのものが `transition` を持つ場合で、`for` が描く呼び出し、そこに書いた `when`・`if`・`match` の分岐、呼び出したユーザータイルのルートのいずれかである。`Text`・`Int`・ペイロードの無い variant のように、自分のすべてを示す要素に key は要らない。`for` に直接書いたリストは、行が消えることがないので報告しない。

警告なのは、transition が終われば行は正しく表示されるからである。

**修正**：要素と一緒に動く key を行に与える：`{key: t.id.show, transition: "fade"}`。

### W0228 `icon-set-missing` (warning)

プログラムが組み込みのアイコンを名指しているのに、ツールチェインが `@kumikijs/icons` を読めない。

> `the built-in icons could not be read, so this icon, and every other that no theme.icons names, is drawn as its name in brackets: <理由>`

セットは、プロジェクトが自分で入れたものか、ツールチェインが伴うものである（[スタイル §4.8.1](./style.md#_4-8-1-組み込みセット)）。`<理由>` は、それを読もうとしたときのエラーである。パッケージが見つからないか、プロジェクトの持つものを読み込めない（そのパッケージが指すファイルが無い場合を含む）かのどちらかで、後者ではそのパスが付く。

報告は、`theme.icons` のどのブロックにもない名前をリテラルで書いた最初の `icon` の位置で 1 度だけ行う。プログラムの使うアイコンがテーマのものだけなら、報告しない。

アプリは動き、欠けるのはアイコンだけなので、これは警告である。`--strict-icons` のもとでは、名前ごとの [E0704](#e0704-unknown-icon) も報告される。

**修正**：Kumiki のパッケージを入れ直すか、`@kumikijs/icons` をプロジェクトに入れるか、名前を `theme.icons` に登録する。

## E06xx — reducer の書き込み規則

### E0601 `duplicate-write`

同一 reducer 内で、同じ slot パス形状（lvalue shape）へ複数回書き込んでいる。1 reducer 1 書き込み（パス形状粒度）の規則に反する。

> `Slot path "<shape>" is written more than once in this reducer`

**補足**：粒度は**パス形状**である。`issues[id].status` と `issues[id].updatedAt` は別形状とみなされ共存できるが、`count` への二重代入は禁止される。

### E0602 `unassignable-member`

lvalue のステップがレシーバ内のどの場所も指していない：フィールドが来るべき位置の**標準ライブラリのメンバー**、または **`Map` でも `List` でもないレシーバへのインデックス**である。lvalue のステップ集合は閉じている（[言語 §1.6.3](./language.md#_1-6-3-lvalue-の意味論)）— フィールド、`Map` または `List` へのインデックス、そして `Option` / `Result` への `.get` だけ — ので、どちらを通しても書き込めない。メンバーのセグメントはリテラルのキーになり、書き込みは slot をレコードで置き換えてしまう。`Text` に対する `name.length := 9` は、slot に `{"length": 9}` を残していた。

> `Cannot assign through ".<member>": it is a member of "<T>", not a field`

例外は `.get` だが、§1.6.3 が定義する範囲に限る。アンラップしないレシーバ — `Map` や `List` — に対する `.get` は他のメンバーと同じであり、同じように報告される。

名前は予約ではなくディスパッチされる：`length` という名前のフィールドを宣言したレコードは、今まで通りそのフィールドへ書き込める。逆にレコードは `.show` を宣言しないので、ディスパッチは標準ライブラリへ落ち、`rec.show := "x"` は他のメンバーと同じく E0602 になる。

メンバーについて、E0602 は「その名前はこのレシーバの**メンバーである**」と述べるので、その文が真であるときにだけ報告される。このレシーバのメンバーではない名前は、`:=` のどちら側でも [E0108](#e0108-undef-member) になる。単に存在しない名前（`name.frist`）と、別のレシーバに属する名前の両方がこれにあたる — `.abs` は `Int` / `Float` のメソッドなので、`Text` に対しては代入できないのではなく未定義である。型が決定できないレシーバ（不透明な型引数など）ではどちらも報告しない。読み側と同じく、動的なレシーバに対する誤ったエラーは沈黙より悪いからである。

ユニオンにはメンバー表が無いので、ユニオンへのステップは名前で判定する。ユニオンが持つメンバー（[E0108](#e0108-undef-member)）は、`show`、ユニオンが名付けている `Option` や `Result` のタグごとの `is-` メンバー、そしてすべての variant がその型のタグであるときの `Option` や `Result` の他のメンバーである。それらは読むときは値が持つ variant に対して dispatch され、その読み取りは報告しない。しかしメンバーは `.get` を除いてパスのステップにならず、ユニオンにはフィールドも無いので、書き込みはこのエラーになる：`type U = A(Int) | Z` のもとで、`u.show := 1`・`u.show["k"] := "x"`・`u.show[0] := "x"` はどれもメンバーの位置の E0602 が 1 つであり、`type Outcome = Ok(Int) | Fail` に対する `o.is-ok := true` も同じである。これが無いと、書き込みは値が持つ variant にメンバーの名前のキーを加えていた。ユニオンに対する `.get` は、ユニオンがそれを持つなら、ユニオンが読まれる `Option` や `Result` の上と同じくステップであり、報告しない。ユニオンのメンバーでない名前は、`U` に対する `u.length` や `u.get` のように、読んでも書いても代わりに E0108 になる。これが無いと、`type O = Some(Int) | Other(Int)` のもとで、`o.get := 9` は `Other(5)` 全体を `9` で置き換えていた。

> `Cannot assign through ".<member>": "<U>" is a union, and a union has no fields — write it whole, as the variant it now holds`

variant のペイロードが何を宣言していても、どちらのエラーも変わらない：ユニオンに書いたメンバーの名前は、ペイロードがそれをフィールドとして宣言していてもこのエラーであり（`type P = Ok({is-ok: Bool}) | Z` に対する `p.is-ok := true`）、ユニオンのメンバーでない名前は、ペイロードが何を宣言していてもユニオンに対して [E0108](#e0108-undef-member) になる（`type P = A({length: Int}) | Z` に対する `p.length := 1`）。

インデックスについては、レシーバの型が分かっていて、それが `Map` でも `List` でもないときに E0602 が報告される — 直接の宣言でも、エイリアスや `nominal` を通しても、フィールド・`List` の要素・`Map` の値・`.get` を経由して到達しても同じである。インデックスは場所 — `Map` のエントリ、`List` の位置 — を指し、それ以外に場所を持つものは無い。Set にあるのは所属だけで場所は無いので、`tags[x] := v` には着地する場所が無い：

> `Cannot assign through an index into "<T>": a Set has members, not places — use .add / .remove / .toggle`

レコード、スカラー、`Option`、`Result`、`Tuple`、ユニオンにも場所は無い：

> `Cannot assign through an index into "<T>": an index names a place only in a Map or a List`

どちらのメッセージも、レシーバの型をプログラムが書いた通りに名指す：`type Tags = Set(Text)` のもとで `Tags` と宣言された slot は `"Tags"`、`Set(Int)` と宣言された slot は `"Set(Int)"` である。

ユニオンへのフィールドやメンバーのステップは名前だけで判定する（[E0108](#e0108-undef-member)）が、ユニオンへのインデックスはすべてここで判定する：メンバー表にユニオンの行は無いが、ユニオンの値はどの variant を持っていても `Map` でも `List` でもない。エラーはそのステップの位置に出て、その後ろに型の不一致は続かない：場所を指さないステップより先のパスには型が無いので、それ以降のステップも右辺も、型と照合されない。この検査が無いと、書き込みは黙って通っていた：`type R = {a: Int}` に対する `r["a"] := "oops"` は `check` を通って Int のフィールドに Text を格納し — `r.a := "oops"` は [E0201](#e0201-type-mismatch) なのに — `Int` や `Text` に対しては、`n[0] := v` は実行時に panic し、`n["a"] := v` はメンバーへの書き込みがそうであったように slot をレコード `{"a": v}` で置き換えていた。レコードや `File` に対して、キーがそのフィールドの一つを名指すリテラルとして書かれていれば、そのフィールドのステップで答える：`— write the field step ".a"`。型が分からないレシーバ — 何にも解決されない型名 — では何も報告しない。その名前は書かれた位置で [E0117](#e0117-undef-type) になる。

Set からの読み取り `tags[x]` も同じステップを踏み、やはり答えるものが無い。こちらは [E0232](#e0232-index-into-set) である。スカラー・`Option`・`Result`・`Tuple`・union からの読み取り `n[0]` も同じであり、こちらは [E0238](#e0238-unindexable-read) である。

**`bind=` の対象**も同じように書き込まれる — コントロールが書き込む場所である（[フォーム §5.1](./forms.md#_5-1-個別入力の双方向束縛)）— ので、そのステップはパスのステップであり、括弧を付けずに書く。呼び出しとして書かれたステップは場所ではなく呼び出しが返す値を指すので、レシーバを問わず対象の先頭で E0602 になる：

> `Cannot bind through ".get()": a bind target is a path, and a call is not a step of one — the unwrap step is written ".get"`

この検査が無いと bind は丸ごと落とされていた：`input(bind=d.get().title)` は `check` も `build` も通り、何にも束縛されていない input が描画された。アンラップのステップは、`:=` の左辺と同じく bind でも `.get` である — `:=` の左辺では、パスのステップは識別子なので `d.get().title := v` は構文として読めない（[言語 §1.6.1](./language.md#_1-6-1-構文)）。

括弧を付けずにメンバーとして書かれたステップは、`:=` の左辺の同じステップと同じく判定し、メッセージも上の二つの `assign` を `bind` にしたものである。その E0602 は対象の先頭に出る — `:=` の側ではメンバーの位置に出る。レシーバのメンバー（アンラップする `.get` を除く）は一つ目になる：

> `Cannot bind through ".<member>": it is a member of "<T>", not a field`

ユニオンへのメンバー（`.get` を除く）は二つ目になる：

> `Cannot bind through ".<member>": "<U>" is a union, and a union has no fields — write it whole, as the variant it now holds`

この検査が無いと、メンバーは束縛した slot のフィールドになっていた：`Int` に対する `input(bind=count.show)` は `check` も `build` も通り、`7` を入力すると `count` は `{"show": "7"}` を持っていた。報告するのは場所を指さない最初のステップ — 呼び出し、メンバー、インデックス — だけである。その後ろのステップには踏み込む先が無い。その E0602 が対象で唯一の報告になる：場所を指さない対象には、コントロールが読むものも書くものも無いので、そこでの読み出しのエラー — 引数を取るメンバーを引数なしで書いたときの [E0213](#e0213-call-arity-mismatch)、たとえば `input(bind=title.split)` — も、束縛した型とコントロールとの照合 — `input` の [E0226](#e0226-input-bind-type)、`check`・`switch`・`radio` の `value=`・`select` の選択肢の [E0201](#e0201-type-mismatch) — も加えない。レシーバが持たない名前は読み出しの [E0108](#e0108-undef-member) になる：コントロールは対象を書く前にそれを表示する。

bind の対象のインデックスのステップは、`:=` の左辺で指すのと同じ場所 — `List` の要素、`Map` のエントリ — を指すので、キーがフィールドの 1 つを名指すレコードや `File` へのインデックスと、計算された `Text` によるレコードへのインデックスは、ここでも対象の先頭で E0602 になる。メッセージは上のインデックスについての二つ目の `assign` を `bind` にしたものである：

> `Cannot bind through an index into "<T>": an index names a place only in a Map or a List`

場所を持たないほかのレシーバへのインデックスは、ここでは代わりに読み取りのコードになる — `Set` へは [E0232](#e0232-index-into-set)、スカラー・`Option`・`Result`・`Tuple`・union へは [E0238](#e0238-unindexable-read)：コントロールは対象を書く前にそれを表示し、その読み出しが 1 度だけ報告される。読み取りが拒否されるレコードや `File` へのインデックスも同じで、`bind=r["nope"]` は [E0108](#e0108-undef-member)、`bind=r[0]` は E0238 である。

**対処**：メンバーなら、そのメンバーが導出するはずだった値を直接書く（`name.length := 9` ではなく `name := "some text"`）。レシーバがレコードなら、実在するフィールドを使う。ユニオンなら、値が今持つ variant として丸ごと書く：`u := A(n)`。Set なら、インデックスではなく所属を変える：`tags := tags.add(x)`、あるいはその位置に `.remove(x)` / `.toggle(x)`（[標準ライブラリ §2.2.2](./stdlib.md#_2-2-2-set-t)）。それ以外へのインデックスなら、場所を指すステップで書く：レコードのフィールドは `r.a := v`、`Option` / `Result` のペイロードは `.get` を通して（`o.get := v`。`None` や `Err` には何も書き込まない）、それ以外の値は全体を置き換える（`n := v`）。中身にかかわらず `Option` / `Result` の値を書くには、全体を置き換える：`o := Some(v)`、`res := Ok(v)`。

## E07xx — オプトイン検査（a11y／strict-icons／テスト DSL 不変条件）

明示的な `strict*` オプトインが無い限り**無効**な検査と、テスト DSL 自身の不変条件を守る検査の帯。ここに警告レベルは存在しない — フラグが無ければ `check()` が `strict*` 系のコードを完全に除去するので、出力にも終了コードにも現れない。フラグが有れば通常のエラーになる。テスト DSL 系のコードは `test` / `episode-test` / `property-test` 定義の内部でのみ発火するので、常時アクティブでよい。

a11y 検査は `check(program, { strictA11y: true })` で有効化される。

### E0701 `a11y-button`

> `button must have text or aria-label`

### E0702 `a11y-image`

> `image must have an alt`

### E0703 `a11y-link`

> `link must have inner text or aria-label`

`aria-label` と `alt` は、名前付き引数（`button(aria-label="Close")`）と props ブロック（`button() {aria-label: "Close"}`）のどちらで書いても数える。名前付き引数はどこに書いても prop であり（[言語 §1.7.1](./language.md#_1-7-1-構文)）、どちらも要素に属性を付けるからである。両方を書いた場合は、描かれるのと同じく props ブロックのほうを読む。検査が見るのは書かれているかどうかで値ではないので、`""` やスロットから読む値も数える。値は `Text` である（[標準ライブラリ §2.3.11](./stdlib.md#_2-3-11-prop-types)）：それ以外の値、たとえば `button(aria-label=42)` やバリアントは値の位置で [E0201](#e0201-type-mismatch) になり、名前は書かれているので、要素がここで重ねて報告されることはない。引数に `when` / `for` を書いた場合（`button(aria-label=when(c, text("x")))`）はタイルで prop のデータではなく、属性を描かないので数えない。prop はタイルを保持できないので、これは [E0201](#e0201-type-mismatch) でもある。

`button` の `text` も同じく、どちらで書いても数える：`button(text="Go")` も `button() {text: "Go"}` もボタンの名前になるラベルを描く。`when` / `for` を書いた場合は数えない。

**修正**：可視テキストか、`aria-label` / `alt` を付与する。フォーム全般の指針は [フォーム](./forms.md)。

### E0705 `a11y-label-for`

> `label for="<x>" names no tile — no id="<x>" in this program`

`label {for: "<x>"}` のリテラルな対象が、プログラム内のどの `id="<x>"` / `{id: "<x>"}` とも一致しない。このラベルは何もラベル付けしていない——クリックしてもどのコントロールにもフォーカスが移らず、スクリーンリーダーはそのフィールドを名前なしとして読み上げる。ソースの見た目だけが関連付けを主張している状態になる。

解決されるのは両側ともリテラルのみ。`for` 自体が式である場合は照合されず、実行時に組み立てられる id（`{id: "row-" + t.id}`）は定義域に入らない——[E0704](#e0704-unknown-icon) がアイコン名に対して採る「リテラルのみ」の方針と同じ。

後半には明記すべき帰結がある：**リテラルの** `for` が**計算される** id を指す場合は報告される。これは正しい報告である（一つのリテラル名で行ごとのコントロールを指すことはできない）が、修正は「id を追加する」ではない。

**修正**：ラベルが指す id をコントロールに与えるか、名前を修正する。id を行ごとに組み立てている場合は、`for` も同じように組み立てる（`label(text="Name") {for: "row-" + t.id}`）——計算される `for` は照合されない。検査時には決定できない組み合わせだからである。[フォーム](./forms.md) を参照。

### E0706 `a11y-control`

> `<tile> must have an aria-label, or an id that a label {for: …} names`
>
> `<tile> must have a label, an aria-label, or an id that a label {for: …} names`

何にも名付けられていないコントロール。スクリーンリーダーはその種類だけを読み上げ（「テキストを編集」）、隣のテキストを名前としては読まない。`placeholder` は名前に数えない。それはヒントであり、ユーザーが入力すると消える。

どのコントロールも、`aria-label` か、`label {for: "<id>"}` が指す `id` を取る。そのラベルをクリックするとコントロールにフォーカスが移り、`check`・`radio`・`switch` なら切り替わる。この 3 つは、ボックスの横に出るテキストである自身の `label` prop も取り、2 つ目の形がそれを挙げる。`aria-labelledby` と、`label` か `labelledby` を持つ `aria` マップは、`aria-label` と同じに数える。型が `hidden`・`submit`・`reset`・`button`・`image` の `input` は検査しない。`type` が計算されている `input` も、その分岐のどれかがほかの型のリテラルでないかぎり検査しない。

報告するのは、確実に名前がないコントロールだけである。計算された `id` や `aria` マップの中は見ない。プログラムのどれかの `for` が計算されているあいだは、`id` を持つコントロールを報告しない。その `for` が名付けているかもしれないからである。user tile の呼び出し側に書いた名前は、そのタイル、またはその代わりに描画される `error-boundary` フォールバックの、ルートにあるコントロールにマージされる（[言語 §1.7.3](./language.md#_1-7-3-event-handler-props)）。したがって、どこかの呼び出し側が名前か `id` を書いているコントロールは報告しない。

**修正**：コントロールに名前を付ける：`row(label(text="Email") {for: "email"}, input(bind=email, id="email"))`、`check(bind=done, label="Done")`、ページがそのためのテキストを表示しないなら `aria-label`。

strict-icons 検査は `check(program, { strictIcons: true, iconNames })` で有効化される。

### E0704 `unknown-icon`

> `Unknown icon name "<x>" — not in @kumikijs/icons or any theme.icons block`

リテラルの `icon(name="<x>")` または `icon() {name: "<x>"}` 参照のうち、`check()` に渡された `iconNames`（ツールチェインでは `@kumikijs/icons` の名前）にも、ソース内のどの `theme.icons` ブロックにも含まれない名前。動的な `icon(name=<expr>)` は check 時に解決不能なので対象外で、ランタイムのプレースホルダにフォールバックする（[スタイル §4.8.4](./style.md#_4-8-4-strict-mode) 参照）。

**修正**：タイポを直す、カスタムパスを `theme.icons` に登録する、または、組み込みセットに後から加わった名前なら Kumiki を更新する。

テスト DSL 不変条件（現時点では E0712 / E0713 / E0714 / E0715 / E0716 / E0717 / E0718。E0710–E0719 はこの用途のために予約）は test 系定義の内部でのみ発火し、オプトインフラグを必要としない。

### E0712 `episode-mock-invalid`

`episode-test` の `mocks` レコードで、ある effect に対するモック値が受理される 4 形式のいずれでもない。受理されるのは、bare 識別子の `from-log`（記録済みの結果をリプレイ）と `ignore`（effect 全体をスキップ）、およびコンストラクタ呼び出しの `ok(...)`（成功ペイロードを固定）と `err(...)`（失敗ペイロードを固定）。他の値 — `from_log` のようなタイポ、任意の式、bare な reducer 名など — は codegen 側で降ろし方が定義されておらず、build 時に loud な `Error` として throw される。E0712 の役割は、その失敗をより早い `check` 段で、offending value を指す `pos` 付きの診断として浮かび上がらせること — codegen 段の throw（スタックが compiler を指す）ではなく、ソース位置を指した診断で受け取れるようにする。

> `` Mock for "<name>" must be `from-log`, `ignore`, `ok(...)`, or `err(...)` ``

**修正**：モック値を 4 形式のいずれかに置換する。記録済みエピソードから再生するなら `from-log`、effect を no-op にするなら `ignore`、成功結果を固定するなら `ok(<value>)`、失敗結果を固定するなら `err(<value>)`。詳細は [episode-test](./testing.md)。

### E0713 `test-shape-invalid`

テスト本体のある位置が、lowering の読まない形の値を持っている。しかもその fallback は、その位置を名指す失敗ではない——テストは黙って別のことを主張するか、何も主張しない。

現在 4 種類ある：

- `reducer-test` の `given.mocks` が、`ok(...)` / `err(...)` / `delay(<ms>, ok(...)|err(...))` 以外を effect に束ねている。`mockScriptJs` はそれ以外を `{outcome: "ok", value: null}` として扱うため、失敗経路を駆動するつもりのモックが成功経路を駆動していた——「effect が失敗したときにどうなるか」を主張するテストが、一度も失敗させないまま永久に緑になる。引数が 2 つでない `delay` と、引数が 1 つでない `ok` / `err` は、代わりに [E0213](#e0213-call-arity-mismatch) である：lowering の読む形で、引数の数だけが誤っている（[テスト §8.5](./testing.md#_8-5-effect-mock)）。（[E0712](#e0712-episode-mock-invalid) は `episode-test` に対する同じ規則で、そちらの語彙には `from-log` と `ignore` も含まれる。）
- `expect.effects` がリストでない。`effectListJs` は非リストを `[]` に降ろすが、これは主張が無いのではなく**「effect は何も emit されなかった」という主張**である——角括弧を忘れた `effects: persist(count)` は、何も emit しない reducer に対して成功し、中の effect 名は解決すらされない。
- `expect.effects` の要素が effect を名指していない：リテラル（`5`、`"persist"`）、レコード、リスト、演算子式、メンバの読み出し、`if`。`effectListJs` はこれを `?` という名の期待される effect に降ろしていたが、そんな effect を emit する reducer は無い。そのためテストは reducer が何をしても失敗し（slot が一致し個数も合うときは `diff at:  effects[<i>].effect` で）、reducer の誤りであるかのように見えた。要素は effect の名前であり、裸でも呼び出しでもよく、大文字始まりかどうかも問わない（[テスト §8.2.1](./testing.md#_8-2-1-構文)）。effect でない名前は [E0104](#e0104-undef-effect-init-not-effect-call)、`null` の要素は [E0235](#e0235-null-value)、要素全体として書かれたワイルドカードは [E0109](#e0109-test-wildcard-misuse) であり、`check` ではどれも E0713 を重ねない。codegen は `null` もそのワイルドカードも lowering せず、それぞれについて E0713 のメッセージを投げる。
- 名前付きの部分からなるレコードとして読まれる位置に、別のものが書かれている：テストの `given`、`reducer-test` / `episode-test` の `expect`、`episode-test` の `mocks`、`given` の `mocks` / `event` セクション、そして slot → 値のセクション：`given` の `slots`、`reducer-test` の `expect` の `slots`、`episode-test` の `expect` の `slots-equal`（こちらは裸の名前 `from-log` も取る）。読み手はどれもこの位置にフィールドを尋ねるが、名前やリテラルにはフィールドが無いため、節全体が空として読まれていた。`given = setup` は何も設定せず reducer は slot の宣言時の既定値から走り、`expect = 41` は何も主張せず、`mocks = 41` は何も台本にせず、`given = {slots: 41, …}` と `expect = {slots: 41}` はどの slot も設定せずどの slot も主張しない——どのテストも、誰も選んでいない状態や結果に対して成功する。`{}` は空のレコードとして受理する。`tile-test` の `expect` は tile 式、`property-test` の `invariant` は式なので、どちらもレコード位置ではない。

> `` Mock for "<name>" must be `ok(...)`, `err(...)`, or `delay(ms, ok(...)|err(...))` ``
>
> `` `expect.effects` must be a list of effects ``

> `` An `expect.effects` entry must name an effect, `<effect>` or `<effect>(…)` ``

> `` `given` must be a record, `{<section>: …}` ``
>
> `` `expect` must be a record, `{<section>: …}` ``
>
> `` `mocks` must be a record, `{<effect>: <policy>}` ``
>
> `` `given.mocks` must be a record, `{<effect>: <outcome>}` ``
>
> `` `given.event` must be a record, `{type: …, target: …}` ``
>
> `` `given.slots` must be a record, `{<slot>: …}` ``
>
> `` `expect.slots` must be a record, `{<slot>: …}` ``
>
> `` `expect.slots-equal` must be a record, `{<slot>: …}`, or `from-log` ``

E0713 は節の位置（`expect.effects` の要素ならその要素の位置）で 1 度だけ報告し、中の名前はセクションとして解決しない。そのため `tile-test` が引数の欠落を重ねて数えることもない。ただし、どこに書かれても成り立つ規則は中でも適用される：`given` の中のワイルドカードは引き続き [E0109](#e0109-test-wildcard-misuse)、`reducer-test` の `expect` の中で slot を名指さない `<slots.X>` は引き続き [E0103](#e0103-undef-ref-undef-slot) である。

**修正**：受理される形で書く。これらの位置はすべて codegen 側でも throw するため、`check` を飛ばした呼び出し元は、静かに書き換えられた主張ではなく名前付きの失敗を受け取る。

### E0714 `test-section-unknown`

テスト本体の `given` / `expect` のキーが、そのテスト種別のどのセクションも名指していない。セクションは種別ごとに閉じた語彙であり（[テスト §8.1.1](./testing.md#_8-1-1-the-names-a-test-body-writes)）——`reducer-test` は `slots` / `event` / `mocks` を取り `slots` / `effects` / `panic` で主張する、`tile-test` は `slots` / `in`、`property-test` は `slots` / `event`、`episode-test` は `slots-equal` / `no-panics` / `no-errors` で主張する——lowering はそれぞれを名前で読む。

集合に無い名前は誰にも読まれず、誰にも報告されなかった。つまりそのセクションは起こらなかった。これはテストが弱くなるのではなく別のテストになるということであり、しかも成功する：

```kumiki invalid
test typo-section =
    reducer-test inc
        given  = {slot: {count: 41}, event: {type: ui.click, target: B}}
        expect = {slots: {count: 1}, effects: []}
```

`slots` ではなく `slot` なので 41 は決して設定されない：`count` は宣言された `0` から始まり、`inc` が `1` にし、`expect` は成立する——作者が選んでいない状態に対して。

> `` Unknown section "<name>" in a|an <kind> `<given|expect>` — did you mean "<nearest>"? (accepted: <その種別の集合>) ``
>
> `` Unknown section "<name>" in a|an <kind> `<given>` — "<name>" is an `expect` section (accepted: <その種別の集合>) ``

受理される集合は常に示す。最も近い名前が答えでない場合の答えがそれだからであり、語彙は 3 語しかないので推測より安い——同じ距離の候補が 2 つあるときは何も提示しない。テストの*もう一方*の節のセクション名（`given` に書かれた `effects` など）は、綴り間違いではなく位置の間違いとして報告する。名前は正しく場所が違うのであって、距離の規則には言えないことである。

診断は提案するセクションを `nearestSection` に持ち、`kumiki fix` はキーをそれに書き換える。メッセージが何も提案しないとき、このフィールドはない。キーがセクションの綴り間違いや省略形ではなく、別のことを述べているかもしれないもっと長い名前であるときもない：`{slots-not: {count: 0}}` には `slots` が提案されるが、書き換えればテストは逆のことを主張してしまう。書き換えると同じセクションを 2 度書くことになる（[E0008](#e0008-duplicate-clause-duplicate-key-duplicate-field-duplicate-param-duplicate-variant)）ときもない：節が提案先のセクションをすでに持つ（`{slot: …, slots: …}`）か、2 つのキーがどちらもそれに最も近い（`{slot: …, slotz: …}`）場合である。その節で `panic` が別のセクションと並ぶことになるとき（[E0717](#e0717-test-expect-conflict)）もない。チェッカーは知らないセクションの中を読まないので、書き換えによってそこのエラーが見えるようになることがある。そのとき `kumiki fix` はそのキーをそのまま残し、ほかのパッチを書き込む。

未知キーの*中*の名前は解決しない：存在しないセクションに属する名前は、最初の間違いを直した瞬間に消える位置に出る 2 つ目の診断になるからである。そこでもなお報告されるのは、どこに書かれていても間違っているもの——`given` の中のワイルドカードはどのセクションでも [E0109](#e0109-test-wildcard-misuse) であり、セクション名を直しても残る。

**修正**：その種別の綴りでセクション名を書く。受理される集合はメッセージに載っており、それは `codegen/emit-test.ts` がセクションを読むのと同じテーブルである——checker が拒否するセクションは、どこも lowering しないセクションであり、`episode-test` の `expect` が認識しないセクションは codegen で throw する（何も主張しないテストに降ろさない）。

### E0715 `for-all-no-generator`

`property-test` の `for-all` 変数の型が、ジェネレータの作れない型である（[テスト §8.3.2](./testing.md#_8-3-2-generators)）。どの試行も、各 `for-all` 型の値を丸ごと作ってから走る。ジェネレータが値を持たない部分を含む型は、その部分に代用品を入れたまま invariant へ渡ることになる：性質はプログラムが決して保持しない値の上で確かめられ、その値の書き込みは、型ではなく代用品を咎める拒否で全試行を失敗させる。

型のどこかに、次のいずれかを含んでいる：

- `File` または `EffectId`。`File` はプラットフォームから、`EffectId` は `emit` から来るものであり、どちらにも作り出せる値が無い。`FormData` は `FileV` バリアントを通じてそれを含む。
- 有限の値を持たない再帰型——中に自分自身をもう 1 つ入れなければ作れない型。下の `Inf` がそれである。終わり方を持つ再帰型——再帰ペイロードを持たないバリアント、あるいはそれを包む `Option` やコレクション——は、深さを制限して生成する。
- 型引数を深く入れ子にするジェネリック（[言語 §1.3.6](./language.md#_1-3-6-不変条件)）。`type Grow(T) = Stop | Deeper(Grow(List(T)))` は `T` を `List(T)` として戻すので、`Grow(Int)` は `Grow(List(Int))` を含み、それは `Grow(List(List(Int)))` を含む。1 段ごとに新しい型になり、戻ってくる先の body が 1 つも無い。型引数を入れ替えたり巡回させたりするだけのジェネリック（`type Alt(A, B) = Nil | Cons(A, Alt(B, A))`）が出会う適用は有限個で、それぞれへ戻ってくる。別の引数で再び出会う適用はそれ自体 1 つの型であり、一度だけ入る。body が保持しない型引数にはジェネレータが要らない：`type Tag(T) = {name: Text}` は `Tag(File)` を作る。
- 値を残さない refinement。重ねた refinement は互いを狭める——境界は 2 つのうち厳しい方、`one-of` は他が通す値だけを残し、`email` / `url` / `uuid` は他が許す長さで作る——ので、全体を通る値が無い重ね方は拒否される：`Int where positive where negative`、`Text where len-gt(5) where len-lt(3)`、`Text where email where url`、`Text where uuid where len-gt(36)`（uuid は 36 文字、email と url は 5 文字以上）、あるいは列挙したどの値も他の refinement が拒否する `one-of`。

```kumiki invalid
type Inf = {v: Int, next: Inf}

slot count : Int = 0

reducer bump on=ui.click(B) do=
    count := count + 1

tile B = button(text="+")

test inf-has-no-value =
    property-test
        for-all   = {x: Inf}
        given     = {slots: {count: x.v}, event: {type: ui.click, target: B}}
        invariant = run-reducer(bump).slots.count == x.v + 1
```

どの `Inf` も別の `Inf` を含むので、最初に作れる 1 つが存在しない：フィールド `x` が報告され、試行は 1 つも走らない。

> `` No generator for `for-all` "<name>": "<type>" has none ``
>
> `` No generator for `for-all` "<name>": "<type>" has no finite value ``
>
> `` No generator for `for-all` "<name>": "<generic>" nests a parameter deeper at every step: "<type>" inside "<type>" ``
>
> `` No generator for `for-all` "<name>": the refinements of "<type>" leave no value: <why> ``

`<why>` は `none is at least <m> and at most <n>`、`none is at least <m> and at most <n> characters long`、`none is both <a shape> and <a shape>`、`<a shape> is at least 5 characters long`、`a uuid is 36 characters long`、``no value its `one-of` lists passes the rest`` のいずれかである。

報告位置は `for-all` のフィールドである。型の中、あるいは型がたどり着く定義の中のエラーは、これではなくそれぞれのコードで報告され、そのフィールドについてジェネレータの有無を重ねて問うことはしない：何にも解決されない名前（[E0117](#e0117-undef-type)）、型引数の数の誤り——裸の `Tuple` を含む（[E0210](#e0210-type-arity-mismatch)）——、検査できない refinement（[E0803](#e0803-unimplemented-refinement)、[E0804](#e0804-refinement-args-invalid)）、自分自身に解決される定義（[E0009](#e0009-type-cycle)）。

**修正**：性質を述べられる型を生成する——再帰型に終わり方を与える（`next: Option(Inf)`）、型のうち `File` を含まない部分を使う、あるいはいずれかの値が通る refinement にする——か、そのケースを reducer-test として書く。codegen も同じ問いを立てるので、`check` を飛ばした呼び出し元は、穴の開いた記述子ではなくこのコードを throw されたエラーとして受け取る。

### E0716 `test-event-mismatch`

テストの `given.event` が、テストの走らせるどの reducer も実行されないイベントを `type` に書いている。またはそのイベントで実行される reducer のトリガが対象とするものではない `target` を書いている。対象とするものは、`ui.*` のトリガではその tile、timer ではその `name=` である（[テスト §8.1.1](./testing.md#_8-1-1-the-names-a-test-body-writes)）。どちらのフィールドも生成されるテストには届かない：ランナーはテスト自身の reducer を適用し、イベントのそれ以外のフィールドを渡す。したがってそのようなテストはどちらにせよ通り、reducer が実行されないイベントで実行されると述べ続ける：

```kumiki invalid
slot status : Text = "idle"

reducer clicked on=ui.click(AddBtn) do= status := "clicked"
reducer oops on=app.error do= status := $event.message

tile AddBtn = button(text="Add")
tile App    = column(AddBtn, text(status))

test oops-as-click =
    reducer-test oops
        given  = {slots: {status: "idle"}, event: {type: ui.click, target: AddBtn, message: "boom"}}
        expect = {slots: {status: "boom"}, effects: []}
```

`oops` は `app.error` で実行されるが、テストはクリックで実行されると述べている。この検査が無ければこれは通り、トリガが変わってテストが変わらなくても通り続ける。

> `` `type: <event>` is not the event reducer "<reducer>" runs on, `<trigger>`: write `type: <its event>`, or leave `type` out ``
>
> `` `target: <tile>` is not the tile reducer "<reducer>" runs on, `<trigger>`: write `target: <its tile>`, or leave `target` out ``
>
> `` `type: <event>` matches none of the events the invariant's reducers run on ("<reducer>" on `<trigger>`, …): write one of them, or leave `type` out ``
>
> `` `target: <name>` is not the timer reducer "<reducer>" runs on: write `target: <its name>`, or leave `target` out ``
>
> `` `target: <name>` is not the timer reducer "<reducer>" runs on, which has no `name=`: leave `target` out ``

イベントは、先頭と名前が同じなら同じである：`ui.click`、`app.error`、`persist.err`、`timer`。tile と route のイベントは、両方が名指す tile またはパターンにも縛られ、引数なしで書いたもの（`type: tile.mount`）はどの tile・パターンのそのイベントでもある。`<trigger>` は `on=` が書くとおりのトリガで、effect の結果の束縛と timer の引数は除く。`<its event>` はテストが書く形なので、ui トリガの tile は `type` ではなく `target` に入る。reducer は `reducer-test` の対象、または `property-test` の invariant が走らせる reducer である。1 つも走らせない invariant は、イベントを何にも縛らない。`target` は、そのイベントで実行される唯一の reducer に縛られる。`type` を書かないときはテストが走らせる reducer であり、複数の reducer がそのイベントで実行されるときはどれにも縛られない。`ui.*` のトリガではトリガの tile、`on=ui.click(_)` ならどの tile でも、またはそのイベントのハンドラで reducer を名指す tile（`on=ui.click(Sink)` に対する `tile Plus = button(onClick=tap)`）である。トリガの `#id` はテストには書かず、`type` を書かないときにプログラムに無い tile を名指すと [E0105](#e0105-undef-tile) になる。timer ではトリガの `name=` であり、`name=` の無いトリガは `target` を取らない。それ以外のイベントに書いた `target` は読まれない。`type` と `target` の両方が誤っているときは、`type` だけを報告する。プログラムに無い reducer のテスト（[E0102](#e0102-undef-reducer)）は報告されない。それ自体ですでに誤っている `type` は、それだけが報告される：未定義の effect（[E0104](#e0104-undef-effect-init-not-effect-call)）や tile（[E0105](#e0105-undef-tile)）、effect が持たない結果（[E0108](#e0108-undef-member)）、`null` やワイルドカードのようにイベントを名指さないものを書いた `type` である。未定義の tile を名指す `target` は [E0105](#e0105-undef-tile) になってトリガとは照合されないが、`type` は照合される。したがって `on=ui.click(B)` に対して `type: ui.hover, target: Nope` は 2 つ報告される：`Nope` の位置の E0105 と、`type` の位置の E0716 である。

**修正**：reducer が実行されるイベントを書く、テストが書くイベントで実行される reducer をテストする、または `type` を書かない。

### E0717 `test-expect-conflict`

`given.mocks` のない `reducer-test` の `expect` が、`panic` と並べて `slots` または `effects` を書いている。そのテストが走らせる reducer は 1 つで、panic した reducer は slot を 1 つもコミットせず、effect も発行しない（[ライフサイクル §7.2.2](./lifecycle.md#_7-2-2-unexpected-errors-panic)）ので、比較する状態がない。

```kumiki invalid
slot count : Int = 0

reducer inc on=ui.click(B) do= panic("overflow")

tile B   = button(text="+")
tile App = column(B, text(count.show))

test boom =
    reducer-test inc
        given  = {slots: {count: 0}, event: {type: ui.click, target: B}}
        expect = {panic: "overflow", slots: {count: 99}}
```

`inc` は 99 を書き込まず、他に走る reducer もない。

> `` `<section>` has nothing to compare beside `panic` without `given.mocks`, since a reducer that panics commits nothing: remove `<section>`, or remove `panic` to expect the state of a run that does not panic ``

該当する各セクションのキーの位置で報告する。`panic` を取り除くのも 2 つの直し方の 1 つなので、セクションの中身は `panic` が無いときと同じように検査する。

**修正**：panic を期待するなら `slots` と `effects` を取り除く。どの reducer も panic しない実行の状態を期待するなら `panic` を取り除く。

`given.mocks`（[テスト §8.5](./testing.md#_8-5-effect-mock)）があれば、連鎖の他の reducer が自分の分をコミットするので、`slots` と `effects` を `panic` と並べて書き、それらが残したものを確かめられる（[テスト §8.2.4](./testing.md#the-state-a-panic-leaves)）。

### E0718 `test-expects-nothing`

`expect` が、そのキーの確かめるべきことを確かめない値を書いている。E0718 が報告するのは次の 2 つである：

- `episode-test` の `no-panics` または `no-errors` が、リテラルの `true` 以外の `Bool` である。どちらのキーもアサートすることは 1 つで、それを `true` と書く：`no-panics: false` は panic を期待もしなければ禁じもしない（[テスト §8.6](./testing.md#_8-6-episode-replay)）。`Bool` でない値は [E0201](#e0201-type-mismatch) である。
- `reducer-test` の `panic: ""`。テストは panic のメッセージがそのテキストを含むときに通り、空のテキストはどのメッセージにも含まれるので、どの panic でも通ってしまう（[テスト §8.2.4](./testing.md#_8-2-4-expecting-a-panic)）。

```kumiki invalid
test replay-checkout =
    episode-test
        load   = "checkout.jsonl"
        mocks  = {}
        expect = {slots-equal: from-log, no-panics: false}
```

> `` `<no-panics|no-errors>` asserts nothing unless it is `true`: write `<key>: true`, or leave `<key>` out ``
>
> `` `panic: ""` passes on any panic, since every message contains the empty text: write a part of the message ``

ここで空だと分かるのはリテラルの `""` だけである。評価して空になる `expect.panic` は、そのテストを `diff at: (panic)` で失敗させる。

**修正**：`true`、またはメッセージの一部を書く。`no-panics` や `no-errors` が禁じることを許すなら、そのキーを書かない。その場合も `slots-equal` は replay が終わったときの slot を比較する。

## E08xx — ランタイムハザード

型は通るが実行時に壊れる「書き方」を、`check` の段階で静的に捕まえるための帯。検証の3層モデルは [3 層検証モデル](./testing.md#_8-10-the-three-layers-of-tooling-verification) を参照。

### E0801 `undef-method`

呼び出し `value.method(…)` が、どの型も持たないメソッドを名指している。綴り間違い（`.fitler`）か、ほかの言語の名前（`.toUpperCase`）である。ほかの型が持つメソッドは [E0108](#e0108-undef-member) になる。

> `There is no method ".<name>"`
>
> `There is no method ".<name>" — did you mean ".<method>"?`
>
> `There is no method ".<name>" — write "<expression>"`

提案するのは受け手のフィールドかメソッドで、名前の近いものか、[ほかの言語の名前](#names-of-other-languages)が指すものである。名前の後の `(…)` は、書かれたものと違う引数を取ることを示す。呼び出しの引数も検査するが、その中の `$1` と `$2` は報告しない。それらが何を指すかはメソッドが決めるからである。

メソッドが連なる式の先頭の名前が未定義のときは報告しない。`math` を宣言していないところの `math.floor2(1)` がそうである。直すべき間違いはその名前の [E0103](#e0103-undef-ref-undef-slot)・[E0116](#e0116-undef-call-undef-variant-undef-qualifier)・[E0117](#e0117-undef-type) であり、どのメソッドがあるかは、その名前で何を指すつもりだったかで決まる。その診断が出ないところでは報告する。名前を直した後と、名前の診断を除く `kumiki check` の絞り込み（`--types`・`--effects`）である。

**修正**：その操作をするメソッドを書く（一覧は[標準ライブラリ §2.2](./stdlib.md#_2-2-コレクションメソッド)）。なければ `.fold` か `match` で書く。

### E0802 `unimplemented-function`

本ドキュメントが記述しているが、ツールチェーンが lowering を持たない関数の呼び出し。`E0116` とは異なり、名前は正しく、書かれたとおりには lowering できない。

> `Function "<name>" is documented but not implemented by the runtime`
>
> `"<T>" has no reading of a text — parse into Int, Float, Time, Bool, Text or Bytes and build it in a fn`
>
> `"<T>" is not a Text, and fresh mints a uuid Text — declare the id nominal Text`

現在この状態にある呼び出しは 3 つあり、それぞれが 1 つのメッセージに対応する。1 つ目は、`fn trace` を宣言していないプログラム（[言語 §1.8.5](./language.md#_1-8-5-calling-from-tile-reducer)）での `trace(label, value)`（[標準ライブラリ §2.4.6](./stdlib.md#_2-4-6-デバッグ補助)）。仕様上の挙動は episode ログへの記録だが、lowering された式から mount の episode logger へ届く接続点が存在しない — 修正はコード生成のケース追加ではなくランタイム側の変更になる。その間ここで報告することが診断の誠実さを保つ: 報告しなければ呼び出しは未定義のグローバルへ落ち、評価された場所でプログラムが壊れ、仕様を指し示すものは何も残らない。

2 つ目は、基底型にテキストの読み方がない型に対する `T.parse(text)` — レコード、ユニオン、コンテナ、`File`、`EffectId`、`Decoder`、`Unit`、またはそれらの上の `nominal`。読み方のある基底型は [標準ライブラリ §2.4.3](./stdlib.md#_2-4-3-型変換) が挙げている。`trace` と違い、これは実装を待っている欠落ではない: レコードを表すテキストの綴りは存在しないので、どんな lowering にも作るものがない。メッセージが未実装と言わずにそう述べるのはそのためである。呼び出しの型は `Option(T)` だが、lowering は生のテキストを `Some` で包んでいたため、`T` として読む側が取り出す値は文字列だった。どの型も指さない `T` はこれではなく [E0117](#e0117-undef-type) であり、型引数なしで書かれた型コンストラクタ（`List.parse(t)`、`type Box(T) = …` に対する `Box.parse(t)`）は [E0124](#e0124-type-constructor-qualifier) になり — そもそも型ではないので読み方の有無は問われない —、定義が何にも解決されない `T`（未定義の名前の別名、循環）はその定義での報告に任され、`nominal` はその基底型で判断される — `type Cents = nominal Int` は `Int` と同じようにパースされる。

3 つ目は、`Text` が入らない型に対する `T.fresh()` — `Int`、`Bool`、レコード、ユニオン、コンテナ、またはそれらの上の `nominal` / `where`（[標準ライブラリ §2.4.1](./stdlib.md#_2-4-1-id-生成)）。`fresh` は `T` が何であれ 1 つの uuid の `Text` へ lowering されるので、それ以外の `T` について生成できる値は存在しない。レコードを表すテキストの綴りが存在しないのと同じである。以前は受け入れられて型が付かなかったため、uuid は呼び出しが書かれた場所へそのまま入っていた: `type TaskId = nominal Int` の id は数値を宣言する場所にある文字列であり、それを宣言されたキー型で読み戻す `Set(TaskId)`（[標準ライブラリ §2.2.2](./stdlib.md#_2-2-2-set-t)）は `NaN` を返し、`check` も `build` も ok と言っていた。どの型も指さない `T` は [E0117](#e0117-undef-type)、型引数なしの型コンストラクタは [E0124](#e0124-type-constructor-qualifier)、`Duration` / `EffectId` / `Bytes` / `Decoder` は [E0116](#e0116-undef-call-undef-variant-undef-qualifier) であり、いずれもこれより先に出る。

**修正**：呼び出しを削除する。`trace` はデバッグ補助であり、言語のどの機能もこれに依存していない。`T.parse` の場合は、読み方のある型（`Int.parse`、`Text.parse` など）でテキストを読み、`fn` の中でそこから `T` を組み立てる。`T.fresh()` の場合は、id を `nominal Text` として宣言する — id は量ではなく名前である — か、数値そのものが目的ならカウンタの slot を持ち、そこから次の id を組み立てる。

### E0803 `unimplemented-refinement`

`where` refinement が、[§1.3.3](./language.md#_1-3-3-登録済み-refinement-述語) に登録されているがツールチェーンが実行時チェックへ lowering していない述語を指している。`E0802` の 1 つ下の層にある対応物で、名前は正しく、欠けているのは実装側である。

> `Refinement "<pred>" is documented but not enforced by the runtime`
>
> `Refinement "<pred>" is not a registered predicate`
>
> `Refinement inside <slot "<slot>" | Decoder.Json(<T>)> is not enforced by the runtime: "<T>" applies itself to a growing argument more than 32 levels deep`

2 つ目のメッセージは、表がそもそも持っていない述語に対するもの。その名前はチェッカーへ届く前にパーサが弾くので、ここへ到達するのは手で組み立てた AST 経由だけである — コンパイラ自身のテストはその経路でこの診断を駆動している。

3 つ目は、ツールチェーンが lowering *できる* refinement が、到達できない位置にある場合である。slot や `Decoder.Json(T)` の型の内側に書かれた述語は値をたどる検査で確かめられる。この検査は到達した型ごとに lowering され、同じ型に到達するすべての検査で共有される。定義の連鎖は、それらの検査を 1 つのループでたどる（[§1.3.3](./language.md#_1-3-3-登録済み-refinement-述語)）。自分自身を大きくなっていく引数に適用するジェネリック — `slot t : T(Text where nonempty)` に対する `type T(A) = {v: A, next: Option(T(List(A)))}` — は段ごとに新しい型になるので、段ごとに専用の検査が要る。32 段を超えると lowering は止まり、その先は黙って通るチェックになってしまう。前の 2 つと違いこれはソースから到達できる。修正は、大きくなっていく引数で自分自身を入れ子にしない型にするか、slot やデコーダの型を、それに沿って refinement を持たない型にすることである。

**現在この状態にある述語はない。** このチェックが存在するのは、代わりに何が起きていたかによる: `refinementToJs` は実装していないものをすべて `(_v) => true` へ lowering する `default` 分岐で終わっていたため、登録済み 12 述語のうち 7 つが「決して失敗しないチェック」としてランタイムへ届いていた — `slot n : Int where positive` は `-7` を受け入れ、その slot に対する `error(field=n)` は何も表示しなかった。refinement は値が slot へ入る際に通るチェックとして規定されている（[フォーム §5.6](./forms.md#_5-6-バリデーション戦略)、[ランタイム §10.3.3](./runtime.md#_10-3-3-batching)）ので、lowering のない述語はドキュメントがプログラムの実際の挙動と異なる約束をしている状態であり、しかもそれを誰も報告しなかった。パーサが受け付ける名前は lowering テーブルの名前とちょうど一致するため、今日のソースからこの診断へ到達することはない。lowering を伴わずに §1.3.3 へ述語を追加した場合に、実行時ではなくビルド時にここへ落ちる。

**修正**：lowering を実装するか、lowering のある述語を使う。refinement はランタイムが守る保証なので第三の選択肢はない — ツールチェーンが検査できない述語が必要な場合は、値がプログラムへ入る場所（パース結果を受け取る `fn`、reducer のガード）で検証する。

### E0804 `refinement-args-invalid`

登録済み述語が、チェックを組み立てられない引数とともに、またはその述語が検査できない基底型の上に書かれている。

> `Refinement "<pred>" takes <n> argument(s) but got <m>`
>
> `Refinement "<pred>" takes <what> but argument <i> is <given>`
>
> `Refinement "<pred>" needs at least <min> value(s) but got <n>`
>
> `Refinement between(A, B) has a lower bound above its upper bound, so no value satisfies it`
>
> `Refinement regex("<p>") is not a pattern: <reason>`
>
> `Refinement len-lt(0) is shorter than every text, so no value satisfies it`
>
> `Refinement "<pred>" tests <text | a number | text or a number> but is written over <base>, so no value satisfies it`
>
> `Refinement "one-of" lists <literal> (argument <i>) but is written over <base>, so no value equals it`
>
> `Refinement "<pred>" tests <what> but <G(args)> applies it over <base>, so no value satisfies it`

引数は符号を含めて書かれたとおりに示される。`len-eq(-9007199254740993)` は、読まれた数ではなく `-9007199254740993` を示す。

各述語の引数個数と形は [§1.3.3](./language.md#_1-3-3-登録済み-refinement-述語) の表にある。**どの値も**満たせない refinement は、**あらゆる値が**満たす refinement と同じ欠陥であり — どちらも slot の保証を、それに依存するプログラムから奪う — 述語が取らない形の引数はそのどちらかを生む：`between(5, 1)` と `len-eq(2.5)` はあらゆる値を拒否し、`len-gt(-1)` はあらゆる値を受理し（`v.length > -1` は `""` に対しても真）、`one-of()` は受理する候補を持たない。最も鋭いのは `between(0, "x")` で、生成されるチェックは `v >= 0 && v <= x` となり、その後半は境界との比較ではなく宣言のない名前への参照なので、最初の書き込みか最初の `error(field=…)` 描画で `ReferenceError` を投げていた。`len-lt(0)` は正しい個数を取りながら、0 未満の長さは存在しないので、やはりあらゆるテキストを拒否する。

小数点つきで書いた長さは、どの数として読まれても個数ではない：`2.0` は `Float` なので（[language.md](./language.md)）、`len-eq(2.0)` は `len-eq(2.5)` と同じく報告され、メッセージは引数を書かれたとおりに示す（`argument 1 is 2.0`）。

基底型は同じ規則のもう半分である。各述語は 1 つの形の値を検査し、それ以外には `false` を返す（[§1.3.3](./language.md#_1-3-3-登録済み-refinement-述語)）。そのため別の形の基底型の上に書かれた述語は**あらゆる**値を拒否する：`slot name : Text where positive` は何も通さず、そこへの書き込みはそのたびに reducer のバッチを破棄する。各述語が必要とするもの：

| 述語 | 検査するもの | 必要な基底型 |
|---|---|---|
| `nonempty`, `len-eq`, `len-lt`, `len-gt`, `email`, `url`, `uuid`, `regex` | テキスト | `Text` |
| `between`, `positive`, `negative` | 数値 | `Int`・`Float`・`Time` |
| `one-of` | いずれかのリテラルとの厳密な一致 | テキストリテラルなら `Text`、数値リテラルなら `Int`・`Float`・`Time` |

`one-of` は厳密な所属判定に lower されるので、各リテラルは基底型の値でなければならない：`Text where one-of(1, 2)` はどのテキストとも一致しない候補を並べており、`Bool`・レコード・union にはそもそもリテラルがない。正しいリテラルの中に 1 つだけ誤ったものが混じっている場合も報告される — その候補は決して選ばれない。

基底型は refinement が書かれている連鎖 — 別名・`nominal`・先行する `where` — をたどって読む。したがって `type Handle = nominal Text` に `where positive` を付けると報告され、`nominal Int` に `where between(0, 9)` を付けても報告されない。レコード・union・コンテナはどちらの系統が検査する基底型でもなく、`EffectId` のような抽象的なハンドル型も同様である：実行時に何で表されていようと、プログラムはその述語が問う対象となる値をその型として持たない。

型パラメータはそれ自体では基底型について何も言わないので、定義 `type NonEmpty(T) = T where nonempty` は報告されない。報告されるのはその**適用**である：引数を本体へ代入し — 入れ子の適用・レコードのフィールド・union のペイロードを通して — それによって検査できない基底型の上に置かれた refinement を適用箇所で報告する。`slot n : NonEmpty(Int)` や `type N = NonEmpty(Int)` の `NonEmpty(Int)`、`type W(T) = nominal T where positive` に対する `W(Text)` がそれである。引数によらず定義そのものが持つ問題は、定義で 1 度だけ報告される。引数がもたらす問題は、本体のいくつの経路がその refinement に到達しても、refinement とそれが置かれた基底型の組ごとに適用箇所で 1 度だけ報告される：`type D0(T) = T where nonempty` の上の `type D1(T) = D0(D0(D0(T)))` では、`D1(Int)` の E0804 は 3 つではなく 1 つであり、`type P(T) = {a: T where nonempty, b: T where nonempty}` では、`P(Int)` の E0804 は refinement ごとに 1 つずつ、2 つである。

**修正**：述語が取る引数を書く — `between` には数値の境界、`len-*` 系には 0 以上の整数、`regex` にはコンパイルできるパターン、`one-of` には 1 個以上のリテラル — そして述語が検査する基底型の上に書くか、手元の基底型を検査する述語を選ぶ（テキストには `positive` ではなく `len-gt(0)`）。
