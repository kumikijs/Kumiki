# ルーティング

Kumiki のルーティングは **SPA を前提**にしている。ハッシュルーティングではなく **History API** ベース。サーバから静的に同じ HTML を返し、クライアントランタイムがルートを解決する。

## 3.1 ルートの宣言

`app` の `routes` フィールドで宣言する。

```kumiki fragment
app TodoApp
    caps   = [nav.push, nav.replace, nav.back]
    routes = {
        "/"                -> Home,
        "/todos"           -> TodoList,
        "/todos/:id"       -> TodoDetail,
        "/todos/:id/edit"  -> TodoEdit,
        "/settings/*"      -> Settings,
        "/404"             -> NotFound
    }
    init   = []
```

### 3.1.1 パスセグメントの種類

| 構文 | 意味 |
|---|---|
| `/static` | 静的セグメント |
| `/:name` | パラメータ（1 セグメント） |
| `/*` | ワイルドカード（残り全部） |
| `/?query` | ※ クエリは別途。パスには書かない |

パラメータの値はそのセグメントをパーセントデコードしたものである。`/todos/a%2Fb` なら `id = "a/b"`、`/todos/%E3%81%82` なら `id = "あ"` になる。正しいパーセントエンコーディングでないセグメント、たとえば `%` の後に 16 進 2 桁が続かないもの（`/todos/100%`）や UTF-8 にならないエスケープを含むものも、パラメータにマッチし、エスケープを 1 つもデコードせず書かれたままの値になる。`id` は `"100%"` である。URL はユーザー入力なので、そうしたパスも自分のルートを描画し、`/404` には落ちない。クエリ（[§3.7](#_3-7-query-parameters)）はこれと違い、エスケープを 1 つずつデコードする。そのため `?q=%41%` は `q = "A%"` になり（セグメントの `%41%` は `"%41%"` のまま）、UTF-8 にならないエスケープはそこでは `�`（U+FFFD）になる。静的セグメントもデコードしない。パスのセグメントと、書かれたまま、または URL パーサがパスに書く形で一致すればマッチする。そのため `"/ja/概要"` は `/ja/%E6%A6%82%E8%A6%81` にマッチし、`"/about"` は `/%61bout` にマッチしない。`route.path`（[§3.2](#_3-2-current-route-state)）はルータが保持するパスで、デコードはしない。どちらのルータも URL パーサが書く形で保持する：`history` ではブラウザがパーセントエンコード済みの `location.pathname`、`memory` では push されたパスを同じように解決したもの（§3.3.4）なので、`/todos/あ` はどちらのルータでも、サーバーの `renderToString` でも `/todos/%E3%81%82` として保持される。

### 3.1.2 マッチ順序

1. より具体的なルートが優先（静的 > パラメータ > ワイルドカード）
2. 同じ具体度なら **定義順**（並列開発で挙動が変わらないように）

具体度は左からセグメントごとに比べる。2 つのパターンで種類が最初に違うセグメントで、静的がパラメータに、パラメータがワイルドカードに勝つ。したがって `"/todos/:id"` が上に書かれていても `/todos/new` は `"/todos/new"` が取り、`/todos/42` は先に書かれた `"/todos/*"` より `"/todos/:id"` が取る。リダイレクト（[§3.10](#_3-10-redirects-static)）も描画するルートと同じ表の中で順位付けされる。この順序でパスに最初にマッチしたエントリがそのパスを持つので、`"/todos/*" ->> "/"` が上に書かれていても `"/todos/new" -> NewTodo` が描画される。`sub-routes` マップ内のエントリ（[§3.6.3](#_3-6-3-matching-rules)）もリダイレクトを含めて同じ順序で選ぶ。サーバーレンダリング（`renderToString`）は、ルーティングモジュールを渡されたときだけこの順序で描画するルートを選ぶ。渡されなければ、パスを、宣言された各パターンを URL パーサがパスに書く形にしたものと比べる（§3.1.1）。ルートを選ぶ前にリダイレクトを解決する（[ランタイム §10.6.1](./runtime.md#_10-6-1-ssr)）。ルーティングモジュールがあれば [§3.10](#_3-10-redirects-static) が述べるすべてのリダイレクトを、なければパターンが書かれたとおりのパスであるリダイレクトだけを解決するので、後者ではパラメータ・ワイルドカード・`sub-routes` のリダイレクトは適用されない。

### 3.1.3 `/404` は予約 {#_3-1-3-404-is-reserved}

`/404` は **どのルートにもマッチしなかった場合**のフォールバック。`app.routes` に `"/404" -> X` と書くと、`X` がそのページになる。エントリを書かないアプリは、見出しと `/` へのリンクからなる組み込みのページを表示する：

```kumiki snippet
page(heading("Not found"), link(to="/", text="Home"))
```

リンクが付くのは、`app.routes` のいずれかのエントリ（tile、リダイレクト、ワイルドカード）が `/` を受け持つときである。ルートがすべてほかの場所にあるアプリでは、リンクはこのページ自身に戻ってしまうので、見出しだけになる。

組み込みのページは、これらの tile をほかの場所に書いたときと同じように描画されるので、アプリのテーマが効く。宣言したページが現れる場所にはどこでも現れる：history ルータでも memory ルータでも、サーバーレンダリングでも、ハイドレートしたページでもである。表示中のルートも同じく `/404` であり、`route.path` は要求されたパスなので、エントリを宣言しなくても `route.enter("/404")` は発火する（[§3.4](#_3-4-ルートライフサイクル)）。プログラムの tile ではないので、`ui.*` や `tile.*` の購読がこれを指すことはなく、プログラム自身の `NotFound` という名前の tile とも関係がない。何かを変えたいときは `/404` を宣言する。キーは `"/404"` と書く：`"/404/"` のような別の書き方は E0001（`404-spelling`）である。

`/` の **1 ページだけ**を持ち、そこから移るものが何もない（`link` も、ナビゲーションの effect も、`nav.*` ケイパビリティもない）アプリは、組み込みのページではなく、どのパスでもそのページを表示する。パスが指しえたほかのページはなく、他人のサイトのページに埋め込んだウィジェットもこの形のアプリである。このとき、どのパスも `/` のルートがマッチする：`route.pattern` は `"/"`、`route.path` は要求されたパスになる。したがって `route.enter("/")` はアプリがどこで開いても発火し、`/search?q=tea` は `route.query` に `q` を持つそのページである。`route.*("/404")` の reducer は、マッチするルートのないパスを `/` と区別するので、それを持つアプリは組み込みのページを表示する。動く例：[67-one-page-reads-its-url](https://github.com/kumikijs/Kumiki/blob/main/packages/examples/features/67-one-page-reads-its-url.kumiki)。

どのパスでも同じ 1 つの tile を表示するアプリには、自分がどこにいるかを尋ねるものがないかぎり、`kumiki build` はルータを含めない。ページが 1 つだけのアプリも、`"/404"` に `"/"` と同じ tile を宣言したアプリもこれにあたる。ページ・reducer・`fn` で `route` slot（[§3.2](#_3-2-current-route-state)）を読むアプリと、`route.*` の reducer を持つアプリは、URL を読むルータを含む。

宣言したフォールバックは tile を描画するので、`X` は tile であり、**`/404` をリダイレクトにはできない**。`"/404" ->> "/"` は [E0001](./errors.md#e0001-404-is-redirect-404-in-sub-routes-404-spelling-no-route)（`404-is-redirect`）で、リダイレクトの位置で報告される：

```kumiki invalid
tile Home = column(text("h"))
app M caps=[] routes={"/" -> Home, "/404" ->> "/"} init=[]
```

どのルートにもマッチしないパスを別のページへ送るには、代わりにワイルドカードをリダイレクトする：`"/*" ->> "/"` は、より具体的なエントリが持たないすべてのパスを持つ（[§3.1.2](#_3-1-2-マッチ順序)、[§3.10](#_3-10-redirects-static)）。

app がマウントされるルートを解決できないときも、app は `/404` で開く。ルータがロケーションを読む、そのリダイレクト（[§3.10](#_3-10-redirects-static)）をたどる、パスをマッチする、のいずれかの最中に何かが throw したとき — たとえば sandbox された iframe の history ルータでのリダイレクトで、その opaque な origin のためにブラウザが `history.replaceState` をすべて `SecurityError` で拒否するとき（§3.3.4）— である。ルートは、どのルートにもマッチしないパスと同じく、ルータが最後に読んだロケーションにおける `/404` になり、クエリとハッシュもそのまま持つ。ロケーションを読むこと自体が throw したときは、パスは読まれていないので `/` における `/404` になる。マウントはそこから続く：`mount` は throw せず、`app.init`・`app.start`・`/404` ページの `route.enter` はほかのルートと同じように実行され、ルータはその後の移動を追う。このページから移るときは、着いた先のパスがこのページのパスと同じでも、このページの `route.leave` と次のルートの `route.enter` が実行される。throw されたものは panic と同じように報告される。報告先は `console.error`（`[kumiki] error in route "/old": …`）と `app.error`（[ライフサイクル §7.2.3](./lifecycle.md#_7-2-3-the-app-error-reducer)）であり、`category: "route"`、`location` は読んだロケーションを名指す（`route "/old"`、何も読まれていなければ `route`）。報告は app が `/404` ページを描画してから行われるので、`app.error` reducer が emit したナビゲーションは、app をそこから先へ移す。上の sandbox された iframe では、`history` への書き込みは `replaceState` も `pushState` もすべて throw するので、app は URL を変えずに移り、reducer が emit した `navigate` や `navigate-replace` は `err` を返す（[§3.4](#_3-4-ルートライフサイクル)）。そのようなホストは memory ルータでマウントする（§3.3.4）。報告の間はどの dispatch も走っていないので、`app.init` のエントリのキーでの throw と同じく、`panic` step はその時点でホストの episode logger が開いている episode があるときだけそこに記録され、それ以外では `episode-id` は `None` である（[ライフサイクル §7.2.3](./lifecycle.md#_7-2-3-the-app-error-reducer)）。app がページを描画する前に `mount` が throw したとき、たとえば `app.start` reducer がその本体の外で throw したときは、app はそのページに着かない：ルートの解決中に throw されたものは `console.error` にだけ報告される。

`/404` は `app.routes` だけのものである。`sub-routes` マップ（[§3.6.2](#_3-6-2-child-route-map)）は自前の `/404` を持たず、`/404` に対してマッチされるサブルートもないので、そこに書いたエントリは tile を指名していてもリダイレクトでも決して使われない。これは E0001（`404-in-sub-routes`）で、エントリの位置で報告される。どのサブルートにもマッチしない子のパスは、親自身のパスにサブルートの tile があればそれを、なければ app の `/404` を描画する（[§3.6.3](#_3-6-3-matching-rules)）。`"/404/*"` の親ではその親自身のパスが `/404` なので、親がマッチしてどのサブルートもマッチしないパスは、やはり app の `/404` に落ちる。

### 3.1.4 ルートターゲットは引数を取らない {#_3-1-4-a-route-target-takes-no-argument}

ルートのエントリは tile を指名するだけで何も渡さない。したがって**指名される tile は `in=` を宣言できない** — 宣言していればエントリの位置で [E0213](./errors.md#e0213-call-arity-mismatch) になる。

```kumiki invalid
tile Panel in=Text = column(text($1))
app M caps=[] routes={"/" -> Panel, "/404" -> Panel} init=[]
```

サブルートのターゲット（[§3.6.2](#_3-6-2-child-route-map)）も同じであり、したがって `route-outlet` が描画するものも同じ規則に従う — outlet が映すのはマッチしたサブルートのターゲットであり、入り口は同じだからである。

そもそも引数が要る場面がない。描画されているルートは標準 slot `route`（[§3.2](#_3-2-current-route-state)）にあり、どの tile からも読める。入力を取る tile が tile の本体から呼べることは変わらない — `column(Panel("a"))` は影響を受けず、何も渡さないのはルートの位置だけである。

### 3.1.5 ルートターゲットが描画するもの {#_3-1-5-what-a-route-target-renders}

ターゲットの body は通常の tile の body（[§1.7.1](./language.md#_1-7-1-構文)）なので、リスト（`for`）になることも、何も描画しない（成り立たない `when`）こともある。ページも `route-outlet` もルートからノードを 1 つ受け取る。したがって、**body が 1 つのノード以外になりうるターゲットは、そこに `box` に入れて置かれる**。ルートは `Items` の代わりに `box(Items)` を描画する。

```kumiki
slot xs : List(Text) = ["a", "b"]
tile Items = for x in xs text("item " + x)
app M caps=[] routes={"/" -> Items, "/404" -> Items} init=[]
```

問うのは body が何に*なりうるか*なので、その時点で何になっているかにかかわらず `box` はある。空になったリストはページに空の `box` を残し、`if c then Items else text("none")` は `c` が変わっても `box` を保つ。リストになりうる、または何も描画しないことがあるのは `for` と `when` であり、`if` と `match` は腕のどれかがそうであるとき、プログラムの tile の呼び出しはその tile か、それに代わりうる `error-boundary` のフォールバックがそうであるときである。ターゲット自身の `error-boundary` のフォールバックも同じように数える。body が 1 つのノードであるターゲットも、そのフォールバックがリストになりうる、または何も描画しないことがあるなら `box` に入れて置かれる。それ以外のターゲットは 1 つのノードであり、そのまま置かれる。この `box` はターゲットの一部ではない。`tile.mount(Items)`（[§7.1.6](./lifecycle.md#_7-1-6-tile-mount-tile-unmount)）は `column(Items)` のときと同じく、`Items` が描画するノードについてのものである。リストの周りにレイアウトが要るターゲットは、`column(for x in xs …)` のようにコンテナを自分で書く。

---

## 3.2 現在のルート状態 {#_3-2-current-route-state}

ランタイムは `Route` 型の標準 slot `route` を提供し、描画中のルートに保つ。プログラムは読むだけで、宣言はしない（[E0115](./errors.md#e0115-reserved-slot-name)）。

`Route` 型は[標準ライブラリ](./stdlib.md#_2-1-3-domain-types-provided-by-the-standard-library)が提供し、プログラムは名指すだけで宣言はしない（[E0231](./errors.md#e0231-reserved-type-name)）：

```kumiki fragment
type Route = {
    path: Text,                # "/todos/abc-123"
    pattern: Text,             # "/todos/:id"
    params: Map(Text, Text),   # {"id": "abc-123"}
    query: Map(Text, Text),    # ?foo=bar&baz=1 → {"foo":"bar","baz":"1"}
    hash: Option(Text)         # #section
}
```

tile から参照：

```kumiki snippet
tile TodoDetail = column(
                    heading("Todo " + route.params.get-or("id", "?")),
                    ...)
```

この slot はどこで読んでも — tile、reducer、`fn`、テスト、`run-reducer` が返す `slots` — この型を持ち、`route.enter` / `route.leave` / `route.error` の reducer の [`$route`](#_3-4-ルートライフサイクル) も同じである。型に無いフィールド、たとえば `route.parms` は [E0108](./errors.md#e0108-undef-member) であり、`Int` の slot への `depth := route.path` は [E0201](./errors.md#e0201-type-mismatch) である。検査器はどちらも標準ライブラリの `Route` の定義から型付けする。それ以外のトリガの[プリフェッチ](#_3-8-prefetch)対象は `$route` を宣言された型なしで読む：自分のトリガで発火したときは空だからだ（[§3.4](#_3-4-ルートライフサイクル)）。

---

## 3.3 ルート遷移

### 3.3.1 link 要素（推奨）

```kumiki fragment
tile Nav = row(
             link(to="/")        {text: "Home"},
             link(to="/todos")   {text: "Todos"},
             link(to="/settings"){text: "Settings"})
```

`link` は自動的に `nav.push` capability を使う（暗黙）。`<a href>` と異なりフルリロードしない。

値から組み立てるパスはテンプレートで書き、値を `params` に、クエリ文字列を `query` に置く：

```kumiki snippet
link(to="/todos/{id}", params={"id": todo.id.show}, query={"tab": tab}) {text: "Open"}
```

どちらも `Map(Text, Text)` で、`navigate` のものと同じように読まれる（[§3.3.3](#_3-3-3-動的パス構築)）。

`to` に書けるのは**このアプリが配信するパス**である。どのルートも一致しないパスは、書かれているところまで読んで `check` が警告する（[W0233](./errors.md#w0233-unmatched-path-warning)）。別オリジンの宛先（`https://example.com/docs`、`mailto:` / `tel:` など）はルーターが扱えない。`history.pushState` に渡せるのは同一オリジンの URL だけだからである。そうしたリンクはそもそも横取りされず、クリックはブラウザのものとして `<a href>` と同じように遷移する。`external`（[stdlib §2.3.2](./stdlib.md#_2-3-2-テキスト要素)）はリンクがアプリを離れることを*宣言*し、加えて新しいブラウジングコンテキストで開くためのものであり、別オリジンのリンクを動かすためのものではない。同一オリジンの絶対 URL（`http://localhost:3000/todos`）は同一オリジンなので、ブラウザではなくルーターが受け取り、どちらのルータでもその URL が示すパス・クエリ・ハッシュ（`/todos`）へ移る。ページのスキームを名指すがホストを名指さないもの（`http:` のページ上の `http:b`）は、URL パーサにとっては相対の `b` なので、相対の `to` と同じく現在の location に対して解決される：`/docs/intro` 上では `/docs/b` へ行く。宛先が別オリジンであるとは、それが自身のスキームまたはホストを名指し、ページ内の `href` をブラウザが読むとおりに——document のベース URL、サンドボックスのフレームの `about:srcdoc` なら親から受け継ぐベース URL に対して——読むと、ページとは別のオリジンに行き着くことである：`//example.com/docs` と `/\example.com/docs` はホスト `example.com` を、`https:` のページ上の `http:b` はホスト `b` を名指す。オリジンが opaque なサンドボックスのフレームでは、そうした宛先はすべて別オリジンである。`http:`・`https:`・`mailto:`・`tel:`・`sms:` 以外のスキーム（`javascript:` など）や、オリジンを名指すが URL ではないもの（`http://[` など）、`params` がセグメントを `.` か `..` で埋めたもの（[§3.3.3](#_3-3-3-動的パス構築)）へ行くリンクは無い。そうしたリンクは、ページでも[配信される HTML](./runtime.md#_10-6-1-ssr) でも `href` なしで描画されるので、修飾キー付きのクリックにも、「新しいタブで開く」にも、スクリプトがまだ動いていないページにも、たどる先が無い。クリックしても何も起きず、ランタイムはその理由を `console.warn` に出す。

パスでない `to`——`?page=2`、`#faq`、`install`、`../guide`、`""`——は相対である。`<base>` の無いページでブラウザが `href` を解決するのと同じく、URL 標準に従って現在の location に対して解決される：`/docs/intro` 上では `?page=2` は `/docs/intro?page=2` へ、`#faq` は `/docs/intro#faq` へ、`install` は `/docs/install` へ、`../guide` は `/guide` へ、`""` は表示中のパスとクエリへ（ハッシュは付けずに）行く。`navigate` / `navigate-replace`（§3.3.2）に渡す `path` も同じように解決される。`//` で始まるパスに解決されるものは、このアプリのそのパスへ行く：`/docs/intro` 上で `.//x` はホスト `x` ではなくパス `//x` へ行く。パス（`/docs`）は何かに対して解決されることはないが、どの宛先とも同じく URL パーサが書く形で保持される（§3.1.1）。表示中のページでの `#faq` はページ内ジャンプであり、ルートを切り替えずに、それが指す要素へスクロールする（[§3.9](#_3-9-スクロール復元)）。

ルータが解決に使うのは現在の location であり、document のベース URL ではない。`kumiki build` が書くページには `<base href="/">`、または `--base` のパスの `<base>`（[§3.3.5](#_3-3-5-base-path)）があるので、相対リンク自身の `href`——ホバー時にブラウザが表示し、修飾キー付きのクリックや「新しいタブで開く」でたどるもの——は代わりにそれに対して解決される：`/docs/intro` 上の `install` は、普通のクリックでは `/docs/install` へ行き、`href` は `/install` を指す。memory ルータでは `href` はホストページの URL に対して解決される。両者が一致しなければならない所ではパスを書くこと。

### 3.3.2 effect として書く

reducer から遷移するには effect を emit：

```kumiki fragment
reducer save  on=ui.click(SaveBtn)
              do= emit persist(todos)
                  emit navigate({path: "/todos", params: {}})
```

ビルトイン effect — そのシグネチャ。プログラムはこれらを宣言せずに emit する（[E0234](./errors.md#e0234-reserved-effect-name)）:

```kumiki fragment
effect navigate         cap=nav.push     in={path: Text, params: Map(Text, Text), query: Map(Text, Text), external: Bool}    out=Unit
effect navigate-replace cap=nav.replace  in={path: Text, params: Map(Text, Text), query: Map(Text, Text), external: Bool}    out=Unit
effect navigate-back    cap=nav.back     in=Unit                                                                             out=Unit
```

`path` は、どちらのルータでも、リンクの `to` と同じ宛先である（[§3.3.1](#_3-3-1-link-要素-推奨)）：ページのオリジン上の宛先は `external` の有無によらずルータのものであり、effect は、そこへのリンクと同じく、アプリをその URL が示すパス・クエリ・ハッシュへ移す。このアプリのパスとして書かれたテンプレートは、`params` が何を持っていてもパスのままである：`{path: "/{team}/{user}", params: {team: "", user: "evil.com"}}` はホスト `evil.com` ではなく、このアプリのパス `//evil.com` へ行く。

別オリジンの宛先へアプリが離れるのは、effect が `external: true` でそう明示したときだけである。ブラウザがたどるリンクには訪問者のクリックがあるが、`navigate` は reducer が算出したどんな path でも実行し、その path はサインイン後の `?next=` のように訪問者が送ったものから来うる。`external` が無ければ、そうした宛先は拒否される：何も遷移せず、effect の `err` の `message` が宛先のオリジンを、オリジンが無ければスキームを示す（`"https://example.com" is outside this app; add external: true to follow it`）。訪問者が送ったものから取った宛先に `external: true` を付けると、アプリはオープンリダイレクトになる。アプリが訪問者をその宛先へ送るつもりの所でだけ書くこと。

`external: true` があれば、どちらのルータでもルータは動かず、ブラウザが宛先を受け取る：`navigate` は `location.assign` を、`navigate-replace` は `location.replace` を呼ぶ。別の document を読み込む宛先（`https:` の URL など）では、アプリはルート間を移動するのではなくアンロードされるので、ブラウザがたどるリンクと同じく、`route.leave` reducer は走らず、leave ガードもこの移動を保留しない（[§3.5.2](#_3-5-2-leave-ガード)）。`navigate` はそのための履歴エントリを追加し、`navigate-replace` は現在のエントリを置き換える。`mailto:`・`tel:`・`sms:` の宛先は document を読み込まない：ブラウザはそれを別のアプリケーションに渡し、アプリはその場に留まり、履歴エントリも追加されない。ユーザーアクティベーションの無いもの、たとえば `http.ok` reducer が emit したものをブラウザが無視することもあり、そのときも effect は `ok` を返す。memory ルータでは、遷移する document はアプリが埋め込まれている document——iframe ならそのフレーム、Web Component ならホストページ——であり、その中のリンクと同じである。

リンクでもたどらない宛先は、`external` の有無によらず拒否される：`http:`・`https:`・`mailto:`・`tel:`・`sms:` 以外のスキーム（`javascript:` や `data:` など。`"javascript:" is a scheme this runtime does not navigate to`）と、オリジンを名指すが URL ではない宛先（`https://exa mple.com/x` など）である。`message` は宛先全体ではなくスキームを示し、URL ではない宛先は 200 文字で切って示す。

標準 effect は `policy` も `retry` も取らない。訪問者の入力に合わせて検索ページのアドレスを書き換えるときのように、それらが要る移動は、`nav.push` か `nav.replace` に対するプログラム自身の effect で書く（[標準ライブラリ §2.5](./stdlib.md#_2-5-standard-capabilities)）。動く例：[navigation-with-a-policy](https://github.com/kumikijs/Kumiki/blob/main/packages/examples/regressions/navigation-with-a-policy.kumiki)。

### 3.3.3 動的パス構築

```kumiki snippet
emit navigate({path: "/todos/{id}", params: {"id": todo.id.show}})
```

`{name}` は、パスのどこに何度書かれていても、その名前の `params` のエントリの値に置き換わる。値はパーセントエンコードされ、書かれたパスセグメント 1 つの中に収まる：`params: {"id": "a/b"}` なら `"/todos/{id}"` は `/todos/a%2Fb` へ行き、ルート `/todos/:id` にマッチして `route.params` には元の `a/b` が入る。`+` で連結した値はパスの一部として読まれるので、そこでの `a/b` は別のルートを指す。

リクエストと同じく（[HTTP §6.1.2](./http.md#_6-1-2-standard-effect)）、`.` と `..` は、どうエンコードしてもセグメントの名前にならない：ブラウザは前者を取り除き、後者を手前のセグメントごとパスから取り除く。そのため、`params` がセグメントをどちらかで埋めた宛先は、どちらのルータでも、`external` の有無によらず、どこへも行かない：effect の `err` の `message` は `{id} is "..", which names no path segment` となり、`link` は `href` なしで描画される（§3.3.1）。

対応するエントリが無い `{name}` はそのままパスに残る。両方がリテラルなら `check` が警告する（[W0223](./errors.md#w0223-unfilled-path-param-warning)）。

`query` はクエリ文字列になる：各エントリは URL エンコードされ、パスが既に持つクエリ文字列の後ろ・ハッシュの前に付け足される。`link` の `to`・`params`・`query`（[§3.3.1](#_3-3-1-link-要素-推奨)）も、リクエストの `url`・`params`・`query`（[HTTP §6.1.2](./http.md#_6-1-2-standard-effect)）も、同じように読まれる。空白はフォームと同じく `+` と書かれるが、`mailto:`・`tel:`・`sms:` の宛先のクエリでは `%20` と書かれる。それを開くものは `+` をそのまま表示するからである。`image` の `src` のようなそれ以外の URL では、`.url-encode`（[標準ライブラリ §2.2.6](./stdlib.md#_2-2-6-text)）が値を 1 つのセグメントとして書く。

### 3.3.4 ルータソース：`history` と `memory`

デフォルトでは、ランタイムは**周辺 document** の location/history を読み書きする：`mount(app, el)` は初期ルートを `location.pathname` から解決し、ページのオリジンへの `navigate` / link クリックは `history.pushState` / `replaceState` を呼ぶ。実 origin で配信されるアプリにはこれが正しい。

**埋め込み／サンドボックスホスト**——docs プレイグラウンドの `<iframe srcdoc sandbox="allow-scripts">`、Web Component、Kumiki アプリがトップレベル URL を所有しない任意の埋め込み——では本物のパスが無く（初期マッチは `/404` になり、2 ページ以上のアプリではそれは最初に開くページではない）、origin が opaque（`history.pushState` が `SecurityError` を投げる）。それらでは **memory ルータ**でマウントする：

```js
mount(app, el, { router: "memory", initialPath: "/" }); // initialPath は任意、デフォルト "/"
```

memory ルータは現在のパスをメモリに保持する：初期ルートは（`location` ではなく）`initialPath` から解決され、`navigate` / `navigate-replace` / `navigate-back` / link クリックはそのメモリ内パスを更新して再描画し、`history.*` には触れない。別オリジンへのリンクと、`external: true` を付けた別オリジンへの `navigate` は、このルータでもページを離れる（§3.3.2）。パスパラメータ・query・リダイレクト（`->>`）・`/404` フォールバック・相対の宛先（[§3.3.1](#_3-3-1-link-要素-推奨)。メモリ内の location に対して解決される）はすべて同一に振る舞う——変わるのは location の*ソース*だけ。空白や ASCII 以外の文字を含むパスは、URL 標準が解決するとおり、どちらのルータでもパーセントエンコードした形で保持される。ブラウザが `location.pathname` を URL パーサに通すのと同じく、`initialPath` と push されるすべての宛先も URL パーサを通る（§3.1.1）。`router: "history"` がデフォルトのままなので、実 origin で配信されるアプリは影響を受けない。埋め込みシームが公開する：自動マウントするバンドルはマウント前に `globalThis.__kumikiMount`（例 `{ router: "memory" }`）を読み、`defineKumikiElement(tag, app, { router: "memory" })` は Web Component へ転送する。

### 3.3.5 ベースパス {#_3-3-5-base-path}

アプリは、オリジンのルートではなく、その下のパスで配信できる：`https://name.example/my-app/` のプロジェクトサイトや、1 つのホストに並ぶ複数のアプリの 1 つなどである。そのパスをアプリの**ベースパス**と呼ぶ。プログラムには書かない：ルートもリンクも `navigate` もその下のパスなので、同じソースがどのベースの下でも動く。

ベースは、アプリをビルドする所か mount する所で渡す：

| 場所 | 渡し方 |
|---|---|
| `kumiki build`、`kumiki dev` | `--base /my-app/`（[ランタイム §10.8](./runtime.md#_10-8-build)） |
| Vite プラグイン | Vite 自身の `base`。プラグインの `base` オプションがあればそちら（[ランタイム §10.8.1](./runtime.md#_10-8-1-vite-plugin-kumikijs-vite)） |
| `compile(source, options)` | `base: "/my-app/"` |
| `mount`、`hydrate`、`defineKumikiElement`、`renderToString`、`globalThis.__kumikiMount` | `base: "/my-app/"`。アプリがビルドされたときのベースより優先される |

両端のスラッシュは省いてよい。Vite が CDN 用に受け取る完全な URL はページではなくアセットの場所を言うものであり、相対のベース（`""`、`"./"`）はパスを名指さない。どちらの場合も、ベースを渡さないときと同じく、アプリはルートにある。

ベースが `/my-app/` のとき：

- `/my-app/todos/7` のページはルート `/todos/:id` にマッチし、`route.path` は `/todos/7` である。`/my-app` と `/my-app/` はどちらも `/` である。
- `link(to="/about")` の `href` は `/my-app/about` で、クリックも、新しいタブも、コピーしたアドレスもそこへ行く。`/about` への `navigate` とリダイレクトは、アドレスバーに `/my-app/about` を入れる。`external` を付けても変わらない：`link(to="/manual.pdf") {external: true}` は `/my-app/manual.pdf` へ行く。
- プログラムが書くパスがベースの外へ出ることはない：`/../x` は、オリジンのルートにあるときと同じく、アプリの `/x` である。
- ベースは大文字と小文字も含めて書かれたとおりに比べる。`/my-apple` は `/my-app/` の下ではない。

**ベースの外のパスはアプリのものではない。** それを名指せるのは完全な URL だけである。そこへのリンク（`https://name.example/other/`）は、別オリジンへのリンクと同じくブラウザに任され、そこへの `navigate` には `external: true` が要る（[§3.3.2](#_3-3-2-effect-として書く)）。その `err` の `message` はオリジンとパスを名指す。ベースの外のページで開いたアプリは `/404` ページを表示し、`route.path` は `/` になる。ランタイムは `"/other/x" is outside "/my-app/", the base path of this app` を、カテゴリ `route` の panic として報告する。Back や Forward でそのようなページへ移っても、アプリは表示中のルートのままであり、そこからたどる相対の宛先はそのルートに対して解決される。

どのパスでも 1 つのページを表示するアプリ（[§3.1.3](#_3-1-3-404-is-reserved)）には、ベースの外のページがない。よそのサイトのページに置かれたウィジェットのように、ベースの外のページに埋め込まれたとき、アプリは `/` にあり、何も報告しない。

memory ルータでは、`initialPath` もメモリに保持するパスも、`route.path` と同じくベースの下のパスである。ベースが現れるのはリンクの `href` だけである。

ベースが関わるのはルートである。画像・スタイルシート・HTTP リクエストの URL は、ブラウザが書かれたとおりに読むので、`image(src="/logo.png")` はオリジンの `/logo.png` を求める。アプリの隣に置いたファイルには `image(src="logo.png")` と書く：`kumiki build --base` と `kumiki dev --base` のページには `<base href="/my-app/">` があり、ブラウザはどのルートでもそれに対して解決する。

サーバーは、ルートにあるアプリと同じく、ベースの下のすべてのパスにアプリのページを返す。ファイルのないパスに `404.html` を返すホストなら、`index.html` をその名前でコピーしておけばよい。

---

## 3.4 ルートライフサイクル

ルート切替時に発火するイベント：

| イベント | タイミング |
|---|---|
| `route.leave(pattern)` | 旧ルートを離れる直前 |
| `route.enter(pattern)` | 新ルートに入った直後 |
| `route.error(pattern)` | そのルートの tile が描画中に throw したとき（[ライフサイクル](./lifecycle.md#_7-1-list-of-lifecycle-events)） |

**`pattern` は宣言済みのルートを指す。** `app.routes`（[§3.1](#_3-1-ルートの宣言)）か `sub-routes` マップ（[§3.6.2](#_3-6-2-child-route-map)）の中で tile を描画するエントリ（`->>` ではなく `->`）のキーであり、書かれたとおりにそれらのキーと比較される — パスと照合されるのではない。`route.enter("/todos/:id")` は id によらず `"/todos/:id"` として宣言されたルートで発火し、`route.enter("/*")` が発火するのは `"/*"` として宣言されたルートだけで、すべてのルートではない。そうしたキーを指さないパターン — タイポ、glob、あるいはルートが表示される前にルーターが辿る `->>` リダイレクトのキー — は決して発火しないので、`kumiki check` がパターンの位置で報告する（[E0228](./errors.md#e0228-undef-route-pattern)）。ルーターが行き着かない `sub-routes` のキー——`app.routes` のエントリが、そのキーのマッチするすべてのパスを親より先に取るもの（[§3.6.3](#_3-6-3-matching-rules)）——は、宣言されていても表示されることがない：`kumiki check` は代わりにそのキーの位置で警告し（[W0218](./errors.md#w0218-shadowed-sub-route-warning)）、別のエントリが同じキーを宣言していなければ、それを購読する reducer を名指す。

**ルートはパターンの連鎖の下でマッチする**：トップレベルのパターンと、そのルートの tile が `sub-routes` を宣言していれば、その下でマッチしたサブルートのパターン（親のデフォルトの子を含む、[§3.6.3](#_3-6-3-matching-rules)）である。`"/settings/*" -> SettingsLayout` とそのレイアウトの `"/settings/account" -> AccountSettings` があるとき、`/settings/account` での連鎖は `"/settings/*"`、`"/settings/account"` である。親と同じキーのサブルート（`"/docs/*"` のマップの中の `"/docs/*"`）は親自身のパターンであり、連鎖はそれを 1 度だけ持つ。各イベントは連鎖のすべてのパターンについて発火する：`route.enter` は親、続いてそのサブルートの順、`route.leave` はサブルート、続いてその親の順で、1 つのパターンの reducer は定義順に走る。どれも同じ `$route` を受け取り、その `pattern` はトップレベルのものである（[§3.2](#_3-2-current-route-state)）。そのうちの 1 つが emit した `navigate` か `navigate-replace` でアプリが移ると、そのナビゲーションのパスによらず — ルート上のクエリやハッシュの変更も含め — そのイベントの残りの reducer は走らない：そのナビゲーションはそれらが発火した遷移を置き換え、代わりに自分の遷移のイベントがあればそれを発火するので、それらが発火した遷移はスクロールしない（[§3.9](#_3-9-スクロール復元)）。そうでない限り、emit したものの dispatch や、それを記録するホストの episode logger のように、1 つが本体の外で throw しても次の reducer は実行され、遷移はそうでなかったときのとおりに進む：leave ガードの `confirm` が開いたダイアログは遷移を保留したままであり（[§3.5.2](#_3-5-2-leave-ガード)）、そうでなければアプリはそのルートに入り、[§3.9](#_3-9-スクロール復元) のとおりにスクロールして描画する。throw されたものは、遷移が保留されるか完了した後に、1 つの throw のまま、または実行された順に各 throw を持つ 1 つの `AggregateError` として渡る。遷移を始めたのが `navigate` か `navigate-replace` effect、または memory ルータの下の `navigate-back` なら、それはその effect の `err` になり、その `message` が各 throw を挙げる。それ以外は遷移を始めたリスナーの外へ出る：リンクをたどったリスナー、戻る・進むに応えたリスナー（history ルータの下の `navigate-back` には、ブラウザが戻ると同じく応える）、または leave ガードのダイアログの Yes を受けたリスナーである。保留された遷移はその Yes で完了するので、その `route.enter` reducer が throw したものは、遷移がどこから始まったかによらず Yes のリスナーの外へ出る。ブラウザが表示中のページに戻るのを待った遷移（[§3.5.2](#_3-5-2-leave-ガード)）は、完了したとき、または別の遷移に置き換えられたときに、その effect に答える。待ったのがリンクなら、throw されたものは未処理の rejection として報告される。sandbox された iframe や、書き込み回数の上限を超えたときのように、ブラウザが遷移を履歴に書くことを拒否しても同じである：その時点でルートはもう離れているので、アプリは URL を変えずに次のルートに入り、拒否はほかの throw とともに渡る。初期ルートの `route.enter` reducer は、`mount` がそれらの throw したものを投げる前にすべて実行され、`mount` は自身の最初の描画をせずに投げる。マウントの `tile.mount` reducer も同様に、throw したものが `mount` の外へ出る前にすべて実行される（[ライフサイクル §7.1.6](./lifecycle.md#_7-1-6-tile-mount-tile-unmount)）。

別のパスへのナビゲーションは切替であり、両方のイベントを次の順で発火する：離れるルートの連鎖のすべてのパターンの `route.leave`、続いて入るルートの連鎖のすべてのパターンの `route.enter`。2 つが同じパターンでも同じである。`/todos/1/edit` から `/todos/2/edit` への移動は todo 1 を離れて todo 2 に入り、`sub-routes` の親の下で子を切り替えると、古い子と親を離れてから、親と新しい子に入る。表示中のパスに留まるナビゲーションは切替ではない：ルートに留まるので `route.leave` は走らず、leave ガード（§3.5.2）が確認を求めることもない。宛先がハッシュを持ち、クエリも保つなら（`/docs` 上の `#faq`）、それはページ内ジャンプ（[§3.9](#_3-9-スクロール復元)）であり、`route.hash` を更新して `route.enter` を走らせない。ハッシュだけが違う 2 つのエントリの間の戻る・進むも `route.enter` を走らせない。それ以外（クエリが変わる、link や effect がハッシュを落とす、表示中の URL をハッシュなしでたどる）では、`route` slot は更新され、連鎖の `route.enter` が新しい `$route` で再び走るので、`$route.query` から読み込む reducer は新しいクエリを受け取る。離れるルートの無い初期ルートも、連鎖のすべてのパターンについて `route.enter` だけを発火する。アプリの起動中に `app.init` か `app.start` の reducer が emit した `navigate` は、その `route.enter` が走る前に初期ルートから行うナビゲーションである。それ自身が `route.enter` を走らせるものは初期ルートの `route.enter` に取って代わり、初期ルートのものは後から走らない。ページ内ジャンプや、leave ガードが止めたナビゲーションは、初期ルートの `route.enter` をそのまま走らせる。それを捕える `error-boundary` の無い描画が panic すると、表示中のルートのすべてのパターンについて親から順に `route.error` を発火し、各 reducer の `$event.pattern` はその reducer が指すパターンである（[ライフサイクル §7.5](./lifecycle.md#_7-5-404-と-error-ページ)）。

```kumiki fragment
reducer loadTodoOnEnter
    on=route.enter("/todos/:id")
    do= todos[$route.params.get-or("id", "")] := Loading
        emit loadTodo($route.params.get-or("id", ""))

reducer cleanupOnLeave
    on=route.leave("/todos/:id")
    do= editing := None
```

`$route` は新（または旧）ルートを表す bind。

**`$route` が束縛されるのは、ルートライフサイクルの経路とプリフェッチの経路だけである。** ランタイムがこれをペイロードに入れるのは `route.enter` / `route.leave` / `route.error` の reducer と、link が[プリフェッチ](#_3-8-prefetch)の対象に指名した reducer を発火させるときである。テストは `route.enter` / `route.leave` / `route.error` の reducer に、テストが seed した route を渡す（[テスト §8.2.5](./testing.md#_8-2-5-the-route-slot)）。別のトリガのプリフェッチ対象には渡さない。テストはそれをそのトリガで発火させるからである。それ以外の reducer から読むと [E0119](./errors.md#e0119-route-bind-out-of-scope) になる：ペイロードにルートが無いので、失敗するのではなくフィールドがすべて `undefined` を返す。それらの外側の reducer が欲しいのは [`route` slot](#_3-2-current-route-state) — ランタイムが保守しており、現在のルートを保持し、どの層からも読める。

検査はこれを *reducer* の性質として読む（reducer のトリガは 1 つだから）：プリフェッチ対象は名前で免除される。したがって、プリフェッチ対象であり別のトリガでも発火する reducer は、どちらの経路でも `$route` を読めてしまい、プリフェッチが発火させなかった側では空のものを受け取る。`prefetch` に reducer を指名することが、その reducer に対する検査を切ることになる。

---

## 3.5 ガード

ルート遷移を阻止したいケース（未保存変更、未ログインなど）。

### 3.5.1 enter ガード {#_3-5-1-enter-guard}

`route.enter(pattern)` の reducer 中で `emit navigate-replace(...)` を出すと、リダイレクトとして扱われる。

```kumiki fragment
reducer requireAuth
    on=route.enter("/admin/*")
    do= if session == SignedOut
        then emit navigate-replace({path: "/login", params: {}, query: {}})
```

ガードがリダイレクトしたあとは、連鎖の残りの `route.enter` の reducer は走らない（[§3.4](#_3-4-ルートライフサイクル)）。したがって `route.enter("/admin/users")` のローダーは `/login` へ向かう途中で走らない。

**最初のルートのガードは、effect の応答をまだ見られない。** アプリは起動と同じターンの中、`app.start` のすぐ後に最初のルートへ入る（[ライフサイクル §7.1.1](./lifecycle.md#_7-1-1-app-start)）。その時点で応答した effect は 1 つもなく、`app.init` の `storage.read` も例外ではない。slot をストレージの値から始めることもできない。したがってガードに見えるのは、初期値と `app.start` の reducer が書いた値だけである。サーバが描画したページを hydrate するときは、サーバの `app.init` が読み込んだものに限って見える（[ランタイム §10.6.2](./runtime.md#_10-6-2-hydration)）。ただし、ブラウザのストレージは `app.init` で読まない。サーバにはストレージがないのでそこでは `.err` になり、hydration は `app.init` をもう一度走らせない。読む場所は、ブラウザだけが走らせる `app.start` の reducer である。

そのため、ストレージから埋める slot には、「無い」とは別に「まだ分からない」を表す値が要る。`session : Option(SessionId) = None` として `session.is-none` を見るガードは、サインイン済みの訪問者をリロードのたびに `/login` へ送る。3 つの状態の持ち方と、応答が届いてからすることは [§3.11](#_3-11-example-routing-with-authentication) にある。

### 3.5.2 leave ガード

未保存変更があるなら遷移を止めたい場合：

```kumiki fragment
slot dirty : Bool = false

reducer guardEdit
    on=route.leave("/todos/:id/edit")
    do= if dirty
        then emit confirm({title: "破棄してよい?", onYes: continueLeave, onNo: stayHere})
        else ()
```

`confirm` は標準 effect（→ [標準ライブラリ](./stdlib.md)）で、回答を別 reducer に届ける。詳細は [ライフサイクル](./lifecycle.md)。

ガードが保留するのは遷移であり、連鎖の残りではない：離れるルートの `route.leave` の reducer は、ガードもそれ以外も、親のものも含めてすべて同じ 1 回の処理で走る。したがって No のあともルートは表示されたままで、それ以外の reducer が書いた値は残る。

ダイアログが開いている間、遷移は**保留**される：離れようとしているルートが画面に残り、`route` slot と `route.enter` は答えを待つ。答えの reducer が先に走り、そのあと Yes なら遷移を完了し、No なら遷移を取りやめて履歴を元のままにする：項目は変わらず、位置は表示中のルートの項目である。その reducer が本体の外で throw してもそうし、throw したものはそのあと、遷移の `route.enter` reducer が throw したものとともにボタンのリスナーの外へ渡る（[§3.4](#_3-4-ルートライフサイクル)）。遷移を保留して確定するのは、その遷移の leave ガードが emit した `confirm` のダイアログだけである。別の reducer が開いたダイアログは、ガードが走っている間に開いたもの（`app.error` reducer のものや、`route.leave` reducer の描画が発火する `tile.mount` reducer のもの）であっても、ガードのあとで開いたものと同じく何も保留せず、その答えは `onYes` か `onNo` を走らせるだけでアプリを動かさない。ガードのダイアログが 2 つ開いたときは、先に出た答えが遷移を確定し、もう一方のダイアログは答えのないまま閉じる。ホストが `notification.show` の provider を登録していても、ダイアログはランタイム自身のものである（[標準ライブラリ §2.5](./stdlib.md#_2-5-standard-capabilities)）。

**保留中の遷移は履歴に何も書いていない。** リンク・`navigate`・`navigate-replace` のダイアログが開いている間、URL は表示中のルートのままで、Yes がその遷移の項目を 1 つだけ書く。「戻る」と「進む」は、アプリに伝わった時点でブラウザをもう動かしているので、URL はその移動先である：Yes ならそこにとどまり、No なら動いた項目の数だけ戻る。ブラウザが戻り終えるまでには少し時間がかかり、その間にアプリが emit したナビゲーションはそれを待つ。表示中のページに戻れないことがあるのは、Navigation API のないブラウザで、アプリ以外のスクリプトが項目を追加したか、項目の state を置き換えたときだけである：そのとき No は、ブラウザがいる項目に、表示中のルートの URL を書く。動く例：[leave-guard-keeps-history](https://github.com/kumikijs/Kumiki/blob/main/packages/examples/regressions/leave-guard-keeps-history.kumiki)。

遷移を保留するのは開いたダイアログだけである。ガードの `confirm` がダイアログを開かないことがある：capability check がそれを拒否したとき（[ランタイム §10.4.2](./runtime.md#_10-4-2-capability-check)）、ホストが `confirm` を組み込んでいないとき（[ランタイム §10.4.1](./runtime.md#_10-4-1-acceptance)）、ホストの episode logger がそのリクエストの開始を記録する際に throw したとき（[ランタイム §10.4.5](./runtime.md#_10-4-5-delivery-of-results)）である。そうした `confirm` はそれらの節のとおりに報告され、何も保留しないので、ガードのダイアログが 1 つも開かなければ、遷移はガードが尋ねなかったときのとおりに進み、その `confirm` の `onYes` も `onNo` も走らない。別のガードのダイアログが開けば、それはいつもどおり遷移を保留する。その報告が発火する `app.error` reducer が開いたダイアログは上のとおり何も保留せず、遷移はそれがなかったときのとおりに進む。

遷移が保留されている間に届いたナビゲーションは、その遷移を置き換える：保留中の遷移は破棄され、開いたままのダイアログは答えのないまま閉じる（`onYes` も `onNo` も走らない）。新しいナビゲーションは表示中のルートから始まる：相対ターゲットはそのルートに対して解決し、そのルートの項目は、`navigate-replace` が置き換えない限り履歴に残る。保留中のリンクや `navigate` を置き換えた `navigate-replace` は、その遷移が追加するはずだった項目を使う。別のパスへのナビゲーションは表示中のルートから離れるので、そのルートの leave ガードがもう一度走る。表示中の位置（パス・クエリ・ハッシュ）へのナビゲーションは保留中の遷移を取り下げるだけである：ルートから離れていないので、ガードは走らず、`route.enter` も再び走らず、項目も増えない。`navigate-back` も、保留中のリンクや `navigate` を同じように取り下げる：その移動先の 1 つ前は表示中のページだからである。ブラウザの「戻る」は、表示中のルートを離れて 1 つ前の項目へ動くので、そのルートのガードがあらためて尋ねる。答えの reducer 自身が emit したナビゲーションも、その reducer が走ったあとで同じように遷移を置き換え、その答えはもう何も確定しない。ガード自身が emit したナビゲーションも、ルート上のクエリやハッシュの変更を含め、パスによらず遷移を置き換える（[§3.4](#_3-4-ルートライフサイクル)）：それより前に開いたガードのダイアログは答えのないまま閉じ、それよりあとに開いたダイアログはどの遷移も保留しないので、その答えは `onYes` か `onNo` を走らせるだけでアプリを動かさない。ガードが emit した `navigate-back` は、遷移の向きによらず、No と同じくその遷移を取りやめる。したがって保留中の遷移は、そのダイアログに答えが出るかどうかにかかわらず、次のナビゲーションを妨げることはない。アプリをアンマウントしたときも、保留中の遷移のダイアログは答えのないまま閉じる。

---

## 3.6 ネステッドルート {#_3-6-nested-routes}

`/*` をパターンに使うと、サブルートを別 tile に委譲できる。

### 3.6.1 親ルート

```kumiki fragment
app App
    caps   = [nav.push]
    routes = {
        "/settings/*" -> SettingsLayout,
        "/404"        -> NotFound
    }
```

### 3.6.2 子ルートマップ {#_3-6-2-child-route-map}

子ルートマップは tile 定義に `sub-routes` で書く：

```kumiki fragment
tile SettingsLayout
    sub-routes = {
        "/settings/account" -> AccountSettings,
        "/settings/billing" -> BillingSettings,
        "/settings"         -> SettingsHome
    }
    = page(
        heading("Settings"),
        row(
          column(
            link(to="/settings/account") {text: "Account"},
            link(to="/settings/billing") {text: "Billing"}),
          route-outlet()))           # 子ルートがここに描画される
```

`route-outlet()` は親ルート tile 内で子の描画位置を指定するプリミティブ。

親自身の body に書かれている必要はない。body が描画する tile——レイアウト用の補助 tile で、何段下にあってもよい——は親の木にインライン展開されるので、その outlet は親の outlet である。自身も `sub-routes` を宣言している tile も同じで、この親の中で描画されればその outlet はこの親の子を映し、その tile 自身の `sub-routes` が使われるのは、それがルートのターゲットになっている場所である。描画する木のどこにも `route-outlet` が無い親は [E0113](./errors.md#e0113-sub-routes-without-outlet) になる。

### 3.6.3 マッチング規則 {#_3-6-3-matching-rules}

- 親の `sub-routes` マップが使われるのは、[§3.1.2](#_3-1-2-マッチ順序) がそのパスに親を選んだときだけ。より具体的な兄弟（`"/settings/*"` と並ぶ `"/settings/:section"`）があればそちらがパスを取り、親を介さず自分のターゲットを描画する。そうした兄弟が子のマッチするすべてのパスを取るなら（そこでの `"/settings/account"`）、子は決して描画されず、`kumiki check` はそのキーの位置で警告する（[W0218](./errors.md#w0218-shadowed-sub-route-warning)）。兄弟がパスの一部しか取らない子（同じマップの `"/settings/*"` は `/settings/a/b` にもマッチする）は、残りのパスでは描画される。親のデフォルトの子（そこでの `"/settings"`）も、他のどのサブルートもマッチしない親のすべてのパスで描画される
- 子ルートは親パターン `/settings/*` の中で再マッチング
- 子ルートにマッチしなければ親の `/settings` (デフォルト) を使う
- それも無ければグローバル `/404`、つまり `app.routes` のものへ（[§3.1.3](#_3-1-3-404-is-reserved)）
- 1 つの親 tile が描画する木の中に複数の `route-outlet()` がある場合の挙動は **未定義**。ランタイムは最初に見つかった outlet にのみ子を描画し、残りは空のまま放置する。tile 設計では outlet を 1 つに保つこと。
- 子は親の**配下**で描画される。親の `error-boundary` は子を覆い、子が自身で宣言した境界があればそちらが勝つ（[ライフサイクル §7.3](./lifecycle.md#_7-3-エラー境界-タイル単位)）。
- `ui.<ev>(<親>)` の subscription は子へ持ち上げられない：route が子を実行時に選び、コード生成は子をそれ自身の route の対象としてコンパイルするので、subscription が届くのは親自身が描画するものだけである。子の tile を購読すれば（`ui.click(<子>)`）、route がそれをどこに表示しても実行される（[W0212](./errors.md#w0212-ui-event-tile-mismatch-warning)）。

---

## 3.7 クエリパラメータ {#_3-7-query-parameters}

クエリは `route.query` から読む。書き込みは `navigate` の `params` には含まれず、別フィールド `query` で渡す。

```kumiki snippet
emit navigate({
    path: "/search",
    params: {},
    query: {"q": searchTerm, "page": "1"}
})
```

`navigate` effect の `in` 型はこれを許す拡張版：

```kumiki fragment
effect navigate cap=nav.push
                in={path: Text, params: Map(Text, Text), query: Map(Text, Text), external: Bool}
                out=Unit
```

`params` と `query` は未指定なら `{}`、`external` は `false`（§3.3.2）。

---

## 3.8 プリフェッチ {#_3-8-prefetch}

リンクがビューポートに入ったときに先にデータを取りたい：

```kumiki snippet
link(to="/todos/abc-123") {
    text: "Todo abc-123",
    prefetch: loadTodo,           # emit する reducer 名
    prefetch-args: {"id": "abc-123"}
}
```

`prefetch` は `IntersectionObserver` を経由してビューポート進入時に発火する標準機能。reducer は `route.enter` のときと同じ引数バインドで呼ばれる。reducer 名は上のように裸の識別子で書くほか、文字列リテラルでも書ける：`prefetch: "loadTodo"` も同じ reducer を指す。`prefetch-args` は reducer が `$route.params` として読むものなので `Map(Text, Text)` であり、`{"id": 7}` は [E0201](./errors.md#e0201-type-mismatch) である。

---

## 3.9 スクロール復元

戻る・進むは、着いた URL（パス・クエリ・ハッシュ）を離れたときのスクロール位置へ戻り、それ以外でルートに入る移動はトップへスクロールする。デフォルトで有効。1 ページだけのアプリ（[§3.1.3](#_3-1-3-404-is-reserved)）は自分では移動しないので、履歴のエントリは置かれたページのものであり、それぞれのスクロール位置はブラウザに任せる。

無効化したい tile：

```kumiki snippet
tile Chat
    scroll-restoration = false
    = scroll(...)
```

特定ルート進入時にトップへ。引数はアプリが宣言するルートを指し — ここでは [§3.1](#_3-1-ルートの宣言) の `"/todos/:id"` — 書かれたとおりに比較される（[§3.4](#_3-4-ルートライフサイクル)）ので、`route.enter("/*")` は「すべてのルート」を意味しない：

```kumiki fragment
reducer scrollTop on=route.enter("/todos/:id") do= emit scroll-to({x: 0, y: 0})
```

`scroll-to` は標準 effect。

宛先がハッシュを持ち、表示中のパスとクエリを保つナビゲーション——`/docs` 上の `#faq`、あるいはそこでの `/docs#faq`——は、ブラウザでフラグメントをたどるのと同じく**ページ内ジャンプ**である。`route.hash` を更新し、`route.leave` も `route.enter` も走らせず（[§3.4](#_3-4-ルートライフサイクル)）、トップへスクロールしない。代わりに、`id` がそのハッシュである要素をスクロールして表示する。要素はアプリがマウントされたルート——document、または `shadow: true` で定義した Web Component の shadow root——から、書かれたままのハッシュ、次にパーセントデコードしたハッシュで探す。パーセントデコードできないハッシュ、たとえば `#50% off`（`50%%20off` として保持される）は書かれたままでしか探さない。`scroll-restoration = false` でもジャンプは止まらない。その id を持つ要素が無ければ、スクロール位置はそのままにする。同じハッシュをもう一度たどれば、もう一度ジャンプする。

同じパスとクエリでハッシュだけが違う、1 つのページの 2 つのエントリの間の戻る・進むは、ブラウザが document のフラグメント間を移るのと同じくページ内の移動である。`route.hash` を更新し、`route.leave` も `route.enter` も走らせず、そのエントリを離れたときのスクロール位置へ戻る。そのため、ジャンプの後で戻ると、ジャンプ前の位置へ戻る。位置が残っていないエントリ（再読み込みの後に history ルータが着くもの）は、ハッシュを持っていればその要素へジャンプする。`scroll-restoration = false` のルートでは、スクロール位置をそのままにする。

どちらの移動も、スクロールの前にページを描画する。その描画が throw したとき、たとえば描画が発火する `tile.mount` や `tile.unmount` の reducer が本体の外で throw したとき（[ライフサイクル §7.1.6](./lifecycle.md#_7-1-6-tile-mount-tile-unmount)）でも、ページはその時点で表示されているので、移動は上のとおりにスクロールする。throw されたものはスクロールの後に、別のルートへの遷移と同じく渡る（[§3.4](#_3-4-ルートライフサイクル)）：移動を始めたのが `navigate` か `navigate-replace` effect、または memory ルータの下の `navigate-back` なら、その `message` が各 throw を挙げるその effect の `err` として、それ以外はリンクをたどったリスナーか、戻る・進むに応えたリスナーの外へ。スクロール自体が throw するのは、ホストが `window.scrollTo` や `scrollIntoView` を置き換えたときだけである。そのときも移動の残りは走り（別のルートへの遷移でも、そのルートは描画される）、スクロールの throw はほかの throw と並んで、起きた順に渡る。

スクロールの前に別の遷移に追い越された遷移は、スクロールしない。遷移の `route.enter` reducer や、その描画が発火する `tile.mount`・`tile.unmount` の reducer は `navigate` か `navigate-replace`、または memory ルータの下の `navigate-back` を emit でき、それはその場で行われて自分の遷移としてスクロールし、ページはその後の遷移が置いた位置に留まる。これはルートへの遷移、ページ内ジャンプ、戻る・進むのどれでも同じであり、追い越された遷移も throw したものは渡す。leave ガードが保留したナビゲーション（[§3.5.2](#_3-5-2-leave-ガード)）はアプリを動かしておらず、その後に表示中の位置へ戻ってそれを取り下げるナビゲーションも同じなので、それらを行った遷移はスクロールし、その位置もそれらが無かったときと同じである：ルートへの遷移はページの先頭へ、戻る・進むはその項目を離れた位置へ、ページ内ジャンプはその要素へ。保留された遷移は Yes が答えられたときにページから離れるので、後でそのページへ戻ると、そのときのウィンドウの位置に戻る。

---

## 3.10 リダイレクト（静的） {#_3-10-redirects-static}

```kumiki fragment
app App
    routes = {
        "/old-path"  ->> "/new-path",     # ->> はリダイレクト
        "/new-path"  -> NewPage,
        "/404"       -> NotFound
    }
```

`->>` は **静的リダイレクト**。マッチした瞬間に、アプリのオリジン上の宛先への `navigate-replace` と同じく、URL をその宛先で置き換える。`external: true` を付けた `navigate-replace` と違い、別オリジンへは決して離れない（後述）。適用されるのは [§3.1.2](#_3-1-2-マッチ順序) でそのパスを持つエントリであるときだけで、表のどこに書かれていても、より具体的な描画ルートがあればそちらが勝つ。パスでない宛先は、link と同じく（[§3.3.1](#_3-3-1-link-要素-推奨)）、リダイレクト元のパスに対して解決される：`"/docs/old" ->> "moved"` は `/docs/moved` へ行く。

ターゲットはこのアプリが配信するパスを名指す。それ自身のオリジンを名指すもの——`https://example.com/away` や `mailto:`・`tel:` の URL、アプリがどのスキームで配信されていても `http:b` のようにスキームを書くもの、あるいは `//cdn.example.com/a` のようにホストを書くもの——はそうではない：リダイレクトはアプリ自身の履歴の中で URL を置き換え、そこに入れるのはアプリのオリジンの URL だけだからである。check はそれをエントリの位置で [E0125](./errors.md#e0125-redirect-unbound-param-redirect-off-origin)（`redirect-off-origin`）として報告する。表は比べるオリジンを持たないので、どのオリジンを名指していても同じである。ターゲットはソースに対して解決してから判定するので、`"/old" ->> ".//evil.com"` はこのアプリのパス `//evil.com` に行き着く。訪問者を別のサイトへ送るには、そこへの `link` を描画する。そのクリックはブラウザ自身がたどる（[§3.3.1](#_3-3-1-link-要素-推奨)）。

ターゲットは、ソースが束縛するものを使って書く：

- ソースの**パラメータ**は名前でターゲットに入る：`"/old/:id" ->> "/items/:id"` は `/old/42` を `/items/42` へ送り、`route.params.id` は `"42"` になる。セグメントは URL にあるとおりに運ばれるので、`/old/a%20b` は `/items/a%20b` に行き着き、`id` は `"a b"` になる。その URL を直接要求したときと同じである。
- **ワイルドカード**のソースはパスの残りを束縛し、ターゲットの `*` セグメントがそれを戻す：`"/docs/*" ->> "/help/*"` は `/docs/a/b` を `/help/a/b` へ、`/docs` そのものを `/help` へ送る。`*` を含まないターゲットは残りを捨てる：`"/docs/*" ->> "/help"` は `/docs` 以下のすべてのパスを `/help` へ送る。
- ソースが束縛しない `:name` や `*` をターゲットに書くと [E0125](./errors.md#e0125-redirect-unbound-param-redirect-off-origin) になり、エントリの位置で報告される。ターゲットのそれ以外の部分は書かれたとおりに使われる。
- ターゲットは URL 全体を置き換える。要求された URL のクエリやハッシュは引き継がれない。ターゲットへの `navigate-replace` が引き継がないのと同じである。ターゲットに書かれたクエリやハッシュは残り、パラメータはその前のパスに入る：`"/old/:id" ->> "/items/:id?ref=old"` は `/old/42` を `/items/42?ref=old` へ送る。

行き先そのものがリダイレクトされるなら、ターゲットへの `navigate-replace` と同じく、もう一度リダイレクトされる：ランタイムはどのリダイレクトも持たないパスに行き着くまで連鎖をたどり、最後のターゲットで URL を**1 回だけ**置き換える。最後の `navigate-replace` が残すのと同じく、そのクエリとハッシュも含む。各段はターゲットのパスだけで引くので、`"/a" ->> "/b?x=1"` と `"/b" ->> "/c"` があれば `/c` に行き着く。ターゲットがパス `/404` なら、そのパスにどのエントリがマッチするかにかかわらず連鎖はそこで終わるので、他のすべてのパスにマッチする `"/*" ->> "/"` があっても `"/gone" ->> "/404"` は `/404` の tile を表示する。`"/v1" ->> "/v2"` と `"/v2" ->> "/"` があれば、`/v1` への要求は `/` に行き着き、履歴には `/v1` を要求した位置に `/` が残るので、`navigate-back` はその前のページへ戻る。`sub-routes` マップ内のリダイレクト（[§3.6.3](#_3-6-3-matching-rules)）、アプリの `routes` と `sub-routes` マップをまたぐ連鎖、アプリがマウントされるパス、ルーティングモジュールを渡されたサーバーレンダリング（[ランタイム §10.6.1](./runtime.md#_10-6-1-ssr)）でも同じである。ルーティングモジュールがなければ、サーバーレンダリングがたどるのはパターンが書かれたとおりのパスであるリダイレクトだけである。

ページに行き着かない連鎖（すでに通ったパスへ戻ってくるもの、あるいは新しいパスへ進み続けるもの、たとえば `"/g/*" ->> "/g/x/*"`）は次のように捕まえる：

- 1 つのルートマップ（アプリの `routes`、または 1 つの tile の `sub-routes`）の中で、静的パスに対して書かれ静的パスを指すリダイレクトだけで閉じた循環であれば、check が [E0010](./errors.md#e0010-redirect-cycle) として報告する：`"/a" ->> "/b"` と `"/b" ->> "/a"`。パスはランタイムがマッチするのと同じくセグメントごとに比べ、相対的なターゲットはリダイレクト元のパスに対して解決する。
- それ以外はランタイムが止める：パラメータやワイルドカードを経由するループ（`"/p/:x" ->> "/q/:x"` と `"/q/:x" ->> "/p/:x"`）、ルートマップをまたぐもの、同じパスを繰り返さないもの。ランタイムはパスが戻ってきたとき、または連鎖が 21 回目のリダイレクトを必要としたときに諦め、それを `console.error` に報告し（`[kumiki] redirect loop: /p/1 ->> /q/1 ->> /p/1 — stopped, no redirect applied`、または 22 個のパスを並べた `[kumiki] more than 20 redirects: …`）、リダイレクトを適用しない。要求されたパスは URL に残り、どのリダイレクトにもマッチしなかったものとして描画される（描画するルートがマッチしなければ `/404` の tile）。

ターゲットは実行時になお別のオリジンに行き着きうる。パラメータやワイルドカードで始まるターゲットはその部分を訪問者の URL から取り、check はそれを見ない：`"/go/:x" ->> ":x"` は check を通り、`/go/mailto:me@example.com` を `mailto:me@example.com` へ送る。`"/go/*" ->> "*"` が `/go/https:/example.com` を `https:/example.com` へ送るのも同じである。コンパイラを通さずランタイム API で渡されたルート表は、それを書かれたとおりに含みうる。ランタイムは連鎖がそこに行き着いたところで、ループを止めるのと同じく止める：それを `console.error` に報告し（`[kumiki] redirect to another origin: /b ->> /away ->> https://example.com/away — stopped, no redirect applied`）、その連鎖のリダイレクトをどれも適用しない。どちらのルータでも、`sub-routes` マップでも、ルーティングモジュールの有無にかかわらずサーバーレンダリングでも同じなので、要求されたパスは URL に残り、どのリダイレクトにもマッチしなかったものとして描画される。

---

## 3.11 例: 認証付きルーティング {#_3-11-example-routing-with-authentication}

```kumiki
type SessionId = nominal Text
type Session   = Unknown | SignedOut | SignedIn(SessionId)

slot session  : Session       = Unknown
slot wanted   : Option(Route) = None
slot email    : Text          = ""
slot password : Text volatile = ""

slot signingIn : Bool       = false
slot inbox     : List(Text) = []

effect loadSession cap=storage.read
                   in=Unit
                   out=Result(Option(SessionId), Text)
                   map-request={key: "session", decode: Decoder.Json(SessionId)}

effect saveSession cap=storage.write
                   in=SessionId
                   out=Result(Unit, Text)
                   map-request={key: "session", value: $1}

effect signIn cap=http.post
              in={email: Text, password: Text}
              out=Result(SessionId, HttpError)
              map-request={url: "/api/session", body: Json($1), decode: Decoder.Json(SessionId)}

effect loadInbox cap=http.get
                 in=SessionId
                 out=Result(List(Text), HttpError)
                 map-request={
                     url: "/api/inbox",
                     headers: {"Authorization": "Bearer " + $1.show},
                     decode: Decoder.Json(List(Text))
                 }

reducer start
    on=app.start
    do= emit loadSession()

reducer sessionLoaded
    on=loadSession.ok($stored, _)
    do= session := match $stored with | Some(id) -> SignedIn(id) | None -> SignedOut
        emit navigate-replace({path: route.path, params: {}, query: route.query})

reducer sessionUnread
    on=loadSession.err(_, _)
    do= session := SignedOut
        emit navigate-replace({path: route.path, params: {}, query: route.query})

reducer requireAuth
    on=route.enter("/app/*")
    do= if session == SignedOut
        then { wanted := Some($route)
               emit navigate-replace({path: "/login", params: {}, query: {}}) }

reducer openInbox
    on=route.enter("/app/*")
    do= match session with
            | SignedIn(id) -> emit loadInbox(id)
            | _            -> ()

reducer inboxLoaded
    on=loadInbox.ok($messages, _)
    do= inbox := $messages

reducer inboxUnread
    on=loadInbox.err(_, _)
    do= emit toast({kind: "error", text: "Could not load the inbox"})

reducer doSignIn
    on=ui.submit(SignInForm)
    do= if not signingIn
        then { signingIn := true
               emit signIn({email: email, password: password}) }

reducer signedIn
    on=signIn.ok($id, _)
    do= let back = wanted
        session   := SignedIn($id)
        wanted    := None
        password  := ""
        signingIn := false
        emit saveSession($id)
        match back with
            | Some(to) -> emit navigate-replace({path: to.path, params: {}, query: to.query})
            | None     -> emit navigate-replace({path: "/app/inbox", params: {}, query: {}})

reducer signInFailed
    on=signIn.err(_, _)
    do= signingIn := false
        emit toast({kind: "error", text: "Could not sign in"})

tile SignInForm = form(
    column(
        input(bind=email, type="email", required=true) {id: "email", aria-label: "Email"},
        input(bind=password, type="password", required=true)
          {id: "password", aria-label: "Password"},
        button(text="Sign in", type="submit", loading=signingIn)
    ) {gap: "sm"}
)

tile LoginPage = page(heading("Sign in"), SignInForm)

tile AppShell = page(
    match session with
        | SignedIn(_) -> column(
                             heading("Inbox"),
                             text("at " + route.path + ", tab " + route.query.get-or("tab", "1")),
                             column(for message in inbox text(message)))
        | Unknown     -> text("Loading")
        | SignedOut   -> text(""))

app SignInGuard
    caps   = [storage.read, storage.write, http.get, http.post, nav.replace, notification.show]
    routes = {
        "/"      ->> "/app/inbox",
        "/login" -> LoginPage,
        "/app/*" -> AppShell
    }
    init   = []
```

リロードすると、アプリは `/app/inbox?tab=2` で開く。このときセッションについては何も分かっておらず、`session` は `Unknown` である（[§3.5.1](#_3-5-1-enter-guard)）。ガードはこれを通し、ページは読み込み中と表示する。ストレージの応答で決まる：

- どちらの応答でも、同じパスとクエリでルートに入り直す。`session` が決まった状態で、そのルートの `route.enter` の reducer がすべてもう一度走る。
- ストレージにセッションがあれば、訪問者はその場に留まり、`/login` が表示されることはない。`openInbox` はそのセッションで読み込む。`session` が `Unknown` の間は何も要求しない。セッションのないリクエストになり、セッションを求める API には拒否されるからである。
- なければ、ガードはルートを控えて `/login` へ移り、サインインするとそのパスとクエリに戻る。
- ストレージが読めないときは `.err` になる。それを受ける reducer がないと `session` は `Unknown` のままで、ページは読み込み中のままになる。
- セッションを `app.init` ではなく `app.start` で読むのは、サーバが描画したページでも読むためである（[§3.5.1](#_3-5-1-enter-guard)）。
- `signingIn` があるので、サインインは一度に 1 つしか進まない。2 つ目があると、その応答は 1 つ目が消した `wanted` を見て、受信箱へ移ってしまう。

動作する例：[71-sign-in-guard](https://github.com/kumikijs/Kumiki/blob/main/packages/examples/features/71-sign-in-guard.kumiki)。

---

## 3.12 設計上の判断記録

| 判断 | 理由 |
|---|---|
| `/404` を、アプリが置き換えられる組み込みのページにした | 404 のないまま本番に出ることはなく、特別なページが要らないアプリは何も書かなくてよい |
| マッチ順は具体度→定義順 | 並列開発で hash 順だと挙動が変動する |
| `link` を要素にした | 「nav.push を emit するボタン」と毎回書かせるのはトークンの無駄 |
| クエリを path に書かない | パスとクエリの混同を構造で防ぐ |
| ネステッドルートを tile に書く | ルート構造とビュー階層を一致させる |
| prefetch を link prop にした | reducer に書くと意図が散る |
| ガードを reducer で書く | 専用 DSL を増やさない（学習対象を最小化） |

---

## 3.13 次

- フォームの submit ハンドラ → [フォーム](./forms.md)
- HTTP fetch → [HTTP / Storage](./http.md)
- エラーページ / suspense → [ライフサイクル](./lifecycle.md)
