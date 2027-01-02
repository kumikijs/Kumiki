# 最初のアプリ

0 から 5 まで数えるカウンターを、1 レイヤずつ組み立てます。最後には 7 レイヤすべてを使い、再読み込みしても数が残るアプリになります。

| 手順 | レイヤ | できること |
|---|---|---|
| [1](#slot) | `slot` | 数を覚える |
| [2](#reducer) | `reducer` | ボタンで数を増やす |
| [3](#tile) | `tile` | 画面に表示する |
| [4](#app-layer) | `app` | ブラウザで動かす |
| [5](#type) | `type` | 0 から 5 の範囲に収める |
| [6](#fn) | `fn` | 残りの数を計算して表示する |
| [7](#effect) | `effect` | 数を保存し、次に開いたときに戻す |

`counter.kumiki` というファイルを作り、順に書き足していきます。定義の順番は自由です。

## 1. 状態を宣言する：`slot` {#slot}

```kumiki fragment
slot count : Int = 0
```

`count` という名前の状態を、整数型、初期値 `0` で宣言します。アプリの状態はすべて `slot` に置きます。

## 2. 状態の更新を書く：`reducer` {#reducer}

```kumiki fragment
reducer inc   on=ui.click(IncBtn)   do= count := count + 1
reducer reset on=ui.click(ResetBtn) do= count := 0
```

`on=` がきっかけ、`do=` がそのときの更新です。`:=` で `slot` に書き込みます。`IncBtn` と `ResetBtn` は、次に作るボタンの名前です。

## 3. 画面を組む：`tile` {#tile}

```kumiki fragment
tile IncBtn   = button(text="+1")
tile ResetBtn = button(text="Reset")
tile App      = column(
                  heading("Count: " + count.show),
                  row(IncBtn, ResetBtn) {gap: "sm"}) {pad: "lg", gap: "md"}
```

`tile` は画面の部品です。`column` は縦、`row` は横に並べます。`count.show` は数を文字列にします。`{…}` には余白などの見た目を書きます。`count` が変わると、それを使っている表示が更新されます。

## 4. アプリにまとめる：`app` {#app-layer}

```kumiki fragment
app Counter
    caps   = []
    routes = {"/" -> App}
    init   = []
```

| 項目 | 内容 |
|---|---|
| `caps` | アプリが使う、通信や保存などの権限。まだ何も使わない |
| `routes` | パスと、そこで表示する `tile` |
| `init` | 起動したときに実行する処理。まだ何もない |

ここまでで動きます。

```sh
kumiki dev counter.kumiki
# → kumiki dev — http://localhost:5173/
```

このまま `kumiki dev` を動かしておくと、以降の変更は保存するたびに画面に反映されます。

## 5. 値の範囲を決める：`type` {#type}

`count` は今のところ、いくらでも増えます。0 から 5 の整数だけを表す型を作り、`slot` の型をそれに変えます。

```kumiki fragment
type Count = Int where between(0, 5)

slot count : Count = 0
```

範囲の外の値は書き込めなくなります。5 のときに `+1` を押すと、`inc` の更新は丸ごと取り消され、コンソールに理由が出ます。押せないことが画面で分かるように、ボタンも無効にします。

```kumiki fragment
tile IncBtn = button(text="+1", disabled=count == 5)
```

## 6. 計算を切り出す：`fn` {#fn}

残りの数を表示する文を、関数で作ります。

```kumiki fragment
fn message(n: Int) -> Text =
    if n == 5 then "Full!" else (5 - n).show + " to go"
```

`fn` は引数だけから結果を決めます。中で `slot` を読むことはできないので、`App` から `count` を渡します。

```kumiki fragment
tile App = column(
             heading("Count: " + count.show),
             text(message(count)),
             row(IncBtn, ResetBtn) {gap: "sm"}) {pad: "lg", gap: "md"}
```

## 7. 保存する：`effect` {#effect}

ブラウザの保存領域のような、アプリの外とのやり取りは `effect` として宣言します。読み込みと保存の 2 つを作ります。

```kumiki fragment
effect load cap=storage.read
            in=Unit
            out=Result(Option(Count), Text)
            map-request={key: "count", decode: Decoder.Json(Count)}
effect save cap=storage.write
            in=Count
            out=Result(Unit, Text)
            map-request={key: "count", value: $1}
```

| 項目 | 内容 |
|---|---|
| `cap` | 必要な権限 |
| `in` / `out` | 渡す値の型と、返ってくる結果の型 |
| `map-request` | 実際の要求。`$1` は `in` で受け取った値 |

`reducer` は `effect` を直接実行せず、`emit` で依頼します。結果は、成功なら `load.ok`、失敗なら `load.err` というきっかけで、別の `reducer` に届きます。

```kumiki fragment
reducer loaded on=load.ok($saved, _) do= count := $saved.get-or(0)
reducer unread on=load.err($why, _)  do= count := 0
reducer inc    on=ui.click(IncBtn)   do= count := count + 1
                                         emit save(count)
reducer reset  on=ui.click(ResetBtn) do= count := 0
                                         emit save(count)
```

`$saved` は、保存された値がまだないときは `None` なので、`get-or(0)` で `0` にします。保存された値が `Count` に合わないときは `load.err` が届き、`0` から始めます。

最後に、`app` に権限と起動時の処理を書きます。

```kumiki fragment
app Counter
    caps   = [storage.read, storage.write]
    routes = {"/" -> App}
    init   = [load()]
```

`caps` に書いていない権限を使うと、[E0301](../spec/errors.md#e0301-missing-capability) になります。数を増やしてページを再読み込みし、数が残っていることを確かめてください。

## 完成したコード

::: details counter.kumiki
```kumiki
type Count = Int where between(0, 5)

slot count : Count = 0

effect load cap=storage.read
            in=Unit
            out=Result(Option(Count), Text)
            map-request={key: "count", decode: Decoder.Json(Count)}
effect save cap=storage.write
            in=Count
            out=Result(Unit, Text)
            map-request={key: "count", value: $1}

reducer loaded on=load.ok($saved, _) do= count := $saved.get-or(0)
reducer unread on=load.err($why, _)  do= count := 0
reducer inc    on=ui.click(IncBtn)   do= count := count + 1
                                         emit save(count)
reducer reset  on=ui.click(ResetBtn) do= count := 0
                                         emit save(count)

fn message(n: Int) -> Text =
    if n == 5 then "Full!" else (5 - n).show + " to go"

tile IncBtn   = button(text="+1", disabled=count == 5)
tile ResetBtn = button(text="Reset")
tile App      = column(
                  heading("Count: " + count.show),
                  text(message(count)),
                  row(IncBtn, ResetBtn) {gap: "sm"}) {pad: "lg", gap: "md"}

app Counter
    caps   = [storage.read, storage.write]
    routes = {"/" -> App}
    init   = [load()]
```
:::

## 確かめて、ビルドする

```sh
kumiki check counter.kumiki
# → ok
kumiki smoke counter.kumiki
# → ok — mounted, rendered, 2 interaction(s), no runtime errors
kumiki build counter.kumiki ./out
```

`out/index.html` は、ファイルとして直接開いても動きません。`npx serve out` のように、Web サーバーを通して開いてください。

## 次へ

- [Kumiki の考え方](./thinking-in-kumiki.md) — 7 レイヤに分かれている理由と、React との違い
- [検証する](./verifying.md) — このカウンターが期待した通りに動くことを、シナリオで確かめる
- [ショーケース](../showcase.md) — ToDo、課題管理、ブログなどの完成したアプリ
