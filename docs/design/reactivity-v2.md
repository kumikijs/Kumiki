# Reactivity — what a state change redraws

> Status: **implemented**, except the derived signals of [§6](#derived-signals). [Runtime Spec](../spec/runtime.md) has the contract; this page has the decisions behind it.

## 1. The problem

The first runtime rebuilt the whole page on every state change. It built a new tile tree, turned all of it into new elements, and swapped the root with one `replaceChild`.

- The cost of an update followed the size of the app, not the size of the change.
- Whatever the browser kept on an element was lost: the open list of a `<select>`, the playback position of a `<video>`, the caret of a `contenteditable`. Focus and scroll were saved and put back; the rest cannot be read, so it cannot be restored.

`packages/benchmarks/reactivity/reactivity-cost.mjs` changes one slot that one text node shows, and counts the elements the update creates:

| Tiles | Rebuilding the page | Now |
|---:|---:|---:|
| 10 | 13 | 0 |
| 50 | 53 | 0 |
| 200 | 203 | 0 |
| 500 | 503 | 0 |

## 2. Decision 1 — granularity

| Option | What it does | Finest update | What an author learns |
|---|---|---|---|
| (a) tile diff | compares the old tile tree with the new one, and touches the tiles that differ | a tile | nothing |
| (b) signal graph | subscribes each attribute to the slots it reads | an attribute | signals, dependencies, batching |
| (c) both | (a) everywhere, and (b) where the author asks for it | an attribute, on request | nothing, until they ask |

**Decision: (c).** With (b) as the default, every program would carry a model of subscriptions, and an LLM would have to reason about it to write a counter. (a) leaves the language as it is: a tile is still a function of the slots.

## 3. Decision 2 — the identity of a tile

A diff has to know which old tile a new one is. Position is not enough: an insert at the head of a list shifts every row, and each row would take over the element of its neighbor.

**Decision: the compiler writes the identity into the tree.** `TileNode` has an optional `key`. An author gives it with `{key: …}`, and a tile that a `for` draws gets one without it. Where a tree has no keys, the runtime falls back to position and kind.

The alternative was to derive the identity in the runtime alone. It needs no change of the contract between the compiler and the runtime, and it fails on exactly the lists that need it.

## 4. Decision 3 — what an episode records

**Decision: one `signal-update` step for each render, with the tiles and binds it touched in `binds-updated`.** A log then reads as "slot `filter` changed, so tiles `List` and `Count` were drawn again", and a tile missing from the list is a bug that can be seen. A step for each patched node was rejected, since it makes the log longer without saying more.

## 5. Decision 4 — the state a browser keeps

The diff leaves the element of an unchanged tile alone, so its state stays on it. That leaves the tile that did change, such as a `<select>` with new options.

**Decision: patch the element where it is.** Each kind of tile can have a patcher, which writes the differing attributes to the mounted element. A kind without one is rebuilt. Event handlers are read from a slot of the element, so a new closure needs no new listener.

Saving and restoring the focus remains for the elements that have to be made again.

## 6. Reserved: derived signals {#derived-signals}

The (b) half of Decision 1: an API that binds one attribute or one text node to an expression over slots. It will be specified when an app needs updates finer than a tile.
