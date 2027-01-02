---
"@kumikijs/runtime": minor
"@kumikijs/compiler": patch
---

`renderToString` runs the `route.enter` of the page it renders and waits for what it loads, and takes the `origin` that a request to a relative URL goes to.

- The page that hydrates the render does not run those reducers again. A reducer that changes a `volatile` slot is left to the browser.
- An effect on `storage.*`, `session.*`, `indexed.*` or a capability of the host, without an implementation in `providers`, is now left to the browser like the others that need one, where it failed on the server before.
- The snapshot has the new field `entered`, and its `kumiki` is `2`. A page built by `kumiki build` passes it on as `enteredEpisodes` of `globalThis.__kumikiMount`.
- `onEpisode` is called once for each episode, where it was called once for the render.
- `check` also reports W0231 for what `route.enter` sends to the page, and for an effect on any capability but `http.*`.
