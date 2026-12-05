---
"@kumikijs/runtime": patch
---

A Web Component's `setSlot`, `setSlots` or `attributeSlots` write to a name the app declares no slot for is refused with a console warning naming it, instead of creating that slot without a word.

With an app that declares only `count`, `el.setSlot("conut", 5)` used to add `conut` to the live slot table, re-render and report nothing, so the slot the host meant never changed. The write is now dropped, the table is left as it was, and the console says:

```
kumiki: the app declares no slot named "conut", so the write to it was refused (its slots: count).
```

Only the app's own slot names and `route` count, so a name only `Object.prototype` has is refused too; `el.setSlot("__proto__", {…})` used to replace the live table's prototype.
