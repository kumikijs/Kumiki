---
"@kumikijs/cli": minor
---

An `.http.json` that is not an HTTP fixture is refused with every problem in it, and a request no fixture answers names the file its response goes in.

A response written where a response does not read it — its body at the top level, or under `body` — used to be served as an empty `200`, and the run stayed green. `kumiki smoke` and `kumiki run` now report such a file before the run starts: a document that is not an object, a key that is not `METHOD /path`, an empty list, an unknown key, a `status` outside 200–599, a `text` or `headers` of the wrong type. A file that was read leniently before can fail now; the message says what to change. The fixture file is specified in the testing spec.
