# テスト

Kumiki のテストは **3 種類**：

1. **reducer test** — 純粋関数なので入力と期待出力で検証
2. **effect mock** — capability ガード境界でモックして dispatcher 動作を検証
3. **episode replay** — 実運用 trace を mock effect で再生して回帰検出

すべて Kumiki 言語の中で記述する（外部テストフレームワーク不要）。

## 8.1 テスト定義レイヤ

```
test-def ::= 'test' identifier '=' test-expr
test-expr ::= reducer-test | tile-test | episode-test | property-test
```

`test` 定義は **6 つ目のレイヤ**。プログラムの中に、テストする定義と並べて書き、`kumiki test` で実行する。本番ビルドには含まれない。

> **実装状況.** 実装済み：`reducer-test`、`tile-test`、`property-test`（[Property テスト](#_8-3-property-tests)）、`kumiki test` ランナー（名前 / `prefix*` フィルタ、テストごとの**時間**表示 `(1ms)` / `(100 cases, 23ms)`、`--coverage`、`--watch`）、`kumiki fix --auto-patch <test-name>`（[失敗テストからの修正](#_8-7-2-fixing-from-a-failing-test)）、`expect` の**ワイルドカード**（`<any-id>` / `<slots.X>`、[ワイルドカード](#_8-2-2-wildcards)）、`reducer-test` 内の **effect 結果モック**（`given.mocks`、[Effect mock](#_8-5-effect-mock)）、および `episode-test`（[Episode リプレイ](#_8-6-episode-replay)、ランタイムの [Episode Loop](./runtime.md#_10-5-episode-loop) に支えられる）。ランナーは `PASS` / `FAIL` 行と、失敗時に `expected` / `actual` / `diff at <path>`、およびスカラーのリーフを特定できる場合は値矢印（`"a" -> "b"`）を表示する。

### 8.1.1 テスト本体が書く名前 {#_8-1-1-the-names-a-test-body-writes}

テスト本体は式ではなくスキーマである。したがって各位置は、それが何であるかに従って解決される：

| 位置 | 名前の正体 | 報告 |
|---|---|---|
| `given.slots` / `expect.slots` のキー | slot | [E0103](./errors.md#e0103-undef-ref-undef-slot) |
| `given.event.target`（`type` が `ui.*` のとき） | tile | [E0105](./errors.md#e0105-undef-tile) |
| `given.event.type` が `tile.mount(<tile>)` / `tile.unmount(<tile>)` のときの tile | tile | [E0105](./errors.md#e0105-undef-tile) |
| `given.event.type`（effect の結果 `<effect>.<outcome>` のとき） | effect（宣言されたもの、または標準 effect）と、その 2 つの結果の一方 | [E0104](./errors.md#e0104-undef-effect-init-not-effect-call)、[E0108](./errors.md#e0108-undef-member) |
| `given.event.type` と `target` | テストが走らせる reducer のいずれかが実行されるイベントと、その reducer のトリガが対象とするもの：tile、または timer の `name=` | [E0716](./errors.md#e0716-test-event-mismatch) |
| `expect.effects` の要素 | effect（宣言されたもの、または標準 effect） | [E0104](./errors.md#e0104-undef-effect-init-not-effect-call) |
| `mocks` のキー（`reducer-test` のものも `episode-test` のものも） | effect（宣言されたもの、または標準 effect） | [E0104](./errors.md#e0104-undef-effect-init-not-effect-call) |
| すべての式——slot の値、`given.in`、`expect.panic`、`invariant`、モックのペイロード、`episode-test` の `expect` | 式レイヤの規則どおり | E0103 / E0116 など |
| `expect.panic` | `Text`（テストが求める panic メッセージの一部）。`""` は書けない | [E0201](./errors.md#e0201-type-mismatch)、[E0718](./errors.md#e0718-test-expects-nothing) |
| `episode-test` の `expect` の `no-panics` / `no-errors` | リテラルの `true` | [E0201](./errors.md#e0201-type-mismatch)、[E0718](./errors.md#e0718-test-expects-nothing) |
| `delay` モックのミリ秒 | `Int`（ミリ秒の数） | [E0201](./errors.md#e0201-type-mismatch) |
| slot の値（`given.slots` / `expect.slots` / `slots-equal`）、`expect.effects` の引数、`given.mocks` のペイロード | slot の宣言された型・effect の `in=` 型・effect の `out=` の該当側の値 | [E0201](./errors.md#e0201-type-mismatch)、[E0213](./errors.md#e0213-call-arity-mismatch)、[E0214](./errors.md#e0214-missing-record-field)、[E0215](./errors.md#e0215-unknown-record-field)、[E0216](./errors.md#e0216-unknown-variant) |
| `given.event` のフィールド（テストが走らせる reducer の `$event` が型を持つとき） | その型のフィールドで、そのフィールドの型の値を持つもの | [E0108](./errors.md#e0108-undef-member)、[E0201](./errors.md#e0201-type-mismatch)、[E0213](./errors.md#e0213-call-arity-mismatch)、[E0214](./errors.md#e0214-missing-record-field)、[E0215](./errors.md#e0215-unknown-record-field)、[E0216](./errors.md#e0216-unknown-variant) |
| `given.event` のフィールド（テストが走らせる reducer のトリガが effect の結果のとき） | `.ok` では `value`、`.err` では `error`、および `key` で、トリガの束縛が持つ型の値を持つもの | [E0108](./errors.md#e0108-undef-member)、[E0201](./errors.md#e0201-type-mismatch)、[E0213](./errors.md#e0213-call-arity-mismatch)、[E0214](./errors.md#e0214-missing-record-field)、[E0215](./errors.md#e0215-unknown-record-field)、[E0216](./errors.md#e0216-unknown-variant) |
| `given` / `expect` の**セクション**キー | そのテスト種別が受理する閉じた集合の 1 つ | [E0714](./errors.md#e0714-test-section-unknown) |

セクション名そのものは解決すべき名前ではなく語彙であり、テスト種別ごと・節ごとに閉じている：

| テスト種別 | `given` | `expect` |
|---|---|---|
| `reducer-test` | `slots` / `event` / `mocks` | `slots` / `effects` / `panic` |
| `tile-test` | `slots` / `in` | tile 式——セクションは無い |
| `property-test` | `slots` / `event` | 無し。主張は `invariant` 節 |
| `episode-test` | 無し。読み込んだログが given | `slots-equal` / `no-panics` / `no-errors` |

その集合に無いキーは **E0714**（キー自身の位置で報告し、受理される集合を示し、十分近いものがあれば最も近い受理名を提示する）。セクションは lowering がテストの前提を読み出す場所なので、落ちたセクションはテストを弱めるのではなく別のテストに*置き換える*：`given = {slot: {count: 41}}` は何も設定せず、reducer は slot の宣言された既定値に対して走る。

落ちたキーの*中*の名前は解決しない——存在しないセクションに属しているからである。そこでもなお報告されるのは、どこに書かれていても間違っているもの：`given` の中のワイルドカードはどのセクションでも **E0109** であり、セクション名を直しても残る。


`given.event.type` が名指すのは event であり、その語彙は式レイヤではなくトリガ文法のものである。`target` が tile なのはその event が `ui.*` のときだけで、timer で駆動される reducer は timer 名を書き、effect の結果で駆動される reducer には書く名前が無い。どちらのフィールドも生成されたテストには届かない——payload は event の*その他の*フィールドから作られ、ランナーが適用する reducer はテスト自身の target である——ので、この規則はテストが何を*する*かではなく何を*言っている*かについてのものである。

したがって `type` は式としてではなく、`on=` と同じように読まれる: `app` と `tile` は式の中ではキーワードだが、`type: app.error` や `type: tile.mount(Card)` はここでは event であり、`ui`・`app`・`tile`・`route` の下でトリガ文法に無い event の名前は `on=` がその名前に出すのと同じ構文エラーになる——`type: ui.clik` は `Unknown ui event "clik"`、`type: app.strat` は `Unknown app lifecycle event "app.strat"` である。`timer` を除くそれ以外の名前の下の `<name>.<field>` は effect の結果であり、下で述べるトリガの語彙に従う。`type` にはトリガの引数を書かない。引数はトリガが何に向けられ、何を束縛するかを言うものであり、テストは ui event や timer を `target` で向け、何も束縛しないからである。したがって `type: ui.click(B)`、`type: persist.err($e, _)`、`type: timer(1s)` は `(` の位置での構文エラーになり、それぞれ書くべき形——tile を `target` にした `type: ui.click`、`type: persist.err`、`type: timer`——を示す。tile や route の event の引数は向け先ではなく event の名前の一部なので、`tile.mount(Card)` や `route.enter("/")` はそれを保ち、テストは省いてもよい。

`null` とワイルドカードは、どこにあっても同じ式であり、どこにあっても同じように報告される（E0235、E0109）。それ以外のものは event を名指さず、その最初のトークンの位置での構文エラーになり、`type` が取る形を並べる: 下に何も無い名前（`type: click`、`type: persist`、`type: Click`。値が名前 `type` である省略形 `{type}` もこれに当たる）、`timer` の下の名前（`type: timer.tick`）、そして名前で始まらないもの——`type: (ui.clik)`、`type: "ui.click"`、`type: [x]` など——である。これが無ければ、`type: app.error` は書けず、`type: ui.clik` は `ok` になり、`type: (ui.clik)` も同じだった。

event の `type` のうち定義を名指すものの 1 つは effect の結果である: `persist.err` は、トリガ `on=persist.err(…)` と同じく、プログラムが同じ名前で他に何を宣言していても effect `persist` を名指す。したがってトリガの語彙——宣言されたもの、または標準の effect と、`ok` / `err`——に従う。宣言されたものでも標準のものでもない effect はその名前の位置で **E0104**（`Reference to undefined effect "<name>"`）、`ok` / `err` 以外の結果はそこで **E0108** になり、その effect が持つ 2 つの結果を示す。もう 1 つは `tile.mount(Card)` / `tile.unmount(Card)` の tile である。トリガのものと同じく tile であり、プログラムが定義していない tile はその名前の位置で **E0105** になる。`on=tile.mount(text)` も拒否されるので、組み込みの tile もそこに含まれる。ただし ui event の `target` は組み込みの tile を名指してよい。それ以外の `type`——`ui.*`、timer、`app.*`、`route.*`——は定義を名指さない。この検査が無ければ、`type: presist.err` は `ok` になり、`persist` を改名した後に取り残されたテストも同じく `ok` になっていた。

`type` が何を名指すにせよ、それはテストが走らせる reducer のいずれかが実行されるイベントである。`reducer-test` の対象は 1 つのトリガを待つので、別のイベントを名指す `type` は `type` の位置で **E0716** になる：`on=app.error` の reducer に対する `type: ui.click`、`on=persist.err(…)` に対する `type: persist.ok`、`on=tile.mount(B)` に対する `type: tile.mount(S)`。`property-test` の invariant は複数の reducer を走らせうるが、そのどれも実行されない `type` もやはり **E0716** になる。reducer を 1 つも走らせない invariant は、イベントを何にも縛らない。引数なしで書いた tile・route のイベントは、どの tile・パターンのそのイベントでもある。

`target` は、そのイベント（`type` が名指すイベント、`type` を書かないときはテストが走らせるイベント）で実行される唯一の reducer に縛られる。`ui.*` のトリガでは `target` は tile である：トリガが対象とする tile、`on=ui.click(_)` ならどの tile でも、またはそのイベントのハンドラで reducer を名指す tile である。`on=ui.click(Sink)` に対する `tile Plus = button(onClick=tap)` がそれで、`Plus` をクリックすると `tap` が実行されるからである。別の tile は `target` の位置で **E0716**、プログラムに無い tile は **E0105** になる。トリガの `#id` はテストには書かない。timer では `target` はトリガの `name=` なので、別の名前は **E0716** になり、`name=` の無いトリガに対する名前も同じく **E0716** になる。その timer には呼ぶ名前が無いからである。何も対象としないイベント（`app.*` や effect の結果）に書いた `target` は読まれず、そのイベントで実行される reducer が複数あるときは、`target` はどれにも縛られない。

自身の名前が解決されない `type`（未定義の effect や tile など）は、それだけが報告される。未定義の tile を名指す `target` は **E0105** になってトリガとは照合されないが、`type` は照合される：`on=ui.click(B)` に対して `type: ui.hover, target: Nope` は、`Nope` の位置で **E0105**、`type` の位置で **E0716** になる。プログラムに無い reducer のテストは E0102 だけになる。この検査が無いと、`app.error` の reducer のテストを `type: ui.click` で書いても通り、トリガが変わった後も通り続けた。どちらのフィールドも生成されるテストには届かないからである。

テストが書く slot の値は、その slot の宣言された型の値である。これはどのテスト種別でも（[§8.5](#_8-5-effect-mock) の multi-step 形の `reducer-test` を含む）、slot の値を書くどのセクションでも同じである: `given.slots` の seed、`expect.slots` の値、`episode-test` の `slots-equal` のレコード。slot 自身の初期値と同じ規則で検査され——`Int` は `Float` に流れ込み、空の `[]` や `{}` は宣言されたコレクション、`None` は宣言された `Option` になり、`where` の refinement は評価されない——型が受け取らない値は、その位置で型エラーになる（**E0201**、レコードやヴァリアントの形が違うときは E0213 / E0214 / E0215 / E0216）。型の違う seed は、アプリが決して取りえない状態から reducer を走らせ、型の違う期待値は、アプリが決して到達しない状態を表明する: `slot count : Int` に対して `given.slots: {count: "5"}` は `count + 1` をテキスト `"51"` にし、`expect.slots: {count: "51"}` はそれに一致してしまう。計算したキーで読むレコードのように、検査器が型を決められない値は、初期値でもテストでも、何とも照合されない。`reducer-test` の `expect` の中（[§8.2.2](#_8-2-2-wildcards)）では、`<slots.X>` は slot `X` の値を表すので、`X` の宣言された型の値としてその slot の型と照合される: `slot count : Int` と `slot label : Text` に対して `expect.slots: {count: <slots.label>}` は **E0201** である。`<any-id>` は任意の値に一致するので、どの型とも照合されない。`route` slot はランタイムのもので型は標準の `Route` であり、その seed は必要なフィールドだけを書き、期待値はすべてのフィールドを書く。ワイルドカードはそのフィールドの 1 つの代わりにはなれるが、route 全体の代わりにはなれない（[§8.2.5](#_8-2-5-the-route-slot)）。

テストが reducer に渡す `$event` も、その reducer のトリガが型を宣言しているときは同じように検査される: `app.error` の reducer はそれを `PanicInfo` として、`route.error(<pattern>)` の reducer は `RouteErrorInfo` として読む（[ライフサイクル §7.2.3](./lifecycle.md#_7-2-3-the-app-error-reducer)）。その reducer とは `reducer-test` の対象、または `property-test` の invariant が `run-reducer` で走らせる reducer である。payload は `given.event` の `type` と `target` 以外のフィールド、`el` フィールドがあればその値であり、そのとき `el` と並ぶフィールドは `$event` に入らず、検査もされない: `{el: {message: "x"}, mesage: 1}` は通る。レコードとして書いた payload は、テストに必要なフィールドだけを書く: 各フィールドはそのフィールドの型の値を持ち（**E0201**、レコードやヴァリアントの形が違うときは E0213 / E0214 / E0215 / E0216）、型に無い名前は reducer の中で読んだときと同じく **E0108** になる。両方の種類の reducer を走らせる invariant では、フィールドはそれを宣言するそれぞれの型の値として検査され、**E0108** になるのはどの型も宣言していないときだけである。したがって、`app.error` の reducer が決して読まない `RouteErrorInfo` のフィールド `pattern` は受け付けられる。それ以外の形で書いた `el` の値は、型全体の値であり、両方の種類の reducer が走るときは `RouteErrorInfo` の値である。どの reducer も同じ 1 つの値を読み、`RouteErrorInfo` は `PanicInfo` のフィールドをすべて持つからである。この検査が無ければ、`given.event: {message: 5}` は `$event.message` を `Text` の slot に書く `app.error` の reducer を走らせ、そこに `Int` を残したし、綴り間違いの `mesage` は reducer が決して読まないフィールドとして届いていた。テストが書かなかったフィールドは、その型の空の値を持つ。`route` の seed が書かなかったフィールドが空の route の値を持つのと同じである: `message` と `location` は `""`、`episode-id` と `cause` は `None`、`category` は `"unknown"` であり、`route.error(<pattern>)` の reducer の `pattern` はその reducer が名指すパターンである。したがって `given.event: {}` でも、`given.event` を書かなくても、reducer は完全な `PanicInfo` の上で走る。両方の種類の reducer を走らせる invariant では、テストが書かなかったフィールドをそれぞれの reducer が自分の型の値として読み、`app.error` の reducer は `pattern` を読まない。埋めるのは `$event` だけである。実際の panic は reducer に `$el` を渡さないので、それを読む reducer は **E0245** である。どちらの型も宣言しないフィールドは、検査器が型を付けられない `el` の値になら紛れ込みうるが、reducer には届かず、そのテストを失敗させる。

`ui.*` の reducer の payload は、イベントが発火する要素に [標準ライブラリ §2.3.12](./stdlib.md#_2-3-12-what-an-event-carries) が与えるレコードであり、テストの payload もそれに照らして検査される: `ui.key(Field)` で `{type: ui.key, target: Field, keyy: "Enter"}` は **E0108**、`key: 13` は **E0201** である。トリガの要素のうち一部だけが渡すフィールドも書いてよい。イベントはその要素のものかもしれないからである。ここでは何も補完しない: reducer はテストが書いたフィールドだけを読むので、テストは reducer が読むフィールドをすべて書く。レコード以外の形で書いた `el` の値は、それが持つフィールドだけを検査する。`File` にはリテラルが無いので、選ばれたファイルはそのフィールドのレコードとして書く: `files: [{name: "a.png", size: 3, type: "image/png"}]`。invariant が走らせる reducer のタイルが 1 つのフィールドを異なる型で渡すとき、そのフィールドの値はどちらの型でも検査しない。`ui.click(_)` のようにトリガがそのようなレコードを持たないとき、payload は検査しない。

effect の結果がトリガの reducer には、届いた結果と同じく、結果が位置で渡される: `<effect>.ok($value, $input)` / `<effect>.err($error, $input)`（[言語 §1.5.2](./language.md#_1-5-2-意味)）。テストはそれらの位置を `given.event` のフィールドとして書く——`.ok` では `value`、`.err` では `error`、そして effect が emit されたときの入力である `key` である: `given.event: {type: persist.err, error: "disk full"}` は `on=persist.err($e, _)` を `$e` が `"disk full"` を持つ状態で走らせる。各フィールドはその束縛が持つ型の値を持つ（[言語 §1.6.5](./language.md#_1-6-5-positional-binding)）: 結果は effect の `out=` が与える型（storage の `.err` では `Text`）、入力は `in=` が宣言する型であり、束縛が宣言された型を持たないときはどんな値でもよい。それ以外のフィールドは、`el` も含めて **E0108** になる。reducer に届くのは 2 つの位置だけだからである。トリガが束縛する位置は、モックの結果がその値を持つのと同じく（[§8.5](#_8-5-effect-mock)）書かなければならない: 書かなければ `given.event` のレコードの位置で、テストが event を書かないときは `given` の位置で **E0214** になる。トリガが `_` で束縛する位置と束縛しない位置は省いてよく、書いた場合はどんな値でもよい。`property-test` の invariant が走らせる reducer も同じであり、invariant が併せて走らせる `app.error` や `route.error` の reducer はこの 3 つのフィールドを読まないので、そこではこれらのフィールドでテストは失敗しない。invariant が `$event` の型を宣言しないトリガの reducer も走らせ、宣言するトリガの reducer を走らせないときは、その reducer がテストの書くどのフィールドも読むので、effect の結果に無いフィールドは報告されない。`el` は報告される。effect の結果が読まれる payload 全体の代わりだからである。これが無ければ、テストが何を書いても `$e` は未定義になる: `on=persist.err($e, _) do= status := "failed: " + $e` のテストで `"failed: disk full"` を期待すると `"failed: "` で失敗し、`"failed: "` を期待するテストが通ってしまう。

テスト本体から slot は**読める**（その slot が保持する値になる）。`for-all` の名前は `given` と `invariant` の両方でスコープに入り、generator が宣言した型を持つ。`fn run-reducer` を宣言していないプログラム（[言語 §1.8.5](./language.md#_1-8-5-calling-from-tile-reducer)）では、`run-reducer(<reducer>)` が取るのは値ではなく reducer 名であり、呼べるのは property-test の invariant だけである（[§8.3](#_8-3-property-tests)）：trial の束縛を読む形に lowering されるため、それ以外の場所では、生成モジュールがどのテストも結果を出す前に死ぬ。

`reducer-test`、`tile-test`、そして `property-test` の各試行では、ハーネスがまず slot テーブルをリセットし（各 slot を宣言した値に、`route` を空 route に。[§8.2.5](#_8-2-5-the-route-slot)）、その後で `given.slots` を評価して適用する。したがって seed が読む slot は宣言した値を保持しており、直前のテストが残した値にはならない。`route` を読む seed は、実行の最初のテストでも空 route を読む。テストの残りは、`expect` や `invariant` も含めて、seed を適用した後の slot テーブルを読む。`run-reducer` は新しい状態を答え、そのテーブルは元のまま残すので、invariant が読む slot は、ステップの前でも後でも seed を適用した値である：`run-reducer(inc).slots.count == count + 1` が成り立つなら `count + 1 == run-reducer(inc).slots.count` も成り立つ。

いくつかの位置は名前ではなく**形**を検査する。認識できない形に対して lowering が別の主張をしてしまうからである（[E0713](./errors.md#e0713-test-shape-invalid)）：`reducer-test` のモックが `ok(...)` / `err(...)` / `delay(...)` でなければ成功モックになり、`expect.effects` がリストでなければ「effect は何も emit されなかった」という主張になり、effect を名指さない `expect.effects` の要素は、どの reducer も emit しない `?` という effect が emit されたという主張になり、`given` / `expect` / `mocks`（や `given` の `mocks` / `event`）がレコードでなければ空のレコードとして読まれ、書いたはずのセットアップ・主張・台本が起きない。一段下の slot → 値のセクション——`given` の `slots`、`reducer-test` の `expect` の `slots`、`episode-test` の `expect` の `slots-equal`——も同じくレコードであり、そうでなければどの slot も設定せず、どの slot も主張しなかった。`slots-equal` だけはレコードの代わりに裸の名前 `from-log`（ログ自身の最終値）も取る。それ以外のどの位置でも、`from-log` は他と同じただの名前である。

参照グラフもテスト本体を同じように、セクションごとに読む（[AI 編集 §9.2](./ai-edit.md#_9-2-kumiki-cli)）。上で解決される名前はどれもテストからの参照であり、`kumiki refs` はその名前のもとにテストを挙げる。テスト種別のどのセクションも名指さないキーの下には、参照は 1 つも無い。セクション名がセクションであるのは、それが属する `given` / `expect` の最上位だけである——`slots` の下の `mocks` や `effects` は他と同じ slot である。`for-all` の名前は、テストがそれを読むどこでも生成された値であり、同名の `fn` や slot ではない。`kumiki rename` はこれらの名前を、テストが書いたその場所で書き換える：呼び出し、`expect.effects` の要素、`<slots.X>`、event の `target`、event の `type` の effect や tile、そしてレコードのキー——`slots` / `slots-equal` のキー、`mocks` のキー——である。キーを値と兼ねて `{count}` と書くと、1 つのトークンが 2 つの名前になる。値が同じ slot なら、書き換えは両方を改名する。値が別のもの——`for-all` の名前や、モックの台本（`ignore` という effect に対する `{ignore}`）——なら、`rename` はキーと一緒に値まで変えることはせず、その名前を拒否する。

これらが解決されるまで、テスト本体の名前は何を書いても受理され、lowering は読めないものを捨てていた：何も名指さない slot キーはテストを slot の既定値のまま走らせる——**成功**しながら、自分が用意していない前提を主張していた。`invariant` の中の未定義呼び出しはさらに悪い。property ランナーが trial の例外を捕まえて invariant の反証として描画するため、出力は無実のコードを犯人に仕立てていた。

## 8.2 Reducer テスト

```kumiki fragment
test addTodo-basic =
    reducer-test addTodo
        given = {
            slots: {todos: {}, draft: "Hello"},
            event: {type: ui.submit, target: NewTodoForm}
        }
        expect = {
            slots: {todos: {<any-id>: {text: "Hello", done: false}}, draft: ""},
            effects: [persist(<slots.todos>)]
        }
```

### 8.2.1 構文

```
reducer-test ::= 'reducer-test' identifier
                 'given'  '=' '{' (reducer-given (',' reducer-given)*)? '}'
                 'expect' '=' '{' (reducer-outcome (',' reducer-outcome)*)? '}'

reducer-given ::= 'slots' ':' record-lit | 'event' ':' event-lit | 'mocks' ':' mock-map
reducer-outcome ::= 'slots' ':' record-lit | 'effects' ':' effect-list
                  | 'panic' ':' expr                ; 他の 2 つと並べられるのは `mocks` があるときだけ

mock-map     ::= '{' (identifier ':' mock-outcome (',' identifier ':' mock-outcome)*)? '}'
mock-outcome ::= mock-result | 'delay' '(' expr ',' mock-result ')'
mock-result  ::= 'ok' '(' expr ')' | 'err' '(' expr ')'

event-lit  ::= '{' 'type' ':' event-type (',' kv)* '}'
event-type ::= 'ui' '.' ui-kind                  ; `target` で向ける
             | 'timer'                           ; `target` で名指す
             | identifier '.' ('ok' | 'err')     ; effect の結果
             | 'app' '.' identifier              ; lifecycle-event の app.* の event のどれか
             | ('tile.mount' | 'tile.unmount') ('(' identifier ')')?
             | ('route.enter' | 'route.leave' | 'route.error') ('(' string ')')?
effect-list ::= '[' (effect-call (',' effect-call)*)? ']'
```

`effects` の各エントリは、reducer が emit したと期待する effect を emit 順に名指す。裸で書く（`persist`）と、その effect の emit に引数を問わずマッチする。呼び出しとして書く（`persist(<slots.todos>)`、`ping()`）と引数まで固定するので、その effect の `emit` が取る引数を取る：1 つ、effect の `in=` が `Unit` なら 0 個（[E0213](./errors.md#e0213-call-arity-mismatch)）で、その 1 つは `in=` の型の値（[E0201](./errors.md#e0201-type-mismatch)）。大文字始まりの effect も同じように名指す（`Audit`、`Audit(1)`）。名前を取るどの位置とも同じである（[E0116](./errors.md#e0116-undef-call-undef-variant-undef-qualifier)）。括弧は書いたとおりに読むので、`Audit()` は `persist()` と同じく引数のない呼び出しであり、引数を取る effect なら [E0213](./errors.md#e0213-call-arity-mismatch) になる。effect でない名前は、大文字始まりかどうかによらず [E0104](./errors.md#e0104-undef-effect-init-not-effect-call) になる（`nope`、`Some(1)`）。effect を名指さないエントリ——リテラル（`5`、`"persist"`）、レコード、リスト、演算子式、メンバの読み出し、`if`——は [E0713](./errors.md#e0713-test-shape-invalid) である：どの emit もそれに一致しえないので、reducer が何をしてもテストは失敗することになる。`null` のエントリは [E0235](./errors.md#e0235-null-value)、エントリ全体として書かれたワイルドカードは **E0109**（[§8.2.2](#_8-2-2-wildcards)）で、どちらもそれだけを報告する。エントリの引数で失敗すると、`diff at:  effects[<i>].args` の後に両側の引数リストを `[1] -> [2]` のように表示する。`expected:` と `actual:` は各 effect を名前だけで表示するからである。

### 8.2.2 ワイルドカード {#_8-2-2-wildcards}

`<any-id>` は「任意の生成 ID」、`<slots.todos>` は「実行後の slot 値への参照」。

ワイルドカードが書けるのは `reducer-test` の `expect` の中だけである（それ以外の場所は **E0109**）。それ以外の照合は**厳密**である。レコードはキー集合全体で比較され、決定的なテストでは予測できない穴をワイルドカードが埋める。**値**としての `<any-id>` は存在する任意の値（例えば新しく生成された id）に一致し、`<slots.X>` は slot `X` の実行後の値に一致する。どこに書かれても——値、要素、キー、`expect.effects` の引数——`<slots.X>` は slot `X` の宣言された型の値としてその場所の型と照合される: `in=List(Text)` と宣言された effect に対して、`Text` の `draft` で書いた `persist(<slots.draft>)` は **E0201** である。どの実行もそれに一致しえないからである。`<any-id>` はどの型とも照合されない。**map のキー**としての `<any-id>` は、それぞれ他のどれとも対応せず、値がそのキーに書かれた値と一致するエントリちょうど一つと対になる。エントリが足りなくても余っても失敗である。したがって `{<any-id>: "a", <any-id>: "b"}` は、`"a"` を持つものと `"b"` を持つもの、ちょうど二つの生成されたエントリを求める。書いた順序は結果を変えない。一つが複数と対になりうるときは、すべてを満たす対の組み合わせを探すので、`{<any-id>: <any-id>, <any-id>: "a"}` も同じ二つのエントリに一致する。**Set リテラルの要素**としての `<any-id>` は、それぞれ他のどれとも対応しない要素一つと対になる。`[<any-id>, <any-id>]` はちょうど二つの生成された要素を、`["a", <any-id>]` は `"a"` ともう一つを求める。**map のキー**や **Set リテラルの要素**としての `<slots.X>` は、値としての場合と同じく slot `X` の実行後の値を表す。`{<slots.pick>: 1}` はその値をキーとするエントリを、`["z", <slots.pick>]` は `"z"` とその値を、その値をその場所に書いた場合と同じに求める。リテラルが書く他の要素やキーと同じく、それは他と異なる自分だけの一つを求める。`pick` が `"z"` を保持するとき、`["z", <slots.pick>]` は一つのキーに二つの要素を求めることになり、二つをどの順に書いても失敗する。同じ値を保持する slot を指す二つの `<slots.X>` キーも同様である。各 `<slots.X>` はどの `<any-id>` が対になるより先に自分のキーを取るので、`[<any-id>, <slots.pick>]` は `pick` の値ともう一つを求める。ワイルドカードが代わりになれるのは要素やキーの全体だけである。構造を持つ要素やキーの内側に入れ子になったもの（`[{id: <slots.pick>}]`）は **E0109** になる。要素はその値全体でキー付けされるので、内側のワイルドカードは決して一致しないからである。`expect` のどこでも、ワイルドカードが表すのはテストが比較する値全体——slot の値、`expect.effects` の引数、あるいはその中の List や Tuple の要素、レコードのフィールド、map の値、ヴァリアントの payload、Set の要素全体や map のキー全体——であり、式の一部にはならない: 演算子のオペランド、メソッドのレシーバ、呼び出しの引数、`if`・`let`・`match` のどこかになっているもの（`{count: <slots.step> + 5}`、`{label: <slots.count>.show}`）は **E0109** になる。式に渡るのはワイルドカードが表す値ではなくワイルドカード自身だからである。代わりに値を書き下すこと（`step` が 3 を保持するなら `count: 8`）。残すワイルドカードは別の slot の値を表すように書く（`last: Some(<slots.count>)`）。`count: <slots.count>` は `count` を自分自身と比較するので何も検査しない。ワイルドカードは、panic のメッセージが含むテキストである期待される `panic` にも、effect を名指す `expect.effects` の要素全体にもなれない: どちらも **E0109** である。**E0109** になったワイルドカードは型を持たないので、それ自身の型エラーは出ない。部分的なレコード照合に頼るのではなく、他の非決定的なフィールドは値としてのワイルドカードで覆うこと（例：`createdAt: <any-id>`）。失敗したテストが、期待した slot（`expected:  slots=…`）や値矢印（`diff at:  <path>  <expected> -> <actual>`）を表示するとき、期待側のワイルドカードはそれが表すものとして表示される：`<slots.X>` は slot `X` の実行後の値、`<any-id>` は `"<any-id>"`。一つのリテラルが要素やキーとして複数持つときは番号が付く：`{"<any-id> 1": "a", "<any-id> 2": "b"}`。

値は `==` と同じく比較するが（[言語 §1.9.4](./language.md#_1-9-4-演算子の型)）、`NaN` はどれほど深くにあっても `NaN` と同じ値とみなす。テストは slot がある値を持つかを問うものであり、`==` は `NaN` を持つ値を自身とも区別するので、`==` のままではそのような slot には何も一致せず、その slot を名指す `<slots.X>` も一致しないからである。`{k: 0.0 / 0.0}` を持つ slot `s` には `<slots.s>` も `{k: 0.0 / 0.0}` も一致し、`persist(<slots.s>)` は `s` の emit に一致する。`tile-test` のフィールド（[§8.4](#_8-4-tile-snapshot-tests)）と `episode-test` の `slots-equal`（[§8.6](#_8-6-episode-replay)）も値を同じように比較する。

### 8.2.3 バッチ規則はここにも適用される {#_8-2-3-the-batch-rule-applies-here-too}

reducer テストは*実行中のアプリ*の挙動を表明するものなので、refinement が拒否したバッチはすべての slot を `given` の値のまま残し、effect も発行しない（[batching](./runtime.md#a-batch-commits-all-or-nothing)）。拒否は `expect` ではなく `console.error` に報告される。このティアには `errorIncludes` に相当するものが無いため、`expect` ブロックだけでは「バッチが拒否された」と「reducer が何もしなかった」を区別できない。

### 8.2.4 panic を期待 {#_8-2-4-expecting-a-panic}

```kumiki fragment
test addTodo-empty =
    reducer-test addTodo
        given = {slots: {todos: {}, draft: ""}, event: {type: ui.submit, target: NewTodoForm}}
        expect = {panic: "draft cannot be empty"}
```

panic を期待するテストは、reducer が `expect.panic` を含むメッセージで panic したときに通り、別のメッセージのとき、または panic しなかったときは `diff at: (panic)` で失敗する。`expect.panic` は `Text` であり、リテラルでもその型の任意の式（`at` を `Int` の slot として `"Index " + at.show`）でもよい。別の型の値は **E0201** である（`panic: 5` なら `Expected Text but got Int`）。これを許すと、ランナーは値のテキストをメッセージの中から探すため、`panic: 5` は 5 を含むどのメッセージでも通ってしまう。空のテキストはどのメッセージにも含まれるので、`panic: ""` は [E0718](./errors.md#e0718-test-expects-nothing) であり、評価して空になる式はテストを `(panic)` で失敗させる。`given.mocks` がなければ、panic は単独で期待する：テストが走らせる reducer は 1 つで、panic した reducer は何もコミットしないので、並べて書いた `slots` や `effects` は [E0717](./errors.md#e0717-test-expect-conflict) である。`given.mocks`（[§8.5](#_8-5-effect-mock)）があれば、連鎖の他の reducer が状態を残すので、テストはそれも確かめられる（[後述](#the-state-a-panic-leaves)）。テストが状態を期待しているところで reducer が panic すると、そのテストは**予期しない panic** として失敗し、状態があるはずの位置に panic のメッセージを示す——上のテストを `expect = {slots: {todos: {}, draft: ""}}` で書いた場合：

```
FAIL  addTodo-empty
  expected: {"todos":{},"draft":""}
  actual:   panic: "draft cannot be empty"
  diff at:  (unexpected panic)
```

テストの `expect` も式であり、その評価が panic することがある。リストの末尾を越えた添字は読まれて初めて panic するので、`kumiki check` はそれを排除できない。そのためランナーが報告する: テストは `diff at: (expect)` で失敗し、reducer が何をしたかにかかわらず、結果があるはずの位置に期待値の panic を示す。reducer 自身の panic は、期待したものでもそうでないものでも、その代わりには報告されない。そこに示すと原因のように読めるからである。上のテストを `expect = {panic: ["draft cannot be empty"][1]}` で書いた場合：

```
FAIL  addTodo-empty
  expected: an expect that evaluates
  actual:   panic: "Index 1 is out of range for a List of length 1"
  diff at:  (expect)
```

`given.mocks` があっても同じように失敗する（[§8.5](#_8-5-effect-mock)）。一方、reducer-test の `given` の panic と、tile-test（[§8.4](#_8-4-tile-snapshot-tests)）や episode-test（[§8.6](#_8-6-episode-replay)）の `expect` の panic は、テスト本体が投げたものとして `error:` 行で報告される（[§8.7.1](#_8-7-1-output)）。

#### panic の後に残る状態 {#the-state-a-panic-leaves}

`given.mocks` の下では、`panic` と並べて `slots` と `effects` を書ける：

```kumiki fragment
test save-fails =
    reducer-test save
        given  = {slots: {pending: false}, event: {type: ui.click, target: SaveBtn}, mocks: {persist: err("the disk is full")}}
        expect = {panic: "the disk is full", slots: {pending: true}, effects: []}
```

`save` は `pending` を立てて `persist` を emit し、`persist.err` の reducer が panic する。実行中のアプリと同じく、panic が取り消すのはその reducer 自身がしたことだけである。まず [`app.error`](./lifecycle.md#_7-2-3-the-app-error-reducer) の reducer が panic を知らされ、次にその結果を受ける effect の他の reducer が走り、キューに残った結果も届く。比較するのは連鎖が終わった時点の状態、すなわち slot と、mock のない emit である。両方が成り立たなければならない。複数の reducer が panic したときは、`panic` は最初のメッセージと比較する。先に panic を判定し、それで失敗したテストは `(panic)` と報告する。続いて、`panic` のない `expect` と同じように状態を比較する。書かなかった slot は比較せず、`effects` を書かなければ emit がないことを期待する。`panic` だけの `expect` は、何が残っていてもメッセージだけで通る。`mocks` がなければ、テストが走らせる reducer は 1 つで、`app.error` の reducer には知らせない。

### 8.2.5 route slot {#_8-2-5-the-route-slot}

`route` はプログラムが宣言するものではなくランタイムが維持する slot であり（[§3.2](./routing.md#_3-2-current-route-state)）、`given.slots` が上書きすべき `slot route` は存在しない。ハーネスが slot テーブルを宣言済み slot と `given` だけから組み立てるなら、この slot は存在せず、`route.path` を読む reducer は slot 不在で panic することになる。

ハーネスは `mount` が起点とするのと同じ空 route を、すべてのティアで seed する — `reducer-test` とその multi-step 形、`tile-test`、`property-test` 中の `run-reducer`、そして `episode-test` / `kumiki replay` の経路。route を書かないテストはその route（`{path: "/", pattern: "/", params: {}, query: {}, hash: None}`）に対して走るので、現在の route を読む reducer も特別な作法なしにテストできる:

```kumiki fragment
test route-defaults-to-empty =
    reducer-test noticed
        given  = {slots: {seen: ""}, event: {type: ui.click, target: Go}}
        expect = {slots: {seen: "/"}}
```

`given.slots` で `route` を指定すれば、現在の route で分岐する reducer を駆動できる。ここではハーネスが `mount` より*多く*をやる。panic を受ける reducer の `$event` でも同じである（[§8.1.1](#_8-1-1-the-names-a-test-body-writes)）: 一部のフィールドだけを書いた route は、書かれなかったフィールドに空 route の値を取るので、省略記法が reducer に undefined を渡すことはない。

```kumiki fragment
test route-seeded-in-part =
    reducer-test patterned
        given  = {slots: {at: "", route: {pattern: "/posts/:id", params: {"id": "7"}}},
                  event: {type: ui.click, target: Go}}
        expect = {slots: {at: "/posts/:id#7"}}
```

`route.enter`・`route.leave`・`route.error` の reducer は route を [`$route`](./routing.md#_3-4-ルートライフサイクル) としても読み、テストではそれは seed された route slot である: `given.slots` が書いた route を上のとおり補完したもの、書かなければ空 route である。実行中のランタイムはそのような reducer に、入る route・出る route・描画に失敗した route を渡し、それは reducer が走るときの現在の route なので、そこでも `$route` と `route` は同じものを読む。これは `mocks` の有無によらず `reducer-test` で、そして `property-test` の `run-reducer` でも成り立ち、連鎖した手順は直前の手順が引き継いだ route を読む。これがなければ、`route.error` reducer の `p := $route.pattern` は、テストがどの route を seed しても、`Text` の slot に `undefined` を残すことになる。それ以外のトリガの reducer には、実行中のアプリと同じく、テストでも `$route` は渡されない。別のトリガの[プリフェッチ](./routing.md#_3-8-prefetch)対象も `$route` を読まない。テストはそれをそのトリガで発火させるからである。

```kumiki fragment
test route-reducer-reads-the-seeded-route =
    reducer-test onItemError
        given  = {slots: {at: "", route: {path: "/items/7", pattern: "/items/:id"}}}
        expect = {slots: {at: "/items/7"}}
```

route 自身のフィールド（`path` / `pattern` / `params` / `query` / `hash`）以外の名前は **E0108**、record でない `route` は——route 全体に書いたワイルドカードも含めて——**E0201** である。これらが無ければ、綴り間違いは補完に飲み込まれ、テストは空 route に対して走る — 緑のまま、避けようとした分岐を実行しながら。`route` のレコードが書いたフィールドの値は、seed でも `expect.slots` でも `slots-equal` でも、標準の `Route`（[§3.2](./routing.md#_3-2-current-route-state)）におけるそのフィールドの型の値でなければならず、そうでなければ [§8.1.1](#_8-1-1-the-names-a-test-body-writes) のとおりその位置で型エラーになる — この slot が持つのはランタイムの route であり、プログラムが独自の `type Route` を宣言することはできない（[E0231](./errors.md#e0231-reserved-type-name)）。補完が埋めるのは書かれなかったフィールドだけなので、`hash: "top"`（`Some("top")` のつもり）や `params: {"id": 7}` は、この検査がなければ書いたとおり reducer に届く: アプリが決して居ることのない route である。

`expect.slots` は比較する slot を列挙するものであり、書かれなかった slot は比較されない。したがって seed した route を毎回書き直す必要はなく、テストの主題であるときは他の slot と同様に表明できる。ただし列挙された slot の値は**完全なキー集合で厳密に照合**される（[§8.2.2](#_8-2-2-wildcards)）ため、`expect` に `route` を書くときは record 全体を書く: `expect.slots` や `slots-equal` の `route` レコードが標準の `Route` のフィールドを欠くと **E0214** であり、欠けたフィールド 1 つにつき 1 件、レコードの位置に報告する。期待値は補完されないので、`path` だけを書いたレコードは reducer が残す route と決して一致しえず、この検査がなければ check が `ok` を返したままテストは毎回失敗することになる。`reducer-test` では、表明しない各フィールドにワイルドカードを書ける（`hash: <any-id>`）。

## 8.3 Property テスト {#_8-3-property-tests}

```kumiki fragment
test toggle-is-involution =
    property-test
        for-all = {todoId: TodoId, todos: Map(TodoId, Todo)}
        given = {slots: {todos: todos}, event: {type: ui.click, target: TodoRow, el: {todoId: todoId}}}
        invariant = run-reducer(toggle).run-reducer(toggle).slots.todos == todos
```

### 8.3.1 構文

```
property-test ::= 'property-test'
                  'for-all'    '=' record-lit       ; 生成する変数
                  'given'      '=' '{' (property-given (',' property-given)*)? '}'
                  'invariant'  '=' expr
                  ('count'     '=' int)?            ; 試行回数、1 以上（デフォルト 100）
                  ('shrink'    '=' bool)?           ; 失敗時の最小化（デフォルト true）

property-given ::= 'slots' ':' record-lit | 'event' ':' event-lit
```

`count` は 1 以上の整数である。ケースを 1 つも走らせない property は何も assert しておらず、`steps` のないシナリオと同じく成功を返してはならない（[§8.10](#_8-10-the-three-layers-of-tooling-verification)）。そのため `count = 0` は、何も検査しないまま通るテストではなく parse error になる。`0.5` や `-3` もケースの個数ではなく、1 と読まれても `Float` である `1.0`（[language.md](./language.md)）も同じである。いずれもリテラルの位置で、書かれたとおりに示す同じ parse error になる：`property-test "<name>" count must be a whole number, 1 or more (got 0.5)`。ランナーも渡された `count` を同じ規則で検査するので、parser を経ずに届いたテスト定義は、何も検査しないまま通るのではなく、ケースを 1 つも走らせずに失敗する（`expected: count is a whole number, 1 or more`、`actual: count = 0`）。

`run-reducer(name)` は reducer が残す状態 `{slots: {…}}` を返し、その `slots` はプログラムが宣言した slot（とランタイムの `route`）で型付けされる。これを通した読み取りは slot そのものの読み取りと同じように検査される: `Set(Int)` に対する `run-reducer(add).slots.tags.to-list` はキーが数値として読み戻される `List(Int)` であり（[標準ライブラリ §2.2.2](./stdlib.md#_2-2-2-set-t)）、プログラムが宣言していない slot 名は、property を反例として失敗させる `undefined` ではなく [E0108](./errors.md#e0108-undef-member) になる。

連鎖して書く `.run-reducer(name)` はレシーバから手順を始めるので、レシーバは状態全体、つまり `run-reducer(name)` が返す型でなければならない：直前の手順（`run-reducer(add).run-reducer(remove)`）、`let` が束縛するか `if` または `match` が選ぶ手順、またはテーブル全体——宣言された slot と `route` をちょうど——を書いたレコードであり、レコードの場合は `given.slots` の代わりにそれから手順が始まる。そのレコードの値は `given.slots` の seed と同じく検査される：`Set` の slot にはリストリテラルを書け、`route` にはテストが必要とするだけのフィールドを書けば、残りは seed と同じくランタイムが空のルートから補う。それ以外のレシーバ——`Int`、`Text`、`{}`、手順の `slots`、slot を書き漏らしたかプログラムが宣言していない slot を書いたレコード、状態全体でない `if` や `match` の分岐、チェッカーが型を決められない値——は、書かれた位置で [E0201](./errors.md#e0201-type-mismatch) となる。そうしたレシーバから手順を進めると、レシーバが持たない slot を宣言された既定値で読むことになるためである。試行の開始時の slot は `given.slots` で seed する。

`run-reducer` のバッチを refinement が拒否した試行は**失敗する**（[batching](./runtime.md#a-batch-commits-all-or-nothing)）。バッチはコミットされていないので、そのステップには返す状態が無い。開始時の状態に対して invariant を読めば、起きていないステップについて性質が成り立ってしまう。下の `inc` は `count` を 3 より先へ進められず、拒否されたステップが開始時のテーブルを返していたなら、`n` が 3 の試行で `run-reducer(inc).slots.count >= 0` が成り立ってしまう：

```kumiki snippet
slot count : Int where between(0, 3) = 0
reducer inc on=ui.click(IncBtn) do= count := count + 1
tile IncBtn = button(text="+1")

test inc-stays-in-range =
    property-test
        for-all   = {n: Int where between(0, 3)}
        given     = {slots: {count: n}, event: {type: ui.click, target: IncBtn}}
        invariant = run-reducer(inc).slots.count >= 0
```

失敗は反例 — 同じように拒否される試行だけを通って縮小される（[§8.3.2](#_8-3-2-generators)） — と拒否を伴い、拒否は reducer と、拒否された書き込みを名指しする：

```
FAIL  inc-stays-in-range (1 cases, 2ms)
  expected: invariant holds for all generated inputs
  actual:   counterexample (case 1/100): {"n":3} — reducer "inc" was rejected: slot "count" cannot hold 4 (between(0, 3))
  diff at:  (property)
```

したがって property が成り立つのは、どの `run-reducer` のバッチもコミットされた試行の上だけである。バッチが拒否されたときに何が起きるかを表明するには reducer テストを書く。その `expect` は拒否されたバッチが残す slot を名指しする（[§8.2.3](#_8-2-3-the-batch-rule-applies-here-too)）。property を拒否から切り離すには、reducer が受け入れる入力を生成する（`n: Int where between(0, 2)`）。

panic した試行と throw した試行も**失敗する**。`run-reducer` が実行する reducer が throw した場合も、空のリストに対する `xs[0]` のように invariant そのものが throw した場合も同じである。これは invariant が偽である場合と区別される。縮小は同じように失敗する試行だけを通る：panic した試行は panic する試行だけを、throw した試行は throw する試行だけを通って縮小され、どちらも invariant が偽になるだけの試行へは移らない（[§8.3.2](#_8-3-2-generators)）。反例の行の末尾には、縮小後の試行が投げたものが付く：panic なら `— panicked: <message>`、それ以外の throw なら `— threw: <message>` である。投げられた値がエラーでなければ、テキストとして書かれる。invariant が偽なら、反例の後には何も付かない。下の `inc` は `count` が 5 を超えると panic する：

```kumiki snippet
slot count : Int = 0
reducer inc on=ui.click(IncBtn) do= if count > 5 then panic("count too big") else count := count + 1
tile IncBtn = button(text="+1")

test inc-panics =
    property-test
        for-all   = {n: Int where between(6, 50)}
        given     = {slots: {count: n}, event: {type: ui.click, target: IncBtn}}
        invariant = run-reducer(inc).slots.count == n + 1

test invariant-false =
    property-test
        for-all   = {n: Int where between(0, 5)}
        given     = {slots: {count: n}, event: {type: ui.click, target: IncBtn}}
        invariant = run-reducer(inc).slots.count == n + 2
```

```
FAIL  inc-panics (1 cases, 2ms)
  expected: invariant holds for all generated inputs
  actual:   counterexample (case 1/100): {"n":6} — panicked: count too big
  diff at:  (property)
FAIL  invariant-false (1 cases, 1ms)
  expected: invariant holds for all generated inputs
  actual:   counterexample (case 1/100): {"n":0}
  diff at:  (property)
```

### 8.3.2 ジェネレータ {#_8-3-2-generators}

各型は自動生成器を持つ：

| 型 | デフォルト生成 |
|---|---|
| `Int` | -1000 ~ 1000 |
| `Float` | -1000.0 ~ 1000.0 |
| `Text` | 0~50 文字、ASCII |
| `Bytes` | 0~50 バイト、各 0~255 |
| `Bool` | true/false |
| `List(T)` | 0~10 要素 |
| `Map(K, V)` | 0~10 要素 |
| `Set(T)` | 0~10 要素 |
| `Option(T)` | 50% None / 50% Some |
| `Result(T, E)` | 50% Ok / 50% Err |
| `Unit` | `()` |
| `Tuple(T1, …, Tn)` | 各要素をそれぞれの生成器で |
| `nominal T` | T の生成器 |
| `refinement T where p` | p に制約された T を生成する |
| record `{…}` | 各フィールドを再帰的に生成する |
| union | ランダムな variant、ペイロードを再帰的に生成する |
| `G(A1, …, An)` | G の本体。パラメータは引数として生成する |
| 再帰型 | その本体を、有界の深さまで（下記） |

`for-all` の値はどれもその型の値であり、全体が組み立てられる — タプルの各要素とレコードの各フィールドは、それぞれ自身の生成器で、そこに重ねられたすべての refinement の下で生成される（`regex` は除く。下の注記を参照）。したがって `p: Tuple(Text, Int where negative)` は常に、後半が負のペアであり、`type Pos = Int where positive` に対する `n: Pos where between(-5, 5)` は 1 から 5 の間である。生成器が組み立てられない型は、プログラムの検査時に、それを名指す `for-all` フィールドで拒否される（[E0715](./errors.md#e0715-for-all-no-generator)）— 型のどこかに、`File` または `EffectId`（プラットフォームか `emit` だけが作る）、有限の値を持たない再帰型（`type Inf = {v: Int, next: Inf}`）、型引数を深く入れ子にするジェネリック（`type Grow(T) = Stop | Deeper(Grow(List(T)))`。ステップごとに新しい型になる）、どの値も通らない refinement（`Int where positive where negative`）を含む型である。別の引数で再び出会うジェネリックや、型引数を入れ替えるジェネリックは生成される：出会う適用はそれぞれ 1 つの型である。試行の値のどの部分も代用品ではない。

再帰型は有界の深さまで生成される。型の中へ 4 ステップまでは、どの選択もランダムに行われる。それを越えると、各選択は最も早く終わる道を取る — それ以降のステップが最も少なくて済む variant や `Result` の結果、`None`、空のコレクション。`type Tree = Leaf | Node(Int, Tree)` は `Node` が高々 4 段の木を生成し、`type Chain = {v: Int, next: Option(Chain)}` は `None` で終わる鎖を生成し、互いを保持し合う 2 つの型は、どちらかが終われるところで終わる。再帰型は有限の値を少しでも持つならこうして終わる。1 つも持たないものは E0715 の対象である。再帰型の中のコレクションは、最上段で高々 10 要素、型の中へ 1 ステップ進むごとにその半分（5、2、1、そして 0）を保持するので、2 つのコレクションを同時に通って再帰する型も小さく収まる。

refinement は棄却サンプリングではなく基底の生成器への制約として畳み込まれる。`between(a, b)` は数値範囲を、`nonempty` / `len-*` は文字列長を、`positive` / `negative` は符号を制約する。`email` / `url` / `uuid` は**形**として畳み込まれ、生成器はその形の実例を組み立てる。したがって生成された値は、ランタイムが書き込みに対して適用するのと同じチェックを通る（[言語 §1.3.3](./language.md#_1-3-3-登録済み-refinement-述語)） — これらを無視する生成器は、アプリが取り得ない状態の上で性質を検査してしまう。`one-of` は列挙されたリテラルから生成する。重ねた refinement は互いを狭める：境界は 2 つのうち厳しい方、`one-of` は列挙した値のうち他の refinement が通すものだけを残し、形は他が許す長さで組み立てる。畳み込める制約がない唯一の述語が `regex` である。任意のパターンから生成することは、パターンに照らして検査することとは別の問題だからである：`regex` で refine された型に対する `for-all` は基底型を無制約に生成するので、その変数をパターンに合う値を列挙した `one-of` から生成するか、ケースを reducer-test として書く。生成は**シード付き**であり（既定値はテスト名のハッシュ）、失敗したケースは実行をまたいで正確に再現する。

失敗時、反例は**縮小**され（`shrink = false` で無効化）、その型の値であり続け、refinement が生成器に与える定義域の中にある最小の値へ向かう。したがって報告される反例は、試行が実行されえた値である。数値は 0 へ、refinement が 0 を除外するときは 0 に最も近い境界へ向かう：`positive` → 1、`negative` → -1、`between(5, 10)` → 5、`positive` な `Float` → その生成器が引く最小の値。テキストは許される最短の接頭辞へ向かう：制約がなければ `""`、`nonempty` なら 1 文字、`len-gt(3)` なら 4 文字であり、`len-eq` のテキストは長さを保つ。`email` / `url` は、生成されたときの形のまま語ごとに、半分に、または 1 文字ずつ短くなり、各語が 1 文字になるまで縮む（`q@k.example.com`。長さの refinement が隣にあれば `q@k.c`）。最短の長さを下回らないので、`""` にはならない。長さの refinement が隣にある `url` は、長さに応じて 3 つの形のいずれかで生成され（22 文字以上なら `https://h.example.com/p`、9〜21 文字なら `https://h`、8 文字以下なら `s://h`）、縮小してもその形を保つ。形が長さを固定する `uuid` は生成されたまま報告される。`Bytes` は自身の接頭辞を通って空の `Bytes` へ向かう。各段階で空・前半・最後の 1 バイトを除いたもののいずれかへ縮み、最後の 1 バイトを除くと通る失敗接頭辞で止まる。残るバイトは生成されたときの値のままである。`one-of` の値は自分より前に列挙されたリテラルを通って先頭へ向かい、列挙の外には出ない — リテラルが 1 つなら動かない。ほかの値からなる値は、部分より先に全体が縮小される：コレクションは減らせる要素を減らし、`Some` は `None` になり、再帰型の値はその内側にある同じ型の値のいずれかになり、再帰型の内側の union の値は、再帰が終わる、ペイロードを持たないヴァリアントになる。続いて、残った各部分がそれぞれ自身の型に従って縮小される：レコードのフィールド、タプルの要素、リストの要素、マップの値、`Some`・`Result`・union のヴァリアントのペイロードである。レコードとタプルはどの部分も失わず、`Result` は結果の種別を、それ以外の union の値はヴァリアントを保つ。セットの要素、マップのキー、`Bool` は生成されたまま報告される。`type Tree = Leaf | Node(Int, Tree)` について、`Leaf` でしか成り立たない性質は `Node(0, Leaf)` を報告する。

縮小は、生成されたケースの失敗の仕方を保つ。invariant が偽になったケースは、invariant が偽であり、どの `run-reducer` のバッチもコミットされたケースだけを通って進む。拒否されたケース（[§8.3.1](#_8-3-1-構文)）は、同じように — 同じ reducer で、同じ slot について、同じ述語で — 拒否されるケースだけを通って進み、縮小後のケース自身の拒否とともに報告される。panic したケースは panic するケースだけを、それ以外のものを throw したケースは throw するケースだけを通って進む。`count : Int where between(0, 100)` のとき、`n: Int where between(0, 100)` に対する `run-reducer(dec).slots.count > 10` は両方の仕方で失敗する。`dec` がコミットされた生成ケースは `{"n":1}` へ縮小され、`dec` が拒否される `{"n":0}` へは決して縮小されない。

`invariant` の中の `run-reducer(name)` は、`given` のイベントを使って現在の `{slots}` 状態に reducer を適用し、次の状態を返す。次の状態は slot テーブル全体である — 宣言された既定値と seed された `route`（[§8.2.5](#_8-2-5-the-route-slot)）、次に `given.slots`、その上に reducer の書き込み。したがって、試行が seed も書き込みもしない slot は、reducer テストと同じくその既定値を読む。手順は連鎖でき（`run-reducer(toggle).run-reducer(toggle).slots.todos`）、各手順は直前の手順が返したテーブル全体から始まる。refinement がバッチを拒否した手順は状態を返さず、試行はその拒否とともに失敗する（[§8.3.1](#_8-3-1-構文)）。

型に付けた refinement が生成される値を狭める：

```kumiki snippet
test foo =
    property-test
        for-all = {x: Int where between(0, 100)}
        ...
```

## 8.4 Tile snapshot テスト {#_8-4-tile-snapshot-tests}

tile の構造を期待値と比較：

```kumiki fragment
test counter-display =
    tile-test App
        given = {slots: {count: 5}}
        expect = column(
                   heading("Count: 5"),
                   row(DecBtn, ResetBtn, IncBtn))
```

snapshot は深い構造比較。クラス名やスタイルは比較対象外（明示指定したものだけ）。

比較するのは、期待するノードの `kind`、順序どおりの `children`、そしてそのノードが持つ**すべての内容フィールド**である。内容フィールドとは、ビルトインがノードに載せるフィールド（`text`、`image` の `src`、`link` の `to`、`input` の `value`、`check` のチェック状態、`select` の `options`）と、それ以外にそのノードが書かれた名前付き引数（`image` の `alt`、`button` の `disabled` や `variant`、`aria-*` のラベル、`data-*` 属性、`id` など）である。期待するノードが持たないフィールド（`input(value="x")` は `placeholder` を述べていない）は比較しないので、いくつものフィールドを描くタイルの 1 つだけを snapshot で主張できる。各フィールドは `reducer-test` が値を比較するように比較し（[§8.2.2](#_8-2-2-wildcards)）、`NaN` は `NaN` に一致する。

期待するノードに何が書かれていても、次のものは比較しない：

- `{…}` ブロック：スタイル、クラス、そこに書いたそれ以外のプロパティ。`column(…) {pad: "sm"}` は余白について何も主張しない。プロパティを比較したいときは名前付き引数で書く。ただし値 builtin の内容は例外である：`label`・`link`・`editable` の `{text: …}`、`image` の `{src: …}`、`icon` の `{name: …}` は `text=`・`src=`・`name=` と 1 つの引数なので（[言語 §1.7.1](./language.md#_1-7-1-構文)）、`label() {text: "A"}` は `label(text="A")` と同じく `text: "A"` を主張する；
- ハンドラ（`onClick=…` と、`ui.*` の購読が結びつける reducer）；
- ノードが持つ同一性と配線：`key`（`{key: …}` で書いたもの、または `for` の暗黙のキー）、コントロールの `bind`、リンクの `prefetch`。

ビルトインは、引数を省いたときにもいくつかのフィールドを補う。期待するノードはそれを他のフィールドと同じように持つ。したがって `check()` はチェックされていない check であり、`details(text("x"))` は空の summary を主張する。別の値を主張するには、その引数を書く：

| ビルトイン | 引数を省いたときに持つもの |
|---|---|
| `text`、`heading`、`button`、`label`、`link`、`markdown`、`code`、`editable` | `text: ""` |
| `link` | `to: ""` |
| `image` | `src: ""` |
| `icon` | `name: ""` |
| `check`、`switch` | チェックなし |
| `select` | `options: []` |
| `list` | `ordered: false` |
| `details` | `summary: ""` |
| `error` | `field: ""` |
| `modal`、`drawer`、`popover` | `open: true` |

`aria-*` の属性は、どう書かれていても（`aria-label="…"`、`aria` マップ、実際のタイルの `{…}` ブロック）1 つずつ別のフィールドである。`button(text="x", aria-label="Close")` はラベルを主張し、タイルが同時に描く `aria-describedby` については何も述べない。そのパスは `button.aria-label` である。`data-*` 属性も同じく 1 つずつのフィールドで、どちらも属性が持つテキストとして比較するので、`data-active=true` は `data-active="true"` を述べる。`check` / `switch` のチェック状態は、それを決める引数の名前 `value` で報告する。

不一致はフィールドのパスと値の矢印（`image.src  "/a.png" -> "/b.png"`）で報告する。`expected:` / `actual:` の行は比較したフィールドだけを表示する。実際のノードには同じ位置の期待するノードが述べるフィールドを表示するので、実際のノードだけが持つ `placeholder` や `bind` は表示されない。

描画中に panic する tile は、そのテストを**予期しない panic** として失敗させる。示す行は reducer-test が panic した reducer に示すものと同じで（[§8.2.4](#_8-2-4-expecting-a-panic)）、期待した値として snapshot を示す：

```kumiki fragment
slot items : List(Int) = []
tile First = heading("First: " + items[0].show)

test first-shows =
    tile-test First
        given  = {slots: {items: []}}
        expect = heading("First: 1")
```

```
FAIL  first-shows
  expected: heading("First: 1")
  actual:   panic: "Index 0 is out of range for a List of length 0"
  diff at:  (unexpected panic)
```

tile-test はターゲットの本体を描画するので、ターゲット自身の `error-boundary=` は適用されず、その panic はやはり予期しない panic になる。本体が描画する tile は自分の境界を保ち、比較されるのはそのフォールバックである。tile-test はこの panic を期待できない。`expect` は tile であり、panic を書くセクションが無いので、panic を期待できるのは reducer-test だけである。このように報告されるのはターゲットの描画で起きた panic だけである：テスト自身の `given` と `expect` は描画とは別に評価されるので、そのどちらかで起きた panic はテスト本体が投げたものであり、`error:` 行で報告される（[§8.7.1](#_8-7-1-output)）。

```
tile-test ::= 'tile-test' identifier
              'given'  '=' '{' (tile-given (',' tile-given)*)? '}'
              'expect' '=' tile-expr

tile-given ::= 'slots' ':' record-lit | 'in' ':' expr
```

`given.in` はターゲットの引数である。そしてターゲットはプログラムが定義した tile でなければならない——生成されるテストはターゲットに `App._tilesById` 経由で到達し、そこにはユーザ定義の tile しか入っていないので、組み込み tile はターゲットになれない（[E0105](./errors.md#e0105-undef-tile)）。`tile-test` はそのターゲットを tile 本体と同じように適用する——`App._tilesById["<T>"]` に `given.in` を渡す——ので、`in=` を宣言しているターゲットには 1 つ必要、宣言していないターゲットには渡してはならず、いずれの場合も値は宣言された型と照合される：

```kumiki fragment
tile Greeting in=Text = heading("Hi, " + $1)

test greeting-renders-input =
    tile-test Greeting
        given  = {slots: {}, in: "Ada"}
        expect = heading("Hi, Ada")
```

個数の不一致は [E0213](./errors.md#e0213-call-arity-mismatch) である——引数の個数を間違えて呼ばれた tile と同じ code、同じ文言であり、これもそういう呼び出しの 1 つだからである。宣言された型が受け付けない値は、他のどの呼び出し位置とも同じく、値自身の位置での [E0201](./errors.md#e0201-type-mismatch) である。

これらの検査が無かったとき、ターゲットの宣言する `in` を省いた `tile-test` は tile を `undefined` に適用し、それを最初に読んだ時点でテスト名も位置も code も無い素の `TypeError` を投げていた。これを捕まえるものは無いので、同じファイルの他のテストも結果ごと失われた。`in=` を宣言していないターゲットに渡した `in` は捨てられ、snapshot はその値を一度も見ていない描画と比較していた。そして*型の違う* `in` はさらに静かで、個数だけでは足りなかった理由がこれである：`show` はそれを、値が無い場合とまったく同じく空文字列として描画するので、snapshot は「中身が空のラベル」と区別の付かないものと比較して通ってしまう——どの tile 呼び出しも作れない形を主張したまま。

## 8.5 Effect mock {#_8-5-effect-mock}

effect の戻り値を差し替える：

```kumiki fragment
test loadUser-success =
    reducer-test fetchUser-flow
        given = {
            slots: {users: {}},
            event: {type: ui.click, target: LoadBtn, el: {userId: "u1"}},
            mocks: {
                loadUser: ok({id: "u1", name: "Alice", email: "a@x.com"})
            }
        }
        expect = {
            slots: {users: {"u1": Loaded({id: "u1", name: "Alice", email: "a@x.com"})}},
            effects: []
        }
```

`mocks: {effect-name: ok(value) | err(error) | delay(ms, ok(value))}` で任意の effect の結果を差し替える。[標準 effect](./stdlib.md#_2-6-標準-effect)（`toast`、`log`、`navigate` など）の結果も差し替えられる。標準 effect は `Unit` を返すので、`mocks: {toast: ok(())}` が `toast.ok` の reducer を走らせる。失敗は `{message: Text}` なので、`mocks: {toast: err({message: "no banner"})}` が `toast.err` の reducer を走らせる。mock のキーは、宣言されたものか標準の effect を名指さなければならない（そうでなければ **E0104**）。

outcome は payload を 1 つ運ぶので、`ok(...)` と `err(...)` はちょうど 1 つの引数を取る。`Unit` の側ではそれは `()` であり、`in=Unit` の effect の emit のように `ok()` とは書かず、`ok(())` と書く。`delay(...)` はちょうどミリ秒と outcome 1 つを取る。それ以外の個数はその呼び出しでの [E0213](./errors.md#e0213-call-arity-mismatch)（`Mock "<form>" for "<effect>" expects <n> argument(s) but got <m>`）である。検査がなければ、余分な引数は何も言わずに捨てられ、足りない payload は `null` として `.ok` / `.err` reducer に届く。そのとき `err()` は、`Text` で失敗する `storage.*`・`session.*`・`indexed.*` の effect ではテキスト `"null"` を、それ以外では `null` そのものを届けることになる。`Unit` の側の `()` も `null` なので、そこでの検査は書き方を `ok(())` 1 つに保つ。呼び出しの個数が誤っていても、どの引数の名前も解決され、`delay` の個数を超えた outcome は呼び出しではなく outcome として読まれる。payload を effect の `out=` の片側に照らすのは、その呼び出しの個数が正しいときだけである。`episode-test` の `ok(...)` / `err(...)`（[§8.6](#_8-6-episode-replay)）も同じ規則に従う。`delay` のミリ秒は数なので、その `delay` の呼び出しの個数が正しいときにだけ `Int` に照らす。`delay("2s", ok(()))` は `"2s"` での [E0201](./errors.md#e0201-type-mismatch) であり、そこに `true` や `1.5` を書いても同じである。`delay(ms, …)` は直ちに解決する。テストでは時間が仮想で実際には待たず、結果は emit 順に処理するので、`0` や負の数を含め、どの `Int` も通り、`Duration.s(2)` のような `Duration` もミリ秒の数なので通る（[標準ライブラリ §2.2.9](./stdlib.md#_2-2-9-duration)）。

mock のある effect が emit されると、その結果がその effect の `.ok` / `.err` reducer に届く。mock の `value` は reducer の 1 番目の bind に、その結果が答える emit の入力は 2 番目の bind に入る。`HttpError` で失敗すると宣言した effect の、mock された `err` の `status` を `app.http` が振り向けるとき（`on-401` / `on-403` / `on-5xx`、[認証](./http.md#_6-3-認証)）は、その `err` は名指された reducer にも、effect 自身の `.err` reducer の後に同じ bind で 1 回だけ届き（その `.err` reducer の 1 つであれば、もう一度は届かない）、その reducer の emit もループに加わる。マウントでも同じである。どの `.err` reducer にもそうした reducer にも届かない mock の `err` は、黙って通らずにテストを失敗させる（[標準ライブラリ §2.5](./stdlib.md#_2-5-standard-capabilities) の失敗を黙らせない約束）。

この連鎖は、テスト対象の reducer と、panic を知らされる `app.error` の reducer を含めて、最大 10000 個の reducer を走らせる。そこでまだ走らせるものがある連鎖 — 毎回答える mock のもとで自身の effect を再び emit する `.ok` reducer — は静止することがないので、そこで止められ、`expect` が何を挙げていてもテストを**失敗**させる。止まった時点の slot を、連鎖が終わったかのように判定することはしない。`actual` は次に走るはずだった reducer を名指す：

```
FAIL  save-loop (Nms)
  expected: the effect chain ended
  actual:   effect chain still running after 10000 reducers — stopped, "saved" not run
  diff at:  (effect chain cut)
```

`kumiki replay` と `episode-test` も、replay する連鎖を同じ数で止める（[§8.6](#_8-6-episode-replay)）。

mock は effect の結果の代わりに置かれるので、その結果と同じように読まれる。`.kumiki` のテストでは checker が先に payload を見て、effect の `out=` の片側に照らす（[§8.1.1](#_8-1-1-the-names-a-test-body-writes)）。`storage.*` / `session.*` / `indexed.*` の effect は `Text` で失敗するので、そこへの `err({message: "blocked"})` は **E0201** であり、テストは `err("blocked")` と書く。checker が見ない値 — [`kumiki replay --mock`](./runtime.md#_10-5-3-replay) の JSON payload や、`from-log` で replay される記録済みの `effect-end`（[§8.6](#_8-6-episode-replay)） — は、そうした effect では、その effect が provider の err 値を読むのと同じ読み方で読まれる（[標準ライブラリ §2.5](./stdlib.md#_2-5-standard-capabilities)）。scenario の effect スクリプトと同じである（[§8.10](#_8-10-the-three-layers-of-tooling-verification)）：`Text` は書いたとおり、`Text` の `message` を持つレコードはそのフィールド（`{"message": "blocked"}` は `"blocked"`）、それ以外はその JSON テキスト。したがって mock の下でも、アプリには決して入れられない値を `Text` の slot が持つことはない。それ以外の capability への `err`（`HttpError` や、カスタム capability 自身の `E`）は、書いたとおり `.err` に届く。

## 8.6 Episode replay

実運用で記録した episode log を再生して結果を検証：

```kumiki fragment
test bug-2026-05-21 =
    episode-test
        load    = "fixtures/episode-2026-05-21.log"
        mocks   = {
            loadUser: from-log,        # ログに記録された結果をそのまま返す
            persist:  ignore
        }
        expect  = {
            slots-equal: from-log,     # 最終 slot がログの記録と一致
            no-panics: true
        }
```

```
episode-test ::= 'episode-test'
                 'load'   '=' string
                 'mocks'  '=' '{' (identifier ':' mock-policy (',' identifier ':' mock-policy)*)? '}'
                 'expect' '=' '{' (episode-expect (',' episode-expect)*)? '}'

mock-policy    ::= 'from-log' | 'ignore' | 'ok' '(' expr ')' | 'err' '(' expr ')'
episode-expect ::= 'slots-equal' ':' (record-lit | 'from-log')
                 | 'no-panics' ':' 'true'
                 | 'no-errors' ':' 'true'
```

`slots-equal: from-log` は最終 slot をログが記録した値と比較する：各 slot について、ログが episode を並べた順で、その slot を名指す最後の `slot-diffs` エントリの `after` である。レコードを書けば、比較する slot とその期待値をそれで名指す。`volatile` な slot はログに書かれないので（[store 層の構文](./language.md#_1-4-1-構文)）、`from-log` はそれを比較から外す。古いログがその slot への書き込みを記録していても同じである。それ以外の slot は、ログがその slot について最後に記録した値を、ログが一度も書かなかったときは初期値を期待される。レコードは、名指したすべての slot を `volatile` かどうかにかかわらず比較する。どちらでも各 slot は `reducer-test` が値を比較するように比較し（[§8.2.2](#_8-2-2-wildcards)）、`NaN` は `NaN` に一致するので、どの episode も書かない slot は何を持っていても初期値に一致する。

ログの episode は、`kumiki replay` と同じく、ログに並んだ順 — trigger が始まった順 — に 1 つずつ丸ごと replay される（[runtime.md §10.5.3](./runtime.md#_10-5-3-replay)）。したがって、実行が後の trigger より後に受け取った effect の結果は、replay ではその trigger より先に `.ok` / `.err` reducer に届き、その reducer がその trigger の書いた値から計算する slot は、ログの記録とは異なる値で終わることがあり、テストは失敗する。その reducer と後の trigger の両方が書く slot では失敗しない：ログでは trigger の diff が reducer の diff より後に来るので、`from-log` は trigger の値を期待し、replay もその値で終わるため、実行が reducer の値で終わっていてもテストは通る。

bind したコントロールが書いた slot は、その書き込みの `bind` step に記録される（[runtime.md §10.5.1](./runtime.md#_10-5-1-structure-of-an-episode)）。`from-log` は reducer の書いた値を `reducer` step から読むのと同じく、その値をその step の `slot-diffs` から読む。したがって、どの reducer も後に続かない入力で終わるログは、フィールドの slot を入力された値で期待し、書き込みをやり直す replay もそこで終わる。

`app.error` reducer が書いた slot も、ほかの slot と同じく比較される。replay は、replay した reducer の panic と replay が拒否する emit を、実行が伝えたとおりに `app.error` reducer に伝える（[ランタイム §10.5.3](./runtime.md#_10-5-3-replay)）ので、失敗を slot に残すプログラムは、実行が記録した値へと replay される。`app.error` に伝えても panic を処理したことにはならないので、`no-panics: true` はそれでも失敗させる。

`no-panics: true` は replay した reducer が panic したとき、あるいは replay が emit を拒否したときに（[runtime.md §10.5.3](./runtime.md#_10-5-3-replay)）、`no-errors: true` は effect の `err` がどの `.err` reducer にも届かないときに（[標準ライブラリ §2.5](./stdlib.md#_2-5-standard-capabilities)）テストを失敗させる。それが禁じるものを許すなら、キーを書かない：どちらも取る値は `true` だけで、`false` やそれ以外の `Bool` は [E0718](./errors.md#e0718-test-expects-nothing) である。`{}` の `expect` や、唯一のキーが `slots-equal: {}` の `expect` は何も比較しないので、[W0221](./errors.md#w0221-test-verifies-nothing-warning) が報告する。ランナーはまずログに episode があり、そのすべてが replay され、どの `.ok` / `.err` の入口の reducer についてもログがその結果を持ち、bootstrap のどの `app.init` の emit についてもログがその結果を持ち、reducer に届くその結果を replay がどれも reducer に渡し、`from-log` の mock が答えたどの emit にも記録済みの結果が残っていて（[用途](#_8-6-2-use-cases)）、replay がどの effect の連鎖も終わりまで走らせたこと（後述）を確かめ、次にこの 2 つをこの順に、どちらも `slots-equal` より先に判定し、最初に失敗したものを報告する。panic した reducer は何も書かず何も emit せず、取りこぼされた `err` はどの reducer も走らせないので、そのどちらかが届くはずだった slot は元の値のままになる。先に比較すれば、slot の差分が原因の代わりにその症状を報告してしまう。

```
FAIL  bug-2026-05-21
  expected: no panics
  actual:   ep_0001: Cannot read properties of undefined (reading 'id')
  diff at:  panics
```

どちらも失敗しなければ、食い違った slot がその slot で、期待値と実際値とともに報告される（[出力](#_8-7-1-output)）。

replay が 10000 個の reducer の後で effect の連鎖を止めた episode（[ランタイム §10.5.3](./runtime.md#_10-5-3-replay)）は、`expect` が何を挙げていても `episode-test` を**失敗**させる。`from-log` の mock が答えたどの emit にも記録済みの結果が残っていたことを確かめた後、どの `expect` よりも先に判定する：その slot は連鎖が終わるはずだった値ではなく止まった時点の値なので、slot の差分は症状を報告してしまう。報告は `kumiki replay` と同じくそのような episode をそれぞれ挙げる：

```
FAIL  replay-save-loop (Nms)
  expected: every effect chain ended
  actual:   ep_0001: effect chain still running after 10000 reducers — stopped, "saved" not run
  diff at:  episodes
```

### 8.6.1 episode log の形式

→ [ランタイム](./runtime.md) で詳述。

### 8.6.2 用途 {#_8-6-2-use-cases}

- バグ報告に付随した episode log を fixture にして regression test 化
- モデル / アルゴリズムを変更した後でも同じ入力で同じ結果が出るか確認
- スキーマ変更時に旧 log が migration できるか検証

ログは記録時のプログラムの名前を保持する。入口の reducer — 最初の `reducer` step、または reducer を名指す `panic` step — がプログラムにない episode に対して、`episode-test` は `expect` が何を挙げていても**失敗し**、その報告は episode と reducer を名指す：

```
FAIL  replay-renamed (Nms)
  expected: every episode replayed
  actual:   ep_01M42Z…: no reducer named "inc"
  diff at:  episodes
```

replay にはそのような episode を走らせる手段がなく（[ランタイム §10.5.3](./runtime.md#_10-5-3-replay)）、replay されない episode は panic もエラーも起こさないので、`no-panics` / `no-errors` だけでは、それを何もテストしないものにした改名そのものの上で成り立ってしまう。ログを記録し直すか、reducer にログの持つ名前を付ける。`name` のない入口の `reducer` step も同じように失敗させ、その報告は `reducer step <n> has no name` である。プログラムがもう宣言していない slot を名指す `bind` step（`no slot named "<name>"`）、`slot` のない `bind` step、`reducer` step と同じ episode にある `bind` step も同じように失敗させる。入口の reducer がまったくない `ssr.hydrate` の bootstrap は reducer が 1 つも走らなかった episode であり、ほかの bootstrap と同じく replay される。bind したコントロールの書き込みが記録した episode は、その書き込みを replay する。それ以外の episode に入口の reducer がなければ、`no reducer step` で失敗させる。その理由はランタイム §10.5.3 にある。

episode をひとつも持たないログ（空のファイル、空行だけのファイル、`[]`）も、同じように `episode-test` を**失敗させる**。`expect` が何を挙げていても、そのどれを判定するよりも先である：

```
FAIL  replay-empty-log (Nms)
  expected: at least one episode in the log
  actual:   the log holds no episodes, so nothing was replayed
  diff at:  load
```

何も replay しなければすべての slot は初期値のままであり、それは何も書かなかったログに `slots-equal: from-log` が期待する値そのものである。panic もエラーも起こらないので、再記録の失敗で空になった fixture の上では `from-log`・`no-panics`・`no-errors` はどれも成り立ってしまう。ログを記録し直す。

payload を持たない trigger の episode の入口にある `.ok` / `.err` の reducer — `ssr.hydrate` の bootstrap、あるいは手の編集で payload を失った episode — は、それより前に記録された同じ effect・同じ結果の `effect-end` のうち最後のものの上で走る（[ランタイム §10.5.3](./runtime.md#_10-5-3-replay)）。切り詰められたログのようにその step をログが持たないとき、`episode-test` はやはり**失敗**する。それは replay されなかった episode の後、どの `expect` よりも先に報告され、その報告は episode と reducer を名指す：

```
FAIL  bootstrap-without-its-result (Nms)
  expected: a recorded result for every entry reducer
  actual:   ep_0001: no recorded result for loaded
  diff at:  episodes
```

replay はその reducer を `$1` なしで走らせる（[ランタイム §10.5.3](./runtime.md#_10-5-3-replay)）ので、それが書く slot も起こす panic も、プログラムではなく欠けた値から来る。`no-panics` / `no-errors` はその上で成り立ってしまうか、`no-panics` がプログラムの起こさない panic を名指し、`slots-equal` は、reducer が受け取らなかった結果ではなく、誤った値で終わった slot を名指す。ログを記録し直す。

実行が、プログラムがもう振り向けない失敗の上で走らせた、status に対して `app.http` が名指す reducer — `out=` がもう `HttpError` で失敗しない effect の失敗や、すべての失敗をその status で振り向けていた古いランタイムがそれに渡した失敗の上で走ったもの — も `episode-test` を**失敗**させる。それは次に、どの `expect` よりも先に報告され、その報告は episode・effect・reducer を名指す（[ランタイム §10.5.3](./runtime.md#_10-5-3-replay)）：

```
FAIL  status-handler-on-a-result-no-longer-routed (Nms)
  expected: every recorded result routed as it was recorded
  actual:   ep_0001: recorded result of track is no longer routed to signedOut
  diff at:  episodes
```

episode の途中では、replay はいまのプログラムと同じくその失敗の上でその reducer を走らせないので、`slots-equal: from-log` は変わった振り向けではなく、記録時のその実行が書いた slot を名指す。その失敗の上でそれが入口になった bootstrap は、それでもそこから replay されるので、どの `expect` も、プログラムがもう行わない実行を判定する。いまのプログラムでログを記録し直す。

`ssr.hydrate` の bootstrap の `app.init` の結果も同じように、入口の reducer の結果の後、どの `expect` よりも先に検査される（[ランタイム §10.5.3](./runtime.md#_10-5-3-replay)）。ログが結果を持たない `app.init` の emit は `episode-test` を**失敗**させ、ログが入口の reducer の結果を `app.init` の結果の中に示さないために replay が bootstrap をその reducer だけから走らせ、どの reducer にも渡さなかった結果も同じである。その報告は episode と effect を、あるいは結果を `<effect>.<outcome>` として名指す：

```
FAIL  bootstrap-without-an-init-result (Nms)
  expected: a recorded result for every app.init emit
  actual:   ep_0001: no recorded result for app.init loadUser
  diff at:  episodes

FAIL  bootstrap-trimmed-of-its-entry-result (Nms)
  expected: every app.init result replayed
  actual:   ep_0001: loadUser.ok not replayed
  diff at:  episodes
```

ページに配信された bootstrap の写し、すなわち `"withheld": true` の付いたもの（[ランタイム §10.5.1.1](./runtime.md#_10-5-1-1-bootstrap-episode-ssr-hydration)）は effect の値を 1 つも持たないので、replay は記録された書き込みを行い、reducer は走らせない。hydrate されたページのログの上のテストは、その後の episode をそこから判定し、サーバーで失敗したと写しが述べるものがあれば `no-panics` や `no-errors` で失敗する。それしか持たないログは `episode-test` を**失敗**させる：

```
FAIL  a-page's-bootstrap-alone (Nms)
  expected: at least one episode replayed
  actual:   ep_0001: the copy of a bootstrap a page is served, which holds no effect's value to replay on
  diff at:  episodes
```

連鎖そのものをテストするには、`renderToString` が `onEpisode` に渡す episode を記録する。

どちらの場合も、その結果が届いた reducer は走らなかった。`no-panics` / `no-errors` はその上で成り立ってしまい、`slots-equal` はそれらの reducer が書かなかった slot を名指す。ログを記録し直す。

`from-log` の mock が emit に対して記録済みのものをもう見つけられない場合 — ログがその effect の `effect-end` や `effect-cancel` の step を失った、あるいはプログラムが記録時より多くその effect を emit するようになった、または記録時になかった入力で emit するようになった — も `episode-test` を**失敗**させる。それは上の検査の後、どの `expect` よりも先に報告され、その報告はそのような emit ごとに episode と effect を名指す：

```
FAIL  from-log-with-nothing-recorded (Nms)
  expected: a recorded result for every emit a from-log mock answers
  actual:   ep_0001: no recorded result left for save
  diff at:  mocks
```

その emit は `ignore` のときと同じく結果を受け取らないので、記録された実行がその後に走らせた `.ok` / `.err` の reducer は replay では走らない（[ランタイム §10.5.3](./runtime.md#_10-5-3-replay)）。`no-panics` / `no-errors` は失われた結果の上で成り立ってしまい、`slots-equal` はそれらの reducer が書かなかった slot を名指す。実行がキャンセルした emit や、その policy が捨てた emit には欠けているものがなく、何も失敗させない。結果が出る前に解放された emit — 新しい emit に置き換えられた `debounce` のタイマーや、アプリの dispose がキャンセルした launch — には実行が記録した `effect-cancel` が答え、`throttle` と `once` が捨てた emit には、実行がそれについて何も記録しなかったとおり、何も答えない。いまのプログラムでログを記録し直すか、その effect の結果をすべて捨てることがテストの意図であれば、その mock を `ignore` にする。

## 8.7 ランナー

```bash
kumiki test app.kumiki               # 全テスト実行
kumiki test app.kumiki addsOne       # その名前のテスト
kumiki test app.kumiki 'adds*'       # 名前がそれで始まるテスト
kumiki test app.kumiki --watch       # 変更時に再実行
kumiki test app.kumiki --coverage    # カバレッジ (reducer/effect/tile 単位)
```

各実行は渡されたファイルの `test` 定義だけを報告する。ひとつのプロセスでプログラムを次々に読み込む `--watch` の再実行や MCP の `kumiki_test` も同じである。`--watch` は、プログラムを保存するたびにテストを実行し直す。`kumiki replace` や多くのエディタのように、ファイルを別のファイルで置き換える保存も含む。一回の保存がファイルに何度触れても、実行は一回である。ファイルが無いときやコンパイルできないときのように実行が失敗しても、監視は終わらない。`test` を持たないファイルは何も報告しない。フィルタがなければ、`kumiki test` は `no tests found` と出力し、`kumiki_test` は空の `results` を返す。フィルタがあれば、`kumiki test` は stderr に `no tests match "<filter>"` と出力して `1` で終了し、`kumiki_test` は空の `results` を `isError` 付きで返す。

`--coverage` を付けると、報告の最後に、プログラムの reducer・effect・tile のうちテストが実行したものの数と、実行しなかったものの名前が出る。reducer は、reducer-test が対象にしたとき、property-test の `invariant` が `runReducer` で走らせたとき、またはテストが effect をその reducer が宣言された結果で mock したときに数える。`from-log` の mock は両方の結果で答える。別名を介してでも `HttpError` で失敗すると宣言された effect の mock した失敗は、`app.http` がその status に名指す reducer ([認証](./http.md#_6-3-認証)) も、実行がそれを振り分けるのと同じく数える。401 なら `on-401` の、403 なら `on-403` の、500 以上なら `on-5xx` の reducer である。`err` の mock のレコードリテラルが `status` を書いていれば、その status に対するものを数え、それ以外の `err` の mock や `from-log` の mock なら `app.http` が名指すものをすべて数える。ほかの effect の失敗は、その値が `status` を持っていても、そのどれも数えない。effect はテストが mock したときか、数えた reducer が emit するときに数え、tile は tile-test が対象にしたときに数える。

### 8.7.1 出力 {#_8-7-1-output}

```
PASS  addTodo-basic        (1ms)
PASS  toggle-is-involution (100 cases, 23ms)
FAIL  counter-display
  expected: column(heading("Count: 5"), row(...))
  actual:   column(heading("Count: 0"), row(...))
  diff at:  [0].text  "Count: 5" -> "Count: 0"
```

レポートに出る値 — reducer-test や `episode-test` の `expected` / `actual` 行、property-test の反例、値の矢印の両辺、シナリオの `state` の失敗行の両方の値（[§8.10](#_8-10-the-three-layers-of-tooling-verification)）、`kumiki_run_scenario` が返す `final state` 行 — は JSON で書く。そのため `Text` は引用符付きのままで、`"5"` と `5` は見分けがつく。JSON に表記のない値が二種類あり、それらは `.show` と同じ形で書く（[標準ライブラリ §2.2.7](./stdlib.md#_2-2-7-int-float)）。`Bytes` はその base64 テキストを引用符で囲んだもの（[§2.2.10](./stdlib.md#_2-2-10-bytes)）、有限でない `Float` は `NaN`・`Infinity`・`-Infinity` である。`Bytes.from-bytes([168])` を期待した reducer-test で reducer が `Bytes.from-bytes([1, 2])` を書けば `diff at:  slots.blob  "qA==" -> "AQI="` と報告され、`1.0 / 0.0` を期待したところへ `-1.0 / 0.0` が書かれれば `Infinity -> -Infinity` と報告される。シナリオの `state` も `Bytes` を同じ形で期待する。`"blob": "AQI="` は `Bytes.from-bytes([1, 2])` を保持する slot に一致し、`"blob": "qA=="` は `state blob: expected "qA==", got "AQI="` で失敗する。各インデックスのバイトを並べたオブジェクト `{"0": 1, "1": 2}` も一致する。負のゼロは `.show` と同じく `0` と書く。

本体が例外を投げたテストは、そのテストだけの `FAIL` となり、投げた内容をその下の `error:` 行に示す。ファイル内の他のテストはそのまま実行され、結果を報告する。panic はそのメッセージで示し、メッセージが空なら `KumikiPanic` と示す。それ以外の例外は種類も添えて示す — `TypeError: …` — プログラムではなくコンパイラかランタイムの不具合を指すからである。エラーでない値が投げられた場合は JSON で示す。テスト対象の reducer や tile の panic はこの例外ではなく、テストの結果——期待したもの、または予期しないもの——である（[§8.2.4](#_8-2-4-expecting-a-panic)、[§8.4](#_8-4-tile-snapshot-tests)）。reducer-test の `expect` の panic もこの例外ではなく、そのテストを `diff at: (expect)` で失敗させる（[§8.2.4](#_8-2-4-expecting-a-panic)）。

コンパイルできないファイルではテストはひとつも走らない。ランナーはファイルを解決済みの（絶対）パスで示し、各診断を `kumiki check` と同じく警告、エラーの順に同じ形 — `<severity> <code> <kind> at <line>:<col>: <message>` — で出力し、診断が `test` の中にあればその名前を添える：

```
compile failed (/path/to/app.kumiki):
error E0713 test-shape-invalid at 8:26: `given.slots` must be a record, `{<slot>: …}` (in test "starts-at-41")
```

警告を伴ってコンパイルできるファイルではテストが走る。各警告は同じ形でレポートより先に stderr へ出力され、レポートも終了コードも変えない。

### 8.7.2 失敗テストからの修正 {#_8-7-2-fixing-from-a-failing-test}

`kumiki fix <file> --auto-patch <test-name>` は名前付きテストを実行し、失敗から**修正パッチを提案**する。`--apply` を付けると、テストを通し他のテストを壊さないと確かめたうえで書き込む。決定論的に証明できるものだけを修復する：

- ファイルがコンパイルできなければテストは走れない — [`fix`](./ai-edit.md) の型エラー修復（did-you-mean の名前修正、`app.caps` に欠けているケイパビリティ）を再利用してテストを走らせる。**同じ回帰ゲートを通る**：合成後のソースを再パース・再型検査し、報告済みの診断をひとつも解消しないか新たな診断を持ち込む場合は書き込みをロールバックする。そもそもパースできない場合も同様で、そのときは「無意味な修復」ではなくパースできなかったこととして報告される。こうして拒否された修復はファイルをバイト単位で元のまま残し、そのことを述べる — 「パッチが無い」ではないし、そこで報告される診断はファイル自身のものであって、拒否されたパッチが足すはずだったものではない。書き込みについて報告される件数はソースを実際に変えたパッチの数であり、dry run は提案した数を報告する。その修復が名前付きテストのセクションの名前を書き換えたとき（[E0714](./errors.md#e0714-test-section-unknown)）、テストはそのセクションを伴って初めて走る。それが失敗したら結果だけを報告し、プログラムには手を付けない。テストの期待値はそのセクションの無い実行に合わせて書かれたものかもしれないからである。期待値を確かめてから、もう一度コマンドを実行すれば修復が提案される。
- tile-test / reducer-test がスカラーのリーフで失敗した場合、実際値の出どころである唯一のソースリテラルをすべての `test` 本体の外から探し — テスト対象の定義を優先し、次にそれが参照するものを見る — 期待値への置換を提案する：
  - 実際値が*一意の*リテラルとして書かれている**文字列・数値・真偽値のリーフ**（[出力](#_8-7-1-output) のスナップショット事例や、`fn step() -> Int = 1` のような定数）。候補は**トークン全体**でなければならない：`Btn1` の中、`10` の中、文字列の中、コメントの中の `1` は候補にならない；
  - 実際値と期待値が中間の一区間だけ異なり、その区間を 1 つの文字列リテラルが含む**文字列リーフ**。そのリテラルをその場で書き換える；
  - ちょうど 1 つの reducer が `slot := slot + N`・`- N`・`* N` の形で書く**数値 slot**。オペランドを 2 つの値から解く。
- `--apply` はそのパッチを**ゲートを通して**書き込む：パッチ後のソースをディスクに書く前に再パース・再型検査・テスト実行し、コンパイルでき、名前付きテストが通り、以前通っていたテストがすべて通る場合に限り書き込む。こうして拒否されたパッチは書き込まれない — ファイルは上のコンパイル修復が残したとおりのまま（その修復が無かったなら呼び出し前とバイト単位で同一）— そして理由を述べる：パースできない、診断を持ち込む（その一覧）、テストランナーがそのソースで例外を投げる、名前付きテストが実行されない、名前付きテストがなお失敗する、以前通っていたテストを失敗させるか実行されなくする（その名前と、それぞれが今どう失敗するか）。拒否は拒否として報告され、適用済みの修正としても生のコンパイルエラーとしても報告されない。dry run（`--apply` なし）はこのゲートを通さずにパッチを提案する。

それ以外の乖離（誤った演算子、effect リスト不一致、単一のリテラルでは説明できない値）は推測せず diff として報告する。

ここでは**警告はコンパイルエラーではない**。診断が `W02xx` だけのファイルはコンパイルが通るので、テストは走り、警告を併記したうえで振る舞いの修復が提案される。

## 8.8 統合テスト（ブラウザ駆動） {#_8-8-integration-tests-browser-driven}

E2E はランタイム外で実装する。Playwright / Cypress などの既存ツールを使う。Kumiki 側からは：

- **`test-id` prop** をすべての tile に付けられ、**`data-kumiki-test`** 属性になる
- **`data-kumiki-tile`** 属性がランタイムから自動付与され、種別を名乗る
- **`window.__kumikiApp.live`** がアプリの slot マップ——シナリオ層とブラウザ層が読む状態オラクルである

```javascript
// Playwright 例
await page.locator('[data-kumiki-test=add-btn]').click()
const todos = await page.evaluate(() => window.__kumikiApp.live.todos)
expect(Object.keys(todos)).toHaveLength(1)
```

`__kumikiApp` はコンパイルされたモジュール自身が公開する `AppShape` であり、`live` はその背後にある slot マップである。テスト用に取られた複写ではなく、ランタイムがそこから描画しているオブジェクトそのものである——読むのは安全だが、書くのは安全ではない。

## 8.9 設計上の判断記録

| 判断 | 理由 |
|---|---|
| テストを言語内に書く | 別言語にすると AI の学習対象が増える |
| reducer は純粋関数なので入出力比較で十分 | mock 不要、決定論的 |
| property test を一級市民に | reducer の不変条件を構造で検証 |
| episode replay を一級市民に | 本番バグを自動的にテスト化できる |
| E2E は外部ツール | Kumiki のスコープ外、既存ツールを尊重 |

## 8.10 ツールによる検証の 3 層 {#_8-10-the-three-layers-of-tooling-verification}

上記の `test` 定義（言語内テスト）とは別に、ツールチェインは段階的な検証を提供する。各層は前の層が捕まえられないものを捕まえる。**`check`/`build` が通っても「動く」ことの証明にはならない**点が重要である。

| 層 | コマンド | 捕まえるもの | 捕まえないもの |
|---|---|---|---|
| 1. コンパイル | `kumiki check` / `kumiki build` | 構文・型・参照解決・codegen | 実行時の挙動 |
| 2. ランタイム smoke | `kumiki smoke` | mount 例外・空描画・未処理 rejection（headless DOM に mount し、全 button/input/select を操作） | 結果の正しさ |
| 3. 振る舞いアサーション | `test` 定義 / example 固有テスト | 「結果が正しいか」（例: select が常に最後の選択肢になる等の非例外バグ） | — |

### smoke（層 2）

`kumiki smoke <file>` は、コンパイル済みアプリを headless DOM（happy-dom）に mount し、初期描画後にすべての操作可能要素へイベントを発火させ、各ステップでランタイム例外・コンソールエラー・未処理 rejection・空描画を監視する。ここでの**空**とは、テキストも、それ自体が内容となる要素（画像、コントロール、ステータス領域）もない描画を指す。空のコンテナが重なっただけの木は描画ではなく白紙である。フォームは、内側のフィールドを埋めた後に直接 submit される。`form` タイルは submit ボタンを持たないことが多く、持っていても合成クリックで submit されるかどうかは DOM ごとに異なる activation behaviour である——フォームへの直接 dispatch はどの DOM でも同じ意味になり、ボタンのないフォームで `ui.submit` reducer に到達する唯一の経路でもある。「型は通るが、ランタイムに存在しないメソッドを呼んで操作時に落ちる」「描画されない」といった、従来は人がブラウザで確認していたクラスのバグを自動で検出する。汎用であり、アプリ固有の知識を持たない。

ホストの provider が必要な標準 capability（[標準 capability](./stdlib.md#_2-5-standard-capabilities)）を使う effect は、`.err` reducer がエラーを受け取っても、呼び出された時点で実行を失敗させる：`effect "<name>" fails on every call: the runtime has no <cap> of its own, and mount() was given no provider for it`。ページでも、呼び出しのたびにその reducer が走ることになるからである。`kumiki.caps.json` に載っている capability はホストのものであり、それに対する呼び出しは、エラーを受け取る `.err` reducer がないときだけ issue になる。

実行が終わると、smoke は mount を dispose する。dispose が投げたものと、dispose 中に出力された各エラーは、`dispose` フェーズの issue として実行の issue の後に並び、他の issue と同じく実行を失敗させる。レポートが組み立てられる前に throw した smoke の実行も mount を dispose する。呼び出し側が受け取るのは実行自身の throw であり、dispose が出力したものや投げたものはコンソールへ出る。

`kumiki test` と同じく（[出力](#_8-7-1-output)）、コンパイルの警告を自身の出力より先に stderr へ出力する。警告は出力も終了コードも変えない。

ブラウザでの実描画（CSS レイアウト・実フォーカス等）は headless DOM では再現しきれない。そのための**実ブラウザ tier** が `@kumikijs/e2e`（Chromium / Playwright）であり、headless DOM tier と**同じシナリオ形式**で動く。状態 oracle は同じく `window.__kumikiApp.live`、表示テキストは `innerText`（可視のみ）。加えてブラウザ限定アサーションを持つ:

- `focused`: 指定セレクタが実際にフォーカスされていること（再レンダリング時のフォーカス奪取バグを検出）
- `visible` / `hidden`: 計算済みスタイル上で本当に見えている／いないこと（`display:none` 等）

このティアでも `expect` キーと操作の種類は**閉じた集合**である——scenario ティアのものから `errorIncludes` と `boundaryFired` を除き、上のブラウザ限定名と `setProperty` を加えたもの。集合外のキーはページを開く前に、種類だけでなく値も含めて拒否される。`actionErrorIncludes` は除かれる側ではない。それが表明する拒否は両ティアが問う同一のルールから来るので、拒否を表明する fixture は両方で走れなければならない——ただしブラウザの constraint validation が止めた `{submit}` は例外で、それを走らせるのはこのティアだけである（[後述](#a-submit-the-form-holds-back-is-refused)）。`errorIncludes` は「エラーが報告されること」を要求するが、このティアは報告されたエラーをすべて致命として扱うため、未評価のまま放置するのではなく拒否する。操作自体が実行できなかったステップは、scenario ティアと同じく `actionError` として報告されて失敗し、操作が走っている間にアプリが throw したものはどちらのティアでもエラーである。操作の途中でページやフレーム、ブラウザが失われるのは fixture の誤りでもアプリの欠陥でもないので、このティアだけが持つ `driverError` として報告され、これもステップを失敗させる。ページが完全に失われたときは、実行はそのステップで終わり、それより前のステップを報告する。fixture 側の壊れたセレクタはアプリの欠陥ではないため、常に致命として扱われるエラー一覧からは外してある。`{fill}` は Playwright 自身の拒否が言わない「何に一致したか」を挙げるため、**セレクタがラッパーへずれた場合**は両ティアで同じメッセージが読める。プラットフォームが拒否するコントロールも同様に、同じルールによって同じ言葉で拒否される。Playwright 自身の actionability より先に問う——そちらは 3 秒後に別の言葉で答え、`{focus}` に至っては何も答えないからである。また `{submit}` はイベントの dispatch ではなく `requestSubmit()` を呼ぶ。constraint validation を含めて実物を走らせることがこのティアの目的だからである。validation が止めた送信は、通過せず拒否される。`effects`（scenario ティアの capability 境界モック）は**サポートしない**。実 Chromium を実 DOM/CSS に対して走らせることがこのティアの目的であり、黙って無視すれば「リクエストはスタブされている」と信じたまま実際には外へ出ていく fixture ができてしまうため、拒否する。

`{key}` と `{hover}` は実際のキー押下とポインタ移動なので、dispatch したイベントでは示せないことを示す。`{key}` は物理キーを `code` に載せ（US 配列で `"k"` は `KeyK`）、`"Shift+K"` のように修飾キーを取り、`keydown` / `keypress` / `keyup` の列をすべて送り、そのキーがすることをする：文字はフィールドに入力され、form の中の Enter は送信する。キーはフォーカスを持つ要素に届くので、ステップはまず一致した要素にフォーカスを移す。フォーカスを受け取らない要素では、その要素を挙げて拒否する。scenario ティアはそこにもそのまま dispatch する。`{hover}` はポインタを要素のボックスの上へ動かすので、`:hover` のスタイルが適用され、何かに覆われた要素やボックスを持たない要素ではステップが失敗する。ポインタはそこに留まる：同じ要素への 2 度目の `{hover}` は何にも入らないが、scenario ティアは毎回 `mouseenter` を発火する。操作の種類は両ティアで同じなので、fixture は書かれたまま上のティアへ移せる。両方で成り立つべき fixture は、両者に共通することを表明する。

重い（ブラウザバイナリ）ため既定の CI テストには含めず、フォーカス・レイアウト・実描画の確認や最終検証で使う opt-in 層。結果の**正しさ**は smoke では判定できず、層 3 のアサーションが担う。

`@kumikijs/mcp` は同等の `kumiki_smoke` を提供し、AI エージェントが編集後に自己検証できる。

#### HTTP リクエストにはファイルから答える {#http-requests-are-answered-from-a-file}

headless の層はネットワークに出ない。`kumiki smoke` はアプリの HTTP effect を書かれたとおりに実行し — リクエストを組み立て、送り、応答をデコードする — その応答を **fixture** から返す。fixture はソースの隣に置く、プログラムと同じ名前の JSON ファイルである。`app.kumiki` は、ファイルであっても[プログラムディレクトリ](./language.md#_1-1-2-the-files-of-a-program)であっても `app.http.json` を読む。

```json
{
  "GET /quote": { "json": { "text": "Make it work.", "author": "Kent Beck" } },
  "GET /quotes": [
    { "json": [] },
    { "json": [{ "id": 7, "text": "Make it work." }] }
  ],
  "POST /quotes": { "status": 503, "text": "busy" },
  "DELETE /quotes/7": { "status": 204 }
}
```

- **キーはリクエストである**: 大文字のメソッド、空白 1 つ、リクエストの送り先 URL の `/` 以降のパス。オリジンはキーに含まれず、パスは全体が含まれる。`app.http` の `base-url`（[HTTP §6.3.1](./http.md#_6-3-1-injecting-global-headers)）が持つパスもその一部である。`https://api.example.com` のもとで `/quote` へのリクエストは `"GET /quote"`、`https://api.example.com/v1` のもとでは `"GET /v1/quote"` になる。クエリを含むキー（`"GET /quotes?tag=a"`）はちょうどそのクエリのリクエストに答え、先に探される。クエリのないキーは、クエリが何であってもそのパスに答える。
- **値はレスポンス、またはレスポンスのリストである。** レスポンスは `status`（200 から 599 の整数。省略時は 200）、`json`（ボディ。シリアライズされ、`headers` が指定しないかぎり `content-type: application/json` が付く）、`text`（書いたとおりのボディ。両方あるときは `json` がボディになる）、`headers`（文字列のオブジェクト）からなるオブジェクトである。リストは、実行がそのキーに送るリクエスト 1 つにつきレスポンス 1 つを順に返し、最後のレスポンスを繰り返す。
- **ファイルは閉じている。** オブジェクトでない文書、リクエストでないキー、空のリスト、レスポンスでない値、レスポンスが取らないキー、型の違う `status`・`text`・`headers` は、いずれもファイルの問題である。実行はそのすべてをファイルのパスとともに報告し、開始しない。寛容に読むと、どのリクエストにも一致しえないキーや、レスポンスが読まない場所 — レスポンスの直下や `body` の下 — に書いたボディは、ファイルに書いてあるのとは違う答えを返し、実行はそれでも緑のままになる。
- **fixture が答えないリクエストは実行を失敗させる。** 失敗はそのリクエストを送ったフェーズのものになる: `no HTTP fixture for GET /quote — add "GET /quote" to <dir>/app.http.json (the headless tiers never reach the network)`。リクエストは試みられない。アプリがそのための `.err` reducer を持っていても実行は失敗する。誰も書いていない答えに対してアプリが何をするかは、その実行が示すよう求められたことではないからである。fixture を読むファイルを持たない実行 — `path` なしで `kumiki_smoke` に渡されたソース — は、代わりにそのことを述べる: `the run has none: a program run from its file reads the .http.json beside it`。
- **実行が尋ねるのは、実行のあいだにアプリが送るリクエストだけである。** `kumiki smoke` は mount のあとと各操作のあとに 20 ms 待ち、それからアプリを dispose する。dispose は保留中のものを取り消す。`retry=` のバックオフや `debounce` がそれより後に送るはずのリクエストは送られない。リストがそのリクエストのために持つレスポンスは読まれず、ファイルに欠けているレスポンスも報告されない。リトライはシナリオで示す。シナリオは effect の結果を順にスクリプトし、バックオフより長く待つ。
- **デコーダが拒否するボディも、ほかと同じ 1 つの答えである。** effect は err として解決し（[HTTP §6.1.4](./http.md#_6-1-4-decoder-型)）、ブラウザでと同じくその `.err` reducer が受け取るので、実行は緑のままになる。fixture は、そのときアプリが何をするかを示すために、わざとそう答えてよい。実行が失敗するのは、err がいつでも実行を失敗させる場合、つまり `.err` reducer を持たない effect のときである: `effect "loadQuote" returned an error with no .err reducer: decode failed: missing at .text`。

`kumiki_smoke` は、verb と同じく、渡された `path` の隣の fixture を読む。

シナリオはこのファイルから答えない。`kumiki run` は各 effect の結果を、シナリオの `effects`（後述の effect スクリプト）から effect の名前で差し替えるので、リクエストは組み立てられず、ボディもデコードされない。シナリオが示すのはアプリが結果をどう扱うかであり、fixture を使う `smoke` が示すのは、アプリの送るリクエストがファイルの答えるリクエストであることである。レスポンスが effect の宣言する型としてデコードできることは、どちらも検証しない。それでも `kumiki run` は fixture を読み込むので、fixture でないファイルはそこでも拒否される。`kumiki test` は effect を実行せず、fixture も読まない。

### example コーパスガード：コンパイルでなくランタイム真正性

example コーパス（`packages/tests`）は「**壊れた example は決してマージされない**」という常設の保証である。コンパイルが通るだけでは足りない。lowering で落ちた値はクリーンにコンパイルされマウントもするが、空のノードを描画する。よってすべての example は:

- `strictA11y` を含めてコンパイルが通り、ランタイムが export するヘルパーだけを呼ぶ。
- headless DOM（happy-dom）にマウントでき、`smoke` を生き延び、リテラル `"undefined"` のテキストノードを描画しない。
- 持っている test ブロック（`reducer-test`・`tile-test`・`property-test`・`episode-test`）を、`kumiki test` と同じように実行してすべて通る。
- scenario を持つなら（app example は必ず持つ）それを通過する。

これらはブラウザバイナリ無しで既定 CI で走る。

### シナリオ実行（層 2→3 の橋渡し）と自律ループ

`kumiki run <file> <scenario.json>`（MCP: `kumiki_run_scenario`）は、アプリを**シナリオ**で駆動し、毎ステップの構造化 trace を返す。これが「人を介さない生成→実行→観測→修正ループ」の土台になる。

`kumiki test` と同じく（[出力](#_8-7-1-output)）、コンパイルの警告を自身の出力より先に stderr へ出力する。警告は出力も終了コードも変えない。

- **操作（action）**: `{dispatch, payload?}`（reducer を名前で発火）/ `{clickText}` / `{click}` / `{focus}` / `{blur}` / `{key, value}` / `{hover}` / `{fill, value}` / `{choose, value}` / `{navigate}` / `{submit}` / `{wait}`。`{focus}` `{blur}` `{key}` `{hover}` はセレクタ一致要素に対し実際の DOM イベント——`FocusEvent`、`value` を `key` に持つ `KeyboardEvent`、`mouseenter`——を dispatch するため、`ui.focus` / `ui.blur` / `ui.key` / `ui.hover` reducer が依存する `addEventListener` 配線層をシナリオ単独で検証できる。いずれもセレクタ一致要素に対して dispatch する。ランタイムがリスナを張るのがそこだからである。`keydown` はそこからバブルし、これが `ui.key(Container)` をフォーカス可能な子孫から駆動できる理由である。`focus` / `blur` / `mouseenter` はバブルしない（ブラウザは 1 つのイベントを伝播させるのではなく、祖先ごとに別々の `mouseenter` を発火する）。`check` / `radio` / `switch` の `id` は `<input>` にあり、`mouseenter` のリスナはそれを囲む `<label>` にあるので、`<input>` に一致した `{hover}` は両方に dispatch する。例外は、一致した要素がラッパー、つまり `<label>` か `<details>` である `{focus}` と `{blur}` である。どちらも自身ではフォーカスを受け取らない。`{focus}` は、一致した要素に対してフォーカスを受け取る要素に dispatch する。それは、一致した要素がラッパーでない限り、その要素自身である。ブラウザは `<label>` をフォーカスするとそれがラベル付けするコントロールをフォーカスするので、`<label>` への `{focus}` はそのコントロールに届く。ブラウザで `<details>` をフォーカスしてもフォーカスはどこにも移らない。シナリオ層はその `<summary>` に dispatch するが、そこにはリスナが無い。一致した要素がラッパーである `{blur}` は何も発火しない。ブラウザの `blur()` は、フォーカスを持たない要素に対しては何もしないからである。したがって、`check` / `radio` / `switch` が描画する `<label>` や `details` の `<details>` に張られたリスナには、[W0212](./errors.md#w0212-ui-event-tile-mismatch-warning) と [W0213](./errors.md#w0213-handler-on-inert-tile-warning) が述べるとおり、どちらの層でもどちらのイベントも届かない。`label(for=…)` への `{blur}` が、それが指すコントロールに届くこともない。`ui.key` reducer のペイロードは `key` と `code` を運ぶが、この層で設定されるのは `key` だけである。`code` は物理キーを指し、`"Enter"` と書いたシナリオはそれを選んでいないためである。`{submit}` は `ui.submit` reducer が待ち受けるフォームイベントを dispatch する。`form` タイルは作者が付けない限り id を持たないため、セレクタはフォーム自身でもその内側の要素でもよい。bind されたフィールドがバリデーションに失敗している form は reducer を呼ばず（[forms.md §5.2.2](./forms.md#_5-2-2-submit-の挙動)）、form が送信を差し止めた `{submit}` は通過せず拒否される（[後述](#a-submit-the-form-holds-back-is-refused)）。`{fill, value}` は `input` / `textarea` / `editable` に書き込み、それ以外に当たった場合は一致した要素名を挙げて拒否する。セレクタがラッパーへずれたとき、誰も読まないプロパティを代入して通るのではなく失敗する。`{choose, value}` は `select` の option のうち、ラベルが `value` であるもの（両辺とも前後の空白を除き、連続する空白を 1 つにまとめて比べる）を選び、そのラベルを持つ option が無いときに限り、値が `value` と完全に一致するものを選ぶ。option の値は `select` タイルが書き込むキーである（[select の値マッチング](./runtime.md#_10-3-8-value-matching-of-select)）：Text の `b` なら引用符込みの `"b"`。`<label>` に一致したセレクタは、そのラベルが指すコントロールを操作する。`select` に行き着かない要素（`<label>` の内側の要素を含む）への `{choose}` は一致した要素名を挙げて拒否され（`#box matched <div>, which holds no options to choose`）、どちらにも一致する option の無い `select` への `{choose}` は `no option "Zed" in select #pick` として失敗し、無効な option を指す `{choose}` は無効なコントロールと同じく拒否される（[後述](#a-step-cannot-drive-a-control-the-platform-refuses)）。両ティアが同じ規則で option を決めるため、ステップはどちらでも同じ option に行き着く。`{wait}` はそのステップ本来の settle に指定ミリ秒を上乗せする。debounce の待ち・retry のバックオフ・タイマーはこれで観測する（操作のないステップは settle しない）。
- **観測**: 各ステップ後に `state`（slot スナップショット）・`domText`・`errors`・`emits`（発火した effect）を記録。**実行できなかった操作**——何にも一致しないセレクタ、テキストを持たない要素（チェックボックスとラジオボタンを含む）への `fill`、`select` に行き着かないか、その option のどれも指さない `{choose}`、アプリに存在しない reducer 名を指す `{dispatch}`（`no reducer named "<name>"`。近い名前が宣言されていれば `— did you mean "<declared>"?` が続き、最も近い名前が同点で複数あれば `— did you mean "addA" or "addB"?` のようにそのすべてを挙げる）、`#id` スコープ付き reducer を payload でその id を渡さずに指す `{dispatch}`、**プラットフォームが操作を拒否するコントロール**（[後述](#a-step-cannot-drive-a-control-the-platform-refuses)）、**form が差し止めた**、またはブラウザの constraint validation が止めた `{submit}`（[後述](#a-submit-the-form-holds-back-is-refused)）、アプリの中の場所（アプリのパス、またはページ自身の origin の URL、[ルーティング §3.3.2](./routing.md#_3-3-2-effect-として書く)）でない先を指す `{navigate}`、およびどのエンジンも読めないセレクタ——は `actionError` として別に記録され、そのステップを失敗させる。これは `error` ではない。アプリについて何も観測していないため、`noErrors` も `errorIncludes` もこれを見ない。操作が走っている間にアプリが throw したものはアプリのものなので `error` である。panic はコンソールに報告されたとおりに、`{dispatch}` や `{navigate}` が走らせる reducer から抜け出した throw は `dispatch save threw: the logger broke` のように `<操作> threw: <message>` として載る。このとき `errorIncludes` が照合するのは `<message>` だけである。残りを書いたのはアプリではなくステップだからである。両者を同じ場所にまとめていたために、fixture が自分の間違いが起きたことを assert できてしまっていた（`{"do": {"key": "#typo", "value": "Enter"}, "expect": {"errorIncludes": ["no element"]}}` は、何も押さないまま通っていた）。
- **出力**: `kumiki run` は各ステップの判定を、エラー・拒否・失敗したアサーションとともに出力する。`kumiki_run_scenario` はそれに加えて実行中に観測したものも返すので、エージェントは推測せずに何が起きたかを読める。最初の行は、mount した時点の slot である。各ステップの下には、そのステップで値が変わった slot を示す `changed:` と、実行された effect（`toast` や `navigate` のような標準 effect も含む）ごとに 1 行、入力を添えた `emits:` が並ぶ。失敗したステップには `page:` が付き、`domText` の先頭 1000 文字と、それより長ければ全体の文字数を示す。最後は最終状態である。episode ログ（[ランタイム §10.5.1](./runtime.md#_10-5-1-structure-of-an-episode)）と同じく、`volatile` な slot はそのどれにも現れず、それが持っていたテキストは、effect の入力でもページのテキストでも `[volatile]` と書かれる。3 文字以下のテキストは、ページのテキストでは、より長い語の一部でないところでだけ隠される。その slot を名指しするアサーションは、値をそのまま出力する。

  ```text
  mounted: {"email":"","sent":0}
  [ok] step 0: fill #email="a@b.c"
      changed: {"email":"a@b.c"}
  [FAIL] step 1 (send): clickText "Send"
      assert: DOM should include "Welcome"
      changed: {"sent":1}
      emits: login({"email":"a@b.c","password":"[volatile]"})
      page: "Send Signing in…"

  scenario FAILED
  final state: {"email":"a@b.c","sent":1}
  ```
- **アサーション（expect）**: `{ noErrors?, errorIncludes?, actionErrorIncludes?, boundaryFired?, state?, domIncludes?, domExcludes? }` — 上の操作一覧と同じく**閉じた集合**である。集合外のキーは無視されるのではなく実行を失敗させ、browser ティアが所有する名前（`focused` / `visible` / `hidden` / `animating` / `elementState`、および `setProperty` 操作）はそのティアを名指しして失敗する。したがって、**ブラウザティアのアサーションを含む** `.browser.json` を `kumiki run` に渡すと、何も検証しないまま通るのではなく拒否される。headless DOM で答えられるものしか assert していない fixture はそのまま実行される（コーパスに実例がある）。文書自体も同じく閉じている — `steps`（必須、かつ空でないこと：何も assert しないシナリオが成功を返してはならない）と `effects` / `defaultEffect` のみ。したがって `steps` の綴り間違いは「存在しない」と読まれるのではなく名指しで報告される。ステップも閉じている。`do` か `expect` のどちらか、または両方を持ち、`label` を付けてもよく、それ以外のキーは持たない。操作が取るフィールドも、上の一覧にあるものだけである。値はそれぞれ形を検査する。`domIncludes`・`domExcludes`・`errorIncludes`・`actionErrorIncludes` はテキスト 1 つかテキストの一覧を取り、空のテキストは取らない。空のテキストはどのテキストにも含まれるからである。`noErrors` は `true` と書くか、書かないかである。`false` は何も assert しない。`boundaryFired` は `true` か `false`、`state` はオブジェクトである。知られていないキーは、最も近い既知のキーとともに報告される。シナリオの検証は mount より前に行われ、文書中の問題はすべて一度に報告される。`state` は **slot 状態への部分一致**（ドット区切りパス可）である。オブジェクトは、それが挙げるキーをすべて持つ値に、ほかに何を持っていても一致する。キーを 1 つも挙げない `{}` は、空の `Map`・`Set`・`List` にだけ一致する。`Bytes` の slot は base64 テキストか、各インデックスのバイトで期待する。それ以外の値は、プログラムがその値を保持する形（[HTTP §6.1.4](./http.md#_6-1-4-decoder-型)）で期待する。レコード・`Map`・`Set` はオブジェクト、`List` は配列、union・`Option`・`Result` の値は `_tag` が variant を名指し、ペイロードを `_0`・`_1`… に持つオブジェクトである。したがって `Loaded(q)` を持つ slot は `{"_tag": "Loaded"}` として、ペイロードにも一致させるなら `"_0"` を添えて期待する。名前だけの `"Loaded"` はどの variant にも一致しない。スクリプトの `value` も同じ形で書く。`errorIncludes` は `noErrors` の対になるもので、各部分文字列がそのステップ中に報告されたいずれかのエラーに含まれることを要求する。refinement が拒否した reducer バッチ（[batching](./runtime.md#a-batch-commits-all-or-nothing)）や、`.err` reducer が受け取らない effect エラーのように、runtime が*報告すること*自体が契約であるケース向けである。scenario ティア専用で、browser ティアは報告されたエラーをすべて致命として扱う。満たせるのはアプリが報告したエラーだけである——操作自体が実行できなかったステップは代わりに `actionError` を報告し、失敗する。`actionErrorIncludes` はそのもう一方のチャネルに対応するものである。各部分文字列がそのステップの `actionError` に含まれることを要求し、一致したものは `expectedActionError` へ移ってステップを失敗させなくなる。これが必要なのは、拒否そのものが fixture の表明したい挙動であることが多いためである——「保存中は save ボタンが disabled なので、クリックしても何も起きない」を書く方法はこれ以前には無く、disabled なコントロールを操作したステップは、ガードが効いていても reducer が存在しなくても同じく通っていた。逆向きにも一方通行である：拒否を要求したのに拒否されなかったステップは失敗する。したがってルールが拒否しなくなった日には、拒否を表明している fixture はすべて緑ではなく赤になる。`boundaryFired: true` は、前のステップ以降に `error-boundary`（[Lifecycle §7.3](./lifecycle.md#_7-3-エラー境界-タイル単位)）が panic を捕捉したことを、`false` は捕捉しなかったことを表明する。最初のステップの答えには mount も含まれる。境界が捕捉した panic はプログラムが処理したものなので、`error` ではなく `noErrors` は通る。fallback の文言を知らなくても、fallback と一度も壊れていない tile とを区別できるのはこのためである。答えるのは画面ではなくそのステップについてである。後のステップの描画が fallback を出し続ければ panic は再び捕捉され、何も描画しないステップでは捕捉されない。捕捉されたものは trace の `caughtPanics` に `{message, tile}` として、同じものは 1 度だけ載り、`kumiki run` はそれをステップの下に出力する。これも scenario ティア専用である。DOM テキストではなく状態を検証できるため、「select が常に最後の選択肢になる」ような**非例外の振る舞いバグ**（人がクリックして気づくクラス）を機械的に検出できる。これは TDD の受け入れ基準（AC）を実行可能にしたものに等しい。
- **DOM アサーションが読むもの**: `domIncludes` / `domExcludes` は mount root **とランタイムのオーバーレイ**のテキストを読む。オーバーレイとはトーストのバナー（`data-kumiki-toast`、[標準ライブラリ §2.6.2](./stdlib.md#_2-6-2-トースト)）と確認ダイアログ（`data-kumiki-confirm`、[標準ライブラリ §2.6.5](./stdlib.md#_2-6-5-confirm)）であり、ランタイムはこれらを root の下ではなく `<body>` の中に描画する。したがってステップはトーストの文言や confirm の問いを assert できる。それぞれは別々に読まれるので、部分文字列が一方の末尾と次の先頭をまたいで一致することはない。`domText` はこのテキストの連続する空白を一つにまとめたものなので、そこから写した部分文字列が一致するのは、元のテキストの空白が同じところだけである。実行は、実行中に文書に現れたオーバーレイをすべて読み、同じ文書に mount された別のアプリが開いたものも含む。実行の開始時にすでに文書にあるもの（同じ文書を共有する以前の実行やテストが残したもの）は読まない。セレクタが root の下の何にも一致しない `{click}` は、これと同じオーバーレイの中だけを探す。後始末では、mount の dispose がアプリの開いたままの confirm を閉じ（[ライフサイクル §7.6](./lifecycle.md#_7-6-confirmation-dialogs)）、実行は実行中に現れたトーストをすべて削除する。トーストのタイマーはまだ数秒残っていることも、タイマーがまったく無いこともあるからである。それで空になったトーストスタックも削除する。別のアプリのトーストをまだ持つスタックは残り、別のアプリの confirm も、そのアプリが閉じるまで開いたままである。browser ティアはアプリを mount する root（複数あればそのすべて）に加えて同じオーバーレイを `innerText` として読む。実行ごとに新しいページを読み込むため、そこにあるオーバーレイはすべてその実行のものである。
- **effect スクリプト**: `effects: { <name>: [{outcome, value}, ...] }` で HTTP / Storage の結果を順に差し替え、ループを決定論的・ネットワーク非依存に保つ。スクリプトした結果は provider の結果の代わりに置かれるので、provider の結果と同じように読まれる。`storage.*` / `session.*` / `indexed.*` の effect への `err` は、その effect が provider の err 値を読むのと同じ読み方で（[標準ライブラリ §2.5](./stdlib.md#_2-5-standard-capabilities)）、`out=` が宣言する `Text` として `.err` に届く。`Text` は書いたとおり、`Text` の `message` を持つレコードはそのフィールド（`{"message": "blocked"}` は `"blocked"`）、それ以外はその JSON テキスト（`42` は `"42"`）であり、`value` を書かないスクリプトは `"undefined"` になる。`value` の無い provider の err が届けるのがそれだからである。したがってシナリオが、アプリには決して入れられない値を `Text` の slot に入れることはない。それ以外の capability への `err`（`HttpError` や、カスタム capability 自身の `E`）は、スクリプトに書いたとおり `.err` に届く。スクリプトは `outcome`（`"ok"` か `"err"`）と省略できる `value` を持つオブジェクトで、それ以外のキーは持たない。スクリプトが無いか一覧が空の effect の結果である `defaultEffect: {outcome, value}` もスクリプトである。`effects` は effect 名ごとにスクリプトの一覧を対応させる。一覧は順に使われ、使い切ると最後のスクリプトが繰り返される。次のものは文書の問題である：オブジェクトでない `effects`、アプリに無い effect の名前（`the app has no effect named "sav" — did you mean "save"?`）、スクリプトが一覧になっていない effect、オブジェクトでない要素、`outcome` の無いスクリプトや `"outcome": "error"` のようなスクリプト、`vaule` のようなキー。それぞれそのパス（`effects.loadSession[2].outcome`、`defaultEffect.outcome`）を名指しして、文書の他の問題とともに mount より前に報告される。そのまま実行しても、誤っている箇所では失敗しない。綴りを誤った名前のスクリプトは何にも答えず、書こうとした effect は `defaultEffect` で答える。`outcome` がどちらでもないか無いスクリプトは、テキスト・数値・一覧の要素も含めて effect の err としてアプリに届き、`.err` reducer が provider の失敗と同じようにそのまま受け取る。そのためシナリオは通りうる。エラーが表示されることだけを assert するシナリオは通る。綴りを誤ったキーは `value` の無いスクリプトとして実行される。`null` の要素は `defaultEffect` として実行される。一覧に入れずに単独で書いたスクリプトも同じであり、`effects` がオブジェクトでなければすべての effect が同じである。
- **後始末**: 実行はレポートを返す前に自身の mount を dispose する。レポートより長生きするものは無い — `timer` reducer のインターバルは止まり、ホストのライフサイクルリスナは外れ、shape は再び mount できる状態に戻る。`app.stop` の reducer が emit したリクエストだけは、始まっている試行を終えるまで続く（[ランタイム §10.4.7](./runtime.md#_10-4-7-dispose)）。描画された DOM も一緒に消えるので、`domText` ではなく要素そのものを見たい呼び出し側は自分で mount する。dispose も実行の一部である。dispose が投げたもの（たとえば、dispose がキャンセルした effect のエピソードをコミットするときにホストのロガーのフックが投げたもの、[runtime §10.4.7](./runtime.md#_10-4-7-dispose)）と、dispose 中に出力された各エラーは、シナリオのステップの後にもう一つ加わるステップで報告される。そのステップの `action` は `"dispose"`、`errors` はそれらである（投げたものは `dispose threw: <message>`）。このステップは失敗するので、実行も失敗する。それより前のステップは報告されたとおりのままである。dispose が何も報告しない実行は、シナリオの最後のステップで終わる。アプリが始まった後に throw する mount は、自らアプリを dispose する（[ライフサイクル §7.1.6](./lifecycle.md#_7-1-6-tile-mount-tile-unmount)）。その dispose が報告したものと mount 中に出力されたその他のエラーは、mount のステップに、`mount threw: <message>` より前に、起きた順で並ぶ。`smoke` が `mount` フェーズに並べるのと同じである。レポートが組み立てられる前に throw した実行も、自身の mount を dispose する。呼び出し側が受け取るのは実行自身の throw であり、そのとき dispose が出力したものや投げたものは、入れるレポートが無いのでコンソールへ出る。

#### プラットフォームが拒否するコントロールはステップからも操作できない {#a-step-cannot-drive-a-control-the-platform-refuses}

シナリオは「ユーザーが操作したときこのアプリは動くか」に答えるために存在する。値を書いてイベントを dispatch するやり方はプラットフォームを迂回するため、`disabled` なフィールドへの `fill` が slot を動かし `ui.input` reducer まで走ってしまっていた——緑で、しかも製品には作れない挙動を表明した状態である。これは高くつく方向の失敗である。アプリは理由があってフィールドを無効化しており（保存処理中、権限のないユーザー）、シナリオはそこへ構わず入力し、ティアは何も検証していないのに「ガードは効いている」と報告する。

コントロールを操作する前に、1 つのルールが判断する。各操作がコントロールに要求するもの:

| 要求 | 操作 |
|---|---|
| ジェスチャ | `{click}`, `{clickText}`, `{choose}`, `{focus}`, `{blur}`, `{key}` |
| 入力 | `{fill}` |

コントロールが拒否するもの:

| 状態 | 拒否する要求 | 報告される理由 |
|---|---|---|
| `disabled` | 両方 | `disabled` |
| `readonly` | 入力 | `readonly` |
| `contenteditable="false"` | 入力 | `not editable` |

拒否されたステップは `actionError` を報告して失敗し、メッセージはコントロールと理由を名指しする。代わりに拒否そのものを表明したい fixture は `expect.actionErrorIncludes` を使う。これが照合するのは拒否だけであって `actionError` チャネル全体ではない。したがって、何にも一致しないセレクタを拒否として主張することはできない——`no element matching selector #save-disabled` は `disabled` を含んでおり、それを主張できてしまえば「何も検証しないまま通る」が一段上で再現するだけである。

このルールは 3 つのドライバすべてが問う。2 つの scenario ティアと、見つけたコントロールを片端から操作する `kumiki smoke` である。smoke は拒否されたコントロールを報告せず**スキップ**する——書かれたスクリプトを走らせるわけではないので、操作できないコントロールは誰の間違いでもない——が、そこへイベントを発火させることは両方向に嘘をついていた。到達できない button の裏にある reducer の例外をアプリの欠陥として報告し、同時に、効かなくなったガードを見えなくしていた。

意図的な帰結が 3 つある。いずれも HTML 仕様から読み取ったのではなく Chromium で実測したものである（[`disabled-controls.spec.ts`](https://github.com/kumikijs/Kumiki/blob/main/packages/e2e/tests/disabled-controls.spec.ts) がその実測をテストとして残したもの）:

- **`{hover}` はコントロール操作ではない。** Chromium は `disabled` な `<input>` にも `<button>` にも `mouseenter` を発火するので、そこに置かれた `ui.hover` reducer は実際に走る。ここで拒否すればプラットフォームに無い規則を発明することになる——これは逆向きの、そしてより悪いバグである。動いているプログラムを壊れていると報告するからだ。
- **`readonly` が拒否するのは入力だけである。** readonly な `<input>` はフォーカス可能で `keydown` も受け取るので、`{focus}` と `{key}` は通る。
- **`editable` の理由は `disabled` ではなく `not editable` である。** `disabled` と `readonly` はどちらも `contenteditable="false"` として描画され、DOM 上に両者を区別するものは無い。したがって与える理由は真であるほうを選ぶ。

`{submit}` はコントロールではなくフォームを対象とし、`{dispatch}` / `{navigate}` は DOM ではなく seam を駆動するので、いずれもこのルールを問わない。`check` / `radio` / `switch` のボックスを包む `<label>` を対象にした操作は、タイルの id を持つ内側の `<input>` で判定される。ブラウザがラベルではなくコントロールで判定するからである。disabled なコントロールの*内側*を対象にした操作——`loading` な button が描くスピナーなど——はそのコントロールで判定される。ドライバが dispatch したイベントはそこへ届くからである。

無効な `<option>`——`placeholder` や、無効な `<optgroup>` の内側の option——を指す `{choose}` も同じように `option "<value>" is disabled` として拒否される。ユーザーはそれを選べず、Playwright も選択しないからである。

#### form が差し止めた `{submit}` は拒否される {#a-submit-the-form-holds-back-is-refused}

`form` は、bind しているすべてのフィールドがバリデーションを通るときにだけ `ui.submit` reducer を呼ぶ（[forms.md §5.2.2](./forms.md#_5-2-2-submit-の挙動)）。差し止められた送信は何も残さない——エラーも状態変化もない——ため、`{submit}` ステップは reducer が走ったかどうかにかかわらず通っていた。送信を期待する fixture は、ゲートが送信を差し止めている間も緑になっていた。

form タイルは送信イベントを差し止めた、bind しているフィールドを書き留め、ステップは自分が起こしたイベントについてその記録を読む。差し止められた送信は `actionError` を報告してステップを失敗させ、差し止めたフィールドをすべて名指しする：`submit #email: the form held the submit back — the field bound to email fails its validation`。フィールドは bind 先で名指しする。コントロールが slot 全体を bind していれば slot（`email`）、一部を bind していればそのパス（`form.age`、`rows[0].email`）である。フィールドが 2 つ以上のときは複数形になり、名前は form のコントロールが bind する順にカンマ区切りで並ぶ。したがって、レコード `form` をフィールドごとに bind し、名前とメールが空の form は `the fields bound to form.name, form.email fail their validation` と述べる。slot のうち form のどのコントロールも bind していない部分が失敗しているときは、その一部を bind するフィールドの後に、その slot で名指しする。`form.name` のコントロールしかない form で `form` の `code` も失敗していれば、`the fields bound to form.name, form fail their validation` と述べる。`expect.actionErrorIncludes` は他の拒否と同じくこれを claim でき（`["the field bound to email fails its validation"]`）、送信が通ったステップでこれを要求すると失敗する。通った送信は `actionError` なしで通過し、`ui.submit` reducer を持たない form への送信も同様である（差し止めるものがない）。

両シナリオティアは、ゲートの判断を同じ記録——form タイルが書き、form を所有するアプリの mount の `_submitHeldBy` シームを通して読む——に対して同じルール（`submitFault`）で判定する。したがって form タイルが submit イベントを受け取る限り、両者は同じことを同じ言葉で報告する。メッセージが名指しするのはフィールドであって失敗の理由ではない——拒否された値、bind 先の型の値として読めないテキスト、失敗する既定値のいずれでも form は差し止める。どれだったかは、そのフィールドの `error(field=…)` が述べる。

両ティアが異なるのはイベントの届き方であり、したがって form タイルがそれを受け取るかどうかである。scenario ティアは form 自身に submit イベントを dispatch するため、**ブラウザの constraint validation を経由しない**：`required` や input の `type` が課すチェック（`type="email"`、`type="number"` など）は、そこでは何も止めない。browser ティアは `requestSubmit()` を呼び、これは form が `novalidate=true` でないかぎり先に constraint validation を走らせる。それに失敗するコントロールがあると、submit イベントが一つも発火しないまま送信が止まる——form タイルはそれを受け取らず、reducer も走らない。このステップも拒否され、各コントロールとそれが失敗した `ValidityState` のフラグを名指しする：`submit #name: the browser's constraint validation stopped the submit before the form saw it — <input type=text id=name> reports valueMissing`。`["<input type=text id=name> reports valueMissing"]` で claim できる。したがって、コントロールが constraint に失敗している form は、scenario ティアでは送信され browser ティアでは拒否されうる。両ティアで共有する fixture は constraint を満たすコントロールで駆動するか、拒否を `.browser.json` の側だけで表明する。

このように判定されるのは `{submit}` だけである。submit ボタンへの `{click}` も同じゲートを通るが、そのステップが報告するのはクリックであり、クリックはプラットフォームが届けている。暗黙の送信——フィールドでの Enter——も送信ステップではない：scenario ティアの `{key: "Enter"}` は `keydown` を dispatch するだけで、そこでの DOM はそれを送信に変えない。browser ティアの `{key: "Enter"}` は実際に送信するが、そのステップが報告するのは押したキーである。送信を意図するステップは `{submit}` と書く。

なぜ Kumiki でこれが綺麗に成立するか: 状態が明示的（slot）なので oracle が信頼でき、イベントが宣言的（reducer 名）なので正確に駆動でき、effect が capability 境界でモック可能なので再現性がある。エージェントが要件から「アプリ + シナリオ（AC）」を生成し、trace を読んで自己修正することで、人は要件を一度述べるだけでよい。ループの手順は `kumiki skills get iterate`（[AI 編集 §9.2.6](./ai-edit.md#_9-2-6-skills-diagnostics-and-the-spec)）が示す。

## 8.11 次

- AI 編集と自動修正 → [AI 編集](./ai-edit.md)
- ランタイム内部 → [ランタイム](./runtime.md)
