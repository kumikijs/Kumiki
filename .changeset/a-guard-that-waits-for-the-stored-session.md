---
"@kumikijs/cli": patch
"@kumikijs/mcp": patch
---

The spec's authentication example keeps a signed-in visitor on their page after a reload, and brings one who had to sign in back to the path and the query they asked for.

Its guard ran before storage had answered and took "not known yet" for "signed out", so every reload ended on `/login`. It also reads the session on a page a server rendered, loads the page only once the session is known, and signs in once when the form is submitted twice. The routing and lifecycle specs now say what a guard on the first route can know.
