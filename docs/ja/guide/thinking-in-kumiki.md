# Kumiki の考え方

Hooks・Context・JSX は、人が読み書きして自然に感じるように磨かれてきた書き方です。コードの書き手が AI に移ると、同じ仕組みが負担になります。Kumiki はこの負担を、規約ではなく**言語の構造**でなくします。

| React での書き方 | AI の負担になる理由 | Kumiki では |
|---|---|---|
| コンポーネントごとの `useState`、Context | 状態の場所と、それを変える場所を、ファイルをたどって探す | 状態は [`slot`](#state) だけに置く |
| `useEffect` の依存配列と後始末 | 書き漏れが、実行するまで分からない | 副作用は [`effect`](#effect) として宣言する |
| Hooks の呼び出し順のルール | 条件分岐やループに入れると壊れる | 定義はどこからでも参照できる |
| 入力チェック、メッセージ、送信の制御を別々に書く | 直すたびに、全部を揃える | ルールは[型](#type)に 1 回だけ書く |
| `memo` による再レンダーの抑制 | 速度のためのコードがロジックに混ざる | 変わった部分だけをランタイムが更新する |
| ファイルのテキストを書き換える | 関係のない行を壊しても、気付けない | [定義を名前で指定して差し替える](#edit) |

## 7 レイヤと役割の分離 {#layers}

Kumiki のアプリは、7 種類の定義の集合です。この種類をレイヤと呼びます。

| レイヤ | 役割 | React で言うと |
|---|---|---|
| `type` | データの形と、満たすべき条件 | TypeScript の型 + 検証スキーマ |
| `slot` | 状態 | `useState`、ストア |
| `effect` | 通信や保存などの副作用 | `useEffect` + `fetch` のラッパー |
| `reducer` | イベントを受けて状態を更新する | イベントハンドラー + `setState` |
| `tile` | UI 部品 | コンポーネント |
| `fn` | 計算。状態は読めない | 純粋な関数 |
| `app` | 権限、ルート、起動時の処理、テーマ | ルートコンポーネント + ルーター |

定義は、どの順番で、どのファイルに書いても、名前で参照し合えます。`import` も `export` も書きません。同じイベントを受ける `reducer` が複数あるときは、[定義した順](../spec/language/reducers.md#order)に実行されます。

小さいアプリは 1 つの `.kumiki` ファイルに書きます。大きくなったら、名前が `.kumiki` で終わるディレクトリに分けられます。中にあるすべての `.kumiki` ファイルが、1 つのプログラムになります。

```
app.kumiki/
├── app.kumiki
└── tasks/
    ├── model.kumiki
    └── views.kumiki
```

## 状態は `slot` だけに置く {#state}

`tile` の中に状態は持てません。「どの行が開いているか」のような画面の都合の状態も、`slot` に置きます。

```kumiki
type TodoId = nominal Text
type Todo   = {title: Text, note: Text}

slot todos  : Map(TodoId, Todo) = {"a": {title: "Milk", note: "2L"}, "b": {title: "Eggs", note: "12"}}
slot opened : Set(TodoId)       = {}

reducer toggle on=ui.click(Title) do= opened := opened.toggle($el.todoId)

tile Title in=TodoId = button(text=todos[$1].title) {todoId: $1}
tile App = column(for id in todos.keys
             column(Title(id), when(opened.has(id), text(todos[id].note))) {key: id.show})

app Todos caps=[] routes={"/" -> App} init=[]
```

そのため、アプリのすべての状態と、それを読み書きする場所は、コードを読み進めなくても分かります。

```sh
kumiki list app.kumiki slot          # すべての状態
kumiki refs app.kumiki slot.opened   # opened を読み書きする定義
```

`slot` が変わると、ランタイムが画面の変わった部分だけを更新します。入力中のカーソル、開いている `select`、動画の再生位置は、更新しても失われません。

## 更新は、全部反映されるか、何も反映されないか {#reducer}

`slot` に書き込めるのは `reducer` です（入力欄は、`bind` した `slot` に入力された値を書き込みます）。`reducer` の途中でエラーが起きたとき、または型の条件に合わない値を書き込もうとしたときは、その `reducer` の書き込みがすべて取り消され、副作用も始まりません。半分だけ更新された状態は残りません。

1 つの `reducer` の中で、同じ場所に書き込めるのは 1 回だけです。2 回書くと [E0601](../spec/errors/reducers.md#e0601) になります。

```kumiki uncompiled statements of a reducer, not definitions
# エラー：tasks に 2 回書き込んでいる
tasks := tasks.remove(id)
tasks := tasks.filter(pred)

# 1 回の書き込みにまとめる
tasks := tasks.remove(id).filter(pred)
```

更新後の値が 1 つの式で決まるので、AI がその行だけを読んで直せます。「同じ場所」かどうかは、次のように決まります。

| 1 つの `reducer` の中での書き込み | 結果 |
|---|---|
| `tasks[id].status` と `tasks[id].updatedAt` | 書ける。別のフィールドである |
| `if` の `then` と `else` のそれぞれで `count` | 書ける。実行されるのは片方だけである |
| `tasks[a].done` と `tasks[b].done` | エラー。`a` と `b` が同じ場合がある。`for` でまとめて書く |

## 副作用は宣言する {#effect}

`reducer` は通信や保存を実行せず、`emit` で依頼します。何を送り、何を受け取り、重なったらどうするかは、`effect` の宣言にあります。入力が止まってから検索し、古い応答を捨てる例です。

::: code-group

```kumiki [Kumiki]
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

```tsx [React]
export function Search() {
  const [query, setQuery] = useState("");
  const [found, setFound] = useState("");

  useEffect(() => {
    if (query === "") return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/search?q=${encodeURIComponent(query)}`, {
          signal: controller.signal,
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        setFound(await res.text());
      } catch (e) {
        if (!controller.signal.aborted) console.error(e);
      }
    }, 300);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query]);

  return (
    <div>
      <input type="search" aria-label="Search" value={query}
             onChange={(e) => setQuery(e.target.value)} />
      <span>{found}</span>
    </div>
  );
}
```

:::

`policy` には、ほかに `latest`（新しい要求が古い要求を打ち切る）、`queue`（順番に送る）、`throttle`、`once` があります。再試行は `retry` に書きます（[`policy`](../spec/language/effects.md#policy)）。

使う権限（capability）は `app` の `caps` に並べます。書いていない権限を使うと [E0301](../spec/errors/effects.md#e0301) になるので、アプリが外部に何をするかは `caps` を見れば分かります。

## ルールは型に書く {#type}

```kumiki fragment
type Signup = {
  name:  Text where nonempty,
  email: Email,
  age:   Int where between(13, 120)
}
```

この条件は、次のすべてで使われます。

| 場所 | 型の条件の働き |
|---|---|
| 入力欄 | `error(field=form.age)` に表示するメッセージが決まる |
| フォーム | すべての欄が条件を満たすまで、送信の `reducer` は動かない |
| `reducer` | 条件に合わない値は `slot` に書き込めない |
| 通信と保存 | 読み込んだデータが型に合わなければ、失敗として届く |

`null` はありません。値がないかもしれないことは `Option`、失敗するかもしれないことは `Result` で表します。値を返す `match` は、すべての場合を書かないと [E0227](../spec/errors/expressions.md#e0227) になります。`nominal` で作った型は、中身が同じ `Text` でも区別されるので、`UserId` を渡すところに `PostId` を渡すと [E0201](../spec/errors/types.md#e0201) になります。

## 言語に穴を開けない {#boundary}

`.kumiki` ファイルに JavaScript は書けません。マクロもプラグインもありません。書けることが限られているので、`check` はタイプミスまで見つけられます。

```
warning W0222 unread-prop at 1:31: "colour" is no prop of text(), … did you mean "color"?
```

既存の JavaScript とは、言語の外側でつなぎます。

| つなぐ場所 | 方法 |
|---|---|
| ページからアプリへ | アプリが使う capability の実装を、`mount` の `providers` で渡す（[実装を渡す](../spec/stdlib/capabilities.md#providers)） |
| アプリからページへ | 関数またはカスタム要素で、任意のページにマウントする（[アプリを組み込む](./embedding.md)） |
| ビルド | Vite のプロジェクトで `.kumiki` ファイルをインポートする。Vite を使わないプロジェクトでは、`kumiki build --module` が書き出すモジュールをインポートする |

どの環境で動かしても、同じファイルは同じ意味になります。

## 定義単位で編集する {#edit}

すべての定義に `reducer.inc` のような名前があり、CLI と MCP サーバーは、それを単位に読み書きします。

```sh
kumiki view app.kumiki reducer.inc             # 1 つの定義だけを読む
kumiki refs app.kumiki slot.count              # 影響を受ける定義を調べる
kumiki rename app.kumiki slot.count total      # 参照している場所もすべて書き換える
kumiki replace app.kumiki reducer.inc 'on=ui.click(IncBtn) do= totl := total + 1'
# → Error: replace rejected: Validation failed: it would add 1 error; nothing was written
#     new: E0103 at 16:37 in reducer.inc: Assignment to undefined slot "totl"
```

エラーを増やす編集は書き込まれません。別々の定義を直す複数のエージェントは、同じファイルを同時に編集できます。詳しくは [定義の編集](../spec/tools/editing.md)を参照してください。

## 実行を記録し、再生する {#episode}

イベント、状態の変化、副作用とその結果は、1 つの流れとして記録できます。不具合が起きた操作を、ブラウザなしでもう一度実行できます。

```sh
kumiki dev app.kumiki --episode-log log.jsonl
kumiki replay app.kumiki --from-log log.jsonl
# → episode ep_01MB… — ui.click on IncBtn
#     [reducer] inc  count: 0 -> 1
#     [effect-start] save([1])
```

## 設計要件

| 要件 | 支えるもの |
|---|---|
| 同じ UI を、React より少ないトークンで書き、直せる | [7 レイヤ](#layers)、[型](#type)、[定義単位の編集](#edit) |
| どの副作用がどこから始まるかが、コードだけで分かる | [`effect` と `caps`](#effect) |
| 不具合の範囲が狭く、エラーを機械が読める | [`slot`](#state)、[取り消される更新](#reducer)、[エラーコード](../spec/errors/diagnostics.md#codes) |
| 多数のエージェントが同時に編集しても壊れない | [定義単位の編集](#edit) |
| 人にとっての読みやすさより、AI が正確に書き、直せることを優先する | 上のすべて |

要件を達成できているかは[ベンチマーク](./benchmarks.md)を参照してください。

## 先行研究からのレッスン

| 試み | 取り入れた | 避けた |
|---|---|---|
| Elm | 副作用の分離、`Result` / `Option` | ボイラープレートの膨張 |
| Unison | 内容のハッシュで識別する定義 | テキストと Git のエコシステムからの分断 |
| SolidJS | 変わった部分だけの更新、コンパイル時の解析 | 暗黙の追跡範囲、シグナルの stale 問題 |
| Hazel / Subtext | 壊れたプログラムを残さない編集 | 専用エディタでの入力の手間 |
| Dark | 実行の記録に基づく開発 | エコシステムへのロックイン |
| Datomic | 追記だけの記録 | 高頻度の更新への不適合 |
