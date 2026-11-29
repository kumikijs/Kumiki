---
"@kumikijs/runtime": patch
---

An episode logger that throws as it records a request's `effect-end` no longer leaves that request's episode open, which held back every later episode an `onEpisode` hook was due

The throw is reported as before, and the request's `.ok` / `.err` reducers still
do not run. The request is released once the throw has been reported, so its
`panic` step comes first: the episode that claimed it records an `effect-cancel`
for the effect and settles, and once nothing else holds it, it commits, so
`onEpisode` goes on handing over the episodes begun after it, in order. This
holds whether a host's logger threw before the built-in one recorded the step,
the clock a host gave the built-in logger threw as it stamped it, or a host's
logger threw after the built-in one had recorded it; in that last case the
episode keeps its `effect-end` and settles with no `effect-cancel`. A throw as
that episode commits, from `onCommit` or `onEpisode`, is reported as well, with
no episode.

A host with its own `EpisodeLogger` now also has `cancelPendingEffect` called
for a request whose `recordEffectEnd` threw. When that `effect-end` was recorded
before the throw, it closes the scope `recordEffectEnd` handed back instead of
recording an `effect-cancel`.
