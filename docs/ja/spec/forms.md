# フォームとバリデーション

Kumiki のフォームは「個別入力の `bind` で slot に直接束縛」する形と「専用 tile に `ui.submit` で受ける」形の 2 通りを提供する。前者はリアクティブな逐次反映、後者はトランザクション的な確定送信向け。

イベントセレクタは **常に tile 名**で書く（CSS 属性セレクタは廃止）。組み込み要素 (`form`, `input` 等) に直接イベントを受けたい場合は、その要素をラップする小さな tile を作る。

---

## 5.1 個別入力の双方向束縛

```kumiki fragment
slot draft : Text where len-lt(280) = ""

tile Compose = column(
                 textarea(bind=draft, placeholder="What's on your mind?") {rows: 3},
                 text(draft.length.show + "/280") {color: "muted"},
                 button(text="Post", onClick=post) {disabled: draft.is-empty})
```

- `bind=draft` は slot `draft` を双方向束縛する
- ユーザー入力で slot が更新 → tile が再描画
- 型と refinement は **入力ごとに検査**される

`bind=` のターゲットは、コントロールが書き戻す場所を指す：slot、またはその中へのパスであり、そのステップは代入が書き込みに通るステップと同じである（[言語 §1.6.3](./language.md#_1-6-3-lvalue-の意味論)）— フィールド（`bind=form.email`）、`Option` / `Result` のペイロードを通る `.get`（`bind=draft.get.title`。ペイロードがある間だけ描画する）、そしてインデックス（`bind=rows[i].title`）。それ以外のメンバーはステップではない：`bind=count.show` は `Int` の `count` の中のどの場所も指さないので、`count.show := v` と同じく [E0602](./errors.md#e0602-unassignable-member) になる。その根は、ターゲットを書いた位置で slot でなければならず、ナビゲーションだけが動かす `route` であってはならない（[ルーティング §3.3](./routing.md#_3-3-ルート遷移)）。`for` が束縛する名前、`match` のアームが束縛する名前、tile の入力 `$1` は値であって場所ではない（slot と同名のローカルは、どの読み出しでもそうであるように slot を隠す）。リテラルやその他の式は、そもそも場所を指さない。いずれも `kumiki check` が報告する（[E0229](./errors.md#e0229-bind-target-not-slot)）。

インデックスのステップは、`:=` の左辺で指すものと同じものを指す：`List` なら `Int` の位置にある要素、`Map` ならキーにあるエントリである。コントロールは読み出し `rows[i].title` が読むものを表示し、`rows[i].title := v` が書くものを同じ setter を通して書く。したがって要素は同じ長さの新しい `List` の中で置き換えられ、他の要素はそのまま残る。キーはインデックスの型の任意の式で（`List` なら `Int`、`Map` ならキーの型。そうでなければ [E0201](./errors.md#e0201-type-mismatch)）、その読み出しと同じく描画のたびに読み直される：slot `i` が変われば、コントロールはそのとき `i` が指す要素を表示し、そこへ書く。どの要素も指さないインデックス — `List` の範囲外の位置、`Map` が持たないキー — は、読み出しと同じく描画を panic させる（[ライフサイクル §7.2.2](./lifecycle.md#_7-2-2-unexpected-errors-panic)）。インデックスで指せる場所を持つのは `Map` と `List` だけ（`Set` が持つのはメンバー、レコードが持つのはフィールド）なので、`form["email"] := v` と同じく、レコードに対する `bind=form["email"]` は [E0602](./errors.md#e0602-unassignable-member) である。`bind=rows.get(0)` のように呼び出しとして書いたステップも同様である。`Set` に対する `bind=tags[x]` は読み出しの [E0232](./errors.md#e0232-index-into-set) になる：コントロールは対象を書く前にそれを表示する。スカラー・`Option`・`Result`・`Tuple`・union に対する `bind=n[0]` も同じ理由で読み出しの [E0238](./errors.md#e0238-unindexable-read) になる。レコードの読み出しが拒否するキーも同じである：どのフィールドも指さない `bind=form["nope"]` は [E0108](./errors.md#e0108-undef-member)、`Text` でない `bind=form[0]` は E0238 になる。

したがって、行はループ変数ではなく slot を通して bind する：`List` の要素はページが保持するインデックス、たとえば slot で（`bind=rows[i].title`）、`Map` のエントリはそのキーで bind する。Map のキーに対する `for` は、各エントリをそれを表示する場所で bind する：

```kumiki fragment
type Todo = {text: Text}
slot todos : Map(Text, Todo) = {"a": {text: "milk"}}

tile Todos = column(for k in todos.keys input(bind=todos[k].text) {key: k})
```

行は `value=` で値を表示し、props にキーを持たせ、書き込みを行のイベントに対する reducer に任せることもできる。reducer はそのキーでリストに書き込む：

```kumiki fragment
type Todo = {text: Text}
slot todos : Map(Text, Todo) = {"a": {text: "milk"}}

tile TodoText in=Text = input(value=todos[$1].text) {todoId: $1}
tile Todos = column(for k in todos.keys TodoText(k) {key: k})

reducer editTodo
    on=ui.input(TodoText)
    do= todos[$el.todoId].text := $event.value
```

### 5.1.1 `bind` の対応要素 {#_5-1-1-elements-that-support-bind}

| 要素 | 受け取れる型 |
|---|---|
| `input` | `Text` (`type=text/email/password/url/search/tel`、または値が入力されたテキストそのものである他のフィールド：`number/date/datetime-local/time/month/week/color`), `Int`/`Float` (`type=number`), `Time` (`type=date/datetime-local`) |
| `textarea` | `Text` |
| `editable` | `Text`（フィールドのテキスト。改行は `"\n"`） |
| `select` | 任意（`options` の各 `value` を代入できる型） |
| `slider` | `Int` / `Float`（`Int` では `min` と `step` も整数） |
| `check` / `switch` | `Bool` |
| `radio` | union 型のいずれか |

この表に無い bind はエラーである：`input`・`textarea`・`editable`・`slider` では [E0226](./errors.md#e0226-input-bind-type)、ほかのコントロールでは下の段落が述べるとおりである。これ以外の builtin は `bind=` を取らず、プログラムが定義する tile の呼び出しは、それを描画するコントロールへ渡さない：どちらも [E0243](./errors.md#e0243-bind-on-no-control) である。tile に包んだコントロールはその tile の body で bind し、tile を複数の場所に使うならその入力を通して bind する：`tile TitleField in=Text = input(bind=notes[$1].title)`。

`Int` / `Float` / `Time` に bind した `input` は、テキストを `Int.parse` / `Float.parse` / `Time.parse` と同じように読み（[標準ライブラリ §2.4.3](./stdlib.md#_2-4-3-型変換)）、読んだ値を書き込む。型は bind した位置の基底型である：slot の型をレコードのフィールド、`List` / `Map` へのインデックス、または `.get` による `Option` / `Result` のペイロードを辿り、エイリアスを解いた型なので、`type Qty = Int where positive` や `nominal Int` は `Int` として読まれる。`Option` か `Result` として読まれるプログラム自身の union（[標準ライブラリ §2.2.3 の dispatch 規則](./stdlib.md#_2-2-3-list-t)）は、その型と同じに `.get` で辿られるので、`type Pick = Some(Int) | None` では `bind=pick.get` はテキストを `Int` として読む。読み方は `T.parse` と完全に同じである — number フィールドが保持しうる `".5"` は `Float` ではなく、`"1e3"` は `Float` だが `Int` ではない。基底型の値を表さないテキスト（`""`、`Int` に対する `"1.5"` など）は refinement 違反と同じく拒否される（[§5.1.2](#_5-1-2-refinement-の扱い)）：slot は最後に受け入れた値を保ち、フィールドは入力されたテキストを保ち、`error(field=…)` は失敗した読み方を示す（[§5.7.2](#_5-7-2-standard-messages)）。`Time` は `type="date"` のフィールドには `yyyy-MM-dd`、`type="datetime-local"` のフィールドには `yyyy-MM-ddTHH:mm` として、`Time.parse` がゾーンなし文字列を読むのと同じローカル時刻で表示されるので、フィールドの表示は同じ日（または同じ分）として読み戻される。`Text` は入力されたとおりに書き込まれるので、値が入力されたテキストそのものであるどのフィールドとも組み合わせられる。`Int` / `Float` / `Time` は表にあるフィールド種別、つまりテキストが往復できるものとだけ組み合わせられる。それ以外の組み合わせ — `type="time"` のフィールドの `Time`、text フィールドの `Int`、`Bool`、`.get` を通さずに丸ごと bind した `Option` など — は `kumiki check` が報告する（[E0226](./errors.md#e0226-input-bind-type)）。（`type="datetime"` は HTML では廃止されており、text フィールドとして描画される。）

`check` / `switch` は bind した `Bool` を表示し、チェックの切り替えで新しい状態を書き戻す。`radio(group=…, bind=b, value=V)` は `b == V` のときちょうど選択状態になり、選ばれると `V` を書き込む。3 つとも `input` と同じ書き戻し経路を通り、[§5.1.2](#_5-1-2-refinement-の扱い) の refinement による拒否もそのまま適用される。書き戻しはコントロール自身の `onClick` / `onChange` より先に行われるので、ハンドラは書き込み済みの slot を読む：`check(value=b, onClick=toggle)` を `check(bind=b, onClick=toggle)` に移すと `b` は 2 回反転するので、`onClick` は外す必要がある。`bind=` があるとき、bind していないコントロールの選択状態を決める引数 — `check` / `switch` の `value=`、`radio` の `selected=` — は読まれない（[W0216](./errors.md#w0216-selection-beside-bind-warning)）。radio 自身の `value=` は引き続き書き込む値である。`check` / `switch` に別の型を bind した場合や、bind した型の値でない radio の `value` は `kumiki check` が報告する（[E0201](./errors.md#e0201-type-mismatch)。別の union のバリアントなら [E0216](./errors.md#e0216-unknown-variant)）。書き込む `value=` のない bind した radio も同様である（[E0225](./errors.md#e0225-radio-bind-without-value)）。

`select` は `value` が bind した値と等しい選択肢を表示し、選ばれた選択肢の `value` をそのまま書き込む。したがって各選択肢の `value` は、その位置への代入の右辺と同じく、bind した位置が取る値でなければならない：`slot n : Int` に対する `select(bind=n, options=[{label: "One", value: "1"}])` は slot にテキスト `"1"` を入れてしまう。これは `kumiki check` が報告する（[E0201](./errors.md#e0201-type-mismatch)。リテラルの選択肢に書いた別の union のバリアントなら [E0216](./errors.md#e0216-unknown-variant)）。選択肢がリテラルならその `value` の位置で、それ以外の式ならその選択肢かリストの位置で報告する。`Int` の値は `Float` に入る。

### 5.1.2 refinement の扱い

`slot draft : Text where len-lt(280)` の場合、入力が 280 文字を超えるとその値は**拒否**される：slot は最後に受け取った値を保つ。モードは 1 つで、意図的に静かである — 入力途中の値は欠陥ではなく想定内なので、何も報告しない。**代入**経路（reducer 内の `draft := …`）での refinement 違反は逆のケースで、reducer のバッチを丸ごと破棄したうえで報告される。[batching](./runtime.md#a-batch-commits-all-or-nothing) を参照。

slot の宣言時の初期値は、型が何と言っていても拒否されない（[ランタイム §10.3.3](./runtime.md#a-write-may-put-the-default-back)）：`""` で始まる slot のフィールドを空にすると `""` に戻り、`error(field=…)` は手つかずのフィールドと同じメッセージを出す。

コントロールは入力されたものを表示し続けるので、フィールドが slot の受け取る値に編集されるまで、フィールドと slot は食い違う。`error(field=draft)` は**フィールドが表示しているもの**について語る（[§5.7.1](#_5-7-1-refinement-violation-of-an-individual-field)）：refinement が拒否した値をフィールドが表示している間は、その値のメッセージを出す。フィールドの場所に独自の値を書く reducer は、フィールドも一緒に動かし、メッセージは再び slot に従う。その値が slot のすでに保持していた値と同じでも変わらない：空の `draft.email` の上で `foo` を表示しているフィールドは、`draft := {name: "", email: ""}` で空になる。slot がそこに保持している値を引き継ぐだけの書き込みは、slot のその場所の値が変わらないかぎりフィールドに触れない。`draft.email` にとっての `draft := draft.copy(name = …)` や、`title := title.trim` がそうである。bind した `Int` / `Float` / `Time` がそもそも読めないテキスト（[§5.1.1](#_5-1-1-elements-that-support-bind)）も、refinement の有無にかかわらず同様である：そのメッセージは読み方のものであり、どの refinement のメッセージよりも先に出る。したがって、フィールドが slot の保持していない値を表示するのは、その理由を述べるメッセージと一緒のときだけである。この規則には 2 つの補足がある。対象のフィールドは同じビューのものである — 1 つの app を複数のホストにマウントした場合（[runtime.md §10.9](./runtime.md#_10-9-ランタイム-api-埋め込み用)）、各ビューの `error(field=…)` は自分のビューのフィールドについて語り、他のビューのフィールドは slot の値を表示したままである。また IME の変換中は、変換が経由する途中の値ごとにメッセージを再計算せず、変換が確定したときに一度だけ決める。

```kumiki snippet
input(bind=draft)
error(field=draft)
```

本節の以前の版が第 2 のモードとして規定していた `strict` prop（拒否された値を受け取り、フォーム単位の `valid` フラグを false にする）は [E0219](./errors.md#e0219-bind-strict-prop) である。そのフラグを読むものは存在せず、最初に持つ初期値を除いて、自身の型が拒否する値を slot が保持することは、そこへ至る他のすべての経路が防ぐように作られている状態である。

---

## 5.2 フォーム要素

複数の入力をまとめて確定送信したい場合は、**form をラップする tile** を作る：

```kumiki fragment
slot loginEmail    : Text                = ""
slot loginPassword : Text     volatile   = ""
slot loginError    : Option(HttpError)   = None
slot loginPending  : Bool                = false

tile LoginForm
    = form(
        column(
          label(text="Email") {for: "loginEmail"},
          input(bind=loginEmail, type="email", id="loginEmail", required=true),
          label(text="Password") {for: "loginPw"},
          input(bind=loginPassword, type="password", id="loginPw", required=true,
                auto-complete="current-password"),
          when(loginError.is-some,
            text(loginError.get.message) {color: "danger"}),
          button(text="Log in", type="submit", loading=loginPending) {bg: "primary"}
        ) {gap: "sm"}
      )

reducer doLogin
    on=ui.submit(LoginForm)
    do= loginError := None
        loginPending := true
        emit login({email: loginEmail, password: loginPassword})

effect login    cap=http.post
                in={email: Text, password: Text}
                out=Result(SessionId, HttpError)
                policy=latest
                map-request={url: "/api/auth/login", body: Json($1), decode: Decoder.Json(SessionId)}
```

### 5.2.1 form props

| prop | 型 | 意味 |
|---|---|---|
| `auto-complete` | `Text` | ブラウザのオートコンプリート（`on` / `off`） |
| `novalidate` | `Bool` | HTML5 標準バリデーションを抑制 |

`novalidate=true` がなければ、先にブラウザが検証する。`required` や `type` が課すチェック（`type="email"`、`type="number"` など）に失敗するコントロールがあると、ブラウザ自身のメッセージとともに送信が止まり、form の reducer は走らない。`novalidate=true` なら送信はアプリに届く。form の中で bind された slot を form 自身が判定すること（[5.2.2](#_5-2-2-submit-の挙動)）は、どちらの場合も変わらない。

form 自体には `onSubmit` を書かない。submit ハンドラは **その form をラップする tile 名**で `ui.submit(WrapperTile)` を reducer の `on=` に書く。

### 5.2.2 submit の挙動

- form の中のコントロールが bind しているすべての slot がバリデーションを通過していれば `ui.submit(WrapperTile)` reducer が呼ばれる
- 1 つでも失敗していれば呼ばれない（個別の error 表示は出る）
- 判定するのは各コントロールが**表示している**値であり、`error(field=…)` と同じ判定を同じ順序で行う（[§5.1.2](#_5-1-2-refinement-の扱い)）：`Int` / `Float` / `Time` のフィールドがその型の値としてまったく読めないテキストを表示していればそれ、そうでなければ refinement に拒否された値を form の中のコントロールがまだ表示していればその値、そうでなければ slot 自身の値。したがって、宣言時の初期値が refinement を満たさない未入力のフィールドも form の送信を止める（[§5.6](#_5-6-バリデーション戦略)）— 理由を示す `error(field=…)` タイルの有無によらない。そのため、そのようなフィールドを持つ form にはそのタイルを置くべきである。拒否された編集や読めないテキストを表示しているフィールドも送信を止める — そうでなければ reducer はフィールドが表示していない、slot が最後に受け入れた値を読むことになる
- 数えるのは form の中で bind されている slot だけであり、それについて判定に加わるのも form 自身のコントロールだけである。form のコントロールが bind していない slot は問わず、form の**外**のコントロールが表示している拒否された値も送信を止めない：form 自身のコントロールは slot の値を表示しており、reducer が読むのもその値である。`error(field=…)` は描画中のビュー全体について判定するので、form の中の `error` タイルがその外側の編集についてメッセージを表示したまま form が送信されることがある
- `button(type="submit")` をクリックするか、`input` で Enter キーで発火
- そのボタンのクリック reducer（ボタン自身への `ui.click`、ボタンを包む tile から持ち上げられたもの、`onClick=` 引数）は submit とは独立している：ボタンをクリックすると、クリック reducer が走り、**かつ** form が送信される。クリック reducer を束縛してもクリックはキャンセルされないので、ここでクリック reducer が代わりを務められないのは `type` だけである：クリック reducer は form の中のボタンの送信を止めず、止めるのは `type="button"` である。（`disabled` / `loading` のボタンも送信しない：無効化されているので、そもそも活性化されない。）
- `type` は `submit` / `button` / `reset` のいずれかで、そのまま DOM に書かれ、意味を持つのは form の中だけである。`type` を書かなかったボタンは HTML の既定に従う — すなわち `submit` になるので、form の中にあって送信させたくないボタンには `type="button"` が必要である。3 つ以外のリテラルは [E0201](./errors.md#e0201-type-mismatch) になる：不正な `type` 属性は `submit` に解決されるので、綴り間違いは送信してしまう
- クリック reducer を持つ `type="reset"` のボタンは、reducer を実行し、**かつ** form をリセットする。リセットはフィールドの DOM 上の値を既定値に戻すが、`bind` された slot はそのまま残る — `reset` を listen しているものはない。form をクリアするには、`type="button"` のボタンの reducer か、送信で走る reducer で slot に書き込む（[§5.2.3](#_5-2-3-clearing-a-form-and-adding-an-empty-row)）

### 5.2.3 フォームのクリアと、空の行の追加 {#_5-2-3-clearing-a-form-and-adding-an-empty-row}

フィールドは空で始まり、その型の規則は空の値を拒否することがある。slot の宣言時の初期値には規則が適用されず、書き込みはその値に戻せる（[ランタイム §10.3.3](./runtime.md#a-write-may-put-the-default-back)）。したがって、入力された値を使う reducer がフォームもクリアする：

```kumiki fragment
type Member = {name: Text where nonempty, email: Text where email}

slot members : List(Member) = []
slot draft   : Member       = {name: "", email: ""}

reducer add on=ui.submit(MemberForm)
    do= members := members.push(draft)
        draft   := {name: "", email: ""}

tile MemberForm = form(column(
    input(bind=draft.name,  id="name"),  error(field=draft.name),
    input(bind=draft.email, id="email"), error(field=draft.email),
    button(text="Add", type="submit")))
```

フィールドはそれぞれ別々に判定されるので、ほかのフィールドが空のままでも、reducer は 1 つだけを埋められる（`draft.name := profile.name`）。

**空の行**。`members` は `{name: "", email: ""}` を受け取らない：初期値は行を持たないので、行が空でもよいと述べているものはなく、`members` から `Member` を読むコードはその規則に頼ってよい。入力中の行は、上の `draft` のように専用の slot に置き、送信されたときに加える。行をその場で編集し、未完成のまま残ることがあるなら、それは別の型である：規則のない型（`type MemberRow = {name: Text, email: Text}`）で行を宣言し、使うところで `Member` にする。行の規則が拒否するリテラルは [E0247](./errors.md#e0247-refused-literal) になる。

動く例：[49-add-and-clear-a-form](https://github.com/kumikijs/Kumiki/blob/main/packages/examples/features/49-add-and-clear-a-form.kumiki)。

---

## 5.3 入力要素の共通 props

| prop | 型 | 意味 |
|---|---|---|
| `bind` | slot、またはその中へのパス（[§5.1](#_5-1-個別入力の双方向束縛)） | 双方向束縛 |
| `value` | expr | 単方向値（`bind` の代わりに、reducer で更新。[§5.3.4](#_5-3-4-単方向の-value)） |
| `onChange` | reducer name | 値変更時に呼ばれる reducer |
| `onInput` | reducer name | input イベントで呼ばれる（onChange より高頻度） |
| `placeholder` | `Text` | プレースホルダ（`input` / `textarea` / `select`） |
| `disabled` | `Bool` | 無効化 |
| `readonly` | `Bool` | 読み取り専用。`button` と `select` にはこの状態がなく（[W0222](./errors.md#w0222-unread-prop-warning)）、`check`・`radio`・`switch`・`slider` ではブラウザが無視する |
| `required` | `Bool` | 必須（[§5.3.2](#_5-3-2-required)） |
| `auto-focus` | `Bool` | コントロールが現れたときにフォーカス（[§5.3.3](#_5-3-3-auto-focus)） |
| `auto-complete` | `Text` | `email` / `current-password` / `new-password` / `off` 等（`button` と `editable` 以外のコントロール） |
| `id` | `Text` | HTML id（label の `for` で参照） |

### 5.3.1 input type 別

```kumiki snippet
input(bind=email, type="email", auto-complete="email")
input(bind=password, type="password", auto-complete="current-password")
input(bind=age, type="number", min=0, max=120)
input(bind=birthday, type="date", min="1900-01-01")
input(bind=search, type="search")
input(bind=phone, type="tel", pattern="[0-9\\-]+")
```

`min`・`max`・`step`・`pattern` は HTML の同名の属性である。ブラウザは `min`・`max`・`step` を `number`・`range`・`date`・`time`・`datetime-local` のフィールドの値と、`pattern` を `text`・`search`・`url`・`tel`・`email`・`password` のフィールドのテキストと比べる。コントロールのうち、これらを持つのは `input` だけである。（`slider` の `min`・`max`・`step` はつまみが動く範囲と刻みを決めるもので、数値である。）

- どれも値の `show` で書き出すので、`min=0` と `min="0"` は同じ制限である。空のテキストは制限なしになる。
- `min` や `max` の `Time` は、そのフィールド自身のテキストと同じ形で書き出す。`type="date"` なら `yyyy-MM-dd`、`type="datetime-local"` なら `yyyy-MM-ddTHH:mm` である。ほかのフィールドは `Time` と比べられないので、そこに書いた `Time` の制限は [E0201](./errors.md#e0201-type-mismatch) になる。
- HTML はフィールドの刻みを `min` から数え、`step` がなければ刻みを 1 とし、刻みの間にある値を拒否する。`min=0.5` だけなら 0.5、1.5、2.5 … しか許さない。そのため、`Float` に束縛され `step` のないフィールドには `step="any"` を書き出し、どの数値も許す。
- ブラウザは `pattern` を最も厳しいモード（`v` フラグ）の正規表現として読み、読めないものは無視する。文字クラスの中で文字そのものを表す `-` は、上の例のようにエスケープする。

これらはブラウザの検証であり、フォームの送信時に行われる（[§5.2.1](#_5-2-1-form-props)）。制限を外れた値も、入力した時点でスロットには届く。スロット自身に守らせる規則は refinement で書く（[§5.1.2](#_5-1-2-refinement-の扱い)）。

### 5.3.2 `required`

`novalidate=true` のないフォームは、中にある `required` のコントロールが空である間は送信されない（[§5.2.1](#_5-2-1-form-props)）。何を空とみなすかは、その要素についての HTML の規則に従う：

| コントロール | 空である状態 |
|---|---|
| `input`、`textarea` | テキストがない。`type="file"` ではファイルがない |
| `check`、`switch` | オフである |
| `radio` | 同じ `group` の radio がどれも選ばれていない。`required` はグループの 1 つに書けば足りる。グループに入っていない radio は確かめられない（[W0226](./errors.md#w0226-required-radio-without-group-warning)） |
| `select` | `placeholder` を表示している。値を持つ option がないときは常にそうなる |

`placeholder` なしで書いた `select` は必ずいずれかの option を表示するので、空にはならない。残りのコントロールには、ブラウザが見つけられる空の状態がない。`slider` は常に数値を持ち、`button` と `editable` は HTML の検証の対象ではない。それらに書いた `required` は、何にも読まれない prop として報告される（[W0222](./errors.md#w0222-unread-prop-warning)）。

動く例：[51-required-controls](https://github.com/kumikijs/Kumiki/blob/main/packages/examples/features/51-required-controls.kumiki)。

### 5.3.3 `auto-focus`

`auto-focus=true` のコントロールは、現れたときにフォーカスを取る：

- アプリがそれをマウントしたとき。最初の描画、ルートのパスの変更、`when`・`if`・`match` がそれを表示するようになったときのいずれも含む
- それを含む `modal`・`drawer`・`popover` が開いたとき。開くたびに取る
- `auto-focus` が `true` に変わったとき、またはそれを含む tile の `hidden` が `false` に変わったとき
- `id` の異なるコントロールや、別のスロットに束縛されたコントロールと入れ替わったとき。ウィザードの次のステップのフィールドがそうである

フォーカスを取るのはそのたびに 1 回である。コントロールを更新する描画も、隣のものが現れたり消えたりしたために同じ場所へ作り直す描画も、ユーザーが置いたフォーカスを動かさない。テーマの変更も、ウィンドウが広がって `hidden` だったコントロールが表示されることも同じである。

いくつかが同時に現れたときは、文書順で最初の、フォーカスを取れるものが取る。無効なものや、閉じたオーバーレイの中にあるものは飛ばす。`tile.mount` の reducer が表示したコントロール（その reducer が開いた `modal` の中のものなど）は、その tile がマウントされた描画のコントロールより優先する。アプリを複数の場所にマウントしているときは、フォーカスのある場所のコントロールを優先する。

フォーカスが動くのは、コントロールを表示した reducer が、それが実行したものも含めてすべて終わったあとである。このフォーカスはほかのフォーカスと変わらない。そのコントロールへの `ui.focus` は reducer を実行し、それは独立した episode になる。

配信されるページ（[ランタイム §10.6.1](./runtime.md#_10-6-1-ssr)）は `auto-focus` を持たない。クライアントがマウントしたときにフォーカスする。ただし、ユーザーが入力を始めたフィールドのように、ページ上の何かがすでにフォーカスを持っていれば動かさない。

---

### 5.3.4 単方向の `value`

`bind=` ではなく `value=` で値を渡したコントロールは、その値を表示するだけで、何も書き込まない。ユーザーの操作はそのイベントの reducer に渡り、どう扱うかは reducer が決める。

```kumiki fragment
tile Topping in=Text = check(value=toppings.has($1), label=$1) {name: $1}

reducer pick on=ui.change(Topping)
    do= if toppings.has($el.name) || toppings.size < 2
          then toppings := toppings.toggle($el.name)
```

イベントの処理が終わると、コントロールは、そのタイルが最後に描画された値を表示する。上の例で 3 つ目のトッピングにチェックを入れても受け付けられないので、そのボックスは空に戻る。reducer が何も書かなかったときも、選ばれたものとは別の値を書いたときも、聞いている reducer が 1 つもないときも同じである。`radio` の `selected` と `editable` の `text` も単方向の値で、`radio` の選択が受け付けられなければ、同じ `group` でその前に選ばれていたものが選ばれた状態に戻る。

いつ戻るかはコントロールによる。

| コントロール | 値を表示し直すとき |
|---|---|
| `check`・`switch`・`radio`・`select` | 変更のたび |
| `slider` | 変更のたび。ドラッグ中は、手を離したとき |
| `ui.input` の reducer（または `onInput`）がある `input`・`textarea`・`editable` | 入力のたび。IME で変換中は、変換が確定したとき |
| それがない `input`・`textarea`・`editable` | ユーザーがフィールドを離れたとき、`ui.change` の reducer の後 |

入力のたびに聞いているものがなければ、フィールドはユーザーが離れるまで入力された文字を保つので、`ui.change` の reducer は入力された全体を受け取る。別の `placeholder` を与えても値が同じであるレンダーは、入力された文字を残す。文字が戻されても、キャレットと選択範囲は元と同じ文字の間に残る。数値は、`1.05` を入力する途中の `1.0` のように、値と同じ数を表している間は書かれたとおりに残る。入力途中の数値・日付・時刻や、別の数を入力するために空にした数値のフィールドも、ユーザーがフィールドを離れるまでは残る。

`bind` も値も渡されていないコントロールは、ユーザーが入れたものを保ち、プログラムはそれを変えない。再描画でタイルの `placeholder` が変わっても、入力したテキストは残る。選ばれていた選択肢が `options` からなくなった `select` は `placeholder` を表示し、`placeholder` がなければ最初の選択肢を表示する。slot が拒否した値を表示している束縛されたコントロールは、refinement のメッセージとともにその値を保つ（[§5.1.2](#_5-1-2-refinement-の扱い)）。

動く例：[one-way-value-follows-the-slot](https://github.com/kumikijs/Kumiki/blob/main/packages/examples/regressions/one-way-value-follows-the-slot.kumiki)。

## 5.4 個別入力イベントを reducer に届ける

`bind` で十分足りない（例：入力の都度カスタム処理を走らせたい）場合は、その入力を**専用の小 tile**でラップして `ui.input` / `ui.change` を受ける：

```kumiki fragment
slot query : Text       = ""
slot hits  : List(Text) = []

effect search cap=http.get
              in=Text
              out=Result(List(Text), HttpError)
              policy=debounce(200ms)
              map-request={url: "/api/search", query: {"q": $1}, decode: Decoder.Json(List(Text))}

tile SearchInput = input(bind=query, type="search", aria-label="Search")

reducer searchTyped on=ui.input(SearchInput)  do= emit search(query)
reducer found       on=search.ok($hits, $sent) do= if $sent == query then hits := $hits
```

reducer が走る時点で、`query` にはこの入力がすでに入っている。`bind` はコントロールのイベントより先に書き込まれる。

`debounce` は入力が続く間リクエストを待たせるだけで、すでに送ったものは止めない。応答は送った順に届くとは限らないので、`found` は、いま入力欄にあるテキストへの応答だけを残す。

ほかの slot から求められる値にイベントは要らない。使う場所でその都度求める。片方のフィールドのイベントで reducer が書いた slot は、もう片方が後から変わっても古いままになる（[§5.6.1](#_5-6-1-フォーム横断の例)）。

`ui.input(TileName)` は TileName tile が描画する**ルート要素**のイベントを受け取る。複合 tile の場合、ルート要素以外を狙うには更に細かい tile に分割する。

---

## 5.5 select / radio

### 5.5.1 select

```kumiki fragment
type Filter = All | Active | Done
slot filter : Filter = All

tile FilterSelect = select(
                      bind=filter,
                      options=[
                        {label: "All",    value: All},
                        {label: "Active", value: Active},
                        {label: "Done",   value: Done}
                      ],
                      placeholder="Filter")
```

#### 3 つの value/state バインディング形式

| 形式 | 例 | 用途 |
|---|---|---|
| `bind=<slot>` | `bind=filter` | 単一 slot に直結。change で slot を自動更新 |
| `bind=<path>` | `bind=draft.priority`、`bind=issues[id].status` | slot の中へのパス（フィールド、`.get`、インデックス）に bind。`_setPath` で immutable update |
| `value=<expr>` | `value=issues[id].status` | **単方向**。値を表示するだけで、何も書き込まない（[§5.3.4](#_5-3-4-単方向の-value)）。change は `ui.change(SelectTile)` reducer で自分でハンドル |

`value=` 形式の場合、change イベントで `ui.change(<SelectTile>)` を購読する reducer が呼ばれ、`$event.value` で選択された variant 値を受け取れる：

```kumiki fragment
tile StatusSelect = select(value=issues[iid].status,
                           options=statusOptions(),
                           placeholder="Status")

reducer updateStatus
    on=ui.change(StatusSelect)
    do= match routeIssueId(route) with
          | Some(iid) -> { issues[iid].status := $event.value;
                           issues[iid].updatedAt := now }
          | None      -> ()
```

#### `input` / `textarea` の変更検出

input/textarea も `bind=` で slot を更新するほか、`ui.change(InputTile)` / `ui.input(InputTile)` reducer で fire できる。`$event.value` に現在の text が入る。

### 5.5.2 radio

radio はグループ化のため `group` prop を持つ。これは radio の `<input>` の HTML `name` 属性であり、同じ `group` を共有するラジオが 1 つの組になって、一度にチェックされるのは多くとも 1 つである：

```kumiki fragment
tile FilterRadioAll    = radio(group="filter", value=All,    selected=(filter == All))    {label: "All"}
tile FilterRadioActive = radio(group="filter", value=Active, selected=(filter == Active)) {label: "Active"}
tile FilterRadioDone   = radio(group="filter", value=Done,   selected=(filter == Done))   {label: "Done"}

tile FilterRadioGroup = column(FilterRadioAll, FilterRadioActive, FilterRadioDone)

reducer setFilterAll    on=ui.change(FilterRadioAll)    do= filter := All
reducer setFilterActive on=ui.change(FilterRadioActive) do= filter := Active
reducer setFilterDone   on=ui.change(FilterRadioDone)   do= filter := Done
```

または、`bind` で union 型を直接受ければ単一 reducer 不要：

```kumiki fragment
tile FilterRadioGroup = column(
                          radio(group="filter", bind=filter, value=All)    {label: "All"},
                          radio(group="filter", bind=filter, value=Active) {label: "Active"},
                          radio(group="filter", bind=filter, value=Done)   {label: "Done"})
```

こちらが推奨。

`group` の代わりに `name` を引数または props ブロックに書いた radio も、同じようにそれでグループ化される。両方あれば読まれるのは `group` で、`kumiki check` は `name` について警告する（[W0217](./errors.md#w0217-name-beside-group-warning)）。

---

## 5.6 バリデーション戦略

Kumiki のバリデーションは **3 層**：

| 層 | 担当 | 例 |
|---|---|---|
| 型 | コンパイラ | `slot age : Int` には文字列を入れられない |
| refinement | ランタイム | `age : Int where between(0, 120)` |
| フォーム横断 | reducer / fn | 「password と password-confirm が一致」 |

refinement 層は [§1.3.3](./language.md#_1-3-3-登録済み-refinement-述語) が登録する**すべて**の述語を対象とする。標準ライブラリのドメイン型が宣言に使っている述語も含まれる — `Email`、`Url`、`Uuid`、`HttpStatus` は refinement 付きの nominal（[標準ライブラリ §2.1.3](./stdlib.md#_2-1-3-domain-types-provided-by-the-standard-library)）なので、これらで宣言された slot は `Text where email` と書かれた slot とまったく同じように検査される。ツールチェーンがチェックへ lowering できない述語は、黙って通るチェックではなくビルドエラー（[E0803](./errors.md#e0803-unimplemented-refinement)）になる。

2 つの書き込み経路は報告の大きさが異なり、さらに `bind` は書き込むパスでだけ判定される（後述）。代入は、1 つのフィールドだけを書くもの（`signup.name := …`）でも値全体で判定される：

- **代入**（reducer 内の `age := …`）はバッチ全体を破棄し、報告する — slot は書かれず、effect も発行されない（[ランタイム §10.3.3](./runtime.md#_10-3-3-batching)）。
- **`bind`** はそのフィールドの値だけを受け取らず、何も報告しない。入力途中の値は欠陥ではなく想定内だからである。フィールドはその値を表示し続け、`error(field=…)` がそのメッセージを出す（[§5.1.2](#_5-1-2-refinement-の扱い)）。

どちらも**宣言時の初期値**は通さない： `slot email : Email = ""` は自分自身の refinement が拒否する値から始まり、それが未入力のフォームにメッセージを出す仕組みである（[§5.7.1](#_5-7-1-refinement-violation-of-an-individual-field)）。そして、どちらもその値に戻せる（[§5.2.3](#_5-2-3-clearing-a-form-and-adding-an-empty-row)）。

slot の一部への `bind`（`input(bind=form.age)`、`input(bind=draft.nick.get)`）は、**書き込むパスで**判定する：そのパスに沿った述語（slot 自身の型のものを含む）と、パスの終点より下のすべての述語である。兄弟フィールドの述語はそのパス上にないので、兄弟が失敗していても書き込みは拒否されない。これにより、デフォルトが複数のフィールドで失敗するレコードでも、どの順番でも入力できる。`error(field=…)` が判定するときは、拒否された値を表示しているフィールドをその時点の slot に重ねて判定する。したがって、後から兄弟フィールドを書いても、そのフィールドにもう当てはまらないメッセージが戻ってくることはない。slot 全体に bind したコントロールは、その中へ bind したフィールドが収まる値を表示しているので、両方が拒否された値を表示しているときは slot 全体の値を先に重ね、その上にフィールドの値を重ねる。

### 5.6.1 フォーム横断の例

```kumiki fragment
slot pw  : Text volatile = ""
slot pw2 : Text volatile = ""

fn matching(first: Text, second: Text) -> Bool = first == second

effect signUp cap=http.post
              in={password: Text}
              out=Result(Unit, HttpError)
              map-request={url: "/api/sign-up", body: Json($1), decode: Decoder.None}

reducer doSignup
    on=ui.submit(SignupForm)
    do= if matching(pw, pw2) then emit signUp({password: pw})

tile SignupForm = form(
    column(
        input(bind=pw, type="password", required=true)
          {id: "pw", aria-label: "Password", auto-complete: "new-password"},
        input(bind=pw2, type="password", required=true)
          {id: "pw2", aria-label: "Password again", auto-complete: "new-password"},
        when(pw2 != "" && not matching(pw, pw2),
          text("Passwords don't match") {color: "danger"}),
        button(text="Sign up", type="submit", disabled=not matching(pw, pw2)) {id: "send"}
    ) {gap: "sm"}
)
```

- 不一致は、必要な場所で 2 つの slot から求める。そのため、どちらのフィールドを編集してもメッセージとボタンが追従する。2 つ目のフィールドの `ui.input` で書く slot に持たせると、1 つ目のフィールドを後から変えたことに気づかない。
- 送信のときにもう一度確かめる。無効にしたボタンは訪問者に見せるものであって、フォームの送信はボタンを通るとは限らない。

動作する例：[50-password-confirmation](https://github.com/kumikijs/Kumiki/blob/main/packages/examples/features/50-password-confirmation.kumiki)。

---

## 5.7 エラー表示

### 5.7.1 個別フィールドの refinement 違反 {#_5-7-1-refinement-violation-of-an-individual-field}

`error` 要素で表示：

```kumiki snippet
input(bind=email, type="email")
error(field=email)
```

`error(field=...)` は対象フィールドの現在の検査エラーをレンダリングする組み込み tile。slot から述語を読み取り、フィールドが**表示している**値がそれを満たさないときにそのメッセージを表示し、満たすときは何も表示しない。それは slot の現在の値だが、bind されたコントロールが refinement に拒否された値を表示している間は、その値が判定される（[§5.1.2](#_5-1-2-refinement-の扱い)）。したがって型に refinement を持たない slot にはどの値についても表示すべきメッセージがない — これは slot についての言明であり、その中の値についての言明ではない。それでも表示しうるのは、値についてではない唯一のメッセージである：bind された `input` が slot の `Int` / `Float` / `Time` としてそもそも読めないテキストを表示している間（[§5.1.1](#_5-1-1-elements-that-support-bind)）、メッセージはその読み方のもの（下の `int` / `float` / `time`）であり、どの slot でも、どの refinement よりも先に出る — `Int where between(0, 120)` への `"1.5"` は整数ではないのであって、範囲外の数ではない。

述語を複数持つ型（[§1.3.1](./language.md#_1-3-1-構文)）では、§1.3.1 が与える順で、現在の値が**最初に失敗した述語**のメッセージが出る。`slot draft : Text where nonempty where len-lt(7) = ""` の手つかずのフィールドは「Required」であり、空の値が十分満たしている側の境界ではない。

`field=` は slot、または slot の中への**パス**を指す：slot の名前に続くステップで、各ステップはレコードのフィールド（`form.email`）、`Option` / `Result` のペイロードへの `.get`（`draft.get.title`）、あるいは `List`（`rows[0]`、`rows[i]`）や `Map`（`book["b"]`、`book[k]`）へのインデックスである。`Option` か `Result` として読まれるプログラム自身の union（[標準ライブラリ §2.2.3 の dispatch 規則](./stdlib.md#_2-2-3-list-t)）は、その型と同じに `.get` で辿れる：`type Seats = Some(Int) | None` なら、`error(field=seats.get)` は `Some` の payload を指す。

```kumiki snippet
input(bind=form.email, type="email")
error(field=form.email)
input(bind=form.age, type="number")
error(field=form.age)
```

パスがあるとき、tile はそのパスかそれより下の失敗だけを描画する。slot はそのパスへの `bind` と同じようにそのパスで判定される（[§5.6](#_5-6-バリデーション戦略)） — パスに沿った述語と、パスの終点より下のすべての述語 — ので、兄弟の失敗はこの tile のものではない。`email` と `age` がどちらも失敗するレコードでは、各フィールドがレコードのどこにあっても、`error(field=form.email)` は email のメッセージを、`error(field=form.age)` は age のメッセージを描画する。bind された `input` が読めないテキストは、その input が bind するパスでの失敗である：age のフィールドの `"1.5"` は `error(field=form.age)` では「Must be a whole number」であり、`error(field=form.email)` のメッセージではない。slot だけを書けば slot 全体が対象になる：`error(field=form)` は `form` のどこかで最初に見つかった失敗を描画する。値に届かないパス — `None` や `Err` への `.get`、`List` の末尾を越えたインデックス、`Map` にないキー — にはそこで失敗するものがなく、何も描画しない。

インデックスのキーはインデックスの型の任意の式（`List` なら `Int`、`Map` ならキーの型）で、`bind=rows[i].title` と同じく描画のたびに読み直される（[§5.1](#_5-1-個別入力の双方向束縛)）。slot `i` が変われば、`error(field=rows[i].email)` はそのとき `i` が指す要素の失敗を描画する。`Map` のキーを回る `for` の中では、`error(field=book[k].email)` が各エントリのメッセージをその横に置く。どの要素も指さないキーは、リテラルのキーと同じく何も描画しない。キーはほかの読み出しと同じ読み出しである：それを読むことが panic する — `sel` が `None` を持つときの `rows[sel.get].email`、`order` が空のときの `rows[order[i]].email` — なら、`bind=` と同じく描画が panic する。何も描画しないのは、値に届かないパスだけである。

パスは slot の型に照らして検査される：フィールドのステップや `Text` のリテラルのキーが指す、レコードにないフィールドや、ユニオンか `Tuple` へのフィールドのステップは [E0108](./errors.md#e0108-undef-member)、`Int` でない `List` のインデックスや型の違う `Map` のキーは [E0201](./errors.md#e0201-type-mismatch)、`Set` へのインデックスは [E0232](./errors.md#e0232-index-into-set)、スカラー・`Option`・`Result`・`Tuple`・union へのインデックスや、`Text` でないキーによるレコードへのインデックスは [E0238](./errors.md#e0238-unindexable-read) である。それ以外は slot の中のどの場所も指さず、tile が描画しうる失敗がないので [E0230](./errors.md#e0230-error-field-not-path) になる：リテラル（`field="email"`）、`for` の変数や tile の `$1` のようなローカルな名前、`route` slot、値を導出するメンバー（`.length`）、union へのメンバーのステップ（`Option` / `Result` として読まれる union への `.get` を除く）、呼び出し、そのほかの式、キーがフィールドの 1 つを名指すか計算された `Text` であるレコードへのインデックス。`field=` を持たない `error()` も同じである。`{…}` ブロックに書かれた `field` は同じ prop であり、`field=` と同じように読まれ、判定される。ただし tile-test の `expect` ではブロックは比較されないので、そこに書いた `field` は読まれず、E0230 になる。

### 5.7.2 標準メッセージ {#_5-7-2-standard-messages}

| 述語 | デフォルト |
|---|---|
| `email` | "Invalid email format" |
| `url` | "Invalid URL" |
| `uuid` | "Invalid identifier" |
| `nonempty` | "Required" |
| `len-eq(N)` | "Must be exactly N characters" |
| `len-lt(N)` / `len-gt(N)` | "Must be less than / more than N characters" |
| `between(A, B)` | "Must be between A and B" |
| `positive` / `negative` | "Must be positive" / "Must be negative" |
| `regex(P)` | "Does not match pattern" |
| `one-of(...)` | "Must be one of: ..." |
| `int`（`Int` でないテキスト、[§5.1.1](#_5-1-1-elements-that-support-bind)） | "Must be a whole number" |
| `float`（`Float` でないテキスト） | "Must be a number" |
| `time`（`Time` でないテキスト） | "Must be a date" |

カスタムメッセージは `theme.errors` で上書き（キーは表の 1 列目で、`int` / `float` / `time` も含む）：

```kumiki snippet
theme MyTheme = {
    ...,
    errors: {
        email: "正しいメールアドレスを入力してください",
        nonempty: "入力してください"
    }
}
```

---

## 5.8 サブミット中の UI {#_5-8-ui-during-submission}

```kumiki fragment
slot loginPending : Bool = false

reducer doLogin
    on=ui.submit(LoginForm)
    do= loginPending := true
        emit login({email: loginEmail, password: loginPassword})

reducer loginOk
    on=login.ok($s, _)
    do= loginPending := false
        session := Some($s)
        emit navigate({path: "/app", params: {}, query: {}})

reducer loginErr
    on=login.err($e, _)
    do= loginPending := false
        loginError := Some($e)
```

`button.loading` で自動的にスピナー表示・無効化。

---

## 5.9 multi-step フォーム

```kumiki fragment
type Step = Account | Profile | Confirm

slot step : Step = Account
slot acct : {email: Text, pw: Text}     = {email: "", pw: ""}
slot prof : {name: Text, bio: Text}     = {name: "", bio: ""}

fn nextStep(s: Step) -> Step = match s with | Account -> Profile | Profile -> Confirm | Confirm -> Confirm
fn prevStep(s: Step) -> Step = match s with | Profile -> Account | Confirm -> Profile | Account -> Account

tile NextBtn = button(text="Next") {bg: "primary"}
tile PrevBtn = button(text="Back") {variant: "ghost"}

reducer next on=ui.click(NextBtn) do= step := nextStep(step)
reducer prev on=ui.click(PrevBtn) do= step := prevStep(step)

tile Wizard = column(
                ProgressIndicator(step),
                match step with
                  | Account -> AcctStep
                  | Profile -> ProfStep
                  | Confirm -> ConfirmStep,
                row(PrevBtn, NextBtn) {gap: "sm"})
```

各ステップは独立した tile に分割すれば AI も追跡しやすい。

---

## 5.10 ファイルアップロード {#_5-10-file-upload}

```kumiki fragment
slot avatar : Option(File) = None

tile AvatarPicker = input(type="file", accept="image/*")

reducer pickFile
    on=ui.change(AvatarPicker)
    do= avatar := $event.files.head

tile UploadBtn = button(text="Upload")

reducer upload
    on=ui.click(UploadBtn)
    do= match avatar with
            | Some(f) -> emit uploadFile({file: f})
            | None    -> ()

tile AvatarUpload = column(
                      AvatarPicker,
                      when(avatar.is-some,
                        image(src=file-url(avatar.get)) {w: 100, h: 100, aspect: "1/1"}),
                      UploadBtn)

effect uploadFile  cap=http.post
                   in={file: File}
                   out=Result({url: Url}, HttpError)
                   policy=latest
                   map-request={url: "/api/upload", body: Multipart({file: FileV($1.file)}), decode: Decoder.Json({url: Url})}
```

`file-url(file)` は `URL.createObjectURL` 相当の組み込み（自動解放）。`File` を取って `Text` を返し、それ以外のものは引数の位置で [E0201](./errors.md#e0201-type-mismatch) になる。`$event.files.head` を入れた slot は `Option(File)` であって `File` ではない：上のように、slot が持っていると分かっている位置では `.get` で、そうでなければ `match` でファイルを取り出す。`Text` に持っている URL は、そのまま `image(src=…)` に渡す。

`accept` / `multiple` は `type="file"` のときのみ有効。他の `type` で使う場合 — あるいは `type` を省略した場合（デフォルトは `"text"`）— typecheck が [E0206](./errors.md#e0206-file-only-prop) で拒否する。

---

## 5.11 設計上の判断記録

| 判断 | 理由 |
|---|---|
| `bind` で slot 直結 | controlled/uncontrolled の二重モデルを排除 |
| イベントセレクタは tile 名のみ | CSS 知識依存を排除、Kumiki のレイヤ分離と整合 |
| form の submit ハンドラは form 自体ではなくラッパ tile に bind | 「どの reducer で受けるか」が tile ツリー上で 1 箇所に見える |
| refinement で型レベルバリデーション | 「型が通れば値が妥当」 |
| エラーメッセージを theme で集中管理 | i18n と一貫性 |
| multi-step は slot で表現 | 専用 wizard DSL を増やさない |
| ファイルは `Bytes` ではなく `File` 型 | サイズ・MIME・名前を構造化 |
| `radio` の `group` prop | HTML name 属性をラップ、Kumiki 内で完結 |

---

## 5.12 次

- HTTP の詳細 → [HTTP / Storage](./http.md)
- ライフサイクル → [ライフサイクル](./lifecycle.md)
