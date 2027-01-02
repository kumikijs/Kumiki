# 9.3 `kumiki fix` {#fix}

`kumiki fix` repairs the errors and the warnings whose repair can be decided from the program alone.

```
$ kumiki fix app.kumiki
error E0103 undef-ref at 3:29: Reference to undefined name "tods"
  fix: replace "tods" with "todos" at 3:29
```

| Command line | What it does |
|---|---|
| `kumiki fix app.kumiki` | Prints each diagnostic and its repair |
| `kumiki fix app.kumiki E0103` | The same, for one code |
| `kumiki fix app.kumiki --apply` | Writes the repairs |
| `kumiki fix app.kumiki --auto-patch add-adds-one` | Prints [the repair that makes a failed test pass](#auto-patch) |
| `kumiki fix app.kumiki --auto-patch add-adds-one --apply` | Writes it |

The exit code is 0 when the program has no error, or the named test passes, as the command ends. Otherwise it is 1. Without `--apply` nothing is written.

A repair that would add an error is not written. A warning is repaired only when its code is given, as in `kumiki fix app.kumiki W0232 --apply`.

## 9.3.1 Codes That Can Be Repaired {#codes}

| Code | Repair |
|---|---|
| E0102 E0103 E0104 E0105 E0106 E0107 E0116 E0117 E0118 E0209 E0211 E0216 | Changes the name to [the closest one](#close-name) that is defined |
| E0119 | Changes `$route` to `route` |
| E0129 | Moves the `text=` of an element such as `button` to the place where it is shown, or removes what is not shown |
| E0218 | Adds `.keys` to a `Map`, and `.to-list` to a `Set` |
| E0301 | Adds the capability to the `caps` of the `app` |
| E0714 | Changes the name of the section to the closest one |
| W0232 | Adds a branch `-> ()` for each value left out, unless they are more than 8 |
| W0236 | Adds `decode: Decoder.Json(T)` to the request, or `decode: Decoder.Bytes` when the response is a `Bytes` |

Each code is defined in [Error Codes](../errors/diagnostics.md#codes).

### The Closest Name {#close-name}

A name is close when at most 2 letters, or at most a quarter of its letters, are added, removed or changed. When two names are equally close, nothing is repaired, and both are printed.

## 9.3.2 Repair from a Failed Test {#auto-patch}

`--auto-patch` runs a [`test`](../testing/tests.md), and looks for a value in the program that makes it pass.

| How the test fails | Repair |
|---|---|
| A text, a number or a `Bool` differs, and the actual value is written in one place of the program | Changes it there to the expected value |
| A number that a `reducer` wrote differs, and the `reducer` has the form `count := count + 1`, `- 1` or `* 1` | Changes the number that is added, subtracted or multiplied |

- A test is never changed. Only what the test uses is.
- The repair is written only when the named test passes afterwards and every other test that passed still does.
- When no repair is found, the difference is printed.
