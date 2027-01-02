# 5.3 `form` {#form}

A `form` submits the input elements in it together. The submit arrives at [`ui.submit`](../stdlib/events.md) of the `tile` that wraps the `form`.

```kumiki
slot email    : Text          = ""
slot password : Text volatile = ""
slot pending  : Bool          = false
slot failed   : Bool          = false

effect login
    cap         = http.post
    in          = {email: Text, password: Text}
    out         = Result(Unit, HttpError)
    map-request = {url: "/api/login", body: Json($1), decode: Decoder.None}

tile LoginForm = form(
    label(text="Email", for="email"),
    input(bind=email, type="email", required=true) {id: "email"},
    label(text="Password", for="password"),
    input(bind=password, type="password", required=true) {id: "password"},
    when(failed, text("Could not sign in")),
    button(text="Sign in", type="submit", loading=pending))

reducer submit
    on=ui.submit(LoginForm)
    do= pending := true
        failed  := false
        emit login({email: email, password: password})

reducer logged-in
    on=login.ok(_, _)
    do= pending := false
        emit navigate({path: "/"})

reducer login-failed
    on=login.err(_, _)
    do= pending := false
        failed  := true

tile Home  = page(heading("Home"))
tile Login = page(LoginForm)

app LoginApp
    caps   = [http.post, nav.push]
    routes = {"/" -> Home, "/login" -> Login}
    init   = []
```

| Props | Type | Meaning |
|---|---|---|
| `auto-complete` | `Text` | `"off"` keeps the browser from filling in the fields |
| `novalidate` | `Bool` | `true` turns off the checks the browser makes [at the submit](#submit) |

## 5.3.1 Submitting {#submit}

These submit a form.

- Pressing a `button` with `type="submit"`, or one without a `type`.
- Pressing Enter in a field of one line.

The checks below are made in this order, and the `reducer` on `ui.submit` runs when all of them pass.

| Order | Check | When it fails |
|---|---|---|
| 1 | The browser checks `required`, `type`, `min`, `max`, `step` and `pattern` | The browser shows a message |
| 2 | Each `slot` with a `bind` in the form meets the [conditions](../language/types.md#refinement) of its type | Each [`error`](./validation.md#error) in the form shows its reason, and the focus moves to the first field that fails |

- The second check is made on what the fields show. A refused value that is still in a field holds the form back.
- The target of `ui.submit` is the name of the `tile` that wraps the `form`.
- These checks serve the user. Check the values on the server too.
- A second submit runs the `reducer` again. To send nothing while the first request is running, give the `effect` [`policy=skip-while-running`](../language/effects.md#policy). [`name.running`](../language/effects.md#running) tells the button whether to wait.

## 5.3.2 `required` {#required}

A form is not submitted while an element with `required=true` is empty.

| Element | Empty when |
|---|---|
| `input`, `textarea` | it has no text, or no file with `type="file"` |
| `check`, `switch` | it is off |
| `radio` | none of its [group](./controls.md#radio) is chosen. Without a `group` and a `bind` it is never checked ([W0226](../errors/forms.md#w0226)) |
| `select` | it shows its `placeholder` or is blank |

On any other element it gets [W0222](../errors/tiles.md#w0222).

## 5.3.3 Clearing After the Submit {#clear}

Assigning the initial value to a `slot` puts its field back to the initial value as well. The initial value can be assigned even when it breaks the conditions of the type.

```kumiki fragment
type Member = {name: Text where nonempty, email: Text where email}

slot members : List(Member) = []
slot draft   : Member       = {name: "", email: ""}

tile MemberForm = form(
    input(bind=draft.name, aria-label="Name"),
    error(field=draft.name),
    input(bind=draft.email, aria-label="Email"),
    error(field=draft.email),
    button(text="Add", type="submit"))

reducer add
    on=ui.submit(MemberForm)
    do= members := members.push(draft)
        draft   := {name: "", email: ""}
```

A value that breaks the conditions cannot be assigned to a place that did not start with it. No `Member` with an empty `name` can be added to `members` above.
