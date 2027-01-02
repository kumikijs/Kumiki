# Feature Catalog

English · [日本語](./README.ja.md)

One feature in each example, as a small app that runs by itself. CI checks, builds and mounts every one, and plays the scenarios beside it.

The numbers run by topic, and the [playground](../../../docs/guide/playground.md) lists the examples in the same order. The reproduction of a bug is in [`../regressions/`](../regressions/) instead.

## State and reducers

| Example | Contents |
|---|---|
| [01-slot-and-reducer](./01-slot-and-reducer.kumiki) | the cycle of a slot, a reducer that writes it and a tile that shows it |
| [02-which-reducers-run](./02-which-reducers-run.kumiki) | which reducers a click runs (`Tile#id`), and in what order |
| [03-reducer-batch-atomicity](./03-reducer-batch-atomicity.kumiki) | the writes of a reducer land together or not at all |
| [04-pure-fn](./04-pure-fn.kumiki) | a `fn` answers from its arguments alone |
| [05-conditional-ui](./05-conditional-ui.kumiki) | `if … then … else …` as an expression, and `when` |
| [99-a-variant-with-nothing-to-show](./99-a-variant-with-nothing-to-show.kumiki) | `()`, the arm of a `match` or the branch of an `if` with nothing to show or do |

## Types

| Example | Contents |
|---|---|
| [06-nominal-type](./06-nominal-type.kumiki) | a `nominal` type, and a range its values stay in |
| [07-refinement-validation](./07-refinement-validation.kumiki) | each refinement predicate, refused in a reducer and in a `bind` |
| [08-conjoined-refinements](./08-conjoined-refinements.kumiki) | several `where` on one type |
| [09-union-and-match](./09-union-and-match.kumiki) | a union type and `match` |
| [10-record-and-copy](./10-record-and-copy.kumiki) | a record and `.copy(field=value)` |
| [11-self-reference](./11-self-reference.kumiki) | what to write in place of a definition that uses itself |
| [12-value-equality](./12-value-equality.kumiki) | `==`, `contains` and `unique` compare by value |

## Values

| Example | Contents |
|---|---|
| [13-list](./13-list.kumiki) | a `List`: `map`, `filter`, `fold`, `sort-by`, `slice`, `zip` and `for` |
| [14-index-a-list](./14-index-a-list.kumiki) | `to-map`, `group-by` and `to-set`, and the same in a loop |
| [15-map](./15-map.kumiki) | a `Map`: writing, reading and removing an entry |
| [16-set](./16-set.kumiki) | a `Set`: `toggle` and `has` |
| [17-option](./17-option.kumiki) | an `Option`: `match`, `get-or`, and writing through `.get` |
| [18-result](./18-result.kumiki) | a `Result`, and the reason it carries |
| [19-parse-by-base](./19-parse-by-base.kumiki) | `T.parse(text)` for each kind of type |
| [20-int-float-math](./20-int-float-math.kumiki) | rounding, roots, powers and `random()` |
| [21-string-formatting](./21-string-formatting.kumiki) | `fmt("{0}", …)` |
| [22-time-and-duration](./22-time-and-duration.kumiki) | `now`, `Duration`, `Time.parse` and `format` |
| [23-bytes-show-base64](./23-bytes-show-base64.kumiki) | `Bytes` and its base64 text |

## Tiles

| Example | Contents |
|---|---|
| [24-layout](./24-layout.kumiki) | `row`, `column`, `grid` and `overlay` |
| [25-builtin-tiles](./25-builtin-tiles.kumiki) | a tour of the built-in tiles |
| [26-common-tile-props](./26-common-tile-props.kumiki) | the props every tile takes |
| [27-handler-on-a-user-tile](./27-handler-on-a-user-tile.kumiki) | calling a tile of the program with a handler |
| [28-keyed-list-identity](./28-keyed-list-identity.kumiki) | `key`, which keeps a row's elements as a list changes |
| [29-markdown](./29-markdown.kumiki) | `markdown` |
| [115-a-table-with-headers](./115-a-table-with-headers.kumiki) | a `table` with a `caption`, and the headers of its columns and rows |
| [30-loading-list-and-menu](./30-loading-list-and-menu.kumiki) | `skeleton`, `scroll` and a placed `popover` |
| [31-toast-stack](./31-toast-stack.kumiki) | toasts: how long they stay, and dismissing them |
| [111-a-dialog-with-a-look](./111-a-dialog-with-a-look.kumiki) | a `modal` with a size, a color and a padding of its own |
| [116-tabs-for-the-keyboard](./116-tabs-for-the-keyboard.kumiki) | tabs with `tab-stop`: one stop of the Tab key, and arrows that choose among them |
| [117-a-menu-for-the-keyboard](./117-a-menu-for-the-keyboard.kumiki) | a menu in a `popover`, which takes the focus and gives it back |
| [118-what-a-scenario-sends](./118-what-a-scenario-sends.kumiki) | the effects that a step of a scenario sends, and where it goes |
| [119-time-in-a-test](./119-time-in-a-test.kumiki) | a test and a scenario that give the time, a random number and an ID |
| [32-modal-holds-the-focus](./32-modal-holds-the-focus.kumiki) | a `modal` and the focus in it |
| [33-dismiss-a-drawer-or-a-popover](./33-dismiss-a-drawer-or-a-popover.kumiki) | closing a `drawer` or a `popover` with Escape or a click outside |
| [112-what-a-button-is-for](./112-what-a-button-is-for.kumiki) | an explanation of a button or an icon, by a `tooltip` |
| [113-ask-before-deleting](./113-ask-before-deleting.kumiki) | `confirm`, and the value that the reducer of its answer is handed |
| [34-existing-dom-contract](./34-existing-dom-contract.kumiki) | elements and `data-*` attributes another stylesheet expects |

## Events

| Example | Contents |
|---|---|
| [35-ui-events](./35-ui-events.kumiki) | `ui.key`, `ui.focus`, `ui.blur` and `ui.hover` |
| [36-event-payload-types](./36-event-payload-types.kumiki) | what `$event` and `$el` hold, for each control |
| [37-enter-sends-a-message](./37-enter-sends-a-message.kumiki) | Enter sends a message, and not the Enter of an input method |
| [101-keys-of-a-trigger](./101-keys-of-a-trigger.kumiki) | Enter sends, Shift+Enter breaks the line, and a shortcut of the whole page |
| [38-timer](./38-timer.kumiki) | `timer(1s)`, a pause, and `stop-timer` |
| [39-lifecycle-events](./39-lifecycle-events.kumiki) | the events of the app, its tiles and its routes |
| [40-save-as-the-page-closes](./40-save-as-the-page-closes.kumiki) | a debounced save is made as the page closes |

## Forms

| Example | Contents |
|---|---|
| [41-input-bind](./41-input-bind.kumiki) | `bind` on a text, a number and a date |
| [100-optional-fields](./100-optional-fields.kumiki) | a number and a date that may be left empty |
| [42-choice-controls](./42-choice-controls.kumiki) | `check`, `switch`, `radio` and `select` |
| [43-bind-through-index](./43-bind-through-index.kumiki) | `bind` to an item of a `List` or a `Map` |
| [44-editable-lines](./44-editable-lines.kumiki) | `editable`, and the line breaks in it |
| [45-inline-edit](./45-inline-edit.kumiki) | a title edited in place |
| [46-file-upload-preview](./46-file-upload-preview.kumiki) | a picked file, shown before it is uploaded |
| [47-form-submit](./47-form-submit.kumiki) | what submits a form, and `novalidate` |
| [48-signup-form](./48-signup-form.kumiki) | a form its record type validates |
| [49-add-and-clear-a-form](./49-add-and-clear-a-form.kumiki) | a form that adds to a list and is cleared |
| [50-password-confirmation](./50-password-confirmation.kumiki) | two fields that have to agree |
| [51-required-controls](./51-required-controls.kumiki) | `required`, `min`, `max`, `pattern` and `auto-focus` |
| [52-every-control-has-a-name](./52-every-control-has-a-name.kumiki) | the ways to name a control |

## Style

| Example | Contents |
|---|---|
| [53-theme-switch](./53-theme-switch.kumiki) | two themes, `prefers-dark()` and the switch between them |
| [114-a-theme-on-another](./114-a-theme-on-another.kumiki) | a theme that has the tokens of another, but for its own colors |
| [54-theme-tokens](./54-theme-tokens.kumiki) | theme values by name, in props and in `style` |
| [55-font-weights](./55-font-weights.kumiki) | `weight`, `bold` and `italic` |
| [56-icon-set](./56-icon-set.kumiki) | `icon`, and the icons of a theme |
| [57-state-styles](./57-state-styles.kumiki) | a style for `hover`, `focus` and the other states |
| [58-responsive-breakpoints](./58-responsive-breakpoints.kumiki) | props that differ by the width of the window |
| [59-shown-by-width](./59-shown-by-width.kumiki) | `hidden` at some widths |
| [60-a-page-to-the-edges](./60-a-page-to-the-edges.kumiki) | a `page` with no padding of its own |
| [61-motion](./61-motion.kumiki) | `motion`: an animation by name |
| [62-transition-in-and-out](./62-transition-in-and-out.kumiki) | `transition`, on the way in and on the way out |

## Routing

| Example | Contents |
|---|---|
| [63-routing](./63-routing.kumiki) | path parameters, redirects and `/404` |
| [64-nested-routes](./64-nested-routes.kumiki) | `sub-routes` and `route-outlet()` |
| [65-navigate-fills-each-path-name](./65-navigate-fills-each-path-name.kumiki) | `navigate` with the names of a path |
| [66-leaving-the-app](./66-leaving-the-app.kumiki) | a link and a `navigate` to another origin |
| [67-one-page-reads-its-url](./67-one-page-reads-its-url.kumiki) | the query and the hash of an app of one page |
| [68-link-prefetch](./68-link-prefetch.kumiki) | loading a page's data before its link is followed |
| [69-scroll-restoration](./69-scroll-restoration.kumiki) | where a page is scrolled to, and `scroll-to` |
| [70-confirm-leave-guard](./70-confirm-leave-guard.kumiki) | asking before a page is left |
| [71-sign-in-guard](./71-sign-in-guard.kumiki) | a page that wants a sign-in |
| [72-page-titles](./72-page-titles.kumiki) | the document's title, page by page |
| [73-app-meta-analytics](./73-app-meta-analytics.kumiki) | `app.meta` and `app.analytics` |
| [120-what-a-shared-link-shows](./120-what-a-shared-link-shows.kumiki) | the description, the picture and the address a page has where it is shared, and its language |

## Effects

| Example | Contents |
|---|---|
| [74-init-slot-argument](./74-init-slot-argument.kumiki) | the effects that run as the app starts |
| [75-effect-http](./75-effect-http.kumiki) | a request, and a page for each state of it |
| [76-http-query-string](./76-http-query-string.kumiki) | the `query` of a request |
| [77-http-body-variants](./77-http-body-variants.kumiki) | the `body` of a request |
| [78-http-error-body](./78-http-error-body.kumiki) | what a failed request says |
| [79-json-an-api-writes](./79-json-an-api-writes.kumiki) | the JSON an API reads and writes |
| [80-http-config-from-slots](./80-http-config-from-slots.kumiki) | `app.http`: what every request has in common |
| [102-what-to-do-on-a-status](./102-what-to-do-on-a-status.kumiki) | a token renewed when a request is refused, and one reducer for every server error |
| [103-several-values-under-one-key](./103-several-values-under-one-key.kumiki) | repeated keys in a URL, and several files sent under one field name |
| [104-field-errors-from-a-server](./104-field-errors-from-a-server.kumiki) | the errors a server gives in JSON, each beside its field |
| [105-headers-of-a-response](./105-headers-of-a-response.kumiki) | the headers of a response: a count of pages, and when to try again |
| [106-running-effect](./106-running-effect.kumiki) | asking an effect whether it is running, and `policy=skip-while-running` |
| [107-shared-request](./107-shared-request.kumiki) | `policy=share`: one request for two parts of a page, and a refetch |
| [81-effect-cancel](./81-effect-cancel.kumiki) | cancelling a request |
| [108-streamed-answer](./108-streamed-answer.kumiki) | `out=Stream(T, E)`: an answer shown while the server writes it, and a button that stops it |
| [110-live-room](./110-live-room.kumiki) | `socket.connect` and `socket.send`: a chat room that opens a lost connection again |
| [82-debounced-search](./82-debounced-search.kumiki) | a search that waits for the typing to pause |
| [83-effect-policy-queue](./83-effect-policy-queue.kumiki) | `policy=queue` |
| [84-a-result-carries-its-input](./84-a-result-carries-its-input.kumiki) | the input an effect's result comes back with |
| [85-optimistic-update](./85-optimistic-update.kumiki) | a change shown before the server has answered |
| [86-browser-storage](./86-browser-storage.kumiki) | `storage.*` and `session.*` |
| [87-stored-by-an-older-type](./87-stored-by-an-older-type.kumiki) | reading what an earlier release stored |
| [109-two-tabs-in-step](./109-two-tabs-in-step.kumiki) | `storage.watch`: a list kept in step between two tabs |
| [88-effect-indexed-db](./88-effect-indexed-db.kumiki) | `indexed.*` |
| [89-copy-a-text](./89-copy-a-text.kumiki) | `clipboard.write` |
| [90-where-the-device-is](./90-where-the-device-is.kumiki) | `geo.read` |
| [121-save-a-file](./121-save-a-file.kumiki) | `file.save`, which saves a text the app made as a file: here a CSV |
| [91-custom-capability](./91-custom-capability.kumiki) | a capability of the program's own |

## Failures and tests

| Example | Contents |
|---|---|
| [92-panic-boundary](./92-panic-boundary.kumiki) | `error-boundary`, `app.error` and `PanicInfo` |
| [93-tests](./93-tests.kumiki) | `reducer-test` and `tile-test` |
| [94-property-test](./94-property-test.kumiki) | `property-test` |
| [95-mock-a-standard-effect](./95-mock-a-standard-effect.kumiki) | mocking a standard effect |
| [96-route-in-tests](./96-route-in-tests.kumiki) | a route in a test |
| [97-episode-test](./97-episode-test.kumiki) | `episode-test`: replaying a recorded log |

## Programs

| Example | Contents |
|---|---|
| [98-program-in-several-files](./98-program-in-several-files.kumiki/) | one program in a directory of files |

If an example can answer your question with a few more lines, add them there. If none can, add one under the next free number, with a row here.
