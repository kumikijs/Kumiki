---
"@kumikijs/runtime": patch
---

A write through `.get` on a program's own union that names `Ok` or `Some` now writes nothing while the union holds any other variant, instead of replacing the slot with the written value.

A union that names a variant `Ok` or `Some` has `.get`, which reads that
variant by its tag, so a write through it passes `check`. At run time the
write edited the payload of an `Ok` or a `Some`, skipped a `None` or an
`Err`, and fell through on any other variant:

```kumiki
type Job = Ok(Int) | Pending | Failed(Text)
slot job : Job = Pending
reducer finish on=ui.click(Finish) do= job.get := 5
```

From `job = Pending`, a click left `job` holding the bare `5`, which no
variant of `Job` is. Where the `Ok` carries a record, a field write such as
`job.get.done := 1` added a `done` key to the `Pending` instead. The read
`job.get` handed back the `Pending` itself as the payload.

Every variant but the `Ok` or the `Some` is now a gap for `.get`, as a `None`
and an `Err` are (language.md): the write leaves the value as it is and the
rest of the reducer commits, a `bind=` writes nothing through it, and
replaying a recorded bind write onto one is a panic. The read panics on such a
variant with `get called on Pending: only a Some or an Ok holds a value to
get`, as it does on a `None`, so a control bound through `.get` is reached
through the `Ok` arm of a `match` (stdlib.md).
