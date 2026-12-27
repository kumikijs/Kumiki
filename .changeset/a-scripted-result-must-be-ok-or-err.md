---
"@kumikijs/runtime": patch
---

A scenario whose scripted effect result is not `{outcome: "ok" | "err", value}`, such as `"outcome": "error"` or one with no `outcome`, is now refused before the app mounts, with the script's path.

Nothing checked the scripts under `effects` or `defaultEffect`, so such a script ran as the wrong result without failing. A bad or missing `outcome` reached the app as the effect's err, which an `.err` reducer took as if the provider had failed, so the scenario could pass. A misspelled key such as `vaule` ran as a script with no `value`, and a `null` entry as `defaultEffect`. `validateScenario` now names each problem by its path, such as `effects.loadSession[2].outcome must be "ok" or "err", not "error"`, alongside the document's other problems: a script with no `outcome`, a key other than `outcome` and `value`, an entry that is not an object, `effects` that is not an object, and an effect whose scripts are not a list.
