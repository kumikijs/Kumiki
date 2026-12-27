---
"@kumikijs/runtime": patch
---

A Web Component's `setSlot` / `setSlots` write made before the element is put in the page is now held and made when it connects, instead of being dropped without a word.

A host that sets up an element before inserting it used to lose the write: `el.setSlot("count", 5)` on a fresh element, then `document.body.append(el)`, mounted the app at `count = 0`, while an `attributeSlots` attribute set at the same moment was applied. The write is now checked as it is made, so `setSlot` answers `true` or `false` then, as it does on a connected element, and a write it takes is made once the app has mounted, after the element's attributes, in the order the writes were made. With a `createApp` factory, the element builds its app at the first write, taken or refused, and mounts that app. A write the host makes while the element connects wins over the held writes to its slot, and a throw while connecting, from an attribute's `parse` or from the mount itself, loses no held write.
