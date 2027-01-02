# Feature Catalog

English · [日本語](./README.ja.md)

Minimal examples, one feature per file. Each file is a self-contained, working Kumiki app, with parsing, type checking, and build verified in CI.

The tables below are a curated tour grouped by topic, not a directory listing. The reproduction of a bug is in [`../regressions/`](../regressions/) instead.

## Language core

| Example | Contents |
|---|---|
| [01-slot-and-reducer](./01-slot-and-reducer.kumiki) | The basic cycle of slot (state) + reducer (update) + tile (render) |
| [307-multi-subscribe](./307-multi-subscribe.kumiki) | two reducers on one event both fire, in definition order: the second reads what the first wrote |
| [06-nominal-type](./06-nominal-type.kumiki) | nominal types and `between` refinement |
| [08-conjoined-refinements](./08-conjoined-refinements.kumiki) | several `where` predicates on one type, and which one a rejection names |
| [09-union-and-match](./09-union-and-match.kumiki) | union types and the `match` expression |
| [10-record-and-copy](./10-record-and-copy.kumiki) | record types and `.copy(field=value)` immutable update |
| [04-pure-fn](./04-pure-fn.kumiki) | pure functions `fn` (don't read slots) |
| [06-if-expression](./06-if-expression.kumiki) | `if ... then ... else` as a value |
| [98-program-in-several-files](./98-program-in-several-files.kumiki) | a directory whose name ends in `.kumiki` is one program: its files share one namespace, with no imports |

## Collections and standard library

| Example | Contents |
|---|---|
| [13-list](./13-list.kumiki) | `List`'s `.map` / `.filter` / `for` |
| [15-map](./15-map.kumiki) | `Map`'s insert / get-or / keys |
| [16-set](./16-set.kumiki) | `Set`'s toggle / has |
| [10-option](./10-option.kumiki) | `Option`'s Some / None |
| [11-time-and-duration](./11-time-and-duration.kumiki) | `Time` / `Duration` arithmetic |
| [18-result](./18-result.kumiki) | `Result`'s Ok / Err and parsing |

## UI and style

| Example | Contents |
|---|---|
| [24-layout](./24-layout.kumiki) | column / row / grid and layout props |
| [13-text-input-bind](./13-text-input-bind.kumiki) | two-way `bind` for an input field |
| [14-select](./14-select.kumiki) | select with typed options |
| [15-checkbox](./15-checkbox.kumiki) | checkbox and disabled |
| [05-conditional-ui](./05-conditional-ui.kumiki) | conditional rendering with `when(...)` |
| [17-theme](./17-theme.kumiki) | theme tokens and dynamic theme switching |
| [26-common-tile-props](./26-common-tile-props.kumiki) | the props every tile accepts (`class` / `aria` / `test-id` / `role`), the sizing shorthands, and a button that is disabled while it loads |

## App level

| Example | Contents |
|---|---|
| [63-routing](./63-routing.kumiki) | path parameters, redirects, 404 |
| [75-effect-http](./75-effect-http.kumiki) | HTTP effect and the `latest` policy |
| [86-browser-storage](./86-browser-storage.kumiki) | localStorage persistence (once / debounce) |
| [39-effect-session](./39-effect-session.kumiki) | sessionStorage persistence (per-tab; same shape as `storage-*`) |
| [38-timer](./38-timer.kumiki) | periodic execution with `timer(1s)` |
| [23-lifecycle-route-enter](./23-lifecycle-route-enter.kumiki) | `app.start` / `route.enter` |
| [92-panic-boundary](./92-panic-boundary.kumiki) | every field of `PanicInfo` read from an `error-boundary` fallback and from an `app.error` reducer, side by side |
| [73-app-meta-analytics](./73-app-meta-analytics.kumiki) | `app.meta` head metadata applied at mount, and `app.analytics` as the default sink for `analytics.send` |
| [03-reducer-batch-atomicity](./03-reducer-batch-atomicity.kumiki) | a refinement rejects the whole reducer batch, and the guard to write instead |
| [07-refinement-validation](./07-refinement-validation.kumiki) | every registered predicate as a runtime check — `positive` / `negative` / `email` / `url` / `uuid` / `regex` / `one-of`, and the standard library's refined nominals |
| [refused-bind](./refused-bind.kumiki) | a bound field its refinement refuses keeps what was typed, and `error(field=…)` speaks for it |
| [42-choice-controls](./42-choice-controls.kumiki) | `check` / `switch` bind a `Bool` and `radio` binds one variant of a union: the box shows the slot and writes it back |
| [41-input-bind](./41-input-bind.kumiki) | an `input` bound to an `Int` / `Float` / `Time` slot reads its text as that type, and refuses text that is none |
| [48-signup-form](./48-signup-form.kumiki) | a signup form validated by its record type: refinements on the fields, `error(field=…)` per field, and a reducer that only ever reads a valid record |
| [74-init-slot-argument](./74-init-slot-argument.kumiki) | `app.init` firing an effect with a slot reference as its argument |
| [prefers-dark](./prefers-dark.kumiki) | following the OS colour scheme with `prefers-dark()` |
| [21-string-formatting](./21-string-formatting.kumiki) | `fmt("{0}", …)` substitution — a repeated index, an index the arguments do not reach, and a `{` that opens no placeholder |

A question this catalog does not answer is answered by adding a minimal example here. A bug is answered by adding a minimal reproduction to [`../regressions/`](../regressions/).
