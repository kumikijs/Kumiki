import { describe, expect, it } from "vitest";
import { checkSource, pointedDiagnosticsOf } from "./helpers/diagnostics.ts";

/** A reducer that emits `effect` with `input`. */
const program = (input: string, effect = "navigate") => `slot id : Text = "7"
reducer open on=ui.click(Go) do= emit ${effect}(${input})
tile Go = button(text="go")
app A caps=[nav.push, nav.replace] routes={"/" -> Go, "/todos/:id" -> Go, "/404" -> Go} init=[]
`;

const reported = (...of: Parameters<typeof program>) =>
  pointedDiagnosticsOf(program(...of)).map(({ code, message, text }) => ({
    code,
    message,
    at: text.match(/^"[^"]*"/)?.[0],
  }));

const unfilled = (path: string, name: string, effect = "navigate") => ({
  code: "W0223",
  message: `${effect} goes to "${path}" with "{${name}}" left in it: params has no "${name}" (see docs/spec/routing.md)`,
  at: `"${path}"`,
});

describe("a {name} no params entry fills", () => {
  it.each([
    ["an empty params", '{path: "/todos/{id}", params: {}}'],
    ["no params", '{path: "/todos/{id}"}'],
    ["a params with another name", '{path: "/todos/{id}", params: {"todo": id}}'],
  ])("is reported: %s", (_, input) => {
    expect(reported(input)).toEqual([unfilled("/todos/{id}", "id")]);
  });

  it("is reported on navigate-replace", () => {
    expect(reported('{path: "/todos/{id}"}', "navigate-replace")).toEqual([
      unfilled("/todos/{id}", "id", "navigate-replace"),
    ]);
  });

  it("is reported once for each name", () => {
    expect(
      reported('{path: "/todos/{team}?by={user}&in={team}&tab={tab}", params: {"tab": id}}'),
    ).toEqual([
      unfilled("/todos/{team}?by={user}&in={team}&tab={tab}", "team"),
      unfilled("/todos/{team}?by={user}&in={team}&tab={tab}", "user"),
    ]);
  });

  it("is a warning", () => {
    expect(checkSource(program('{path: "/todos/{id}"}'))).toEqual([
      expect.objectContaining({ kind: "unfilled-path-param", severity: "warning" }),
    ]);
  });
});

/** A program whose `load` requests `url` with `params`, through its `map-request` or as its input. */
const requesting = {
  "map-request": (request: string) => `effect load cap=http.get in=Text out=Result(Text, HttpError)
      map-request=${request}
reducer open on=ui.click(Go) do= emit load("7")`,
  "an emit's argument": (request: string) => `effect load cap=http.get
      in={url: Text, params: Map(Text, Text)} out=Result(Text, HttpError)
reducer open on=ui.click(Go) do= emit load(${request})`,
};

describe.each(Object.entries(requesting))("a request's url, in %s", (_, load) => {
  const pointed = (request: string) =>
    pointedDiagnosticsOf(`${load(request)}
tile Go = button(text="go")
app A caps=[http.get] routes={"/" -> Go, "/404" -> Go} init=[]
`).map(({ code, message }) => ({ code, message }));

  it("is reported for a {name} no params entry fills", () => {
    expect(pointed('{url: "/{team}/todos/{id}", params: {"team": "a"}}')).toEqual([
      {
        code: "W0223",
        message:
          'effect "load" requests "/{team}/todos/{id}" with "{id}" left in it: params has no "id" (see docs/spec/http.md)',
      },
    ]);
  });

  it("is not reported where params fills it, nor where it names nothing", () => {
    expect(pointed('{url: "/todos/{id}", params: {"id": "7"}}')).toEqual([]);
    expect(pointed('{url: "/todos", params: {}}')).toEqual([]);
  });
});

describe("a link's target", () => {
  const link = (call: string) =>
    pointedDiagnosticsOf(`slot id : Text = "7"
tile Go = ${call}
app A caps=[] routes={"/" -> Go, "/todos/:id" -> Go, "/404" -> Go} init=[]
`).map(({ code, message }) => ({ code, message }));

  it.each([
    'link(to="/todos/{id}", text="open")',
    'link(to="/todos/{id}", params={"todo": id}, text="open")',
    'link("open") {to: "/todos/{id}", params: {}}',
  ])("is reported for a {name} no params entry fills: %s", (call) => {
    expect(link(call)).toEqual([
      {
        code: "W0223",
        message:
          'link leads to "/todos/{id}" with "{id}" left in it: params has no "id" (see docs/spec/routing.md)',
      },
    ]);
  });

  it.each([
    'link(to="/todos/{id}", params={"id": id}, text="open")',
    'link("open") {to: "/todos/{id}", params: {"id": id}}',
    'link(to="/todos/" + id, text="open")',
  ])("is not reported: %s", (call) => {
    expect(link(call)).toEqual([]);
  });

  it.each(["params", "query"])("takes a Map(Text, Text) as its %s", (prop) => {
    expect(link(`link(to="/", ${prop}={"id": 7}, text="open")`)).toEqual([
      { code: "E0201", message: "Expected Text but got Int" },
    ]);
  });
});

describe("a path that is not reported", () => {
  it.each([
    ["one whose names are filled", '{path: "/todos/{id}", params: {"id": id}}'],
    ["one with no name", '{path: "/", params: {}}'],
    ["a computed path", '{path: "/todos/{id}" + id, params: {}}'],
    ["one beside a computed params", '{path: "/todos/{id}", params: route.params}'],
    ["one beside a params with a computed key", '{path: "/todos/{id}", params: {"" + id: id}}'],
  ])("%s", (_, input) => {
    expect(reported(input)).toEqual([]);
  });

  it("one another effect is handed", () => {
    const src = `effect track cap=storage.write in={path: Text} out=Result(Unit, Text)
      map-request={key: "log", value: $1.path}
reducer open on=ui.click(Go) do= emit track({path: "/todos/{id}"})
tile Go = button(text="go")
app A caps=[storage.write] routes={"/" -> Go, "/404" -> Go} init=[]
`;
    expect(checkSource(src)).toEqual([]);
  });
});
