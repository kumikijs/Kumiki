# Kumiki Specification

This is the **normative specification** of the Kumiki language and runtime. When the implementation in `packages/` and this text disagree, this text wins, and the PR records which side gets fixed.

You do not have to read it end to end. [Language Core](./language.md) is the one document to read before writing Kumiki; the rest answer a question you already have. Tutorials and how-tos are not specification and live in the [guide](../guide/what-is-kumiki.md), and every feature has a runnable file in [examples](https://github.com/kumikijs/Kumiki/tree/main/packages/examples).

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

Three cross-references into the documents above, written by hand. The docs build fails when the code table leaves out or misnames a code [Error Codes](./errors.md) documents, and when the examples table does not list exactly the `.kumiki` files in `packages/examples/features/`.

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
| [W0220](./errors.md#w0220-unproven-type-match-warning) | `unproven-type-match` | all | core |
| [W0221](./errors.md#w0221-test-verifies-nothing-warning) | `test-verifies-nothing` | effect | testing |
| [W0222](./errors.md#w0222-unread-prop-warning) | `unread-prop` | tile | stdlib |
| [W0223](./errors.md#w0223-unfilled-path-param-warning) | `unfilled-path-param` | reducer / tile / effect | routing |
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

::: details Feature examples — one runnable file per matrix cell
Layers name the definitions the example centers on, and list `app` only when the example is about something the app declares (its `routes`, `caps`, `init` or theme, or an `http`, `indexed-db`, `meta` or `analytics` clause) or about what `app.error` is told; Spec links the section it demonstrates.

<!-- examples:start -->
| Example | Layers | Feature | Spec |
|---|---|---|---|
| `01-slot-and-reducer.kumiki` | slot, reducer | core | [§1.4](./language.md#_1-4-store-layer-slot) [§1.6](./language.md#_1-6-reducer-layer-reducer) |
| `02-nominal-type.kumiki` | type | core | [§1.3](./language.md#_1-3-type-layer-type) |
| `03-union-and-match.kumiki` | type | core | [§1.3](./language.md#_1-3-type-layer-type) |
| `04-record-and-copy.kumiki` | type | core | [§1.3](./language.md#_1-3-type-layer-type) |
| `05-pure-fn.kumiki` | fn | core | [§1.8](./language.md#_1-8-function-layer-fn) |
| `06-if-expression.kumiki` | fn | core | [§1.9](./language.md#_1-9-expression-language) |
| `07-list.kumiki` | fn | stdlib | [§2.2.3](./stdlib.md#_2-2-3-list-t) |
| `08-map.kumiki` | fn | stdlib | [§2.2.1](./stdlib.md#_2-2-1-map-k-v) |
| `09-set.kumiki` | fn | stdlib | [§2.2.2](./stdlib.md#_2-2-2-set-t) |
| `10-option.kumiki` | fn | stdlib | [§2.2.4](./stdlib.md#_2-2-4-option-t) |
| `11-time-and-duration.kumiki` | fn | stdlib | [§2.2.8](./stdlib.md#_2-2-8-time) |
| `12-layout.kumiki` | tile | style | [§4.4](./style.md#_4-4-layout) |
| `13-text-input-bind.kumiki` | slot, tile | forms | [§5.1](./forms.md#_5-1-two-way-binding-of-individual-inputs) |
| `14-select.kumiki` | tile | forms | [§5.5.1](./forms.md#_5-5-1-select) |
| `15-checkbox.kumiki` | tile | forms | [§5.3.1](./forms.md#_5-3-1-by-input-type) |
| `16-conditional-ui.kumiki` | tile | core | [§1.7](./language.md#_1-7-view-layer-tile) |
| `17-theme.kumiki` | app | style | [§4.2](./style.md#_4-2-design-tokens) |
| `18-routing.kumiki` | app, tile | routing | [§3.1](./routing.md#_3-1-declaring-routes) |
| `19-effect-http.kumiki` | effect | http | [§6.2](./http.md#_6-2-http-usage-examples) |
| `20-effect-storage.kumiki` | effect | http | [§6.7](./http.md#_6-7-storage-effects) |
| `21-timer.kumiki` | reducer | lifecycle | [§7.1.5](./lifecycle.md#_7-1-5-timer) |
| `22-result.kumiki` | type | stdlib | [§2.2.5](./stdlib.md#_2-2-5-result-t-e) |
| `23-lifecycle-route-enter.kumiki` | reducer | routing | [§3.4](./routing.md#_3-4-route-lifecycle) |
| `24-fold.kumiki` | fn | stdlib | [§2.2.3](./stdlib.md#_2-2-3-list-t) |
| `25-stop-timer.kumiki` | effect, reducer | lifecycle | [§7.1.5](./lifecycle.md#_7-1-5-timer) |
| `26-overlay.kumiki` | tile | stdlib | [§2.3.7](./stdlib.md#_2-3-7-overlays) |
| `27-custom-capability.kumiki` | app, effect | stdlib | [§2.5](./stdlib.md#_2-5-standard-capabilities) |
| `28-tests.kumiki` | reducer | testing | [§8.1](./testing.md#_8-1-the-test-definition-layer) |
| `29-token-refs.kumiki` | tile, app | style | [§4.3](./style.md#_4-3-token-references) |
| `30-motion.kumiki` | tile | style | [§4.9](./style.md#_4-9-animation) |
| `31-argless-methods.kumiki` | fn | stdlib | [§2.2](./stdlib.md#_2-2-collection-methods) |
| `32-panic-boundary.kumiki` | tile, app | lifecycle | [§7.3](./lifecycle.md#_7-3-error-boundaries-per-tile) |
| `33-field-vs-method.kumiki` | fn, type | stdlib | [§2.2](./stdlib.md#_2-2-collection-methods) |
| `34-builtin-tiles.kumiki` | tile | stdlib | [§2.3](./stdlib.md#_2-3-tile-primitive-elements) |
| `35-match-and-args.kumiki` | tile, type | core | [§1.9](./language.md#_1-9-expression-language) |
| `36-effect-indexed-db.kumiki` | effect | http | [§6.7.4](./http.md#_6-7-4-sessionstorage-indexeddb) |
| `37-lifecycle-events.kumiki` | reducer | lifecycle | [§7.1](./lifecycle.md#_7-1-list-of-lifecycle-events) |
| `38-confirm-leave-guard.kumiki` | reducer | routing | [§3.5.2](./routing.md#_3-5-2-leave-guard) |
| `39-effect-session.kumiki` | effect | http | [§6.7.4](./http.md#_6-7-4-sessionstorage-indexeddb) |
| `40-nested-routes.kumiki` | app, tile | routing | [§3.6](./routing.md#_3-6-nested-routes) |
| `41-link-prefetch.kumiki` | tile | routing | [§3.8](./routing.md#_3-8-prefetch) |
| `42-scroll-restoration.kumiki` | app | routing | [§3.9](./routing.md#_3-9-scroll-restoration) |
| `43-file-upload-preview.kumiki` | tile | forms | [§5.10](./forms.md#_5-10-file-upload) |
| `44-episode-test.kumiki` | effect | testing | [§8.6](./testing.md#_8-6-episode-replay) |
| `45-ui-key-hover-tuple.kumiki` | reducer, tile | core | [§1.6](./language.md#_1-6-reducer-layer-reducer) |
| `46-stdlib-paren-methods.kumiki` | fn | stdlib | [§2.2](./stdlib.md#_2-2-collection-methods) |
| `47-icon-set.kumiki` | tile | style | [§4.8](./style.md#_4-8-icons) |
| `48-effect-cancel.kumiki` | effect | http | [§6.4](./http.md#_6-4-cancellation) |
| `49-ui-focus-blur.kumiki` | reducer, tile | core | [§1.6](./language.md#_1-6-reducer-layer-reducer) |
| `50-match-pattern-integrity.kumiki` | type | core | [§1.9](./language.md#_1-9-expression-language) |
| `51-selector-id.kumiki` | reducer | core | [§1.6.2](./language.md#_1-6-2-selectors) |
| `52-selector-id-arg.kumiki` | reducer | core | [§1.6.2](./language.md#_1-6-2-selectors) |
| `53-keyed-list-identity.kumiki` | tile | core | [§10.3.10](./runtime.md#_10-3-10-stable-tile-identity) |
| `54-select-preserves-state.kumiki` | tile | core | [§10.3.11](./runtime.md#_10-3-11-identity-preserving-reconciliation-190) |
| `55-video-preserves-currenttime.kumiki` | tile | core | [§10.3.11](./runtime.md#_10-3-11-identity-preserving-reconciliation-190) |
| `56-details-preserves-open.kumiki` | tile | core | [§10.3.11](./runtime.md#_10-3-11-identity-preserving-reconciliation-190) |
| `57-editable-preserves-focus.kumiki` | tile | core | [§10.3.11](./runtime.md#_10-3-11-identity-preserving-reconciliation-190) |
| `58-conditional-beside-a-field.kumiki` | slot, reducer, tile | core | [§10.3.10](./runtime.md#_10-3-10-stable-tile-identity) |
| `59-overlay-keyed-layers.kumiki` | tile | core | [§10.3.10](./runtime.md#_10-3-10-stable-tile-identity) |
| `60-empty-state-keyed-list.kumiki` | tile | core | [§10.3.10](./runtime.md#_10-3-10-stable-tile-identity) |
| `61-reserved-identifier-names.kumiki` | fn, reducer | core | [§1.2](./language.md#_1-2-lexical) |
| `62-conditional-inline-tile-handlers.kumiki` | tile, reducer | core | [§10.3.13](./runtime.md#_10-3-13-data-prop-equality) |
| `63-reducer-batch-atomicity.kumiki` | slot, reducer | core | [§10.3.3](./runtime.md#_10-3-3-batching) |
| `64-init-slot-argument.kumiki` | app, effect | core | [§1.12](./language.md#_1-12-application-entry-app) |
| `65-prefers-dark.kumiki` | app, reducer | style | [§4.6.1](./style.md#_4-6-1-following-os-settings) |
| `66-value-types.kumiki` | type, slot, fn | core | [§1.9.4](./language.md#_1-9-4-operator-types) |
| `67-self-reference.kumiki` | type, slot, tile, fn | core | [§1.3.6](./language.md#_1-3-6-invariants) |
| `68-name-uniqueness.kumiki` | type, slot, fn | core | [§1.3.1](./language.md#_1-3-1-syntax) |
| `69-builtin-effect-capabilities.kumiki` | reducer, effect, app | stdlib | [§2.6](./stdlib.md#_2-6-standard-effects) |
| `70-spec-grammar.kumiki` | type, slot, fn, reducer | core | [§1.2](./language.md#_1-2-lexical) |
| `71-button-type.kumiki` | slot, reducer, tile | forms | [§5.2.2](./forms.md#_5-2-2-submit-behavior) |
| `72-time-format.kumiki` | slot, fn, tile | stdlib | [§2.2.8](./stdlib.md#_2-2-8-time) |
| `73-effect-policy-queue.kumiki` | slot, effect, reducer | lifecycle | [§10.4.3](./runtime.md#_10-4-3-policy-handling) |
| `74-common-tile-props.kumiki` | slot, reducer, tile | style | [§2.3.10](./stdlib.md#_2-3-10-common-specification-of-props) |
| `75-paren-less-stdlib-constants.kumiki` | slot, effect, reducer | http | [§6.1.4](./http.md#_6-1-4-the-decoder-type) |
| `76-conditional-adds-a-universal-handler.kumiki` | slot, reducer, tile | core | [§10.3.11](./runtime.md#_10-3-11-identity-preserving-reconciliation-190) |
| `77-int-float-math.kumiki` | slot, reducer, tile | stdlib | [§2.2.7](./stdlib.md#_2-2-7-int-float) |
| `78-editable-input-selector.kumiki` | slot, reducer, tile | core | [§W0212](./errors.md#w0212-ui-event-tile-mismatch-warning) |
| `79-option-get-assignment.kumiki` | slot, reducer, tile | core | [§1.6.3](./language.md#_1-6-3-lvalue-semantics) |
| `80-route-in-tests.kumiki` | slot, effect, reducer, tile | testing | [§8.2.5](./testing.md#_8-2-5-the-route-slot) |
| `81-http-config-from-slots.kumiki` | slot, effect, reducer, tile, app | http | [§6.3.1](./http.md#_6-3-1-injecting-global-headers) |
| `82-handler-on-a-user-tile.kumiki` | slot, reducer, tile | core | [§1.7.3](./language.md#_1-7-3-event-handler-props) |
| `83-let-shadowing.kumiki` | slot, reducer, fn, tile | core | [§1.6.7](./language.md#_1-6-7-scoping-and-shadowing) |
| `84-off-origin-link.kumiki` | app, tile | routing | [§3.3.1](./routing.md#_3-3-1-the-link-element-recommended) |
| `85-capitalised-reducer-handler.kumiki` | slot, reducer, tile | core | [§1.7.3](./language.md#_1-7-3-event-handler-props) |
| `86-container-selector-through-reference.kumiki` | slot, reducer, tile | core | [§1.6.2](./language.md#_1-6-2-selectors) |
| `87-replayed-environment-read.kumiki` | slot, reducer, tile | core | [§10.5.1](./runtime.md#_10-5-1-structure-of-an-episode) |
| `88-string-formatting.kumiki` | slot, reducer, tile | stdlib | [§2.4.5](./stdlib.md#_2-4-5-string-formatting) |
| `89-qualified-show.kumiki` | type, slot, reducer, tile | stdlib | [§2.4.3](./stdlib.md#_2-4-3-type-conversion) |
| `90-refinement-validation.kumiki` | type, slot, reducer | forms | [§5.6](./forms.md#_5-6-validation-strategy) |
| `91-conjoined-refinements.kumiki` | type, slot, reducer, tile | core | [§1.3.1](./language.md#_1-3-1-syntax) |
| `92-outlet-error-boundary.kumiki` | slot, reducer, tile, app | lifecycle | [§7.3](./lifecycle.md#_7-3-error-boundaries-per-tile) |
| `93-panic-info.kumiki` | slot, reducer, tile, app | lifecycle | [§7.2.3](./lifecycle.md#_7-2-3-the-app-error-reducer) |
| `94-editable-key-focus-blur-selectors.kumiki` | slot, reducer, tile | core | [§W0212](./errors.md#w0212-ui-event-tile-mismatch-warning) |
| `95-disabled-controls-refuse-a-step.kumiki` | slot, reducer, tile | testing | [§8.10](./testing.md#_8-10-the-three-layers-of-tooling-verification) |
| `96-shortcut-named-fields.kumiki` | type, slot, reducer, tile | core | [§1.6.3](./language.md#_1-6-3-lvalue-semantics) |
| `97-get-or-two-readings.kumiki` | slot, reducer, tile | core | [§2.2.1](./stdlib.md#_2-2-1-map-k-v) |
| `98-receiver-decided-results.kumiki` | slot, reducer, tile | core | [§2.2](./stdlib.md#_2-2-collection-methods) |
| `99-route-into-a-slot.kumiki` | slot, fn, reducer, tile | routing | [§E0304](./errors.md#e0304-derived-slot) |
| `100-option-filter.kumiki` | slot, reducer, tile | stdlib | [§2.2.4](./stdlib.md#_2-2-4-option-t) |
| `101-list-index-write.kumiki` | type, slot, reducer, tile | core | [§1.6.3](./language.md#_1-6-3-lvalue-semantics) |
| `102-non-text-keys.kumiki` | type, slot, reducer, tile | stdlib | [§2.2.2](./stdlib.md#_2-2-2-set-t) |
| `103-generic-alias-refinement.kumiki` | type, slot, reducer, tile | core | [§1.3.1](./language.md#_1-3-1-syntax) |
| `104-nested-refinements.kumiki` | type, slot, reducer, tile | core | [§1.3.3](./language.md#_1-3-3-registered-refinement-predicates) |
| `105-refused-bind.kumiki` | slot, reducer, tile | forms | [§5.1.2](./forms.md#_5-1-2-handling-of-refinement) |
| `106-route-target-list.kumiki` | slot, reducer, tile, app | routing | [§3.1.5](./routing.md#_3-1-5-what-a-route-target-renders) |
| `107-builtin-content-is-positional.kumiki` | slot, reducer, tile | core | [§1.7.1](./language.md#_1-7-1-syntax) |
| `108-call-site-handler-joins-lifted.kumiki` | slot, reducer, tile | core | [§1.7.3](./language.md#_1-7-3-event-handler-props) |
| `109-control-key-focus-blur-selectors.kumiki` | slot, reducer, tile | core | [§W0212](./errors.md#w0212-ui-event-tile-mismatch-warning) |
| `110-parse-by-base.kumiki` | type, slot, reducer, tile | stdlib | [§2.4.3](./stdlib.md#_2-4-3-type-conversion) |
| `111-applied-type-qualifier.kumiki` | type, slot, reducer, tile | stdlib | [§E0124](./errors.md#e0124-type-constructor-qualifier) |
| `112-fragment-result-types.kumiki` | type, slot, reducer, tile | stdlib | [§1.8.6](./language.md#_1-8-6-partial-application-and-higher-order-functions) [§2.2.3](./stdlib.md#_2-2-3-list-t) |
| `113-match-value-type.kumiki` | type, slot, reducer, fn, tile | core | [§1.9](./language.md#_1-9-expression-language) |
| `114-unit-value.kumiki` | slot, reducer, fn, tile | stdlib | [§2.1](./stdlib.md#_2-1-built-in-types) |
| `115-fn-name-fragment.kumiki` | slot, reducer, fn, tile | core | [§1.8.6](./language.md#_1-8-6-partial-application-and-higher-order-functions) |
| `116-emit-id-after-key-write.kumiki` | slot, effect, reducer, tile | http | [§6.4](./http.md#_6-4-cancellation) |
| `117-option-or.kumiki` | type, slot, reducer, tile, fn | stdlib | [§2.2.4](./stdlib.md#_2-2-4-option-t) [§2.2.5](./stdlib.md#_2-2-5-result-t-e) |
| `118-slice-to-the-end.kumiki` | slot, reducer, tile | stdlib | [§2.2.3](./stdlib.md#_2-2-3-list-t) [§2.2.6](./stdlib.md#_2-2-6-text) |
| `119-effect-payload-bind-types.kumiki` | type, slot, effect, reducer, tile | core | [§1.6.5](./language.md#_1-6-5-positional-binding) |
| `120-http-config-value-types.kumiki` | slot, effect, reducer, tile, app | http | [§6.3.1](./http.md#_6-3-1-injecting-global-headers) |
| `121-boundary-fallback-input.kumiki` | type, slot, reducer, tile | lifecycle | [§7.3](./lifecycle.md#_7-3-error-boundaries-per-tile) |
| `122-value-equality.kumiki` | type, slot, reducer, tile | core | [§1.9.4](./language.md#_1-9-4-operator-types) |
| `123-one-key-per-value.kumiki` | type, slot, reducer, tile | stdlib | [§2.2.1](./stdlib.md#_2-2-1-map-k-v) |
| `124-set-literal.kumiki` | type, slot, reducer, tile, fn | stdlib | [§2.2.2](./stdlib.md#_2-2-2-set-t) |
| `125-join-writes-text.kumiki` | type, slot, reducer, tile | stdlib | [§2.2.3](./stdlib.md#_2-2-3-list-t) |
| `126-overlay-lets-the-pointer-through.kumiki` | slot, reducer, tile | stdlib | [§4.4.3](./style.md#_4-4-3-stack) |
| `127-http-query-string.kumiki` | type, slot, effect, reducer, tile | http | [§6.1.2](./http.md#_6-1-2-standard-effect) |
| `128-http-body-variants.kumiki` | slot, effect, reducer, tile | http | [§6.1.3](./http.md#_6-1-3-the-httpbody-type) |
| `129-http-decode-failure.kumiki` | type, slot, effect, reducer, tile | http | [§6.5](./http.md#_6-5-retry) |
| `130-storage-remove-clear.kumiki` | slot, effect, reducer, tile | http | [§6.7.2](./http.md#_6-7-2-the-declarations-localstorage) |
| `131-a-types-member-is-a-call.kumiki` | type, slot, reducer, tile | stdlib | [§E0116](./errors.md#e0116-undef-call-undef-variant-undef-qualifier) |
| `132-toggle-bind.kumiki` | type, slot, reducer, tile | forms | [§5.1.1](./forms.md#_5-1-1-elements-that-support-bind) |
| `133-typed-input-bind.kumiki` | type, slot, reducer, tile | forms | [§5.1.1](./forms.md#_5-1-1-elements-that-support-bind) |
| `134-record-field-bind.kumiki` | type, slot, tile | forms | [§5.6](./forms.md#_5-6-validation-strategy) |
| `135-form-submit-gate.kumiki` | slot, reducer, tile | forms | [§5.2.2](./forms.md#_5-2-2-submit-behavior) |
| `136-submit-button-click.kumiki` | slot, reducer, tile | forms | [§5.2.2](./forms.md#_5-2-2-submit-behavior) |
| `137-match-a-variants-payload.kumiki` | type, slot, reducer, tile, fn | core | [§1.9](./language.md#_1-9-expression-language) [§E0130](./errors.md#e0130-capitalised-bind) |
| `138-a-result-carries-its-input.kumiki` | type, slot, effect, reducer, tile, fn | core | [§1.6.5](./language.md#_1-6-5-positional-binding) |
| `139-get-unwrap-with-parentheses.kumiki` | slot, reducer, tile | stdlib | [§2.2.4](./stdlib.md#_2-2-4-option-t) |
| `140-is-empty-both-spellings.kumiki` | slot, reducer, tile | stdlib | [§2.2.1](./stdlib.md#_2-2-1-map-k-v) |
| `141-el-kebab-prop.kumiki` | type, slot, reducer, tile | core | [§1.6.5](./language.md#_1-6-5-positional-binding) |
| `142-tile-body-own-scope.kumiki` | type, slot, reducer, tile | core | [§1.7.2](./language.md#_1-7-2-invariants) inv. 1 |
| `143-fn-positional-arguments.kumiki` | slot, reducer, fn, tile | core | [§1.6.5](./language.md#_1-6-5-positional-binding) |
| `144-builtin-effect-input.kumiki` | slot, reducer, tile | stdlib | [§2.6](./stdlib.md#_2-6-standard-effects) |
| `145-receiver-members.kumiki` | slot, reducer, tile | stdlib | [§2.2.3](./stdlib.md#_2-2-3-list-t) |
| `146-modal-holds-the-focus.kumiki` | slot, reducer, tile | stdlib | [§2.3.7](./stdlib.md#_2-3-7-overlays) |
| `147-dismiss-a-drawer-or-a-popover.kumiki` | slot, reducer, tile | stdlib | [§2.3.7](./stdlib.md#_2-3-7-overlays) |
| `148-a-dialog-taller-than-the-window.kumiki` | slot, reducer, tile | stdlib | [§2.3.7](./stdlib.md#_2-3-7-overlays) |
| `149-a-theme-that-leaves-things-out.kumiki` | slot, reducer, tile, app | style | [§4.3](./style.md#_4-3-token-references) |
| `150-a-dark-theme-of-two-colors.kumiki` | slot, reducer, tile, app | style | [§4.2](./style.md#_4-2-design-tokens) |
| `151-list-tile-in-two-places.kumiki` | slot, reducer, tile | core | [§10.3.10](./runtime.md#_10-3-10-stable-tile-identity) |
| `152-generated-map-entries.kumiki` | slot, reducer, tile | testing | [§8.2.2](./testing.md#_8-2-2-wildcards) |
| `153-route-specificity.kumiki` | slot, reducer, tile, app | routing | [§3.1.2](./routing.md#_3-1-2-match-order) |
| `154-ssr-redirect.kumiki` | tile, app | routing | [§3.10](./routing.md#_3-10-redirects-static) |
| `155-leave-on-param-change.kumiki` | slot, reducer, tile, app | routing | [§3.4](./routing.md#_3-4-route-lifecycle) |
| `156-heading-level.kumiki` | slot, reducer, tile | stdlib | [§2.3.2](./stdlib.md#_2-3-2-text-elements) |
| `157-theme-switch.kumiki` | slot, reducer, tile, app | style | [§4.6](./style.md#_4-6-dark-mode) |
| `158-responsive-breakpoints.kumiki` | tile, app | style | [§4.5](./style.md#_4-5-responsive) |
| `159-replayed-event-payload.kumiki` | type, slot, effect, reducer, tile | core | [§10.5.3](./runtime.md#_10-5-3-replay) |
| `160-tile-test-content-fields.kumiki` | slot, tile | testing | [§8.4](./testing.md#_8-4-tile-snapshot-tests) |
| `161-reducer-reads-its-own-write.kumiki` | type, slot, reducer, tile | core | [§1.6.4](./language.md#_1-6-4-invariants) |
| `162-fragment-binds-by-type.kumiki` | slot, reducer, tile | stdlib | [§2.2.3](./stdlib.md#_2-2-3-list-t) |
| `163-keyed-list-tile.kumiki` | type, slot, reducer, tile | core | [§10.3.10](./runtime.md#_10-3-10-stable-tile-identity) |
| `164-decode-refused-value.kumiki` | type, slot, effect, reducer, tile | http | [§6.7.2](./http.md#_6-7-2-the-declarations-localstorage) |
| `165-sort-by-text-key.kumiki` | type, slot, reducer, tile | stdlib | [§2.2.3](./stdlib.md#_2-2-3-list-t) |
| `166-map-map.kumiki` | slot, reducer, tile | stdlib | [§2.2.1](./stdlib.md#_2-2-1-map-k-v) |
| `167-time-parse-calendar.kumiki` | slot, reducer, fn, tile | stdlib | [§2.2.8](./stdlib.md#_2-2-8-time) |
| `168-map-index-absent-key.kumiki` | type, slot, reducer, tile | core | [§1.6.3](./language.md#_1-6-3-lvalue-semantics) |
| `169-for-repeated-values.kumiki` | slot, reducer, tile | core | [§10.3.10](./runtime.md#_10-3-10-stable-tile-identity) |
| `170-slot-wildcard-key.kumiki` | slot, reducer, tile | testing | [§8.2.2](./testing.md#_8-2-2-wildcards) |
| `171-property-test-count.kumiki` | slot, reducer, tile | testing | [§8.3.1](./testing.md#_8-3-1-syntax) |
| `172-map-literal-bool-keys.kumiki` | slot, reducer, tile | core | [§1.9](./language.md#_1-9-expression-language) |
| `173-test-body-references.kumiki` | slot, effect, reducer, tile, fn | testing | [§8.1.1](./testing.md#_8-1-1-the-names-a-test-body-writes) |
| `174-negative-int-literal.kumiki` | type, slot, reducer, tile, fn | core | [§E0217](./errors.md#e0217-int-literal-precision) |
| `175-chains-within-the-depth-budget.kumiki` | type, slot, reducer, tile | core | [§1.2.3](./language.md#_1-2-3-design-decisions) |
| `177-type-member-qualifier-refs.kumiki` | type, slot, reducer, tile | core | [§9.2.1](./ai-edit.md#_9-2-1-read-commands) |
| `178-match-needs-an-arm.kumiki` | slot, reducer, tile, fn | core | [§1.13](./language.md#_1-13-counterexamples) |
| `179-motion-negative-keyframe.kumiki` | slot, reducer, tile | style | [§4.2.1](./style.md#_4-2-1-syntax) [§4.9.1](./style.md#_4-9-1-the-motion-definition) |
| `180-index-write-places.kumiki` | type, slot, reducer, tile | core | [§1.6.3](./language.md#_1-6-3-lvalue-semantics) |
| `181-string-literal-refs.kumiki` | slot, reducer, tile | core | [§9.2.2](./ai-edit.md#_9-2-2-write-commands) [§3.8](./routing.md#_3-8-prefetch) |
| `182-match-binding-arm.kumiki` | type, slot, reducer, tile, fn | core | [§1.2.1](./language.md#_1-2-1-operators) [§1.9.1](./language.md#_1-9-1-prohibitions) |
| `183-tile-arg-values.kumiki` | type, slot, reducer, tile, fn | core | [§1.7.1](./language.md#_1-7-1-syntax) |
| `184-emit-id-per-request.kumiki` | slot, effect, reducer, tile | http | [§6.4](./http.md#_6-4-cancellation) [§6.4.1](./http.md#_6-4-1-behavior) |
| `185-indexed-db-open-retry.kumiki` | type, slot, effect, reducer, tile, app | http | [§6.7.4](./http.md#_6-7-4-sessionstorage-indexeddb) |
| `186-confirm-beside-a-toast-provider.kumiki` | slot, reducer, tile | stdlib | [§2.5](./stdlib.md#_2-5-standard-capabilities) [§2.6.5](./stdlib.md#_2-6-5-confirm) [§3.5.2](./routing.md#_3-5-2-leave-guard) |
| `187-stored-bytes-and-infinity.kumiki` | type, slot, effect, reducer, tile | http | [§6.7.2](./http.md#_6-7-2-the-declarations-localstorage) |
| `188-http-default-headers.kumiki` | type, slot, effect, reducer, tile | http | [§6.1.5](./http.md#_6-1-5-common-props-auto-applied) |
| `189-served-select-structural-value.kumiki` | type, slot, tile, fn | core | [§10.3.8](./runtime.md#_10-3-8-value-matching-of-select) [§10.6.1](./runtime.md#_10-6-1-ssr) |
| `190-http-base-url-join.kumiki` | type, slot, effect, reducer, tile, app | http | [§6.3.1](./http.md#_6-3-1-injecting-global-headers) |
| `191-episode-log-keeps-every-episode.kumiki` | slot, reducer, tile | core | [§10.5.2](./runtime.md#_10-5-2-episode-store) |
| `192-retry-backoff-cancel.kumiki` | type, slot, effect, reducer, tile | http | [§10.4.4](./runtime.md#_10-4-4-retry) [§6.5](./http.md#_6-5-retry) |
| `193-run-reducer-full-state.kumiki` | slot, reducer, tile | testing | [§8.3.2](./testing.md#_8-3-2-generators) |
| `194-replay-missing-reducer.kumiki` | slot, reducer, tile | core | [§8.6.2](./testing.md#_8-6-2-use-cases) |
| `195-text-replace-verbatim.kumiki` | slot, tile | stdlib | [§2.2.6](./stdlib.md#_2-2-6-text) |
| `196-float-sort-infinity.kumiki` | slot, reducer, tile | stdlib | [§2.2.3](./stdlib.md#_2-2-3-list-t) |
| `197-file-fields.kumiki` | slot, effect, reducer, tile, fn | stdlib | [§2.1.3](./stdlib.md#_2-1-3-domain-types-provided-by-the-standard-library) |
| `198-time-from-text.kumiki` | type, slot, effect, reducer, tile, fn | stdlib | [§2.2.8](./stdlib.md#_2-2-8-time) |
| `199-fn-named-like-a-builtin.kumiki` | slot, reducer, tile, fn | core | [§1.8.5](./language.md#_1-8-5-calling-from-tile-reducer) |
| `200-member-argument-types.kumiki` | type, slot, reducer, tile | stdlib | [§2.2](./stdlib.md#_2-2-collection-methods) |
| `201-qualified-time-now.kumiki` | slot, reducer, tile, fn | stdlib | [§2.4.2](./stdlib.md#_2-4-2-time) [§2.2.8](./stdlib.md#_2-2-8-time) |
| `202-time-diff-sign.kumiki` | type, slot, tile, fn | stdlib | [§2.2.8](./stdlib.md#_2-2-8-time) |
| `203-map-set-prototype-keys.kumiki` | slot, reducer, tile | stdlib | [§2.2.2](./stdlib.md#_2-2-2-set-t) |
| `204-input-props-rendered.kumiki` | slot, reducer, tile | stdlib | [§2.3.4](./stdlib.md#_2-3-4-input-elements) [§2.3.5](./stdlib.md#_2-3-5-forms) |
| `205-path-param-stray-percent.kumiki` | tile, app | routing | [§3.1.1](./routing.md#_3-1-1-path-segment-types) [§3.3.4](./routing.md#_3-3-4-router-source-history-vs-memory) |
| `206-memory-router-relative-link.kumiki` | slot, reducer, tile | routing | [§3.9](./routing.md#_3-9-scroll-restoration) [§3.3.1](./routing.md#_3-3-1-the-link-element-recommended) |
| `207-match-exhaustive.kumiki` | type, slot, reducer, tile, fn | core | [§1.9](./language.md#_1-9-expression-language) |
| `208-redirect-chain-params.kumiki` | reducer, tile, app | routing | [§3.10](./routing.md#_3-10-redirects-static) |
| `209-effect-id-opaque.kumiki` | slot, effect, reducer, tile, fn | stdlib | [§2.1.1.1](./stdlib.md#_2-1-1-1-effectid) [§2.2.3](./stdlib.md#_2-2-3-list-t) |
| `210-tile-mount-several-tiles.kumiki` | slot, reducer, tile | lifecycle | [§7.1.6](./lifecycle.md#_7-1-6-tile-mount-tile-unmount) |
| `211-test-slot-seed-type.kumiki` | slot, effect, reducer, tile | testing | [§8.1.1](./testing.md#_8-1-1-the-names-a-test-body-writes) |
| `212-map-index-key-type.kumiki` | type, slot, reducer, tile | core | [§1.6.3](./language.md#_1-6-3-lvalue-semantics) |
| `213-effect-input-typed.kumiki` | type, slot, effect, reducer, tile | core | [§1.5.2](./language.md#_1-5-2-semantics) |
| `214-route-and-panic-typed.kumiki` | slot, reducer, tile, app | routing | [§3.2](./routing.md#_3-2-current-route-state) [§1.6.5](./language.md#_1-6-5-positional-binding) [§7.2.3](./lifecycle.md#_7-2-3-the-app-error-reducer) |
| `215-boundary-fallback-mount.kumiki` | slot, reducer, tile | lifecycle | [§7.1.6](./lifecycle.md#_7-1-6-tile-mount-tile-unmount) |
| `216-selector-id-descendants.kumiki` | slot, reducer, tile | core | [§1.6.2](./language.md#_1-6-2-selectors) |
| `217-user-union-ok-err-tags.kumiki` | type, slot, reducer, tile, fn | core | [§1.3.2](./language.md#_1-3-2-built-in-generic-types) |
| `218-sub-routes-outlet-in-child-tile.kumiki` | tile, app | routing | [§3.6.2](./routing.md#_3-6-2-child-route-map) [§3.6.3](./routing.md#_3-6-3-matching-rules) |
| `219-non-regular-recursive-type.kumiki` | type, slot, reducer, tile, fn | core | [§1.3.6](./language.md#_1-3-6-invariants) |
| `220-a11y-aria-label-argument.kumiki` | slot, reducer, tile | lifecycle | [§E0703](./errors.md#e0703-a11y-link) [§E0701](./errors.md#e0701-a11y-button) |
| `221-container-child-value.kumiki` | slot, reducer, tile, fn | core | [§1.7.1](./language.md#_1-7-1-syntax) |
| `222-builtin-prop-types.kumiki` | slot, reducer, tile | stdlib | [§2.3.11](./stdlib.md#_2-3-11-prop-types) |
| `223-for-over-non-list.kumiki` | slot, reducer, tile | core | [§E0218](./errors.md#e0218-for-over-non-list) |
| `224-bind-root-is-a-slot.kumiki` | type, slot, reducer, tile | forms | [§5.1](./forms.md#_5-1-two-way-binding-of-individual-inputs) |
| `225-tuple-arity.kumiki` | slot, reducer, tile, fn | stdlib | [§E0201](./errors.md#e0201-type-mismatch) |
| `226-route-lifecycle-patterns.kumiki` | slot, reducer, tile, app | routing | [§3.4](./routing.md#_3-4-route-lifecycle) |
| `227-let-in-typed.kumiki` | type, slot, reducer, tile, fn | core | [§1.9](./language.md#_1-9-expression-language) [§1.6.7](./language.md#_1-6-7-scoping-and-shadowing) |
| `228-primitive-named-variants.kumiki` | type, slot, reducer, tile, fn | core | [§1.3.1](./language.md#_1-3-1-syntax) |
| `229-http-error-body.kumiki` | slot, effect, reducer, tile | stdlib | [§6.4.1](./http.md#_6-4-1-behavior) [§2.1.3](./stdlib.md#_2-1-3-domain-types-provided-by-the-standard-library) |
| `230-property-test-tuple.kumiki` | slot, reducer, tile, fn | testing | [§8.3.1](./testing.md#_8-3-1-syntax) |
| `231-error-field-path.kumiki` | type, slot, tile | forms | [§5.7.1](./forms.md#_5-7-1-refinement-violation-of-an-individual-field) |
| `232-fragment-positionals-typed.kumiki` | slot, reducer, tile, fn | core | [§1.8.6](./language.md#_1-8-6-partial-application-and-higher-order-functions) |
| `233-label-wrapped-focus.kumiki` | type, slot, reducer, tile | core | [§W0212](./errors.md#w0212-ui-event-tile-mismatch-warning) |
| `234-stdlib-type-names.kumiki` | type, slot, reducer, tile, fn | stdlib | [§1.3.4](./language.md#_1-3-4-examples) [§2.1.3](./stdlib.md#_2-1-3-domain-types-provided-by-the-standard-library) |
| `235-list-get-index.kumiki` | slot, reducer, tile | stdlib | [§2.2](./stdlib.md#_2-2-collection-methods) [§2.2.3](./stdlib.md#_2-2-3-list-t) |
| `236-media-details-focus.kumiki` | slot, reducer, tile | core | [§W0212](./errors.md#w0212-ui-event-tile-mismatch-warning) |
| `237-set-membership-read.kumiki` | type, slot, reducer, tile | core | [§1.6.3](./language.md#_1-6-3-lvalue-semantics) |
| `238-bind-through-index.kumiki` | type, slot, reducer, tile | forms | [§5.1](./forms.md#_5-1-two-way-binding-of-individual-inputs) |
| `239-inferred-fn-result.kumiki` | type, slot, reducer, tile, fn | core | [§1.8.2](./language.md#_1-8-2-syntax) |
| `241-latest-per-key-record-key.kumiki` | type, slot, effect, reducer, tile | core | [§1.5.2](./language.md#_1-5-2-semantics) |
| `242-builtin-effect-names.kumiki` | slot, effect, reducer, tile | stdlib | [§2.6](./stdlib.md#_2-6-standard-effects) |
| `245-parse-spellings-agree.kumiki` | slot, tile | stdlib | [§2.2.6](./stdlib.md#_2-2-6-text) [§2.4.3](./stdlib.md#_2-4-3-type-conversion) |
| `246-bytes-show-base64.kumiki` | slot, reducer, tile | stdlib | [§2.2.10](./stdlib.md#_2-2-10-bytes) [§2.4.3](./stdlib.md#_2-4-3-type-conversion) |
| `247-builtin-type-names.kumiki` | type, slot, reducer, tile, fn | core | [§E0231](./errors.md#e0231-reserved-type-name) |
| `248-time-duration-unit.kumiki` | slot, reducer, tile | stdlib | [§2.2.9](./stdlib.md#_2-2-9-duration) [§2.1.1](./stdlib.md#_2-1-1-primitives) |
| `249-show-structured-values.kumiki` | type, slot, reducer, tile | core | [§10.3.10](./runtime.md#_10-3-10-stable-tile-identity) [§2.2.7](./stdlib.md#_2-2-7-int-float) |
| `250-fresh-id-order.kumiki` | type, slot, reducer, tile | stdlib | [§2.4.1](./stdlib.md#_2-4-1-id-generation) |
| `251-tile-name-in-value-position.kumiki` | slot, tile | core | [§E0005](./errors.md#e0005-tile-cycle) [§W0212](./errors.md#w0212-ui-event-tile-mismatch-warning) |
| `252-props-in-the-block.kumiki` | slot, reducer, tile | core | [§1.7.1](./language.md#_1-7-1-syntax) |
| `253-call-site-prop-keeps-id.kumiki` | slot, reducer, tile | core | [§1.7.3](./language.md#_1-7-3-event-handler-props) |
| `254-fallback-own-boundary.kumiki` | slot, reducer, tile | lifecycle | [§7.3](./lifecycle.md#_7-3-error-boundaries-per-tile) |
| `255-whole-body-tile-mount.kumiki` | slot, reducer, tile | lifecycle | [§7.1.6](./lifecycle.md#_7-1-6-tile-mount-tile-unmount) |
| `256-lowercase-tile-child.kumiki` | slot, reducer, tile | lifecycle | [§7.1.6](./lifecycle.md#_7-1-6-tile-mount-tile-unmount) [§7.3](./lifecycle.md#_7-3-error-boundaries-per-tile) |
| `257-deep-nested-for.kumiki` | slot, reducer, tile | core | [§10.3.10](./runtime.md#_10-3-10-stable-tile-identity) |
| `258-served-radio-structural-value.kumiki` | type, slot, tile | core | [§10.3.8](./runtime.md#_10-3-8-value-matching-of-select) [§10.6.1](./runtime.md#_10-6-1-ssr) |
| `259-select-record-field-order.kumiki` | type, slot, tile, fn | core | [§10.3.8](./runtime.md#_10-3-8-value-matching-of-select) |
| `260-dispose-cancels-launched-effects.kumiki` | type, slot, effect, reducer, tile | core | [§10.4.7](./runtime.md#_10-4-7-dispose) |
| `261-effect-result-delivered-once.kumiki` | slot, effect, reducer, tile, app | core | [§10.4.5](./runtime.md#_10-4-5-delivery-of-results) |
| `262-error-field-computed-index.kumiki` | type, slot, reducer, tile | forms | [§5.7.1](./forms.md#_5-7-1-refinement-violation-of-an-individual-field) |
| `263-init-standard-effect-on-the-server.kumiki` | slot, reducer, tile, app | core | [§10.4.1](./runtime.md#_10-4-1-acceptance) |
| `264-choose-option.kumiki` | slot, tile, fn | testing | [§8.10](./testing.md#_8-10-the-three-layers-of-tooling-verification) |
| `265-shadowed-sub-route.kumiki` | slot, reducer, tile, app | routing | [§3.4](./routing.md#_3-4-route-lifecycle) [§3.6.3](./routing.md#_3-6-3-matching-rules) |
| `266-outlet-and-scroll-selectors.kumiki` | slot, reducer, tile | core | [§W0212](./errors.md#w0212-ui-event-tile-mismatch-warning) |
| `267-set-filter-member.kumiki` | slot, reducer, tile, fn | core | [§1.8.6](./language.md#_1-8-6-partial-application-and-higher-order-functions) [§2.2.3](./stdlib.md#_2-2-3-list-t) |
| `268-fold-accumulator-widens.kumiki` | slot, reducer, tile, fn | core | [§1.8.6](./language.md#_1-8-6-partial-application-and-higher-order-functions) [§2.2.3](./stdlib.md#_2-2-3-list-t) |
| `269-fold-record-literal.kumiki` | slot, reducer, tile | stdlib | [§2.2.3](./stdlib.md#_2-2-3-list-t) |
| `270-nested-match-closed-off.kumiki` | type, slot, reducer, tile, fn | core | [§1.9](./language.md#_1-9-expression-language) |
| `272-handler-in-every-spelling.kumiki` | slot, reducer, tile | core | [§1.7.1](./language.md#_1-7-1-syntax) [§1.7.3](./language.md#_1-7-3-event-handler-props) |
| `273-stored-file-refused.kumiki` | slot, effect, reducer, tile | http | [§6.7.2](./http.md#_6-7-2-the-declarations-localstorage) [§6.1.3](./http.md#_6-1-3-the-httpbody-type) |
| `274-index-read-receivers.kumiki` | type, slot, reducer, tile | core | [§E0238](./errors.md#e0238-unindexable-read) |
| `275-union-payload-step.kumiki` | type, slot, reducer, tile | core | [§1.6.3](./language.md#_1-6-3-lvalue-semantics) |
| `276-negative-literal-sign.kumiki` | type, slot, reducer, tile | core | [§1.2](./language.md#_1-2-lexical) |
| `277-theme-lengths-from-zero.kumiki` | tile, app | style | [§4.2](./style.md#_4-2-design-tokens) |
| `278-decoder-type.kumiki` | slot, effect, reducer, tile, fn | http | [§6.1.4](./http.md#_6-1-4-the-decoder-type) |
| `279-for-all-shadows-a-slot.kumiki` | slot, reducer, tile | testing | [§8.3.1](./testing.md#_8-3-1-syntax) |
| `280-revert-restores-the-text.kumiki` | type, slot, reducer, tile | core | [§9.3.2](./ai-edit.md#_9-3-2-wire-format) [§9.2.2](./ai-edit.md#_9-2-2-write-commands) |
| `281-init-results-on-the-server.kumiki` | slot, effect, reducer, tile, app | core | [§10.4.5](./runtime.md#_10-4-5-delivery-of-results) |
| `282-definition-token-span.kumiki` | slot, reducer, tile, fn | core | [§9.2.2](./ai-edit.md#_9-2-2-write-commands) [§9.2.1](./ai-edit.md#_9-2-1-read-commands) |
| `283-episode-log-trigger-order.kumiki` | slot, effect, reducer, tile | core | [§10.5.2](./runtime.md#_10-5-2-episode-store) [§8.6](./testing.md#_8-6-episode-replay) |
| `284-decode-checks-shape.kumiki` | type, slot, effect, reducer, tile | http | [§6.1.4](./http.md#_6-1-4-the-decoder-type) |
| `285-toast-stack.kumiki` | reducer, tile | lifecycle | [§7.7](./lifecycle.md#_7-7-toasts) |
| `286-episode-test-volatile-slot.kumiki` | slot, reducer, tile | core | [§8.6](./testing.md#_8-6-episode-replay) |
| `287-bind-write-replay.kumiki` | slot, reducer, tile | core | [§10.5.1](./runtime.md#_10-5-1-structure-of-an-episode) |
| `288-toast-in-the-browser.kumiki` | reducer, tile | lifecycle | [§7.7](./lifecycle.md#_7-7-toasts) |
| `289-request-body-and-range-types.kumiki` | type, slot, effect, reducer, tile | http | [§6.7.4](./http.md#_6-7-4-sessionstorage-indexeddb) [§6.1.3](./http.md#_6-1-3-the-httpbody-type) |
| `290-tile-name-as-child.kumiki` | slot, tile, fn | core | [§9.5.2](./ai-edit.md#_9-5-2-reference-resolution) [§1.7.1](./language.md#_1-7-1-syntax) |
| `291-button-text-either-spelling.kumiki` | slot, reducer, tile | core | [§1.7.1](./language.md#_1-7-1-syntax) [§1.7.3](./language.md#_1-7-3-event-handler-props) |
| `292-content-in-the-block.kumiki` | tile | core | [§1.7.1](./language.md#_1-7-1-syntax) [§2.3.2](./stdlib.md#_2-3-2-text-elements) |
| `293-nested-for-at-the-limit.kumiki` | slot, reducer, tile | core | [§1.2.3](./language.md#_1-2-3-design-decisions) |
| `294-select-set-holding-tag.kumiki` | slot, tile, fn | core | [§10.3.8](./runtime.md#_10-3-8-value-matching-of-select) |
| `295-reducer-steps-after-commit.kumiki` | slot, effect, reducer, tile | core | [§10.4.5](./runtime.md#_10-4-5-delivery-of-results) |
| `296-effect-launch-throw-reported.kumiki` | slot, effect, reducer, tile, app | core | [§10.4.5](./runtime.md#_10-4-5-delivery-of-results) [§7.2.3](./lifecycle.md#_7-2-3-the-app-error-reducer) |
| `297-provider-result-checked.kumiki` | type, slot, effect, reducer, tile | stdlib | [§2.5](./stdlib.md#_2-5-standard-capabilities) |
| `298-flat-map-answers-a-container.kumiki` | slot, reducer, tile, fn | stdlib | [§2.2.3](./stdlib.md#_2-2-3-list-t) [§2.2.5](./stdlib.md#_2-2-5-result-t-e) |
| `299-union-payload-field.kumiki` | type, slot, reducer, tile | core | [§1.6.3](./language.md#_1-6-3-lvalue-semantics) |
| `300-token-refs-read-the-theme.kumiki` | slot, reducer, tile, app | style | [§4.3](./style.md#_4-3-token-references) |
| `301-decoder-json-tuple-type.kumiki` | type, slot, effect, reducer, tile | http | [§6.1.4](./http.md#_6-1-4-the-decoder-type) |
| `302-counts-are-ints.kumiki` | type, slot, effect, reducer, tile | core | [§1.2](./language.md#_1-2-lexical) |
| `303-int-bounds-are-ints.kumiki` | type, slot, reducer, tile | core | [§E0201](./errors.md#e0201-type-mismatch) |
| `304-mocked-result-reads-its-key.kumiki` | slot, effect, reducer, tile | testing | [§8.5](./testing.md#_8-5-effect-mock) |
| `305-err-reducer-panics-on-the-server.kumiki` | slot, effect, reducer, tile, app | stdlib | [§2.5](./stdlib.md#_2-5-standard-capabilities) |
| `306-app-meta-analytics.kumiki` | slot, effect, reducer, tile, app | style | [§4.10](./style.md#_4-10-global-css-reset) [§10.4.6](./runtime.md#_10-4-6-implementation-of-standard-capabilities) |
| `307-multi-subscribe.kumiki` | slot, reducer, tile | core | [§1.6.4](./language.md#_1-6-4-invariants) |
| `308-signup-form.kumiki` | type, slot, reducer, tile | forms | [§5.6](./forms.md#_5-6-validation-strategy) [§5.7.1](./forms.md#_5-7-1-refinement-violation-of-an-individual-field) |
| `309-decode-drops-undeclared-keys.kumiki` | type, slot, effect, reducer, tile | http | [§6.1.4](./http.md#_6-1-4-the-decoder-type) |
| `310-once-start-throw-not-spent.kumiki` | slot, effect, reducer, tile, app | core | [§10.4.3](./runtime.md#_10-4-3-policy-handling) [§10.4.5](./runtime.md#_10-4-5-delivery-of-results) |
| `311-effect-end-throw-commits-episode.kumiki` | slot, effect, reducer, tile, app | core | [§10.4.5](./runtime.md#_10-4-5-delivery-of-results) [§10.5.1](./runtime.md#_10-5-1-structure-of-an-episode) |
| `312-tile-mount-throw-runs-the-rest.kumiki` | slot, reducer, tile | lifecycle | [§7.1.6](./lifecycle.md#_7-1-6-tile-mount-tile-unmount) |
| `313-debounce-start-throw-resend.kumiki` | slot, effect, reducer, tile, app | core | [§10.4.5](./runtime.md#_10-4-5-delivery-of-results) |
| `314-mount-throw-stops-the-app.kumiki` | slot, reducer, tile | lifecycle | [§7.1.6](./lifecycle.md#_7-1-6-tile-mount-tile-unmount) [§10.4.7](./runtime.md#_10-4-7-dispose) |
| `315-route-enter-throw-runs-the-rest.kumiki` | slot, reducer, tile | routing | [§7.1.6](./lifecycle.md#_7-1-6-tile-mount-tile-unmount) [§3.4](./routing.md#_3-4-route-lifecycle) |
| `316-debounce-release-throw-cancel.kumiki` | slot, effect, reducer, tile, app | http | [§10.5.1](./runtime.md#_10-5-1-structure-of-an-episode) [§6.4.1](./http.md#_6-4-1-behavior) |
| `317-in-page-jump-throw-still-scrolls.kumiki` | slot, reducer, tile | routing | [§3.9](./routing.md#_3-9-scroll-restoration) |
| `318-episode-open-throw-runs-the-reducer.kumiki` | slot, reducer, tile | core | [§10.3.3](./runtime.md#_10-3-3-batching) |
| `319-dispose-throws-every-commit-throw.kumiki` | type, slot, effect, reducer, tile | core | [§7.1.6](./lifecycle.md#_7-1-6-tile-mount-tile-unmount) [§10.4.7](./runtime.md#_10-4-7-dispose) |
| `320-overtaken-jump-does-not-scroll.kumiki` | slot, reducer, tile | routing | [§3.9](./routing.md#_3-9-scroll-restoration) [§3.4](./routing.md#_3-4-route-lifecycle) |
| `321-hot-update-keeps-slots.kumiki` | slot, reducer, tile | core | [§10.7](./runtime.md#_10-7-development-server) |
| `322-element-remounts-after-dispose-throw.kumiki` | slot, reducer, tile | core | [§10.9.1](./runtime.md#_10-9-1-web-component-embedding-definekumikielement) |
| `323-hot-update-after-dispose-throws.kumiki` | slot, effect, reducer, tile | core | [§10.7](./runtime.md#_10-7-development-server) |
| `324-run-reports-dispose-throw.kumiki` | slot, effect, reducer, tile | testing | [§8.10](./testing.md#_8-10-the-three-layers-of-tooling-verification) |
| `325-hot-update-type-change.kumiki` | type, slot, reducer, tile, fn | lifecycle | [§7.9](./lifecycle.md#_7-9-state-on-hot-reload) [§10.7](./runtime.md#_10-7-development-server) |
| `326-parse-into-refined-option.kumiki` | type, slot, reducer, tile | stdlib | [§2.2.6](./stdlib.md#_2-2-6-text) [§2.4.3](./stdlib.md#_2-4-3-type-conversion) |
| `327-scenario-focus-wrapped-control.kumiki` | slot, reducer, tile | testing | [§8.10](./testing.md#_8-10-the-three-layers-of-tooling-verification) |
| `329-record-proto-field.kumiki` | type, slot, reducer, tile | core | [§1.3.6](./language.md#_1-3-6-invariants) |
| `330-replay-checks-each-emit.kumiki` | slot, effect, reducer, tile, app | core | [§10.5.3](./runtime.md#_10-5-3-replay) |
| `331-shown-captions.kumiki` | type, slot, reducer, tile | stdlib | [§2.3.10](./stdlib.md#_2-3-10-common-specification-of-props) |
| `332-property-test-bytes.kumiki` | slot, reducer, tile | testing | [§8.3.2](./testing.md#_8-3-2-generators) |
| `333-own-tag-and-abs-types.kumiki` | type, slot, tile | core | [§1.3.1](./language.md#_1-3-1-syntax) [§1.9](./language.md#_1-9-expression-language) |
| `334-init-key-panic-reported.kumiki` | slot, effect, reducer, tile, app | http | [§6.4](./http.md#_6-4-cancellation) [§7.2.3](./lifecycle.md#_7-2-3-the-app-error-reducer) [§10.4.5](./runtime.md#_10-4-5-delivery-of-results) |
| `335-once-compares-inputs-by-value.kumiki` | slot, effect, reducer, tile | core | [§10.4.3](./runtime.md#_10-4-3-policy-handling) |
| `336-field-tile-binds-by-key.kumiki` | type, slot, tile | forms | [§5.1.1](./forms.md#_5-1-1-elements-that-support-bind) |
| `337-fn-named-like-a-binding.kumiki` | slot, reducer, tile, fn | core | [§1.8.5](./language.md#_1-8-5-calling-from-tile-reducer) |
| `338-property-reads-slots.kumiki` | slot, reducer, tile | testing | [§8.3.1](./testing.md#_8-3-1-syntax) |
| `340-optimistic-update.kumiki` | type, slot, effect, reducer, tile | http | [§6.8.3](./http.md#_6-8-3-optimistic-update-server-sync) |
| `341-password-confirmation.kumiki` | slot, effect, reducer, tile, fn | forms | [§5.6.1](./forms.md#_5-6-1-cross-form-example) |
| `342-tile-call-as-child.kumiki` | slot, reducer, tile, fn | core | [§1.7.1](./language.md#_1-7-1-syntax) |
| `343-sign-in-guard.kumiki` | type, slot, effect, reducer, tile, app | routing | [§3.11](./routing.md#_3-11-example-routing-with-authentication) |
| `344-leave-guard-keeps-history.kumiki` | route.leave, confirm, navigate-back | routing | [§3.5.2](./routing.md#_3-5-2-leave-guard) |
| `345-test-seed-reads-declared-values.kumiki` | slot, reducer, tile | testing | [§8.1.1](./testing.md#_8-1-1-the-names-a-test-body-writes) |
| `346-markdown.kumiki` | slot, tile, app | stdlib | [§2.3.2.1](./stdlib.md#_2-3-2-1-markdown) |
| `347-tile-mount-each-entry.kumiki` | slot, reducer, tile | lifecycle | [§7.1](./lifecycle.md#_7-1-list-of-lifecycle-events) [§7.1.6](./lifecycle.md#_7-1-6-tile-mount-tile-unmount) |
| `348-index-a-list.kumiki` | type, slot, reducer, fn, tile, test | stdlib | [§2.2.3](./stdlib.md#_2-2-3-list-t) |
| `349-add-and-clear-a-form.kumiki` | type, slot, reducer, tile, test | forms | [§5.2.3](./forms.md#_5-2-3-clearing-a-form-and-adding-an-empty-row) [§E0247](./errors.md#e0247-refused-literal) |
| `350-tile-mount-hides-a-sibling.kumiki` | slot, reducer, tile | lifecycle | [§7.1.6](./lifecycle.md#_7-1-6-tile-mount-tile-unmount) |
| `351-time-format-no-instant.kumiki` | type, slot, effect, reducer, tile | stdlib | [§2.2.8](./stdlib.md#_2-2-8-time) |
| `352-element-keeps-its-state-when-moved.kumiki` | slot, effect, reducer, tile | core | [§10.9.1](./runtime.md#_10-9-1-web-component-embedding-definekumikielement) |
| `353-tag-key-in-map-and-set.kumiki` | slot, reducer, tile | stdlib | [§2.2.2](./stdlib.md#_2-2-2-set-t) |
| `354-save-as-the-page-closes.kumiki` | slot, effect, reducer, tile | http | [§10.4.3](./runtime.md#_10-4-3-policy-handling) [§7.1.2](./lifecycle.md#_7-1-2-app-stop) |
| `355-json-an-api-writes.kumiki` | type, effect, reducer | http | [§6.1](./http.md#the-json-of-a-value) |
| `356-stored-by-an-older-type.kumiki` | type, slot, effect, reducer, tile, fn | http | [§6.8.4](./http.md#_6-8-4-when-a-stored-type-changes) |
| `357-replay-runs-app-error.kumiki` | slot, reducer, tile, app | core | [§10.5.3](./runtime.md#_10-5-3-replay) [§8.6](./testing.md#_8-6-episode-replay) |
| `358-a-page-to-the-edges.kumiki` | tile, theme | style | [§4.10](./style.md#_4-10-global-css-reset) |
| `359-tile-mount-loop-stopped.kumiki` | slot, reducer, tile | lifecycle | [§7.1.6](./lifecycle.md#_7-1-6-tile-mount-tile-unmount) |
| `360-shown-by-width.kumiki` | slot, reducer, tile | style | [§4.5.1](./style.md#_4-5-1-hiding-a-tile) |
| `361-debounced-search.kumiki` | slot, effect, reducer, tile, app | http | [§6.4.2](./http.md#_6-4-2-what-a-policy-does-with-a-running-request) |
| `362-copy-a-text.kumiki` | slot, effect, reducer, tile | stdlib | [§2.5](./stdlib.md#_2-5-standard-capabilities) |
| `363-union-tag-members.kumiki` | type, slot, reducer, tile, fn | stdlib | [§2.2.3](./stdlib.md#_2-2-3-list-t) |
| `364-navigate-off-origin.kumiki` | slot, reducer, tile | routing | [§3.3.2](./routing.md#_3-3-2-writing-it-as-an-effect) |
| `365-where-the-device-is.kumiki` | slot, effect, reducer, tile | stdlib | [§2.5](./stdlib.md#_2-5-standard-capabilities) |
| `366-proto-as-a-name.kumiki` | type, slot, reducer, tile | testing | [§8.3.1](./testing.md#_8-3-1-syntax) [§1.3.6](./language.md#_1-3-6-invariants) |
| `367-leave-guard-navigates-before-asking.kumiki` | slot, reducer, tile | lifecycle | [§7.6](./lifecycle.md#_7-6-confirmation-dialogs) [§3.4](./routing.md#_3-4-route-lifecycle) |
| `368-only-a-leave-guard-dialog-holds-the-move.kumiki` | slot, reducer, tile, app | routing | [§3.5.2](./routing.md#_3-5-2-leave-guard) [§7.6](./lifecycle.md#_7-6-confirmation-dialogs) |
| `369-episode-log-proto-key.kumiki` | slot, reducer, tile | testing | [§8.6.1](./testing.md#_8-6-1-the-format-of-the-episode-log) |
| `370-slot-named-proto.kumiki` | slot, reducer, tile | core | [§1.4.2](./language.md#_1-4-2-invariants) |
| `371-common-prop-types.kumiki` | slot, reducer, tile | stdlib | [§2.3.10](./stdlib.md#_2-3-10-common-specification-of-props) |
| `372-nan-in-a-value-is-not-equal-to-itself.kumiki` | slot, reducer, tile | core | [§1.9.4](./language.md#_1-9-4-operator-types) |
| `373-set-slot-before-connect.kumiki` | type, slot, reducer, tile | core | [§10.9.1](./runtime.md#_10-9-1-web-component-embedding-definekumikielement) |
| `374-snapshot-ignores-prototype-names.kumiki` | slot, reducer, tile | core | [§1.4.1](./language.md#_1-4-1-syntax) [§10.6.2](./runtime.md#_10-6-2-hydration) |
| `375-navigation-with-a-policy.kumiki` | slot, effect, reducer, tile, app | routing | [§2.5](./stdlib.md#_2-5-standard-capabilities) [§3.3.2](./routing.md#_3-3-2-writing-it-as-an-effect) |
| `376-test-event-omitted-fields.kumiki` | slot, reducer, tile, app | testing | [§8.1.1](./testing.md#_8-1-1-the-names-a-test-body-writes) |
| `378-union-fragment-payload.kumiki` | type, slot, reducer, tile, fn | stdlib | [§2.2.3](./stdlib.md#_2-2-3-list-t) |
| `379-union-fragment-answer.kumiki` | type, slot, reducer, tile, fn | stdlib | [§2.2.3](./stdlib.md#_2-2-3-list-t) [§2.2.5](./stdlib.md#_2-2-5-result-t-e) |
| `380-expected-emit-arguments.kumiki` | slot, effect, reducer, tile | testing | [§8.2.1](./testing.md#_8-2-1-syntax) [§8.2.2](./testing.md#_8-2-2-wildcards) |
| `382-expected-slot-wildcard-type.kumiki` | slot, effect, reducer, tile | testing | [§8.1.1](./testing.md#_8-1-1-the-names-a-test-body-writes) |
| `383-mock-outcome-arguments.kumiki` | slot, effect, reducer, tile | testing | [§8.5](./testing.md#_8-5-effect-mock) [§10.5.3](./runtime.md#_10-5-3-replay) |
| `384-union-get-write-type.kumiki` | type, slot, reducer, tile, fn | core | [§1.6.3](./language.md#_1-6-3-lvalue-semantics) |
| `385-union-get-or-arguments.kumiki` | type, slot, reducer, tile | stdlib | [§2.2.3](./stdlib.md#_2-2-3-list-t) |
| `386-expected-wildcard-whole-value.kumiki` | slot, effect, reducer, tile | testing | [§8.2.2](./testing.md#_8-2-2-wildcards) |
| `387-expected-panic-text.kumiki` | slot, reducer, tile | testing | [§8.1.1](./testing.md#_8-1-1-the-names-a-test-body-writes) [§8.2.4](./testing.md#_8-2-4-expecting-a-panic) |
| `388-union-get-no-arguments.kumiki` | type, slot, reducer, tile | stdlib | [§2.2.3](./stdlib.md#_2-2-3-list-t) |
| `389-union-get-or-default.kumiki` | type, slot, reducer, tile | stdlib | [§2.2.1](./stdlib.md#_2-2-1-map-k-v) |
| `390-expected-effect-entry.kumiki` | slot, effect, reducer, tile | testing | [§8.1.1](./testing.md#_8-1-1-the-names-a-test-body-writes) |
| `391-tile-named-like-a-tag.kumiki` | type, slot, reducer, tile | core | [§1.7.1](./language.md#_1-7-1-syntax) |
| `392-error-field-union-get.kumiki` | type, slot, tile | forms | [§5.7.1](./forms.md#_5-7-1-refinement-violation-of-an-individual-field) |
| `393-misspelt-tile-targets.kumiki` | slot, reducer, tile, app | core | [§E0105](./errors.md#e0105-undef-tile) |
| `394-expected-capitalised-call.kumiki` | slot, effect, reducer, tile | testing | [§8.2.1](./testing.md#_8-2-1-syntax) |
| `395-capitalised-effect-references.kumiki` | slot, effect, reducer, tile | testing | [§8.1.1](./testing.md#_8-1-1-the-names-a-test-body-writes) |
| `396-capitalised-effect-in-init.kumiki` | slot, effect, reducer, tile, app | core | [§1.12](./language.md#_1-12-application-entry-app) |
| `397-union-get-number-input.kumiki` | type, slot, tile | forms | [§5.1.1](./forms.md#_5-1-1-elements-that-support-bind) |
| `398-replay-empty-log.kumiki` | slot, reducer, tile | testing | [§8.6.2](./testing.md#_8-6-2-use-cases) |
| `399-run-reducer-whole-state-receiver.kumiki` | slot, reducer, tile | testing | [§8.3.1](./testing.md#_8-3-1-syntax) |
| `400-replay-entry-result-missing.kumiki` | type, slot, effect, reducer, tile | testing | [§8.6.2](./testing.md#_8-6-2-use-cases) |
| `401-replay-status-handler-result.kumiki` | type, slot, effect, reducer, tile, app | core | [§10.5.3](./runtime.md#_10-5-3-replay) |
| `402-reducer-test-status-handler.kumiki` | type, slot, effect, reducer, tile, app | testing | [§8.5](./testing.md#_8-5-effect-mock) |
| `403-status-handler-trigger.kumiki` | type, slot, effect, reducer, tile, app | http | [§6.3.2](./http.md#_6-3-2-global-handling-of-401) |
| `404-replay-result-by-input.kumiki` | type, slot, effect, reducer, tile | core | [§8.6.2](./testing.md#_8-6-2-use-cases) |
| `406-tile-mount-loop-several-reducers.kumiki` | slot, reducer, tile | lifecycle | [§7.1.6](./lifecycle.md#_7-1-6-tile-mount-tile-unmount) |
| `407-redirect-off-origin-from-the-url.kumiki` | tile, app | routing | [§3.10](./routing.md#_3-10-redirects-static) |
| `408-union-map-answer.kumiki` | type, slot, reducer, tile, fn | core | [§E0201](./errors.md#e0201-type-mismatch) [§E0242](./errors.md#e0242-parse-skips-refinement) |
| `409-union-beside-bare-tag.kumiki` | type, slot, reducer, tile | core | [§1.3.2](./language.md#_1-3-2-built-in-generic-types) [§1.9](./language.md#_1-9-expression-language) |
| `410-test-route-reducer-reads-the-seeded-route.kumiki` | slot, reducer, tile | testing | [§8.2.5](./testing.md#_8-2-5-the-route-slot) |
| `411-enter-sends-a-message.kumiki` | slot, reducer, tile | core | [§1.6.1](./language.md#_1-6-1-syntax) |
| `412-mock-delay-milliseconds.kumiki` | slot, effect, reducer, tile | testing | [§8.1.1](./testing.md#_8-1-1-the-names-a-test-body-writes) [§8.5](./testing.md#_8-5-effect-mock) |
| `413-replay-mock-outcome-value.kumiki` | slot, effect, reducer, tile | core | [§10.5.3](./runtime.md#_10-5-3-replay) |
| `414-reducer-test-expect-panics.kumiki` | slot, reducer, tile | testing | [§8.2.4](./testing.md#_8-2-4-expecting-a-panic) |
| `417-one-way-value-follows-the-slot.kumiki` | slot, reducer, tile | forms | [§5.3.4](./forms.md#_5-3-4-one-way-value) |
| `418-get-reads-by-receiver.kumiki` | slot, reducer, tile, fn | stdlib | [§2.2.4](./stdlib.md#_2-2-4-option-t) |
| `419-editable-lines.kumiki` | slot, reducer, tile | forms | [§2.3.4](./stdlib.md#_2-3-4-input-elements) |
| `421-let-bound-shared-tag.kumiki` | type, slot, reducer, tile | core | [§1.3.1](./language.md#_1-3-1-syntax) |
| `422-focus-stays-with-its-control.kumiki` | slot, reducer, tile | forms | [Runtime §10.3.9](./runtime.md#_10-3-9-focus-restoration) |
| `424-a-test-takes-nan-as-the-same-as-nan.kumiki` | slot, effect, reducer, tile | testing | [§8.2.2](./testing.md#_8-2-2-wildcards) [§8.4](./testing.md#_8-4-tile-snapshot-tests) |
| `425-given-event-effect-outcome.kumiki` | slot, effect, reducer, tile | testing | [§8.1.1](./testing.md#_8-1-1-the-names-a-test-body-writes) |
| `426-given-event-effect-result.kumiki` | slot, effect, reducer, tile | testing | [§8.1.1](./testing.md#_8-1-1-the-names-a-test-body-writes) |
| `427-given-event-names-the-trigger.kumiki` | slot, reducer, tile | testing | [§8.1.1](./testing.md#_8-1-1-the-names-a-test-body-writes) |
| `428-given-event-is-the-trigger.kumiki` | slot, reducer, tile | testing | [§8.1.1](./testing.md#_8-1-1-the-names-a-test-body-writes) |
| `429-union-bind-payload.kumiki` | type, slot, reducer, tile | forms | [§E0226](./errors.md#e0226-input-bind-type) |
| `430-replay-bootstrap-init-results.kumiki` | slot, effect, reducer, tile, app | core | [§10.5.3](./runtime.md#_10-5-3-replay) |
| `431-coverage-counts-the-status-handler.kumiki` | type, slot, effect, reducer, tile, app | testing | [§8.7](./testing.md#_8-7-the-runner) |
| `432-status-handler-own-err-once.kumiki` | slot, effect, reducer, tile, app | http | [§6.3.2](./http.md#_6-3-2-global-handling-of-401) |
| `433-a-toast-goes-with-its-app.kumiki` | slot, reducer, tile, app | lifecycle | [§7.7](./lifecycle.md#_7-7-toasts) |
| `434-inline-edit.kumiki` | slot, reducer, tile | forms | [§1.6.1](./language.md#_1-6-1-syntax) |
| `435-event-payload-types.kumiki` | type, slot, reducer, tile | stdlib | [§2.3.12](./stdlib.md#_2-3-12-what-an-event-carries), [§1.6.5](./language.md#_1-6-5-positional-binding) |
| `436-fold-from-empty.kumiki` | slot, reducer, tile, fn | stdlib | [§2.2.3](./stdlib.md#_2-2-3-list-t) [E0246](./errors.md#e0246-untyped-fold-init) |
| `437-reserved-word-fields.kumiki` | type, slot, effect, reducer, tile | core | [§1.9](./language.md#_1-9-expression-language) [§6.1.4](./http.md#_6-1-4-the-decoder-type) |
| `438-undefined-tag-where-a-type-is-declared.kumiki` | type, slot, reducer, tile | core | [§E0116](./errors.md#e0116-undef-call-undef-variant-undef-qualifier) |
| `439-status-handler-takes-only-http-errors.kumiki` | type, slot, effect, reducer, tile, app | http | [§6.1.2](./http.md#_6-1-2-standard-effect) [§6.3.2](./http.md#_6-3-2-global-handling-of-401) |
| `440-key-and-hover-steps.kumiki` | slot, reducer, tile | testing | [§8.10](./testing.md#_8-10-the-three-layers-of-tooling-verification) |
| `441-mock-a-standard-effect.kumiki` | slot, reducer, tile, app | testing | [§8.5](./testing.md#_8-5-effect-mock) [§8.6](./testing.md#_8-6-episode-replay) |
| `442-a-prop-only-a-reducer-reads.kumiki` | slot, reducer, tile, app | stdlib | [§2.3.10](./stdlib.md#_2-3-10-common-specification-of-props) [§W0222](./errors.md#w0222-unread-prop-warning) |
| `443-navigate-fills-each-path-name.kumiki` | reducer, tile, app | routing | [§3.3.3](./routing.md#_3-3-3-dynamic-path-construction) [§W0223](./errors.md#w0223-unfilled-path-param-warning) |
| `444-a-shorthand-takes-a-token-or-css.kumiki` | slot, reducer, tile, app | style | [§4.3.1](./style.md#_4-3-1-shorthand-properties) [§W0224](./errors.md#w0224-unknown-style-token-warning) |
| `445-every-control-has-a-name.kumiki` | slot, tile, app | lifecycle | [§7.8](./lifecycle.md#_7-8-minimal-accessibility-conventions) [§E0706](./errors.md#e0706-a11y-control) |
| `446-typing-is-one-episode.kumiki` | type, slot, reducer, tile | core | [§10.5.1](./runtime.md#_10-5-1-structure-of-an-episode) |
| `447-caught-panic-in-a-replay.kumiki` | slot, reducer, tile, app | testing | [§8.6](./testing.md#_8-6-episode-replay) [§10.5.3](./runtime.md#_10-5-3-replay) |
| `448-confirm-in-app-init.kumiki` | slot, reducer, tile, app | stdlib | [§2.6.5](./stdlib.md#_2-6-5-confirm) |
| `449-form-novalidate.kumiki` | slot, reducer, tile | forms | [§5.2.1](./forms.md#_5-2-1-form-props) |
| `450-state-a-panic-leaves.kumiki` | slot, effect, reducer, tile | testing | [§8.2.4](./testing.md#_8-2-4-expecting-a-panic) [§8.5](./testing.md#_8-5-effect-mock) |
| `451-existing-dom-contract.kumiki` | type, slot, reducer, tile, fn | stdlib | [§2.3.1](./stdlib.md#_2-3-1-structural-elements) [§2.3.10](./stdlib.md#_2-3-10-common-specification-of-props) |
| `452-built-in-not-found.kumiki` | slot, reducer, tile, app | routing | [§3.1.3](./routing.md#_3-1-3-404-is-reserved) |
| `453-program-in-several-files.kumiki` | app | core | [§1.1.2](./language.md#_1-1-2-the-files-of-a-program) |
| `454-standard-effect-binds.kumiki` | slot, reducer, tile, app | stdlib | [§2.6](./stdlib.md#_2-6-standard-effects) [§1.6.5](./language.md#_1-6-5-positional-binding) |
| `455-one-page-reads-its-url.kumiki` | slot, reducer, tile, app | routing | [§3.1.3](./routing.md#_3-1-3-404-is-reserved) [§3.2](./routing.md#_3-2-current-route-state) |
| `456-required-controls.kumiki` | slot, reducer, tile | forms | [§5.3](./forms.md#_5-3-common-props-for-input-elements) |
| `457-state-styles.kumiki` | slot, reducer, tile, theme | style | [§4.7](./style.md#_4-7-state-styles-hover-focus-etc) |
| `458-transition-in-and-out.kumiki` | type, slot, reducer, tile | style | [§4.9](./style.md#_4-9-animation) |
| `459-font-weights.kumiki` | slot, reducer, tile, app | style | [§4.2](./style.md#_4-2-design-tokens) [§4.3.1](./style.md#_4-3-1-shorthand-properties) |
| `460-page-titles.kumiki` | slot, reducer, tile, app | stdlib | [§2.3.1](./stdlib.md#_2-3-1-structural-elements) |
| `461-loading-list-and-menu.kumiki` | type, slot, reducer, tile, app | stdlib | [§2.3.1](./stdlib.md#_2-3-1-structural-elements) [§2.3.7](./stdlib.md#_2-3-7-overlays) [§2.3.8](./stdlib.md#_2-3-8-feedback) |
| `462-link-target-from-data.kumiki` | type, slot, reducer, tile | routing | [§3.3.1](./routing.md#_3-3-1-the-link-element-recommended) |
| `463-values-in-a-url.kumiki` | type, slot, effect, reducer, tile, app | http | [§6.1.2](./http.md#_6-1-2-standard-effect) [§3.3.3](./routing.md#_3-3-3-dynamic-path-construction) [§2.2.6](./stdlib.md#_2-2-6-text) |
| `464-sign-in-and-the-episode-log.kumiki` | type, slot, effect, reducer, tile, app, test | http | [§10.5.1](./runtime.md#_10-5-1-structure-of-an-episode) [§1.4.1](./language.md#_1-4-1-syntax) [§8.6](./testing.md#_8-6-episode-replay) |
| `465-a-door-code-in-the-episode-log.kumiki` | type, slot, reducer, tile, test | core | [§10.5.1](./runtime.md#_10-5-1-structure-of-an-episode) [§10.5.3](./runtime.md#_10-5-3-replay) [§1.3.3](./language.md#_1-3-3-registered-refinement-predicates) |
| `466-what-each-trigger-carries.kumiki` | slot, effect, reducer, tile, app, test | core | [§1.6.5](./language.md#_1-6-5-positional-binding) [§1.5.2](./language.md#_1-5-2-semantics) |
| `467-only-what-the-page-reads.kumiki` | type, slot, effect, reducer, tile, app | stdlib | [§2.5](./stdlib.md#_2-5-standard-capabilities) [§10.6.1](./runtime.md#_10-6-1-ssr) |
<!-- examples:end -->
:::
