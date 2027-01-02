# 8.6 `kumiki test` {#runner}

`kumiki test` runs the `test` definitions of a program.

```sh
kumiki test app.kumiki
```

| Command line | Runs |
|---|---|
| `kumiki test app.kumiki` | every test |
| `kumiki test app.kumiki add-adds-one` | the test of that name |
| `kumiki test app.kumiki 'add-*'` | the tests whose name starts with `add-` |

| Option | Meaning |
|---|---|
| `--watch` | Run again each time the program is saved |
| `--coverage` | Show [the definitions that no test uses](#coverage) |

## 8.6.1 Output {#output}

One line is printed for each test.

```
PASS  add-adds-one (1ms)
PASS  toggle-twice-changes-nothing (100 cases, 9ms)
FAIL  counter-shows-the-count (1ms)
  expected: column(heading("Count: 5"), button("+1"))
  actual:   column(heading("Count: 0"), button("+1"))
  diff at:  column[0].text  "Count: 5" -> "Count: 0"

2/3 passed
```

| Line | Meaning |
|---|---|
| `expected` | What the test expects |
| `actual` | The actual result |
| `diff at` | The first place that differs, and the two values there |
| `error` | The reason why the test itself could not run |

Values are written as JSON, a `Bytes` as Base64, and a `Float` without a JSON form as `NaN`, `Infinity` or `-Infinity`.

| Situation | Output | Exit code |
|---|---|---|
| every test passed | as above | 0 |
| a test failed | as above | 1 |
| the program has no `test` | `no tests found` | 0 |
| no name matches | `no tests match "…"` | 1 |
| the program has an error | the same [diagnostics](../errors/diagnostics.md) as `kumiki check` | 1 |

A warning about the program is printed to the standard error output, and does not change the exit code.

[`kumiki fix --auto-patch`](../ai-edit/fix.md#auto-patch) proposes a change of the program that makes a failed test pass.

## 8.6.2 Coverage {#coverage}

`--coverage` counts, of the `reducer`, `effect` and `tile` definitions of the program, those that a test uses.

```
coverage
  reducers  2/3  (uncovered: remove)
  effects   1/1
  tiles     1/4  (uncovered: AddForm, Row, Home)
```

| Definition | Counted when |
|---|---|
| `reducer` | a `reducer-test` names it, `run-reducer` runs it, or a mock gives the result that it takes |
| `effect` | a mock gives its result, or a counted `reducer` emits it |
| `tile` | a `tile-test` names it |
