# 1.6 The `reducer` Layer {#reducer}

A `reducer` defines what to do when an event happens. Only a `reducer` can write a `slot` and emit an `effect`.

```kumiki fragment
slot count : Int = 0

tile AddBtn = button(text="+1")

reducer add
    on=ui.click(AddBtn)
    do= count := count + 1
```

This one adds 1 to `count` each time `AddBtn` is clicked.

## 1.6.1 Syntax {#syntax}

A `reducer` is written in this form ([notation](./program.md#notation)).

```ebnf
reducer-def ::= 'reducer' identifier 'on' '=' trigger 'do' '=' statements

trigger     ::= 'ui' '.' ui-event '(' selector ')'
              | 'ui' '.' 'key' '(' selector (',' text-literal)+ ')'
              | identifier '.' ('item' | 'ok' | 'err') '(' (bind (',' bind)*)? ')'
              | 'confirm' '.' 'answer' ('(' bind? ')')?
              | 'timer' '(' duration (',' 'name' '=' identifier)? ')'
              | 'app' '.' app-event
              | 'app' '.' http-event ('(' bind (',' bind)* ')')?
              | 'tile' '.' ('mount' | 'unmount') '(' identifier ')'
              | 'route' '.' ('enter' | 'leave' | 'error') '(' text-literal ')'
ui-event    ::= 'click' | 'submit' | 'change' | 'input' | 'focus' | 'blur' | 'key' | 'hover'
app-event   ::= 'start' | 'stop' | 'error' | 'visible' | 'hidden' | 'online' | 'offline'
http-event  ::= 'http-401' | 'http-403' | 'http-5xx'
selector    ::= identifier ('#' identifier)? | '_'
bind        ::= '$'? identifier | '_'

statements  ::= statement (';'? statement)* ';'?
statement   ::= path ':=' expr
              | 'emit' identifier ('.' 'refetch')? '(' expr? ')'
              | 'let' identifier '=' expr
              | 'if' expr 'then' body ('else' body)?
              | 'match' expr 'with' ('|' pattern '->' body)+
              | 'for' identifier 'in' expr body
              | 'stop-timer' '(' identifier ')'
              | 'panic' '(' expr ')'
              | '{' statements? '}'
              | '(' ')'
body        ::= '{' statements? '}' | statements
path        ::= identifier ('.' name | '[' expr ']')*
```

| Clause | Required | Meaning |
|---|---|---|
| `on` | yes | The event that starts it ([Events](#triggers)) |
| `do` | yes | The statements it runs ([Statements](#statements)) |

## 1.6.2 Events {#triggers}

`on=` names one of these events.

| Written as | Happens when | Defined in |
|---|---|---|
| `ui.click(Tile)` and others | the user acts on a `tile` | [UI events](../stdlib/events.md) |
| `ui.key(Tile, "Enter")` | the user presses that key in a `tile` | [Keys](../stdlib/events.md#keys) |
| `name.ok(…)`, `name.err(…)` | an `effect` succeeds, fails | [Results of an `effect`](./effects.md#result) |
| `name.item(…)` | a part of the answer of an `effect` arrives | [Answers in parts](../http/streams.md) |
| `confirm.answer(…)` | the user answers a dialog that names this `reducer` | [`confirm`](../stdlib/effects.md#confirm) |
| `timer(5s)` | each time the given time has passed | [Timers](../lifecycle/events.md#timer) |
| `app.start` and others | the app starts, stops, fails, or its connection changes | [Events of the app](../lifecycle/events.md#app) |
| `tile.mount(Tile)`, `tile.unmount(Tile)` | a `tile` appears on the screen, leaves it | [Events of a tile](../lifecycle/events.md#tile) |
| `route.enter("/path")` and others | a page is entered, left, or fails to render | [Events of a route](../routing/events.md) |

Several reducers may take the same event. All of them run, [in the order they are written](#order).

### Selectors {#selectors}

A `ui.*` event names the `tile` it is about.

| Written as | Takes |
|---|---|
| `ui.click(SaveBtn)` | a click inside `SaveBtn` |
| `ui.click(Toolbar#save)` | a click on the element inside `Toolbar` whose `id` is `save` |
| `ui.click(_)` | nothing. For a reducer that only an [event handler](./tiles.md#handlers) runs |

- Only the name of a `tile` the program defines can be written. For a [built-in element](../stdlib/elements.md) such as `button` or `form`, define a tile: `tile SaveBtn = button(text="Save")`.
- A name that is not defined is [E0211](../errors/reducers.md#e0211).
- A tile that holds others takes the event of every element inside it, whether or not that element is defined as a tile of its own.
- When nothing in the tile raises the event, the warning is [W0212](../errors/reducers.md#w0212).

## 1.6.3 Values of an Event {#payload}

An event carries values. `do` reads them by these names.

| Event | Name | Value |
|---|---|---|
| `ui.*` | `$event`, `$el` | One record of the values of the event and of the element ([Values of UI events](../stdlib/events.md#payload)). Both names are the same record |
| `name.item(…)`, `name.ok(…)`, `name.err(…)` | the names in the parentheses | The first is the item, the result or the error, the second the value passed to `emit` |
| `confirm.answer(…)` | the name in the parentheses | The `value` passed to `confirm` |
| `app.error` | `$event` | A [`PanicInfo`](../lifecycle/errors.md#app-error) |
| `route.enter`, `route.leave` | `$route` | A [`Route`](../routing/routes.md#route) |
| `route.error` | `$event`, `$route` | A [`RouteErrorInfo`](../lifecycle/errors.md#route-error) and a `Route` |
| any other | none | — |

This reducer reads from `$event` the `todoId` that the button carries.

```kumiki fragment
slot todos : Map(Text, Text) = {}

tile DeleteBtn in=Text = button(text="Delete") {todoId: $1}

reducer delete
    on=ui.click(DeleteBtn)
    do= todos := todos.remove($event.todoId)
```

Reading a name the event does not carry is [E0245](../errors/reducers.md#e0245) for `$event` and `$el`, and [E0119](../errors/routes.md#e0119) for `$route`.

The names in the parentheses of `name.ok(…)` and `confirm.answer(…)` follow these rules.

- A name starts with a lowercase letter or a `$`. A capital letter is [E0130](../errors/expressions.md#e0130).
- `_` stands for a value that is not read. The names at the end may be left out.
- A name cannot be written twice ([E0123](../errors/reducers.md#e0123)).
- `$el`, `$event` and `$route` cannot be used ([E0121](../errors/reducers.md#e0121)).

## 1.6.4 Statements {#statements}

Statements run from top to bottom. A newline or a `;` separates them.

| Statement | Meaning |
|---|---|
| `count := count + 1` | Writes a value to a `slot` ([Assignment](#assignment)) |
| `emit save(todo)` | Emits an `effect` ([`emit`](#emit)) |
| `let id = TodoId.fresh()` | Names a value for the statements after it |
| `if c then … else …` | Branches on a condition. `else` may be left out |
| `match v with \| A(x) -> … \| B -> …` | Branches on a variant. Does nothing when no branch matches ([W0232](../errors/expressions.md#w0232)) |
| `for id in ids { … }` | Repeats for each element of a `List` ([E0218](../errors/expressions.md#e0218) for anything else) |
| `stop-timer(tick)` | Stops a named [timer](../lifecycle/events.md#timer) |
| `panic("…")` | Raises a [panic](../lifecycle/errors.md#panic) |
| `{ … }` | Runs the statements inside. A name from a `let` ends at the `}` |
| `()` | Does nothing |

Put `{ }` around two or more statements after `then`, `else`, `->` or `for`.

```kumiki fragment
type Todo = {text: Text, done: Bool}

slot draft : Text       = ""
slot todos : List(Todo) = []
slot error : Option(Text) = None

tile AddBtn = button(text="Add")

reducer add
    on=ui.click(AddBtn)
    do= let text = draft.trim
        if text == "" then error := Some("Write something first")
        else {
          todos := todos.push({text: text, done: false})
          draft := ""
          error := None
        }
```

Without the `{ }`, a branch takes every statement up to the next `else`, the next `|`, the `}` around it, or the end of the reducer, however the lines are indented. [W0239](../errors/reducers.md#w0239) warns where the indentation shows another meaning.

## 1.6.5 Assignment {#assignment}

The left side of `:=` is the name of a `slot`, or a path that starts at one. A path writes only the part it names.

| Path | What it writes | When there is no such place |
|---|---|---|
| `draft` | the whole slot | — |
| `user.name` | a field of a record | — |
| `todos[id]` | the value of the key `id` in a `Map` | adds it |
| `todos[id].done` | a field of the value of the key `id` in a `Map` | does nothing |
| `items[0]`, `items[0].done` | the element of a `List` at a position counted from 0 | [panics](../lifecycle/errors.md#panic) |
| `editor.get`, `editor.get.title` | the value in the `Some` of an `Option` or the `Ok` of a `Result` | does nothing |

- The right side must be [assignable](./types.md#assignability) to the type of the place ([E0201](../errors/types.md#e0201)).
- Only a slot can be written ([E0103](../errors/expressions.md#e0103)), not a name from a `let` or a `match`.
- What is not a place, such as a method, a member of a `Set` or a character of a text, cannot be written ([E0602](../errors/reducers.md#e0602)). A `Set` is written whole: `tags := tags.add("a")`.

### One Write per Place {#single-write}

A reducer writes each path at most once ([E0601](../errors/reducers.md#e0601)).

| Example | Allowed |
|---|---|
| `x := 2` after `x := 1` | no |
| `if c then x := 1 else x := 2` | yes, since only one of them runs |
| `m[id].name := n` and `m[id].age := a` | yes, since the fields differ |
| `m["a"] := 1` and `m["b"] := 2` | no, since the values of an index are not told apart |
| `for id in ids { m[id] := 1 }` | yes |

### Reading What Was Written {#read-after-write}

A statement after an assignment reads the new value. Here `total` is twice the new `count`.

```kumiki fragment
slot count : Int = 0
slot total : Int = 0

tile AddBtn = button(text="+1")

reducer add
    on=ui.click(AddBtn)
    do= count := count + 1
        total := count * 2
```

## 1.6.6 `emit` {#emit}

`emit` emits an `effect`. Its argument is the value of the effect's `in`.

- An effect with `in=Unit` is emitted without an argument: `emit logout()`. A wrong number of arguments is [E0213](../errors/expressions.md#e0213), and a wrong type [E0202](../errors/types.md#e0202).
- The effect starts after the reducer has run and its changes are committed. Its result arrives as another event.
- `emit load-user.refetch(1)` sends a request that [`policy=share`](./effects.md#share) would not send.
- `emit` is an expression too. Its value is an [`EffectId`](./effects.md#cancel), which stands for the request it started.

## 1.6.7 Committing Changes {#commit}

The changes of a reducer are committed together, after its last statement. When either of these happens, every assignment, `emit` and `stop-timer` of the reducer is discarded.

- It [panics](../lifecycle/errors.md#panic). An [`app.error`](../lifecycle/errors.md#app-error) event follows.
- It writes a value that does not meet a [condition](./types.md#refinement) of the slot's type. The reason goes to `console.error`.

A value equal to the initial value of the slot may be written even when it does not meet the condition. A field of a record, or any other part, is compared with the same part of the initial value. So `name := ""` puts `slot name : Text where nonempty = ""` back to its empty state.

Keep an assignment that could leave the range behind an `if`.

```kumiki fragment
slot volume : Int where between(0, 11) = 5

tile UpBtn = button(text="+")

reducer up
    on=ui.click(UpBtn)
    do= if volume < 11 then volume := volume + 1
```

## 1.6.8 Order {#order}

- When several reducers take one event, they run in the order they are written in the source. A later one reads what an earlier one committed.
- A reducer runs even when the changes of an earlier one were discarded.
- The page is updated each time the changes of a reducer are committed.

## 1.6.9 Scope of Names {#scope}

A name from a `let`, a `for` or a `match` can be read only within the `do`, the `{ }` or the branch it is written in.

- A name that is already in use outside means the inner value inside, and the outer value again after it.
- In `let n = n + 1`, the `n` on the right is the outer one.
- A name that is also a slot's does not change `:=`, which writes the slot.
