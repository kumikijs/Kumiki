import { describe, expect, it } from "vitest";
import { checkSource } from "./helpers/diagnostics.ts";

const program = (effects: string) => `slot n : Int = 0
effect ping cap=http.get in=Unit out=Result(Text, HttpError)
    map-request={url: "/ping", decode: Decoder.Text}
effect persist cap=storage.write in=Int out=Result(Unit, Text)
reducer go on=ui.click(Go) do=
    n := n + 1
    emit ping()
tile Go  = button(text="go") {id: "go"}
tile App = column(Go, text(n.show))
app P
    caps   = [http.get, storage.write]
    routes = {"/" -> App, "/404" -> App}
    init   = []

test t =
    reducer-test go
        given  = {slots: {n: 0}, event: {type: ui.click, target: Go}}
        expect = {slots: {n: 1}, effects: [${effects}]}
`;

const diagnostics = (effects: string) =>
  checkSource(program(effects)).map((e) => `${e.code} ${e.message}`);

describe("an `expect.effects` entry takes the arguments an emit of its effect takes", () => {
  it.each([
    ["ping(())", `Effect "ping" expects 0 argument(s) but got 1`],
    ["ping(1, 2)", `Effect "ping" expects 0 argument(s) but got 2`],
    ["persist()", `Effect "persist" expects 1 argument(s) but got 0`],
    ["persist(1, 2)", `Effect "persist" expects 1 argument(s) but got 2`],
    ["navigate-back(1)", `Effect "navigate-back" expects 0 argument(s) but got 1`],
    ["toast()", `Effect "toast" expects 1 argument(s) but got 0`],
  ])("%s is E0213", (entry, message) => {
    expect(diagnostics(entry)).toEqual([`E0213 ${message}`]);
  });

  it.each([
    "ping()",
    "ping",
    "persist(1)",
    "persist",
    "navigate-back()",
  ])("%s passes check", (entry) => {
    expect(diagnostics(entry)).toEqual([]);
  });

  it("still resolves the names in an argument past the count", () => {
    expect(diagnostics("ping(doubel(1))")).toEqual([
      'E0116 Call to undefined function "doubel"',
      `E0213 Effect "ping" expects 0 argument(s) but got 1`,
    ]);
  });

  it("checks the one argument against the effect's in= only when the count is right", () => {
    expect(diagnostics(`persist("a")`)).toEqual(["E0201 Expected Int but got Text"]);
    expect(diagnostics(`persist("a", 2)`)).toEqual([
      `E0213 Effect "persist" expects 1 argument(s) but got 2`,
    ]);
  });
});
