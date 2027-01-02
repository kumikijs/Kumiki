---
"@kumikijs/compiler": minor
"@kumikijs/runtime": minor
"@kumikijs/cli": minor
"@kumikijs/mcp": patch
"@kumikijs/vite": patch
---

`T.from-json(text)` reads the JSON in a text as a checked `T`, and a program can read the headers of a response: `HttpError` has `headers`, and `decode: Decoder.Response(…)` gives `.ok` an `HttpResponse(T)` of the status, the headers and the body.

- `T.from-json(text)` answers a `Result(T, Text)`, so the field errors in the body of a 422 are read into a declared type, and a body that is something else is told apart.
- The names of headers are in small letters. A name with a capital is the new warning W0241, which `kumiki fix` repairs.
- `HttpResponse` is now the name of a standard type, which a program cannot declare.
- An `HttpError` written in a program or answered by a provider may leave out `headers`.
- The `.err` of an effect that sends an HTTP request is now typed: a field that the declared error does not have is an error of `check`.
- A provider of an `http.*` capability that throws now gives an `HttpError` with the status 0, and not only a `message`.
