# 10.1 Updating the Page {#rendering}

The page always shows what the `tile` definitions say for the current values of the `slot` definitions. A program never changes the page itself. It assigns to a `slot`, and the page follows.

```kumiki
type Task = {id: Int, title: Text}

slot tasks : List(Task) = [{id: 1, title: "Buy milk"}, {id: 2, title: "Call Ken"}]

tile ReverseBtn = button(text="Reverse")

reducer reverse
    on=ui.click(ReverseBtn)
    do= tasks := tasks.reverse

tile Home = page(
    ReverseBtn,
    column(for task in tasks
        input(aria-label=task.title, placeholder=task.title) {key: task.id}))

app Tasks
    caps   = []
    routes = {"/" -> Home}
    init   = []
```

A click on the `button` moves the two fields. Whatever the user typed in a field moves with it.

## 10.1.1 When the Page Is Updated {#when}

| Cause | Update |
|---|---|
| A `reducer` [commits its changes](../language/reducers.md#commit) | Once, whatever the number of `slot` definitions it wrote |
| The user changes a control with a [`bind`](../forms/binding.md) | Once for each change |
| The app [moves to another page](../routing/navigation.md) | Once |

When a `reducer` on [`tile.mount` or `tile.unmount`](../lifecycle/events.md#tile) changes a `slot` as the page is updated, the page is updated again after that.

The effects that a `reducer` emits start after its changes are committed, in the order they were emitted.

## 10.1.2 What Is Kept {#update}

An update changes only the elements that differ. An element of the same kind at the same place stays the element it was, and keeps what the browser holds for it.

| What is kept | Example |
|---|---|
| The focus, the caret and the selection | typing goes on while the page changes around the field |
| Text that is being composed by an input method | a conversion is not cut off |
| Text in a control without a `bind` | a search field that only a `form` reads |
| What the user opened | the list of a `select` |
| The scroll position inside the element | a long list in a `scroll` |
| Playback | a `video` |

An element is built anew, and loses these, in the following cases.

- Another kind of element takes its place, as when `if` shows an `input` instead of a `text`.
- A control takes the place of another control that stands for something else, such as a field with another `bind`.
- The [theme](../style/theme.md#switching) changes. Every element of the page is built anew. The focus and the caret are put back.

A tile that [`when`](../language/tiles.md#control) shows or hides does not affect the tiles beside it.

## 10.1.3 `key` {#key}

`key` says which row is which when a list changes. An element goes where its `key` goes.

| How the row is written | How it is told apart |
|---|---|
| `{key: value}` | by the value |
| no `key`, and the elements of the list are `Text`, numbers, `Bool` or variants without a value | by the element |
| no `key`, and the elements of the list are records, collections or variants with a value | by the position |

- Write a `key` on the rows of a list of records when the rows can move, or when a row before the last can be added or removed. Without it, what the user typed in a row stays at the position while the record moves on.
- Use a value that stays the same as the record changes, such as its id. With a position or an edited text as the `key`, the row is taken for another one.
- A `key` is unique among its siblings. When two siblings have the same `key`, the update is reported as a [panic](../lifecycle/errors.md#panic), and the whole page is built anew.
- Rows that are told apart by the position and have a [`transition`](../style/motion.md#transition) are the warning [W0227](../errors/style.md#w0227), because the last row plays it whichever row was removed.

## 10.1.4 Focus {#focus}

- When the focused control is moved or built anew, the focus and the caret go back to the same control.
- When the focused control goes away, the focus goes to the page's `<body>`, not to the control that took its place.
- When a control with [`auto-focus`](../forms/controls.md#auto-focus) appears, it takes the focus.
