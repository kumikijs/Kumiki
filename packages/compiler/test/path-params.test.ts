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
    expect(reported('{path: "/{team}/{user}/{team}/{tab}", params: {"tab": id}}')).toEqual([
      unfilled("/{team}/{user}/{team}/{tab}", "team"),
      unfilled("/{team}/{user}/{team}/{tab}", "user"),
    ]);
  });

  it("is a warning", () => {
    expect(checkSource(program('{path: "/todos/{id}"}'))).toEqual([
      expect.objectContaining({ kind: "unfilled-path-param", severity: "warning" }),
    ]);
  });
});

describe("a path that is not reported", () => {
  it.each([
    ["one whose names are filled", '{path: "/todos/{id}", params: {"id": id}}'],
    ["one with no name", '{path: "/todos", params: {}}'],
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
