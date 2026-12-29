import { describe, expect, it } from "vitest";
import { errorsOf, pointedErrorsOf } from "./helpers/diagnostics.ts";
import { withRoot } from "./helpers/programs.ts";

const DEFS = `type User = {name: Text}
slot user : User = {name: "a"}
slot list : List(Int) = [1]
effect save cap=log.write in=Text out=Unit
reducer inc on=ui.click(Btn) do= user.name := "b"
tile Btn = button(text="go")
`;

const program = (more: string): string => withRoot("Btn", `${DEFS}${more}`);
const go = (body: string): string => program(`reducer go on=ui.click(Btn) do= ${body}`);

describe("a diagnostic is at the name it quotes", () => {
  it.each([
    ["the slot of a write to a field", go('usr.name := "x"'), "E0103", 'usr.name := "x"'],
    ["the slot of a write to an element", go("lst[0] := 1"), "E0103", "lst[0] := 1"],
    [
      "the slot of a wildcard",
      program(
        "test t = reducer-test inc\n    given = {slots: {}}\n    expect = {slots: {user: <slots.usr>}}",
      ),
      "E0103",
      "usr>}}",
    ],
    [
      "a reducer-test's reducer, on a line of its own",
      program("test t =\n    reducer-test icn\n        given = {slots: {}}\n        expect = {}"),
      "E0102",
      "icn",
    ],
    [
      "a prefetch written as a string",
      program('tile L = link("x", to="/", prefetch="icn")'),
      "E0102",
      'icn")',
    ],
    ["a motion", program('tile M = text("x", motion="fade")'), "E0107", 'fade")'],
    [
      "the tile of a ui event",
      program('reducer Bt on=ui.click(Bt#x) do= user.name := "c"'),
      "E0211",
      'Bt#x) do= user.name := "c"',
    ],
    ["an emitted effect", go('emit sav("x")'), "E0104", 'sav("x")'],
    ["an effect whose capability is missing", go('emit save("x")'), "E0301", 'save("x")'],
    [
      "a mocked effect",
      program(
        "test t = reducer-test inc\n    given = {slots: {}, mocks: {save: ok(()), sav: ok(())}}\n    expect = {}",
      ),
      "E0104",
      "sav: ok(())}}",
    ],
    [
      "an effect an episode-test mocks",
      program(
        'test t = episode-test\n    load = "e.jsonl"\n    mocks = {save: ignore, sav: ignore}\n    expect = {}',
      ),
      "E0104",
      "sav: ignore}",
    ],
    ["a timer", go("stop-timer(tick)"), "E0106", "tick)"],
    [
      "a path written twice",
      go('user.name := "x"\n    user.name := "y"'),
      "E0601",
      'user.name := "y"',
    ],
  ])("%s", (_, source, code, text) => {
    expect(pointedErrorsOf(source)).toEqual([{ code, text, message: expect.any(String) }]);
  });
});

describe("an undefined name is reported with the names bound around it", () => {
  it.each([
    [
      "in a reducer",
      go("let first = 1\n    for each in list user.name := lst\n    let after = 2"),
      ["first", "each"],
    ],
    ["as the target of an assignment", go("let first = 1\n    frst := 2"), ["first"]],
    ["in a tile", program("tile L = column(for each in list text(eahc))"), ["each"]],
    ["in a fn", program("fn f(x: Int, y: Int) -> Int = z"), ["x", "y"]],
    [
      "in a fragment, without the names no program writes",
      go("list := list.map($1 + z)"),
      undefined,
    ],
    ["where nothing is bound", go("user.name := usr"), undefined],
  ])("%s", (_, source, names) => {
    expect(errorsOf(source).map((e) => [e.code, e.namesInScope])).toEqual([["E0103", names]]);
  });
});
