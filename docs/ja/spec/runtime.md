# ランタイム実装ガイド

ランタイム実装者向けに、コンパイルパイプラインと実行モデルを定義する。

## 10.1 コンパイルパイプライン

7 つのフェーズがあり、それぞれが自分の担当するエラーを次へ渡さずに弾く:

| フェーズ | 生成物 | 弾くもの |
|---|---|---|
| parse | AST | — |
| 名前解決 | resolved AST | `undef-ref`、dangling 参照 |
| 型検査 | typed AST | `type-mismatch`、refinement 違反 |
| effect 解析 | effect-annotated AST | `cap-missing`、直接呼び出し |
| 純粋性検査 | verified AST | `reducer-side-effect`、`tile-mutation` |
| lower | IR (Kumiki Intermediate Representation) | — |
| codegen | ランタイム成果物 | — |

codegen が出力する成果物は 4 つ: signal graph（JS または WASM）、effect dispatcher テーブル、episode logger、dev-tool trace UI。エラーは [AI 編集](./ai-edit.md) の構造化エラーで返す。

---

## 10.2 IR

中間表現は **Typed Dataflow Graph**。ノードは次のいずれか：

| ノード種 | 役割 |
|---|---|
| `slot-read` | slot からの読み取り |
| `slot-write` | slot への書き込み（reducer のみ） |
| `field-access`, `index` | record/collection 要素アクセス |
| `op`, `call` | 演算・関数呼び出し（`fn` 定義済み関数も含む） |
| `fn-body` | `fn` レイヤの本体（純粋計算、引数のみ依存） |
| `match` | union 分岐 |
| `if`, `when`, `for` | 制御 |
| `emit` | effect 放出 |
| `event-source` | event の入口 |
| `dom-node` | DOM 出力ノード |
| `dom-bind` | DOM ノードへの slot 紐付け |

エッジは依存関係（dataflow）。

### 10.2.1 IR シリアライズ形式

JSON でデバッグ可能、本番は CBOR（バイナリ）：

```json
{
  "version": "0.1",
  "slots": [
    {"name": "todos", "type": "...", "init": "...", "hash": "..."},
    {"name": "draft", "type": "Text", "init": {"text": ""}, "hash": "..."}
  ],
  "effects": [
    {"name": "persist", "cap": "storage.write", "in": "...", "out": "Unit", "policy": "debounce:300"}
  ],
  "reducers": [
    {
      "name": "addTodo",
      "on": {"kind": "ui.submit", "selector": {"tile": "NewTodoForm"}},
      "do": [
        {"op": "let", "name": "id", "value": {"op": "call", "fn": "TodoId.fresh"}},
        {"op": "slot-write", "lhs": {"slot": "todos", "key": {"var": "id"}}, "rhs": "..."},
        {"op": "slot-write", "lhs": {"slot": "draft"}, "rhs": {"text": ""}},
        {"op": "emit", "name": "persist", "args": [{"slot-read": "todos"}]}
      ]
    }
  ],
  "tiles": [
    {
      "name": "App",
      "body": {"kind": "page", "children": [...]},
      "deps": ["slot:todos", "slot:draft", "tile:TodoList", "fn:matchFilter"]
    }
  ],
  "fns": [
    {
      "name": "matchFilter",
      "params": [{"name": "t", "type": "Todo"}, {"name": "f", "type": "Filter"}],
      "ret": "Bool",
      "body": {"op": "match", ...},
      "hash": "..."
    }
  ],
  "app": {
    "name": "TodoApp",
    "caps": ["storage.read", "storage.write"],
    "routes": {"/": "App", "/404": "NotFound"},
    "init": [{"emit": "loadTodos", "args": []}],
    "theme": "DefaultTheme"
  }
}
```

---

## 10.3 Signal Graph

ランタイムは IR から **静的 signal graph** を生成する。Solid 風の fine-grained reactivity だが、Kumiki では**コンパイル時にグラフ構造が完全に決まる**（実行時にシグナル追跡しない）。

### 10.3.1 ノード種

| ノード | 入力 | 出力 |
|---|---|---|
| `SlotNode` | – | slot 値 |
| `ComputeNode` | 上流ノードの値 | 派生値 |
| `BindNode` | 上流ノードの値 | DOM 操作 |
| `EventNode` | DOM event | reducer 呼び出し |

### 10.3.2 更新アルゴリズム

```
on reducer execution:
    collect modified slots into Set<SlotId>
    for each modified slot:
        for each downstream ComputeNode/BindNode (precomputed):
            mark dirty
    process dirty queue in topological order:
        recompute ComputeNode
        apply BindNode → DOM mutation
```

依存関係はコンパイル時に静的に解析されているので、実行時の追跡コストは 0。

### 10.3.3 batching

1 つの reducer 実行内のすべての slot 変更は **1 つのバッチ**として扱う。`for` ループ内の連続変更も同一バッチ。バッチ確定後に signal graph を 1 度だけ更新する。

#### バッチは全部通るか全部通らないかのどちらか {#a-batch-commits-all-or-nothing}

**書き込みごとに**、対象 slot の refinement（[登録済み refinement 述語](./language.md#_1-3-3-登録済み-refinement-述語)）に照らして検査する。バッチ最終値だけではない。検査に使う refinement は、slot の*型*が表す連鎖 — 別名・`nominal` ラッパー・`where`・型引数をそのまま返すジェネリック（`type NonEmpty(T) = T where nonempty` のもとでの `NonEmpty(Text)`） — に沿って持たれているものであり、標準ライブラリ自身の宣言も含まれる：`Email` は標準ライブラリが宣言する refinement 付き nominal（[ドメイン型](./stdlib.md#_2-1-3-domain-types-provided-by-the-standard-library)）なので、`slot e : Email` は `slot e : Text where email` とまったく同じように `email` で検査される。型の**内側**に書かれた refinement も、それが書かれたパスで検査される（[§1.3.3](./language.md#_1-3-3-登録済み-refinement-述語)）：`slot form : {email: Text where email}` のもとで `form.email := "nope"` も `form := {email: "nope"}` も拒否され、自身の述語を満たさない union のペイロードやコンテナの要素も同様である。述語を複数持つ型はそのすべてに照らして検査され、拒否が名指すのは、§1.3.1 が与える順で値が最初に失敗した述語である（[§1.3.1](./language.md#_1-3-1-構文)）。**いずれか 1 つの書き込みでも**拒否された場合、その reducer 適用は丸ごと破棄される。slot は 1 つも書かれず、`emit` は 1 つも発行されず、`stop-timer` も走らず、再レンダリングも起きない。

バッチ単位ではなく書き込み単位なのは、バッチが map であり各 slot について最後に代入された値しか覚えていないからである。slot の範囲から出て戻ってくる `for` ループは合法な値で終わり、途中で通過した非合法な値 — 下記のとおり後続のすべての文から読める — は一度も検査されない:

```kumiki fragment
reducer drift on=ui.click(Btn)
    do= for d in [1, 1, 1, 1, -1, -1, -1, -1] { count  := count + d    # 4 に到達する
                                                mirror := mirror + count }
```

これは panic では**ない** — アプリは操作可能なまま、slot は無傷で、`app.error` も発火しない — が、決して沈黙しない。runtime は

```
[kumiki] reducer "bump" was rejected: slot "count" cannot hold 4 (between(0, 3)). No slot was written and no effect was emitted.
```

を `console.error` に報告する（slot の型の内側に書かれた述語なら、失敗した場所へのパスを添えて `slot "form" cannot hold {"email":"nope"} (email at .email)` と報告する。`volatile` な slot が拒否した値は `"[volatile]"` とし、パスは付けない）。未処理の effect エラー（[標準 capability](./stdlib.md#_2-5-standard-capabilities)）と同じ経路・同じ契約であり、検証ティア（`smoke` / `runScenario` / e2e）がすべて拾う。

このルールがあるのは、もう一方の選択肢 — 拒否された slot だけを飛ばして残りを書く — が reducer を半分だけ適用し、さらに slot が一度も取らなかった値を隣の slot へ逃がしてしまうからである。body の後続文は構築途中のバッチを読むためだ:

```kumiki fragment
type Small = nominal Int where between(0, 3)
slot count : Small = 0
slot mirror : Int  = 0

reducer bump on=ui.click(Btn)
    do= count  := count + 1      # 上限では、この値は拒否される
        mirror := count          # ...そしてここから読めてはならない
```

到達しうる境界はプログラム側の責任であって runtime の責任ではない。ガードは自分で書く:

```kumiki fragment
reducer bump on=ui.click(Btn)
    do= if count < 3 then count := count + 1
```

プログラムの外から来る値は、reducer に届く前に検査される。`Decoder.Json(T)` が decode した値が `T` でない（形が違う、または `T` の述語が拒否する）レスポンスや保存値は、effect の `.err` になり（[§6.1.4](./http.md#_6-1-4-decoder-型)、[§6.7.2](./http.md#_6-7-2-宣言-localstorage)）、プログラムの `.err` reducer が扱う。そうでなければ、その書き込みがこの規則で破棄される `.ok` になり、reducer が行った他のすべて（ロード状態を終えることなど）も一緒に破棄される。

refinement が門番を**しない**ものが 2 つある:

- **宣言時の初期値**。`slot email : Text where email = ""` は自身の refinement が拒否する値を最初から保持する。これこそが、手つかずのフォームで `error(field=email)` にメッセージを出させている仕組みである（[エラー表示](./forms.md#_5-7-エラー表示)）。書き込みは、全体でも一部でも、この値に戻せる（[後述](#a-write-may-put-the-default-back)）。
- **双方向 `bind`**。入力の拒否はフィールド単位で、報告も出ない（[refinement の扱い](./forms.md#_5-1-2-refinement-の扱い)）。入力途中の値は欠陥ではなく想定内だからである。slot は以前の値を保ち、フィールドは入力されたものを表示し続け、`error(field=…)` はフィールドが表示しているものについてメッセージを出す。

#### 書き込みは初期値に戻せる {#a-write-may-put-the-default-back}

slot の宣言時の初期値が同じ場所に持っている値を、述語は拒否しない。したがって、入力された値を使うバッチの中で初期値を書けば、フォームをクリアできる:

```kumiki fragment
slot name  : Text where nonempty = ""    # 不正な値で始まる — 許される
slot names : List(Text) = []
reducer add on=ui.submit(NameForm)
    do= names := names.push(name)
        name  := ""                      # 初期値に戻す — 許される
```

「場所」とは拒否の報告が名指す場所である: slot 自身、レコードのフィールド、初期値が同じタグであるときのバリアントのペイロード、タプルの要素、List の同じ添字の要素、Map の同じキーのエントリ。それぞれを別々に比べるので、`slot form : {title: Text where nonempty, who: Text where nonempty} = {title: "", who: ""}` では `form := {title: "", who: ""}`、`form.title := ""`、`form := {title: "", who: "Ada"}` のどれも受け取られる。別の場所に初期値が持っている値は関係しない: 空で始まる `Map` に加える行の中の `""` は拒否される（[フォーム §5.2.3](./forms.md#_5-2-3-clearing-a-form-and-adding-an-empty-row)）。

この規則は、reducer・`bind`・ホストの書き込みについてのものである。戻した値は refinement に**違反したまま**なので、手つかずのフォームと同じく、`error(field=…)` はメッセージを表示し、それを bind するフォームは送信されない。

拒否するしかない場所に直接書いたリテラルは、プログラムを動かす前に報告される（[E0247](./errors.md#e0247-refused-literal)）。

#### ループの中の書き込み {#writes-in-a-loop}

書き込みは、変更する前の値をそのまま残す：`let`、別の slot、emit の引数、episode ログは、渡されたときの値を持ち続ける。reducer が `Map`・`Set`・`List`・record に最初に書き込むときにコピーが作られ、同じ実行の中の後の書き込みは、ほかの何かがそれを丸ごと読むまで、そのコピーに対して行われる。したがって、コレクションを埋めるループの時間は、そのエントリの数に比例する：

```kumiki fragment
reducer index on=ui.click(Btn)
    do= for x in items { byId[x.id] := x
                         ids := ids.add(x.id)
                         groups[x.kind] := groups.get-or(x.kind, []).push(x) }

fn byId(items: List(Item)) -> Map(Text, Item) = items.fold({}, $1.insert($2.id, $2))
```

これはパスを通した書き込み、代入先そのものに対する `insert`・`add`・`remove`・`toggle`・`update`・`push`、そして `fold` のアキュムレータに対する同じメソッドに当てはまる。コレクションの 1 か所を読むこと（`m[k]`、`m.get-or(k, 0)`）や、それについて尋ねること（`has`・`size`・`length`・`is-empty`・`contains`）では、コピーへの書き込みは続く。丸ごと読むと（`let before = m`、`emit save(m)`、`m.values`）続かない：`before` は変わってはならないので、次の書き込みはもう一度コピーする。slot の型の内側の refinement は、それぞれの書き込みが置いたものについて検査され、バッチの終わりに値全体について検査される。

#### コミットしたバッチの後に続くもの {#what-follows-a-committed-batch}

バッチがコミットされると、reducer がその episode に記録され、reducer の emit は emit した順に dispatch され、その `stop-timer` が実行され、ページは書き込まれた内容を描画し、バッチが slot を変えたときはその描画が記録される（[§10.5.1](#_10-5-1-structure-of-an-episode) の `reducer` step と `signal-update` step）。これらはそれぞれ、それより前のものが throw したかどうかにかかわらず実行される。emit の dispatch や、reducer またはその描画を記録するホストの episode logger のように、そのどれかが throw しても、後の emit は dispatch され、タイマーは止まり、ページは描画される。コミットしたバッチが中途半端に適用されたまま残ることはない。描画は 1 度に 1 つである。別の描画がページを書き換えている間に求められた描画は、それが書き換え終えた後に、その時点の slot の値で行われる。書き換えの間の書き込みのうち、slot の値を変えないものは描画を求めない。1 つの描画から続けて行われる描画は 20 回までである。それを超えるときは、ページが描かれるたびに slot が書き込まれていることを `console.error` が知らせ、ページは最後に描かれたままになる。

throw されたものは、残りがすべて実行された後で、reducer の本体の外の throw として引き渡される。reducer が開いた episode を episode logger が閉じるときの throw も同じである。episode logger がその episode を開くときの throw も同じように、ほかの throw より先に引き渡される。reducer はそれでも実行され、logger が throw する前に episode を開いていたなら、その episode は reducer の実行が終わるときに閉じられる。effect の結果では各 throw が [§10.4.5](#_10-4-5-delivery-of-results) のとおりに報告され、`app.error` reducer と `route.error` reducer ではその reducer 自身の失敗として報告される（[lifecycle.md §7.2.3](./lifecycle.md#_7-2-3-the-app-error-reducer)、[§7.5](./lifecycle.md#_7-5-404-と-error-ページ)）。それ以外のトリガーでは、クリックのようにその reducer を実行したものへ渡される。throw した step が 1 つならその throw そのもの、複数ならそれぞれの throw を順に保持する 1 つの `AggregateError` であり、そのメッセージは各 throw のメッセージを挙げる。これらの step の中で走る reducer、たとえば描画が発火する `tile.mount` reducer は、自分の throw をその step へ 1 つずつ引き渡すので、各 throw はやはり個別に報告される。

### 10.3.4 DOM レンダリングの不変条件

- **null/undefined 子ノードは skip される**。`when(false, X)` のような偽分岐は `null` を子に渡すが、`renderTile` はそれを無視して兄弟だけを描画する
- **`column` / `row` / `card` / `box` / `panel` / `stack` / `region` / `scroll`** はすべて `<div>` ベースのコンテナ。`stack` は `column` 相当（vertical stack）
- **`fieldset`** は `<fieldset>` である。ブラウザが与える枠線・パディング・マージン・最小幅は `0` にリセットされ、`<div>` のコンテナと同じように配置される。それらを設定する prop があればそちらが勝つ。空でない `legend` を持つ `fieldset` はそれを `<legend>` として子の前に置き、支援技術にはそれがグループの名前になる
- **`grid`** は `display: grid` + `cols` prop で `grid-template-columns: repeat(N, 1fr)` （数値）または直接 CSS 値（文字列）
- **`divider`** は `<hr>` 単独要素（children なし）
- **timer reducer** は `setInterval` で発火、app の `dispose` 時に `clearInterval` で停止

### 10.3.5 input/textarea/select の bind path

`bind=draft.title` や `bind=rows[i].title` のように **nested lvalue path** に bind できる（[フォーム §5.1](./forms.md#_5-1-個別入力の双方向束縛)）。ランタイムは：
- 表示: `_live[root][...path]` を辿って初期値を読む。インデックスのステップは読み出し `rows[i]` と同じく読み、そのキーは描画のたびに評価する
- 変更: 入力イベントで `_setPath` を使い root slot を immutable に更新し、その書き込みをそれ自身の episode として記録する（[§10.5.1](#_10-5-1-structure-of-an-episode)）
- focus 復元: `data-kumiki-bind` 属性に full path 文字列 (`"draft.title"`、`"rows[0].title"` — インデックスのステップは指すキーで綴る) を入れて識別

### 10.3.6 動的 theme switching

`app theme = themeName` のように **slot 名で theme を指定**できる。ランタイムは：
- `app.themeName` が `app.themes` に存在しなければ、`_live[app.themeName]` を読んで theme 名を解決
- 各 `render()` の冒頭で `applyThemeDefaults` を再実行 → slot 値の変更がページのスタイル（[§10.9.1](#_10-9-1-web-component-embedding-definekumikielement)）と注入済みのベーススタイルシートに反映
- 解決された theme が、マウント済みツリーを塗ったときの theme と違えば、ページを塗り直す。トークン prop（`bg`, `color`, `pad`, `gap`, `radius`, `shadow`、タイポグラフィ等）は tile の描画時にリテラル値へ解決されるため、自身の prop が変わらない tile は放っておくと旧 theme の値のままになる。その描画パスは差分を取らず、ツリーを作り直す。切替をまたいで要素の同一性は保たれない：フォーカス中のコントロールは他の再構築と同じ方法でフォーカスと選択範囲を取り戻し、どの slot も持たない DOM 状態は初期状態に戻る：スクロール位置、制御されていない `<details>`、bind されていない input の入力中テキスト、file input の選択、再生中のメディア、そして `bind` が拒否したテキスト（作り直されたコントロールは slot が保持している値を表示し、そのフィールドの `error(field=…)` のメッセージも拒否されたテキストとともに消える）。切替は入場アニメーションを再生し直さない：作り直された要素のうち `transition` や `motion` を持つものは、一回きりのアニメーションなら最終フレームをすぐに表示し、繰り返すアニメーションは動き続ける。アプリのどのビューも、hydration の有無にかかわらず同じように振る舞う

```kumiki snippet
slot themeName : Text = "Light"
theme Light = { colors: {bg: "#fff", fg: "#222"}, ... }
theme Dark  = { colors: {bg: "#222", fg: "#eee"}, ... }
reducer toggle on=ui.click(ThemeBtn) do= themeName := if themeName == "Light" then "Dark" else "Light"
app App ... theme = themeName    # ← slot 名を渡す
```

### 10.3.7 polymorphic collection methods

`.filter` / `.map` / `.get-or` などはランタイムで型 dispatch:
- `.filter(pred)`: Array なら `Array.prototype.filter`、Option なら `Some` の値、それ以外のオブジェクト — Map、または値が `true` の Set — なら各エントリを 1 つの `[key, value]` ペアとして渡す（`_s.filter`）
- `.map(fn)`: Array なら要素 map、Option/Result なら Some/Ok の中身に map (`mapOver`)
- `.flat-map(fn)`: Option/Result の Some/Ok を f に渡し、None/Err は素通り (`flatMapOption`)
- `.get-or(default)` (Option) / `.get-or(key, default)` (Map): 引数数で判別
- `m.entries` は `[[k, v], ...]` で返る。後続の list ops の lambda が `$1` / `$2` をどう束縛するかはここではなく、受信側の型から型検査器が決める（[標準ライブラリ §2.2.3](./stdlib.md#_2-2-3-list-t)）— `Tuple(K, V)` の要素は `$1=k, $2=v` に分解される

### 10.3.8 select の値マッチング {#_10-3-8-value-matching-of-select}

`select(value=v, options=[...])` は option の選択状態を **構造的キー**で判定する:
- variant は `_tag` + payload を再帰的にシリアライズしてキー化する。`Some(Backlog)` と `Some(InProgress)` は別キーになる（フラットな `_tag` 比較だと両者が `"Some"` で衝突するため、payload まで含めることが必須）
- 値を variant としてキー化するのは、`_tag` フィールドが識別子であり、payload `_0`・`_1`・… 以外のフィールドを持たないときに限る。テキスト `"_tag"` を持つ `Set` や、それをキーに持つ `Map` も `_tag` フィールドを持つ：Set `["_tag"]` と `["_tag", "a"]` は 2 つの option である
- `Option(Status)` のような「variant でラップした variant」を option 値にできる
- それ以外の値（`Text`・数値・レコード・`List`・`Set`・`Map`）は JSON テキストでキー化する。したがって `Text` の `m` のキーは引用符を含めた `"m"` になる。このテキストは、`Map` のキーを保存するテキストと同じく、どの深さのレコードもフィールドをソートした順に並べる（[stdlib §2.2.2](./stdlib.md#_2-2-2-set-t)）。variant の payload の中のレコードも同じようにキー化する
- `==` が等しいとする 2 つの値は、レコードのフィールドがどの順に書かれていても同じキーを持つ。`{h=3, w=2}` を持つ slot は `{w=2, h=3}` と書かれた option を選択し、`Some({h=3, w=2})` を持つ slot は `Some({w=2, h=3})` と書かれた option を選択する。`==` が区別する 2 つの値は別のキーを持つ。ただし次の 2 つは例外である：非有限の `Float`（`NaN`・`Infinity`・`-Infinity`）は JSON テキストが `null` になる。`File` は、名前・サイズ・型が同じ 2 つの File が 1 つのキーになるが、`==` は File とそれ自身の間でしか成り立たない
- キーは両方の描画経路で `<option>` が `value` として持つものであり、キーが `v` のキーと等しい option が選択状態になる。配信されるページ（[§10.6.1](#_10-6-1-ssr)）はその option に `selected` 属性を付けるので、variant やレコードでも `Text` と同じく初期描画が `v` を表示する。`placeholder` の option が選択状態になるのは、両方の経路で、`v` のキーを持つ option がないとき、かつそのときに限る。`required` の select が空であるのもこのときである（[フォーム §5.3.2](./forms.md#_5-3-2-required)）
- `radio` は `value=` を同じキーで持つ。両方の描画経路でそのキーが `<input>` の `value` になり、`value=` を持たない radio には `value` がない。配信されるページは、option と同じく、値のキーが異なる限りグループ内の radio を区別でき、`Text` の値 `pro` は option のものと同じく引用符を含めた `"pro"` として運ばれる。キーは radio の目印にすぎない：bind された radio を選ぶと値そのものが書き込まれ、radio がチェックされるかどうかは bind 先の slot との `==` または `selected=` で決まる（[フォーム §5.1.1](./forms.md#_5-1-1-elements-that-support-bind)）ので、レコードのフィールド順はそれを左右しない

### 10.3.9 focus 復元

#190（要素同一性を保った reconciliation、[§10.3.11](#_10-3-11-要素同一性を保った-reconciliation-190)）以降、runtime は同じ kind の
タイルを data prop 変更時に「その場で patch」するので、mount 中の `<input>` /
`<textarea>` / `<select>` は自然に browser focus を保つ。以下の snapshot / restore
層は、**丸ごと DOM を swap するパス（reconcile bailout、panic recovery、
focus 対象要素そのものを動かす keyed reorder）専用の fallback** として残す。
並べ替えで動かなかった focus 中の子はそもそもこの fallback に届かない。keyed
pass は動かす必要のある子だけを配置するので（[§10.3.10](#_10-3-10-安定タイル-identity)）、カーソルはその要素を
離れない。

focus と、入力欄ではカーソル位置を、それを持っていたコントロールに戻す。ほかのコントロールには決して渡さない。対象は入力欄、`button`、`link` など、ユーザーがいたものすべてである。戻すときに何もスクロールしない。focus を持ち続けているコントロールには触れないので、インプットメソッドの変換はその中で続く。pass の後のそのコントロールは、次の順で特定する:
- pass がその要素を view に残していれば、focus のあった要素自体
- そのコントロールがあった場所に pass が作り直したコントロール。ただし、それが**同じコントロール**であるときに限る。場所は、木をルートから、途中の各タイルの `key` または `place`（[§10.3.10](#_10-3-10-安定タイル-identity)）で、どちらもなく長さの変わらない子リストでは位置でたどって特定する。まわりのタイルは別の種類に変わっていてもよいので、`if wide then row(Search) else column(Search)` では入力がそのまま続く
- pass がほかの場所に作り直した、同じ名前で呼べるコントロール。同じ `id=` を持つもの、なければ同じ `bind=` を持つもの、なければ同じように書かれたものである。複数あるときは、数が pass の前と同じ場合に限り、その中での順番が同じものとする。前からあった行のコントロールは、その `id=` や `bind=` が前の行の番号に変わっていても、その行のものである

どれもなければ、そのコントロールは消えたのであり、focus はページの `<body>` に移る。ブラウザが focus のある要素を失ったときと同じである。コントロールのあった場所に来たものや、取り除かれた行の次の行は focus を得ないので、続けて打たれたキーは別の欄に入らず、どこにも届かない。

ユーザーが値を入れるコントロールは、別のコントロールの場所に来ても別のタイルであり、それ自身の要素として描かれる。`button` と `link` は違い、前の要素に patch されて focus を保つので、`Play` が `Pause` に変わっても続けて押せる。どのコントロールかを問うのは、pass が作り直したときだけである。前後の 2 つのコントロールは、次のどれかが成り立つとき同じものである。

- `id=` が同じ。
- 同じスロットの同じ要素に束縛されている。
- **同じように書かれている**。コンパイラは、そのようなコントロールに同じ番号を付ける。木の `written` がそれである（[§10.3.10](#_10-3-10-安定タイル-identity)）。比べるのは `bind=`、なければ `value=`（`radio` では `selected=`、`editable` ではテキスト）と `id=` で、`$1` はタイルに渡されたものとして読む。そのため、タイルが `input(value=$1)` を一度しか書いていなくても、`Field(first)` と `Field(last)` は 2 つのコントロールである。`input(placeholder="Search")` や `button`、`link` のように、プログラムの状態を何も表示しないコントロールは、それ自身と、それをルートに持つタイルの呼び出しに書かれたものすべてで比べる。

同じように書かれていても、2 つの `radio` は `value=` の値が違えば別のコントロールである。ほかのコントロールは、同じように書かれていれば、`id=` の値や、`bind=` の `[…]` が指す要素が変わっても同じ要素のままである。`input(bind=rows[at].title)` は `at` が変わってもそうである。どの要素を指すかを数えるのは、`for` が描き、`{key: …}` の名前がない行の中だけである。リストの別の要素を表示するように patch された行の中にあるのは、別のコントロールである。`{key: …}` のある行は番号が変わっても同じ行であり、`[…]` はその番号かもしれないので数えない。

`<select>` にもほかと同じく focus が戻るので、reorder / bailout パスでもピッカーへの focus は復元される（open dropdown の状態は復元不能で、それは [§10.3.11](#_10-3-11-要素同一性を保った-reconciliation-190) の patch パス側の保証）。

pass が新しく表示した `auto-focus` のコントロールは、実行中の reducer がなくなったところでフォーカスを取り、復元したフォーカスより優先する（[フォーム §5.3.3](./forms.md#_5-3-3-auto-focus)）。pass が作り直したコントロールがそれまで表示されていたかどうかは、その tile、`id`、束縛先、置かれた場所で決める。

### 10.3.10 安定タイル identity

compiler↔runtime のタイル木コントラクトが keyed reconcile 用のインスタンス
identity フィールドを持つ（#187 で diff カーネルを、#188 で end-to-end 配線）。
`written` は、そのコントロールがプログラムの書いたどのコントロールかを表す（[§10.3.9](#_10-3-9-focus-復元)）:

```ts
type TileNode = (/* … kind variants … */) & {
  readonly key?: string;
  readonly alike?: string;
  readonly place?: string;
  readonly row?: { readonly at: string; readonly shown: string };
  readonly written?: number;
};
```

**コントラクト**

- どのフィールドも **additive で optional**。key を持たないタイルも合法な `TileNode`
  で、key を含まない旧コンパイル出力は新 runtime でそのまま mount し、旧
  runtime はこのフィールドを無視する。これはフィールドについての記述に限られる。
  コンパイラが key を計算するために呼ぶ stdlib ヘルパ（後述の暗黙 key の
  `_s.loopMarks`）は前方互換ではなく、新コンパイラの出力にはそれ以上に新しい
  runtime が要る（**Migration** を参照）。
- reconciler は **親ごとに all-or-nothing** で keyed matching を判断する: ある
  レベルの全子が `key`（key が無い子は `place`）を持つときのみそれで pairing し、
  reorder/insert/remove を親サブツリー再構築なしで乗り越える。同じ `alike` を
  持つ子どうしは、key が違っても、動く子が最も少なくなるように pairing し、
  その場で編集された行は、編集前のその行と pairing する（**コンパイラの emit** の
  項目 2）。
  どちらも欠く子が 1 つでもあれば、
  #187 以前と同じ構造 diff（位置 + `kind` + データプロップ等価、length 変化 →
  再構築）にフォールバックする。子が出入りしうる container では、コンパイラが残りの
  すべての子に `place` を書く（**コンパイラの emit** の項目 5）。したがって
  コンパイルされたプログラムで構造 diff をたどるのは、子の数がいつも同じ container
  だけである。
- **構造 diff も親ごとに all-or-nothing である。** 残る 2 つの離脱条件 —
  子リストの穴と、要素マッピングを持たない旧子 — は、**子を 1 件も適用する前に**
  リスト全体について決着させる。したがって親は「全ての子を reconcile する」か
  「1 件も触らずに再構築する」かのどちらかで、再構築が捨てるだけの中途半端な
  適用を残さない。これが買うのは報告の正直さである: `binds-updated`（[§10.3.11](#_10-3-11-要素同一性を保った-reconciliation-190)）
  も診断（[§10.3.12](#_10-3-12-reconcile-の診断)）も実際に起きたレンダを記述し、放棄されたサブツリーの
  `newMap` エントリは書かれない。
- **keyed pass は「要素マッピングの有無」を診断ではなく panic で答える。**
  要素マッピングを持たない旧子は keyed pass も止める。しかもリスト内の全ての子に
  対して同じ扱いである: reconcile / mount / remove を 1 件も行う前に旧子それぞれの
  要素を解決し、欠けていれば throw する。これは `location: "reconcile"` の panic
  として記録され、ツリーは丸ごと再構築される — `onDiagnostic` を opt-in して
  いないホストにも聞こえる。下の配置の実測は未マップの子を「拒否する」のではなく
  意図的に「見送る」（未マップは配置スタイルではなく壊れた不変条件だから）ので、
  それを報告するのはこの panic だけである。panic は実測が問題なしと答えた直後に
  上がる。
  その子がこの後どうなる予定だったか — 再利用か削除か — も、報告されるかどうかを
  左右しない。これは新旧すべての子が `key` を持つリストについての規則である。
  `place` で見分ける子がいるリストでは、keyed pass はどの子にも触れずに辞退し、
  構造 diff が `child-unmapped` を報告してその親だけを再構築する。
- **片側だけが空の子リストは、key を見る前に決着する。** 旧側が空なら
  対応付けるものが存在しない（新しい子は全てフレッシュマウント、古い子は
  全て退場）ので、key には照合する相手が無く、上の規則には言うことが無い。
  残るのは「新しい子をどこに置くか」だけで、それを知っているのは親の
  レンダラだけである。したがって runtime はそのレンダラを再入して内側を
  作り直し、マウント済みの要素へ移す。親は自分の要素（とそこに載っている
  ブラウザ所有の状態）を保ち、`child-count-change` も `wrapped-children` も
  報告されない。これは keyed でも unkeyed でも同じである。結果として 2 つ:
  子を包むレンダラでもこの経路は正しい（配置したのはレンダラ自身だから）、
  そしてレンダラの「子以外の内側」（`details` の `<summary>`、surface の
  content ラッパーとタイトル）は子と一緒に作り直される。
  transition の退場を再生する子（[Style §4.9](./style.md#_4-9-アニメーション)）は、
  再生が終わるまで親に残る。新しい内側はその子を残したまま移され、子の無い親に
  レンダラが描くものは、退場する子の後ろに置かれる。
  これが「空状態 → 最初の 1 件」の遷移（空の todo リスト、初回クエリ前の
  結果セット、空のカート）である。ただしこの経路に入るのは、container の子が
  **ループだけ**の場合に限る。静的な兄弟と同居する `for` はその親の子リストを
  空にせず、そこでは keyed pass が最初の行を兄弟の隣にマウントする。
- keyed matching はさらに、**親のレンダラが子をどこに置くか**を reconciler が
  知っていることを要求する。key で対応付けるのは半分でしかなく、その後 reconciler は
  生存した子の移動・消えた子の削除・新入りのマウントを行う。組み込みの container は
  子を自分の要素の直下に置く。そうしない 2 種類は自らそれを伝える。`overlay` は
  2 番目以降の子を 1 つずつ配置用レイヤーに入れ、`modal` / `drawer` / `popover` は
  すべての子を content div に入れる。レイヤーは中の子と一緒に動き、加わり、消える。
  `overlay` の先頭になった子はレイヤーから出て、先頭でなくなった子はレイヤーに入る。

  ホスト製レンダラは、返した要素の直下に子を置くとみなす。実際の位置は DOM から
  実測し、レンダラ自身の別の要素の下にマウントされた子があれば pass は届かないので、
  reconciler は辞退して `wrapped-children`（[§10.3.12](#_10-3-12-reconcile-の診断)）を報告する。
  ホストレンダラの子は root 要素の直下に置くこと。
- 1 つの親について 2 つの diagnostic が同一レンダで出ることがある。包む親の
  keyed 子リストの長さも変わった場合、辞退（`wrapped-children`。key が使われ
  なかった）に続いて `child-count-change`（結局構造 diff が親を再構築した）が出る。
  両者は別の事実を述べており、前者を直せば後者は問題にならなくなる。
- **keyed な並べ替えは最小しか動かさない。** key による対応付けが答えるのは
  「どの古い要素がどの新しい子のものか」だけで、「新しい並びを作るのに何個
  触る必要があるか」は答えない。reconciler は、古い位置が既に昇順に並んで
  いる生存子をその場に残し（残りが最小になるよう最長の並びを取る）、それ
  以外だけを後続要素の手前に挿入する。具体的には、並び順が変わらないレンダは
  DOM 配置を **1 回も行わず**、1 要素の移動は **1 回**、最悪ケース（どの 2 つも
  相対順を保たない）でも N−1 回である。
  これはスループットだけでなく正しさの保証でもある。ノードを付け直すと
  blur するので、動く理由の無かった子は focus・キャレット・開いている
  `<select>` のドロップダウン・変換中の IME を失う — keyed matching が守る
  ために存在する状態そのものである。したがって並べ替えで動かなかった
  focus 中の子は、[§10.3.9](#_10-3-9-focus-復元) の snapshot / restore fallback に頼らずネイティブに
  それらを保つ。配置は必ず既存ノードの**手前**に対して行う。アンカーは
  新しい並びでその子の次に来る子であり、次が無い最後の子については
  「マウント済み子リスト全体の直後にある兄弟」（無ければ親の末尾）である。
  したがって子の後ろに自前の内容を置くレンダラでも、その内容は後ろに残る。

**コンパイラの emit**

1. **作者が書いた `{key: <expr>}`** はタイル呼び出しのプロップから剥がされ、
   emit される `TileNode` のトップレベル `key` に置かれる。値は `_s.show(...)`
   で文字列化される。`props.el` には流れない。兄弟の中で一意であること、
   つまり 1 つのループの中でも、1 つの親の下のループどうしや他の key 付きの子
   との間でも一意であることは作者が約束する。同じ key を持つ 2 つの兄弟は、
   どちらを指すかを runtime が判断できないため、次のレンダで `location: "reconcile"` の panic になる。
   このとき `{key: …}` の値が衝突するループ（`for s in [7, 3, 7] text(s.show) {key: s.show}`）
   はプログラムの誤りであり、runtime は位置による対応に退避せず、
   `[kumiki] error in reconcile: reconcile: duplicate TileNode.key "7" among sibling tiles — keys must be unique within a parent's children list`
   を報告してツリー全体を再構築し、ページ上のすべての要素を置き換える
   （[ライフサイクル §7.2.2](./lifecycle.md#_7-2-2-unexpected-errors-panic)）。
2. **`for` 反復の内側** で `{key: ...}` を書いていないタイル呼び出しには、
   次の 3 つの部分をこの順に持つ暗黙 key を合成する。
   - **ループ**: レンダをまたいで安定し、ソース上のループごとに異なる識別子。
   - **出現回数**: この要素までに同じ表示値を持つ要素がいくつあるか（最初の
     `7` は 1、2 つ目は 2）。
   - **表示値** `_s.show(<loopVar>)`。ただし、その中のレコード・Map・Set は
     深さによらず何も書かない（後述）。

   *参考（非規範）:* 実装はループを、それが書かれたタイル定義の名前と、その定義の
   ループのうちソース順で何番目か（`App_0`、`App_1`、…）で名付ける。したがって
   空行の追加やその定義の外の編集ではどの key も変わらない。各部分は
   `<loop>|<occurrence>|<shown>` と連結され、ループの評価ごとに 1 回呼ばれる
   `_s.loopMarks(<list>, "<loop>")` の *i* 番目の要素が反復 *i* に渡される。
   ループ名と出現回数は `|` を含まず、出現回数は数字の並びなので、3 つの部分は
   一意に読み戻せ、どの表示値も別の要素の key を綴れない。本体のすべての
   タイル呼び出しが `{key: …}` を持つループは暗黙 key を読まないため、実装は
   それを計算しない。

   したがってリストの要素は相異なる必要はない。`[7, 3, 7]` も、1 つの親の下で
   値を共有する 2 つのループも、すべての子を別の key にする。`None` だけの
   リストや表示値が空の要素も同様に区別される。出現回数が key に含まれる前は、
   前者は重複 key の panic、後者は `_wk` が拒否する空 key だった。1 つのループが
   1 つの親の子リストに 2 か所以上から入る場合も、その場所によって別の key に
   する（3.）。呼び出し側が同じ key を付けたノードは区別しない：
   `tile Named = Items {key: "k"}` を `column(Named, Named)` と使うと、1 つの
   明示的な key を 2 回書いたことになり、1. の重複 key の panic になる。

   **表示値が相異なる**要素の並べ替えでは、どの要素もその表示値の最初の出現
   なので key は変わらず、上述の再利用の保証はそのまま成り立つ。要素の**すべて**を
   表す表示値を共有する要素どうしは等しく、したがって**同類**（alike）である。最初の
   `7` と 2 つ目の `7` を区別する材料をループは持たないので、どちらがどちらの DOM
   要素を引き継いでもよく、reconciler は動く行が最も少ない対応を選ぶ。`[7, 3, 7]` の
   最初の `7` を消しても行は 1 つも動かない。`3` はその場に残り、残った `7` は
   2 つ目の `7` の要素を保つ。繰り返される値より前への挿入で配置されるのは新入り
   だけである。動く行の数が同じ対応が複数あれば、key を保つ要素が多いものを選ぶ。
   したがって `[2, 1, 3, 2]` を安定ソートしても 2 つの `2` はそれぞれ自分の要素を保ち、
   ネストしたループで 1 つのグループに行を足しても、次のグループの行から要素を
   奪わない。等しい行のどちらに変更があったかまでは復元できない。`[7, 7]` が `[7]` に
   なったとき、どちらの `7` を消したかにかかわらず、残る行は最初の要素を保つ。

   表示値が一部を落とす要素はどれとも同類にならず、key だけで対応付ける。
   レコード・Map・Set は深さによらず表示値に何も加えず、ヴァリアントはタグだけを
   表示するので、レコードどうしや `Done(1)` と `Done(2)` は出現回数、つまり同じ
   表示になるリストの要素のうち何番目かで区別される。したがってレコードをその場で
   編集してもその行の key は変わらず、行の DOM 要素も残る。レコードが要素そのもの
   でも、`.entries` のペアのように要素の中にあっても同じであり、後者ではペアの
   キーが行どうしを区別する。`when` で行を隠すときも同じである。出現回数が数えるのは
   描いた行ではなくリストの要素だからである。一方、並べ替え・挿入・削除は行を移動せず
   その場でパッチする。上述の保証（最小の移動、`<input>` のフォーカスとキャレット、
   開いた `<select>`、IME composition）はそのようなリストには成り立たない。
   並べ替えるレコードのリストには明示 key `{key: t.id}` を書く。

   *参考（非規範）:* key がすべてを表す要素のタイルは、`key` の隣に `alike` を持つ。
   同じ綴りから出現回数を除いたもの（`<loop>||<shown>`）である。項目 3 が key を付ける
   リストでは `alike` も `key` と同じように、`alike` を持つ部分はその `alike`、持たない
   部分はその `key` から組み立てる。したがって 2 つのレコードの下にある等しい項目は
   同類ではない。key 自体は一意のままなので、項目 1 の重複 key の panic はこれらには
   起きない。相異なる値が少ない長いリストで、比べる行の組が 2^18 を超えるときは、
   その場に残す行を key だけで選ぶ。

   **その場で編集された**行は、表示値とともに key が変わっても要素を保つ。
   `xs[0] := xs[0] + 1` の後も最初の行は最初の行のままで、フォーカスも入力済みの
   テキストも残る。reconciler は、リストの同じ行（外側のループの同じ反復の中の
   *i* 番目）の新旧のノードを、値が動いたのでない限り同じ行とみなす。値が動いたと
   いうのは、その行が表示していた値が別の行に移ってきたとき、またはいま表示する値が
   別の行から無くなったときである。したがって `[1, 2, 3]` から `1` を消して
   `4` を足すと、これまでどおり `2` と `3` が移動し、`4` は新しい要素になる。
   コンテナのリストの行が 1 つも動いていないレンダでは、どの行も以前そこにあった
   行とみなす。したがって、タグだけを表示するヴァリアントの行は、前の行のタグが
   変わっても自分の要素を保つ。runtime に見えるのはその場での編集だけである。
   すべての値が別の値に置き換わったリストは、レコードのリストと同じく行をその場で
   パッチする。ページ送りする id のリストのように、行がそれ自身の identity を持つ
   ものを表すなら、明示 key `{key: id.show}` を書く。

   *参考（非規範）:* `row.at` はノードがどの行かを綴り、`row.shown` はループが要素の
   何を表示するかを `alike` と同じ綴りで、それが要素のすべてでないときも綴る。
   項目 3 が key を付けるリストではどちらも組み立てる。`at` は各部分の `at` から、
   `shown` は最後の部分自身の `shown` と、それより前の各部分の `alike`（無ければ
   `key`）から作る。

   明示 key が常に優先。ネストした `for` は内側のループの key で上書きされ、
   `for i in inner` 配下のタイルは外側の `for o in outer` の影響を受けず `i` で
   key 付けされる。
   内側の `for`（外側の body、またはそこにある分岐の腕）は外側の
   反復ごとにリストを描くので、そのノードは項目 3 のリストを描く呼び出しと
   同じく、外側の key の下のリストとして key が付く。内側の key が同じでも、
   外側の反復が違う兄弟は区別される。
   入れ子が 1 段深くなるごとに、項目 3 の配列に要素が 1 つ加わる。
   `for a in as for b in bs for c in cs text(c)` の各 `text` は、それが属する
   `a`・`b`・`c` の反復の key 3 つを並べた JSON 配列で key 付けされ、どれだけ
   深い入れ子も同じように key が付く。
3. **ユーザタイル境界** は外側の暗黙 key を body に持ち込まない。`_wk` は
   境界ノードそのものに巻かれ、body 側の identity は body が反復すれば
   body 自身で組む。
   body が**リスト**を描く（body が `for`）とき、呼び出し側の key — 明示でも
   暗黙でも — は 1 つのノードではなくリストを名指す。全ノードに同じ key を
   付ければ 1 つの identity に潰れてしまう。そこで各ノードは、呼び出し側の key
   と自身の key（そのノード自身の `for`、または 1 段下のリストが付けたもの）
   （無ければ平坦化したリスト内の位置）の組を JSON 配列 `[callKey, nodeKey]` として
   符号化した key を持つ。ノード自身の key がそれ自体この形の配列 — 2 要素以上の
   配列を `JSON.stringify` が書くとおりに綴った JSON テキストで、1 段下のリストの
   ノードが受け取る key — であるときは、その key 自身ではなく要素を並べる:
   `[callKey, …nodeKey]`。したがって key は同じコンテナに平坦化されるリスト 1 段に
   つき要素を 1 つ持ち、その長さは深さに比例する。2 つの `for` の間にコンテナが
   あると数え直しになる — `for a in as column(for b in bs text(b))` の各 `text` は
   その `column` の中で key 付けされる。key がこの形の配列かどうかは文字列だけから
   読むので、そう綴った明示 `{key: …}` も同じく配列として読む。ノードは互いに
   区別され、ノード自身の key が互いに異なる限り、2 つの組が同じ文字列になることは
   ない — こうして伸ばした組は 3 要素以上、そうでない組は 2 要素であり、また
   `JSON.stringify` が書くとおりに綴った key だけを分割するので、その要素からは
   ちょうどその 1 つの key が戻る。外側のリストを並べ替えると各ノードの要素が
   移動し、リスト内の並べ替えはノード自身の key で移動する。リストのノードは、
   それを生んだ `for` がどれだけ入れ子でも、呼び出しが置かれたコンテナの子になる。

   key を持たない呼び出しは、リストのノードの key をそのまま残す。1 つのループが、
   コンテナに書かれた子の 2 つ以上からその子リストに入るとき —
   `tile Items = for x in xs text(x.show)` を `column(Items, Items)` と使うとき —
   そのままでは両方の展開が同じ key を持つ。そこで、そのような子はそれぞれ
   自身の**場所**、すなわちコンテナに書かれた子の中での 0 から数えた位置で
   リストを名指し、ノードは組 `[place, nodeKey]` を key とする（上と同じように
   伸ばす）。場所は JSON 配列の中の数値であり、呼び出し側の key は文字列なので、
   両者が一致することはない。`when`・`if`・`match` の分岐は合わせて 1 つの
   書かれた子なので、ある分岐の呼び出しが別の分岐の呼び出しに替わる再描画でも、
   2 つのリストに共通する要素は保たれる。`column(Rows(pinned), Rows(rest))` で
   `rest` から `pinned` へ移った行のように、ある場所から別の場所へ移った要素は、
   移った先で新しい要素になる。ループがほかの場所からそのコンテナに入らない子は、
   key をそのまま保つ。
4. **`TileWhen` / `TileIf` / `TileMatch`** は透過。タイルを emit する分岐に
   暗黙 key を素通しで伝える。
5. **子が出入りしうる container にある key の無い子** は `place` を持つ。書かれた container と、
   そこに書かれた子のうち何番目か（0 から数える。項目 3 がリストの key の先頭に置く
   番号と同じ）である。対象は、`when`、`for` が描くもの、`{key: …}` を持つタイルのどれかを含み、
   子が 2 つ以上書かれた container と、条件で出入りする子の隣で `transition` を持つタイルを含む
   container で、それがその場に書かれていても、分岐の中でも、そこで呼ばれるタイルの中でもよい。
   `column(heading("items"), for x in xs text(x.show))` では見出しを place で、行を
   key で見分けるので、`xs` の並べ替えは行を動かし、挿入は行を 1 つ足し、見出しは
   そのまま残る。`column(NameField, when(error != "", text(error)))` では、メッセージが
   出入りしても入力欄は同じ要素のままで、カーソル、変換中の文字、取り消し履歴を保ち、
   そのための key を書く必要はない。place は描かれた子ではなく書かれた子を数えるので、何も描かない
   `when` が後ろの子の番号をずらすことはない。place は container も名指すので、ある
   分岐の `column` が別の分岐の `column` のあった場所に描かれても、一方の子が他方の子の
   要素を引き継ぐことはなく、あるタブで開いた `details` が次のタブで開いて現れることも
   ない。それ以外の container には place を書かない。

   *参考（非規範）:* 実装は container を、それが書かれたタイル定義の名前と、その定義の
   タイル呼び出しのうちソース順で何番目かで名付け、そこに番号をつなぐ（`App.0.2`）。
6. **`transition` を持つ呼び出し**は、書かれたどの呼び出しかを props の `_at` に持つ。
   呼び出しに書いたものでも、呼び出されるタイルがルートに書いたものでもよい。`if` や
   `match` の分岐は 1 つの place（`for` の行では 1 つの key）を共有するので、ある分岐のタイルと別の分岐のタイルを
   `_at` で見分け、一方が退場しもう一方が現れる（[Style §4.9](./style.md#_4-9-アニメーション)）。
   呼び出しと、呼び出されるタイルの両方が持てば、`_at` は両方を名指す。

**runtime の消費**  `packages/runtime/src/core/reconcile.ts` の reconciler が
新旧ノードの `key`・`alike`・`place`・`row`・`_at` を子リストレベルで参照し、`_at` は
ルートでも参照する。最初の 4 つは
`TILE_SKIP_TOP` に含まれ、その変化だけでは親の `replaceWithFreshTile` を
起こさない — key は「どの旧子がどの新子と対応するか」を決めるだけで、
タイル自体が再構築されるかどうかを決めるものではない。

**Migration**  runtime とコンパイラは key コントラクトを matched pair として
出荷する。コントラクトの変更は、その changeset が指定するレベルで両パッケージを
同じリリースで bump する。`@kumikijs/compiler` は `@kumikijs/runtime` に依存し、
runtime のリリースはコンパイラ側の依存範囲を引き上げるので、レジストリから
入れたコンパイラはそれ以上に新しい runtime を伴う。旧コンパイラの出力は新
runtime で動く。`alike` を書かない出力では、等しい行を出現回数で対応付ける。新コンパイラの出力にはそれ以上に新しい runtime が要る。出力は
`_s.loopMarks` を呼ぶが、それより古い runtime はこれを持たず、最初のレンダで
`_s.loopMarks is not a function` で失敗する。`<select>` value / `<input>` focus と
caret / event listener が insert/remove/reorder をまたいで保持されるという保証は
両方が揃って初めて成立する。

### 10.3.11 要素同一性を保った reconciliation (#190)

Keyed diff（[§10.3.10](#_10-3-10-安定タイル-identity)）は「データ prop が変わらなかった」タイルの DOM 同一性を
保つ。#190 はさらに「**データ prop が変わった**が in-place で更新できる」タイル
まで保証範囲を広げ、browser 固有の状態（`<select>` の open dropdown、`<video>`
の再生位置、`<details>` の open、contenteditable のキャレット/IME composition）
がインタラクション中の再レンダーを生き残るようにした。

**コントラクト**  すべての tile-renderer モジュールは `TileRenderers`（create）
と `TilePatchers`（update）の 2 つを export する:

```ts
export type TilePatcher<K> = (
  el: HTMLElement,
  oldNode: TileNode & { kind: K },
  newNode: TileNode & { kind: K },
  ctx: TileCtx,
) => void;
```

reconcile が `oldNode.kind === newNode.kind` かつ自分自身のデータ prop に差分を
検出すると、その kind の patcher を引いて mount 中の要素を in-place で mutate
し、その後 children を通常どおり walk する（container タイルは属性変更と子
変更が同じ render で同居し得るため）。patcher がない kind は #190 以前と同じ
subtree rebuild にフォールバックするので、この機能は **段階的に採用可能**で、
runtime の全書き換えは要求しない。

**Handler-slot パターン**  再利用される要素にリスナーを多重登録してはならず
（runtime は `addEventListener` を使い、listener 参照を保持していない）、create
時に登録した listener はその時点の node クロージャに束縛される。`bind` /
`onChange` / `onClose` / `to` が render 間で変わり得るコントロールでは、各
renderer が `WeakMap<HTMLElement, Handlers>` に現在の handler を格納し、create
時に張った native listener はその slot 越しに dispatch する。`patch` は slot を
新しい node の handler で上書きするだけ。適用対象: `input`, `textarea`,
`select`, `check`, `radio`, `switch`, `slider`, `editable`, `form`, `button`,
`link`, `modal`, `drawer`, `popover`。`details` は動的 handler を持たず、
`toggle` は browser native なので slot 不要（意図的除外）。全 tile に対して
`applyUiEventHandlers` が張る `onKeyDown` / `onMouseEnter` / `onFocus` /
`onBlur` の 4 種は共通の `UI_HANDLER_STATE` slot を経由し、reconcile が patch
のたびに refresh するので、tile kind に関係なくクロージャ変更が次のイベントに
届く。native listener を張るのは 4 種のいずれかが slot に最初に入ったレンダ
である — 最初から持つ tile なら create 時、後の分岐が足す場合はその patch 時。
一度も持たない tile には何も張らない。

**value 書き込みのガード**  テキスト入力（`input`, `textarea`, `editable`）は
フィールドがすでに `newNode.value`（`editable` は `newNode.text`）を表示しているときは代入を skip
（typing 中のキャレット reset を回避）。加えて `compositionstart` から
`compositionend` の間は書き込み自体を skip する — JP/CN/KR IME で候補ウィンドウ
表示中に上書きすると変換候補が中断され失われるため。slider は
`activeElement === el` のときは skip（ドラッグ中ガード）。reducer が明示的に
フィールドをクリアするケースは、外側の snapshot 層（[§10.3.9](#_10-3-9-focus-復元)）が patch 実行前に
selection range を捕捉するので、そこで復元される。

**episode log `binds-updated` への影響**  patch パスも subtree rebuild と同じ
ように `tileTouchedId(newNode)` を touched セットに push するため、
「slot `X` が変わった → タイル/bind `A`, `B` が patched」という因果は
rebuild/patch のどちらを通っても `signal-update.binds-updated`（#189）に載る。

**載るのはそのレンダを生き延びたものだけ。** 親を諦めて再構築したレンダは
その親だけを名指しし、配下は 1 つも載せない。walk は子を 1 件も適用する前に
親の運命を決めるので（[§10.3.10](#_10-3-10-安定タイル-identity)）、自分が記述する作業より長生きする識別子を
残す「中途半端な適用」がそもそも存在しない。

### 10.3.12 reconcile の診断

keyed diff（[§10.3.10](#_10-3-10-安定タイル-identity)）も in-place patch（[§10.3.11](#_10-3-11-要素同一性を保った-reconciliation-190)）も、**静かに劣化する**。
subtree の identity を保てないと判断したら reconciler は再構築するか、より弱い
マッチング戦略に降りる — 常に正しく、例外も投げない。つまりアプリが毎レンダで
全ツリーを再マウントしていても、外から見る限りは健全に見える。
`MountOptions.onDiagnostic` はその判断を観測する opt-in。

```ts
mount(app, root, { onDiagnostic: (d) => console.warn(d) });
```

**契約**  sink を渡さないのが既定で、コストは fallback ごとの optional call 一段のみ。
何も計算せず何も出力しない。ビルド時フラグは存在しない — 本番マウントが無音なのは
バンドラが削ったからではなく、opt-in していないからである。

**観測は観測対象を変えない**  throw する sink は握り潰される。それを呼ぶ走査自体も
同様である — ホストタイルのフィールドを読む行為は `Object.keys` / プロパティ getter /
`Object.getPrototypeOf` をホスト所有の値に対して走らせることであり、等値カーネルは
最初の差分で短絡するので、カーネルが到達しなかった箇所で `Proxy` トラップや
アクセサが throw しうる。これらはすべて reconcile の bailout の内側で起きるため、
throw が漏れれば `location: "reconcile"` の panic として記録されツリー全体が
再構築される — このチャネルが報告するはずの identity 喪失を、報告自体が引き起こす
ことになる。走査が throw したタイルは診断されないまま、sink が無かった場合と同じ
ように描画される。sink 自身の失敗に気付くのはホストの責務である。

**報告される fallback**

全ての diagnostic は identity 保証を失ったタイルを特定する情報（`tileKind`、作者定義
タイル名があれば `tile`、および episode log と同じ `id`）を持つ。加えて reason ごとに、
その reason だけが知っている証拠を載せる — ソースを読み直さなくても対処できるように。

| reason | 証拠 | 失われたもの |
|---|---|---|
| `no-patcher` | — | タイルの data prop が変わったが、その kind に patcher が登録されていないため subtree ごと再構築した。その要素の focus / キャレット / `<select>` の open 状態 / `<video>` の再生位置が失われる。 |
| `child-count-change` | `oldCount`, `newCount` | `key` も `place` も無い子リストの長さが変わったため親を再構築した。コンパイラは 1 つの container の子が出入りしうるところすべてに `place` を書く（[§10.3.10](#_10-3-10-安定タイル-identity)）ので、コンパイルされたプログラムでこれが起きるのは、`if` の分岐のように container が同じ kind の別の container の場所に来たときであり、ホストが組んだタイルツリーでは、key の無いリストの長さが変わるたびに起きる。片側が空になる変化では出ない — その境界は key の有無に関係なく親を保つ（[§10.3.10](#_10-3-10-安定タイル-identity)）。 |
| `child-hole` | `index` | children 配列に空スロットがあった。Kumiki の codegen は nil を潰すので、これはホストが組んだタイルツリーからしか到達しない。兄弟を 1 件も適用する前に報告される（[§10.3.10](#_10-3-10-安定タイル-identity)）ので、このレンダがしたことは親の再構築だけである。 |
| `child-unmapped` | `index`, `childKind` | 旧 child がノード → 要素マップに存在しなかった。つまり親のレンダラが `ctx.render` を通さずに子を組んでいる。見つからないものは再利用できないので、その親は毎レンダ再構築される。`child-hole` と同じく、兄弟を 1 件も適用する前に報告される。 |
| `wrapped-children` | `index`, `childKind` | 全ての子が `key` か `place` を持っていたが、親のレンダラが子を直下に置かず包んでいる（[§10.3.10](#_10-3-10-安定タイル-identity)）ため、keyed matcher が辞退して構造 diff が走った。ホスト製レンダラだけに起きる。それ自体は何も再構築せず、失われるのは subtree ではなく「並べ替えを越えた要素同一性」である。 |

再構築パスのうち 2 つは**意図的に報告しない**。`kind` の変化はその位置に別のものが
来たという意味なので、保つべき identity が無い。patcher が `PatchRequiresRebuild`
（[§10.3.11](#_10-3-11-要素同一性を保った-reconciliation-190)）で in-place を辞退するのも正常で期待された結果であり、そのセンチネルは
まさにログを汚さないために存在する。

**再構築された親は自分の分しか報告しない。** 親を再構築する 4 つの理由 —
`no-patcher` / `child-count-change` / `child-hole` / `child-unmapped` — はいずれも
子を 1 件も reconcile する前に決まる（[§10.3.10](#_10-3-10-安定タイル-identity)）ので、配下は検査されず、したがって
そのレンダで配下から報告されるものは何も無い（`reconcile-fallback` も
`never-equal-prop` も）。`binds-updated`（[§10.3.11](#_10-3-11-要素同一性を保った-reconciliation-190)）と
同じ規則である — そのレンダが捨てたものは記述しない。（`wrapped-children` は
何も再構築しないので、続く構造 diff は通常どおり報告する。）

代償は把握しておくこと。`no-patcher` は**設定**の事実であり — その kind に patcher が
登録されていない、そして次のレンダでも登録されていない — 毎レンダ再構築される親の
配下にある子は、その状態が続く限り見えないままになる。先に読むべきは親自身の理由で
ある。再構築を直せば、その subtree の診断は届き始める。

**ハンドラは identity で比較する**  かつて等値カーネルは任意の 2 つの関数を等値と
して扱っていた。codegen が毎レンダ新しいクロージャを作っていたため、identity で
比較すると全タイルが永久に「変化した」と判定されてしまうからである。しかしそれが
安全なのは両方のクロージャが同じ reducer へ dispatch している間だけだった。ハンドラ
**だけ**が異なる 2 つのインラインタイルを条件分岐で入れ替えると等値と判定され、要素は
そのまま再利用され、作成時の reducer へ dispatch し続けた — 無言で。

そこで codegen は reducer リストごとに 1 つのクロージャをアプリインスタンス単位で
memo 化し（[§10.3.13](#_10-3-13-data-prop-の等値判定)）、カーネルは関数を他の値と同じように比較する。変わっていない
ハンドラは同一参照なので再利用パスをそのまま通り、変わったハンドラは差分になるので
patcher が走って [§10.3.11](#_10-3-11-要素同一性を保った-reconciliation-190) の要素ごとのハンドラスロットを更新する。

毎レンダ inline でハンドラを作り続けるホストレンダラは、自分自身とも等値にならない。
それは無言で再利用されるのではなく、後述の `function-identity` として報告される。

**決して等値になり得ない prop**  data prop が*毎レンダ*
必ず不等値になるタイルは、その kind に patcher が登録されていれば walker から見て
identity を保った成功パスそのものになる — patcher が走り、要素は生き残り、何も
degrade しない。したがって fallback は 1 件も報告されず、アプリは同じ属性を永久に
再適用し続けながら完全に健全に見える。不等値判断を読んで「2 つのレンダがどれだけ
同一でも等値になり得なかった値」を `never-equal-prop` として報告するのがこちらである。

| `cause` | ぶつかっている規則 |
|---|---|
| `non-plain-object` | `Date` / `Map` / `Set` / `RegExp` / DOM ノード / クラスインスタンス、および別 realm のオブジェクト。状態が自身の列挙可能キーの外にあるため、2 つを等値にできるのは `===` だけ（[§10.3.13](#_10-3-13-data-prop-の等値判定)）— 毎レンダ作り直される値が満たすことはない。 |
| `nan` | `NaN`。定義上、自分自身と等しくない（[§10.3.13](#_10-3-13-data-prop-の等値判定)）。 |
| `function-identity` | identity が変わった関数。走査は履歴を持たないので、条件分岐が memo 済みハンドラ同士を 1 回入れ替えた場合も含め、異なるクロージャ 2 つに対して発火する。常に言えるのは「この 2 つは等値になり得なかった」ことだけで、繰り返すかどうかはホストが毎レンダ作り直しているかによる。直す価値があるのはその場合で、memo 化すれば止まる。 |

対象範囲は `MountOptions.hostTileKinds` で決まり、パッケージエントリの `mount` は
`tiles` の上書きマップから導出する — built-in kind の上書きも含む。built-in の位置に
ホストのレンダラが入れば、ホスト自身の prop 慣習も一緒に持ち込まれるからである。
独自レンダラで `mountCore` を直接呼ぶホストは自分で渡す。走査対象はノード自身の
フィールドと `props` の 1 階層で、これは built-in レンダラが全て従っている慣習
（`props.onClick`, `props.onChange`）である。それより深くハンドラを埋めているホスト
タイル（`props.handlers.onClick`）は検査されない。どの cause も codegen からは出ない
ので、報告は常にホストが組んだツリーを指す。patcher の有無に関わらず
発火する — patcher があればタイルが churn していることを伝える唯一の信号であり、
無ければ再構築は既に `no-patcher` として報告されているので、こちらはその reason が
名指しできないフィールドを埋める。両方が出る場合の順序は「原因 → 結果」。

報告されるのは両側が同じ never-equal な形になってからである。plain な bag が
`Date` になった、数値が `NaN` になった、というのはそのレンダにおいては通常の変化で
あり、報告は次のレンダで出る。同一インスタンスを二度渡した場合は `===` で等値に
なるので決して報告されない。

この 2 つの kind が異なるのは severity ではなくコストである。
`reconcile-fallback` はパフォーマンスとブラウザ所有の要素状態を失い、
`never-equal-prop` は毎レンダ分の diff と patch を払う。どちらもアプリは正しいまま
なので、`kumiki dev` は両方を `console.warn` に振り分ける。

**何にも一致しえない cancel**  同じ sink は、何も解放せず、しかもプログラムのどの emit も
返しえない id を名指した `http.cancel`（[http.md §6.4](./http.md#_6-4-cancellation)）も `unmatchable-cancel` として
知らされる。これは dispatcher の話でありタイルは名指さない。id（`targetId`）、その中の effect の名前
（`effect`）、そして `reason` を持つ：

| reason | 証拠 | id の何が誤っているか |
|---|---|---|
| `unknown-effect` | — | `app.effects` にその名前の effect がない。 |
| `policy-mismatch` | — | effect の policy が返す id の形と違う：`latest` の下で `_` 以外の key、emit ごとに別のリクエストになる policy の下の key、`latest` や `latest-per-key` の下の emit 個別の id。 |
| `key-never-run` | `running` | マウント以降、その key で走った `latest-per-key` の emit がなく、マウントの時点でその id を持つ slot もなく、別の key のリクエスト（`running` の id）が進行中である。 |

`EffectId.none`、完了済みまたは cancel 済みのリクエストの id、そして effect のリクエストが 1 つも
進行していないときの未実行の key は報告しない：どれも遅すぎた、または早すぎた cancel でありうる。
マウントの時点で slot が持っていた id（ホットリロードの前やサーバーで emit が返したもの）の cancel と、
まだ dispatch されていない emit から reducer が得た id の cancel も同じである：emit の key は、その
reducer の slot への書き込みが commit した時点で走ったものと数える。

**episode log との関係**  episode は「アプリが何をしたか」という作者向けの因果記録で、
subtree が再レンダされた**こと自体**は既に `signal-update.binds-updated`（[§10.3.11](#_10-3-11-要素同一性を保った-reconciliation-190)）に
載っている。diagnostic が伝えるのは再利用ではなく再構築を選んだ**理由** — フレームワーク
内部の情報であり、アプリやホスト統合のチューニングには有用だが挙動トレースの中では
ノイズになる。互いに補完的なチャネルなので、新しい episode step kind にはしていない。

**consumer**  `smoke()` は非致命の `SmokeReport.diagnostics` に集める。各要素は
`SmokeIssue` と同じ phase / trigger を伴うので、どの操作が引き起こしたかを特定できる
（必要以上に再構築していること自体は失敗ではない。`SmokeOptions.diagnosticsAsIssues`
= `kumiki smoke --diagnostics-as-issues` で失敗扱いにできる）。`runScenario` は
再レンダを引き起こしたアクションのステップに紐付け、`kumiki run` はそのステップの下に
出力する。`kumiki smoke` は reason ごとの要約を出力する。

### 10.3.13 data prop の等値判定

[§10.3.10](#_10-3-10-安定タイル-identity) も [§10.3.11](#_10-3-11-要素同一性を保った-reconciliation-190) も「タイルの data prop が変わっていない」を起点にしている。
それを決めるのがこの規則であり、ランタイム唯一の再利用述語である。false positive は
症状の出ないまま古い要素をマウントし続け、false negative は変わっていない subtree を
再構築する。

**範囲**  比較は `TileNode` 自身のフィールドのうち `kind` / `children` / `key` を
*除いた*ものを走査する。`kind` は判別子であり、述語が走る前に決着している
（[§10.3.12](#_10-3-12-reconcile-の診断)）。`children` は walker 自身の担当で、子はそれぞれ独立に reconcile される
ので、孫の変化が全ての祖先を再構築してはならない。`key` は keyed child matcher が
消費する identity メタデータ（[§10.3.10](#_10-3-10-安定タイル-identity)）で、ペアが述語に届く時点で既に「同じ
インスタンス」だと確定している。

**値**  2 つの値が等値なのは次のいずれかのとき:

- 同一の値である（`===`）
- 両方が同じ長さの配列で、要素同士が等値である
- 両方が **plain な data bag**（prototype が `Object.prototype` または `null`）で、
  own キーの和集合が等値な値に対応している

明記しておくべき帰結:

- **キーが無いことと明示的な `undefined` は等値である。** `{a: 1}` と
  `{a: 1, b: undefined}` は同じタイルである。codegen は省略可能なフィールドを
  出力しないし、条件付き spread は同じ作者定義タイルからどちらの形も生む。
- **`null` は `undefined` ではなく、`0` は `false` ではなく、`""` は `0` ではない。**
  比較は常に `===` ベースであり、`==` は使わない。
- **`NaN` は `NaN` と等値ではない。** それを持つタイルは毎レンダ再構築される。
  prop の中の `NaN` は既に計算が失敗しているという意味であり、再構築が安全側で、
  churn は凍り付いたタイルより見える症状である — ホストタイルであれば
  [§10.3.12](#_10-3-12-reconcile-の診断) の `never-equal-prop` がフィールドを名指しする。patcher が登録されて
  いれば churn は他のどのチャネルからも見えないからである。
- **plain でないオブジェクトは自分自身以外の何とも等値にならない。** `Date` /
  `Map` / `Set` / `RegExp` / DOM ノード / クラスインスタンスは状態を自身の列挙可能
  キーの外に持つので、キー単位の比較では変わった値を「変わっていない」と報告して
  しまう。Kumiki の codegen は plain なデータしか出力しないため `.kumiki` ソース
  からは到達不能であり、ホストレンダラが渡した場合は静かな再利用ではなく再構築に
  なる。同一インスタンスを二度渡した場合は `===` で等値のままである。「plain」の
  判定は prototype 同一性で行われ、これは realm ローカルである — 別 realm
  （`<iframe>`、`vm` コンテキスト）で作られたオブジェクトは exotic として扱われ
  再構築される。安全側であり、`toString` タグ検査に緩めない理由でもある。毎レンダ
  同じタイルに渡し続けるホストは、決して勝てない diff の代償を払う。それを報告する
  のが `never-equal-prop`（[§10.3.12](#_10-3-12-reconcile-の診断)）である。

- **関数は自分自身とのみ等値である。** ハンドラもここでは他の値と同じ値である。
  codegen は dispatch する reducer リストをキーにしたインスタンス単位の memo を通して
  全ハンドラを出力するので、同じ配線なら毎レンダ同一参照になり、変わっていないタイル
  は再利用パスをそのまま通る。一方、ハンドラ**だけ**が異なる 2 つのインラインタイルを
  条件分岐で入れ替えたときのように本当に変わった場合は、walker が扱うべき差分になる。
  毎レンダ inline でハンドラを作るホストレンダラは自分自身とも等値にならず、毎レンダ
  patch（patcher が無ければ再構築）を払う。それを `never-equal-prop`（[§10.3.12](#_10-3-12-reconcile-の診断)）が
  `function-identity` として報告する。

循環は契約の外である。構造的に循環していて互いに別物の bag 2 つは、スタックが尽きる
まで再帰する。その throw は reconcile の bailout に落ち、ツリー全体を再構築して
`location: "reconcile"` の panic を記録する。サポート外だが、封じ込められていて可視で
ある — codegen は循環を作れないし、visited セットは 1 つの循環を防ぐために毎レンダ
コストを払うことになる。

---

## 10.4 Effect Dispatcher

reducer から emit された effect を実行する責務。

### 10.4.1 受付 {#_10-4-1-acceptance}

reducer が完了すると、emit された effect 集合がディスパッチャに渡される：

```
[{name: "persist", args: {...}, key: <derived>, policy: "debounce:300"}, ...]
```

名前が `app.effects` 自身のキーに無い emit はどの effect も名指していないので、何も実行されない。`toString` や `__proto__` のように、すべてのオブジェクトが継承する名前は自身のキーではない。これは拒否された capability（[§10.4.2](#_10-4-2-capability-check)）と同じように報告される — 両パスで `console.error` に同じ `[kumiki] panic in effect "<name>": …` の行で、その emit を所有する episode があればそこに `panic` step として、live パスでは `app.error` にも — `category: "effect"` で報告され、`location` は `effect "<name>"` であり、`message` は `app.effects` がそれを宣言していないことを述べる。throw は発生していないので `stack` も `cause` も持たない。同じバッチの他の emit は通常どおり dispatch される。

この emit については、どちらのパスでも `effect-start` を記録せず、したがって `effect-cancel` も記録しない。policy（[§10.4.3](#_10-4-3-policy-処理)）は effect の性質であり、effect が無ければ emit を遅らせるものも無い。emit は dispatcher に届いたその場で報告され、それを所有する episode はその時点で開いているもの — 発火元の episode、または effect の結果が `.ok` / `.err` reducer のために開き直したもの — である。`app.init` からの emit は拒否された capability と同じ扱いになる：live パスでは episode が無く（`episode-id: None`）、サーバ側では bootstrap episode に記録される。

標準 effect（[stdlib.md §2.6](./stdlib.md#_2-6-標準-effect)）は、live パスでは `app.effects` のキーである。mount は何かを dispatch する前に、そのビルドが含むものをそこに登録する。標準 effect はどれもページ（そのコンソール、場所、スクロール位置、オーバーレイ）に働くので、サーバパスは 1 つも登録しない。`app.init` の連鎖での標準 effect の emit はそこに項目を見つけられないが、報告されない — それはそのパスが実行しない effect を名指しているのであって、欠けた effect を名指しているのではない。このパスは、ページだけが持つもの、つまり `nav.*`・`log.write`・`notification.show`・`clipboard.write`・`geo.read` に対するプログラム自身の effect も、`renderToString` がその capability の provider を渡されていない限り実行しない。ページに任せた emit を取り消す `http.cancel` も、その emit と一緒に任せる。ブートストラップエピソードはこれらをすべて `deferred` に持ち（[§10.6.1](#_10-6-1-ssr)）、snapshot を hydrate するページがそれを実行する（[§10.6.2](#_10-6-2-hydration)）。hydrate せずに配信しただけのページは 1 つも実行しない。

コンパイラはどの effect も名指さない emit を拒否する（[E0104](./errors.md#e0104-undef-effect-init-not-effect-call)）ので、そのような emit が dispatcher に届く経路は 4 つである。標準 effect のインストーラを省いた `mountCore` ホスト — `builtins` に `installToast` や `installConfirm` を含めない、あるいは `navigate`・`navigate-replace`・`navigate-back`・`scroll-to` のための `routing` を渡さないもの — は、正しくコンパイルされたプログラムがここに到達する唯一の経路であり、live パスでだけ起こる。残りの 3 つは、ホストが組み立てた `AppShape`、codegen 後に書き換えられた `effects` マップ、そして effect を落としながらその emit を残してしまう codegen やプラグインのバグである。

### 10.4.2 capability check

各 effect の `cap` が `app.caps` に含まれるか検査。違反は実行せず `app.error` に通知。

`cap` が空の effect は標準の表示系 effect であり、ゲートを通さない。

通知の中身は [lifecycle.md §7.2.3](./lifecycle.md#_7-2-3-the-app-error-reducer) の `PanicInfo` であり、`category` は `"capability"`、`location` は拒否された effect を名指す。併せて、検証ティアが読むチャネルである `console.error` にも出力し、その emit を囲む episode が開いていればその episode に `panic` step としても記録する。throw は発生していないので `stack` も `cause` も持たない。

報告は live・SSR の両経路が同じ言葉で行う。異なるのは報告*先*である。`renderToString` には発火すべき `app.error` が無い — そのパスでは reducer の panic も `panic` step だけで終わり、拒否もその同じ規則に従わせる — ので、サーバ側ではコンソールと episode がすべてである。

step が付く episode は、いま開いている episode ではなく、その emit を**所有する** episode である。default policy では dispatcher は発火元の episode が開いたまま拒否するので、step はそこに落ちる。遅延 policy（[§10.4.3](#_10-4-3-policy-処理)）では launch はタイマーやキューの末尾から、その episode が閉じたずっと後に発火する。それでも step は `effect-start` を確保した episode に落ちなければならず、`episode-id` もそれを名指さなければならない — 「episode 無し」に落ちると、その episode には `effect-start` と `effect-cancel` だけが残り、置き換えられた `debounce` タイマーと見分けがつかなくなる。拒否が `panic` step と `effect-cancel` の両方を生む場合、`panic` step が**先**に来る。cancel は episode を確定させるので、読み手は結果より先に理由に出会う。

名指せる episode が無い emit は 2 つある。最初の episode が開く前に dispatch される `app.init` からのものと、hydrate するページが `bootstrap.deferred` から dispatch するもの（[§10.6.2](#_10-6-2-hydration)）で、後者の属する episode はサーバがすでに commit している。どちらもコンソールと `app.error` に `episode-id: None` を伴って報告される。

### 10.4.3 policy 処理

| policy | 実装 |
|---|---|
| 並列 (default) | 即時 dispatch |
| `latest` | 同名の走行中 effect を cancel、新規を開始 |
| `latest-per-key(k)` | (effect-name, key) 単位で同上 |
| `queue` | FIFO で逐次実行 |
| `debounce(d)` | 同名の呼び出しを d ms 待って最後だけ実行。読み取りだけの effect なら、launch するときに同名の走行中 effect を cancel し、その結果はどの reducer にも届かない |
| `throttle(d)` | 同名で d ms 以内の追加呼び出しを破棄 |
| `once` | 既に見た in と `==` である呼び出しを破棄 |

**アプリが止まるとき、policy はリクエストを待たせない。** 待たせても、後で launch するアプリがもう無いからである。

- `app.stop` の reducer が emit したものはすぐに launch される。`debounce` はタイマーを置かず、`queue` は前のエントリを待たず、`throttle` は開いている時間枠を理由に捨てない。`once` は、既に見た `in` をこのときも捨てる。
- `debounce` のタイマーか `queue` がまだ抱えている `storage.write` と `session.write` は、これらの reducer の直前に launch される。同じキーに reducer が書いた値が残るようにするためである。`app.stop` の reducer の有無によらず、ブラウザが `pagehide` を発火したときと、アプリを dispose するときにも launch される。組み込みのハンドラは呼ばれたその場で値を保存するので、ページが無くなるまでに保存が済む。
- それ以外の capability の待機中のリクエストは launch されない。途中で切れるか、もう無いページから届くことになるからである。ページとともに、またはアプリの dispose で終わる（[§10.4.7](#_10-4-7-dispose)）。それでも送るには、`app.stop` の reducer から emit する。

どの effect が読み取りだけかと、各 policy で実行中のリクエストがどうなるかは [http.md §6.4.2](./http.md#_6-4-2-what-a-policy-does-with-a-running-request) にある。

`once` では、2 つの emit の入力が `==`（[言語 §1.9.4](./language.md#_1-9-4-演算子の型)）であるとき、それらは同じ `in` を運ぶ。レコードのフィールドや Map のエントリを別の順序で書いたものは同じ `in` であり、名前・サイズ・型が同じ 2 つの選択された File は 2 つの `in` であり、`Infinity` を持つ入力と `-Infinity` を持つ入力も 2 つである。`NaN` である入力や、フィールド・要素・ペイロード・`Map` の値に `NaN` を持つ入力は、自身を含むどの入力とも `==` でないので、破棄されることがない。emit のたびに `{k: 0.0 / 0.0}` を書いたもののように別々に作られた 2 つでも、`{k: 0.0 / 0.0}` を持つ slot を 2 回 emit したものでも同じである。`Map` のキーにある `NaN` は格納されているキーとして比較されるので、`0.0 / 0.0` をキーとする `Map` は再び来たときに破棄される。`Decoder` には `==` が無い（[言語 §1.9.4](./language.md#_1-9-4-演算子の型)）ので、`Decoder` を持つ `in` はその `Decoder` であるチェックで比較される。`Decoder.Json(T)` が名指す `T` ごとに 1 つ、型を名指さない `Decoder.Json` すべてで 1 つなので、`{key: "k", decode: Decoder.Json("a")}` と `{key: "k", decode: Decoder.Json("b")}` は 1 つの `in` である。`Set` は `==` と同じく、格納されているキーとして比較される。消費された `in` はアプリが動いている間すべて保持され、emit はそれらと順に比較される。`in` はそれを運ぶ最初の emit で消費される。そのリクエストが実行されても、拒否されても（[§10.4.2](#_10-4-2-capability-check)）、キャンセルされても同じであり、その `in` の以後の emit は破棄される。唯一の例外は、`effect-start` を記録するときに throw したリクエストである（[§10.4.5](#_10-4-5-delivery-of-results)）。その throw はホストの logger の失敗であってリクエストの結果ではないので、何も消費せず、その `in` の次の emit が launch される。

### 10.4.4 retry

`retry=...` 指定がある場合、5xx/network エラーか `status` を持たない `Err` 結果なら、policy が定める間隔を待って再試行する（[http.md §6.5](./http.md#_6-5-リトライ)）。

試行間の待機中にキャンセルされたリクエストは、その場で待機を終え、それ以上試行しない。その `.err` は直ちに発火する。アプリのアンマウントも、アプリが launch したすべての effect を終わらせるのと同じく、待機を終える（[§10.4.7](#_10-4-7-dispose)）。

### 10.4.5 結果の配送 {#_10-4-5-delivery-of-results}

effect 完了時、結果を `<effect-name>.ok($value, $input)` / `<effect-name>.err($error, $input)` イベントとしてランタイムに通知。マッチする reducer が実行される。

1 つのリクエストが配送する結果は**ちょうど 1 つ**である。invoke が例外を投げた場合は、それがそのリクエストの err になる。`{kind, value}` の結果以外のものに解決した invoke（`return` のないホストのプロバイダなど）も、例外を投げたものとして同じく err になる。`Text` で失敗する effect（[http.md §6.7](./http.md#_6-7-storage-effects)）では、その `.err` reducer は投げられた値のテキストをその `Text` として受け取り、それ以外の effect では [stdlib.md §2.5](./stdlib.md#_2-5-standard-capabilities) の `{message: Text}` を受け取る。

その結果を配送している最中に、結果が実行する reducer の本体の外で throw されたものは、2 つ目の結果ではない。そこで throw しうるのは、その reducer が emit したものの dispatch や、その reducer を記録するホストの episode logger である。その後の描画でタイル自身が panic した場合は、描画がそれを捕捉し、`tile-render` の panic のままである。リクエストはその時点ですでに 1 つの結果を受け取っているので、そのリクエストに対して `.err` reducer は実行されない。この throw はアプリのエラーであり、reducer の panic と同じように報告される（[lifecycle.md §7.2.3](./lifecycle.md#_7-2-3-the-app-error-reducer)）。報告先は `console.error`、結果が属する episode の `panic` step、そして `app.error` であり、`category` は `"effect"`、`location` は effect を名指す（`effect "loadNote"`）。各 throw は、reducer の後の描画が throw したものも含めて 1 回ずつ報告され、その時点でページは reducer が書き込んだ内容で描画されている（[コミットしたバッチの後に続くもの](#what-follows-a-committed-batch)）。その結果に対する effect の他の reducer は、本体の panic の後と同じく、引き続き実行される。本体の中の panic は reducer の panic のままであり、`category` は `"reducer"`、`location` は `reducer "<name>"` となる。

リクエストの起動の中で、その結果が実行する reducer の外で throw されたものも、同じように報告される。報告先は `console.error` と `app.error` であり、`category` は `"effect"`、`location` は effect を名指す。そこで throw しうるのはホストの episode logger である：リクエストの `effect-start` や `effect-end` を記録するとき、そしてリクエストを引き受けた episode が commit し、logger の `onCommit` と `onEpisode` フック（[§10.5.2](#_10-5-2-episode-store)）に渡されるときである。その episode が commit するのは、リクエストの結果のスコープが閉じるとき、`effect-end` を記録するときの throw がリクエストを解放するとき（後述）、あるいはリクエストが launch される前にその `effect-start` が解放されるときである。解放するのは、policy が遅延したリクエストを capability チェックが拒否すること（[§10.4.2](#_10-4-2-capability-check)）、`debounce` の emit がリクエストの保留中のタイマーを置き換えること、そして `http.cancel`（[http.md §6.4](./http.md#_6-4-cancellation)）が待機中の `queue` エントリを取り除くこと、または保留中の `debounce` タイマーをクリアすることである。報告は、その episode がまだ commit していなければ、その episode の `panic` step になる。commit するときの throw は episode が commit した後に来るので、その episode は step を受け取らない。emit がリクエストを解放した場合、step はその emit の dispatch が走っている episode に付き、報告の `episode-id` はそれを名指す。dispatch は続行する：その throw は emit した reducer のものではなく、リクエストを置き換えた `debounce` の emit も引き続きスケジュールされる。ただし、報告が実行する reducer が同じ effect を emit した場合（その emit は何も保留を残さなくてもそれを置き換える）、置き換えた emit の id かそれが置き換えたリクエストの id を cancel した場合（[http.md §6.4](./http.md#_6-4-cancellation)）、アプリを破棄した場合は、スケジュールされない。それ以外の場合はどの episode も step を受け取らず、報告の `episode-id` は `None` である。これはどの policy（[§10.4.3](#_10-4-3-policy-処理)）でも同じであり、`effect-start` を emit の時点で記録する policy も含む。`queue` では後ろに並んだエントリも引き続き実行される。リクエストは throw の後に結果を受け取らない：`effect-start` を記録するときの throw の後はその invoke は実行されず、`effect-end` を記録するときの throw の後はそのリクエストに対して `.ok` / `.err` reducer も、その status に対して `app.http` が名指す reducer も実行されず、リクエストが持っていた `err` は、どの reducer も受け取らなかったエラーとしては報告されない（[標準 capability](./stdlib.md#_2-5-standard-capabilities)）：報告されるのは throw である。`once` では、`effect-start` を記録するときに throw したリクエストは何も消費しない（[§10.4.3](#_10-4-3-policy-処理)）。その `in` は throw が報告される前に返されるので、その `in` の次の emit は launch される。`app.error` reducer の emit も同じである。`throttle` では、そのようなリクエストも window を開くので、その d ms 以内の emit は、実行されたリクエストの後と同じく破棄される。`debounce` では、そのようなリクエストは保留中のタイマーを一度だけ置き換え、自分のタイマーは残さない。報告が実行する reducer（`app.error` reducer も含む）がその effect を emit すれば、その emit が保留中のものになり、後の emit がそれを置き換え、その id への `http.cancel` やアプリの破棄がそれをクリアする。`effect-end` を記録するときの throw の後、リクエストはその throw が報告されてから解放されるので、`panic` step が先に来る。リクエストを引き受けた episode は、欠けている `effect-end` の代わりに `effect-cancel`（`targetId = <effect-name>`）を記録して確定する：ほかに何もその episode を保持していなければ、commit し、保存され、`onEpisode` フックはそれより後に始まった episode を引き続き渡していく。`effect-end` が記録された後に throw した場合、episode はその step を持ったまま、`effect-cancel` なしで同じように確定する。解放が episode を commit するときの throw も、`episode-id: None` で報告される。

`app.init` エントリの `latest-per-key` の key での throw も、リクエストの起動の中での throw と同じように報告される。ただし、まだどのリクエストも起動していない：そのエントリを emit する reducer 本体は無いので、マウントがエントリを dispatch するときにその key を読む（[http.md §6.4](./http.md#_6-4-cancellation)）。報告の `location` はエントリの effect を名指す。そのエントリのリクエストは実行されず、後続のエントリは引き続き dispatch され、アプリはマウントされる。マウントが `app.init` を dispatch している間、アプリの episode は開いていないので、どの episode も step を受け取らず、報告の `episode-id` は `None` である。ただし、マウントの時点でホストの episode logger が episode を開いている場合 —— その logger を共有する別のアプリが開いたものなど —— は、その episode が step を受け取り、報告はそれを名指す。

サーバパス（[§10.6.1](#_10-6-1-ssr)）も、`app.init` の連鎖にある effect の結果を同じように配送する：effect は同じ `retry`（[§10.4.4](#_10-4-4-retry)）のもとで走り、throw した invoke は同じ `.err` の値で失敗し、マッチする reducer には同じ `$value` / `$error` と同じ `$input` が渡される。hydration は `app.init` を再実行しない（[§10.6.2](#_10-6-2-hydration)）ので、サーバが計算したものが hydrate されたページに残り、それはマウントが計算するものと同じである。

### 10.4.6 標準 capability の実装

| capability | 実装 |
|---|---|
| `http.*` | `fetch()` |
| `storage.*` | `window.localStorage` |
| `session.*` | `window.sessionStorage` |
| `indexed.*` | IndexedDB API |
| `nav.*` | History API |
| `clipboard.write` | Clipboard API |
| `geo.read` | Geolocation API |
| `notification.show` | 組み込み tile (toast/confirm/modal) |
| `log.write` | `console.log` |
| `analytics.send` | `app.analytics`。`provider: "console"` はイベントを `console.log` に書き、`"noop"` は捨てる。無ければホストの provider が必要 |
| `clipboard.read`, `crypto.*`, `media.*`, `socket.*` | ホストの provider が必要（[標準 capability](./stdlib.md#_2-5-standard-capabilities)） |

`nav.*`・`log.write`・`notification.show` に対するプログラム自身の effect には、その capability の標準 effect と同じように答える。invoke が受け取る registry は、`caps.provider(cap)` にホストの provider で答え、無ければ、マウントが登録したその標準 effect のハンドラで答える。

### 10.4.7 dispose

アプリを dispose する（最後のビューを dispose する、[§10.9](#_10-9-ランタイム-api-埋め込み用)）と、まず待機中のストレージ書き込みが launch され（[§10.4.3](#_10-4-3-policy-処理)）、次にほかのすべてがそろっているうちに `app.stop` の reducer が実行され（[ライフサイクル §7.1.2](./lifecycle.md#_7-1-2-app-stop)）、それから dispatcher がまだ抱えている effect はすべて終わる。それ以外の、まだ発火していない `debounce` タイマーと、まだ始まっていない `queue` のエントリは launch されない。すでに launch された effect は、invoke がまだ走っていても、`retry=` の試行間で待機していても（[§10.4.4](#_10-4-4-retry)）、シグナルを通じて abort される。キャンセルによってすでに abort されたがまだ結果が戻っていない effect も同様である。`app.stop` の reducer が emit したリクエストと、アプリが止まるときに launch されたストレージ書き込みは、試行の途中では abort されない。その試行はアプリが無くなっても続き、`retry=` による次の試行は行われない。これらはそれぞれ、自分の `effect-start` を確保した episode に `effect-cancel` step（`targetId = <effect-name>`）を残し、その episode は status を変えずに、`effect-end` なしで、`dispose` が返る前に commit する。例外は、effect を launch する dispatch の最中に invoke がアプリを dispose した場合である。その episode はまだ開いているので、その dispatch が終わるときに commit し、それより後に reducer が emit したものは launch されない。これらの commit のどれかでロガーのフック（`onCommit` または `onEpisode`、[§10.5.2](#_10-5-2-episode-store)）が throw しても、残りは commit し、すべての episode は渡される。ダイアログを閉じる、リスナーを外すといった dispose のほかのステップも同じく、前のステップが throw しても実行される。したがってどちらの場合もアプリはアンマウントされ、その shape はもう一度 mount できる。`dispose` はその後、自身が return する前に行った commit がそれぞれ throw したものも含めて、1 つの throw をそのまま、または各 throw を投げられた順に持つ 1 つの `AggregateError` を投げる。throw した `mount` も、throw が出る前に同じようにアプリを dispose する（[lifecycle.md §7.1.6](./lifecycle.md#_7-1-6-tile-mount-tile-unmount)）ので、`app.init` と mount が実行した reducer が emit したリクエストもここで終わる。ただしその間の throw は投げ直さず、1 つずつ報告する。

それ以降、アプリが launch したものは結果を届けない。アプリの dispose 後に答えた invoke は、abort を無視したものも含めて、`.ok` / `.err` reducer に届かず、step も残さず、未処理エラーとしても報告されない。したがって `dispose` が返った時点で、アプリが launch したすべての effect の episode は、アプリが止めたところで終わった形で commit 済みである。結果をログから取る replay（[§10.5.3](#_10-5-3-replay)）は、キャンセルされた effect の結果をログに見つけず、アプリが受け取らなかった結果を届けることはない。

---

## 10.5 Episode Loop {#_10-5-episode-loop}

1 つのトリガから派生する因果列を 1 つの **episode** として記録する。

### 10.5.1 episode の構造 {#_10-5-1-structure-of-an-episode}

```json
{
  "id": "ep_01JC...",
  "trigger": {"kind": "ui.click", "target": "AddBtn", "payload": {...}, "ts": ...},
  "steps": [
    {"kind": "reducer", "name": "addTodo", "slot-diffs": [...], "emits": ["persist"],
     "env-reads": [{"kind": "now", "value": 1717900000000}], "ts": ...},
    {"kind": "effect-start", "name": "persist", "args": {...}, "ts": ...},
    {"kind": "effect-end", "name": "persist", "result": "ok", "value": "()", "ts": ...},
    {"kind": "signal-update", "dirty-slots": ["todos"], "binds-updated": ["TodoList.row.0", ...], "ts": ...}
  ],
  "status": "completed" | "panic" | "cancelled" | "ongoing"
}
```

`reducer` step は次も持つ：

- `refused`: slot の refinement がバッチの書き込みの 1 つを拒否し（[§10.3.3](#_10-3-3-batching)）、1 つも書かれず何も emit されなかったときに `true`。`slot-diffs` と `emits` は空である。それ以外の step では**省略**され、古いランタイムが書いたログにも無い。
- `env-reads`: reducer 本体が実行中に**環境**から読んだ値を、読んだ順に並べたもの。各要素は `{kind, value}` で、`kind` は `now` / `random` / `fresh-id` / `effect-id` / `prefers-dark` のいずれか — 答えがプログラムの外から来るビルトイン、すなわち slot の値からは決まらないものである。`effect-id` は、emit ごとに固有の `EffectId` を与える policy のもとで `emit` 式が読むものである（[http.md §6.4](./http.md#_6-4-cancellation)）。値は `<T>.fresh()` と同じ生成器から来るが kind は別なので、本体を編集する前に記録したログ — `emit` を足した場合や、emit が何も読まなかった頃のログ — に対して replay しても、`emit` が記録された答えを `fresh()` に渡すことも、その逆も起きない。本体が何も読まなかった場合（大半の reducer がそうである）このフィールドは**省略される**。refinement がバッチを棄却した reducer（[§10.3.3](#_10-3-3-batching)）でも読みは記録する：本体は走ったのであり、それを再実行する replay が同じ答えを見なければ、そもそも棄却しないかもしれない。

  記録されるスコープは **reducer 本体** であり、それだけである。これらのビルトインは式が書ける場所ならどこでも呼べる（[§10.10](#_10-10-implementation-responsibilities-of-the-standard-library)）が、tile の式の中の `now` や描画中の `prefers-dark()` のように reducer 本体の外で読まれた値は**記録されず、再現もされない**。描画を replay するものは無いので、それらの読みには再現すべき対象が無い。

  記録されるのは読みが返した値であって、その値を後で何を使って**整形したか**ではない。`now.format(...)` と `Time.parse("yyyy-MM-dd")` はホストの**ローカルタイムゾーン**で解決される（[stdlib.md §2.4.2](./stdlib.md#_2-4-2-時刻)）。タイムゾーンは `env-reads` の kind ではないので、あるゾーンで記録した episode を別のゾーンで replay すると、記録された時刻そのものは再現されるが整形結果は変わる。以下の保証は 5 つの kind についてのものであり、そこから導かれるあらゆる値についてではない。

  `env-reads` があるからこそ replay は*同じ実行*になる。reducer が書いた結果だけを記録した episode は replay できない：`replay` は本体を再実行し、環境を読む本体はもう一度環境を読む — 新しいサイコロの目、後の時刻 — ので、replay された `slot-diffs` は記録されたものとは別の実行のものになる。`env-reads` は記録された実行の環境そのものであり、あとで返せるように保持される（[§10.5.3](#_10-5-3-replay)）。

  このフィールドは前方互換のため**省略可能**である：古いランタイムが書いた episode ログは `env-reads` を持たず、それらは今も変わらず parse でき replay できなければならない。

`panic` step は次も持つ：

- `name`: 本体が throw した reducer（throw が reducer 由来のとき）。`location` は散文であり、replay には鍵が要る。`render` / `hydrate` の panic では無い。
- `env-reads`: その本体が throw する前に読んだ値。`reducer` step と同じ形である。throw した reducer は `reducer` step を**残さない**ので、この 2 つが無ければ、ユーザがバグ報告に添える episode — つまりクラッシュしたもの — こそが replay で再現できないものになる：環境を読み直し、別の分岐を通り、最後まで完走してしまう。
- `stack`: 捕捉した throw の `Error.stack`（取得できる場合）。
- `cause`: `Error.cause` の連鎖を平らにしたもの。**最も近い cause が先頭、大元が末尾**で、各リンクは `{message, stack?}` である。8 リンクで打ち切り、自己参照の循環は断ち切る。
- `category`: `reducer` / `effect` / `capability` / `tile-render` / `hydrate` / `route` / `slot` / `unknown` のいずれか —— 失敗がランタイムのどこで捕捉されたか、あるいは、何も throw していないが dispatcher が拒否した emit については、なぜ実行されなかったかである。`effect` は effect の経路を指し、その `location` は effect を名指す：`app.effects` のどの effect も名指さないために dispatcher が実行できなかった emit（[§10.4.1](#_10-4-1-acceptance)）、effect の結果で走った reducer の本体の外での throw、リクエストの起動のうちそれらの reducer の外での throw、そして同じように報告される、`app.init` のエントリの `latest-per-key` のキーでの throw —— mount がそのエントリを dispatch するときに読む —— である（[§10.4.5](#_10-4-5-delivery-of-results)）。`capability` は、存在するが capability のために拒否された effect である（[§10.4.2](#_10-4-2-capability-check)）。`route` は、アプリが mount する場所の route を解決している間の throw であり、その `location` は router が読んだ場所を名指す（[routing.md §3.1.3](./routing.md#_3-1-3-404-is-reserved)）。これはどの dispatch の外でも報告されるので、`app.init` のエントリのキーでの throw と同じく、その step は、そのときホストの episode logger が開いている episode にだけ記録される。`slot` は slot の初期値を計算している間の throw であり、アプリの起動を止める。その `location` は slot を名指す（`slot "n"`）。mount はこれも dispatch の外で報告するので、step の記録のされ方も同じである（[language.md §1.4.1](./language.md#_1-4-1-構文)）。現在は reducer / tile-render / hydrate / effect / capability / route / slot の各箇所が出力する。`unknown` は予約値であり、今後ほかの箇所がつながっても consumer が網羅的に switch できるようにするためのものである。capability provider の throw は `panic` step ではなく、`result: "err"` の `effect-end` として現れる。これは上の 2 つの拒否とも、結果の配送や起動での throw とも別のものである：その effect は実行され、失敗したのである。
- `handled`: `error-boundary` がその panic を捕捉したとき `true` —— プログラムがそれを処理した（[lifecycle.md §7.3](./lifecycle.md#_7-3-エラー境界-タイル単位)）。境界が捕捉した時点、fallback を組み立てる前に書かれるので、fallback が描画されたことまでは言わない：fallback がさらに throw した panic はもう 1 つの panic であり、それ自身の step として記録され、ほかに囲む境界が無ければ何もそれを処理しない。それ以外の `panic` step には**無く**、これを持たない step は何も処理しなかった panic である。`app.error` reducer は panic を処理済みにせず、`route.error` reducer も同じである：どちらも panic を知らされるだけであり、その panic は検証 tier が監視するコンソールにも報告される。panic が処理済みかどうかは、panic を誰かに報告するツールが問うことである —— 開発サーバの error overlay は未処理の panic で開き、処理済みの panic では開かない（[§10.7](#_10-7-development-server)）—— そして `@kumikijs/runtime` はその規則を `isUnhandledPanic(step)` として export する。それを言うのはこのフィールドであって、step の `location` でも episode の step 列の中での位置でもない：捕捉された panic が episode の最後の step になることもあれば、未処理の panic の後に、dispatch が記録する step が続くこともある。
- `tile`: `category` が `tile-render` の panic の帰属先の tile。どの `error-boundary` も捕捉しなかったものでは、panic が抜け出した route のターゲット、すなわち `route.error` の `$event.location` が名指す tile であり、境界が捕捉したものでは step の `location` と同じである。どの route の外でも起きる panic のように route のターゲットを組み立てていなかった場合と、それ以外の category の `panic` step には**無い**：reducer の名前は `name` にある。

`category` が `tile-render` の `panic` step の `location` は、どの `error-boundary` も捕捉しなかった panic では `render`、差分処理自身の安全網では `reconcile` である。境界が捕捉したものでは、その fallback の `PanicInfo` が持つ `location` —— panic が境界に捕捉される前に抜け出した route のターゲット、それ以外は境界を宣言した tile（[lifecycle.md §7.3](./lifecycle.md#_7-3-エラー境界-タイル単位)）—— であり、step と fallback は同じ場所を名指す。捕捉された panic も記録される —— 描画を囲んで開いている episode、すなわちその fallback の `episode-id` が名指す episode に、`handled: true` を付けて —— そして他の `panic` step と同じく、その episode を `status: "panic"` にする：status は episode が `panic` step を持つことを言い、`handled` はそれを何かが処理したかを言う。step は捕捉した描画のたびに記録され、重複は除かれない。開いている episode に囲まれていない描画は何も記録しない。最初の描画と、ナビゲーションが始める描画もこれに含まれる。`MountOptions.onCaughtPanic` は、episode が開いているかどうかにかかわらず、境界が捕捉したすべての panic を `{message, tile}` として知らされる。シナリオの `boundaryFired` が読むのはこれである（[testing.md §8.10](./testing.md#_8-10-the-three-layers-of-tooling-verification)）。

`stack`、`cause`、`category`、`handled`、`tile` は前方互換のため**省略可能**である：古いランタイムが書いた episode ログは `message` / `location` しか持たず、それらは今も変わらず parse でき replay できなければならない（MUST）。フィールドを知らない読み手は、それを無視しなければならない（MUST）。`handled` を持たない step は未処理と読むので、古いランタイムが書いたログでは、境界が捕捉した panic も未処理と読まれる。`stack` と cause の**連鎖**は開発ツールのためのものであり、ここにとどまる：ランタイムが `PanicRecord` をユーザの reducer の `$event` に展開することはない。プログラムに渡されるのは [lifecycle.md §7.2.3](./lifecycle.md#_7-2-3-the-app-error-reducer) が宣言する `PanicInfo` —— `message`、`location`、`category`、この episode の id である `episode-id`、そして stack を持たない、**最も近い**リンクの message だけの `cause` —— である。

予約済みの `trigger.kind` の値は、`ui.click`、`ui.submit`、`ui.change`、`ui.input`、`lifecycle`、`route.enter`、`timer`、`effect.ok`、`effect.err`、`init`、そして **`ssr.hydrate`**（SSR の bootstrap。[§10.6.2](#_10-6-2-hydration) を参照）である。`ssr.hydrate` は非対称である：サーバが `renderToString` の間に組み立て、JSON としてクライアントへ送り、クライアントの logger がそれを直接取り込む —— クライアントが通常の `beginTrigger` の経路で自ら `ssr.hydrate` の episode を開いてはならない（MUST NOT）。

`effect-end` step と、effect を名指す `effect-cancel` step（下記の **cancel の帰属**）は次も持つ：

- `answers`: それがその episode のその effect のどの emit の結果かを、その emit の `effect-start` が episode にあるその effect の `effect-start` step のうち何番目か — 0 から数える — で示す。それがまだ結果を待っているもののうち最初のものでないときにだけ書かれる。1 つの effect の 2 つの emit が開始と逆の順に終わるときがそうである：`quote("a")` と `quote("b")` が開始した後、`b` の結果は `{"kind": "effect-end", "name": "quote", "result": "ok", "value": "v:b", "answers": 1, "ts": ...}` となり、その後ひとりで待つ `a` の結果は `answers` を持たない。それを持たない step は、まだ待っているもののうち最初のものに答える。replay もそのように対応づける（[§10.5.3](#_10-5-3-replay)）。このフィールドは `env-reads` と同じく前方互換のため省略可能である：古いランタイムが書いたログはこれを持たず、replay はその各結果を、その effect の emit のうちまだ結果を待っている最初のものに対応づける。したがって 1 つの effect の 2 つの emit が開始と逆の順に終わったところでは、各結果はもう一方の emit に対応づけられる。

**bind したコントロールの書き込みは、それ自身の episode になる。** `bind=` のコントロール — `input`、`textarea`、`editable`、`select`、`check`、`switch`、`radio`、`slider`（[フォーム §5.1](./forms.md#_5-1-個別入力の双方向束縛)）— は、背後に reducer のない書き込みで slot を書き、その書き込みはクリックと同じくプログラムへの入力である。そこで slot が受け入れた書き込みは、開いた時点で commit する episode として記録される。これがなければ、後で bind 先の slot を読む reducer — フォームの submit がそうである — は slot の初期値に対して replay されてしまう：

```json
{
  "id": "ep_01JC...",
  "trigger": {"kind": "ui.input", "target": "draft.title", "ts": ...},
  "steps": [
    {"kind": "bind", "slot": "draft", "path": ["title"], "value": "milk",
     "slot-diffs": [{"name": "draft", "before": {"title": "", "body": "x"}, "after": {"title": "milk", "body": "x"}}],
     "ts": ...}
  ],
  "status": "completed"
}
```

- `trigger.kind` はコントロールが書き込むイベントである：`input`、`textarea`、`editable`、`slider` は `ui.input`、`select`、`check`、`switch`、`radio` は `ui.change`。`trigger.target` は `data-kumiki-bind` が名指す bind path である（[§10.3.5](#_10-3-5-input-textarea-select-の-bind-path)）。trigger は payload を持たない。
- 1 つだけの `bind` step は、`slot`、path を通して bind したコントロールならその中の `path`（slot そのものに bind したときは無い）、コントロールがそこに書いた `value`、そして書き込みの前後の slot 全体である `slot-diffs` を持つ。`path` の各要素は、フィールド名（`"title"`）、`List` や `Map` へのインデックスなら `{"at": <key>}`（`{"at": 2}`、`{"at": "k"}`）、`Option` や `Result` の中身なら `{"get": true}` であり、`bind=rows[2].title` は `[{"at": 2}, "title"]` になる。replay は `slot`・`path` と、`value` または下記の `writes` から書き込みをやり直し（[§10.5.3](#_10-5-3-replay)）、`slots-equal: from-log` は slot の記録された値を `slot-diffs` から読む（[testing.md §8.6](./testing.md#_8-6-episode-replay)）。
- **同じ場所への連続した書き込みは 1 つの episode になる。** 入力は 1 文字ごとに書き込み、その間にプログラムは何も走らせない。そこで、直前の書き込みと `trigger.kind` と `trigger.target` が同じで、その後にほかの episode が始まっておらず、slot がまだ直前の書き込みの残した値を持っているとき、書き込みは直前の書き込みの episode に加わる。加わった先の episode は `id`・`trigger`・slot の `before` を保ち、`value`・`after`・step の `ts` は後の書き込みのものになる。その step は `writes` も持つ。これは step に加わったすべての書き込みを順に並べたもので、最後の書き込みが書いたのが `value` である。その後に編集されたプログラムは、ある書き込みを拒否し別の書き込みを受け入れうるので、replay はそれぞれを順にやり直す（[§10.5.3](#_10-5-3-replay)）。`writes` の書き込みは `{"value": <value>}`、またはテキストに続くテキストなら `at` の位置の `cut` 文字の代わりに `put` を置いたことを表す（取り除く文字がなければ `cut` は無く、置くものがなければ `put` は無い）。したがって空のフィールドに `milk` と入力すると、記録されるのは上の episode であって 4 つではなく、その step には `"writes": [{"value": "m"}, {"at": 1, "put": "i"}, {"at": 2, "put": "l"}, {"at": 3, "put": "k"}]` が付く。ほかの書き込みが加わらなかった step に `writes` は無い。別のフィールドへの書き込み、クリック、書き込み自身が走らせる reducer（そのコントロールの `ui.input` reducer や、描画の中の `tile.mount`）、記録されないものが間に行った slot への書き込みがあれば、次の書き込みは新しい episode を始める。各フックにいつ渡されるかは [§10.5.2](#_10-5-2-episode-store) が述べる。
- slot が受け入れなかった書き込みは記録されない：refinement が拒否した値と、`Int` / `Float` / `Time` のフィールドが読めないテキスト（[フォーム §5.1.2](./forms.md#_5-1-2-refinement-の扱い)）である。どちらも slot を動かしていない。
- `volatile` な slot への書き込みも記録されない：その書き込みの `bind` step は書かれず、その slot を載せる `slot-diffs` もない。それを読む replay 中の reducer は、replay がそこに残した値 — replay されるどの reducer もそれを書かなければ初期値 — を読み、入力された値は読まない。
- episode は開いた時点で commit するので、書き込みが引き起こす描画はその後に走る。その描画が走らせる reducer（`tile.mount` など）は bind の episode の後に episode を開き、同じコントロールの `ui.input` / `ui.change` を購読する reducer も、書き込みの後に走るので同じである。
- Web Component の `setSlot`（[§10.9.1](#_10-9-1-web-component-embedding-definekumikielement)）でホストが書く slot は、背後にコントロールのない書き込みであり、記録されない。

**volatile なテキスト。** `volatile` な slot の持つものは、slot 自身への書き込みのほかにもログの中を通る。`emit login({password: password})` はそれを effect に渡し、その slot を埋める reducer は、それを運ぶイベントや答えの上で走る。そこで、ログが残す episode では、次のテキストのそれぞれの代わりに `"[volatile]"` が置かれる。

- `effect-start` の `args` と、`deferred` の emit（[§10.5.1.1](#_10-5-1-1-bootstrap-episode-ssr-hydration)）の `args` の中：episode の reducer のどれかが走ったときに `volatile` な slot が持っていたテキストと、そのどれかが `volatile` な slot に書いたテキスト。レコードのフィールドや `Option` の中身のように、slot の値の内側にあるテキストも含む。
- episode の reducer が走る元になった `trigger.payload` と `effect-end` の `value` の中：そのどれかが `volatile` な slot に書いたテキスト。slot の refinement が拒否した書き込みも含む。通常の slot にも入れたテキストは、`Set` の要素や `Map` のキーとして入れたものも含めて残る。`slot-diffs` がそれを持っており、replay はそこに行き着かなければならないからである。
- その両方：パスワード欄（`type="password"`）や **volatile なコントロール** のテキストと、そこに文字を打ち込むキーの `key` と `code`。プログラムがそれをどう使うかにも、それを囲む container の上のものも含めて、どの reducer が先に受け取るかにもよらない。ブラウザが文字を名指さないキー（`Dead`・`Process`・`Unidentified`）は、文字を打ち込むものとして数える。reducer が通常の slot に入れたテキストは、上と同じく payload に残る。

volatile なコントロールとは、`volatile` な slot に bind されているか、その持つものを見せている `input`・`textarea`・`editable`・`select`・`radio` である。slot を直接名指すものだけでなく、slot の値を渡された名前、すなわち `for` の名前、`match` の腕の名前、tile の `$1` を介するものも含む。reducer のどれかがそのイベントから何かを `volatile` な slot に書く tile も、どの種類であれこれに含まれる。`volatile` な slot の持つテキストをたまたま見せているだけの欄では、そのテキストは伏せられるが、打ち込まれるキーは伏せられない。

panic した reducer は、それまでに何を書いたかを残さない。そのため、走る元になったものの何かを本体が `volatile` な slot に書く reducer では、その元にあったテキストがすべてそこに書かれたものとして数えられる。`ui` のイベントがどの tile のものかを示す `id` と `type` だけは別である。

たとえば `{"kind": "effect-start", "name": "login", "args": {"email": "yui@example.com", "password": "[volatile]"}, ...}` となる。変わるのはログの写しだけである。effect、reducer、`deferred` の effect を走らせるページには、テキストそのものが渡る。

ログが探すのはテキスト全体の一致だけである。それから作ったテキスト（`"Bearer " + token`）、数値、`Set` の要素や `Map` のキー、panic のメッセージが引用するもの、reducer が環境から読んだもの（`env-reads`）は、そのまま書かれる。したがって、effect には slot のテキストそのものを渡し、それを使うヘッダーは `map-request` で組み立てる。`map-request` の作るリクエストはログに載らない。

replay は、記録された実行がテキストを持っていたところで `"[volatile]"` の上を走る。そのため、パスワードの長さを測ったり分割したりする reducer は、記録と別の道を通ることがある。`from-log` の mock は、それをどのテキストの代わりとしても扱う（[§10.5.3](#_10-5-3-replay)）。refinement もそのテキストを判定できない。`"[volatile]"` を `volatile` な slot に入れる書き込みについて、replay は記録された実行に従い、その step が `refused` であるときにバッチを拒否する。

**遅延 policy effect の帰属。** `policy=debounce(d)` と `policy=queue` で emit された effect は、トリガとなった reducer の episode が一旦閉じた *後* に launch する：`debounce` は `setTimeout` が満了したとき、`queue` は先に並ぶエントリが終わったときである。そのため dispatcher は `effect-start` step (とその episode トークン) を *launch 時* ではなく *dispatch 時* に確保し、遅れて届く `effect-end` および `.ok` / `.err` reducer 連鎖が元 episode 上に着地するようにする — 因果連鎖は一本に保たれる。確保された launch が実行前に捨てられると、その episode には `effect-end` の代わりに `effect-cancel` step が残る。いつそうなるかは下の **cancel の帰属** が述べる。`policy=throttle(d)` は先頭呼び出しを同期 `launch` するため (通常の同期パスで `effect-start` が attach される)、window 内の後続 dispatch は黙って抑制される — 元 reducer の `emits` には抑制された effect 名が残るが、続く `effect-start` は出ない。

**cancel の帰属。** `effect-cancel` step は、何かが解放されたこと、または `http.cancel` が解放するものを見つけなかったことを記録するもので、書かれる場所は 2 つある：

- `http.cancel` の emit（[http.md §6.4](./http.md#_6-4-cancellation)）がその id の指すものを解放した場合、それを emit した episode に `{"kind": "effect-cancel", "targetId": <EffectId>}` を記録する。解放とは次の 3 つのいずれかである：進行中のリクエストを abort した、まだ待機中の `queue` エントリを取り除いた、まだ保留中の `debounce` タイマーをクリアした。最後のものには、置き換えたリクエストを解放している emit がまだ設定していないタイマーも含まれる（[§10.4.5](#_10-4-5-delivery-of-results)）。リクエストは launch から結果が届くまで進行中であり、`retry` の試行間の待ちもこれに含まれる。その結果が走らせる reducer はその後に来るので、それらがその id に emit する cancel は、もう終わったリクエストに当たる。`targetId` は cancel が名指した id であり、その id が吸収によって別のリクエストに届いた場合も変わらない：policy が捨てた emit の id への cancel はそれを吸収したリクエストを abort し、step は捨てられた emit の id を名指す。abort されたリクエスト自身の id は step のどこにも現れない。何も解放しなかった cancel は、同じ step に `"released": false` を付けて記録する：`{"kind": "effect-cancel", "targetId": <EffectId>, "released": false}`。名指しているのは、どのリクエストも走っていない id、既に完了したリクエストの id、`EffectId.none`（`targetId` は `""`）、policy が捨てた emit の id（それを吸収したリクエストが既に終わった後）、そしてウィンドウがまだ開いている完了済みの `throttle` リクエストの id — ウィンドウマーカーは保留中の launch ではなく、cancel はそれを残す — のいずれかである。したがってログは、cancel effect の名前だけを持つ reducer step の `emits` と違って、cancel がどの id を名指したかを語る：`""` は一度も捕まえなかった id であり、それ以外は誤った id か、遅すぎた cancel である。`released` のない step は何かを解放している。このフィールドができる前に書かれたログの step も、すべてそうである。abort されたリクエストの `.err`（`message: "aborted"`）は、そのリクエストを開始した episode に着地する。
- 確保された後、実行前に捨てられた launch は、その `effect-start` を確保した episode に `{"kind": "effect-cancel", "targetId": <effect-name>}` を記録し、その episode を確定させる：後続の emit に置き換えられた、または cancel でクリアされた `debounce` タイマー、cancel が取り除いた `queue` エントリ、アンマウント時にまだ保留中の launch、capability check が拒否した遅延 launch（[§10.4.2](#_10-4-2-capability-check)）がこれにあたる。`debounce` のもとで、実行中に新しい読み取りに置き換えられた読み取り（[http.md §6.4.2](./http.md#_6-4-2-what-a-policy-does-with-a-running-request)）も同じ step を記録する。したがって、すでに設定されたタイマーをクリアする、または `queue` エントリを取り除く cancel は両方の step を書く：launch を確保した episode に 1 つ、cancel を emit した episode に 1 つである（1 つの reducer が両方を行ったときは同じ episode）。置き換えたリクエストをまだ解放している emit への cancel は後者だけを書く。その emit はまだ `effect-start` を確保していないからである。logger が `effect-end` を記録する前に throw したために `effect-end` が記録されなかったリクエスト（[§10.4.5](#_10-4-5-delivery-of-results)）も、`panic` step の後に同じ step を記録し、同じように episode を確定させる。

#### 10.5.1.1 bootstrap の episode（SSR の hydration） {#_10-5-1-1-bootstrap-episode-ssr-hydration}

サーバ側の `renderToString` のパスは、`app.init` の因果連鎖の全体を 1 つの bootstrap の episode にまとめ、SSR の snapshot（[§10.6.1](#_10-6-1-ssr)）に入れて送る。その形は上記の episode そのものであり、次の契約が加わる：

- `trigger.kind = "ssr.hydrate"`、`trigger.target = <最初の route の path>`。
- `steps` はサーバ側で実際に起きた実行を写す：`app.init` の emit はそれぞれ `effect-start` / `effect-end` の対を生み、対応する `{effect, outcome}` の reducer は `reducer` step（`slot-diffs` から `volatile` な slot を除いたもの）を加え、最後の `signal-update` が、変わった `volatile` でない slot を挙げる。合成された `ssr.bootstrap` step は無い —— 連鎖は通常の episode の文法のままなので、replay のツールはそのまま動く。
- 対を生まない emit が 2 つある。1 つは capability check が拒否する emit（[§10.4.2](#_10-4-2-capability-check)）である：パスは `effect-start`、拒否を載せた `panic` step、`effect-cancel`（`targetId = <effect-name>`）の順に記録し、何も実行しない。読み手は、この対の無い start を、ログの切り詰めや、まだ実行中の effect と受け取ってはならない（MUST NOT）—— episode は完結しており、emit は実行されなかった。理由は `panic` step が述べ、それが episode を `status: "panic"` にする。ライブの dispatcher も、遅延 policy のもとでの拒否には同じ 3 つの step を同じ順で書く。そこでは dispatcher もトークンを確保しているからである。既定の policy では確保する前に戻るので、`panic` step だけが残る。どちらの側も拒否を報告し、その step があるところではどこでも `status` は `"panic"` である。もう 1 つは `app.effects` のどの effect も名指さない emit（[§10.4.1](#_10-4-1-acceptance)）である：開始する effect が無いので、パスは前に `effect-start` も後に `effect-cancel` も置かず `panic` step だけを記録する —— ライブの dispatcher も同じである：effect が無ければ、それを遅延させる policy も無い。
- このパスがページに任せる emit、つまり標準 effect の emit、ページだけが持つものに対する effect の emit、そしてそれらを取り消す emit（[§10.4.1](#_10-4-1-acceptance)）は、step をまったく記録しない。代わりに episode がそれを `deferred` に載せる：`steps` と並ぶ `{"effect": <name>, "args": [<入力>]}` のリストで、`navigate-back()` のように入力なしで emit された effect では `args` は空である。並びは連鎖が emit した順であり、emit したのが `app.init` のエントリでも、その結果で走った reducer でも変わらない。reducer が `EffectId` を取っておいた entry（`let id = emit locate()`）はその隣に `"id"` を持ち、ページはその id で effect を走らせるので、取っておいた id による取り消しが届く。`latest` と `latest-per-key` では id が何であるかを policy が決めるので、entry は `"id"` を持たない。1 つも emit しなかった連鎖は `deferred` を持たず、ほかの episode も持たない。
- ページを配信する描画は連鎖の最後の段である：episode の内側で走り、episode はその後に commit する。何も panic しない描画は何も加えない。描画の中で `error-boundary` が捕捉した panic は、それぞれ連鎖の step の後に `panic` step を加え（`category: "tile-render"`、`location` は fallback に渡されるもの、`handled: true` —— [§10.5.1](#_10-5-1-structure-of-an-episode)）、episode を `status: "panic"` にする。HTML で配信される fallback は、bootstrap の id を `episode-id` として持つ（[lifecycle.md §7.2.3](./lifecycle.md#_7-2-3-the-app-error-reducer)）。どの境界も捕捉しない描画の panic はここには記録されない：throw として `renderToString` から抜ける。
- **ページに配信されるのは、ページが見せない値を持たない写しである。** effect の答えはサーバーが読んだものであり、reducer がそこから名前だけを残したユーザーの行全体のこともある。入力も認証情報を運びうる。そのため、snapshot の episode と、`renderToString` がそれと並べて返す `bootstrapEpisode` では、`effect-start` は `args` を、`effect-end` は `value` を、`reducer` と `panic` の step は `env-reads` を、`panic` step は `stack` と `cause` を持たず、`steps` と並ぶ `"withheld": true` がそのことを示す。ページが必要とするものは残る：各 step の名前・順序・結果の種類、panic の `message` と `location`、snapshot が運ぶものである各 slot の最後の書き込み、そしてページが実行する `deferred` の effect の `args` である。`args` は入力の全体であり、`map-request` がリクエストに入れなかったものも含む。ページは結果の reducer にその入力を渡すからである。どちらも読まない部分があれば、`check` が警告する（[W0231](./errors.md#w0231-unread-input-served-warning)）。連鎖が 2 回以上書いた slot は、写しの `slot-diffs` では、最後に書いた step の上に 1 つだけ現れ、その `before` は最初の書き込みが見つけた値である。訪問者に読まれてはならないものを、これらに書いてはならない。
- **ページのログは、サーバーのログが伏せるものを伏せる。** `deferred` の effect の `args` が volatile なテキストを持つとき、写しはその横でそれぞれのテキストを挙げる：`"volatile": ["t-81f3"]`。ページは effect を `args` のまま走らせる。ページのログは、その一覧を除いた bootstrap を残し、そこでも、その後のどの episode でも、挙げられた各テキストの代わりに `"[volatile]"` を置く。
- episode の全体は、どのログとも同じく volatile なテキストを伏せたうえで（[§10.5.1](#_10-5-1-structure-of-an-episode)）、`onEpisode` オプション `renderToString(app, {onEpisode: (episode) => …})` が、描画のたびに 1 回、サーバーの手元に残すログのために渡す。`kumiki replay` が連鎖をもう一度走らせるのは、こちらの episode である（[§10.5.3](#_10-5-3-replay)）。

例（`onEpisode` に渡されるもの）：

```json
{
  "id": "ep_01JC...",
  "trigger": {"kind": "ssr.hydrate", "target": "/", "ts": 1717900000000},
  "steps": [
    {"kind": "effect-start", "name": "loadUser", "args": {"url": "/api/me"}, "ts": 1717900000001},
    {"kind": "effect-end", "name": "loadUser", "result": "ok", "value": {"id": "u_1"}, "ts": 1717900000045},
    {"kind": "reducer", "name": "loadUser.ok", "slot-diffs": [{"name": "user", "before": null, "after": {"id": "u_1"}}], "emits": [], "ts": 1717900000046},
    {"kind": "signal-update", "dirty-slots": ["user"], "binds-updated": [], "ts": 1717900000047}
  ],
  "status": "completed"
}
```

### 10.5.2 episode store

- メモリに直近 N 件（デフォルト 100）
- localStorage に直近 M 件（デフォルト 20、サイズ上限 5MB）
- 開発時は `--episode-log /path/to/log.jsonl` でファイル書き出し（`kumiki run` は `KUMIKI_EPISODE_LOG` からもパスを受け取る）。`kumiki dev` が配信するページは episode を開発サーバへ送り、サーバがそれを書き出す。ブラウザはどのページにも `localhost` への POST を許すので、別オリジンのページが送ったものをサーバは拒否する（403）

`kumiki run` が書くファイルはメモリの store の写しではなく、別の store である。実行が commit した episode をすべて 1 行に 1 つの JSON オブジェクトとして持ち、N には制限されない。実行はファイルを切り詰めずに追記するので、空のファイルから始めれば、N 件を超える episode を commit した実行でも最初の行は実行の最初の episode であり、slot の初期値からの replay（[§10.5.3](#_10-5-3-replay)）はそこから始まる。シナリオが終わると、実行はアプリを dispose し、まだ走っている effect や `retry=` の backoff を待っている effect はすべてキャンセルされる（[§10.4.7](#_10-4-7-dispose)）。それらの episode は実行が返る前に、それぞれ `effect-cancel` で終わる形で commit されるので、ファイルにも書かれる。それらの effect がその後に答えたものは一切記録されない。

bootstrap の episode（`trigger.kind = "ssr.hydrate"`）は、ほかの episode と同じ経路で保存される：メモリのリングに加えられ、（localStorage のミラーが有効なら）同じ追い出しの方針で永続化される。特別な固定はしない —— 後の episode が十分にたまれば、bootstrap もほかの FIFO のエントリと同じく末尾から落ちる。hydration は取り込みの一部として `persistLocalStorage()` を実行するので、ミラーはただちに bootstrap を反映する（[§10.6.2](#_10-6-2-hydration) の検証の受け入れ条件である）。

**どの store も、episode を trigger が始まった順に持つ。** これは commit した順と同じとは限らない。episode はその因果の連鎖が終わったときに commit し、実行中の effect の連鎖はその effect が決着して初めて終わる — 遅延された launch はそれを emit した episode に留まる（[§10.5.1](#_10-5-1-structure-of-an-episode)）— ので、trigger が後から始まった episode のほうが先に commit することがある。メモリの store とその localStorage のミラーは、episode を commit した時点で、その trigger の位置に入れる：後から始まった episode より後に commit した episode は、その前に入る。リングがすでにそれより後に始まった episode で埋まっていれば、遅れて commit した episode は入った時点で落とされるので、`list()` もミラーもそれを持つことはない。logger の `onEpisode` フックには、episode はそれ自身とそれより前に始まったすべての episode が commit した時点で渡される：前の episode がまだ effect を待っている間に commit した episode は、それより前に始まったすべての episode が commit するまで保留され、それらの後に渡される。したがって、`kumiki run --episode-log` のファイルのように、フックが episode を渡されるたびに追記するファイルは、行を別の行の前に差し込むことなく同じ順で episode を並べる。dev クライアントは episode をサーバへ 1 リクエストずつ送るので、`kumiki dev --episode-log` のファイルも同じである（[§10.7](#_10-7-development-server)）。replay はこの順で episode を走らせる（[§10.5.3](#_10-5-3-replay)）。bootstrap は取り込まれた時点でこの順に入る。logger の `onCommit` フックには、代わりに各 episode が commit した時点で、commit した順に渡される。dev パネルのように commit のたびに更新されるビューが従うのはこちらである。bind したコントロールの episode（[§10.5.1](#_10-5-1-structure-of-an-episode)）は、最初の書き込みの時点からメモリの store とそのミラーにあり、`onCommit` には書き込みが加わるたびに同じ `id` で渡し直される。`onEpisode` に渡されるのは一度だけで、もう書き込みが加わりえなくなった時点、つまり次の episode が始まるとき、アプリが dispose されるとき、またはホストが logger の `endBindRun()` を呼んだときである。`endBindRun()` の後の書き込みは、それ自身の episode を始める。dev クライアントは、入力が 0.5 秒止まったときとページを離れるときにそれを呼ぶので、`kumiki dev --episode-log` のファイルには最後に入力したフィールドも載る。throw するフックが他の episode の受け渡しを妨げることはない：commit は、渡すべきすべての episode を渡した後に最初の throw を投げ直す。episode が始まるときに `onEpisode` がその前の bind の episode を渡されて throw したものは、次の commit が投げ直すので、始まった trigger が自分の episode を失うことはない。

episode が effect を待っている間、それより後に始まった episode は `onEpisode` に届かず、logger はフックのために保留しているすべての episode を、リングがすでに落としたものも含めて保持する。したがって、effect が決着しない episode は、logger が生きている間、それ以降のすべての episode を保留し、メモリに保持し続ける。`onEpisode` を持たない logger は何も保留せず、リングが落とした episode を保持しない。`kumiki run` では、ファイルが閉じる時点で保留されている episode はない：実行は返る前にアプリを dispose し、dispose は上記のとおり、まだ待っているすべての episode を commit し、bind したコントロールの最後の episode を渡す。episode を保留したまま残りうる書き手は、dispose が終わらせないものである：`kumiki dev --episode-log`、ホスト自身の `onEpisode`、そして長く動き続けるページ。

### 10.5.3 replay

```bash
kumiki replay <input.kumiki> --from-log <log.jsonl>           # ログのすべての episode を replay
kumiki replay <input.kumiki> --from-log <log> <episode-id>    # id で指定した 1 つの episode を replay
kumiki replay <input.kumiki> --from-log <log> \
  --mock 'loadUser: from-log' --mock 'persist: ignore'        # 繰り返せる。各指定は §8.6 の mock の文法に従う
kumiki replay <input.kumiki> --from-log <log> --until-step 5  # 観測した 5 番目の step で止まる
```

- `--from-log` は現在必須である。（ランタイムのメモリの store（[§10.5.2](#_10-5-2-episode-store)）に対する）`kumiki replay <episode-id>` だけの形は、動き続ける開発サーバの文脈を必要とするので、CLI の verb の対象外である。
- `--mock '<effect>: <spec>'` は繰り返せる。`<spec>` は `episode-test.mocks` の形（[§8.6](./testing.md#_8-6-episode-replay)）を取る：`from-log` | `ignore` | `ok(<json>)` | `err(<json>)`。テストの mock で値が欠けると [E0213](./errors.md#e0213-call-arity-mismatch) であるのと同じく、outcome はちょうど 1 つの値を持つ：`ok()` と `err()` は、ほかの不正な `<spec>` と同じく、`invalid --mock` のメッセージと終了コード 2 で拒否される。`ok(null)` / `err(null)` は `null` そのものを書き、`Text` で失敗する effect への `err` はそれを、下のとおりテキスト `"null"` として読む。payload は JSON として読まれるので、`ok({"id":"u1"})` はコマンドラインでそのまま使える。型検査はされないので、`Text` で失敗する effect への `err` は、provider の err 値と同じように読まれる（[§8.5](./testing.md#_8-5-effect-mock)）：`Text` は書いたとおりに、`Text` の `message` を持つレコードはそのフィールドとして（`err({"message":"blocked"})` は `"blocked"` を届ける）、それ以外はその JSON テキストとして（`err(null)` は `"null"` を届ける）読まれる。`from-log` で replay される記録済みの `effect-end` も、`ssr.hydrate` の bootstrap で入口の reducer が `$1` として受け取るもの（下記）も、同じように読まれる。どちらでも、記録に `value` を持たない `effect-end` は `ok` の reducer に `null` を届ける。
- `--mock` の指定がない effect は捨てられる（`episode-test` の既定と同じ）。
- `--until-step N` は観測した step（reducer / bind / effect-start / effect-end / effect-cancel / signal-update / panic）をそれぞれ 1 つと数え、replay するすべての episode を通して 1 から数える。`bind` step はいくつの書き込みが加わっていても 1 つの step なので、replay が止まるのは一続きの入力の前か後であり、その途中ではない。中断した時点の slot が出力され、`N episode(s) replayed` の数は実行が止まった episode で終わる：その後の episode は replay されていない。
- replay は episode ごとに、reducer や bind の書き込みが実際に変えた slot から `signal-update` イベントを合成する。書き込みが slot を変えるのは、そこに残した値が slot の持っていた値ではないときであり、値はテストが比較するように比較する（[testing.md §8.2.2](./testing.md#_8-2-2-wildcards)）：`==` と同じく比較するが、`NaN` は `NaN` と同じ値とみなす。したがって `NaN` を持つ `Float` の slot `f` への `f := f` は何も変えず、`NaN` を持つレコードを持っていたものから作り直す書き込みも、`NaN` を持つ部分の隣でフィールドを持っていた値に書く書き込みも同じである。入力ログに記録された `signal-update` はそのまま再生しない（それは入力を駆動するものではなく、参考のための来歴である）。
- **episode はログに並んだ順に、1 つずつ丸ごと replay される。** ログは episode を trigger が始まった順に並べる（[§10.5.2](#_10-5-2-episode-store)）ので、replay は実行が受け取った順に trigger を適用する。replay は episode の入口の reducer、その reducer が emit した effect、それらの `.ok` / `.err` の連鎖を最後まで走らせてから次の episode を始める：mock された effect は emit された時点で結果を届ける。記録された実行では、effect が後の trigger より後に決着することがある — `debounce` や `queue` の launch、あるいは次のクリックの時点でまだ実行中だったリクエスト — その場合、その連鎖は後の trigger の reducer の後に、それらが書いた slot の上で走った。replay はその連鎖をそれらより先に、自分の episode が残した slot の上で走らせる。したがって、後の trigger が書いた slot を読む連鎖の reducer はその trigger より前の値を読み、後の trigger も書く slot を書く連鎖の reducer は、それを上書きするのではなく、それに上書きされる。この失敗は黙って起こる：replay は何も報告しない。`slots-equal: from-log` の `episode-test` は、ログが episode を並べた順で、各 slot の最後に記録された値を期待する（[testing.md](./testing.md#_8-6-episode-replay)）。ログは連鎖の `slot-diffs` を実行が計算したとおりに記録するので、そのようなテストは連鎖が後の trigger の書いた値から計算した slot で失敗し、レコードはその slot に replay が計算する値を書かなければならない。上書きされた slot は捕まえない：ログでは後の trigger の diff が連鎖の diff より後に来るので、テストは trigger の値を期待し、replay もその値で終わるため、実行が終わったのとは異なる値のままテストは通る。
- **dispatcher が拒否する emit は、拒否として replay される。** replay は各 emit を、その mock に渡す前に、ライブの dispatcher と同じように引く。プログラムのどの effect も名指さない emit（[§10.4.1](#_10-4-1-acceptance)）と、`cap` を `app.caps` が宣言していない effect の emit（[§10.4.2](#_10-4-2-capability-check)）は何も走らせない：replay は実行が記録したのと同じ `panic` を、同じ `category`（`effect` または `capability`）、`message`、`location`（`effect "<name>"`）で記録し、reducer の panic と同じく報告し数える。replay は各 emit を、それがその effect の唯一の emit であるかのように拒否し、その前後には、ライブの dispatcher がその 1 つの emit に対して書く step を記録する。effect を名指さない emit には `effect-start` がない。拒否された capability にもない。ただし `effect-start` を emit の時点で確保する `debounce` と `queue`（[§10.4.3](#_10-4-3-policy-処理)）では、panic はその emit 自身の `effect-start` の直後に来て、それを解放する `effect-cancel` が続き、後者は `[effect-cancel] <name>` と出力される。`effect-end` は続かず、その effect の mock が何を指定していても `.ok` / `.err` reducer は走らない。プログラムの `app.error` reducer には、実行が伝えたとおりにこの拒否が伝えられる（下記）。伝えるのは panic の直後だが、`debounce` と `queue` ではこの episode の中ではまったく伝えない。これらの policy は episode のバッチが終わってから emit を起動するので、dispatcher が拒否するのはそのときであり、実行は別の episode（`lifecycle app.error`）の中で `app.error` に伝えた。その episode はログに残り、replay はほかの episode と同じようにそれを replay する。
  - replay は、dispatch する emit に対してと同じく、emit から emit へ policy の状態を持ち越さないので、実行の policy が複数の emit にまたがって働いたところでは両者が食い違う。`once`・`throttle`・`debounce` では、実行が launch した emit についてだけ panic を報告したところで、replay は拒否される emit ごとに panic を報告する：`once` は同じ `in` の後の emit を、後の episode のものも含めて捨て、`throttle` はそのウィンドウ内の emit を捨て、`debounce` では次の emit に置き換えられる emit は launch される前に取り消される。`queue` と `debounce` では、実行は保留された launch が走った時点で、reducer が次に emit したものの step の後に panic を記録する。replay はそれを emit 自身の `effect-start` の直後に記録する。`once` と `throttle` では、それらの panic はそれぞれ `app.error` に伝えられる（下記）ので、実行が捨てた emit についてもその reducer が走る。
  - 標準 effect（[stdlib.md §2.6](./stdlib.md#_2-6-標準-effect)）は、`mount` がそれを登録する capability がないときにだけ拒否される：`log` は `log.write`、`navigate`・`navigate-replace`・`navigate-back` はそれぞれ `nav.push`・`nav.replace`・`nav.back`、`toast` と `confirm` は `notification.show` のもとで登録され、`scroll-to` はどの capability のもとでもない。`mount` がそれを `app.effects` に登録するので、コンパイルされたプログラム自身の表はそれを持たず、何も mount しない replay はその capability を代わりに検査する。標準 effect のインストーラを省いた `mountCore` ホストは、ライブでは項目がないことを理由に拒否される（[§10.4.1](#_10-4-1-acceptance)）が、replay はそれを再現しない。`http.cancel` の effect はリクエストを launch するのではなく解放するので、ライブの dispatcher と同じく replay もその capability を検査しない（[http.md §6.4](./http.md#_6-4-cancellation)）。
- **bootstrap の reducer が emit した標準 effect は、ページに任せる。** サーバーのパスは標準 effect を実行せず、step も記録しない（[§10.4.1](#_10-4-1-acceptance)）。そのレンダーを hydrate するページがそれを dispatch し、その結果は、結果が走らせる reducer で後の episode を開く。そのため `ssr.hydrate` の bootstrap では、プログラムが宣言していない標準 effect の emit を、mock が何であっても、`app.caps` がその capability を宣言していてもいなくても、replay は素通りし、その結果が走らせた reducer は、それを記録した episode で replay される。
- **失敗は、実行が伝えたとおりに、プログラムの `app.error` reducer に伝えられる。** replay した reducer が panic した後と、開始を emit の時点で確保しない policy のもとで reducer のバッチが出ていくときに replay が emit を拒否した後（上記）には、replay はプログラムが宣言する各 `app.error` reducer を、宣言した順に、その episode でほかの何かが走る前に実行する。各 reducer には、実行が渡したのと同じ `PanicInfo`（[lifecycle.md §7.2.3](./lifecycle.md#_7-2-3-the-app-error-reducer)）が渡される。失敗の `message`、`location`、`category`、最も近い `cause`、そして `episode-id` としての episode の id である。`app.error` reducer はほかの reducer と同じく replay される。書き込み、mock の下での emit、自身の step に記録された `env-reads`、そしてそれぞれのトレース行である。したがって、失敗を slot に残すプログラムのログに対する `slots-equal: from-log` の `episode-test` は、実行が捨てた emit について replay が `app.error` に伝えた場合（上記）を除き、実行が終わったときの slot で終わる。episode の中での `app.error` reducer 自身の失敗、つまり本体の panic や、そのバッチが出ていくときに拒否された emit は、報告され数えられるが、ライブと同じく `app.error` に再び伝えられることはない。SSR の bootstrap（`ssr.hydrate`、[§10.5.1.1](#_10-5-1-1-bootstrap-episode-ssr-hydration)）では、replay は誰にも伝えない。それを記録したサーバーのパスには伝える先の `app.error` がなく、クライアントも hydrate のときに伝えないので、そこでの panic や拒否はどの `app.error` reducer も走らせない。replay だけが起こす `bind` の panic（下記）は、どの `app.error` reducer にも伝えられない。ライブの書き込みは何も起こさなかったからである。
- **bind したコントロールの書き込みは、推測せずにやり直す。** `bind` step の episode（[§10.5.1](#_10-5-1-structure-of-an-episode)）は reducer を走らせない。replay は各 step の `value` を、`writes` があればその書き込みを順に、replay が残した slot の `path` の位置に、コントロールの書き込みと同じく slot の refinement を通して書き、`[bind] <bind path>  <slot>: <before> -> <after>` を出力する。書き込みが何も変えなかったときは差分を省く（`[bind] draft`）。slot の残りの部分はログが記録した値ではなく replay された reducer が作ったものなので、slot の別のフィールドを今は違うように書く reducer は、記録された値に上書きされずに最終 slot に現れる。
  - プログラムの refinement が今は拒否する書き込みは、ライブと同じく slot をそのままにし、その行の末尾には、無い差分の代わりに `(refused <value>)` が付く：`[bind] draft  (refused "milk")`。いくつもの書き込みが加わった step では、slot は入力したときと同じく、プログラムが受け入れる最後の書き込みの値に留まり、`value` が拒否されたときの行は両方を持つ：`draft : Text where len-lt(4)` なら、`milk` の入力は `[bind] draft  draft: "" -> "mil"  (refused "milk")` と replay される。それ自体は失敗ではなく、`slots-equal: from-log` の `episode-test` がその slot で失敗する。
  - replay された slot がもう持たない `path` には書けない：replay された reducer が短くした `List` の末尾を越えるインデックス、後にまだ path が続く `Map` にないキー、`None` である `Option` や `Err` である `Result` の中身である。それは `bind "<bind path>"` を位置とし、category を `bind` とする panic であり（この category は replay だけが panic に付け、記録された `panic` step が持つことはない）、reducer の panic と同じく報告され数えられ、replay は次の step へ進む。
- **入口の reducer は、記録時に受け取った payload で走る。** episode の `trigger.payload` はライブの runtime が最初の reducer に渡した payload そのもの — UI イベントなら `{$el, $event}`、effect の結果なら `{$1, $2}` — であり、replay はそれを加工せずに渡す。したがって `$el.idx` や `$event.value` はライブと同じ値を読む。reducer ではなく SSR パスが開く `ssr.hydrate` の bootstrap（[§10.5.1.1](#_10-5-1-1-bootstrap-episode-ssr-hydration)）は payload を持たない：サーバーパスは各 `app.init` の結果を、その effect・結果に宣言されたすべての reducer に、宣言順に、結果を `$1`、emit の入力を `$2` として、その 1 つの episode の中で渡した。replay は bootstrap が記録した結果を同じように、プログラムがいまそれらに宣言している reducer に渡す。その `app.init` の emit とは、`effect-start` が入口の step より前にあるもの、入口の step がない bootstrap ではそのすべての emit である。サーバーパスは、どの結果が届くより前にすべての `app.init` の emit を開始するからである。replay はそれらの結果を `effect-end` の step の順に取り、各結果が答える `effect-start`（[§10.5.1](#_10-5-1-structure-of-an-episode)）が `args` に持つ入力を `$2` とし、それらを消費するので、同じ effect の `from-log` mock はその次から続く。入口の reducer はそれらの結果の 1 つ — それより前に記録された同じ effect・同じ結果の `effect-end` のうち最後のもの — の上で走った。その `effect-end` が `app.init` の emit のものでないログ — 入口の step より前のどの `effect-start` もそれを受け取らない、切り詰められた、あるいは手で書かれたログ — は、`app.init` がどの結果を得たかを示さないので、replay はほかの episode と同じく、bootstrap をその reducer だけから、その結果の上で走らせる。その結果と、それより前の同じ effect の結果を消費するので、その effect の `from-log` mock はその次から続き、`app.init` の結果は `from-log` mock が emit に答えるために残す。
  - ログに reducer の effect・結果の `effect-end` がそれより前にない場合 — 切り詰められた、あるいは手で編集されたログ — reducer は `$1` なしで（bootstrap ではそれだけが）走り、それは**推測せずに報告される**：episode のトレース行に `(no recorded result for <reducer>)` が付き、実行の最後に `entry results missing:` の要約が出るので、その後 reducer が何をしても — panic でも誤った slot でも — reducer のバグには見えない。そのようなログの上の `episode-test` はそこで失敗する（[testing.md §8.6.2](./testing.md#_8-6-2-use-cases)）。
  - `effect-start` の後に `effect-end` も `effect-cancel` もない `app.init` の emit には渡す結果がないので、その結果が届いた reducer は走らない。サーバーパスは描画の前にすべての `app.init` の結果を待つので、そのような emit があるのは切り詰められた、あるいは手で編集されたログだけであり、入口の reducer の結果が欠けているときと同じく報告される：episode のトレース行に、そのような emit の effect を `, ` で区切って挙げる `(no recorded result for app.init <effect>)` が付き、実行の最後に `app.init results missing:` の要約が、それぞれを `<episode-id>: <effect>` として `, ` で区切って挙げる。
  - replay が bootstrap を入口の reducer だけから走らせるとき、どの reducer にも渡さなかった `app.init` の結果も報告される：プログラムの reducer に届く結果のうち、`from-log` mock がそれで emit に答えなかったもの、それぞれである。episode のトレースは、それぞれを `, ` で区切って挙げる `(app.init results not replayed: <effect>.<outcome>)` で終わり、実行の最後に `app.init results not replayed:` の要約が、それぞれを `<episode-id>: <effect>.<outcome>` として `, ` で区切って挙げる。`entry results missing:` と同じく、どちらの要約も終了コードは変えず、そのようなログの上の `episode-test` はそこで失敗する（[testing.md §8.6.2](./testing.md#_8-6-2-use-cases)）。
  - `err` であってどの reducer にも届かない — その effect の `.err` に宣言された reducer も、その status に対して `app.http` が名指す reducer（下記）もない — `app.init` の結果は、サーバーパスが報告したとおり、replay が bootstrap をどちらの仕方で走らせても未処理のエラーになる。
  - 古いランタイムが書いたログは、結果がどの emit に答えるかを示さない（[§10.5.1](#_10-5-1-structure-of-an-episode)）ので、replay は各 `app.init` の結果を、その effect の emit のうちまだ結果を待っている最初のものに対応づける。1 つの effect の 2 つの `app.init` の emit が開始と逆の順に終わったところでは、各結果はもう一方の emit の入力を `$2` としてその reducer に届き、replay はそれを何も報告しない。
  - replay は、`app.init` の結果が届くすべての reducer を、それらが始める連鎖より先に、どの連鎖とも同じように走らせる。サーバーパスは effect の結果が届いた時点でその連鎖を走らせたので、それが後の `app.init` の結果より先になることがあり、そのときその連鎖の reducer をその結果の reducer より先に走らせた。そのような reducer が同じ slot を書くか読むところでは、replay は実行と異なる slot の値で終わりうる。
- **`from-log` の mock は、各 emit に実行がそれについて記録したものを渡し、何も残っていない emit を報告する。** `from-log` の mock は、その effect の各 emit に、episode が同じ入力の emit について記録したものを渡す。episode にあるその effect の `effect-start` の step は、それぞれ emit の入力を `args` に持ち、その effect の結果を受け取る。結果とは `effect-end` の運ぶ結果か、その effect を名指す `effect-cancel`（`targetId = <effect-name>`）である。後者は、結果が出る前に解放した emit について、実行が結果の代わりに記録したもので、新しい emit に置き換えられた `debounce` のタイマーや、アプリの dispose がキャンセルした launch がこれにあたる（[§10.5.1](#_10-5-1-structure-of-an-episode) の **cancel の帰属**）。結果は、その `answers` が名指す `effect-start` に、`answers` のないものはまだ受け取られていない最初のものに、どちらもログに並ぶ順に渡る（[§10.5.1](#_10-5-1-structure-of-an-episode)）。emit は、まだ受け取られていない `effect-start` のうち、入力が自分の入力と `==`（[言語 §1.9.4](./language.md#_1-9-4-演算子の型)）である最初のものを受け取る。どちらの入力も、ログが JSON として保つとおりに読むので、同じ入力の emit どうしではログの順が決める。ログが `args` を残さなかった `effect-start`（入力が `Unit` の effect のものなど）はどの入力の emit にも答え、受け取る `effect-start` が残っていない結果も同様である。後者は切り詰めたログや手で編集したログにしかない。記録された入力の中の `"[volatile]"` は、その位置にあるどの `Text` とも `==` である（[§10.5.1](#_10-5-1-structure-of-an-episode) の **volatile なテキスト**）。したがって `once` のもとで、実行がすでに受けた入力の emit が、同じ episode で新しい入力の emit より先に出されても、新しい入力の結果を受け取ることはない。cancel は記録されたとおり `[effect-start]` に続く `[effect-cancel] <effect>` として replay され、`.ok` / `.err` の reducer は走らない。emit を捨てて、その `effect-start` を記録しない `throttle` と `once`（[§10.4.3](#_10-4-3-policy-処理)）では、episode の `reducer` step が `emits` でその effect を名指す回数が、その effect の `effect-start` step の数を上回る。残る `effect-start` のどれにも合わない emit のうちその差の数のものは、実行がそれらについて何も記録しなかったとおり、何も replay しない。policy はプログラムのものを読む。`effect-start` を失ったログも同じに見えるからである。cancel もこのように捨てられた emit も報告しない。emit に何も残っていない場合 — ログがその effect の `effect-end` や `effect-cancel` の step を失った、あるいはプログラムが記録時より多くその effect を emit するようになった、または記録時になかった入力で emit するようになった — その emit は結果を受け取らず、`ignore` のときと同じく `.ok` / `.err` の reducer は走らない。そのトレース行は `[effect-end] <effect> (no recorded result left)` とそれを示し（`ignore` と `--mock` のない effect は `(ignored)` を出す）、実行の最後に `from-log results missing:` の要約が、そのような emit をそれぞれ `<episode-id>: <effect>` として `, ` で区切って挙げる。`entry results missing:` と同じく、終了コードは変えない。そのようなログの上の `episode-test` はそこで失敗する（[testing.md §8.6.2](./testing.md#_8-6-2-use-cases)）。
- **ページに配信された bootstrap の写しは、記録のとおりに受け取る。** hydrate されたページが残したログは、`"withheld": true` の付いた episode で始まり（[§10.5.1.1](#_10-5-1-1-bootstrap-episode-ssr-hydration)）、それは reducer が何の上で走ったかを持たない。replay はその reducer を 1 つも走らせず、それぞれの `slot-diffs` の書き込みを、プログラムがいまも宣言している slot に順に行う。その後の episode は、ページと同じ状態から始まる。サーバーで失敗したものは、写しが記録したとおりに報告される：`panic` step はそれぞれ replay の panic として（描画の panic は、どのログのものとも同じように）、プログラムのどの reducer にも届かない `err` はそれぞれ未処理のエラーとして報告される。写しは `err` の持っていた status を述べないので、`app.http` の reducer が受け取りうるものは、episode がそのような reducer を走らせていなければ未処理と数える。その episode のトレース行には `(taken as recorded: a page's bootstrap holds no effect's value)` が付き、`taken as recorded:` の要約がそのような episode を `, ` で区切って挙げ、`N episode(s) replayed` の数からは除かれる。終了コードは変わらない。それしか持たないログの上の `episode-test` は、プログラムの reducer が 1 つも走らないので失敗する（[testing.md §8.6.2](./testing.md#_8-6-2-use-cases)）。連鎖そのものを replay するには、`onEpisode` がサーバーに渡す episode をログに残す。
- **入口の reducer がプログラムにない episode は replay されず、それは実行の失敗になる。** 入口の reducer とは、episode の最初の `reducer` step、または本体が throw した reducer を名指す `panic` step である（[§10.5.1](#_10-5-1-structure-of-an-episode)）。ログはその reducer が走ったときの名前を保持するので、改名や削除の後ではプログラムがその名前の reducer を宣言していないことがあり、そのとき replay にはその episode を走らせる手段がない。replay されない episode は panic も未処理のエラーも起こさないので、見過ごさずに報告する：その episode のトレース行の末尾に `(not replayed: <reason>)` が付き、`N episode(s) replayed` の数から除かれ、終了コードは `1` になる。実行の最後には stderr に `not replayed:` の行が 1 行だけ出て、そのような episode をそれぞれ `<episode-id>: <reason>` として挙げ、複数あれば `; ` でつなぐ。replay はその後の episode へ進む。`N episode(s) replayed` の数は replay が到達した episode だけを数えるので、`--until-step` で止まった episode より後のものも含まない。`<reason>` は `no reducer named "<name>"` であり、どの reducer も名指さない scenario の `{dispatch}` step が失敗するときの文言（[testing.md §8.10](./testing.md#_8-10-the-three-layers-of-tooling-verification)）と同じで、近い名前があるときに付く `— did you mean "<declared>"?`、および最も近い名前が同点のときにそのすべてを挙げる `"addA" or "addB"` まで同じである。`name` のない入口の `reducer` step — 手で編集されたログにしか現れない — も replay されず、その `<reason>` は `reducer step <n> has no name` である（`<n>` は episode の step を 1 から数える）。読み飛ばしはしない。読み飛ばせば、それを持つ bootstrap は入口の reducer がまったくない episode（下記）として replay され、クリーンになってしまう。slot も reducer と同じく改名されるので、`bind` step も同じように調べる。プログラムが宣言していない slot を名指すものは replay されず、その `<reason>` は `no slot named "<name>"` で、同じ `— did you mean` が付く。`slot` のないものは `bind step <n> has no slot` を理由に、`reducer` step も持つ episode — ライブの runtime は決して書かない — の中のものは `bind step <n> shares its episode with a reducer step` を理由に replay されない。replay はそのような episode について何も書かないので、プログラムにない slot が replay に現れて `slots-equal: from-log` に比べられることはない。そのような episode に対する `episode-test` は、`expect` が何を挙げていても失敗する（[testing.md §8.6](./testing.md#_8-6-episode-replay)）。
  - 入口の reducer が**まったくない** episode — `reducer` step も、reducer を名指す `panic` step もない — は、`ssr.hydrate` の bootstrap ならほかの bootstrap と同じく replay され（上記）、`bind` step を持つならその書き込みが replay され（上記）、それ以外なら `no reducer step` を理由に replay されない。ライブの runtime は SSR の bootstrap（`ssr.hydrate`、[§10.5.1.1](#_10-5-1-1-bootstrap-episode-ssr-hydration)）と bind したコントロールの書き込み（[§10.5.1](#_10-5-1-structure-of-an-episode)）を除くすべての episode を reducer の dispatch で開き、その reducer を `reducer` step か名前付きの `panic` step として記録するので、それ以外にそのような episode として記録されるのは、`app.init` の結果がどの reducer にも届かなかった bootstrap — `init = []`、あるいは何も処理しない init effect — だけである。replay はそれらの結果を、プログラムがいまそれらに宣言している reducer — それを記録したプログラムでは、ない — に渡し、そのうちどの reducer にも届かない `err` を、サーバーパスと同じく未処理のエラーとして報告する。入口の reducer がないことを理由にそのような episode を失敗にすれば、そのような bootstrap を含むすべてのログが失敗する。それ以外の入口の step を持たない episode は切り詰められた、あるいは手で編集されたログから来たものであり、何も走らせなければすべての検査がその上で成り立ってしまう。そのような bootstrap が記録した capability の拒否や、境界が捕捉した描画 panic — `name` のない `panic` step — は再現されない：replay は `app.init` の emit を走らせず、何も描画しない。
- **失敗した結果は、ライブと同じく、その status に対して `app.http` が名指す reducer に届く。** mock された結果が `HttpError` で失敗すると宣言した effect の `err` で、その `status` を `app.http` が reducer へ振り向ける（`on-401` / `on-403` / `on-5xx`、[認証](./http.md#_6-3-認証)）とき、replay はその reducer を、effect 自身の `.err` reducer の後に、同じ `$1` と `$2` で、それがどのイベントで宣言されていても走らせ、その `err` は未処理のエラーにならない。走らせるのは 1 回で、その `.err` reducer の 1 つであれば、もう一度は走らせない。bootstrap が記録した `app.init` の結果も、その結果に宣言された reducer の後に、同じようにそれに届く（上記）。入口の reducer がそのような reducer である bootstrap は、それより前に記録されたそのような `err` のうち最後のものの上でそれを走らせたので、replay はそれをその reducer が走った結果とみなす — `.ok` / `.err` の入口 reducer に対してと同じである（上記）。これは reducer が自身の `app.http-` イベントで宣言されているときにも、別の effect の `.ok` や `.err` で宣言されているときにも成り立つ：それが走った結果はその effect のものではない。reducer がある effect の `.ok` や `.err` で宣言されていて、その種類の結果もそれより前に記録されているときは、どの `.ok` / `.err` の入口 reducer に対してもそうするとおり、その結果が優先する。記録されたログが reducer より前に両方を持つことはない。どちらも届いた時点で reducer を走らせるからであり、両方を持つのは手で編集したログだけである。その結果が決めるのは、replay が bootstrap をどちらの仕方で走らせるかだけである：それが `app.init` の emit のものなら、その reducer は bootstrap のどの reducer とも同じく、それに届く `app.init` の結果ごとに、`effect-end` の step の順に 1 回ずつ走り、そうでなければ replay は bootstrap をその reducer だけから、その結果を `$1` として渡して走らせる。どちらもそれより前に記録されていなければ、その reducer の結果は欠けており、replay はそれを、reducer がどのイベントで宣言されていても、`.ok` / `.err` の入口 reducer に対してと同じく報告する（上記）。
  - ログは、そのような reducer が、もうそれに届かない失敗の上で走ったことを示しうる：`out=` がもう `HttpError` で失敗しない effect の失敗や、すべての失敗をその status で振り向けていた古いランタイムがそれに渡した失敗である。replay はログではなくプログラムに従い、**その違いを見過ごさずに報告する**。`from-log` の mock が emit に答えた失敗のうち、プログラムがもうその reducer へ振り向けないものは、ログがその episode でその reducer を replay より多く走らせている限り報告され、episode のトレースはそれぞれについて `(recorded result of <effect> is no longer routed to <reducer>)` で終わる。入口の reducer がそのような reducer であり、いまそれに届く結果がそれより前に記録されていない bootstrap は、それより前に記録されたそのような失敗のうち最後のものの上でそれが走ったとみなされ — いまも届く失敗の上でと同じである（上記）— その episode のトレース行に同じ文言が付く。実行の最後に `results no longer routed:` の要約が、それぞれを `<episode-id>: <effect> to <reducer>` として `, ` で区切って挙げる。`entry results missing:` と同じく、終了コードは変えず、そのようなログの上の `episode-test` はそこで失敗する（[testing.md §8.6.2](./testing.md#_8-6-2-use-cases)）。
- **環境の読みはログから答える。環境からではない。** reducer 本体を走らせる前に、replay はその reducer の記録済み `env-reads`（[§10.5.1](#_10-5-1-structure-of-an-episode)）を据える。以後 `now` / `random()` / `<T>.fresh()` / `prefers-dark()` は、時計・乱数源・ID 生成器・OS の設定を読み直すのではなく、記録時に返したのと同じ値を返す。`EffectId` が ID 生成器から来る `emit` 式も、記録時に返した id を返す。したがって環境を読んだ reducer の episode を replay すると、記録された `slot-diffs` が毎回そのまま再現される。
  - 読みと記録済みの答えは **kind で** 対応付け、同じ kind の中では記録順に返す。あるビルトインの余分な読みが、別のビルトインの答えをずらすことはない。
  - 対応する答えが尽きた読み — 古いログ、あるいは記録時より多く読んだ本体 — は、replay を失敗させるのではなくライブの値にフォールバックする。その読みだけが replay に再現できないものなので、推測ではなく**報告される**：その step のトレース行に `(env: N read live)` が付き、実行の最後に `environment reads:` の要約が出る。同じ行が、replay 側の本体が使わなかった記録済みの答え（`N recorded unused`）と、ログが持っていた不正な要素（`N malformed`）も報告する。3 つとも無い step は何も言わない。
  - `value` が欠けている、あるいは `kind` が要求する型でない（`now` / `random` は数値、`fresh-id` / `effect-id` は文字列、`prefers-dark` は真偽値）要素は、本体に渡す前にスコープを開く時点で**棄却される**。不正な要素をそのまま消費すると `undefined` が返り、`now.show` は `"undefined"` を描画し算術は `NaN` になるが、理由を告げる throw は起きない。棄却された要素は `malformed` に数え、その読みはライブにフォールバックする。
  - 記録された `panic` step は `reducer` step と同じように replay される：`name` が入口の reducer を指し、`env-reads` が同じ手順で据えられるので、記録されたクラッシュは再びクラッシュする。
  - 記録済み `env-reads` と replay 中の reducer は**名前で**対応付ける：replay はログの step を辿るのではなく reducer を再実行して連鎖を導くため、reducer `foo` の n 回目の実行が、記録された n 個目の `foo` step の読みを取る。これは順序の仮定であって整合の保証ではない — replay は reducer の emit を宣言順に辿るが、記録側は `.ok` / `.err` step を effect の**完了順**に並べるので、宣言順と違う順で完了した 2 つの effect から同じ reducer に 2 回到達すると、記録された 2 つの読みの組は**入れ替わる**。この失敗は静かである：値は欠落ではなく交差するので、`live` の数には現れない。
- **10000 個の reducer を走らせても続いている effect の連鎖は止められ、それは実行の失敗になる。** mock された effect は emit された時点で結果を届けるので（上記）、`.ok` / `.err` reducer が mock の答える effect を emit し続ける連鎖 — `ok(…)` のもとで自身の effect を再び emit する `.ok` reducer — は終わらない。replay は 1 つの episode で入口の reducer を含めて最大 10000 個の reducer を走らせ、さらに走らせるものがあればそこで連鎖を止める：キューに残った reducer は走らず、slot は連鎖が止まった時点の値のままになる。それは終わった episode として見過ごさずに報告する。その episode のトレースは `(effect chain still running after 10000 reducers — stopped, "<reducer>" not run)` で終わって次に走るはずだった reducer を名指し、その episode は `N episode(s) replayed` に数えられ、終了コードは `1` になる。実行の最後には stderr に `chains cut:` の行が 1 行だけ出て、そのような episode をそれぞれ `<episode-id>: <そのメッセージ>` として挙げ、複数あれば `; ` でつなぐ。連鎖が止められた後、その episode のトレースが終わる前に `--until-step` が実行を止めたときも、この行を出して終了コードは `1` になる。replay はその後の episode へ進む。`mocks` を持つ `reducer-test` も同じ数で連鎖を止める（[testing.md §8.5](./testing.md#_8-5-effect-mock)）。
- **描画の panic は、replay されるのではなくログから報告される。** replay は reducer を走らせるだけで何も描画しないので、記録された `category` が `tile-render` の `panic` step は、境界が捕捉したかどうかにかかわらず再び起きることはない。その episode の trace は、それぞれについて 1 行、`(recorded render panic at <tile>, not replayed: <message>)`、`handled` の付いたものでは `(recorded render panic at <tile>, caught by an error-boundary, not replayed: <message>)` で終わる。`tile` の無い step は `location` で示す。これは `--until-step` が数える step ではなく、replay の panic でもないので `episode-test` の `no-panics` は成り立ち、終了コードも変えない。
- `panic` step（[§10.5.1](#_10-5-1-structure-of-an-episode)）は複数行のブロックとして出力される：見出しの `[panic:<category>] <message>  <location>` に、字下げした `.stack` の行が続き、さらに `cause` のリンクごとに `Caused by: <message>` の行と、そのリンク自身の字下げした stack が続く。replay は観測したすべての panic について `category` を導く（このフィールドを持たない古い episode ログでも、replay 中に reducer が再び throw した時点で category が付く）ので、CLI が通常見せるのはこの複数行の形である。整形関数は `{kind, message}` だけの最小の panic イベントも受け取り、1 行の `[panic] <message>` として出力する —— これが現れるのは、呼び出し側が通常の replay の経路の外で手書きしたイベントを `formatEvent` に渡したときだけである。
- `kumiki test` と同じく（[testing.md 出力](./testing.md#_8-7-1-output)）、`kumiki replay` はコンパイルの警告を自身の出力より先に stderr へ出力する。警告は出力も終了コードも変えない。
- 終了コードは、問題のない実行では `0`、いずれかの episode が panic した、未処理の effect のエラーを起こした、入口の reducer がないために replay されなかった、または effect の連鎖を 10000 個の reducer の後に止められたときは `1` である。トレースは、どれほど長くても、プロセスが終了する前にすべて書き出される。

---

## 10.6 SSR / Edge / Client 分割

### 10.6.1 SSR

- HTML 生成は **server-side** で初期 route の tile を 1 回描画
  - 初期 route とは、要求されたパスが**行き着く先**である：静的リダイレクト（[ルーティング §3.10](./routing.md#_3-10-redirects-static)）は、トップレベルのものも、マッチした親の `sub-routes` 内のものも、`renderToString` がルーティングモジュールを渡されたときは `mount` と同じ解決で先に処理され（行き先がさらにリダイレクトされるなら連鎖の終わりまでたどる）、行き着いたパスが描画される。ルーティングモジュールがなければ、パターンが書かれたとおりのパスであるリダイレクトだけが（やはり連鎖をたどって）適用されるので、パラメータ・ワイルドカード・`sub-routes` のリダイレクトは適用されない。描画中の tile が読む `route` も、スナップショットの `route` も、ブートストラップエピソードの `trigger.target`（[§10.5.1](#_10-5-1-structure-of-an-episode)）も、そのパスを指す。
  - 要求されたパスはクエリとハッシュを含んでよい（リクエストの URL をそのまま渡してよい）。サーバーがクライアントと同じ場所に行き着くよう、ブラウザの `location` がその URL を保持するのと同じ形で保持される：`/a/../b` は `/b` になり、空白や ASCII 以外の文字はパーセントエンコードされ（`/ja/概要` は `/ja/%E6%A6%82%E8%A6%81`）、`//foo` はそれ自体のパスのままである。[ベースパス](./routing.md#_3-3-5-base-path)の下では、ブラウザが求めたパス全体（ベースを含む）を渡し、描画されるのはベースの下のパスである。ベースの外のパスは別のアプリが応えるものなので、どのパスでも 1 つのページを表示するアプリを除いて、`renderToString` は throw する。そのうえで、クライアントのルーターがロケーションを読むのと同じ方法で分割される。各リダイレクトの宛先は、クライアントと同じく、そのリダイレクト元のパスに対して解決される（[ルーティング §3.10](./routing.md#_3-10-redirects-static)）。
  - ルートを持つアプリには、ルーティングモジュールを渡す：`renderToString(app, { route, routing })` とし、`routing` は `@kumikijs/runtime` から import する。パラメータ・ワイルドカード・`sub-routes` をマッチするのはこのモジュールである。なければマッチするのは書かれたとおりのパスのパターンだけで、`"/posts/:id"` に対する `/posts/42` のようなほかのパスは、not-found のページとして配信される。
- slot 初期値は `app.init` で emit した effect の結果を含めても良い（hydration 時に再実行しない）
- ページを配信する描画は、`app.init` の因果連鎖をまとめたブートストラップエピソード（`trigger.kind = "ssr.hydrate"`）の最後の段であり、その episode の内側で走って、episode は描画の後に commit される。何も panic しない描画は何も足さない。描画中に `error-boundary` が捕捉した panic は、そのそれぞれが連鎖の step の後に `panic` step（`category: "tile-render"`、`location` は fallback に渡されるもの、`handled: true` — [§10.5.1](#_10-5-1-structure-of-an-episode)）を足し、episode を `status: "panic"` にする。HTML に配信される fallback は、そのブートストラップエピソードの id を `episode-id` として持つ（[lifecycle.md §7.2.3](./lifecycle.md#_7-2-3-the-app-error-reducer)）。どの境界も捕捉しない描画 panic はここには記録されず、`renderToString` から throw として抜ける。
- **配信される HTML は、クライアントが塗るのと同じインラインスタイルを持つ**：tile の要素と、その kind 自身のレイアウト（`column` の flex 軸、`grid` のトラック）、および prop が対応付けるプロパティ（`gap` / `align` / `justify` / `pad` / `max-w` / `bg` / `radius` / `style`、テキスト tile では `color` / `size` / `weight` / `strike`）。これが無いと初期描画ではすべてのコンテナがブロックとして並び、hydration が終わった瞬間にページがリフローする — SSR が取り除くはずのレイアウトシフトそのものである。
  - ランタイムの既定値のうち `class` で変えられるもの（`card` の余白など、[スタイル §4.1](./style.md#_4-1-方針)）は、インラインではなく規則なので、`html` はそれを持つ `<style>` で始まる。その後ろに、配信する slot が指す theme の規則、つまり tile の見た目（[スタイル §4.2](./style.md#_4-2-design-tokens)）と `body` に塗るものが続く。大きなページの一部分で、mount に `styleHost` を渡すアプリは、その要素のセレクターを渡して `renderToString(app, {styleHost: "#shop"})` とする。そうすると `body` ではなくその要素に塗る。複数のアプリを配信するページでも、1 つを除くそれぞれに、配信先の要素を渡す。ページの見た目を持つのはそのうちの 1 つだからである（[§10.9.1](#_10-9-1-web-component-embedding-definekumikielement)）。クライアントは同じ規則を `<head>` の先頭に置いており、hydration は配信された DOM の残りと一緒にこの `<style>` を取り除く。自分の CSS をカスケードレイヤーに入れているページは、その前に `<style>@layer kumiki;</style>` を書く。そうすれば、配信された規則に対してもそのレイヤーが勝つ。`renderTileToString(node)` で tile を 1 つだけ描画する側が受け取るのは要素だけなので、その前の `<style>` は自分で書く。`renderStylesToString(app, {styleHost, nonce})` がそれを返す。
  - **レスポンシブ**値（`{base, sm, md, …}`）か `hidden` を持つ tile のスタイルも、変わり目の幅ごとの規則としてこの `<style>` に入る。サーバにはビューポートが無いので、どれを使うかはページを表示するブラウザが選ぶ（[スタイル §4.5](./style.md#_4-5-responsive)）。`renderTileToString` は tile だけを返し、規則の置き場所が無いので、どのブレークポイントにも達しない幅のスタイルになる。
  - **配信されない**のは、インライン宣言では運べないもの：`transition` と状態のブロック（`hover: {…}`、[スタイル §4.7](./style.md#_4-7-状態スタイル-hover-focus-etc)）、`motion` 層は注入された CSS に紐づき、hydration 時にクライアントが付ける。イベントハンドラ・フォーカス状態・解決済みの `icon` SVG も同様 — プレースホルダはレンダラが書くのと同じ要素・同じ属性だが、クライアントがパスを解決するまでは空でサイズも無いので、icon の到着は後続を動かす。
- **配信される要素ツリーはクライアントが組み立てるものと同じ**であり、外側の要素だけが一致するのではない：レンダラが自前の要素を入れ子にする tile は、同じ入れ子で配信される。初期描画のレイアウトを決めるのは要素ツリーであり（平坦なツリーは入れ子のツリーと違う並び方をする）、クローラが読むのもそれである。
  - `markdown` はレンダラがそのテキストを描くのと同じ要素（[標準ライブラリ §2.3.2.1](./stdlib.md#_2-3-2-1-markdown)）として配信される。生のソースを 1 つのテキストノードに入れるのではない。
  - `overlay` は 2 つめ以降の子を、レンダラが組むのと同じ絶対配置のレイヤーで包み、`align` で配置する。
  - **閉じた** `modal` / `drawer` / `popover` は、空文字列ではなく、レンダラがマウントするのと同じ「存在するが隠れた」ホスト（コンテンツ箱を包む `display: none`）として配信される。`modal` は `<dialog>` として配信され、クライアントがマウントした後にモーダルとして開く。サーフェスの開閉は両方の経路でスタイルの切り替えであり、閉じたサーフェスの中身はクローラから読める。（理由は hydration ではない：hydration はどちらの形を配信しても、配信された DOM を丸ごと置き換える — [§10.6.2](#_10-6-2-hydration)。）
  - `check` / `switch` / `radio` はコントロールを包む `<label>` として、`error` はメッセージが入る `<span>` として配信される。
- 配信された属性が持ち、マウント済み要素が持たないものがフォーム状態である。ただしプロパティが属性へ反映されない場合に限る：`value`（`<option>` と radio のものを除く）/ `checked` / `selected` はクライアントで DOM プロパティとして設定されマークアップには現れないため、配信されたページがそれらを運ぶ手段は属性しかない。`disabled` / `readonly` / `<details open>` は反映される（プロパティ代入が属性を書く）ので、両方の経路で属性として現れ、一致しなければならない。`<option>` と radio の `value` も反映される。どちらも両方の経路でその値のキーになるので、両者は一致しなければならない（[§10.3.8](#_10-3-8-value-matching-of-select)）。
- レスポンス bundle 構成：
  - HTML（初期 tile 描画結果）
  - 文書のタイトル：`renderToString` は `html` と並べて `title` を返す。描画した `page` の `title`、なければ `app.meta` の `title` であり、どちらもなければ `undefined` である。`html` と違ってただのテキストなので、サーバーは `&` と `<` をエスケープして自分のページの `<title>` に書く
  - JSON（下記の snapshot エンベロープ）
  - JS（signal graph + effect dispatcher）

snapshot エンベロープはバージョンを持ち、自身の形を自身で述べる：

```json
{
  "kumiki": 1,
  "route": "/posts/abc",
  "slots": { "<slot-name>": <value>, ... },
  "bootstrap": { /* Episode（§10.5.1）、trigger.kind = "ssr.hydrate" */ },
  "renderedAt": 1717900000000
}
```

- `kumiki` は snapshot のスキーマバージョン（現行は `1`）。別のバージョンを期待するランタイムのクライアントは、snapshot を破棄してフル CSR ブートにフォールバックしなければならない（MUST）。サーバーとクライアントのデプロイがずれても安全に保つためである。
- `slots` は、宣言に `volatile` 修飾子を持つ slot をすべて除く（[§1.4.1](./language.md#_1-4-1-構文) の修飾子表）：ランタイムは SSR の snapshot 化を永続化と同じシリアライズ境界として扱うので、`volatile` な slot が通信路に書かれることはない。
- `bootstrap` は `app.init` の因果連鎖をまとめたブートストラップエピソード（[§10.5.1](#_10-5-1-structure-of-an-episode)）、`route` は描画したパス、`renderedAt` は描画した時刻である。`bootstrap` の `slot-diffs` にも同じ `volatile` の除外が掛かり、さらに `bootstrap` は `deferred` の effect の `args` のほかに effect の入力も答えも持たない（`"withheld": true`、[§10.5.1.1](#_10-5-1-1-bootstrap-episode-ssr-hydration)）ので、reducer がそこから `volatile` な slot に移した値も通信路に書かれない。
- サーバがページに任せる effect（[§10.4.1](#_10-4-1-acceptance)）は、サーバが実行しないので step を記録しない。代わりに `bootstrap` が `steps` と並ぶ `deferred` に持つ：`{"effect": <名前>, "args": [<入力>]}`（`navigate-back()` のように入力なしで emit した effect では `args` は空）を、`app.init` の entry が emit したか、その結果を受けた reducer が emit したかによらず、連鎖が emit した順に並べたリストである。1 つも emit しなかった連鎖は `deferred` を持たず、ほかのエピソードが持つこともない。

### 10.6.2 Hydration

hydration の手順は、決まった順に同期で進む。クライアントがコールドに起動するのは、snapshot が別のバージョンのものであるとき（下記）だけである。手順のどれかが throw してもコールドな起動はしない：throw は、どのマウントとも同じく、`hydrate`（または `hydrate: true` を渡した `mount`）の呼び出し元に届く（[ライフサイクル §7.1.6](./lifecycle.md#_7-1-6-tile-mount-tile-unmount)）。ブートストラップエピソードを渡さずに拒否された hydration のように、snapshot を slot に反映するところまでの throw は、配信されたマークアップをそのまま残す。それより後、つまりブートストラップエピソードをエピソードロガーに取り込むところからの throw は、`app.start` が発火したかどうかによらず、アプリを dispose してターゲットを空にする。

- クライアント JS が起動
- 初期 slot snapshot を読み込んで signal graph に反映。反映するのはアプリが宣言した slot と同じ名前の entry だけで、ほかの entry は読み飛ばす：このバージョンのアプリが宣言していない名前（別のバージョンを動かすサーバーが送ったものなど）も、`toString`・`constructor`・`__proto__` のようにどのオブジェクトも継承している名前も同じである。アプリがそうした名前で宣言した slot は、ほかの slot と同じく entry を受け取る。`volatile` な slot は宣言した既定値のままである：サーバーはそれを書かず、このバージョンのアプリが `volatile` と宣言した slot と同じ名前の entry（その slot を `volatile` と宣言しないバージョンを動かすサーバーが送ったものなど）も読み飛ばす
  - snapshot の `kumiki` が `1` でなければ、snapshot を捨ててコールドな CSR 起動を行う。その最初の描画は、hydration を締めくくる描画と同じく配信された DOM を置き換えるので、クライアントの木が配信された木と並ぶことはない。`hydrate` はこれを `served: true` を渡した `mount` として行う。snapshot なしで配信したマークアップの上でコールドに起動するホストも同じようにする。
- スクリプトが届くまでに、配信されたコントロールに訪問者が入力したものを控える。配信されたマークアップ自体には handler を付けない。hydration を締めくくる描画が置き換えるからである。したがって、それまでに配信されたボタンを押しても何も実行されない
- `app.init` は再実行しない。その結果は snapshot がすでに持っているからである。例外はサーバがページに任せた effect（[§10.4.1](#_10-4-1-acceptance)）で、サーバは 1 つも実行していない：マウントが `app.init` を dispatch する位置、つまり `app.start` の直前に、クライアントは `bootstrap.deferred` の各 entry を、サーバが計算した引数のまま順に dispatch する。`http.cancel` の entry は、マウント後と同じく、名指した effect を終わらせる。サーバが任せることのない effect を名指す entry は、その名前を挙げたコンソール警告を出して読み飛ばす。したがって `toast` は開き、`log` は出力され、`navigate` は、マウントしたページを開いたルートから動かすのと同じように、ページをサーバが描画したルートから動かす。それぞれの結果は、その effect 自身の `.ok` / `.err` reducer に届く。パスだけで決まるリダイレクトは静的リダイレクト（[ルーティング §3.10](./routing.md#_3-10-redirects-static)）で書くほうがよい。サーバは描画の前にそれをたどる
- `app.start` reducer を発火（注意：SSR 中は実行しない、hydration 後のみ）
- 現在のルートがマッチするすべてのパターン（[ルーティング §3.4](./routing.md#_3-4-ルートライフサイクル)）の `route.enter` を、CSR 起動と同じく `app.start` の後に発火する。ただし、deferred の `navigate` か `app.start` の reducer が emit した `navigate` がすでにルートに入っていれば発火しない
- したがってクライアントで観測される順序は `app.episodes() = [bootstrap, app.start のエピソード, route.enter のエピソード..., ユーザー操作のエピソード...]` である。`route.enter` のエピソードは連鎖が走らせる reducer ごとに 1 つで、親のものが先に来る。deferred の effect が dispatch されるときに走らせる reducer のエピソードは、bootstrap と `app.start` のエピソードの間に開く：`navigate` の `route.leave` と `route.enter` の reducer（このとき初期ルートの `route.enter` のエピソードは後に続かない）と、capability の拒否を知らされた `app.error` の reducer である。hydration の境界でエピソードの連続性は保たれる — `ssr.hydrate` と `app.start` の間に空白は無く、init の effect が重複することもない。deferred の effect の結果で走る reducer は、マウントの後と同じく、結果が届いたときに自分のエピソードを開く
- hydration を締めくくる描画が配信された DOM を置き換える。この描画を囲んで開いている episode は無い。ブートストラップエピソードが同じ `location` と `message` の step を持つ panic について、それが組み直す `error-boundary` の fallback は、HTML に配信された fallback と同じくブートストラップエピソードの id を `episode-id` として持ち（[§10.6.1](#_10-6-1-ssr)）、step を記録しない：ブートストラップエピソードはすでに commit されており、サーバーが記録した step を持っている。したがって hydration 後のページは、サーバーが配信したのと同じ fallback を表示する。それ以外の panic の fallback（deferred の `navigate` が移った先のルートでのものや、`app.start` の reducer が書き込んだ slot によるものなど）は、マウントを締めくくる描画と同じくエピソードを名指さず、`episode-id` は `None` である。それ以降の描画は、境界が捕捉した panic をマウントと同じように記録する（[§10.5.1](#_10-5-1-structure-of-an-episode)）。
- スクリプトが動く前に訪問者が入力したものは残る。hydration でも、配信されたマークアップの上でのコールドな起動でも同じである。入力とみなすのは、配信されたときの表示と変わっているコントロールで、訪問者が打ったか選んだか、ブラウザが自動で埋めたかは問わない。アプリが起動し終えると、それに代わったコントロールが同じテキスト・状態・選択・ファイルを受け取り、そのとき入力されたのと同じ `input` と `change` のイベントを受ける：
  - `bind=` を持つコントロールは、打たれた値と同じくslot の型に照らしたうえで、入力を slot に書く。コントロールの `ui.input` / `ui.change` の reducer も実行される。その episode は上のものの後に続き、入力は `app.start` の reducer が slot に書いた値に優先する。すでに入力と同じものを表示しているコントロールには、何も送らない
  - フォーカスとキャレットは元の位置に留まる。訪問者がまだ入力中のフィールドには、そこを離れるとき、Enter を押したとき、またはそのフォームを送信するときに `change` が届く
  - 代わったコントロールとは、種類・`id`・`bind` が同じもので、`radio` では `value` も、`bind` がなければ `group` も同じものである。同じものが複数あれば順番で見分ける。アプリの起動で別のパスに移った、その数が変わった、コントロールが無効か読み取り専用になった、`select` からその選択肢がなくなった、のいずれかなら入力は捨てる
  - 入力はページでの順に 1 つずつ、前の入力がページを変えた後で渡す。その間に移動した行への入力は、行の移動先に渡す。なくなった行への入力と、配信されたページから別のページに移った後の入力は捨てる
- スクリプトが動くまでの間のために、サーバは配信するコントロールに、mount が付けない属性を付ける：
  - `autocomplete="off"`。`name` がなく、`auto-complete` を指定していないコントロールに付ける。ブラウザは、ページに戻ったときや再読み込みしたときに、そのようなコントロールが持っていた値を、同じ種類の中での位置によって復元する。リストがその間に変わっていれば、それは別の行の値である。Safari は `textarea` と `select` をそれでも復元するので、ページにそれらが複数あるとき、訪問者がページに戻ってきた場合の入力は捨てる
  - `name`。`bind` があって `group` のない `radio` に付ける。1 つを選ぶと、同じ `bind` のほかの `radio` の選択が外れる
  - `data-kumiki-text`。`editable` に付ける。配信したときのテキストで、これと違うことで入力を見分ける
- 自動マウントするバンドル（`kumiki build` の `app.js`、または `exportApp` なしの `compile`）は、ルータを読むのと同じシームで hydration する：`globalThis.__kumikiMount`（[ルーティング §3.3.4](./routing.md#_3-3-4-ルータソース-history-と-memory)）をマウントオプションに展開する。したがって `renderToString` の `html` を `#root` の中に配信するページは、バンドルを読み込む前に次を設定すれば hydration できる：

  ```js
  globalThis.__kumikiMount = {
    hydrate: true,
    ssrSnapshot: snapshot.slots,
    bootstrapEpisode: snapshot.bootstrap,
  };
  ```

  `snapshot` は `renderToString` が返す snapshot エンベロープ（[§10.6.1](#_10-6-1-ssr)）である。このとき snapshot のバージョン検査はページが行う：`kumiki` フィールドが `1` でない snapshot に対しては 3 つとも設定せず、`#root` を空で配信し、バンドルはコールドブートする。`bootstrapEpisode` のない `hydrate: true` は拒否される：マウントは何かを始める前に例外を投げ、何にもフォールバックしない。モジュールとして import したアプリ（`exportApp`、Vite プラグイン）は `@kumikijs/runtime` の `hydrate(app, target, rendered)` で hydration し、こちらはバージョン検査を自ら行う。`kumiki build --module` のモジュールは、同じことをする `hydrate` を自ら export する。

  snapshot はデータであり、slot はユーザーが書いたものを持つことがある。JSON のブロックとしても、上の代入としても、`<script>` 要素に書き込むページは、JSON の中の `<` をすべて `\u003c` と書く。読み戻せば同じテキストになる。そのまま書くと、slot の中の `</script>` がそこで要素を閉じ、ブラウザは続きを実行する：

  ```js
  const state = JSON.stringify(snapshot).replaceAll("<", "\\u003c");
  ```

### 10.6.3 Edge

Cloudflare Workers / Vercel Edge 等での SSR：

- effect dispatcher の一部（`http.*`, `storage.kv.*`）を edge 側で実行
- 残りはクライアントに deferred
- bundle サイズ予算：runtime 30KB + app code（ターゲット）

---

## 10.7 開発サーバ {#_10-7-development-server}

```bash
kumiki dev app.kumiki                          # 開発サーバ起動
kumiki dev app.kumiki --port 5173
kumiki dev app.kumiki --episode-log ./eps.log
kumiki dev app.kumiki --strict-a11y
kumiki dev app.kumiki --base /my-app/          # オリジンの下のパスでアプリを配信
```

サーバはどのパスのページ読み込みにもアプリを返すので、再読み込みしても表示中のルートに留まる。`--base` を付けると、同じ `--base` でのビルドと同じく、アプリとそのモジュールとパネルを[ベースパス](./routing.md#_3-3-5-base-path)の下で配信する。

機能：

- ホットリロード（コード変更時、slot は維持）。ホットアップデートは実行中のアプリを dispose してから新しいコードを mount する。新しいコードがなお宣言している修飾子なしの slot はそれまでの値を保ち、新しいコードが加えた slot は初期値から始まり、宣言しなくなった slot は捨てられる。それ以外——`transient` と `volatile` の slot、新しいコードが型を変えた slot、新しいコードの refinement が拒む保持値、`app.init` と `app.start` が書く値——は [ホットリロード時の状態](./lifecycle.md#_7-9-ホットリロード時の状態) による。dispose は何を throw してもアプリをアンマウントする（[§10.4.7](#_10-4-7-dispose)）ので、dispose が throw しても新しいコードは mount される。そのとき error overlay は各ステップが throw したものを、それを throw したステップの下に表示する（`disposing the old app threw: …`、`mounting the new app threw: …`）。overlay はその位置として、各 throw がどこから来たかを表示する：throw が保持する各エラー（`AggregateError` は複数を保持する）について、panic の位置、stack、各 cause とその stack。この overlay は、閉じられるか、後のホットアップデートが mount するまで表示され続ける：新しいコードが commit する episode では、panic の overlay と違って閉じない。各 throw はエラーそのものとともにコンソールにも出力される
- error overlay（何も処理しなかった panic の詳細表示：最後に commit した episode の `panic` step のうち `handled: true` を持たない最初のもの —— [§10.5.1](#_10-5-1-structure-of-an-episode) —— を、その episode の step 列のどこにあっても表示する。`error-boundary` が捕捉した panic では overlay は開かず、timeline がその step を処理済みとして示す）
- episode timeline panel（最近の episode を trigger が始まった順に視覚化する。logger の `onCommit` —— [§10.5.2](#_10-5-2-episode-store) —— から各 episode の commit ごとに更新されるので、それより前に始まった episode がまだ待っている間でも、episode は commit した時点で表示され、overlay は最後に commit した episode に従う）
- inspector（slot 値、tile ツリー、依存グラフ）

開発サーバは Vite プラグイン（§10.8.1）でコンパイルし、`@kumikijs/runtime` の解決はプラグインに任せる。dev クライアント（アプリとパネルをマウントするページのスクリプト）もコンパイル済みアプリもプラグインを通してランタイムを import するので、ページが動かすコピーは 1 つ — `.kumiki` ファイルのディレクトリからパッケージを解決でき、それが古いリリースのものでなければ（§10.8.1）プロジェクト自身のもの、そうでなければプラグイン自身の依存。開発サーバは Vite の依存の事前バンドルにランタイムについて何も加えないので、Vite はプラグインを使う任意のプロジェクトと同じようにそれを扱う：プロジェクト自身のコピーは、`node_modules` にインストールされていれば事前バンドルされ、リンクされている（ワークスペースのパッケージ）ならソースのまま配信される。プラグイン自身のコピーはモジュールごとにそのまま配信される。

`.kumiki` ファイルと同じディレクトリの Vite 設定（`vite.config.ts`）は、開発サーバにも適用される。ただし `root`・`base`・`server.port` はコマンドが決める。その設定に、プロジェクトがふつうそうしているようにプラグインがあっても、アプリのコンパイルは 1 回で、そのプラグインのオプションと `kumiki dev` のオプションの両方に従う（[§10.8.1](#_10-8-1-vite-plugin-kumikijs-vite)）：`types` や `strictIcons` は `vite` で動かすときと同じく効き、`bundle` は効かず、アプリのベースパスは `--base` のものになる。

---

## 10.8 ビルド {#_10-8-build}

```bash
kumiki build app.kumiki ./out                  # アプリを ./out に書き出す
kumiki build app.kumiki ./out --minify         # app.js を minify し、runtime/ をアプリが使う分に削る
kumiki build app.kumiki ./out --bundle         # アプリとランタイムを1ファイルに結合
kumiki build app.kumiki ./out --base /my-app/  # オリジンの下のパスでアプリを配信
kumiki build app.kumiki ./out --module         # 別のページがマウントするモジュールを書き出す（§10.8.2）
```

1 つ目の引数は `.kumiki` ファイルか[プログラムのディレクトリ](./language.md#_1-1-2-the-files-of-a-program)、2 つ目は書き出し先のディレクトリで、なければ作られる。ビルドが書き出すのは次のとおり：

```
out/
├── index.html
├── app.js                 ← アプリ。ページの #root に自分をマウントする
└── runtime/               ← アプリが import するランタイムモジュール
    ├── core.js
    ├── stdlib.js
    └── …
```

`--bundle` では `app.js` がランタイムも持ち、`runtime/` はない：

```
out/
├── index.html
└── app.js
```

ファイル名はビルドごとに変わらないので、キャッシュはどのファイルも、使う前に毎回確かめ直す必要がある。`app.js` はアプリとともに変わる。`runtime/` のファイルは Kumiki のバージョンとともに変わり、`--minify` ではアプリがその中の何に届くかによっても変わる：そのどちらかのあとも古いものを使い続けると、新しい `app.js` がそこから import するものが欠けていることがあり、ページは白紙のままになる。ディレクトリにすでにあり、ビルドが新しい内容を持たないファイルは、そのまま残る。エラーのあるプログラムは何も書き出さない：診断は stderr に出て、終了コードは `1` になる。

`--base` はアプリの[ベースパス](./routing.md#_3-3-5-base-path)である：ページは
そこから `app.js` を読み込み、アプリのルートとリンクはその下になる。オリジンの
パスを受け取り、両端のスラッシュは省いてよい。既定は `/` である。

ファイルはどれも静的なので、どの Web サーバでも配信できる。`index.html` は `app.js` をベースパスから読み込むので、このディレクトリはそのパスで配信する。`--base` を渡さなければ、それはオリジンのルートである。ディスクから直接開くページではない：ブラウザは `file:` の URL からモジュールを読み込まない。ルートを持つアプリのサーバは、ベースの下でファイルのないパスに `index.html` を返す。訪問者がそのルートを直接開いたり再読み込みしたりできるのは、それによる。

`--minify` は、生成モジュールとそれが import するランタイムモジュールをリンクし、
それぞれを既定のビルドと同じ名前の独立したファイルとして書き出す。`app.js` は
minify され、`runtime/` の各モジュールは minify されたうえで、アプリがそのモジュー
ルから使う分だけに削られる。サンプルアプリでは、同じファイルを丸ごとコピーした場合
に比べて圧縮後のペイロードが 5〜37% 減り、ランタイムを使う量が少ないアプリほど大き
く減る。`runtime/` の各ファイルの中身は、アプリがそのファイルの中の何に — 直接、
または別のモジュールを通じて — 届くかだけで決まる。だから新しいものに何も届かない
編集ではどのファイルも 1 バイトも変わらず、再訪者は `app.js` だけを取り直せばよ
い。それまで呼んでいなかった stdlib のメンバーなど、新しいものに届く編集では、届い
た先を持つファイルが変わる — そのメンバーの `stdlib.js` と、メンバーが `core.js`
の中を呼ぶならそれも。どちらの場合もファイル名は変わらないので、`runtime/` を immutable として配信して
はならない：キャッシュは `app.js` と同じく、そのファイルも毎回確かめ直す。

`--bundle` は同じモジュール群を 1 つの minify 済み `app.js` にリンクし、`runtime/`
を出力しない。`--minify` に含めず独立したフラグにしてあるのは、2 つが逆方向を最適
化するからである。モジュール構成は `runtime/core.js` に、アプリのほとんどの編集を
越えて中身が変わらない URL を与える。バンドルは初回訪問者にリクエスト 1 回と、ペイ
ロード全体に対する圧縮ストリーム 1 本を与える — gzip も brotli も辞書をレスポンスご
とに構築するので、小さなモジュール 20 個は同じバイト列を結合したものより明確に圧縮
率が悪い — さらに、モジュール境界が残す名前を短くする。サンプルアプリでは、圧縮後
のペイロードが `--minify` より 14〜20% 減る。

どちらの構成も、ランタイムのうちアプリが使う部分だけを出荷する。描画する tile のほ
かに、ルーターはルーティングするか自分がどこにいるかを読むアプリにだけ
（[ルーティング §3.1.3](./routing.md#_3-1-3-404-is-reserved)）、effect の dispatcher は reducer か
`init` が emit するアプリにだけ、アニメーションは tile が `motion` か `transition`
を持つアプリにだけ、ページ自身のイベントのリスナーは `app.visible` などのイベント
に反応する reducer を持つアプリにだけ、画面上の tile の追跡は `tile.mount` か
`tile.unmount` に反応する reducer を持つアプリにだけ、`route.enter` / `route.leave` /
`route.error` の reducer を走らせる部分はそのいずれかを持つアプリにだけ含まれる。

既定にしていない理由は `--minify` と同じである — これは minify を含意し、読める
`app.js` こそデバッグループ（§10.5）がスタックトレースを読み取る対象だからである。
取り除かれる `runtime/` の構成はキャッシュ上の関心事にすぎず、他に読み手はいない。

`--minify` はオプトインであり、読める出力が既定であることには理由がある — 生成モ
ジュールはスタックトレースが指す先そのものなので、求められてもいないのに minify す
るビルドはデバッグループ（§10.5）から最も直接的な証拠を奪う。既定のビルドが併せて
コピーするランタイムモジュールはどちらの場合も minify 済みで — ランタイム自身のビ
ルドがそう出力している — かつ丸ごとである。つまり、それを import するどのアプリに
も同じファイルが入る。

**未実装。** ほかのターゲット向けのビルド（`--target=ssr`・`edge`・`static`）と bundle 分析（`--analyze`）は計画である。`kumiki build` にそのオプションはなく、渡すと拒否される。サーバで描画したアプリは、代わりに API で配信する：Vite プラグインか `--module`（どちらも後述）でモジュールにコンパイルし、リクエストごとに [`renderToString`](#_10-6-1-ssr) で描画し、ページで [hydration](#_10-6-2-hydration) する。静的サイトは、同じ描画をパスごとに前もって 1 回ずつ行えばよい：

```js
import { renderToString, routing } from "@kumikijs/runtime";
import { createApp } from "./app.kumiki"; // `kumiki build --module` なら "./out/app.js"

const { html, snapshot } = await renderToString(createApp(), { route: "/posts/42", routing });
```

どの描画にも、`createApp()` で作った専用のアプリを渡す。モジュールの default export は slot を 1 組だけ持つ 1 つのアプリなので、`app.init` の effect を待つ間に 2 つのリクエストが重なるときのように、その描画が 2 つ重なると、互いの slot と `route` が相手のページに書き込まれる。ルートを持つアプリには `routing` も要る（[§10.6.1](#_10-6-1-ssr)）。

### 10.8.1 Vite プラグイン（`@kumikijs/vite`） {#_10-8-1-vite-plugin-kumikijs-vite}

**ビルド統合のエコシステム接点**：Vite がビルドするプロジェクト（Astro や SvelteKit のプロジェクトもそうである）に Kumiki を持ち込み、`.kumiki` ファイルを通常のモジュールと同じように `import` する。Next.js のように別のツールがビルドするプロジェクトは、`kumiki build --module` が書き出すモジュールを import する（[§10.8.2](#_10-8-2-a-module-for-another-page-module)）。各ソースは、コンパイル済み `AppShape` を **default export する ESM モジュール**にコンパイルされる（codegen の `exportApp` 経由。自動 mount はしない — mount の責務は import 側にあり、`mount` または `defineKumikiElement` を使う）。

```ts
// vite.config.ts
import { kumiki } from "@kumikijs/vite";
export default { plugins: [kumiki()] };
```

```ts
import App from "./app.kumiki";
import { mount } from "@kumikijs/runtime";
mount(App, document.getElementById("root"));
```

モジュールは `createApp()` ファクトリも export する（`import App, { createApp } from "./app.kumiki"`）。独立したインスタンスを複数立ち上げるためのもので、`createApp()` はそれぞれ自前の状態を持つ `AppShape` を返す。

- **ページに載るのは、アプリが使うランタイムだけ** — コンパイル済みモジュールは、アプリが使うものだけを `@kumikijs/runtime/parts` と `@kumikijs/runtime/stdlib` から import し、`AppShape` はそれを `runtime` として持つ。中身は、コア、アプリにあるタイルのレンダラ、ルーティングするならルータ、emit する effect である。`mount`・`hydrate`・`defineKumikiElement` は、アプリが持つランタイムでアプリを起動するので、上のページのビルドに載る部品は `kumiki build` が載せるものと同じになる。`.kumiki` を複数 import するページには、それぞれが使う部品が載る。
  - **ホストが `mount` に渡すものは、その部品に加わる**：`tiles` と `tilePatchers` は種類ごとにアプリのものへ上書きし、`routing` はアプリのものと置き換わり、`builtins` はアプリのものの後に入る。ホストのレンダラが、アプリ自身にはない組み込みタイルを描画するなら、`@kumikijs/runtime` が export するファミリからそれも渡す：`tiles: { ...collectionTiles, chart }`。渡さなければ、レンダラのないタイルとして報告される。
  - **ホストのレンダラは、描画するタイルに要るほかの部品も渡す**：`@kumikijs/runtime/parts` から import し、同じ名前のオプションにする：`mount(App, el, { startAutoFocus, tiles })`。アプリが持つのは、自身のソースが使う部品だけだからである。`auto-focus` を付けたコントロールには `startAutoFocus`、ユーザーがいる間に描画が動かしたり作り直したりするコントロールには `keepFocus`（[§10.3.9](#_10-3-9-focus-復元)）、`motion` か `transition` を付けたタイルには `motion`、`:hover` などの状態ブロックを付けたタイルには `applyStateStyles`、ブレークポイントごとの値か `hidden` を付けたタイルには `breakpointStyles`、`link` には `createNavigation` と `routing`、配信されるページのコントロールには `keepEntries`（[§10.6.2](#_10-6-2-hydration)）が要る。部品のない prop は効果を持たず、そのことと渡すべき部品の名前が、部品ごとに 1 回 `console.error` に出る。描画がコントロールを動かすか作り直してフォーカスが失われたときも同じである。ルータのないリンクはブラウザに任され、ブラウザがリンク先のページを読み込む。これは `console.warn` に出る。
  - **`runtime` を持たない `AppShape`**（手で書いたもの、別の方法でコンパイルしたもの）にはすべての部品が要り、`mount` がそれを渡す。ただし、プラグインを使ってビルドしたページは別である。プラグインは `__KUMIKI_FULL_RUNTIME__` を `false` と定義してその部品をページから外すので、`mount` はこの定義の名前を挙げて例外を投げる。そのようなアプリを mount するプロジェクトは、Vite の設定に `define: { __KUMIKI_FULL_RUNTIME__: true }` と書いて部品を残す。
- **ランタイムは共有され、複製されない** — `@kumikijs/runtime` の各エントリポイントはモジュールを共有しているので、ページとコンパイル済みモジュールが import するものを、バンドラは 1 つだけ載せる。`bundle: true` は代わりにランタイム全体をモジュールへインライン展開する — 単体で完結させたいモジュール向け。そのアプリは `runtime` を持たず、プラグインも何も定義しない。上の `mount` のように、ほかにランタイムを import するものがあれば、全体の 2 つ目のコピーが載る（`.kumiki` を 1 つ import するごとにさらに 1 コピー）。コピー同士はランタイムのモジュールレベル状態を共有しない。プラグインは、プロジェクト側で解決できるならそちらを、できなければ自身の依存を解決するので、`@kumikijs/vite` だけを入れたプロジェクトでもビルドは通り、いずれの場合もコピーは 1 つ。プロジェクトの `@kumikijs/runtime` が、アプリの import するエントリポイントを持たない古いリリースのものであれば、ページ全体にもサーバ用ビルドにもプラグイン自身のコピーを使い、更新を促す警告を出す。ライブラリのビルドのように `external: ["@kumikijs/runtime"]` でランタイムを外に残すと、コンパイル済みモジュールが import するエントリポイントも一緒に外に残るので、ライブラリを使うページのコピーは 1 つになる。
- **オプション** — `bundle`（デフォルト `false`、上記）。`types`（デフォルト `false`：下に述べる `KumikiSlots` / `KumikiProviders` ヘルパを持つ兄弟ファイル `<name>.kumiki.gen.ts` を出力する。内容が変わったときだけ書き込む — プログラム自身の `Slots` / `Providers` 型と衝突しないよう接頭辞を付けている）。`slotTypeKeys`（デフォルト `false`：コンパイルされた各 slot に、ホットアップデートが比べる型のキー `typeKey` を持たせる — [ホットリロード時の状態](./lifecycle.md#_7-9-ホットリロード時の状態)。`kumiki dev` がこれを有効にし、ほかにこのキーを読むものはない）。
- **`types` のヘルパ** — `KumikiProviders` は、アプリが登録した各ケイパビリティの [provider](./stdlib.md#_2-5-standard-capabilities) を、それに結び付いた effect から型付けして持つ。provider は、effect の入力か、その `map-request` が作るリクエストと、それを中断する `signal` を受け取る。返すのは `{kind: "ok", value}` か `{kind: "err", value}` で、`value` は effect の `out=Result(T, E)` のそれぞれの側である。`Result` でない `out=` は `ok` の値で、`err` の値の型は決めない。複数の effect が 1 つのケイパビリティを共有するなら、その provider はどの effect のものも受け取り、返す。`mount`・`hydrate`・`renderToString`・`defineKumikiElement` は、この型の値を `providers` として受け取る：

  ```ts
  import App from "./shop.kumiki";
  import type { KumikiProviders } from "./shop.kumiki.gen";

  // effect charge cap=payments.charge in={amount: Int} out=Result({id: Text}, {message: Text})
  const providers: KumikiProviders = {
    "payments.charge": async ({ amount }, _caps, signal) => {
      const answer = await fetch("/charge", { method: "POST", body: String(amount), signal });
      if (!answer.ok) return { kind: "err", value: { message: answer.statusText } };
      return { kind: "ok", value: { id: await answer.text() } };
    },
  };
  mount(App, document.getElementById("root"), { providers });
  ```
- **1 つの設定に複数のプラグインがあっても、アプリのコンパイルは 1 回** — `kumiki()` は 2 つ以上あってよい。すでに使っているプロジェクトにプリセットが加えた場合や、プロジェクトの `vite.config.ts` と並べて `kumiki dev` を動かした場合がそれである。最後のものがすべてのアプリを、全員のオプションでコンパイルする：同じオプションを 2 つが指定していれば後のものを採り（`undefined` は指定に数えない）、ランタイムのインライン展開は全員が `bundle: true` のときだけ行う。dev サーバでの `apply: "build"` のように Vite が適用しないプラグインは数に入らない。古い `@kumikijs/vite` のプラグインは、オプションを共有せず、アプリを他のプラグインに任せることもしない。その場合は最後のものが各アプリをソースからコンパイルし直して古い側の結果を置き換え、古い側がコンパイルできないファイルは失敗することを警告する。古いものが最後にある設定は、更新を促すメッセージを出して拒否する。
- **ベースパスは Vite のものを使う** — プロジェクトの `base` は、ページでも dev サーバでもサーバ用ビルドでも、そのままアプリの[ベースパス](./routing.md#_3-3-5-base-path)になるので、`mount(App, el)` にそのためのオプションは要らない。ルートはその下のパスとして書く：`base` を `app.routes` に書き込んでいたプロジェクトは、それを取り除く。`/static/` のように `base` がアセットの場所だけを言い、ページは元の場所のままであるプロジェクトは、ページのベースをプラグインに渡す：`kumiki({ base: "/" })`。CDN のような完全な URL の `base` は常にその種のものなので、アプリはルートにある。
- **複数ファイルのプログラムはディレクトリで import する** — `app.kumiki` が[プログラムのディレクトリ](./language.md#_1-1-2-the-files-of-a-program)なら、`import App from "./app.kumiki"` は、その中のすべての `.kumiki` ファイルからコンパイルした 1 つのモジュールになる。import の書き方はファイルのときと同じで、相対パス、プロジェクトのルートからのパス、エイリアス、パッケージの中のパス（`import App from "pkg/app.kumiki"`）のどれでもよい。パッケージに `exports` があれば、それに従って読む。書いたものは `.kumiki` で終わっていなければならない。同梱のアンビエント型もそれを前提にしている。`exports` がプログラムのディレクトリに別の名前を付けていても、その名前では import できない。dev サーバと `vite build --watch` は、ファイルが変わったとき・増えたとき・消えたときにコンパイルし直す。失敗の位置はそれが起きたファイルを指し、メッセージもそのファイル名を含む。`types` のヘルパはディレクトリの隣に書かれる。
- **capability** — `kumiki.caps.json` は CLI と同じ規則で自動解決される：ソースファイルのディレクトリ、またはプログラムのディレクトリから、最も近い `package.json` を持つディレクトリまで遡る。Vite の `root` では区切らない — `kumiki dev` は静的な `import App` を解決するために `.kumiki` ファイル自身のディレクトリを root にするため、`kumiki check` が読むマニフェストと dev サーバが読むマニフェストが食い違ってしまう。[カスタム capability の登録](./stdlib.md#_2-5-standard-capabilities) を参照。
- **Vite 自身のクエリは Vite に任せる** — `import src from "./app.kumiki?raw"` はファイルのテキスト、`"./app.kumiki?url"` はその URL で、プラグインが無いときと同じになる。アプリの隣にそのソースを表示するページも作れる。プラグインは `.kumiki` の id を、クエリに Vite の `raw` / `url` / `worker` / `sharedworker` フラグのいずれかを Vite と同じ形（値を持たないキー）で含まない限りコンパイルする。それ以外のクエリ（dev サーバの `?import`、キャッシュ破棄の `?t=`、worker エントリの `?worker_file`、Vite が意味を与えない `?raw=1` や単独の `?inline`）は引き続きコンパイル済みモジュールを指す。worker のエントリは `worker.plugins` でバンドルされるので、`?worker` を使うならそこにも `kumiki()` を並べる。
- **デコードできないパスも dev / preview サーバでアプリを読み込む** — シングルページアプリ（Vite の `appType: "spa"`、デフォルト）では、`/items/100%` のように URL としてデコードできないパスを開いたり再読み込みしたりしても、ほかのページ読み込みと同じく `index.html` が返る。したがってルータは、SPA フォールバックを設定した本番ホストが返すのと同じルートを描画する。Vite の HTML フォールバックはそのようなパスをデコードできず、書き換えずに素通しするため Vite は 404 を返す（Vite 7.1.8 より前ではそのようなパスのデコードが例外を投げ、Vite は 500 を返す）。プラグインはそのページ読み込みだけをエントリへ書き換え、それ以外のリクエストと、マルチページ・カスタムのアプリは Vite に任せる。
- **失敗は位置を持つ** — 型エラーもパースエラーも字句エラーも、ファイル・行・列を持つ診断として Vite のオーバレイに届くので、該当行へ飛べる。
- **import に型を付ける** — 同梱の ambient 型を 1 度参照すれば `import App from "./x.kumiki"` は `AppShape` として型付けされる：

  ```ts
  /// <reference types="@kumikijs/vite/client" />
  ```

検証：`packages/vite/test/plugin.test.ts`（コンパイル）、`runtime-parts.test.ts`（実際の `vite build` に載る部品）、`runtime-dedupe.test.ts`（そこでランタイムが 1 つ）、`several-plugins.test.ts`（1 つの設定に複数のプラグイン）、`diagnostics.test.ts`（位置付き失敗・マニフェスト探索）、`query-imports.test.ts`（各 import 形式を `vite build` と dev サーバで）、`spa-fallback.test.ts`（デコードできないパスのページ読み込みを dev / preview サーバで）、`program-directory.test.ts`（複数ファイルのプログラム）。アプリが持つランタイムの `mount` での扱いと、ホストがそれに加えるものは `packages/runtime/test/app-runtime.test.ts`、dev サーバでもランタイムが 1 つであることは `packages/tests/src/installed-packages.test.ts`、どの例も `kumiki build` と同じページになることは `packages/tests/src/` の `built-examples-<n>.test.ts`。型ヘルパ生成器（`generateDts`）は `packages/compiler/test/dts.test.ts` と `dts-compiles.test.ts`。

### 10.8.2 別のページのためのモジュール（`--module`） {#_10-8-2-a-module-for-another-page-module}

```bash
kumiki build counter.kumiki ./generated/counter --module
```

`--module` は、アプリを ES モジュールとして書き出す。別のプロジェクトのページがそれを import し、そのページを何がビルドしていても、何もビルドしていなくてもよい。`index.html` は書き出さず、モジュールを import しても何もマウントされない：

```
generated/counter/
├── app.js                 ← モジュール
├── app.d.ts               ← その型
├── package.json           ← { "type": "module" }
└── runtime/               ← アプリが import するランタイムモジュール
```

```js
import { createApp, mount } from "./generated/counter/app.js";

const { dispose } = mount(createApp(), document.querySelector("#counter"), { router: "memory" });
```

| export | 内容 |
|---|---|
| `createApp()` | 自分の状態を持つアプリを作る |
| `default` | 1 つのアプリ。モジュールを import するすべてのコードが共有する |
| `mount`、`hydrate`、`defineKumikiElement` | `@kumikijs/runtime` の同名の関数。このモジュールのアプリに使う（[§10.6.2](#_10-6-2-hydration)、[§10.9](#_10-9-ランタイム-api-埋め込み用)） |

- **パッケージは要らない。** モジュールは、アプリが使うランタイムの部品を持ち、相対パスで import する。だからブラウザはそのまま読み込み（`<script type="module">`）、バンドラはプラグインもローダーもなしで受け取る。`app.d.ts` も何も import しない。`package.json` は、ファイルが ES モジュールであることを Node とバンドラに伝える。これがないと、`"type": "commonjs"` のプロジェクトの中では CommonJS として読まれる。ディレクトリに `package.json` がすでにあれば書き換えないので、`"type": "module"` はそちらに書く。このアプリには、モジュールの `mount` を使う。`@kumikijs/runtime` の `mount` でもマウントできるが、そちらはランタイムのすべての部品をページに持ち込む。
- **ほかのオプションの意味は、ページを書き出すときと同じである。** `--bundle` はランタイムを `app.js` にリンクし、`--minify` は `runtime/` を届く分だけに削り、`--base` はアプリを配信するパスになる。マウントに `base` オプションを渡せば、そちらが優先される。
- **モジュールはそれぞれ自分のランタイムを持つ。** 1 つのページに 2 つ置いても、ランタイムのコードは共有しない。Vite がビルドするページなら、プラグインがすべてのアプリに 1 つのランタイムを出荷する。ホストがモジュールの `mount` に渡すものは、別のコピーである `@kumikijs/runtime` からも取れる。バージョンは揃える。レンダラーや `@kumikijs/runtime/parts` の部品は、描画する相手のアプリを見つける。`createEpisodeLogger` も、`volatile` のフィールドに入力された内容をログに残さない。
- **サーバでも import できる。** モジュールは何かをマウントするまで DOM に触れないので、ページを先にサーバで描画するフレームワークがそこで import しても問題ない。アプリ自体は、ブラウザがマウントしたときに現れる。サーバでは `@kumikijs/runtime` の [`renderToString`](#_10-6-1-ssr) がアプリを描画し、モジュールの `hydrate` がそれを引き継ぐ。
- **書き出すのは 1 回だけである。** ソースは監視されない。編集したあとと、モジュールを import するプロジェクトをビルドする前に、もう一度コマンドを実行する。Next.js 用のスクリプトとコンポーネントは[ガイド](../guide/embedding.md)にある。

検証：`packages/cli/test/build-module.test.ts`（各構成を `#root` のないページと、自分のファイルが CommonJS であるサーバで import すること、その関数と型）、`packages/runtime/test/two-runtimes.test.ts`（ランタイムの別のコピーから取ったレンダラーとロガー）、`packages/e2e/tests/built-module.spec.ts`（[§10.9.1](#_10-9-1-web-component-embedding-definekumikielement) の例を、どのツールもビルドしないページで、ブラウザで動かす）。

---

## 10.9 ランタイム API（埋め込み用）

ホストアプリから Kumiki アプリを埋め込む場合：

```javascript
import { mount } from "kumiki/runtime"

const app = mount({
  target: document.getElementById("app"),
  bundle: "/assets/app.js",
  initialSlots: { /* ... */ },
  effectHandlers: {
    "analytics.send": (event, props) => myAnalytics.track(event, props)
  }
})

app.dispatch({ kind: "ui.click", target: "AddBtn", payload: {} })
app.slots.todos                       // read-only
app.episodes                          // 最近の episode
app.unmount()
```

reducer 本体を自前で走らせるホスト — 独自のテストハーネスや自前の replayer — は、ランタイムが使うのと同じジャーナルでその環境読みを囲める（[§10.5.1](#_10-5-1-structure-of-an-episode)）：

```ts
import { withEnvRecord, withEnvReplay } from "@kumikijs/runtime";

const run = withEnvRecord(() => reducer.apply(live, payload));
run.env.reads;                                  // ログに書く `env-reads`
const again = withEnvReplay(run.env.reads, () => reducer.apply(live, payload));
again.env.live;                                 // その一覧では答えられなかった読み
```

どちらも本体をコールバックで受け取る。スコープは開いている間プロセス全体に効くため、閉じ忘れたフレームはそれ以降のあらゆる読みを捕まえてしまう。釣り合いを保つ唯一の開き方が「本体を渡すこと」である。生の `beginEnvRecord` / `beginEnvReplay` / `endEnvScope` は、コールバックでは跨げない境界を挟む必要があるホストのために公開してあり、その場合の釣り合いは呼び出し側の責任になる。

### 10.9.1 Web Component への埋め込み（`defineKumikiElement`） {#_10-9-1-web-component-embedding-definekumikielement}

**外向きのエコシステムの接点**：コンパイル済みのアプリを標準のカスタム要素として包み、Kumiki 専用の統合なしで、任意のホストページやフレームワーク（React / Vue / Svelte / 素の HTML）に置けるようにする。ホストとの橋渡しを双方向に行い、マウントのライフサイクルも持つ。要素が接続するとアプリをマウントし、要素が移動する間は保ち、要素がページから外れたままになると dispose する。

```js
// `kumiki build widget.kumiki ./widget --module` が書き出したもの（§10.8.2）
import { createApp, defineKumikiElement } from "./widget/app.js";

defineKumikiElement("my-widget", createApp, {
  // 内向き（ホスト → アプリ）：カスタム capability のホスト側の実装
  providers: {
    "payments.charge": async (input) => {
      const response = await fetch("/charges", { method: "POST", body: JSON.stringify(input) });
      return { kind: response.ok ? "ok" : "err", value: await response.json() };
    },
  },
  // 外向き（アプリ → ホスト）：カスタム capability の effect を DOM の CustomEvent として出す
  events: ["telemetry.track"],
  // 宣言的な props：監視する属性を slot に対応づける
  attributeSlots: { "data-count": { slot: "count", parse: Number } },
});
```

```html
<my-widget data-count="3"></my-widget>
<script>
  document.querySelector("my-widget")
    .addEventListener("telemetry.track", (e) => console.log(e.detail));
</script>
```

Vite プラグインを使うプロジェクトでは、`defineKumikiElement` は `@kumikijs/runtime` から、`createApp` は `.kumiki` ファイルから import する（[§10.8.1](#_10-8-1-vite-plugin-kumikijs-vite)）。

- **内向き** — `providers` は `mount` に渡される（[標準 capability](./stdlib.md#_2-5-standard-capabilities) と同じカスタム capability の接点）。`attributeSlots` は監視する属性を slot に対応づけ、接続時と変更時に適用される。命令的な `el.setSlot(name, v)` / `el.setSlots({…})` は live の slot に（refinement を通して）書き、`el.getSlot(name)` / `el.slots` はそれを読む。`setSlot` は書き込みが受け入れられたかどうかを返す。`setSlots` は各書き込みをほかの書き込みの結果によらず行い、すべてが受け入れられたかどうかを返す。ホストが `el.setSlot` / `el.setSlots` / `attributeSlots` で、アプリが slot を宣言していない名前に書き込むと（名前の打ち間違いなど）、その書き込みは拒否される。live の slot 表は元のままで、その名前の slot は生まれず、ランタイムはその名前と、書き込みを受け入れたはずの名前を添えてコンソールに警告する。受け入れる名前は、アプリ自身が宣言した slot と、どのマウントも持つ `route` だけである。`Object.prototype` だけが持つ名前（`toString`、`__proto__`）は slot ではない。slot の refinement が拒否する値は警告なしに拒否される。bind されたコントロールは、入力中に読み取った値を refinement が受け入れないたびに（`between(0, 11)` に対する 12 など）この形で拒否するからである。それでも `setSlot` はその書き込みに `false` を返す。要素が最初に接続される前の `setSlot` / `setSlots` の書き込みは、書き込んだ時点で検査され（`setSlot` はその時点で結果を返す）、受け入れられたものは保留される。要素が接続されるまでは、`setSlot` が `true` を返した後でも、`getSlot` は `undefined` を返し、`slots` は空である。要素が接続されると、アプリのマウントと `attributeSlots` の属性の適用が済んでから、保留した書き込みを書き込んだ順に行う。したがって最初の接続では、同じ slot について保留した書き込みが属性に勝つ。その後の接続では属性だけが適用される（属性が 7 で保留した書き込みが 5 なら、要素は 5 を表示し、取り外して付け直すと 7 を表示する）。要素の接続中にホストが行った書き込み（アプリが開始時に発行する、`events` にある capability のリスナーからの書き込みなど）は、その slot への保留した書き込みより新しいので、保留した書き込みは捨てられる。接続中の throw で保留した書き込みが失われることはない。属性の `parse` が throw しても、ほかの属性の適用と保留した書き込みはそのまま行われ、その後に throw されたものが `connectedCallback` から抜ける。マウント自体が throw した場合、要素はマウントされないままで、書き込みは次の接続まで保留される。slot の初期値が throw したために開始できないアプリは、要素の接続の前も後も書き込みを受け入れない。`createApp` factory を渡した場合、要素は最初の書き込みの時点で、それが受け入れられたかどうかによらずアプリを作り、接続時にそのアプリをマウントする。
- **外向き** — `events` の各 capability には、`CustomEvent(cap, { detail: input, bubbles, composed })` を発行して ok を返す中継が付く。`providers[cap]` があれば、その capability ではそれが中継を**置き換える**。
- **スタイルの分離** — 既定では要素の **light DOM** に描画する（ランタイムのテーマ / motion のスタイルは、単独のページのものと同じく document に入る）。`shadow: true` を渡すと **open な shadow root** に描画する：アプリの motion / テーマ / 状態の `<style>` ノードは（`mount` の `styleRoot` を通して）shadow root に入り、テーマの背景色 / 前景色 / フォントは shadow の中のコンテナに適用される —— したがってホストページの CSS は中に入らず、Kumiki の CSS は外に漏れない。`mount` で shadow root の中に置いたアプリの `<style>` ノードは、`styleRoot` を渡さなくてもその root に入る。
- **1 ページに複数のアプリ** — `mount` でマウントしたアプリも要素にしたアプリも、それぞれ自分のスタイルを持つ。テーマ、motion、状態のスタイルは、それを宣言したアプリの tile にだけ届く。その tile の中にマウントされた別のアプリの tile にも届かない。したがって 2 つのアプリが同じ名前のテーマや motion を持ってよい。`dispose` は、ほかのアプリが使っていない規則を取り除く。ページ自体の背景とフォントは 1 組だけで、それを持つアプリがほかに無いときに document に最初にマウントされたアプリのものになる。`dispose` はページに元の値を戻し、次にマウントされたアプリがそれを持つ。それ以外のアプリのテーマは、そのアプリをマウントした要素を塗る。shadow root の中のテーマもすべてそうする。`mount` の `styleHost` には、代わりに塗る要素を渡せる。アプリのテーマが書いていない色やフォントは、どの要素とも同じく、周りのページから継承する。
- **Content-Security-Policy** — ランタイムは規則を `<style>` 要素に書く。`'unsafe-inline'` のないポリシーでは、nonce を付けた要素だけが通る。ページの nonce を `nonce` として `mount`・`defineKumikiElement`・`renderToString` に渡す。配信されるマークアップのスタイル prop は `style` 属性なので、`style-src-attr 'unsafe-inline'` がなければ、ページが hydrate されるまで効かない。
- **ロケーション** — 1 ページだけのアプリは、ホストのページのパスが何であってもそのページを表示する（[ルーティング §3.1.3](./routing.md#_3-1-3-404-is-reserved)）。ページが 2 つ以上あるアプリや、リンクやナビゲーションを持つアプリには `router: "memory"` を渡す（[ルーティング §3.3.4](./routing.md#_3-3-4-ルータソース-history-と-memory)）。デフォルトのルータではホストのページのパスとマッチを取り、リンクはホストのページの URL を変えてしまう。`route` を読む 1 ページだけのアプリも、`router: "memory"` を渡さないかぎり、ホストのページのパス・クエリ・ハッシュを読む。
- 登録は冪等である。上のようにモジュールの `createApp` ファクトリを渡すと、各要素が自分の状態を持つアプリを作る。デフォルトエクスポート（1 つの `AppShape`）を渡すと、そのタグのすべての要素が 1 つのインスタンスを共有する。
- **共有するインスタンスの意味。** 1 つの `AppShape` は**アプリ 1 つ**であり、いくつのホストにマウントしても 1 つである（`mount` を 2 回呼んでも、`defineKumikiElement` に factory ではなく `AppShape` を渡して要素を複数置いても同じ）。各ホストは**ビュー**であり、同じ slot を映し、片方のクリックは全部を再描画し、どの要素への `setSlot` も唯一の状態への書き込みになる。まだ接続していない要素への書き込みは、アプリがほかの要素を通してすでに動いていても、**内向き**のとおり保留され、その要素が接続したときに、その時点で slot が持つ値の上から行われる。アプリが**一度だけ**持つもの — `app.init`、`app.start`、タイマー、ルータ、effect dispatcher — は最初のマウントに属する。2 つ目のビューを足しても初期化は再実行されず、タイマーが二重に刻むこともない。差分照合の状態はビューごとに持つので、DOM の同一性保持はホスト単位で働く。
- **破棄はビュー単位である。** 1 つのビューを dispose するとそのホストは空になり登録も外れるが、他のビューは動き続ける。アプリ自体が畳まれるのは**最後の**ビューが消えたときで、その後に同じ shape を再度マウントすれば `app.init` / `app.start` / タイマー / ルータはやり直しになる。ただし**状態はリセットされない**：`app.live` は shape のものであり、アプリが書き込んだ slot の値は次のマウントに持ち越される。宣言時の既定値から始まる shape が欲しいなら `createApp()` を使う。ビューの追加に `hydrate` は使えない — サーバの snapshot は**まっさらな**状態に重ねるものであり、このアプリの状態は既に生きているからである。一方 `served` はビューごとに渡せる。これはアプリではなく、そのビューのホストが何を持っているかを言うものだからである：`served: true` でマウントしたビューはそのホストが持つマークアップを置き換え、渡さずにマウントしたビューはホストが持つものの後に木を加える。アプリを始めたマウントにどちらが渡されたかには左右されない。
- **移動した要素は、それまでの続きから動く。** フレームワークがリストを並べ替えるときのように、ホストは要素をよく移動する。1 つのタスクの中で要素を取り除いて戻すと、アプリはそのまま残る。slot、タイマー、実行中の effect は続き、`app.init` も `app.start` も再び実行されない。取り除いた要素のフォーカスとスクロール位置はプラットフォームが失わせるが、`parent.moveBefore(el, …)` はそれも保つ。タスクが終わったときにまだページの外にある要素は、そこで dispose される。`app.stop` の reducer が 1 回実行され、`createApp` で作った要素は、再び接続すると最初から始まる。同じタスクの中でその場所に入れた別の要素は、そのときにはもう始まっている。したがって、新しいアプリの `app.start` は古いアプリの `app.stop` より先になる。
- **ページの外にあるアプリには、ページのことは何も伝わらない。** アプリを表示する要素がすべて外れている間、アプリは「戻る」と「進む」、`app.online`、`app.offline`、`app.visible`、`app.hidden` に反応しない。ページはもうホストの別のものに移っているかもしれないからである。戻されると、その間に届くはずだったものを処理する。そのまま dispose されれば処理しない。そのタスクの中でページが閉じるときは、`app.stop` を実行する。
- **共有のアプリは、どこかに表示されている限り続く。** 同じタスクの中で接続した同じタグの別の要素や、その shape の `mount` は、動いているアプリをそのまま表示する。したがって、新しい要素を先頭に入れてリストを作り直しても、アプリは最初からにならない。アプリ自体の動かし方を決めるのは、アプリを始めるマウントである。アプリを表示する要素がすべて外れている間に、`router`・`providers`・shadow root・サーバの snapshot を与えるマウントがあれば、アプリを dispose して最初から始める。`events` のイベントは、その要素のうちページにある最初のものから送られる。
- **切断した要素は、dispose が何を throw してもマウントを手放す。** 要素はマウントを手放してから dispose するので、`dispose` が throw しても（たとえば、アプリのライフサイクルのリスナーを window から外すのが throw しても）要素はそのマウントをもう手放しており、再び接続すれば、ほかの切断の後と同じくアプリをもう一度マウントする。dispose は、前の手順が何を throw しても各手順を実行するので、古いマウントはほかの切断と同じく止まる。外れなかったリスナーだけが window に残るが、dispose 済みのアプリはそれを無視する。throw は握りつぶされない。要素を dispose するタスクから抜け、捕捉されなかったほかの throw と同じく、プラットフォームが報告する。

検証は `packages/runtime/test/element.test.ts` が行う。共有するインスタンスの意味は `packages/runtime/test/shared-mount.test.ts` と `packages/runtime/test/multi-mount.test.ts` の T8 が検証する。

---

## 10.10 標準ライブラリの実装責務 {#_10-10-implementation-responsibilities-of-the-standard-library}

[標準ライブラリ](./stdlib.md) で列挙したビルトインは、ランタイム実装が次の挙動を保証する：

| 機能 | 保証 |
|---|---|
| `Map`, `Set`, `List` | 純粋：プログラムが読んだ値は変わらない。1 回の実行の中では、ほかの誰も見ていないコピーに書き込むことがある（[§10.3.3](#writes-in-a-loop)） |
| `Option`, `Result` | 値としての `match` の網羅検査（[E0227](./errors.md#e0227-non-exhaustive-match)）。どの arm にも一致しない値は panic になる |
| `now`, `random()` | 式が書ける場所ならどこでも呼べる。**reducer 本体の中で**読んだ値は、その episode の step に `env-reads` として記録される（[§10.5.1](#_10-5-1-structure-of-an-episode)）ため、replay は新しい値を引かずに同じ値を再現する。それ以外の場所（tile の式、描画）での読みは記録されず、それらを replay するものも無い |
| `*.fresh()` | UUIDv7 を生成。`now` / `random()` と同じ reducer 本体スコープで `env-reads` として記録されるため、replay した episode は実行が実際に刻んだ ID を刻む |
| `panic(message)` | episode を `panic` 状態にして slot をロールバック |

---

## 10.11 パフォーマンス予算

| 項目 | 予算 |
|---|---|
| ランタイム本体 | ~30KB gzip |
| 1 reducer 実行時間 | < 1ms (typical) |
| signal graph 更新 | < 16ms (60fps) |
| effect dispatch overhead | < 0.1ms |
| episode log 書き込み | < 0.5ms (memory) |

これらを満たすため、ランタイムは Rust → WASM（オプション）または手書き JS（デフォルト）。

---

## 10.12 設計上の判断記録

| 判断 | 理由 |
|---|---|
| signal graph は静的 | 実行時依存追跡を排除、性能と予測可能性 |
| バッチ更新 | 連続変更で 60fps を超えないよう |
| effect は dispatcher 経由 | capability ガードとログを構造で担保 |
| episode = trigger 単位 | デバッグ・テスト・audit を一つの単位に統合 |
| SSR と CSR は同じ IR を食う | ターゲット差は dispatcher の実装差のみ |
| ランタイム 30KB 目標 | モバイル / Edge での実用性 |

---

## 10.13 次

- 完全例 → [examples/](https://github.com/kumikijs/Kumiki/tree/main/packages/examples)
