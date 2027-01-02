# 1.10 `app` {#app}

The `app` is the entry of a program. It declares the pages, the capabilities in use, what to do at the start, and the settings of the whole app. A program has exactly one.

```kumiki
type Note = {id: Int, text: Text}

slot notes : List(Note) = []

effect load-notes
    cap         = http.get
    in          = Unit
    out         = Result(List(Note), HttpError)
    map-request = {url: "/api/notes", decode: Decoder.Json(List(Note))}

reducer loaded on=load-notes.ok($notes, _) do= notes := $notes
reducer failed on=load-notes.err($e, _)    do= emit toast({kind: "error", text: $e.message})

tile Home     = page(for note in notes text(note.text)) {title: "Notes"}
tile NotFound = page(heading("Page not found"))

theme Notes = {colors: {primary: "#2563eb"}}

app NotesApp
    caps   = [http.get, notification.show]
    routes = {"/" -> Home, "/404" -> NotFound}
    init   = [load-notes()]
    theme  = Notes
    meta   = {title: "Notes", description: "A personal notebook"}
```

## 1.10.1 Syntax {#syntax}

An `app` is written in this form ([notation](./program.md#notation)).

```ebnf
app-def    ::= 'app' identifier app-clause+
app-clause ::= 'caps' '=' '[' (capability (',' capability)*)? ']'
             | 'routes' '=' route-map
             | 'init' '=' '[' (call (',' call)*)? ']'
             | 'theme' '=' identifier
             | 'meta' '=' record
             | 'http' '=' record
             | 'indexed-db' '=' record
             | 'analytics' '=' record

route-map  ::= '{' (route (',' route)*)? '}'
route      ::= text-literal '->' identifier
             | text-literal '->>' text-literal
call       ::= identifier '(' expr? ')'
```

| Clause | Required | Meaning |
|---|---|---|
| `caps` | when an `effect` is used | The capabilities in use ([`caps`](#caps)) |
| `routes` | yes | Which `tile` each path of the URL shows ([Routes](../routing/routes.md)) |
| `init` | no | The effects to emit at the start ([`init`](#init)) |
| `theme` | no | The name of the [theme](../style/theme.md) in use |
| `meta` | no | Information about the page ([`meta`](#meta)) |
| `http` | no | Settings shared by every HTTP `effect` ([HTTP configuration](../http/configuration.md)) |
| `indexed-db` | no | The definition of the IndexedDB database ([IndexedDB](../http/storage.md#indexed-db)) |
| `analytics` | no | Where measurement events go ([`analytics`](#analytics)) |

The clauses may be in any order. Writing one twice is [E0008](../errors/program.md#e0008).

## 1.10.2 `caps` {#caps}

`caps` lists the [capabilities](../stdlib/capabilities.md) the app may use. An `effect` on a capability that is not listed cannot be emitted ([E0301](../errors/effects.md#e0301)).

- A [standard effect](../stdlib/effects.md) such as `toast` or `navigate` needs its capability too. The app above lists `notification.show` for its `toast`.
- A name that is not known is [E0302](../errors/effects.md#e0302). A capability of your own has to be [registered](../stdlib/capabilities.md#custom).

## 1.10.3 `init` {#init}

`init` lists the effects to emit as the app starts. Each is written as a call, such as `load-notes()`, without `emit`.

- They are emitted in the order they are written. Their results arrive as `.ok` and `.err` events, as when a `reducer` emits them.
- The [`app.start`](../lifecycle/events.md#app) event happens after all of them have been emitted.
- An argument is computed once, at the start. A `slot` it reads has its initial value.
- An argument cannot read `route` ([E0120](../errors/routes.md#e0120)). To load by the URL, emit from a reducer on [`route.enter`](../routing/events.md).
- Anything that is not a call to an `effect` is [E0104](../errors/effects.md#e0104).
- When computing an argument [panics](../lifecycle/errors.md#panic), only that effect is not emitted, and an `app.error` event happens.

## 1.10.4 `meta` {#meta}

`meta` holds what the HTML says of the page, in its `<head>` and on `<html>`. Its values are text literals, and every field may be left out.

| Field | Meaning |
|---|---|
| `title` | The title of the page |
| `description` | The description of the page, which a search result shows |
| `og-image` | The URL of the image shown where the page is shared, with its `https://` |
| `favicon` | The URL of the icon shown in the tab |
| `lang` | The language of the page, such as `"ja"` or `"en-US"`. A screen reader picks its voice by it, and a browser its fonts |
| `dir` | The direction of the text: `"ltr"`, `"rtl"` or `"auto"` |

- A `page` on the screen that has a [`title`, a `description` or an `og-image`](../stdlib/elements.md#page) uses its own.
- [`kumiki build`](../runtime/build.md) writes them into `index.html`, where what makes a preview of a link finds them. Without a `lang`, the page is `"en"`.
- On a page of your own that already has a `lang` or a `dir`, that one stays. An app that is [a part of a page](../runtime/embedding.md#document) writes them on the element it is shown in, and nothing in the `<head>`.

## 1.10.5 `analytics` {#analytics}

`analytics` decides what happens to the events that effects on the capability `analytics.send` send.

| Field | Required | Value |
|---|---|---|
| `provider` | yes | `"console"` writes them to the console of the browser, `"noop"` does nothing |
| `app-id` | no | A text added to each event as `appId` |

To send them to a real service, leave `analytics` out and supply [an implementation of the capability](../stdlib/capabilities.md#providers).
