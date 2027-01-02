# 1.7 The `tile` Layer {#tile}

A `tile` defines a part of the screen. It is made of [built-in elements](../stdlib/elements.md) and other tiles.

```kumiki fragment
slot count : Int = 0

tile Title   = heading("Counter", level=1)
tile AddBtn  = button(text="+1")
tile Counter = column(Title, text(count.show), AddBtn) {gap: "sm"}
```

This defines a heading `Title`, a button `AddBtn`, and a `Counter` that stacks them.

A tile reads slots to decide what it shows. When the value of a slot it read changes, what it shows changes too. It cannot write a `slot` or emit an `effect`.

## 1.7.1 Syntax {#syntax}

A `tile` is written in this form ([notation](./program.md#notation)).

```ebnf
tile-def     ::= 'tile' identifier tile-clause* '=' tile-expr
tile-clause  ::= 'in' '=' type-expr
               | 'error-boundary' '=' identifier
               | 'sub-routes' '=' route-map
               | 'scroll-restoration' '=' ('true' | 'false')

tile-expr    ::= tile-call | when-expr | if-expr | for-expr | match-expr | '()'
tile-call    ::= identifier ('(' (arg (',' arg)*)? ')')? ('{' prop (',' prop)* '}')?
arg          ::= tile-expr | expr | identifier '=' expr
prop         ::= name ':' expr

when-expr    ::= 'when' '(' expr ',' tile-expr ')'
if-expr      ::= 'if' expr 'then' tile-expr 'else' tile-expr
for-expr     ::= 'for' identifier 'in' expr tile-expr
match-expr   ::= 'match' expr 'with' ('|' pattern '->' tile-expr)+
```

| Clause | Required | Meaning |
|---|---|---|
| `in` | no | The type of the value it takes ([Taking a value](#input)) |
| `error-boundary` | no | The tile shown in its place when rendering it panics ([Error boundaries](../lifecycle/errors.md#error-boundary)) |
| `sub-routes` | no | Routes that switch a part of the page ([Nested routes](../routing/nested.md)) |
| `scroll-restoration` | no | `false` leaves the scroll position alone when this page is entered ([Scroll position](../routing/navigation.md#scroll)) |

The clauses may be in any order. Writing one twice is [E0008](../errors/program.md#e0008).

## 1.7.2 Calling Elements and Tiles {#call}

An element or a tile is called by its name and parentheses. The parentheses and the `{ }` after them hold three kinds of things.

| Written | Kind | Example |
|---|---|---|
| in the parentheses, without a name | the content: tiles to lay out, a value to show, or the value of `in` | `column(Title, AddBtn)`, `text("Hello")`, `TodoRow(id)` |
| in the parentheses, as `name=value` | [props](#props) | `button(text="Save", disabled=busy)` |
| in the `{ }`, as `name: value` | [props](#props) | `{gap: "md", aria-label: "List"}` |

What is called decides which content it takes.

| Called | Content | Anything else |
|---|---|---|
| a container (`column`, `row`, `card` and others) | any number of tiles | a value is [E0128](../errors/tiles.md#e0128) |
| an element that shows its content (`text`, `heading`, `link` and others) | one value | a tile is [E0236](../errors/tiles.md#e0236), a second value [E0129](../errors/tiles.md#e0129) |
| any other element (`button`, `input`, `image` and others) | none | [E0129](../errors/tiles.md#e0129) |
| a tile with `in` | one value of the type of `in` | [E0201](../errors/types.md#e0201), or [E0213](../errors/expressions.md#e0213) for a wrong number of them |
| a tile without `in` | none | [E0213](../errors/expressions.md#e0213) |

The tables of [built-in elements](../stdlib/elements.md) say which of these an element is.

Parentheses with nothing in them may be left out: `AddBtn` and `AddBtn()` are the same.

A tile cannot show itself, directly or through other tiles ([E0005](../errors/tiles.md#e0005)).

## 1.7.3 Props {#props}

Props are named values that set the looks, the behavior and the data of an element. `name=value` and `{name: value}` mean the same. When both are written, the one in the `{ }` is used.

| Kind | Examples | Defined in |
|---|---|---|
| what the element does | `text`, `disabled`, `bind`, `placeholder` | [Props of elements](../stdlib/props.md) |
| looks | `gap`, `pad`, `bg`, `variant` | [Style props](../style/props.md) |
| accessibility and HTML attributes | `aria-label`, `role`, `data-testid` | [Props of elements](../stdlib/props.md#html) |
| [event handlers](#handlers) | `onClick`, `onChange` | [UI events](../stdlib/events.md) |
| data | `todoId` | passed to a [`reducer`](./reducers.md#payload) as a value of the event |
| telling the rows of a list apart | `key` | [`key`](../runtime/rendering.md#key) |

A prop that the element does not use and no reducer reads is the warning [W0222](../errors/tiles.md#w0222).

Props written where a tile of the program is called go to the outermost element the tile shows. They replace a prop of the same name there.

```kumiki fragment
tile Tag     = box(text("New")) {pad: "sm", bg: "surface"}
tile TagList = row(Tag, Tag {bg: "primary"})
```

The second `Tag` has the `pad` `"sm"` and the `bg` `"primary"`. What an element displays, such as the `text` of a `button` or the `placeholder` of an `input`, cannot be changed from the call.

## 1.7.4 Event Handlers {#handlers}

A prop that starts with `on` takes the name of a `reducer`. The reducer then runs on that event of that element too, besides the event in its own `on=`.

```kumiki fragment
slot picked : Int = 0

tile PickBtn  = button(text="Pick")
tile Picker   = column(
                  button(text="1", onClick=pick) {value: 1},
                  button(text="2", onClick=pick) {value: 2},
                  PickBtn {value: 3})

reducer pick on=ui.click(PickBtn) do= picked := $event.value
```

- Only the name of a reducer can be written, not a function or a statement. A name that is not a reducer is [E0102](../errors/reducers.md#e0102).
- When several reducers take the same event, each runs once, [in the order they are written](./reducers.md#order).
- A handler for an event the element never raises is the warning [W0213](../errors/tiles.md#w0213).

## 1.7.5 Taking a Value {#input}

A tile with `in=` takes one value, which is `$1` inside it.

```kumiki fragment
type Todo = {text: Text, done: Bool}

slot todos : Map(Text, Todo) = {"a": {text: "Buy milk", done: false}}

tile TodoRow in=Text = row(
                         check(value=todos[$1].done),
                         text(todos[$1].text))

tile TodoList = column(for id in todos.keys TodoRow(id) {key: id})
```

- To pass several values, take a record: `tile Cell in={row: Int, col: Int} = text($1.row.show)` is called as `Cell({row: 1, col: 2})`.
- `$1` in a tile without `in` is [E0103](../errors/expressions.md#e0103).

## 1.7.6 Conditions and Repetition {#control}

These expressions can stand wherever a tile can.

| Expression | What it shows |
|---|---|
| `when(condition, tile)` | the tile, only while the condition is `true` |
| `if condition then tile else tile` | one of the two. `else` cannot be left out |
| `for x in xs tile` | the tile for each element of a `List` ([E0218](../errors/expressions.md#e0218) for anything else) |
| `match value with \| pattern -> tile` | the tile of the branch whose [pattern](./expressions.md#patterns) matches, or nothing when none does ([W0232](../errors/expressions.md#w0232)) |
| `()` | nothing |

```kumiki fragment
type State = Loading | Loaded(List(Text)) | Failed(Text)

slot state : State = Loading

tile Names = column(
               match state with
                 | Loading       -> spinner()
                 | Loaded(names) -> column(for name in names text(name))
                 | Failed(why)   -> text(why) {color: "danger"},
               when(state == Loading, text("One moment, please")))
```

- To repeat over a `Map`, take its `keys`, `values` or `entries`; over a `Set`, its `to-list`.
- In a list whose rows move or go away, tell the rows apart with `{key: value}`. A row then keeps what is being typed in it, and the focus, as it moves ([`key`](../runtime/rendering.md#key)).
- Where a value is written, in `text(…)` or after `name=`, `if` and `match` are [expressions](./expressions.md) of values, as in `text(if busy then "Saving" else "Save")`. `when` and `for` have no such form.
