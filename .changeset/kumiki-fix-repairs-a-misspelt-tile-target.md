---
"@kumikijs/compiler": patch
"@kumikijs/cli": patch
---

`kumiki fix` repairs a misspelt route, sub-route, `error-boundary` or tile-test target, and `check` reports each of those E0105s at the misspelt name.

`kumiki fix` took the first name an E0105 message quotes as the misspelt tile. A route's message quotes its path first, and an `error-boundary`'s or a sub-route's the tile that declares it, so the planner looked for a tile close to `/about`, `Settings` or `Guarded` instead of the target:

```
before: error E0105 undef-tile at 4:1: Route "/about" targets undefined tile "Abuot"
          fix: replace "/about" with "About" at 4:1
after:  error E0105 undef-tile at 6:40: Route "/about" targets undefined tile "Abuot"
          fix: replace "Abuot" with "About" at 6:40
```

An `error-boundary` or sub-route target was never repaired, and an `error-boundary` declared by a tile named like a variant tag was declined as a tag written where a tile goes. A target that is itself a tag is still left alone, with the skip reason `e0105-variant-tag-is-a-value`, now for a route, a sub-route and an `error-boundary` as well as a tile-test and a test event. The route, sub-route and tile-test diagnostics were reported at the app, the declaring tile or the test, so a repair planned for a target on a line of its own wrote nothing: `kumiki fix` listed it, and `--apply` found no patch. They are now reported at the target, as the `error-boundary` one already was. The messages are unchanged.
