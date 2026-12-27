---
"@kumikijs/compiler": minor
"@kumikijs/runtime": minor
---

A built app of one page that reads `route`, or has a `route.*` reducer, gets the path, query and hash it is opened at, on load and after Back. `kumiki build` left the router out of it, so `route.query` was always empty.

Such an app is matched as the route at `/` at every path: `route.pattern` is `"/"`, not `"/404"`, and `route.enter("/")` fires wherever it opens. A built app that declares `"/404"` with a tile of its own shows that tile where no route matches, which it did not either.

It leaves the scroll position of the page it is on to the browser, since it makes no move of its own.
