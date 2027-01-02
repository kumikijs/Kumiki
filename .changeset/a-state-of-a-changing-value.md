---
"@kumikijs/runtime": patch
---

A `hover: {…}` or another state's block whose value changes no longer adds a CSS rule to the page for each value there has been.

The rules of a state read their values from custom properties on the element, as those of a value for each breakpoint do, so tiles whose blocks write the same properties share one set of rules, and a new value only changes its element.
