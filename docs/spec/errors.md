# Error Code Specification

The diagnostics reported by the Kumiki compiler (`@kumikijs/compiler`) split into two families: **parse errors** and **type-check errors**. This document enumerates both normatively. If a code is added or changed on the implementation side, this document must be updated at the same time.

## The Form of an Error

A type-check error is represented as a `KumikiError`:

```ts
type KumikiError = {
  code: string;     // a stable identifier such as "E0103"
  kind: string;     // a machine-readable classification such as "undef-slot"
  message: string;  // a human-facing message (includes the target name)
  pos: Pos;         // { line, col }, and `file` when the program has several
  severity?: "error" | "warning"; // omitted ⇒ "error"
  unrendered?: "positional" | "text-prop" | "text-shadowed" | "positional-bound" | "text-bound"; // E0129 only
  accessor?: "keys" | "to-list";  // E0218 only
  endedScope?: NestedScopeKind;   // E0103 only: the scope that declared the name ended before the read
  laterScope?: NestedScopeKind;   // E0103 only: the scope that declares the name begins after the read
  namesInScope?: readonly string[]; // E0103 only: the names bound where the undefined one is written
  untaggedType?: string;          // E0116 `undef-variant` only: the type declared where the tag is written, which is no union
  nearestSection?: string;        // E0714 only: the one section to rename the key to
  missingArms?: readonly string[]; // W0232 only: the pattern of each value no arm matches
  decoder?: string;                // W0236 only: the decoder to write in the request at `pos`
  didYouMean?: readonly string[];  // E0103, E0105, E0108, E0117 and E0801 only: the names the one written may stand for
  followsFrom?: string;           // E0801 in `check --json` only: the code of the diagnostic this one repeats, left out by a narrowing flag
};

type NestedScopeKind = "if" | "for" | "match" | "let-in" | "for-expr" | "match-expr";
```

`code` is a permanent contract; once assigned, its meaning does not change. `kind` is a sub-classification under the same `code`, used to branch diagnostic logic. `severity` defaults to `"error"`: a missing field means the same as `"error"` for backward compatibility with existing diagnostics. The `"warning"` tier is non-fatal — it is surfaced to stderr (CLI) and to Rollup's `this.warn` (Vite) but does not change the exit code or block the build.

A diagnostic that `kumiki fix` answers with another name (`E0102` to `E0107`, `E0116` to `E0118`, `E0209`, `E0211`, `E0216`) has its `pos` at the first character of the name it is about, wherever that is written: after the `test` line that a `reducer-test` stands under, at the slot of `user.name := …`, inside the quotes of `motion: "fadeIn"`. So an editor can underline it, and `kumiki fix` replaces the text at `pos` and no other. A member (`E0108`, `E0801`) is reported at the start of the expression it is read of, and the patch replaces the member's name. Of another code, `pos` is where its own entry says, or at the expression, clause or definition that holds the name: an unknown capability (`E0302`) is reported at its `app`.

`kumiki check` prints each diagnostic as one line that leads with its severity: `<severity> <code> <kind> at <line>:<col>: <message>`, as in `error E0103 undef-ref at 4:30: Reference to undefined name "totl"` or `warning W0212 ui-event-tile-mismatch at 2:17: …`. In a program of several files ([Language §1.1.2](./language.md#_1-1-2-the-files-of-a-program)) the place opens with the file, `at tasks/task.kumiki:4:30`, and the line is the line in it. The word is the `severity` field, so a reader tells an advisory diagnostic from a failure without knowing what a code's first letter stands for. `build`, `test`, `smoke`, `run` and `replay` print a diagnostic in the same form. So does `fix`, for every diagnostic it lists, each at the start of its line: the diagnostic a patch is proposed for, with the edit indented under it as `fix: …`; an error it has no patch for, followed by `[<reason>]`; the errors that remain; the warnings; and under `--auto-patch`, the compile errors and the errors a refused patch would introduce. The MCP `kumiki_fix` dry run lists them the same way, with `(no auto-patch)` after an error it has no patch for. The MCP tools that answer in JSON carry `severity` on each diagnostic instead.

A parse error is `throw`n as a `ParseError` (`message` + `pos`), and a lexical one as a `LexError`. Neither carries a `code`: the stage stops at the first error, so there is no set of diagnostics for one to index into. A tool whose output *is* such a set — the report of a build, which `kumiki build` prints as it prints the checker's diagnostics, `kumiki fix`'s rollback report, the MCP tools' JSON envelope — synthesizes [E0000](#e0000-parse-error) so that "no diagnostics" keeps meaning "clean". Every diagnostic in the JSON of `kumiki check --json` or of an MCP tool carries `severity`, never omitted, so a client never has to know the default above, and has its position as `line` and `col`. `kumiki check --json` adds the `file` and the `definition` each one is in ([AI Editing §9.6](./ai-edit.md#_9-6-error-codes-and-automatic-repair)).

The checker's codes come from `packages/compiler/src/typecheck.ts` and the modules under `packages/compiler/src/typecheck/`; `E0000` is built by `parseFailure` in `packages/compiler/src/compile.ts`, which the tools named above call.

Some diagnostics also carry a field that says which repair applies, or that none does, and `kumiki fix` reads that field, not the message, to choose it: `unrendered` on [E0129](#e0129-unrendered-arg), `accessor` on [E0218](#e0218-for-over-non-list), `endedScope` or `laterScope` on [E0103](#e0103-undef-ref-undef-slot), `untaggedType` on [E0116](#e0116-undef-call-undef-variant-undef-qualifier)'s `undef-variant`, `nearestSection` on [E0714](#e0714-test-section-unknown), `missingArms` on [W0232](#w0232-partial-match-warning), `decoder` on [W0236](#w0236-unchecked-answer-warning), and `didYouMean` on [E0103](#e0103-undef-ref-undef-slot), [E0105](#e0105-undef-tile), [E0108](#e0108-undef-member), [E0117](#e0117-undef-type) and [E0801](#e0801-undef-method). Each is absent where it does not apply, so a missing field says something too: an E0103 with neither scope field, for example, is read as a plain misspelling. `kumiki check --json` and an MCP tool carry the field on the diagnostic as it is, so a client tells which repair applies from the field instead of matching the message's wording.

## The Code System

| Band | Domain |
|---|---|
| `E00xx` | App structure (such as mandatory routing requirements) |
| `E01xx` | Name resolution (undefined references, reserved names) |
| `E02xx` | Type mismatch |
| `E03xx` | Capabilities and purity |
| `E04xx` | Motion |
| `E06xx` | reducer write rules |
| `E07xx` | Opt-in checks: accessibility (a11y), strict-icons, testing-DSL invariants |
| `E08xx` | Runtime hazards (code that compiles but breaks at runtime) |
| `W02xx` | Non-fatal warnings (build still succeeds) |

## Auto-patch Coverage

`kumiki fix` (and `kumiki fix --apply`) rewrites source deterministically for a
subset of diagnostics. All applied patches pass through a regression gate:
the composed source is re-parsed and re-typechecked before the write commits,
and the write is rolled back whenever the result introduces a new failure OR
fails to resolve any pre-existing one.

A warning is repaired only when its code is named, `kumiki fix app.kumiki W0232`: the program runs as it is written, and what the patch writes is for the author to agree to or to fill in. Without the code, `fix` names the codes among the warnings that have a repair. The gate then asks that one of those warnings is resolved and no error introduced.

A patch writes at the diagnostic's position alone. The same word elsewhere on the line, such as a reducer that has the name the body misspells a slot by, stays as it is. When the text at the position is not the name the message quotes, there is no patch.

The checker does not read what an unknown name takes, such as an effect's argument and capability, so writing the right name can show it an error there. A patch that does is left out, with the skip reason `repair-shows-an-error` (`e0714-section-has-errors` for an `E0714`), and the rest of the patches are written.

The gate asks whether a repair **introduced a failure**, not whether anything
moved, so it identifies a diagnostic by its **code, kind and message** and
compares the two sets as multisets. Position is deliberately not part of it: a
rewrite shorter than what it replaced shifts every diagnostic to its right, and
a repair that inserts lines shifts every diagnostic below it, so a
position-keyed comparison reads an untouched diagnostic as one the repair
created. A position the message itself names is left out the same way: `E0103`'s
"declared later, at 8:28" names where the declaration is, and a repair that moves
lines or columns moves that too, so the gate reads each `line:col` in a message as
any position. The message is what tells two diagnostics of one code apart, which matters
when a second repair balances the per-code counts: reword one `E0211` and
resolve one `E0119`, and counting codes alone reports a clean repair while the
reworded diagnostic is still there. Counting rather than set membership is what
lets one of two identical diagnostics count as resolved. A 1-for-1 swap like `E0301 → E0302 via a
typo` is still caught rather than accepted, because the two differ by code.

| Code | Auto-patch | Strategy |
|---|---|---|
| `E0001` | no | Which tile `/404` renders in place of a redirect, whether an entry removed from `sub-routes` is still wanted elsewhere, and which tile `/` shows are user intent. |
| `E0102` | yes | Close-name suggestion (Levenshtein ≤ 2 or ≤ 25%) against known reducer names. |
| `E0103` | yes | The one name in the diagnostic's `didYouMean`, a variant tag; without one, a close-name suggestion against known slot names, and against `fn` names (`xs.map(dobule)`) and the names bound around it (`let`, `for`, a parameter, a pattern) too where a value is read. The diagnostic carries the bound names in `namesInScope`. No patch for the target of an assignment that is a bound name, or is at least as close to one as to any slot. No patch for a name read, in the same definition, outside the scope that declares it — a reducer's `if` branch, `for` body, match arm or block, a `let … in` body, a tile's `for` body or an arm of a `match` expression — after that scope ended or before it begins (the diagnostic's `endedScope` or `laterScope` is set): the read is out of scope, not misspelled, and a renamed read can type-check and read a different value. Whether to move the declaration or the read is user intent. No patch either for a `$` name (`$1`, `$2`, `$e`, …) read where nothing in scope binds it, such as a `$1` after the fragment that bound it, in a tile that declares no `in=` or in a `fn` with no parameters, or written at the root of an assignment's target (`$el.x := …`): only a binder in scope supplies a `$` name, and no top-level definition has one, so the nearest declared name is a different value. |
| `E0104` | yes | Close-name suggestion against declared `effect` names plus the [standard effects](./stdlib.md#_2-6-standard-effects), which no program declares (scoped — a tile or slot whose name is close is not a candidate). |
| `E0105` | yes | The one name in the diagnostic's `didYouMean`: a tile the program defines, or a builtin where one can be written, the program's own first. No patch where the name is a variant tag, which is spelled right. |
| `E0107` | yes | Close-name suggestion against declared motion names. |
| `E0108`, `E0801` | yes | The one name in the diagnostic's `didYouMean`: a field or a member of the receiver that takes the arguments written. |
| `E0116` | yes | Close-name suggestion against declared `fn` names plus the built-in calls (scoped — a slot or tile whose name is close is not a candidate). `undef-variant` is suggested against the tags of every union the program writes plus the standard library's, and `undef-qualifier` against those tags, the type names and the built-in-call namespaces — the candidates the message's own suggestion is drawn from. No patch for an `undef-variant` written where the declared type is no union (the diagnostic's `untaggedType` is set): such a type names no tags, so any tag written there is an [E0201](#e0201-type-mismatch). No patch either for one whose name a definition of the program has, such as a tile's name written as a value: the name is spelled right, and a tag close to it names something else. |
| `E0211` | yes | Close-name suggestion against declared tile names for the selector target. |
| `E0301` | yes | Append the required capability to the app's `caps = [...]` array, right after its last entry, so a comment after that entry stays a comment. |
| `E0106` | yes | Close-name suggestion against timer names collected from `on=timer(d, name=N)` triggers (scoped — top-level defs are not candidates). |
| `E0209` | yes | Close-name suggestion against variant tags of the scrutinee union (built-in `Option` / `Result` plus user `TypeDef` bodies, resolved through aliases). |
| `E0117` | yes | The one name in the diagnostic's `didYouMean`, from the type names — the program's own `type` definitions first, then the primitives, the standard library's domain types, and the generic constructors (scoped — a slot or fn whose name is close is not a candidate). |
| `E0118` | yes | Close-name suggestion against declared theme names and slot names — the two namespaces `app.theme` accepts (scoped — a tile or reducer whose name is close is not a candidate). |
| `E0216` | yes | Close-name suggestion against variant tags of the declared union, the same resolution E0209 uses on the pattern side. |
| `E0119` | yes | Rewrite `$route` to `route` at the reported position — the slot holds the current route and is readable from every reducer. |
| `E0121` | no | Choosing a replacement name, and rewriting every read of it in the body, is user intent. |
| `E0122` | no | Which of the two binds is the mistaken one, and what the other should be called, is user intent. |
| `E0123` | no | Which of the two binds is the mistaken one, and what the other should be called, is user intent — as for E0122, whose rule this is at the trigger. |
| `E0130` | no | Whether a bind meant to match the payload or only to name it, and what else a declared name should be called, is user intent. |
| `E0218` | yes | Append the list accessor the iterated collection is missing (`.keys` for a `Map`, `.to-list` for a `Set`), when the iterated expression is a plain name. No patch for any other target: what an `Option`'s `None` or a `Result`'s `Err` iterates, or where a `Text` is split, is user intent. |
| `E0129` | yes | Make a text builtin's `text=` its positional content, or remove the `text=` a positional argument shadows and the content the `bind=` of an `editable` replaces. No patch for any other dropped positional argument, which has no single repair, or for a `text` in the `{ … }` block. |
| `E0243` | no | Whether to move the bind onto a control inside the tile, to call a control instead of the builtin, or to pass the value as content is user intent. |
| `E0244` | no | The attribute's name is one the page's stylesheet or tests select by, so only the author can choose another. |
| `E0245` | no | What the body should read instead, a slot or a name the trigger binds, is user intent. |
| `E0246` | no | Which of a `Map`, a `Set` and a record the `{}` was meant as, and of what, is user intent. |
| `E0247` | no | Whether to write another value, make this one the slot's default, or keep it in a slot of its own is user intent. |
| `E0248` | no | Which key the JSON holds the tag under, and what the record around a payload calls it, is what the API decides. |
| `E0249` | no | Which value stands for an absent one is user intent. |
| `E0250` | no | Which of the types the value was meant to be is user intent. |
| `E0220` | no | The fallback's `in=` is fixed, but whether its body reads the panic the way `PanicInfo` gives it is user intent. |
| `E0210` | no | Adding type arguments requires synthesizing user-intent — outside static repair. |
| `E0003` | no | Synthesizing an entry point means choosing a root tile, a route table and a capability set — user intent, not static repair. |
| `E0004` | no | Which of the apps is the intended one, and whether the other's routes should be merged in, is user intent. |
| `E0005` | no | Which edge of the loop is the mistaken one, and what the tile should render there instead, is user intent. |
| `E0006` | no | Rewriting recursion as a fold over data is a change of algorithm, not a substitution. |
| `E0007` | no | Which of the two definitions is the intended one is user intent — and deleting the wrong one silently changes behaviour. |
| `E0008` | no | Same: which occurrence to keep is user intent, and for `caps` the choice is a capability decision. |
| `E0009` | no | Which name on the chain should have been a record, a union or a primitive — and what its body should be — is user intent. |
| `E0304` | no | Where the derived value should be computed — a `fn`, or a reducer that runs once on entry — is user intent. |
| `E0306` | no | Rewriting `E` to `Text` is mechanical, but every `.err` read written to the old `E` (`$e.message`, `$e.code`) then needs rewriting to the message, and what the program wanted from those fields is user intent. |
| `E0307` | no | Rewriting `out=` to `Result(T, HttpError)` is mechanical, but every test mock written to the old `E` (`err("boom")` for a `Text`) then needs rewriting to an `HttpError`, and what the program meant its own `E` to carry is user intent. |
| `E0310` | no | The message gives the `out=` that takes the answer, but whether the `out=` or the `decode` is the mistake is user intent, and every `.ok` read of the old type then needs rewriting. |
| `E0311` | no | Rewriting `E` to `{message: Text}` is mechanical, but every `.err` read written to the old `E` then needs rewriting to its `message`, and what the program wanted from the old one is user intent. |
| `E0714` | yes | Rename the key to the section the message suggests, from the closed list of the test's kind and clause. The diagnostic carries that section in `nearestSection`, and there is no patch without it: when no section is close or two are equally close, when the key is a longer name that begins with a section's (`slots-not`), when it is a section of the test's other clause, when the clause already writes that section or misspells it twice, and when it would put `panic` beside another section. |
| `W0232` | when named | Write an arm `\| <pattern> -> ()` for each value the message names, above the `match`'s first arm, for the author to fill in. The diagnostic carries the patterns in `missingArms`, and there is no patch without it: when there are more values than the message names, `_ -> …` is the arm to write. |
| `W0236` | when named | Write `decode: Decoder.Json(T)`, `T` being what `out=` declares, as the last field of the request. The diagnostic carries the decoder in `decoder`, and there is no patch without it: for a request that is computed, and for a `T` with no name a decoder can be written with. |
| Others | no | Not currently auto-repairable (open an issue if a common shape emerges). |

<a id="names-of-other-languages"></a>A name that `E0103`, `E0105`, `E0108`,
`E0117` or `E0801` reports is looked up in this order, among the names its place
allows. The message suggests what is found, the diagnostic carries the names in
`didYouMean`, and `kumiki fix` writes the name when there is one:

1. The same name in another case or with other separators: `startsWith` and
   `starts_with` are `starts-with`.
2. The name's row in the table below, which is read the same way.
3. The nearest name, one edit away for every three letters or with letters
   swapped. Not for an `E0103`, whose candidates `kumiki fix` ranks as below, nor
   for a member another receiver has, which is spelled right.

An expression in the right column is shown and not written by `kumiki fix`, and
neither is a member that takes other arguments than the ones given:
`o.unwrap()` is answered by `.get-or(…)`, whose argument is the author's to
choose.

| Written | Here |
|---|---|
| `.toLowerCase` `.toLower` `.lowercase` `.downcase` | `.lower` |
| `.toUpperCase` `.toUpper` `.uppercase` `.upcase` | `.upper` |
| `.hasPrefix` · `.hasSuffix` | `.starts-with` · `.ends-with` |
| `.strip` · `.substring` `.substr` | `.trim` · `.slice` |
| `.toString` `.toText` `.str` | `.show` |
| `.toNumber` | `.parse-int`, `.parse-float` |
| `.toInt` · `.toFloat` | `.to-int`, `.parse-int` · `.to-float`, `.parse-float` |
| `.encodeURIComponent` | `.url-encode` |
| `.append` `.pushBack` · `.unshift` `.pushFront` | `.push` · `.prepend` |
| `.extend` `.concatenate` | `.concat` |
| `.reduce` `.foldl` `.foldLeft` `.inject` | `.fold` |
| `.includes` `.include` `.contains` `.has` `.member` | `.contains`, `.has` |
| `.first` · `.rest` | `.head` · `.tail` |
| `.distinct` `.uniq` `.dedupe` | `.unique` |
| `.count` `.len` `.length` `.size` | `.length`, `.size` |
| `.toArray` `.collect` | `.to-list` |
| `.andThen` `.chain` `.bind` | `.flat-map` |
| `.set` `.put` · `.delete` `.del` | `.insert` · `.remove` |
| `.intersection` · `.difference` | `.intersect` · `.diff` |
| `.unwrap` `.unwrapOr` `.getOrElse` `.orElse` `.valueOr` `.withDefault` | `.get-or` |
| `.unwrapErr` | `.get-err` |
| `.isPresent` `.isJust` · `.isAbsent` `.isNothing` | `.is-some` · `.is-none` |
| `.any` `.some` `.exists` | `.find(…).is-some` |
| `.every` `.all` | `.find(!(…)).is-none` |
| `.take` · `.drop` `.skip` | `.slice(0, n)` · `.slice(n)` |
| `String` `Str` · `Boolean` | `Text` · `Bool` |
| `Integer` `Long` · `Double` `Decimal` · `Number` | `Int` · `Float` · `Int`, `Float` |
| `Void` | `Unit` |
| `Array` `Vec` `Vector` `Seq` · `Dict` `Dictionary` `HashMap` · `HashSet` | `List` · `Map` · `Set` |
| `Maybe` `Optional` · `Either` | `Option` · `Result` |
| `Date` `DateTime` `Timestamp` `Instant` | `Time` |
| `none` `nothing` `nil` | `None` |
| `checkbox` · `toggle` · `range` | `check` · `switch` · `slider` |
| `textfield` `textinput` `textbox` · `dropdown` `combobox` · `btn` | `input` · `select` · `button` |
| `div` `container` `view` `wrapper` | `box` |
| `col` `vstack` · `hstack` | `column` · `row` |
| `section` `header` `footer` `main` `nav` `aside` `article` | `region` |
| `p` `span` `paragraph` · `h1` … `h6` `title` | `text` · `heading` |
| `a` `anchor` · `img` `picture` · `hr` `separator` | `link` · `image` · `divider` |
| `ul` `ol` · `li` | `list` · `list-item` |
| `thead` · `tbody` · `tr` · `td` `th` | `table-head` · `table-body` · `table-row` · `table-cell` |
| `dialog` · `sheet` `sidebar` · `snackbar` | `modal` · `drawer` · `toast` |
| `accordion` `disclosure` · `loader` `loading` | `details` · `spinner` |
| `outlet` `routerOutlet` | `route-outlet` |

Every other close-name suggestion above is one ranking. (`E0714` picks from a
short closed list by its own rule, which also takes an abbreviation, and skips a
tie without naming it.) The candidates nearest to the name written by Levenshtein
distance are kept when that distance is at most 2 or at most a quarter of the
name's length, rounded up. Where a namespace has built-in names beside the
program's own, here and in step 3 above, a name the program declares outranks
a built-in one at the same distance: `Filtre` is two edits from a declared
`Filter` and from the built-in `File`, and the patch writes `Filter`. A patch
is written only when one candidate is left. Two or more left are a **tie** —
`count` is one edit from both `countA` and `countB` — and nothing in the
program says which was meant, so `kumiki fix` writes neither and reports the
diagnostic as skipped with the reason `close-names-tied`, naming the tied
candidates in sorted order in the skip's `candidates`. When that is the first
skip, `kumiki_auto_patch`'s `no-patch` outcome carries the same `reason` and
`candidates`. The verification tiers' unknown-reducer message names every tied
candidate instead: a `{dispatch}` step naming no reducer ([Testing
§8.10](./testing.md#_8-10-the-three-layers-of-tooling-verification)) fails with
`no reducer named "add" — did you mean "addA" or "addB"?`.

Behavioral repair from a failing `test` (`kumiki fix --auto-patch <test-name>`)
is a separate tier and works whenever the failing leaf can be traced to a
unique source position:

- Exact literal match on string / number / boolean, with **scope-aware
  disambiguation**: the target tile / reducer's own line range is preferred
  over its dependencies, which are preferred over unrelated code.
- **String prefix/suffix repair**: swap only the divergent middle when
  `actual` and `expected` share a common prefix and suffix.
- **Reducer arithmetic repair**: rewrite `slot := slot ± N` to match the
  expected delta (sign flip and/or operand change) when exactly one reducer
  writes the failing slot.

## E00xx — Structure

### E0000 `parse-error`

The source could not be lexed or parsed. Not produced by the checker: the parser throws, and a tool that has to return a *list* of diagnostics synthesizes this code so an empty list still means a clean file. `message` is the parser's own sentence and `pos` the token it stopped at.

> `Parse error at <line>:<col>: <what was expected>`

A string may go on over several lines, so a missing `"` turns every string after it inside out, and the parser stops far from it. Where the text before the error shows one, the message ends with the question `— does the string that starts at <line>:<col> lack its closing quote?`. Look there first. A string written over several lines on purpose is not asked about.

**Fix**: Correct the syntax at the reported position. Every other code in this document presumes a file that parses.

### E0001 `404-is-redirect` / `404-in-sub-routes` / `404-spelling` / `no-route`

`/404` is the fallback for paths no route matches. It belongs to `app.routes`, and it renders a tile; an app that leaves it out shows a built-in page there ([Routing §3.1.3](./routing.md#_3-1-3-404-is-reserved)).

- `404-is-redirect`: the `/404` entry of `app.routes` is a redirect (`"/404" ->> "/"`), not the tile the fallback renders. Reported at the redirect. A `/404` redirect beside a `/404` tile is [E0008](#e0008-duplicate-clause-duplicate-key-duplicate-field-duplicate-param-duplicate-variant) alone: the tile serves the fallback.
  > `Route "/404" is a redirect, but "/404" is the fallback for paths no route matches and has to render a tile — write "/404" -> <Tile>`
- `404-in-sub-routes`: a tile's `sub-routes` map has an entry at `/404`, whether it names a tile or redirects. Reported at the entry, and the entry's only report: a target it names is not checked as well, nor is a redirect loop through it. Two entries at `/404` in one map are each reported, and the pair is also [E0112](#e0112-duplicate-sub-route). No sub-route is matched against `/404`, so the entry is never used; a child path that no sub-route matches renders the sub-route tile at the parent's own path if there is one, or else the app's `/404` ([Routing §3.6.3](./routing.md#_3-6-3-matching-rules)).
  > `Tile "<tile>" has a sub-route at "/404", which is reserved for the app's fallback — no sub-route is matched against it. Remove it: a child path that no sub-route matches renders the sub-route tile at the parent's own path if there is one, or else the app's "/404"`
- `404-spelling`: a key of `app.routes` spells `/404` another way, such as `"/404/"`. Reported at the key, whatever it routes to. Any other key matches with or without a trailing slash; the fallback is the entry written `"/404"` alone, so this one would match the path `/404` and nothing else, and every other path no route matches would show the built-in page.
  > `Route "/404/" is not the page for the paths no route matches, which only an entry written "/404" is — write "/404"`
- `no-route`: no entry of `app.routes` renders a tile, because the clause is missing, its map is empty, or every entry redirects. Reported at the app, and not beside a `404-is-redirect`.
  > `app.routes renders no tile, so every path would show the built-in "Not found" page — write "/" -> <Tile>`

**Fix**: Route `/404` to a tile in the app's own `routes`, such as `"/404" -> NotFound`, in place of a redirect there, or remove the redirect and keep the built-in page. To send unmatched paths to another page, redirect a wildcard (`"/*" ->> "/"`). Remove a `/404` entry from a `sub-routes` map. Write the fallback's key as `"/404"`. Give an app without a route its first page, `"/" -> App`. See [Routing](./routing.md) for details.

### E0002 `duplicate-timer-name`

Two or more `timer(d, name=N)` triggers declare the same timer name `N`. Timer names share one namespace and must be unique across the app, so that `stop-timer(N)` is unambiguous.

> `Timer name "<name>" is declared more than once`

**Fix**: Rename one of the timers so each `name=` is unique. See [timer](./lifecycle.md#_7-1-5-timer).

### E0003 `missing-app`

The program declares no `app` definition, so it has no entry point: there is no route table and no root tile to mount. An empty file is this case too. Reported at `1:1`, because the thing that is missing has no position.

> `Program has no app definition`

Checking is what decides this, not code generation — an unnarrowed `check` that reports `ok` must describe a buildable program. (`--types` / `--refs` / `--effects` narrow the report to one band, so they answer a smaller question; `E00xx` survives them regardless, because no narrowing selects it.) See [Application Entry](./language.md#_1-12-application-entry-app).

The one exception is a program under construction. The [AI-editing](./ai-edit.md) verbs add definitions one at a time, and every edit before the `app` lands would otherwise be rolled back, so they check with the requirement off. `kumiki check` is where an incomplete program is reported.

**Fix**: Add an `app` definition with `caps`, `routes` and `init`.

### E0004 `duplicate-app`

The program declares more than one `app` definition. There is one entry point: code generation reads the first and drops the rest, so a second `app` takes its routes, `caps`, `init` and `theme` out of the artifact without any of them appearing anywhere. Reported once per app past the first, at that definition.

> `Program declares more than one app definition ("<name>"), the first at <place>`

Unlike `E0003`, this is not relaxed for a program under construction — one app too few is an unfinished program, one app too many is a wrong one.

**Fix**: Remove or merge the extra definition. To swap an app out, `replace` it, or `remove` the old one before adding the new.

### E0005 `tile-cycle`

A tile expands into itself, directly or through other tiles ([Tile Layer Invariants](./language.md#_1-7-2-invariants), inv. 4). Code generation inlines every child, so a cycle is an infinite tree: without this the build ran out of stack with no position and nothing naming the tiles involved. Reported once per cycle, at the first edge of it — inside the tile the message names.

> `Tile "<name>" expands into itself (<A> → <B> → <A>)`

The edges are the ones code generation follows: the tile calls a body renders — at its top, or as a positional argument of a builtin that renders its positional arguments as children (`column(B)`) — and a tile's name written in such a position (`column(leaf)`), the branches of `for` / `when` / `if` / `match`, and the tile's own `error-boundary` — the boundary's body is inlined into the `catch` wherever the tile that declares it renders: at a call site, as a route target, and as another tile's fallback ([Lifecycle §7.3](./lifecycle.md#_7-3-error-boundaries-per-tile)). So a boundary that leads back closes a loop like any other child, and so does a chain of fallbacks that comes back to itself: `tile Oops in=PanicInfo error-boundary=Oops` is `Oops → Oops`, reported at its `error-boundary` clause. `sub-routes` is not an edge: a sub-route is selected by the router through `route-outlet` and is never inlined. Nor is a value position: a value builtin's content (`text(leaf)`) and a user tile's input (`Card(leaf)`) are values, so a name written there is read as the value it names — a slot may share its name with a tile ([E0007](#e0007-duplicate-definition)) — and nothing is inlined. `tile leaf = column(text(leaf))` shows the slot `leaf`, and does not expand into itself. A builtin that renders no positional argument (`button`, `spinner`, …) inlines nothing written there either, so `tile A = column(spinner(A))` is no loop: the argument is [E0129](#e0129-unrendered-arg) alone.

**Fix**: Break the loop. Repetition belongs in `for` over a collection, and an alternative rendering in `when` / `match` — neither of which needs a tile to contain itself.

### E0006 `fn-cycle`

A `fn` calls itself, directly or through other functions ([fn Layer Invariants](./language.md#_1-8-3-invariants), inv. 5). Direct recursion is prohibited outright, and mutual recursion is admitted only where the depth can be proven at the type level — which the language has no form for, so every loop in the call graph is reported. Reported once per cycle, at the first call of it.

> `fn "<name>" calls itself (<f> → <g> → <f>)`

**Fix**: Express the repetition over data instead — `fold` / `map` / `filter` over a `List` terminate by construction, which is what the invariant is protecting.

### E0007 `duplicate-definition`

Two definitions of the same layer share a name. Symbol collection keeps one entry per name, so the later declaration replaced the earlier one and the program that ran was not the program that was written. Reported once per declaration past the first, at that declaration.

> `<layer> "<name>" is declared more than once, first at <place>; only one of the two declarations takes effect`

The two may be in different files of a program in several ([Language §1.1.2](./language.md#_1-1-2-the-files-of-a-program)); `<place>` then opens with the file of the first, as in `tasks/task.kumiki:3:1`.

Which declaration survives is not uniform, which is why the message does not say. Symbol collection keeps the **last**, so that is what the checker validated — but two `reducer`s of one name both reach the artifact and the runtime dispatches the **first**. The two halves of the toolchain disagreed about which definition existed.

The namespace is per layer, and only within a layer: a `slot` and a `tile` sharing a name is legal — code generation resolves a bare identifier child to a tile before anything else. A `type` named like one of the standard library's domain types is not a second declaration of it either: a program's own `type Email = …` replaces the standard library's for that program, and one under a reserved name (`type Route = …`, `type Option = …`) is [E0231](#e0231-reserved-type-name). A second `app` is `E0004`, which predates this and keeps its own code.

**Fix**: Remove one, or rename it. `kumiki rename` refuses to create a duplicate, and `kumiki add` rolls back on one.

### E0008 `duplicate-clause` / `duplicate-key` / `duplicate-field` / `duplicate-param` / `duplicate-variant`

A name written twice inside one construct. Reported at the later occurrence — the one to delete.

> `<what> "<name>" is written more than once`

| `kind` | Where |
|---|---|
| `duplicate-clause` | an `app`, `effect` or `tile` clause (`caps = … caps = …`, `cap=… cap=…`, `in=… in=…`) |
| `duplicate-key` | a record literal field, a literal map key, a `theme` / `motion` entry at any depth, a named tile argument, a tile prop, a route pattern in `app.routes` or in a tile's `sub-routes` |
| `duplicate-field` | a record **type**'s fields, wherever the record type is written |
| `duplicate-param` | a `fn`'s parameters, a `type`'s parameters, a `property-test`'s `for-all` generators |
| `duplicate-variant` | a union's variant tags |

The search is structural: it descends every definition into every expression, type, tile and test body it contains. So `app.meta = {title: …, title: …}`, a duplicate key inside a `reducer-test`'s `given`, and a tile prop written twice are all reached — none of them is on the path of any other check.

`caps` is why this is not cosmetic: the clauses are assembled into one field, so the later one wins and reversing the order of two `caps` clauses silently changes the capability set — a security boundary decided by line order, undetectable in a workflow where an agent appends. A duplicate route pattern emits both entries and the router matches the first, leaving the second tile unreachable. A duplicate variant tag makes one arm of every `match` on that union unreachable.

A computed map key is not compared: whether two of them collide is the runtime's question, and the answer is not available here.

**Fix**: Delete the later one, or rename it if both were meant.

### E0009 `type-cycle`

A `type` resolves to itself: following its body from one definition to the next returns to a name already on the chain without ever reaching a body ([Type Layer Invariants](./language.md#_1-3-6-invariants), inv. 2). `type A = A` and the pair `type A = B` / `type B = A` are the two shapes. Such a definition denotes nothing — there is no body to reach — so a slot declared with it silently got no type at all and every value-level check on it went quiet, which is the same silence a misspelled type name produced before [E0117](#e0117-undef-type). Reported once per cycle, at the first edge of it — inside the definition the message names.

> `type "<name>" resolves to itself (<A> → <B> → <A>)`

The chain is the one normalization follows, and it stops where normalization stops. An alias (`type A = B`), a `nominal` wrapper, a `where` refinement and a **generic that hands one of its parameters straight back** all lead on to the next name — the last of those through the argument written at that position, which is what normalization substitutes, so `type Alias(T) = T` with `type A = Alias(A)` closes a loop. A **record, a union, a primitive and a container** are types in their own right, so no name written inside one is an edge. That is what keeps **recursive types legal** ([§1.3.6](./language.md#_1-3-6-invariants), inv. 4), and they must stay so:

```kumiki fragment
type Node    = {value: Int, next: Node}
type Tree    = {children: List(Tree)}
type Shape   = Leaf | Branch(Shape, Shape)
```

Each reaches a structural type before it reaches itself. Comparing two of them terminates because the relation is read co-inductively over the types *as written*, not because their values are finite — `Node` above has none at all, its `next` being neither optional nor a container, and is the spec's own lead example of a legal recursive type. `type A = Option(A)` and `type A = Alias(Option(A))` are legal for the same reason: the container is the type.

A name that denotes no `type` definition ends the chain rather than closing it: a generic constructor (`List`, `Option`, `Map`) has no body to come back along — a program cannot give it one ([E0231](#e0231-reserved-type-name)), so in `type List(T) = List(T)` the body names the built-in constructor — and an undeclared name is [E0117](#e0117-undef-type)'s to report rather than a second name for one mistake. A standard-library *domain* type is a definition like any other and is followed like one. A program that declares one it may declare (`type Email = Email`) has replaced it, and closes a loop through its own. A reserved one cannot be declared ([E0231](#e0231-reserved-type-name)), so in `type Route = Route` the body names the standard library's record and closes no loop. A parameter is read as the parameter and never as a global of the same spelling ([§1.3.6](./language.md#_1-3-6-invariants), inv. 5).

**Fix**: Give one name on the chain a body. A type that was meant to be recursive wants a record or a union at the point it names itself (`type A = {next: A}`); a type that was meant to be an alias wants the definition it was aliasing.

### E0010 `redirect-cycle`

Redirects send a path back to itself ([Routing §3.10](./routing.md#_3-10-redirects-static)): followed from target to target within one route map — the app's `routes`, or one tile's `sub-routes` — they return to a path the chain has already left. `"/a" ->> "/b"` with `"/b" ->> "/a"` is the shape, and `"/a" ->> "/a"` the shortest. The runtime follows a target that is redirected in turn, as a `navigate-replace` to it would be, so such a chain never reaches a page: the runtime would stop it with a `[kumiki] redirect loop` report and render the requested path as if no redirect matched it. Reported once per cycle, at the entry on it declared first — the one the message names, with the cycle read from there.

> `Redirect "<path>" comes back to itself (<a> ->> <b> ->> <a>)`

Check follows a target only where the table alone decides which entry owns it: a static path (no `:name`, no `*`) that a redirect in the same map is written for. Paths are compared as the runtime matches them, segment by segment, so `"/a/"` and `"/a"` name one path, and a relative target is resolved against the path it redirects from: `"/docs/a" ->> "b"` with `"/docs/b" ->> "a"` is a cycle. A query or a hash in a target plays no part, and a target that names an origin of its own ends the chain: it is [E0125](#e0125-redirect-unbound-param-redirect-off-origin), not a path of the map. A static pattern outranks every parameter and wildcard that matches the same path ([Routing §3.1.2](./routing.md#_3-1-2-match-order)), so within one map that redirect is the one that applies; of two entries for one path ([E0008](#e0008-duplicate-clause-duplicate-key-duplicate-field-duplicate-param-duplicate-variant) / [E0112](#e0112-duplicate-sub-route)) the first owns it, as at run time. A `sub-routes` map never sees a path that an entry of the app's `routes` takes ahead of the parent: a static route at that path, which outranks the parent's `/*`, or any entry that takes every path a key matches. A `sub-routes` redirect written for such a path never applies ([W0218](#w0218-shadowed-sub-route-warning) reports it), and a chain in the map ends where it reaches one. An entry written at `/404` owns nothing, since the `/404` entry is the fallback and is never matched, and a chain ends where a target is the path `/404` ([Routing §3.10](./routing.md#_3-10-redirects-static)), so no cycle passes through it. A loop that runs through a parameter or a wildcard (`"/p/:x" ->> "/q/:x"` with `"/q/:x" ->> "/p/:x"`), or between the app's `routes` and a `sub-routes` map, depends on which entry owns a URL, and is the runtime's to stop.

**Fix**: Point one redirect on the cycle at a path a route renders.

## E01xx — Name Resolution

### E0102 `undef-reducer`

A reducer name refers to no `reducer` definition. Three sites name one: an event handler argument or prop, `link`'s `prefetch`, and the `on-401` / `on-403` / `on-5xx` fields of [`app.http`](./http.md#_6-3-authentication) — where a name that resolves to nothing leaves the response with no handler, which is indistinguishable from a response the app chose not to handle.

> `Reference to undefined reducer "<name>"`

A **tile** name written in a handler is this error rather than [E0201](#e0201-type-mismatch): the position resolves in the reducer namespace and the tile layer is not in it, so `onClick=Card` on a defined `tile Card` reports the reducer `Card` as undefined. The spelling is not the thing to check there — the layer is.

**Fix**: Check the spelling of the reducer name, or — when the name is spelled correctly and defined in another layer — that a reducer is what the position wanted. `kumiki fix` can suggest a close name (→ [AI Editing](./ai-edit.md)).

### E0103 `undef-ref` / `undef-slot`

- `undef-ref`: An undefined name was referenced in an expression.
  > `Reference to undefined name "<name>"[ — did you mean "<tag>"?]`

  The suggestion is the variant tag the name is in another case, or the one [another language's name](#names-of-other-languages) stands for: `None` for `none`.
- `undef-slot`: An assignment was made to an undefined slot in a reducer body.
  > `Assignment to undefined slot "<name>"`

A name written `count-1` is one name, not a subtraction: `-` continues an identifier when an identifier character follows it ([§1.2](./language.md#_1-2-lexical)), and `on-401` is core syntax written exactly the same way. When the part before the hyphen does resolve to something, the message says which spelling to use instead.

> `Reference to undefined name "count-1" — "-" continues an identifier, so this is one name. Write "count - 1" with spaces for subtraction.`

A `filter` / `map` / `find` / `sort-by` / `to-map` / `group-by` fragment handed one value — an element that is not a pair, an `Option`'s value, a `Set`'s member — binds `$1` alone ([Stdlib §2.2.3](./stdlib.md#_2-2-3-list-t)), so a `$2` in it says why:

> `"$2" is not bound here — the .filter fragment is handed one value, "$1"; "$2" is bound only over a Map's filter or map, or a pair (Tuple(A, B), e.g. from .entries)`

A `Set`'s `filter` hands each member whole, a pair member included, so there the message says that instead of pointing at pairs, and so does [E0213](#e0213-call-arity-mismatch)'s for a `fn` of two named as the fragment (`… .filter on "Set(Tuple(Int, Int))" supplies 1 — a Set's .filter hands each member whole, as "$1"`):

> `"$2" is not bound here — a Set's .filter hands each member whole, as "$1"`

That holds anywhere inside the fragment, a `$2` in another method's argument included (`xs.map($1.min($2))`): only a fragment declares positionals, so such an argument reads the fragment's. Where the scope around the fragment binds a `$2` of its own — a `fn`'s second parameter, an enclosing pair's value — the fragment hides it, and the message says how to reach it:

> `"$2" is not bound here — the .map fragment is handed one value, "$1", and its positionals hide the enclosing "$2": refer to that value by its name`

A `let` is declared for the scope it is written in ([Language §1.6.7](./language.md#_1-6-7-scoping-and-shadowing)), and each branch of an `if`, a `for` body, each match arm and each block is a scope of its own. So a name one `if` branch declares is undefined in the other branch and on every statement after the `if`, just as one a `for` body, match arm or block declares is undefined after it. To choose the value by the condition, declare it once before the `if` with an `if` expression — `let n = if c then "a" else "b"` — or move the read into the branch.

An expression that binds a name binds it for its own body — a `let … in`, a tile's `for`, each arm of a `match` expression, a value's or a tile's — so the name is undefined after the expression too: in a later statement or operand, and in a sibling argument of a tile, as the second `idx` in `column(for idx in xs text(idx.show), text(idx.show))`.

When the name was declared earlier in the same definition in such a scope — a `let` in a body, a `for` bind, a match-arm pattern, a `let … in` — the diagnostic's `endedScope` field says which kind of scope it was — `if`, `for`, `match` or `block` for a reducer's statement body, and `let-in`, `for-expr` (a tile's `for`) or `match-expr` (an arm of a `match` expression) for an expression — and the message gives the repair for that kind. Where several scopes declared it, the message names the one that ended last: of nested statement bodies, the outermost one that ended before the read. Inside a statement body an expression is still the scope named, also when a statement nested earlier in that body ended the name too, because a read moved into that body would still be after the expression. A name carries no value out of a loop, so a read after a `for` moves into its body, or the body writes the value to a slot:

> `Reference to undefined name "idx" — it was declared in a "for" loop, and a name carries no value out of a loop: move the read into the loop's body, or write the value to a slot there (see docs/spec/language.md)`

After an `if` or a match, the name is declared once before it with an `if` or match expression, or the read moves into the branch or arm. A `let n = 0` before it would not do: the body's own `n` only shadows it.

> `Reference to undefined name "n" — it was declared in an "if" branch, which ended before this read: declare it once before the "if" with an "if" expression (let n = if c then … else …), or move the read into that branch (see docs/spec/language.md)`

A read in a later branch or arm of the same `if`, match or `match` expression is already in one, so the message points at the one that declares the name: `it was declared in the other branch of this "if"` … `the branch that declares it`, for a match `another arm of this match` … `the arm that declares it`, and for a `match` expression `another arm of this "match" expression` … `the arm that declares it`.

After an expression, the read moves into it: into the body of the `let … in`, the body of the tile's `for` — a name carries no value out of that loop either — or the arm of the `match` expression. The value a `let … in` binds can instead be bound once where both reads see it, as the message says: with a `let` statement in a reducer; with one `let … in` around both reads in a `fn`, a slot initializer or an effect's own expressions; in a tile, by moving both reads into a tile that declares `in=` and passing it the value. The entries of `app.init`, the fields of an app's `http` block and the sections of a test share no expression, so there the read can only move into the `let … in`.

A read **before** the scope is reported the same way. When the name is declared later in the same definition, in such a scope the read is not inside — a later statement, a later sibling argument of a tile, a later branch or arm, or a branch or arm of the `if` or `match` whose condition or scrutinee reads it — the message says where the name is declared (`it is declared later, at 3:39, in a tile's "for"`): at the name, or at the variant pattern that binds it. The diagnostic's `laterScope` field carries the kind of scope, from the same list as `endedScope`. The read cannot see a value computed after it, so the repair moves the read into that scope, after the declaration; the value a `let … in` binds can instead be bound once where both reads see it. Of several such scopes the message names the first to begin, and of two that begin together the earlier declaration; a scope that only encloses the declaration is not named. At most one of the two fields is set: a name declared in a scope that ended before the read and in one that begins after it is reported as the first.

The message names no scope for a read in the same body ahead of the `let` that declares the name, nor for one in the declaration's own right-hand side ([Language §1.6.7](./language.md#_1-6-7-scoping-and-shadowing)): the list a `for` iterates, the value a `let … in` binds, or the scrutinee of a `match` whose arm's pattern binds the name. The name is bound from it, so it is read before the name is in scope. With no scope named, `kumiki fix` may propose a rename there, as for a misspelling.

The scope is named however close another name in scope is: the read is out of scope, not misspelled, so `kumiki fix` proposes no rename for it. A read of `idx` after `for idx in xs`, or before it, renamed to a slot `id` would type-check and read the slot.

**Fix**: Confirm that the referenced slot / binding is declared.

### E0104 `undef-effect` / `init-not-effect-call`

The target of an `emit`, or the effect a reducer waits on in `on=<effect>.ok(…)` / `.err(…)`, refers to an undefined effect. A misspelled selector leaves the reducer waiting for a result nothing produces, which is indistinguishable from an effect that never completes. An `app.init` entry is validated the same way — the grammar makes it an effect call ([§1.12](./language.md#_1-12-application-entry-app)), so the same capability and argument checks apply, and the built-in effects (`toast`, `navigate`, `log`, …) are equally legal there. A test's `given.event.type` written as an effect's outcome (`type: persist.err`) names the effect as the trigger does, and is held to the same check at the effect's name ([Testing §8.1.1](./testing.md#_8-1-1-the-names-a-test-body-writes)); without it a misspelt or renamed effect there checked `ok`. A key of a test's `mocks` names an effect as well, one the program declares or a [standard effect](./stdlib.md#_2-6-standard-effects) ([Testing §8.5](./testing.md#_8-5-effect-mock)), and has a message of its own.

> `Reference to undefined effect "<name>"`
>
> `Mock targets undefined effect "<name>"`

An init entry calls an effect whatever the case of its name, so a capitalised name written with parentheses (`Audit(0)`, `Audit()`) is the effect of that name, as after `emit`, and one that names no effect, `Some(1)` included, is `undef-effect` like `nope(1)`. An init entry that is not a call at all, a name written bare (`Audit`, `None`, `load`) included, takes the `init-not-effect-call` kind. Code generation has nothing to lower it to; before the diagnostic existed it emitted `null` into the init array and the dispatcher read `.effect` off it at mount, so the app died with a raw `TypeError` and no position.

> `app.init entries must be effect calls`

### E0106 `undef-timer`

A `stop-timer(N)` statement refers to a timer name `N` that no `timer(d, name=N)` trigger declares.

> `stop-timer refers to undefined timer name "<name>"`

**Fix**: Check the spelling, or declare the timer with `timer(d, name=N)`. `kumiki fix` can suggest a close name (→ [AI Editing](./ai-edit.md)). See [timer](./lifecycle.md#_7-1-5-timer).

### E0105 `undef-tile`

A tile reference, or the target of a route, a sub-route or an error-boundary, refers to an undefined tile.

> `Reference to undefined tile "<name>"`
>
> `Route "<path>" targets undefined tile "<name>"`
>
> `Tile-test target "<name>" is a built-in tile — a tile-test can only name a tile the program defines`
>
> `<event>(…) names "<name>", a built-in tile — a tile lifecycle event can only name a tile the program defines`
>
> `Sub-route "<path>" in tile "<tile>" targets undefined tile "<name>"`
>
> `Tile "<tile>" declares error-boundary "<name>", which is not a tile`

Every form is reported at the name, and ends with ` — did you mean "<name>"?` when a tile has a close name or is what [another language's name](#names-of-other-languages) stands for: `check` for `checkbox`, `box` for `div`. Where only a tile of the program can stand (a route, a sub-route, an `error-boundary`, a `tile-test`, a lifecycle event) no builtin is suggested, and a builtin that a container takes by its call alone is suggested as the call: `divider()`.

Where a tile is expected — a container's child, a `when` / `if` / `for` / `match` arm, a tile's body, a tile-test's `expect` — a name that names a value (a slot, a `fn`, a loop variable, a `match` binding, a variant constructor bare or applied (`None`, `Some(1)`)) is [E0128](#e0128-value-as-child), whose fix is to show the value. E0105 there is a name that is neither a tile nor a value, such as a misspelt tile (`when(c, Hedaer)`, `column(chekbox(bind=done))`), and is the one `kumiki fix` proposes a close name for.

The positional arguments of a call to an undefined tile are not checked. Whether one is a tile or a value depends on the tile it is passed to ([Language §1.7.1](./language.md#_1-7-1-syntax)), and an undefined name decides neither, so a misspelt `colum(text("a"), heading("b"))` is this one diagnostic; the arguments are checked once the name resolves.

A **`tile-test` target** is held to more than existing: it must be a tile the program defines. Everywhere else a built-in is a tile like any other, but the generated test applies its target through `App._tilesById`, which is built from the user tiles alone — so `tile-test text` was the one naming that could not work whatever it was given. It passed `check`, and the module died with `App._tilesById.text is not a function`; nothing catches that, so every other test in the file lost its result with it.

### E0107 `undef-motion`

A tile's `motion: "<name>"` prop refers to a motion that no `motion <name> = {…}` definition declares.

> `Reference to undefined motion "<name>"`

**Fix**: Check the spelling, or declare the motion. See [The motion definition](./style.md#_4-9-1-the-motion-definition).

### E0108 `undef-member`

A `recv.member` access where the **inferred type** of `recv` is known, but `member` is neither a field of that type nor a stdlib method/shortcut for it (ADR-002). This catches a typo (`list.frist`), a member used on the wrong shape (`record.head` where the record has no `head` field), and a member of another receiver (`res.filter(…)` on a `Result`, `xs.size` on a `List`): which members a receiver has is its own list in Standard Library §2.2, not every name any receiver has ([§2.2.3's dispatch rule](./stdlib.md#_2-2-3-list-t)). A field is read, never called: `rec.size(1)` on a `rec : {size: Int}`, and `file.size()`, are this error too, since the call would run the member of that name on the record and drop what it was given. The same holds for both spellings, `recv.m` and `recv.m(…)`, and with any number of arguments: an argument count belongs to a member the receiver has, so on a member it lacks the call is this error alone, never [E0213](#e0213-call-arity-mismatch) as well — `.get`, `.get()`, `.get(k)` and `.get(1, 2)` on a `Text` are each one E0108. When the receiver type can't be inferred, no error is raised — the name-based shortcut dispatch is used instead.

A union has no member table, and no fields either: a variant carries its payloads by position, and a `match` reads them. The runtime reads a member off the variant object the value holds, and the members of [`Option`](./stdlib.md#_2-2-4-option-t) and [`Result`](./stdlib.md#_2-2-5-result-t-e) read that object by its tag. So a union's members are `show`, which every value has; each `is-` member whose tag the union names, which tests the tag alone: `.is-ok` on `type Health = Ok | Degraded | Down` tests for `Ok`; and the other members of `Option` or `Result` where every variant is one of that type's tags, carrying a payload where the tag does: `type Pick = Some(Int) | None` has `.get-or`, typed as on an `Option(Int)`. The read of one of these is not reported, and written, one other than `.get` is [E0602](#e0602-unassignable-member). Any other name is this error on a union, on either side of `:=` and whatever follows it: a field step, which no variant answers, another receiver's member, and a member of `Option` or `Result` the union's tags do not give it, such as `.is-err` or `.get` on `Health`. Without this check such a member read the variant object as that receiver's value: with `type Foo(T) = A(T) | B`, `fn f(x: Foo(Int)) -> Int = x.filter(1)` passed `check` and handed back `{"_tag": "A", "_0": 1}` for an `Int`, reading the variant's keys as a `Map`'s entries, `x.keys` handed back `["_tag", "_0"]`, and `.get` on `Health` handed back `Degraded` itself. With `type U = A(Int) | Z`, each of `u.a`, `u.a := v`, `u.a["k"] := v` and `u.a[0] := v` is one E0108, at the field when written and at the access when read. Without this check the writes passed `check` and changed the variant's shape: from `u = Z`, `u.a["k"] := "x"` left `u` holding `{"_tag": "Z", "a": {"k": "x"}}`, and `u.a[0] := "x"` panicked in the reducer. What a variant's payload declares changes nothing, since the step reads the variant object and never reaches a payload. A name a payload declares as a field (a record's, or a `File`'s) is this error like any other. Without it, with `type P = A({x: Int}) | Z`, `text(p.x.show)` rendered nothing even when `p` held `A({x: 5})`, and from `p = Z`, `p.x := 1` left `p` holding `{"_tag": "Z", "x": 1}`. So is `fv.name` on the stdlib `FormValue`, whose `FileV` carries a `File`, and so is `fv.size`: `FormValue` names none of the tags above, so its only member is `show`. A payload whose type name resolves to nothing is [E0117](#e0117-undef-type) where it is written, and a field step on its union is this error as well.

A `Tuple` has no fields and no members but `show`: its items have no names, and a `match` on a tuple pattern reads them (`match p with | (a, b) -> a`).

> `Record type has no field or method ".<member>"` / `Type "<T>" has no member ".<member>"`
>
> `Type "Tuple" has no member ".<member>" — a Tuple has no fields; read its items with a match`
>
> `".<field>" is a field of "<T>", not a method — read it without parentheses`

The message ends with ` — did you mean ".<member>"?` when a member of the receiver has a close name or is what [another language's name](#names-of-other-languages) stands for (`xs.lenght`, `u.isSome`), and with ` — write "<expression>"` where an expression says it. When the name is a member of other receivers, the message ends with `— it is a member of <receivers>`, naming them (`Type "Result" has no member ".filter" — it is a member of Map / Set / List / Option`). A `Text` literal key that names no field of a record or a `File` is the same error with the same message, at the key: `cfg["nope"]` is reported as `cfg.nope` is ([Language §1.6.3](./language.md#_1-6-3-lvalue-semantics)). A key reads a field only, so for `cfg["show"]` and `file["show"]` the message is `<Record type | Type "<T>"> has no field "show" — it is a member, written ".show", and a key reads a field`. `<T>` is the receiver the member table reads, through any alias, `where` or `nominal` over it — and a `Duration` is named `Duration`, not the `Int` it is a `nominal` over (`Type "Duration" has no member ".ms"`). On a union the name is followed by `— a union has no fields; read a variant's payload with a match`, before any `— it is a member of <receivers>` (`Type "Foo(Int)" has no member ".keys" — a union has no fields; read a variant's payload with a match — it is a member of Map`), and `<T>` is the union as the program writes it: `"U"` for a slot declared `U`, `"A(Int) | Z"` for one declared with the union inline.

A `ui.*` reducer reads `$el` and `$event` as the record [Standard Library §2.3.12](./stdlib.md#_2-3-12-what-an-event-carries) gives the element the event fires on, and any other name on it is this error, in the body and in a test's `given.event`. The message lists what the event hands over. Without it `t := $event.vaule` wrote `undefined` into a `Text` slot.

> ``"$event" has no field "vaule" — did you mean "value"? `ui.input(Field)` hands over "id" and "value" (see docs/spec/stdlib.md)``
>
> `"$el" has no field "act" where the event comes from the switch at 9:42, which writes none: write "act" on it as well, or subscribe to a tile whose every element does`
>
> ``Reducer "sent" is handed no field "keyy" — did you mean "key"? `ui.key(Field)` hands over "id", "key" and "code" (see docs/spec/stdlib.md)``

The second form is a field that only some of the elements the event may come from hand over.

A test's `given.event.type` written as an effect's outcome reads the member as the outcome, as the trigger `on=<effect>.ok(…)` / `.err(…)` does, and an effect has two: `ok` and `err`. Any other (`type: persist.done`) is this error at the effect's name ([Testing §8.1.1](./testing.md#_8-1-1-the-names-a-test-body-writes)).

> `Effect "<name>" has no outcome "<member>": its result is <name>.ok or <name>.err`

A test's `given.event`, handed to a reducer an effect's outcome triggers, has the fields the outcome's positions are named by: `value` on `.ok` or `error` on `.err`, and `key` ([Testing §8.1.1](./testing.md#_8-1-1-the-names-a-test-body-writes)). Any other, `el` included, is this error at the field: nothing but the two positions reaches the reducer, so without the check `{type: persist.err, el: "disk full"}` would run `on=persist.err($e, _)` with `$e` undefined.

> `Reducer "<reducer>" runs on <effect>.<outcome>, which hands it no field "<name>": a test's given.event writes the result as "<value|error>" and the input the effect was emitted with as "key"`
>
> `Reducers "<a>" and "<b>" read given.event, and neither has a field "<name>" ("<field>" / …)`

The second form is a `property-test` whose invariant runs several reducers, one of them an effect's outcome's, none of which has the field. A reducer whose `$event` has no type reads any field, so where the invariant runs one and no reducer whose `$event` has a type, only `el` is reported.

**Fix**: Correct the member name, or — if `recv` is a record — use a field that exists, and read it without parentheses. See [List(T)](./stdlib.md#_2-2-3-list-t). On a union, read the payload with a `match` (`match u with | A(n) -> n | Z -> 0`), and write the value whole (`u := A(n + 1)`). A field a payload declares is read in the arm that binds the payload, and written by building the variant again: `match p with | A(r) -> r.x | Z -> 0`, and `p := match p with | A(r) -> A(r.copy(x=r.x + 1)) | Z -> Z`. In a test's `given.event.type`, write the outcome the reducer waits on, `ok` or `err`; in the `given.event` of a reducer an effect's outcome triggers, write the result as `value` or `error`, and the input the effect was emitted with as `key`.

### E0110 `unknown-token-group`

A `@<group>.<name>` theme-token reference ([Style §4.3](./style.md#_4-3-token-references)) names a `<group>` that is not one of the closed theme namespaces (`colors`, `spacing`, `radius`, `shadow`, `typography`, `breakpoints`).

> `Unknown theme token group "@<group>" (allowed: …)`

**Fix**: Use one of the listed groups (e.g. `@colors.surface`, `@spacing.md`), or — if you wanted a plain identifier — drop the `@` prefix.

### E0109 `test-wildcard-misuse`

A test wildcard (`<any-id>` / `<slots.X>`) appears outside a `reducer-test` `expect` — in a reducer/tile/fn/app body, or in a test's `given`. Wildcards are a matching construct for the expected result only ([Wildcards](./testing.md#_8-2-2-wildcards)); they have no meaning as a value to compute or feed in.

> `` Test wildcard "<any-id>" is only valid inside a reducer-test `expect` ``

Inside a `reducer-test` `expect`, a wildcard nested in a structured Set member or map key (`[{id: <slots.pick>}]`, `{ {x: <any-id>}: 1 }`) is E0109 too. A Set member or map key is keyed by its whole value, so a wildcard can stand in for the whole member or key and nothing smaller; one nested inside would be keyed by its own form and the test could never pass.

> `Test wildcard "<slots.pick>" cannot stand inside a Set member or map key: the member or key is keyed by its whole value, so a wildcard there can only be the whole member or key`

Inside a `reducer-test` `expect`, a wildcard is E0109 too wherever the test compares no whole value at it. One that is part of an expression — an operand, a receiver, an argument of a call, or any part of an `if`, `let` or `match` (`{count: <slots.step> + 5}`, `{label: <slots.count>.show}`) — is lowered as the marker the test matches, so the expression is handed that marker, not the value the wildcard stands for. An expression that hands the marker back unchanged can still match (`if true then <slots.n> else 0`), but none checks the value it seems to: `if <any-id> then 5 else 0` checks nothing at all. The expected `panic` is text the panic's message must contain, and an `expect.effects` entry names an effect, so a wildcard can be neither. A wildcard reported here has no type, so it draws no type error of its own.

> `Test wildcard "<slots.step>" cannot be part of an expression: the expression is handed the wildcard itself, not the value it stands for`

> `Test wildcard "<any-id>" cannot stand for the expected panic: the test looks for that text in the panic's message, and a wildcard is no text, so it never matches`

> `Test wildcard "<any-id>" cannot stand for an expected effect: an expected effect is written by its name, and only its arguments can be wildcards`

**Fix**: Remove the wildcard, or move it into the `reducer-test` `expect`. For a nested one, write the member or key out in full, or put the wildcard in place of the whole member or key (`[<slots.pick>]`, where slot `pick` holds the whole record). For one that is part of an expression, write the value out (`count: 8`, where `step` holds 3). A wildcard that stays stands for another slot's whole value (`last: Some(<slots.count>)`): `count: <slots.count>` compares `count` with itself and checks nothing. For the expected panic, write text its message contains; for an expected effect, write its name.

### E0111 `orphan-sub-routes`

A tile declares `sub-routes` but no entry in `app.routes` targets that tile. The nested route table cannot be reached.

> `Tile "<name>" declares sub-routes but is not the target of any route in app.routes`

**Fix**: Add a route in `app.routes` that targets this tile with a `/*` pattern, or remove the `sub-routes` block.

### E0112 `duplicate-sub-route`

The same sub-route path is declared more than once on a single tile. Two identical patterns tie on specificity ([Routing §3.1.2](./routing.md#_3-1-2-match-order)), so the first always wins and the rest are dead code or a typo.

> `Sub-route path "<path>" is declared more than once in tile "<name>"`

This is the `E0008` rule under an older code: it came first, and a code's meaning is permanent, so a repeated sub-route path stays here rather than being reported twice. Everything `E0008` says about *how* applies — reported at the later entry, once per entry past the first.

**Fix**: Remove the duplicate entry, or rename one of the paths.

### E0113 `sub-routes-without-outlet`

A tile declares `sub-routes` but renders no `route-outlet`, in its body or in any tile it renders. The matched child route would have nowhere to render — the page would silently miss its child content even though the compile succeeded.

> `Tile "<name>" declares sub-routes but renders no "route-outlet", in its body or in any tile it renders — the matched child would have nowhere to render`

The outlet does not have to be written in the tile's own body. The runtime fills the first `route-outlet` in the tree the tile renders ([Routing §3.6.3](./routing.md#_3-6-3-matching-rules)), and code generation builds that tree from the body: it inlines each tile the body calls (`Outlet()`) or names (`Outlet`), the branches of `for` / `when` / `if` / `match`, and the positional arguments of a builtin that renders children, such as `column`, `card` or `modal`. So an outlet in a layout helper counts, however many tiles down, and so does a body that is the helper itself (`= Outlet`). A tile that declares `sub-routes` of its own counts too: its outlet, inlined into this tile, shows this tile's matched child; the nested tile's own `sub-routes` apply only where it is itself the route target. An outlet under a branch counts as it does when written directly in the body; when the branch does not render, the runtime reports the child it discarded.

Only the tiles the body renders are followed. An outlet passed positionally to a builtin that renders no children does not count: `button`, `input`, `textarea`, `check`, `radio`, `switch`, `select`, `slider`, `spinner`, `progress`, `skeleton`, `toast`, `video`, `divider`, `error` and `route-outlet` drop their positional arguments, so `spinner(Outlet)` renders no outlet. Nor does an outlet written as a named argument, which nothing renders (`column(x=when(c, route-outlet()))`, itself [E0201](#e0201-type-mismatch)), or one that appears only in an `error-boundary` fallback, the tile's own or a rendered tile's: a fallback is not part of the body.

**Fix**: Add a `route-outlet()` where the child should appear — in the tile body, or in a tile it renders — or remove the `sub-routes` block.

### E0114 `sub-routes-without-wildcard-parent`

A tile declares `sub-routes` but its parent route in `app.routes` is not a wildcard (`/*`) pattern. Without a wildcard parent the runtime never reaches the nested matcher, so the sub-routes can never apply. See [Nested Routes](./routing.md#_3-6-nested-routes).

> `Tile "<name>" declares sub-routes but its parent route "<path>" is not a wildcard pattern (must end with "/*")`

**Fix**: Change the parent route's pattern to end with `/*` (e.g. `/settings` → `/settings/*`), or remove the `sub-routes` block.

### E0115 `reserved-slot-name`

A `slot` is declared with a name the compiler resolves before it consults the slot table, so nothing can ever read it. The name is `route`, the router-maintained route slot ([Routing](./routing.md#_3-2-current-route-state)) — every other such name (`now`, `self`, …) is a reserved word the lexer rejects first. Without this diagnostic the declaration compiles and the slot silently renders the route object instead of its own value.

> `Slot "<name>" collides with <what it collides with>; reads of it never see this slot`

**Fix**: Rename the slot.

### E0116 `undef-call` / `undef-variant` / `undef-qualifier`

A name resolves to nothing: a callee (`undef-call`), a variant constructor (`undef-variant`) or a qualifier (`undef-qualifier`). The callee comes first, and the other two follow it.

A call `f(...)` names no function. The candidate set is the program's `fn` definitions plus the built-in calls, which are spread across three documents:

| Callee | Where it is specified |
|---|---|
| `now` (also written `Time.now`), `random`, `fmt`, `panic` | [Standard Library §2.4](./stdlib.md#_2-4-built-in-functions) |
| `Duration.*`, `Bytes.*`, `<T>.fresh` / `.parse` / `.show` | [Standard Library §2.2](./stdlib.md#_2-2-collection-methods), [§2.4](./stdlib.md#_2-4-built-in-functions) |
| `Decoder.*`, `EffectId.none` | [HTTP / Storage §6.1.4](./http.md#_6-1-4-the-decoder-type), [Standard Library §2.1.1.1](./stdlib.md#_2-1-1-1-effectid) |
| `file-url` | [Forms §5.10](./forms.md#_5-10-file-upload) |
| `prefers-dark` | [Style §4.6.1](./style.md#_4-6-1-following-os-settings) |

A member of `Decoder`, `EffectId`, `Duration` or `Bytes` written **without parentheses** is a call given no arguments, not a value: that is how `Decoder.Text` and `EffectId.none` are written, and `Duration.s` / `Bytes.from-text` are read the same way even though neither of those namespaces has a zero-argument member. So a member such a namespace does not declare is reported here rather than evaluating to nothing — `Duration.nope` is an E0116 — and a real member given no argument is an [E0213](#e0213-call-arity-mismatch). The four are namespaces whose every member is a built-in call. `Time` is read the same way, because `Time.now` — the `now` above, written with its type's name ([Standard Library §2.4.2](./stdlib.md#_2-4-2-time)) — is one of its members written without parentheses: `Time.nope` is an E0116 and `Time.parse` with no text an [E0213](#e0213-call-arity-mismatch), with or without parentheses. Unlike the four, `Time` keeps all of the `fresh` / `parse` / `show` every type has, so `fresh` and an argument-less `parse` / `show` get the type member's report ([E0802](#e0802-unimplemented-function), E0213) rather than the E0116 the four give them ([E0117](#e0117-undef-type)). The same rule holds on the name of any other type, and the report is the one the written call gets: with `type Stamp = nominal Time` and `type T2 = Time`, `Stamp.now` and `T2.now` are E0116, `Int.parse` and `Stamp.show` are E0213, and `NoteId.fresh` on a `type NoteId = nominal Text` is the call `NoteId.fresh()`. Parentheses round the name change nothing: `(Time).now` is `Time.now`. The name of a tag with no payload is that tag's value: with `type Color = Red | Green(Int)`, `Red.show` and `Red.show()` read the value's `show`, and `None.or(Some(1))` is an `Option(Int)`. Where a type has the same name, as in `type Mood = Mood | Calm`, `Mood.show` is the value's `show`, while `Mood.show()`, with the call's parentheses written, is the type's member and an E0213. No value has a `fresh` or a `parse`, so on a tag's name these two are a type's members too. A bare member on a qualifier that names nothing is an `undef-qualifier` (below), or for `fresh` and `parse` the E0117 of their call: a misspelt `Tim.now` is reported at `Tim`.

`run-reducer` is not in the set: it lowers only inside a generated property-test trial ([Testing §8.3](./testing.md#_8-3-property-tests)), and a property-test invariant is resolved by its own walk rather than through this check. In a program that declares no `fn run-reducer` ([Language §1.8.5](./language.md#_1-8-5-calling-from-tile-reducer)), writing it anywhere else is an E0116, and inside a test body it carries its own sentence, because the position is what is wrong rather than the name:

> `Call to "run-reducer" outside a property-test invariant`

The lowering reads `_init` and `_event`, which are bound only inside a trial, so the module a `given` or an `expect` produces dies with `_init is not defined` before a single test reports its result.

A builtin tile's name is not in the set either: a tile is no function, and a call to one is a tile only where a tile renders, as a positional argument of a container ([Language §1.7.1](./language.md#_1-7-1-syntax)); on another builtin that does not read its positional argument as content it is a tile that renders nothing, [E0129](#e0129-unrendered-arg). Called anywhere else where no `fn` has that name — a named argument, a user tile's input, any expression — it is an E0116 with a sentence of its own, again because the name is right and the position is wrong:

> `"<name>" is a tile, and a tile renders only as a positional argument of a container`

As a value builtin's content it is [E0236](#e0236-tile-as-content) instead.

> `Call to undefined function "<name>"`

Code generation lowers an unrecognised callee to a call on a binding of the same name, so without this check a misspelling compiles, builds, and throws `<name> is not defined` on the first evaluation. The accepted set is exactly the set code generation can lower — a checker looser than the lowering it guards is what produced that failure, and a stricter one would reject programs that run.

`E0801` is the same relationship for `obj.method(...)`, which is a different expression form and resolved separately.

**A variant constructor** is any capitalised name in an expression, with a payload or without one. It is `undef-variant` when it names a tag no union declares:

> `Reference to undefined variant "<name>"`

The tags are those of every union the program writes — a `type` body, or a union written inline in a slot's type, a record field, a `fn` parameter or result, an `effect`'s `in=` / `out=`, or a property test's `for-all` — wherever in the file it is written, and the standard library's: `Some` / `None`, `Ok` / `Err`, `FormValue`'s `TextV` / `NumberV` / `BoolV` / `FileV`, and `HttpBody`'s `Json` / `Form` / `Multipart` / `Text` / `Bytes` / `Empty` ([HTTP / Storage §6.1.3](./http.md#_6-1-3-the-httpbody-type)). Code generation builds a variant from any spelling, so a tag no union declares lowers to `{_tag: "<name>"}`: a value no `match` arm matches, unequal to every other value, with `undefined` in every field.

A position whose declared type judges the variant reports it there, naming that type: `slot s : Status = Zork` is [E0216](#e0216-unknown-variant), and a tag some union declares, given to a type that is not a union, is [E0201](#e0201-type-mismatch) (`slot n : Int = Idle`) — [E0202](#e0202-emit-arg-type-mismatch) as an `emit` argument. A type that is not a union names no tags, so it does not judge a tag no union declares: `slot n : Int = Zork` is `undef-variant`, with the suggestion the message draws from every union's tags, as it is wherever no type is declared, and the diagnostic's `untaggedType` names the declared type (`"Int"`). `undef-variant` is for a tag no union declares written where no union is declared, and for the positions no declared type judges — a `let`, an `effect`'s `map-request` outside the fields held to a type ([HTTP §6.6.1](./http.md#_6-6-1-request-fields)), an operand of `==` — so one mistake is one diagnostic.

**A qualifier** is the `Q` of a `Q.member` written without an argument list. It may name a tag, whose value the member is read from (`Idle.show`), a type (`Time.now`), or one of the namespaces above, whose members are calls. One that names none of them is `undef-qualifier`, reported at the qualifier rather than as a variant of that name whose member evaluates to `undefined`:

> `Reference to undefined qualifier "<name>" in "<name>.<member>"`

So `decode: Decodr.None` is reported at `Decodr`. A qualifier written with an argument list is a call, and `undef-call` above.

Both messages end with ` — did you mean "<name>"?` when a candidate is close: a tag for a variant, and a tag, a type name or a namespace for a qualifier. A variant whose name a definition of the program has — a tile's name written as a value, say — gets no suggestion: the name is spelled right, and what is wrong is where it is written.

A capitalised name where a position takes a name rather than a value is not a constructor, and is resolved by that position's own check: a tile in an event trigger, a handler, a test event's target, an `expect.effects` entry, `confirm`'s `onYes` / `onNo`, a route target, a tag in a pattern ([E0209](#e0209-pat-unknown-variant)), and the type `Decoder.Json(T)` decodes to.

**Fix**: Correct the spelling, declare the `fn`, or add the tag to a union. `kumiki fix` proposes the closest name, but no tag where the declared type is no union, and none for a name a definition has.

### E0117 `undef-type`

A type name resolves to nothing: it names no `type` definition, no [standard-library type](./stdlib.md#_2-1-built-in-types), and no type parameter of the enclosing `type` definition.

> `Reference to undefined type "<name>"[ — did you mean "<type>"?]`

The suggestion is the type with a close name, or the one [another language's name](#names-of-other-languages) stands for: `Text` for `String`.

An unresolved name is *opaque*, and an opaque type accepts every value — so before this check `slot v : NoSuchType = 1` was accepted, and so was every subsequent use of `v`. One misspelling turned off value checking for everything downstream of it.

The name is the one mistake, so E0117 is the one report of it: past it the name is opaque, and neither a value written against it nor a use of that value is an [E0201](#e0201-type-mismatch) against a type that does not exist. An **application** of the name is opaque the same way — `slot y : Foo(Int) = 1` is E0117 alone, with no E0201 on the `1` — and so is an application of a misspelt constructor such as `Lst(Int)`, wherever the application is written: a record field, a `List(…)`, an alias, a `nominal`, a `where`. An application of a standard-library constructor (`List(Int)`, `Option(Text)`) or of a program's own generic (`G(Int)` for a `type G(T) = …`) is a type, and a value is checked against its arguments as usual.

Type parameters are in scope inside the body of the definition that declares them, and only there: `type Box(T) = {v: T}` is fine, `type Box(T) = {v: U}` is not. A parameter written with arguments (`T(Int)`) is in scope too, and is [E0210](#e0210-type-arity-mismatch) rather than this. No other declaration site (`slot`, `fn`, `effect`, `tile in=`) has type parameters, so an unresolved name at one of those is always an error.

A **call's qualifier** is a type name too. `T.fresh()`, `T.parse(t)` and `T.show(v)` are lowered on any capitalised `T` — codegen matches the shape by regex — so a qualifier that names no type is lowered anyway unless it is refused here. `parse` reads its text by the base the qualifier resolves to ([Standard Library §2.4.3](./stdlib.md#_2-4-3-type-conversion)), and a name that resolves to no type has no base to read by. When `parse` branched on the qualifier's name instead, a misspelling did not fail, it changed which branch ran: `Itn.parse("12")` answered `Some("12")`, which an `Int` slot then held and every later sum concatenated. `fresh` and `show` discard the qualifier, so a misspelling there produces the same value — and the name is reported because a qualifier that resolves to no type is wrong on its own terms, which makes this check deliberately stricter than the lowering for those two. The qualifier resolves against the same namespace as any other type name, primitives included, and must be spelled as one: a name with a hyphen is not a qualifier, and a call written with one is [E0116](#e0116-undef-call-undef-variant-undef-qualifier) rather than this. A qualifier that resolves to a type **constructor** — `List`, or a `type Box(T)` — names a type and is not one; that is [E0124](#e0124-type-constructor-qualifier).

`Decoder`, `EffectId`, `Duration` and `Bytes` are the exception, in both spellings and whether or not the name is also a type: their members are exactly the built-in calls [E0116](#e0116-undef-call-undef-variant-undef-qualifier) lists, so `fresh` — and `parse` / `show` written with no argument — do not resolve inside them and are that E0116 rather than this. Given its argument, `parse` / `show` is the type member of [Standard Library §2.4.3](./stdlib.md#_2-4-3-type-conversion) on these qualifiers as on any other: `Duration.parse(t)` is an `Option(Duration)` and `Duration.show(d)` a `Text`. What the exception is for is `fresh`, which ignores the qualifier it is written on, and a `parse` / `show` written with no argument, which is no member of these namespaces — `EffectId.fresh()` and `Duration.fresh()` both lowered to a freshly minted id, one where the author wrote the empty sentinel and one straight into a `Duration` slot, and neither was reported. `Duration` is a standard-library type and `Bytes` a primitive, so this is the one place a real type name does not answer for `fresh`, or for `parse` / `show` without an argument.

The argument of **`Decoder.Json(T)`** is a type too, though it is written where a value goes and parses as one ([HTTP §6.1.4](./http.md#_6-1-4-the-decoder-type)). The lowering decodes by it, so each name in it — the type, an application's head and its arguments, the type of each field of a record written in place — resolves as it would in a declaration, wherever the call is written: a `map-request`, a `fn` that builds the request, a `let`. A misspelling there is the opaque name above, and the decoder the build lowered for it checked nothing at that position: `Decoder.Json(Map(TodoIdd, Todo))` passed `check` and dropped the uuid check on the keys, so a stored map whose keys were not uuids came back `.ok`. The argument is resolved exactly as a declared type is, its arity and applications included, so `Decoder.Json(List(Item, Int))` is [E0210](#e0210-type-arity-mismatch). An argument that does not spell a type throughout — a value such as a text literal or a slot, or an application or record with a value anywhere inside it — names no type and lowers to the `"json"` sentinel. Each argument or field inside it that does spell a type is still resolved as one, so `Decoder.Json({note: Notte, n: 1})` is E0117 at `Notte`; its values are checked as values, and the head of an application that holds a value is not resolved. A tuple is such a value, whose items are resolved the same way: a tuple type is written `Tuple(A, B)`, so `(Note, Int)` is the tuple value it types, and with every item a type it is [E0241](#e0241-tuple-as-type). Nor is an argument after the first resolved, which is [E0213](#e0213-call-arity-mismatch).

**Fix**: Correct the spelling, define the type, or add the name to the enclosing definition's parameter list. `kumiki fix` proposes the closest type name.

### E0241 `tuple-as-type`

The argument of `Decoder.Json(T)` is a tuple whose items are all types, or tuples whose items are, such as `Decoder.Json((Note, Int))`. `T` is a type ([E0117](#e0117-undef-type)), and a tuple type is written `Tuple(T1, ..., Tn)` ([Language §1.3.2](./language.md#_1-3-2-built-in-generic-types)): `(a, b)` is how a tuple *value* is written, and no declared type is spelt that way (`slot p : (Int, Text)` is a parse error at the `(`). So the argument names no type, and the decoder would check nothing of what its items say.

> ``The tuple `(<type>, <type>)` is a value, and Decoder.Json decodes by a type: write the tuple type as `Tuple(<type>, <type>)` ``

It is reported at the tuple's `(`, wherever in the argument the tuple stands: `Decoder.Json(List((Note, Int)))` and `Decoder.Json({pair: (Note, Int)})` are E0241 at the inner tuple. A tuple inside such a tuple is part of the one tuple type written this way, which is reported once, at the outer `(`: `Decoder.Json(((Note, Int), Text))` names `Tuple(Tuple(Note, Int), Text)`. When the outer tuple holds a value, as `((Note, Int), 1)` does, only the inner one is reported. Each item is still resolved as a type, so a misspelt one is E0117 at its name, reported after this, and never [E0116](#e0116-undef-call-undef-variant-undef-qualifier) as an undefined variant, which `check` reported before. A tuple with a value among its items, such as `(Note, 1)`, names no type like any value and is not reported, though its items that spell types are resolved. A tuple in an argument after the first is left to [E0213](#e0213-call-arity-mismatch).

**Fix**: Write the type the message names: `Decoder.Json(Tuple(Note, Int))`. That decoder holds each member to its own type, at its index.

### E0118 `undef-theme`

`app.theme = <name>` where `<name>` is neither a `theme` definition nor a slot. Both are legal: a theme name selects that theme, and a slot selects whichever theme its value names, so the theme can change while the app runs ([Style §4.6](./style.md#_4-6-dark-mode)).

> `Reference to undefined theme "<name>"`

A name that resolves to neither leaves the runtime looking up a theme that was never registered. It falls back to the built-in defaults and renders, so the app looks merely unstyled rather than misconfigured.

**Fix**: Correct the spelling, or declare the theme. `kumiki fix` proposes the closest theme or slot name.

### E0119 `route-bind-out-of-scope`

A reducer reads `$route`, but the runtime does not put one in that reducer's payload. `$route` is bound in a `route.enter` / `route.leave` / `route.error` reducer, and in the reducer a link names as its `prefetch` target — which fires with the same binding so one body can serve both the prefetch and the navigation ([Routing §3.4](./routing.md#_3-4-route-lifecycle), [§3.8](./routing.md#_3-8-prefetch)). Every other trigger applies the reducer with a payload that has no route in it, and so do a tile's handler prop and a `confirm`'s `onYes` / `onNo`: a route reducer one of them also names may not read `$route` either, and the message says which of them calls it.

> `"$route" is only bound in a route.enter / route.leave / route.error reducer and in a link's prefetch target; nothing binds one here, so every field off it reads undefined. Read the "route" slot instead — it holds the current route and is in scope everywhere`

Without this check the read lowers to an empty object: `$route.params.get-or("id", "")` returns the fallback and `$route.pattern` returns `undefined`, so every comparison against them is false and the reducer's whole body quietly does nothing. A `fn` or a tile body is not applied with a payload at all, so `$route` there is an undefined name ([E0103](#e0103-undef-ref-undef-slot)) rather than this, and an `app.init` argument reports [E0120](#e0120-route-in-app-init) — which is what lets the message above promise the `route` slot without qualification: the one position where that advice would not hold never reaches this check. A name an enclosing `let` or pattern binds is that binding, not the payload, and is not reported at all.

**Fix**: Read the `route` slot ([Routing §3.2](./routing.md#_3-2-current-route-state)), which the runtime maintains and every layer can read. `kumiki fix` proposes the rewrite. Where a link prefetches the reducer too, `$route` is the route the link goes to, which the slot does not hold yet: name another reducer in the handler prop or the `confirm`, one that reads the slot. The message then says so, and `kumiki fix` leaves the read as it is.

### E0120 `route-in-app-init`

An `app.init` argument reads `route` or `$route`, or calls a `fn` that reads one. Init arguments are evaluated **once**, while the app object is being constructed ([Language §1.12.1](./language.md#_1-12-1-when-init-arguments-are-evaluated)); the runtime installs `app.live.route` during the mount that follows, so at the moment these arguments are captured there is no route to read.

> `"<name>" is not available in an app.init argument: these arguments are evaluated once, while the app object is being built, and the runtime installs the route during the mount that follows. Take the route from a route.enter reducer, which runs with the route the app landed on`
>
> `"<name>" is not available in an app.init argument through "<fn>" (<fn> → … → <name>): …`

Without this check the argument lowers to `_live["route"]` and captures `undefined`, so `init = [load(route.path)]` compiles clean and throws `Cannot read properties of undefined (reading 'path')` at mount — the app never renders. `$route` is the same hole from the other side: nothing binds one here, and [E0119](#e0119-route-bind-out-of-scope)'s advice would send the author to the `route` spelling this check rejects.

**The restriction is on what the argument reaches, not on how it is spelled.** A `fn` that reads the route is correct — it is not in the slot table, so the purity rule does not see it, and every other caller runs after the mount that installs it. Only the call from `app.init` is wrong, and it is wrong more loudly than the direct read: the call lands in the app object literal, so the module throws while it is being *imported* and nothing loads at all. The call is followed through as many hops as it takes, and the chain that gets there is in the message, because a report naming only the called `fn` sends the author to a definition that is not itself wrong.

**Fix**: Take the route from a `route.enter` reducer ([Routing §3.4](./routing.md#_3-4-route-lifecycle)), which the runtime applies with the route the app landed on. An `init` entry that needs nothing from the route stays where it is; one that calls a `fn` for something else keeps that call.

### E0121 `reserved-bind-name`

An `effect-event` trigger binds a payload positional to `$el`, `$event` or `$route`. Those three are the [positional bindings](./language.md#_1-6-5-positional-binding), and the compiler declares all three in every reducer body — seeded from whatever the trigger's payload carries, which for an effect event is `{$1, $2}` and so carries none of them. A bind that takes one of the names is therefore a second declaration of it.

> `"<name>" is a positional binding the compiler declares in every reducer body, so an effect-event bind cannot also take the name — the two declarations collide and the module does not load. Rename the bind`

Without this check the reducer lowers to a body that declares the same `const` twice, so the whole module throws `SyntaxError: Identifier '<name>' has already been declared` at load and the app never renders — with `check` and `build` clean, and the emitted source reading as if it were. A bind named `$1` is not reported, because nothing else declares one; the digit does not tie it to a position either way (`on=load.ok(_, $1)` binds the *second* positional to it). Neither is `$now` reported, which nothing declares at all.

**Only an `effect-event` bind is checked.** A `let` in the body may still take one of the names, and should: a name declared over one already in scope shadows it ([Language §1.6.7](./language.md#_1-6-7-scoping-and-shadowing)), so the `let` wins for every read below it and [E0119](#e0119-route-bind-out-of-scope) reports none of them. That is why the rule here is about the bind list and not about the names: a bind names the payload's positionals, so a bind that took `$el` would have nowhere left to put the positional it stands for, while a `let` has an outer binding to shadow and a value of its own to put there.

`$route` collects this and nothing else. The bind still enters the reducer's scope, so the body's reads resolve to it rather than to a payload field out of its trigger's scope — [E0119](#e0119-route-bind-out-of-scope) would otherwise fire on every one of them and send the author to the `route` slot for a name they chose themselves.

**Fix**: Rename the bind.

### E0122 `duplicate-pattern-bind`

One pattern binds a name twice — `Both(a, a)`, or `(dup, dup)`. The binds of a pattern are **peers**: nothing nests them, so there is no scope between them for the second to shadow the first ([Language §1.6.7](./language.md#_1-6-7-scoping-and-shadowing)), and one of the two values the pattern names is left with no name to read it by. A whole pattern is one namespace, so a tuple's items are checked against each other as well.

> `"<name>" is bound twice in this pattern. The two binds are peers — nothing nests them, so the second does not shadow the first — and one of the two values the pattern names would be unreadable. Rename one`

Without this check the arm compiles: the second bind takes an identifier of its own and every read of the name in the body silently resolves to the *later* value, with `check` and `smoke` both clean. Before the shadowing rule reached patterns it was a module that threw `SyntaxError: Identifier '<name>' has already been declared` at load, which is louder and no more useful — either way the arm does not mean what it says. `_` is exempt, however many times it is written: it names nothing, and a pattern is expected to carry several.

Two *arms* binding the same name are unaffected — they are alternatives, each with its own scope — and so is a bind that shadows a name from outside the pattern, which is the rule working as [§1.6.7](./language.md#_1-6-7-scoping-and-shadowing) states it.

**Fix**: Rename one of the two binds, or write `_` for the value the arm does not read.

### E0123 `duplicate-effect-bind`

An `effect-event` trigger binds two of the payload's positionals to one name — `on=load.ok(dup, dup)`.

> `"<name>" is bound twice in this trigger: it names $<i> and then $<j>, so the two binds are peers — nothing nests them, the second does not shadow the first, and $<i> has no name left to read it by. Rename one, or write "_" for a positional the reducer does not read`

This is [E0122](#e0122-duplicate-pattern-bind)'s rule at the trigger rather than at a pattern, and the same collision as [E0121](#e0121-reserved-bind-name) from the other side: there a bind takes a name the compiler declares, here it takes a name another bind declares. Codegen emits one `const` per bind, so the reducer body declared the name twice and the whole module threw `SyntaxError: Identifier '<name>' has already been declared` at load — nothing rendered, with `check` and `build` clean and the emitted source reading as if it were.

A bind list names the payload's positionals **in order**, so two binds naming one thing is not an abbreviation for anything: whichever value the name resolved to, the other positional would have no name to read it by. The index in the message is the position — `_` occupies one rather than skipping it, so `on=load.ok(_, x, x)` is a collision between `$2` and `$3`.

`_` itself is exempt however often it is written: it names nothing, and it is the spelling for a positional the reducer does not read.

**A repeated name that is also a reserved one is E0121 alone.** `on=load.ok($el, $el)` collects one E0121 per bind and no E0123: those reports already say to rename the bind, and renaming it settles the duplicate too, so a third would repeat one mistake rather than name another. The bind still enters the reducer's scope either way, so the body's reads resolve to it and collect nothing further.

**Fix**: Rename one of the two binds, or write `_` for the positional the reducer does not read.

### E0124 `type-constructor-qualifier`

A type-member call — `T.fresh()`, `T.parse(t)`, `T.show(v)` — is qualified by a type **constructor** rather than a type: a name that still wants its type arguments, like `List`, `Map`, `Tuple` or a `type Box(T) = …`.

> `Type "<name>" takes <n> type argument(s), so it is not a type on its own — "<name>.<member>" needs one that takes none`
>
> `Type "<name>" takes <n> type argument(s), so it is not a type on its own — "<name>.parse" needs one that takes none and whose base has a reading of a text (Int, Float, Time, Bool, Text or Bytes)`
>
> `Type "<name>" takes <n> type argument(s), so it is not a type on its own — "<name>.fresh" needs one that takes none and that a Text goes into`

`Tuple` takes any number of arguments, and the message says `type arguments` without a count for it; variadic is still not zero. The second line is the one for `parse`: it names the bases a text has a reading as, because naming the application is not the whole repair there. The third is `fresh`'s, for the same reason: the applied type still has to be one a uuid `Text` goes into, or the call is [E0802](#e0802-unimplemented-function).

The name is a type's, so [E0117](#e0117-undef-type) does not apply; the callee is one of the type members, so [E0116](#e0116-undef-call-undef-variant-undef-qualifier) does not either; and there is no type for the call to have, so nothing reaches [E0201](#e0201-type-mismatch). Each check was right on its own terms, and the call fell between them: `slot n : Int = Box.fresh()` stored a uuid string in an `Int` slot with nothing reported. On `parse` this is the one report, ahead of [E0802](#e0802-unimplemented-function): a qualifier that is no type has no reading to ask about.

**Fix**: Name the application as a type and qualify the call with that — `type OrderId = Tagged(Int)` for a `type Tagged(T) = nominal Text`, then `OrderId.fresh()`. For `fresh`, the applied type has to be one a `Text` goes into ([Standard Library §2.4.1](./stdlib.md#_2-4-1-id-generation)): `type IntBox = Box(Int)` for a `type Box(T) = nominal List(T)` names a type, and `IntBox.fresh()` is then [E0802](#e0802-unimplemented-function). For `parse`, the applied type also needs a base with a reading of a text ([Standard Library §2.4.3](./stdlib.md#_2-4-3-type-conversion)): `type Tagged(T) = nominal Text` then `type OrderId = Tagged(Int)` reads by `Text`, but a container never has one — `type IntList = List(Int)` then `IntList.parse(t)` is [E0802](#e0802-unimplemented-function) — so for `List.parse`, `Map.parse` and the like, parse the parts into `Int`, `Text`, … and build the value in a `fn`. `kumiki fix` does not repair this: which arguments to apply is the author's choice, and the skip reason says so.

### E0125 `redirect-unbound-param` / `redirect-off-origin`

A redirect's target is not a path of this app that the redirect can deliver ([Routing §3.10](./routing.md#_3-10-redirects-static)). Reported at the redirect entry, in the app's `routes` and in a tile's `sub-routes` alike. An entry written at `/404` is not checked: it is never followed, and is reported as [E0001](#e0001-404-is-redirect-404-in-sub-routes-404-spelling-no-route), or as [E0008](#e0008-duplicate-clause-duplicate-key-duplicate-field-duplicate-param-duplicate-variant) beside a `/404` tile in `app.routes`.

- `redirect-unbound-param`: the target names a parameter, or the wildcard `*`, that its source does not bind. The runtime puts into the target what the source matched — for each `:name`, the segment it matched, and for `*`, the rest of the path — and leaves every other segment as written, so a name the source does not bind would reach the URL as written: `"/old" ->> "/items/:id"` would land on the path `/items/:id`, where `route.params.id` reads `":id"`. Reported once per name. A source binds each `:name` segment it writes, and `*` when it has a wildcard. Nothing written after a `*` binds: the wildcard has taken the rest of the path by then. Names are compared as written, so `"/old/:id" ->> "/items/:key"` is this error although the source binds a parameter — not the one the target asks for. A query or a hash in the target is not read for names: `"/old/:id" ->> "/items/:id?ref=old"` names `:id` alone.
  > `Redirect "<source>" ->> "<target>" names "<segment>", which "<source>" does not bind`
- `redirect-off-origin`: the target names an origin of its own — a scheme, as in `https://example.com/away`, `mailto:me@example.com` or `tel:+81-3-0000-0000`, or a host, as in `//cdn.example.com/a` — rather than a path. A redirect replaces the URL inside the app's own history, as a `navigate-replace` does, and a browser refuses a URL on another origin there (`history.replaceState` throws a `SecurityError`), so such a redirect cannot apply: the runtime stops it, reports it and applies none of its chain ([Routing §3.10](./routing.md#_3-10-redirects-static)). The route table holds no origin to compare a target with, so a target that names any origin is reported, the app's own included. A target that begins with a scheme names one whatever follows it, `http:b` and `HTTP:/x` included, whichever scheme the app is served on, and so does one that names a host the URL parser cannot read (`http://[`, `//[`, `//a:99999`). A target is judged once it resolves against its source, as the runtime resolves it, so `".//evil.com"` from `/old`, which resolves to the path `//evil.com` of this app, is not reported. A target led by a parameter or a wildcard (`"/go/:x" ->> ":x"`) takes its value from the visitor's URL, which check does not see: the runtime stops it there if that value names another origin. It is the entry's one report: a name in it that the source does not bind is not reported as well, and a chain of static redirects ends at it, so it is no [E0010](#e0010-redirect-cycle) cycle either, whatever path it names.
  > `Redirect "<source>" ->> "<target>" leaves the app: a redirect lands on a path this app serves, and "<target>" names an origin of its own — to send a visitor there, render a link(to="<target>")`

**Fix**: Name in the target what the source binds (`"/old/:id" ->> "/items/:id"`), or bind in the source what the target needs — a `*` in the target wants a wildcard source (`"/docs/*" ->> "/help/*"`). A target meant to be the same for every path the source matches names nothing: `"/old/:id" ->> "/items"`. For `redirect-off-origin`, write a path of this app (`"/old" ->> "/new"`). To send a visitor to another site, render a `link(to="https://example.com/away")`: the browser follows that click itself ([Routing §3.3.1](./routing.md#_3-3-1-the-link-element-recommended)).

### E0127 `fn-as-value`

A `fn` name is written without its parentheses where a value goes. A `fn` is not a value — there are no lambdas ([Language §1.9.1](./language.md#_1-9-1-prohibitions)) — so the bare name is always the same mistake: the call is missing.

> `"<name>" is a fn, and a fn is not a value — write the call: <name>(<params>)`

Without this check the name lowered to the generated function itself. `emit load(label)` dispatched a *function* where the effect declares `in=Text`: a storage key stringified to the function's source, an HTTP body serialised to `undefined` and the request went out anyway. Nothing reported it at any tier — the value was of no type the checker could decide, so every comparison was silent — and `app.init = [load(label)]` reached the same place before the app had mounted.

A name that a local bind ([Language §1.6.7](./language.md#_1-6-7-scoping-and-shadowing)), a parameter or a slot of the same name shadows is that value, not the fn, and is not reported.

**The one position a bare `fn` name is right** is the fragment argument of a higher-order method ([Language §1.8.6](./language.md#_1-8-6-partial-application-and-higher-order-functions)). There it is not a value but the call the method makes with its own positionals, and it lowers to that call:

| Method | Fragment argument | Positionals it binds |
|---|---|---|
| `filter`, `map`, `find`, `sort-by`, `to-map`, `group-by` | the only one | `$1` (the element); over a `Map` or a `List` of pairs (`.entries`), `$1` (the key) and `$2` (the value) |
| `fold(init, f)` | the second | `$1` (accumulator), `$2` (element) |
| `flat-map`, `map-err` | the only one | `$1` |
| `update(k, f)` | the second | `$1` (the current value) |

`xs.map(double)` is `xs.map(double($1))`, and `xs.fold(0, add)` is `xs.fold(0, add($1, $2))`. The named `fn` takes the first of those positionals, as many as it declares, so it must declare at least one and no more than the method binds — otherwise it is [E0213](#e0213-call-arity-mismatch). `fold`'s `fn` declares exactly two, because the element is the second: one of one would fold nothing in. A `filter` / `map` / `find` / `sort-by` / `to-map` / `group-by` `fn` declares two only where the fragment takes each value apart — a Map's filter or map, a pair ([Stdlib §2.2.3](./stdlib.md#_2-2-3-list-t)); over any other receiver whose type the checker can decide, a second parameter would receive nothing, or the JS index or the element again where the lowering falls back, and is E0213 too. Every other argument, including `fold`'s first, is a value and takes this check.

Past the count, the name is checked as the call it stands for, in the scope the fragment binds: each parameter against the positional it is handed, of the type [Language §1.8.6](./language.md#_1-8-6-partial-application-and-higher-order-functions) gives it, and the `fn`'s result wherever the method checks the fragment's — the key of `sort-by`, the new value of `update`, the next accumulator of `fold`. So `xs.map(loud)` with `fn loud(t: Text)` over a `List(Int)` is [E0201](#e0201-type-mismatch) at `loud`, as `xs.map(loud($1))` is at the `$1`; over a `Map(Text, Int)`, `m.filter(keep)` takes `fn keep(k: Text, v: Int)` and reports `fn keep(k: Int, v: Int)`; and `xs.fold(0, f)` checks `f`'s first parameter against the accumulator: `Int`, or the wider type `f` answers. A positional whose type the checker cannot decide is checked against nothing.

**Fix**: Write the call — `label()`, or `greet(first, last)` with the arguments it declares.

### E0128 `value-as-child`

A value is written where a tile is expected. Two kinds of place expect one ([Language §1.7.1](./language.md#_1-7-1-syntax)):

- A positional argument of a builtin that renders its positional arguments as children: a container — `column`, `row`, `card`, … ([Language §1.7.1](./language.md#_1-7-1-syntax) lists them). Such a builtin renders a positional argument only when it is a tile: a `tile-expr`, or the name of a tile the program defines, written alone or called (`leaf`, `leaf()`). A value builtin reads its positional argument as a value, and every other builtin (`button`, `progress`, …) renders no positional argument, tile or value: one written there is [E0129](#e0129-unrendered-arg).
- A whole `tile-expr`: a `when` / `if` / `for` / `match` arm, a tile's body, and a tile-test's `expect`. The parser reads a name written there as a tile call, so a value named there — a slot, a `fn` call, a loop variable, a `match` binding, a variant constructor — is a call of a tile that does not exist.

In either place, a name that is neither a tile nor a value is [E0105](#e0105-undef-tile) instead. A variant constructor is a value there, bare or applied — `None`, `Some(1)`, `Ok(x)`, or a tag of any other union: the standard library's (`HttpBody`'s `Empty`), a program `type`'s, or one written inline (`slot mode : Light | Dark`) — so `column(text("a"), None)` and `when(c, Circle)` are E0128, unless the program defines a tile of the same name, which is then that tile. A name read after the scope that declared it ended — a `for` loop's variable after the loop, a `match` arm's binding in a sibling arm — is [E0103](#e0103-undef-ref-undef-slot), carrying that scope, as it is anywhere else. In an arm a builtin tile's name is the exception: no value in scope has it, so written alone it is the builtin's call, as it is when nothing has the name (`match pick with | Some(spinner) -> Header | None -> spinner` renders a spinner for `None`).

> ``A value is not a tile: <builtin> renders a positional argument only when it is a tile, so this one renders nothing. Show the value with a tile — `text(…)` ``
>
> ``A value is not a tile: <place> has to be a tile. Show the value with a tile — `text(…)` ``
>
> `` `<name>` is a builtin tile named without its call: <builtin> renders a positional argument only when it is a tile, so this one renders nothing. Call it — `<name>()` ``

The first is a value as a positional argument, and for a `fn` call or a `let` it goes on to say where that is written instead: `` — or write it where it is used, a `fn` call as `Card(f())` and a `let`'s value in place of its name ``. The second is a value where a whole `tile-expr` stands, and `<place>` names it: ``a `when` arm``, ``an `if` arm``, ``a `for` arm``, ``a `match` arm``, `a tile's body` or `` a tile-test's `expect` ``. The third is a builtin tile's name written as a positional argument without its call: `column(divider)` names `divider` and renders nothing, where `column(divider())` renders it. In an arm or a body the parser reads the same name as the call, so `when(c, divider)` renders a divider and is not reported. A builtin tile's name that a value in scope has too — a loop variable called `spinner` — is that value wherever it is written alone ([Language §1.6.7](./language.md#_1-6-7-scoping-and-shadowing)): it draws the first form in a container and the second in an arm, a body or an `expect`, so `for spinner in xs when(c, spinner)` is ``a `when` arm``. Written with its call or a prop block (`spinner()`, `divider {id: "d"}`), it is the builtin in both. A lower-cased call in a container is a value where it calls a `fn` the program declares or a built-in function, or is part of a longer expression: `column(greeting())` and `column(greting().show)` draw the first form. Any other call of a name no tile has is [E0105](#e0105-undef-tile), as it is in an arm: `column(greting())`, `column(checkbox(bind=done))`. A call of a tile the program defines under a name no builtin tile has is that tile there, as its name alone is, whatever value or `fn` has the name too: `column(leaf())` renders `leaf` beside a `fn leaf`, and `column(needs())` is [E0213](#e0213-call-arity-mismatch) for a tile that declares `in=`, as `column(Needs())` is. A builtin tile's name called there is the builtin's call even where the program defines a tile of the name: with `tile divider` defined, `column(divider)` renders the program's tile and `column(divider())` the builtin.

Codegen drops a value in a positional argument, so `column(text("a"), 42)` rendered only the `text`, `column(text("a"), n)` with `n` a slot put a `null` into the child list, and `column(let x = 42 in Card(x))` mounted an empty root. A `let` hid a tile from the checker as well: `Card`'s argument was not compared with its `in=`, and a builtin under it was looked up as a `fn` (E0116). The diagnostic is at the value, and nothing inside the value is checked — a diagnostic in there, wrong or right (an undefined name), shows once the value is moved where it belongs.

A value where a value belongs is not reported: a value builtin's content (`text(let x = 1 in x.show)`), a user tile's input (`Card(let x = "a" in {label: x})`), a named argument. A tile as a value builtin's content is [E0236](#e0236-tile-as-content), and a `when` / `for` as a user tile's input or another named argument is [E0201](#e0201-type-mismatch), save the exceptions listed there. Where a `tile-expr` is the whole of a body — a tile body, or a `when` / `if` / `for` / `match` arm — a `let` is a parse error instead (`tile Foo = let x = 0 in …`, `when(c, let x = 1 in …)`), and so is any other value that is not a name or a call: a literal (`when(c, 42)`) or a member read (`when(c, total.show)`).

**Fix**: Show the value with a tile — `column(text(n.show))`, `when(c, text(total.show))` — or write it where it is used — `column(Card({label: "a"}))`. A value a `fn` computes goes in the same places, since the call is a value too: show it with a tile — `column(text(greeting()))` — or call the `fn` where the value is used — `column(Card(f()))`. Write a builtin tile's call where it is named — `column(divider())`.

### E0129 `unrendered-arg`

A builtin is written with an argument it never renders. A value builtin reads its content from one place ([Standard Library §2.3.2](./stdlib.md#_2-3-2-text-elements)): `text`, `heading`, `code` and `markdown` from their first positional argument; `link`, `label` and `editable` from their first positional argument, or `text=` when none is written; `image` and `icon` from `src=` and `name=`. Every other builtin renders its positional arguments as children — the containers [Language §1.7.1](./language.md#_1-7-1-syntax) lists — or renders none of them. What else is written goes nowhere:

- A positional argument past the one a value builtin reads. `text("A", "B")` renders `A`; `B` is dropped.
- A positional argument, tile or value, on a builtin that renders none: `image`, `icon`, and every builtin that is neither a value builtin nor a container — `button`, `input`, `textarea`, `check`, `radio`, `select`, `slider`, `switch`, `video`, `toast`, `progress`, `spinner`, `skeleton`, `error`, `divider` and `route-outlet`. `button(Header, text="Go")` renders a button that says `Go` and no `Header`; `progress(text("a"))` renders a bar and no `a`.
- `text=` on `text` / `heading` / `code` / `markdown` with no positional argument. `text=` is the label argument of `button`, `link`, `label` and `editable`, and a prop on the text builtins, so `heading(text=title)` renders an empty heading.
- `text=` beside a positional argument on `link` / `label` / `editable`. These read `text=` only when no positional argument is written, so `label(text="A", "B")` renders `B`; `A` is dropped.
- Any content argument on an `editable` that has a `bind=`. The field shows the slot, so `editable(bind=name, "init")` renders the value of `name`, and `editable(bind=name, text="init")` does too; `init` is dropped. What the field starts with is the slot's initial value.

> `` <builtin> renders its first positional argument only — positional argument <n> is never rendered. Join the values (`a + b`, `fmt(…)`) or give each its own <builtin> ``
>
> `` <builtin> renders no positional argument, so this one is never rendered. Write it as <args>, or show it beside the <builtin> ``
>
> `` <builtin> renders no positional argument, so this one is never rendered. Show it beside the <builtin> ``
>
> `` content is positional: write `<builtin>("…")` — `text=` is a prop on <builtin> and never renders (it is the label argument of button, link, label and editable) ``
>
> `` <builtin> renders its positional argument, so `text=` is never rendered — it is read only when no positional argument is written. Remove `text=` or the positional argument ``
>
> `` editable renders the value its `bind=` names, so `text=` is never rendered. Remove it, or make it the slot's initial value ``

On a builtin that renders no positional argument, `<args>` names what it shows in its place, from one table: `src=` on `image` and `video`; `name=` on `icon`; `text=` on `button` and `toast`; `bind=`, `value=` or `placeholder=` on `input` and `textarea`; `options=`, `bind=`, `value=` or `placeholder=` on `select`; `label=`, `bind=` or `value=` on `check`; `bind=` or `value=` on `switch`; `label=`, `bind=` or `selected=` on `radio`; `bind=` or `value=` on `slider`; `value=` or `max=` on `progress`; `field=` on `error`. `divider`, `spinner`, `skeleton` and `route-outlet` show nothing an argument gives them, and draw the third form. The argument is reported whole, and nothing inside it is checked — a tile, a `let`, a misspelt name — as for a value in a container ([E0128](#e0128-value-as-child)): a diagnostic in there shows once the argument is moved where it renders.

Each is reported at the dropped argument, and the diagnostic's `unrendered` field names which shape it is: `positional` for the first three forms, then `text-prop` and `text-shadowed`, and `positional-bound` or `text-bound` for the last, whose message says `this argument` for a positional one. The content a `bind=` replaces is removed whole, so nothing inside it is checked, and it draws none of the other forms. Nothing else reports these: the argument parses and builds, and never reaches the page, so a `smoke` run is green on it. With a positional argument also written, `text=` on a text builtin is an ordinary prop and is not reported.

`text=` and the block's `text` are one argument, so every shape a `text=` can have is reported in whichever spelling is written: `heading() {text: title}`, `label("B") {text: "A"}` and `editable(bind=name) {text: "A"}` are E0129 at the block entry, and the message says ``the block's `text` `` where it says `` `text=` `` above. Such a diagnostic has no `unrendered` field, since `kumiki fix` leaves the `{ … }` block as written; remove the entry, or move its value to where the builtin reads it. Where the builtin does read that argument, the block entry is its content (`label() {text: "A"}`, `image(alt="…") {src: url}`, [Language §1.7.1](./language.md#_1-7-1-syntax)), and nothing is reported.

**Fix**: Write the content where the builtin reads it — `heading(title)`, `image(src=url, alt=…)`, `button(text="Go")` — and join values meant to show together (`text(a + " " + b)`). A tile goes beside a builtin that renders none, in a container: `row(button(text="Go"), Header)`. `kumiki fix` removes the `text=` of a text builtin that has no positional argument, making its value the content, removes a `text=` that a positional argument shadows on `link` / `label` / `editable`, and removes the positional arguments and the `text=` of an `editable` that has a `bind=` — none of these changes what renders. Any other dropped positional argument has no single repair and is left to you.

### E0130 `capitalised-bind`

A bind starts with a capital letter: the payload of a variant pattern, `Wrap(Red)`, or the payload of an effect's outcome, `on=load.ok(None, _)`. Both positions only bind (a pattern's by [Language §1.9](./language.md#_1-9-expression-language), a trigger's by [§1.6.5](./language.md#_1-6-5-positional-binding)), so the name written there is a new one and takes whatever the position holds.

> ``"<name>" is a bind here, not a variant: it takes any payload, and a read of "<name>" is the variant, not what it took. Bind a lowercase name, and match that name to tell its variants apart: `<head>(c)`, then `match c with | … -> …` ``

`<head>` is the variant, or the effect's outcome in a trigger (`load.ok`), and its other binds stand beside `c`.

Without this check the arm, which reads as "a `Wrap` holding `Red`", matches every `Wrap`, and the trigger, which reads as "only where there is nothing", runs on every `ok`. `check` and `smoke` are clean, and the exhaustiveness check counts the arm as covering the whole variant. The bind has no use as a name either: a bare capitalised name in an expression is a variant, so `Wrap(Red) -> Red` gives the variant `Red` and not the payload. That holds of any capitalised name, so one that no union declares (`Wrap(Rde)`) is reported too. It is reported at the variant pattern, as E0122 is, and at the bind in a trigger.

**A repeated capitalised name is one E0130**, at the first bind that has it, and no [E0122](#e0122-duplicate-pattern-bind) or [E0123](#e0123-duplicate-effect-bind): `Both(Red, Red)` and `on=load.ok(None, None)` are one report each, since the bind has to be renamed whether or not the name is repeated.

A capitalised name that is a whole pattern, or an item of a tuple, is a variant with no payload, and is not a bind.

**Every other name an expression reads a value by** is held to the same rule where it is declared: a `slot`, a `fn`, a `fn`'s parameter, a `let`, a `for` variable and a `for-all` name ([Language §1.2](./language.md#_1-2-lexical)).

> `"<name>" starts with a capital letter, so a read of it is the variant "<name>" and not the <slot, parameter, …>. Start the name with a lowercase letter, here and where it is read`
>
> `"<name>" starts with a capital letter, so a call to it is the variant "<name>" and not the fn. Start the name with a lowercase letter, here and where it is called`

Where a union has the tag, nothing else would report it: with `type S = A | B`, `fn f(A: Int) -> S = A` answers the variant `A` for every argument. Where none has, each read would be [E0116](#e0116-undef-call-undef-variant-undef-qualifier) at the read, for a name that is spelled right. E0130 is the one report, and a read of the name has no type.

**Fix**: Bind a lowercase name and match it: `| Wrap(c) -> (match c with | Red -> … | _ -> …)`. Write `_` for a payload the arm does not read. For any other name, start it with a lowercase letter, there and where it is read.

## E02xx — Types

### E0201 `type-mismatch`

A value does not have the type its position requires.

> `Expected <declared> but got <actual>`
>
> `Expected <declared> but got <type>: "<name>" in this union is a variant with no payload, not the type <name> — to hold a value of that type, give the variant a payload, as in Of<name>(<name>)[, or use Option(<name>)]`
>
> `Expected <declared> but got Text: the variant "<tag>" is written without quotes`
>
> `Expected <declared> but got a tuple of <n> item(s)`
>
> `Expected <type>, the type of the <branch | arm | item | key | value> before it, but got <type>: where no type is declared, <branches | arms | items | keys | values> share one`
>
> `Operator "<op>" expects a number but got <type>`
>
> `Operator "<op>" expects Bool but got <type>`
>
> `Operator "<op>" cannot compare <type> with <type>`
>
> `Operator "<op>" cannot compare <type> with <type>: a Set is equal to no List — compare it with the List's .to-set`
>
> `Operator "<op>" cannot compare <type> with <type>: a Decoder has no equality`
>
> `Operator "<op>" cannot compare <type> with <type>: <type> holds a Decoder, which has no equality`
>
> `".<member>" cannot compare elements of type <type>: a Decoder has no equality`
>
> `".<member>" cannot compare elements of type <type>: <type> holds a Decoder, which has no equality`
>
> `Condition of "<form>" must be Bool but got <type>`
>
> `Expected <declared> but got variant "<name>"`
>
> `Expected <declared> but got {}, an empty Map, Set or record[: "<name>" in this union is a variant with no payload, …]`
>
> `Tile "<name>" expects a value of type <type> but got a tile`
>
> `` Named argument "<name>" on tile "<tile>" is a prop, and a prop's value cannot be a tile — nothing renders it. Write the tile as a positional child of a container — `column(when(c, …))` — or pass a value — `<tile>(<name>=…)` ``
>
> `Event handler arg "<name>" must be a reducer name`
>
> `Event handler prop "<name>" must be a reducer name`
>
> `link prefetch must be a reducer name`
>
> `credentials "<mode>" is not one of omit / same-origin / include; a browser refuses the request`
>
> `timeout <n> is not a number of milliseconds from 1 to 2147483647; every request is aborted before it can answer`
>
> `<tile>(bind=…) writes a Bool, but the bound value is <type> (see docs/spec/forms.md)`
>
> `select(bind=…) writes the chosen option's value, which is <type>, but the bound value is <type> (see docs/spec/forms.md)`
>
> `input(<min|max>=…) is a Time, which limits a field with type="date" / type="datetime-local" (see docs/spec/forms.md)`
>
> `"<prop>" of <tile> takes one value, and not one for each breakpoint (see docs/spec/style.md)`
>
> `".sort-by" orders by its key as "<" does, which needs a number, Text or Time, but the key is <type>`
>
> `".sort" orders its elements as "<" does, which needs a number, Text or Time, but these are <type> — sort-by orders them by a key`
>
> `".sort" orders its elements as "<" does, which needs a number, Text or Time, but these are <handle>`
>
> `".join" joins Text elements, but these are <type> — map each to its text first, as .map(<text>).join(sep) does`
>
> `".join" joins Text elements, but these are <type> — map each to its text first`
>
> `".join" joins Text elements, but these are <handle>`
>
> `Expected <declared> but got <type>: with no map-request, effect "<name>"'s input is the <cap> request`
>
> `Expected <declared> but got <type>: it is the "<field>" of the <cap> request effect "<name>"'s map-request builds`
>
> `Expected {slots: {…}} but got <type | {} | a value whose type cannot be decided>: a chained ".run-reducer" starts from its receiver, which has to be a whole state as "run-reducer" answers it`
>
> `Expected {slots: {…}} with exactly the declared slots and "route" but got a table that <leaves out "<slot>", … | also names "<name>", … | leaves out "<slot>", … and also names "<name>", …>: a chained ".run-reducer" starts from its receiver, which has to be a whole state as "run-reducer" answers it`
>
> `Expected Decoder.Json(T) or Decoder.None but got <call>: an indexed.read by key reads a stored record, which has no text to read`
>
> `Expected Int but got Float: argument <i> of refinement "<pred>" is <literal>, written with a point, but it is written over Int`
>
> `Expected Int but got Float: argument <i> of refinement "<pred>" is <literal>, written with a point, but <G(args)> applies it over Int`
>
> `Expected HttpError but got <type>: on-<401 | 403 | 5xx> calls reducer "<name>" with the HttpError a <401 | 403 | 5xx> response fails with, but its trigger <trigger> types <bind | $event | $route> as <type> — name a reducer that does not read <bind | $event | $route>, such as one on=app.http-<401 | 403 | 5xx>`
>
> `Expected <type> but got <type>: on-<401 | 403 | 5xx> calls reducer "<name>" with the input of the effect that failed, and effect "<effect>" takes <type>, but its trigger <trigger> types <bind> as <type> — name a reducer that does not read <bind>, such as one on=app.http-<401 | 403 | 5xx>`
>
> `Expected HttpError but got <$event | $el | $route>: on-<401 | 403 | 5xx> calls reducer "<name>" with the HttpError a <401 | 403 | 5xx> response fails with, but its body reads <$event | $el | $route>, which that call does not fill — name a reducer that does not read <$event | $el | $route>, such as one on=app.http-<401 | 403 | 5xx>`

A named argument is a prop on every tile, a builtin or one the program defines, so it takes a value ([Language §1.7.1](./language.md#_1-7-1-syntax)). A `when` or a `for` has no value form, so one written there is a tile, and nothing renders it: `progress(value=1, max=when(busy, text("x")))` rendered a bar with no `max`, and `box(header=when(c, text("x")))` dropped the header. It is reported at the `when` / `for`, and nothing inside it is checked: it is moved whole, to a container's positional argument (`box(when(c, text("x")))`) or out for a value. A value `if` / `match` there is a value (`button(disabled=if busy then true else false)`), a builtin tile called there is [E0116](#e0116-undef-call-undef-variant-undef-qualifier), a tile as a value builtin's named content (`label(text=…)`, `image(src=…)`) is [E0236](#e0236-tile-as-content), a `when` / `for` as a `text=` that is never rendered (`text(text=…)`, `link("a", text=…)`) is [E0129](#e0129-unrendered-arg), a `when` / `for` as an `error`'s `field=` is [E0230](#e0230-error-field-not-path), whose message says `field=` names a slot or a path into one (when the `{…}` block writes a `field` as well, that one is what E0230 judges, and the `when` / `for` is E0201), and a `when` / `for` written as an event handler is reported once, as the handler's `must be a reducer name` (below).

A builtin's common props are typed too ([stdlib §2.3.10](./stdlib.md#_2-3-10-common-specification-of-props)): on the builtin's own call and on a user tile's, in either spelling, `class`, `test-id`, `id` and `role` are checked against `Text`, and `style` as a record or a `Text`-keyed `Map` of `Text` or numbers, so `text("x") {class: 7}` is this error at `7`. A container's `as` ([stdlib §2.3.1](./stdlib.md#_2-3-1-structural-elements)) is a `Text`, and one written out as a name that is none of the elements it picks from is reported at the name, each branch of an `if` or a `match` on its own: `as="script" is not one of div / section / header / nav / main / footer / aside / article / output; the tile would render a <div>`. A `style` record or map literal is judged declaration by declaration, so `style: {color: true}` is reported at `true`, and so is the `{}` of `style: {color: {}}`.

An event handler binds a **reducer**, in either form — `f(onX=r)` and `f() {onX: r}`. It is the one argument position resolved in the reducer namespace, so what a bare identifier there means is decided by that and not by its shape.

The shapes it arrives in differ, which is why the handler is asked about before the value is. A lowercase name parses as a reference. A capitalised one parses as a *tile call* in the argument form on a builtin that does not read its positional argument as content (`box(text("x"), onClick=Card)`, `image(src=…, onClick=Card)`), and as a variant tag everywhere else — in a props block, on a value builtin that reads its content from a positional argument such as `link`, and on a user tile. All three are read as the name they carry, so a reducer whose own name is capitalised binds like any other: what the shape records is capitalisation and which tile the argument sits on, and neither is something the author is saying in this position. The argument form used to check the shape first, which is how a tile name there compiled into an element with no listener at all.

The parser gives the bare name, the argument-less call and the empty brace form one identical node wherever a handler is written as a named argument — `onClick=Bump`, `onClick=Bump()` and `onClick=Bump {}` are indistinguishable after parsing: a tile call on a builtin that does not read its positional argument as content, and a variant tag on a value builtin that reads its content from a positional argument and on a user tile — so all three name the reducer. There is nothing left to tell them apart by, and no diagnostic can single one out.

So what this error reports is a value that is no name: a literal, a call (`onClick=box(text("z"))`), or a capitalised name carrying arguments or props (`onClick=Some(1)`, `onClick=Card {x: 1}`). A bare name that names no reducer is [E0102](#e0102-undef-reducer) instead, whatever its capitalisation — including a tile written there, because the handler position resolves in one namespace and the tile layer is not it.

The positions with a declared type to check against are: a `slot`'s initial value, the right-hand side of an assignment (through `.field` and `[k]` paths), the index of a `List` (an `Int` in `xs[i]`, `xs[i] := v` and `xs.get(i)` alike) and the bounds of `xs.slice(start, end)` and the size of `xs.chunk(n)` (`Int`s too; [Language §1.6.3](./language.md#_1-6-3-lvalue-semantics), [stdlib §2.2.3](./stdlib.md#_2-2-3-list-t)), an argument to a declared `fn`, the template of `fmt` and the text of `T.parse(text)` (`Text`s; [stdlib §2.4.5](./stdlib.md#_2-4-5-string-formatting), [§2.4.3](./stdlib.md#_2-4-3-type-conversion)), the file of `file-url` (a `File`; [Forms §5.10](./forms.md#_5-10-file-upload)), a `fn` body against its `->` return type, an argument to a user tile that declares `in=`, a builtin tile's prop that [stdlib §2.3.11](./stdlib.md#_2-3-11-prop-types) gives a type — `modal(open=…)`, `select(options=…)` — written on the builtin's own call, as a named argument or in the `{…}` block, such a prop at the call site of a user tile whose root may render that builtin, where the call site is merged onto it (`disabled`, `alt`, … — [stdlib §2.3.11](./stdlib.md#_2-3-11-prop-types)), a `class`, `id`, `role`, `test-id`, `style` or `aria-label` on any tile, a user tile's call site included, the fallback of `.get-or`, an argument of a `Map` / `Set` / `List` member whose parameter is the receiver's key, value or element type or another container of its type (`xs.push(x)`, `m.insert(k, v)`, `s.add(x)`, `xs.concat(ys)`; [stdlib §2.2](./stdlib.md#_2-2-collection-methods)), the `other` of `or` on an `Option` or a `Result` ([stdlib §2.2.4](./stdlib.md#_2-2-4-option-t), [§2.2.5](./stdlib.md#_2-2-5-result-t-e)), an argument of a `Text` or a `Time` member (`txt.split(sep)`, `t.plus(duration)`; [stdlib §2.2.6](./stdlib.md#_2-2-6-text), [§2.2.8](./stdlib.md#_2-2-8-time)), `app.http`'s `base-url` / `headers` / `timeout` / `credentials` ([HTTP §6.3.1](./http.md#_6-3-1-injecting-global-headers)), the `decode`, an http request's `headers` and an `indexed.read` query's `range` a `map-request` record or map literal writes, each against its type in [HTTP §6.6.1](./http.md#_6-6-1-request-fields), and the same fields the `in=` record of an effect with no `map-request` declares, the `bind=` of a `check` / `switch` (a `Bool`), a `radio`'s `value=` and the `value` of each of a `select`'s options against the control's `bind=` ([Forms §5.1.1](./forms.md#_5-1-1-elements-that-support-bind)), the key of `List(T).sort-by`, which has to be one `<` orders — a number, `Text` or `Time` — whether written as a fragment or as a `fn` passed by name, whose result is the key's type ([stdlib §2.2.3](./stdlib.md#_2-2-3-list-t)), the elements of a list `sort` is called on, which `<` has to order too, and of one `join` is, which have to be `Text`, and its separator, a `Text` too ([stdlib §2.2.3](./stdlib.md#_2-2-3-list-t)), and the operands of every operator. An `emit` argument is checked too, and reports [E0202](#e0202-emit-arg-type-mismatch).

In a property-test invariant, the receiver of a chained `.run-reducer(name)` is checked against the state `run-reducer(name)` answers, `{slots: {…}}` with exactly the declared slots and `route` ([Testing §8.3.1](./testing.md#_8-3-1-syntax)). A step before it has that type, and so does a record that writes the whole table; `n.run-reducer(inc)` with `n: Int` does not, nor does a record that names only some of the slots — those are seeded in `given.slots`. A table that leaves a slot out or names one the program does not declare is reported once, naming those slots, and each value it writes is then checked as a `given.slots` seed's is. An `if`, a `match` or a `let … in` is checked branch by branch, so the branch that is no state is the one reported.

A number argument of `between` and `one-of` over an `Int` base is an `Int` too, and it is judged as a literal is, by how it is written ([§1.2](./language.md#_1-2-lexical)): one written with a point is a `Float` whatever number it is read as, so `Int where between(0, 0.5)`, `Int where one-of(1, 2.5)` and `Int where between(0, 9007199254740993.5)` are this error at the literal, which the message names as written. A base that becomes `Int` where a generic is applied is an `Int` base, and the literal is reported once however many times the generic is applied over `Int`. Over a `Float` or `Time` base a bound may be written with a point, and the point is not reported. A refinement [E0804](#e0804-refinement-args-invalid) reports is not also this error: that message names each literal as written.

An index `[k]` is checked against the type its receiver takes as an index, in a read as in a write: an `Int` on a `List`, and the key type `K` on a `Map(K, V)` ([Language §1.6.3](./language.md#_1-6-3-lvalue-semantics)). With `TodoId` and `PostId` both declared `nominal Text`, `notes[postId]` on a `Map(TodoId, Text)` reports `Expected TodoId but got PostId` at the index, in a read and in `notes[postId] := v` alike, and so does `todos[postId].done := v` on a `Map(TodoId, Todo)`.

Against a declared type, a value written as an `if`, a `match` or a `let … in` is checked, and reported, at what it evaluates to: each branch, each arm, the `let`'s body ([Language §1.9](./language.md#_1-9-expression-language)). An operator's operand is the exception: it is reported at the operator expression or at the operand as a whole, so `n := 1 + (let m = t in m)` is reported at `1 + …`, not at `m`.

The reducer `app.http`'s `on-401`, `on-403` or `on-5xx` names is called with the `HttpError` the response failed with as `$1`, and with nothing else ([HTTP §6.3.2](./http.md#_6-3-2-global-handling-of-401)), so what it reads is checked against that call, and a value the call does not hand it is reported at the name the field writes. An effect's `.ok` or `.err` that binds `$1` to a name is reported when the type it gives `$1` is one an `HttpError` is not assignable to — an `.ok`'s `T` of `out=Result(T, E)`, or the `Text` of a storage, session or indexed effect's `.err` — whether or not the body reads the bind, with the trigger and the bind; one that binds no `$1`, `.ok(_, _)` or `.ok()`, is not. A body that reads `$event`, `$el` or `$route` is reported whatever its trigger, since the call fills none of them: with the type where its trigger gives one (`app.error`'s `$event` is a `PanicInfo`, `route.error`'s a `RouteErrorInfo`, and `route.enter`, `route.leave` and `route.error` give `$route` as a `Route`), and as a read the call does not fill where it gives none, as on a `ui.*` event, `tile.mount`, an effect, `app.start`, a `timer` or an `app.http-*` trigger. A name the body declares itself, as in `let $event = …`, is its own. Any other reducer takes the call, and one on `app.http-401`, `app.http-403` or `app.http-5xx` takes it for any status: the three fields may each name a reducer declared on any of the three.

Two messages in this code are not about a type. A `credentials` literal that names no Fetch mode has exactly the type its position requires — a `Text` — and is wrong only in its value, and so is a `timeout` literal outside 1 to 2147483647, which is an `Int`: the three modes and the milliseconds a timer can hold are value-domain constraints on those fields, reported under this code because the mistake is the same one at the same place, a value the position cannot take. Both are checked after the type, on every literal that reaches the field, where it is written ([HTTP §6.3.1](./http.md#_6-3-1-injecting-global-headers)).

A `.get-or` fallback is checked against what the call answers, not against the receiver: it is the value the call produces on the empty case, so it carries the result type. That result comes out of the receiver's type argument — `Option(T)` and `Result(T, E)` answer `T`, `Map(K, V)` answers `V` — which is why `opt := opt.get-or(None)` on an `Option(S)` slot is reported twice: once at the fallback, which is not an `S`, and once at the assignment, because an `S` is not an `Option(S)`. Which of the two readings a call takes is decided by its argument count ([Runtime §10.3.7](./runtime.md#_10-3-7-polymorphic-collection-methods)), so a count that does not fit its receiver is not resolved here and is checked against nothing. It is still lowered — to the reading its count names, on the receiver it was given — which is a defect of its own rather than a silence.

A fragment's answer is checked where the method's signature fixes it. The predicate of `filter` or `find` answers a `Bool` ([stdlib §2.2.3](./stdlib.md#_2-2-3-list-t)), and a `flat-map` fragment the receiver's own container: an `Option`, or a `Result` with the receiver's error type ([stdlib §2.2.5](./stdlib.md#_2-2-5-result-t-e)). The value inside is the fragment's to choose, which the message shows as `?`: over an `Option(Int)`, `o.flat-map($1 + 1)` is `Expected Option(?) but got Int` at `$1 + 1`, and over a `Result(Int, Text)`, `r.flat-map($1 + 1)` is `Expected Result(?, Text) but got Int`. Over a program's own union that reads as one of those, the fragment answers the union itself: with `type Score = Some(Int) | None`, `score.flat-map($1 + 1)` is `Expected Score but got Int`. A fragment whose answer the checker cannot type is checked against nothing.

A `.map` fragment's answer is read where the call lands in the container it maps, as a list literal's item is: where the receiver and the declared place are the same one of `List`, `Option`, `Result` and `Map`, each answer is held to what the declared one holds there, the `T` of a `List(T)`, so a mismatch is reported at the answer, and a variant's payload, a number literal and a `parse` ([E0242](#e0242-parse-skips-refinement)) are judged there. A program's own union that reads as an `Option` ([stdlib §2.2](./stdlib.md#_2-2-collection-methods)) is that `Option` here, on either side: with `type Maybe(T) = Some(T) | None` and `type Color = Red | Blue(Int)`, `a := v.map(Blue("x"))` is `Expected Int but got Text` at `"x"` whether `v` is an `Option(Int)` or a `Maybe(Int)`, and `a` an `Option(Color)` or a `Maybe(Color)`; and `v.map(9007199254740993)` into a `Maybe(Float)` reads its literal as a `Float`, not as an `Int` outside the safe range ([E0217](#e0217-int-literal-precision)). So `v.map($1 + 1)` over a `Maybe(Int)`, into a `Maybe(Text)`, is `Expected Text but got Int` at `$1 + 1`. The answer of a `.map-err` is read the same way, as the declared `Result`'s error, and that of a `.flat-map` as the declared value itself. Where the call answers another container than the declared one, or a container whose other type arguments differ, the call is the mismatch: over a `Map(Text, Int)`, `m.map($2 + 1)` into a `Map(Int, Int)` is `Expected Map(Int, Int) but got Map(Text, Int)`.

Assignability is structural, with one implicit conversion — `Int` flows into a `Float` position and never the reverse. Aliases and generic instantiations are followed, and a `where` refinement is transparent: this check never evaluates one. On `type Volume = nominal Int where between(0, 11)`, `volume := level` is not this error, whatever the `Int` `level` holds — whether a value is in range is decided at validation ([Forms §5.6](./forms.md#_5-6-validation-strategy)). A literal out of range, `volume := 50`, is [E0247](#e0247-refused-literal).

A `Tuple`'s length is part of its type ([stdlib §2.1.2](./stdlib.md#_2-1-2-generic-types)): `Tuple(Int, Text)` and `Tuple(Int, Text, Int)` refuse each other in both directions, at any depth — inside a `List`, `Map`, `Option`, record or another tuple alike. A tuple pattern matches only a value of its own length ([E0207](#e0207-pat-arity-mismatch)), so a pair in a triple's place would fall through every three-item arm. A tuple literal of another length is reported once, at the literal — `Expected Tuple(Int, Text, Int) but got a tuple of 2 item(s)` — and one of the right length is checked item by item.

`()` is a value like any other: it is the one value of `Unit` ([stdlib §2.1](./stdlib.md#_2-1-built-in-types)), so it is accepted where `Unit` is declared and is this error against any other declared type (an `emit` argument reports E0202, and `emit e(())` on an `in=Unit` effect is E0213, since that effect takes no argument). `Card(())` against `tile Card in={label: Text}` reports `Expected {label: Text} but got Unit` at the `()`: `()` runs as `null`, which a tile reading `$1.label` cannot use.

`{}` is three values at once — the empty `Map`, the empty `Set` and the empty record — so it is accepted where a `Map` or a `Set` is declared. Against a record type it is a record literal that names no field, so each field the type requires is [E0214](#e0214-missing-record-field) at the `{}`, as in any record literal. It is this error against every other type the checker can read: `slot n : Int = {}` reports `Expected Int but got {}, an empty Map, Set or record` at the `{}`, and so does a `{}` written in an `if` branch, a list item or a record field that the declared type reaches. An operand is held to the same rule: `{} * 3` reports `Operator "*" expects a number but got {}, an empty Map, Set or record`, and a `{}` is no condition and has no order. `==` compares it with a collection, and `+` joins it to a `Text`.

A call to a `fn` has the type its `->` declares, or without one the type of its body ([Language §1.8.2](./language.md#_1-8-2-syntax)): with `fn greeting() = "hello"`, `slot n : Int = greeting()` is this error. A `fn` without `->` whose body's type the checker cannot decide, and every `fn` without `->` on a loop of calls ([E0006](#e0006-fn-cycle)), have no result type, and nothing is checked against what a call to them returns; the call's arguments are still checked against the parameters. A record or a `File` read through a `Text` literal key, `cfg["label"]`, has the type of the field the key names, as `cfg.label` does; a computed `Text` key into a record names no one field, and the read is not checked.

`nominal` is the exception, and the one rule in this code that reports where *every* value of the actual type is a valid value of the declared one: `1.5` is not an `Int` and `{a, b}` is not an `{a: Int}`, but every `Yen` is a perfectly good `Cents`. A nominal type is identified by the name it is declared under ([§1.3.5](./language.md#_1-3-5-type-canonicalization)), so two declarations over one base reject each other — `Cents := Yen`, `postId := userId`. A type carrying no nominal name of its own still meets any nominal declared over it in both directions, which is what leaves `slot c : Cents = 1` and `c := c + 1` legal; a nominal declared over another nominal goes one way, toward the one it was declared as.

The comparison operators are inside the rule. `==` is total over every *shape* — an `Int` and a `Text`, an `Option` and its `None` — and two nominal identities are the one thing it refuses, because `postId == userId` is the same mistake as `postId := userId` and is the spelling a router or a lookup is written in ([§1.9.4](./language.md#_1-9-4-operator-types)). Ordering refuses the same pair past its family question, which cannot see the identity: two nominals over `Int` are both numbers. So `cents < yen`, `cents == yen` and `postId == userId` all report, and name the types as written: `Operator "==" cannot compare Cents with Yen`. One diagnostic, not one per side — a comparison has no destination, so neither operand alone is the wrong one, and there is nothing to say twice. It is reported at the comparison expression, whose position is its left operand's.

Refused only when **both** sides carry a nominal name and neither was declared as the other — the assignment rule read symmetrically, a comparison having no destination to call one side the actual one. So `cents == 0` and `postId == ""` compare, as they assign, and a `Deep` declared `nominal Cents` compares with a `Cents` in either order. An ordering whose sides share no family *and* carry two identities reports once: `flag < mark` on two `nominal Bool` declarations is a single `Operator "<" cannot compare Flag with Mark`.

The identity is read at the **top level** of each operand only, which is where the operators and assignment part company: `List(Cents) := List(Yen)` is this error because assignability descends into the type argument, while `lc == ly` on the same pair is not reported. A nominal inside a container, a record field or any other type argument is invisible to the comparison. The silence is a missing diagnostic and not a wrong one, which is the reading this whole code keeps.

No `==` or `!=` is defined on a `Decoder`, nor on a value that holds one, whatever the other side ([Language §1.9.4](./language.md#_1-9-4-operator-types)): `d == Decoder.Text` reports `Operator "==" cannot compare Decoder with Decoder: a Decoder has no equality`, and `r == {d: Decoder.Text}` on a `{d: Decoder}` names the holder, `{d: Decoder} holds a Decoder, which has no equality`. `List.contains` and `List.unique` compare elements the same way, so on a `List` whose element type is or holds a `Decoder` each is reported at the call, `<member>` naming it: `ds.contains(d)` on a `List(Decoder)` reports `".contains" cannot compare elements of type Decoder: a Decoder has no equality`.

A request's field is held to its capability's rule ([HTTP §6.6.1](./http.md#_6-6-1-request-fields)). An `indexed.read` by key reads a stored record, which has no text to read, so a `Decoder.Text` or `Decoder.Bytes` written as its `decode`, or as a branch of it, is this error, though it is a `Decoder` (E0202 in an `emit`'s argument); one a name holds is left to run time. An http request's `headers` and `query` are held to `Map(Text, Text)`, and its `url` to `Text`: `headers: 42` is `Expected Map(Text, Text) but got Int`, `query: "a=b"` is `Expected Map(Text, Text) but got Text`, and `url: 5` is `Expected Text but got Int`. The `key` of a `storage.read` or `session.read` and the `store` of an `indexed.*` request are held to `Text`. A `map-request` that gives the request by its type alone, such as a `fn` call, is held to the same types, at that expression: with `fn page(u: Text) -> {url: Text, query: Map(Text, Int)}`, `map-request=page($1)` reports `Expected Map(Text, Text) but got Map(Text, Int): it is the "query" of the http.get request effect "r"'s map-request builds`. An effect with no `map-request` hands its input to the handler as the request, so the `decode` its `in=` record declares is held to `Decoder`: `effect r cap=storage.read in={key: Text, decode: Text} …` reports `Expected Decoder but got Text: with no map-request, effect "r"'s input is the storage.read request` at that `Text`, or at the name `in=` writes when it names an alias. A query's declared `range` is held to `Option(IndexRange(?))` the same way, `?` standing for a key of any type: `in={store: Text, index: Option(Text), range: Option(Text)}` on `indexed.read` reports `Expected Option(IndexRange(?)) but got Option(Text): …` at `Option(Text)`. So is a declared `headers`: `in={url: Text, headers: Map(Text, Int)}` on `http.get` reports `Expected Map(Text, Text) but got Map(Text, Int): …` at `Map(Text, Int)`.

**The check is one-sided.** It reports what is definitely wrong and stays silent about everything it cannot resolve — an unknown type name, a method whose result nothing resolves (the members of [§2.2](./stdlib.md#_2-2-collection-methods) answer from their receiver — `xs.head` on a `List(T)` is an `Option(T)`, `m.keys` on a `Map(K, V)` is a `List(K)`, `.get` and `.get-or` unwrap an `Option(T)` / `Result(T, E)` to `T` and a `Map` lookup to `Option(V)` or to `V`; `.copy` answers its receiver unchanged, and a fixed table — `show`, `to-int`, `floor`, … — answers a primitive; `.map`, `.fold` and the other members a fragment decides answer a type built from its result ([Language §1.8.6](./language.md#_1-8-6-partial-application-and-higher-order-functions)); a record read by a computed key, and every receiver whose own type is undecidable, stay dynamic), a `let` binding of an unresolvable expression. A wrong diagnostic rejects a program that runs; a missing one only fails to add a diagnostic that never existed. So a clean `check` is not a proof of type correctness, and [E0801](#e0801-undef-method) / [E0116](#e0116-undef-call-undef-variant-undef-qualifier) remain the checks that a name exists at all.

**Fix**: Correct the value, or widen the declared type. For a nominal mismatch that is deliberate, convert through the base the two types share and write it as a `fn` whose return type is the destination — `-> UserId = p + ""`, not `-> UserId = p`, which is this same error. The `fn` records the intent; what is enforced is that its body reached the base.

### E0202 `emit-arg-type-mismatch`

An `emit` argument does not match the effect's declared `in=` type. A standard effect (`navigate`, `toast`, `log`, …) has no `effect` declaration, and is held to the `in=` [Standard Library §2.6](./stdlib.md#_2-6-standard-effects) gives it, with the fields that section lets a call leave out: `emit navigate("/about")` is this code, and so is a `confirm` `onYes` / `onNo` that is not a reducer's name written bare (`ReducerRef`). The message names the whole `in=`, whatever the call left out.

> `Expected <in-type> but got <actual>`
>
> `Expected <in-type> but got variant "<name>"`
>
> `Expected <in-type> but got {}, an empty Map, Set or record`
>
> `emit "<effect>" expects an EffectId argument`
>
> `Expected Decoder.Json(T) or Decoder.None but got <call>: an indexed.read by key reads a stored record, which has no text to read`

The `EffectId` case keeps its own wording because its fix is different in kind. It is the shape of a mis-wired cancellation: `emit stopSearch(searchId)` where `searchId : EffectId` is correct, `emit stopSearch(42)` or `emit stopSearch("id")` is not. Codegen would pass the non-`EffectId` value through and the cancel path would silently no-op, indistinguishable from a successful cancel.

Argument *count* is [E0213](#e0213-call-arity-mismatch), not this code.

**Fix**: Pass a value of the declared `in=` type — for `EffectId`, the handle an earlier fire-and-track of the same effect returned — or change the effect's `in=`. See [EffectId](./stdlib.md#_2-1-1-1-effectid) and [emit](./lifecycle.md).

### E0204 `effect-id-misuse`

An opaque handle, an `EffectId` or a `Decoder`, is used where it is not defined. A value of type `EffectId` is used in an operation that is not defined on it. The only operations on `EffectId` are equality (`==`, `!=`), assignment to a slot of type `EffectId`, being passed to an effect whose `in` type is `EffectId`, and being a tile's `key` ([Standard Library §2.3.10](./stdlib.md#_2-3-10-common-specification-of-props)). Arithmetic, ordering comparisons, and rendering as text are rejected — `EffectId` is opaque so the runtime can change its representation without breaking apps.

A handle is refused where these render it as text:

- the content of a value builtin: `text`, `heading`, `markdown`, `code`, `label`, `link` and `editable`, and `image` / `icon`, whose content is `src=` / `name=` ([Standard Library §2.3.2](./stdlib.md#_2-3-2-text-elements)), a named one in either spelling, `label(text=h)` or `label() {text: h}`;
- `button`'s `text`, in either spelling, and the value `editable` binds;
- an argument of `fmt(...)`, the template included;
- `.show`. `show` is the member every value has ([Standard Library §2.2.7](./stdlib.md#_2-2-7-int-float)); on a handle it is this error rather than [E0108](#e0108-undef-member), in each of its spellings: `h.show`, `h.show()`, and `T.show(h)` whatever `T` is, since the qualifier is discarded ([Standard Library §2.4.3](./stdlib.md#_2-4-3-type-conversion)). A handle has no other member, so `h.upper` is E0108.

The value's type is read through an alias, a `nominal` and a `let`, so a `type Handle = EffectId` is a handle on both counts, operators and rendering, and so is `let x = h in x`. An operator applied to a handle is reported once, at the operator: what it yields — a `Text`, a number or a `Bool` — is not a handle.

A value that holds a handle without being one is not read through: an `Option(EffectId)` renders its tag, `Some` or `None`, and a record does not render its fields. But these show the representation and are not reported — known gaps, not rules:

- a `List` or a tuple with handles in it, rendered whole: `text(hs)`, `text((h, 1))`, `text(m.entries)` on a `Map(Text, EffectId)`;
- a handle given to another named argument or prop that renders text, such as `tooltip(…, text=h)`, `details(…, summary=h)`, a `title=` on `modal` / `drawer` / `popover`, `toast(…, text=h)`, `input(value=h)`, `textarea(value=h)`, `textarea(bind=h)`, `link(…, to=h)` and `{title: h}`;
- `panic(h)`.

A `Decoder` is the other handle ([Standard Library §2.1.3](./stdlib.md#_2-1-3-domain-types-provided-by-the-standard-library)). At run time it is a sentinel or the check a `Decoder.Json(T)` lowers to, so a page that rendered one would print that lowering. It is refused in each of the places above, and as an operand of a `+` that joins it to a `Text`, with the gaps above; it has no member at all. Its other operators are not this error: none is defined on a `Decoder`, `==` included, and each is [E0201](#e0201-type-mismatch) ([Language §1.9.4](./language.md#_1-9-4-operator-types)).

A `Map` key or a `Set` element whose type is or holds a `Decoder` is this error too, where the type is written: a key keeps none of the check a `Decoder.Json(T)` is, so the one read back from `keys` or `to-list` is not the one put in, and handed on as a `decode` it decodes by none ([Standard Library §2.2.2](./stdlib.md#_2-2-2-set-t)). `Set(Decoder)` is reported at its `Decoder`, `Map({d: Decoder}, Int)` at its key type, and a generic applied to one at the application when its body keys by the parameter — `Bag(Decoder)` for a `type Bag(T) = Set(T)`. A body that keys by a `Decoder` itself is reported in the definition, once. A Map literal keyed by a `Decoder`, as `{Decoder.Text: 1}`, is reported at its first such key where no declared type judges the literal. Where one does, that type's own report stands alone: a `Map(Decoder, Int)` is refused where it is written, and a `Map(Text, Int)` gives the key `Expected Text but got Decoder`.

A handle, an `EffectId` or a `Decoder`, anywhere in the type a `Decoder.Json(T)` decodes is this error too: a JSON body holds data, and a handle is what only the runtime makes — an `EffectId` names one dispatched effect, and a `Decoder` is a check the compiler builds — so no body decodes into one ([HTTP §6.1.4](./http.md#_6-1-4-the-decoder-type)). Each one `T` writes is reported once, where it is written: `Decoder.Json(Decoder)`, `Decoder.Json(EffectId)` and `Decoder.Json({d: Decoder})` at the handle, the same inside a `List`, an `Option`, a `Map`'s value, a `Tuple` or a `Result`, and an alias or a generic that holds one at its name — `Holder` for a `type Holder = {d: Decoder}`, `Box(EffectId)` for a `type Box(T) = {v: T}`. A `Map` key or a `Set` element holding a `Decoder` there gets the key's report above, alone; one that is or holds an `EffectId`, which a key may be elsewhere, is reported here, as `Map(EffectId, Int)` at its `EffectId`. The `.ok` type an `out=` declares on a capability whose built-in handler reads or sends data is held to the same rule: `out=Result(Option(EffectId), Text)` on `storage.read` is reported at its `EffectId`.

> `Operator "<op>" cannot be applied to EffectId — only "==" / "!=" are defined`
>
> `<builtin>(...) cannot render <handle> — it is an opaque handle`
>
> `.show cannot render <handle> — it is an opaque handle`
>
> `Operator "+" cannot render Decoder — it is an opaque handle`
>
> `A Decoder cannot be a <Map key | Set element> — it is an opaque handle`
>
> `A <Map key | Set element> of type <T> cannot hold a Decoder — it is an opaque handle`
>
> `<G>: a Decoder cannot be a <Map key | Set element> — it is an opaque handle`
>
> `<G>: a <Map key | Set element> of type <T> cannot hold a Decoder — it is an opaque handle`
>
> `<A Decoder | An EffectId> cannot be decoded from JSON — it is an opaque handle`
>
> `<N> holds <a Decoder | an EffectId>, which cannot be decoded from JSON — it is an opaque handle`

`<builtin>` is the call that renders the handle, as written: `text`, `heading`, `button`, …, or `fmt`. `<handle>` is `EffectId` or `Decoder`, `<G>` the generic's application, as `Bag(Decoder)`, and `<N>` the alias or the generic's application `T` writes, as `Holder` or `Box(EffectId)`; it names the first handle it holds.

**Fix**: Use `==` / `!=` to compare against `EffectId.none`, or pass the value to a cancel effect. To show whether a handle is held, render what the comparison answers — `text(if h == EffectId.none then "idle" else "loading")`, or `(h != EffectId.none).show`. See [EffectId](./stdlib.md#_2-1-1-1-effectid). For a `Decoder`, render and key by what chose it instead — the flag or the name a `fn` picks the decoder from — and decode that from JSON, picking the decoder from it.

### E0205 `bind-on-file-input`

`input(type="file")` cannot bind a slot via `bind=`. The `bind=` two-way binding table ([Forms §5.1.1](./forms.md#_5-1-1-elements-that-support-bind)) has no acceptable type for files — files are surfaced through the change event payload instead ([Forms §5.10](./forms.md#_5-10-file-upload)).

> `input(type="file") does not support bind=<target>; receive files via a ui.change reducer with $event.files.head (see docs/spec/forms.md)`

`<target>` is the target as it is written: a name, or a path of fields, indexes and calls from one, without quotes (`bind=form.name`); a literal or a variant as it is spelled (`bind=()`, `bind=None`), with any `-` or `!` written before one of these (`bind=-1`); and a text literal in its quotes, as [E0229](#e0229-bind-target-not-slot) quotes one (`bind="title"`). A call's arguments and a variant's payload print as `…` (`bind=Some(…)`), and so does any other target, such as `1 + 2` (`bind=…`).

```kumiki invalid
slot avatar : Option(File) = None
tile AvatarPicker = input(type="file", bind=avatar)
```

**Fix**: Remove `bind=`, and add a reducer that picks the file from the event:

```kumiki fragment
slot avatar : Option(File) = None
tile AvatarPicker = input(type="file", accept="image/*")
reducer pickFile on=ui.change(AvatarPicker) do= avatar := $event.files.head
```

### E0206 `file-only-prop`

The `accept` and `multiple` props on `input` apply only when `type="file"`. They are rendered onto the underlying `<input>` element, where they are valid HTML only for a file picker ([Forms §5.10](./forms.md#_5-10-file-upload)). Used on any other input type — or when `type` is omitted (it defaults to `"text"`) — they are invalid HTML and a latent bug. The diagnostic fires only when the type is statically known to not be `"file"`; a non-literal `type=` expression is left alone.

> `input prop "accept" requires type="file" (got type="text"); accept/multiple are only valid on file inputs (see docs/spec/forms.md)`
>
> `input prop "multiple" requires type="file" (got no type, defaults to "text"); accept/multiple are only valid on file inputs (see docs/spec/forms.md)`

```kumiki invalid
slot draft : Text = ""
tile Picker = input(type="text", bind=draft, accept="image/*")
```

**Fix**: Either add `type="file"` to opt into a file picker, or remove the `accept` / `multiple` prop:

```kumiki fragment
slot avatar : Option(File) = None
tile AvatarPicker = input(type="file", accept="image/*", multiple=true)
reducer pickFile on=ui.change(AvatarPicker) do= avatar := $event.files.head
```

### E0207 `pat-arity-mismatch`

A `match` arm pattern's element count does not agree with the scrutinee's static type. Tuple patterns must have the same arity as their `Tuple(...)` scrutinee; variant patterns must have the same bind count as the variant's payload arity. Without this check, codegen would emit a guard that is always false at runtime — the arm would silently never fire ("compiles but the wrong branch runs").

> `Tuple pattern has <m> item(s) but scrutinee type "Tuple(<…>)" has <n>`
>
> `Variant "<tag>" pattern has <m> bind(s) but the variant carries <n> payload(s)`

**Fix**: Add or drop pattern elements to match the type. For `Tuple(Int, Int)`, write `(a, b)`. For `Some(T)`, write `Some(x)` (one bind) rather than `Some(x, y)`.

### E0208 `pat-type-mismatch`

A `match` arm pattern's shape does not agree with the scrutinee's static type — for example, a tuple pattern `(a, b)` is used against a scrutinee of type `Int`, or a variant pattern `Some(x)` is used against a record type. The pattern can never structurally match, so the arm is dead at compile time.

> `Tuple pattern cannot match scrutinee of type "<T>"`
>
> `Variant pattern "<tag>" cannot match scrutinee of type "<T>"`

**Fix**: Use a pattern whose shape matches the scrutinee. If the scrutinee really should be a union or a tuple, fix its declared type instead.

### E0209 `pat-unknown-variant`

A `match` arm names a variant tag that is not declared by the scrutinee's union type. Built-in unions (`Option(T)` admits `Some` / `None`; `Result(T, E)` admits `Ok` / `Err`) and user-declared `type X = A | B(…) | …` definitions are both checked.

> `Variant "<tag>" is not a member of scrutinee type "<T>"`

**Fix**: Correct the tag spelling, or add the variant to the union definition. `kumiki fix` can suggest a close name (→ [AI Editing](./ai-edit.md)).

### E0210 `type-arity-mismatch`

A type-level application `T(...)` of a user-declared generic type passes a different number of type arguments than the declaration's parameters, or a built-in constructor (`List`, `Option`, `Map`, …) is given a different number than it takes ([Standard Library §2.1.2](./stdlib.md#_2-1-2-generic-types); `Tuple` takes any from two). Without this check, downstream type-param substitution would silently produce a short map and leave unresolved `TypeRef`s in payloads, which would then turn pattern checking into a no-op — exactly the silent-failure shape this error band is meant to catch.

> `Type "<name>" expects <m> type argument(s) but got <n>`
>
> `Type parameter "<param>" of "<type>" takes no type arguments, but is written "<application>"`

A type parameter takes none. It names a type — the one its generic is applied to — not a type constructor, so inside `type H(T) = …` it is written bare: `T(Int)`, `T(Int, Text)` and `T()` are each reported here, at the application, wherever in the body it is written — a record field, a `List(…)`, a variant payload, a `nominal`, a `where`. The parameter shadows a top-level type of the same name ([Language §1.3.6](./language.md#_1-3-6-invariants), inv. 5), so `List(Int)` in the body of `type H(List) = …` is this too. This is the one report: past it the application is opaque, as an application of an undefined name is under [E0117](#e0117-undef-type), and a value written against `H(Text)` is not an [E0201](#e0201-type-mismatch) for it.

`Tuple` takes any number of arguments, but at least two: a bare `Tuple` names no type, and a tuple of one item has neither a literal that writes it nor a pattern that reads its item. For one value, write its own type: `Decoder.Json(Int)`, or `Decoder.Json(List(Int))` for a JSON array of one.

> `Type "Tuple" expects at least 2 type arguments but got <n>`

**Fix**: Adjust the call site to pass the declared number of type arguments, or change the declaration's parameter list. Write a type parameter bare (`T`), or apply a generic to it (`List(T)`) where a container of it was meant.

### E0211 `undef-tile-in-selector`

A reducer names a tile that has not been declared, in either of the two triggers that name one: a `ui.*` selector, or `tile.mount(<Tile>)` / `tile.unmount(<Tile>)`. Without this check a typo (`ui.click(SaveBtn)` vs `ui.click(SaveBtnn)`) compiles silently and binds nothing — indistinguishable from a deliberately unused reducer.

> `Reducer "<name>" subscribes to ui.<ev>(<Tile>) but tile "<Tile>" is not declared`
>
> `Reducer "<name>" subscribes to tile.mount(<Tile>) but tile "<Tile>" is not declared`

**Fix**: Add a `tile <Tile> = …` declaration, or correct the tile name to match an existing one. The `_` wildcard (for reducers dispatched indirectly via `emit confirm({onYes: r, …})` callbacks, see [Lifecycle §7](./lifecycle.md)) is accepted in a `ui.*` selector and has no tile to resolve. A lifecycle event has no such form: it fires when a *named* tile enters or leaves the rendered tree.

### E0212 `selector-id-mismatch` (opt-in via `--strict-selector-id`)

A reducer's `ui.<ev>(Tile#id)` selector names an id that no element the subscription is wired onto carries. E0211 catches typos in the tile name; this catches typos in the `#id` fragment — e.g. `on=ui.submit(NewForm#nw)` against `tile NewForm = form(...) {id: "new"}`. The runtime `_dispatch` filter (spec [§1.6.2](./language.md#_1-6-2-selectors)) silently skips the mismatch, so without this check the reducer never fires and the developer sees no error. Opt in with `kumiki check --strict-selector-id` or `compile({ strictSelectorId: true })`.

> `Reducer "<name>" subscribes to ui.<ev>(<Tile>#<id>) but every element of tile "<Tile>" that hands "<ev>" to a reducer has id "<a>" | "<b>" — this selector can never match`

The id set is the ids of the elements the subscription is wired onto, since `#id` is compared with the element that dispatched ([§1.6.2](./language.md#_1-6-2-selectors)):

- **Every element under the tile whose kind hands `<ev>` to a reducer**, at any depth — the kinds [W0212](#w0212-ui-event-tile-mismatch-warning) lists, found by the walk it uses: through child tiles named by reference, every branch of `for` / `when` / `if` / `match`, and the `error-boundary` fallback of a tile called inside the body, which renders in that tile's place. An element that fires `<ev>` without handing it on is not in the set, and under `click` that is most of them: every element fires `click`, but only the renderers of the kinds W0212 lists for it call `onClick`. So a container's own id is in the set only for an event wired onto the container too: against `tile Toolbar = row(button(text="Save", id="save"), text("label", id="label")) {id: "toolbar"}`, `ui.click(Toolbar#toolbar)` and `ui.click(Toolbar#label)` are E0212 (the set is `"save"`), and `ui.hover(Toolbar#toolbar)` is not, because `hover` is wired onto the row too. The tile's own fallback is not in the set: it replaces the tree the tile rendered, from outside the tile.
- **Either spelling of the id**: `{id: "x"}` and `id="x"` are one prop ([§1.7.1](./language.md#_1-7-1-syntax)). When an element writes both, the props block is the one dispatched.
- **As each use of the tile leaves it**: the props written at a user-tile call site are merged onto the elements the tile renders at its root, and so are those of each call site further up a chain of tiles that render it at their root, the outermost last. So `Btn(id="b")` and `Btn {id: "b"}` give the element `Btn` renders at its root the id `"b"`, and with `tile Outer = Btn`, `Outer(id="x")` gives it `"x"`. A fallback that renders at a tile's root takes the props of the call sites above that tile, though not those of the call it replaces. The id the element is written with counts only where a use leaves it in place: where a route renders the tile, or where no call site up the chain writes an id.

`tile T = if c then button(...) {id: "a"} else button(...) {id: "b"}` produces `"a" | "b"`; a selector `T#c` under `--strict-selector-id` fires E0212.

**When E0212 stays silent (runtime filter is authoritative)**:

- An element the subscription is wired onto has no id. A `scroll` is one under `focus` and `blur`, and seldom carries an id: against `tile Page = column(scroll(text("x")), input(bind=n) {id: "name"})`, `ui.focus(Page#typo)` is silent, where with a `box` in place of the `scroll` it is E0212.
- Its id is a non-literal expression (a `Ref`, method call, etc.) — its runtime value is not known at check time.
- A handler names the reducer (`onClick=r`, wherever it is written): the reducer it dispatches is filtered by the same `#id`, on whatever element carries the handler.
- No element of the tile hands `<ev>` to a reducer — that is [W0212](#w0212-ui-event-tile-mismatch-warning)'s case, which it reports unless the walk finds no element at all.
- The selector has no `#id` portion.
- The selector uses the `_` wildcard.
- The target tile is undeclared (E0211 already fires; E0212 is suppressed to surface a single root cause).

**Fix**: Correct the `#id` in the selector to the id of the element meant to fire the reducer, or correct that element's id. On a container, that is the id of the descendant that hands the event to a reducer, not the container's own.

### W0212 `ui-event-tile-mismatch` (warning)

A reducer subscribes to `ui.<ev>(<Tile>)` whose target tile has no descendant where `<ev>` reaches the reducer — e.g. `ui.focus(Card)` where `tile Card = box(...)`. Codegen silently drops the handler, so the reducer is dead code. Lifting that into a warning surfaces the silent failure at check time without breaking the build. The checker walks the tile's body (including child tiles), so a cascade pattern like `TodoRow = row(check(...), …)` + `ui.click(TodoRow)` does NOT trigger the warning — codegen routes the handler to the focusable descendant. "Including child tiles" is load-bearing on both sides: a body that names its descendant (`tile Row = box(Leaf)`) is walked exactly as the inline `box(input(...))` is, and codegen lifts the handler through the same edge ([§1.6.2](./language.md#_1-6-2-selectors)). The two used to disagree — the checker walked the reference and codegen did not — which produced the silent drop this warning exists to report, with no warning. The edges are the ones [E0005](#e0005-tile-cycle) names, so a tile written under a builtin that renders no positional argument (`tile Row = row(spinner(Btn))`) is not walked: codegen drops it ([E0129](#e0129-unrendered-arg)), and `Btn` is not in `Row`'s tree. Codegen follows the same edge when the descendant is reached through a call site that writes the same handler prop (`RemoveBtn {onClick: remove}`): that prop is joined with the lifted subscription, and the container's reducer fires beside it, in definition order ([§1.7.3](./language.md#_1-7-3-event-handler-props)).

> `Reducer "<r>" subscribes to ui.<ev>(<Tile>) but tile "<Tile>" has no descendant that fires "<ev>" (DOM-allowed: …; observed in body: …). The handler is silently dropped.`

When `<ev>` is `focus` or `blur` and the body holds a `check`, `radio`, `switch` or `details`, the element of that kind which takes focus — a control's `<input>`, a details's `<summary>` — does fire the event, so the message gives the reason that holds instead (see the note on `key` / `focus` / `blur` below). `<kinds>` is the kinds in the body that share a wrapper, joined with ` / `. `<wrapper>` and `<focused>` print as `<label>` and `<input>` for a `check`, `radio` or `switch`, and as `<details>` and `<summary>` for a `details`; a body holding both gets one clause for each, joined with `; `:

> `Reducer "<r>" subscribes to ui.<ev>(<Tile>) but "<ev>" never reaches a listener in tile "<Tile>": the runtime listens for "<ev>" on a <kinds>'s <wrapper>, and the "<ev>" its <focused> fires does not bubble to the <wrapper> (DOM-allowed: …; observed in body: …). The handler is silently dropped.`

When `<ev>` is `key` and the body holds a `details`, the `keydown` its `<summary>` fires does bubble to the `<details>`. What keeps it from a listener is the panel the `<details>` holds as well (see the same note). The message says where the subscription goes instead, and which handler hears a key on the summary:

> `Reducer "<r>" subscribes to ui.key(<Tile>) but "key" never reaches a listener in tile "<Tile>": a details takes no "key" listener on the <details> around its <summary>, since a control in its panel takes the subscription instead — write onKeyDown= on the details to hear a "key" on its <summary> (DOM-allowed: …; observed in body: …). The handler is silently dropped.`

When `<ev>` is `key` and the body holds a `scroll`, the `<div>` it renders is itself the element that takes focus, and the `keydown` of every tile inside it bubbles there too (see the note on `key` / `focus` / `blur` below). The message says the same of it, in a clause of its own beside a details's:

> `Reducer "<r>" subscribes to ui.key(<Tile>) but "key" never reaches a listener in tile "<Tile>": a scroll takes no "key" listener on its <div>, since a control inside it takes the subscription instead — write onKeyDown= on the scroll to hear a "key" on its <div> (DOM-allowed: …; observed in body: …). The handler is silently dropped.`

Where a kind's element does fire `<ev>` and its renderer never calls the handler — runtime policy, not a fact about the element — the message says so, and says what the renderer does instead (`<instead>`) where it records one. Every element fires `click`, so every kind the `click` row leaves out is one of these: `link`, whose renderer listens for it only to navigate (see the note on `link` below), and every other kind, whose renderer never calls `onClick`. Under `input` they are these, whose elements all fire it: `slider`, whose renderer listens for it only to write the bind, and `check`, `radio`, `switch` and `select`, whose renderers listen for `change` instead. Kinds whose renderers do the same are joined with ` / `, after `a` or `an` as the first of them takes, and the clauses for different ones with `; `:

> `Reducer "<r>" subscribes to ui.<ev>(<Tile>) but "<ev>" never reaches a reducer in tile "<Tile>": a <kinds> fires "<ev>", and its renderer <instead>, never calling <handler> (DOM-allowed: …; observed in body: …). The handler is silently dropped.`

A kind under `click` with no `<instead>` gets the clause `a <kinds> fires "click", and its renderer never calls onClick`. For `tile Label = text("click me")`:

> `Reducer "hit" subscribes to ui.click(Label) but "click" never reaches a reducer in tile "Label": a text fires "click", and its renderer never calls onClick (DOM-allowed: button, check, switch, radio; observed in body: text). The handler is silently dropped.`

When the body holds a `route-outlet` a route fills, the tile the route shows there is a descendant once the app runs, and its elements can fire `<ev>`. A route fills the outlet where the tile, or a tile that renders it, declares `sub-routes` ([Routing §3.6.2](./routing.md#_3-6-2-child-route-map)). The route picks the tile it shows at runtime, and code generation compiles that tile as its own route target, so the subscription is not lifted onto it and the reducer never runs for anything in it. The message gives that clause first, then the clauses above for every kind in the body, the `route-outlet` included, joined with `; `, and begins `"<ev>" never reaches a listener` when one of them is a wrapper's, `"<ev>" never reaches a reducer` otherwise. For `tile Shell sub-routes = {"/s/child" -> Child, "/s" -> Home} = column(text("shell"), route-outlet())`:

> `Reducer "shellKey" subscribes to ui.key(Shell) but "key" never reaches a reducer in tile "Shell": the tile its route-outlet shows is picked by the route at runtime and compiled as its own route target, so ui.key(Shell) is not lifted onto it — subscribe to that tile instead (DOM-allowed: …; observed in body: column, route-outlet, text). The handler is silently dropped.`
>
> `Reducer "shellClick" subscribes to ui.click(Shell) but "click" never reaches a reducer in tile "Shell": the tile its route-outlet shows is picked by the route at runtime and compiled as its own route target, so ui.click(Shell) is not lifted onto it — subscribe to that tile instead; a column / route-outlet / text fires "click", and its renderer never calls onClick (DOM-allowed: button, check, switch, radio; observed in body: column, route-outlet, text). The handler is silently dropped.`

An outlet no route fills gets no clause of its own, since nothing is shown in it: `ui.key(T)` over `tile T = column(text("x"), route-outlet())`, where neither `T` nor a tile that renders it declares `sub-routes`, gets the first form. So does a tile that renders one declaring `sub-routes`, whose own sub-routes apply only where it is the route target.

The same holds where the body also holds a kind the event's row lists, and W0212 is then silent: `ui.click(Shell)` runs for a button in Shell's own body and never for one in the routed tile. A subscription on the routed tile (`ui.click(Child)`) runs for it, wherever the route shows it.

When `<ev>` is `focus` or `blur` and every `scroll` in the body holds a `check`, `radio`, `switch` or `details` however its content renders, no scroll counts as a kind the row lists: what it holds keeps its `<div>` out of the tab order, and nothing in the app focuses the `<div>` (see the note on `scroll` below). The message gives a clause for it, after the clauses for the controls inside:

> `Reducer "<r>" subscribes to ui.<ev>(<Tile>) but "<ev>" never reaches a listener in tile "<Tile>": the runtime listens for "<ev>" on a check's <label>, and the "<ev>" its <input> fires does not bubble to the <label>; the runtime listens for "<ev>" on a scroll's <div>, which is out of the tab order while it holds an element that takes focus, and the "<ev>" fired inside it does not bubble to the <div> (DOM-allowed: …; observed in body: check, scroll). The handler is silently dropped.`

The first form, that no descendant fires the event, is the message for kinds whose element does not fire the event: `ui.focus` on a `box`, `ui.change` on an `editable`, `ui.input` on a `text`.

The allowed root builtins per event are (current toolchain coverage: every kind listed receives the event, and a blank is a rule only where a note below says so; the implementation-side source of truth is `packages/compiler/src/ui-lifts.ts` — `UI_LIFTS`, which the handler-emission gate (`propsFor` in `packages/compiler/src/codegen/selector.ts`), the W0212 check in `packages/compiler/src/typecheck/reducer.ts`, E0212 in `typecheck/tile-collect.ts` and W0213 in `typecheck/tile.ts` all derive from. Runtime DOM-event surfaces are owned by the per-tile modules under `packages/runtime/src/tiles/input/` (their shared listener registry is `_shared.ts`; `tiles-input.ts` is only the family aggregate) and `packages/runtime/src/tiles/text/link.ts`, and by the universal `applyUiEventHandlers` in `packages/runtime/src/core/ui-events.ts`):

| `ui.<ev>` | allowed root tile kinds |
|---|---|
| `click`  | `button`, `check`, `switch`, `radio` |
| `submit` | `form` |
| `change` | `select`, `input`, `textarea`, `check`, `radio`, `switch`, `slider` |
| `input`  | `input`, `textarea`, `editable` |
| `key`    | `input`, `textarea`, `button`, `select`, `slider`, `editable`, `link`, `video`, `check`, `radio`, `switch` |
| `focus`  | `input`, `textarea`, `button`, `select`, `slider`, `editable`, `link`, `video`, `scroll` |
| `blur`   | `input`, `textarea`, `button`, `select`, `slider`, `editable`, `link`, `video`, `scroll` |
| `hover`  | any tile |

**Fix**: Re-target the selector at a tile whose root is in the allowed set, or wire the handler explicitly on the focusable element (`input(onFocus=r)`). The wildcard `_` selector and the `ui.hover` event are exempt.

The checker descends into control-flow bodies (`for` / `when` / `if` / `match`) too: both `if`'s `then`/`else` and every `match` arm contribute to the observed kind set. So `tile Dyn = for n in xs box(...)` triggers W0212 (only `box` reachable), while `tile T = if c then input(...) else button(...)` does not (both branches contribute an allowed root). The `error-boundary` fallback of a tile called inside the body is walked as well: it renders in that tile's place, and the subscription is wired onto it like the rest of the tree. The tile's own fallback is not, since it replaces the tile's tree from outside the tile. A tile whose body is entirely unresolvable (cycle, or a name no other tile defines) yields an empty observed set and the warning is suppressed — better silent than wrongly accusing.

**Note on `link`**: `link` is intentionally not listed under `click` even though `<a>` fires click natively — the runtime reserves the click event on links for navigation interception and does not invoke user `onClick` reducers. Re-target a button; `onClick=` on a parent tile reaches only a descendant in the `click` row. That reservation is about `click` only: an `<a href>` is focusable and in the tab order, so `link` is listed under `key`, `focus` and `blur`. A keydown on a link runs its `ui.key` reducer **before** the browser acts on the key; on Enter the browser then activates the link and the router navigates as it always does. The reducer sees the key and cannot cancel the navigation.

**Note on `editable` and `change`**: `editable` is listed under `input`, `key`, `focus` and `blur` and **not** under `change`, and that one absence is the rule rather than a gap. A `<div contenteditable="plaintext-only">` is an editing host, so it is focusable without a `tabindex` and the browser fires `focus`, `blur`, `keydown` and `input` on it — what differs between them is only which layer listens (`applyUiEventHandlers` for the first three, the `editable` renderer's own listener for `input`). It fires no `change` event at all, which no table row can supply. `ui.change(<editable tile>)` is therefore W0212 for a reason that is true; subscribe to `ui.input` and compare the new text against the slot holding the previous value, or use `ui.blur` if the wanted moment is when editing ends.

**Note on `key` / `focus` / `blur`**: the runtime attaches these three to whatever element a renderer returned, so a kind is listed only where the event arrives at that element. Every kind whose element is itself focusable and renders no tiles inside it is in all three: `input`, `textarea`, `button`, `select`, `slider` (a bare `<input type="range">`), `editable`, `link` and `video` (a `<video>` rendered with `controls`). A `scroll`, which takes focus itself and renders tiles inside it, is in `focus` and `blur` only (see below). `check`, `radio` and `switch` are listed under `key` and **not** under `focus` / `blur`. The two answers differ, although the three kinds look like one case: each renders a `<label>` around its `<input>`, and the listener sits on the label. `keydown` bubbles from the focused input to the label, so `ui.key` reaches it; `focus` and `blur` do not bubble, so a listener on the label never runs, and W0212 is correct to emit for them. Writing `onFocus=` / `onBlur=` on the control itself attaches the listener to the same `<label>`, so that does not run either, and [W0213](#w0213-handler-on-inert-tile-warning) reports it with the same reason, read from the same record. `onKeyDown=` written there runs, as `ui.key` does.

`details` is listed under none of the three, and each blank is the rule. It renders a `<details>` around its `<summary>`, which is what takes focus, and the listener would sit on the `<details>`. `focus` and `blur` from the summary do not bubble to it, as with a check's label. `keydown` does, and so does the keydown of every tile in its panel. A control there that the `key` row lists already carries the same subscription lifted onto it, so a listener on the `<details>` as well would run the reducer twice for each key pressed in that control. W0212 is correct to emit for all three, and its message gives each reason. A key on the summary does reach a handler written on the details itself (`details(…, onKeyDown=r)`), which hears every key from its panel too, so W0213 does not report one. `onFocus=` / `onBlur=` written there never run either, for the reason given above for a check, and W0213 reports them.

In Chromium, with `controls`, Tab stops on the `<video>`, and `focus` and `blur` fire on it as focus enters and leaves it. A key pressed while the `<video>` has focus reaches its `ui.key` reducer. Without `controls` it is not focusable: Tab passes it by, and `.focus()` and a click leave it unfocused, so none of the three fires. Whether a `video` has `controls` is a property of the instance, which no compile-time table can see, so the rows list it either way. The same holds of a `disabled` control, which is not focusable although its kind is listed.

`scroll` is listed under `focus` and `blur` and **not** under `key`. It renders a `<div>` with `overflow: auto`. In Chromium, Tab stops on that `<div>` when its content overflows and it holds nothing focusable, and `focus`, `keydown` and `blur` fire on the `<div>` itself; `.focus()` on it focuses it too. Tab passes over a scroll whose content fits, and `.focus()` leaves it unfocused. Tab passes over an overflowing scroll that holds a focusable control, onto the control. A click on a scroll focuses neither kind, and the runtime calls `.focus()` only on an `input`, a `textarea`, a `select`, an `editable` or a confirm dialog's button, so nothing in the app focuses the `<div>` of such a scroll, although a script outside the app that calls `.focus()` on it does. W0212 does not count a scroll that holds a `check`, `radio`, `switch` or `details` on every branch of its content, and is silent beside one that may hold none: a `when`, a `for`, a branch without one, an overlay's content (shown only while open), a control written `disabled`, or a tile whose `error-boundary` fallback holds none. A scroll that holds an `input` or another kind the row lists stays out of the tab order too, but that kind takes the subscription itself. Whether a scroll overflows is a property of the instance, as `controls` is of a `video`, so the `focus` and `blur` rows list it either way. A `focus` or `blur` in a tile inside it does not bubble to the `<div>`, so the listener there runs for the scroll alone. A `keydown` does bubble there, from every tile inside it, as it does to a `<details>`, and a control there that the `key` row lists already carries the subscription lifted onto it, so a listener on the `<div>` as well would run the reducer twice for each key pressed in that control. W0212 says so for `ui.key`. A handler written on the scroll itself (`scroll(…, onKeyDown=r)`) runs for a key on its `<div>` and for every key from inside it, so W0213 reports none of the three on a scroll. W0213 does not ask what a scroll holds, so it does not report `scroll(check(value=d), onFocus=r)` either, whose handler never runs.

### E0213 `call-arity-mismatch`

An application passes a different number of arguments than the thing it applies declares. Kumiki has no partial application and no default parameters, so any mismatch is an error rather than a narrower type.

| Applied form | Declares | Message |
|---|---|---|
| `f(...)` on a `fn` | its parameter list | `Function "<name>" expects <n> argument(s) but got <m>` |
| `b(...)` on a built-in call | the arguments a call to it must supply | `Function "<name>" expects [at least ]<n> argument(s) but got <m>` |
| `emit E(...)` | one argument, or none when `in=Unit` — for a standard effect, the `in=` [Standard Library §2.6](./stdlib.md#_2-6-standard-effects) gives it | `Effect "<name>" expects <n> argument(s) but got <m>` |
| `E(...)` in a `reducer-test`'s `expect.effects` ([Testing §8.2.1](./testing.md#_8-2-1-syntax)) | the same as `emit E(...)` whatever the effect's case, so a capitalised `E()` is a call with no argument, as `e()` is; a bare `E` pins no arguments | `Effect "<name>" expects <n> argument(s) but got <m>` |
| `ok(...)` / `err(...)` / `delay(...)` as a test's mock ([Testing §8.5](./testing.md#_8-5-effect-mock)) | one payload for `ok` / `err`, `()` on a `Unit` half; the milliseconds and one outcome for `delay` | `Mock "<form>" for "<effect>" expects <n> argument(s) but got <m>` |
| `T(...)` on a user tile | one argument when it declares `in=`, else none | `Tile "<name>" expects <n> argument(s) but got <m>` |
| a user tile's name as a child (`column(t)`, [Language §1.7.1](./language.md#_1-7-1-syntax)) | the same, and the child passes none | `Tile "<name>" expects 1 argument(s) but got 0` |
| `V(...)` on a union variant | that variant's payload list; where no type is declared, the payload list of the variant of each union that declares the tag, `Option` and `Result` among them: `Some`, `Ok` and `Err` written alone are reported in a `match` subject, a `let` or an operand as they are in a slot ([Language §1.3.1](./language.md#_1-3-1-syntax)) | `Variant "<name>" carries <n> payload(s) but got <m>`, each count the unions give it joined by `or` (`carries 0 or 1 payload(s)`) |
| `x.m(...)` on a stdlib method | the arguments its signature lists | `Method ".<m>" expects <n>[ or <k>] argument(s) but got <m>` |
| `r.copy(...)` on a record | the fields it replaces, `name=value` ([Language §1.6.3](./language.md#_1-6-3-lvalue-semantics)) | `Method ".copy" takes the fields it replaces, as in .copy(done=true), but got <none, or <m> positional argument(s)>` |
| `x.m(f)` with a `fn` name as the fragment ([E0127](#e0127-fn-as-value)) | the positionals the fragment binds, at least one | `Function "<name>" expects <n> argument(s) but .<m> supplies at most <k>` (or `needs at least 1`, `supplies exactly 2 — the accumulator and the element` on `.fold`, `on "<T>" supplies 1 — …` over a receiver that is not a key/value pair) |
| `x.get-or(...)` | the **receiver**, which selects the reading | `Method ".get-or" on "<T>" expects <n> argument(s) (…) but got <m> — "…" is the "<U>" reading` |
| `x.get(...)`, or `x.get` written bare | the **receiver**, which selects the reading | `Method ".get" on "<T>" …, but got <m> — "…" is the "<U>" reading` |
| `"/p" -> T` in `app.routes` | no argument, so no `in=` | `Route "<path>" targets tile "<name>", which expects 1 argument(s) — a route target is rendered with none` |
| `"/p" -> T` in a tile's `sub-routes` | the same | `Sub-route "<path>" in tile "<parent>" targets tile "<name>", which expects 1 argument(s) — a route target is rendered with none` |
| `given.in` in a `tile-test` | its target's `in=`, so one when it declares one and none otherwise | `Tile "<name>" expects <n> argument(s) but got <m>` |

A **route entry** is the one application that cannot pass anything: it lowers to `tile: () => …` — a `sub-routes` parent to `tile: (_fill) => …`, whose one parameter is the runtime's outlet fill ([Lifecycle §7.3](./lifecycle.md#_7-3-error-boundaries-per-tile)), not an argument the target can read — so a target declaring `in=` left `$1` unbound and the mount died with `_d_1 is not defined` after `check` and `build` had both said ok. A sub-route entry — and therefore whatever `route-outlet` renders — is the same rule. Both are stated in [Routing §3.1.4](./routing.md#_3-1-4-a-route-target-takes-no-argument), where the reason the rule costs nothing is too: the route being rendered is in the `route` slot, which every tile can read without an argument.

The tile, effect and route forms are the ones that used to go unreported: a tile called without the argument its `in=` declares leaves `$1` unbound and the mount dies with `_d_1 is not defined`; an effect emitted without its input throws `Cannot destructure property … of 'input'` on the first dispatch; and a tile that declares no `in=` but is *given* an argument mounts and renders normally, silently dropping the value the caller meant to pass. A route entry reaches the first of those deaths with no call written anywhere: it applies its target itself, and can pass nothing.

**`.get-or` and `.get`** are the members whose arity the *receiver* decides, because each is one name with two readings told apart by the argument count: `Option(T).get-or(d)` and `Result(T, E).get-or(d)` against `Map(K, V).get-or(k, d)`, and `Option(T).get` / `Result(T, E).get`, which take none and unwrap, against `Map(K, V).get(k)` and `List(T).get(i)` ([Standard Library §2.2.1](./stdlib.md#_2-2-1-map-k-v) / [§2.2.4](./stdlib.md#_2-2-4-option-t), [Runtime §10.3.7](./runtime.md#_10-3-7-polymorphic-collection-methods)). Both counts are legal for the name, so a count is wrong only against a receiver, and the message names the other reading rather than only the number — otherwise the author is left wondering why this call differs from one two lines up.

Unreported, the call lowered to the reading its **count** named, on the receiver it was given. `m.get-or("k")` reached the unwrapping helper, which hands back the value unchanged when it carries no `_tag`, so a slot received the whole map; `opt.get-or("k", 0)` reached the map helper, which indexes the `Option` object by a key it does not have and answers the fallback on a `Some` as well. The second is the worse shape — a wrong value of the right type, which nothing downstream trips over.

A **program's own union** that reads as an `Option` or a `Result` ([Standard Library §2.2.3's dispatch rule](./stdlib.md#_2-2-3-list-t)) takes the one argument `.get-or` takes there and `.get` none, and the message names the union: on `type Pick = Some(Int) | None`, `pick.get-or(1, 2)` is `Method ".get-or" on "Pick" expects 1 argument(s) (default) but got 2 — ".get-or(key, default)" is the "Map" reading`, and `pick.get(1)` is `Method ".get" on "Pick" takes no arguments and unwraps, but got 1 — ".get(key)" is the "Map" reading and ".get(index)" the "List" one`. A union that reads as neither has no `.get-or` or `.get`, which is [E0108](#e0108-undef-member).

A receiver whose type is undecidable raises nothing about *which* reading was meant: the count selects one but decides nothing about whether it is the right one, and a false error on a dynamic receiver is worse than the silence. A count past **both** readings is reported on any receiver, decidable or not — neither reading takes more than two arguments (one, for `.get`), and the lowering reads exactly that many, so an extra would be dropped without a word.

`.get` cannot be held to one count per name, because its two readings disagree about it: one argument is the `Map` / `List` reading, so a count for the name would tell `o.get()` it "expects 1 argument(s)" on a receiver that takes none, and let `o.get(1)` pass. The result type is no help either, since a count its receiver does not take resolves to nothing and is therefore checked against nothing.

Written bare, `.get` is still that call. `o.get` may drop its parentheses because the `Option` / `Result` reading takes nothing, so a bare `m.get` or `xs.get` on a `Map` or a `List` is the zero-argument `.get()` on that receiver, held to the same count and reported with the same message: `Method ".get" on "Map" expects 1 argument (key) but got 0 — ".get" with no arguments is the "Option" / "Result" reading`. Unreported, it reached the unwrapping helper, which hands back a value without a `_tag` unchanged, so `v := m.get` put the whole map in the `Option(Int)` slot `v`, and `xs.get` the whole list. On an `Option`, a `Result`, or a program union that reads as one, the bare `.get` is the unwrap as before, and a receiver whose type is undecidable raises nothing, as above.

A **`tile-test`** applies its target the way a tile body does — the lowering applies `App._tilesById["<T>"]` to `given.in` ([Testing §8.4](./testing.md#_8-4-tile-snapshot-tests)) — so `given.in` is that application's argument, counted as one when it is written and none when it is not, and the message is the tile form's. Missing, the target was applied to `undefined`: the first read of it threw a bare `TypeError: Cannot read properties of undefined` — no test name, no position, no code, the shape this band indicts for `t.format()` below. Nothing catches it, so it reached the CLI and printed as that bare line, and every other test in the file lost its result with it. Written where the target declares no `in=`, it was dropped, and the test asserted a render that never saw the value it was written for.

The count is one half of that application and the type is the other, quieter one: `show` renders an absent value and a wrongly typed one alike as the empty string ([Standard Library §2.4](./stdlib.md#_2-4-built-in-functions)), so the snapshot compares against something indistinguishable from an empty label and *passes*. So `given.in` is compared with the target's `in=` exactly as a tile call's argument is, and reported under the same codes at the value's own position — [E0201](#e0201-type-mismatch) for a value of the wrong type, [E0214](#e0214-missing-record-field) / [E0215](#e0215-unknown-record-field) for a record's fields. A `tile-test` naming a built-in is refused before either question, by [E0105](#e0105-undef-tile).

The count waits for a `given` whose every section was read. A `given` that is not a record at all is [E0713](#e0713-test-shape-invalid), a key outside the vocabulary is [E0714](#e0714-test-section-unknown), and an input written under such a name — `given = {slots: {}, input: "Ada"}` — is that mistake rather than a missing argument, at a position that stops existing as soon as the section name is fixed. An `in` the lowering *does* read is a written argument whatever else the `given` misspells, so the other direction is reported either way: at the section itself, which is the text to delete, while a missing one is asked for at the test.

A built-in call is counted the same way. What the count describes is what a *call* must supply, which is not always what the lowering reads: `Decoder.Json(User)` reads its argument as the type the body is checked against, its shape and every predicate it carries ([HTTP §6.1.4](./http.md#_6-1-4-the-decoder-type)), and lowers to the `"json"` sentinel, which checks nothing past the JSON syntax, only when the argument names no type. An argument that spells a type throughout is resolved as one, so a name in it that resolves to nothing is [E0117](#e0117-undef-type); any other argument — a value such as a text literal or a slot, or a type with a value anywhere inside it — names no type and lowers to that sentinel, and only the parts of it that do spell a type are resolved ([E0117](#e0117-undef-type)). That type is nonetheless why `Decoder.Json` requires one argument while `Decoder.Text` / `Decoder.Bytes` / `Decoder.None` require none — it is what makes the decode type-safe ([HTTP §6.1.4](./http.md#_6-1-4-the-decoder-type)), and a decoder written without it was indistinguishable, in the source and in the output alike, from one that had it. Before the count was enforced, a builtin's argument list was whatever its lowering happened to read: `Duration.s()` lowered to `((0) * 1000)`, so a timer written with an empty duration fired immediately and forever, and `Duration.s(1, 2, "x")` dropped the tail. The parentheses are not what makes it a call and so not what makes it counted: `Duration.s` written bare is the same zero-argument call and the same E0213, which is the one spelling that used to reach that timer with the count enforced.

`fmt` is the only builtin with a range. Its signature is `fmt(template, ...args)` ([Standard Library §2.4.5](./stdlib.md#_2-4-5-string-formatting)), so the template is all that can be required, and its message names a minimum — `expects at least 1 argument(s) but got 0`. `now` is held to exactly none, but no call can break that: it is a keyword rather than a name, and the parser builds its zero-argument call itself, so `now(1)` is a parse error before any of this is reached, at its `(`, saying that `now` takes no parentheses ([Language §1.2.2](./language.md#_1-2-2-reserved-words)).

A **method** takes the arguments its signature in [Standard Library §2.2](./stdlib.md#_2-2-collection-methods) lists, no fewer and no more: `t.format()`, `xs.push(1, "a")` and `xs.reverse(1)` are each reported at the call. The lowering reads the ones the signature has, so an extra was dropped without a word, and a missing one killed `build` with a bare `TypeError` carrying no position. `slice` is the one method with a range, since `slice(start)` runs to the end, and its message gives both counts: `Method ".slice" expects 1 or 2 argument(s) but got 0`. Written bare, a method that takes an argument is the call with none, so `xs.push` is the same error. On a receiver whose type is undecidable, a call is reported when its count is outside the least and the most the receivers that have the method take; a bare name there may be a field, and raises nothing. A receiver that is itself reported and has no type raises no count beside its own error: `math.abs(x)`, where nothing is named `math`, is [E0103](#e0103-undef-ref-undef-slot) alone. `.copy` takes the fields it replaces and nothing else: given a value, as in `p.copy(q)`, or no field, the lowering reads no field at all and hands the record back as it was.

**Fix**: Pass the declared number of arguments, or change the declaration.

### E0214 `missing-record-field`

A record literal omits a field its declared type requires. Kumiki records have no optional fields — a field that may be absent is `Option(T)` and must still be written. There are two exceptions. One is the argument of a standard effect, which may leave out an `Option(T)` field and the fields [Standard Library §2.6](./stdlib.md#_2-6-standard-effects) gives a default; every other field of it is this code — `emit toast({kind: "info"})` has no `text`. The other is a test's `given.slots` seed of `route`, which may leave fields out too: the harness completes it from the empty route ([Testing §8.2.5](./testing.md#_8-2-5-the-route-slot)).

> `Record literal is missing field "<name>" of type <type>`
>
> `Record literal is missing field "<name>" of type <type> — an expected "route" is matched on every field, unlike a seed`
>
> `given.event is missing field "<field>", which reducer "<reducer>" binds as <bind> on <effect>.<outcome>`

One diagnostic is reported per missing field, at the literal. The second form is a test's expected value of the `route` slot, in `expect.slots` or a `slots-equal`: the harness completes a `given.slots` seed of the route from the empty route, but compares an expectation as written, so a record leaving a field out could never match ([Testing §8.2.5](./testing.md#_8-2-5-the-route-slot)).

The third form is a test's `given.event` for a reducer an effect's outcome triggers, which is handed the result as `value` on `.ok` or `error` on `.err`, and the input the effect was emitted with as `key` ([Testing §8.1.1](./testing.md#_8-1-1-the-names-a-test-body-writes)). A position the trigger binds by a name is read by the reducer, so the test writes it, as a mock's outcome carries its value; one it binds as `_` may be left out. The error is at the `given.event` record, or at `given` when the test writes no event. Without it, `on=persist.err($e, _)` would run with `$e` undefined, so a test that left the error out would pass by expecting what the reducer makes of nothing.

**Fix**: Supply the field, or change the type. For an expected route, write every field; in a `reducer-test`, `<any-id>` may stand for each one the test does not assert. For an effect's outcome, write the result the reducer binds: `given.event: {type: persist.err, error: "disk full"}`.

### E0215 `unknown-record-field`

A record literal, or a `.copy(f=v)` record update, names a field the declared type does not have; or an effect's `map-request` writes a field the request of its capability does not have ([HTTP §6.6.1](./http.md#_6-6-1-request-fields)); or, with no `map-request`, its `in=` declares one spelt nearly as a field of a request that needs none, such as `timout` on `geo.read`.

> `Record type has no field "<name>"`
>
> `The <cap> request has no field "<name>" — did you mean "<field>"? (accepted: <fields>)`
>
> `The <cap> request has no field "<name>" (accepted: <fields>)`

Both record forms lower to a plain object spread, so an undeclared field would be a property that nothing ever reads — the value silently dropped rather than rejected. A request is handed to the capability's built-in handler, which reads its own fields and nothing else, so a field outside them would be dropped the same way: `headrs: {"X": "1"}` on `http.get` is a header that is never sent. The request's message is reported at the field. It names the nearest field the request has when one is close, takes the last form above when none is, and lists the request's fields either way. An `indexed.read` request is named by whether it has a key (`The indexed.read request with a key has no field "index"`), since a read by key and a query have different fields.

**Fix**: Correct the field name, or declare it on the type. In a `map-request`, use a field the message lists: the method is the capability's, and `timeout` and `credentials` are set in `app.http`. A field a host provider reads belongs on a custom capability, whose request is the provider's to define.

### E0216 `unknown-variant`

A variant constructor names a tag its declared union type does not have — `slot s : Status = Zork` where `type Status = Idle | Busy`.

> `Variant "<name>" is not a member of type "<type>"[: "<name>" in this union is a variant with no payload, …]`

The tag lowers to `{_tag: "Zork"}`, which no `match` arm can match; the UI silently renders nothing and no runtime error is raised. [E0209](#e0209-pat-unknown-variant) is the same mistake on the pattern side.

A tag no union declares at all is reported here as well, because the declared type names the tags the position takes. Where no declared type judges the position, or the declared type is not a union and so names no tags, the same tag is [E0116](#e0116-undef-call-undef-variant-undef-qualifier) `undef-variant`; a tag is never reported as both.

Where one of the union's variants has no payload and is spelt like the type the written variant is a value of — `slot s : Status | Nothing = Idle` — the message ends with the sentence [E0201](#e0201-type-mismatch) gives for it.

**Fix**: Use one of the declared tags, or add the tag to the union. `kumiki fix` proposes the closest tag.

### E0217 `int-literal-precision`

An `Int` position is given a literal outside the safe range, -9007199254740991 through 9007199254740991 (`Number.MIN_SAFE_INTEGER` through `Number.MAX_SAFE_INTEGER`): the range in which JavaScript holds every integer exactly and no other integer is read as it. Past it, most literals are rounded on the way into the AST, so the program would run with a value that is not the one written. A literal JavaScript still holds exactly there, such as 9007199254740992 (2^53), has a neighbour it does not: 9007199254740993 is read as 9007199254740992 too, so the program cannot tell the two apart, and arithmetic on the literal can round.

A literal is at an `Int` position where `Int` is declared, and also where nothing declares a type — a `let` value, an operand of an operator, the body of a `fn` with no `->`, a receiver, an item of a list no type is declared for, an argument whose type nothing decides — since there it has the type it is written as ([§1.2](./language.md#_1-2-lexical)): a literal with no point is an `Int`, and one with a point is a `Float`, whatever value it holds. Where a `Float` is declared the literal is a `Float`, which holds an approximation by nature, and it is not held to the range; where another type is declared, that type judges it ([E0201](#e0201-type-mismatch)); and where the declared type names nothing, its [E0117](#e0117-undef-type) is the one report. A second sign changes none of this: in `- -9007199254740993` the declared type, or the absence of one, judges the literal `-9007199254740993` that the outer sign negates. Each literal is reported once, where it is written.

> `Int literal <literal> is outside the safe range -9007199254740991 through 9007199254740991 and was rounded to <value>`
>
> `Int literal <literal> is outside the safe range -9007199254740991 through 9007199254740991: it is held exactly, but an integer next to it is not`

The literal is named as written. The first message is for a literal that was rounded, and names every digit of the value it became; the second is for a literal held exactly, which is outside the range all the same.

A refinement's number argument is held to the same bound where it stands for an `Int`: each number argument of `between` and `one-of` over an `Int` base, and the count of `len-eq` / `len-lt` / `len-gt` over any base ([§1.3.3](./language.md#_1-3-3-registered-refinement-predicates)). The check a refinement is built into compares with the number the literal was read as, so `Int where between(0, 9007199254740993)` would test `v <= 9007199254740992`; the literal is reported where it is written. A base that becomes `Int` where a generic is applied is an `Int` base too: `type R(T) = T where between(0, 9007199254740993)` is reported at the literal for `R(Int)`, once however many times the generic is applied over `Int`, and not for `R(Float)`. Over a `Float` base a bound is a `Float`, which holds an approximation by nature, and it is not held to the range, as a `Float` slot's value is not. A refinement [E0804](#e0804-refinement-args-invalid) reports is not held to the range as well: that message names the literal as written.

The sign is part of the literal ([§1.2](./language.md#_1-2-lexical)), so a negative literal is held to the same bound in every position a positive one is, reported at its `-`, and named with its sign: `-9007199254740993` is reported as rounded to `-9007199254740992`, and `-9007199254740992` as held exactly.

A literal written with a point is a `Float` ([§1.2](./language.md#_1-2-lexical)), whatever number it is read as — `1.0`, and `0.99999999999999999`, which is read as `1` — so where an expression requires an `Int`, and in a bound over an `Int` base, it is [E0201](#e0201-type-mismatch) instead: that is a type mistake, not a precision one. Where a definition takes a whole number outside any expression, it gets that place's own error: a parse error for a `retry=` count, a duration or a `property-test` `count`, [E0402](#e0402-motion-invalid-timing) for a `motion`'s `duration` or `iteration`, and [E0804](#e0804-refinement-args-invalid) for the length a refinement such as `len-lt` takes.

**Fix**: Use a value inside the safe range, or carry the number as `Text`.

### E0218 `for-over-non-list`

A `for` iterates something whose type is decided and is not a `List`. The iteration target of `for` is a list ([Tile Layer Invariants](./language.md#_1-7-2-invariants), inv. 5) — `Map.keys`, `Set.to-list`, or any expression whose type is a `List`, after aliases, generics and `nominal` are followed. Anything else goes wrong where the loop runs: a tile's `for` calls `.map` on the value and a reducer's walks it with `for … of`, so a `Map`, a `Set`, an `Option` or a record throws (`.map is not a function` in a tile, `object is not iterable` in a reducer), and a `Text` in a reducer is walked character by character.

> `"for" iterates a List, but this is <a Map|type> — iterate its .keys (or .values, which binds the value)`
>
> `"for" iterates a List, but this is <a Set|type> — iterate its .to-list`
>
> `"for" iterates a List, but this is <type> — iterate its .get-or([]), or match on <Some / None|Ok / Err>`
>
> `"for" iterates a List, but this is <type> — match on <Some / None|Ok / Err> to take out its value`
>
> `"for" iterates a List, but this is <type> — .split(sep) breaks it into a List(Text)`
>
> `"for" iterates a List, but this is <type>`

The type is named as the program writes it, so an alias reads as its name (`Box`, not what it stands for), and a `Map` or a `Set` written as one reads *a Map* / *a Set*; the remedy is chosen from what it stands for:

| Target | Remedy |
|---|---|
| `Map(K, V)` | `.keys`, or `.values` |
| `Set(T)` | `.to-list` |
| `Option(List(T))`, `Result(List(T), E)` | `.get-or([])`, or a `match` |
| any other `Option` / `Result` | a `match` |
| `Text` | `.split(sep)` |
| `Int`, `Float`, `Bool`, `Time`, `Bytes`, a record, a union, a `Tuple`, … | none — the message names the type |

A `Map` holds two lists and they bind different things: `for k in m.keys` binds the key, `for v in m.values` binds the value. The message names `.keys` first because that is the form [§1.7.2](./language.md#_1-7-2-invariants) inv. 5 lists, and `kumiki fix` proposes that one — check which the loop body actually wanted. For a `Map` or a `Set` the diagnostic's `accessor` field names the member `kumiki fix` appends (`keys` / `to-list`); no other target carries it. `.get-or([])` iterates nothing for a `None` or an `Err`; a `match` is the form that does something else there.

Fires for both forms of the loop — inside a tile and inside a reducer's `do=` block. A target whose type cannot be determined is not reported: the result of a `fn` with no `->` whose body's type is not decided, an untyped reducer payload, a type parameter, or a type that names nothing ([E0117](#e0117-undef-type)). Nor is a target that already has an error reported at it — a call with the wrong arity, a name that resolves to nothing: that is one mistake, reported once. An error inside the target, such as a misspelt argument in `idx(rws)`, leaves the target's type decided, and E0218 is reported beside it.

**Fix**: Iterate `m.keys` for a `Map` and `s.to-list` for a `Set` — `kumiki fix` proposes the suffix. Unwrap an `Option` or a `Result` first: `xs.get-or([])` when its `None` / `Err` should iterate nothing, otherwise `match xs with | Some(ys) -> for y in ys … | None -> …`. Iterate `t.split(sep)` for a `Text`. For any other type, iterate the List the program meant — a field of the record, say.

### E0219 `bind-strict-prop`

A `strict` prop is written on a control `bind` writes back from — `input`, `textarea`, `select`, `slider`, `check`, `switch`, `radio`, `editable` — as an argument or in the props block.

> `"strict" is not a prop of <tile>: a value its refinement refuses is always refused, and error(field=…) shows why (see docs/spec/forms.md)`

An earlier revision of [Forms §5.1.2](./forms.md#_5-1-2-handling-of-refinement) specified `strict=false` as a second mode: take a value the refinement refuses, and turn a form-level `valid` flag false. Nothing implemented it, and the flag had no reader anywhere in the language, so the prop passed `check` and did nothing — an author who wrote it to relax a field got the strict behaviour with no sign of it. The chapter has one mode now: a bind its refinement refuses leaves the slot as it was, the field keeps what was typed, and `error(field=…)` renders the message for it.

**Fix**: Remove the prop, and put `error(field=<slot>)` beside the control to show the user why a value was not taken. To let the slot hold such a value, loosen the slot's type and validate in a reducer ([§5.6](./forms.md#_5-6-validation-strategy)).

### E0220 `boundary-fallback-input`

A tile names an `error-boundary` fallback that declares an `in=` that `PanicInfo` does not fit, or no `in=` at all while its body reads `$1`.

> `Tile "<tile>" uses "<fallback>" as its error-boundary, which declares in=<type> — a fallback is applied to the panic, so it receives a PanicInfo as $1 and must declare in=PanicInfo`
>
> `Tile "<tile>" uses "<fallback>" as its error-boundary, which declares no in= but reads $1 — a fallback is applied to the panic, so it receives a PanicInfo as $1 and must declare in=PanicInfo`

A fallback is applied to the panic ([Lifecycle §7.3](./lifecycle.md#_7-3-error-boundaries-per-tile)): codegen binds its `$1` to the `PanicInfo` the runtime builds, whatever the fallback declares. So the type is not the author's to choose. A fallback declaring `in=Text` had its `$1` checked as a `Text` while the value was a record — `text("recovered: " + $1)` passed `check` and `smoke` and rendered `recovered: [object Object]`. One declaring no `in=` could not name the panic it read: its `$1` is [E0103](#e0103-undef-ref-undef-slot), whose hint — declare an `in=` — led to the first shape, and that E0103 is still reported beside this one.

This is the same reasoning [E0119](#e0119-route-bind-out-of-scope) applies to `$route`, applied to `$1`: what the name holds is decided by where the tile is applied, and a boundary is the one position that applies a tile to a value the author never wrote.

`PanicInfo` has to be assignable to the declared type — one-sided, like every `assignable` call. The name is always the standard library's: a program cannot declare a `PanicInfo` of its own ([E0231](#e0231-reserved-type-name)). Concretely that admits `PanicInfo` itself, an alias of it (`type Crash = PanicInfo`), a `nominal` over it, or a record declaring exactly its five fields ([Lifecycle §7.2.3](./lifecycle.md#_7-2-3-the-app-error-reducer)). A narrower record such as `{message: Text}` is not accepted: a record type matches only the same field set. An `in=` naming no type at all is [E0117](#e0117-undef-type) alone.

A fallback that declares no `in=` and never reads `$1` is not reported. The value it is applied to goes unread, and the tile stays one that renders with nothing — which is what a route or `sub-routes` target has to be ([E0213](#e0213-call-arity-mismatch)), so one tile can be both.

The report is attached to the clause, not to the tile: two clauses naming the same fallback are two reports.

**Fix**: Declare `in=PanicInfo` on the fallback, and read the panic through `$1.message`, `$1.location` and the other fields [Lifecycle §7.2.3](./lifecycle.md#_7-2-3-the-app-error-reducer) defines.

### E0225 `radio-bind-without-value`

A `radio` carries a `bind=` and no `value=`.

> `radio(bind=…) has no value= — a bound radio writes its own value when it is chosen, so it needs one (see docs/spec/forms.md)`

A bound radio has one thing to say when it is chosen — its own value ([Forms §5.1.1](./forms.md#_5-1-1-elements-that-support-bind)) — and without a `value=` it has nothing. Nothing else would report it: the checker type-checks a radio's `value=` against the bound slot only when there is one, and the program compiles, mounts and survives a click. What the click did is write `undefined` into the slot, which a slot with no refinement takes whatever its type. The radio is then shown chosen, since it is selected when the slot equals its value and `undefined` equals `undefined`, while a tile `match` on the slot matches no arm and the block it renders disappears without a word.

An error, not a warning: a radio with nothing to write asserts nothing when it is chosen, and no program means that. It is reported whether or not the bound type can be read.

**Fix**: Give the radio the value it stands for — `radio(group="f", bind=filter, value=Active)`, one radio per value the slot can hold.

### E0226 `input-bind-type`

An `input`, a `textarea`, an `editable` or a `slider` binds a type it cannot write, or an `input` one its field kind does not go with ([Forms §5.1.1](./forms.md#_5-1-1-elements-that-support-bind)).

> `input(bind=…) with type="<kind>" cannot bind a value of type <T>: a <base> binds with type="…" / … (see docs/spec/forms.md)`
>
> `input(bind=…) cannot bind a value of type <T>: an input binds a Text, Int, Float or Time[ — bind its payload with ".get"] (see docs/spec/forms.md)`
>
> `<textarea|editable>(bind=…) cannot bind a value of type <T>: <a textarea|an editable> binds a Text[ — bind its payload with ".get"] (see docs/spec/forms.md)`
>
> `slider(bind=…) cannot bind a value of type <T>: a slider binds an Int or Float[ — bind its payload with ".get"] (see docs/spec/forms.md)`
>
> `slider(bind=…) writes its <min|step>= into an Int, and <min|step>= is a Float: give it an Int, or bind a Float (see docs/spec/forms.md)`

A bound `input` reads its text as the bound position's base and shows that base's value back, so an `Int`, `Float` or `Time` goes only with the field kinds its text round-trips through: `type="number"` for an `Int` or a `Float`, `type="date"` or `type="datetime-local"` for a `Time`. Any other field kind breaks the round trip without a word. A `Time` in a `type="time"` field (or `month`, `week`, or no `type` at all) is shown its millisecond count, which `Time.parse` then refuses on every edit, so the field can never write. An `Int` in a date field shows a number the date picker cannot hold. A `Text` is written as typed, so it goes with every field whose value is the text typed — a `Text` in a date field holds `"2026-03-04"` and shows it back — and is reported only in a field that has no such text (`type="checkbox"`, …).

The second form is a bound type with no row in the table at all: a `Bool` (bind it to a `check`), a record, or an `Option` / `Result` bound whole. The field's string used to be written into it — an `Option(Int)` slot came to hold `"5"`, which no `match` on it can read. The position its payload is bound through, `bind=limit.get`, is an `Int` and reads as one. So the message adds ` — bind its payload with ".get"` for an `Option` or a `Result` bound whole, and for a program's own union that reads as one ([Standard Library §2.2.3's dispatch rule](./stdlib.md#_2-2-3-list-t)): `type Pick = Some(Int) | None` bound whole gets it, since `bind=pick.get` binds its `Int` the same way.

The bound type is unaliased first, so `type Qty = Int where positive` and a `nominal Int` are an `Int` here. Only a literal `type=` is judged against it; a `type=` written as an expression is not known here, and only the second form applies beside one. A bind whose type cannot be read is not reported (its own code, such as [E0103](#e0103-undef-ref-undef-slot), names it), nor is one whose root is not a slot ([E0229](#e0229-bind-target-not-slot)), and `type="file"` with a bind is [E0205](#e0205-bind-on-file-input).

A `textarea` and an `editable` write the text typed and a `slider` the number it is moved to, whatever the slot holds: `editable(bind=n)` on an `Int` put `"41"` in it, and `n + 1` rendered `411`. So the first two bind a `Text`, and a `slider` an `Int` or a `Float`. A slider stops at its `min` and at each `step` from it, so one that binds an `Int` takes an `Int` for both; `max` only bounds them, and may be a `Float`.

**Fix**: Bind a slot of the type the control writes, or use the control that writes the slot's type: `input(bind=age, type="number")` for a number that is typed. Give an `input` the kind its type goes with — `input(bind=age, type="number")`, `input(bind=due, type="date")` — or bind a slot of the type the field holds. For a time of day, keep it as `Text` in a `type="time"` field, or use a `Time` in a `type="datetime-local"` one. For an `Option` or a `Result`, or a union that reads as one, bind its payload with `.get`.

### E0227 `non-exhaustive-match`

A `match` used as a value has no arm for some value of its scrutinee's type ([Language §1.9](./language.md#_1-9-expression-language)). A value `match` evaluates to one of its arms, so a value none of them matches would leave it nothing to evaluate to.

> ``This match on "<T>" has no arm for <values>[, among others], and a match used as a value has to evaluate to one of its arms. Add the missing arms, or end with `_ -> …`[. The match that ends this match's last arm takes every arm written after it: put the inner match in parentheses: `(match … with …)`, for an arm after it to be this match's] ``

Each value left out is written as the pattern that would match it, in the order the type declares its variants (`None` before `Some`, `Ok` before `Err`): `Blue` for a variant with no payload, `Some(_)` for one with a payload, and `(None, Green)` for a combination of a tuple's items. `_` stands for every value of an item whose type has no variants, and for the items after the point where no arm applies any more: `(None, _)` when no arm takes a `None` at all. The message names up to eight values; when there are more, the list ends with `, among others`. A variant pattern's binds take any payload, so `Some(v)` covers every `Some`; tuples are the only patterns that nest. `Bool`, `Int`, `Text`, a record and a `List` have no variants, and there are no literal patterns ([Language §1.9.1](./language.md#_1-9-1-prohibitions)), so `_` or a name is the arm that covers one.

Coverage is judged once every arm's pattern fits the scrutinee: an arm that does not is [E0207](#e0207-pat-arity-mismatch), [E0208](#e0208-pat-type-mismatch) or [E0209](#e0209-pat-unknown-variant), reported alone. Where the scrutinee's type cannot be decided, for example `$el`, whose props the checker does not type, a record read by a computed key, or a `map-request`'s `$1`, nothing is reported here, and a value no arm matches is a panic at run time ([Lifecycle §7.2.2](./lifecycle.md#_7-2-2-unexpected-errors-panic)). A tuple with one such item is still judged on its other items, and its type is written with `?` in that place: `match (r[k], c) with | (_, Red) -> 1 | (_, Green) -> 2` is reported on `Tuple(?, Color)` for `(_, Blue)`. The values the checker can name are reported even when other values hinge on an undecidable item. A `match` statement in a reducer body and a `match` in tile position are not values: what they leave out is [W0232](#w0232-partial-match-warning).

The bracketed sentence is added when the last arm ends in a `match` that nothing closes off ([Language §1.9](./language.md#_1-9-expression-language)). That `match` takes every arm written after it, so a `_ -> …` added at the end would be its arm, not this one's: `match x with | Red -> match y with | Small -> 1 | other -> 3` is reported on `Color` for `Green, Blue`, with the sentence added. When the inner `match` also takes an arm it can never reach, that arm is [W0219](#w0219-unreachable-nested-arm-warning) as well.

**Fix**: Add an arm for each value the message lists, or end the `match` with `_ -> …` for every value the other arms leave out. When the message adds that sentence, put the `match` that ends the last arm in parentheses first.

### E0228 `undef-route-pattern`

A `route.enter` / `route.leave` / `route.error` reducer names a pattern that is not a route the app renders ([Routing §3.4](./routing.md#_3-4-route-lifecycle)).

> `Reducer "<name>" subscribes to route.<ev>("<pattern>"), but no route is declared at "<pattern>", so the subscription never fires: the argument is compared to the keys of app.routes and of every sub-routes map character for character. Declared routes: "<p>", …`
>
> `Reducer "<name>" subscribes to route.<ev>("<pattern>"), but "<pattern>" is a redirect (->>), which the router follows before any route is shown, so the subscription never fires. Declared routes: "<p>", …`

The runtime fires a route lifecycle event for each pattern the route being shown is matched under — its top-level pattern, and the sub-route pattern it matched below it — and compares the reducer's argument to those as written. So the argument has to be the key of an entry that renders a tile (`->`, not `->>`), in `app.routes` or a `sub-routes` map, or `"/404"`, which every app shows for a path no route matches, declared or not ([Routing §3.1.3](./routing.md#_3-1-3-404-is-reserved)), and anything else is a subscription nothing fires: `route.enter("/*")` names a route declared as `"/*"`, not every route; `route.enter("/bb")` beside a declared `"/b"` is a typo; `route.enter("/users/:userId")` beside a declared `"/users/:id"` spells the key differently; and the key of a `->>` redirect is a path the router follows before any route is shown. Each compiles to a reducer that never runs — the same dead subscription [E0211](#e0211-undef-tile-in-selector) reports for a tile name. A `sub-routes` key the router never reaches is still a declared key here: [W0218](#w0218-shadowed-sub-route-warning) reports it at the key and names the reducers that subscribe to it when no other entry declares that key. The position is the pattern's string literal, and the message lists the declared routes in declaration order, `app.routes` first. A program with no `app` has no routes to compare against: it is [E0003](#e0003-missing-app), and this check says nothing.

**Fix**: Write the key of the route the reducer is for, as it appears in `app.routes` or in the `sub-routes` map. To run on every route, subscribe to each top-level pattern, or read the [`route` slot](./routing.md#_3-2-current-route-state) where the work is done.

### E0229 `bind-target-not-slot`

The root of a `bind=` target is not a slot where the target is written ([Forms §5.1](./forms.md#_5-1-two-way-binding-of-individual-inputs)).

> `<tile>(bind=…) cannot write to "<name>": it is <what>, not a slot — a bind writes back to a slot or a path into one. <fix> (see docs/spec/forms.md)`
>
> `<tile>(bind=…) cannot write to the literal <v>: a literal is a value, not a slot — … (see docs/spec/forms.md)`
>
> `<tile>(bind=…) cannot write to this expression: it computes a value, not a slot — … (see docs/spec/forms.md)`
>
> `<tile>(bind=…) cannot write to "route": it is the route slot, which only navigation writes. Move it with link(to=…) or emit navigate(…) (see docs/spec/routing.md)`

A control writes back to the slot its target's root names, through the path below the root. A name a `for` binds, a name a `match` arm binds and a tile's input `$1` are locals, with no slot behind them. Without this check the lowering writes the control's edits into the live slot table under the local's name, as a slot of its own that nothing reads: the field takes every edit, and the list the row came from, or the slot the caller passed, never changes. A literal or any other expression names no place, and the bind is dropped. Nothing else reports that the root is not a slot — the program checks, builds, mounts, and survives every edit.

`<what>` is what the checker knows the root to be: `the variable of a for`, `this tile's input` (`$1` in a tile that declares `in=`), or `a local name` for any other local (a `match` binding). A text literal is named `the text literal "<v>"`, where `"<v>"` is a text literal of the same text: a quote, a backslash and a control character are written as escapes (`"a\"b"`, `"\u{1}"`), so pasted into a program it reads back to that text. [E0205](#e0205-bind-on-file-input) and [E0230](#e0230-error-field-not-path) quote a text literal the same way. `route` is a slot, but the runtime manages it ([Routing §3.2](./routing.md#_3-2-current-route-state)) and only navigation moves it, so its message names it as the route slot and sends the edit to `link(to=…)` or `navigate` instead. A local named like a slot hides the slot, as it does for any read, so `for title in titles input(bind=title)` is reported beside a slot `title`. The controls asked are the ones that write back from a bind: `input`, `textarea`, `select`, `slider`, `check`, `switch`, `radio` and `editable`.

A root another code reports is not reported again: a name that resolves to nothing is [E0103](#e0103-undef-ref-undef-slot), a `fn` is [E0127](#e0127-fn-as-value), and an `input(type="file")` takes no bind at all, which is [E0205](#e0205-bind-on-file-input) whatever its target names. A step written as a call is [E0602](#e0602-unassignable-member) at the call, and the root is still asked here.

```kumiki invalid
type Todo = {text: Text}
slot todos : List(Todo) = [{text: "milk"}]
tile Rows = column(for t in todos input(bind=t.text))
```

**Fix**: Bind the slot itself, or a path into it. A text literal that spells a slot's name is that slot written with quotes: `bind=title`. Where a local of that name hides the slot, the unquoted name is the local, so the message gives the general fix instead. To edit one row, bind it through the slot — a `Map` entry by its key (`for k in todos.keys input(bind=todos[k].text)` on a `Map(Text, Todo)`), a `List` element by an index the page holds (`input(bind=todos[i].text)`) — or show the row with `value=`, carry its key in its props, and update the list from a reducer on the row's event ([Forms §5.1](./forms.md#_5-1-two-way-binding-of-individual-inputs)):

```kumiki fragment
type Todo = {text: Text}
slot todos : Map(Text, Todo) = {"a": {text: "milk"}}
tile TodoText in=Text = input(value=todos[$1].text) {todoId: $1}
tile Rows = column(for k in todos.keys TodoText(k) {key: k})
reducer editTodo on=ui.input(TodoText) do= todos[$el.todoId].text := $event.value
```

A tile that edits a slot its caller chooses does the same: it takes the key as its input and the reducer writes the slot at that key, or the tile binds the slot by its name.

### E0230 `error-field-not-path`

An `error` tile names neither a slot nor a path into one ([Forms §5.7.1](./forms.md#_5-7-1-refinement-violation-of-an-individual-field)).

> `error(field=…) cannot show the failure of <what>: <why>. field= names a slot, or a path into one[ — write the slot's name without quotes: error(field=<slot>)] (see docs/spec/forms.md)`
>
> `error() names no field, so it has no failure to show: field= names a slot, or a path into one (see docs/spec/forms.md)`
>
> `error() {field: …} is not read in a tile-test's expect, which compares named arguments only — write error(field=…) (see docs/spec/forms.md)`
>
> `error(field=…) cannot step through ".<member>": it is a member of "<T>", not a field. A path's steps are fields, ".get", and indices (see docs/spec/forms.md)`
>
> `error(field=…) cannot step through ".<name>": "<T>" has no fields. A path's steps are fields, ".get", and indices (see docs/spec/forms.md)`
>
> `error(field=…) cannot step through ".<method>()": a call is not a step of a path. A path's steps are fields, ".get", and indices (see docs/spec/forms.md)` — `".<method>(…)"` when the call has arguments
>
> `error(field=…) cannot step through an index into "<T>": a path's index names a List element or a Map entry (see docs/spec/forms.md)`

The tile renders the failure of a place: the slot its field's root names, at or below the path the field's steps take. The first form is a root that is no slot: a literal, a local name (a `for` variable, a tile's `$1`), the `route` slot, whose type carries no refinement to fail, an expression that computes a value, or a `for` or a `when`, which a named argument holds as a tile. The second is an `error()` with no `field=` at all. A `field` written in the `{…}` block is the same prop, read and judged as `field=` is, except in a tile-test's `expect`: an expected tree compares named arguments only ([Testing §8.4](./testing.md#_8-4-tile-snapshot-tests)), so a `field` in its block is not read, and is the third form. The others are a step that is no step of a path: a member that derives a value (`.length`, or `.keys` on a `Map`), or a member step into a union other than `.get` on one read as an `Option` or a `Result` ([Forms §5.7.1](./forms.md#_5-7-1-refinement-violation-of-an-individual-field)), a call, or an index into a record or a `File` whose key names one of its fields, or into a record by a computed `Text`. None of them names a place a failure could be at, so the tile could never render a message, whatever the slot held. A text literal that spells a slot's name gets the fix, since that slot is the likely meaning, unless a local of that name hides the slot there. Only the first step that names no place is reported.

The other codes a field can carry are not reported again as E0230: a name that resolves to nothing is [E0103](#e0103-undef-ref-undef-slot), a `fn` named without a call [E0127](#e0127-fn-as-value), a field the record or the `File` lacks, by a field step or a `Text` literal key, or a field step into a union or a `Tuple`, [E0108](#e0108-undef-member), a member named without the arguments it takes, `.get` on a `Map` or a `List` among them, [E0213](#e0213-call-arity-mismatch), a `List` index that is no `Int` or a `Map` key of another type [E0201](#e0201-type-mismatch), an index into a `Set` [E0232](#e0232-index-into-set), an index into a scalar, an `Option`, a `Result`, a `Tuple` or a union, into a record by a key that is no `Text`, or into a `File` by any key but a `Text` literal, [E0238](#e0238-unindexable-read), a call to a name no `fn` defines, such as a tile written as a value (`error(field=text("form"))`), [E0116](#e0116-undef-call), and a step into a slot whose type names nothing [E0117](#e0117-undef-type).

**Fix**: Name the slot, or the field of it whose message belongs here — `error(field=form)` for any failure in `form`, `error(field=form.email)` for the email's alone. Name an element by its index or key: `error(field=rows[0].email)`, or `error(field=rows[i].email)` for the element the slot `i` names.

### E0232 `index-into-set`

An index is read from a receiver whose type is known to be a `Set`, however it is reached — declared directly or through an alias or `nominal`, a field, a `List` element, a `Map` value, `.get`, or a call that answers a Set such as `s.add(x)`.

> `Cannot read through an index into "<T>": a Set has members, not places — use .has`

The message names the receiver's type as the program writes it, as E0602's do: a slot declared `Tags`, on `type Tags = Set(Text)`, is `"Tags"`. It is reported at the index's key, so in `sets[0][1]` it points at the `1` of the step into the Set.

An index names a place — an entry of a `Map`, a position of a `List` ([Language §1.6.3](./language.md#_1-6-3-lvalue-semantics)) — and a Set has membership and no places, so `tags[x]` has no value to answer. It is the step [E0602](#e0602-unassignable-member) refuses on the left of `:=`, taken by a read. What a Set says about a value is whether it holds it, and `tags.has(x)` is the read that asks. A read through an index into any other receiver with no places is [E0238](#e0238-unindexable-read), except a record or a `File` read through a `Text` literal key (the field it names, or [E0108](#e0108-undef-member) where it names none) and a record read through a computed `Text` key (a value of no type).

The read has no type, so the one mistake is reported once: a position that expects a type — `n := tags[x]`, `if tags[x] then …`, a `fn` body against its `->` — and a step after it, such as `tags[x].foo`, add nothing beside it. A `bind=` target shows the value at the target before it writes one, so `input(bind=tags[x])` and `check(bind=tags[x])` are this code too. So is the field of an `error` tile: `error(field=tags[x])` is read as a value first, and the step is E0232 rather than [E0230](#e0230-error-field-not-path). A receiver whose type cannot be decided — such as `r[k]`, a record read by a computed key — is not reported.

**Fix**: Ask for membership — `tags.has(x)` is a `Bool`. A `check` shows it with `value=tags.has(x)`, and a reducer on its click writes `tags := tags.toggle(x)` ([Standard Library §2.2.2](./stdlib.md#_2-2-2-set-t)). For a value stored under a key, declare a `Map(K, V)` instead. In `error(field=…)`, name the Set slot itself, `error(field=tags)`, for the failure of the Set.

### E0238 `unindexable-read`

An index is read from a receiver whose type is known and is neither a `Map`, a `List`, a `Set` nor a record: a scalar (`Int`, `Float`, `Text`, `Bool`, …), a `File` through anything but a `Text` literal key, an `Option`, a `Result`, a `Tuple` or a union, however it is reached — declared directly or through an alias or `nominal`, a field, a `List` element, a `Map` value or `.get`.

> `Cannot read through an index into "<T>": an index names a place only in a Map or a List`

Or it is read from a record with a key that is no `Text`, such as `cfg[0]`, `cfg[true]` or `cfg[n]` on an `Int` `n`:

> `Cannot read through an index into "<T>": a key names a field of a record by its Text, but this key is <K>`

The message names the receiver's type as the program writes it, as E0602's and E0232's do: a slot declared `Count`, on `type Count = Int`, is `"Count"`. `<K>` is the key's type, as the program writes it. The error is reported at the index's key, so in `xs[0][1]` on a `List(Int)` it points at the `1` of the step into the `Int`.

An index names a place — an entry of a `Map`, a position of a `List` ([Language §1.6.3](./language.md#_1-6-3-lvalue-semantics)) — and none of these has one, so `n[0]` has no value to answer. It is the step [E0602](#e0602-unassignable-member) refuses on the left of `:=`, taken by a read, as E0232 is for a Set. Without this check the read passed `check` with no type. On a scalar, an `Option`, a `Result` or a union it panicked when it ran, with a message about a Map the program never had: `text(word[0])` on a `Text` stopped the render with `Key 0 is not in the Map`. On a `Tuple` it ran, without a type: a Tuple is a `List` at run time, so `p[0]` read its first member. It is refused now too. A record or a `File` read through a `Text` literal key is the field the key names, and [E0108](#e0108-undef-member) where it names none; a record read through a computed `Text` key is a value of no type ([Language §1.6.3](./language.md#_1-6-3-lvalue-semantics)).

The read has no type, so the one mistake is reported once: a position that expects a type — `t := n[0]`, `if o[0] then …`, the operand of `+` in `(n[0] + 1).show`, a `fn` body against its `->` — and a step after it, such as `n[0].foo`, add nothing beside it. A `bind=` target shows the value at the target before it writes one, so `input(bind=n[0])` is this code rather than E0602. So is the field of an `error` tile: `error(field=pair[0])` on a `Tuple` is read as a value first, and the step is E0238 rather than [E0230](#e0230-error-field-not-path). A receiver whose type cannot be decided — a type name that resolves to nothing, which is [E0117](#e0117-undef-type) where it is written, or `r[k]`, a record read by a computed key — is not reported, and neither is a record read through a key whose type cannot be decided. Such a read still runs, and an index into a value that holds nothing at the key panics with a message that shows the value it reached: `Index 0 reaches no List or Map, but "abc"` for a value that is not an object, such as a `Text`, and `Key "zz" is not in {"a":1}` for an object. A `Map`, a record and a variant are all objects at run time, so a `Map` with no entry at the key gets this message too ([Lifecycle §7.2.2](./lifecycle.md#_7-2-2-unexpected-errors-panic)). A `Tuple` is read as a `List` is.

**Fix**: Read the receiver another way, by what answers what the index was meant to: the payload of an `Option` / `Result` through its members `.get-or(d)` or `.map(…)`, or through a `match`; part of a `Text` through the members `.slice(start, end)` or `.split(sep)`; a field of a record or a `File` through a field step (`cfg.label`, `f.name`); and the members of a `Tuple` or the payload of a variant through a `match` that takes it apart (`match p with | (a, b) -> …`). For a value stored under a key, declare a `Map(K, V)`; for one stored at a position, a `List(T)`.

### E0233 `policy-key-type`

A `policy=latest-per-key(<key>)` key has a type whose values the key does not tell apart by `==` ([Language §1.5.2](./language.md#_1-5-2-semantics)).

> `A latest-per-key key of type <T> is not keyed by its value: it is a Float, and NaN is one key though NaN == NaN is false (see docs/spec/language.md)`
>
> `A latest-per-key key of type <T> is not keyed by its value: it holds a Float, and inside it NaN, Infinity and -Infinity are one key (see docs/spec/language.md)`
>
> `A latest-per-key key of type <T> is not keyed by its value: it holds a File, and two Files with the same name, size and type are one key, while == holds only of a File and itself (see docs/spec/language.md)`
>

> `A latest-per-key key of type <T> is not keyed by its value: it is a Decoder, and a key keeps none of the check a Decoder.Json(T) runs (see docs/spec/language.md)`

The dispatcher runs each request under its key and aborts an in-flight request when another starts under the same one ([HTTP §6.4](./http.md#_6-4-cancellation)). The key is written the way a Map key is stored ([Stdlib §2.2.2](./stdlib.md#_2-2-2-set-t)), which makes two keys one key exactly when they are `==` but for two types — and, whatever its declared type, not for a non-finite number. A key that is one key for two values `==` calls different aborts a request for no reason the program can see:

- a `Float`: `NaN` is one key, yet `NaN == NaN` is `false`; and inside a record, a tuple, a `List`, a `Map`'s value or a variant, `NaN`, `Infinity` and `-Infinity` are all one key
- a `File`: two Files with the same name, size and type are one key, while `==` holds only of a File and itself

A `Decoder`, which has no `==`, and whose key keeps none of the check a `Decoder.Json(T)` is, is reported too.

The message says `it is` when the key's type is one of them, and `it holds` when it holds one in a record field, a variant payload, a container element or a `Map`'s value, through any alias, generic or `nominal`: `type Spot = {lat: Float, lng: Float}` keyed by `$1` is reported, and so are a `List(Float)` and a `Box(Box(Float))` for a `type Box(A) = {v: A}`. A `Map`'s own keys and a `Set`'s members are stored the same way, so `==` on two of them agrees with their key, and neither a `Map(Float, Text)` nor a `Set(Float)` is reported. A key is typed as any expression is, so `Pt($1.lat)` with `type Pt = Pt(Float) | Origin` is a `Pt` that holds a Float, and `$1.lat.abs` a Float, and both are reported ([Language §1.3.1](./language.md#_1-3-1-syntax), [Stdlib §2.2.7](./stdlib.md#_2-2-7-int-float)). A variant whose tag two or more unions declare is a value of the union of that variant alone, so `Hit($1.lat)` beside `type Mark = Hit(Float) | Miss` and `type Shot = Hit(Float) | Wide` is a `Hit(Float)` that holds a Float, and is reported too. A key whose type the checker cannot decide, such as the result of a `fold` from `{}`, is not reported, and neither is an `Int`, though one can hold a non-finite number (`n % 0`, an overflowing `*`, a `.round` of a non-finite Float) and is then keyed as a Float is.

**Fix**: Key on a value of another type — a field of the input that identifies the request (`latest-per-key($1.id)`), a Float's `.show`, a File's `{name: $1.name, size: $1.size}`, or a record of such fields (`latest-per-key({user: $1.user, page: $1.page})`).

### E0235 `null-value`

`null` is written where an expression goes. It is a reserved word ([Language §1.2.2](./language.md#_1-2-2-reserved-words)) and no value: Kumiki has no null ([§1.9.1](./language.md#_1-9-1-prohibitions)). A value that may be absent is an `Option(T)`, and `None` is its absence.

> `` `null` is not a value — Kumiki has no null. Where a value may be absent, declare Option(T) and write None for no value, Some(x) for one ``

The parser reads `null` wherever an expression goes, so that the checker can report it there with the fix: a slot's initial value, a field of a record literal, an item of a list, a Map key or value, an argument, an operand (`x == null`), a branch, a reducer write, a test's `given` or `expect`. The report is at the `null`, and it is the only one about it: the expression has no type, so the position it lands in reports no mismatch of its own. An expression around it that is a mismatch on its own still prints that missing type as `?`: `{"a": null}` against a record type is E0201 `Expected {a: Option(Int)} but got Map(Text, ?)`. `{null: 1}` is a Map ([Language §1.9](./language.md#_1-9-expression-language)), so this is reported at its key.

Two places are not this code. Where a record field name goes — `{null = 1}`, `{a, null}`, `{a: 1, null: 2}` — `null` is a parse error at the `null`, as `true` is there. As a positional argument of a builtin that is not a value builtin (`column(null)`), it is [E0128](#e0128-value-as-child), which checks nothing inside the value.

**Fix**: Declare the type `Option(T)` and write `None` where there is no value and `Some(x)` where there is one — `slot picked : Option(TodoId) = None`. Ask whether there is one with `.is-none` / `.is-some`, `.get-or(d)` or a `match`, not with `== null`.

### E0236 `tile-as-content`

A tile is written as a value builtin's content. A value builtin shows a value as its content ([Language §1.7.1](./language.md#_1-7-1-syntax)) — read from the first positional argument on `text`, `heading`, `markdown` and `code`, from it or `text=` on `link`, `label` and `editable`, from `src=` on `image` and from `name=` on `icon`, each of those named arguments also written as the `{…}` entry of its name, which is the one read when a call writes both ([E0129](#e0129-unrendered-arg)) — so a tile written there is never rendered: `text(when(c, column(…)))` shows nothing. The mirror, a value where a tile belongs, is [E0128](#e0128-value-as-child). A `when` / `for` as a user tile's input or another named argument is [E0201](#e0201-type-mismatch), save the exceptions listed there.

> ``A tile is not a value: <builtin> shows a value as its content, so this tile is never rendered. Write the tile as a child of a container — `column(when(c, …))` — or show a value — `<content>` ``

`<content>` is the builtin with a value where it reads its content: `text(x.show)`, `image(src=x.show)` / `label(text=x.show)` where the content is written as a named argument, or `link {text: x.show}` where it is written in the `{…}` block.

A tile there is one of:

- a `when` or a `for`, which only a `tile-expr` has;
- a call of a builtin (`text(column(…))`) or of a tile the program defines (`text(Card({label: "a"}))`, `text(lower())`), or the name of a tile the program defines (`text(Header)`);
- a tile in an arm of a value `if` / `match` — `text(if c then Header else "b")` — which is what the content is when that arm is taken. Each tile arm is reported;
- a tile as the body of a `let … in` — `text(let x = 1 in Header)` — which is what the content is.

Only the content itself is looked into, through the arms of a value `if` / `match` and the body of a `let … in`. A tile deeper in an expression (`text(Header + "!")`) is checked as part of that expression.

The content is read as an expression, so a name is first the value it names, even where a tile has that name: a slot, a `let` or loop variable, a `match` binding and a `fn` (`heading(label(x))` with a `fn label`) are values, and so is a capitalised name that a union has as a tag, the standard library's included (`HttpBody`'s `Empty`). A call is a value only where a `fn` has the callee's name: with `slot code`, `text(code("x"))` is still the builtin's call. A builtin's name written without its call (`text(code)`) calls nothing, and is the undefined name it is ([E0103](#e0103-undef-ref-undef-slot)). So is a loop variable of a tile's name read after its loop (`column(for lower in xs text("a"), text(lower))`), whose E0103 says the loop ended. A value `if` / `match` whose arms are values (`text(match m with | A -> "a" | B -> "b")`) is a value.

Each tile is reported where it is written, and nothing else in the content is checked — the tile's own arguments, an `if`'s condition, its other arm: the content is moved whole, into a container or out for a value, and a diagnostic in it shows once it is.

**Fix**: Write the tile as a child of a container — `column(when(c, column(…)))`, `column(Header)`, `column(if c then Header else text("b"))` — or show a value with the builtin — `text(x.show)`.

### E0237 `tile-depth`

A tile's tree nests deeper than 256 levels once the user tiles in it are inlined ([§1.2.3](./language.md#_1-2-3-design-decisions)). Code generation inlines every call to a user tile, so tiles that call each other add their depths up, and the parser — which sees one definition at a time — bounds none of the sum. A chain of definitions each calling the next, none of them deep, reaches a module the JavaScript engine cannot load (V8 runs out of stack parsing it) and, longer still, overflows code generation itself. The bound is the parser's own, held to the tree the module is built from.

> `Tile "<root>" nests <depth> levels deep once the tiles in it are inlined, past the limit of 256; it goes over where "<from>" expands into "<to>"`
>
> `The expected tree of tile-test "<test>" nests <depth> levels deep once the tiles in it are inlined, past the limit of 256; it goes over where <from> expands into "<to>"`

The levels are counted as [§1.2.3](./language.md#_1-2-3-design-decisions) describes. A tile's own body counts as the parser counts it against the limit on one definition, the expressions in it included. A user tile's body hangs below its call, one level further down for each wrapper code generation puts around it: one when the call passes an argument, and one when the call is keyed — by a `{key: …}` it writes, or by the `for` that renders it, through any `when` / `if` / `match` between them. Each child on the way down that is keyed by its place in its container ([§10.3.10](./runtime.md#_10-3-10-stable-tile-identity)) is one more. An `error-boundary` is one more level, with the fallback's body beneath it beside the tile's own. A chain `tile T0 = column(T1)`, `tile T1 = column(T2)`, … is two levels a link and `text("leaf")` at its end is three, so 127 links fit and the 128th is over. A chain of keyed calls that pass an argument (`tile T0 = T1(0) {key: "k"}`, …) is three levels a link, and one a `for` renders, passing an argument (`tile T0 = for x in xs T1(x)`, …), is four. A tile written where code generation renders nothing — a value position, or the positional argument of a builtin that renders none, as [E0005](#e0005-tile-cycle) describes — is not in the tree and adds no level.

Reported once for each tile that no tile with a depth expands into — a route target, or a tile nothing names — since making that tree shallower makes every tree inside it shallower too. A tile that reaches a loop has no depth and is left to [E0005](#e0005-tile-cycle); a deep tree below it is reported on its own. A `tile-test`'s expected tree is inlined the same way where the test is compiled, so it is held to the same bound and reported for the test (the second message), unless a tile it expands into reaches a loop or is over on its own, which that tile's own report covers. The position is where the tree goes past the limit: following its deepest path down from `<root>` (or from the expected tree), the call (or `error-boundary` clause) in `<from>` whose target's body reaches beyond level 256. In the second message `<from>` is `the expected tree` itself, or `"<tile>"` for a tile inlined into it.

**Fix**: Make the tree shallower. Repetition that a chain of definitions spells out one level at a time belongs in a `for` over a collection, and alternatives in `when` / `match`, each of which costs the same few levels however many items or arms it renders. Moving part of the tree into another tile does not help: it is inlined back where it is called.

### W0213 `handler-on-inert-tile` (warning)

A handler prop is written on a tile whose renderer never reads it — `row(text("card"), onClick=open)`, `card(...) {onChange: r}` — or on one whose element its event never reaches (`check(onFocus=r)`, below). Only the tiles that own the matching DOM event wire these: `onClick` on `button` / `check` / `radio` / `switch`, `onChange` on the input tiles, `onInput` on the input tiles and `editable`, `onSubmit` on `form`, `onClose` on the overlay tiles. Everything else drops the handler with no trace, so the reducer is dead code.

> `"<handler>" on <tile>() is dropped — <tile> does not fire it. Put it on <tiles>, or subscribe with a reducer's on=ui.<event>(<Tile>)`

Where the tile's element does fire the handler's event and its renderer never calls the handler, the reason is the clause [W0212](#w0212-ui-event-tile-mismatch-warning) gives for that kind, read from the same record: every tile the `onClick` list above leaves out, since every element fires `click`, and `slider`, `check`, `radio`, `switch` and `select` under `onInput`:

> `"onClick" on link() is dropped — a link fires "click", and its renderer listens for it only to navigate, never calling onClick. Put it on button / check / radio / switch, or subscribe with a reducer's on=ui.<event>(<Tile>)`
>
> `"onClick" on row() is dropped — a row fires "click", and its renderer never calls onClick. Put it on button / check / radio / switch, or subscribe with a reducer's on=ui.<event>(<Tile>)`

`onFocus` and `onBlur` are attached to whatever element the tile renders, and for a `check`, `radio`, `switch` or `details` that element wraps the one that takes focus: the `<label>` around a control's `<input>`, the `<details>` around its `<summary>`. Neither event bubbles to the wrapper, so the handler never runs. The reason is the clause W0212 gives for `ui.focus` / `ui.blur` on the same kind, read from the same record (see the note on `key` / `focus` / `blur` there), and the tiles named are the ones its `focus` and `blur` rows list. A subscription on the same tile is W0212, so the one it offers is on a tile that takes focus itself:

> `"onFocus" on check() is dropped — the runtime listens for "focus" on a check's <label>, and the "focus" its <input> fires does not bubble to the <label>. Put it on button / editable / input / link / scroll / select / slider / textarea / video, or subscribe with a reducer's on=ui.focus(<Tile>) on a tile that takes focus itself`
>
> `"onBlur" on details() is dropped — the runtime listens for "blur" on a details's <details>, and the "blur" its <summary> fires does not bubble to the <details>. Put it on button / editable / input / link / scroll / select / slider / textarea / video, or subscribe with a reducer's on=ui.blur(<Tile>) on a tile that takes focus itself`

Any other tile that takes no focus drops `onFocus` and `onBlur` too. A control inside a container does take focus, but neither event bubbles out to the container, so `box(Field, onFocus=r)` never runs `r`. A `route-outlet` is a container here: the tile its route names renders inside the outlet's own element.

> `"onFocus" on box() is dropped — a box takes no focus, and the "focus" of a tile inside it does not bubble to it. Put it on button / editable / input / link / scroll / select / slider / textarea / video, or subscribe with a reducer's on=ui.focus(<Tile>) on a tile that takes focus itself`
>
> `"onBlur" on text() is dropped — a text takes no focus. Put it on button / editable / input / link / scroll / select / slider / textarea / video, or subscribe with a reducer's on=ui.blur(<Tile>) on a tile that takes focus itself`

`keydown` does bubble, so `onKeyDown` runs on any tile with something in it that takes focus, at any depth: a control, a `check`, a `details`, a `scroll`. It is reported on a tile that renders nothing that does:

> `"onKeyDown" on <tile>() is dropped — <tile> renders nothing that takes focus, so no key is pressed in it (observed in it: <kinds>). Put it on button / check / editable / input / link / radio / select / slider / switch / textarea / video, or subscribe with a reducer's on=ui.key(<Tile>) on a tile that takes focus itself`

A **user tile** is asked the same question, and answered in a second form. A handler written on one is merged onto the node that tile renders ([§1.7.3](./language.md#_1-7-3-event-handler-props)), so what fires is decided by what it renders — `Inner(onClick=open)` over `tile Inner = box(text("clickme"))` renders, wires nothing, and is the failure this warning exists to name. Nothing else can: this warning is non-fatal, so `check` still exits 0 (`ok (1 warning)`) and `build` still emits, and `smoke` sees a tile that renders fine with nothing to click.

> `"<handler>" on <tile>() is dropped — <tile> renders nothing that fires it (observed in body: <kinds>). Put it on <tiles>, or subscribe with a reducer's on=ui.<event>(<Tile>)`

Where kinds in its body fire the event and their renderers never call the handler, it gives W0212's clauses for them instead, joined with `; `. For `Inner(onClick=open)` over `tile Inner = box(text("clickme"))`:

> `"onClick" on Inner() is dropped — Inner renders nothing that calls it: a box / text fires "click", and its renderer never calls onClick (observed in body: box, text). Put it on button / check / radio / switch, or subscribe with a reducer's on=ui.<event>(<Tile>)`

Under `onFocus` / `onBlur`, where no kind at its root takes focus itself, it gives the clauses above for them, in a third form:

> `"<handler>" on <tile>() is dropped — <tile> renders nothing at its root where "<event>" reaches it: <clauses> (observed at its root: <kinds>). Put it on <tiles>, or subscribe with a reducer's on=ui.<event>(<Tile>) on a tile that takes focus itself`

For `Inner(onFocus=r)` over `tile Inner = check(value=done)`:

> `"onFocus" on Inner() is dropped — Inner renders nothing at its root where "focus" reaches it: the runtime listens for "focus" on a check's <label>, and the "focus" its <input> fires does not bubble to the <label> (observed at its root: check). Put it on button / editable / input / link / scroll / select / slider / textarea / video, or subscribe with a reducer's on=ui.focus(<Tile>) on a tile that takes focus itself`

The kinds come from walking the tile's render tree, the same walk [W0212](#w0212-ui-event-tile-mismatch-warning) uses, except that it does not enter the `error-boundary` fallback of a tile called inside the body: that fallback is rendered without the handlers written at the call site. Only a tree with no kind whose renderer calls the handler is reported. That is deliberately less than the whole truth: the prop lands on the tile's **root** node, so `tile Card = box(button(...))` drops the handler too and is *not* reported, because the check asks whether any kind in the tree calls the handler, at its root or below it. `onFocus` / `onBlur` are asked of the root alone. The runtime attaches them to the root element, and `focus` and `blur` do not bubble to it from anything inside, so the kinds below the root cannot run them. A tile is reported when no kind at its root takes focus itself: `tile Faq = details(summary="Q", text("a"))` is reported for `Faq(onFocus=r)`, and so is `tile Row = row(input(bind=name))` for `Row(onFocus=r)`. `onKeyDown` is asked of everything the tile renders, the fallbacks of the tiles in it included, since a key pressed in any of it bubbles to the root. Everything it does report is a certain drop.

When the walk finds no kind at all, nothing is reported — the tile's own root is a name that resolves to neither a builtin nor a declared tile (`tile Inner = Nope()`, or a cycle `tile Inner = Inner()`), so the walk learned nothing and W0212 declines the same empty answer. Those shapes have their own codes ([E0005](#e0005-tile-cycle), [E0105](#e0105-undef-tile)). Nothing is reported either where such a name is one branch of the root (`tile Inner = if open then box(Field) else Nope()`), since what the handler lands on there is unknown, or, for `onKeyDown`, where it is anywhere in what the tile renders (`box(Nope(), onKeyDown=r)`), a fallback included, since the key may be pressed in it. An unresolvable name *nested* inside a resolvable body (`tile Inner = box(Nope())`) is a different case for every other handler: the kinds around it are a true answer about the root, so W0213 stands beside the code that names the unresolvable part.

`onMouseEnter` is not reported, since every element fires it. What takes focus is read from the kind, as no prop of a tile makes its element focusable. Two kinds never drop `onKeyDown`. A `route-outlet` shows the tile its route names, which may take focus. A `scroll` is in the tab order where its content overflows and holds nothing that takes focus, so it is not reported for `onFocus` or `onBlur` either. A container that a stylesheet of the page's own makes scroll can be in it too, and is reported all the same: write that container as a `scroll`.

[W0212](#w0212-ui-event-tile-mismatch-warning) is the same silent drop reached from the other side — a `ui.<ev>(Tile)` subscription whose target hands `<ev>` to no reducer. It cannot catch this one: a container passes it as soon as any descendant is clickable, which every card-with-a-button layout is.

**Fix**: Move the handler onto the tile that fires the event, or wrap the content in a `button` — on a user tile, either at the call site or inside the tile itself, so its root is the tile that fires. To react to a click anywhere in a region, subscribe a reducer with `on=ui.click(<the clickable child>)`. A `check`, `radio`, `switch` or `details` delivers `focus` and `blur` in neither form — `ui.focus(<Tile>)` on one is W0212 — so a reducer that has to run on focus belongs on a tile that takes focus itself.

### W0214 `fmt-placeholder-argument-mismatch` (warning)

A call to the built-in `fmt`, in a program that declares no `fn fmt` ([Language §1.8.5](./language.md#_1-8-5-calling-from-tile-reducer)), whose **literal** template and argument list disagree — a `{n}` with no argument at that index, an argument no placeholder names, or both at once. Neither is a runtime error ([Standard Library §2.4.5](./stdlib.md#_2-4-5-string-formatting)): a placeholder the arguments do not reach is rendered as written, and an argument no placeholder names is dropped.

> `fmt template and arguments disagree: {1} has no argument`
>
> `fmt template and arguments disagree: argument 3 is named by no placeholder`
>
> `fmt template and arguments disagree: {2} has no argument; argument 2 is named by no placeholder`

The second form is why this warning exists. `fmt("Hello {0}", name, count)` renders exactly what the correct call renders, so the dropped `count` leaves nothing behind in the output, in the state, or in the DOM — no tier can tell it from a program that never passed it. The first form does leave a trace (`"Hello {1}"` on screen), and is reported here so both halves of one mistake arrive together rather than as one warning and one bug report.

Arguments are numbered as the call writes them, so the template is argument 1 and `{0}` is argument 2.

Only a literal template is checked. `fmt(tpl, x)` over a slot or a field has no placeholder set at compile time, and the shape of whatever literal initialised that slot is not the shape the call will see. Arity itself — that a `fmt` has a template at all — is [E0213](#e0213-call-arity-mismatch), which is fatal and reported instead of this.

**Fix**: Add the missing argument, or the missing placeholder, or delete the argument that is not wanted. Where the extra value belongs elsewhere in the sentence, `+` concatenates it without a placeholder.

### W0216 `selection-beside-bind` (warning)

The prop a control reads for its selection when it is unbound — `value` on a `check`, `switch` or `slider`, `selected` on a `radio` — is written beside a `bind`. Either spelling counts on every one of these controls, for the `bind` as for the prop: a named argument or an entry in the props block. A call that writes the prop in both spellings is warned at each.

> `"<arg>" on <tile>() is not read beside bind= — the bound value decides whether it is <ticked|chosen>. Remove it (see docs/spec/forms.md)`
>
> `"value" on slider() is not read beside bind= — the bound value is what it shows. Remove it (see docs/spec/forms.md)`

With a `bind=`, the bound value alone decides whether a box is ticked or a radio chosen ([Forms §5.1.1](./forms.md#_5-1-1-elements-that-support-bind)), so the other argument is a second answer to the same question and is not read. Like the argument [W0214](#w0214-fmt-placeholder-argument-mismatch-warning) reports, it leaves nothing behind — the control shows what the bind says, whatever the argument said — so no tier can tell it from a program that never passed it. A radio's own `value=` is not this argument: it is what the radio writes when chosen, and is read. A slider's `value=` is: it is the one-way value an unbound slider shows ([Forms §5.3](./forms.md#_5-3-common-props-for-input-elements)), and a bound slider shows the bound value instead.

**Fix**: Remove the argument. To tick the box or place the thumb from an expression rather than from a slot it writes, drop the `bind=` instead and keep `value=` with an `onClick` / `onChange` reducer.

### W0217 `name-beside-group` (warning)

A `radio` writes both `group` and `name`, as arguments or in its props block.

> `"name" on radio() is not read beside group= — group= names the set the radio is in. Remove one (see docs/spec/forms.md)`

`name` spells a radio's `group`, because the group is the `name` attribute of its `<input>` ([Forms §5.5.2](./forms.md#_5-5-2-radio)). With both, `group` is the one read, so `name` is a second answer to which set the radio is in, and like the argument [W0216](#w0216-selection-beside-bind-warning) reports, it leaves nothing behind.

**Fix**: Remove one of them. `group` is the spelling this spec uses.

### W0218 `shadowed-sub-route` (warning)

A `sub-routes` key matches only paths that an entry of `app.routes` takes ahead of the key's parent ([Routing §3.6.3](./routing.md#_3-6-3-matching-rules)), so the router never reaches it.

> `Sub-route "<key>" in tile "<name>" is never matched: every path it matches is matched by "<sibling>" in app.routes, which ranks ahead of its parent "<parent>", so the router renders that route there, without the parent`
>
> `… which ranks ahead of its parents "<parent>", "<parent>", so …`
>
> `… so the router follows that redirect there instead`
>
> `…. Reducer "<reducer>" subscribes to it and never runs`
>
> `…. Reducers "<reducer>", "<reducer>" subscribe to it and never run`

The router consults a tile's `sub-routes` map only for a path whose owner under the match order ([Routing §3.1.2](./routing.md#_3-1-2-match-order)) is a route that targets that tile. When another entry of `app.routes` ranks ahead of every such parent and matches every path the key can render at, it owns each of those paths, and the child never renders: the sibling renders its own target without the parent, or, when it is a `->>` redirect, sends the path elsewhere. `"/settings/:section"` beside `"/settings/*"` does that to the layout's `"/settings/account"`, and a static sibling written at the key's own path is the plainest case. The report is at the key, once per key. It names the entry that takes the key's paths, the first in match order when several do, and the parent. A tile that two routes target names both, and is reported only when one entry ranks ahead of both. A `->>` key is reported the same way, since it never applies.

The paths a key can render at are the ones it matches, and, for a `->` key at its parent's bare path (`"/settings"` under `"/settings/*"`, `"/"` under `"/*"`), every path of that parent: the router renders that key, the parent's default child, wherever no other sub-route matches ([Routing §3.6.3](./routing.md#_3-6-3-matching-rules)), and fires its route events there. So a default child is reported only when the sibling takes every path of the parent itself. `"/" -> Home` beside `"/*" -> Shell` takes the path `/`, but Shell's `"/"` child still renders at `/nowhere`, and nothing is reported. `"/:a/*" -> Other` declared before `"/:b/*" -> Layout` ties with the parent and takes every path of it, so the layout's `"/:b"` is reported. A `->>` key at the bare path is no default child, since the router takes the default from the entries that render a tile, so it is read by the paths it matches alone.

The ranking is the router's: segment by segment, a static segment before a parameter and a parameter before a wildcard, and definition order between patterns that tie. "Every path" is read the way the router matches a path: a parameter matches any one segment, a `*` matches the rest of the path, even when nothing is left. Check reads two static segments as one only when they are spelled alike, so a pair the URL parser writes alike is not reported. A key that some path still reaches through the parent is not reported, however many of its paths a sibling takes: `"/settings/*"` in the same map matches `/settings` and `/settings/a/b`, which `"/settings/:section"` does not. The `/404` entry takes no path, since it is never matched, and a key written at `/404` matches none: it is reported as [E0001](#e0001-404-is-redirect-404-in-sub-routes-404-spelling-no-route) alone. A `->>` sibling owns the paths it matches even where its chain comes back to a path it left, which the runtime stops without applying any of it, so the parent takes the path after all: the table is broken already, and the warning names the redirect all the same.

The report covers the key's route events. A `route.enter` / `route.leave` / `route.error` on the key never fires through this entry, and the message names each reducer that subscribes to it, unless another entry declares the same key: a top-level route at that path, or a key of another tile's map, may still fire them. [E0228](#e0228-undef-route-pattern) does not report those reducers again, because their pattern is a declared key.

Like every warning it fails neither `check` nor the build. The program runs, since the router follows its order whatever the table says; the warning names the part of the table that never takes part.

**Fix**: Remove the key, or put what it renders where the router reaches it: at a path the sibling does not match, or in the sibling's own target. If the sibling is the mistake, narrow it or remove it. A default child is reported only when no path reaches its parent, so removing it changes no page.

### W0219 `unreachable-nested-arm` (warning)

A `match` that ends an arm of another `match` takes an arm that its own arms above already cover ([Language §1.9](./language.md#_1-9-expression-language)). Nothing closes the inner `match` off before the outer one's next arm, so it takes every arm written after it, the ones laid out for the outer `match` included. An arm written after its arms already match every value can never run. In

```kumiki invalid
fn f(x: Color, y: Size) -> Int = match x with | Red -> match y with | Small -> 1 | Large -> 2 | _ -> 3
```

`| _ -> 3` is the third arm of `match y`, after `Small` and `Large` have matched every `Size`, and `match x` has no arm for `Green` or `Blue`. Written as statements, the same arms build, and a click meant to run `n := 3` runs no arm.

> ``The arm `<pattern>` can never be reached: it belongs to the match at <line>:<col>, whose arms above it already match every value. That match ends an arm of the match at <line>:<col>, so it takes every arm written after it. To give this arm to the match at <line>:<col>, <fix>``

`<fix>` is how the inner `match` is closed off in its form:

- a value: ``put the inner match in parentheses: `(match … with …)` ``
- a statement: ``put the arm's statements in braces, ending with the inner match: `-> { … match … with … }` ``. Braces open a block only at the start of an arm's body, so they go around all of the arm's statements, not the inner `match` alone.
- a tile, which has no parentheses: `move the inner match into a tile of its own and name that tile in the arm`

It is a warning, because the program runs as it is parsed: a statement or tile `match` may leave values out ([Language §1.9](./language.md#_1-9-expression-language)), so a statement or tile `match` with such an arm passes `check` and the app builds. W0219 is reported at the first arm the inner `match` can never reach, written as its pattern, once for each inner `match`. The arm is judged once every arm's pattern fits the scrutinee, as for E0227: an outer-meant variant the inner scrutinee has no variant for, such as `| Green -> …` under a `Size` scrutinee, is [E0209](#e0209-pat-unknown-variant) instead, and W0219 does not run on that `match`. Where `match`es end arms one inside another, the message names the `match` whose arm the inner one ends, the next one out, not the outermost. A value `match` that the inner one leaves without an arm for some of its values is still [E0227](#e0227-non-exhaustive-match), and so does not build; a statement or tile `match` is [W0232](#w0232-partial-match-warning) as well. The layout is not read: the arm is reported whether it is written on the inner `match`'s line or indented under the outer one. A `match` closed off in parentheses or braces, and a `match` that ends no other `match`'s arm, are not reported here, whatever arms they hold.

**Fix**: Close the inner `match` off as the message says, so that the arm is the outer `match`'s, or delete the arm if it was meant for the inner one.

### W0232 `partial-match` (warning)

A `match` statement in a reducer body, or a `match` in tile position, has no arm for some value of its scrutinee's type ([Language §1.9](./language.md#_1-9-expression-language)).

> ``This match on "<T>" has no arm for <values>[, among others], and runs nothing for it. Add the missing arms, or end with `_ -> ()` to do nothing on purpose[. The match that ends this match's last arm takes every arm written after it: <fix>, for an arm after it to be this match's]``
>
> ``This match on "<T>" has no arm for <values>[, among others], and shows nothing for it. Add the missing arms, or end with `_ -> ()` to show nothing on purpose[. …]``

```kumiki snippet
type State = Idle | Busy | Failed(Text)
slot s : State = Failed("offline")

tile Home = match s with
  | Idle -> text("idle")
  | Busy -> text("busy")
```

The page is empty while `s` is `Failed`, and says nothing of it: the state a union is declared to keep in view is the one nobody sees. A variant added to a union is reported at each `match` that has no arm for it, so the warnings are the list of places to change.

The values are judged and written as for [E0227](#e0227-non-exhaustive-match), up to eight of them, and nothing is reported where the scrutinee's type cannot be decided or an arm does not fit it. `<fix>` is how the inner `match` is closed off, as in [W0219](#w0219-unreachable-nested-arm-warning). The diagnostic carries the patterns as `missingArms`, unless there are more than the message names.

It is a warning, because the program runs: a statement `match` runs nothing for a value left out, and a tile `match` renders an empty `text`.

**Fix**: Add an arm for each value the message lists. Where there is nothing to do or to show for some, say so with `()`: `| Busy -> ()` for one of them, or `| _ -> ()` at the end for the rest, which then also takes a variant added later. `kumiki fix app.kumiki W0232` writes the missing arms with `()`, to be filled in.

### W0220 `unproven-type-match` (warning)

A value lands where a type is declared, the comparison of the two types found no mismatch, and it stopped before its end, so there may be one past the point it reached. It happens only between two different types of which one applies a generic that nests its parameter deeper at every level: each level is a pair of types not met before, and the comparison counts a bounded number of them ([Language §1.3.6](./language.md#_1-3-6-invariants)). In

```kumiki
type G(T) = Leaf(T) | Node(G(List(T)))
type H(T) = Leaf(T) | Node(H(List(T)))

fn convert(g: G(Int)) -> H(Int) = g
```

`G(Int)` and `H(Int)` match at every level compared, and there is always another level.

> `Cannot prove that <actual> fits <declared>: they nest their type arguments deeper at every level, and comparing them stopped after 64 levels with no mismatch found`

It is a warning, because nothing was found wrong: the value is taken as fitting, and the program builds. It is reported at the value, wherever an [E0201](#e0201-type-mismatch) or an [E0202](#e0202-emit-arg-type-mismatch) would be, and says which two types to compare by hand. A mismatch met before the bound is that error, as for any other two types. Where no type is declared for branches or list items, they are compared with one another, and one whose comparison with the first stopped is given the first one's type and reported in the same words. So is a scrutinee read as the union that has every arm's tag, and the init of a `fold` read as the type its fragment answers.

**Fix**: declare both places with one generic. Two applications of one generic are compared by their arguments, which always ends. Where the two are meant to differ, check by hand that they agree at every level.

### W0221 `test-verifies-nothing` (warning)

An `episode-test`'s `expect` compares nothing: it is `{}`, or its one key is a `slots-equal` that names no slot. The replay runs, and the test passes whatever slots it ends with and whatever panics or fails in it. Reported at the `expect`.

```kumiki
test replay-checkout =
    episode-test
        load   = "checkout.jsonl"
        mocks  = {}
        expect = {}
```

> `` This test verifies nothing: its `expect` compares no slot and asks for neither `no-panics` nor `no-errors`, so it passes whatever the replayed episodes do — write `slots-equal: from-log`, `no-panics: true` or `no-errors: true` ``

It is a warning, because an empty record is a value `expect` and `slots-equal` take, and such a test can still fail: on a log that holds no episode, or that replay cannot follow ([Testing §8.6](./testing.md#_8-6-episode-replay)). A key written so that it checks nothing, as in `no-panics: false`, is [E0718](#e0718-test-expects-nothing) alone.

**Fix**: Write what the replay should end with. `slots-equal: from-log` holds every slot to what the log recorded.

### W0222 `unread-prop` (warning)

A prop written on a builtin that does not take it, and that no reducer reads off `$el`.

> `"<prop>" is no prop of <tile>(), and no reducer reads $el.<prop> (see docs/spec/stdlib.md)`
>
> `"<prop>" is no prop of <tile>(), and no reducer reads $el.<prop>; did you mean "<near>"? (see docs/spec/stdlib.md)`
>
> `"<prop>" is no prop of <tile>(), and no reducer reads $el.<prop>; it is a prop of <tile> / <tile> (see docs/spec/stdlib.md)`
>
> `"hidden" is no prop of <tile>(), which its "open" shows and hides (see docs/spec/style.md)`
>
> `<tile> is never in the state "<state>", so its style is never used; it is a state of <tile> / <tile> (see docs/spec/style.md)`
>
> `a "<state>" style takes no "<prop>"[; did you mean "<near>"?] (see docs/spec/style.md)`

```kumiki invalid
tile Save = button(text="Save", disable=true) {calss: "muted"}
```

renders an enabled button with no class. Every named argument and every entry of the `{…}` block is a prop, so a misspelt one is still a prop: it is carried to the element, where no renderer asks for it.

A builtin takes the props every tile takes ([Standard Library §2.3.10](./stdlib.md#_2-3-10-common-specification-of-props)), the style shorthands, the sizing props and the state styles ([Style §4.3.1](./style.md#_4-3-1-shorthand-properties)), the handlers ([Language §1.7.3](./language.md#_1-7-3-event-handler-props)), and those its own section of the spec gives it. The message names the builtins that take a prop written on the wrong one (`row(…) {cols: 2}` is a `grid`'s `cols`), and otherwise the nearest name, where one is near.

A prop of any name is also data: a reducer the tile's events reach reads it as `$el.<prop>` ([Language §1.7.3](./language.md#_1-7-3-event-handler-props)). So one that some reducer of the program reads there, as `$el.todoId` or `$el["todoId"]`, is not reported on any tile, and once a reducer reads `$el` whole, as `let props = $el` and `$el.show` do, none is. A reducer whose trigger gives `$event` no type of its own, a `ui.*` one among them, is handed the same element as `$event`, so what it reads there counts too. A prop at a user tile's call site is not reported either: it is merged onto whatever the tile renders. The [style of a state](./style.md#_4-7-state-styles-hover-focus-etc) is no data on `$el`, so neither exempts it: `Card {focus: {shadow: "md"}}` is reported where every root of `Card` is a `box`, which never has the focus. Inside its block, each entry that is no style prop is reported. The warning is at the prop's name.

It is a warning because the program runs as it would without the prop, unless the host puts a renderer of its own in the builtin's place ([Runtime §10.3.12](./runtime.md#_10-3-12-reconcile-diagnostics)) and that one reads it. `check` reads the source alone, so it reports a prop written for such a renderer too, and the warning is then no reason to remove it.

**Fix**: Write the name the builtin takes, move the prop to the builtin that takes it, or remove it. A prop meant as data for a reducer is read there as `$el.<prop>`.

### W0223 `unfilled-path-param` (warning)

A path or a URL has a `{name}` that the `params` beside it does not fill: a `navigate`'s or `navigate-replace`'s `path`, the `path` of an effect of the program's own on `nav.push` or `nav.replace`, a `link`'s `to` ([Routing §3.3.3](./routing.md#_3-3-3-dynamic-path-construction)), or the `url` of an HTTP request ([HTTP §6.1.2](./http.md#_6-1-2-standard-effect)). A request counts whether its effect's `map-request` writes it or an `emit` does. The app goes to the path, or requests the URL, with the braces still in it, which no route and no server is likely to answer.

> `<effect> goes to "<path>" with "{<name>}" left in it: params has no "<name>" (see docs/spec/routing.md)`
>
> `effect "<effect>" goes to "<path>" with "{<name>}" left in it: params has no "<name>" (see docs/spec/routing.md)`
>
> `link leads to "<path>" with "{<name>}" left in it: params has no "<name>" (see docs/spec/routing.md)`
>
> `effect "<effect>" requests "<url>" with "{<name>}" left in it: params has no "<name>" (see docs/spec/http.md)`

```kumiki invalid
emit navigate({path: "/todos/{id}", params: {}})
```

It is reported at the path or URL, once for each name. Both sides are read only where they are written out: a path that is a text literal, beside a `params` that is a literal map with text keys, or left out. A computed path (`"/todos/" + id`), a computed `params` and a map with a computed key are not reported, the same literal-only rule [E0704](#e0704-unknown-icon) applies to icon names.

**Fix**: Add the name to `params`, spelt as the path spells it: `params: {"id": id}`.

### W0233 `unmatched-path` (warning)

A path the program goes to is matched by no route of `app.routes`, so a visitor who goes there sees the `/404` page.

> `No route matches "<path>"[; did you mean "<pattern>"?] (see docs/spec/routing.md)`
>
> `No route matches a path that begins with "<prefix>"[; did you mean "<pattern>"?] (see docs/spec/routing.md)`

```kumiki invalid
tile Home = page(link("Post", to="/psots/1"))
tile Post = page(text("post"))
app A caps=[] routes={"/" -> Home, "/posts/:id" -> Post} init=[]
```

It is reported at a `link`'s `to`, at the `path` of a `navigate` or a `navigate-replace` and of an effect on `nav.push` or `nav.replace`, and at a redirect in `app.routes` or a `sub-routes` map whose target it is. The path is read as far as it is written: a literal, a template, whose `{name}` is any one segment, the text before the first value joined with `+` or put in by `fmt`, and each branch of an `if` or a `match`. A path that is computed from its start is not reported.

Not reported either: a path a `/*` route matches, whatever its `sub-routes`; `/404`; a URL with a scheme or a host; a target relative to the page, such as `#faq`; and a target with `external`, which the browser takes ([Routing §3.3](./routing.md#_3-3-route-transitions)).

**Fix**: Write the path of a declared route, or declare one. For a path the server answers, such as `/manual.pdf`, write `external=true`.

### W0234 `unknown-prop-value` (warning)

A prop that takes one of a few words is written with another text, which does nothing.

> `"<prop>" of <tile> takes no "<text>", but <word> / …[, or a value of CSS <property>][; did you mean "<word>"?] (see docs/spec/stdlib.md)`

```kumiki invalid
tile Home = column(text("a")) {align: "centre"}
```

The props and their words are listed in [Standard Library §2.3.11](./stdlib.md#_2-3-11-prop-types). A text is reported where it is written as the prop, in a branch of an `if` or a `match`, at a breakpoint, in the block of a state, and at the call of a user tile that hands the prop to what it renders. Where that tile may render two that take different words, those of either are taken. An empty text stands for none. A text that is computed (`align: where`) is not reported, and a value that is no `Text` is [E0201](#e0201-type-mismatch).

**Fix**: Write one of the words the message lists.

### W0235 `unknown-breakpoint` (warning)

A prop's value for each breakpoint has a key that is no breakpoint, so the value beside it is never used.

> `"<key>" is no breakpoint, so "<prop>" never has its value: the keys are base / sm / md / lg / xl / …[; did you mean "<key>"?] (see docs/spec/style.md)`

```kumiki invalid
tile Home = grid(text("a"), text("b")) {cols: {base: 1, mdd: 2}}
```

The keys are `base`, the built-in breakpoints, and the `breakpoints` of every theme of the program, whichever it renders with ([Style §4.5](./style.md#_4-5-responsive)). A map that is computed is not reported.

**Fix**: Write one of the keys the message lists, or declare the breakpoint in a theme: `theme Wide = {breakpoints: {wide: "1800px"}}`.

### W0236 `unchecked-answer` (warning)

An effect on `http.get`, `http.post`, `http.put`, `http.patch` or `http.delete` sends a request with no `decode`, and its `out=` declares an answer. The body is parsed as JSON and handed to `.ok` as that type with nothing checked ([HTTP §6.1.4](./http.md#_6-1-4-the-decoder-type)).

> `Effect "<name>" sends a request with no decode, so .ok is handed whatever the server sends as <T>: add decode: Decoder.Json(<T>) to the request (see docs/spec/http.md)`
>
> `Effect "<name>" …: declare decode: Decoder in its in=, and emit it with Decoder.Json(<T>) (see docs/spec/http.md)`

```kumiki invalid
type User = {id: Int, name: Text}
effect load cap=http.get in=Unit out=Result(User, HttpError)
            map-request={url: "/api/user"}
```

For an answer of `{"id": "7", "name": "a"}`, `$u.id + 1` is then the text `"71"` in an `Int`, and nothing says so. With the decoder the effect fails: `decode failed: expected Int at .id`.

It is reported at each request the `map-request` writes without one, and at one that is computed where its type is a record with no `decode`. The second message is for an effect with no `map-request`, whose input is the request. A `T` that is written out as a union needs a name before a decoder can read it, and the message says so. An effect whose answer is `Unit` is not reported.

**Fix**: Write the decoder: `Decoder.Json(T)`, or `Decoder.Text` or `Decoder.Bytes` for a body that is not JSON. `kumiki fix app.kumiki W0236` writes `Decoder.Json(T)`.

### W0237 `unknown-time-token` (warning)

The pattern of `Time.format` has letters that are no token, so they are shown as they are written.

> `"<pattern>" has letters that format has no token for: "<letters>", …. The tokens are yyyy / MM / dd / HH / mm / ss[; write "<token>" for "<letters>", …] (see docs/spec/stdlib.md)`

```kumiki invalid
slot due : Time = now
tile Due = text(due.format("YYYY-MM-DD"))
```

This shows `YYYY-08-DD`. Letters that stand together are read together: all of them are tokens (`yyyyMMdd`), or they are reported. The `T` between `dd` and `HH` is a separator, and letters outside `a`–`z` are not reported (`yyyy年`). A pattern is read where it is the argument of `format`, or a branch of an `if` or a `match` there; a computed one is not reported.

**Fix**: Write the tokens of [Standard Library §2.2.8](./stdlib.md#_2-2-8-time), and words beside the pattern: `"on " + due.format("dd")`. No token gives the name of a month or a day, or a 12-hour clock.

### W0238 `unguarded-get` (warning)

A tile draws the `.get` of a value that may be `None` or `Err`, and nothing around it checks the value. While the value is empty, drawing the page panics ([Lifecycle §7.2.2](./lifecycle.md#_7-2-2-unexpected-errors-panic)).

> `Drawing "<page>" panics while <value> is <None|Err>: "<value>.get" needs a match on <value>, a check of <value>.<is-some|is-ok> around it, or <value>.get-or(…) in its place (see docs/spec/stdlib.md)`
>
> `Drawing "<page>" panics while <value> is Ok: "<value>.get-err" needs a match on <value> or a check of <value>.is-err around it (see docs/spec/stdlib.md)`

```kumiki invalid
slot o : Option(Text) = None
tile Home = text(o.get)
```

`<page>` is the tile a route shows, or one no tile draws. The `.get` may be in that tile, in one it draws, or in a `fn` either calls, and every way from the page to it needs a check. These are checks:

- the `Some` or `Ok` arm of a `match` on the value, and a `_` arm after its `None` or `Err`
- the condition of a `when` or an `if`, and the left of an `&&` or an `||`: `o.is-some`, `!o.is-none`, `o != None`, `r.is-ok`. `m.has(k)` checks `m.get(k)`, and `!xs.is-empty` and `xs.length > 0` check `xs.head` and `xs.last`
- a call of a `fn` whose body is such a condition
- `xs.filter($1.due.is-some)`, for `$1.due` of each element it keeps

A condition that is true only while the value is there because of how the program works, such as `when(state == Ready, …)`, is not read as a check.

It is reported once for each value of a tile. Not reported: a `.get` in a reducer; one under an `error-boundary`, which says what its panic shows; one of a slot that is never written anything but a `Some` or an `Ok`; one of a value that reads nothing, such as `Time.parse("2026-01-01")`; and the path of an `error(field=…)`.

**Fix**: Read the value in a `match`, which also says what to show without it, or write `o.get-or(default)`. Where the tile is drawn only while the value is there, put the check around it: `when(o.is-some, text(o.get))`. A `bind=` takes the check, since a default is no place to write to.

### W0224 `unknown-style-token` (warning)

A style prop names a token that does not exist, and CSS has no value of that spelling there either, so the browser drops the declaration and the tile is rendered without it.

> `<prop>: "<word>" names no <kind> token and CSS reads no such value there, so the browser drops it[; did you mean "<token>"?] (see docs/spec/style.md)`
>
> `@<group>.<name> names no token, so the browser drops what it is written for[; did you mean "<token>"?] (see docs/spec/style.md)`

```kumiki invalid
tile Save = button(text="Save") {bg: "primry", style: {border-color: @colors.primry}}
```

The first form is a [shorthand prop](./style.md#_4-3-1-shorthand-properties) that takes a token name: `bg`, `color`, `pad`, `pad-x`, `pad-y`, `gap`, `gap-x`, `gap-y`, `radius`, `shadow`, `size` and `weight`. It is checked on a builtin and on a user tile's call site, on its own, in a [state's block](./style.md#_4-7-state-styles-hover-focus-etc) (`hover: {bg: "primry"}`) and at each breakpoint of a [responsive value](./style.md#_4-5-responsive). A shorthand passes a value that is no token on as CSS, so only a word is reported, and only one CSS does not read there: a named color (`"teal"`), a keyword the property takes (`gap: "normal"`), a keyword every property takes (`"inherit"`), and anything that is not a single word (`"#fff"`, `"4px 8px"`, `"var(--ink)"`) are not. An `icon`'s and a `spinner`'s `size` is their own scale and is not checked. The second form is an [`@` reference](./style.md#_4-3-token-references), which never means CSS, so every one that resolves to nothing is reported.

A token exists where the theme the app renders with declares it, or where it is one of the built-in defaults: the theme `app.theme` names, any of the program's themes where it names a slot, and the first one declared where the clause is left out. Only a name written as a literal is checked, a branch of an `if` or a `match` included. A computed one (`color: tone`) is not.

It is a warning, because the program runs and only the declaration is lost.

**Fix**: Correct the name, declare the token in the theme, or write the CSS value.

### W0226 `required-radio-without-group` (warning)

A `radio` is `required` and has neither a `group` nor the `name` that spells one.

> `"required" on radio() is not enforced without group= — the browser asks a group for its choice, and this radio is in none. Give every radio of the set the same group= (see docs/spec/forms.md)`

```kumiki fragment
column(
    radio(bind=plan, value="free", required=true) {label: "Free"},
    radio(bind=plan, value="pro") {label: "Pro"})
```

draws the two as one choice, because both bind `plan`, and submits with neither chosen. A browser holds a form back for a group of radios, which is the set that shares a `name` ([Forms §5.5.2](./forms.md#_5-5-2-radio)), and a radio in no group is not asked about. The `bind` does not make one: one slot may be shown by two sets of radios on a page, and within one group only one radio is checked.

`required=false` is not reported, and neither is a radio in the `expect` of a `tile-test`, which names only the props it checks.

**Fix**: Write the same `group` on every radio of the set.

### E0231 `reserved-type-name`

A `type` is declared under a name that already means a type in every program. Reported at the declaration, once per declaration. The reserved names are the checker's own tables, in three groups, and the message names the group:

| Group | Names | What gives the name its meaning |
|---|---|---|
| primitive | the `primitive` names of [Language §1.3.1](./language.md#_1-3-1-syntax) (`Int`, `Text`, `File`, …) | the parser, which reads one as the primitive wherever a type is written |
| built-in type constructor | the generic types of [Standard Library §2.1.2](./stdlib.md#_2-1-2-generic-types) (`Option`, `List`, `Map`, …) | the checker, which knows their values, members and arity without a definition |
| runtime-supplied | the ten domain types below ([Standard Library §2.1.3](./stdlib.md#_2-1-3-domain-types-provided-by-the-standard-library)) | the runtime or the standard library, which builds or reads their values |

> `Type "<name>" collides with the primitive type <name>; uses of it never see this type`
>
> `Type "<name>" collides with the built-in type constructor <name>; uses of it never see this type`
>
> `Type "<name>" collides with the standard library's <name>; uses of it never see this type`

A primitive or a constructor added to the language is reserved with it: there is no second list of these names to keep in step.

| Runtime-supplied name | What supplies or reads its values |
|---|---|
| `PanicInfo` | the runtime: the record an `error-boundary` fallback's `$1` and an `app.error` reducer's `$event` are bound to |
| `RouteErrorInfo` | the runtime: the record a `route.error(<pattern>)` reducer's `$event` is bound to |
| `Route` | the runtime: the `route` slot it maintains |
| `HttpError` | the runtime: the record a failed `http.*` effect delivers |
| `HttpStatus` | the runtime: that record's `status`, which `HttpError` names |
| `Duration` | the standard library: what `Duration.ms(…)` and its siblings build, and the toast effect's `duration` |
| `FormValue` | the runtime: a `Multipart` body sends a `FileV` entry as a file |
| `Decoder` | the standard library: what `Decoder.Json(T)`, `Decoder.Text`, `Decoder.Bytes` and `Decoder.None` build; the runtime decodes a request's answer by it |
| `HttpBody` | the runtime: an `http.*` effect sends a `body` by its tag |
| `IndexRange` | the runtime: an `indexed-query` reads its `range` as IndexedDB's key range |

A program's own definition under one of these names could only be half-applied. A primitive is read as itself wherever a type is written, so `type Int = Text` would reach no use at all, and `slot t : Int = "x"` is a `Text` against the primitive whatever the program declared. A constructor's values, members and arity are built in, so a definition under its name would answer some questions and not others: `type List(T) = {v: T}` would let `List(Int)` take both `{v: 1}` and `[1, 2]` while `.length` would be looked up on the record, and `type Option = Int` would make `Option(Int)` an arity error. A runtime-supplied name would change what the checker reasons about and nothing the runtime supplies: were `type PanicInfo = Text` to take the name, a fallback declaring `in=PanicInfo` would have its `$1` checked as a `Text` while the runtime binds the panic record — reading `$1.message`, as the fix for [E0220](#e0220-boundary-fallback-input) says to, would be refused as a member `Text` does not have, and the `in=Text` fallback E0220 exists to catch would pass under the name `PanicInfo`.

The declaration is refused and the name keeps its built-in meaning, so every use of it is checked against the primitive, the built-in constructor, or the value the runtime supplies. A report that follows from the program having meant its own type stands beside this one: an `E0201` on a value written for it (`slot a : List(Int) = {v: 1}`), or an [E0210](#e0210-type-arity-mismatch) on a bare `Option` written as if it took no arguments. This is [E0115](#e0115-reserved-slot-name)'s rule for the `route` slot, applied to type names ([Language §1.3.6](./language.md#_1-3-6-invariants), inv. 6).

The other domain types the standard library declares — `Url`, `Email`, `Uuid`, `FormData` — name types only a program builds values of, and are not reserved: a program may declare its own (`type Email = {address: Text}`), and its uses of the name then mean that type. `File`, also in that table, is a primitive, and is reserved in the first group above.

Only a declaration is refused. Writing a reserved name is how a program uses the type it names — an annotation, a tile's `in=`, a record field, an alias (`type Crash = PanicInfo`), a refinement over it (`type Short = Duration where between(0, 1000)`). A slot, a `fn` or a tile spelled the same way is in another namespace, and so is a variant tag spelled like any of these names (`type SortBy = Name | Time | Size`). A type parameter spelled like a constructor or a runtime-supplied name is scoped to its definition ([Language §1.3.6](./language.md#_1-3-6-invariants), inv. 5): in `type Box(List) = {v: List}`, the field has the parameter's type. A primitive's spelling is not: it is read as the primitive wherever a type is written, so in `type Box(Int) = {v: Int}` the field is an `Int` whatever `Box` is applied to. A type whose name merely starts or ends with one (`PanicInfoView`, `AppRoute`, `IntRange`, `TodoList`) is a name of its own.

**Fix**: Rename the program's type — `type AppPanic = {…}`, `type Box(T) = {v: T}` — along with every use that meant it. A declaration that meant the built-in type itself is not needed: remove it.

### E0234 `reserved-effect-name`

An `effect` is declared under the name of a [standard effect](./stdlib.md#_2-6-standard-effects) — `navigate`, `navigate-replace`, `navigate-back`, `scroll-to`, `toast`, `confirm` or `log`. Reported at the declaration, once per declaration.

> `Effect "<name>" collides with the built-in effect <name>; emits of it never run this effect`

The runtime registers each standard effect under its own name when the app mounts, over the record the program's declaration compiled to — its capability, its request and its `policy` alike. A declared `effect log cap=http.get …` would never make its request: `emit log("x")` runs the built-in `log`, which needs `log.write` and writes to the console. The declared `policy` goes with the rest of the record: the `EffectId` the emit returns is minted under the built-in's default policy, so a `latest-per-key` cancellation the program declared never happens.

Every use of the name is still checked against the declaration — an `emit`'s argument against its `in=`, a `.ok` bind against its `out=`, the capability against its `cap=` — because those are the uses the program wrote for it. So a program whose uses were all written for the declaration gets this one report. A use written for the built-in is held to the declaration and is reported beside it (an `E0202` on an `emit` with the built-in's record).

Only an `effect` declaration is refused. Emitting a standard effect needs no declaration. A reducer, a slot or a `fn` spelled the same way is in another namespace, and an effect whose name merely starts or ends with one (`logger`, `toasts`, `navigate2`) is a name of its own.

**Fix**: Rename the effect together with every `emit`, `app.init` entry and `on=<name>.ok` / `.err` reducer that meant it — `kumiki rename <file> effect.log logRequest` rewrites them all — and emit the standard effect under its own name where the built-in is what was meant. `kumiki rename` rewrites every use, whichever effect it was written for, so an `emit` written for the built-in now names the renamed effect too. Its `E0202` stays, and the rename lists it as already there: write the built-in's name back at that `emit`. A declaration that restates a standard effect (`effect navigate cap=nav.push in={path: Text, …}`) is deleted instead, since the standard effect needs none: `kumiki remove <file> effect.navigate` deletes it and leaves its uses, which are the built-in's from then on ([AI Editing §9.4.1](./ai-edit.md#_9-4-1-pre-check-at-op-issuance)). It is refused when an `emit` or `app.init` entry passes an argument the built-in does not take, or when `app.caps` lacks the built-in's capability. Where several effects are declared under standard names, rename or remove them one at a time: the `E0234` of the rest does not hold an edit back.

### E0239 `negative-theme-length`

A `theme` writes a negative number as a `spacing` token, a `radius` token, a `typography.size` token or a `breakpoints` width ([Style §4.2](./style.md#_4-2-design-tokens)). Reported at the number, which starts at its `-`, once per number.

> `theme "<name>": spacing "<key>" is <n>, but a spacing token is 0 or more — pad and gap drop a negative length; write a negative margin in the tile's own style block (see docs/spec/style.md)`
>
> `theme "<name>": radius "<key>" is <n>, but a radius token is 0 or more — radius drops a negative length; write a length of 0 or more (see docs/spec/style.md)`
>
> `theme "<name>": typography size "<key>" is <n>, but a font size token is 0 or more — size drops a negative font size; write a font size of 0 or more (see docs/spec/style.md)`
>
> `theme "<name>": breakpoint "<key>" is <n>, and a minimum viewport width cannot be negative, so "<key>" is not a breakpoint at all — write a width of 0 or more (see docs/spec/style.md)`

A `spacing`, `radius` or `typography.size` token and a breakpoint width are 0 or more, and a number in any of the four is px. `pad`, `pad-x`, `pad-y`, `gap`, `gap-x` and `gap-y` resolve a spacing token to a padding or a gap, `radius` a radius token to a corner radius and `size` a font size token to a font size, and none of them can be negative: `nudge: -4` gives a `pad: "nudge"` the declaration `padding: -4px`, which is not valid CSS, so the browser drops it and the tile has no padding. In the same way a `radius: "soft"` over `soft: -4` keeps the corners it has without the prop, and a `size: "tiny"` over `tiny: -4` keeps the font size it has without the prop. A `style` block can read the same spacing token as `@spacing.nudge` ([Style §4.3](./style.md#_4-3-token-references)), where `-4px` is a valid `margin-top`, but the rule is the token's, wherever it is read: a negative length is written in the `style` block itself. The same holds for a radius or font size token read as `@radius.soft` or `@typography.size.tiny`. A negative breakpoint width is not a breakpoint ([Style §4.5](./style.md#_4-5-responsive)), yet it still takes the default's place under its key, so `md: -500` removes `md` rather than moving it, and a `{base: …, md: …}` map never resolves to its `md` value. None of these is an error at runtime, and the page only looks slightly off, so nothing but `check` names it.

Only a number directly under `spacing`, `radius`, `typography.size` or `breakpoints` is checked. One nested deeper under `breakpoints` is no width. One nested deeper under any of the other three (`spacing: {tight: {x: -4}}`) is no token a prop can name, but a `style` block can still reach it as `@spacing.tight.x`, and this check does not read it. The rest of `typography` (`family`, `weight`, `line-height`) holds no lengths and is not checked. A string is not read either, so `nudge: "-4px"` and `md: "-500px"` are the same mistakes and are not reported. Every `theme` is checked, whether or not the app names it, since an `app.theme` slot can select any of them while the app runs ([Style §4.6](./style.md#_4-6-dark-mode)).

**Fix**: Write the length, the size or the width as 0 or more (`nudge: 4`, `soft: 4`, `tiny: 11`, `md: 500`), or leave the key out to keep its default. A tile meant to pull outward writes the negative length in its own `style` block (`style: {margin-top: -4}`), where it is the CSS property's own value and not a token, so it no longer changes with the theme.

### E0240 `reserved-field-name`

A record field is named `_tag`, in a record type or a record literal: `type R = {_tag: Text, n: Int}`, the record type of a payload, a slot, a `fn`, an effect, a tile or a property-test's `for-all`, and `{_tag="a", n=1}` wherever an expression builds a record, a `.copy(_tag="b")` included. Reported at the field, once for each field so named, and beside [E0008](#e0008-duplicate-clause-duplicate-key-duplicate-field-duplicate-param-duplicate-variant) when the name is written twice.

> `Record field "_tag" is reserved: the runtime marks a variant with a field of that name, so a record that has one is read as a variant. Name the field something else — "tag"`

At run time a variant is a record whose `_tag` field holds its name — `Some(1)` is `{_tag: "Some", _0: 1}` — and that field is how the runtime tells a variant from a record, so a record written with one is read as a variant. `show` renders a variant as its tag ([stdlib.md §2.2.7](./stdlib.md#_2-2-7-int-float)), and everything that renders a value through `show` renders it this way: `+` with a `Text` side, and a tile's text. So `{_tag="a", n=1}.show` would be `a`, where `{tag="a", n=1}.show` is `{tag: "a", n: 1}`.

Data the program does not write is not checked here: `Decoder.Json(T)` reads a record without any key its type does not declare, `_tag` among them ([http.md §6.1.4](./http.md#_6-1-4-the-decoder-type)), so a response or a stored value that `Decoder.Json(T)` reads still reads as a record when it carries one.

Only the name `_tag` is refused. `tag`, `_tags`, `_Tag` and `_0` are names of their own, and a Map whose key is the text `"_tag"` names no field.

A test's keys that name its sections, the app's slots or its effects are not fields either. The keys of `given` and `expect`, and of `given.slots`, `expect.slots`, `expect.slots-equal`, `mocks` and `given.mocks`, are such names, so a slot or an effect named `_tag` is tested under its name; the values under those keys are checked as anywhere else. `given.in` and a `given.event`'s payload are records the test builds, so a field named `_tag` there is E0240.

**Fix**: Rename the field — `tag`, `kind`, or a name that says what it holds — in the type and in every literal and field read that meant it.

### E0242 `parse-skips-refinement`

A `parse` is written where an `Option(U)` is declared, and reads its text as a type that does not carry a refinement `U` carries: `p := t.parse-int` on `slot p : Option(Cents)`, with `type Cents = nominal Int where positive`. The readings are `T.parse(t)` ([stdlib.md §2.4.3](./stdlib.md#_2-4-3-type-conversion)) and `t.parse-int` / `t.parse-float` ([stdlib.md §2.2.6](./stdlib.md#_2-2-6-text)), which read as `Int.parse` and `Float.parse` do, with or without arguments after them. Reported at the reading, wherever the declared type reaches it: a slot write, a field-path write or a slot's initial value, an `if` branch, a `match` arm, a `let … in` body, a record field, a list item, the fragment of a `List`'s or an `Option`'s `.map` whose answers are the items (where a program's own union that reads as an `Option` counts as that `Option`; see [E0201](#e0201-type-mismatch)), a variant's payload, a `fn`'s argument or result, an `emit` payload, a tile's `in`, a test's `given`. A `T.parse` whose argument is not a `Text` is [E0201](#e0201-type-mismatch) at the argument, and not this.

> `This parse reads its text as <T>, but an Option(<U>) is required here, and <T> does not carry the refinement "<refinement>" of <U>, so it can answer Some for text that <U> refuses, and a <U> would hold a value its type refuses. Read it with <U>.parse, which answers None for that text`

The refinement named is the first one `U` carries that `T` does not, in the order they are written on `U`'s chain. A refinement is carried only as written, the same predicate with the same arguments, so a reading by `type Upto = Int where between(1, 50)` is reported where `Int where between(1, 99)` is required, though every value it reads would pass. When `T` carries a refinement by the same predicate with other arguments, as `Upto` does there, `U.parse` would read other text than `T.parse` does, wider or narrower, so the last sentence offers both: `Upto carries "between(1, 50)" instead: declare this place as Option(Upto) to keep that reading, or read it with <U>.parse, which answers None for that text`. When `U` has no name to write `.parse` on — a `where` written inside the declared type, as in `Option(Int where positive)`, or a generic's application — the message says `for text that type refuses, and that type would hold a value it refuses`, and asks for ``declare the type with `type` and read it with that name's parse`` in place of `read it with <U>.parse`.

What the `Some(-5)` that `t.parse-int` reads from `"-5"` does next depends on where it lands. A slot that holds an `Option(U)` checks the `Some`'s payload against `U`'s refinements on every write ([runtime.md §10.3.3](./runtime.md#_10-3-3-batching)), so as a slot write it rejects the reducer's whole batch: no slot written, no `emit`. Nothing else checks it: a slot's initial value is not gated (the same section), and an `emit` payload, a tile's `in`, a `fn`'s argument or result and a test's `given` have no guard, so there a `Cents` holding `-5` is passed on as if its type took it. Either way `Cents.parse(t)` holds what it reads to `positive` and answers `None` for that text ([stdlib.md §2.4.3](./stdlib.md#_2-4-3-type-conversion)), so the place gets a value its type takes. Both spellings are well typed, and only one does that, so the other is refused where it is written.

Only a reading is refused here. A value that is already an `Option(Int)` — a slot, a `fn`'s result, a `let` name, a reading that `.map` has carried on (`t.parse-int.map($1 + 1)`) — lands in an `Option(Cents)` as an `Int` lands in a `Cents` ([language.md §1.3.5](./language.md#_1-3-5-type-canonicalization)), and its refinement is judged when it is written ([language.md §1.6.4](./language.md#_1-6-4-invariants), Invariant 6). Nor is a reading reported when its type carries every refinement `U` does — `U.parse` itself, or `Pos.parse` with `type Pos = Int where positive` — or when `U` carries none: `t.parse-int` into an `Option(Int)`, or into an `Option(Plain)` with `type Plain = nominal Int`.

**Fix**: Read the text as the type the place holds: `p := Cents.parse(t)`. For a refined type written inline, declare it with `type` first. To keep a reading by the same predicate, declare the place with the reading's type.

### E0243 `bind-on-no-control`

A `bind=` is written on a call that lowers none. Only the controls that write back bind a slot — `input`, `textarea`, `select`, `slider`, `check`, `switch`, `radio` and `editable` ([Forms §5.1.1](./forms.md#_5-1-1-elements-that-support-bind)) — so on any other builtin, and on a tile the program defines, the argument reaches nothing.

> `"bind" on <builtin>() is dropped: only input, textarea, select, slider, check, switch, radio and editable write to a slot. Remove it, or bind one of those (see docs/spec/forms.md)`
>
> `"bind" on <Tile>() is dropped: a call does not pass it on to the control the tile renders. Write it on the control in the body of <Tile> (see docs/spec/forms.md)`

The second form holds whatever the tile renders. A `bind=` is one of the arguments a builtin renders from, and those are not merged from a call site ([Language §1.7.3](./language.md#_1-7-3-event-handler-props)): over `tile EmailField = input(type="email")`, the field of `EmailField(bind=email)` renders empty, and typing into it writes nothing. Unlike a `value` or a `placeholder` written there, it does not reach `$el` as data either.

It is reported at each `bind` the call writes, as a named argument or in the `{…}` block. The argument is moved or removed whole, so nothing inside it is checked.

**Fix**: Write the `bind=` on the control: `tile EmailField = input(bind=email, type="email")`. A tile that shows the same field for several places takes the key as its input and binds through it: `tile TitleField in=Text = input(bind=notes[$1].title)`, called as `TitleField("a")`. To show a value without editing it, pass it as content: `text(email)`.

### E0244 `reserved-attribute`

A prop is spelled `data-kumiki-…`. A prop spelled `data-*` is that attribute of the element ([stdlib §2.3.10](./stdlib.md#_2-3-10-common-specification-of-props)), and the names under `data-kumiki-` are the ones the runtime writes and reads back: `data-kumiki-tile` is how it tells a tile's kind in the page, `data-kumiki-test` holds a `test-id`, and `data-kumiki-variant` a button's `variant`. One written by the program would replace the runtime's own.

> `"data-kumiki-tile" is named as the attributes the runtime writes and reads back are: name it without "kumiki-" (see docs/spec/stdlib.md)`

It is reported at the name, on a builtin's call and on a user tile's, in either spelling, and in any case, since HTML reads `data-Kumiki-tile` as the same name. `data-kumiki` itself is free.

**Fix**: Give the attribute a name of its own, `data-tile`. For a hook a test selects by write `test-id`, and for a button's `data-kumiki-variant` write `variant`.

### E0245 `event-bind-out-of-scope`

A reducer reads `$el` or `$event`, but something that calls it hands over none. A `ui.*` trigger binds both, `app.error` and `route.error` bind `$event`, and no other trigger binds either ([Language §1.6.5](./language.md#_1-6-5-positional-binding)).

> ``"$event" is the payload of a ui event, an app.error or a route.error, and `load.ok` carries none, so every field off it reads undefined. Name what the effect hands over in the trigger: on=load.ok($value, $input)``
>
> ``"$el" is the props of the tile a ui event fired on, and a link's `prefetch` calls this reducer without one, so every field off it then reads undefined``

Without this check the read lowers to an empty object: `label := $event.value` in a `load.ok` reducer stores `undefined` in a `Text` slot, and `todos[$el.id]` in a `timer` reducer writes the entry `undefined`.

A reducer is held to everything that calls it, since it has one body for all of them. A `confirm` whose `onYes` or `onNo` names it hands over neither, and a link's `prefetch` hands over a `$route` alone. A tile's handler prop hands over both, which does not make up for a trigger that binds none. A name an enclosing `let` or pattern binds is that binding and is not reported.

**Fix**: In an effect's reducer, name the result and the input in the trigger, `on=load.ok($value, $input)`. Elsewhere read a slot: write what the event carries to one in the `ui.*` reducer, before the `emit` or the `confirm`, and read it here.

### E0246 `untyped-fold-init`

A `fold` starts from a `{}` that nothing gives a type. `{}` is the empty `Map`, the empty `Set` and the empty record alike, so which one the accumulator is comes from the place the `fold` lands in, from what its fragment does with `$1`, or from what the fragment answers in its place ([stdlib §2.2.3](./stdlib.md#_2-2-3-list-t)). In `xs.fold({}, if $2 > 9 then $1.remove($2) else $1).size` none of them says: `.remove` and `.size` are a `Map`'s and a `Set`'s.

> `` `fold` starts from {}, the empty Map, Set and record alike, and nothing says which this one is — start from a value with a type, such as `empty()` with `fn empty() -> Map(Text, Int) = {}` ``

Where the members say that it is a Map or a Set and only the type of its keys is left open, as in `[].fold({}, $1.insert($2, 1))`, the message says so: a key is stored as text, and is read back as a value of its type only where that type is known.

> `` `fold` starts from {}, and nothing says what the keys of this Map are — start from a value with a type, such as `empty()` with `fn empty() -> Map(Text, Int) = {}` ``

It is reported at each such `{}`, the init itself or a field or an item of it. A `fold` whose receiver or fragment is itself reported adds none.

**Fix**: Declare the empty value and start from it: `fn empty() -> Set(Int) = {}` and `xs.fold(empty(), …)`. Where the `fold` is the whole result of a `fn`, writing the `fn`'s `->` is enough.

### E0247 `refused-literal`

A reducer writes a literal to a place whose refinement refuses it: `volume := 50` on `slot volume : Int where between(0, 11) = 5`. Every run that reaches the write is discarded whole, with the slots it wrote and the effects it emitted ([runtime.md §10.3.3](./runtime.md#a-batch-commits-all-or-nothing)), whatever the program holds by then.

> `Slot "<slot>" cannot hold <literal> here (<refinement>), so this write discards all the reducer writes and emits. Write a value the refinement takes (see docs/spec/forms.md)`

A literal is a text or a number written in the assignment. It is judged where it lands: at the slot or the path written, as the key of the entry written, as a field, a payload, an item or an entry of a literal, in a branch of an `if` or a `match`, in the body of a `let … in`, and as what `push`, `add`, `concat`, `union`, `merge`, `insert`, `update` or `copy` puts into the value. Only the literal is read: a value that comes from a name, a call or an operator (`volume := level`, `volume := volume + 1`) is judged when it is written.

What the slot's declared default holds in the same place is not refused ([runtime.md §10.3.3](./runtime.md#a-write-may-put-the-default-back)), so `title := ""` is no error on `slot title : Text where nonempty = ""`. Where the default there is another value, the message ends by naming it: `…, or put back "x", which the slot's declared default holds here`. Where the program computes the default, nothing is reported. The rows of a List, a Set or a Map have no default to go back to, so an empty row is reported, and the message says where to keep one: `An entry that starts out empty is kept in a slot of its own, as that slot's default, and added once it is filled in`.

**Fix**: Write a value the type takes. To start from an empty value and come back to it, make it the slot's default. For a row that starts out empty, see [forms.md §5.2.3](./forms.md#_5-2-3-clearing-a-form-and-adding-an-empty-row).

### E0248 `invalid-union-tag`

A type's `tag=` names the key that holds a variant's name in JSON, beside the fields of the record the variant carries ([Type Layer](./language.md#the-key-of-a-union-s-tag-in-json)), and this definition has no such place for it: it is no union, a variant carries something other than one record, a record it carries has a field of that name, or the key is `""` or the runtime's own `_tag`.

> `tag= names the key that holds a union's variant, but "<type>" is <T>: write it on the definition that lists the variants`
>
> `Variant "<tag>" of "<type>" carries <T>, which has no fields to stand beside the "<key>" that tag= names: carry one record, or nothing`
>
> `Variant "<tag>" of "<type>" carries a record with a field "<key>", the key tag= names for the variant`
>
> `tag="<key>" on "<type>" is the key the runtime marks a variant with`

It is reported at the key, or at the variant. A type parameter is no record, since it can be applied to a type that is none: carry it in one, `Added({item: T})`.

**Fix**: Give the payload a field, `Circle({r: Float})` for `Circle(Float)`, and write `tag=` on the `type` whose right-hand side lists the variants. For a union no API reads, leave `tag=` out.

### E0249 `refused-default`

The default of a field ([Type Layer](./language.md#a-field-s-default)) is a literal that the field's own `where` refuses. A decoded record is held to that predicate, so every record without the field would fail to decode, which is what the default is there to prevent.

> `The default of "<field>" is refused by its type, <T> (<predicate>), so every record without the field fails to decode. Give a value the type takes, or make the field an Option`

```kumiki fragment
type Todo = {id: Text, title: Text where nonempty = ""}
```

It is reported at the default. One that is computed, such as a `fn` call, is held to the predicate as it is read.

**Fix**: Write a value the predicate takes, `title: Text where nonempty = "untitled"`. When no value stands for an absent one, declare the field an `Option`, which is read as `None` without a default.

### E0250 `undecided-json`

An HTTP effect sends a value that is of two types, and JSON writes it in one form for the first and in another for the second ([The JSON of a value](./http.md#the-json-of-a-value)): `None` in `Json({level: None})` is `null` for an `Option` and `"None"` for the program's own `type Level = None | Rough`. It is reported for a variant written in a body that two unions declare, and for a value that may be of either of two unions alike but for their `tag=`, such as an item of `let both = [a, b] in both`.

> `JSON writes "None" one way for Option and another for Level, and nothing here says which it is: build it in a fn whose result type is the one meant (see docs/spec/http.md)`

```kumiki fragment
type Level = None | Rough
fn noLevel() -> Level = None

effect save cap=http.post in=Unit out=Result(Unit, HttpError)
    map-request={url: "/levels", body: Json({level: noLevel()})}    # sends {"level": "None"}
```

**Fix**: Take the value from a type that says which it is: a `fn` with that result type, or a field of the effect's `in=`. Write a list of two unions' values out in the body, `Json([a, b])`, where each item goes by its own type.

## E03xx — Capabilities and Purity

### E0301 `missing-capability`

A capability required by an effect is not declared in `app.caps`. The requirement comes from the effect's own `cap=`, or — for a [standard effect](./stdlib.md#_2-6-standard-effects) such as `navigate` or `toast`, which no program declares — from the capability that effect is registered behind. The DOM runtime gates both the same way: an undeclared capability refuses the effect and reports the refusal ([runtime.md §10.4.2](./runtime.md#_10-4-2-capability-check)), so without this check the emit compiles and mounts, and the program's first sign that it cannot work is a panic at run time.

> `Effect "<effect>" requires capability "<cap>" which is not declared in app.caps`

**Fix**: Add the required capability to `app.caps`. For details on the capability model, see [Lifecycle](./lifecycle.md).

### E0302 `unknown-capability`

An entry in `app.caps` is neither a standard capability ([Standard Capabilities](./stdlib.md#_2-5-standard-capabilities)) nor one registered in a `kumiki.caps.json` manifest.

> `Unknown capability "<name>" in app.caps — use a standard capability or register it in kumiki.caps.json (registered capabilities come from <manifest>)`
>
> `… (no kumiki.caps.json found; searched: <directory>, <directory>)`

The parenthesis names the manifest that was read, or the directories searched when there was none, nearest first. It is part of the message, so every tool that reports the error says it. A source passed as text, to an MCP tool or to the playground, has no directory to search, and the message ends before it.

**Fix**: Use a standard capability, correct the spelling, or register the custom capability in a `kumiki.caps.json` — beside the `.kumiki` file or anywhere up to the project root. See [Standard Capabilities](./stdlib.md#_2-5-standard-capabilities).

### W0225 `manifest-outside-project` (warning)

`app.caps` names a capability that only a `kumiki.caps.json` outside any project registers: the manifest is in a directory above the `.kumiki` file, and neither that directory nor one above it holds a `package.json`.

> `app.caps takes "<name>", "<name>" from <manifest>, which belongs to no project: there is no package.json beside it or above it — add one beside it if the manifest is this program's, or write the program's own manifest beside the .kumiki file`

The search for a manifest stops at the project root, and a file in no project has none, so it goes on to the filesystem root ([Standard Library §2.5](./stdlib.md#_2-5-standard-capabilities)). A manifest left in a home directory then registers its capabilities for every loose `.kumiki` file below it, and the file passes here and fails with [E0302](#e0302-unknown-capability) on another machine.

It is reported once, at the `app`, with every capability taken from the manifest. Nothing is reported when `app.caps` takes none of them, since the program then reads the same without the manifest, and nothing for a manifest inside a project or beside the program: next to its `.kumiki` file, or in or next to its directory when it is written in several files.

Like every warning it fails neither `check` nor the build.

**Fix**: Add a `package.json` beside the manifest when it is this program's, which makes that directory the project root. Otherwise put a `kumiki.caps.json` of the program's own beside the `.kumiki` file.

### E0303 `invalid-cancel-target`

An effect declared with `cap=http.cancel` does not have the required shape `in=EffectId out=Unit`, or declares attributes the cancel path silently ignores (`policy`, `retry`, `map-request`). The cancel capability cancels by id and returns nothing; declaring per-request behaviour on it is a user-intent mismatch.

> `effect "<name>" with cap=http.cancel must declare in=EffectId out=Unit`
>
> `effect "<name>" with cap=http.cancel cannot declare a policy`
>
> `effect "<name>" with cap=http.cancel cannot declare retry`
>
> `effect "<name>" with cap=http.cancel cannot declare map-request`

**Fix**: Change the `in=` and `out=` clauses to `in=EffectId out=Unit`, drop any `policy=` / `retry=` / `map-request=` clauses, or remove the `cap=http.cancel` clause. See [HTTP Cancellation](./http.md#_6-4-cancellation).

### E0304 `derived-slot`

A slot's initial value reads another slot — or itself, or the runtime's `route` slot, directly or through a `fn` call. Derived slots are prohibited ([Store Layer Invariants](./language.md#_1-4-2-invariants), inv. 4), and `init-expr` ([Store Layer Syntax](./language.md#_1-4-1-syntax)) admits a literal, a record or collection literal, or a builtin call, none of which name a slot.

> `Slot "<name>" reads slot "<other>" in its initial value; derived slots are prohibited — compute it in a fn instead`
>
> `Slot "<name>" reads "route" in its initial value; derived slots are prohibited, and this one cannot be computed at all: initial values are evaluated while the module loads, and the runtime installs the route during the mount that follows. Take the route from a route.enter reducer, which runs with the route the app landed on`
>
> `Slot "<name>" reads "<read>" through "<fn>" (<fn> → … → <read>) in its initial value; …`

The default of a type's field ([Type Layer](./language.md#a-field-s-default)) is held to the same rule, since a decoder reads it wherever the type is read:

> `Type "<name>" reads slot "<other>" in the default of a field; a default is part of the type, so it stands on its own: write a literal, or set the field in the reducer that takes the decoded value`

The lowering agrees with the invariant: a slot read is emitted as a lookup in the live-value table, and that table is built from the slot table, not before it, so an initializer that reads a slot throws, whichever order the two slots are declared in — the declaration order is not what decides it. Where it throws depends on how much the initializer computes. A bare read, `slot b : Int = a`, is written into the slot table as it is, so it throws while the module is imported, and nothing mounts. An initializer that computes more, such as `a + 1`, is computed where its throw is kept: the mount reports the throw at the slot, and the app does not start ([Store Layer Syntax](./language.md#_1-4-1-syntax)). Because no initializer may read a slot, a cycle between initializers cannot be written, and has no code of its own.

**`route` is a slot here too, and it cannot be computed at all.** The runtime installs it into the live-value table during the mount, after every initial value has been evaluated, so there is no route yet for an initializer to derive anything from. The advice for an ordinary derived slot does not help either: a `fn` called from an initializer is evaluated in the same slot table, so it reaches the same missing route. A `fn` that reads the route is correct everywhere it runs after the mount, which is everywhere but here and an `app.init` argument ([E0120](#e0120-route-in-app-init), the same rule one position over). Calling one from an initializer is reported at the call, with the chain of `fn`s that reaches the read, the way E0120 reports it; `<read>` is `route` or `$route`, whichever the last body in the chain reads. So the message leaves out "compute it in a fn" and points to a `route.enter` reducer. Without this check `slot at : Text = route.path`, or `slot at : Text = here()` with `fn here() -> Text = route.path`, compiles clean, and computing the initial value throws `Cannot access '_live' before initialization`: the mount reports that throw at the slot and shows the built-in panic display, and the app does not start ([Store Layer Syntax](./language.md#_1-4-1-syntax)). `$route` written in an initializer is an undefined name ([E0103](#e0103-undef-ref-undef-slot)), because nothing applies an initializer with a payload. A local bind or `fn` parameter named `route` is that binding, not the slot. `now` is not a slot: it comes from a module import, so an initializer may read it.

**Fix**: Give the slot a value that stands on its own and compute the derived form in a `fn`, which is the layer for derived computation. A value that must be derived once at startup belongs in a `route.enter` reducer instead — and for the route, that is the only place: the reducer runs with the route the app landed on and again on every arrival.

### E0305 `fn-impurity`

A `fn` (pure function) is reading a slot. A `fn` must depend only on its arguments.

> `fn "<name>" must not read slot "<name>"`

**Fix**: Pass the required slot value as an argument.

The same code covers the other side of purity: an `emit` written as an *expression* anywhere but a reducer body — a `fn`, a tile, a slot initializer, an `effect`'s `map-request`, an `app.init` argument ([Language §1.12.1](./language.md#_1-12-1-when-init-arguments-are-evaluated)). None of them is evaluated with an effect queue around it, so the dispatch would have nowhere to go.

> `emit "<name>" used as an expression is only allowed inside a reducer body`

**Fix**: Move the `emit` into a reducer. An `app.init` entry is already a dispatch — write the effect as the entry itself rather than as an argument to one.

### E0306 `err-type-not-text`

An effect on a storage / session / indexed capability declares `out=Result(T, E)` with an `E` that is not `Text`. These effects fail with the failure's message, a `Text`, whatever `E` says ([Storage Effects](./http.md#_6-7-storage-effects)), and `.err($e, _)` binds `$e : Text` ([Positional Binding](./language.md#_1-6-5-positional-binding)). An `E` of `{message: Text}` would promise a `$e.message` that reads `undefined`, and an `E` of `Int` an `n := $e` that stores a string into an `Int` slot. An `E` that names `Text` through an alias is `Text`. An `out=` that is not a two-argument `Result` makes no claim about the failure and is not this check's.

> `effect "<name>" with cap=<cap> declares its error as <E>, but <cap> delivers a failure as its message, a Text — declare out=Result(<T>, Text)`

**Fix**: Declare the error as `Text` — `out=Result(T, Text)` — and read `$e` as that message. A program that needs a structured failure builds it in the `.err` reducer from the message.

### E0307 `err-type-not-http-error`

An effect on an HTTP request capability — `http.get`, `http.post`, `http.put`, `http.patch` or `http.delete` — declares an `out=` that is not `Result(T, E)` with an `E` assignable to `HttpError`. Every request fails with an `HttpError`, whatever `out=` says ([Standard effect](./http.md#_6-1-2-standard-effect)). An `E` of `Text` would type a test's mocked failure as a `Text` the run never delivers, and `app.http` routes a status only from an effect declared to fail with an `HttpError`, so its `on-401` reducer would never run on this effect's 401 ([Global Handling of 401](./http.md#_6-3-2-global-handling-of-401)). An `out=` that is no `Result`, such as `out=Me`, declares no failure at all. An `E` that is `HttpError` through an alias, or a record of an `HttpError`'s fields, is one, and so is an `out=` that names such a `Result` through an alias. An `out=` naming a type no program declares is [E0117](#e0117-undef-type)'s, not this check's, and `http.cancel`, which sends no request, is [E0303](#e0303-invalid-cancel-target)'s.

> `effect "<name>" with cap=<cap> declares its error as <E>, but <cap> fails with an HttpError — declare out=Result(<T>, HttpError)`
>
> `effect "<name>" with cap=<cap> declares out=<out>, which is no Result, but <cap> fails with an HttpError — declare out=Result(<out>, HttpError)`

**Fix**: Declare the error as `HttpError` — `out=Result(T, HttpError)` — and read a failure's `status`, `message` and `body` from it. A test mocks the effect's failure as an `HttpError`: `err({status: 401, message: "HTTP 401", body: None})`.

### E0308 `not-a-storage-write`

An effect on `storage.write` or `session.write` makes a request that is none of the three its handler takes: a write, `{key: Text, value: T}`; a remove, `{key: Text}`; or a clear, which is an effect declared `in=Unit` with no `map-request` ([The declarations](./http.md#_6-7-2-the-declarations-localstorage)). The handler fails on every other request and changes nothing, so the effect never does what it is there for. The request is the effect's input, or what its `map-request` builds.

```kumiki
effect persist cap=storage.write in=Map(ItemId, Item) out=Result(Unit, Text)
```

> `effect "<name>" with cap=<cap> is no write, remove or clear: <reason> — a write is {key: Text, value: T}, a remove is {key: Text}, and a clear is in=Unit with no map-request`

`<reason>` is one of:

- `its input is <type>, which has no field "key"`, at the `in=`, for an effect with no `map-request`.
- `its map-request is <type>, which has no field "key"`, at the expression that gives it: `$1` on `in=Text`, or a `fn` whose result has no `key`.
- `its map-request names no "key"`, at a record or map literal: `{value: $1}`, `{}`.
- `its key is <type>, not Text`, at the key's value, or where the type is written. A `nominal` over `Text` is a `Text` here.

Each branch of an `if` or `match` and the body of a `let` is a request of its own. A field the request does not have is [E0215](#e0215-unknown-record-field), which lists the fields it has, so `{k: $1}` is that error alone. A request whose type is not known here, such as a map literal with a computed key, is left to the handler, as is a `key` that turns out empty. So is a `Map` that may hold a `Text` under `key`, since it runs as the object a record does: a `Map(Text, Text)` is left to the handler, and a `Map(ItemId, Item)` is refused.

**Fix**: Write a `map-request` that names the key the value is stored under: `map-request={key: "items", value: $1}`.

### E0309 `incomplete-request`

An effect on `storage.read`, `session.read`, `indexed.read`, `indexed.write`, `indexed.delete`, `nav.push`, `nav.replace`, `notification.show` or an `http.*` capability that sends a request makes one without a field its handler needs ([Request fields](./http.md#_6-6-1-request-fields)): the `url` of an HTTP request in an app whose `app.http` gives no `base-url`, the `key` of a read, the `store` of anything on IndexedDB, the `path` of a move, the `kind` and the `text` of a toast. The handler would not fail on all of these. A read under no key answers `Ok(None)`, as one of a key never written does, and a request with no `url` and no `base-url` fetches the page itself. The request is the effect's input, or what its `map-request` builds.

```kumiki
effect load cap=storage.read in=Text out=Result(Option(Int), Text)
```

> `effect "<name>" with cap=<cap> makes an incomplete request: <reason> — the <request> needs {<field>: <type>, …}`

`<reason>` is one of these, naming every field that is missing, joined by `or`:

- `its input is <type>, which has no field "<field>"`, at the `in=`, for an effect with no `map-request`. An effect declared `in=Unit` is one of these.
- `its map-request is <type>, which has no field "<field>"`, at the expression that gives it: `$1` on `in=Text`, or a `fn` whose result has no such field.
- `its map-request names no "<field>"`, at a record or map literal: `{decode: Decoder.Text}`, `{}`.

Each branch of an `if` or `match` and the body of a `let` is a request of its own. A field the request does not have is [E0215](#e0215-unknown-record-field), which lists the fields it has, so `{urll: $1}` is that error alone, and a field that is there with the wrong type is [E0201](#e0201-type-mismatch). A request whose type is not known here, such as a map literal with a computed key, is left to the handler, and so is a `Map` that may hold the field, since it runs as the object a record does. A `storage.write` or `session.write` with no `key` is [E0308](#e0308-not-a-storage-write).

**Fix**: Write a `map-request` that names the field: `map-request={key: $1, decode: Decoder.Json(Int)}`, or `map-request={url: "/api/notes/{id}", params: {"id": $1}, decode: Decoder.Json(Note)}`. An effect whose input is the request itself declares the field in its `in=`: `in={key: Text, decode: Decoder}`.

### E0310 `wrong-answer-type`

An effect's `out=` declares an `.ok` that the built-in handler of its capability does not give. `.ok($v, _)` binds `$v` as the type `out=` declares ([Positional Binding](./language.md#_1-6-5-positional-binding)), so an `Int` declared over `Decoder.Text` type-checks everywhere it is read, and `n + 1` on a body of `7` shows `71`. What each handler gives:

| capability | `.ok` |
|---|---|
| `http.get`, `http.post`, `http.put`, `http.patch`, `http.delete` | what the `decode` delivers |
| `storage.read`, `session.read`, `indexed.read` with a `key` | an `Option` of what the `decode` delivers, `None` when nothing is stored under the key |
| `indexed.read` with no `key` | a `List` of the records it reads |
| `storage.write`, `session.write`, `indexed.write`, `indexed.delete` | `Unit` |
| `nav.push`, `nav.replace`, `nav.back`, `clipboard.write`, `notification.show`, `log.write` | `Unit` |
| `geo.read` | `{latitude: Float, longitude: Float, accuracy: Float}` |

`Decoder.Json(T)` delivers a `T`, `Decoder.Text` a `Text`, `Decoder.Bytes` a `Bytes` and `Decoder.None` a `Unit` ([The Decoder Type](./http.md#_6-1-4-the-decoder-type)).

```kumiki
effect avatar cap=http.get in=Url out=Result(Text, HttpError)
              map-request={url: $1, decode: Decoder.Bytes}
effect draft  cap=storage.read in=Text out=Result(Draft, Text)
              map-request={key: $1, decode: Decoder.Json(Draft)}
```

> `effect "avatar" declares its answer as Text, but http.get with Decoder.Bytes answers Bytes — declare out=Result(Bytes, HttpError)`
>
> `effect "draft" declares its answer as Draft, but storage.read answers an Option, None when nothing is stored under the key — declare out=Result(Option(Draft), Text)`

An answer that is no `Option`, `List`, `Unit` or position where the handler gives one is reported at the `out=`, with or without a `decode`. Otherwise each decoder a literal request writes is held to the `out=`, and reported where it is written: in each branch of an `if` or `match` that yields the request or its `decode`, and in the argument of an `emit` of an effect with no `map-request`. A decoder a name holds or a `fn` answers is not read, nor is a request a `fn` builds. A type that is reported for what it is, such as one naming a type nothing declares, is not held to the other.

**Fix**: Declare the `out=` the message gives, and read the `Option` a read by key answers with `match` or `.get-or(…)`; or write the decoder that delivers the type declared.

### W0229 `unhandled-read-failure` (warning)

An effect on `storage.read`, `session.read` or `indexed.read` reads by a type, `Decoder.Json(T)`, a reducer takes what it reads, and none takes its `.err`.

> `Effect "<name>" reads what <cap> holds by a type, and no reducer takes its .err: a value the type refuses, such as one an earlier release stored, looks to the program like none, and the next write replaces it. Add a reducer on=<name>.err($why, _) that keeps the program from writing`

What the store holds was written by an earlier run, perhaps of an earlier release whose `T` was another. A value the present `T` refuses is still stored, but a program that takes only `.ok` stays as it starts, usually empty, and its first save replaces everything under the key ([HTTP §6.7.3](./http.md#_6-7-3-example)).

It is reported at the effect. A read with no `decode`, or by `Decoder.Text`, is not reported, since no type refuses its value, and neither is a read whose `.ok` no reducer takes.

**Fix**: Take the failure, and offer nothing that saves until the user has decided what to do with what is stored: `reducer failed on=loadTodos.err($why, _) do= load := Unreadable($why)`. When the type is to change without a failure, see [HTTP §6.8.4](./http.md#_6-8-4-when-a-stored-type-changes).

### E0311 `err-type-not-message`

An effect on `nav.push`, `nav.replace`, `clipboard.write` or `geo.read` declares `out=Result(T, E)` with an `E` that is not `{message: Text}`. The runtime fails these with a record of one field, `message`, whatever `E` says ([Standard Capabilities](./stdlib.md#_2-5-standard-capabilities)). With an `E` of `Text`, `why := $e` would store the record in a `Text` slot, and with an `E` of `HttpError`, `$e.status` would read `undefined`. An `E` that names `{message: Text}` through an alias is that record. An `out=` that is no two-argument `Result` claims nothing about the failure, so it is not held here, and `.err($e, _)` binds `$e : {message: Text}` for it.

```kumiki
effect copy cap=clipboard.write in=Text out=Result(Unit, Text)
```

> `effect "<name>" with cap=<cap> declares its error as <E>, but <cap> delivers a failure as {message: Text} — declare out=Result(<T>, {message: Text})`

**Fix**: Declare the error as `{message: Text}`, and read `$e.message`.

### W0230 `capability-without-provider` (warning)

An effect is on a standard capability that the runtime has a name for and nothing behind ([Standard Capabilities](./stdlib.md#_2-5-standard-capabilities)): `clipboard.read`, `crypto.random`, `crypto.hash`, `media.camera`, `media.microphone`, `socket.connect` or `socket.send`, or `analytics.send` in an app with no `app.analytics`. Unless the page that mounts the app gives a provider for it, every call fails with `{message: "Capability <cap> has no provider"}`.

> `effect "<name>" fails on every call: the runtime has no <cap> of its own — give mount() a provider for it and list "<cap>" in kumiki.caps.json (see docs/spec/stdlib.md)`
>
> `effect "<name>" fails on every call: the runtime has no analytics.send of its own — give mount() a provider for it and list "analytics.send" in kumiki.caps.json, or set app.analytics (see docs/spec/stdlib.md)`

```kumiki snippet
effect paste cap=clipboard.read in=Unit out=Result(Text, {message: Text})
```

It is reported at the `cap=`, once for each effect. The compiler does not see the page that mounts the app, so the manifest is where the program says that the page has a provider: nothing is reported for a capability that `kumiki.caps.json` lists. A custom capability is in the manifest already, so it is never reported.

Like every warning it fails neither `check` nor the build. `smoke` does fail when it calls such an effect.

**Fix**: Give `mount` a provider for the capability ([Supplying the implementation](./stdlib.md#supplying-the-implementation-host-capability-providers)), and list the name in `kumiki.caps.json`. For `analytics.send`, `app.analytics` does as well. Where the page has no such provider, remove the effect.

### W0231 `unread-input-served` (warning)

A server render hands the page an effect to run, and the effect's input holds something that nothing reads.

> `Effect "<name>" runs only in the page, so a server render sends the page its whole input, where a visitor can read it, and nothing reads <parts>. Leave it out of in=, and emit it with only what is read`
>
> `Effect "<name>" runs only in the page, so a server render sends the page its whole input, where a visitor can read it, and nothing reads $1. Declare in=Unit, and emit it with none`

```kumiki snippet
type Account = {name: Text, token: Text}

effect greet cap=notification.show
             in=Account
             out=Unit
             map-request={kind: "info", text: "Welcome back, " + $1.name}

reducer loaded on=loadMe.ok($me, _) do= emit greet($me)
```

A server render runs the `app.init` chain, and leaves an effect on `nav.*`, `log.write`, `notification.show`, `clipboard.write` or `geo.read` to the page, unless its host gave it a provider for that ([Runtime §10.5.1.1](./runtime.md#_10-5-1-1-bootstrap-episode-ssr-hydration)). It sends the page the input for that, all of it, since the reducers of the result are handed the input as well. What the `map-request` leaves out never shows, but a visitor finds it in the source of the page: here, the token of the account.

It is reported at the `in=`, once for each effect, with the parts nothing reads (`$1.token`, or `$1.owner.token` in a record inside the input), where all of this holds:

- The effect has a `map-request`. Without one, the input is the request.
- The chain emits the effect: `app.init` names it, or a reducer of a result does whose effect the server itself runs, those `app.http` names for a status included. The input of an effect that only a click emits never leaves the page.
- Neither the `map-request`, nor the key of a `latest-per-key`, nor a reducer of the effect's own result, by its second bind, reads the part.

Where the input is passed on whole, to a `fn`, under a `let` or as what `.copy` is called on, it counts as read whole, and so does a List, a Map or a value of a union in it. No warning therefore does not mean that an input is fit to be served, and a part that is read is served too.

Like every warning it fails neither `check` nor the build.

**Fix**: Declare in `in=` what the effect reads, and emit it with that: `in={name: Text}` and `emit greet({name: $me.name})`. Where nothing reads the input at all, declare `in=Unit`.

## E04xx — Motion

Validity of a `motion` definition's closed grammar ([The motion definition](./style.md#_4-9-1-the-motion-definition)).

### E0401 `motion-unknown-property`

A keyframe stop uses a property outside the closed animatable set (`opacity`, `translate-x`, `translate-y`, `scale`, `rotate`), or gives one a non-number value.

> `motion "<name>": unknown keyframe property "<prop>" (allowed: …)`

**Fix**: Use a supported property, or express the effect with one.

### E0402 `motion-invalid-timing`

A timing field is outside its closed set: `duration` (a positive Int of ms or `fast`/`normal`/`slow`), `easing` (`linear`/`ease`/`ease-in`/`ease-out`/`ease-in-out`), `iteration` (a positive Int or `infinite`), `direction` (`normal`/`reverse`/`alternate`/`alternate-reverse`) — or the field name itself is unknown. A number written with a point is a `Float` ([language.md](./language.md)), so `duration: 300.0` and `iteration: 2.0` are outside the set as `1.5` is.

> `motion "<name>": easing must be one of …`

**Fix**: Use a value (or field) from the closed set.

### E0403 `motion-malformed`

A `motion` is missing its `keyframes` record, or the keyframes lack a `from` / `to` stop (or use a stop other than `from` / `to`).

> `motion "<name>" keyframes must include a "to" record`

**Fix**: Provide `keyframes: {from: {…}, to: {…}}`.

### W0227 `transition-without-key` (warning)

The rows of a `for` have a `transition`, and only their order tells them apart.

> `The rows of this "for" have a transition and no key, so they are told apart by their order: whichever is removed, the last one plays out. Give the row a key of its own, such as {key: <bind>.id.show} (see docs/spec/style.md)`

```kumiki
tile Todos = column(for t in todos card(text(t.title)) {transition: "fade"})
```

A loop gives each row a key made of what its element shows ([Runtime §10.3.10](./runtime.md#_10-3-10-stable-tile-identity)). A record, a `Map`, a `Set` and a variant's payload show nothing, so rows that differ only there are the first, the second and the third one. Remove the first of three and the two that are left take the first two elements: the text moves up, and the third element fades out ([Style §4.9](./style.md#_4-9-animation)).

It is reported at the `for`, where the `transition` is on the row itself: on the call the `for` renders, on a branch of a `when`, an `if` or a `match` there, or on the root of the user tile that is called. An element that shows all of itself, such as a `Text`, an `Int` or a variant with no payload, needs no key. A list written out in the `for` is not reported, since no row of it is ever removed.

It is a warning, because the rows are right once the transition has ended.

**Fix**: Give the row a key that stays with its element: `{key: t.id.show, transition: "fade"}`.

### W0228 `icon-set-missing` (warning)

The program names a built-in icon, and the toolchain cannot read `@kumikijs/icons`.

> `the built-in icons could not be read, so this icon, and every other that no theme.icons names, is drawn as its name in brackets: <reason>`

The set is the one the project installs itself, or the one the toolchain brings ([Style §4.8.1](./style.md#_4-8-1-built-in-set)). `<reason>` is the error of reading it: the package is not found, or the one the project has does not load or lacks the file it names, which is then given by its path.

It is reported once, at the first `icon` whose literal name is in no `theme.icons` block. A program that names only icons of its themes is not reported.

It is a warning, because the app runs and only the icons are lost. Under `--strict-icons` each of the names is an [E0704](#e0704-unknown-icon) too.

**Fix**: Install the Kumiki packages again, install `@kumikijs/icons` in the project, or register the names in `theme.icons`.

## E06xx — reducer Write Rules

### E0601 `duplicate-write`

Within the same reducer, the same slot path shape (lvalue shape) is written more than once. This violates the one-write-per-reducer rule (at path-shape granularity).

> `Slot path "<shape>" is written more than once in this reducer`

**Note**: The granularity is **path shape**. `issues[id].status` and `issues[id].updatedAt` are considered different shapes and can coexist, but double assignment to `count` is forbidden.

### E0602 `unassignable-member`

An lvalue step names no place in its receiver: a **stdlib member** where a field was expected, or an **index into a receiver that is neither a `Map` nor a `List`**. The lvalue step set is closed ([Language §1.6.3](./language.md#_1-6-3-lvalue-semantics)) — a field, an index into a `Map` or a `List`, and `.get` on an `Option` / `Result` — so neither can be written through. A member segment would become a literal key and the write would replace the slot with a record: `name.length := 9` on a `Text` left the slot holding `{"length": 9}`.

> `Cannot assign through ".<member>": it is a member of "<T>", not a field`

`.get` is the exception, and only where §1.6.3 defines it. On a receiver that does not unwrap — a `Map`, a `List` — `.get` is a member like any other and reported the same way.

The name is dispatched, not reserved: a record that declares a field named `length` is still written through it. Conversely a record does not declare `.show`, so the dispatch falls through to the stdlib and `rec.show := "x"` is E0602 like any other member.

For a member, E0602 says the name **is** a member of this receiver, so it is only raised when that sentence is true. A name that is not a member here is [E0108](#e0108-undef-member) instead, on both sides of `:=` alike: one the receiver simply does not have (`name.frist`), and one that belongs to another receiver — `.abs` is a method of `Int` / `Float`, so on a `Text` it is undefined rather than unassignable. A receiver whose type cannot be decided, such as an opaque type parameter, raises neither, exactly as on the read side: a false error on a dynamic receiver is worse than the silence.

A union has no member table, so a step on one is judged by its name. A union's members ([E0108](#e0108-undef-member)) are `show`, the `is-` member of each `Option` or `Result` tag it names, and the other members of `Option` or `Result` where every variant is one of that type's tags. One of them dispatches on the variant the value holds when it is read, and the read is not reported. A member is never a step of a path except `.get`, though, and a union has no fields, so the write is this error: with `type U = A(Int) | Z`, `u.show := 1`, `u.show["k"] := "x"` and `u.show[0] := "x"` are each one E0602 at the member, and so is `o.is-ok := true` on `type Outcome = Ok(Int) | Fail`. Without it the write added a key named for the member to the variant the value holds. `.get` is a step on a union that has it, as on the `Option` or `Result` the union reads as, and is not reported. A name that is no member of the union, such as `u.length` or `u.get` on `U`, is E0108 instead, read or written. Without it, with `type O = Some(Int) | Other(Int)`, `o.get := 9` replaced the whole of an `Other(5)` with `9`.

> `Cannot assign through ".<member>": "<U>" is a union, and a union has no fields — write it whole, as the variant it now holds`

What a variant's payload declares changes neither error: a member's name written on a union is this error even when a payload declares it as a field (`p.is-ok := true` on `type P = Ok({is-ok: Bool}) | Z`), and a name that is no member of the union is [E0108](#e0108-undef-member) on it, whatever its payloads declare (`p.length := 1` on `type P = A({length: Int}) | Z`).

For an index, E0602 is raised when the receiver's type is known and is neither a `Map` nor a `List` — declared directly, through an alias or `nominal`, or reached through a field, a `List` element, a `Map` value or `.get`. An index names a place — an entry of a `Map`, a position of a `List` — and nothing else has one. A Set has membership and no places, so `tags[x] := v` has nowhere to land:

> `Cannot assign through an index into "<T>": a Set has members, not places — use .add / .remove / .toggle`

Nor do a record, a scalar, an `Option`, a `Result`, a `Tuple` or a union:

> `Cannot assign through an index into "<T>": an index names a place only in a Map or a List`

Both messages name the receiver's type as the program writes it: a slot declared `Tags`, on `type Tags = Set(Text)`, is `"Tags"`, and one declared `Set(Int)` is `"Set(Int)"`.

A union is judged here for every index, while a field or member step on one is judged by its name alone ([E0108](#e0108-undef-member)): the member table has no row for a union, but whichever variant a union value holds, it is neither a `Map` nor a `List`. The error is at the step, with no type mismatch behind it: past a step that names no place the path has no type, so neither the steps after it nor the right-hand side is checked against one. Without this check the write passed silently: `r["a"] := "oops"` on `type R = {a: Int}` passed `check` and stored the Text in the Int field, while `r.a := "oops"` is [E0201](#e0201-type-mismatch), and on an `Int` or a `Text`, `n[0] := v` panicked at run time while `n["a"] := v` replaced the slot with the record `{"a": v}`, as a member write did. On a record or a `File`, a key written as a literal that names one of its fields is answered with that field's step, `— write the field step ".a"`. A receiver whose type is not known — a type name that resolves to nothing — raises nothing; the name is [E0117](#e0117-undef-type) where it is written.

A read `tags[x]` from a Set takes the same step and has nothing to answer either; it is [E0232](#e0232-index-into-set). So does a read from a scalar, an `Option`, a `Result`, a `Tuple` or a union, `n[0]`, which is [E0238](#e0238-unindexable-read).

A **`bind=` target** is written through the same way — it is the place the control writes to ([Forms §5.1](./forms.md#_5-1-two-way-binding-of-individual-inputs)) — and its steps are a path's, written without parentheses. A step written as a call names the value the call answers, not a place, so it is E0602 at the start of the target, on any receiver:

> `Cannot bind through ".get()": a bind target is a path, and a call is not a step of one — the unwrap step is written ".get"`

Without this check the bind was dropped whole: `input(bind=d.get().title)` passed `check` and `build` and rendered an input bound to nothing. The unwrap step is `.get`, in a bind as on the left of `:=` — where `d.get().title := v` does not parse, since a path step is an identifier ([Language §1.6.1](./language.md#_1-6-1-syntax)).

A step written as a member, without parentheses, is judged as the same step on the left of `:=`, with the same two messages, `bind` for `assign`. Its E0602 is at the start of the target, where the `:=` side's is at the member. A member of the receiver, any but `.get` where it unwraps, is the first:

> `Cannot bind through ".<member>": it is a member of "<T>", not a field`

A member on a union, any but `.get`, is the second:

> `Cannot bind through ".<member>": "<U>" is a union, and a union has no fields — write it whole, as the variant it now holds`

Without this check the member became a field of the bound slot: `input(bind=count.show)` on an `Int` passed `check` and `build`, and typing `7` left `count` holding `{"show": "7"}`. Only the first step that names no place — a call, a member or an index — is reported; the steps after it have nothing to step into. That E0602 is the one report at the target: a target that names no place has nothing for the control to read or write, so neither the read's error there — [E0213](#e0213-call-arity-mismatch) for a member written without the arguments it takes, as in `input(bind=title.split)` — nor a check of the bound type against the control — [E0226](#e0226-input-bind-type) on an `input`, [E0201](#e0201-type-mismatch) on a `check`, a `switch`, a `radio`'s `value=` or a `select`'s option — is added. A name the receiver does not have is the read's [E0108](#e0108-undef-member), since the control shows its target before it writes one.

An index step of a bind target names the place it names on the left of `:=` — a `List` element, a `Map` entry — so an index into a record or a `File` whose key names one of its fields, or into a record by a computed `Text`, is E0602 there too, at the start of the target. The message is the second index message above, with `bind` for `assign`:

> `Cannot bind through an index into "<T>": an index names a place only in a Map or a List`

An index into any other receiver with no places is the read's code there instead — [E0232](#e0232-index-into-set) into a `Set`, [E0238](#e0238-unindexable-read) into a scalar, an `Option`, a `Result`, a `Tuple` or a union: the control shows its target before it writes one, and that read is reported once. So is an index into a record or a `File` whose read is refused: `bind=r["nope"]` is [E0108](#e0108-undef-member) and `bind=r[0]` E0238.

**Fix**: For a member, write the value the member would have derived — `name := "some text"` rather than `name.length := 9` — or, if the receiver is a record, use a field that exists. On a union, write the value whole, as the variant it now holds: `u := A(n)`. For a Set, change membership instead of indexing: `tags := tags.add(x)`, or `.remove(x)` / `.toggle(x)` in its place ([Standard Library §2.2.2](./stdlib.md#_2-2-2-set-t)). For an index into anything else, write the step that names a place: a record's field as `r.a := v`, an `Option` / `Result` payload through `.get` (`o.get := v`, which writes nothing on a `None` or an `Err`), and any other value whole (`n := v`). To write an `Option` / `Result` value whatever it holds, replace it whole: `o := Some(v)`, `res := Ok(v)`.

## E07xx — Opt-in Checks (a11y, strict-icons, testing-DSL invariants)

A band for checks that are **off** unless an explicit `strict*` opt-in turns them on, plus the ones that guard invariants of the testing DSL itself. There is no warning tier here: without the matching flag `check()` filters the `strict*` codes out entirely, so they neither print nor affect the exit code; with it they are errors. Testing-DSL codes are always active, because they only fire inside `test` / `episode-test` / `property-test` bodies.

a11y checking is enabled via `check(program, { strictA11y: true })`.

### E0701 `a11y-button`

> `button must have text or aria-label`

### E0702 `a11y-image`

> `image must have an alt`

### E0703 `a11y-link`

> `link must have inner text or aria-label`

`aria-label` and `alt` count in either spelling, a named argument (`button(aria-label="Close")`) or the props block (`button() {aria-label: "Close"}`): a named argument is a prop wherever it is written ([Language §1.7.1](./language.md#_1-7-1-syntax)), and both put the attribute on the element. Where both are written, the props block's is the one read, as it is the one rendered. Each check reads whether one is written, not its value, so `""` and a value read from a slot count too. The value is a `Text` ([Standard Library §2.3.11](./stdlib.md#_2-3-11-prop-types)): any other, such as `button(aria-label=42)` or a variant, is [E0201](#e0201-type-mismatch) at the value, and the element is not reported here as well, since a name is written. A `when` or `for` written as the argument (`button(aria-label=when(c, text("x")))`) is a tile, not prop data, and renders no attribute, so it does not count; a prop cannot hold a tile, so it is [E0201](#e0201-type-mismatch) as well.

A `button`'s `text` counts in either spelling the same way: `button(text="Go")` and `button() {text: "Go"}` both render the label that names the button, and a `when` or `for` written as it does not count.

**Fix**: Provide visible text, or an `aria-label` / `alt`. For general guidance on forms, see [Forms](./forms.md).

### E0705 `a11y-label-for`

> `label for="<x>" names no tile — no id="<x>" in this program`

A `label {for: "<x>"}` whose literal target matches no `id="<x>"` / `{id: "<x>"}` anywhere in the program. Such a label labels nothing: clicking it focuses no control, and a screen reader announces the field as unnamed — while the source reads as if the association were made.

Only literals are resolved, on both sides. A `for` that is itself an expression is never looked up, and an id built at runtime (`{id: "row-" + t.id}`) is not part of the domain — the same literal-only discipline [E0704](#e0704-unknown-icon) applies to icon names.

That second half has a consequence worth stating: a **literal** `for` against a **computed** id is reported. It is the right report — one literal name cannot address a control per row — but the fix is not "add an id".

**Fix**: Give the control the id the label names, or correct the name. Where the id is built per row, build the `for` the same way (`label(text="Name") {for: "row-" + t.id}`) — a computed `for` is not looked up, because the pair is undecidable at check time. See [Forms](./forms.md).

### E0706 `a11y-control`

> `<tile> must have an aria-label, or an id that a label {for: …} names`
>
> `<tile> must have a label, an aria-label, or an id that a label {for: …} names`

A control that nothing names. A screen reader announces it by its kind alone ("edit text"), and a text beside it is not read as its name. A `placeholder` does not count: it is a hint, and it is gone once the user types.

Every control takes an `aria-label`, or an `id` that a `label {for: "<id>"}` names. A click on that label focuses the control, and toggles a `check`, a `radio` or a `switch`. These three also take a `label` prop of their own, the text beside the box, which the second form lists. An `aria-labelledby`, and an `aria` map with a `label` or a `labelledby`, count as an `aria-label` does. An `input` of type `hidden`, `submit`, `reset`, `button` or `image` is not checked, nor is one whose `type` is computed, unless a branch of it is a literal of another type.

Only a control that certainly has no name is reported. A computed `id` or `aria` map is not looked into, and while any `for` of the program is computed, a control with an `id` is not reported, since that `for` may be the one that names it. A name written at a user tile's call site is merged onto the control at the root of the tile, or of the `error-boundary` fallback that renders in its place ([Language §1.7.3](./language.md#_1-7-3-event-handler-props)), so where some call site writes one, or an `id`, that control is not reported.

**Fix**: Name the control: `row(label(text="Email") {for: "email"}, input(bind=email, id="email"))`, `check(bind=done, label="Done")`, or an `aria-label` where the page shows no text for it.

Strict-icons checking is enabled via `check(program, { strictIcons: true, iconNames })`.

### E0704 `unknown-icon`

> `Unknown icon name "<x>" — not in @kumikijs/icons or any theme.icons block`

A literal `icon(name="<x>")` or `icon() {name: "<x>"}` reference whose name is not in the `iconNames` set passed to `check()` (the names of `@kumikijs/icons`, for the toolchain) and is not declared in any `theme.icons` block in the source. Dynamic `icon(name=<expr>)` calls are never checked — the name is unresolvable at check time and falls through to the runtime placeholder (see [Style §4.8.4](./style.md#_4-8-4-strict-mode)).

**Fix**: Correct the typo, register the custom path in `theme.icons`, or, for a built-in name the set has gained since, update Kumiki.

Testing-DSL invariants (currently E0712 to E0718; E0710–E0719 reserved for this purpose) fire only inside test-family definitions and do not require an opt-in flag.

### E0712 `episode-mock-invalid`

An `episode-test` `mocks` record binds an effect to a policy value that is not one of the four accepted forms: the bare identifiers `from-log` (replay recorded outcomes) and `ignore` (skip the effect entirely), or the constructor calls `ok(...)` (return a canned success payload) and `err(...)` (return a canned failure). Any other value — a typo like `from_log`, an arbitrary expression, or a bare reducer name — has no defined lowering in codegen and will trigger a loud `Error` at build time. The purpose of E0712 is to surface that failure earlier, at `check` time, with a source position that points at the offending value — instead of a codegen-stage throw whose stack points at the compiler.

> `` Mock for "<name>" must be `from-log`, `ignore`, `ok(...)`, or `err(...)` ``

**Fix**: Replace the mock value with one of the four accepted forms. Use `from-log` to replay from the recorded episode, `ignore` to no-op the effect, `ok(<value>)` to force a success payload, or `err(<value>)` to force a failure. See [episode-test](./testing.md).

### E0713 `test-shape-invalid`

A test-body position holds a value whose shape the lowering does not read, and whose fallback is no failure that names it: the test silently asserts something else, or nothing.

Four kinds of position have one today:

- A `reducer-test`'s `given.mocks` binds an effect to something other than `ok(...)`, `err(...)` or `delay(<ms>, ok(...)|err(...))`. `mockScriptJs` answers anything else with `{outcome: "ok", value: null}`, so a mock written to drive the failure path drove the success one — and a test asserting what happens when an effect fails passed, permanently, having never failed it. A `delay` with other than two arguments, and an `ok` or `err` with other than one, is [E0213](#e0213-call-arity-mismatch) instead: its form is one the lowering reads, with the wrong number of arguments ([Testing §8.5](./testing.md#_8-5-effect-mock)). ([E0712](#e0712-episode-mock-invalid) is the same rule for an `episode-test`, whose vocabulary also includes `from-log` and `ignore`.)
- An `expect.effects` that is not a list. `effectListJs` lowers a non-list to `[]`, which is not an absent assertion but the assertion *no effects were emitted* — so `effects: persist(count)`, a forgotten pair of brackets, passes against a reducer that emits nothing, and the effect named inside it is never resolved.
- An `expect.effects` entry that names no effect: a literal (`5`, `"persist"`), a record, a list, an operator expression, a member read or an `if`. `effectListJs` lowered it to an expected effect called `?`, which no reducer emits, so the test failed whatever the reducer did, at `diff at:  effects[<i>].effect` when the slots matched and the counts agreed, as if the reducer were wrong. An entry is an effect's name, bare or called and whatever its case ([Testing §8.2.1](./testing.md#_8-2-1-syntax)); a name that is no effect is [E0104](#e0104-undef-effect-init-not-effect-call), a `null` entry is [E0235](#e0235-null-value) and a wildcard written as the whole entry is [E0109](#e0109-test-wildcard-misuse), and none of them is also E0713 at `check`. Codegen lowers neither the `null` nor that wildcard, and throws the E0713 message for each.
- A position read as a record of named parts that holds something else: a test's `given`, a `reducer-test`'s or `episode-test`'s `expect`, an `episode-test`'s `mocks`, the `mocks` and `event` sections of a `given`, and the slot → value sections: a `given`'s `slots`, a `reducer-test` `expect`'s `slots`, and an `episode-test` `expect`'s `slots-equal` (which also takes the bare name `from-log`). Every reader asks such a position for its fields, and a name or a literal has none, so the whole clause was read as empty. `given = setup` sets nothing and the reducer runs from the slots' declared defaults, an `expect = 41` asserts nothing, `mocks = 41` scripts nothing, and `given = {slots: 41, …}` with `expect = {slots: 41}` seeds no slot and asserts none, so each test passes against a state or an outcome nobody chose. `{}` is the empty record and is accepted. A `tile-test`'s `expect` is a tile expression and a `property-test`'s `invariant` is an expression, so neither is a record position.

> `` Mock for "<name>" must be `ok(...)`, `err(...)`, or `delay(ms, ok(...)|err(...))` ``
>
> `` `expect.effects` must be a list of effects ``

> `` An `expect.effects` entry must name an effect, `<effect>` or `<effect>(…)` ``

> `` `given` must be a record, `{<section>: …}` ``
>
> `` `expect` must be a record, `{<section>: …}` ``
>
> `` `mocks` must be a record, `{<effect>: <policy>}` ``
>
> `` `given.mocks` must be a record, `{<effect>: <outcome>}` ``
>
> `` `given.event` must be a record, `{type: …, target: …}` ``
>
> `` `given.slots` must be a record, `{<slot>: …}` ``
>
> `` `expect.slots` must be a record, `{<slot>: …}` ``
>
> `` `expect.slots-equal` must be a record, `{<slot>: …}`, or `from-log` ``

E0713 is reported once, at the clause (at the entry, for an `expect.effects` entry), and no name inside it is resolved as a section, so a `tile-test` does not also count its argument as missing. A rule that holds wherever it is written still applies inside: a wildcard in a `given` is still [E0109](#e0109-test-wildcard-misuse), and a `<slots.X>` naming no slot in a `reducer-test`'s `expect` is still [E0103](#e0103-undef-ref-undef-slot).

**Fix**: Write the accepted shape. Every one of these positions also throws at codegen, so a caller that skips `check` gets a named failure rather than a silently rewritten assertion.

### E0714 `test-section-unknown`

A `given` / `expect` key in a test body names no section of that test kind. The sections are a closed vocabulary per kind ([Testing §8.1.1](./testing.md#_8-1-1-the-names-a-test-body-writes)) — `reducer-test` takes `slots` / `event` / `mocks` and asserts through `slots` / `effects` / `panic`, `tile-test` takes `slots` / `in`, `property-test` takes `slots` / `event`, and an `episode-test` asserts through `slots-equal` / `no-panics` / `no-errors` — and the lowering reads each one by name.

A name outside the set was read by nothing and reported by nothing, so the section simply did not happen. That is not a weaker test but a different one, and it passes:

```kumiki invalid
test typo-section =
    reducer-test inc
        given  = {slot: {count: 41}, event: {type: ui.click, target: B}}
        expect = {slots: {count: 1}, effects: []}
```

`slot` instead of `slots`, so the 41 is never set: `count` starts at its declared `0`, `inc` makes it `1`, and the `expect` holds — against a state the author did not choose.

> `` Unknown section "<name>" in a|an <kind> `<given|expect>` — did you mean "<nearest>"? (accepted: <the kind's set>) ``
>
> `` Unknown section "<name>" in a|an <kind> `<given>` — "<name>" is an `expect` section (accepted: <the kind's set>) ``

The accepted set is always named, because it is the answer whenever the nearest name is not one: the vocabulary is three words long, so printing it costs less than a guess, and two equally close names offer nothing at all. A name that is a section of the test's *other* clause — `effects` written in a `given` — is reported as that rather than as a misspelling: the name is right and the place is wrong, which no distance rule can say.

The diagnostic carries the suggested section as `nearestSection`, and `kumiki fix` renames the key to it. The field is absent when the message suggests nothing, and when the key is not the section misspelled or cut short but a longer name that may say something else: `{slots-not: {count: 0}}` is suggested `slots`, and a rename would make the test assert the opposite. It is also absent when the rename would write one section twice ([E0008](#e0008-duplicate-clause-duplicate-key-duplicate-field-duplicate-param-duplicate-variant)): the clause already has the suggested section (`{slot: …, slots: …}`), or two of its keys are nearest to it (`{slot: …, slotz: …}`). So is it when the clause would then hold `panic` beside another section ([E0717](#e0717-test-expect-conflict)). The checker reads nothing inside a section it does not know, so a rename can show it an error there: `kumiki fix` then leaves that key as it is and writes its other patches.

No name *inside* the unknown key is resolved: a name belonging to a section that does not exist would be a second diagnostic at a position that stops existing once the first is fixed. What still reports there is what is wrong wherever it is written — a wildcard in a `given` is [E0109](#e0109-test-wildcard-misuse) in any section, and survives fixing the section name.

**Fix**: Spell the section the way its kind writes it. The accepted set is in the message, and it is the same table `codegen/emit-test.ts` reads a section by — so a section the checker rejects is one nothing lowers, and an `episode-test` `expect` it does not recognise throws at codegen rather than lowering to an assertion about nothing.

### E0715 `for-all-no-generator`

A `property-test` `for-all` variable's type is one the generator cannot build ([Testing §8.3.2](./testing.md#_8-3-2-generators)). Every trial is run on a value of each `for-all` type, built in full; a type with a part the generator has no value for would be handed to the invariant with a stand-in there: the property would be checked over values the program can never hold, and a write of one would fail every trial with a rejection that blames the stand-in rather than the type.

The type holds, somewhere in it, one of:

- a `File` or an `EffectId`. A `File` comes from the platform and an `EffectId` from `emit`; neither has a value to make up. A `FormData` holds one, through its `FileV` variant.
- a recursive type with no finite value — one that cannot be built without another of itself inside it, like `Inf` below. A recursive type with a way to end — a variant without the recursive payload, or an `Option` or a collection holding it — is generated, to a bounded depth.
- a generic that nests a parameter deeper ([Language §1.3.6](./language.md#_1-3-6-invariants)): `type Grow(T) = Stop | Deeper(Grow(List(T)))` hands `T` back as `List(T)`, so `Grow(Int)` holds a `Grow(List(Int))`, which holds a `Grow(List(List(Int)))`, a new type at every step with no one body to step back into. A generic that only swaps or rotates its parameters (`type Alt(A, B) = Nil | Cons(A, Alt(B, A))`) reaches finitely many instantiations, each stepped back into, and one reached again under another argument is a type of its own, entered once. A parameter the body never holds needs no generator: `type Tag(T) = {name: Text}` builds `Tag(File)`.
- refinements that leave no value. Stacked refinements narrow each other — each bound the tighter of the two, a `one-of` keeping only the values the others pass, an `email`, `url` or `uuid` built at a length the others allow — so a stack is refused when nothing passes all of it: `Int where positive where negative`, `Text where len-gt(5) where len-lt(3)`, `Text where email where url`, `Text where uuid where len-gt(36)` (a uuid is 36 characters, an email or a url at least 5), or a `one-of` every value of which another refinement refuses.

```kumiki invalid
type Inf = {v: Int, next: Inf}

slot count : Int = 0

reducer bump on=ui.click(B) do=
    count := count + 1

tile B = button(text="+")

test inf-has-no-value =
    property-test
        for-all   = {x: Inf}
        given     = {slots: {count: x.v}, event: {type: ui.click, target: B}}
        invariant = run-reducer(bump).slots.count == x.v + 1
```

Every `Inf` holds another `Inf`, so there is no first one to build: the field `x` is reported, and no trial is run.

> `` No generator for `for-all` "<name>": "<type>" has none ``
>
> `` No generator for `for-all` "<name>": "<type>" has no finite value ``
>
> `` No generator for `for-all` "<name>": "<generic>" nests a parameter deeper at every step: "<type>" inside "<type>" ``
>
> `` No generator for `for-all` "<name>": the refinements of "<type>" leave no value: <why> ``

`<why>` is one of `none is at least <m> and at most <n>`, `none is at least <m> and at most <n> characters long`, `none is both <a shape> and <a shape>`, `<a shape> is at least 5 characters long`, `a uuid is 36 characters long`, and ``no value its `one-of` lists passes the rest``.

It is reported at the `for-all` field. An error in the type, or in a definition it reaches, is reported by its own code instead, and the field is not asked about its generator as well: a name that resolves to nothing ([E0117](#e0117-undef-type)), a type given the wrong number of arguments, a bare `Tuple` among them ([E0210](#e0210-type-arity-mismatch)), a refinement that cannot be checked ([E0803](#e0803-unimplemented-refinement), [E0804](#e0804-refinement-args-invalid)), or a definition that resolves to itself ([E0009](#e0009-type-cycle)).

**Fix**: Generate a type the property can be stated over — a recursive type given a way to end (`next: Option(Inf)`), the part of a type that does not hold the `File`, or refinements some value passes — or write the case as a reducer-test. Codegen asks the same question, so a caller that skips `check` gets this code as a thrown error rather than a descriptor with a hole in it.

### E0716 `test-event-mismatch`

A test's `given.event` writes a `type` that no reducer it runs runs on, or a `target` that is not what the trigger of the reducer that runs on the event aims at: for a `ui.*` trigger its tile, and for a timer its `name=` ([Testing §8.1.1](./testing.md#_8-1-1-the-names-a-test-body-writes)). Neither field reaches the generated test: the runner applies the test's own reducer and hands it the event's other fields. So such a test passes either way, while it says the reducer runs on an event it does not:

```kumiki invalid
slot status : Text = "idle"

reducer clicked on=ui.click(AddBtn) do= status := "clicked"
reducer oops on=app.error do= status := $event.message

tile AddBtn = button(text="Add")
tile App    = column(AddBtn, text(status))

test oops-as-click =
    reducer-test oops
        given  = {slots: {status: "idle"}, event: {type: ui.click, target: AddBtn, message: "boom"}}
        expect = {slots: {status: "boom"}, effects: []}
```

`oops` runs on `app.error`, and the test says a click runs it. Without the check, it passes, and goes on passing when the trigger changes and the test does not.

> `` `type: <event>` is not the event reducer "<reducer>" runs on, `<trigger>`: write `type: <its event>`, or leave `type` out ``
>
> `` `target: <tile>` is not the tile reducer "<reducer>" runs on, `<trigger>`: write `target: <its tile>`, or leave `target` out ``
>
> `` `type: <event>` matches none of the events the invariant's reducers run on ("<reducer>" on `<trigger>`, …): write one of them, or leave `type` out ``
>
> `` `target: <name>` is not the timer reducer "<reducer>" runs on: write `target: <its name>`, or leave `target` out ``
>
> `` `target: <name>` is not the timer reducer "<reducer>" runs on, which has no `name=`: leave `target` out ``

The event is the same when its head and name are: `ui.click`, `app.error`, `persist.err`, `timer`. A tile or route event is also held to the tile or pattern both name, and one written without its argument (`type: tile.mount`) is that event for any. `<trigger>` is the trigger as `on=` writes it, without an effect outcome's binds or a timer's arguments; `<its event>` is the form a test writes, so a ui trigger's tile goes in `target`, not in `type`. The reducers are a `reducer-test`'s target, or those a `property-test`'s invariant runs; an invariant that runs none holds the event to nothing. `target` is held to the one reducer that runs on the event, which is the reducer the test runs where `type` is left out, and to none where several do. For a `ui.*` trigger it is the trigger's tile, any tile for `on=ui.click(_)`, or a tile that renders a handler for the event naming the reducer (`tile Plus = button(onClick=tap)` for `on=ui.click(Sink)`); a trigger's `#id` is not written in a test, and with `type` left out a tile the program does not have is [E0105](#e0105-undef-tile). For a timer it is the trigger's `name=`, and a trigger with no `name=` takes no `target`. A `target` given to any other event is not read. When both `type` and `target` are wrong, `type` alone is reported. A test of a reducer the program does not have ([E0102](#e0102-undef-reducer)) is not reported. A `type` already wrong on its own terms is reported for that alone: one naming an undefined effect ([E0104](#e0104-undef-effect-init-not-effect-call)) or tile ([E0105](#e0105-undef-tile)), an outcome the effect does not have ([E0108](#e0108-undef-member)), or no event, such as `null` or a wildcard. A `target` naming an undefined tile is [E0105](#e0105-undef-tile) and is not compared with the trigger, while `type` still is, so for `on=ui.click(B)`, `type: ui.hover, target: Nope` is reported twice: E0105 at `Nope`, and E0716 at `type`.

**Fix**: Write the event the reducer runs on, test the reducer that runs on the event the test writes, or leave `type` out.

### E0717 `test-expect-conflict`

A `reducer-test` without `given.mocks` writes `slots` or `effects` beside `panic` in its `expect`. Such a test runs one reducer, and one that panics commits no slot and emits no effect ([Lifecycle §7.2.2](./lifecycle.md#_7-2-2-unexpected-errors-panic)), so there is no state to compare.

```kumiki invalid
slot count : Int = 0

reducer inc on=ui.click(B) do= panic("overflow")

tile B   = button(text="+")
tile App = column(B, text(count.show))

test boom =
    reducer-test inc
        given  = {slots: {count: 0}, event: {type: ui.click, target: B}}
        expect = {panic: "overflow", slots: {count: 99}}
```

`inc` writes no 99, and no other reducer runs.

> `` `<section>` has nothing to compare beside `panic` without `given.mocks`, since a reducer that panics commits nothing: remove `<section>`, or remove `panic` to expect the state of a run that does not panic ``

It is reported at the key of each such section. What the section holds is still checked as it is without `panic`, since removing `panic` is one of the two fixes.

**Fix**: Remove `slots` and `effects` to expect the panic, or remove `panic` to expect the state of a run in which no reducer panics.

With `given.mocks` ([Testing §8.5](./testing.md#_8-5-effect-mock)) the other reducers of the loop commit theirs, so `slots` and `effects` may stand beside `panic` and hold what they leave ([Testing §8.2.4](./testing.md#the-state-a-panic-leaves)).

### E0718 `test-expects-nothing`

An `expect` writes a value under which its key does not check what it is there to check. E0718 reports two:

- An `episode-test`'s `no-panics` or `no-errors` with a `Bool` other than the literal `true`. Each key asserts one thing, and `true` is how it is written: `no-panics: false` neither expects a panic nor forbids one ([Testing §8.6](./testing.md#_8-6-episode-replay)). A value that is not a `Bool` is [E0201](#e0201-type-mismatch).
- A `reducer-test`'s `panic: ""`. The test passes when the panic's message contains the text, and every message contains the empty one, so any panic would pass ([Testing §8.2.4](./testing.md#_8-2-4-expecting-a-panic)).

```kumiki invalid
test replay-checkout =
    episode-test
        load   = "checkout.jsonl"
        mocks  = {}
        expect = {slots-equal: from-log, no-panics: false}
```

> `` `<no-panics|no-errors>` asserts nothing unless it is `true`: write `<key>: true`, or leave `<key>` out ``
>
> `` `panic: ""` passes on any panic, since every message contains the empty text: write a part of the message ``

Only a literal `""` is known to be empty here. An `expect.panic` that evaluates to it fails its test at `diff at: (panic)`.

**Fix**: Write `true`, or a part of the message. To allow what `no-panics` or `no-errors` forbids, leave that key out; `slots-equal` still compares the slots the replay ended with.

## E08xx — Runtime Hazards

A band for statically catching, at the `check` stage, "code" that passes type checking but breaks at runtime. For the three-layer verification model, see [The Three Layers of Tooling Verification](./testing.md#_8-10-the-three-layers-of-tooling-verification).

### E0801 `undef-method`

A call `value.method(…)` names a method no type has: a misspelling (`.fitler`), or a name of another language (`.toUpperCase`). A method that another type has is [E0108](#e0108-undef-member).

> `There is no method ".<name>"`
>
> `There is no method ".<name>" — did you mean ".<method>"?`
>
> `There is no method ".<name>" — write "<expression>"`

The suggestion is a field or a method of the receiver: the one with a close name, or the one [another language's name](#names-of-other-languages) stands for. `(…)` after the name says that it takes other arguments than the ones written. The arguments of the call are checked, except that `$1` and `$2` in them are not reported: what they stand for is the method's to say.

It is not reported when the chain the method ends starts at an undefined name, such as `math.floor2(1)` where no `math` is declared. The [E0103](#e0103-undef-ref-undef-slot), [E0116](#e0116-undef-call-undef-variant-undef-qualifier) or [E0117](#e0117-undef-type) on that name is the mistake to fix, and what the name was meant to be decides which methods there are. It is reported where that diagnostic is not: once the name is repaired, and under a narrowing of `kumiki check` that leaves the name out (`--types`, `--effects`).

**Fix**: Write the method that does it ([Standard Library §2.2](./stdlib.md#_2-2-collection-methods) lists them), or write the operation with `.fold` or a `match`.

### E0802 `unimplemented-function`

A call names a function this document describes and the toolchain has no lowering for. Distinct from `E0116`: the name is right, and the call cannot be lowered as written.

> `Function "<name>" is documented but not implemented by the runtime`
>
> `"<T>" has no reading of a text — parse into Int, Float, Time, Bool, Text or Bytes and build it in a fn`
>
> `"<T>" is not a Text, and fresh mints a uuid Text — declare the id nominal Text`

Currently three calls are in this state, one for each message. The first is `trace(label, value)` ([Standard Library §2.4.6](./stdlib.md#_2-4-6-debugging-aids)), in a program that declares no `fn trace` ([Language §1.8.5](./language.md#_1-8-5-calling-from-tile-reducer)). Its specified behaviour is to record into the episode log, and there is no seam from a lowered expression to the mount's episode logger — the fix is a runtime change, not a code-generation case. Reporting it here is what keeps the diagnostic honest in the meantime: without it the call lowers to an undefined global and the program breaks where it is evaluated, with nothing pointing back at the spec.

The second is `T.parse(text)` on a type whose base has no reading of a text — a record, a union, a container, `File`, `EffectId`, `Decoder`, `Unit`, or a `nominal` over one of them. [Standard Library §2.4.3](./stdlib.md#_2-4-3-type-conversion) lists the bases that do. Unlike `trace`, this is not a gap waiting on an implementation: there is no text a record is spelt as, so there is nothing for any lowering to produce, and the message says so rather than calling it unimplemented. The call's type is `Option(T)`, and the lowering used to wrap the raw text in `Some`, so the value a `T` reader unwrapped was a string. A `T` that names no type is [E0117](#e0117-undef-type) instead, a type constructor written without its arguments (`List.parse(t)`, `Box.parse(t)` for a `type Box(T) = …`) is [E0124](#e0124-type-constructor-qualifier) — it is not a type at all, so whether it has a reading never comes up — a `T` whose definition resolves to nothing (an alias of an undefined name, a cycle) is left to the report at that definition, and a `nominal` is judged by its base — `type Cents = nominal Int` parses the way `Int` does.

The third is `T.fresh()` on a type a `Text` does not go into — `Int`, `Bool`, a record, a union, a container, or a `nominal` / `where` over one of them ([Standard Library §2.4.1](./stdlib.md#_2-4-1-id-generation)). `fresh` lowers to one uuid `Text` whatever `T` says, so for any other `T` there is no value it could produce, the way there is no text a record is spelt as. It used to be accepted and left untyped, so the uuid went wherever the call was written: a `type TaskId = nominal Int` id was a string in a place that declares a number, and a `Set(TaskId)` that read it back by its declared key type ([Standard Library §2.2.2](./stdlib.md#_2-2-2-set-t)) answered `NaN`, with `check` and `build` both saying ok. A `T` that names no type is [E0117](#e0117-undef-type), a type constructor without its arguments is [E0124](#e0124-type-constructor-qualifier), and `Duration` / `EffectId` / `Bytes` / `Decoder` are [E0116](#e0116-undef-call-undef-variant-undef-qualifier), each ahead of this.

**Fix**: Remove the call. Nothing in the language is blocked on `trace` — it is a debugging aid. For `T.parse`, read the text into a type that has a reading (`Int.parse`, `Text.parse`, …) and build the `T` from that in a `fn`. For `T.fresh()`, declare the id `nominal Text` — an id is a name, not a quantity — or, when the number is the point, keep a counter slot and build the next id from it.

### E0803 `unimplemented-refinement`

A `where` refinement names a predicate [§1.3.3](./language.md#_1-3-3-registered-refinement-predicates) registers and the toolchain does not lower to a runtime check. The companion to `E0802`, one layer down: the name is right, and the gap is on the implementation side.

> `Refinement "<pred>" is documented but not enforced by the runtime`
>
> `Refinement "<pred>" is not a registered predicate`
>
> `Refinement inside <slot "<slot>" | Decoder.Json(<T>)> is not enforced by the runtime: "<T>" applies itself to a growing argument more than 32 levels deep`

The second message answers a predicate the table does not hold at all. The parser rejects such a name before the checker sees it, so it reaches this code only through an AST built by hand — which is how the compiler's own test drives the diagnostic.

The third is a refinement the toolchain *can* lower, at a position it cannot reach. A predicate written inside the type of a slot or of a `Decoder.Json(T)` is checked by a walk of the value, which lowers each type it reaches to a check shared by every walk that reaches the same type, and runs a chain of definitions as one loop over their checks ([§1.3.3](./language.md#_1-3-3-registered-refinement-predicates)). A generic that applies itself to a growing argument — `type T(A) = {v: A, next: Option(T(List(A)))}` on `slot t : T(Text where nonempty)` — is a new type at every level, so every level needs a check of its own. Past 32 levels the lowering stops, and what lies beyond would be a check that silently passes. Unlike the first two, this one is reachable from source; the fix is a type that does not nest itself in a growing argument, or a slot or a decoder whose type carries no refinement along it.

**No predicate is in this state.** The check exists because of what the alternative was: `refinementToJs` used to end in a `default` arm that lowered anything it did not implement to `(_v) => true`, so seven of the twelve registered predicates reached the runtime as a check that cannot fail — `slot n : Int where positive` accepted `-7`, and `error(field=n)` on it rendered nothing. A refinement is specified as a check the value passes on its way into the slot ([Forms §5.6](./forms.md#_5-6-validation-strategy), [Runtime §10.3.3](./runtime.md#_10-3-3-batching)), so a predicate with no lowering is the document promising something the program does not do — and nothing said so. The parser accepts exactly the names the lowering table holds, which is what makes this unreachable from source today; a predicate added to §1.3.3 without one lands here, at build time, instead.

**Fix**: Implement the lowering, or use a predicate that has one. A refinement is a guarantee the runtime keeps, so there is no third option — reaching for a predicate the toolchain cannot check means the value has to be validated where it enters the program (a `fn` over the parsed input, a reducer guard) instead.

### E0804 `refinement-args-invalid`

A registered predicate is written with arguments it cannot be built into a check from, or over a base type it cannot test.

> `Refinement "<pred>" takes <n> argument(s) but got <m>`
>
> `Refinement "<pred>" takes <what> but argument <i> is <given>`
>
> `Refinement "<pred>" needs at least <min> value(s) but got <n>`
>
> `Refinement between(A, B) has a lower bound above its upper bound, so no value satisfies it`
>
> `Refinement regex("<p>") is not a pattern: <reason>`
>
> `Refinement len-lt(0) is shorter than every text, so no value satisfies it`
>
> `Refinement "<pred>" tests <text | a number | text or a number> but is written over <base>, so no value satisfies it`
>
> `Refinement "one-of" lists <literal> (argument <i>) but is written over <base>, so no value equals it`
>
> `Refinement "<pred>" tests <what> but <G(args)> applies it over <base>, so no value satisfies it`

An argument is named as written, its sign included: `len-eq(-9007199254740993)` names `-9007199254740993`, not the number it was read as.

The arity and the shape of each argument are in the table at [§1.3.3](./language.md#_1-3-3-registered-refinement-predicates). A refinement **no** value can satisfy is the same defect as one **every** value satisfies — both take the slot's guarantee away from the program that relies on it — and an argument that is not what the predicate takes produces one or the other: `between(5, 1)` and `len-eq(2.5)` refuse every value, `len-gt(-1)` accepts every one (`v.length > -1` is true of `""`), and `one-of()` has nothing to admit. `between(0, "x")` is the sharpest case: the emitted check used to read `v >= 0 && v <= x`, whose second half is not a comparison against a bound but a reference to a name nothing declares, so the first write or the first `error(field=…)` render threw a `ReferenceError`. `len-lt(0)` takes a legal count and still refuses every text, since no length is below zero.

A length written with a point is no count, whatever number it is read as: `len-eq(2.0)` is reported as `len-eq(2.5)` is, and the message shows the argument as written (`argument 1 is 2.0`), since `2.0` is a `Float` ([language.md](./language.md)).

The base is the other half of the same rule. Every predicate tests one shape of value and answers `false` for any other ([§1.3.3](./language.md#_1-3-3-registered-refinement-predicates)), so one written over a base of another shape refuses **every** value: `slot name : Text where positive` passes nothing, and each write to it discards its reducer's batch. What each predicate needs:

| Predicate | Tests | Base it needs |
|---|---|---|
| `nonempty`, `len-eq`, `len-lt`, `len-gt`, `email`, `url`, `uuid`, `regex` | text | `Text` |
| `between`, `positive`, `negative` | a number | `Int`, `Float` or `Time` |
| `one-of` | equality with one of its literals, strictly | `Text` for text literals; `Int`, `Float` or `Time` for numeric ones |

`one-of` lowers to a strict membership test, so each literal has to be a value of the base: `Text where one-of(1, 2)` lists choices no text equals, and a `Bool`, a record or a union has no literal at all. A list with one wrong literal among right ones is reported too — that choice can never be taken.

The base is read through the chain the refinement is written on — an alias, a `nominal`, an earlier `where` — so `type Handle = nominal Text` under `where positive` is reported and a `nominal Int` under `where between(0, 9)` is not. A record, a union or a container is not a base either family tests, and neither is an abstract handle type such as `EffectId`: whatever represents it at runtime, a program has no value of it the predicate is a question about.

A type parameter says nothing about the base on its own, so the definition `type NonEmpty(T) = T where nonempty` is not reported. Its **application** is: the arguments are substituted into the body — through nested applications, record fields and union payloads — and a refinement they put over a base it cannot test is reported at the application, `NonEmpty(Int)` in `slot n : NonEmpty(Int)` or in `type N = NonEmpty(Int)`, and `W(Text)` for `type W(T) = nominal T where positive`. A problem the definition has whatever its arguments are is reported once, at the definition. A problem the arguments bring is reported at the application once for each refinement and base it is put over, however many paths through the body reach that refinement: `type D1(T) = D0(D0(D0(T)))` over `type D0(T) = T where nonempty` gives `D1(Int)` one E0804, not three, while `type P(T) = {a: T where nonempty, b: T where nonempty}` gives `P(Int)` two, one for each refinement.

**Fix**: Write the arguments the predicate takes — numeric bounds for `between`, a whole non-negative count for the `len-*` family, a pattern that compiles for `regex`, at least one literal for `one-of` — and write it over the base it tests, or pick the predicate that tests the base you have (`len-gt(0)` rather than `positive` on a text).
