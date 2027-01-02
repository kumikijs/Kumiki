---
"@kumikijs/compiler": minor
"@kumikijs/runtime": minor
---

A server render leaves a request whose answer a reducer puts in a `volatile` slot to the page, which no longer loses what it loaded.

- The page is not sent what such a slot holds. So the answer was shown in the served HTML, went away as the page hydrated, and was not asked for again.
- A request whose failure alone changes a `volatile` slot is sent by the server, and by the page again where it fails.
- An effect left to the page that was emitted with a `Decoder.Json(T)`, a `Decoder.Response(…)` or a `Decoder.Event(…)` reads by it there: JSON has no text for one, so the page read the value with no check, or failed.
- The warning W0231 covers the input of such a request too, as it is sent to the page.
