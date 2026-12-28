---
"@kumikijs/runtime": minor
---

The episode log writes `"[volatile]"` in place of a text a `volatile` slot holds, and of what is typed into a password field, wherever an effect, an event or an answer carries it.

An ordinary sign-in form left the password in the log three times: in the payload of the reducer that kept it and in the input of the request. A replay runs on the marker, and a `from-log` mock lets it stand for any text. `EpisodeLogger` has a `recordDeferred` method, and its `recordReducer` takes what the reducer found in volatile slots.
