# ライフサイクル・エラー境界・サスペンス

ランタイムが reducer に制御を渡す瞬間——起動・画面遷移・タイマー——と、失敗したときにアプリが何をするか。反応できるイベントの一覧が [§7.1](#_7-1-list-of-lifecycle-events)、[§7.3](#_7-3-エラー境界-タイル単位) 以降が失敗側（tile 単位の境界・loading 表示・404 ページ）である。

## 7.1 ライフサイクルイベント一覧 {#_7-1-list-of-lifecycle-events}

| イベント | タイミング |
|---|---|
| `app.start` | アプリ起動直後（初期 slot 値が確定し、ランタイムがマウントされた時点） |
| `app.stop` | アプリ終了直前（ブラウザクローズ・タブ閉じる前、またはアプリの dispose） |
| `app.error` | 未捕捉エラー発生時 |
| `app.http-401` | HTTP 401 を受信したとき（`app.http.on-401` 経由で来る） |
| `app.http-403` | 同 403 |
| `app.http-5xx` | 同 5xx |
| `app.visible` | タブが表示状態になったとき |
| `app.hidden` | タブが非表示状態になったとき |
| `app.online` | ネットワーク復旧 |
| `app.offline` | ネットワーク切断 |
| `route.enter(pattern)` | ルート進入直後 |
| `route.leave(pattern)` | ルート離脱直前 |
| `route.error(pattern)` | 当該ルートの tile 描画中にエラー |
| `tile.mount(name)` | `name` という名前の tile が画面に現れる（[§7.1.6](#_7-1-6-tile-mount-tile-unmount)） |
| `tile.unmount(name)` | `name` という名前の tile が画面から消える（[§7.1.6](#_7-1-6-tile-mount-tile-unmount)） |
| `timer(duration)` | 指定間隔で繰り返し |

### 7.1.1 app.start

アプリ起動時に 1 回だけ発火。`app.init = [...]` で宣言した effect 列が emit された**後**に届く。

```kumiki fragment
reducer boot
    on=app.start
    do= emit loadSession()
        emit loadTodos()
        emit identify(currentUser())
```

`app.start` reducer の中で emit した effect は **synchronous に dispatcher へ渡される**（reducer の戻り値として）。dispatcher は capability を check し、policy に従って実行する。

最初のルートの `route.enter` は同じターンの中で続けて発火する。これらの effect はまだ 1 つも応答しておらず、`storage.read` も同じである。したがって最初のルートのガードは、effect が読み込むものをもとに動けない。ガードが何を知りうるかは [ルーティング §3.5.1](./routing.md#_3-5-1-enter-guard) にある。

### 7.1.2 app.stop

ブラウザが `beforeunload` を発火したタイミングと、アプリを dispose する最初の手順（[ランタイム §10.4.7](./runtime.md#_10-4-7-dispose)）。後者は、コンポーネントのアンマウントや、カスタム要素がページから取り除かれたときに起きる。ホストは、ページが閉じるのに合わせてアプリを dispose することが多い。このとき dispose が reducer をもう一度実行するのは、`beforeunload` の後に slot が変わっている場合だけである。ユーザーが閉じるのを取りやめるとページは開いたままになるので、保存する `app.stop` はその後に書かれたものも保存する。dispose されるアプリには、これらの reducer が emit した effect の `.ok` / `.err` は届かず、これらの reducer が表示した `auto-focus` のコントロールがページのフォーカスを奪うこともない。これらの reducer が emit したものは、effect の `policy=` によらずすぐに launch され（[ランタイム §10.4.3](./runtime.md#_10-4-3-policy-処理)）、`debounce` や `queue` がまだ抱えていたストレージ書き込みは、これらの reducer の前に launch される。したがって、保存する effect に、policy の無いものをもう 1 つ用意する必要はなく、これらの reducer が書いたキーや消したキーはそのまま残る。短時間で完了する処理のみ実行可能（ブラウザ仕様）：サーバーへのリクエストは、ページが閉じるときに途中で切れることがある。

```kumiki fragment
reducer cleanup
    on=app.stop
    do= emit persist(todos)         # 確実に終わるのはブラウザのストレージへの書き込みのみ
```

### 7.1.3 app.visible / app.hidden

`visibilitychange` イベントに対応。タブ切り替えで状態をポーズしたい場合：

```kumiki fragment
reducer pause on=app.hidden  do= timerPaused := true
reducer resume on=app.visible do= timerPaused := false
                                 emit syncFromServer()
```

### 7.1.4 app.online / app.offline

```kumiki fragment
reducer onlineSync   on=app.online   do= emit retryQueued()
reducer showOffline  on=app.offline  do= emit toast({kind: "warn", text: "Offline"})
```

### 7.1.5 timer

```kumiki fragment
reducer poll
    on=timer(5s)
    do= emit fetchUpdates()
```

`timer(d)` は app の mount 時から `d` 間隔で繰り返し発火する。ランタイム実装は `setInterval` ベースで、`app` の `dispose` 時に自動 clear される。

**duration リテラル**: `1ms`, `500ms`, `1s`, `30s`, `5m` のように整数 + 単位 (`ms` / `s` / `m`) で書ける。

#### 名前付きタイマーと `stop-timer`

タイマーに名前を付けると、reducer から明示的に停止できる：

```kumiki fragment
slot remaining : Int = 10

reducer tick on=timer(1s, name=countdown) do= remaining := remaining - 1
reducer stop on=ui.click(StopBtn)         do= stop-timer(countdown)
```

- `timer(d, name=N)` は interval を識別子 `N` の下に登録する。タイマー名は単一のネームスペースを共有し、アプリ内で一意でなければならない（重複は [E0002](./errors.md#e0002-duplicate-timer-name)）。
- `stop-timer(N)` は reducer の文で、`N` という名前の interval を clear する。実行後、そのタイマーは発火しなくなる。未宣言のタイマー名を参照するとコンパイルエラー（[E0106](./errors.md#e0106-undef-timer)）。
- `stop-timer` は純粋な制御文である — slot の読み書きも effect の emit もしないので、reducer は純粋なまま。runtime は reducer の結果を適用するときに interval を clear する。
- 停止したタイマーは**自動では再開しない**。再開は再マウント時のみ。`app` の dispose 時に、全タイマー（稼働中・停止中問わず）が clear される。

```kumiki fragment
reducer tick on=timer(1s)   do= elapsed := elapsed + 1
reducer poll on=timer(30s)  do= emit fetchUpdates()
reducer fast on=timer(100ms) do= emit syncCursor()
```

### 7.1.6 tile.mount / tile.unmount

特定の tile が画面に現れた / 画面から消えたタイミング。初回だけでなく毎回である：一度消えてまた現れた tile は、もう一度 `tile.mount` を発火する。

```kumiki fragment
reducer trackPageView
    on=tile.mount(SettingsPage)
    do= emit track({event: "settings_view", props: {}})
```

複数の tile を対象にしたい場合は、tile ごとに reducer を 1 つずつ、それぞれ別の名前で宣言する。reducer の名前は一度しか宣言できない：同じ名前の 2 つ目の `reducer` は、トリガが何であれ [E0007](./errors.md#e0007-duplicate-definition) になる。

```kumiki
slot seen : Text = ""

tile Profile  = text("Profile")
tile Settings = text("Settings")
tile Account  = page(Settings, Profile, text("seen: " + seen))

reducer seeProfile  on=tile.mount(Profile)  do= seen := seen + "Profile "
reducer seeSettings on=tile.mount(Settings) do= seen := seen + "Settings "
reducer seeAccount  on=tile.mount(Account)  do= seen := seen + "Account "

app TileMountSeveralTiles
  caps   = []
  routes = {"/" -> Account, "/404" -> Account}
  init   = []
```

各 reducer は対象の tile がマウントされたときに発火する：`Account` を描画すると `seeAccount`、`seeSettings`、続いて `seeProfile` がそれぞれ 1 回ずつ実行される。1 回の描画で複数の tile がマウントされるときは、reducer がどの順で書かれているかに関わらず、それらの reducer はツリー順に発火する：外側の tile がその内側の tile より先、兄弟どうしは前から順に。その描画で複数回描画される tile も 1 つの tile であり、1 回だけ発火する。1 つの tile に対する複数の `tile.mount` reducer はどれもその tile のマウントという 1 つのイベントにマッチするので、定義順で発火する（[§1.6.4](./language.md#_1-6-4-不変条件) Invariant 3）。

`tile.mount` と `tile.unmount` は、その tile が描画されるあらゆる位置で、名前の大文字・小文字にかかわらず発火する。小文字の tile をコンテナの子として名前だけで書いた `column(leaf)` は tile `leaf` を名指し（[§1.7.1](./language.md#_1-7-1-構文)）、`column(Leaf)` が `Leaf` について発火させるのと同じく `tile.mount(leaf)` と `tile.unmount(leaf)` を発火させる。

どちらのイベントもインスタンスごとではなく tile 名ごとに数える。`tile.mount(X)` は画面上に `X` がひとつもないときに `X` が現れると発火し、`tile.unmount(X)` は画面上の最後の `X` が消えたときに発火する。すでにある `X` の横に別の `X` が現れても、2 つのうち 1 つが消えても、何も発火しない。

これらのイベントが実行する reducer の書き込みはすぐに描画され、その描画は自分の変更が負う `tile.mount` と `tile.unmount` を、イベントを発火した描画が次のイベントを発火する前に発火させる。元の描画が負うそれ以外のイベントは元の描画に残るので、1 つのイベントの reducer はすべて、元の描画がまだ負っているどの tile の reducer よりも先に実行される。したがって、reducer が表示した tile は、元の描画がまだ負っている tile より先に、ツリーでそれより前にある tile よりも先に `tile.mount` を発火する。`A` の `tile.mount` の reducer が、`B` の `tile.mount` がまだ負われている間に `C` を表示すると、`A`、`C`、`B` の順に発火する。これは上のツリー順の規則の例外である。イベントは、最新の描画がまだそれを負っている間にだけ発火する。tile の `tile.mount` は順番が来たときにその tile がまだ画面上にある場合にだけ発火し、`tile.unmount` はその tile がまだ消えていて、かつ `tile.mount` が発火済みの場合にだけ発火する。そのため、`tile.mount` が発火する前に隠された tile はどちらのイベントも発火せず、負われた `tile.unmount` が発火する前にふたたび表示された tile は何も発火せず、マウントされたままである。自分の `tile.mount` の reducer が隠した tile はその reducer の描画で `tile.unmount` を発火し、自分の `tile.unmount` の reducer がふたたび表示した tile はもう一度 `tile.mount` を発火する。1 回の描画で消える tile は、その前の描画でのツリー順に `tile.unmount` を発火する。

`error-boundary` の fallback（[§7.3](#_7-3-エラー境界-タイル単位)）は、それを宣言した tile がどこに描画されても、ほかの tile と同じく画面上の tile である。境界が fallback を表示したときに `tile.mount(<fallback>)` が発火し、fallback が消えたとき、つまり宣言した tile が panic せずに描画し直されたとき、あるいは宣言した tile 自体が消えたときに `tile.unmount(<fallback>)` が発火する。上の名前ごとの規則により、2 つの境界が同時に表示している fallback は、どちらの境界も表示しなくなったときに初めて消える。panic が残ったまま fallback が再描画されても、新たに現れたわけではないので何も発火しない。fallback は宣言した tile の本体の代わりに描画されるので、fallback が表示されている間は、宣言した tile もその下のどの tile も `tile.mount` を発火しない。マウント済みの宣言した tile が panic し始めると、その tile と下の tile の `tile.unmount` が発火する。

本体全体が別のユーザー tile である tile —— `tile Outer = Inner` —— は、両方の全体である 1 つのツリーを描画するので、両方が画面上にある。`tile.mount(Outer)` と `tile.mount(Inner)` がともに `Outer` から順に発火し、そのツリーが消えると両方の `tile.unmount` が同じ順で発火する。これは何段でも同じで（`tile A = B` と `tile B = C` なら `A`、`B`、`C` の順に発火する）、本体が、行や分岐そのものが別のユーザー tile である `for`・`when`・`match` である場合も、外側の tile がどこで描画される場合 —— 呼び出し位置、ルートや `sub-routes` のターゲット、`error-boundary` の fallback —— も同じである。上の名前ごとの規則により、単独でも表示されている `Inner` は、どちらかが残っている間はマウントされたままである。`Inner` が `error-boundary` を宣言して fallback を表示しているときは、ツリーは `Outer` と fallback の全体であり、発火するのはその 2 つで `Inner` は発火しない。

描画は、負っている `tile.mount` と `tile.unmount` の reducer をすべて実行する。そのうちの 1 つが、emit したものの dispatch や、それを記録するホストの episode logger のように、本体の外で throw しても変わらない。その tile はすでに現れたか消えたかしており、そこで飛ばされた reducer は二度と実行されないからである。本体の中の panic は、どの reducer でもそうであるように報告される（[§7.2.3](#_7-2-3-the-app-error-reducer)）。本体の外で throw されたものは、すべてが実行された後に、コミットしたバッチの後のステップと同じように渡される（[runtime.md](./runtime.md#what-follows-a-committed-batch)）。reducer のバッチが描画を始めたときはその描画のステップに渡り、ステップは各 throw を順に渡す。mount の最初の描画のときは `mount` の外へ、1 つの throw のまま、または reducer が実行された順に各 throw を持つ 1 つの `AggregateError` として渡る。それ以外の描画、たとえば bind の書き込み、ナビゲーション、組み込みの `navigate` effect が始めた描画からは、その描画を始めたものに渡る。throw した `mount` はハンドルを返さないので、アプリのどの部分も動かしたままにしない。アプリが動き出す前の throw、たとえば `bootstrapEpisode` がないために拒否された `hydrate` や、ホストが渡した組み込みのインストーラの throw は、ターゲットを元のまま、アプリのホストとして登録しないまま残す。動き出した後の throw は、`app.start` の reducer でも最初のルートの `route.enter` でも最初の描画の `tile.mount` でも、`mount` を出る前に、最後のビューを dispose したときと同じようにアプリを dispose する（[runtime.md](./runtime.md#_10-4-7-dispose)）。タイマーは止まり、イベントリスナーとルーターのリスナーは外れ、アプリが emit したリクエストはすべてキャンセルされて何も届けず、ターゲットはサーバが描画したマークアップも含めて空になり、登録も外れる。その shape をもう一度 mount すれば `app.init` / `app.start` / タイマー / ルータはやり直しになる。ただし状態はリセットされず、slot は失敗した mount が書き込んだ値を持ち越す（[runtime.md](./runtime.md#_10-9-ランタイム-api-埋め込み用)）。呼び出し元に届くのは `mount` が throw したものである。アプリを dispose する間の throw は、リクエストをキャンセルするたびのロガーのフックの throw のように、代わりに 1 つずつコンソールに報告され、dispose の残りはそのまま実行される。1 つの `tile.mount`・`tile.unmount`・`app.*` イベントに複数の reducer があるときも同じで、たとえば `app.start` や `app.online` の reducer が本体の外で throw しても、そのイベントの次の reducer の実行は妨げられない。

1 つの `route.enter` や `route.leave` イベントの reducer も同じであり、reducer が throw した遷移も、throw されたものが渡される前に保留されるか完了する（[ルーティング §3.4](./routing.md#_3-4-ルートライフサイクル)）。

`tile.mount` や `tile.unmount` の reducer はその場で描画し、その描画は、自分の変更が負うイベントを、それを始めた reducer の内側で発火する。いつまでも落ち着かないその連鎖は、ページにたどり着かないリダイレクトの連鎖と同じように止められる（[ルーティング §3.10](./routing.md#_3-10-redirects-static)）。いちばん単純な例は、`tile.mount` の reducer が自分を隠し、`tile.unmount` の reducer がもう一度表示する tile である。これらの reducer が、それぞれ前の描画の内側で、続けて 20 回の描画を始めると、20 回目の描画は、負っている `tile.mount` と `tile.unmount` の reducer を 1 つも実行しない。飛ばしたイベントはそれぞれ `console.error` に報告され、描画を始めた reducer のイベントを順に挙げ、最後に飛ばしたイベントを挙げる:

> `[kumiki] tile.mount and tile.unmount reducers would start more than 20 renders in a row: tile.mount(Flicker) -> tile.unmount(Flicker) -> … -> tile.mount(Flicker) — stopped, tile.mount(Flicker) not run`

連鎖が戻りきるまで、つまり連鎖を始めたイベントの reducer がすべて戻るまでは、ほかの描画も `tile.mount` や `tile.unmount` の reducer を実行せず、それらの描画が飛ばしたイベントは報告されない。すでに実行中の reducer は最後まで実行される。そのため連鎖のイベントに reducer が複数あっても、それぞれ 1 回実行されるだけで自分の連鎖は始めず、各イベントに reducer が 2 つあれば、20 個のイベントで 40 個の reducer が実行されて報告は 1 回になる。描画が負っている reducer を飛ばすのは、これらの描画だけである。

ページは連鎖が最後に行った描画のまま残る。reducer を飛ばした描画が画面に置いた tile はマウント済み、外した tile はアンマウント済みとして扱われる。reducer が実行されていなくても同じである。そのため後の描画は、そうした tile が去るときに `tile.unmount` を発火し、残っている間は何も発火しない。この停止は panic ではない。アプリはマウントされたままで、`app.error` は発火せず、episode にも `panic` ステップは記録されない。数えるのは続けて起きた描画であり、reducer の数ではない。1 回の描画で 25 個の tile がマウントされると、その `tile.mount` の reducer はそれぞれ描画を始めるが、どの描画もほかの描画の内側では実行されない。20 回の描画のうちに落ち着く連鎖は、負っている reducer をすべて実行し、止められた連鎖の後に始まる連鎖は、あらためて 20 回まで描画を始められる。

---

## 7.2 エラー処理 {#_7-2-error-handling}

Kumiki では **try/catch を許可しない**。エラーは次の経路で扱う：

### 7.2.1 期待されるエラー

`Result(T, E)` 型で表現する。effect の戻り値が `Result.Err` の場合は `effect-name.err($e, $k)` reducer に届く。

### 7.2.2 想定外のエラー（panic） {#_7-2-2-unexpected-errors-panic}

- reducer 内での `Option.get` で None を取った
- インデックス `xs[i]`（読み取りでも書き込みでも）が `List` のどの要素も指さない（末尾より先、または負）
- 読み取り `m[k]` が `Map` の持たないキーを指した
- `Result.get` で Err
- 値として使う `match` に、scrutinee の値に一致する arm がなかった（[言語 §1.9](./language.md#_1-9-式言語)）
- `panic(msg)` の明示呼び出し

これらは **panic** と呼ばれる例外。panic は episode log に記録され、現在の reducer は中断される。`slot` の変更は **トランザクション的にロールバック**される。

### 7.2.3 app.error reducer {#_7-2-3-the-app-error-reducer}

```kumiki fragment
slot lastError : Option(PanicInfo) = None

reducer onPanic
    on=app.error
    do= lastError := Some($event)
        emit log({level: "error", message: $event.message, data: {}})
        emit toast({kind: "error", text: "Something went wrong"})
```

`app.error` reducer には、1 つの失敗が 1 回だけ伝えられる。その reducer 自身の失敗、つまり本体の中の panic や、それが emit したものの dispatch のような本体の外の throw は、`console.error` と、`category: "reducer"` で自身の `location`（`reducer "onPanic"`）を持つ `panic` step として報告され、もう一度 `app.error` に伝えられることはない。複数の step が throw した場合は、そのそれぞれがこのように報告される（[runtime.md](./runtime.md#what-follows-a-committed-batch)）。他の `app.error` reducer は引き続き実行され、それらに伝えられた失敗を報告した側の処理も続く。たとえば、ある結果に対する effect の他の reducer がそうである（[runtime.md §10.4.5](./runtime.md#_10-4-5-delivery-of-results)）。

`PanicInfo` の型。[標準ライブラリ](./stdlib.md#_2-1-3-domain-types-provided-by-the-standard-library)が提供し、プログラムは名指すだけで宣言はしない（[E0231](./errors.md#e0231-reserved-type-name)）：

```kumiki fragment
type PanicInfo = {
    message: Text,
    location: Text,         # 例: `reducer "foo"` / `render`
    episode-id: Option(Text),
    cause: Option(Text),
    category: Text          # "reducer" / "effect" / "capability" / "tile-render" / "hydrate" / "route" / "unknown"
}
```

`category` は、runtime 側のどこでその失敗を捕捉したかを名指す。現時点で自前の category を出すのは reducer / tile-render / hydrate の経路である。2 つの値は、dispatcher が拒否した、何も throw されていない emit を名指す。`effect` は dispatcher が実行できなかった emit — `app.effects` にその名前の effect が無いもの — を指し（[runtime.md §10.4.1](./runtime.md#_10-4-1-acceptance)）、`capability` は capability チェックが拒否した emit を指す（[runtime.md §10.4.2](./runtime.md#_10-4-2-capability-check)）。`effect` はさらに、effect の結果を配送している最中に、結果が実行した reducer の本体の外で起きた throw も名指す。その reducer が emit したものの dispatch がその一例である。リクエストの起動の中で、それらの reducer の外で起きた throw も名指し、リクエストを記録するホストの episode logger がその一例である（[runtime.md §10.4.5](./runtime.md#_10-4-5-delivery-of-results)）。さらに、同じように報告されるものとして、マウントがエントリを dispatch するときに読む `app.init` エントリの `latest-per-key` の key での throw も名指す（[HTTP §6.4](./http.md#_6-4-cancellation)）。そのエントリの引数の panic も名指す。引数は app オブジェクトの構築時に計算され、エントリが dispatch されるはずの位置で報告される（[Language §1.12.1](./language.md#_1-12-1-when-init-arguments-are-evaluated)）。いずれの場合も `location` は `effect "loadNote"` のように effect を名指す。配送中の throw の後、その結果が答えたリクエストはそれ以上の結果を受け取らず、起動中の throw の後は結果をまったく受け取らないこともあり、`app.init` エントリの key や引数での throw の後はリクエストが実行されない。`unknown` は予約値であり、今後 callsite が配線されていっても、アプリ側のコードが fallthrough なしに網羅的に match できるようにするためにある。

`episode-id` は panic が起きた episode を名指す（[runtime.md §10.5](./runtime.md#_10-5-episode-loop)）—— ユーザーが見た panic と、`kumiki replay` / `kumiki_episode_tail` が読み戻すものとを繋ぐ結合キーである。`Option(Text)` なのは、episode が常に開いているとは限らないからだ：episode logger を接続していないホストには名指すべき episode が無く、それに対する答えが `None` である。どの dispatch にも属さない場所で発生した panic —— 例えば初回描画で捕捉された描画 panic や、`app.init` エントリの key や引数での throw —— も同じである。ただし、その時点でホストの episode logger が episode を開いている場合 —— その logger を共有する別のアプリが開いたものなど —— は、その episode が `panic` step を受け取り、`episode-id` はそれを名指す。

`cause` は、throw が `Error.cause` を伴っていた場合のその**最も近い**リンクの message であり、そうでなければ `None` である。message が空の cause も `None` として扱う：`.get-or` を通すと `Some("")` は理由が入るべき場所を空白にしてしまい、「理由が無い」ではなく「理由が空である」と読めてしまうからだ。その背後のチェーンと、それに付随するスタックは episode log に留まる —— そこへ辿り着く手段が `episode-id` である。

panic がプログラムに届くすべての経路 —— `app.error` reducer、`route.error` reducer、`error-boundary` の fallback —— に対して、すべてのフィールドが供給される：一度だけ組み立てられた同じレコードが渡される。`route.error` だけはその上に、その reducer が指す `pattern` が乗る（[ルーティング §3.4](./routing.md#_3-4-ルートライフサイクル)）。3 つの経路のどれでも、`episode-id` が名指すのはその panic が記録された episode であり、id を辿ればその panic の `panic` step に行き着く。境界が捕捉した panic も同じである：処理済みなので、検証 tier が監視するコンソールにも `app.error` にも届かないが、記録はされる —— その fallback に渡されるのと同じ `location` と、`handled: true` を持つ `tile-render` step として（[§7.3](#_7-3-エラー境界-タイル単位)、[runtime.md §10.5.1](./runtime.md#_10-5-1-structure-of-an-episode)）。step は捕捉した描画のたびに記録され、重複は除かれない：描画が 2 回以上走る dispatch —— たとえば複数のビューにマウントされたアプリのもの —— は、そのそれぞれについて 1 つずつ記録する。`episode-id` は、名指すべき開いた episode が無い箇所ではすべて `None` であり、そこでは何も記録されない。境界経路では、`mount` が最後に行う描画をはじめ、どの dispatch の内側でもない描画がそれに当たる —— ただしその描画が hydration を締めくくるときは別で、それが組み直す fallback は配信されたものと同じく bootstrap episode を名指し、何も記録しない（[runtime.md §10.6.2](./runtime.md#_10-6-2-hydration)）。サーバー側では描画が bootstrap episode の内側で走るので（[runtime.md §10.6.1](./runtime.md#_10-6-1-ssr)）、`renderToString` が配信する fallback はその episode を名指す。本仕様の旧版では `location` の例に `"reducer:foo:line:42"` という形を使っていたが、runtime が出すのは `reducer "foo"` / `render` である。

開発ツール向けのフィールドである `stack`（JS の `Error.stack`）と機械可読な `Error.cause` チェーンは episode log（`docs/spec/runtime.md` [§10.5.1](./runtime.md#_10-5-1-structure-of-an-episode)）に記録されるが、ユーザー向けの `$event` には意図的に**公開しない** —— 生のスタックを本番 UI に漏らすのは footgun だからである。参照するには `kumiki replay` / `kumiki_episode_tail` を使う。

検査器は `$event` を標準ライブラリの定義から型付けする：`app.error` reducer では `PanicInfo`、`route.error(<pattern>)` reducer では `RouteErrorInfo` —— 同じフィールドに `pattern: Text` を加えたもの —— である（[標準ライブラリ §2.1.3](./stdlib.md#_2-1-3-domain-types-provided-by-the-standard-library)）。持たないフィールド —— 綴り誤り、`stack`、`app.error` reducer での `pattern` —— は [E0108](./errors.md#e0108-undef-member) であり、別の型の slot へ書き込むフィールドは [E0201](./errors.md#e0201-type-mismatch) である。`RouteErrorInfo` は `PanicInfo` ではない —— レコード型は自分と同じフィールド集合にしか一致しない —— ので、`app.error` の panic を丸ごと保持する slot は `Option(PanicInfo)`、`route.error` の panic を丸ごと保持する slot は `Option(RouteErrorInfo)` である。

---

## 7.3 エラー境界（タイル単位）

特定の tile 配下の描画エラーを捕捉して fallback を出す：

```kumiki fragment
tile UserPage
    error-boundary = ErrorFallback
    = page(
        UserHeader,
        UserStats,
        UserActivity)

tile ErrorFallback
    in=PanicInfo
    = column(
        heading("Something went wrong"),
        text($1.message) {color: "danger"},
        button(text="Retry", onClick=retryUserPage))
```

`error-boundary = X` を tile 定義に書くと、その tile 配下の描画中 panic は X tile を `in=PanicInfo` で呼び出して fallback 表示する。

したがって `$1` を読む fallback は `in=PanicInfo`（または `PanicInfo` が代入可能な型、たとえばその別名）を宣言しなければならない。何を宣言していても `$1` は panic なので、別の `in=` を宣言した fallback、あるいは `in=` を宣言せずに `$1` を読む fallback は [E0220](./errors.md#e0220-boundary-fallback-input) であり、`error-boundary` 句の位置に報告される。`$1` を読まない fallback は `in=` を宣言しなくてよく、そうすれば同じ tile を route や `sub-routes` のターゲットにもできる。

境界が属するのは **tile** であって、それが書かれた場所ではない。したがってその tile が描画されるあらゆる位置で有効であり、route がターゲットとして名指した場合も、`sub-routes` のエントリが名指した場合も、ほかの tile の fallback として描画される場合も含む。名前の大文字・小文字も関係しない。小文字の tile をコンテナの子として名前だけで書いた `column(leaf)` は tile `leaf` を名指し（[§1.7.1](./language.md#_1-7-1-構文)）、`column(Leaf)` が `Leaf` を描画するのと同じくその境界の下で描画される。

したがって自身の `error-boundary` を宣言した fallback は、その境界に覆われる。fallback の描画中の panic は、その fallback 自身の fallback をその位置に表示し、連鎖の先も同様である。その境界は最初の境界を宣言した tile を囲むどの境界よりも近いので、それが勝つ。fallback 自身の fallback には fallback の panic が渡り、その `location` は panic した fallback を名指す。最初の境界を宣言した tile が route のターゲットである場合も同じである。自身の境界を持たない fallback の panic は、その tile を囲む境界に、それも無ければ組み込みのトップレベル表示に委ねられる。すでに連鎖上にある tile へ戻ってくる連鎖 —— 自分自身を名指す fallback（`tile Oops in=PanicInfo error-boundary=Oops`）や、互いを名指す 2 つの fallback —— には終わりが無く、[E0005](./errors.md#e0005-tile-cycle) として `error-boundary` 句の位置に報告される。

境界はその tile の**配下**で描画されるすべてを覆い、`sub-routes` のエントリがその tile の `route-outlet`（[ルーティング §3.6](./routing.md#_3-6-nested-routes)）に注入する子もその配下にある。したがってシェルに宣言した境界は、子を含むセクション全体に対する 1 つの fallback になる。勝つのは**最も近い**境界である —— 子が自身の境界を宣言していれば、子は outlet の中に自身の fallback を表示し、シェルはそのまま残る。outlet がシェルの描画する tile の中にある場合、その tile の境界は子を覆わない。子はその tile が描画を終えた後で outlet に埋められるので、子の panic は、outlet がシェル自身の body にある場合と同じように捕捉される。fallback に渡る `PanicInfo` の `location` は、panic が境界に捕捉される前に抜け出した **route のターゲット**（とりわけ outlet の子）を名指し、それ以外は境界を宣言した tile を名指す。ターゲットが自身の body 内で描画する tile は、ターゲットと区別されない。

境界が受け取るのは **panic** —— [§7.2.2](#_7-2-2-unexpected-errors-panic) が定義する制御されたシグナル —— である。fallback が受け取るのは `PanicInfo` の全体であり、[§7.2.3](#_7-2-3-the-app-error-reducer) の `app.error` reducer が受け取るものと同じ payload である —— 同じコードが組み立てるので、両者が食い違うことはない。境界が捕捉した panic は処理済みであり —— コンソールには報告されず、`app.error` も発火しない —— かつ、描画を囲んで開いている episode があれば記録される：そのときその `episode-id` は、その `panic` step を持つ episode を名指し、その step は `handled: true` を持つ。そうでなければ `None` である —— ただし hydration を締めくくる描画では、bootstrap episode を名指す（[§7.2.3](#_7-2-3-the-app-error-reducer)）。それ以外のものが境界に到達した場合、それはプログラムのエラーではなく生成コードまたは runtime の欠陥であり、トップレベル表示のために再送出される：fallback がそれを吸収すると失敗が描画済みページに置き換わり、`smoke` / `scenario` はエラーチャネルで検証するため、見るべきものが何も残らなくなる。

> **実装ステータス.** live runtime は [エラー処理](#_7-2-error-handling) の panic モデルを実装する：reducer ディスパッチ中の panic はその episode の `slot` 変更を rollback し（部分書き込みなし）、検証 tier（`smoke` / scenario）へ surface し、`app.error` reducer（[app.error reducer](#_7-2-3-the-app-error-reducer)）を `PanicInfo` を `$event` として発火する。描画中の panic は、それを囲む最も近い `error-boundary` が捕捉する。これには route ターゲットの境界も、`sub-routes` を持つ親の `route-outlet` 内の子に対する親の境界も含まれる。上に境界が**ない**描画 panic は、イベントハンドラを未捕捉で突き抜ける代わりに組み込みのトップレベル panic 表示にフォールバックする。`panic(message)` と多相な `.get`（`None` / `Err` で panic、`.get-err` と整合）はこの同じ制御されたシグナルを送出する。

---

## 7.4 サスペンス（loading 表示）

非同期 effect の結果待ちで loading 表示したい場合。Kumiki は **明示的に `LoadResult(T)` 型を使う**ことを推奨する：

```kumiki fragment
type LoadResult(T) = Idle | Loading | Loaded(T) | Failed(HttpError)

slot user : LoadResult(User) = Idle

tile UserView = match user with
                  | Idle      -> button(text="Load", onClick=fetchUser)
                  | Loading   -> spinner() {size: "lg"}
                  | Loaded(u) -> UserCard(u)
                  | Failed(e) -> ErrorView(e)
```

専用の `<Suspense>` 機構は持たない（Reactで起こった「どこから何が suspend するか追跡困難」を避けるため）。

### 7.4.1 match 式

```
match-expr ::= 'match' expr 'with' match-arm+
match-arm  ::= '|' pattern '->' expr
pattern    ::= identifier                              ; variant 名
             | identifier '(' bind (',' bind)* ')'     ; variant + 束縛
             | '_'                                     ; ワイルドカード
bind       ::= identifier
```

network コードはほぼ常に `match` で書く。これは Kumiki における loading/error の正規パターン。

---

## 7.5 404 と error ページ

### 7.5.1 404

どのルートにもマッチしないパスは `/404` のページを表示する。これは通常のルートと同じである：その `route.enter` が走り、`route.path` は URL と同じく要求されたパスのままである。`/404` を宣言しないアプリは組み込みのページを表示する（[ルーティング §3.1.3](./routing.md#_3-1-3-404-is-reserved)）。独自のページにするには、tile をそこへ向ける：

```kumiki fragment
tile NotFound = page(
                  heading("404"),
                  text("Page not found"),
                  link(to="/") {text: "Home"})
```

### 7.5.2 ルート単位のエラー fallback

```kumiki fragment
reducer onRouteErr
    on=route.error("/todos/:id")
    do= toastError := Some("Failed to load todo")
        emit navigate-replace({path: "/todos", params: {}, query: {}})
```

boundary に捕まらない render の panic は、`route.error` reducer を 1 回だけ発火する — 表示中のルートがマッチしたすべてのパターンのもので、親のものがそのサブルートのものより先に走る（[ルーティング §3.4](./routing.md#_3-4-ルートライフサイクル)）。reducer の書き込みはそれ自体では render を始めない（描こうとするページはたった今 panic したページそのものだから）。reducer が返った後に runtime がもう 1 回だけ render し、書き込み（navigation を含む）はその render で反映される。その render も panic した場合は組み込みの panic 表示を出し、それに対して `route.error` を再び発火することはない。`route.error` reducer 自身の失敗、すなわち本体の panic や、emit したものの dispatch のような本体の外の throw は、どの reducer の本体の panic とも同じく報告される：`console.error`、`category: "reducer"` で自身の `location`（`reducer "onRouteErr"`）を持つ `panic` step、そして `app.error` である（[§7.2.3](#_7-2-3-the-app-error-reducer)）。その後の `route.error` reducer は引き続き実行される。

---

## 7.6 確認ダイアログ {#_7-6-confirmation-dialogs}

Kumiki は **`window.confirm` 相当を effect として提供**する：

```kumiki snippet
effect confirm cap=notification.show
               in={title: Text, message: Text, onYes: ReducerRef, onNo: ReducerRef}
               out=Unit

reducer askDelete
    on=ui.click(DeleteBtn)
    do= emit confirm({
            title: "削除しますか?",
            message: "この操作は取り消せません",
            onYes: doDelete,
            onNo:  noop
        })

reducer doDelete on=ui.click(_) do= ...     # ※ 実装上は別名 reducer を作る方が綺麗
reducer noop     on=ui.click(_) do= ()
```

`confirm` は[標準 effect](./stdlib.md#_2-6-標準-effect)である：`effect` の行はそのシグネチャであり、プログラムはそれを宣言せずに emit する（[E0234](./errors.md#e0234-reserved-effect-name)）。

ランタイム実装ではこれは **モーダルダイアログ tile** として描画される（ネイティブ `confirm` ではない）。これにより UI スタイルが揃い、テストも容易になる。

ダイアログは常にランタイム自身のものである。`notification.show` に登録したホスト provider はトースト（[§7.7](#_7-7-トースト)）を置き換えるが、`confirm` を受け取ることはない。答えは `onYes` または `onNo` を dispatch することで届けられ、provider の `EffectResult` にはそれができないからである（[標準ライブラリ §2.5](./stdlib.md#_2-5-standard-capabilities)）。`route.leave` ガードから emit されたダイアログは、答えが出るか、別のナビゲーションがそれを置き換えるまで遷移を保留し、capability check に拒否されたもののようにダイアログを開かない `confirm` も、ガードが emit したナビゲーションが遷移を置き換えたあとに開いたダイアログも、ガードが走っている間に別の reducer が開いたダイアログも、何も保留しない（[ルーティング §3.5.2](./routing.md#_3-5-2-leave-ガード)）。`app` が dispose された時点で開いているダイアログは答えのないまま閉じ、`onYes` も `onNo` も dispatch されない。

---

## 7.7 トースト

```kumiki fragment
effect toast cap=notification.show
             in={kind: Text, text: Text, duration: Option(Duration)}
             out=Unit

reducer notifySave
    on=persist.ok(_, _)
    do= emit toast({kind: "success", text: "Saved", duration: Some(Duration.s(3))})
```

`toast` も標準 effect である：`effect` の行はそのシグネチャであり、プログラムはそれを宣言せずに emit する。

`kind` は `info` / `success` / `warn` / `error` のいずれかで、DOM には `data-level` として載る — ランタイムは見た目を与えない。`duration` 未指定なら kind 別のデフォルト（info 3s, success 3s, warn 5s, error 0 = 閉じるまで残る）。`Some(Duration.ms(0))` は同じことを明示的に頼む書き方。2147483647 ms（約 24.8 日）を超える `duration` は、その長さになる。トーストを出した `app` が dispose された時点でまだ出ているトーストは、そのタイマーとともに消える。ページの別のアプリが出したトーストは、それ自身の時間まで残る。

`toast` effect は画面右下にスタックを 1 つ持つ。これは `<body>` の中の effect 自身の要素で、tile ではなく `toast` tile とも別物であり、最初のバナーとともに現れ、最後のバナーとともに消える。同時に表示されたトーストは積み重なり、互いの上に描かれることはない：最新のものが最も隅に近く、1 つが消えると残りがその隙間を詰める。スタック自体はポインタを受けないので、バナーの間の隙間の下にあるページはそのままクリックできる。

ランタイムが描くどのトーストも duration に関わらず閉じられる：アクセシブルネームが "Dismiss" の閉じるボタンか、そのボタンにフォーカスがある間の Escape による。それ以外の場所で押された Escape はページに任されるので、トーストがアプリ自身のキーハンドラやダイアログから Escape を奪うことはなく、トーストを閉じた押下はそれ以上伝わらない。消えるトーストが（閉じられたにせよ時間切れにせよ）フォーカスを持っていたとき、フォーカスはバナーが消える前に移る。移る先は、その場所を引き継ぐトースト——その下のもの、それが最新だったなら上のもの——であり、引き継ぐトーストが無いときは、フォーカスがトーストに入る前にあった要素である。フォーカスがページへ落ちるのは、その要素がもうページに無いとき、またはフォーカスがどこからでもなくトーストに入ったときだけである。

---

## 7.8 アクセシビリティの最小規約 {#_7-8-minimal-accessibility-conventions}

| 規約 | 適用 |
|---|---|
| `button` には必ず `text` または `aria-label` | [E0701](./errors.md#e0701-a11y-button)、`--strict-a11y` 時 |
| `image` には必ず `alt` | [E0702](./errors.md#e0702-a11y-image)、`--strict-a11y` 時 |
| `link` には必ず内側テキストか `aria-label` | [E0703](./errors.md#e0703-a11y-link)、`--strict-a11y` 時 |
| `label {for: "x"}` は存在する `id="x"` を指すこと | [E0705](./errors.md#e0705-a11y-label-for)、`--strict-a11y` 時 |
| `input`・`textarea`・`select`・`slider`・`check`・`radio`・`switch` には必ず名前（`label` か `aria-label`） | [E0706](./errors.md#e0706-a11y-control)、`--strict-a11y` 時 |
| キーボード操作 (Tab/Enter/Esc) はランタイムが自動 | ランタイム保証 |
| フォーカス管理: 開いている `modal` はフォーカスを取り、中に留め、閉じるときに返す（[標準ライブラリ §2.3.7](./stdlib.md#_2-3-7-オーバーレイ)）。`confirm` のダイアログも同じ。`drawer` と `popover` はモーダルではない。横にあるページは操作でき、中のコントロールに `auto-focus` がなければフォーカスも動かない | ランタイム保証 |
| `aria-live` 領域: `toast`（`role="status"`、polite）と `error`（`role="alert"`、assertive）で自動 — tile も `toast` effect のバナーも、クライアント／サーバとも。バナーでは領域はそのテキストだけで、隣の閉じるボタンは含まない | ランタイム保証 |

検査される行は**デフォルト off、on のときはエラー**。`--strict-a11y` を付けなければコンパイラはこれらを警告として報告するのではなく完全に除外するため、ビルドは何も言わない。フラグを付けるとビルドが落ちる。ランタイム保証はどちらでも成立する。

---

## 7.9 ホットリロード時の状態

開発時のホットリロードで slot 値を保持するか破棄するか：

| slot 修飾子 | reload 時 |
|---|---|
| なし | 維持 |
| `transient` | 破棄（初期値に戻る） |
| `volatile` | 永続化対象から外す（log にも書かれない、reload で破棄） |

```kumiki fragment
slot draft : Text             = ""        # reload で維持
slot toast : Option(Toast)    transient = None  # reload で破棄
slot password : Text          volatile  = ""    # episode log にも書かれない
```

修飾子なしの slot でも、新しいコードがその slot の型を変えたとき（古い型の値は新しい型の値であるとは限らない）と、新しいコードがその slot に付けた refinement が値を拒むときは、値は保たれず、その slot は新しいコードの初期値から始まる。型は、その中の型名をすべて展開して比べ、再帰する型は名前ではなく再帰する位置で比べる。したがって参照している型の変更は型の変更に数え、バリアントの追加のように型を広げるだけの変更も数える：比べるのは値ではなく型である。型の改名、レコードのフィールドや union のバリアントの並べ替え、`nominal` や refinement の付け外しは数えない。この方法で比べるには大きすぎる型は書かれたとおりに比べるので、そこでは型の改名も変更に数える。保たれる値は古いアプリが終わったときの値で、`app.stop` の reducer が書いた値も含む。そのあと新しいコードは通常の mount と同じく mount されて `app.init` と `app.start` をもう一度実行するので、それらが書いた値が保持値を置き換える。

---

## 7.10 設計上の判断記録

| 判断 | 理由 |
|---|---|
| try/catch を許さない | エラー伝播が暗黙になる、Result で明示 |
| panic 時に slot をロールバック | 中途半端な状態を残さない |
| Suspense 専用機構を持たない | LoadResult 型で明示する方が AI に追跡しやすい |
| confirm を effect として提供 | UI 一貫性とテスト容易性 |
| a11y を警告レベルで強制 | 機械的にチェックできる項目は構造で守る |
| エラー境界を tile 属性に | tile 階層と error 階層を一致させる |

---

## 7.11 次

- テスト書き方 → [テスト](./testing.md)
- AI 編集 API → [AI 編集](./ai-edit.md)
