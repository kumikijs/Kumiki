# 7.1 アプリのイベント {#lifecycle-events}

この節は、ユーザーの操作でも `effect` の結果でもないイベントを定義します。どれも [`reducer`](../language/reducers.md) の `on=` に書きます。

```kumiki
slot seconds : Int  = 0
slot paused  : Bool = false

reducer tick   on=timer(1s)    do= if paused then () else seconds := seconds + 1
reducer pause  on=app.hidden   do= paused := true
reducer resume on=app.visible  do= paused := false

tile Home = page(text(seconds.show + " 秒"))

app Clock
    caps   = []
    routes = {"/" -> Home}
    init   = []
```

| イベント | 起きるとき |
|---|---|
| [`app.start`](#app)、[`app.stop`](#app-stop) | アプリの開始、終了 |
| [`app.visible`、`app.hidden`](#visibility) | タブが表示された、隠れた |
| [`app.online`、`app.offline`](#network) | ネットワークにつながった、切れた |
| [`timer(時間)`](#timer) | 一定の間隔 |
| [`tile.mount(Tile)`、`tile.unmount(Tile)`](#tile) | `tile` が画面に現れた、画面から消えた |
| [`app.error`](./errors.md#app-error) | `reducer` の実行中などにパニックが起きた |
| [`app.http-401`、`app.http-403`、`app.http-5xx`](../http/configuration.md#status-handlers) | HTTP の応答の状態コード |

ページの移動のイベントは、[ルートのイベント](../routing/events.md)で定義します。

## 7.1.1 `app.start` {#app}

`app.start` は、アプリの開始時に 1 回起きます。開始時の処理は、次の順に進みます。

1. `app` の [`init`](../language/app.md#init) に書いた `effect` を発行する。
2. `app.start` の `reducer` を実行する。
3. 最初のルートの [`route.enter`](../routing/events.md) の `reducer` を実行する。
4. 画面を表示し、`tile.mount` の `reducer` を実行する。

1 と 2 で発行した `effect` の結果は、4 より後に届きます。

## 7.1.2 `app.stop` {#app-stop}

`app.stop` は、ページを閉じる直前か、アプリの表示を[終了](../runtime/embedding.md#dispose)する直前に起きます。まだ保存していない値を書き込むために使います。

- `reducer` が発行した `effect` は、`policy` に関係なくすぐに始めます。結果は届きません。
- 確実に終わるのは、`storage.write` と `session.write` だけです。HTTP リクエストは、ページが閉じると中断されることがあります。
- スマートフォンなどでは、アプリが終了するときに起きないことがあります。保存には [`app.hidden`](#visibility) も使ってください。

## 7.1.3 `app.visible` と `app.hidden` {#visibility}

タブの切り替えやウィンドウの最小化で、ページが見えるようになったときと、見えなくなったときに起きます。

## 7.1.4 `app.online` と `app.offline` {#network}

ブラウザがネットワークへの接続と切断を検出したときに起きます。

## 7.1.5 `timer` {#timer}

`timer(時間)` は、アプリの開始から、指定した間隔で繰り返し起きます。時間は [`500ms`、`5s`、`1m`](../language/effects.md#duration) の形で書きます。

途中で止めるには、`name=` で名前を付け、`reducer` の文 `stop-timer(名前)` で止めます。

```kumiki fragment
slot left : Int = 10

reducer count
    on=timer(1s, name=countdown)
    do= left := left - 1
        if left <= 0 then stop-timer(countdown) else ()

tile Left = text(left.show)
```

- 止めたタイマーは、アプリを開き直すまで動きません。
- 名前は、アプリの中で重複できません（[E0002](../errors/program.md#e0002)）。無い名前を `stop-timer` に書くと [E0106](../errors/reducers.md#e0106) です。

## 7.1.6 `tile.mount` と `tile.unmount` {#tile}

`tile.mount(Tile)` は `Tile` が画面に現れたとき、`tile.unmount(Tile)` は画面から消えたときに起きます。

```kumiki fragment
slot open  : Bool = false
slot draft : Text = ""

tile OpenBtn = button(text="開く")
tile Panel   = card(input(bind=draft, aria-label="メモ"))
tile Notes   = column(OpenBtn, when(open, Panel))

reducer toggle on=ui.click(OpenBtn)     do= open := not open
reducer clear  on=tile.unmount(Panel)   do= draft := ""
```

- 同じ `tile` が複数表示されるときは、最初の 1 つが現れたときと、最後の 1 つが消えたときだけ起きます。
- 消えた `tile` がもう一度現れると、`tile.mount` ももう一度起きます。
- 同時に複数の `tile` が現れたときは、外側から順に、同じ階層では先に書いたものから起きます。
- 対象は、プログラムが定義した `tile` だけです。
- `reducer` が `tile` の表示を変え続けて終わらないときは、20 回で止め、コンソールに理由を出します。
