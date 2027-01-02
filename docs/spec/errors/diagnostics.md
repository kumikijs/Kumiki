# 11.1 Diagnostics {#diagnostics}

A diagnostic is an error or a warning that Kumiki finds in a program. Each has a code, such as `E0201`, that tells what is wrong.

| First letter | Meaning | Effect |
|---|---|---|
| `E` | error | The program is not built, and the [exit code](../tools/cli.md#exit-codes) is 1 |
| `W` | warning | The program is built. The part that is named does not do what it looks like |

The number after the letter has no meaning of its own. A code is never given another meaning.

## 11.1.1 Form {#form}

A diagnostic is printed on one line.

```text
error E0201 type-mismatch at 1:20: Expected Int but got Text
warning W0222 unread-prop at tiles/home.kumiki:2:53: "foo" is no prop of button(), and no reducer reads $el.foo
```

The line has this form ([notation](../language/program.md#notation)).

```ebnf
diagnostic ::= severity ' ' code ' ' kind ' at ' position ': ' message
severity   ::= 'error' | 'warning'
position   ::= (file ':')? line ':' column
```

| Part | Meaning |
|---|---|
| `code` | The code. `kumiki explain E0201` shows its section in this chapter |
| `kind` | The name of the code, or of one of its causes when it has several |
| `file` | The file in a program that is a [directory](../language/program.md#files), as a path from that directory. It is left out for a program of one file |
| `line` `column` | The position, counted from 1 |
| `message` | What is wrong there, with the names and the types in question |

A definition that does not parse has one diagnostic, [E0000](./program.md#e0000). The rest of the program is checked.

## 11.1.2 JSON {#json}

[`kumiki check --json`](../tools/cli.md#check) and the [MCP tools](../tools/mcp.md) give the diagnostics as an array. It is `[]` when there is none.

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

| Field | Value |
|---|---|
| `code` `kind` `message` `severity` | The parts of the same names above |
| `file` | The file, as a path from the directory of the program |
| `line` `col` | The position, counted from 1 |
| `definition` | The definition that is wrong, as [`<layer>.<name>`](../tools/editing.md). Absent outside of any definition |

Some codes have further fields with the names or the positions in the message. `didYouMean` has the names that a misspelled one may stand for.

## 11.1.3 Codes {#codes}

<!-- codes:start -->

| Code | Kind | Page |
|---|---|---|
| [E0000](./program.md#e0000) | `parse-error` | Programs and Definitions |
| [E0001](./routes.md#e0001) | `404-is-redirect` `404-in-sub-routes` `404-spelling` `no-route` | Routes |
| [E0002](./program.md#e0002) | `duplicate-timer-name` | Programs and Definitions |
| [E0003](./program.md#e0003) | `missing-app` | Programs and Definitions |
| [E0004](./program.md#e0004) | `duplicate-app` | Programs and Definitions |
| [E0005](./tiles.md#e0005) | `tile-cycle` | `tile` |
| [E0006](./program.md#e0006) | `fn-cycle` | Programs and Definitions |
| [E0007](./program.md#e0007) | `duplicate-definition` | Programs and Definitions |
| [E0008](./program.md#e0008) | `duplicate-clause` `duplicate-key` `duplicate-field` `duplicate-param` `duplicate-variant` | Programs and Definitions |
| [E0009](./types.md#e0009) | `type-cycle` | Types and Values |
| [E0010](./routes.md#e0010) | `redirect-cycle` | Routes |
| [E0102](./reducers.md#e0102) | `undef-reducer` | `slot` and `reducer` |
| [E0103](./expressions.md#e0103) | `undef-ref` `undef-slot` | Names and Expressions |
| [E0104](./effects.md#e0104) | `undef-effect` `init-not-effect-call` | `effect` and Capabilities |
| [E0105](./tiles.md#e0105) | `undef-tile` | `tile` |
| [E0106](./reducers.md#e0106) | `undef-timer` | `slot` and `reducer` |
| [E0107](./style.md#e0107) | `undef-motion` | Themes and Motion |
| [E0108](./expressions.md#e0108) | `undef-member` | Names and Expressions |
| [E0109](./tests.md#e0109) | `test-wildcard-misuse` | `test` |
| [E0110](./style.md#e0110) | `unknown-token-group` | Themes and Motion |
| [E0111](./routes.md#e0111) | `orphan-sub-routes` | Routes |
| [E0112](./routes.md#e0112) | `duplicate-sub-route` | Routes |
| [E0113](./routes.md#e0113) | `sub-routes-without-outlet` | Routes |
| [E0114](./routes.md#e0114) | `sub-routes-without-wildcard-parent` | Routes |
| [E0115](./reducers.md#e0115) | `reserved-slot-name` | `slot` and `reducer` |
| [E0116](./expressions.md#e0116) | `undef-call` `undef-variant` `undef-qualifier` | Names and Expressions |
| [E0117](./types.md#e0117) | `undef-type` | Types and Values |
| [E0118](./style.md#e0118) | `undef-theme` | Themes and Motion |
| [E0119](./routes.md#e0119) | `route-bind-out-of-scope` | Routes |
| [E0120](./routes.md#e0120) | `route-in-app-init` | Routes |
| [E0121](./reducers.md#e0121) | `reserved-bind-name` | `slot` and `reducer` |
| [E0122](./expressions.md#e0122) | `duplicate-pattern-bind` | Names and Expressions |
| [E0123](./reducers.md#e0123) | `duplicate-effect-bind` | `slot` and `reducer` |
| [E0124](./types.md#e0124) | `type-constructor-qualifier` | Types and Values |
| [E0125](./routes.md#e0125) | `redirect-unbound-param` `redirect-off-origin` | Routes |
| [E0127](./expressions.md#e0127) | `fn-as-value` | Names and Expressions |
| [E0128](./tiles.md#e0128) | `value-as-child` | `tile` |
| [E0129](./tiles.md#e0129) | `unrendered-arg` | `tile` |
| [E0130](./expressions.md#e0130) | `capitalised-bind` | Names and Expressions |
| [E0201](./types.md#e0201) | `type-mismatch` | Types and Values |
| [E0202](./types.md#e0202) | `emit-arg-type-mismatch` | Types and Values |
| [E0204](./types.md#e0204) | `effect-id-misuse` | Types and Values |
| [E0205](./forms.md#e0205) | `bind-on-file-input` | Forms |
| [E0206](./forms.md#e0206) | `file-only-prop` | Forms |
| [E0207](./expressions.md#e0207) | `pat-arity-mismatch` | Names and Expressions |
| [E0208](./expressions.md#e0208) | `pat-type-mismatch` | Names and Expressions |
| [E0209](./expressions.md#e0209) | `pat-unknown-variant` | Names and Expressions |
| [E0210](./types.md#e0210) | `type-arity-mismatch` | Types and Values |
| [E0211](./reducers.md#e0211) | `undef-tile-in-selector` | `slot` and `reducer` |
| [E0212](./reducers.md#e0212) | `selector-id-mismatch` | `slot` and `reducer` |
| [E0213](./expressions.md#e0213) | `call-arity-mismatch` | Names and Expressions |
| [E0214](./types.md#e0214) | `missing-record-field` | Types and Values |
| [E0215](./types.md#e0215) | `unknown-record-field` | Types and Values |
| [E0216](./types.md#e0216) | `unknown-variant` | Types and Values |
| [E0217](./types.md#e0217) | `int-literal-precision` | Types and Values |
| [E0218](./expressions.md#e0218) | `for-over-non-list` | Names and Expressions |
| [E0219](./forms.md#e0219) | `bind-strict-prop` | Forms |
| [E0220](./tiles.md#e0220) | `boundary-fallback-input` | `tile` |
| [E0225](./forms.md#e0225) | `radio-bind-without-value` | Forms |
| [E0226](./forms.md#e0226) | `input-bind-type` | Forms |
| [E0227](./expressions.md#e0227) | `non-exhaustive-match` | Names and Expressions |
| [E0228](./routes.md#e0228) | `undef-route-pattern` | Routes |
| [E0229](./forms.md#e0229) | `bind-target-not-slot` | Forms |
| [E0230](./forms.md#e0230) | `error-field-not-path` | Forms |
| [E0231](./types.md#e0231) | `reserved-type-name` | Types and Values |
| [E0232](./expressions.md#e0232) | `index-into-set` | Names and Expressions |
| [E0233](./effects.md#e0233) | `policy-key-type` | `effect` and Capabilities |
| [E0234](./effects.md#e0234) | `reserved-effect-name` | `effect` and Capabilities |
| [E0235](./types.md#e0235) | `null-value` | Types and Values |
| [E0236](./tiles.md#e0236) | `tile-as-content` | `tile` |
| [E0237](./tiles.md#e0237) | `tile-depth` | `tile` |
| [E0238](./expressions.md#e0238) | `unindexable-read` | Names and Expressions |
| [E0239](./style.md#e0239) | `negative-theme-length` | Themes and Motion |
| [E0240](./types.md#e0240) | `reserved-field-name` | Types and Values |
| [E0241](./types.md#e0241) | `tuple-as-type` | Types and Values |
| [E0242](./types.md#e0242) | `parse-skips-refinement` | Types and Values |
| [E0243](./forms.md#e0243) | `bind-on-no-control` | Forms |
| [E0244](./tiles.md#e0244) | `reserved-attribute` | `tile` |
| [E0245](./reducers.md#e0245) | `event-bind-out-of-scope` | `slot` and `reducer` |
| [E0246](./expressions.md#e0246) | `untyped-fold-init` | Names and Expressions |
| [E0247](./types.md#e0247) | `refused-literal` | Types and Values |
| [E0248](./types.md#e0248) | `invalid-union-tag` | Types and Values |
| [E0249](./types.md#e0249) | `refused-default` | Types and Values |
| [E0250](./effects.md#e0250) | `undecided-json` | `effect` and Capabilities |
| [E0251](./reducers.md#e0251) | `unknown-key` | `slot` and `reducer` |
| [E0252](./types.md#e0252) | `misplaced-stream` | Types and Values |
| [E0253](./style.md#e0253) | `theme-cycle` | Themes and Motion |
| [E0301](./effects.md#e0301) | `missing-capability` | `effect` and Capabilities |
| [E0302](./effects.md#e0302) | `unknown-capability` | `effect` and Capabilities |
| [E0303](./effects.md#e0303) | `invalid-cancel-target` | `effect` and Capabilities |
| [E0304](./reducers.md#e0304) | `derived-slot` | `slot` and `reducer` |
| [E0305](./expressions.md#e0305) | `fn-impurity` | Names and Expressions |
| [E0306](./effects.md#e0306) | `err-type-not-text` | `effect` and Capabilities |
| [E0307](./effects.md#e0307) | `err-type-not-http-error` | `effect` and Capabilities |
| [E0308](./effects.md#e0308) | `not-a-storage-write` | `effect` and Capabilities |
| [E0309](./effects.md#e0309) | `incomplete-request` | `effect` and Capabilities |
| [E0310](./effects.md#e0310) | `wrong-answer-type` | `effect` and Capabilities |
| [E0311](./effects.md#e0311) | `err-type-not-message` | `effect` and Capabilities |
| [E0401](./style.md#e0401) | `motion-unknown-property` | Themes and Motion |
| [E0402](./style.md#e0402) | `motion-invalid-timing` | Themes and Motion |
| [E0403](./style.md#e0403) | `motion-malformed` | Themes and Motion |
| [E0601](./reducers.md#e0601) | `duplicate-write` | `slot` and `reducer` |
| [E0602](./reducers.md#e0602) | `unassignable-member` | `slot` and `reducer` |
| [E0701](./tiles.md#e0701) | `a11y-button` | `tile` |
| [E0702](./tiles.md#e0702) | `a11y-image` | `tile` |
| [E0703](./tiles.md#e0703) | `a11y-link` | `tile` |
| [E0704](./style.md#e0704) | `unknown-icon` | Themes and Motion |
| [E0705](./tiles.md#e0705) | `a11y-label-for` | `tile` |
| [E0706](./tiles.md#e0706) | `a11y-control` | `tile` |
| [E0712](./tests.md#e0712) | `episode-mock-invalid` | `test` |
| [E0713](./tests.md#e0713) | `test-shape-invalid` | `test` |
| [E0714](./tests.md#e0714) | `test-section-unknown` | `test` |
| [E0715](./tests.md#e0715) | `for-all-no-generator` | `test` |
| [E0716](./tests.md#e0716) | `test-event-mismatch` | `test` |
| [E0717](./tests.md#e0717) | `test-expect-conflict` | `test` |
| [E0718](./tests.md#e0718) | `test-expects-nothing` | `test` |
| [E0801](./expressions.md#e0801) | `undef-method` | Names and Expressions |
| [E0802](./expressions.md#e0802) | `unimplemented-function` | Names and Expressions |
| [E0803](./types.md#e0803) | `unimplemented-refinement` | Types and Values |
| [E0804](./types.md#e0804) | `refinement-args-invalid` | Types and Values |
| [W0212](./reducers.md#w0212) | `ui-event-tile-mismatch` | `slot` and `reducer` |
| [W0213](./tiles.md#w0213) | `handler-on-inert-tile` | `tile` |
| [W0214](./expressions.md#w0214) | `fmt-placeholder-argument-mismatch` | Names and Expressions |
| [W0216](./forms.md#w0216) | `selection-beside-bind` | Forms |
| [W0217](./forms.md#w0217) | `name-beside-group` | Forms |
| [W0218](./routes.md#w0218) | `shadowed-sub-route` | Routes |
| [W0219](./expressions.md#w0219) | `unreachable-nested-arm` | Names and Expressions |
| [W0220](./types.md#w0220) | `unproven-type-match` | Types and Values |
| [W0221](./tests.md#w0221) | `test-verifies-nothing` | `test` |
| [W0222](./tiles.md#w0222) | `unread-prop` | `tile` |
| [W0223](./routes.md#w0223) | `unfilled-path-param` | Routes |
| [W0224](./style.md#w0224) | `unknown-style-token` | Themes and Motion |
| [W0225](./effects.md#w0225) | `manifest-outside-project` | `effect` and Capabilities |
| [W0226](./forms.md#w0226) | `required-radio-without-group` | Forms |
| [W0227](./style.md#w0227) | `transition-without-key` | Themes and Motion |
| [W0228](./style.md#w0228) | `icon-set-missing` | Themes and Motion |
| [W0229](./effects.md#w0229) | `unhandled-read-failure` | `effect` and Capabilities |
| [W0230](./effects.md#w0230) | `capability-without-provider` | `effect` and Capabilities |
| [W0231](./effects.md#w0231) | `unread-input-served` | `effect` and Capabilities |
| [W0232](./expressions.md#w0232) | `partial-match` | Names and Expressions |
| [W0233](./routes.md#w0233) | `unmatched-path` | Routes |
| [W0234](./tiles.md#w0234) | `unknown-prop-value` | `tile` |
| [W0235](./style.md#w0235) | `unknown-breakpoint` | Themes and Motion |
| [W0236](./effects.md#w0236) | `unchecked-answer` | `effect` and Capabilities |
| [W0237](./expressions.md#w0237) | `unknown-time-token` | Names and Expressions |
| [W0238](./tiles.md#w0238) | `unguarded-get` | `tile` |
| [W0239](./reducers.md#w0239) | `misleading-layout` | `slot` and `reducer` |
| [W0240](./forms.md#w0240) | `select-starts-blank` | Forms |
| [W0241](./effects.md#w0241) | `capital-in-header-name` | `effect` and Capabilities |
| [W0242](./reducers.md#w0242) | `answer-never-asked` | `slot` and `reducer` |
| [W0243](./style.md#w0243) | `themes-differ-in-tokens` | Themes and Motion |
| [W0244](./tiles.md#w0244) | `missing-file` | Tiles |
| [W0245](./effects.md#w0245) | `unregistered-provider` | `effect` and Capabilities |

<!-- codes:end -->

[`kumiki fix`](../tools/fix.md#codes) repairs some of them.
