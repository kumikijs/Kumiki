# Thinking in Kumiki

Hooks, Context and JSX were refined to feel natural to the people who read and write them. When an AI writes the code, the same machinery becomes a burden. Kumiki removes that burden through **the structure of the language**, not through conventions.

| In React | Why it burdens an AI | In Kumiki |
|---|---|---|
| `useState` in each component, Context | Finding where a state lives, and what changes it, means following files | State lives only in a [`slot`](#state) |
| The dependency array and cleanup of `useEffect` | An omission shows up only when the code runs | A side effect is declared as an [`effect`](#effect) |
| The rules of Hook call order | A Hook in a condition or a loop breaks | A definition can refer to another from anywhere |
| Validation, messages and submit control, each written separately | Every change has to keep them all in step | A rule is written once, in the [type](#type) |
| `memo` to hold back re-renders | Code for speed mixes with the logic | The runtime updates only what changed |
| Rewriting the text of a file | Breaking an unrelated line goes unnoticed | A definition is [replaced by its name](#edit) |

## 7 layers, 7 roles {#layers}

A Kumiki app is a set of definitions of 7 kinds. Each kind is called a layer.

| Layer | Role | In React terms |
|---|---|---|
| `type` | The shape of the data, and the conditions it meets | TypeScript types + a validation schema |
| `slot` | State | `useState`, a store |
| `effect` | Side effects, such as requests and storage | `useEffect` + a `fetch` wrapper |
| `reducer` | Updates the state on an event | An event handler + `setState` |
| `tile` | A UI part | A component |
| `fn` | A calculation. It cannot read state | A pure function |
| `app` | Permissions, routes, startup and theme | The root component + a router |

Definitions refer to each other by name, whatever order they are in and whichever file they are in. There is no `import` and no `export`. Where several `reducer`s receive the same event, they run [in definition order](../spec/language/reducers.md#order).

A small app is one `.kumiki` file. A larger one can be split into a directory whose name ends in `.kumiki`, and every `.kumiki` file in it is part of the one program.

```
app.kumiki/
├── app.kumiki
└── tasks/
    ├── model.kumiki
    └── views.kumiki
```

## State lives only in a `slot` {#state}

A `tile` cannot hold state. State that only the screen cares about, such as which row is open, goes in a `slot` too.

```kumiki
type TodoId = nominal Text
type Todo   = {title: Text, note: Text}

slot todos  : Map(TodoId, Todo) = {"a": {title: "Milk", note: "2L"}, "b": {title: "Eggs", note: "12"}}
slot opened : Set(TodoId)       = {}

reducer toggle on=ui.click(Title) do= opened := opened.toggle($el.todoId)

tile Title in=TodoId = button(text=todos[$1].title) {todoId: $1}
tile App = column(for id in todos.keys
             column(Title(id), when(opened.has(id), text(todos[id].note))) {key: id.show})

app Todos caps=[] routes={"/" -> App} init=[]
```

So every state of an app, and every place that reads or writes it, can be found without reading through the code.

```sh
kumiki list app.kumiki slot          # every state
kumiki refs app.kumiki slot.opened   # the definitions that read or write opened
```

When a `slot` changes, the runtime updates only the parts of the page that differ. The caret in a field, an open `select` and the position of a playing video survive the update.

## An update applies whole, or not at all {#reducer}

Reducers are what write to slots (and an input writes what the user enters to the slot it is bound to with `bind`). When an error occurs partway through a reducer, or it tries to write a value that breaks a condition of the type, everything that reducer wrote is undone and none of its side effects start. A half-updated state is never left behind.

One reducer can write to the same place only once. Writing twice is [E0601](../spec/errors/reducers.md#e0601).

```kumiki uncompiled statements of a reducer, not definitions
# Error: writes to tasks twice
tasks := tasks.remove(id)
tasks := tasks.filter(pred)

# Combine them into one write
tasks := tasks.remove(id).filter(pred)
```

One expression decides the value after the update, so an AI can fix it by reading that line alone. This is what counts as the same place:

| Writes in one reducer | Result |
|---|---|
| `tasks[id].status` and `tasks[id].updatedAt` | Allowed. They are different fields |
| `count` in both the `then` and the `else` of an `if` | Allowed. Only one of them runs |
| `tasks[a].done` and `tasks[b].done` | An error. `a` and `b` may be the same. Write them together with a `for` |

## Side effects are declared {#effect}

A reducer does not send a request or save anything itself. It asks for it with `emit`. What is sent, what comes back, and what happens when two overlap are in the declaration of the `effect`. This example searches once typing stops, and drops stale responses:

::: code-group

```kumiki [Kumiki]
slot query : Text = ""
slot found : Text = ""

effect search cap=http.get
              in=Text
              out=Result(Text, HttpError)
              policy=debounce(300ms)
              map-request={url: "/api/search", query: {"q": $1}, decode: Decoder.Text}

reducer typed on=ui.input(Query)     do= emit search($event.value)
reducer shown on=search.ok($text, _) do= found := $text

tile Query = input(bind=query, type="search") {aria-label: "Search"}
tile Home  = column(Query, text(found))

app Search caps=[http.get] routes={"/" -> Home} init=[]
```

```tsx [React]
export function Search() {
  const [query, setQuery] = useState("");
  const [found, setFound] = useState("");

  useEffect(() => {
    if (query === "") return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/search?q=${encodeURIComponent(query)}`, {
          signal: controller.signal,
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        setFound(await res.text());
      } catch (e) {
        if (!controller.signal.aborted) console.error(e);
      }
    }, 300);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query]);

  return (
    <div>
      <input type="search" aria-label="Search" value={query}
             onChange={(e) => setQuery(e.target.value)} />
      <span>{found}</span>
    </div>
  );
}
```

:::

The other values of `policy` are `latest` (a new request aborts the old one), `queue` (requests go one after another), `throttle` and `once`. Retries go in `retry` ([`policy`](../spec/language/effects.md#policy)).

The permissions (capabilities) in use are listed in the app's `caps`. Using one that is not listed is [E0301](../spec/errors/effects.md#e0301), so `caps` shows everything the app does to the outside world.

## Rules go in the type {#type}

```kumiki fragment
type Signup = {
  name:  Text where nonempty,
  email: Email,
  age:   Int where between(13, 120)
}
```

These conditions apply in all of these places:

| Place | What the condition does |
|---|---|
| An input | Decides the message that `error(field=form.age)` shows |
| A form | Its submit reducer does not run until every field meets its condition |
| A reducer | A value that breaks the condition cannot be written to a slot |
| Requests and storage | Loaded data that does not fit the type arrives as a failure |

There is no `null`. `Option` stands for a value that may be missing, and `Result` for something that may fail. A `match` that gives a value has to cover every case, or it is [E0227](../spec/errors/expressions.md#e0227). Types made with `nominal` are distinct even when both hold a `Text`, so passing a `PostId` where a `UserId` belongs is [E0201](../spec/errors/types.md#e0201).

## No holes in the language {#boundary}

A `.kumiki` file cannot contain JavaScript, and there are no macros or plugins. What can be written is limited, so `check` finds even a typo:

```
warning W0222 unread-prop at 1:31: "colour" is no prop of text(), … did you mean "color"?
```

Existing JavaScript connects from outside the language:

| Where it connects | How |
|---|---|
| From the page to the app | Pass the implementation of a capability the app uses in the `providers` of `mount` ([Supplying an implementation](../spec/stdlib/capabilities.md#providers)) |
| From the app to the page | Mount it on any page, with a function or as a custom element ([Embedding an App](./embedding.md)) |
| The build | Import the `.kumiki` file in a Vite project. In any other project, import the module that `kumiki build --module` writes |

The same file means the same thing wherever it runs.

## Edit by definition {#edit}

Every definition has a name such as `reducer.inc`, and the CLI and the MCP server read and write by that name.

```sh
kumiki view app.kumiki reducer.inc             # read one definition
kumiki refs app.kumiki slot.count              # find the definitions a change affects
kumiki rename app.kumiki slot.count total      # rewrite every reference as well
kumiki replace app.kumiki reducer.inc 'on=ui.click(IncBtn) do= totl := total + 1'
# → Error: replace rejected: Validation failed: it would add 1 error; nothing was written
#     new: E0103 at 16:37 in reducer.inc: Assignment to undefined slot "totl"
```

An edit that adds an error is not written. Agents that change different definitions can edit the same file at the same time. See [Editing definitions](../spec/tools/editing.md) for details.

## Record a run and replay it {#episode}

Events, state changes, and side effects with their results can be recorded as one sequence. The steps that led to a bug can be run again without a browser.

```sh
kumiki dev app.kumiki --episode-log log.jsonl
kumiki replay app.kumiki --from-log log.jsonl
# → episode ep_01MB… — ui.click on IncBtn
#     [reducer] inc  count: 0 -> 1
#     [effect-start] save([1])
```

## Design requirements

| Requirement | What supports it |
|---|---|
| The same UI can be written and changed in fewer tokens than React | [7 layers](#layers), [types](#type), [editing by definition](#edit) |
| The code alone shows which side effect starts where | [`effect` and `caps`](#effect) |
| A bug stays within a small area, and a machine can read the errors | [`slot`](#state), [updates that are undone](#reducer), [error codes](../spec/errors/diagnostics.md#codes) |
| Many agents editing at the same time do not break the program | [Editing by definition](#edit) |
| That an AI writes and fixes it correctly matters more than how well a person can read it | All of the above |

See [Benchmarks](./benchmarks.md) for whether the requirements are met.

## Lessons from prior art

| Attempt | Adopted | Avoided |
|---|---|---|
| Elm | Isolated side effects, `Result` / `Option` | Bloated boilerplate |
| Unison | Definitions identified by a hash of their content | Separation from the text and Git ecosystem |
| SolidJS | Updating only what changed, analysis at compile time | Implicit tracking scopes, stale signals |
| Hazel / Subtext | Edits that never leave a broken program | The effort of typing in a dedicated editor |
| Dark | Development based on recorded runs | Ecosystem lock-in |
| Datomic | An append-only record | A poor fit for frequent updates |
