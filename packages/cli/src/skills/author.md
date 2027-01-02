---
name: author
description: Write or change a Kumiki program: the 7 layers, a whole program to copy the syntax from, which spec page answers what, the check / build / smoke loop that proves it runs, and the idioms that trip people up. Read before writing or editing a .kumiki file.
---

# Authoring Kumiki

Kumiki is a declarative front-end app language. A program is a set of independent definitions across
**7 layers**, plus an optional theme. Definitions refer to each other by name; there are no imports.

## The 7 layers

| layer | role | example |
|---|---|---|
| `type` | domain types: nominal, union, record, refinement | `type Filter = All \| Active \| Done` |
| `slot` | mutable state | `slot count : Int = 0` |
| `effect` | side effects (http, storage, …), with a capability and a policy | `effect save cap=storage.write …` |
| `reducer` | `on=<event>` → `do=<state update>` | `reducer inc on=ui.click(Btn) do= count := count + 1` |
| `tile` | UI | `tile App = column(heading("Hi"), Btn)` |
| `fn` | pure helpers — a `fn` never reads a slot | `fn double(n: Int) -> Int = n * 2` |
| `app` | the root: capabilities, routes, startup effects, theme | below |

## A whole program

Every layer but `fn`, in the shapes most programs use. Copy the syntax from here rather than from
another language. `text` and `heading` show their first argument, a container (`column`, `row`,
`form`) shows its arguments as children, and every other builtin takes named arguments
(`button(text="Add")`, `input(bind=draft)`). An event reaches a reducer through the tile it names
(`ui.click(Check)`), and an effect answers through its `.ok` / `.err` reducers. A `row` stays in one
line unless it has `wrap: true`; give it that where its children may not fit the width of a phone.

```kumiki
# A comment runs from `#` to the end of its line. Conditions combine with `&&`, `||` and `not`.
type TodoId = nominal Text
type Todo   = {id: TodoId, title: Text, done: Bool}
type Load   = Loading | Ready | Unreadable(Text)

slot todos : Map(TodoId, Todo) = {}
slot draft : Text              = ""
slot load  : Load              = Loading

effect loadTodos cap=storage.read
                 in=Unit
                 out=Result(Option(Map(TodoId, Todo)), Text)
                 map-request={key: "todos", decode: Decoder.Json(Map(TodoId, Todo))}
effect saveTodos cap=storage.write
                 in=Map(TodoId, Todo)
                 out=Result(Unit, Text)
                 policy=debounce(300ms)
                 map-request={key: "todos", value: $1}

# A save replaces everything stored, so nothing that saves is shown before the load succeeds.
reducer loaded on=loadTodos.ok($saved, _) do= todos := $saved.get-or({})
                                              load  := Ready
reducer unread on=loadTodos.err($why, _)  do= load := Unreadable($why)
reducer reset  on=ui.click(ResetBtn)      do= load := Ready
reducer add    on=ui.submit(AddForm)      do= if not draft.trim.is-empty then {
                                                let id = TodoId.fresh()
                                                todos[id] := {id, title=draft.trim, done=false}
                                                draft := ""
                                                emit saveTodos(todos) }
reducer toggle on=ui.click(Check)         do= todos[$el.todoId].done := not todos[$el.todoId].done
                                              emit saveTodos(todos)

tile Check in=TodoId = check(value=todos[$1].done, aria-label=todos[$1].title) {todoId: $1}
tile AddForm  = form(row(input(bind=draft, placeholder="New todo", aria-label="New todo"),
                         button(text="Add", type="submit")))
tile TodoList = column(for id in todos.keys
                         row(Check(id), text(todos[id].title)) {key: id.show})
tile ResetBtn = button(text="Start with an empty list")
tile App      = column(
                  heading("Todos"),
                  match load with
                    | Loading         -> spinner()
                    | Ready           -> column(AddForm, TodoList)
                    | Unreadable(why) -> column(text(why) {color: "danger"}, ResetBtn))

app Todos
    caps   = [storage.read, storage.write]
    routes = {"/" -> App}
    init   = [loadTodos()]
```

A value goes into a URL through `params`, which encodes it, not joined on with `+`:
`link(to="/todos/{id}", params={"id": id.show}, text="Open")`, and the same `{id}` and `params` in a
`navigate`'s `path` and an HTTP request's `url`.

A path no route matches shows a built-in "Not found" page; `"/404" -> NotFound` in `routes` puts a
tile of the app's own there.

## One file or several

A program is one `.kumiki` file, or a directory whose name ends in `.kumiki`: then every `.kumiki`
file in it, at any depth, is part of the one program, still without imports. Every verb takes the
directory where it takes a file, and refuses one file of it. Split a long program by feature, not by layer, so that a type, its
slots, its reducers and its tiles are read together. `kumiki add` needs `--file <path>` there, a path
from the directory; the other edits find the definition by its name.

## Workflow

1. Read the spec for what you are about to write, in the smallest part that answers it:

   ```sh
   kumiki spec                            # the pages, by chapter
   kumiki spec language/types             # one page
   kumiki spec language/types refinement  # one section of it, by its heading or id
   kumiki spec --search form error        # the sections that have all of these words
   ```

   | writing | read |
   |---|---|
   | a definition | `language/types`, `slots`, `effects`, `reducers`, `tiles`, `functions` or `app` |
   | an expression, a pattern | `language/expressions` |
   | a builtin tile and its props | `stdlib/elements`, `stdlib/overlays`, `stdlib/props` |
   | a method of a collection, a number, a text or a time | `stdlib/collections`, `stdlib/values` |
   | a capability, a standard effect such as `navigate` | `stdlib/capabilities`, `stdlib/effects` |
   | an HTTP or storage effect | `http/requests`, `http/json`, `http/storage` |
   | a streamed response, a WebSocket, a value another tab stores | `http/streams`, `http/storage` |
   | an input, `bind=`, validation, a form's submit | `forms/binding`, `controls`, `validation`, `form` |
   | more than one page, links, `route` | `routing/routes`, `routing/navigation` |
   | layout, looks, a theme, a motion | `style/layout`, `props`, `theme`, `motion` |
   | timers, startup, errors, an error boundary | `stdlib/events`, `lifecycle/events`, `lifecycle/errors` |
   | `test` definitions, scenarios, `smoke` | `testing/tests`, `testing/scenarios`, `testing/smoke` |
   | the build's output, the dev server, embedding | `runtime/build`, `runtime/dev`, `runtime/embedding` |
   | the edit verbs, exit codes, the MCP tools | `tools/editing`, `tools/cli`, `tools/mcp` |

2. Write the program: the file itself, or a definition at a time with `kumiki add`, which creates the
   file when there is none.
3. Verify it. All three, every time:

   ```sh
   kumiki check app.kumiki        # parse + typecheck
   kumiki build app.kumiki ./out  # codegen
   kumiki smoke app.kumiki        # mount each route in a headless DOM and click through it
   ```

   `check` and `build` do not prove the app runs. A program can typecheck and build, then throw
   or render nothing when used. `smoke` catches that; a scenario (`kumiki skills get iterate`)
   catches wrong behavior. Do not call an app done before both.
4. On a diagnostic, `kumiki skills get debug`.

`kumiki dev app.kumiki` serves the app with hot reload for a person to look at. Images and other
files go in `public/` next to the program, and `image(src="logo.svg", alt="Logo")` shows
`public/logo.svg`. To put the app into a page another tool builds, `kumiki skills get embed`.

The MCP server `@kumikijs/mcp` offers the same verbs as tools (`kumiki_check`, `kumiki_build`,
`kumiki_smoke`, `kumiki_explain`, …).

## Changing a program that exists

Read only what the change touches. A definition is named `<layer>.<name>`:

```sh
kumiki list app.kumiki                   # every definition, with its lines
kumiki view app.kumiki reducer.add       # one definition; --with-deps adds what it reads
kumiki refs app.kumiki slot.draft        # what reads or writes it
kumiki rename app.kumiki slot.draft title  # the definition and every reference to it
```

Edit the file directly, or one definition at a time with `kumiki replace` / `add` / `remove`, which
refuse a change that adds an error to the program and list the errors that were already there. When
two definitions have to change together (a slot's type and the reducer that writes it), put one op
on each line of a file and apply them as one write, `kumiki patch apply app.kumiki ops.jsonl`. A body
is what follows the definition's name, or the whole definition, as `view` prints it:

```jsonl
{"op": "replace", "layer": "slot", "name": "n", "body": "Bool = false"}
{"op": "replace", "layer": "reducer", "name": "inc", "body": "on=ui.click(B) do= n := not n"}
```

Those verbs and `rename` record each change in an op log beside the source
(`app.kumiki.kumiki-ops.jsonl`); `kumiki spec tools/log` describes it.
Then verify as above: the scenario that passed before the change has to pass after it.

## Idioms that trip people up

Each of these is a diagnostic when you get it wrong; `kumiki explain <code>` explains it in full.

- **Two `nominal` types over one base are two types** (`E0201`). `postId := userId` is refused,
  and so is `postId == userId`. Convert through a `fn` whose body reaches the base:
  `fn toUser(p: PostId) -> UserId = p + ""` (the identity body `= p` is the same error).
- **One write per path shape per reducer** (`E0601`). Chain instead of writing a slot twice:
  `tasks := tasks.remove(id).filter(pred)`. `tasks[id].status` and `tasks[id].updatedAt` are
  different shapes and may both be written.
- **Indentation ends nothing** (`W0239`). In a reducer, the body of an `if`, an `else`, a `for` or an
  arm takes every statement after it, the ones on lines of their own too, up to the next `|`, `else`
  or `}`. Put it in braces when more follows:
  `if n > 9 then { n := 0 }`, then `saved := true` on the next line.
- **A member belongs to the receivers the stdlib lists it for** (`E0108`): a `List` has
  `.length`, a `Map` / `Set` has `.size`; `.toggle` is on `Set` only. Convert first
  (`st.to-list.map(…)`). A union of your own has `.show`, `.is-some` / `.is-none` / `.is-ok` /
  `.is-err` for each of those tags it names, and `Option`'s or `Result`'s other members only when
  every variant is one of their tags (`Some(T) | None`, `Ok(T) | Err(E)`); otherwise read a payload
  with a `match`.
- **A tile reads an `Option` with a `match`, with `.get-or(default)`, or with a `.get` behind
  `when(draft.is-some, …)`** (`W0238`): the `.get` of a `None` panics the page.
- **A `fn` reads no slot** (`E0305`); pass the value in as an argument.
- **Records are updated by copy**: `profile.copy(age = profile.age + 1)`.
- **The policy of an effect decides which answer wins.** A search sent as the user types is an
  `http.get` effect with `policy=debounce(300ms)`, emitted on `ui.input`: a request that still runs
  when the next one goes out is aborted and reaches no reducer, so `.ok` compares nothing. `latest`
  does the same without the wait, writes included. `debounce` never aborts a write; `queue` keeps
  writes in order. `kumiki spec language/effects policy` has the table.
- **Ask an effect whether it is running** instead of keeping a slot for it:
  `button(text="Save", disabled=save.running)`, and `remove.running(id)` for the one row that waits.
  `policy=skip-while-running` drops a second `emit` meanwhile.
- **Data that several parts of a page show** is loaded by each of them through one effect with
  `policy=share(fresh=30s)`: one request is sent for a value, and its answer serves them all. After
  a change, `emit loadUser.refetch(1)` loads it again.
- **An answer that arrives in parts** is an effect with `out=Stream(T, E)` in place of a `Result`: a
  reducer on `ask.item($piece, _)` takes each part, and one `.ok` or `.err` ends them. An
  `http.*` effect reads server-sent events or lines of JSON that way, by
  `decode: Decoder.Json(Piece)`; an `http.cancel` effect breaks it off, and `ask.running` lasts to
  its end. `socket.connect` (messages; `socket.send` sends on the same URL) and `storage.watch`
  (what another tab stores) are always a `Stream`. `kumiki spec http/streams`.
- **A token that runs out is renewed by an effect `on-401` names** in `app.http`: the request that
  was refused waits for it and is sent again, so its `.err` needs no case for 401. `on-5xx` names
  one reducer for the failures of every request. `kumiki spec http/configuration renew`.
- **Duration literals** (`300ms`, `5s`, `1m`; there is no `h`) are written in effect policies,
  `retry=` and `timer(…)`; in an expression, use `Duration.h(1)`.
- **A list by key** is `todos.to-map($1.id)`, in lists by key `todos.group-by($1.status)`, and its
  distinct values `todos.map($1.tag).to-set`; none of them needs a loop.
- **Lambdas** use positional binders: `$1`, `$2` (`$2` is the value when iterating a `Map`).
- **Write a type for the JSON the API has.** `Decoder.Json(T)` reads `null` or a missing field as
  the `None` of an `Option`, and the string `"Admin"` as a variant that carries nothing. For
  `{"type": "Email", "address": "…"}`, name the key on the type:
  `type Contact tag="type" = Email({address: Text}) | Phone({number: Text})`. `body: Json(v)` sends
  the same forms. `T.from-json(text)` reads a text the same way, as a `Result(T, Text)`.
- **What a server says of a failure** is in `$e.body`, an `Option(Text)`: give its JSON a type, and
  `match Refusal.from-json($e.body.get-or("")) with | Ok(r) -> … | Err(_) -> …`. `$e.headers` holds
  the headers by their names in small letters; for those of a 200, read the answer by
  `decode: Decoder.Response(Decoder.Json(T))` into an `out=Result(HttpResponse(T), HttpError)`.
- **A stored value is read by the types of every later release** (`W0229`). Give a field you add to
  a stored type a default for the values that lack it, `starred: Bool = false`: `Decoder.Json` reads
  it, and a record literal still writes every field. A renamed field or a changed type needs a new
  key, and an effect that reads the old one. What the type still refuses is the load's `.err`: show
  it, and save nothing until the user starts over, as the program above does.
- **A password or a token goes in a `volatile` slot** (`slot password : Text volatile = ""`): the
  episode log hides its text, and a hot reload drops it.
- **Events**: a `ui.*` reducer reads `$el` / `$event`, one record: the element's data props, and
  `value` on `ui.input` and on a `ui.change` (`files` for a file input, `checked` for a check, switch
  or radio), `key`, `code` and the modifiers held, `shift` `ctrl` `alt` `meta`, on `ui.key`; any
  other name is `E0108`. `app.error` reads `$event`, and a route reducer `$route`. No other trigger
  carries one (`E0245`, `E0119`): an effect hands over what its trigger names,
  `on=load.ok($value, $input)`, and the rest read a slot.
- **A key is named in the trigger**: `on=ui.key(Message, "Enter")`, `"shift+Enter"`, `"mod+s"` (Cmd
  on a Mac, Ctrl elsewhere), several with commas. Those run the reducer and nothing else, so Enter
  sends without breaking the line, and every other key keeps what the browser does.
- **Form validation lives in the type.** Put the rule on the slot or record field
  (`Text where nonempty`, `Int where between(13, 120)`), bind the input, and show
  `error(field=…)` beside it. It gives the reason once the user has left the field or submitted
  the form (`when="always"`: at once). The form's `ui.submit` reducer runs only when every bound
  field passes; a submit that is held has every `error` in the form give its reason, and puts the
  focus in the first refused field. The slot's default may be empty all the same, and a write may always put it back, so the
  reducer that adds also clears:

  ```kumiki
  type Member = {name: Text where nonempty, email: Text where email}
  slot members : List(Member) = []
  slot draft   : Member       = {name: "", email: ""}

  reducer add on=ui.submit(MemberForm) do= members := members.push(draft)
                                           draft   := {name: "", email: ""}

  tile MemberForm = form(
      input(bind=draft.name,  placeholder="Name",  aria-label="Name"),  error(field=draft.name),
      input(bind=draft.email, placeholder="Email", aria-label="Email"), error(field=draft.email),
      button(text="Add", type="submit"))
  tile App = column(MemberForm, for m in members text(m.name)) {pad: "lg", gap: "md"}
  app Members
      caps   = []
      routes = {"/" -> App, "/404" -> App}
      init   = []
  ```

  Any other literal the rules refuse is `E0247`. An empty row in `members` is one of those: write
  it in `draft`, and add it when the form is submitted.
