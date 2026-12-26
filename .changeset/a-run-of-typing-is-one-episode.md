---
"@kumikijs/runtime": minor
"@kumikijs/cli": minor
---

Typing into a bound field logs one episode for the whole run of keystrokes, not one for each.

Each keystroke was an episode holding the whole slot twice, so typing into a field of a large `List` grew `kumiki run --episode-log` and the dev server's log fast, and a hundred keystrokes pushed every earlier episode out of the in-memory store. A write now joins the episode of the one before it when both went to the same place and nothing else was logged in between. The `bind` step of such an episode lists them in a new `writes` field, text as edits of the text before it, and replay makes each in turn, so a program edited to refuse the last of them ends where the typing would.

`onEpisode` is handed such an episode once no write can join it, which is when the next one begins, the app is disposed, or `endBindRun()` is called. `onCommit` is handed it again, under the same `id`, for each write that joins. `EpisodeLogger` gains `endBindRun()`, which a dispose calls: a logger written by hand has to have it. `kumiki dev` calls it once typing has rested for half a second and as the page is left, so `--episode-log` has the last field typed in.
