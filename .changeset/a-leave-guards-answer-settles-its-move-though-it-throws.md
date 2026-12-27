---
"@kumikijs/runtime": patch
---

A leave guard's dialog now completes or puts back the move it held even when the reducer its answer runs throws past its body

Answering a leave guard's `confirm` ran `onYes` or `onNo` and then settled the move. When that
reducer threw past its body, such as in the dispatch of what it emitted or as a host's episode
logger recorded it, the move was never settled: the dialog closed, the URL already named the new
route, and the page still showed the old one. Now Yes still enters the new route and No still
puts the URL back, and what threw is handed on after that, out of the button's listener.
