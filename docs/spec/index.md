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
| [AI Editing](./ai-edit.md) | AI editing API, CRDT ops, referential integrity |
| [Testing](./testing.md) | Testing strategy |
| [Error Codes](./errors.md) | Error code catalog (E0000..E08xx) |

## Indexes

Three cross-references into the documents above, each generated from the compiler and the examples rather than written by hand.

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

AI-editing CRDT ops (add / replace / remove / rename, [§9.3.1](./ai-edit.md#_9-3-1-op-kinds)) apply uniformly to definitions of every layer; the matrix row lists only the layer-specific sections.
:::

::: details Diagnostic codes — every code in Error Codes, by layer and feature
<!-- codes:start -->
| Code | Kind | Layer | Feature |
|---|---|---|---|
| [E0000](./errors.md#e0000-parse-error) | `parse-error` | all | core |
| [E0001](./errors.md#e0001-missing-404-404-is-redirect-404-in-sub-routes) | `missing-404` / `404-is-redirect` / `404-in-sub-routes` | app / tile | routing |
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
| [W0213](./errors.md#w0213-handler-on-inert-tile-warning) | `handler-on-inert-tile` | tile | core |
| [W0214](./errors.md#w0214-fmt-placeholder-argument-mismatch-warning) | `fmt-placeholder-argument-mismatch` | all | stdlib |
| [W0216](./errors.md#w0216-selection-beside-bind-warning) | `selection-beside-bind` | tile | forms |
| [W0217](./errors.md#w0217-name-beside-group-warning) | `name-beside-group` | tile | forms |
| [W0218](./errors.md#w0218-shadowed-sub-route-warning) | `shadowed-sub-route` | tile | routing |
| [W0219](./errors.md#w0219-unreachable-nested-arm-warning) | `unreachable-nested-arm` | type | core |
| [E0301](./errors.md#e0301-missing-capability) | `missing-capability` | effect | stdlib |
| [E0302](./errors.md#e0302-unknown-capability) | `unknown-capability` | app | stdlib |
| [E0303](./errors.md#e0303-invalid-cancel-target) | `invalid-cancel-target` | effect | http |
| [E0304](./errors.md#e0304-derived-slot) | `derived-slot` | slot | core |
| [E0305](./errors.md#e0305-fn-impurity) | `fn-impurity` | fn | core |
| [E0306](./errors.md#e0306-err-type-not-text) | `err-type-not-text` | effect | http |
| [E0307](./errors.md#e0307-err-type-not-http-error) | `err-type-not-http-error` | effect | http |
| [E0401](./errors.md#e0401-motion-unknown-property) | `motion-unknown-property` | tile | style |
| [E0402](./errors.md#e0402-motion-invalid-timing) | `motion-invalid-timing` | tile | style |
| [E0403](./errors.md#e0403-motion-malformed) | `motion-malformed` | tile | style |
| [E0601](./errors.md#e0601-duplicate-write) | `duplicate-write` | reducer | core |
| [E0602](./errors.md#e0602-unassignable-member) | `unassignable-member` | reducer / tile | core |
| [E0701](./errors.md#e0701-a11y-button) | `a11y-button` | tile | lifecycle |
| [E0702](./errors.md#e0702-a11y-image) | `a11y-image` | tile | lifecycle |
| [E0703](./errors.md#e0703-a11y-link) | `a11y-link` | tile | lifecycle |
| [E0704](./errors.md#e0704-unknown-icon) | `unknown-icon` | tile | style |
| [E0705](./errors.md#e0705-a11y-label-for) | `a11y-label-for` | tile | lifecycle |
| [E0712](./errors.md#e0712-episode-mock-invalid) | `episode-mock-invalid` | effect | testing |
| [E0713](./errors.md#e0713-test-shape-invalid) | `test-shape-invalid` | effect | testing |
| [E0714](./errors.md#e0714-test-section-unknown) | `test-section-unknown` | effect | testing |
| [E0715](./errors.md#e0715-for-all-no-generator) | `for-all-no-generator` | effect | testing |
| [E0716](./errors.md#e0716-test-event-mismatch) | `test-event-mismatch` | effect | testing |
| [E0801](./errors.md#e0801-unimplemented-method) | `unimplemented-method` | fn | stdlib |
| [E0802](./errors.md#e0802-unimplemented-function) | `unimplemented-function` | fn | stdlib |
| [E0803](./errors.md#e0803-unimplemented-refinement) | `unimplemented-refinement` | type | core |
| [E0804](./errors.md#e0804-refinement-args-invalid) | `refinement-args-invalid` | type | core |
<!-- codes:end -->
:::

::: details Feature examples — one runnable file per matrix cell
Layers name the definitions the example centers on; Spec links the section it demonstrates.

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
| `40-token-refs.kumiki` | tile | style | [§4.3](./style.md#_4-3-token-references) |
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
| `58-unkeyed-conditional-rebuild.kumiki` | tile | core | [§10.3.12](./runtime.md#_10-3-12-reconcile-diagnostics) |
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
| `69-builtin-effect-capabilities.kumiki` | reducer, effect | stdlib | [§2.6](./stdlib.md#_2-6-standard-effects) |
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
| `81-http-config-from-slots.kumiki` | slot, effect, reducer, tile | http | [§6.3.1](./http.md#_6-3-1-injecting-global-headers) |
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
| `107-builtin-content-is-positional.kumiki` | slot, reducer, tile | core | [§1.7.1](./language.md#_1-7-1-syntax) |
| `108-call-site-handler-joins-lifted.kumiki` | slot, reducer, tile | core | [§1.7.3](./language.md#_1-7-3-event-handler-props) |
| `109-control-key-focus-blur-selectors.kumiki` | slot, reducer, tile | core | [§W0212](./errors.md#w0212-ui-event-tile-mismatch-warning) |
| `110-parse-by-base.kumiki` | type, slot, reducer, tile | stdlib | [§2.4.3](./stdlib.md#_2-4-3-type-conversion) |
| `111-applied-type-qualifier.kumiki` | type, slot, reducer, tile | stdlib | [§E0124](./errors.md#e0124-type-constructor-qualifier) |
| `113-match-value-type.kumiki` | type, slot, reducer, fn, tile | core | [§1.9](./language.md#_1-9-expression-language) |
| `114-unit-value.kumiki` | slot, reducer, fn, tile | stdlib | [§2.1](./stdlib.md#_2-1-built-in-types) |
| `115-fn-name-fragment.kumiki` | slot, reducer, fn, tile | core | [§1.8.6](./language.md#_1-8-6-partial-application-and-higher-order-functions) |
| `116-emit-id-after-key-write.kumiki` | slot, effect, reducer, tile | http | [§6.4](./http.md#_6-4-cancellation) |
| `119-effect-payload-bind-types.kumiki` | type, slot, effect, reducer, tile | core | [§1.6.5](./language.md#_1-6-5-positional-binding) |
| `120-http-config-value-types.kumiki` | slot, effect, reducer, tile, app | http | [§6.3.1](./http.md#_6-3-1-injecting-global-headers) |
| `121-boundary-fallback-input.kumiki` | type, slot, reducer, tile | lifecycle | [§7.3](./lifecycle.md#_7-3-error-boundaries-per-tile) |
| `122-value-equality.kumiki` | type, slot, reducer, tile | core | [§1.9.4](./language.md#_1-9-4-operator-types) |
| `123-one-key-per-value.kumiki` | type, slot, reducer, tile | stdlib | [§2.2.1](./stdlib.md#_2-2-1-map-k-v) |
| `124-set-literal.kumiki` | type, slot, reducer, tile, fn | stdlib | [§2.2.2](./stdlib.md#_2-2-2-set-t) |
| `127-http-query-string.kumiki` | type, slot, effect, reducer, tile | http | [§6.1.2](./http.md#_6-1-2-standard-effect) |
| `128-http-body-variants.kumiki` | slot, effect, reducer, tile | http | [§6.1.3](./http.md#_6-1-3-the-httpbody-type) |
| `129-http-decode-failure.kumiki` | type, slot, effect, reducer, tile | http | [§6.5](./http.md#_6-5-retry) |
| `130-storage-remove-clear.kumiki` | slot, effect, reducer, tile | http | [§6.7.2](./http.md#_6-7-2-the-declarations-localstorage) |
| `132-toggle-bind.kumiki` | type, slot, reducer, tile | forms | [§5.1.1](./forms.md#_5-1-1-elements-that-support-bind) |
| `133-typed-input-bind.kumiki` | type, slot, reducer, tile | forms | [§5.1.1](./forms.md#_5-1-1-elements-that-support-bind) |
| `134-record-field-bind.kumiki` | type, slot, tile | forms | [§5.6](./forms.md#_5-6-validation-strategy) |
| `135-form-submit-gate.kumiki` | slot, reducer, tile | forms | [§5.2.2](./forms.md#_5-2-2-submit-behavior) |
| `136-submit-button-click.kumiki` | slot, reducer, tile | forms | [§5.2.2](./forms.md#_5-2-2-submit-behavior) |
| `139-get-unwrap-with-parentheses.kumiki` | slot, reducer, tile | stdlib | [§2.2.4](./stdlib.md#_2-2-4-option-t) |
| `140-is-empty-both-spellings.kumiki` | slot, reducer, tile | stdlib | [§2.2.1](./stdlib.md#_2-2-1-map-k-v) |
| `141-el-kebab-prop.kumiki` | type, slot, reducer, tile | core | [§1.6.5](./language.md#_1-6-5-positional-binding) |
| `142-tile-body-own-scope.kumiki` | type, slot, reducer, tile | core | [§1.7.2](./language.md#_1-7-2-invariants) inv. 1 |
| `143-fn-positional-arguments.kumiki` | slot, reducer, fn, tile | core | [§1.6.5](./language.md#_1-6-5-positional-binding) |
| `144-builtin-effect-input.kumiki` | slot, reducer, tile | stdlib | [§2.6](./stdlib.md#_2-6-standard-effects) |
| `145-receiver-members.kumiki` | slot, reducer, tile | stdlib | [§2.2.3](./stdlib.md#_2-2-3-list-t) |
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
| `204-input-props-rendered.kumiki` | slot, reducer, tile | stdlib | [§2.3.4](./stdlib.md#_2-3-4-input-elements) [§2.3.5](./stdlib.md#_2-3-5-forms) |
| `216-selector-id-descendants.kumiki` | slot, reducer, tile | core | [§1.6.2](./language.md#_1-6-2-selectors) |
<!-- examples:end -->
:::
