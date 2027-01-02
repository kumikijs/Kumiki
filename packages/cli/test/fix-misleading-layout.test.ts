import { readFileSync } from "node:fs";
import { applyFixPlan } from "@kumikijs/cli";
import { check } from "@kumikijs/compiler";
import { describe, expect, it } from "vitest";
import { APP_A, seed, storeOf } from "./helpers/files.ts";
import { readMarks } from "./helpers/marks.ts";

const reducer = (body: string): string => `slot o : Option(Int) = None
slot list : List(Int) = []
slot n : Int = 0
slot m : Int = 0
slot k : Int = 0
slot a : Bool = false
slot b : Bool = false
reducer go on=app.start do=
${body}
tile App = column(text(n.show), text(m.show), text(k.show))
${APP_A}`;

/** What `kumiki fix <file> W0239` leaves of the program the marks are in. */
function expectRepaired(marked: string): void {
  const { source, repaired } = readMarks(marked);
  const file = seed(source);
  applyFixPlan(file, "W0239");
  expect(readFileSync(file, "utf8")).toBe(repaired);
  expect(check(storeOf(repaired).program)).toEqual([]);
}

describe("the braces that end a body before the statement laid out after it", () => {
  it.each([
    ["an `if`", "  if a then «|{ »n := 1«| }»  # no more\n  m := 1"],
    ["an `if` and a `;`", "  if a then «|{ »n := 1«| }»;\n  m := 1"],
    [
      "a body on lines of its own",
      "  if a then«| {»\n    n := 1  # one\n    m := 1  # two«|\n  }»\n  k := 1",
    ],
    ["a body below a comment", "  if a then«| {» # why\n    n := 1«|\n  }»\n  k := 1"],
    ["an `else if`", "  if a then n := 1\n  else «|{ »if b then n := 2«| }»\n  m := 1"],
    [
      "a `for` over a `match`",
      "  for x in list «|{ »match o with\n    | Some(v) -> n := v\n    | None    -> n := 2«| }»\n  m := 1",
    ],
    [
      "the last arm of a `match`",
      "  match o with\n    | Some(v) -> n := v\n    | None    -> «|{ »n := 2«| }»\n  m := 1",
    ],
    [
      "the outer `if` of an `else`",
      "  if a then«| {»\n    if b then n := 1«|\n  }»\n  else n := 2",
    ],
  ])("are written around %s", (_, body) => {
    expectRepaired(reducer(body));
  });

  it("are written around each body that takes one, one in another", () => {
    expectRepaired(
      reducer("  if a then«| {»\n    if b then «|{ »n := 1«| }»\n    m := 1«|\n  }»\n  k := 1"),
    );
    expectRepaired(
      reducer("  if a then «|{ »if b then «|{ »n := 1«| }»\n            m := 1«| }»\n  k := 1"),
    );
  });

  it("keep the line breaks the file has", () => {
    expectRepaired(
      reducer("  if a then«| {»\n    n := 1«|\n  }»\n  k := 1").replaceAll("\n", "\r\n"),
    );
  });
});
