# 9.3 `kumiki fix` {#fix}

`kumiki fix` repairs the errors and the warnings whose repair can be decided from the program alone.

```
$ kumiki fix app.kumiki
error E0103 undef-ref at 3:29: Reference to undefined name "tods"
  fix: replace "tods" with "todos" at 3:29 in reducer.add
```

| Command line | What it does |
|---|---|
| `kumiki fix app.kumiki` | Prints each diagnostic and its repair |
| `kumiki fix app.kumiki E0103` | The same, for one code |
| `kumiki fix app.kumiki --apply` | Writes the repairs |
| `kumiki fix app.kumiki --auto-patch add-adds-one` | Prints [the repair that makes a failed test pass](#auto-patch) |
| `kumiki fix app.kumiki --auto-patch add-adds-one --apply` | Writes it |

The exit code is 0 when the program has no error, or the named test passes, as the command ends. Otherwise it is 1. Without `--apply` nothing is written.

A repair that would add an error is not written. Without `--apply`, it is marked as `refused`, with the error.

```
error E0103 undef-ref at 3:39: Reference to undefined name "cont"
  refused: replace "cont" with "count" at 3:39 in reducer.reset (it would add 1 error)
    new: error E0201 type-mismatch at 3:39: Expected Int but got Text
```

A repair of a definition that another agent has [locked](./log.md#lock) is refused too.

A warning is repaired only when its code is given, as in `kumiki fix app.kumiki W0232 --apply`.

## 9.3.1 Codes That Can Be Repaired {#codes}

| Code | Repair |
|---|---|
| E0102 E0103 E0104 E0105 E0106 E0107 E0108 E0116 E0117 E0118 E0209 E0211 E0216 E0251 E0801 | Changes the name to [the closest one](#close-name) that is defined |
| E0103 E0105 E0108 E0117 E0801 | Changes [a name of another language](#other-names) to the one it has in Kumiki |
| E0302 | Changes the capability to the closest one that exists |
| E0104 | Adds the `()` of a call to an `effect` in the `init` of the `app` |
| E0211 | Changes the `id` of an element to [`Tile#id`](../language/reducers.md#selectors) |
| E0119 | Changes `$route` to `route` |
| E0129 | Moves the `text=` of an element such as `button` to the place where it is shown, or removes what is not shown |
| E0218 | Adds `.keys` to a `Map`, and `.to-list` to a `Set` |
| E0301 | Adds the capability to the `caps` of the `app` |
| E0714 | Changes the name of the section to the closest one |
| E0208 E0209 W0219 | Puts an inner `match` in `( )` or `{ }`, so that the branch belongs to the outer one |
| W0232 | Adds a branch `-> ()` for each value left out, unless they are more than 8 |
| W0236 | Adds `decode: Decoder.Json(T)` to the request, or `decode: Decoder.Bytes` when the response is a `Bytes` |
| W0239 | Puts a body in `{ }`, so that the statement laid out after it is not part of it |
| W0241 | Writes the name of the header in small letters |

Each code is defined in [Error Codes](../errors/diagnostics.md#codes).

### The Closest Name {#close-name}

A name is close when at most 2 letters, or at most a quarter of its letters, are added, removed or changed. When two names are equally close, nothing is repaired, and both are printed, unless one has the same letters in another order.

For a `tile`, a type, a field and a method, a name is closer: at most a third of its letters differ, or its letters are in another order. A difference in case, `-` or `_` alone does not count, so `startsWith` is `starts-with`.

### Names of Other Languages {#other-names}

These names are answered by what they are called in Kumiki, in the message and by the repair. Case, `-` and `_` do not count here either.

<!-- names:start -->

| Written | In Kumiki |
|---|---|
| `.toLowerCase` `.toLower` `.lowercase` `.downcase` | `.lower` |
| `.toUpperCase` `.toUpper` `.uppercase` `.upcase` | `.upper` |
| `.hasPrefix` | `.starts-with` |
| `.hasSuffix` | `.ends-with` |
| `.strip` | `.trim` |
| `.substring` `.substr` | `.slice` |
| `.toString` `.toText` `.str` | `.show` |
| `.toNumber` | `.parse-int` `.parse-float` |
| `.toInt` | `.to-int` `.parse-int` |
| `.toFloat` | `.to-float` `.parse-float` |
| `.encodeURIComponent` | `.url-encode` |
| `.append` `.pushBack` | `.push` |
| `.unshift` `.pushFront` | `.prepend` |
| `.extend` `.concatenate` | `.concat` |
| `.reduce` `.foldl` `.foldLeft` `.inject` | `.fold` |
| `.includes` `.include` `.contains` `.has` `.member` | `.contains` `.has` |
| `.first` | `.head` |
| `.rest` | `.tail` |
| `.distinct` `.uniq` `.dedupe` | `.unique` |
| `.count` `.len` `.length` `.size` | `.length` `.size` |
| `.toArray` `.collect` | `.to-list` |
| `.andThen` `.chain` `.bind` | `.flat-map` |
| `.set` `.put` | `.insert` |
| `.delete` `.del` | `.remove` |
| `.intersection` | `.intersect` |
| `.difference` | `.diff` |
| `.unwrap` `.unwrapOr` `.getOrElse` `.orElse` `.valueOr` `.withDefault` | `.get-or` |
| `.unwrapErr` | `.get-err` |
| `.isPresent` `.isJust` | `.is-some` |
| `.isAbsent` `.isNothing` | `.is-none` |
| `.any` `.some` `.exists` | `.find(…).is-some` |
| `.every` `.all` | `.find(!(…)).is-none` |
| `.take` | `.slice(0, n)` |
| `.drop` `.skip` | `.slice(n)` |
| `String` `Str` | `Text` |
| `Boolean` | `Bool` |
| `Integer` `Long` | `Int` |
| `Double` `Decimal` | `Float` |
| `Number` | `Int` `Float` |
| `Void` | `Unit` |
| `Array` `Vec` `Vector` `Seq` | `List` |
| `Dict` `Dictionary` `HashMap` | `Map` |
| `HashSet` | `Set` |
| `Maybe` `Optional` | `Option` |
| `Either` | `Result` |
| `Date` `DateTime` `Timestamp` `Instant` | `Time` |
| `checkbox` | `check` |
| `div` `container` `view` `wrapper` | `box` |
| `col` `vstack` | `column` |
| `hstack` | `row` |
| `section` `header` `footer` `main` `nav` `aside` `sidebar` `article` | `region` |
| `hr` `separator` | `divider` |
| `p` `span` `paragraph` | `text` |
| `h1` `h2` `h3` `h4` `h5` `h6` `title` | `heading` |
| `a` `anchor` | `link` |
| `img` `picture` | `image` |
| `btn` | `button` |
| `textfield` `textinput` `textbox` | `input` |
| `dropdown` `combobox` | `select` |
| `toggle` | `switch` |
| `range` | `slider` |
| `ul` `ol` | `list` |
| `li` | `list-item` |
| `thead` | `table-head` |
| `tbody` | `table-body` |
| `tr` | `table-row` |
| `td` `th` | `table-cell` |
| `dialog` | `modal` |
| `sheet` | `drawer` |
| `snackbar` | `toast` |
| `accordion` `disclosure` | `details` |
| `loader` `loading` | `spinner` |
| `outlet` `routerOutlet` | `route-outlet` |
| `none` `nothing` `nil` `undefined` | `None` |
| `minLength` `minLen` `lenMin` `lenGe` | `len-gt(N - 1)` |
| `maxLength` `maxLen` `lenMax` `lenLe` | `len-lt(N + 1)` |
| `length` `len` | `len-eq` |
| `notEmpty` `required` | `nonempty` |
| `min` `max` `range` | `between` |
| `pattern` `matches` `match` `regexp` | `regex` |
| `enum` `in` | `one-of` |
| `http.fetch` `http.request` | `http.get` |
| `http.update` | `http.put` `http.patch` |
| `storage.get` `localStorage.get` `localStorage.read` | `storage.read` |
| `storage.set` `storage.save` `localStorage.set` `localStorage.write` | `storage.write` |
| `sessionStorage.get` `sessionStorage.read` | `session.read` |
| `sessionStorage.set` `sessionStorage.write` | `session.write` |
| `indexedDb.read` `idb.read` | `indexed.read` |
| `indexedDb.write` `idb.write` | `indexed.write` |
| `indexedDb.delete` `idb.delete` | `indexed.delete` |
| `nav.navigate` `nav.go` `router.push` | `nav.push` |
| `clipboard.copy` | `clipboard.write` |
| `file.download` `file.write` `fs.write` `download.file` | `file.save` |
| `toast.show` `notification.send` `notification.push` | `notification.show` |
| `console.log` `log.info` | `log.write` |
| `geolocation.read` `geo.get` | `geo.read` |

<!-- names:end -->

Where the right side has two names, the one that the type of the value has is taken. An expression is shown and not written, and so is a method that takes other arguments than the ones given, as `.get-or` does for `.unwrap()`.

## 9.3.2 Repair from a Failed Test {#auto-patch}

`--auto-patch` runs a [`test`](../testing/tests.md), and looks for a value in the program that makes it pass.

| How the test fails | Repair |
|---|---|
| A text, a number or a `Bool` differs, and the actual value is written in one place of what the test uses | Changes it there to the expected value |
| A number that a `reducer` wrote differs, and the `reducer` has the form `count := count + 1`, `- 1` or `* 1` | Changes the number that is added, subtracted or multiplied |

- A test is never changed. Only what the test uses is: the definition it is of, then those that one refers to, and so on.
- A repair is taken only when the named test passes with it and every other test that passed still does. Otherwise the next one is tried.
- Without `--apply`, the repairs are tried in the same way, and the one that would be written is printed.
- When no repair is taken, each one that was tried is printed with the reason. When there is none to try, the difference is.

```
$ kumiki fix app.kumiki --auto-patch adds-two
proposed fix for "adds-two", with which it passes (dry-run):
  replace n := n + 1 with n := n + 2 at 3:39 in reducer.inc
```
