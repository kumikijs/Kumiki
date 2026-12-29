# Runtime Implementation Guide

For runtime implementers, this defines the compilation pipeline and the execution model.

## 10.1 Compilation Pipeline

Seven stages, each rejecting its own class of error before the next one runs:

| Stage | Produces | Rejects |
|---|---|---|
| parse | AST | — |
| name resolution | resolved AST | `undef-ref`, dangling references |
| type check | typed AST | `type-mismatch`, refinement violations |
| effect analysis | effect-annotated AST | `cap-missing`, direct calls |
| purity check | verified AST | `reducer-side-effect`, `tile-mutation` |
| lower | IR (Kumiki Intermediate Representation) | — |
| codegen | runtime artifacts | — |

Codegen writes four artifacts: the signal graph (JS or WASM), the effect dispatcher table, the episode logger, and the dev-tool trace UI. Errors come back as the structured errors of [AI Editing](./ai-edit.md).

---

## 10.2 IR

The intermediate representation is a **Typed Dataflow Graph**. A node is one of the following:

| Node kind | Role |
|---|---|
| `slot-read` | read from a slot |
| `slot-write` | write to a slot (reducer only) |
| `field-access`, `index` | record/collection element access |
| `op`, `call` | operation / function call (including `fn`-defined functions) |
| `fn-body` | the body of the `fn` layer (pure computation, depends only on arguments) |
| `match` | union branching |
| `if`, `when`, `for` | control |
| `emit` | effect emission |
| `event-source` | the entry point of an event |
| `dom-node` | DOM output node |
| `dom-bind` | slot binding to a DOM node |

Edges are dependencies (dataflow).

### 10.2.1 IR Serialization Format

Debuggable as JSON; in production, CBOR (binary):

```json
{
  "version": "0.1",
  "slots": [
    {"name": "todos", "type": "...", "init": "...", "hash": "..."},
    {"name": "draft", "type": "Text", "init": {"text": ""}, "hash": "..."}
  ],
  "effects": [
    {"name": "persist", "cap": "storage.write", "in": "...", "out": "Unit", "policy": "debounce:300"}
  ],
  "reducers": [
    {
      "name": "addTodo",
      "on": {"kind": "ui.submit", "selector": {"tile": "NewTodoForm"}},
      "do": [
        {"op": "let", "name": "id", "value": {"op": "call", "fn": "TodoId.fresh"}},
        {"op": "slot-write", "lhs": {"slot": "todos", "key": {"var": "id"}}, "rhs": "..."},
        {"op": "slot-write", "lhs": {"slot": "draft"}, "rhs": {"text": ""}},
        {"op": "emit", "name": "persist", "args": [{"slot-read": "todos"}]}
      ]
    }
  ],
  "tiles": [
    {
      "name": "App",
      "body": {"kind": "page", "children": [...]},
      "deps": ["slot:todos", "slot:draft", "tile:TodoList", "fn:matchFilter"]
    }
  ],
  "fns": [
    {
      "name": "matchFilter",
      "params": [{"name": "t", "type": "Todo"}, {"name": "f", "type": "Filter"}],
      "ret": "Bool",
      "body": {"op": "match", ...},
      "hash": "..."
    }
  ],
  "app": {
    "name": "TodoApp",
    "caps": ["storage.read", "storage.write"],
    "routes": {"/": "App", "/404": "NotFound"},
    "init": [{"emit": "loadTodos", "args": []}],
    "theme": "DefaultTheme"
  }
}
```

---

## 10.3 Signal Graph

The runtime generates a **static signal graph** from the IR. It is Solid-style fine-grained reactivity, but in Kumiki the **graph structure is fully determined at compile time** (no signal tracking at runtime).

### 10.3.1 Node Kinds

| Node | Input | Output |
|---|---|---|
| `SlotNode` | – | slot value |
| `ComputeNode` | values of upstream nodes | derived value |
| `BindNode` | values of upstream nodes | DOM operation |
| `EventNode` | DOM event | reducer call |

### 10.3.2 Update Algorithm

```
on reducer execution:
    collect modified slots into Set<SlotId>
    for each modified slot:
        for each downstream ComputeNode/BindNode (precomputed):
            mark dirty
    process dirty queue in topological order:
        recompute ComputeNode
        apply BindNode → DOM mutation
```

Because dependencies are statically analyzed at compile time, the runtime tracking cost is 0.

### 10.3.3 batching

All slot changes within a single reducer execution are treated as **one batch**. Successive changes inside a `for` loop are also the same batch. After the batch is finalized, the signal graph is updated only once.

#### A batch commits all-or-nothing

**Every write** is checked against the target slot's refinement ([Registered Refinement Predicates](./language.md#_1-3-3-registered-refinement-predicates)) — not just the value the slot ends the batch on. The refinements are the ones the slot's *type* carries along the chain it denotes — an alias, a `nominal` wrapper, a `where`, a generic that hands a parameter back (`NonEmpty(Text)` on `type NonEmpty(T) = T where nonempty`) — the standard library's own declarations included: `slot e : Email` is checked by `email` exactly as `slot e : Text where email` is, because `Email` is a refined nominal the standard library declares ([Domain Types](./stdlib.md#_2-1-3-domain-types-provided-by-the-standard-library)). A refinement written **inside** the type is checked too, at the path it is written at ([§1.3.3](./language.md#_1-3-3-registered-refinement-predicates)): on `slot form : {email: Text where email}`, `form.email := "nope"` and `form := {email: "nope"}` are both rejected, and so is a union payload or a container element that fails its own predicate. A type carrying several predicates is checked against all of them, and the rejection names the first one the value fails, in the order §1.3.1 gives them ([§1.3.1](./language.md#_1-3-1-syntax)). If **any** write is rejected, the whole reducer application is discarded: no slot is written, no `emit` is dispatched, no `stop-timer` runs, and no re-render is triggered.

Per-write rather than per-batch, because a batch is a map and only remembers the last value assigned to each slot. A `for` loop that leaves the slot's range and comes back would end on a legal value, and the illegal one it passed through — readable by every later statement, as below — would never be seen:

```kumiki fragment
reducer drift on=ui.click(Btn)
    do= for d in [1, 1, 1, 1, -1, -1, -1, -1] { count  := count + d    # reaches 4
                                                mirror := mirror + count }
```

This is **not** a panic — the app stays interactive, slots are untouched, and `app.error` does not fire — but it is never silent. The runtime reports

```
[kumiki] reducer "bump" was rejected: slot "count" cannot hold 4 (between(0, 3)). No slot was written and no effect was emitted.
```

— or, for a predicate written inside the slot's type, with the path to where it failed, `slot "form" cannot hold {"email":"nope"} (email at .email)`; what a `volatile` slot refused is `"[volatile]"`, with no path — via `console.error`, the same channel and contract as an unhandled effect error ([Standard Capabilities](./stdlib.md#_2-5-standard-capabilities)), so the verification tiers (`smoke` / `runScenario` / e2e) all flag it.

The rule exists because the alternative — skipping only the rejected slot and writing the rest — half-applies the reducer, and lets a value the slot never took escape into a sibling slot, since statements later in the body read the batch under construction:

```kumiki fragment
type Small = nominal Int where between(0, 3)
slot count : Small = 0
slot mirror : Int  = 0

reducer bump on=ui.click(Btn)
    do= count  := count + 1      # at the ceiling, this value is rejected
        mirror := count          # ...and must not be readable here
```

A reachable bound is the program's business, not the runtime's. Write the guard:

```kumiki fragment
reducer bump on=ui.click(Btn)
    do= if count < 3 then count := count + 1
```

A value from outside the program is checked before it reaches a reducer. A response or a stored value that `Decoder.Json(T)` decodes to a value that is no `T`, of another shape or one `T`'s predicates refuse, is the effect's `.err` ([§6.1.4](./http.md#_6-1-4-the-decoder-type), [§6.7.2](./http.md#_6-7-2-the-declarations-localstorage)), so the program's `.err` reducer handles it. Otherwise it would be an `.ok` whose writes this rule discards, together with everything else the reducer did, such as ending a loading state.

Two things a refinement does **not** gate:

- **The declared default.** `slot email : Text where email = ""` starts out holding a value its own refinement rejects — that is what makes `error(field=email)` show a message on a pristine form ([Error Display](./forms.md#_5-7-1-refinement-violation-of-an-individual-field)). A write can put it back, whole or in part ([below](#a-write-may-put-the-default-back)).
- **Two-way `bind`.** Input rejection is per field and never reports ([Handling of refinement](./forms.md#_5-1-2-handling-of-refinement)) — a half-typed value is expected, not a defect. The slot keeps its previous value, the field keeps what was typed, and `error(field=…)` renders the message for what the field shows.

#### A write may put the default back {#a-write-may-put-the-default-back}

A predicate does not refuse what the slot's declared default holds in the same place. So a form is cleared by writing its defaults, in the batch that used what was typed:

```kumiki fragment
slot name  : Text where nonempty = ""    # starts invalid — allowed
slot names : List(Text) = []
reducer add on=ui.submit(NameForm)
    do= names := names.push(name)
        name  := ""                      # back to the default — allowed
```

The place is the one a rejection names: the slot itself, a record's field, a variant's payload while the default is of the same tag, a tuple's item, a List's element at the same index, a Map's entry under the same key. Each is compared on its own, so on `slot form : {title: Text where nonempty, who: Text where nonempty} = {title: "", who: ""}` all of `form := {title: "", who: ""}`, `form.title := ""` and `form := {title: "", who: "Ada"}` are taken. What the default holds elsewhere counts for nothing: `""` in a row added to a `Map` that starts out empty is refused ([Forms §5.2.3](./forms.md#_5-2-3-clearing-a-form-and-adding-an-empty-row)).

The rule is about writes: a reducer's, a `bind`'s and a host's. A value put back still **fails** its refinement, so `error(field=…)` shows its message and a form that binds it is not submitted, as on a pristine form.

A literal written straight into a place that can only refuse it is reported before the program runs ([E0247](./errors.md#e0247-refused-literal)).

#### Writes in a loop {#writes-in-a-loop}

A write leaves the value it changes as it was: a `let`, another slot, an emit's argument and the episode log keep what they were given. The first write a reducer makes to a `Map`, a `Set`, a `List` or a record copies it, and a later write in the same run goes into that copy for as long as nothing else has read it whole. So a loop that fills a collection takes time in proportion to its entries:

```kumiki fragment
reducer index on=ui.click(Btn)
    do= for x in items { byId[x.id] := x
                         ids := ids.add(x.id)
                         groups[x.kind] := groups.get-or(x.kind, []).push(x) }

fn byId(items: List(Item)) -> Map(Text, Item) = items.fold({}, $1.insert($2.id, $2))
```

This holds for a write through a path, for `insert`, `add`, `remove`, `toggle`, `update` and `push` on what the assignment writes to, and for the same methods on the accumulator of a `fold`. Reading one place of the collection (`m[k]`, `m.get-or(k, 0)`), or asking about it (`has`, `size`, `length`, `is-empty`, `contains`), leaves the copy to be written on. Reading it whole (`let before = m`, `emit save(m)`, `m.values`) does not: the next write copies it again, as `before` may not change. The refinements inside the slot's type are checked on what each write puts there, and on the whole value when the batch ends.

#### What follows a committed batch

Once a batch commits, the reducer is recorded on its episode, its emits are dispatched in the order it emitted them, its `stop-timer`s run, the page renders what it wrote, and that render is recorded when the batch changed a slot (the `reducer` and `signal-update` steps of [§10.5.1](#_10-5-1-structure-of-an-episode)). Each of these runs whatever the ones before it threw. When one of them throws, such as the dispatch of an emit or a host's episode logger recording the reducer or its render, the later emits are still dispatched, the timers still stop, and the page still renders. A committed batch is never left half-applied. One render paints at a time: a render asked for while another is painting is done once that one has painted, with what the slots hold by then. A write made while painting that leaves its slot as it is asks for none, and 20 renders in a row are the most one leads to: `console.error` says that a slot is written each time the page is drawn, and the page stays as last painted.

What threw is then handed on, once the rest has run, as a throw past the reducer's body, and so is a throw from the episode logger closing the episode the reducer opened. A throw from the logger opening that episode is handed on the same way, ahead of the others: the reducer still runs, and an episode the logger opened before it threw still closes when the reducer's run ends. On an effect's result each throw is reported as [§10.4.5](#_10-4-5-delivery-of-results) says, and on an `app.error` or `route.error` reducer as its own failure ([lifecycle.md §7.2.3](./lifecycle.md#_7-2-3-the-app-error-reducer), [§7.5](./lifecycle.md#_7-5-404-and-error-pages)). On any other trigger it goes on to whatever ran the reducer, such as the click: the one throw itself, or, when several steps threw, one `AggregateError` holding each throw in order, whose message names each. A reducer that runs inside one of these steps, such as a `tile.mount` reducer the render fires, hands its throws on to that step one by one, so each is still reported on its own.

### 10.3.4 Invariants of DOM Rendering

- **null/undefined child nodes are skipped**. A false branch like `when(false, X)` passes `null` as a child, but `renderTile` ignores it and renders only the siblings
- **`column` / `row` / `card` / `box` / `panel` / `stack` / `region` / `scroll`** are all `<div>`-based containers. `stack` is equivalent to `column` (vertical stack)
- **`fieldset`** is a `<fieldset>`, with the border, padding, margin and min-width a browser gives one reset to `0` so it lays out as the `<div>` containers do; a prop that sets one of them still wins. A `fieldset` with a non-empty `legend` puts it ahead of its children as a `<legend>`, which names the group for assistive technology
- **`grid`** is `display: grid` + a `cols` prop yielding `grid-template-columns: repeat(N, 1fr)` (numeric) or a direct CSS value (string)
- **`divider`** is a standalone `<hr>` element (no children)
- **timer reducer** fires via `setInterval`, and stops via `clearInterval` on the app's `dispose`

### 10.3.5 The bind path of input/textarea/select

You can bind to a **nested lvalue path** like `bind=draft.title` or `bind=rows[i].title` ([Forms §5.1](./forms.md#_5-1-two-way-binding-of-individual-inputs)). The runtime:
- Display: follows `_live[root][...path]` to read the initial value, an index step as the read `rows[i]` does, with its key evaluated on every render
- Change: on an input event, uses `_setPath` to immutably update the root slot, and journals the write as an episode of its own ([§10.5.1](#_10-5-1-structure-of-an-episode))
- Focus restoration: identifies it by putting the full path string (`"draft.title"`, `"rows[0].title"` — an index step as the key it names) in the `data-kumiki-bind` attribute

### 10.3.6 Dynamic theme switching

You can **specify the theme by slot name**, like `app theme = themeName`. The runtime:
- If `app.themeName` does not exist in `app.themes`, reads `_live[app.themeName]` to resolve the theme name
- Re-runs `applyThemeDefaults` at the beginning of each `render()` → changes to the slot value are reflected in the style of the page ([§10.9.1](#_10-9-1-web-component-embedding-definekumikielement)) and the injected base stylesheet
- Repaints the page when the resolved theme differs from the one the mounted tree was painted under. Token props (`bg`, `color`, `pad`, `gap`, `radius`, `shadow`, typography, …) are resolved to literal values when a tile renders, so a tile whose own props did not change would otherwise keep the old theme's values; that pass builds the tree afresh instead of diffing it. Element identity is not kept across a switch: a focused control gets its focus and selection back the way it does after any rebuild, and DOM state no slot holds starts over: a scroll offset, an uncontrolled `<details>`, the text of an unbound input, a file input's selection, playing media, and text a `bind` refused (the rebuilt control shows the value its slot kept, and the field's `error(field=…)` message goes with the refused text). A switch does not replay enter animations: an element it rebuilds that carries `transition` or `motion` shows a one-shot animation's final frame at once, and a repeating one keeps running. Every view of the app, hydrated or not, does the same

```kumiki snippet
slot themeName : Text = "Light"
theme Light = { colors: {bg: "#fff", fg: "#222"}, ... }
theme Dark  = { colors: {bg: "#222", fg: "#eee"}, ... }
reducer toggle on=ui.click(ThemeBtn) do= themeName := if themeName == "Light" then "Dark" else "Light"
app App ... theme = themeName    # ← pass the slot name
```

### 10.3.7 polymorphic collection methods

`.filter` / `.map` / `.get-or`, etc., are type-dispatched at runtime:
- `.filter(pred)`: `Array.prototype.filter` for an Array, the value of a `Some` for an Option, and each entry as one `[key, value]` pair for any other object — a Map, or a Set, whose value is `true` (`_s.filter`)
- `.map(fn)`: element map for an Array; for Option/Result, map over the contents of Some/Ok (`mapOver`)
- `.flat-map(fn)`: passes the Some/Ok of Option/Result to f, while None/Err passes through (`flatMapOption`)
- `.get-or(default)` (Option) / `.get-or(key, default)` (Map): distinguished by the argument count
- `m.entries` returns `[[k, v], ...]`; how a subsequent list op's lambda binds `$1` / `$2` is decided by the checker from the receiver's type, not here ([Stdlib §2.2.3](./stdlib.md#_2-2-3-list-t)) — a `Tuple(K, V)` element is taken apart into `$1=k, $2=v`

### 10.3.8 Value Matching of select

`select(value=v, options=[...])` decides the selected state of an option by a **structural key**:
- A variant is keyed by recursively serializing `_tag` + payload. `Some(Backlog)` and `Some(InProgress)` become different keys (with a flat `_tag` comparison both would collide as `"Some"`, so including the payload is essential)
- A value is keyed as a variant only when its `_tag` field is an identifier and it has no field beside its payload `_0`, `_1`, …. A `Set` holding the text `"_tag"`, or a `Map` with it as a key, has a `_tag` field too: the Sets `["_tag"]` and `["_tag", "a"]` are two options
- You can use a "variant wrapped in a variant" such as `Option(Status)` as an option value
- Any other value (a `Text`, a number, a record, a `List`, a `Set`, a `Map`) is keyed by its JSON text, so the `Text` `m` is keyed as `"m"`, quotes included. That text lists each record's fields in sorted order, at any depth, as the text a `Map` key is stored under does ([stdlib §2.2.2](./stdlib.md#_2-2-2-set-t)). A record in a variant's payload is keyed the same way
- Two values `==` calls equal have one key, whatever order a record's fields are written in: a slot holding `{h=3, w=2}` selects the option written `{w=2, h=3}`, and one holding `Some({h=3, w=2})` selects the option written `Some({w=2, h=3})`. Two values `==` tells apart have two keys, except a non-finite `Float` (`NaN`, `Infinity`, `-Infinity`), whose JSON text is `null`, and a `File`: two Files with the same name, size and type are one key, while `==` holds only of a File and itself
- The key is what an `<option>` carries as its `value` on both render paths, and the option whose key is `v`'s is the selected one. The served page ([§10.6.1](#_10-6-1-ssr)) marks that option with the `selected` attribute, so its first paint shows `v` for a variant or a record as it does for a `Text`. On both paths a `placeholder` option is selected exactly when no option has the key of `v`, which is also when a `required` select is empty ([Forms §5.3.2](./forms.md#_5-3-2-required))
- A `radio` carries its `value=` under the same key: on both render paths the key is its `<input>`'s `value`, and a radio with no `value=` has none. The served page tells two radios of a group apart wherever their values' keys differ, as it does two options, and a `Text` value `pro` is carried as `"pro"`, quotes included, as an option's is. The key only labels the radio: choosing a bound radio writes the value itself, and whether a radio is checked is decided by `==` against the bound slot, or by `selected=` ([Forms §5.1.1](./forms.md#_5-1-1-elements-that-support-bind)), so a record's field order does not decide it

### 10.3.9 Focus Restoration

Since #190 (identity-preserving reconciliation, [§10.3.11](#_10-3-11-identity-preserving-reconciliation-190)) the runtime patches every
same-kind tile in place instead of tearing it down on a data-prop change, so the
still-mounted `<input>` / `<textarea>` / `<select>` retains browser focus naturally.
The snapshot/restore layer described below is retained as a **fallback for the
wholesale-swap paths** — reconcile bailout, panic recovery, and a keyed reorder
that moves the focused element itself — where element identity is either lost or
the element is physically moved and blurred by the browser. A focused child that
a reorder leaves in place does not reach the fallback at all: the keyed pass
places only the children that have to move ([§10.3.10](#_10-3-10-stable-tile-identity)), so the cursor never
leaves.

It puts the focus, and the caret of a field, back on the control that had them, and on no other: a field, a `button`, a `link` or whatever else the user was in. It scrolls nothing into view, and it leaves a control that still has the focus alone, so an input method goes on composing in it. After the pass the control is, in this order:
- the focused element itself, where the pass kept it in the view
- the control the pass drew anew where it stood, if that is the **same control**. The place is found by going down the tree, by the `key` or `place` of each tile on the way ([§10.3.10](#_10-3-10-stable-tile-identity)), or by its position in a child list that has neither and is as long as it was. The tiles around the control may be of another kind by now, so `if wide then row(Search) else column(Search)` keeps the typing going
- the control the pass drew anew elsewhere that goes by its name: the one with the same `id=`, or else with the same `bind=`, or else written as it is. Where several do, it is the one that comes as far down among them, if they are as many as before. A row that was there before keeps its controls to itself, though its `id=` or its `bind=` may now have the number an earlier row had

Where none of these is there, the control is gone and the focus goes to the page's `<body>`, as it does when a browser loses a focused element. What takes the control's place, or the row after a removed one, does not get the focus, so the keys still to come go nowhere rather than into another field.

A control a user gives a value to is another tile than the one whose place it takes, drawn as an element of its own. A `button` or a `link` is patched into the other instead and keeps its focus, so a `Play` that becomes a `Pause` can be pressed again; which one it is counts only where the pass drew it anew. Two controls, before and after, are the same one when any of these holds:

- They have the same `id=`.
- They are bound to the same entry of the same slot.
- They are **written alike**, which the compiler says by giving them one number, `written` in the tree ([§10.3.10](#_10-3-10-stable-tile-identity)). It compares the `bind=`, or, where there is none, the `value=` (a `radio`'s `selected=`, an `editable`'s text) and the `id=`, with each `$1` read as what the tile was given: `Field(first)` and `Field(last)` are two controls, though the tile writes `input(value=$1)` once. A control that shows nothing of the program's state, such as `input(placeholder="Search")`, a `button` or a `link`, is compared by all that is written in it, and in the calls of the tiles whose root it is.

Two radios written alike are still two when the value of their `value=` differs. Any other control written alike stays the element it is as the value of its `id=` changes, or the entry that a `[…]` in its `bind=` names: `input(bind=rows[at].title)` does as `at` moves. The entry counts only in a row that a `for` draws and no `{key: …}` names: a row patched to show another element of the list has another control in it. A row with a `{key: …}` stays the row it is as its number moves, and the entry may be that number.

A `<select>` gets the focus back like the others, so the reorder / bailout paths leave it on the picker (its native open-dropdown state is unrecoverable here — that guarantee comes from the patch path in [§10.3.11](#_10-3-11-identity-preserving-reconciliation-190)).

A control with `auto-focus` that a pass brings on screen takes the focus over the one it restored, once no reducer is running ([Forms §5.3.3](./forms.md#_5-3-3-auto-focus)). Whether a control the pass made anew was on screen before is decided by its tile, its `id`, what it is bound to and where it stands.

### 10.3.10 Stable tile identity

The compiler↔runtime tile-tree contract carries an optional per-tile identity
field for keyed reconcile (introduced in #187 as the diff kernel, wired end to
end in #188), and beside it the mark of the siblings a `for` cannot tell apart,
the place of a child that has no key, the row of the list a node is drawn
for, and which of the controls the program writes a control is
([§10.3.9](#_10-3-9-focus-restoration)):

```ts
type TileNode = (/* … kind variants … */) & {
  readonly key?: string;
  readonly alike?: string;
  readonly place?: string;
  readonly row?: { readonly at: string; readonly shown: string };
  readonly written?: number;
};
```

**Contract.**

- The fields are **additive and optional**. A tile without `key` is a legal
  `TileNode`; old compiled output (no keys anywhere) still mounts on a new
  runtime, and an old runtime ignores the fields. That is a statement about the
  fields only: the stdlib helpers the compiler calls to compute a key (the
  implicit key's `_s.loopMarks`, below) are not forward-compatible, so a new
  compiler's output needs a runtime at least as new as it (see **Migration**).
- The reconciler uses **all-or-nothing keyed matching per parent**: when every
  child at a given level carries a `key`, or a `place` where it has no key, the
  runtime pairs children across renders by it (survives reorder, insert, and
  remove without rebuilding the parent's subtree). Children that carry the same
  `alike` pair with one another whatever their keys, so as to move the fewest,
  and a row edited where it stands pairs with the row it was
  (**What the compiler emits**, item 2).
  When any child has neither, the reconciler falls back to the pre-#188
  structural walk (position + `kind` + data-prop equality; length change →
  rebuild). The compiler writes a `place` on every other child of a container
  whose children can come and go (**What the compiler emits**, item 5), so in a
  compiled program the structural walk is for the containers that always hold
  the same number of them.
- **The structural walk is all-or-nothing per parent too.** Its two remaining
  give-up conditions — a hole in the child list, and an old child with no
  element mapping — are decided for the whole list *before* any of it is
  applied. So a parent either reconciles every child or rebuilds without
  having touched one, and never leaves half a pass behind for the rebuild to
  discard. What this buys is truthful reporting: `binds-updated` ([§10.3.11](#_10-3-11-identity-preserving-reconciliation-190))
  and the diagnostics ([§10.3.12](#_10-3-12-reconcile-diagnostics)) describe the render that happened, and no
  `newMap` entry is written for a subtree that was abandoned.
- **The keyed pass answers the mapping question with a panic, not a
  diagnostic.** An old child with no element mapping stops that pass too, and
  the same way for every child in the list: each old child's element is resolved
  before anything is reconciled, mounted, or removed, and a missing one throws —
  recorded as a `location: "reconcile"` panic and rebuilt wholesale, which is
  audible to a host that never opted into `onDiagnostic`. The measured placement
  check below deliberately steps over an unmapped child rather than declining on
  it (an unmapped child is a broken invariant, not a placement style), so this
  panic is the only thing that reports it, and it is raised once that measurement
  comes back clean. What a child was about to be — reused or removed — does not
  decide whether it is heard either. This is for a list whose children, old and
  new, all carry a `key`. In one that a `place` completes, the keyed pass stands
  down before it touches a child, and the structural walk reports
  `child-unmapped` and rebuilds that parent alone.
- **A child list that is empty on exactly one side of a render is decided
  before keys are consulted at all.** With nothing on the old side there is no
  pairing to attempt — every new child is a fresh mount, every old child
  departs — so keys have nothing to match and the rule above has nothing to
  say. What is left is *where* the new children go, which only the parent's
  renderer knows, so the runtime re-enters that renderer for a fresh interior
  and moves it into the mounted element. The parent keeps its own element (and
  the browser-owned state on it) and neither `child-count-change` nor
  `wrapped-children` is reported, for a keyed and an unkeyed list alike. Two
  consequences worth knowing: a wrapping renderer stays correct here, because
  the renderer itself did the placing; and the renderer's non-child interior
  (a `details`' `<summary>`, a surface's content wrapper and title) is rebuilt
  along with the children.
  Children that play a transition out ([Style §4.9](./style.md#_4-9-animation))
  stay in the parent meanwhile: the fresh interior is moved in around them, and
  what the renderer draws for a parent with no children comes after them.
  This is the "empty state → first item" transition — an empty todo list, a
  result set before the first query, an empty cart — and it only reaches this
  path when the container's children are **only** the loop. A `for` sharing a
  parent with static siblings never empties that parent's child list; there the
  keyed pass mounts the first row beside them.
- Keyed matching additionally requires that the reconciler knows **where the
  parent's renderer puts its children**. Matching by key is only half the work:
  the reconciler then moves survivors, drops departures, and mounts newcomers.
  A built-in container puts them directly under its own element, bar two kinds
  that say so where they do not: `overlay` puts every child after the first in a
  positioning layer of its own, and `modal` / `drawer` / `popover` put all of
  theirs in a content div. A layer moves, joins and leaves with the child in it,
  and a child that comes to be the first of an `overlay` leaves its layer, as the
  first that comes to be another is given one.

  A host renderer is taken to put its children directly under the element it
  returns, and where they are is measured from the DOM: a child mounted below an
  element of the renderer's own puts the pass out of reach, so the reconciler
  declines and reports `wrapped-children` ([§10.3.12](#_10-3-12-reconcile-diagnostics)).
  Keep a host renderer's children directly under its root element.
- The diagnostics can both fire for one parent in the same render: a wrapping
  parent whose keyed child list also changed length reports the decline
  (`wrapped-children` — the keys went unused) and then `child-count-change` (the
  structural walk rebuilt it anyway). They name different facts, and fixing the
  first is what makes the second stop mattering.
- **A keyed reorder moves the minimum.** Matching by key says which old element
  belongs to which new child; it does not by itself say how many of them have to
  be touched to produce the new sequence. The reconciler leaves the survivors
  whose old positions already ascend exactly where they are — the longest such
  run, so the fewest children are left over — and inserts everything else
  against its successor. Concretely: a render that does not change the order
  performs **no DOM placement at all**, a single item moving costs **one**, and
  the worst case (no two children keeping their relative order) costs N−1.
  This is a correctness guarantee, not only a throughput one. Re-attaching a
  node blurs it, so a child that is moved for no reason loses focus, the caret,
  an open `<select>` dropdown and an in-flight IME composition — the state keyed
  matching exists to keep. A focused child that a reorder leaves alone therefore
  keeps it natively, without the snapshot/restore fallback of [§10.3.9](#_10-3-9-focus-restoration).
  Every placement is made *before* an existing node: the child that follows it
  in the new order, or — for the last child, which has no successor — the
  sibling that follows the whole mounted child list (the end of the parent when
  there is none). So a renderer that keeps content of its own after its children
  keeps it there.

**What the compiler emits.**

1. **Author-supplied `{key: <expr>}`** on a tile-call's props block is lifted
   to the emitted `TileNode`'s top-level `key` field. The value is coerced to
   a string via `_s.show(...)`. It does **not** also flow into `props.el`.
   The author promises it is unique among its siblings: within one loop, and
   across loops and other keyed children under one parent. Two siblings with
   one key are a `location: "reconcile"` panic on the next render, because the
   runtime cannot tell which of them the key meant. A loop whose `{key: …}`
   values collide (`for s in [7, 3, 7] text(s.show) {key: s.show}`) is then a
   program error: the runtime does not fall back to position, it reports
   `[kumiki] error in reconcile: reconcile: duplicate TileNode.key "7" among sibling tiles — keys must be unique within a parent's children list`
   and rebuilds the whole tree, replacing every element on the page
   ([Lifecycle §7.2.2](./lifecycle.md#_7-2-2-unexpected-errors-panic)).
2. **Inside `for` iteration**, tile calls that do not declare their own
   `{key: ...}` receive an implicit key with three parts, in this order:
   - the **loop**: an identifier that is stable across renders and distinct
     per loop in the source;
   - the **occurrence**: how many elements up to and including this one have
     the same shown value (1 for the first `7`, 2 for the second);
   - the **shown value**, `_s.show(<loopVar>)` with each record, Map and Set
     in it written as nothing, at any depth (below).

   *Informative:* the implementation names a loop by the tile definition it is
   written in and its ordinal among that definition's loops in source order
   (`App_0`, `App_1`, …), so a blank line or an edit outside that definition
   leaves every key as it was. It joins the parts as `<loop>|<occurrence>|<shown>`
   with `_s.loopMarks(<list>, "<loop>")`, called once per evaluation of the
   loop, and hands iteration *i* the *i*-th entry. The loop name and the
   occurrence hold no `|` and the occurrence is a run of digits, so the three
   parts read back unambiguously and no shown value can spell another
   element's key. A loop whose every tile call carries its own `{key: …}` reads
   no implicit key, and the implementation does not compute them.

   So a list does not have to hold distinct values: `[7, 3, 7]`, and two loops
   under one parent that share a value, key every child apart. A list of
   `None`s and an element whose shown value is empty key apart the same way;
   before the occurrence was part of the key, the first was a duplicate-key
   panic and the second an empty key that `_wk` refused. One loop that reaches
   a parent's children from two or more places keys them apart too, by the
   place (item 3). Nodes a call site names by the same key are not kept apart:
   `tile Named = Items {key: "k"}` used as `column(Named, Named)` writes one
   explicit key twice, which is the duplicate-key panic of item 1.

   A reorder of elements with **distinct shown values** keeps every key, since
   each is the first occurrence of its shown value, so the reuse guarantees
   above hold as before. Elements that share a shown value which shows **all**
   of each are equal, and so **alike**: the loop has nothing to tell the first
   `7` from the second by, so either may take the other's DOM element, and the
   reconciler pairs them the way that moves the fewest rows. Removing the first
   `7` of `[7, 3, 7]` moves none: the `3` stays where it is, and the `7` left
   keeps the second `7`'s element. An insert before a repeated value places only
   the newcomer. Of two ways that move as few, it takes the one in which more
   elements keep their key, so a stable sort of `[2, 1, 3, 2]` leaves each `2`
   its own element, and in a nested loop a row added to one group takes none
   from the next. Which of two equal rows a change was made to is not something
   this can recover: after `[7, 7]` becomes `[7]`, the row left keeps the first
   element, whichever `7` was removed.

   An element whose shown value leaves a part out is alike to no other, and is
   paired by its key alone. A record, a Map and a Set add nothing to the shown
   value, at any depth, and a variant shows only its tag, so records, and
   `Done(1)` and `Done(2)`, are told apart by their occurrence: their place
   among the elements of the list that show the same. Editing a record in place
   therefore keeps its row's key, and the row's DOM elements with it, whether
   the record is the element or sits inside one, as in an `.entries` pair, whose
   key still tells its row from the others. So does hiding a row with `when`: the
   occurrence counts the elements of the list, not the rows drawn. A reorder,
   insert or remove, though, patches rows in place instead of moving them: the
   guarantees above (minimum moves, `<input>` focus and caret, an open
   `<select>`, IME composition) do not hold for such a list. A reorderable list
   of records wants an explicit key, `{key: t.id}`.

   *Informative:* a tile keyed after an element its key shows all of carries
   `alike` beside its `key`, the same text with the occurrence left out
   (`<loop>||<shown>`). In a list item 3 keys, `alike` is composed as `key` is,
   from the `alike` of each part that has one and the `key` of each that has
   not, so equal items under two records are not alike. The keys stay unique, so
   the duplicate-key panic of item 1 never fires for them. A pass over a long
   list of few distinct values, where more than 2^18 pairs of rows would have to
   be weighed, chooses the rows that stay by key alone.

   A row **edited where it stands** keeps its element, though its key changes
   with the value it shows: after `xs[0] := xs[0] + 1` the first row is still the
   first row, with the focus and the typed text it had. The reconciler takes the
   old and the new node of one row of the list, its *i*-th in the same iteration
   of the loops around it, for the same row unless a value moved, which is when
   what the row showed has come to another row, or what it shows has left one.
   So removing the `1` of `[1, 2, 3]` and adding a `4` still moves the
   `2` and the `3`, and the `4` is a new element. While no row of the container's
   lists has moved, every row is taken for the one that stood there before, so a
   variant that shows only its tag keeps its element when a row before it changes
   its own. What the runtime sees is an edit in place and nothing more: a list
   whose every value is replaced by another patches its rows, as a list of
   records does. A list whose rows stand for something with an identity of its
   own, as a page of ids does, wants the explicit key `{key: id.show}`.

   *Informative:* `row.at` spells which row a node is, and `row.shown` what the
   loop shows of its element, as `alike` spells it, also where that is not all of
   it. Both are composed in a list item 3 keys: `at` from the `at` of each part,
   `shown` from the last part's own and the `alike`, or the `key` where it has
   none, of each part before it.

   Explicit keys always win. Nested `for` loops overwrite the enclosing
   implicit key with the inner loop's, so a tile call under `for i in inner` is
   keyed by `i` regardless of any outer `for o in outer`.
   The inner `for` — the outer one's body, or an arm of a branch there —
   renders a list per outer iteration, so each of its nodes is then keyed as a
   list under the outer key, the way item 3 keys a list-bodied call: siblings
   from different outer iterations that share an inner key stay distinct.
   Each level of the nest adds one element to the array item 3 describes: in
   `for a in as for b in bs for c in cs text(c)`, each `text` is keyed by the
   JSON array of three keys, those of the `a`, the `b` and the `c` iteration it
   sits in, and a nest of any depth is keyed the same way.
3. **User-tile boundaries** do not propagate the enclosing implicit key into
   the tile's body — the `_wk` wrap sits on the outer boundary node, and the
   body composes its own identity if it iterates internally.
   When the body renders a **list** (its body is a `for`), the call site's key
   — explicit or implicit — names the list, not one node, and one key on every
   node would collapse them onto a single identity. Each node takes the pair
   of the call site's key and its own key (what its own `for`, or the list
   one level down, gave it) or, when it has none, its position in the
   flattened list, encoded as the JSON array `[callKey, nodeKey]`. A node's
   own key that is itself such an array — the JSON text of an array of two or
   more elements, spelled exactly as `JSON.stringify` writes it, which is the
   key a node of a list one level down was given — contributes its elements
   rather than itself: `[callKey, …nodeKey]`. So a key holds one element per
   level of list flattened into the same container, and its length grows
   linearly with the depth. A container between two `for`s starts the count
   again: in `for a in as column(for b in bs text(b))`, each `text` is keyed
   within its `column`. Whether a key is such an array is read from the string
   alone, so an explicit `{key: …}` spelled that way is read as one too. The
   nodes stay distinct and, provided their own keys differ, two pairs never
   spell the same string: a pair extended this way has three or more
   elements, and one that is not has two; and only a key spelled exactly as
   `JSON.stringify` writes it is split, so its elements give back exactly that
   one key. A reorder of
   the outer list moves each node's element; a reorder inside the list moves
   them by their own keys. The list's nodes are children of the container the
   call sits in, however deeply the `for`s that produced them nest.

   A call with no key leaves its list's nodes their own keys. When one loop
   reaches a container's children from more than one of the children written in
   it, as in `tile Items = for x in xs text(x.show)` used as
   `column(Items, Items)`, both expansions would then carry the same keys. So
   each of those children names its list by its **place**, its position among
   the container's written children counted from 0, and a node takes the pair
   `[place, nodeKey]`, extended as above. The place is a number in the JSON
   array, which no call site's key is, since that is a string. The branches of
   a `when`, an `if` or a `match` are one written child, so a render that swaps
   one branch's call for another's keeps the elements the two lists have in
   common. An element of the list that moves from one place to another, as a
   row does that leaves `rest` for `pinned` in `column(Rows(pinned), Rows(rest))`,
   is a new element there. A child whose loops reach the container from nowhere
   else keeps its keys as they are.
4. **`TileWhen` / `TileIf` / `TileMatch`** are transparent: the implicit key
   flows through the branch that emits the tile.
5. **A child with no key in a container whose children can come and go** carries
   its `place`: the container it is written in, and its position among the children
   written there, counted from 0, the number item 3 leads a list's keys with. This
   is a container of several children that holds a `when`, what a `for` renders, or
   a tile with a `{key: …}`, and one that holds a tile with a `transition` beside a
   child that a condition brings and takes away, whether written there, in a
   branch, or by a tile called there. In `column(heading("items"), for x in xs text(x.show))`
   the heading is known by its place and the rows by their keys, so a reorder of
   `xs` moves rows, and an insert adds one, with the heading left as it is. In
   `column(NameField, when(error != "", text(error)))` the field is the element it
   was as the message comes and goes, with its caret, what is being composed in it
   and its undo history, and no key is written for it. The
   place counts what is written and not what is rendered, so a `when` that
   renders nothing does not shift the children after it. It names the container
   too, so when one branch's `column` is drawn where another's was, no child of
   the one takes an element of the other, and a `details` opened on one tab does
   not come up open on the next. Any other container writes no places.

   *Informative:* the implementation names a container by the tile definition it
   is written in and its ordinal among the tile calls there in source order, and
   joins the position to it: `App.0.2`.
6. **A call with a `transition`**, its own or one the tile it calls writes on its
   root, carries which written call it is, as `_at` in its props. The branches of
   an `if` or a `match` have one place between them, or one key in a row of a
   `for`, and `_at` tells the tile of one from that of another, so the one leaves
   as the other comes in ([Style §4.9](./style.md#_4-9-animation)). Where a call and the tile it calls
   each have one, `_at` names both.

**Runtime consumption.** The reconciler in `packages/runtime/src/core/reconcile.ts`
reads the `key`, `alike`, `place`, `row` and `_at` of the old and the new nodes at
the child-list level, and `_at` at the root too. The first four are in `TILE_SKIP_TOP` so a change to them alone does not trigger
`replaceWithFreshTile` on the parent — key drives which old child pairs with
which new child, not whether the tile itself is rebuilt.

**Migration.** Runtime and compiler ship the key contract as a matched pair:
a change to it bumps both packages in one release, at whatever level its
changeset names. `@kumikijs/compiler` depends on `@kumikijs/runtime`, and a
runtime release raises the compiler's range on it, so a compiler installed
from the registry brings a runtime at least as new.
An old compiler's output runs on a new runtime; one that writes no `alike` has
its equal rows paired by occurrence. A new compiler's output needs
a runtime at least as new: it calls `_s.loopMarks`, which an older runtime does
not have, and fails at the first render with `_s.loopMarks is not a function`.
The reorder-stable-reuse guarantees (survives `<select>` value, `<input>`
focus and caret, and event listeners across insert/remove/reorder) require
both.

### 10.3.11 Identity-preserving reconciliation (#190)

Keyed diff ([§10.3.10](#_10-3-10-stable-tile-identity)) preserves DOM identity for tiles whose data props did
**not** change. #190 extends the guarantee to tiles whose data props **did**
change but which the runtime can update in place, so browser-owned state
(`<select>` open dropdown, `<video>` playback position, `<details>` open,
`contenteditable` caret and IME composition) survives a re-render mid-
interaction.

**Contract.** Every tile-renderer module exports two maps: `TileRenderers`
(create) and `TilePatchers` (update):

```ts
export type TilePatcher<K> = (
  el: HTMLElement,
  oldNode: TileNode & { kind: K },
  newNode: TileNode & { kind: K },
  ctx: TileCtx,
) => void;
```

When reconcile sees `oldNode.kind === newNode.kind` and any own data prop
differs, it looks up a patcher for the kind. If one is registered, the mounted
element is mutated in place and the reconcile then walks the children as
usual (a container tile may have both attribute and child changes in the same
render). Without a patcher, reconcile falls back to the pre-#190 subtree
rebuild — patchers remain **incrementally adoptable**, not an all-or-nothing
runtime rewrite.

**Handler-slot pattern.** Reused elements must not multiply-register
listeners (the runtime uses `addEventListener` and holds no listener refs),
and a listener registered at create time closes over the create-time node.
For controls whose `bind` / `onChange` / `onClose` / `to` may change between
renders, each renderer stores the current handlers in a per-element
`WeakMap<HTMLElement, Handlers>` slot. Native listeners registered by
`create` dispatch through the slot; `patch` overwrites the slot with the new
node's handlers. This applies to `input`, `textarea`, `select`, `check`,
`radio`, `switch`, `slider`, `editable`, `form`, `button`, `link`, `modal`,
`drawer`, and `popover`. `details` is intentionally excluded: it carries no
Kumiki-level dynamic handler and browser-native `toggle` semantics do not
need re-routing. The universal handlers `applyUiEventHandlers` lifts on every
tile (`onKeyDown` / `onMouseEnter` / `onFocus` / `onBlur`) share a single
`UI_HANDLER_STATE` slot that the reconcile refreshes on every patch, so a
closure change reaches the next event regardless of tile kind. Their native
listeners are registered on the render that first puts one of the four in the
slot — at create time for a tile that carries one, on the patch for a
conditional branch that introduces one later. A tile that never carries one
registers nothing.

**Value-write guards.** Text inputs (`input`, `textarea`, `editable`) skip
the assignment of the text when the field already shows
`newNode.value` / `newNode.text` (so typing does not reset the caret) and
skip it entirely while an IME composition is in flight (`compositionstart`
→ `compositionend`) so the browser's JP/CN/KR candidate window is not
dismissed mid-glyph. Slider skips when `activeElement === el` (mid-drag
guard). The reducer-driven "clear the field" case is picked up by the
outer snapshot layer ([§10.3.9](#_10-3-9-focus-restoration)), which captures selection ranges before the
patch runs.

**Consequences for `binds-updated` (episode log).** The patch path pushes
`tileTouchedId(newNode)` onto the reconcile-touched set exactly like a
subtree rebuild does, so the causal chain "slot `X` changed → tiles/binds
`A`, `B` patched" continues to land on `signal-update.binds-updated` (#189)
regardless of whether reconcile ended up rebuilding or patching.

**Only what survived the render is named.** A render that gave up on a parent
and rebuilt it lists that parent and nothing under it — the walk decides the
parent's fate before applying any of its children ([§10.3.10](#_10-3-10-stable-tile-identity)), so there is no
partly-applied pass whose identifiers could outlive the work they describe.

### 10.3.12 Reconcile diagnostics

Keyed diff ([§10.3.10](#_10-3-10-stable-tile-identity)) and in-place patching ([§10.3.11](#_10-3-11-identity-preserving-reconciliation-190)) both **degrade
silently**: when the reconciler cannot preserve a subtree's identity it
rebuilds it, or drops to a weaker matching strategy — always correct, never
throws. An app can therefore be re-mounting its whole tree on every render and
look perfectly healthy from the outside. `MountOptions.onDiagnostic` opts into
seeing those decisions.

```ts
mount(app, root, { onDiagnostic: (d) => console.warn(d) });
```

**Contract.** Omitting the sink is the default and costs one optional call per
fallback; nothing is computed and nothing is emitted. There is no build-time
flag — a production mount is silent because it does not opt in, not because a
bundler stripped anything.

**Observing never changes what is observed.** A sink that throws is swallowed,
and so is the scan that feeds it: reading a host tile's fields runs
`Object.keys`, property getters and `Object.getPrototypeOf` against values the
host owns, and the equality kernel short-circuits at the first difference, so a
`Proxy` trap or an accessor may throw where the kernel never reached. All of
this happens inside the reconcile bailout, so an escaping throw would be
recorded as a `location: "reconcile"` panic and rebuild the whole tree — the
exact identity loss this channel reports, caused by the reporting. A tile whose
scan throws is left undiagnosed and rendered as it would have been without a
sink; the sink's own failures are the host's to notice.

**Reported fallbacks.**

Every diagnostic names the tile that lost its identity guarantee (`tileKind`,
the authored `tile` name when there is one, and the same `id` the episode log
uses). Each reason additionally carries the evidence only it has, so a report is
actionable without re-deriving it from the source:

| reason | evidence | what was lost |
|---|---|---|
| `no-patcher` | — | The tile's data props changed and no patcher is registered for its kind, so the subtree was rebuilt — discarding focus, caret, `<select>` open state, `<video>` playback on that element. |
| `child-count-change` | `oldCount`, `newCount` | A child list with neither a `key` nor a `place` in it changed length, so the parent was rebuilt. The compiler writes a `place` wherever the children of one container can come and go ([§10.3.10](#_10-3-10-stable-tile-identity)), so a compiled program comes to this where a container takes the place of another of its kind, as the branches of an `if` do, and a host-built tree wherever its lists change length without keys. Never fires when one side of the change is empty — that boundary keeps the parent regardless of keys ([§10.3.10](#_10-3-10-stable-tile-identity)). |
| `child-hole` | `index` | A children array had an empty slot. Kumiki codegen flattens nils away, so this only reaches the walker from a host-built tile tree. Reported before any sibling is applied ([§10.3.10](#_10-3-10-stable-tile-identity)), so the parent's rebuild is the only thing this render did. |
| `child-unmapped` | `index`, `childKind` | An old child had no entry in the node → element map, meaning its parent's renderer built it without going through `ctx.render`. The walker cannot reuse what it cannot find, so that parent rebuilds on every render. Reported before any sibling is applied, same as `child-hole`. |
| `wrapped-children` | `index`, `childKind` | Every child carried a `key` or a `place`, but the parent's renderer wraps its children instead of placing them directly ([§10.3.10](#_10-3-10-stable-tile-identity)), so the keyed matcher stood down and the positional walk ran. Only a host renderer comes to this. Rebuilds nothing on its own: what is lost is reorder-stable element identity, not the subtree. |

Two rebuild paths are deliberately **not** reported. A `kind` change means a
different thing occupies that position, so there is no identity to preserve.
And a patcher that declines in place via `PatchRequiresRebuild` ([§10.3.11](#_10-3-11-identity-preserving-reconciliation-190)) is a
normal, expected outcome that the sentinel exists to keep out of the log.

**A rebuilt parent reports for itself alone.** The four reasons that rebuild a
parent — `no-patcher`, `child-count-change`, `child-hole`, `child-unmapped` —
are all decided before any of its children are reconciled ([§10.3.10](#_10-3-10-stable-tile-identity)), so
nothing below it is examined and nothing below it is reported: no
`reconcile-fallback` and no `never-equal-prop` from that subtree, on that
render. Same rule `binds-updated` follows ([§10.3.11](#_10-3-11-identity-preserving-reconciliation-190)) —
what the render discarded is not described. (`wrapped-children`
rebuilds nothing, so the walk that follows it reports normally.)

Know the cost. A `no-patcher` is a *configuration* fact — that kind has no
patcher registered, and will not on the next render either — so a child sitting
under a parent that rebuilds every render stays invisible for as long as that
lasts. The parent's own reason is the one to read first: fix the rebuild, and
the subtree's diagnostics start arriving.

**Handlers compare by identity.** The kernel once treated any two functions
as equal, because codegen minted a fresh closure every render and comparing
them by identity would have marked every tile as changed forever. That was only
safe while both closures dispatched to the same reducer: a conditional swapping
two inline tiles that differ *only* in their handler compared equal, was reused
untouched, and kept dispatching to the reducer it was created with — silently.

Codegen therefore memoises one closure per reducer list, per app instance
([§10.3.13](#_10-3-13-data-prop-equality)), and the kernel compares functions like any other value. An
unchanged handler is the same reference and still takes the reuse path; a
changed one is a difference, so the patcher runs and refreshes the per-element
handler slots of [§10.3.11](#_10-3-11-identity-preserving-reconciliation-190).

A host renderer that still mints a handler inline on every render never
compares equal to itself. That is reported — see `function-identity` below —
rather than silently reused.

**Props that can never compare equal.** A tile whose data props compare unequal on *every* render, with a patcher registered
for its kind, is the identity-preserving happy path as far as the walker is
concerned: the patcher runs, the element survives, nothing degraded — so no
fallback is reported and the app looks perfectly healthy while re-applying the
same attributes forever. Unequal decisions are read for a value that could
not have compared equal however identical the two renders were, and reported as
`never-equal-prop`:

| `cause` | the rule it runs into |
|---|---|
| `non-plain-object` | A `Date`, `Map`, `Set`, `RegExp`, DOM node, class instance, or a cross-realm object. Their state lives outside their own enumerable keys, so only `===` can make two of them equal ([§10.3.13](#_10-3-13-data-prop-equality)) — which a value rebuilt each render never is. |
| `nan` | `NaN`, which is not equal to itself by definition ([§10.3.13](#_10-3-13-data-prop-equality)). |
| `function-identity` | A function whose identity changed. The scan keeps no history, so this fires on any two distinct closures — including the one-off swap a conditional makes between two memoised handlers. What it always means is that the pair could not compare equal; whether it repeats depends on whether the host rebuilds the handler per render, which is the case worth fixing by memoising it. |

The scope comes from `MountOptions.hostTileKinds`, which the package-entry
`mount` derives from the `tiles` override map — including overrides of built-in
kinds, since a host renderer put in a built-in's place brings the host's own
prop conventions with it. A host calling `mountCore` with its own renderers
passes the set directly. The scan reads the node's own fields and one level into `props`, the
convention every built-in renderer follows (`props.onClick`, `props.onChange`);
a host tile that buries its handlers deeper (`props.handlers.onClick`) is not
inspected. No cause can come out of codegen, so a report always names a
host-built tree. It fires whether or not a
patcher is registered: with one it is the only signal that the tile churns,
without one the rebuild is already reported as `no-patcher` and this names the
field that reason cannot. Both are emitted, cause before consequence.

A value only reports once both sides are of the same never-equal shape — a
plain bag that becomes a `Date`, or a number that becomes `NaN`, is an ordinary
change on the render it happens and is reported on the next one. The same
instance handed over twice compares equal through `===` and is never reported.

These two kinds carry different cost, not different correctness. A
`reconcile-fallback` costs performance and browser-owned element state; a
`never-equal-prop` costs a diff and a patch on every render. `kumiki dev`
routes both to `console.warn`.

**A cancel that can match nothing.** The same sink is told of an `http.cancel`
that released nothing and named an id no emit of the program can have yielded
([http.md §6.4](./http.md#_6-4-cancellation)), as `unmatchable-cancel`. It is about
the dispatcher and names no tile: it carries the id (`targetId`), the name of the
effect in it (`effect`), and a `reason`:

| reason | evidence | what is wrong with the id |
|---|---|---|
| `unknown-effect` | — | `app.effects` declares no effect of that name. |
| `policy-mismatch` | — | The effect's policy yields ids of another form: a key other than `_` under `latest`, a key under a policy that makes each emit a request of its own, or one emit's id under `latest` or `latest-per-key`. |
| `key-never-run` | `running` | No `latest-per-key` emit has run under the id's key since the app mounted, and no slot held the id as it did, while requests under other keys, the ids in `running`, are in flight. |

`EffectId.none`, the id of a request that has completed or was already cancelled,
and a key no emit ran under while nothing of its effect is in flight are not
reported: each can be a cancel that came too late or too early. So can the cancel
of an id a slot held as the app mounted, which an emit yielded before a hot reload
or on the server, and of an id a reducer kept from an emit still to be dispatched:
an emit's key counts as run once its reducer's slot writes have committed.

**Relationship to the episode log.** An episode is the author-facing causal
record of what the app did, and already reports *that* a subtree was
re-rendered through `signal-update.binds-updated` ([§10.3.11](#_10-3-11-identity-preserving-reconciliation-190)). A diagnostic
reports *why* the runtime chose to rebuild rather than reuse — framework
internals, useful when tuning an app or a host integration, noise inside a
behavioural trace. They are complementary channels, which is why this is not a
new episode step kind.

**Consumers.** `smoke()` collects them into a non-fatal `SmokeReport.diagnostics`,
each wrapped with the same phase / trigger a `SmokeIssue` carries so the
provoking interaction is identifiable (rebuilding more than necessary is not a
failure; `SmokeOptions.diagnosticsAsIssues` — `kumiki smoke --diagnostics-as-issues`
— opts into treating it as one). `runScenario` attaches them to the step whose
action triggered the re-render, and `kumiki run` prints them under that step.
`kumiki smoke` prints a per-reason summary.

### 10.3.13 Data-prop equality

[§10.3.10](#_10-3-10-stable-tile-identity) and [§10.3.11](#_10-3-11-identity-preserving-reconciliation-190) both turn on "the tile's data props did not change".
This is the rule that decides it. It is the runtime's single reuse predicate:
a false positive keeps a stale element mounted with no symptom, a false
negative rebuilds a subtree that did not change.

**Scope.** The comparison walks a `TileNode`'s own fields *except* `kind`,
`children`, and `key`. `kind` is the discriminant and is settled before the
predicate runs ([§10.3.12](#_10-3-12-reconcile-diagnostics)). `children` is the walker's own business — each
child is reconciled on its own, so a changed grandchild must not rebuild every
ancestor. `key` is identity metadata consumed by the keyed child matcher
([§10.3.10](#_10-3-10-stable-tile-identity)); by the time a pair reaches the predicate they have already been
established as the same instance.

**Values.** Two values are equal when:

- they are the same value (`===`), or
- both are arrays of the same length whose elements are pairwise equal, or
- both are **plain data bags** — prototype `Object.prototype` or `null` — whose
  union of own keys maps to pairwise-equal values.

Consequences worth stating outright:

- **An absent key and an explicit `undefined` are equal.** `{a: 1}` and
  `{a: 1, b: undefined}` are the same tile; codegen omits optional fields, and
  a conditional spread produces either form for the same authored tile.
- **`null` is not `undefined`, `0` is not `false`, `""` is not `0`.**
  Comparison is `===`-based, never `==`.
- **`NaN` is not equal to `NaN`.** A tile carrying one rebuilds on every
  render. `NaN` in a prop means a computation already failed; rebuilding is the
  safe side, and the churn is a visible symptom rather than a frozen tile — and
  on a host tile the `never-equal-prop` diagnostic in [§10.3.12](#_10-3-12-reconcile-diagnostics) names the field,
  since with a patcher registered the churn is otherwise invisible.
- **A non-plain object is never equal to anything but itself.** `Date`, `Map`,
  `Set`, `RegExp`, DOM nodes, and class instances hold their state outside
  their own enumerable keys, so key-wise comparison would report a changed
  value as unchanged. Kumiki codegen emits only plain data, so this is
  unreachable from a `.kumiki` source; a host renderer handed one gets a
  rebuild rather than silent reuse. The same instance passed twice still
  compares equal through `===`. "Plain" is decided by prototype identity, which
  is realm-local: an object built in another realm (an `<iframe>`, a `vm`
  context) is treated as exotic and rebuilds — the safe direction, and the
  reason this is not relaxed into a `toString`-tag check. A host handing one to
  the same tile every render pays for a diff it can never win; that is what
  `never-equal-prop` ([§10.3.12](#_10-3-12-reconcile-diagnostics)) reports.

- **A function is equal only to itself.** Handlers are values like any other
  here. Codegen emits every handler through a per-instance memo keyed by the
  reducer list it dispatches, so the same wiring yields the same reference on
  every render and an unchanged tile still takes the reuse path — while a
  handler that genuinely changed, as when a conditional swaps two inline tiles
  that differ only in `onClick`, is a difference the walker acts on. A host
  renderer that mints a handler inline on every render never compares equal to
  itself; it pays a patch (or, with no patcher, a rebuild) every render, which
  `never-equal-prop` ([§10.3.12](#_10-3-12-reconcile-diagnostics)) reports as `function-identity`.

Cycles are outside the contract. Two structurally cyclic but distinct bags
recurse until the stack runs out; the throw lands in the reconcile bailout,
which rebuilds the tree wholesale and records a `location: "reconcile"` panic.
Unsupported, but contained and visible — codegen cannot produce a cycle, and a
visited set would cost every render to defend against one.

---

## 10.4 Effect Dispatcher

Responsible for executing the effects emitted from a reducer.

### 10.4.1 Acceptance

When a reducer completes, the set of emitted effects is passed to the dispatcher:

```
[{name: "persist", args: {...}, key: <derived>, policy: "debounce:300"}, ...]
```

An emit whose name is not an own key of `app.effects` names no effect, so nothing runs; a name every object inherits, such as `toString` or `__proto__`, is not one. It is reported the way a refused capability is ([§10.4.2](#_10-4-2-capability-check)) — to `console.error` on both passes, in the same `[kumiki] panic in effect "<name>": …` line; as a `panic` step to the episode that owns the emit, where there is one; and to `app.error` on the live pass — under `category: "effect"`: `location` is `effect "<name>"`, and `message` says that `app.effects` does not declare it. Nothing was thrown, so it carries no `stack` and no `cause`. The other emits of the same batch are dispatched as usual.

No `effect-start` is recorded for it, on either pass, and so no `effect-cancel` either. A policy ([§10.4.3](#_10-4-3-policy-handling)) is a property of an effect, so with no effect there is nothing to defer the emit: it is reported the moment it reaches the dispatcher, and the episode that owns it is the one in focus — the triggering episode, or the one an effect result reopens around its `.ok` / `.err` reducer. From `app.init` the answer is the refused capability's: no episode on the live pass (`episode-id: None`), and the bootstrap episode on the server ([§10.5.1.1](#_10-5-1-1-bootstrap-episode-ssr-hydration)).

The standard effects ([stdlib.md §2.6](./stdlib.md#_2-6-standard-effects)) are keys of `app.effects` on the live pass, where a mount installs the ones its build ships before it dispatches anything. The server pass installs none, since each acts on a page: its console, its location, its scroll position, its overlays. An emit of one in the `app.init` chain finds no entry there and is not reported, as it names an effect that pass does not run, not a missing one. The pass does not run an effect of the program's own on what only a page has either: on `nav.*`, `log.write`, `notification.show`, `clipboard.write` or `geo.read`, unless `renderToString` was given a provider for that capability. An `http.cancel` of an emit it leaves to the page is left with it. The bootstrap keeps all of these in `deferred` ([§10.5.1.1](#_10-5-1-1-bootstrap-episode-ssr-hydration)), and the page that hydrates the snapshot runs them ([§10.6.2](#_10-6-2-hydration)). A page served without being hydrated runs none.

The compiler rejects an emit naming no effect ([E0104](./errors.md#e0104-undef-effect-init-not-effect-call)), so one reaches the dispatcher in four ways. A `mountCore` host that leaves out a standard effect's installer — `installToast` or `installConfirm` in `builtins`, or `routing` for `navigate`, `navigate-replace`, `navigate-back` and `scroll-to` — is the one way a correctly compiled program reaches it, and only on the live pass. The other three are a host-built `AppShape`, an `effects` map edited after codegen, and a codegen or plugin bug that drops an effect while an emit of it survives.

### 10.4.2 capability check

Checks whether each effect's `cap` is included in `app.caps`. A violation is not executed and is notified to `app.error`.

An effect with an empty `cap` is a standard presentation effect and passes ungated.

The notification is the `PanicInfo` of [lifecycle.md §7.2.3](./lifecycle.md#_7-2-3-the-app-error-reducer), under `category: "capability"`, with `location` naming the refused effect. It also goes to `console.error`, the channel the verification tiers read, and — where an episode is open around the emit — to that episode as a `panic` step. Nothing was thrown, so it carries no `stack` and no `cause`.

Both passes report, in the same words. What differs is what they can report *to*: `renderToString` has no `app.error` to fire, the same way a reducer panic on that pass is a `panic` step and nothing more ([§10.5.1.1](#_10-5-1-1-bootstrap-episode-ssr-hydration)), so on the server the console and the episode are the whole of it.

The episode a refusal attaches to is the one that **owns the emit**, which is not always the one in focus. Under the default policy the dispatcher refuses while the triggering episode is still open, and the step lands there. Under a deferred policy ([§10.4.3](#_10-4-3-policy-handling)) the launch fires from a timer or a queue tail, long after that episode closed; the step MUST still land on the episode that claimed the `effect-start`, and `episode-id` MUST name it — a refusal that fell back to "no episode" would leave that episode holding an `effect-start` and an `effect-cancel` and nothing else, which is what a replaced `debounce` timer looks like. Where a refusal produces both a `panic` step and an `effect-cancel`, the `panic` step comes **first**: the cancel settles the episode, and a reader meets the reason before the consequence.

Two emits have no episode to name: one from `app.init`, dispatched before the first episode opens, and one a hydrating page dispatches from `bootstrap.deferred` ([§10.6.2](#_10-6-2-hydration)), whose own episode the server committed. Each reports to the console and to `app.error`, carrying `episode-id: None`.

### 10.4.3 policy Handling

| policy | Implementation |
|---|---|
| parallel (default) | immediate dispatch |
| `latest` | cancel the running effect of the same name, start a new one |
| `latest-per-key(k)` | the same, per (effect-name, key) |
| `queue` | execute sequentially in FIFO |
| `debounce(d)` | wait d ms on calls of the same name and execute only the last; when it launches and only reads, cancel the running effect of the same name, whose result no reducer gets |
| `throttle(d)` | discard additional calls of the same name within d ms |
| `once` | discard calls whose in is `==` to one already seen |

**No policy holds a request back once the app stops.** A moment later there is no app to launch it. So:

- An emit made by an `app.stop` reducer launches at once: `debounce` sets no timer, `queue` does not wait for the entries before it, and `throttle` does not discard it for an open window. `once` still discards an `in` it has seen.
- A `storage.write` or a `session.write` that a `debounce` timer or a `queue` still holds launches just before those reducers run, so that what they write to the same key is what stays. It also launches when the browser fires `pagehide`, with or without an `app.stop` reducer, and as the app is disposed. The built-in handlers store the value as they are called, so it is stored by the time the page is gone.
- A waiting request of any other capability is not launched: it would be cut off, or arrive from a page that is no longer there. It ends with the page, or as the app is disposed ([§10.4.7](#_10-4-7-dispose)). To send one all the same, emit it from an `app.stop` reducer.

Which effects only read, and what becomes of a running request under each policy, is in [http.md §6.4.2](./http.md#_6-4-2-what-a-policy-does-with-a-running-request).

Under `once` two emits carry the same `in` when their inputs are `==` ([language §1.9.4](./language.md#_1-9-4-operator-types)): a record's fields or a Map's entries written in another order are the same `in`, while two picked Files with the same name, size and type are two, and so are inputs holding `Infinity` and `-Infinity`. An input that is `NaN`, or holds one in a field, an element, a payload or a `Map`'s value, is `==` to no input, itself included, so it is never discarded: neither two built apart, such as `{k: 0.0 / 0.0}` written in each emit, nor a slot holding `{k: 0.0 / 0.0}` emitted twice. A `NaN` in a `Map`'s key compares as the key it is stored under, so a `Map` keyed by `0.0 / 0.0` is discarded when it comes again. A `Decoder` has no `==` ([language §1.9.4](./language.md#_1-9-4-operator-types)), so an `in` that holds one compares the check the `Decoder` is: one for each `T` a `Decoder.Json(T)` names, and one for every `Decoder.Json` that names no type, so `{key: "k", decode: Decoder.Json("a")}` and `{key: "k", decode: Decoder.Json("b")}` are one `in`. A `Set` compares as `==` compares it, by the keys it is stored under. Every spent `in` is kept for the app's lifetime, and each emit is compared with them in turn. An `in` is spent by the first emit that carries it, whether its request runs, is refused ([§10.4.2](#_10-4-2-capability-check)) or is cancelled, and every later emit of that `in` is discarded. The one exception is a request that threw as its `effect-start` was recorded ([§10.4.5](#_10-4-5-delivery-of-results)): the throw is the host's logger failing, not an outcome of the request, so it spends nothing, and the next emit of that `in` launches.

### 10.4.4 retry

When `retry=...` is specified, retry on an `Err` result that is a 5xx/network error or has no `status`, waiting the intervals the policy names ([http.md §6.5](./http.md#_6-5-retry)).

A request cancelled during the wait between attempts ends the wait at once and makes no further attempt; its `.err` fires right away. Unmounting the app ends the wait too, as it ends every effect the app launched ([§10.4.7](#_10-4-7-dispose)).

### 10.4.5 Delivery of Results

On effect completion, the result is notified to the runtime as an `<effect-name>.ok($value, $input)` / `<effect-name>.err($error, $input)` event. The matching reducer is executed.

A request delivers **exactly one** result. An invoke that throws is that request's err, and so is one that resolves to anything but a `{kind, value}` result, such as a host provider with no `return`, which fails as if it had thrown. On an effect that fails with `Text` ([http.md §6.7](./http.md#_6-7-storage-effects)) its `.err` reducer receives the thrown value's text as that `Text`, and on any other effect the `{message: Text}` of [stdlib.md §2.5](./stdlib.md#_2-5-standard-capabilities).

What throws while that result is being delivered, past the body of a reducer it runs, is not a second result. The dispatch of what the reducer emitted can throw there, and so can a host's episode logger recording the reducer; a tile's own panic in the render after it stays a `tile-render` panic, which the render catches. The request has its one result by then, so its `.err` reducers do not run for it. The throw is an error of the app, reported as a reducer panic is ([lifecycle.md §7.2.3](./lifecycle.md#_7-2-3-the-app-error-reducer)): to `console.error`, as a `panic` step on the episode the result belongs to, and to `app.error`, under `category: "effect"` with a `location` naming the effect (`effect "loadNote"`). Each throw is reported once, a throw from the render after the reducer included, and the page has been rendered with what the reducer wrote by then ([What follows a committed batch](#what-follows-a-committed-batch)). The effect's other reducers on that result still run, as they do after a panic in one's body. A panic inside the body stays a reducer panic, under `category: "reducer"` and `location: reducer "<name>"`.

What throws past a request's launch, outside the reducers its result runs, is reported the same way: to `console.error`, and to `app.error`, under `category: "effect"` with a `location` naming the effect. A host's episode logger can throw there: as it records the request's `effect-start` or `effect-end`, and as the episode that claimed the request commits, which hands it to the logger's `onCommit` and `onEpisode` hooks ([§10.5.2](#_10-5-2-episode-store)). That episode commits once the scope of the request's result closes, once a throw as the request's `effect-end` is recorded releases it (below), or once something releases the request's `effect-start` before the request launches: the capability check refusing a request a policy deferred ([§10.4.2](#_10-4-2-capability-check)), a `debounce` emit replacing the request's pending timer, or an `http.cancel` ([http.md §6.4](./http.md#_6-4-cancellation)) removing its waiting `queue` entry or clearing its pending `debounce` timer. The report is a `panic` step on that episode while it has not committed. A throw as it commits comes once the episode has committed, so that episode does not get the step. When an emit released the request, the step goes on the episode its dispatch runs in, which the report's `episode-id` names, and the dispatch carries on: the throw is not the emitting reducer's, and a `debounce` emit that replaced the request is still scheduled, unless a reducer the report runs emits the same effect (whose emit replaces it even when it leaves nothing pending), cancels it through its id or the id of a request it replaced ([http.md §6.4](./http.md#_6-4-cancellation)), or disposes the app. Otherwise no episode gets the step and the report's `episode-id` is `None`. This holds under every policy ([§10.4.3](#_10-4-3-policy-handling)), those that record the `effect-start` at the emit included, and under `queue` the entries behind it still run. The request gets no result past the throw: after a throw as its `effect-start` is recorded its invoke does not run, and after one as its `effect-end` is recorded no `.ok` / `.err` reducer runs for it, nor one `app.http` names for its status, and an `err` it carried is not reported as an error no reducer took ([Standard Capabilities](./stdlib.md#_2-5-standard-capabilities)): the throw is what is reported. Under `once` a request that threw as its `effect-start` was recorded spends nothing ([§10.4.3](#_10-4-3-policy-handling)): its `in` is given back before the throw is reported, so the next emit of that `in` launches, an `app.error` reducer's included. Under `throttle` such a request still opens its window, so an emit within d ms of it is discarded, as one after a request that ran is. Under `debounce` such a request has replaced the pending timer, once, and leaves none of its own: an emit of the effect that a reducer the report runs makes, an `app.error` reducer's included, is the pending one, which a later emit replaces and an `http.cancel` of its id or disposing the app clears. After a throw as its `effect-end` is recorded, the request is released once the throw has been reported, so its `panic` step comes first. The episode that claimed it records `effect-cancel` (`targetId = <effect-name>`) in place of the `effect-end` it lacks, and settles: once nothing else holds it, it commits, is stored, and an `onEpisode` hook goes on handing over the episodes begun after it. When the throw came after the `effect-end` was recorded, the episode keeps that step and settles the same way, with no `effect-cancel`. A throw as the release commits the episode is reported as well, with `episode-id: None`.

A throw in the `latest-per-key` key of an `app.init` entry is reported the same way, as a throw past a request's launch is, though no request has launched yet: no reducer body emits the entry, so the mount reads its key as it dispatches the entry ([http.md §6.4](./http.md#_6-4-cancellation)). The report's `location` names the entry's effect. That entry's request does not run, the entries after it are still dispatched, and the app mounts. No episode of the app is open while the mount dispatches `app.init`, so no episode gets the step and the report's `episode-id` is `None`, unless the host's episode logger has an episode open as the mount runs, such as one another app sharing that logger opened: that episode gets the step, and the report names it.

The server pass ([§10.6.1](#_10-6-1-ssr)) delivers the result of an effect in the `app.init` chain the same way: the effect runs under the same `retry` ([§10.4.4](#_10-4-4-retry)), an invoke that throws fails with the same `.err` value, and the matching reducer is handed the same `$value` / `$error` and the same `$input`. Hydration does not run `app.init` again ([§10.6.2](#_10-6-2-hydration)), so what the server computed is what the hydrated page keeps, and it is what a mount computes.

### 10.4.6 Implementation of Standard Capabilities

| capability | Implementation |
|---|---|
| `http.*` | `fetch()` |
| `storage.*` | `window.localStorage` |
| `session.*` | `window.sessionStorage` |
| `indexed.*` | IndexedDB API |
| `nav.*` | History API |
| `clipboard.write` | Clipboard API |
| `geo.read` | Geolocation API |
| `notification.show` | built-in tile (toast/confirm/modal) |
| `log.write` | `console.log` |
| `analytics.send` | `app.analytics`: `provider: "console"` writes each event to `console.log`, `"noop"` drops it; without it, needs a host provider |
| `clipboard.read`, `crypto.*`, `media.*`, `socket.*` | needs a host provider ([Standard Capabilities](./stdlib.md#_2-5-standard-capabilities)) |

An effect of the program's own on `nav.*`, `log.write` or `notification.show` is answered as the standard effect on that capability is. The registry an invoke is handed answers `caps.provider(cap)` with the host's provider, or else with the handler of that standard effect, out of those the mount installed.

### 10.4.7 Dispose

Disposing the app, which is disposing its last view ([§10.9](#_10-9-runtime-api-for-embedding)), launches the storage writes that are still waiting ([§10.4.3](#_10-4-3-policy-handling)), runs its `app.stop` reducers ([Lifecycle §7.1.2](./lifecycle.md#_7-1-2-app-stop)) while everything else is still in place, and then ends every effect the dispatcher still holds. Any other `debounce` timer that has not fired and `queue` entry that has not started never launch. An effect already launched is aborted through its signal, whether its invoke is still running or it is waiting between `retry=` attempts ([§10.4.4](#_10-4-4-retry)); so is one that a cancel already aborted but whose result has not come back. A request an `app.stop` reducer emitted, or a storage write launched as the app stops, is not aborted in the middle of an attempt: that attempt goes on without the app, and `retry=` makes no other. Each of these records an `effect-cancel` step (`targetId = <effect-name>`) on the episode that claimed its `effect-start`, and that episode commits, its status unchanged, with no `effect-end`, before `dispose` returns. An invoke that disposes the app during the dispatch that launches it is the exception: its episode is still open, so it commits as that dispatch ends, and nothing the reducer emits after that point launches. If a logger hook (`onCommit` or `onEpisode`, [§10.5.2](#_10-5-2-episode-store)) throws on one of these commits, the others still commit and every episode is still handed over. Every other step of disposing, such as closing a dialog or taking a listener off, likewise runs whatever an earlier one threw, so the app is unmounted either way and its shape can be mounted again; `dispose` then throws what was thrown, including what each commit it makes before it returns threw: the one throw, or one `AggregateError` holding each in the order they were thrown. A `mount` that throws disposes the app the same way before the throw leaves it ([lifecycle.md §7.1.6](./lifecycle.md#_7-1-6-tile-mount-tile-unmount)), so the requests its `app.init` and the reducers the mount ran emitted end here too, except that each throw while disposing is reported rather than rethrown.

After that, nothing the app launched delivers a result. An invoke that answers once the app is disposed, including one that ignored its abort, reaches no `.ok` / `.err` reducer, records no step, and is not reported as an unhandled error. So when `dispose` returns, the episode of every effect the app launched has committed, each one ending where the app left it: a replay that takes each result from the log ([§10.5.3](#_10-5-3-replay)) finds none for a cancelled effect, and does not deliver one the app never received.

---

## 10.5 Episode Loop

The causal sequence derived from a single trigger is recorded as one **episode**.

### 10.5.1 Structure of an episode

```json
{
  "id": "ep_01JC...",
  "trigger": {"kind": "ui.click", "target": "AddBtn", "payload": {...}, "ts": ...},
  "steps": [
    {"kind": "reducer", "name": "addTodo", "slot-diffs": [...], "emits": ["persist"],
     "env-reads": [{"kind": "now", "value": 1717900000000}], "ts": ...},
    {"kind": "effect-start", "name": "persist", "args": {...}, "ts": ...},
    {"kind": "effect-end", "name": "persist", "result": "ok", "value": "()", "ts": ...},
    {"kind": "signal-update", "dirty-slots": ["todos"], "binds-updated": ["TodoList.row.0", ...], "ts": ...},
    {
      "kind": "panic",
      "message": "boom",
      "location": "reducer \"addTodo\"",
      "stack": "Error: boom\n    at ...",
      "cause": [{"message": "root", "stack": "..."}],
      "category": "reducer",
      "ts": ...
    }
  ],
  "status": "completed" | "panic" | "cancelled" | "ongoing"
}
```

A `reducer` step additionally carries:

- `refused`: `true` where a slot's refinement refused one of the batch's writes ([§10.3.3](#_10-3-3-batching)), so that none was made and nothing was emitted; `slot-diffs` and `emits` are empty. It is **omitted** on any other step, and a log written by an older runtime has none.
- `env-reads`: what the reducer body read from the **environment** while it ran, in the order it asked. An entry is `{kind, value}`; `kind` is one of `now` / `random` / `fresh-id` / `effect-id` / `prefers-dark` — the builtins whose answer comes from outside the program, so that nothing in the slots determines it. `effect-id` is what an `emit` expression reads under a policy that gives each emit an `EffectId` of its own ([http.md §6.4](./http.md#_6-4-cancellation)). Its value comes from the generator `<T>.fresh()` draws from, but it is a kind of its own, so a replay against a log recorded before an edit to the body — an `emit` added, or a log from before emits read anything — cannot hand a `fresh()` the answer an `emit` was recorded with, or the other way round. The field is **omitted** when the body read nothing, which is most reducers. A reducer whose batch a refinement rejected ([§10.3.3](#_10-3-3-batching)) still records its reads: the body ran, and a replay that re-runs it has to see the same answers or it may not reject at all.

  The recorded scope is the **reducer body**, and only that. The same builtins are callable anywhere an expression is ([§10.10](#_10-10-implementation-responsibilities-of-the-standard-library)) — `now` in a tile expression, `prefers-dark()` during a render — and a read outside a reducer body is **not** recorded and not reproduced. Nothing replays a render, so there is nothing for such a read to be reproduced against.

  What a read answers is journalled; what a value is later *formatted with* is not. `now.format(...)` and `Time.parse("yyyy-MM-dd")` resolve in the host's **local time zone** ([stdlib.md §2.4.2](./stdlib.md#_2-4-2-time)), which is not an `env-reads` kind, so an episode recorded in one zone and replayed in another reproduces the recorded instant and formats it differently. The guarantee below is over the five kinds, not over every value derived from them.

  `env-reads` is why a replay is the *same run*. An episode that recorded only what a reducer wrote could not be replayed: `replay` re-executes the body, and a body that reads the environment reads it again — a new die roll, a later instant — so the replayed `slot-diffs` belong to a different run than the recorded ones. `env-reads` is the recorded run's environment, kept so it can be handed back ([§10.5.3](#_10-5-3-replay)).

  Like `stack` / `cause` / `category` below, it is **optional** for forward compatibility: an episode log written by an older runtime carries no `env-reads` and MUST continue to parse and replay unchanged.

A `panic` step additionally carries:

- `name`: the reducer whose body threw, when the throw came from one (`location` is prose, and a replay needs a key). Absent for a `render` / `hydrate` panic.
- `env-reads`: what that body read before it threw, in the same shape as a `reducer` step's. A reducer that threw wrote **no** `reducer` step, so without these two fields the episode a user attaches to a bug report — the one that crashed — is the one a replay cannot reproduce: it re-reads the environment, takes a different branch, and completes.

- `stack`: the `Error.stack` of the caught throw, when available.
- `cause`: the flattened `Error.cause` chain, **nearest cause first, root-most last**, each link `{message, stack?}`. Capped at 8 links; self-cycles are broken.
- `category`: one of `reducer` / `effect` / `capability` / `tile-render` / `hydrate` / `route` / `slot` / `unknown` — where in the runtime the failure was caught, or, for an emit the dispatcher refused, which nothing threw, why it did not run. `effect` names the effect path, and its `location` names the effect: an emit the dispatcher could not run, one naming no effect in `app.effects` ([§10.4.1](#_10-4-1-acceptance)), a throw past a reducer's body while it ran on an effect's result, a throw past a request's launch outside those reducers, and, reported the same way, a throw in the `latest-per-key` key of an `app.init` entry, which the mount reads as it dispatches the entry ([§10.4.5](#_10-4-5-delivery-of-results)). `capability` is a known effect refused for its capability ([§10.4.2](#_10-4-2-capability-check)). `route` is a throw while the route the app mounts at was resolved, and its `location` names the location the router read ([routing.md §3.1.3](./routing.md#_3-1-3-404-is-reserved)). It is reported outside any dispatch, so its step is recorded only on an episode the host's episode logger has open then, as for a throw in an `app.init` entry's key. `slot` is a throw computing a slot's initial value, which keeps the app from starting, and its `location` names the slot (`slot "n"`); the mount reports it outside any dispatch too, so its step is recorded the same way ([language.md §1.4.1](./language.md#_1-4-1-syntax)). Emitted by the reducer / tile-render / hydrate / effect / capability / route / slot sites today; `unknown` is a reserved value so consumers can exhaustive-switch as future callsites are wired in. A capability provider throw surfaces as an `effect-end` with `result: "err"`, NOT as a `panic` step, which is a different thing from the two refusals and from the delivery and launch throws: that effect ran, and failed.
- `handled`: `true` when an `error-boundary` caught the panic ([lifecycle.md §7.3](./lifecycle.md#_7-3-error-boundaries-per-tile)) — the program handled it. It is written when the boundary catches, before the fallback is built, so it does not say the fallback rendered: a panic the fallback throws in turn is one more panic, recorded as a step of its own, and with no other boundary around it nothing handles that one. **Absent** on every other `panic` step, and a step without it is a panic nothing handled. An `app.error` reducer does not make one handled, and neither does a `route.error` reducer: each is told about the panic, which is still reported to the console the verification tiers watch. Whether a panic was handled is what a tool reporting panics asks — the dev server's error overlay opens for an unhandled one and not for a handled one ([§10.7](#_10-7-development-server)) — and `@kumikijs/runtime` exports the rule as `isUnhandledPanic(step)`. The field says it, not the step's `location` or its place among the episode's steps: a caught panic can be an episode's last step, and an unhandled one can be followed by the steps a dispatch records after it.
- `tile`: the tile a `tile-render` panic is attributed to. For one no `error-boundary` caught it is the route target the panic escaped, the tile `route.error`'s `$event.location` names; for one a boundary caught it is the step's `location`. **Absent** where no route target was being built, as in a program whose panic is outside every route, and on a `panic` step of any other category: a reducer's name is in `name`.

A `tile-render` step's `location` is `render` for a panic no `error-boundary` caught and `reconcile` for the diff's own safety net. For one a boundary caught it is the `location` the fallback's `PanicInfo` carries — the route target the panic escaped before a boundary caught it, and the tile that declares the boundary otherwise ([lifecycle.md §7.3](./lifecycle.md#_7-3-error-boundaries-per-tile)) — so the step and the fallback name the same place. A caught panic is recorded too — on the episode open around the render, which is the one its fallback's `episode-id` names — with `handled: true`, and makes that episode `status: "panic"` like any other `panic` step: the status says the episode holds a `panic` step, and `handled` says whether anything handled it. A step is recorded on every render that catches; nothing is deduplicated. A render with no episode open around it records nothing, the first render and one a navigation starts among them. `MountOptions.onCaughtPanic` is told of every panic a boundary catches, with an episode open or without, as `{message, tile}`; it is what a scenario's `boundaryFired` reads ([testing.md §8.10](./testing.md#_8-10-the-three-layers-of-tooling-verification)).

`stack`, `cause`, `category`, `handled` and `tile` are **optional** for forward compatibility: episode logs written by older runtimes carry only `message` / `location`, and MUST continue to parse and replay unchanged. Readers that don't recognise a field MUST ignore it. A step without `handled` reads as unhandled, so in a log an older runtime wrote, a panic a boundary caught reads as unhandled too. The `stack` and the cause **chain** are dev-tooling and stay here: the runtime never splats the `PanicRecord` into a user reducer `$event`. What a program is handed is the `PanicInfo` [lifecycle.md §7.2.3](./lifecycle.md#_7-2-3-the-app-error-reducer) declares — `message`, `location`, `category`, the id of this episode as `episode-id`, and `cause` as the **nearest** link's message alone, with no stack on it.

Reserved `trigger.kind` values: `ui.click`, `ui.submit`, `ui.change`, `ui.input`, `lifecycle`, `route.enter`, `timer`, `effect.ok`, `effect.err`, `init`, and **`ssr.hydrate`** (the SSR bootstrap, see [§10.6.2](#_10-6-2-hydration)). `ssr.hydrate` is asymmetric: the server constructs it during `renderToString`, ships it to the client as JSON, and the client logger ingests it directly — the client MUST NOT open an `ssr.hydrate` episode itself via the usual `beginTrigger` path.

An `effect-end` step, and an `effect-cancel` step naming an effect (**Cancel attribution** below), additionally carries:

- `answers`: which emit of that effect in the episode it is the outcome of, as the place of that emit's `effect-start` among the episode's `effect-start` steps for the effect, counting from 0. It is written only when that is not the earliest of them still waiting for an outcome, as when two emits of one effect settle in the other order than they started: after `quote("a")` and `quote("b")` start, `b`'s result is `{"kind": "effect-end", "name": "quote", "result": "ok", "value": "v:b", "answers": 1, "ts": ...}`, and `a`'s, which then waits alone, carries no `answers`. A step without it answers the earliest one still waiting, which is how replay pairs it ([§10.5.3](#_10-5-3-replay)). The field is optional for forward compatibility, as `env-reads` is: a log an older runtime wrote carries none, and replay pairs each of its outcomes with the earliest emit of its effect still waiting for one, so where two emits of one effect settled out of start order, each outcome is paired with the other emit.

**A bound control's write is an episode of its own.** A `bind=` control — `input`, `textarea`, `editable`, `select`, `check`, `switch`, `radio`, `slider` ([forms.md §5.1](./forms.md#_5-1-two-way-binding-of-individual-inputs)) — writes its slot with no reducer behind the write, and the write is as much the program's input as a click is. So the writes the slot takes are journalled, as an episode that commits as it opens; without it, a reducer that later reads the bound slot, as a form's submit does, would replay against the slot's default:

```json
{
  "id": "ep_01JC...",
  "trigger": {"kind": "ui.input", "target": "draft.title", "ts": ...},
  "steps": [
    {"kind": "bind", "slot": "draft", "path": ["title"], "value": "milk",
     "slot-diffs": [{"name": "draft", "before": {"title": "", "body": "x"}, "after": {"title": "milk", "body": "x"}}],
     "ts": ...}
  ],
  "status": "completed"
}
```

- `trigger.kind` is the event the control writes on: `ui.input` for `input`, `textarea`, `editable` and `slider`, and `ui.change` for `select`, `check`, `switch` and `radio`. `trigger.target` is the bind path as `data-kumiki-bind` names it ([§10.3.5](#_10-3-5-the-bind-path-of-input-textarea-select)). The trigger carries no payload.
- The one `bind` step carries the `slot`; the `path` within it, for a control bound through one (absent for the slot itself); the `value` the control wrote there; and `slot-diffs`, the whole slot before and after the write. Each element of `path` is a field name (`"title"`), `{"at": <key>}` for an index into a `List` or a `Map` (`{"at": 2}`, `{"at": "k"}`), or `{"get": true}` for the payload of an `Option` or a `Result`, so `bind=rows[2].title` is `[{"at": 2}, "title"]`. Replay makes the write again from `slot`, `path` and `value`, or `writes` below ([§10.5.3](#_10-5-3-replay)), and `slots-equal: from-log` reads the slot's recorded value from `slot-diffs` ([testing.md §8.6](./testing.md#_8-6-episode-replay)).
- **Consecutive writes to one place are one episode.** Typing writes at every keystroke, and the program runs nothing between two of them, so a write joins the episode of the write before it when both have the same `trigger.kind` and `trigger.target`, no other episode has begun since, and the slot still holds what the earlier write left. The joined episode keeps its `id`, its `trigger` and the slot's `before`, and takes the later write's `value`, `after` and step `ts`. Its step also carries `writes`, every write that joined into it in order, the last of which wrote `value`: replay makes each in turn, since a program edited since can refuse one and take another ([§10.5.3](#_10-5-3-replay)). A write there is `{"value": <value>}`, or, where text follows text, what it put in place of the `cut` characters at `at` (`cut` is absent for none and `put` for nothing). So typing `milk` into an empty field logs the episode above, not four, with `"writes": [{"value": "m"}, {"at": 1, "put": "i"}, {"at": 2, "put": "l"}, {"at": 3, "put": "k"}]` in its step. A step that no other write joined carries no `writes`. A write into another field, a click, a reducer the writes themselves run (a `ui.input` reducer on the control, a `tile.mount` in the render), or a slot written in between by something that is not journalled, starts the next one. [§10.5.2](#_10-5-2-episode-store) says when each hook is handed it.
- A write the slot does not take is not journalled: a value its refinement refuses, and text an `Int` / `Float` / `Time` field cannot read ([forms.md §5.1.2](./forms.md#_5-1-2-handling-of-refinement)). Neither moved the slot.
- A write to a `volatile` slot is not journalled either: no `bind` step is written for it, and no `slot-diffs` carry the slot. A replayed reducer that reads one reads what the replay left there, which is its default when no replayed reducer writes it, and not what was typed.
- The episode commits as it opens, so the render a write causes runs after it. A reducer it fires, such as a `tile.mount`, opens an episode after the bind's, and so does a reducer subscribed to the same control's `ui.input` / `ui.change`, which runs after the write.
- A slot a host writes through a Web Component's `setSlot` ([§10.9.1](#_10-9-1-web-component-embedding-definekumikielement)) has no control behind the write, and is not journalled.

**Volatile text.** What a `volatile` slot holds passes through the log in more places than the slot's own writes: `emit login({password: password})` gives it to an effect, and the reducer that fills the slot runs on an event or an answer that carries it. So in an episode the log keeps, `"[volatile]"` stands in place of each of these texts:

- In the `args` of an `effect-start`, and of a `deferred` emit ([§10.5.1.1](#_10-5-1-1-bootstrap-episode-ssr-hydration)): a text a `volatile` slot held when one of the episode's reducers ran, or that one of them wrote to it. A text inside the slot's value counts, such as a field of a record or the payload of an `Option`.
- In the `trigger.payload`, and in the `value` of an `effect-end`, which the episode's reducers ran on: a text one of them wrote to a `volatile` slot, also where the slot's refinement refused it. One they put in an ordinary slot as well, as a member of a `Set` or a key of a `Map` too, stays, since `slot-diffs` holds it and a replay has to arrive at it.
- In both: the text of a password field (`type="password"`) or of a **volatile control**, and the `key` and `code` of a key that types a character into one, whatever the program does with them and whichever reducer hears them first, one on a container around the control included. A key a browser does not name the character of (`Dead`, `Process`, `Unidentified`) counts as one that types. An ordinary slot the reducers put the text in keeps it in the payload, as above.

A volatile control is an `input`, `textarea`, `editable`, `select` or `radio` that is bound to a `volatile` slot or shows something of one, whether it names the slot or something the slot's value was given to: the name of a `for`, of a `match` arm, or a tile's `$1`. So is any tile one of whose reducers writes something of its event to a `volatile` slot. A field that only happens to show a text a `volatile` slot holds has that text hidden, and not the keys typed into it.

A reducer that panicked leaves no word of what it had written. Where its body writes something of what it runs on to a `volatile` slot, every text of that counts as written there, but the `id` and `type` that tell the tile of a `ui` event from another.

So `{"kind": "effect-start", "name": "login", "args": {"email": "yui@example.com", "password": "[volatile]"}, ...}`. Only the log's copy changes: the effect, the reducers and the page that runs a `deferred` effect are given the text itself.

The log looks for whole texts and no further. A text made from one (`"Bearer " + token`), a number, a member of a `Set` or a key of a `Map`, what a panic's message quotes and what a reducer read from its environment (`env-reads`) are written as they are. So give an effect the slot's text itself and build a header from it in `map-request`, whose request the log does not hold.

A replay runs on `"[volatile]"` where the recorded run had the text, so a reducer that measures a password or splits one can go another way than it did. A `from-log` mock lets it stand for any text ([§10.5.3](#_10-5-3-replay)). A refinement cannot judge the text either: of a write that puts one to a `volatile` slot, replay takes the recorded run's word, and refuses the batch where its step is `refused`.

**Deferred-policy effect attribution.** Effects emitted under `policy=debounce(d)` or `policy=queue` launch AFTER the triggering reducer's episode has nominally ended: a `debounce` launch when its `setTimeout` fires, a `queue` launch when the entries ahead of it have settled. The dispatcher therefore claims the `effect-start` step (and its episode-token) at *dispatch* time, not at the eventual `launch`, so the deferred `effect-end` and its `.ok` / `.err` reducer chain stay on the originating episode — the causal chain stays whole. A claimed launch that is dropped before it runs records an `effect-cancel` step on that episode in place of an `effect-end`; **Cancel attribution** below says when. `policy=throttle(d)` launches synchronously on the leading edge (so the standard sync path attaches `effect-start`); subsequent dispatches within the window are silently suppressed — the originating reducer's `emits` list shows the suppressed effect name, but no `effect-start` follows.

**Cancel attribution.** An `effect-cancel` step records that something was released, or that an `http.cancel` found nothing to release, and is written in two places:

- An `http.cancel` emit ([http.md §6.4](./http.md#_6-4-cancellation)) that released what its id names records `{"kind": "effect-cancel", "targetId": <EffectId>}` on the episode that emitted it. Released is one of three things: a request in flight was aborted, a `queue` entry still waiting was removed, or a `debounce` timer still pending was cleared, one that an emit releasing the request it replaced has yet to set included ([§10.4.5](#_10-4-5-delivery-of-results)). A request is in flight from its launch until its result arrives, the waits between `retry` attempts included; the reducers its result runs come after that, so a cancel they emit for its id finds that request over. `targetId` is the id the cancel named, also when that id reached a request through absorption: a cancel of an emit its policy dropped aborts the request that absorbed it, and the step names the dropped emit's id, while the aborted request's own id appears nowhere in it. A cancel that released nothing records the same step marked `"released": false`: `{"kind": "effect-cancel", "targetId": <EffectId>, "released": false}`. It names an id no request runs under; the id of a request that already completed; `EffectId.none`, whose `targetId` is `""`; the id of an emit its policy dropped, after the request that absorbed it has settled; or the id of a completed `throttle` request whose window is still open — the window marker is not a pending launch, and cancel leaves it. So the log says which id the cancel named, which the reducer step's `emits`, holding the cancel effect's name alone, does not: `""` is an id that was never captured, and any other is one that was wrong or came too late. A step with no `released` did release something, as every such step of a log written before the field existed did. The aborted request's `.err` (`message: "aborted"`) lands on the episode that started it.
- A launch that was claimed and then dropped before it ran records `{"kind": "effect-cancel", "targetId": <effect-name>}` on the episode that claimed its `effect-start`, which settles that episode: a `debounce` timer replaced by a newer emit or cleared by a cancel, a `queue` entry a cancel removed, a launch still pending at unmount, and a deferred launch the capability check refused ([§10.4.2](#_10-4-2-capability-check)). A read that a newer one replaced under `debounce` while it ran ([http.md §6.4.2](./http.md#_6-4-2-what-a-policy-does-with-a-running-request)) records the same step. A cancel that clears a timer already set or removes a queue entry therefore writes both steps: one on the episode that claimed the launch and one on the episode that emitted the cancel (the same episode when one reducer did both). A cancel of an emit still releasing the request it replaced writes only the second, since that emit has not claimed its `effect-start` yet. A request whose `effect-end` the log did not record, because the logger threw before recording it ([§10.4.5](#_10-4-5-delivery-of-results)), records the same step after its `panic` step, and settles its episode the same way.

#### 10.5.1.1 Bootstrap episode (SSR hydration)

The server-side `renderToString` pass collapses the entire `app.init` causal chain into a single bootstrap episode and ships it inside the SSR snapshot ([§10.6.1](#_10-6-1-ssr)). Its shape is just an Episode (above) with these additional contracts:

- `trigger.kind = "ssr.hydrate"`, `trigger.target = <initial-route-path>`.
- `steps` mirror the real server-side execution: each `app.init` emit produces a paired `effect-start` / `effect-end`, the matching `{effect, outcome}` reducer adds a `reducer` step (with `volatile`-filtered `slot-diffs`), and a final `signal-update` lists the non-`volatile` slots that changed. There is no synthesised `ssr.bootstrap` step — the chain stays in the canonical episode grammar so replay tooling works unchanged.
- Two emits produce no pair. One is an emit the capability check refuses ([§10.4.2](#_10-4-2-capability-check)): the pass records `effect-start`, then a `panic` step carrying the refusal, then `effect-cancel` (`targetId = <effect-name>`), and runs nothing. A reader MUST NOT take that unpaired start as truncation or as an effect still in flight — the episode is complete, and the emit did not run; the `panic` step says why, and makes the episode `status: "panic"`. The live dispatcher writes the same three steps in the same order for a refusal under a deferred policy, which is the case where it too claimed a token; under the default policy it returns before claiming one, so only the `panic` step lands. Either way both sides report the refusal, and `status` is `"panic"` wherever the step is. The other is an emit naming no effect in `app.effects` ([§10.4.1](#_10-4-1-acceptance)): the pass records the `panic` step alone, with no `effect-start` before it and no `effect-cancel` after, because there is no effect to have started — and the live dispatcher writes the same: with no effect there is no policy to defer it.
- An emit the pass leaves to the page, of a standard effect, of one on what only a page has, or of a cancel of either ([§10.4.1](#_10-4-1-acceptance)), records no step at all. The episode carries it in `deferred` instead: a list of `{"effect": <name>, "args": [<input>]}` beside `steps`, with an empty `args` for an effect emitted with no input, such as `navigate-back()`, in the order the chain emitted them, whether an `app.init` entry or a reducer of its results did. An entry whose `EffectId` a reducer kept (`let id = emit locate()`) has it beside them, as `"id"`, and the page runs the effect under it, so a cancel by the kept id finds it. Under `latest` and `latest-per-key`, the policy says what the id is, and the entry has none. A chain that emitted none carries no `deferred`, and no other episode does.
- The render that serves the page is the chain's last step: it runs inside the episode, which commits after it. A render nothing panics in adds nothing. Each panic an `error-boundary` catches in it adds a `panic` step after the chain's (`category: "tile-render"`, `location` the one the fallback is handed, `handled: true` — [§10.5.1](#_10-5-1-structure-of-an-episode)), which makes the episode `status: "panic"`, and the fallback served in the HTML carries the bootstrap's id as its `episode-id` ([lifecycle.md §7.2.3](./lifecycle.md#_7-2-3-the-app-error-reducer)). A render panic no boundary catches is not recorded here: it escapes `renderToString` as a throw.
- **The page is served a copy that holds no value it does not show.** An effect's answer is what the server read, such as a user's whole row of which a reducer kept the name, and its input can carry a credential. So in the episode of the snapshot, and in the `bootstrapEpisode` that `renderToString` answers beside it, an `effect-start` has no `args`, an `effect-end` no `value`, a `reducer` or `panic` step no `env-reads`, and a `panic` step no `stack` or `cause`; `"withheld": true` beside `steps` says so. What the page does need stays: the names, the order and the outcome of each step, a panic's `message` and `location`, the last write of each slot, which is what the snapshot carries, and the `args` of a `deferred` effect, which the page is the one to run. Those are the whole input, with what a `map-request` leaves out of the request, since the page hands the input to the reducers of the result; `check` warns where neither reads a part of it ([W0231](./errors.md#w0231-unread-input-served-warning)). A slot the chain wrote more than once has one entry in the `slot-diffs` of the copy, on the step that wrote it last, whose `before` is what the first write found. Write nothing into those that a visitor may not read.
- **The page's log hides what the server's does.** Beside the `args` of a `deferred` effect that hold volatile text, the copy names each such text, `"volatile": ["t-81f3"]`. The page runs the effect on the `args` as they are. Its log keeps the bootstrap without that list, with `"[volatile]"` in place of each text it names, there and in every later episode.
- The server is handed the whole episode, with volatile text hidden as in any log ([§10.5.1](#_10-5-1-structure-of-an-episode)), by the `onEpisode` option, `renderToString(app, {onEpisode: (episode) => …})`, once for each render, for a log it keeps. That is the one `kumiki replay` runs the chain of again ([§10.5.3](#_10-5-3-replay)).

Example, as `onEpisode` is handed it:

```json
{
  "id": "ep_01JC...",
  "trigger": {"kind": "ssr.hydrate", "target": "/", "ts": 1717900000000},
  "steps": [
    {"kind": "effect-start", "name": "loadUser", "args": {"url": "/api/me"}, "ts": 1717900000001},
    {"kind": "effect-end", "name": "loadUser", "result": "ok", "value": {"id": "u_1"}, "ts": 1717900000045},
    {"kind": "reducer", "name": "loadUser.ok", "slot-diffs": [{"name": "user", "before": null, "after": {"id": "u_1"}}], "emits": [], "ts": 1717900000046},
    {"kind": "signal-update", "dirty-slots": ["user"], "binds-updated": [], "ts": 1717900000047}
  ],
  "status": "completed"
}
```

### 10.5.2 episode store

- The most recent N in memory (default 100)
- The most recent M in localStorage (default 20, size limit 5MB)
- During development, write to a file with `--episode-log /path/to/log.jsonl` (`kumiki run` also takes the path from `KUMIKI_EPISODE_LOG`). The page `kumiki dev` serves sends its episodes to the dev server, which writes them; the server refuses one a page of another origin sends (403), since a browser lets any page post to `localhost`

The file `kumiki run` writes is a separate store, not a copy of the in-memory one. It holds every episode the run commits, one JSON object per line, and N does not bound it. The run appends to the file rather than truncating it, so a file that starts empty begins with the run's first episode, which is where replay from slot defaults ([§10.5.3](#_10-5-3-replay)) starts, even for a run that commits more than N. When the scenario ends, the run disposes the app, which cancels every effect still running or waiting in a `retry=` backoff ([§10.4.7](#_10-4-7-dispose)). Their episodes commit before the run returns, each ending in an `effect-cancel`, so the file holds them too; whatever those effects answer afterwards is not recorded at all.

The bootstrap episode (`trigger.kind = "ssr.hydrate"`) is stored on the same path as any other episode: appended to the in-memory ring and (when localStorage mirroring is enabled) persisted on the same eviction policy. No special pinning — once enough later episodes accrue, the bootstrap eventually falls off the tail like any FIFO entry. Hydration runs `persistLocalStorage()` as part of the ingest so the mirror reflects the bootstrap immediately (an AC for [§10.6.2](#_10-6-2-hydration) verification).

**Every store holds episodes in the order their triggers began**, which is not always the order they commit. An episode commits when its causal chain is done, and the chain of an effect still in flight ends only when that effect settles — a deferred launch stays on the episode that emitted it ([§10.5.1](#_10-5-1-structure-of-an-episode)) — so an episode whose trigger began later can commit first. The in-memory store and its localStorage mirror take an episode when it commits, at its trigger's place: one that commits after an episode begun later goes in ahead of it. When the ring is already full of episodes begun after it, one that commits late is dropped as soon as it goes in, so neither `list()` nor the mirror ever holds it. The logger's `onEpisode` hook is handed an episode once it and every episode begun before it have committed: one that commits while an earlier episode still waits on an effect is held until every episode begun before it has committed, and then handed over after them. A file the hook appends to as it is handed each episode, as the `kumiki run --episode-log` file is, therefore lists the episodes in the same order without putting a line before another; the dev client sends its episodes to the server one request at a time, so the `kumiki dev --episode-log` file does too ([§10.7](#_10-7-development-server)). Replay runs episodes in this order ([§10.5.3](#_10-5-3-replay)). A bootstrap takes its place when it is ingested. The logger's `onCommit` hook is handed each episode as it commits instead, in the order episodes commit, which is what a view that refreshes on each commit, such as the dev panel, follows. A bound control's episode ([§10.5.1](#_10-5-1-structure-of-an-episode)) is in the in-memory store and its mirror from its first write, and `onCommit` is handed it again, under the same `id`, for each write that joins it. `onEpisode` is handed it once, when no write can join it any more: as the next episode begins, as the app is disposed, or as the host calls the logger's `endBindRun()`, after which a write starts an episode of its own. The dev client calls it once typing has rested for half a second and as the page is left, so the `kumiki dev --episode-log` file has the last field typed in too. A hook that throws keeps no other episode from being handed over: the commit rethrows the first throw once it has handed over every episode it owes. What `onEpisode` throws as an episode begins, when it is handed the bound control's episode before it, is rethrown by the next commit, so the trigger that began keeps its episode.

While an episode waits on an effect, no episode begun after it reaches `onEpisode`, and the logger keeps every episode it holds back for the hook, one the ring has already dropped included. So one whose effect never settles holds back, and keeps in memory, every episode after it, for as long as the logger lives. A logger with no `onEpisode` holds nothing back, and keeps no episode the ring has dropped. In `kumiki run` nothing is still held when the file closes: the run disposes the app before it returns, and the dispose commits every episode still waiting, as above, and hands over a bound control's last one. The writers that can be left holding episodes are the ones that no dispose ends: `kumiki dev --episode-log`, a host's own `onEpisode`, and a page that runs for a long time.

### 10.5.3 replay

```bash
kumiki replay <input.kumiki> --from-log <log.jsonl>           # replay every episode in the log
kumiki replay <input.kumiki> --from-log <log> <episode-id>    # replay one episode by id
kumiki replay <input.kumiki> --from-log <log> \
  --mock 'loadUser: from-log' --mock 'persist: ignore'        # repeatable; each entry follows §8.6's mock grammar
kumiki replay <input.kumiki> --from-log <log> --until-step 5  # stop after the 5th observed step
```

- `--from-log` is currently required. The bare `kumiki replay <episode-id>` form (against the runtime's in-memory store, [§10.5.2](#_10-5-2-episode-store)) needs a long-lived dev-server context and is out of scope for the CLI verb.
- `--mock '<effect>: <spec>'` is repeatable. `<spec>` takes the forms of `episode-test.mocks` ([§8.6](./testing.md#_8-6-episode-replay)): `from-log` | `ignore` | `ok(<json>)` | `err(<json>)`. As in a test's mocks, where a missing value is [E0213](./errors.md#e0213-call-arity-mismatch), an outcome carries exactly one value: `ok()` and `err()` are refused as any malformed `<spec>` is, with an `invalid --mock` message and exit code 2. `ok(null)` / `err(null)` write `null` itself, which an `err` on an effect that fails with `Text` reads as the text `"null"`, as below. The payload is parsed as JSON, so `ok({"id":"u1"})` works on the command line as-is. It is never typechecked, so an `err` on an effect that fails with `Text` is read as a provider's err value is ([§8.5](./testing.md#_8-5-effect-mock)): a `Text` as written, a record with a `Text` `message` as that field (`err({"message":"blocked"})` delivers `"blocked"`), and anything else as its JSON text (`err(null)` delivers `"null"`). A recorded `effect-end` replayed by `from-log` is read the same way, and so is the one an `ssr.hydrate` bootstrap's entry reducer takes as its `$1` (below). A recorded `effect-end` that carries no `value`, from either, delivers `null` to an `ok` reducer.
- An effect with no `--mock` entry is dropped (matches `episode-test`'s default).
- `--until-step N` counts each observed step (reducer / bind / effect-start / effect-end / effect-cancel / signal-update / panic) as one, globally across all replayed episodes, 1-indexed. A `bind` step is one step however many writes joined into it, so a replay stops before or after a run of typing and not inside it. The slots at the moment of interruption are printed, and the `N episode(s) replayed` count ends at the episode the run stopped in: the episodes after it were not replayed.
- Replay synthesises a `signal-update` event per episode from the slots a reducer or a bind write actually changed. A write changes a slot when the value it leaves there is not the one the slot held, compared as a test compares values ([testing.md §8.2.2](./testing.md#_8-2-2-wildcards)): as `==` compares them, except that `NaN` is the same as `NaN`. So `f := f` on a `Float` slot holding `NaN` changes nothing, and neither does a write that builds anew a record holding `NaN` from what it held, nor one that writes a field to what it held beside a part holding `NaN`. Recorded `signal-update` entries in the input log are not re-played verbatim (they're advisory provenance, not driving input).
- **Episodes replay in the order the log lists them, each whole.** The log lists them in the order their triggers began ([§10.5.2](#_10-5-2-episode-store)), so replay applies the triggers in the order the run received them. It runs an episode's entry reducer, the effects that reducer emits, and their `.ok` / `.err` chains to the end before it starts the next episode: a mocked effect delivers its result as soon as it is emitted. In the recorded run an effect can settle after later triggers — a `debounce` or `queue` launch, or a request still in flight when the next click came — and its chain then ran after their reducers, on the slots they wrote. Replay runs that chain ahead of them, on the slots its own episode left. A chain reducer that reads a slot a later trigger wrote therefore reads the value from before that trigger, and one that writes a slot a later trigger also writes is overwritten by it rather than overwriting it. That failure is silent: replay reports nothing for it. An `episode-test` with `slots-equal: from-log` expects each slot's last recorded value in the order the log lists the episodes ([testing.md](./testing.md#_8-6-episode-replay)). The log records the chain's `slot-diffs` as the run computed them, so such a test fails on a slot the chain computed from what a later trigger wrote, and a record has to give that slot the value the replay computes. It does not catch an overwritten slot: the later trigger's diff comes after the chain's in the log, so the test expects the trigger's value, which the replay also ends on, and it passes on a value the run did not end with.
- **An emit the dispatcher refuses replays as a refusal.** Replay looks each emit up as the live dispatcher does before it reaches the emit's mock. An emit naming no effect of the program ([§10.4.1](#_10-4-1-acceptance)), and an emit of an effect whose `cap` `app.caps` does not declare ([§10.4.2](#_10-4-2-capability-check)), run nothing: replay records the `panic` the run recorded, with the same `category` (`effect` or `capability`), `message` and `location` (`effect "<name>"`), reported and counted as a reducer's panic is. Replay refuses each emit as if it were the effect's only one, and records around it the steps the live dispatcher writes for that one emit. An emit naming no effect has no `effect-start`. Neither has a refused capability, except under `debounce` and `queue`, which claim the `effect-start` at the emit ([§10.4.3](#_10-4-3-policy-handling)): there the panic comes right after that emit's own `effect-start`, followed by the `effect-cancel` that releases it, printed `[effect-cancel] <name>`. No `effect-end` follows and no `.ok` / `.err` reducer runs, whatever the effect's mock names. The program's `app.error` reducers are told about the refusal as the run told them (below): right after the panic, or, under `debounce` and `queue`, not in this episode at all. Those policies launch the emit once the episode's batch is over, so the dispatcher refuses it then, and the run told `app.error` in an episode of its own, which the log carries and replay replays as it does any other.
  - Replay keeps no policy state from one emit to the next, as it keeps none for the emits it dispatches, so where the run's policy acted across emits the two differ. Under `once`, `throttle` and `debounce`, replay reports a panic for each refused emit where the run reported one only for the emit that launched: `once` discards a later emit of the same `in`, in a later episode too, `throttle` discards one inside its window, and under `debounce` an emit the next one replaces is cancelled before it launches. Under `queue` and `debounce`, the run records the panic when the held-back launch runs, after the steps of what the reducer emitted next; replay records it right after the emit's own `effect-start`. Under `once` and `throttle`, each of those panics is told to `app.error` (below), so its reducers also run for an emit the run discarded.
  - A standard effect ([stdlib.md §2.6](./stdlib.md#_2-6-standard-effects)) is refused only for want of the capability `mount` installs it under: `log.write` for `log`, `nav.push`, `nav.replace` and `nav.back` for `navigate`, `navigate-replace` and `navigate-back`, `notification.show` for `toast` and `confirm`, and none for `scroll-to`. `mount` installs it into `app.effects`, so a compiled program's own table lacks it, and replay, which mounts nothing, checks that capability in its place. A `mountCore` host that leaves out a standard effect's installer gets a live refusal for want of an entry ([§10.4.1](#_10-4-1-acceptance)), which replay does not reproduce. An `http.cancel` effect releases a request rather than launching one, so replay does not check its capability, as the live dispatcher does not check it ([http.md §6.4](./http.md#_6-4-cancellation)).
- **A standard effect a bootstrap's reducer emitted is left to the page.** The server pass runs none and records no step for one ([§10.5.1.1](#_10-5-1-1-bootstrap-episode-ssr-hydration)): the page that hydrates its render dispatches it, and its result opens a later episode, on the reducer it runs. So in an `ssr.hydrate` bootstrap replay passes over an emit of a standard effect the program does not declare, whatever its mock and whether or not `app.caps` declares its capability, and the reducers its result ran replay in the episode that recorded them.
- **A failure is told to the program's `app.error` reducers, as the run told them.** After a replayed reducer's panic, and after an emit replay refuses as a reducer's batch goes out under a policy that does not claim its start at the emit (above), replay runs each `app.error` reducer the program declares, in the order it declares them, before anything else in the episode runs. Each is handed the `PanicInfo` the run handed it ([lifecycle.md §7.2.3](./lifecycle.md#_7-2-3-the-app-error-reducer)): the failure's `message`, `location` and `category`, the nearest `cause`, and the episode's id as `episode-id`. They replay as any reducer does, with their writes, their emits under the mocks, the recorded `env-reads` of their own steps, and a trace line each. So an `episode-test` with `slots-equal: from-log` over a log of a program that keeps its failures in a slot ends on the slots the run ended on, unless replay told `app.error` about an emit the run discarded (above). A failure of an `app.error` reducer's own inside the episode, a panic in its body or an emit refused as its batch goes out, is reported and counted, and is not told to `app.error` again, as the run does not tell it again. In an `ssr.hydrate` bootstrap ([§10.5.1.1](#_10-5-1-1-bootstrap-episode-ssr-hydration)) replay tells no one: the server pass that recorded it has no `app.error` to tell, and the client does not tell it on hydrate, so a panic or a refusal there runs no `app.error` reducer. A `bind` panic, which only replay raises (below), is told to no `app.error` reducer: the live write raised nothing.
- **A bound control's write is made again, not inferred.** An episode of `bind` steps ([§10.5.1](#_10-5-1-structure-of-an-episode)) runs no reducer. Replay writes each step's `value`, or each of its `writes` in turn, at its `path` into the slot as the replay has left it, through the slot's refinement as the control's write went, and prints `[bind] <bind path>  <slot>: <before> -> <after>`, leaving the diff out when the write changed nothing (`[bind] draft`). The rest of the slot is what the replayed reducers made it, not what the log recorded, so a reducer that now writes another field of it differently shows in the final slots rather than being written over by the recorded value.
  - A write the program's refinement now refuses leaves the slot, as it would live, and its line ends `(refused <value>)` in place of the diff it does not have: `[bind] draft  (refused "milk")`. Where several writes joined into the step, the slot stays at the last of them the program takes, as it would under the typing, and the line carries both when `value` is refused: with `draft : Text where len-lt(4)`, typing `milk` replays as `[bind] draft  draft: "" -> "mil"  (refused "milk")`. That is not a failure in itself; an `episode-test` with `slots-equal: from-log` fails at the slot.
  - A `path` the replayed slot no longer has cannot be written: an index past the end of a `List` the replayed reducers left shorter, a key a `Map` lacks with more path after it, or the payload of an `Option` that is `None` or a `Result` that is `Err`. It is a panic located at `bind "<bind path>"`, with the category `bind`, which only replay gives a panic and no recorded `panic` step carries, reported and counted as a reducer's panic is, and replay goes on to the next step.
- **The entry reducer runs on the payload it ran on when recorded.** An episode's `trigger.payload` is the payload the live runtime handed its first reducer — `{$el, $event}` for a UI event, `{$1, $2}` for an effect result — and replay hands it over unchanged, so `$el.idx` and `$event.value` read what they read live. An `ssr.hydrate` bootstrap ([§10.5.1.1](#_10-5-1-1-bootstrap-episode-ssr-hydration)), which the SSR pass opens rather than a reducer, has no payload: the server pass handed each `app.init` result to every reducer declared on that effect and outcome, in the order they are declared, with the result as `$1` and the emit's input as `$2`, all inside that one episode. Replay hands over the results the bootstrap recorded the same way, to the reducers the program declares on them now. Its `app.init` emits are the ones whose `effect-start` comes ahead of its entry step, and all of its emits in a bootstrap with none, since the server pass starts every `app.init` emit before any result arrives. Replay takes their results in the order of their `effect-end` steps, with the input in `args` of the `effect-start` each answers ([§10.5.1](#_10-5-1-structure-of-an-episode)) as `$2`, and consumes them, so a `from-log` mock of the same effect continues after them. The entry reducer ran on one of those results: the last `effect-end` of its effect and outcome recorded before it. A log in which that `effect-end` is not one of an `app.init` emit's — no `effect-start` ahead of the entry step takes it, as in a trimmed or hand-written log — does not say which results `app.init` had, so replay runs the bootstrap from that reducer alone, on that result, as it does any other episode. It consumes that result and the earlier results of its effect, so a `from-log` mock of that effect continues after them, and leaves the `app.init` results for `from-log` mocks to answer emits with.
  - If the log carries no `effect-end` of the reducer's effect and outcome ahead of it — a trimmed or hand-edited log — the reducer runs with no `$1`, and, in a bootstrap, alone, and that is **reported rather than inferred**: the episode's trace line carries `(no recorded result for <reducer>)` and the run ends with an `entry results missing:` summary, so whatever the reducer then does, a panic or a wrong slot, does not read as a bug in it. An `episode-test` over such a log fails on it ([testing.md §8.6.2](./testing.md#_8-6-2-use-cases)).
  - An `app.init` emit with no `effect-end` or `effect-cancel` after its `effect-start` has no result to hand over, so the reducers its result reached do not run. The server pass waits for every `app.init` result before it renders, so only a trimmed or hand-edited log has one, and it is reported as the entry reducer's missing result is: the episode's trace line carries `(no recorded result for app.init <effect>)`, naming the effect of each such emit, joined with `, `, and the run ends with an `app.init results missing:` summary naming each as `<episode-id>: <effect>`, joined with `, `.
  - When replay runs the bootstrap from its entry reducer alone, the `app.init` results it hands to no reducer are reported too: each that reaches a reducer of the program, unless a `from-log` mock answered an emit with it. The episode's trace ends with `(app.init results not replayed: <effect>.<outcome>)`, naming each, joined with `, `, and the run ends with an `app.init results not replayed:` summary naming each as `<episode-id>: <effect>.<outcome>`, joined with `, `. Like `entry results missing:`, both summaries leave the exit code alone, and an `episode-test` over such a log fails on them ([testing.md §8.6.2](./testing.md#_8-6-2-use-cases)).
  - An `app.init` result that is an `err` and reaches no reducer — none declared on its effect's `.err`, and none `app.http` names for its status (below) — is an unhandled error, as the server pass reported it, whichever way replay runs the bootstrap.
  - A log an older runtime wrote does not say which emit an outcome answers ([§10.5.1](#_10-5-1-structure-of-an-episode)), so replay pairs each `app.init` result with the earliest emit of its effect still waiting for one. Where two `app.init` emits of one effect settled out of start order, each result then reaches its reducers with the other emit's input as `$2`, and replay reports nothing for it.
  - Replay runs every reducer the `app.init` results reach before the chains they start, as it runs any chain. The server pass ran a chain as soon as its effect's result arrived, which can be ahead of a later `app.init` result, and then ran that chain's reducers ahead of that result's reducers. Where such reducers write or read the same slot, replay can end on other slot values than the run did.
- **A `from-log` mock answers each emit with what the run recorded for it, and reports an emit it finds nothing left for.** A `from-log` mock answers each emit of its effect with what its episode recorded for an emit of the same input. The episode's `effect-start` steps for the effect, each carrying its emit's input in `args`, take the effect's outcomes: the result an `effect-end` carries, or an `effect-cancel` naming the effect (`targetId = <effect-name>`), which the run recorded in place of a result for an emit it released before it had one, such as a `debounce` timer a newer emit replaced or a launch disposing the app cancelled (**Cancel attribution** in [§10.5.1](#_10-5-1-structure-of-an-episode)). An outcome goes to the `effect-start` its `answers` names, and one without `answers` to the earliest not yet answered, in the order the log lists both ([§10.5.1](#_10-5-1-structure-of-an-episode)). An emit takes the first `effect-start` not yet taken whose input is `==` to its own ([language §1.9.4](./language.md#_1-9-4-operator-types)), both read as the log keeps them, in JSON, so among emits of one input the log's order decides. An `effect-start` the log kept no `args` on, as for an effect whose input is `Unit`, answers an emit of any input, and so does an outcome no `effect-start` is left to take, which only a trimmed or hand-edited log has. A `"[volatile]"` in the recorded input is `==` to any `Text` in its place (**Volatile text** in [§10.5.1](#_10-5-1-structure-of-an-episode)). So under `once`, an emit of an input the run had had, made ahead of a new input's emit in the same episode, does not take the new input's result. A cancel replays as the run recorded it, `[effect-start]` then `[effect-cancel] <effect>`, and runs no `.ok` / `.err` reducer. Under `throttle` and `once`, which drop an emit and record no `effect-start` for it ([§10.4.3](#_10-4-3-policy-handling)), the episode's `reducer` steps name the effect in `emits` more often than it has `effect-start` steps for it; that many emits no `effect-start` left matches replay as nothing at all, as the run recorded nothing for them. The policy is the program's, since a log that lost an `effect-start` reads the same. Neither a cancel nor such a drop is reported. When nothing is left for an emit — the log lost the effect's `effect-end` or `effect-cancel` steps, or the program now emits the effect more often than the run did, or with an input the run did not — the emit gets no result and no `.ok` / `.err` reducer runs, as under `ignore`. Its trace line says so, `[effect-end] <effect> (no recorded result left)`, where `ignore` and an effect with no `--mock` print `(ignored)`, and the run ends with a `from-log results missing:` summary naming each such emit as `<episode-id>: <effect>`, joined with `, `. Like `entry results missing:`, it leaves the exit code alone. An `episode-test` over such a log fails on it ([testing.md §8.6.2](./testing.md#_8-6-2-use-cases)).
- **The copy of a bootstrap a page was served is taken as recorded.** A log a hydrated page kept opens on an episode marked `"withheld": true` ([§10.5.1.1](#_10-5-1-1-bootstrap-episode-ssr-hydration)), which does not hold what its reducers ran on. Replay runs none of them. It makes the write of each `slot-diffs` in turn, in the slots the program still declares, so the episodes after it start from the state the page did. What failed on the server is reported as the copy records it: each `panic` step as a panic of the replay, but a render's, which is reported as any log's is, and each `err` that reaches no reducer of the program as an unhandled error. The copy does not say the status an `err` carried, so one that a reducer of `app.http` can take counts as unhandled unless the episode ran such a reducer. The episode's trace line carries `(taken as recorded: a page's bootstrap holds no effect's value)`, a `taken as recorded:` summary names each such episode, joined with `, `, and it is left out of the `N episode(s) replayed` count; the exit code stays. An `episode-test` over a log that holds nothing else fails, since no reducer of the program ran ([testing.md §8.6.2](./testing.md#_8-6-2-use-cases)). To replay the chain itself, log the episode `onEpisode` hands the server.
- **An episode whose entry reducer is not in the program is not replayed, and that fails the run.** The entry reducer is the episode's first `reducer` step, or the `panic` step that names the reducer whose body threw ([§10.5.1](#_10-5-1-structure-of-an-episode)). The log keeps the name that reducer had when it ran, so after a rename or a removal the program can declare no reducer by it, and replay has nothing to run the episode with. An episode that is not replayed raises no panic and no unhandled error, so it is reported rather than passed over: its trace line ends in `(not replayed: <reason>)`, it is left out of the `N episode(s) replayed` count, and the exit code is `1`. The run ends with one `not replayed:` line on stderr, naming each such episode as `<episode-id>: <reason>` and joining several with `; `. Replay goes on to the episodes after it. The reason is `no reducer named "<name>"`, in the words a scenario's `{dispatch}` step naming no reducer fails with ([testing.md §8.10](./testing.md#_8-10-the-three-layers-of-tooling-verification)), down to the `— did you mean "<declared>"?` a close name adds, or the `"addA" or "addB"` that names every name tied for closest. An entry `reducer` step with no `name`, which only a hand-edited log carries, is not replayed either, with the reason `reducer step <n> has no name`, where `<n>` counts the episode's steps from 1. It is not passed over, because a bootstrap carrying one would then replay as one with no entry reducer (below), which is clean. A `bind` step is checked the same way, since a slot is renamed as a reducer is. One naming a slot the program does not declare is not replayed, with the reason `no slot named "<name>"` and the same `— did you mean` suffix. One with no `slot` is not replayed, with `bind step <n> has no slot`, and nor is one in an episode that also holds a `reducer` step, which the live runtime never writes, with `bind step <n> shares its episode with a reducer step`. Replay writes nothing for such an episode, so no slot the program lacks appears in the replay for `slots-equal: from-log` to compare. An `episode-test` over such an episode fails whatever its `expect` names ([testing.md §8.6](./testing.md#_8-6-episode-replay)).
  - An episode with **no** entry reducer — no `reducer` step, and no `panic` step that names one — replays as any bootstrap does when it is an `ssr.hydrate` bootstrap (above), replays its writes when it holds `bind` steps (above), and is otherwise not replayed, with the reason `no reducer step`. The live runtime opens every episode at a reducer dispatch except an `ssr.hydrate` bootstrap ([§10.5.1.1](#_10-5-1-1-bootstrap-episode-ssr-hydration)) and a bound control's write ([§10.5.1](#_10-5-1-structure-of-an-episode)), and records that reducer as a `reducer` step or a named `panic` step, so the only other such episode it records is a bootstrap whose `app.init` results reached no reducer: `init = []`, or init effects nothing handles. Replay hands those results to the reducers the program declares on them now, which for the program that recorded it are none, and reports an `err` among them that reaches no reducer as an unhandled error, as the server pass did; failing such an episode for want of an entry reducer would fail every log that carries one. Any other episode without an entry step comes from a trimmed or hand-edited log, and running nothing would pass every check over it. A capability refusal or a boundary-caught render panic such a bootstrap records — a `panic` step with no `name` — is not reproduced: replay runs no `app.init` emit and renders nothing.
- **A failed result reaches the reducer `app.http` names for its status, as it does live.** When a mocked result is an `err` whose `status` `app.http` routes to a reducer (`on-401` / `on-403` / `on-5xx`, [Authentication](./http.md#_6-3-authentication)), and its effect is declared to fail with an `HttpError`, replay runs that reducer after the effect's own `.err` reducers, with the same `$1` and `$2`, whatever event it is declared on, and the `err` is not an unhandled error. It runs once: when it is one of those `.err` reducers, it is not run again. An `app.init` result a bootstrap recorded reaches it the same way, after the reducers declared on that result (above). A bootstrap whose entry reducer is such a reducer ran it on the last such `err` recorded before it, so that is the result replay takes it to have run on, as it does for an `.ok` / `.err` entry reducer (above). That holds when the reducer is declared on its `app.http-` event, and when it is declared on another effect's `.ok` or `.err`: the result it ran on is not one of that effect's. When the reducer is declared on an effect's `.ok` or `.err` and a result of that kind is recorded before it as well, that result comes first, as it does for any `.ok` / `.err` entry reducer. A recorded log never holds both ahead of the reducer, since either one runs it as it arrives; only a hand-edited log can. That result decides only which way replay runs the bootstrap: when it is an `app.init` emit's, the reducer runs once for each `app.init` result that reaches it, in the order of their `effect-end` steps, as every reducer of the bootstrap does; otherwise replay runs the bootstrap from that reducer alone, handing it that result as `$1`. With neither recorded before it, the reducer's result is missing, and replay reports it as it does for an `.ok` / `.err` entry reducer (above), whatever event the reducer is declared on.
  - A log can show such a reducer running on a failure that no longer reaches it: the failure of an effect whose `out=` no longer fails with an `HttpError`, or one an older runtime, which routed every failure by its status, handed it. Replay follows the program rather than the log, and **reports the difference rather than passing over it**. A failure a `from-log` mock answers an emit with, which the program no longer routes to that reducer, is reported as long as the log runs the reducer in the episode more often than replay does, and the episode's trace ends with `(recorded result of <effect> is no longer routed to <reducer>)` for each. A bootstrap whose entry reducer is such a reducer, with no result recorded before it that reaches it now, is taken to have run on the last such failure recorded before it, as it is on one that does reach it (above), and the episode's trace line carries the same text. The run ends with a `results no longer routed:` summary naming each as `<episode-id>: <effect> to <reducer>`, joined with `, `. Like `entry results missing:`, it leaves the exit code alone, and an `episode-test` over such a log fails on it ([testing.md §8.6.2](./testing.md#_8-6-2-use-cases)).
- **An environment read is answered from the log, not from the environment.** Before a reducer body runs, replay installs that reducer's recorded `env-reads` ([§10.5.1](#_10-5-1-structure-of-an-episode)); `now`, `random()`, `<T>.fresh()` and `prefers-dark()` then return what they returned during the recording instead of reading the clock / the random source / the id generator / the OS preference again, and an `emit` expression whose `EffectId` comes from the id generator yields the id it yielded then. Replaying an episode whose reducer read the environment therefore reproduces its recorded `slot-diffs` exactly, every time.
  - Reads are matched to recorded answers **by kind**, in recorded order within a kind, so an extra read of one builtin cannot shift another's answers.
  - A read with no recorded answer left — an older log, or a body that read more this time than it did when recorded — falls through to the live source rather than failing the replay. That read is the one thing a replay cannot reproduce, so it is **reported rather than inferred**: the step's trace line carries `(env: N read live)` and the run ends with an `environment reads:` summary. The same line reports recorded answers the replayed body never asked for (`N recorded unused`) and entries the log carried that were not well-formed (`N malformed`); a step with none of the three says nothing.
  - An entry whose `value` is missing or is not the type its `kind` calls for (`now` / `random` are numbers, `fresh-id` / `effect-id` strings, `prefers-dark` a boolean) is **rejected** when the scope opens rather than handed to the body. Consuming a malformed entry would return `undefined` — `now.show` renders `"undefined"`, arithmetic goes `NaN` — and nothing would throw to say why. A rejected entry is counted `malformed` and its read falls through to the live source.
  - A recorded `panic` step replays like a `reducer` step: its `name` names the entry reducer and its `env-reads` are installed the same way, so a recorded crash crashes again.
  - Recorded `env-reads` are matched to the replayed reducer **by name**: replay derives the chain by re-executing reducers rather than walking the log's steps, so the *n*th run of reducer `foo` takes the *n*th recorded `foo` step's reads. That is an ordering assumption, not an alignment guarantee — replay walks a reducer's emits in declaration order while the recording appended `.ok` / `.err` steps in effect-**completion** order, so one reducer reached twice by two effects that completed out of declaration order takes the two recorded read sets **swapped**. That failure is silent: the values are crossed over rather than absent, so it raises no `live` count.
- **An effect chain still running after 10000 reducers is stopped, and that fails the run.** A mocked effect delivers its result as soon as it is emitted (above), so a chain whose `.ok` / `.err` reducers keep emitting effects a mock answers — an `.ok` reducer that emits its own effect again, under `ok(…)` — would never return. Replay runs at most 10000 reducers in an episode, its entry reducer included, and stops the chain when it has another to run: the reducers still queued do not run, and the slots stay where the chain stopped. That is reported rather than passed over as an episode that ended. The episode's trace ends with `(effect chain still running after 10000 reducers — stopped, "<reducer>" not run)`, naming the reducer it would have run next, the episode still counts in `N episode(s) replayed`, and the exit code is `1`. The run ends with one `chains cut:` line on stderr, naming each such episode as `<episode-id>: <that message>` and joining several with `; `; a run that `--until-step` stops after the cut, before the episode's trace ends, prints it and exits `1` too. Replay goes on to the episodes after it. A `reducer-test` with `mocks` stops its chain at the same count ([testing.md §8.5](./testing.md#_8-5-effect-mock)).
- **A render panic is reported from the log, not replayed.** Replay runs reducers and renders nothing, so a recorded `panic` step whose category is `tile-render` does not happen again, whether a boundary caught it or not. The episode's trace ends with one line for each, `(recorded render panic at <tile>, not replayed: <message>)`, or `(recorded render panic at <tile>, caught by an error-boundary, not replayed: <message>)` for one marked `handled`. A step with no `tile` is given at its `location`. It is not a step `--until-step` counts, it is not a panic of the replay, so an `episode-test`'s `no-panics` holds, and it leaves the exit code alone.
- A `panic` step ([§10.5.1](#_10-5-1-structure-of-an-episode)) is rendered as a multi-line block: header `[panic:<category>] <message>  <location>` followed by indented `.stack` lines and, for each `cause` link, a `Caused by: <message>` line with the link's own indented stack. The replay executor derives `category` for every observed panic (an older episode log missing the field still gets a category assigned when its reducer re-throws during replay), so the multi-line form is what the CLI normally shows. The formatter also accepts a minimal `{kind, message}` panic event and prints it as the single-line `[panic] <message>` fallback — this only surfaces if a caller feeds `formatEvent` a hand-authored event outside the normal replay pipeline.
- Like `kumiki test` ([testing.md Output](./testing.md#_8-7-1-output)), `kumiki replay` prints the warnings of its compile on stderr ahead of its own output; they change neither the output nor the exit code.
- Exit code is `0` on a clean run, `1` if any episode panicked, surfaced an unhandled effect error, was not replayed for want of its entry reducer, or had its effect chain stopped after 10000 reducers. The trace is written whole before the process exits, however long it is.

---

## 10.6 SSR / Edge / Client Split

### 10.6.1 SSR

- HTML generation renders the tile of the initial route once on the **server-side** via `renderToString(app, options)` from `@kumikijs/runtime`.
  - The initial route is where the requested path **lands**: the static redirects ([Routing §3.10](./routing.md#_3-10-redirects-static)), top-level or inside the matched parent's `sub-routes`, are resolved first, through the same lookup `mount` uses when `renderToString` is handed the routing module — a target that is redirected in turn is followed to the end of the chain — and the path they land on is rendered. Without the routing module only a redirect whose pattern is the path as written applies, again followed along a chain, so a parameter, a wildcard or a `sub-routes` redirect does not. `route` reads that path while the tiles render, and the snapshot's `route` and the bootstrap episode's `trigger.target` ([§10.5.1.1](#_10-5-1-1-bootstrap-episode-ssr-hydration)) name it.
  - The requested path may carry a query and a hash (a request's URL passed through as is). It is held the way a browser's `location` holds that URL, so the server lands where the client would: `/a/../b` is `/b`, a space or a non-ASCII character is percent-encoded (`/ja/概要` is `/ja/%E6%A6%82%E8%A6%81`), and `//foo` stays a path of its own. Under a [base path](./routing.md#_3-3-5-base-path) it is the whole path the browser asked for, base included, and the path below the base is the one rendered; `renderToString` throws for a path outside it, which is another app's to answer, unless the app shows one page at every path. It is then split the way the client's router reads a location. Each redirect's target resolves against the path it redirects from, as the client's does ([Routing §3.10](./routing.md#_3-10-redirects-static)).
  - An app with routes is given the routing module: `renderToString(app, { route, routing })`, with `routing` from `@kumikijs/runtime`. The module is what matches a parameter, a wildcard and `sub-routes`. Without it only a pattern that is the path as written matches, and any other path, such as `/posts/42` under `"/posts/:id"`, is served as the not-found page.
- The slot initial values may include the results of the effects emitted in `app.init` (not re-executed at hydration).
- **The served HTML carries the same inline style the client would paint**: a tile's element, its kind's own layout (a `column`'s flex axis, a `grid`'s tracks), and the declarations its props map to (`gap` / `align` / `justify` / `pad` / `max-w` / `bg` / `radius` / `style`, and a text tile's `color` / `size` / `weight` / `strike`). Without them the first paint lays every container out as a block and the page reflows the moment hydration finishes, which is the shift SSR exists to remove.
  - The runtime's defaults that a `class` can change, such as a `card`'s padding ([Style §4.1](./style.md#_4-1-policy)), are rules and not inline, so the `html` starts with a `<style>` that holds them, with those of the theme the served slots name after them: the look of its tiles ([Style §4.2](./style.md#_4-2-design-tokens)), and what it paints the `body` with. An app that is a section of a larger page, whose mount is given a `styleHost`, is served with a selector of that element, `renderToString(app, {styleHost: "#shop"})`, and paints it and not the `body`. So is each app but one of a page that serves several, with the element it is served in, as the page has the look of one of them ([§10.9.1](#_10-9-1-web-component-embedding-definekumikielement)). Hydration takes it away with the rest of the served DOM, the client having put the same rules at the start of the `<head>`. A page whose own CSS is in cascade layers writes `<style>@layer kumiki;</style>` before it, so that its layers win over the served rules as well. A host that renders one tile by itself with `renderTileToString(node)` gets only the elements, and writes the `<style>` before them itself: `renderStylesToString(app, {styleHost, nonce})` answers it.
  - The style of a tile with a **responsive** value (`{base, sm, md, …}`), or with a `hidden`, is in that `<style>` too, as a rule for each width it changes at: the server has no viewport, so the browser that shows the page picks ([Style §4.5](./style.md#_4-5-responsive)). `renderTileToString` answers a tile alone, with nowhere for a rule, and has it as it is below every breakpoint.
  - What is **not** served is what an inline declaration cannot carry: `transition`, the blocks of a state (`hover: {…}`, [Style §4.7](./style.md#_4-7-state-styles-hover-focus-etc)) and the `motion` layer are backed by injected CSS, and the client adds them on hydration. Nor are event handlers, focus state, or the resolved `icon` SVG — the placeholder is the same element the renderer writes, under the same attribute, but it is empty and unsized until the client resolves the path, so the icon's arrival does move what follows it.
- **The served element tree is the one the client builds**, not only the same outer element: a tile whose renderer nests elements of its own is served nested the same way. The first paint is what the element tree decides — a flat one lays out differently from a nested one — and it is also what a crawler reads.
  - `markdown` is served as the elements the renderer draws its text as ([Standard Library §2.3.2.1](./stdlib.md#_2-3-2-1-markdown)), not as its raw source in one text node.
  - `overlay` wraps every child after the first in the same absolutely-positioned layer the renderer builds, placed by `align`.
  - A **closed** `modal` / `drawer` / `popover` is served as the present-but-hidden host the renderer mounts — `display: none` around the content box — rather than as an empty string. A `modal` is served as a `<dialog>`, which the client makes modal once it has mounted it. Opening a surface is a style flip on both paths, and the content of a closed one stays readable to a crawler. (Hydration is not the reason: it replaces the served DOM wholesale either way — [§10.6.2](#_10-6-2-hydration).)
  - `check` / `switch` / `radio` are served as the `<label>` that wraps their control, and `error` as the `<span>` its message will arrive in.
- Form state is the one thing a served attribute carries that the mounted element does not — but only where the property does not reflect: `value` (other than an `<option>`'s or a radio's), `checked` and `selected` are set as DOM properties on the client and leave the markup untouched, while an attribute is the only way a served page can carry them. `disabled`, `readonly` and `<details open>` DO reflect, so they are attributes on both paths and must agree. An `<option>`'s `value` and a radio's reflect as well: each is the key of its value on both paths, so the two must agree ([§10.3.8](#_10-3-8-value-matching-of-select)).
- Response bundle composition:
  - HTML (the result of initial tile rendering)
  - The document's title: `renderToString` answers a `title` beside the `html`, the one of the `page` it rendered, or else of `app.meta`, and `undefined` where neither has one. It is plain text, unlike `html`: the server escapes it (`&` and `<`) and writes it into the `<title>` of its page
  - JSON (the snapshot envelope, structured as below)
  - JS (signal graph + effect dispatcher)

The snapshot envelope is versioned and self-describing:

```json
{
  "kumiki": 1,
  "route": "/posts/abc",
  "slots": { "<slot-name>": <value>, ... },
  "bootstrap": { /* Episode (§10.5.1), trigger.kind = "ssr.hydrate" */ },
  "renderedAt": 1717900000000
}
```

- `kumiki` is the snapshot schema version (current = `1`). A client whose runtime expects a different version MUST discard the snapshot and fall back to a full CSR boot — this keeps server / client out-of-sync deploys safe.
- `slots` excludes every slot whose declaration carries the `volatile` modifier ([§1.4.1](./language.md#_1-4-1-syntax) modifiers table): the runtime treats SSR snapshotting as the same serialisation boundary as persistence, so `volatile` slots are never written to the wire.
- `bootstrap.steps[].slot-diffs` use the same `volatile` filter, so a volatile slot never appears in either the `slots` map or the bootstrap diff, and the bootstrap holds no effect's input or answer but the `args` of a `deferred` effect (`"withheld": true`, [§10.5.1.1](#_10-5-1-1-bootstrap-episode-ssr-hydration)), so neither does a value a reducer moved from one into such a slot.
- `bootstrap.steps[0..]` carry the real `app.init` causal chain (effect-start / effect-end / reducer / signal-update, plus `panic` and effect-cancel for an emit the capability check refused, in that order, a `panic` step alone for an emit naming no effect, and after them a `panic` for each panic an `error-boundary` caught while the page rendered — see [§10.5.1.1](#_10-5-1-1-bootstrap-episode-ssr-hydration)). `before` values inside `slot-diffs` are the slot's declared default at the start of the SSR pass; `after` is the post-init value mirrored in `slots`.
- `bootstrap.status` is `"completed"` for a chain that ran, and `"panic"` for one carrying a `panic` step — an emit the capability check refused, one naming no effect, and a panic an `error-boundary` caught in the render, are the cases where an otherwise successful init pass ships a `"panic"` bootstrap. A client MUST hydrate either one; the status describes the recorded run, not the snapshot's usability.

### 10.6.2 Hydration

Hydration runs in a strict, synchronous order. A snapshot of another version is the only thing the client boots cold for (step 1). A step that throws is not one: the throw reaches the caller of `hydrate`, or of `mount` given `hydrate: true`, as any mount's does ([Lifecycle §7.1.6](./lifecycle.md#_7-1-6-tile-mount-tile-unmount)). A throw up to the slot overlay (step 2), such as a hydration refused because it was given no bootstrap episode, leaves the served markup as it was. One from the bootstrap ingest (step 3) on disposes the app and empties the target, whether or not `app.start` has fired:

1. **Snapshot load + version check.** Parse the snapshot envelope (e.g. from a `<script type="application/json" id="kumiki-state">` block). If `kumiki !== 1`, skip steps 2 and 3 and run a cold CSR boot. Its first render replaces the served DOM, as the render that ends hydration does, so the client's tree never stands beside the served one. `hydrate` runs it as a `mount` given `served: true`, which is also how a host boots cold over markup it served without a snapshot.
2. **Slot overlay.** Write each entry of `snapshot.slots` into `app.live` BEFORE wiring routing, effects, or `app.start`. Only an entry named after a slot the app declares is written, and every other entry is skipped: a name this version of the app does not declare, such as one a server running another version sent, and a name every object inherits, such as `toString`, `constructor` or `__proto__`. A slot the app declares under one of those names takes its entry like any other. Volatile slots stay at their declared default: the server never writes one, and an entry named after a slot this version of the app declares `volatile`, such as one a server running a version that does not declare it `volatile` sent, is skipped too.
3. **Bootstrap ingest.** Inject `snapshot.bootstrap` into the episode logger via the dedicated `ingestBootstrap` path. This is the only legal way for a client to surface an `ssr.hydrate` episode; `beginTrigger` is forbidden for that kind. After this step, `app.episodes()[0]` is the SSR causal chain.
4. **Entries noted.** Note what the visitor has entered in the served controls while the script was on its way. The served markup is given no handler of its own, since the render that ends hydration replaces it: a click on a served button before then runs nothing.
5. **`app.start` fires.** The lifecycle reducer fires normally (it never ran on the server). `app.init` does NOT re-fire — the snapshot already carries its results. The effects the server left to the page ([§10.4.1](#_10-4-1-acceptance)) are the exception, since it ran none of them: just before `app.start`, where a mount dispatches `app.init`, the client dispatches each entry of `bootstrap.deferred` in order, with the arguments the server computed. An entry of an `http.cancel` ends the one it names, as after a mount. An entry naming an effect that no server leaves is skipped, with a console warning that names it. So a `toast` opens, a `log` prints and a `navigate` moves the page off the route the server rendered, as it moves a mounted page off the one it opened on, and each delivers its result to its own `.ok` / `.err` reducers. A redirect the path alone decides is better written as a static one ([Routing §3.10](./routing.md#_3-10-redirects-static)), which the server follows before it renders. `route.enter` for every pattern the current route is matched under ([Routing §3.4](./routing.md#_3-4-route-lifecycle)) fires after `app.start`, exactly as in a CSR boot, unless a deferred `navigate` or one an `app.start` reducer emitted has already entered a route.

The observed order on the client is therefore `app.episodes() = [bootstrap, app.start episode, route.enter episodes..., user-driven episodes...]`, with one `route.enter` episode for each reducer the chain runs, the parent's first. The reducers a deferred effect runs as it is dispatched open theirs between the bootstrap and `app.start`'s: the `route.leave` and `route.enter` reducers of a `navigate`, after which none for the initial route's `route.enter` follows, and an `app.error` reducer told of a capability refused. The hydration boundary preserves episode continuity — no `ssr.hydrate`-to-`app.start` gap and no duplicate init effects. A reducer that runs on a deferred effect's result opens its episode when the result arrives, as after a mount.

The render that ends hydration replaces the served DOM, and no episode is open around it. An `error-boundary` fallback it rebuilds for a panic the bootstrap holds a step of, with the same `location` and `message`, keeps the bootstrap episode's id as its `episode-id`, as the fallback served in the HTML carries it ([§10.5.1.1](#_10-5-1-1-bootstrap-episode-ssr-hydration)), and records no step: the bootstrap is already committed, and holds the server's. The hydrated page therefore shows the fallback the server served. A fallback for any other panic, such as one on a route a deferred `navigate` moved to, or one over a slot an `app.start` reducer wrote, names no episode, as in the render that ends a mount: its `episode-id` is `None`. Every later render records a panic a boundary catches as a mount does ([§10.5.1](#_10-5-1-structure-of-an-episode)).

What the visitor entered before the script ran is kept, in a hydration and in a cold boot over served markup alike. An entry is a served control that no longer shows what it was served with, whether the visitor typed or chose it or the browser filled it in. Once the app has started, the control that took its place is given the same text, state, choice or files, and the `input` and `change` events of an entry made then:

- A control with `bind=` writes the entry to its slot, held to the slot's type as any typed value is, and a reducer on the control's `ui.input` or `ui.change` runs. Their episodes follow those above, and the entry stands over what an `app.start` reducer wrote to the slot. A control that shows the entry already is sent nothing.
- The focus and the caret stay where they were. A field the visitor is still typing in is sent its `change` as they leave it, press Enter in it or submit its form.
- The control that took its place is the one with the same type, `id` and `bind`, and for a `radio` the same `value`, and the same `group` where it has no `bind`. Several alike are told apart by their order. The entry is dropped when the start of the app moved to another path, changed how many of them there are, disabled the control or made it read-only, or left a `select` without the option.
- Entries are handed over one at a time, in the order of the page, each after what the one before it made of the page. One for a row that has moved since goes to the row where it is now, and one for a row that is gone, or on a page that is no longer the one served, is dropped.

For the time before the script runs, the server gives the controls it serves some attributes that a mount does not:

- `autocomplete="off"`, on a control that has no `name` and sets no `auto-complete`. A browser that comes back to a page, or reloads it, puts back what such a control held by its place among those of its type, which in a list that has changed since is another row's. A `textarea` and a `select` are put back that way by Safari all the same, so where a page has several, an entry in one is dropped when the visitor came back to the page.
- A `name`, on a `radio` with a `bind` and no `group`, so that choosing one clears the others with that `bind`.
- `data-kumiki-text`, on an `editable`: the text it is served with, which is what an entry in it is told by.

The auto-mounting bundle (the `app.js` of `kumiki build`, or `compile` without `exportApp`) hydrates through the seam it reads its router from: it spreads `globalThis.__kumikiMount` ([Routing §3.3.4](./routing.md#_3-3-4-router-source-history-vs-memory)) into its mount options. A page that serves `renderToString`'s `html` inside `#root` therefore hydrates it by setting, before the bundle loads:

```js
globalThis.__kumikiMount = {
  hydrate: true,
  ssrSnapshot: snapshot.slots,
  bootstrapEpisode: snapshot.bootstrap,
};
```

The version check of step 1 is then the page's: for a snapshot whose `kumiki` is not `1` it sets none of the three and serves an empty `#root`, and the bundle boots cold. `hydrate: true` without `bootstrapEpisode` is refused: the mount throws before it starts anything, and nothing falls back. An app imported as a module (`exportApp`, the Vite plugin) hydrates with `hydrate(app, target, rendered)` from `@kumikijs/runtime`, which makes the version check itself. The module of `kumiki build --module` exports a `hydrate` of its own that does the same.

The snapshot is data, and its slots may hold what a user wrote. A page that writes it into a `<script>` element, as the JSON block of step 1 or as the assignment above, writes every `<` of the JSON as `\u003c`, which reads back as the same text. Left as it is, a `</script>` in a slot ends the element there, and the browser runs what follows:

```js
const state = JSON.stringify(snapshot).replaceAll("<", "\\u003c");
```

### 10.6.3 Edge

SSR on Cloudflare Workers / Vercel Edge, etc.:

- Part of the effect dispatcher (`http.*`, `storage.kv.*`) runs on the edge side
- The rest is deferred to the client
- Bundle size budget: runtime 30KB + app code (target)

---

## 10.7 Development Server

```bash
kumiki dev app.kumiki                          # start the development server
kumiki dev app.kumiki --port 5173
kumiki dev app.kumiki --episode-log ./eps.log
kumiki dev app.kumiki --strict-a11y
kumiki dev app.kumiki --base /my-app/          # serve the app under a path of the origin
```

The server answers a page load at any path with the app, so a reload stays on the route it is on. `--base` serves the app, its modules and its panel under the [base path](./routing.md#_3-3-5-base-path), as the build with that `--base` is.

Features:

- Hot reload (on code change, slots are retained). A hot update disposes the running app and then mounts the new code. Each slot with no modifier that the new code still declares keeps the value it had, a slot the new code adds starts at its initial value, and one it no longer declares is dropped. [State on Hot Reload](./lifecycle.md#_7-9-state-on-hot-reload) gives the rest: `transient` and `volatile` slots, a slot whose type the new code changed, a kept value the new code's refinement refuses, and what `app.init` and `app.start` write. Disposing unmounts the app whatever it throws ([§10.4.7](#_10-4-7-dispose)), so the new code is mounted even when disposing throws; the error overlay then shows what each step threw, each throw under the step that threw it (`disposing the old app threw: …`, `mounting the new app threw: …`). As its location, the overlay shows where each throw came from: for each error it holds (an `AggregateError` holds several), a panic's location, the stack, and each cause with its stack. That overlay stays up until it is dismissed or a later hot update mounts: an episode the new code commits does not close it, as it closes a panic's. Each throw is also logged to the console, with the error itself
- error overlay (detailed display of a panic nothing handled: the first `panic` step of the episode that committed last that does not carry `handled: true` — [§10.5.1](#_10-5-1-structure-of-an-episode) — wherever it sits among that episode's steps. A panic an `error-boundary` caught raises no overlay; the timeline lists its step, marked handled)
- episode timeline panel (visualizes recent episodes, in the order their triggers began; it refreshes as each episode commits, from the logger's `onCommit` — [§10.5.2](#_10-5-2-episode-store) — so an episode shows as soon as it commits, while one begun before it still waits, and the overlay follows the episode that committed last)
- inspector (slot values, tile tree, dependency graph)

The dev server compiles through the Vite plugin (§10.8.1) and leaves `@kumikijs/runtime` to the plugin's resolution: the dev client (the page script that mounts the app and the panel) and the compiled app both import it through the plugin, so the page runs one copy — the project's own when the `.kumiki` file's directory resolves the package and it is not of an older release (§10.8.1), the plugin's own dependency otherwise. The dev server adds nothing about the runtime to Vite's dependency pre-bundling, so Vite treats it as in any project using the plugin: the project's own copy is pre-bundled when it is installed under `node_modules` and served from its source when it is linked (a workspace package), and the plugin's own copy is served as it is, module by module.

A Vite configuration beside the `.kumiki` file (`vite.config.ts`) applies to the dev server too, but for its `root`, `base` and `server.port`, which the command decides. Where it has the plugin, as a project's does, an app is still compiled once, by the options of that plugin and those of `kumiki dev` ([§10.8.1](#_10-8-1-vite-plugin-kumikijs-vite)): `types` or `strictIcons` applies as it does under `vite`, `bundle` does not, and the app's base path is the one of `--base`.

---

## 10.8 Build

```bash
kumiki build app.kumiki ./out                  # write the app into ./out
kumiki build app.kumiki ./out --minify         # minify app.js, cut runtime/ to what the app uses
kumiki build app.kumiki ./out --bundle         # link app + runtime into one file
kumiki build app.kumiki ./out --base /my-app/  # serve the app under a path of its origin
kumiki build app.kumiki ./out --module         # write a module for another page to mount (§10.8.2)
```

The first argument is a `.kumiki` file or a [program directory](./language.md#_1-1-2-the-files-of-a-program), and the second the directory to write into, which is created if it is not there. A build writes:

```
out/
├── index.html
├── app.js                 ← the app, which mounts itself into the page's #root
└── runtime/               ← the runtime modules the app imports
    ├── core.js
    ├── stdlib.js
    └── …
```

With `--bundle`, `app.js` holds the runtime too, and there is no `runtime/`:

```
out/
├── index.html
└── app.js
```

The names do not change from one build to the next, so a cache has to check every file again before it uses it. `app.js` changes with the app. The files in `runtime/` change with the Kumiki version, and under `--minify` with what the app reaches in them as well: an old one kept past either may lack what the new `app.js` imports from it, and the page then stays blank. A file already in the directory that the build has no new content for stays there. A program with an error writes nothing: the diagnostics go to stderr and the exit code is `1`.

`--base` is the app's [base path](./routing.md#_3-3-5-base-path): the page loads
`app.js` from it, and the app's routes and links are below it. It takes a path
of the origin, with or without the slashes at its ends, and defaults to `/`.

The files are static, and any web server serves them. `index.html` loads `app.js` from the base path, so the directory is served there, which is the root of the origin where no `--base` is given. It is no page to open from disk: a browser loads no module from a `file:` URL. A server of an app with routes answers a path below the base that it has no file for with `index.html`, which is what lets a visitor open or reload one of them.

`--minify` links the generated module with the runtime modules it imports,
and writes each as a file of its own under the name the default build gives
it: `app.js` minified, and each `runtime/` module minified and cut down to
what the app uses of it. On the example apps that is 5–37% off the compressed
payload of the same files copied whole, the most for the apps that use the
least. What a `runtime/` file holds depends only on what the app reaches in
it, directly or through another module, so an edit that reaches for nothing
new leaves every one of them byte for byte the same and a returning visitor
re-downloads only `app.js`. An edit that does reach for something new, such
as a stdlib member the app had not called, changes the files that hold what
it reaches: `stdlib.js` for the member, and `core.js` too when the member
calls into it. The files keep their names either way, so `runtime/` is never
served as immutable: a cache checks its files again as it checks `app.js`.

`--bundle` links the same modules into a single minified `app.js`, and emits
no `runtime/`. It is worth its own flag rather than being implied by
`--minify` because the two optimise opposite things. The modular layout gives
`runtime/core.js` a URL whose content outlives most edits to the app. Bundling
gives a first visitor one request and one compression stream over the whole
payload — gzip and brotli build their dictionary per response, so twenty small
modules compress markedly worse than the same bytes linked together — and
shortens the names a module boundary keeps. On the example apps it is 14–20%
off the compressed payload of `--minify`.

Both layouts ship the runtime by use. Beside the tiles an app renders, it
carries the router only when the app routes or reads where it is
([Routing §3.1.3](./routing.md#_3-1-3-404-is-reserved)), the effect dispatcher only when a
reducer or `init` emits, the animations only when a tile has a `motion` or a
`transition`, the listeners for the page's own events only when a reducer is
on one, such as `app.visible`, the tracking of the tiles on screen only when a
reducer is on a `tile.mount` or a `tile.unmount`, and what runs the reducers on
`route.enter`, `route.leave` and `route.error` only when the app has one.

It is not the default for the same reason `--minify` is not: it implies
minification, and a readable `app.js` is what the debug loop (§10.5) reads a
stack trace out of. The `runtime/` layout it removes is a caching concern only
— nothing else reads it.

`--minify` is opt-in, and the readable default is the deliberate one: the
generated module is what a stack trace points into, so a build that minified
it unasked would cost the debug loop (§10.5) its most direct evidence. The
runtime modules the default build copies alongside it are minified either way
— they ship that way from the runtime's own build — and whole: the same files
for every app that imports them.

**Not implemented.** Builds for another target (`--target=ssr`, `edge`, `static`) and a bundle analysis (`--analyze`) are planned. `kumiki build` has no such options and refuses them. An app is served rendered through the API instead: compile it to a module with the Vite plugin or `--module` (both below), render it for a request with [`renderToString`](#_10-6-1-ssr), and [hydrate](#_10-6-2-hydration) it in the page. A static site is the same render run once for each path ahead of time:

```js
import { renderToString, routing } from "@kumikijs/runtime";
import { createApp } from "./app.kumiki"; // or "./out/app.js", from `kumiki build --module`

const { html, snapshot } = await renderToString(createApp(), { route: "/posts/42", routing });
```

Each render takes an app of its own from `createApp()`. The module's default export is one app with one set of slots, so two renders of it that overlap, as two requests do while an `app.init` effect is awaited, write each other's slots and `route` into their pages. An app with routes needs `routing` too ([§10.6.1](#_10-6-1-ssr)).

### 10.8.1 Vite plugin (`@kumikijs/vite`)

The **build-integration ecosystem seam**: drop Kumiki into a project that Vite builds, as Astro's and SvelteKit's are, and `import` `.kumiki` files like any module. A project that another tool builds, such as Next.js, imports the module that `kumiki build --module` writes ([§10.8.2](#_10-8-2-a-module-for-another-page-module)). Each source compiles to an ESM module that **default-exports the compiled `AppShape`** (via codegen's `exportApp` — no auto-mount; the importer owns mounting through `mount` or `defineKumikiElement`).

```ts
// vite.config.ts
import { kumiki } from "@kumikijs/vite";
export default { plugins: [kumiki()] };
```

```ts
import App from "./app.kumiki";
import { mount } from "@kumikijs/runtime";
mount(App, document.getElementById("root"));
```

The module also exports a `createApp()` factory — `import App, { createApp } from "./app.kumiki"` — for spinning up multiple independent instances (each `createApp()` returns an `AppShape` with its own state).

- **A page ships only the runtime its apps use** — the compiled module imports what the app uses, from `@kumikijs/runtime/parts` and `@kumikijs/runtime/stdlib`, and its `AppShape` carries it as `runtime`: the core, the renderers of the tiles the app has, the router if it routes, the effects it emits. `mount`, `hydrate` and `defineKumikiElement` start an app with the runtime it carries, so the page above is built with the parts `kumiki build` would ship and no others. A page of several `.kumiki` imports has the parts each of them uses.
  - **What a host gives `mount` is added to those parts**: `tiles` and `tilePatchers` by kind, over the app's own, `routing` in place of the app's, and `builtins` after them. A host renderer that renders a built-in tile the app does not have itself gives that one too, from the families `@kumikijs/runtime` exports: `tiles: { ...collectionTiles, chart }`. Without it, the tile is reported as one with no renderer.
  - **A host renderer gives the other parts its tiles need too**, as options of the same names, from `@kumikijs/runtime/parts`: `mount(App, el, { startAutoFocus, tiles })`. The app has only those its own source uses. They are `startAutoFocus` for a control with `auto-focus`, `keepFocus` for a control, a `button` or a `link` that a render may move or draw again while the user is in it ([§10.3.9](#_10-3-9-focus-restoration)), `motion` for a tile with a `motion` or a `transition`, `applyStateStyles` for one with a `:hover` or another state block, `breakpointStyles` for one with a value for each breakpoint or a `hidden`, `createNavigation` with `routing` for a `link`, and `keepEntries` for a control on a served page ([§10.6.2](#_10-6-2-hydration)). A prop whose part is missing has no effect, which `console.error` says once a part, naming the part to give, and so it is with a control that loses the focus as a render moves it or draws it again; a link with no router to follow it is left to the browser, which loads the page it leads to, and `console.warn` says so.
  - **An `AppShape` that carries no `runtime`** — one written by hand, or compiled in another way — takes every part, and `mount` gives it them in any page but one built with the plugin. The plugin defines `__KUMIKI_FULL_RUNTIME__` as `false`, which leaves them out of the page, and `mount` then throws, naming the definition. A project that mounts such an app keeps them with `define: { __KUMIKI_FULL_RUNTIME__: true }` in its Vite configuration.
- **The runtime is shared, not copied** — the entry points of `@kumikijs/runtime` have their modules in common, so the bundler ships one copy of what the page and its compiled modules import. `bundle: true` inlines the whole runtime into the module instead, for a module that must stand alone; its app carries no `runtime`, the plugin defines nothing, and anything else importing the runtime, as the `mount` above does, brings a second copy of all of it (and each further `.kumiki` import one more). The copies do not share the runtime's module-level state. The plugin resolves the runtime from the project when the project can, and from its own dependency otherwise, so a project that installed only `@kumikijs/vite` still builds — with one copy either way. A project whose `@kumikijs/runtime` is of an older release, without the entry points an app imports, gets the plugin's own copy for all of the page and for a server build, and a warning that says to update it. A build that leaves the runtime out, as a library's does with `external: ["@kumikijs/runtime"]`, leaves out the entry points its compiled modules import too, so the page that uses the library has the one copy.
- **Options** — `bundle` (default `false`, above). `types` (default `false`: emit a sibling `<name>.kumiki.gen.ts` of typed `KumikiSlots` / `KumikiProviders` helpers, below; written only when its contents change — the names are prefixed so they cannot collide with a program's own `Slots` or `Providers` type). `slotTypeKeys` (default `false`: give each compiled slot `typeKey`, a key of its type that a hot update compares — [State on Hot Reload](./lifecycle.md#_7-9-state-on-hot-reload); `kumiki dev` turns it on, and nothing else reads the key).
- **The helpers of `types`** — `KumikiProviders` has the [provider](./stdlib.md#_2-5-standard-capabilities) of each capability the app registers, typed by the effects bound to it: it is given the effect's input, or the request its `map-request` builds, and the `signal` that aborts it, and it answers `{kind: "ok", value}` or `{kind: "err", value}` with the two sides of the effect's `out=Result(T, E)`. An `out=` that is no `Result` is the value of `ok`, and leaves that of `err` open. Where several effects share a capability, its provider takes and answers what any of them does. `mount`, `hydrate`, `renderToString` and `defineKumikiElement` take a value of the type as their `providers`:

  ```ts
  import App from "./shop.kumiki";
  import type { KumikiProviders } from "./shop.kumiki.gen";

  // effect charge cap=payments.charge in={amount: Int} out=Result({id: Text}, {message: Text})
  const providers: KumikiProviders = {
    "payments.charge": async ({ amount }, _caps, signal) => {
      const answer = await fetch("/charge", { method: "POST", body: String(amount), signal });
      if (!answer.ok) return { kind: "err", value: { message: answer.statusText } };
      return { kind: "ok", value: { id: await answer.text() } };
    },
  };
  mount(App, document.getElementById("root"), { providers });
  ```
- **Several plugins in one configuration compile an app once** — `kumiki()` can be there more than once, as when a preset adds it to a project that has it, or when `kumiki dev` runs beside the project's `vite.config.ts`. The last compiles every app, by the options of all of them: where two give the same one, the later one's holds, one given as `undefined` not counting, and the runtime is inlined only if each of them says `bundle: true`. A plugin that Vite does not apply, as one with `apply: "build"` on the dev server, has no part in it. A plugin of an older `@kumikijs/vite` neither shares its options nor leaves the apps to another. The last compiles each app from its source again, in place of what the older one made, and warns that a file the older one cannot compile fails. Where the older one is the last itself, the configuration is refused with a message to update it.
- **The base path is Vite's** — a project's `base` is the app's [base path](./routing.md#_3-3-5-base-path) too, in the page, on the dev server and in a server build alike, so `mount(App, el)` needs no option for it. Routes are written below it: a project that spelled its `base` out in `app.routes` takes it out of them. A project whose `base` only says where its assets are served, such as `/static/`, while its pages stay where they were, gives the plugin the base of its pages: `kumiki({ base: "/" })`. A `base` that is a full URL, as a CDN's, is always of that kind, and the app is at the root.
- **A program in several files is imported by its directory** — `import App from "./app.kumiki"`, where `app.kumiki` is a [program directory](./language.md#_1-1-2-the-files-of-a-program), is one module, compiled from every `.kumiki` file in it. The import is written as it is for a file: a relative path, one from the project's root, an alias, or a path in a package, read by the `exports` of the package if it has them (`import App from "pkg/app.kumiki"`). What is written has to end in `.kumiki`, as the shipped ambient types need it to; an `exports` that gives a program directory another name does not make it importable. The dev server and `vite build --watch` compile it again when one of the files changes, is added or is deleted, a failure is located in the file it is in and its message names that file, and the helpers of `types` are written beside the directory.
- **Capabilities** — `kumiki.caps.json` is resolved automatically, by the same rule as the CLI: from the source file's directory, or the program directory, up to the nearest directory holding a `package.json`. Deliberately not bounded by Vite's `root`, because `kumiki dev` makes the `.kumiki` file's own directory the root — a manifest `kumiki check` reads has to be the manifest the dev server reads. See [Registering custom capabilities](./stdlib.md#_2-5-standard-capabilities).
- **Vite's own queries stay Vite's** — `import src from "./app.kumiki?raw"` is the file's text and `"./app.kumiki?url"` its URL, exactly as without the plugin, so a page can show an app's source next to the app. The plugin compiles a `.kumiki` id unless its query carries one of Vite's `raw`, `url`, `worker` or `sharedworker` flags, matched as Vite matches them (a key with no value); any other query (the dev server's `?import`, a `?t=` cache buster, a worker entry's `?worker_file`, or a `?raw=1` or bare `?inline` Vite gives no meaning to) still names the compiled module. A worker's entry is bundled with `worker.plugins`, so `?worker` needs `kumiki()` listed there too.
- **An undecodable path loads the app on the dev and preview servers** — in a single-page app (Vite's `appType: "spa"`, the default), opening or reloading a path that does not decode as a URL, such as `/items/100%`, serves `index.html` like any other page load, so the router renders the route a production host configured for SPA fallback would serve. Vite's HTML fallback cannot decode such a path, so it passes the request on unrewritten and Vite answers 404 (before Vite 7.1.8, decoding such a path throws and Vite answers 500); the plugin rewrites only those page loads to the entry, and leaves every other request, and a multi-page or custom app, to Vite.
- **Failures are located** — a type error, a parse error and a lex error all reach Vite's overlay as a diagnostic carrying file, line and column, so the overlay can jump to the offending line.
- **Typing the import** — reference the shipped ambient types once so `import App from "./x.kumiki"` is typed as `AppShape`:

  ```ts
  /// <reference types="@kumikijs/vite/client" />
  ```

Verified by `packages/vite/test/plugin.test.ts` (compilation), `runtime-parts.test.ts` (the parts a real `vite build` ships), `runtime-dedupe.test.ts` (one runtime in it), `several-plugins.test.ts` (several plugins in one configuration), `diagnostics.test.ts` (located failures, manifest lookup), `query-imports.test.ts` (each import form, in `vite build` and the dev server), `spa-fallback.test.ts` (page loads of undecodable paths on the dev and preview servers) and `program-directory.test.ts` (a program in several files); what `mount` does with the runtime an app carries, and what a host adds to it, by `packages/runtime/test/app-runtime.test.ts`; that a dev server gives a page one runtime by `packages/tests/src/installed-packages.test.ts`; that every example shows the page `kumiki build` gives it by the `built-examples-<n>.test.ts` of `packages/tests/src/`; the typed-helper generator (`generateDts`) by `packages/compiler/test/dts.test.ts` and `dts-compiles.test.ts`.

### 10.8.2 A module for another page (`--module`)

```bash
kumiki build counter.kumiki ./generated/counter --module
```

`--module` writes the app as an ES module that a page of another project imports, whatever builds that page, or nothing does. It writes no `index.html`, and importing the module mounts nothing:

```
generated/counter/
├── app.js                 ← the module
├── app.d.ts               ← its types
├── package.json           ← { "type": "module" }
└── runtime/               ← the runtime modules the app imports
```

```js
import { createApp, mount } from "./generated/counter/app.js";

const { dispose } = mount(createApp(), document.querySelector("#counter"), { router: "memory" });
```

| Export | What it is |
|---|---|
| `createApp()` | makes an app with a state of its own |
| `default` | one app, which everything that imports the module shares |
| `mount`, `hydrate`, `defineKumikiElement` | the functions of these names of `@kumikijs/runtime`, for the module's own app ([§10.6.2](#_10-6-2-hydration), [§10.9](#_10-9-runtime-api-for-embedding)) |

- **It needs no package.** The module carries the parts of the runtime the app uses and imports them by relative paths, so a browser loads it as it is (`<script type="module">`), and a bundler takes it with no plugin or loader. `app.d.ts` imports nothing either. The `package.json` tells Node and a bundler that the files are ES modules, which a project of `"type": "commonjs"` around them would deny. A `package.json` that is already in the directory stays as it is, so there it is yours to say it. The module's `mount` is the one to use for its app: the one of `@kumikijs/runtime` mounts it too, and brings every part of the runtime into the page.
- **The other options mean what they do for a page.** `--bundle` links the runtime into `app.js`, `--minify` cuts `runtime/` down to what is reached, and `--base` is the path the app is served under, over which a mount's own `base` option goes.
- **Each module has a runtime of its own.** Two of them on one page do not share the runtime's code. Where Vite builds the page, the plugin ships one runtime for all of its apps. What a host gives the module's `mount` can come from `@kumikijs/runtime` of the same version, although that is another copy: the renderers and the parts of `@kumikijs/runtime/parts` find the app that they draw for, and `createEpisodeLogger` keeps what is typed into a `volatile` field out of its log.
- **A server can import it.** The module touches no DOM until something is mounted, so a framework that renders its pages on a server first imports it there without harm. The app itself appears once the browser has mounted it. [`renderToString`](#_10-6-1-ssr) of `@kumikijs/runtime` renders it on the server, and the module's `hydrate` takes that over.
- **It is written once.** Nothing watches the source: run the command again after an edit, and before the build of the project that imports the module. The [guide](../guide/embedding.md) has the scripts and the component for Next.js.

Verified by `packages/cli/test/build-module.test.ts` (each layout imported in a page with no `#root` and by a server whose own files are CommonJS, its functions and its types), `packages/runtime/test/two-runtimes.test.ts` (the renderers and the logger of another copy of the runtime) and `packages/e2e/tests/built-module.spec.ts` (the sample of [§10.9.1](#_10-9-1-web-component-embedding-definekumikielement) in a browser, on a page no tool builds).

---

## 10.9 Runtime API (for Embedding)

When embedding a Kumiki app from a host app:

```javascript
import { mount } from "kumiki/runtime"

const app = mount({
  target: document.getElementById("app"),
  bundle: "/assets/app.js",
  initialSlots: { /* ... */ },
  effectHandlers: {
    "analytics.send": (event, props) => myAnalytics.track(event, props)
  }
})

app.dispatch({ kind: "ui.click", target: "AddBtn", payload: {} })
app.slots.todos                       // read-only
app.episodes                          // recent episodes
app.unmount()
```

A host that runs reducer bodies itself — a custom test harness, a replayer of its own — can bracket their environment reads with the same journal the runtime uses ([§10.5.1](#_10-5-1-structure-of-an-episode)):

```ts
import { withEnvRecord, withEnvReplay } from "@kumikijs/runtime";

const run = withEnvRecord(() => reducer.apply(live, payload));
run.env.reads;                                  // the `env-reads` to log
const again = withEnvReplay(run.env.reads, () => reducer.apply(live, payload));
again.env.live;                                 // reads the list could not answer
```

Both take the body as a callback because the scope is process-wide while it is open: a frame left behind captures every later read in the process, so the only balanced way to open one is to hand it the body. The raw `beginEnvRecord` / `beginEnvReplay` / `endEnvScope` are exported for a host that has to bracket across a boundary a callback cannot span, and balancing them is then the caller's job.

### 10.9.1 Web Component embedding (`defineKumikiElement`)

The **outbound ecosystem seam**: wrap a compiled app as a standard custom element so it drops into any host page or framework (React/Vue/Svelte/plain HTML) without a Kumiki-specific integration. It bridges the host both ways and owns the mount lifecycle: it mounts the app when the element connects, keeps it while the element is moved, and disposes it once the element stays out.

```js
// What `kumiki build widget.kumiki ./widget --module` wrote (§10.8.2)
import { createApp, defineKumikiElement } from "./widget/app.js";

defineKumikiElement("my-widget", createApp, {
  // inbound (host → app): host implementations for custom capabilities
  providers: {
    "payments.charge": async (input) => {
      const response = await fetch("/charges", { method: "POST", body: JSON.stringify(input) });
      return { kind: response.ok ? "ok" : "err", value: await response.json() };
    },
  },
  // outbound (app → host): custom-cap effects surface as DOM CustomEvents
  events: ["telemetry.track"],
  // declarative props: an observed attribute mapped to a slot
  attributeSlots: { "data-count": { slot: "count", parse: Number } },
});
```

```html
<my-widget data-count="3"></my-widget>
<script>
  document.querySelector("my-widget")
    .addEventListener("telemetry.track", (e) => console.log(e.detail));
</script>
```

In a project with the Vite plugin, `defineKumikiElement` comes from `@kumikijs/runtime` and `createApp` from the `.kumiki` file ([§10.8.1](#_10-8-1-vite-plugin-kumikijs-vite)).

- **Inbound** — `providers` are forwarded to `mount` (same custom-capability seam as [Standard Capabilities](./stdlib.md#_2-5-standard-capabilities)); `attributeSlots` map observed attributes to slots (applied on connect and on change); imperative `el.setSlot(name, v)` / `el.setSlots({…})` write live slots (refinements enforced) and `el.getSlot(name)` / `el.slots` read them. `setSlot` returns whether its write was taken, and `setSlots`, which makes each of its writes whatever the others do, whether every one was. A write to a name the app declares no slot for (a typo in `setSlot`, in `setSlots` or in an `attributeSlots` entry) is refused: the live table is left as it was, so no slot of that name appears, and the runtime warns on the console with the name and the names it would have taken. Those are the app's own slots and `route`, which every mount carries; a name only `Object.prototype` has (`toString`, `__proto__`) is no slot. A value a slot's refinement refuses is refused without a warning, since a bound control refuses that way as the user types, at each value it reads that the refinement does not take, such as 12 for `between(0, 11)`; `setSlot` returns `false` for it all the same. A write `setSlot` / `setSlots` make before the element first connects is checked as it is made, so `setSlot` answers then, and a write it takes is held. Until the element connects, `getSlot` answers `undefined` and `slots` is empty, even after `setSlot` answered `true`. When the element connects, the held writes are made in the order they were made, once the app has mounted and the attributes `attributeSlots` maps have been applied, so on that first connect a held write wins over an attribute for the same slot; a later connect applies the attributes alone (with the attribute at 7 and a held 5, the element shows 5, and 7 after it is removed and appended again). A write the host makes while the element connects, such as from a listener of a capability in `events` that the app emits as it starts, is newer than the held writes to its slot, so those are dropped. A throw while connecting loses no held write: when an attribute's `parse` throws, the other attributes are applied and the held writes made all the same, and what was thrown then leaves `connectedCallback`; when mounting throws, the element is left unmounted and its writes stay held for its next connect. An app that cannot start, because a slot's initial value threw, takes no write, before the element connects as after. With a `createApp` factory, the element builds its app at the first write made to it, whether that write is taken or refused, and mounts that app when it connects.
- **Outbound** — each capability in `events` gets a passthrough that dispatches `CustomEvent(cap, { detail: input, bubbles, composed })` and resolves ok; a `providers[cap]` entry **overrides** the passthrough for that capability.
- **Style isolation** — by default it renders into the element's **light DOM** (the runtime's theme/motion styles are in the document, as those of a standalone page are). Pass `shadow: true` to render into an **open shadow root**: the app's motion / theme / state `<style>` nodes are injected into the shadow root (via `mount`'s `styleRoot`), and theme background/foreground/font are applied to an in-shadow container — so host-page CSS does not bleed in and Kumiki's CSS does not leak out. An app that `mount` puts in a shadow root has its `<style>` nodes in that root with no `styleRoot` given.
- **Several apps on a page** — each app, mounted with `mount` or as an element, has styles of its own: a theme, a motion or a state's style reaches the tiles of the app that declares it and no others, not even those of an app mounted inside one of them, so two apps may each have a theme or a motion of one name. `dispose` takes away the rules that no other app uses. The page itself has one background and one font, which are those of the first app mounted in the document while no other has them; `dispose` gives the page back its own, and the next app mounted has them. The theme of any other app styles the element that app is mounted in, and so does every theme in a shadow root. `mount`'s `styleHost` names an element to style instead. A color or a font that an app's theme leaves out is inherited from the page around it, as in any element.
- **Content-Security-Policy** — the runtime writes its rules in `<style>` elements, which a policy without `'unsafe-inline'` lets in by a nonce. Pass the nonce of the page as `nonce` to `mount`, `defineKumikiElement` or `renderToString`. The style props of served markup are `style` attributes, which such a policy leaves out until the page hydrates unless it has `style-src-attr 'unsafe-inline'`.
- **Location.** An app of one page shows it whatever the host page's path is ([Routing §3.1.3](./routing.md#_3-1-3-404-is-reserved)). Give an app that has more pages, links or navigation `router: "memory"` ([Routing §3.3.4](./routing.md#_3-3-4-router-source-history-vs-memory)): under the default router the host page's path is the one it matches, and its links change the host page's URL. An app of one page that reads `route` reads the host page's path, query and hash too, unless it is given `router: "memory"`.
- Registration is idempotent. Pass the compiled module's `createApp` factory, as above, and each element builds an app with a state of its own. Pass its default export, one `AppShape`, and all elements of that tag share the one instance.
- **What a shared instance means.** One `AppShape` is one app, however many hosts it is mounted into — through `defineKumikiElement` or by calling `mount` twice. Every host is a *view*: they show the same slots, a click in one re-renders all of them, and an imperative `setSlot` on any element is a write to the one state. On an element that has not connected yet, that write is held as **Inbound** describes, even while the app is live through another element: it is made when that element connects, over whatever the slot holds by then. What the app owns **once** belongs to the first mount — `app.init`, `app.start`, the timers, the router, the effect dispatcher — so mounting a second view does not re-run initialization or double a timer's ticks. Each view keeps its own reconcile state, so identity-preserving diffing works per host.
- **Teardown is per view.** Disposing one view empties and un-registers its host and leaves every other view interactive; the app itself is torn down when the **last** view goes, after which mounting the shape again starts it over — `app.init`, `app.start`, the timers and the router run again. Its *state* is not reset: `app.live` is the shape's, and a slot the app had written keeps that value into the next mount. `createApp()` is what returns a shape at its declared defaults. A view cannot be added with `hydrate` — a server snapshot overlays a *fresh* state, and this app's is already live. `served` can be given per view, since it says what that view's host holds rather than anything about the app: a view mounted with `served: true` replaces the markup its host holds, and one mounted without it adds its tree after whatever its host holds, whatever the mount that started the app was given.
- **An element that is moved goes on where it was.** Hosts move elements all the time, as a framework does with a list it reorders. Taking the element out and putting it back in one task keeps its app, so its slots, its timers and the effects it is running go on, and neither `app.init` nor `app.start` runs again. The platform takes the focus and the scroll offsets of an element it takes out; `parent.moveBefore(el, …)` keeps those too. An element still out of the page when the task is over is disposed then: its `app.stop` reducers run once, and one made with `createApp` starts over when it connects again. Another element put in its place in that task has started by then, so the `app.start` of its app comes before the `app.stop` of the old one.
- **An app out of the page hears nothing of the page.** While every element that shows it is out, the app leaves Back and Forward, `app.online`, `app.offline`, `app.visible` and `app.hidden` alone, since the page may have moved on to something of its host's. It does what it missed once it is back, and never does when it is disposed. A page that closes in that task still runs its `app.stop`.
- **A shared app goes on while anything shows it.** Another element of its tag that connects in the same task, or a `mount` of its shape, shows the app as it runs, so a list rebuilt with a new element first does not start it over. What says how the app itself runs is for the mount that starts it: a mount that gives a `router`, `providers`, a shadow root or a server snapshot, while the elements that show the app are all out, disposes it and starts it over. An event of `events` comes from the first of its elements that is in the page.
- **Disconnecting lets go of the mount, whatever disposing throws.** The element lets go of its mount before disposing it, so when `dispose` throws (taking one of the app's lifecycle listeners off the window throws, say) the element has let go of it all the same, and connecting it again mounts the app again, as after any disconnect. Disposing runs each of its steps whatever an earlier one threw, so the old mount stops as on any disconnect, save the listener that would not come off, which the disposed app ignores. The throw is not caught: it leaves the task that disposes the element, and the platform reports it as it reports any uncaught throw.

Verified by `packages/runtime/test/element.test.ts`; the shared-instance semantics by `packages/runtime/test/shared-mount.test.ts` and T8 in `packages/runtime/test/multi-mount.test.ts`.

---

## 10.10 Implementation Responsibilities of the Standard Library

For the built-ins enumerated in [Standard Library](./stdlib.md), the runtime implementation guarantees the following behavior:

| Feature | Guarantee |
|---|---|
| `Map`, `Set`, `List` | pure: no value a program has read ever changes. A run may write into a copy nothing else has seen ([§10.3.3](#writes-in-a-loop)) |
| `Option`, `Result` | exhaustiveness check for a value `match` ([E0227](./errors.md#e0227-non-exhaustive-match)); a value no arm matches panics |
| `now`, `random()` | callable wherever an expression is. A read **inside a reducer body** has the value it returned recorded on that episode's step as `env-reads` ([§10.5.1](#_10-5-1-structure-of-an-episode)), so a replay reproduces it rather than drawing a new value; a read anywhere else (a tile expression, a render) is not recorded, and nothing replays those |
| `*.fresh()` | generates UUIDv7; recorded as an `env-reads` entry like `now` / `random()` under the same reducer-body scope, so a replayed episode stamps the ids the run actually stamped |
| `panic(message)` | puts the episode into the `panic` state and rolls back slots |

---

## 10.11 Performance Budget

| Item | Budget |
|---|---|
| runtime core | ~30KB gzip |
| 1 reducer execution time | < 1ms (typical) |
| signal graph update | < 16ms (60fps) |
| effect dispatch overhead | < 0.1ms |
| episode log write | < 0.5ms (memory) |

To meet these, the runtime is Rust → WASM (optional) or hand-written JS (default).

---

## 10.12 Record of Design Decisions

| Decision | Reason |
|---|---|
| signal graph is static | eliminates runtime dependency tracking; performance and predictability |
| batch updates | so that successive changes do not exceed 60fps |
| effects go via the dispatcher | guarantees capability guards and logging structurally |
| episode = per trigger | integrates debugging, testing, and audit into a single unit |
| SSR and CSR consume the same IR | the target difference is only the dispatcher implementation difference |
| runtime 30KB target | practicality on mobile / Edge |

---

## 10.13 Next

- Complete examples → [examples/](https://github.com/kumikijs/Kumiki/tree/main/packages/examples)
