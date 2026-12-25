# Feature Catalog

English · [日本語](./README.ja.md)

Minimal examples, one feature per file. Each file is a self-contained, working Kumiki app, with parsing, type checking, and build verified in CI.

The tables below are a curated tour grouped by topic, not a directory listing. The complete list of the examples here is the examples table in the [spec index](../../../docs/spec/index.md). The docs build, which CI runs, fails when that table does not list exactly the `.kumiki` files, and program directories, in `packages/examples/features/`.

## Language core

| Example | Contents |
|---|---|
| [01-slot-and-reducer](./01-slot-and-reducer.kumiki) | The basic cycle of slot (state) + reducer (update) + tile (render) |
| [307-multi-subscribe](./307-multi-subscribe.kumiki) | two reducers on one event both fire, in definition order: the second reads what the first wrote |
| [02-nominal-type](./02-nominal-type.kumiki) | nominal types and `between` refinement |
| [91-conjoined-refinements](./91-conjoined-refinements.kumiki) | several `where` predicates on one type, and which one a rejection names |
| [103-generic-alias-refinement](./103-generic-alias-refinement.kumiki) | a `where` on a generic alias (`type NonEmpty(T) = T where nonempty`) gates the slot, with its argument's predicates first |
| [104-nested-refinements](./104-nested-refinements.kumiki) | a `where` on a record field, a union payload or a container element gates the slot, and the rejection names the path |
| [03-union-and-match](./03-union-and-match.kumiki) | union types and the `match` expression |
| [04-record-and-copy](./04-record-and-copy.kumiki) | record types and `.copy(field=value)` immutable update |
| [05-pure-fn](./05-pure-fn.kumiki) | pure functions `fn` (don't read slots) |
| [06-if-expression](./06-if-expression.kumiki) | `if ... then ... else` as a value |
| [453-program-in-several-files](./453-program-in-several-files.kumiki) | a directory whose name ends in `.kumiki` is one program: its files share one namespace, with no imports |

## Collections and standard library

| Example | Contents |
|---|---|
| [07-list](./07-list.kumiki) | `List`'s `.map` / `.filter` / `for` |
| [08-map](./08-map.kumiki) | `Map`'s insert / get-or / keys |
| [09-set](./09-set.kumiki) | `Set`'s toggle / has |
| [10-option](./10-option.kumiki) | `Option`'s Some / None |
| [11-time-and-duration](./11-time-and-duration.kumiki) | `Time` / `Duration` arithmetic |
| [22-result](./22-result.kumiki) | `Result`'s Ok / Err and parsing |

## UI and style

| Example | Contents |
|---|---|
| [12-layout](./12-layout.kumiki) | column / row / grid and layout props |
| [13-text-input-bind](./13-text-input-bind.kumiki) | two-way `bind` for an input field |
| [14-select](./14-select.kumiki) | select with typed options |
| [15-checkbox](./15-checkbox.kumiki) | checkbox and disabled |
| [16-conditional-ui](./16-conditional-ui.kumiki) | conditional rendering with `when(...)` |
| [17-theme](./17-theme.kumiki) | theme tokens and dynamic theme switching |
| [74-common-tile-props](./74-common-tile-props.kumiki) | the props every tile accepts (`class` / `aria` / `test-id` / `role`), the sizing shorthands, and a button that is disabled while it loads |

## App level

| Example | Contents |
|---|---|
| [18-routing](./18-routing.kumiki) | path parameters, redirects, 404 |
| [19-effect-http](./19-effect-http.kumiki) | HTTP effect and the `latest` policy |
| [20-effect-storage](./20-effect-storage.kumiki) | localStorage persistence (once / debounce) |
| [39-effect-session](./39-effect-session.kumiki) | sessionStorage persistence (per-tab; same shape as `storage-*`) |
| [21-timer](./21-timer.kumiki) | periodic execution with `timer(1s)` |
| [23-lifecycle-route-enter](./23-lifecycle-route-enter.kumiki) | `app.start` / `route.enter` |
| [92-outlet-error-boundary](./92-outlet-error-boundary.kumiki) | an `error-boundary` on a `sub-routes` shell covering the child in its `route-outlet`, and a child's own boundary winning |
| [93-panic-info](./93-panic-info.kumiki) | every field of `PanicInfo` read from an `error-boundary` fallback and from an `app.error` reducer, side by side |
| [306-app-meta-analytics](./306-app-meta-analytics.kumiki) | `app.meta` head metadata applied at mount, and `app.analytics` as the default sink for `analytics.send` |
| [46-stdlib-paren-methods](./46-stdlib-paren-methods.kumiki) | paren-form stdlib methods (`is-ok()` / `values()` / `lower()` / `sort()` etc.) + `Bytes.from-text/base64/bytes` constructors |
| [61-reserved-identifier-names](./61-reserved-identifier-names.kumiki) | names that are JS reserved words (`new` / `class` / `var`) or look like runtime internals (`_live` / `_s`) |
| [62-conditional-inline-tile-handlers](./62-conditional-inline-tile-handlers.kumiki) | a conditional swapping two inline tiles that differ only in their handler |
| [76-conditional-adds-a-universal-handler](./76-conditional-adds-a-universal-handler.kumiki) | a conditional whose later branch *adds* `onFocus` / `onBlur`, which the runtime lifts rather than any renderer |
| [86-container-selector-through-reference](./86-container-selector-through-reference.kumiki) | `ui.key` / `ui.focus` / `ui.blur` / `ui.hover` on a container whose body is a tile reference, beside the inline form of the same tree |
| [63-reducer-batch-atomicity](./63-reducer-batch-atomicity.kumiki) | a refinement rejects the whole reducer batch, and the guard to write instead |
| [90-refinement-validation](./90-refinement-validation.kumiki) | every registered predicate as a runtime check — `positive` / `negative` / `email` / `url` / `uuid` / `regex` / `one-of`, and the standard library's refined nominals |
| [105-refused-bind](./105-refused-bind.kumiki) | a bound field its refinement refuses keeps what was typed, and `error(field=…)` speaks for it |
| [132-toggle-bind](./132-toggle-bind.kumiki) | `check` / `switch` bind a `Bool` and `radio` binds one variant of a union: the box shows the slot and writes it back |
| [133-typed-input-bind](./133-typed-input-bind.kumiki) | an `input` bound to an `Int` / `Float` / `Time` slot reads its text as that type, and refuses text that is none |
| [134-record-field-bind](./134-record-field-bind.kumiki) | a `bind` into one field of a record slot is judged at that field, so a failing sibling does not refuse it |
| [135-form-submit-gate](./135-form-submit-gate.kumiki) | a form submits only while every field bound inside it shows a valid value — a failing default or a refused edit holds it back |
| [308-signup-form](./308-signup-form.kumiki) | a signup form validated by its record type: refinements on the fields, `error(field=…)` per field, and a reducer that only ever reads a valid record |
| [136-submit-button-click](./136-submit-button-click.kumiki) | a submit button with a click reducer runs it and still submits its form; `type="button"` is what keeps a button from submitting |
| [64-init-slot-argument](./64-init-slot-argument.kumiki) | `app.init` firing an effect with a slot reference as its argument |
| [65-prefers-dark](./65-prefers-dark.kumiki) | following the OS colour scheme with `prefers-dark()` |
| [66-value-types](./66-value-types.kumiki) | the shapes value-level type checking accepts, and the mistake each one used to hide |
| [87-replayed-environment-read](./87-replayed-environment-read.kumiki) | an episode records what `random()` / `now` answered, so replaying it reproduces the run |
| [88-string-formatting](./88-string-formatting.kumiki) | `fmt("{0}", …)` substitution — a repeated index, an index the arguments do not reach, and a `{` that opens no placeholder |

New questions and bugs are answered first by adding a minimal reproduction here.
