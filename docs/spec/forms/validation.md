# 5.4 Validation {#validation}

Where a condition on the input is written depends on what it looks at.

| Condition | Where to write it | Example |
|---|---|---|
| on one value | the [refined type](../language/types.md#refinement) of the `slot` | `slot age : Int where between(0, 120) = 0` |
| needed only at the submit | the [props of the input element](./form.md#submit) | `input(bind=name, required=true)` |
| across several values | a `fn`, used by the `tile` and the `reducer` | [repeating a password](#cross-field) |

## 5.4.1 `error` {#error}

An `error` is an element that shows why the value of the place in `field` breaks its conditions. It shows nothing while the value meets them.

```kumiki fragment
slot form-data : {email: Text where email, age: Int where between(0, 120)} = {email: "", age: 0}

tile Profile = form(
    input(bind=form-data.email, type="email", aria-label="Email"),
    error(field=form-data.email),
    input(bind=form-data.age, type="number", aria-label="Age"),
    error(field=form-data.age),
    button(text="Save", type="submit")) {novalidate: true}
```

- `field` is a place written as for [`bind`](./binding.md#targets). Any other expression is [E0230](../errors/forms.md#e0230).
- For a place such as a record, the reason of the first field on the page that has one shows.
- The value that counts is the one the field shows, or the value of the `slot` when there is no field.
- Several conditions are checked in the order they are written, and the reason of the first that fails shows.

The reason waits until the user has finished with the field that shows the value.

| The user has finished with a field | Shows |
|---|---|
| when they have typed or chosen something in it and left it | its reason |
| when they have submitted the `form` it is in, even if the [submit is held back](./form.md#submit) | the reasons of every field in the `form` |

- Once it has shown, a reason follows what is entered.
- When a `reducer` puts the initial value back, the reason waits again.
- The reason of a place inside the value of one field waits for that field.
- The reason shows at once when neither an input element nor a `form` is there to wait for.
- `when="always"` shows the reason without waiting. What is left out is `when="visited"`.

```kumiki fragment
slot nick : Text where len-gt(3) = "ab"

tile Nick = column(input(bind=nick, aria-label="Nickname"), error(field=nick, when="always"))
```

## 5.4.2 Messages {#messages}

`error` shows these texts. The same key in `errors` of the `theme` replaces one.

| Key | Condition | Default text |
|---|---|---|
| `email` | `email` | Invalid email format |
| `url` | `url` | Invalid URL |
| `uuid` | `uuid` | Invalid identifier |
| `nonempty` | `nonempty` | Required |
| `len-eq` | `len-eq(N)` | Must be exactly N characters |
| `len-lt` | `len-lt(N)` | Must be less than N characters |
| `len-gt` | `len-gt(N)` | Must be more than N characters |
| `between` | `between(A, B)` | Must be between A and B |
| `positive` | `positive` | Must be positive |
| `negative` | `negative` | Must be negative |
| `regex` | `regex(P)` | Does not match pattern |
| `one-of` | `one-of(…)` | Must be one of: … |
| `int` | reads as an `Int` | Must be a whole number |
| `float` | reads as a `Float` | Must be a number |
| `time` | reads as a `Time` | Must be a date |

```kumiki fragment
theme Plain = {
    errors: {
        email:    "Enter an email address",
        nonempty: "Enter something here",
        int:      "Enter a whole number"
    }
}
```

A text in `errors` cannot have values such as `N` put into it.

## 5.4.3 Conditions Across Values {#cross-field}

Define the condition as a `fn`, and use it both for what shows and for the submit.

```kumiki fragment
slot pw       : Text volatile = ""
slot pw-again : Text volatile = ""

fn matching(first: Text, second: Text) -> Bool = first == second

effect sign-up
    cap         = http.post
    in          = {password: Text}
    out         = Result(Unit, HttpError)
    map-request = {url: "/api/sign-up", body: Json($1), decode: Decoder.None}

tile SignUpForm = form(
    input(bind=pw, type="password", required=true, aria-label="Password"),
    input(bind=pw-again, type="password", required=true, aria-label="Password again"),
    when(pw-again != "" && not matching(pw, pw-again), text("The passwords do not match")),
    button(text="Sign up", type="submit"))

reducer submit
    on=ui.submit(SignUpForm)
    do= if matching(pw, pw-again) then emit sign-up({password: pw}) else ()

reducer signed-up on=sign-up.ok(_, _)  do= emit toast({kind: "success", text: "Signed up"})
reducer refused   on=sign-up.err(_, _) do= emit toast({kind: "error", text: "Could not sign up"})
```
