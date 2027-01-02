---
"@kumikijs/compiler": minor
"@kumikijs/runtime": minor
"@kumikijs/cli": minor
"@kumikijs/mcp": minor
"@kumikijs/vite": minor
"@kumikijs/syntax": patch
---

An effect can answer many times: with `out=Stream(T, E)`, a reducer on `name.item` takes each part of a streamed HTTP response, each message of a WebSocket, or each change another tab makes to `localStorage`.

- An `http.*` effect with `out=Stream(T, HttpError)` reads server-sent events, lines of JSON, or text and bytes as they arrive. `Decoder.Event(…)` also gives the name and the `id` of an event. An `http.get` of an event stream that is lost goes on after the last event under `retry`.
- `socket.connect` and `socket.send` are now answered by the runtime, and fail with a `SocketError` of a `code` and a `message`. A `kumiki.caps.json` that lists them is refused: remove them from it. A provider for them still wins over the built-in one, and that of `socket.connect` has to answer with a `Stream`.
- `storage.watch` is a new capability: it gives the value under a key each time another tab changes it.
- A provider has a fourth argument, a function that hands over one item, so that a host can push values into an app. `KumikiProviders` types it.
- `stream([…])` mocks such an effect in a test, and `items` scripts it in a scenario. The episode log has an episode for each item, and a replay runs them again.
- `Stream`, `ServerEvent` and `SocketError` are now names of standard types, which a program cannot declare. A `Stream` anywhere but in an `out=` is the new error E0252.
