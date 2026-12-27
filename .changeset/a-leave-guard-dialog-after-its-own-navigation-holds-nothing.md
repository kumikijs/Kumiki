---
"@kumikijs/runtime": patch
---

A dialog a `route.leave` guard opens after its own navigation within the route no longer holds the move that navigation replaced, so answering it leaves the app where that navigation went.

A guard that emitted a `navigate` to the path already shown, such as a query or hash change, and then a `confirm`, landed on the new location, but the dialog still held the move the guard was fired for. Yes then entered that move's route while the URL kept the guard's location, and No put back the URL the move started from, dropping the guard's query. Now any navigation made while the guards run replaces the move whatever its path, as one to another path already did: a dialog that opens after it holds nothing, its answer runs `onYes` or `onNo`, and the app stays where the navigation went. routing.md and lifecycle.md say so.
