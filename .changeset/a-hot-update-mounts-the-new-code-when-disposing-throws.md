---
"@kumikijs/cli": patch
---

A hot update in `kumiki dev` now mounts the new code even when disposing the running app throws, instead of leaving the page blank until the next save.

The dev client disposed the running app and mounted the new code in one `try`,
so a throw from disposing, such as an episode logger hook that throws as
disposing commits a cancelled effect's episode, skipped the mount, although
disposing had already unmounted the app. The new code is now mounted whatever
disposing threw, and the error overlay shows what each step threw, under the
step that threw it:

```
disposing the old app threw: log refused the cancelled save
```

That overlay stays up until it is dismissed or a later update mounts: the
episodes the new code commits do not close it. It shows where each throw came
from, for each error an `AggregateError` holds: a panic's location, the stack
and each cause. Each throw is also logged to the console.
