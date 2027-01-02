# Kumiki 仕様

ここは Kumiki 言語とランタイムの**正規（normative）仕様**である。実装（`packages/`）と本仕様が食い違った場合、本仕様を正とし、どちらを直すかを PR に記録する。

通読する必要はない。書き始める前に読むべき文書は [言語コア](./language.md) だけで、残りはすでに手元にある疑問に答えるためにある。チュートリアルや how-to は仕様ではなく [ガイド](../guide/) に置き、どの機能にも動く 1 ファイルが [Examples](https://github.com/kumikijs/Kumiki/tree/main/packages/examples) にある。

## 文書

| 文書 | 内容 |
|---|---|
| [言語コア](./language.md) | 7 層（type / slot / effect / reducer / tile / fn / app）と式・文・パターン |
| [標準ライブラリ](./stdlib.md) | List / Map / Set / Option / Result / Time / ドメイン型 |
| [ルーティング](./routing.md) | パターン、パラメータ、`route.enter` / `route.leave`、リダイレクト |
| [スタイル](./style.md) | スタイル・レイアウト・テーマ |
| [フォーム](./forms.md) | フォーム、`bind`、バリデーション |
| [HTTP / Storage](./http.md) | HTTP / Storage effects とポリシー（latest / debounce / once …） |
| [ライフサイクル](./lifecycle.md) | ライフサイクル、ケイパビリティ、エラー境界、サスペンス |
| [ランタイム](./runtime.md) | ランタイム実装ガイド（signal graph・mount・dispatch・dispose） |
| [AI 編集](./ai-edit.md) | AI 編集 API、編集 op、参照整合性 |
| [テスト](./testing.md) | テスト戦略 |
| [エラーコード](./errors.md) | エラーコードカタログ（E0000..E08xx） |

## 索引

上の文書への相互参照で、手で書いている。コード表が[エラーコード](./errors.md)の記載するコードを欠いたり取り違えたりしたとき、ドキュメントのビルドが失敗する。

::: details 層 × 機能マトリクス — 各機能が 7 層のどこに接するか
セルはその交点を規定するセクションへのリンク。`—` はその次元に層固有の規則が無いことを表す。

<!-- matrix:start -->
| 機能 | `type` | `slot` | `effect` | `reducer` | `tile` | `fn` | `app` |
|---|---|---|---|---|---|---|---|
| [言語コア](./language.md) | [§1.3](./language.md#_1-3-型レイヤ-type) | [§1.4](./language.md#_1-4-ストアレイヤ-slot) | [§1.5](./language.md#_1-5-副作用レイヤ-effect) | [§1.6](./language.md#_1-6-リデューサレイヤ-reducer) | [§1.7](./language.md#_1-7-ビューレイヤ-tile) | [§1.8](./language.md#_1-8-関数レイヤ-fn) | [§1.12](./language.md#_1-12-アプリエントリ-app) |
| [標準ライブラリ](./stdlib.md) | [§2.1](./stdlib.md#_2-1-ビルトイン型) | — | [§2.6](./stdlib.md#_2-6-標準-effect) | — | [§2.3](./stdlib.md#_2-3-tile-プリミティブ要素) | [§2.2](./stdlib.md#_2-2-コレクションメソッド) [§2.4](./stdlib.md#_2-4-builtin-functions) | [§2.5](./stdlib.md#_2-5-standard-capabilities) |
| [ルーティング](./routing.md) | — | [§3.2](./routing.md#_3-2-current-route-state) | [§3.3.2](./routing.md#_3-3-2-effect-として書く) | [§3.4](./routing.md#_3-4-ルートライフサイクル) [§3.5](./routing.md#_3-5-ガード) | [§3.3.1](./routing.md#_3-3-1-link-要素-推奨) [§3.6](./routing.md#_3-6-nested-routes) | [§3.3.3](./routing.md#_3-3-3-動的パス構築) | [§3.1](./routing.md#_3-1-ルートの宣言) |
| [スタイル](./style.md) | — | — | — | — | [§4.3](./style.md#_4-3-トークン参照) [§4.4](./style.md#_4-4-レイアウト) [§4.9](./style.md#_4-9-アニメーション) | — | [§4.2.2](./style.md#_4-2-2-app-への適用) [§4.6](./style.md#_4-6-dark-mode) |
| [フォーム](./forms.md) | [§5.1.2](./forms.md#_5-1-2-refinement-の扱い) | [§5.1](./forms.md#_5-1-個別入力の双方向束縛) | — | [§5.4](./forms.md#_5-4-個別入力イベントを-reducer-に届ける) | [§5.2](./forms.md#_5-2-フォーム要素) [§5.3](./forms.md#_5-3-入力要素の共通-props) | [§5.6](./forms.md#_5-6-バリデーション戦略) | — |
| [HTTP / Storage](./http.md) | [§6.1.3](./http.md#_6-1-3-httpbody-型) [§6.1.4](./http.md#_6-1-4-decoder-型) | [§6.8](./http.md#_6-8-永続化のパターン) | [§6.1](./http.md#_6-1-http-共通) [§6.7](./http.md#_6-7-storage-effects) | [§6.2](./http.md#_6-2-http-利用例) | — | — | [§6.1.1](./http.md#_6-1-1-capability) |
| [ライフサイクル](./lifecycle.md) | — | [§7.9](./lifecycle.md#_7-9-ホットリロード時の状態) | [§7.6](./lifecycle.md#_7-6-confirmation-dialogs) [§7.7](./lifecycle.md#_7-7-トースト) | [§7.1](./lifecycle.md#_7-1-list-of-lifecycle-events) | [§7.3](./lifecycle.md#_7-3-エラー境界-タイル単位) [§7.4](./lifecycle.md#_7-4-サスペンス-loading-表示) | — | [§7.2](./lifecycle.md#_7-2-error-handling) [§7.5](./lifecycle.md#_7-5-404-と-error-ページ) |
| [テスト](./testing.md) | — | [§8.2.2](./testing.md#_8-2-2-wildcards) | [§8.5](./testing.md#_8-5-effect-mock) | [§8.2](./testing.md#_8-2-reducer-テスト) | [§8.4](./testing.md#_8-4-tile-snapshot-tests) | [§8.3](./testing.md#_8-3-property-tests) | [§8.6](./testing.md#_8-6-episode-replay) |
| [AI 編集](./ai-edit.md) | — | — | — | [§9.9](./ai-edit.md#_9-9-episode-と-op-の関係) | — | — | [§9.2](./ai-edit.md#_9-2-kumiki-cli) [§9.4](./ai-edit.md#_9-4-参照整合性の強制) |
| [ランタイム](./runtime.md) | — | [§10.3](./runtime.md#_10-3-signal-graph) | [§10.4](./runtime.md#_10-4-effect-dispatcher) | [§10.5](./runtime.md#_10-5-episode-loop) | [§10.3.4](./runtime.md#_10-3-4-dom-レンダリングの不変条件) | — | [§10.6](./runtime.md#_10-6-ssr-edge-client-分割) [§10.9](./runtime.md#_10-9-ランタイム-api-埋め込み用) |
| [エラー](./errors.md) | [E02xx](./errors.md#e02xx-—-型) | [E01xx](./errors.md#e01xx-—-名前解決) | [E03xx](./errors.md#e03xx-—-ケイパビリティと純粋性) | [E06xx](./errors.md#e06xx-—-reducer-の書き込み規則) | [E04xx](./errors.md#e04xx-—-モーション) [E07xx](./errors.md#e07xx-—-オプトイン検査-a11y-strict-icons-テスト-dsl-不変条件) | [E03xx](./errors.md#e03xx-—-ケイパビリティと純粋性) [E08xx](./errors.md#e08xx-—-ランタイムハザード) | [E00xx](./errors.md#e00xx-—-構造) |
<!-- matrix:end -->

AI 編集の op（add / replace / remove / rename、[§9.3.1](./ai-edit.md#_9-3-1-op-の種類)）は全層の定義に一様に適用される。マトリクスの行には層固有のセクションのみを載せている。
:::

::: details 診断コード — エラーコードの全コードを層と機能で分類
<!-- codes:start -->
| コード | kind | 層 | 機能 |
|---|---|---|---|
| [E0000](./errors.md#e0000-parse-error) | `parse-error` | all | コア |
| [E0001](./errors.md#e0001-404-is-redirect-404-in-sub-routes-404-spelling-no-route) | `404-is-redirect` / `404-in-sub-routes` / `404-spelling` / `no-route` | app / tile | ルーティング |
| [E0002](./errors.md#e0002-duplicate-timer-name) | `duplicate-timer-name` | app | ライフサイクル |
| [E0003](./errors.md#e0003-missing-app) | `missing-app` | app | コア |
| [E0004](./errors.md#e0004-duplicate-app) | `duplicate-app` | app | コア |
| [E0005](./errors.md#e0005-tile-cycle) | `tile-cycle` | tile | コア |
| [E0006](./errors.md#e0006-fn-cycle) | `fn-cycle` | fn | コア |
| [E0007](./errors.md#e0007-duplicate-definition) | `duplicate-definition` | all | コア |
| [E0008](./errors.md#e0008-duplicate-clause-duplicate-key-duplicate-field-duplicate-param-duplicate-variant) | `duplicate-clause` / `duplicate-key` / `duplicate-field` / `duplicate-param` / `duplicate-variant` | all | コア |
| [E0009](./errors.md#e0009-type-cycle) | `type-cycle` | type | コア |
| [E0010](./errors.md#e0010-redirect-cycle) | `redirect-cycle` | app | ルーティング |
| [E0102](./errors.md#e0102-undef-reducer) | `undef-reducer` | reducer | コア |
| [E0103](./errors.md#e0103-undef-ref-undef-slot) | `undef-ref` / `undef-slot` | slot | コア |
| [E0104](./errors.md#e0104-undef-effect-init-not-effect-call) | `undef-effect` / `init-not-effect-call` | effect | コア |
| [E0106](./errors.md#e0106-undef-timer) | `undef-timer` | reducer | ライフサイクル |
| [E0105](./errors.md#e0105-undef-tile) | `undef-tile` | tile | コア |
| [E0107](./errors.md#e0107-undef-motion) | `undef-motion` | tile | スタイル |
| [E0108](./errors.md#e0108-undef-member) | `undef-member` | fn | 標準ライブラリ |
| [E0110](./errors.md#e0110-unknown-token-group) | `unknown-token-group` | tile | スタイル |
| [E0109](./errors.md#e0109-test-wildcard-misuse) | `test-wildcard-misuse` | reducer | テスト |
| [E0111](./errors.md#e0111-orphan-sub-routes) | `orphan-sub-routes` | tile | ルーティング |
| [E0112](./errors.md#e0112-duplicate-sub-route) | `duplicate-sub-route` | tile | ルーティング |
| [E0113](./errors.md#e0113-sub-routes-without-outlet) | `sub-routes-without-outlet` | tile | ルーティング |
| [E0114](./errors.md#e0114-sub-routes-without-wildcard-parent) | `sub-routes-without-wildcard-parent` | tile | ルーティング |
| [E0115](./errors.md#e0115-reserved-slot-name) | `reserved-slot-name` | slot | コア |
| [E0116](./errors.md#e0116-undef-call-undef-variant-undef-qualifier) | `undef-call` / `undef-variant` / `undef-qualifier` | fn | コア |
| [E0117](./errors.md#e0117-undef-type) | `undef-type` | type | コア |
| [E0241](./errors.md#e0241-tuple-as-type) | `tuple-as-type` | effect | HTTP/Storage |
| [E0118](./errors.md#e0118-undef-theme) | `undef-theme` | app | スタイル |
| [E0119](./errors.md#e0119-route-bind-out-of-scope) | `route-bind-out-of-scope` | reducer | ルーティング |
| [E0120](./errors.md#e0120-route-in-app-init) | `route-in-app-init` | app | ルーティング |
| [E0121](./errors.md#e0121-reserved-bind-name) | `reserved-bind-name` | reducer | コア |
| [E0122](./errors.md#e0122-duplicate-pattern-bind) | `duplicate-pattern-bind` | reducer | コア |
| [E0123](./errors.md#e0123-duplicate-effect-bind) | `duplicate-effect-bind` | reducer | コア |
| [E0124](./errors.md#e0124-type-constructor-qualifier) | `type-constructor-qualifier` | type | コア |
| [E0125](./errors.md#e0125-redirect-unbound-param-redirect-off-origin) | `redirect-unbound-param` / `redirect-off-origin` | app | ルーティング |
| [E0127](./errors.md#e0127-fn-as-value) | `fn-as-value` | all | コア |
| [E0128](./errors.md#e0128-value-as-child) | `value-as-child` | tile | コア |
| [E0129](./errors.md#e0129-unrendered-arg) | `unrendered-arg` | tile | コア |
| [E0130](./errors.md#e0130-capitalised-bind) | `capitalised-bind` | all | コア |
| [E0201](./errors.md#e0201-type-mismatch) | `type-mismatch` | type | コア |
| [E0202](./errors.md#e0202-emit-arg-type-mismatch) | `emit-arg-type-mismatch` | reducer | コア |
| [E0204](./errors.md#e0204-effect-id-misuse) | `effect-id-misuse` | effect | HTTP/Storage |
| [E0205](./errors.md#e0205-bind-on-file-input) | `bind-on-file-input` | tile | フォーム |
| [E0206](./errors.md#e0206-file-only-prop) | `file-only-prop` | tile | フォーム |
| [E0207](./errors.md#e0207-pat-arity-mismatch) | `pat-arity-mismatch` | type | コア |
| [E0208](./errors.md#e0208-pat-type-mismatch) | `pat-type-mismatch` | type | コア |
| [E0209](./errors.md#e0209-pat-unknown-variant) | `pat-unknown-variant` | type | コア |
| [E0210](./errors.md#e0210-type-arity-mismatch) | `type-arity-mismatch` | type | コア |
| [E0211](./errors.md#e0211-undef-tile-in-selector) | `undef-tile-in-selector` | reducer | コア |
| [E0212](./errors.md#e0212-selector-id-mismatch-strict-selector-id-で-opt-in) | `selector-id-mismatch` | reducer | コア |
| [W0212](./errors.md#w0212-ui-event-tile-mismatch-warning) | `ui-event-tile-mismatch` | reducer | コア |
| [E0213](./errors.md#e0213-call-arity-mismatch) | `call-arity-mismatch` | fn | コア |
| [E0214](./errors.md#e0214-missing-record-field) | `missing-record-field` | type | コア |
| [E0215](./errors.md#e0215-unknown-record-field) | `unknown-record-field` | type | コア |
| [E0216](./errors.md#e0216-unknown-variant) | `unknown-variant` | type | コア |
| [E0217](./errors.md#e0217-int-literal-precision) | `int-literal-precision` | type | コア |
| [E0218](./errors.md#e0218-for-over-non-list) | `for-over-non-list` | type | コア |
| [E0219](./errors.md#e0219-bind-strict-prop) | `bind-strict-prop` | tile | フォーム |
| [E0220](./errors.md#e0220-boundary-fallback-input) | `boundary-fallback-input` | tile | ライフサイクル |
| [E0225](./errors.md#e0225-radio-bind-without-value) | `radio-bind-without-value` | tile | フォーム |
| [E0226](./errors.md#e0226-input-bind-type) | `input-bind-type` | tile | フォーム |
| [E0227](./errors.md#e0227-non-exhaustive-match) | `non-exhaustive-match` | type | コア |
| [E0228](./errors.md#e0228-undef-route-pattern) | `undef-route-pattern` | reducer | ルーティング |
| [E0229](./errors.md#e0229-bind-target-not-slot) | `bind-target-not-slot` | tile | フォーム |
| [E0230](./errors.md#e0230-error-field-not-path) | `error-field-not-path` | tile | フォーム |
| [E0231](./errors.md#e0231-reserved-type-name) | `reserved-type-name` | type | コア |
| [E0232](./errors.md#e0232-index-into-set) | `index-into-set` | all | コア |
| [E0233](./errors.md#e0233-policy-key-type) | `policy-key-type` | effect | HTTP/Storage |
| [E0234](./errors.md#e0234-reserved-effect-name) | `reserved-effect-name` | effect | 標準ライブラリ |
| [E0235](./errors.md#e0235-null-value) | `null-value` | all | コア |
| [E0236](./errors.md#e0236-tile-as-content) | `tile-as-content` | tile | コア |
| [E0237](./errors.md#e0237-tile-depth) | `tile-depth` | tile | コア |
| [E0238](./errors.md#e0238-unindexable-read) | `unindexable-read` | all | コア |
| [E0239](./errors.md#e0239-negative-theme-length) | `negative-theme-length` | app | スタイル |
| [E0240](./errors.md#e0240-reserved-field-name) | `reserved-field-name` | all | コア |
| [E0242](./errors.md#e0242-parse-skips-refinement) | `parse-skips-refinement` | all | 標準ライブラリ |
| [E0243](./errors.md#e0243-bind-on-no-control) | `bind-on-no-control` | tile | フォーム |
| [E0244](./errors.md#e0244-reserved-attribute) | `reserved-attribute` | tile | 標準ライブラリ |
| [E0245](./errors.md#e0245-event-bind-out-of-scope) | `event-bind-out-of-scope` | reducer | コア |
| [E0246](./errors.md#e0246-untyped-fold-init) | `untyped-fold-init` | all | 標準ライブラリ |
| [E0247](./errors.md#e0247-refused-literal) | `refused-literal` | reducer | フォーム |
| [E0248](./errors.md#e0248-invalid-union-tag) | `invalid-union-tag` | type | コア |
| [E0249](./errors.md#e0249-refused-default) | `refused-default` | type | コア |
| [E0250](./errors.md#e0250-undecided-json) | `undecided-json` | effect | HTTP |
| [W0213](./errors.md#w0213-handler-on-inert-tile-warning) | `handler-on-inert-tile` | tile | コア |
| [W0214](./errors.md#w0214-fmt-placeholder-argument-mismatch-warning) | `fmt-placeholder-argument-mismatch` | all | 標準ライブラリ |
| [W0216](./errors.md#w0216-selection-beside-bind-warning) | `selection-beside-bind` | tile | フォーム |
| [W0217](./errors.md#w0217-name-beside-group-warning) | `name-beside-group` | tile | フォーム |
| [W0218](./errors.md#w0218-shadowed-sub-route-warning) | `shadowed-sub-route` | tile | ルーティング |
| [W0219](./errors.md#w0219-unreachable-nested-arm-warning) | `unreachable-nested-arm` | type | コア |
| [W0232](./errors.md#w0232-partial-match-warning) | `partial-match` | type | コア |
| [W0220](./errors.md#w0220-unproven-type-match-warning) | `unproven-type-match` | all | コア |
| [W0221](./errors.md#w0221-test-verifies-nothing-warning) | `test-verifies-nothing` | effect | テスト |
| [W0222](./errors.md#w0222-unread-prop-warning) | `unread-prop` | tile | 標準ライブラリ |
| [W0223](./errors.md#w0223-unfilled-path-param-warning) | `unfilled-path-param` | reducer / tile / effect | ルーティング |
| [W0233](./errors.md#w0233-unmatched-path-warning) | `unmatched-path` | reducer / tile / effect / app | ルーティング |
| [W0234](./errors.md#w0234-unknown-prop-value-warning) | `unknown-prop-value` | tile | 標準ライブラリ |
| [W0235](./errors.md#w0235-unknown-breakpoint-warning) | `unknown-breakpoint` | tile | スタイル |
| [W0236](./errors.md#w0236-unchecked-answer-warning) | `unchecked-answer` | effect | HTTP |
| [W0237](./errors.md#w0237-unknown-time-token-warning) | `unknown-time-token` | fn / tile / reducer | 標準ライブラリ |
| [W0238](./errors.md#w0238-unguarded-get-warning) | `unguarded-get` | tile / fn | 標準ライブラリ |
| [W0224](./errors.md#w0224-unknown-style-token-warning) | `unknown-style-token` | tile | スタイル |
| [W0226](./errors.md#w0226-required-radio-without-group-warning) | `required-radio-without-group` | tile | フォーム |
| [E0301](./errors.md#e0301-missing-capability) | `missing-capability` | effect | 標準ライブラリ |
| [E0302](./errors.md#e0302-unknown-capability) | `unknown-capability` | app | 標準ライブラリ |
| [W0225](./errors.md#w0225-manifest-outside-project-warning) | `manifest-outside-project` | app | 標準ライブラリ |
| [E0303](./errors.md#e0303-invalid-cancel-target) | `invalid-cancel-target` | effect | HTTP/Storage |
| [E0304](./errors.md#e0304-derived-slot) | `derived-slot` | slot | コア |
| [E0305](./errors.md#e0305-fn-impurity) | `fn-impurity` | fn | コア |
| [E0306](./errors.md#e0306-err-type-not-text) | `err-type-not-text` | effect | HTTP/Storage |
| [E0307](./errors.md#e0307-err-type-not-http-error) | `err-type-not-http-error` | effect | HTTP |
| [E0308](./errors.md#e0308-not-a-storage-write) | `not-a-storage-write` | effect | HTTP |
| [E0309](./errors.md#e0309-incomplete-request) | `incomplete-request` | effect | HTTP |
| [E0310](./errors.md#e0310-wrong-answer-type) | `wrong-answer-type` | effect | HTTP/Storage |
| [E0311](./errors.md#e0311-err-type-not-message) | `err-type-not-message` | effect | 標準ライブラリ |
| [W0230](./errors.md#w0230-capability-without-provider-warning) | `capability-without-provider` | effect | 標準ライブラリ |
| [W0231](./errors.md#w0231-unread-input-served-warning) | `unread-input-served` | effect | 標準ライブラリ |
| [E0401](./errors.md#e0401-motion-unknown-property) | `motion-unknown-property` | tile | スタイル |
| [E0402](./errors.md#e0402-motion-invalid-timing) | `motion-invalid-timing` | tile | スタイル |
| [E0403](./errors.md#e0403-motion-malformed) | `motion-malformed` | tile | スタイル |
| [W0227](./errors.md#w0227-transition-without-key-warning) | `transition-without-key` | tile | スタイル |
| [W0228](./errors.md#w0228-icon-set-missing-warning) | `icon-set-missing` | tile | スタイル |
| [W0229](./errors.md#w0229-unhandled-read-failure-warning) | `unhandled-read-failure` | effect, reducer | HTTP/Storage |
| [E0601](./errors.md#e0601-duplicate-write) | `duplicate-write` | reducer | コア |
| [E0602](./errors.md#e0602-unassignable-member) | `unassignable-member` | reducer / tile | コア |
| [E0701](./errors.md#e0701-a11y-button) | `a11y-button` | tile | ライフサイクル |
| [E0702](./errors.md#e0702-a11y-image) | `a11y-image` | tile | ライフサイクル |
| [E0703](./errors.md#e0703-a11y-link) | `a11y-link` | tile | ライフサイクル |
| [E0704](./errors.md#e0704-unknown-icon) | `unknown-icon` | tile | スタイル |
| [E0705](./errors.md#e0705-a11y-label-for) | `a11y-label-for` | tile | ライフサイクル |
| [E0706](./errors.md#e0706-a11y-control) | `a11y-control` | tile | ライフサイクル |
| [E0712](./errors.md#e0712-episode-mock-invalid) | `episode-mock-invalid` | effect | テスト |
| [E0713](./errors.md#e0713-test-shape-invalid) | `test-shape-invalid` | effect | テスト |
| [E0714](./errors.md#e0714-test-section-unknown) | `test-section-unknown` | effect | テスト |
| [E0715](./errors.md#e0715-for-all-no-generator) | `for-all-no-generator` | effect | テスト |
| [E0716](./errors.md#e0716-test-event-mismatch) | `test-event-mismatch` | effect | テスト |
| [E0717](./errors.md#e0717-test-expect-conflict) | `test-expect-conflict` | effect | テスト |
| [E0718](./errors.md#e0718-test-expects-nothing) | `test-expects-nothing` | effect | テスト |
| [E0801](./errors.md#e0801-unimplemented-method) | `unimplemented-method` | fn | 標準ライブラリ |
| [E0802](./errors.md#e0802-unimplemented-function) | `unimplemented-function` | fn | 標準ライブラリ |
| [E0803](./errors.md#e0803-unimplemented-refinement) | `unimplemented-refinement` | type | コア |
| [E0804](./errors.md#e0804-refinement-args-invalid) | `refinement-args-invalid` | type | コア |
<!-- codes:end -->
:::
