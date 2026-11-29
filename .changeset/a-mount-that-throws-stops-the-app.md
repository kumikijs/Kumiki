---
"@kumikijs/runtime": patch
---

A `mount` that throws once the app has started now stops it, so no timer, listener, router or request of an app with no handle keeps running

A mount throws when one of its steps does, such as an `app.start` reducer, the first route's
`route.enter`, or a `tile.mount` reducer of the first render throwing past its body. It handed back
no handle, but what it had started stayed live: `timer` reducers kept firing, the listeners of the
`app.*` events stayed on, the router kept following the location, the requests it had emitted still
answered, and the target kept the rendered page. Now the app is disposed before the throw leaves
`mount`, as disposing its last view disposes it, and mounting the shape again starts it over. What
the mount threw is still what reaches the caller; a throw while the app is disposed is reported to
the console. A `hydrate: true` mount with no `bootstrapEpisode` is now refused before anything
starts, so the router no longer follows the location after it.
