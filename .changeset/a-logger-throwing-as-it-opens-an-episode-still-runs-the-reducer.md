---
"@kumikijs/runtime": patch
---

A click, timer tick or lifecycle event still runs its reducer when the host's episode logger throws as it opens the episode for it, and the logger's episode log keeps working afterwards.

`applyReducer` called the logger's `beginTrigger` before the `try` that runs the reducer and closes the episode. A logger that threw there skipped the reducer. One that threw after it had opened the episode, such as a wrapper around `createEpisodeLogger()` that forwards each step to a sink, also left that episode open for good: every later reducer ran inside it, it never committed, and with `onEpisode` nothing was handed over again.

Now the throw is handed on like one from the logger recording the reducer or closing its episode, ahead of the reducer's other throws and after the reducer has run: out of the click, or to an `app.error` reducer's own failure report. An episode the logger opened before it threw is closed when the reducer's run ends, so the next trigger opens and commits its own.
