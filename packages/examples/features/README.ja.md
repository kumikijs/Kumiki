# Feature Catalog

[English](./README.md) · 日本語

1 ファイル 1 機能の最小例です。各ファイルはそれだけで完結した動く Kumiki アプリで、CI でパース・型検査・ビルドを検証しています。

以下の表はトピック別に選んだ案内で、ディレクトリの一覧ではありません。バグの再現例はここではなく [`../regressions/`](../regressions/) にあります。

## 言語コア

| 例 | 内容 |
|---|---|
| [01-slot-and-reducer](./01-slot-and-reducer.kumiki) | slot（状態）+ reducer（更新）+ tile（描画）の基本サイクル |
| [307-multi-subscribe](./307-multi-subscribe.kumiki) | 1 つのイベントを購読する 2 つの reducer が定義順に両方発火し、後の reducer は先の reducer が書いた値を読む |
| [06-nominal-type](./06-nominal-type.kumiki) | nominal 型と `between` リファインメント |
| [08-conjoined-refinements](./08-conjoined-refinements.kumiki) | 1 つの型に複数の `where` 述語、拒否が名指すのはどれか |
| [09-union-and-match](./09-union-and-match.kumiki) | union 型と `match` 式 |
| [10-record-and-copy](./10-record-and-copy.kumiki) | レコード型と `.copy(field=value)` 不変更新 |
| [04-pure-fn](./04-pure-fn.kumiki) | 純粋関数 `fn`（slot を読まない） |
| [06-if-expression](./06-if-expression.kumiki) | 値としての `if ... then ... else` |
| [98-program-in-several-files](./98-program-in-several-files.kumiki) | 名前が `.kumiki` で終わるディレクトリは 1 つのプログラム。中のファイルは import なしで 1 つのネームスペースを共有する |

## コレクション・標準ライブラリ

| 例 | 内容 |
|---|---|
| [13-list](./13-list.kumiki) | `List` の `.map` / `.filter` / `for` |
| [15-map](./15-map.kumiki) | `Map` の insert / get-or / keys |
| [16-set](./16-set.kumiki) | `Set` の toggle / has |
| [10-option](./10-option.kumiki) | `Option` の Some / None |
| [11-time-and-duration](./11-time-and-duration.kumiki) | `Time` / `Duration` 演算 |
| [18-result](./18-result.kumiki) | `Result` の Ok / Err とパース |

## UI・スタイル

| 例 | 内容 |
|---|---|
| [24-layout](./24-layout.kumiki) | column / row / grid とレイアウト prop |
| [13-text-input-bind](./13-text-input-bind.kumiki) | 入力欄の双方向 `bind` |
| [14-select](./14-select.kumiki) | 型付き options の select |
| [15-checkbox](./15-checkbox.kumiki) | チェックボックスと disabled |
| [05-conditional-ui](./05-conditional-ui.kumiki) | `when(...)` による条件描画 |
| [17-theme](./17-theme.kumiki) | テーマトークンと動的テーマ切替 |
| [26-common-tile-props](./26-common-tile-props.kumiki) | すべての tile が受ける props（`class` / `aria` / `test-id` / `role`）、サイズの略記、読み込み中は無効化されるボタン |

## アプリレベル

| 例 | 内容 |
|---|---|
| [63-routing](./63-routing.kumiki) | パスパラメータ・リダイレクト・404 |
| [75-effect-http](./75-effect-http.kumiki) | HTTP effect と `latest` ポリシー |
| [86-browser-storage](./86-browser-storage.kumiki) | localStorage 永続化（once / debounce） |
| [39-effect-session](./39-effect-session.kumiki) | sessionStorage 永続化（タブ単位・`storage-*` と同じ形） |
| [38-timer](./38-timer.kumiki) | `timer(1s)` による定期実行 |
| [23-lifecycle-route-enter](./23-lifecycle-route-enter.kumiki) | `app.start` / `route.enter` |
| [92-panic-boundary](./92-panic-boundary.kumiki) | `PanicInfo` の全フィールドを `error-boundary` の fallback と `app.error` reducer の双方から読むこと |
| [73-app-meta-analytics](./73-app-meta-analytics.kumiki) | mount 時に反映される `app.meta` の head メタデータと、`analytics.send` の既定シンクとしての `app.analytics` |
| [03-reducer-batch-atomicity](./03-reducer-batch-atomicity.kumiki) | refinement が reducer のバッチを丸ごと拒否する挙動と、代わりに書くべきガード |
| [07-refinement-validation](./07-refinement-validation.kumiki) | 登録済み述語がすべて実行時チェックであること — `positive` / `negative` / `email` / `url` / `uuid` / `regex` / `one-of`、および標準ライブラリの refinement 付き nominal |
| [refused-bind](./refused-bind.kumiki) | refinement に拒否された bind フィールドは入力を表示し続け、`error(field=…)` がその理由を示す |
| [42-choice-controls](./42-choice-controls.kumiki) | `check` / `switch` は `Bool` を、`radio` は union の 1 バリアントを bind し、スロットを表示して書き戻す |
| [41-input-bind](./41-input-bind.kumiki) | `Int` / `Float` / `Time` の slot に bind した `input` はテキストをその型として読み、読めないテキストは拒否する |
| [48-signup-form](./48-signup-form.kumiki) | record 型で検証するサインアップフォーム。フィールドごとの refinement と `error(field=…)`、正しい record だけを読む reducer |
| [74-init-slot-argument](./74-init-slot-argument.kumiki) | slot 参照を引数にして `app.init` から effect を発火する |
| [prefers-dark](./prefers-dark.kumiki) | `prefers-dark()` で OS のカラースキームに追従する |
| [21-string-formatting](./21-string-formatting.kumiki) | `fmt("{0}", …)` の埋め込み——番号の再利用、引数が届かない番号、プレースホルダを開かない `{` |

このカタログで答えられない質問には、ここへ最小例を足して答えます。バグには、[`../regressions/`](../regressions/) へ最小再現例を足して答えます。
