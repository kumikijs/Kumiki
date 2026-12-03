---
"@kumikijs/runtime": patch
---

A move no longer scrolls after a `navigate` emitted during it has moved the page on, so the page stays where that later move put it

A `route.enter` reducer, or a `tile.mount` or `tile.unmount` reducer the
move's render fires, can emit `navigate` or `navigate-replace`, or
`navigate-back` under the memory router, which is made at once and scrolls as
its own move does. Before, the move it was made from scrolled again
afterwards: an in-page jump to `#old` whose render jumped on to `#new`
scrolled `#new` and then `#old` into view, Back to a hash restored where that
hash was left, and a move into a route went to the top of the page. Now only
the later move scrolls. What the overtaken move threw is still handed on.

A navigation a leave guard holds has not moved the app, so the move it was
made from still scrolls, and now to where it would have without it. Before,
Back into a route whose `route.enter` emitted one went to the top, a
`navigate` into a route whose `route.enter` went back under the memory router
returned to where that route was last left, and Back to a hash whose render
emitted one returned to wherever the window happened to be. A held move's page
is now left when its Yes is answered, so a return to that page comes back to
where the window was then.
