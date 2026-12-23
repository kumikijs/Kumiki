---
"@kumikijs/compiler": patch
"@kumikijs/runtime": patch
---

A route target whose body is a `for`, or a `when` that does not hold, now renders instead of leaving the page blank or panicking.

A tile's body may come to a list, or to nothing, and the page and a `route-outlet` each take one node from the route. Such a target passed `check` and `build`, and then mounted nothing:

```kumiki
tile App = for x in xs text("item " + x)
app Shop caps=[] routes={"/" -> App, "/404" -> App} init=[]
```

```
before: [mount] [kumiki] no renderer registered for tile kind "undefined"
after:  item a / item b, in a box
```

The route now places a target that may come to anything but one node in a `box`, as `box(App)` would, in `app.routes` and in a `sub-routes` map, in the browser and in `renderToString`. A target that is one node whichever way its body goes is placed as it was, with no `box`. A parent whose own body is a list finds the `route-outlet` in it.

`OutletFill`, the type of the function a hand-built `RouteEntry` is handed, is now generic: it takes a node, a list of nodes or `null`, and answers what it was given. A call with a node type-checks as before; an implementation written as `(tree: TileNode) => TileNode` no longer does.
