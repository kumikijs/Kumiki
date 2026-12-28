---
"@kumikijs/cli": patch
"@kumikijs/mcp": patch
---

The spec's authentication example keeps a signed-in visitor on their page after a reload, and brings one who had to sign in back to the path and the query they asked for.

Its guard ran before storage had answered and took "not known yet" for "signed out", so every reload ended on `/login`. The routing and lifecycle specs now say what a guard on the first route can know.
