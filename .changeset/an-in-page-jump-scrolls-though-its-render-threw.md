---
"@kumikijs/runtime": patch
---

An in-page jump, or Back or Forward within one page, now scrolls even when the render that shows it throws

Such a move renders the page, then scrolls to the element its hash names or back to where that
entry was left. When the render threw, as when a `tile.mount` or `tile.unmount` reducer it fired
threw past its body, the scroll was skipped and the page stayed where it was. Now the move
scrolls first, and what threw is handed on after that, as it is from a move to another route.
A scroll that throws, where a host has replaced `scrollTo` or `scrollIntoView`, no longer drops
what else the move threw, and no longer keeps a route the move entered from rendering.
