---
"@kumikijs/cli": minor
"@kumikijs/mcp": minor
---

An edit is refused only for the errors it adds, and `kumiki patch apply` (and the new MCP tool `kumiki_patch_apply`) validates its ops once, after the last, so a slot's type and the reducer that writes it can change together.

A program with two errors can be repaired one definition at a time: the edit is written, and its answer lists the errors that were already there. A refusal gives each error its code, position and definition, and a refused bundle names the ops at fault. `patchApplyFile` now returns `{ edits, remaining }` instead of a list of op ids, an edit report has `remaining`, and `patchRevert` returns `{ reverted, opId, remaining }` instead of the op id alone. `kumiki patch revert` takes several op ids, and `patchRevertAll` undoes them as one write, so a bundle whose ops need each other can be undone. An op of a bundle that would make a call the program already had read something else is refused, as it is on its own.
