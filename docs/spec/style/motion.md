# 4.5 Animation {#animation}

There are two kinds of animation: a [`transition`](#transition), which plays as an element appears and disappears, and a [`motion`](#motion), which you define.

Neither plays when the user has asked the operating system to reduce motion.

## 4.5.1 `transition` {#transition}

A `transition` plays as an element appears, and backwards as it disappears.

```kumiki fragment
type Todo = {id: Int, title: Text}

slot todos : List(Todo) = [{id: 1, title: "Buy milk"}]
slot open  : Bool = false

tile Notices = column(
    when(open, card(text("Notice")) {transition: "slide-down"}),
    for todo in todos
        row(text(todo.title)) {key: todo.id, transition: "fade", transition-duration: "fast"})
```

| Props | Value | Meaning |
|---|---|---|
| `transition` | `"fade"` | Fades in, and fades out |
| | `"slide-up"` | Comes from below, and leaves downwards |
| | `"slide-down"` | Comes from above, and leaves upwards |
| `transition-duration` | `"fast"` `"normal"` `"slow"` | How long it takes: 150, 300 (the default) or 600 milliseconds |

- It plays when a `when`, an `if`, a `match`, a `for` or a change of the route adds or removes the element.
- An element that is leaving is no longer part of the program. It cannot be used, and its `tile.unmount` has already happened.
- Give each row of a `for` a [`key`](../runtime/rendering.md#key). Without one the rows cannot be told apart, and [W0227](../errors/style.md#w0227) warns of it.
- Closing a `modal`, `drawer` or `popover` by `open` plays no `transition`. Put it in a `when` to have it play.

## 4.5.2 `motion` {#motion}

A `motion` gives a name to a movement. The `motion` prop of a `tile` takes the name as a text.

```kumiki fragment
motion Spin = {
    keyframes: {from: {rotate: 0}, to: {rotate: 360}},
    duration:  "slow",
    easing:    "linear",
    iteration: "infinite"
}

motion Rise = {
    keyframes: {from: {opacity: 0, translate-y: 24}, to: {opacity: 1, translate-y: 0}},
    duration:  400
}

tile Loading = column(
    icon(name="refresh") {motion: "Spin"},
    text("Loading") {motion: "Rise"})
```

A `motion` is written in this form ([notation](../language/program.md#notation)).

```ebnf
motion-def ::= 'motion' identifier '=' record
```

| Field | Value | When left out |
|---|---|---|
| `keyframes` | `{from: {…}, to: {…}}`, the [state](#keyframes) at the start and at the end | It cannot be ([E0403](../errors/style.md#e0403)) |
| `duration` | `"fast"` `"normal"` `"slow"`, or a positive integer of milliseconds | `"normal"` |
| `easing` | `"linear"` `"ease"` `"ease-in"` `"ease-out"` `"ease-in-out"` | `"ease"` |
| `iteration` | a positive integer, or `"infinite"` | 1 |
| `direction` | `"normal"` `"reverse"` `"alternate"` `"alternate-reverse"` | `"normal"` |

Any other value is [E0402](../errors/style.md#e0402). The name of a `motion` that is not defined is [E0107](../errors/style.md#e0107).

### `keyframes` {#keyframes}

`from` and `to` hold these fields, each a number literal. Any other field is [E0401](../errors/style.md#e0401).

| Field | Unit | Meaning |
|---|---|---|
| `opacity` | 0 to 1 | how opaque it is |
| `translate-x`, `translate-y` | px | how far it is moved to the right, and down |
| `scale` | times | its size |
| `rotate` | degrees | how far it is turned clockwise |
