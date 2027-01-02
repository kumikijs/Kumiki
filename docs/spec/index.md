# Kumiki Specification

This is the **normative specification** of the Kumiki language and runtime. When the implementation in `packages/` and this text disagree, this text wins, and the PR records which side gets fixed.

You do not have to read it end to end. [Language Core](./language.md) is the one document to read before writing Kumiki; the rest answer a question you already have. Tutorials and how-tos are not specification and live in the [guide](../guide/), and every feature has a runnable file in [examples](https://github.com/kumikijs/Kumiki/tree/main/packages/examples).

## Documents

| Document | Contents |
|---|---|
| [Language Core](./language.md) | the 7 layers (type / slot / effect / reducer / tile / fn / app) and expressions, statements, patterns |
| [Standard Library](./stdlib.md) | List / Map / Set / Option / Result / Time / domain types |
| [Routing](./routing.md) |patterns, parameters, `route.enter` / `route.leave`, redirects |
| [Style](./style.md) | Style, layout, and themes |
| [Forms](./forms.md) | Forms, `bind`, validation |
| [HTTP / Storage](./http.md) | HTTP / Storage effects and policies (latest / debounce / once …) |
| [Lifecycle](./lifecycle.md) | Lifecycle, capabilities, error boundaries, suspense |
| [Runtime](./runtime.md) | Runtime implementation guide (signal graph, mount, dispatch, dispose) |
| [AI Editing](./ai-edit.md) | AI editing API, edit ops, referential integrity |
| [Testing](./testing.md) | Testing strategy |
| [Error Codes](./errors.md) | Error code catalog (E0000..E08xx) |

## Indexes

Two cross-references into the documents above, written by hand. The docs build fails when the code table leaves out or misnames a code [Error Codes](./errors.md) documents.

::: details Layer × feature matrix — where each feature touches the 7 layers
A cell links to the section that specifies that intersection; `—` means the dimension has no layer-specific rules there.

<!-- matrix:start -->
| Feature | `type` | `slot` | `effect` | `reducer` | `tile` | `fn` | `app` |
|---|---|---|---|---|---|---|---|
| [Language Core](./language.md) | [§1.3](./language.md#_1-3-type-layer-type) | [§1.4](./language.md#_1-4-store-layer-slot) | [§1.5](./language.md#_1-5-side-effect-layer-effect) | [§1.6](./language.md#_1-6-reducer-layer-reducer) | [§1.7](./language.md#_1-7-view-layer-tile) | [§1.8](./language.md#_1-8-function-layer-fn) | [§1.12](./language.md#_1-12-application-entry-app) |
| [Standard Library](./stdlib.md) | [§2.1](./stdlib.md#_2-1-built-in-types) | — | [§2.6](./stdlib.md#_2-6-standard-effects) | — | [§2.3](./stdlib.md#_2-3-tile-primitive-elements) | [§2.2](./stdlib.md#_2-2-collection-methods) [§2.4](./stdlib.md#_2-4-built-in-functions) | [§2.5](./stdlib.md#_2-5-standard-capabilities) |
| [Routing](./routing.md) | — | [§3.2](./routing.md#_3-2-current-route-state) | [§3.3.2](./routing.md#_3-3-2-writing-it-as-an-effect) | [§3.4](./routing.md#_3-4-route-lifecycle) [§3.5](./routing.md#_3-5-guards) | [§3.3.1](./routing.md#_3-3-1-the-link-element-recommended) [§3.6](./routing.md#_3-6-nested-routes) | [§3.3.3](./routing.md#_3-3-3-dynamic-path-construction) | [§3.1](./routing.md#_3-1-declaring-routes) |
| [Style](./style.md) | — | — | — | — | [§4.3](./style.md#_4-3-token-references) [§4.4](./style.md#_4-4-layout) [§4.9](./style.md#_4-9-animation) | — | [§4.2.2](./style.md#_4-2-2-applying-it-to-an-app) [§4.6](./style.md#_4-6-dark-mode) |
| [Forms](./forms.md) | [§5.1.2](./forms.md#_5-1-2-handling-of-refinement) | [§5.1](./forms.md#_5-1-two-way-binding-of-individual-inputs) | — | [§5.4](./forms.md#_5-4-delivering-individual-input-events-to-a-reducer) | [§5.2](./forms.md#_5-2-form-elements) [§5.3](./forms.md#_5-3-common-props-for-input-elements) | [§5.6](./forms.md#_5-6-validation-strategy) | — |
| [HTTP / Storage](./http.md) | [§6.1.3](./http.md#_6-1-3-the-httpbody-type) [§6.1.4](./http.md#_6-1-4-the-decoder-type) | [§6.8](./http.md#_6-8-persistence-patterns) | [§6.1](./http.md#_6-1-http-common) [§6.7](./http.md#_6-7-storage-effects) | [§6.2](./http.md#_6-2-http-usage-examples) | — | — | [§6.1.1](./http.md#_6-1-1-capability) |
| [Lifecycle](./lifecycle.md) | — | [§7.9](./lifecycle.md#_7-9-state-on-hot-reload) | [§7.6](./lifecycle.md#_7-6-confirmation-dialogs) [§7.7](./lifecycle.md#_7-7-toasts) | [§7.1](./lifecycle.md#_7-1-list-of-lifecycle-events) | [§7.3](./lifecycle.md#_7-3-error-boundaries-per-tile) [§7.4](./lifecycle.md#_7-4-suspense-loading-display) | — | [§7.2](./lifecycle.md#_7-2-error-handling) [§7.5](./lifecycle.md#_7-5-404-and-error-pages) |
| [Testing](./testing.md) | — | [§8.2.2](./testing.md#_8-2-2-wildcards) | [§8.5](./testing.md#_8-5-effect-mock) | [§8.2](./testing.md#_8-2-reducer-tests) | [§8.4](./testing.md#_8-4-tile-snapshot-tests) | [§8.3](./testing.md#_8-3-property-tests) | [§8.6](./testing.md#_8-6-episode-replay) |
| [AI Editing](./ai-edit.md) | — | — | — | [§9.9](./ai-edit.md#_9-9-the-relationship-between-episode-and-op) | — | — | [§9.2](./ai-edit.md#_9-2-the-kumiki-cli) [§9.4](./ai-edit.md#_9-4-enforcing-referential-integrity) |
| [Runtime](./runtime.md) | — | [§10.3](./runtime.md#_10-3-signal-graph) | [§10.4](./runtime.md#_10-4-effect-dispatcher) | [§10.5](./runtime.md#_10-5-episode-loop) | [§10.3.4](./runtime.md#_10-3-4-invariants-of-dom-rendering) | — | [§10.6](./runtime.md#_10-6-ssr-edge-client-split) [§10.9](./runtime.md#_10-9-runtime-api-for-embedding) |
| [Errors](./errors.md) | [E02xx](./errors.md#e02xx-—-types) | [E01xx](./errors.md#e01xx-—-name-resolution) | [E03xx](./errors.md#e03xx-—-capabilities-and-purity) | [E06xx](./errors.md#e06xx-—-reducer-write-rules) | [E04xx](./errors.md#e04xx-—-motion) [E07xx](./errors.md#e07xx-—-opt-in-checks-a11y-strict-icons-testing-dsl-invariants) | [E03xx](./errors.md#e03xx-—-capabilities-and-purity) [E08xx](./errors.md#e08xx-—-runtime-hazards) | [E00xx](./errors.md#e00xx-—-structure) |
<!-- matrix:end -->

AI-editing ops (add / replace / remove / rename, [§9.3.1](./ai-edit.md#_9-3-1-op-kinds)) apply uniformly to definitions of every layer; the matrix row lists only the layer-specific sections.
:::

::: details Diagnostic codes — every code in Error Codes, by layer and feature
<!-- codes:start -->
| Code | Kind | Layer | Feature |
|---|---|---|---|
| [E0000](./errors.md#e0000-parse-error) | `parse-error` | all | core |
| [E0001](./errors.md#e0001-404-is-redirect-404-in-sub-routes-404-spelling-no-route) | `404-is-redirect` / `404-in-sub-routes` / `404-spelling` / `no-route` | app / tile | routing |
| [E0002](./errors.md#e0002-duplicate-timer-name) | `duplicate-timer-name` | app | lifecycle |
| [E0003](./errors.md#e0003-missing-app) | `missing-app` | app | core |
| [E0004](./errors.md#e0004-duplicate-app) | `duplicate-app` | app | core |
| [E0005](./errors.md#e0005-tile-cycle) | `tile-cycle` | tile | core |
| [E0006](./errors.md#e0006-fn-cycle) | `fn-cycle` | fn | core |
| [E0007](./errors.md#e0007-duplicate-definition) | `duplicate-definition` | all | core |
| [E0008](./errors.md#e0008-duplicate-clause-duplicate-key-duplicate-field-duplicate-param-duplicate-variant) | `duplicate-clause` / `duplicate-key` / `duplicate-field` / `duplicate-param` / `duplicate-variant` | all | core |
| [E0009](./errors.md#e0009-type-cycle) | `type-cycle` | type | core |
| [E0010](./errors.md#e0010-redirect-cycle) | `redirect-cycle` | app | routing |
| [E0102](./errors.md#e0102-undef-reducer) | `undef-reducer` | reducer | core |
| [E0103](./errors.md#e0103-undef-ref-undef-slot) | `undef-ref` / `undef-slot` | slot | core |
| [E0104](./errors.md#e0104-undef-effect-init-not-effect-call) | `undef-effect` / `init-not-effect-call` | effect | core |
| [E0106](./errors.md#e0106-undef-timer) | `undef-timer` | reducer | lifecycle |
| [E0105](./errors.md#e0105-undef-tile) | `undef-tile` | tile | core |
| [E0107](./errors.md#e0107-undef-motion) | `undef-motion` | tile | style |
| [E0108](./errors.md#e0108-undef-member) | `undef-member` | fn | stdlib |
| [E0110](./errors.md#e0110-unknown-token-group) | `unknown-token-group` | tile | style |
| [E0109](./errors.md#e0109-test-wildcard-misuse) | `test-wildcard-misuse` | reducer | testing |
| [E0111](./errors.md#e0111-orphan-sub-routes) | `orphan-sub-routes` | tile | routing |
| [E0112](./errors.md#e0112-duplicate-sub-route) | `duplicate-sub-route` | tile | routing |
| [E0113](./errors.md#e0113-sub-routes-without-outlet) | `sub-routes-without-outlet` | tile | routing |
| [E0114](./errors.md#e0114-sub-routes-without-wildcard-parent) | `sub-routes-without-wildcard-parent` | tile | routing |
| [E0115](./errors.md#e0115-reserved-slot-name) | `reserved-slot-name` | slot | core |
| [E0116](./errors.md#e0116-undef-call-undef-variant-undef-qualifier) | `undef-call` / `undef-variant` / `undef-qualifier` | fn | core |
| [E0117](./errors.md#e0117-undef-type) | `undef-type` | type | core |
| [E0241](./errors.md#e0241-tuple-as-type) | `tuple-as-type` | effect | http |
| [E0118](./errors.md#e0118-undef-theme) | `undef-theme` | app | style |
| [E0119](./errors.md#e0119-route-bind-out-of-scope) | `route-bind-out-of-scope` | reducer | routing |
| [E0120](./errors.md#e0120-route-in-app-init) | `route-in-app-init` | app | routing |
| [E0121](./errors.md#e0121-reserved-bind-name) | `reserved-bind-name` | reducer | core |
| [E0122](./errors.md#e0122-duplicate-pattern-bind) | `duplicate-pattern-bind` | reducer | core |
| [E0123](./errors.md#e0123-duplicate-effect-bind) | `duplicate-effect-bind` | reducer | core |
| [E0124](./errors.md#e0124-type-constructor-qualifier) | `type-constructor-qualifier` | type | core |
| [E0125](./errors.md#e0125-redirect-unbound-param-redirect-off-origin) | `redirect-unbound-param` / `redirect-off-origin` | app | routing |
| [E0127](./errors.md#e0127-fn-as-value) | `fn-as-value` | all | core |
| [E0128](./errors.md#e0128-value-as-child) | `value-as-child` | tile | core |
| [E0129](./errors.md#e0129-unrendered-arg) | `unrendered-arg` | tile | core |
| [E0130](./errors.md#e0130-capitalised-bind) | `capitalised-bind` | all | core |
| [E0201](./errors.md#e0201-type-mismatch) | `type-mismatch` | type | core |
| [E0202](./errors.md#e0202-emit-arg-type-mismatch) | `emit-arg-type-mismatch` | reducer | core |
| [E0204](./errors.md#e0204-effect-id-misuse) | `effect-id-misuse` | effect | http |
| [E0205](./errors.md#e0205-bind-on-file-input) | `bind-on-file-input` | tile | forms |
| [E0206](./errors.md#e0206-file-only-prop) | `file-only-prop` | tile | forms |
| [E0207](./errors.md#e0207-pat-arity-mismatch) | `pat-arity-mismatch` | type | core |
| [E0208](./errors.md#e0208-pat-type-mismatch) | `pat-type-mismatch` | type | core |
| [E0209](./errors.md#e0209-pat-unknown-variant) | `pat-unknown-variant` | type | core |
| [E0210](./errors.md#e0210-type-arity-mismatch) | `type-arity-mismatch` | type | core |
| [E0211](./errors.md#e0211-undef-tile-in-selector) | `undef-tile-in-selector` | reducer | core |
| [E0212](./errors.md#e0212-selector-id-mismatch-opt-in-via-strict-selector-id) | `selector-id-mismatch` | reducer | core |
| [W0212](./errors.md#w0212-ui-event-tile-mismatch-warning) | `ui-event-tile-mismatch` | reducer | core |
| [E0213](./errors.md#e0213-call-arity-mismatch) | `call-arity-mismatch` | fn | core |
| [E0214](./errors.md#e0214-missing-record-field) | `missing-record-field` | type | core |
| [E0215](./errors.md#e0215-unknown-record-field) | `unknown-record-field` | type | core |
| [E0216](./errors.md#e0216-unknown-variant) | `unknown-variant` | type | core |
| [E0217](./errors.md#e0217-int-literal-precision) | `int-literal-precision` | type | core |
| [E0218](./errors.md#e0218-for-over-non-list) | `for-over-non-list` | type | core |
| [E0219](./errors.md#e0219-bind-strict-prop) | `bind-strict-prop` | tile | forms |
| [E0220](./errors.md#e0220-boundary-fallback-input) | `boundary-fallback-input` | tile | lifecycle |
| [E0225](./errors.md#e0225-radio-bind-without-value) | `radio-bind-without-value` | tile | forms |
| [E0226](./errors.md#e0226-input-bind-type) | `input-bind-type` | tile | forms |
| [E0227](./errors.md#e0227-non-exhaustive-match) | `non-exhaustive-match` | type | core |
| [E0228](./errors.md#e0228-undef-route-pattern) | `undef-route-pattern` | reducer | routing |
| [E0229](./errors.md#e0229-bind-target-not-slot) | `bind-target-not-slot` | tile | forms |
| [E0230](./errors.md#e0230-error-field-not-path) | `error-field-not-path` | tile | forms |
| [E0231](./errors.md#e0231-reserved-type-name) | `reserved-type-name` | type | core |
| [E0232](./errors.md#e0232-index-into-set) | `index-into-set` | all | core |
| [E0233](./errors.md#e0233-policy-key-type) | `policy-key-type` | effect | http |
| [E0234](./errors.md#e0234-reserved-effect-name) | `reserved-effect-name` | effect | stdlib |
| [E0235](./errors.md#e0235-null-value) | `null-value` | all | core |
| [E0236](./errors.md#e0236-tile-as-content) | `tile-as-content` | tile | core |
| [E0237](./errors.md#e0237-tile-depth) | `tile-depth` | tile | core |
| [E0238](./errors.md#e0238-unindexable-read) | `unindexable-read` | all | core |
| [E0239](./errors.md#e0239-negative-theme-length) | `negative-theme-length` | app | style |
| [E0240](./errors.md#e0240-reserved-field-name) | `reserved-field-name` | all | core |
| [E0242](./errors.md#e0242-parse-skips-refinement) | `parse-skips-refinement` | all | stdlib |
| [E0243](./errors.md#e0243-bind-on-no-control) | `bind-on-no-control` | tile | forms |
| [E0244](./errors.md#e0244-reserved-attribute) | `reserved-attribute` | tile | stdlib |
| [E0245](./errors.md#e0245-event-bind-out-of-scope) | `event-bind-out-of-scope` | reducer | core |
| [E0246](./errors.md#e0246-untyped-fold-init) | `untyped-fold-init` | all | stdlib |
| [E0247](./errors.md#e0247-refused-literal) | `refused-literal` | reducer | forms |
| [E0248](./errors.md#e0248-invalid-union-tag) | `invalid-union-tag` | type | core |
| [E0249](./errors.md#e0249-refused-default) | `refused-default` | type | core |
| [E0250](./errors.md#e0250-undecided-json) | `undecided-json` | effect | http |
| [W0213](./errors.md#w0213-handler-on-inert-tile-warning) | `handler-on-inert-tile` | tile | core |
| [W0214](./errors.md#w0214-fmt-placeholder-argument-mismatch-warning) | `fmt-placeholder-argument-mismatch` | all | stdlib |
| [W0216](./errors.md#w0216-selection-beside-bind-warning) | `selection-beside-bind` | tile | forms |
| [W0217](./errors.md#w0217-name-beside-group-warning) | `name-beside-group` | tile | forms |
| [W0218](./errors.md#w0218-shadowed-sub-route-warning) | `shadowed-sub-route` | tile | routing |
| [W0219](./errors.md#w0219-unreachable-nested-arm-warning) | `unreachable-nested-arm` | type | core |
| [W0232](./errors.md#w0232-partial-match-warning) | `partial-match` | type | core |
| [W0220](./errors.md#w0220-unproven-type-match-warning) | `unproven-type-match` | all | core |
| [W0221](./errors.md#w0221-test-verifies-nothing-warning) | `test-verifies-nothing` | effect | testing |
| [W0222](./errors.md#w0222-unread-prop-warning) | `unread-prop` | tile | stdlib |
| [W0223](./errors.md#w0223-unfilled-path-param-warning) | `unfilled-path-param` | reducer / tile / effect | routing |
| [W0233](./errors.md#w0233-unmatched-path-warning) | `unmatched-path` | reducer / tile / effect / app | routing |
| [W0234](./errors.md#w0234-unknown-prop-value-warning) | `unknown-prop-value` | tile | stdlib |
| [W0235](./errors.md#w0235-unknown-breakpoint-warning) | `unknown-breakpoint` | tile | style |
| [W0236](./errors.md#w0236-unchecked-answer-warning) | `unchecked-answer` | effect | http |
| [W0237](./errors.md#w0237-unknown-time-token-warning) | `unknown-time-token` | fn / tile / reducer | stdlib |
| [W0238](./errors.md#w0238-unguarded-get-warning) | `unguarded-get` | tile / fn | stdlib |
| [W0224](./errors.md#w0224-unknown-style-token-warning) | `unknown-style-token` | tile | style |
| [W0226](./errors.md#w0226-required-radio-without-group-warning) | `required-radio-without-group` | tile | forms |
| [E0301](./errors.md#e0301-missing-capability) | `missing-capability` | effect | stdlib |
| [E0302](./errors.md#e0302-unknown-capability) | `unknown-capability` | app | stdlib |
| [W0225](./errors.md#w0225-manifest-outside-project-warning) | `manifest-outside-project` | app | stdlib |
| [E0303](./errors.md#e0303-invalid-cancel-target) | `invalid-cancel-target` | effect | http |
| [E0304](./errors.md#e0304-derived-slot) | `derived-slot` | slot | core |
| [E0305](./errors.md#e0305-fn-impurity) | `fn-impurity` | fn | core |
| [E0306](./errors.md#e0306-err-type-not-text) | `err-type-not-text` | effect | http |
| [E0307](./errors.md#e0307-err-type-not-http-error) | `err-type-not-http-error` | effect | http |
| [E0308](./errors.md#e0308-not-a-storage-write) | `not-a-storage-write` | effect | http |
| [E0309](./errors.md#e0309-incomplete-request) | `incomplete-request` | effect | http |
| [E0310](./errors.md#e0310-wrong-answer-type) | `wrong-answer-type` | effect | http |
| [E0311](./errors.md#e0311-err-type-not-message) | `err-type-not-message` | effect | stdlib |
| [W0230](./errors.md#w0230-capability-without-provider-warning) | `capability-without-provider` | effect | stdlib |
| [W0231](./errors.md#w0231-unread-input-served-warning) | `unread-input-served` | effect | stdlib |
| [E0401](./errors.md#e0401-motion-unknown-property) | `motion-unknown-property` | tile | style |
| [E0402](./errors.md#e0402-motion-invalid-timing) | `motion-invalid-timing` | tile | style |
| [E0403](./errors.md#e0403-motion-malformed) | `motion-malformed` | tile | style |
| [W0227](./errors.md#w0227-transition-without-key-warning) | `transition-without-key` | tile | style |
| [W0228](./errors.md#w0228-icon-set-missing-warning) | `icon-set-missing` | tile | style |
| [W0229](./errors.md#w0229-unhandled-read-failure-warning) | `unhandled-read-failure` | effect, reducer | http |
| [E0601](./errors.md#e0601-duplicate-write) | `duplicate-write` | reducer | core |
| [E0602](./errors.md#e0602-unassignable-member) | `unassignable-member` | reducer / tile | core |
| [E0701](./errors.md#e0701-a11y-button) | `a11y-button` | tile | lifecycle |
| [E0702](./errors.md#e0702-a11y-image) | `a11y-image` | tile | lifecycle |
| [E0703](./errors.md#e0703-a11y-link) | `a11y-link` | tile | lifecycle |
| [E0704](./errors.md#e0704-unknown-icon) | `unknown-icon` | tile | style |
| [E0705](./errors.md#e0705-a11y-label-for) | `a11y-label-for` | tile | lifecycle |
| [E0706](./errors.md#e0706-a11y-control) | `a11y-control` | tile | lifecycle |
| [E0712](./errors.md#e0712-episode-mock-invalid) | `episode-mock-invalid` | effect | testing |
| [E0713](./errors.md#e0713-test-shape-invalid) | `test-shape-invalid` | effect | testing |
| [E0714](./errors.md#e0714-test-section-unknown) | `test-section-unknown` | effect | testing |
| [E0715](./errors.md#e0715-for-all-no-generator) | `for-all-no-generator` | effect | testing |
| [E0716](./errors.md#e0716-test-event-mismatch) | `test-event-mismatch` | effect | testing |
| [E0717](./errors.md#e0717-test-expect-conflict) | `test-expect-conflict` | effect | testing |
| [E0718](./errors.md#e0718-test-expects-nothing) | `test-expects-nothing` | effect | testing |
| [E0801](./errors.md#e0801-unimplemented-method) | `unimplemented-method` | fn | stdlib |
| [E0802](./errors.md#e0802-unimplemented-function) | `unimplemented-function` | fn | stdlib |
| [E0803](./errors.md#e0803-unimplemented-refinement) | `unimplemented-refinement` | type | core |
| [E0804](./errors.md#e0804-refinement-args-invalid) | `refinement-args-invalid` | type | core |
<!-- codes:end -->
:::
