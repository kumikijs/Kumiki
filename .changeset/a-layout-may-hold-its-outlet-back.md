---
"@kumikijs/compiler": patch
"@kumikijs/runtime": patch
---

A layout that shows its `route-outlet()` only when someone is signed in passes `kumiki smoke` and the scenarios.

Each render without the outlet wrote an error to the console, which both count as a failure. That the child is not shown is told once now, as an information. The body of the child does not run while its outlet does not show, so it may read what the branch around the outlet has checked, and W0238 knows of that check.
