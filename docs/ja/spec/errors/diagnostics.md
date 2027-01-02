# 11.1 診断 {#diagnostics}

診断は、Kumiki がプログラムの中に見つけたエラーと警告です。それぞれに `E0201` のようなコードがあり、何が誤っているかを表します。

| 先頭の文字 | 意味 | 影響 |
|---|---|---|
| `E` | エラー | プログラムはビルドされず、[終了コード](../tools/cli.md#exit-codes)は 1 になる |
| `W` | 警告 | プログラムはビルドされる。示された部分は、見た目どおりには動かない |

文字の後ろの番号自体に意味はありません。コードの意味が後から変わることはありません。

## 11.1.1 形式 {#form}

診断は 1 行で表示されます。

```text
error E0201 type-mismatch at 1:20: Expected Int but got Text
warning W0222 unread-prop at tiles/home.kumiki:2:53: "foo" is no prop of button(), and no reducer reads $el.foo
```

行の形は次のとおりです（[記法](../language/program.md#notation)）。

```ebnf
diagnostic ::= severity ' ' code ' ' kind ' at ' position ': ' message
severity   ::= 'error' | 'warning'
position   ::= (file ':')? line ':' column
```

| 部分 | 意味 |
|---|---|
| `code` | コード。`kumiki explain E0201` で、この章の説明を表示する |
| `kind` | コードの名前。原因が複数あるコードでは、原因の名前 |
| `file` | プログラムが[フォルダ](../language/program.md#files)のときのファイル。フォルダからのパスで表す。1 ファイルのプログラムでは表示されない |
| `line` `column` | 行と列。1 から数える |
| `message` | その場所の誤りの内容。関係する名前や型を示す |

構文エラーのある定義の診断は、[E0000](./program.md#e0000) の 1 つだけです。プログラムの残りは検査されます。

## 11.1.2 JSON {#json}

[`kumiki check --json`](../tools/cli.md#check) と [MCP のツール](../tools/mcp.md)は、診断を配列で返します。診断が無ければ `[]` です。

```json
[
  {
    "code": "E0201",
    "kind": "type-mismatch",
    "message": "Expected Int but got Text",
    "file": "app.kumiki",
    "line": 1,
    "col": 20,
    "definition": "slot.count",
    "severity": "error"
  }
]
```

| フィールド | 値 |
|---|---|
| `code` `kind` `message` `severity` | 上の表の同じ名前の部分 |
| `file` | ファイル。プログラムのフォルダからのパス |
| `line` `col` | 行と列。1 から数える |
| `definition` | 誤りのある定義。[`<層>.<名前>`](../tools/editing.md) で表す。定義の外では、このフィールドは無い |

コードによっては、メッセージにある名前や位置を持つフィールドも付きます。`didYouMean` は、綴りの違う名前が指していると考えられる名前です。

## 11.1.3 コードの一覧 {#codes}

<!-- codes:start -->

| コード | 種類 | ページ |
|---|---|---|
| [E0000](./program.md#e0000) | `parse-error` | プログラムと定義 |
| [E0001](./routes.md#e0001) | `404-is-redirect` `404-in-sub-routes` `404-spelling` `no-route` | ルート |
| [E0002](./program.md#e0002) | `duplicate-timer-name` | プログラムと定義 |
| [E0003](./program.md#e0003) | `missing-app` | プログラムと定義 |
| [E0004](./program.md#e0004) | `duplicate-app` | プログラムと定義 |
| [E0005](./tiles.md#e0005) | `tile-cycle` | `tile` |
| [E0006](./program.md#e0006) | `fn-cycle` | プログラムと定義 |
| [E0007](./program.md#e0007) | `duplicate-definition` | プログラムと定義 |
| [E0008](./program.md#e0008) | `duplicate-clause` `duplicate-key` `duplicate-field` `duplicate-param` `duplicate-variant` | プログラムと定義 |
| [E0009](./types.md#e0009) | `type-cycle` | 型と値 |
| [E0010](./routes.md#e0010) | `redirect-cycle` | ルート |
| [E0102](./reducers.md#e0102) | `undef-reducer` | `slot` と `reducer` |
| [E0103](./expressions.md#e0103) | `undef-ref` `undef-slot` | 名前と式 |
| [E0104](./effects.md#e0104) | `undef-effect` `init-not-effect-call` | `effect` とケイパビリティ |
| [E0105](./tiles.md#e0105) | `undef-tile` | `tile` |
| [E0106](./reducers.md#e0106) | `undef-timer` | `slot` と `reducer` |
| [E0107](./style.md#e0107) | `undef-motion` | テーマとアニメーション |
| [E0108](./expressions.md#e0108) | `undef-member` | 名前と式 |
| [E0109](./tests.md#e0109) | `test-wildcard-misuse` | `test` |
| [E0110](./style.md#e0110) | `unknown-token-group` | テーマとアニメーション |
| [E0111](./routes.md#e0111) | `orphan-sub-routes` | ルート |
| [E0112](./routes.md#e0112) | `duplicate-sub-route` | ルート |
| [E0113](./routes.md#e0113) | `sub-routes-without-outlet` | ルート |
| [E0114](./routes.md#e0114) | `sub-routes-without-wildcard-parent` | ルート |
| [E0115](./reducers.md#e0115) | `reserved-slot-name` | `slot` と `reducer` |
| [E0116](./expressions.md#e0116) | `undef-call` `undef-variant` `undef-qualifier` | 名前と式 |
| [E0117](./types.md#e0117) | `undef-type` | 型と値 |
| [E0118](./style.md#e0118) | `undef-theme` | テーマとアニメーション |
| [E0119](./routes.md#e0119) | `route-bind-out-of-scope` | ルート |
| [E0120](./routes.md#e0120) | `route-in-app-init` | ルート |
| [E0121](./reducers.md#e0121) | `reserved-bind-name` | `slot` と `reducer` |
| [E0122](./expressions.md#e0122) | `duplicate-pattern-bind` | 名前と式 |
| [E0123](./reducers.md#e0123) | `duplicate-effect-bind` | `slot` と `reducer` |
| [E0124](./types.md#e0124) | `type-constructor-qualifier` | 型と値 |
| [E0125](./routes.md#e0125) | `redirect-unbound-param` `redirect-off-origin` | ルート |
| [E0127](./expressions.md#e0127) | `fn-as-value` | 名前と式 |
| [E0128](./tiles.md#e0128) | `value-as-child` | `tile` |
| [E0129](./tiles.md#e0129) | `unrendered-arg` | `tile` |
| [E0130](./expressions.md#e0130) | `capitalised-bind` | 名前と式 |
| [E0201](./types.md#e0201) | `type-mismatch` | 型と値 |
| [E0202](./types.md#e0202) | `emit-arg-type-mismatch` | 型と値 |
| [E0204](./types.md#e0204) | `effect-id-misuse` | 型と値 |
| [E0205](./forms.md#e0205) | `bind-on-file-input` | フォーム |
| [E0206](./forms.md#e0206) | `file-only-prop` | フォーム |
| [E0207](./expressions.md#e0207) | `pat-arity-mismatch` | 名前と式 |
| [E0208](./expressions.md#e0208) | `pat-type-mismatch` | 名前と式 |
| [E0209](./expressions.md#e0209) | `pat-unknown-variant` | 名前と式 |
| [E0210](./types.md#e0210) | `type-arity-mismatch` | 型と値 |
| [E0211](./reducers.md#e0211) | `undef-tile-in-selector` | `slot` と `reducer` |
| [E0212](./reducers.md#e0212) | `selector-id-mismatch` | `slot` と `reducer` |
| [E0213](./expressions.md#e0213) | `call-arity-mismatch` | 名前と式 |
| [E0214](./types.md#e0214) | `missing-record-field` | 型と値 |
| [E0215](./types.md#e0215) | `unknown-record-field` | 型と値 |
| [E0216](./types.md#e0216) | `unknown-variant` | 型と値 |
| [E0217](./types.md#e0217) | `int-literal-precision` | 型と値 |
| [E0218](./expressions.md#e0218) | `for-over-non-list` | 名前と式 |
| [E0219](./forms.md#e0219) | `bind-strict-prop` | フォーム |
| [E0220](./tiles.md#e0220) | `boundary-fallback-input` | `tile` |
| [E0225](./forms.md#e0225) | `radio-bind-without-value` | フォーム |
| [E0226](./forms.md#e0226) | `input-bind-type` | フォーム |
| [E0227](./expressions.md#e0227) | `non-exhaustive-match` | 名前と式 |
| [E0228](./routes.md#e0228) | `undef-route-pattern` | ルート |
| [E0229](./forms.md#e0229) | `bind-target-not-slot` | フォーム |
| [E0230](./forms.md#e0230) | `error-field-not-path` | フォーム |
| [E0231](./types.md#e0231) | `reserved-type-name` | 型と値 |
| [E0232](./expressions.md#e0232) | `index-into-set` | 名前と式 |
| [E0233](./effects.md#e0233) | `policy-key-type` | `effect` とケイパビリティ |
| [E0234](./effects.md#e0234) | `reserved-effect-name` | `effect` とケイパビリティ |
| [E0235](./types.md#e0235) | `null-value` | 型と値 |
| [E0236](./tiles.md#e0236) | `tile-as-content` | `tile` |
| [E0237](./tiles.md#e0237) | `tile-depth` | `tile` |
| [E0238](./expressions.md#e0238) | `unindexable-read` | 名前と式 |
| [E0239](./style.md#e0239) | `negative-theme-length` | テーマとアニメーション |
| [E0240](./types.md#e0240) | `reserved-field-name` | 型と値 |
| [E0241](./types.md#e0241) | `tuple-as-type` | 型と値 |
| [E0242](./types.md#e0242) | `parse-skips-refinement` | 型と値 |
| [E0243](./forms.md#e0243) | `bind-on-no-control` | フォーム |
| [E0244](./tiles.md#e0244) | `reserved-attribute` | `tile` |
| [E0245](./reducers.md#e0245) | `event-bind-out-of-scope` | `slot` と `reducer` |
| [E0246](./expressions.md#e0246) | `untyped-fold-init` | 名前と式 |
| [E0247](./types.md#e0247) | `refused-literal` | 型と値 |
| [E0248](./types.md#e0248) | `invalid-union-tag` | 型と値 |
| [E0249](./types.md#e0249) | `refused-default` | 型と値 |
| [E0250](./effects.md#e0250) | `undecided-json` | `effect` とケイパビリティ |
| [E0251](./reducers.md#e0251) | `unknown-key` | `slot` と `reducer` |
| [E0252](./types.md#e0252) | `misplaced-stream` | 型と値 |
| [E0253](./style.md#e0253) | `theme-cycle` | テーマとアニメーション |
| [E0301](./effects.md#e0301) | `missing-capability` | `effect` とケイパビリティ |
| [E0302](./effects.md#e0302) | `unknown-capability` | `effect` とケイパビリティ |
| [E0303](./effects.md#e0303) | `invalid-cancel-target` | `effect` とケイパビリティ |
| [E0304](./reducers.md#e0304) | `derived-slot` | `slot` と `reducer` |
| [E0305](./expressions.md#e0305) | `fn-impurity` | 名前と式 |
| [E0306](./effects.md#e0306) | `err-type-not-text` | `effect` とケイパビリティ |
| [E0307](./effects.md#e0307) | `err-type-not-http-error` | `effect` とケイパビリティ |
| [E0308](./effects.md#e0308) | `not-a-storage-write` | `effect` とケイパビリティ |
| [E0309](./effects.md#e0309) | `incomplete-request` | `effect` とケイパビリティ |
| [E0310](./effects.md#e0310) | `wrong-answer-type` | `effect` とケイパビリティ |
| [E0311](./effects.md#e0311) | `err-type-not-message` | `effect` とケイパビリティ |
| [E0401](./style.md#e0401) | `motion-unknown-property` | テーマとアニメーション |
| [E0402](./style.md#e0402) | `motion-invalid-timing` | テーマとアニメーション |
| [E0403](./style.md#e0403) | `motion-malformed` | テーマとアニメーション |
| [E0601](./reducers.md#e0601) | `duplicate-write` | `slot` と `reducer` |
| [E0602](./reducers.md#e0602) | `unassignable-member` | `slot` と `reducer` |
| [E0701](./tiles.md#e0701) | `a11y-button` | `tile` |
| [E0702](./tiles.md#e0702) | `a11y-image` | `tile` |
| [E0703](./tiles.md#e0703) | `a11y-link` | `tile` |
| [E0704](./style.md#e0704) | `unknown-icon` | テーマとアニメーション |
| [E0705](./tiles.md#e0705) | `a11y-label-for` | `tile` |
| [E0706](./tiles.md#e0706) | `a11y-control` | `tile` |
| [E0712](./tests.md#e0712) | `episode-mock-invalid` | `test` |
| [E0713](./tests.md#e0713) | `test-shape-invalid` | `test` |
| [E0714](./tests.md#e0714) | `test-section-unknown` | `test` |
| [E0715](./tests.md#e0715) | `for-all-no-generator` | `test` |
| [E0716](./tests.md#e0716) | `test-event-mismatch` | `test` |
| [E0717](./tests.md#e0717) | `test-expect-conflict` | `test` |
| [E0718](./tests.md#e0718) | `test-expects-nothing` | `test` |
| [E0801](./expressions.md#e0801) | `undef-method` | 名前と式 |
| [E0802](./expressions.md#e0802) | `unimplemented-function` | 名前と式 |
| [E0803](./types.md#e0803) | `unimplemented-refinement` | 型と値 |
| [E0804](./types.md#e0804) | `refinement-args-invalid` | 型と値 |
| [W0212](./reducers.md#w0212) | `ui-event-tile-mismatch` | `slot` と `reducer` |
| [W0213](./tiles.md#w0213) | `handler-on-inert-tile` | `tile` |
| [W0214](./expressions.md#w0214) | `fmt-placeholder-argument-mismatch` | 名前と式 |
| [W0216](./forms.md#w0216) | `selection-beside-bind` | フォーム |
| [W0217](./forms.md#w0217) | `name-beside-group` | フォーム |
| [W0218](./routes.md#w0218) | `shadowed-sub-route` | ルート |
| [W0219](./expressions.md#w0219) | `unreachable-nested-arm` | 名前と式 |
| [W0220](./types.md#w0220) | `unproven-type-match` | 型と値 |
| [W0221](./tests.md#w0221) | `test-verifies-nothing` | `test` |
| [W0222](./tiles.md#w0222) | `unread-prop` | `tile` |
| [W0223](./routes.md#w0223) | `unfilled-path-param` | ルート |
| [W0224](./style.md#w0224) | `unknown-style-token` | テーマとアニメーション |
| [W0225](./effects.md#w0225) | `manifest-outside-project` | `effect` とケイパビリティ |
| [W0226](./forms.md#w0226) | `required-radio-without-group` | フォーム |
| [W0227](./style.md#w0227) | `transition-without-key` | テーマとアニメーション |
| [W0228](./style.md#w0228) | `icon-set-missing` | テーマとアニメーション |
| [W0229](./effects.md#w0229) | `unhandled-read-failure` | `effect` とケイパビリティ |
| [W0230](./effects.md#w0230) | `capability-without-provider` | `effect` とケイパビリティ |
| [W0231](./effects.md#w0231) | `unread-input-served` | `effect` とケイパビリティ |
| [W0232](./expressions.md#w0232) | `partial-match` | 名前と式 |
| [W0233](./routes.md#w0233) | `unmatched-path` | ルート |
| [W0234](./tiles.md#w0234) | `unknown-prop-value` | `tile` |
| [W0235](./style.md#w0235) | `unknown-breakpoint` | テーマとアニメーション |
| [W0236](./effects.md#w0236) | `unchecked-answer` | `effect` とケイパビリティ |
| [W0237](./expressions.md#w0237) | `unknown-time-token` | 名前と式 |
| [W0238](./tiles.md#w0238) | `unguarded-get` | `tile` |
| [W0239](./reducers.md#w0239) | `misleading-layout` | `slot` と `reducer` |
| [W0240](./forms.md#w0240) | `select-starts-blank` | フォーム |
| [W0241](./effects.md#w0241) | `capital-in-header-name` | `effect` とケイパビリティ |
| [W0242](./reducers.md#w0242) | `answer-never-asked` | `slot` と `reducer` |
| [W0243](./style.md#w0243) | `themes-differ-in-tokens` | テーマとアニメーション |
| [W0244](./tiles.md#w0244) | `missing-file` | `tile` |
| [W0245](./effects.md#w0245) | `unregistered-provider` | `effect` とケイパビリティ |

<!-- codes:end -->

一部のコードは [`kumiki fix`](../tools/fix.md#codes) で修正できます。
