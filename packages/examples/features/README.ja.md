# 機能の一覧

[English](./README.md) · 日本語

1 つの example が 1 つの機能を説明します。どれも単体で動く小さなアプリです。CI がすべての example の型検査、ビルド、マウントを確かめ、隣に置いたシナリオを実行します。

番号は話題順で、[playground](../../../docs/ja/guide/playground.md) にも同じ順に並びます。不具合の再現は [`../regressions/`](../regressions/) にあります。

## 状態とreducer

| Example | 内容 |
|---|---|
| [01-slot-and-reducer](./01-slot-and-reducer.kumiki) | slot、それを書く reducer、それを表示する tile の基本の循環 |
| [02-which-reducers-run](./02-which-reducers-run.kumiki) | クリックで動く reducer(`Tile#id`)と、その順序 |
| [03-reducer-batch-atomicity](./03-reducer-batch-atomicity.kumiki) | reducer の書き込みは、すべて反映されるか、すべて捨てられる |
| [04-pure-fn](./04-pure-fn.kumiki) | `fn` は引数だけから値を返す |
| [05-conditional-ui](./05-conditional-ui.kumiki) | 式としての `if … then … else …` と `when` |
| [99-a-variant-with-nothing-to-show](./99-a-variant-with-nothing-to-show.kumiki) | 表示も実行もしない `match` の arm や `if` の枝を表す `()` |

## 型

| Example | 内容 |
|---|---|
| [06-nominal-type](./06-nominal-type.kumiki) | `nominal` 型と、値の範囲の制約 |
| [07-refinement-validation](./07-refinement-validation.kumiki) | refinement の各述語と、reducer と `bind` での拒否 |
| [08-conjoined-refinements](./08-conjoined-refinements.kumiki) | 1 つの型に付けた複数の `where` |
| [09-union-and-match](./09-union-and-match.kumiki) | union 型と `match` |
| [10-record-and-copy](./10-record-and-copy.kumiki) | record と `.copy(field=value)` |
| [11-self-reference](./11-self-reference.kumiki) | 自分自身を使う定義の代わりの書き方 |
| [12-value-equality](./12-value-equality.kumiki) | `==`、`contains`、`unique` は値で比べる |

## 値

| Example | 内容 |
|---|---|
| [13-list](./13-list.kumiki) | `List` の `map`、`filter`、`fold`、`sort-by`、`slice`、`zip` と `for` |
| [14-index-a-list](./14-index-a-list.kumiki) | `to-map`、`group-by`、`to-set` と、同じ処理のループ |
| [15-map](./15-map.kumiki) | `Map` への書き込み、読み取り、削除 |
| [16-set](./16-set.kumiki) | `Set` の `toggle` と `has` |
| [17-option](./17-option.kumiki) | `Option` の `match`、`get-or` と、`.get` を通した書き込み |
| [18-result](./18-result.kumiki) | `Result` と、失敗の理由 |
| [19-parse-by-base](./19-parse-by-base.kumiki) | 型ごとの `T.parse(text)` |
| [20-int-float-math](./20-int-float-math.kumiki) | 丸め、平方根、べき乗と `random()` |
| [21-string-formatting](./21-string-formatting.kumiki) | `fmt("{0}", …)` |
| [22-time-and-duration](./22-time-and-duration.kumiki) | `now`、`Duration`、`Time.parse` と `format` |
| [23-bytes-show-base64](./23-bytes-show-base64.kumiki) | `Bytes` と base64 の文字列 |

## tile

| Example | 内容 |
|---|---|
| [24-layout](./24-layout.kumiki) | `row`、`column`、`grid` と `overlay` |
| [25-builtin-tiles](./25-builtin-tiles.kumiki) | 組み込み tile の一覧 |
| [26-common-tile-props](./26-common-tile-props.kumiki) | すべての tile が受け取る props |
| [27-handler-on-a-user-tile](./27-handler-on-a-user-tile.kumiki) | 自作の tile へのハンドラーの渡し方 |
| [28-keyed-list-identity](./28-keyed-list-identity.kumiki) | リストが変わっても行の要素を保つ `key` |
| [29-markdown](./29-markdown.kumiki) | `markdown` |
| [115-a-table-with-headers](./115-a-table-with-headers.kumiki) | `caption` と、列と行の見出しを付けた `table` |
| [30-loading-list-and-menu](./30-loading-list-and-menu.kumiki) | `skeleton`、`scroll` と位置を指定した `popover` |
| [31-toast-stack](./31-toast-stack.kumiki) | toast の表示時間と消し方 |
| [111-a-dialog-with-a-look](./111-a-dialog-with-a-look.kumiki) | 大きさ、色、余白を変えた `modal` |
| [116-tabs-for-the-keyboard](./116-tabs-for-the-keyboard.kumiki) | `tab-stop` を使うタブ。Tab キーは 1 か所に止まり、矢印キーで選ぶ |
| [117-a-menu-for-the-keyboard](./117-a-menu-for-the-keyboard.kumiki) | `popover` のメニュー。フォーカスを受け取り、閉じると返す |
| [118-what-a-scenario-sends](./118-what-a-scenario-sends.kumiki) | シナリオの手順が送る `effect` と、移動先の確かめ方 |
| [119-time-in-a-test](./119-time-in-a-test.kumiki) | 時刻、乱数、ID を決めるテストとシナリオ |
| [32-modal-holds-the-focus](./32-modal-holds-the-focus.kumiki) | `modal` と、その中のフォーカス |
| [33-dismiss-a-drawer-or-a-popover](./33-dismiss-a-drawer-or-a-popover.kumiki) | Escape キーや外側のクリックで閉じる `drawer` と `popover` |
| [112-what-a-button-is-for](./112-what-a-button-is-for.kumiki) | ボタンやアイコンを説明する `tooltip` |
| [113-ask-before-deleting](./113-ask-before-deleting.kumiki) | `confirm` と、答えの reducer に渡す値 |
| [34-existing-dom-contract](./34-existing-dom-contract.kumiki) | 既存のスタイルシートに合わせた要素と `data-*` 属性 |

## イベント

| Example | 内容 |
|---|---|
| [35-ui-events](./35-ui-events.kumiki) | `ui.key`、`ui.focus`、`ui.blur`、`ui.hover` |
| [36-event-payload-types](./36-event-payload-types.kumiki) | コントロールごとの `$event` と `$el` の中身 |
| [37-enter-sends-a-message](./37-enter-sends-a-message.kumiki) | Enter での送信と、IME の確定の区別 |
| [101-keys-of-a-trigger](./101-keys-of-a-trigger.kumiki) | Enter での送信と Shift+Enter での改行、ページ全体のショートカット |
| [38-timer](./38-timer.kumiki) | `timer(1s)`、一時停止と `stop-timer` |
| [39-lifecycle-events](./39-lifecycle-events.kumiki) | アプリ、tile、ルートのライフサイクルイベント |
| [40-save-as-the-page-closes](./40-save-as-the-page-closes.kumiki) | ページを閉じるときに行われる、`debounce` 中の保存 |

## フォーム

| Example | 内容 |
|---|---|
| [41-input-bind](./41-input-bind.kumiki) | テキスト、数値、日付の `bind` |
| [100-optional-fields](./100-optional-fields.kumiki) | 空にできる数値と日付の入力欄 |
| [42-choice-controls](./42-choice-controls.kumiki) | `check`、`switch`、`radio`、`select` |
| [43-bind-through-index](./43-bind-through-index.kumiki) | `List` や `Map` の要素への `bind` |
| [44-editable-lines](./44-editable-lines.kumiki) | `editable` と改行 |
| [45-inline-edit](./45-inline-edit.kumiki) | その場で編集する見出し |
| [46-file-upload-preview](./46-file-upload-preview.kumiki) | 選んだファイルのプレビュー |
| [47-form-submit](./47-form-submit.kumiki) | フォームを送信するボタンと `novalidate` |
| [48-signup-form](./48-signup-form.kumiki) | record 型が検証するフォーム |
| [49-add-and-clear-a-form](./49-add-and-clear-a-form.kumiki) | リストへ追加して空に戻すフォーム |
| [50-password-confirmation](./50-password-confirmation.kumiki) | 一致が必要な 2 つの欄 |
| [51-required-controls](./51-required-controls.kumiki) | `required`、`min`、`max`、`pattern` と `auto-focus` |
| [52-every-control-has-a-name](./52-every-control-has-a-name.kumiki) | コントロールに名前を付ける方法 |

## スタイル

| Example | 内容 |
|---|---|
| [53-theme-switch](./53-theme-switch.kumiki) | 2 つのテーマの切り替えと `prefers-dark()` |
| [114-a-theme-on-another](./114-a-theme-on-another.kumiki) | 別のテーマを土台にして、色だけを変えたテーマ |
| [54-theme-tokens](./54-theme-tokens.kumiki) | props と `style` でのテーマの値の参照 |
| [55-font-weights](./55-font-weights.kumiki) | `weight`、`bold`、`italic` |
| [56-icon-set](./56-icon-set.kumiki) | `icon` とテーマのアイコン |
| [57-state-styles](./57-state-styles.kumiki) | `hover` や `focus` などの状態ごとのスタイル |
| [58-responsive-breakpoints](./58-responsive-breakpoints.kumiki) | ウィンドウの幅で変わる props |
| [59-shown-by-width](./59-shown-by-width.kumiki) | 幅によって `hidden` にする |
| [60-a-page-to-the-edges](./60-a-page-to-the-edges.kumiki) | 余白のない `page` |
| [61-motion](./61-motion.kumiki) | 名前で使うアニメーション `motion` |
| [62-transition-in-and-out](./62-transition-in-and-out.kumiki) | 表示されるときと消えるときの `transition` |

## ルーティング

| Example | 内容 |
|---|---|
| [63-routing](./63-routing.kumiki) | パスのパラメーター、リダイレクト、`/404` |
| [64-nested-routes](./64-nested-routes.kumiki) | `sub-routes` と `route-outlet()` |
| [65-navigate-fills-each-path-name](./65-navigate-fills-each-path-name.kumiki) | パスの名前を埋める `navigate` |
| [66-leaving-the-app](./66-leaving-the-app.kumiki) | 別オリジンへのリンクと `navigate` |
| [67-one-page-reads-its-url](./67-one-page-reads-its-url.kumiki) | 1 ページのアプリでのクエリとハッシュ |
| [68-link-prefetch](./68-link-prefetch.kumiki) | リンクをたどる前のデータの読み込み |
| [69-scroll-restoration](./69-scroll-restoration.kumiki) | ページのスクロール位置と `scroll-to` |
| [70-confirm-leave-guard](./70-confirm-leave-guard.kumiki) | ページを離れる前の確認 |
| [71-sign-in-guard](./71-sign-in-guard.kumiki) | サインインが必要なページ |
| [72-page-titles](./72-page-titles.kumiki) | ページごとのタイトル |
| [73-app-meta-analytics](./73-app-meta-analytics.kumiki) | `app.meta` と `app.analytics` |
| [120-what-a-shared-link-shows](./120-what-a-shared-link-shows.kumiki) | 共有したときに表示されるページの説明・画像・URL と、ページの言語 |

## effect

| Example | 内容 |
|---|---|
| [74-init-slot-argument](./74-init-slot-argument.kumiki) | 起動時に動く effect |
| [75-effect-http](./75-effect-http.kumiki) | リクエストと、状態ごとの表示 |
| [76-http-query-string](./76-http-query-string.kumiki) | リクエストの `query` |
| [77-http-body-variants](./77-http-body-variants.kumiki) | リクエストの `body` |
| [78-http-error-body](./78-http-error-body.kumiki) | 失敗したリクエストの内容 |
| [79-json-an-api-writes](./79-json-an-api-writes.kumiki) | API とやり取りする JSON |
| [80-http-config-from-slots](./80-http-config-from-slots.kumiki) | 全リクエストに共通の設定 `app.http` |
| [102-what-to-do-on-a-status](./102-what-to-do-on-a-status.kumiki) | 拒否されたときのトークンの更新と、サーバーエラーの共通の処理 |
| [103-several-values-under-one-key](./103-several-values-under-one-key.kumiki) | URL で繰り返すキーと、1つの項目名で送る複数のファイル |
| [104-field-errors-from-a-server](./104-field-errors-from-a-server.kumiki) | サーバーが JSON で返すエラーを、項目ごとに表示する |
| [105-headers-of-a-response](./105-headers-of-a-response.kumiki) | 応答のヘッダー。ページ数と、次に試せる時刻 |
| [106-running-effect](./106-running-effect.kumiki) | effect が実行中かどうかを調べる式と、`policy=skip-while-running` |
| [107-shared-request](./107-shared-request.kumiki) | `policy=share`。ページの 2 か所で使うデータを 1 回で読み込み、必要なら読み込み直す |
| [81-effect-cancel](./81-effect-cancel.kumiki) | リクエストの取り消し |
| [108-streamed-answer](./108-streamed-answer.kumiki) | `out=Stream(T, E)`。サーバーが書いている途中の回答を表示し、ボタンで止める |
| [110-live-room](./110-live-room.kumiki) | `socket.connect` と `socket.send`。切れた接続を開き直すチャット |
| [82-debounced-search](./82-debounced-search.kumiki) | 入力が止まるのを待つ検索 |
| [83-effect-policy-queue](./83-effect-policy-queue.kumiki) | `policy=queue` |
| [84-a-result-carries-its-input](./84-a-result-carries-its-input.kumiki) | effect の結果と一緒に返る入力 |
| [85-optimistic-update](./85-optimistic-update.kumiki) | サーバーの応答より先に反映する変更 |
| [86-browser-storage](./86-browser-storage.kumiki) | `storage.*` と `session.*` |
| [87-stored-by-an-older-type](./87-stored-by-an-older-type.kumiki) | 以前のリリースが保存したデータの読み取り |
| [109-two-tabs-in-step](./109-two-tabs-in-step.kumiki) | `storage.watch`。2 つのタブで同じ内容に保つ一覧 |
| [88-effect-indexed-db](./88-effect-indexed-db.kumiki) | `indexed.*` |
| [89-copy-a-text](./89-copy-a-text.kumiki) | `clipboard.write` |
| [90-where-the-device-is](./90-where-the-device-is.kumiki) | `geo.read` |
| [121-save-a-file](./121-save-a-file.kumiki) | `file.save`。アプリが作ったテキストをファイルとして保存する。例は CSV |
| [91-custom-capability](./91-custom-capability.kumiki) | 独自の capability |

## 失敗とテスト

| Example | 内容 |
|---|---|
| [92-panic-boundary](./92-panic-boundary.kumiki) | `error-boundary`、`app.error` と `PanicInfo` |
| [93-tests](./93-tests.kumiki) | `reducer-test` と `tile-test` |
| [94-property-test](./94-property-test.kumiki) | `property-test` |
| [95-mock-a-standard-effect](./95-mock-a-standard-effect.kumiki) | 標準の effect のモック |
| [96-route-in-tests](./96-route-in-tests.kumiki) | テストでのルートの指定 |
| [97-episode-test](./97-episode-test.kumiki) | 記録したログを再生する `episode-test` |

## プログラムの構成

| Example | 内容 |
|---|---|
| [98-program-in-several-files](./98-program-in-several-files.kumiki/) | 複数のファイルに分けた 1 つのプログラム |

数行足せば答えられる example があれば、そこに足してください。なければ、次の空いている番号で example を追加し、この表にも行を足してください。
