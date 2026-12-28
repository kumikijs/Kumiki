---
"@kumikijs/compiler": minor
"@kumikijs/runtime": minor
"@kumikijs/cli": minor
---

The episode log writes `"[volatile]"` in place of a text a `volatile` slot holds, and of what is typed into a password field or a field of such a slot, wherever an effect, an event or an answer carries it.

An ordinary sign-in form left the password in the log three times: in the payload of the reducer that kept it and in the input of the request. A replay runs on the marker, and a `from-log` mock lets it stand for any text. A `reducer` step whose writes a refinement refused says `refused: true`, which a replay goes by where it has no text to judge. `EpisodeLogger` has a `recordDeferred` method, and its `recordReducer` and `recordPanic` take what the reducer found in volatile slots.
