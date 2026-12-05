---
"@kumikijs/runtime": patch
---

A scenario's `{focus}` and `{blur}` on a `check`, `radio`, `switch` or `details` now reach the element inside it that takes focus, as in a browser, so an `onFocus` or `onBlur` on the tile no longer runs in a scenario when it never runs in the page.

The scenario tier dispatched both events on the element the selector matched: the `<label>` a check, radio or switch renders, or the `<details>`. The runtime attaches a tile's `focus` / `blur` listener there, so the handler ran, and a scenario read as proof that W0213's warning was wrong. In a browser, focusing the `<label>` focuses its `<input>`, and neither event bubbles back. Now the scenario tier dispatches on the control a `<label>` labels and on a `<details>`'s `<summary>` (docs/spec/testing.md, Scenario Execution).
