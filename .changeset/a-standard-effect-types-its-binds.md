---
"@kumikijs/compiler": minor
---

The binds of a standard effect's `.ok` and `.err` are typed: `$r` of `log.ok($r)` is `Unit`, `$e` of `navigate.err($e)` is `{message: Text}`, and the second bind is the input the effect's `in=` declares, so `s := $r` into a `Text` slot is E0201 instead of storing `null`.

A mock of one is held to the same types, so `err("no banner")` is written `err({message: "no banner"})`. A field an `emit` of one leaves out (`toast`'s `duration`, `navigate`'s `params`, `query` and `external`, `confirm`'s `message`) reads as its default in the second bind, where it was missing.
