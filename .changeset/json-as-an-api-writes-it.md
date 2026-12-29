---
"@kumikijs/compiler": minor
"@kumikijs/cli": minor
"@kumikijs/mcp": patch
---

`Decoder.Json(T)` reads the JSON an API writes, `null` and a missing field as `None`, a string as an enum's variant, and a union by the key its type names with `tag="type"`, and `Json(v)` sends the same forms.

`Json(v)` used to send the runtime's own form of a variant (`{"_tag": "None"}`, `{"_tag": "Admin"}`); it now sends `null`, the bare value of a `Some`, and `"Admin"`. A server that was written to read `_tag` objects for these has to read the new forms. A union that carries payloads and names no tag key keeps its `_tag`. `Decoder.Json(T)` still reads the `_tag` forms, so what an app has in storage reads as before.

The type a value has decides its form, so `check` reports a body that writes a variant two types give different JSON, such as `None` beside a `type Level = None | Rough`, as the new error `E0250`.
