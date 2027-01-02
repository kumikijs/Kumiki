# 8.5 `episode-test` {#episode-test}

An `episode-test` runs the operations recorded in an [episode log](../runtime/episodes.md) again, and checks that the result is the same. It turns a failure that happened in production into a test.

```kumiki fragment
slot count : Int = 0

effect save
    cap         = storage.write
    in          = Int
    out         = Result(Unit, Text)
    map-request = {key: "count", value: $1}

tile AddBtn = button(text="+1")

reducer add
    on=ui.click(AddBtn)
    do= count := count + 1
        emit save(count)

test report-of-may-21 =
    episode-test
        load   = "fixtures/report-2026-05-21.jsonl"
        mocks  = {save: from-log}
        expect = {slots-equal: from-log, no-panics: true}
```

Each episode of the log runs whole, in the order of the log, from the initial values of the `slot` definitions.

## 8.5.1 Syntax {#syntax}

An `episode-test` is written in this form ([notation](../language/program.md#notation)).

```ebnf
episode-test ::= 'episode-test'
                 'load'   '=' text-literal
                 'mocks'  '=' '{' (identifier ':' policy (',' identifier ':' policy)*)? '}'
                 'expect' '=' '{' (expect-part (',' expect-part)*)? '}'

policy       ::= 'from-log' | 'ignore' | 'ok' '(' expr ')' | 'err' '(' expr ')'
expect-part  ::= 'slots-equal' ':' (record | 'from-log')
               | 'no-panics' ':' 'true'
               | 'no-errors' ':' 'true'
```

| Clause | Value |
|---|---|
| `load` | The path of the log, from the folder of the program |
| `mocks` | [The result of each effect](#mocks) |
| `expect` | [What to check](#expect) |

[`kumiki run --episode-log`](./scenarios.md#run) writes a log.

## 8.5.2 `mocks` {#mocks}

| Written as | Result of the effect |
|---|---|
| `from-log` | the result in the log |
| `ignore` | none. The `reducer` definitions that take the result do not run |
| `ok(value)`, `err(error)` | the result that is written, every time |

- An effect that is not written is the same as `ignore`.
- A name that is not an `effect` is [E0104](../errors/effects.md#e0104), and any other value is [E0712](../errors/tests.md#e0712).

## 8.5.3 `expect` {#expect}

| Key | The test passes when |
|---|---|
| `slots-equal: from-log` | every `slot` ends with the last value that the log has for it. A `slot` that the log never wrote ends with its initial value |
| `slots-equal: {name: value}` | the `slot` definitions written here end with these values |
| `no-panics: true` | no [panic](../lifecycle/errors.md#panic) happens |
| `no-errors: true` | no effect fails without a `reducer` that takes its `.err` |

- `from-log` does not compare a [`volatile`](../language/slots.md#modifiers) `slot`, which is not recorded.
- A value other than `true` for `no-panics` or `no-errors` is [E0718](../errors/tests.md#e0718).
- An `expect` that checks nothing, such as `{}`, is the warning [W0221](../errors/tests.md#w0221).

## 8.5.4 Logs That Cannot Run {#unreplayable}

The test fails, whatever `expect` has, when the log does not fit the program. Record the log again.

| `diff at` | Cause |
|---|---|
| `load` | The log holds no episode |
| `episodes` | The log names a `reducer` or a `slot` that the program no longer has |
| `episodes` | The log does not hold a result that a `reducer` needs |
| `episodes` | More than 10000 `reducer` runs follow one another |
| `mocks` | An effect with `from-log` was emitted more often than in the log, or with another value |
