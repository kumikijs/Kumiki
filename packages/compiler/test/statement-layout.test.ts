import { describe, expect, it } from "vitest";
import { checkSource } from "./helpers/diagnostics.ts";
import { withButtonApp } from "./helpers/programs.ts";

const MARK = "▸";

/** The lines of a reducer with `body`, and where in the program each mark in it stands. */
function laidOut(body: string): { source: string; marked: string[] } {
  const program = withButtonApp(`type Ev = Added | Gone
slot events : List(Ev) = []
slot o : Option(Int) = None
slot n : Int = 0
slot m : Int = 0
slot k : Int = 0
slot a : Bool = false
slot b : Bool = false
reducer go on=app.start do=${body}`);
  const marked = program
    .split("\n")
    .flatMap((line, i) => (line.includes(MARK) ? [`${i + 1}:${line.indexOf(MARK) + 1}`] : []));
  return { source: program.replaceAll(MARK, ""), marked };
}

const warned = (source: string) => checkSource(source).filter((d) => d.code === "W0239");

const expectWarnedAtMarks = (body: string) => {
  const { source, marked } = laidOut(body);
  expect(warned(source).map(({ pos }) => `${pos.line}:${pos.col}`)).toEqual(marked);
  return warned(source).map((d) => d.message);
};

describe("a statement laid out after a body that takes it", () => {
  it.each([
    ["an `if`", "\n  if a then n := 0\n  ▸m := 1"],
    ["an `if`, left of it", "\n    if a then n := 0\n  ▸m := 1"],
    ["an `if` on the line of `do=`", " if a then n := 0\n  ▸m := 1"],
    [
      "an `if` whose body is on lines of its own",
      "\n  if a then\n    n := 0\n    m := 1\n  ▸k := 2",
    ],
    [
      "an `if` on the line of `do=` whose body is below it",
      " if a then\n      n := 0\n  ▸m := 1\n                         k := 2",
    ],
    [
      "an `if` on the line of `do=`, aligned with it",
      " if a then\n                               n := 0\n                            ▸m := 1",
    ],
    [
      "a `for` on the line of `do=`, aligned with it",
      " for e in events\n                               n := 0\n                            ▸m := 1",
    ],
    ["an `else`", "\n  if a then n := 0\n  else n := 1\n  ▸m := 1"],
    ["an `else if`", "\n  if a then n := 0\n  else if b then n := 1\n  ▸m := 1"],
    ["a `for`", "\n  for e in events n := n + 1\n  ▸m := 1"],
    [
      "a `for` over a `match`",
      "\n  for e in events match e with\n    | Added -> n := 1\n    | Gone -> n := 2\n  ▸m := 1",
    ],
    [
      "the last arm of a `match`",
      "\n  match o with\n    | None -> n := 0\n    | Some(x) -> n := x\n  ▸m := 1",
    ],
    ["a `match` on one line", "\n  match o with | None -> n := 0 | Some(x) -> n := x\n  ▸m := 1"],
    [
      "an `if` in an arm",
      "\n  match o with\n    | None -> if a then n := 0\n      ▸m := 1\n    | Some(x) -> ()",
    ],
    ["an `if` in braces", "\n  for e in events {\n    if a then n := 0\n    ▸m := 1\n  }"],
    ["a statement after a `;`", "\n  if a then n := 0;\n  ▸m := 1"],
    ["a line that starts with a `;`", "\n  if a then n := 0\n  ; ▸m := 1"],
    ["each of two bodies", "\n  if a then\n    if b then n := 0\n    ▸m := 1\n  ▸k := 2"],
    [
      "each of two in a row",
      "\n  if a then { if b then n := 0\n    ▸m := 1 }\n  if a then k := 0\n  ▸let x = 2",
    ],
  ])("is warned of after %s", (_, body) => {
    expectWarnedAtMarks(body);
  });

  it.each([
    ["deeper than the `if`", "\n  if a then n := 0\n    m := 1"],
    [
      "deeper than the `if`, left of the first statement",
      "\n  if a then\n      n := 0\n    m := 1",
    ],
    ["with the first statement, on lines of their own", "\n  if a then\n    n := 0\n    m := 1"],
    [
      "with the first statement, below the line of an `else if`",
      "\n  if a then n := 0\n  else if b then\n    n := 1\n    m := 1",
    ],
    [
      "with the first statement, below an arm's `if`",
      "\n  match o with\n    | None -> if a then\n        n := 0\n        m := 1\n    | Some(x) -> ()",
    ],
    [
      "with the first statement of an arm below its `match`",
      "\n  match o with\n    | None -> ()\n    | Some(x) -> n := x\n                 m := 1",
    ],
    [
      "with the first statement of an `else` left of its `if`",
      "\n  match o with | None -> if a then n := 0\n    else n := 1\n         m := 1",
    ],
    ["on the same line", "\n  if a then n := 0; m := 1"],
    ["after a body in braces", "\n  if a then { n := 0 }\n  m := 1"],
    [
      "after a body in braces on lines of its own",
      "\n  if a then {\n  n := 0\n  m := 1\n  } else {\n  n := 1\n  }\n  k := 1",
    ],
    ["after the statement that goes on over lines", "\n  n :=\n  if a then 0\n  else 1\n  m := 1"],
  ])("is not warned of when it stands %s", (_, body) => {
    expectWarnedAtMarks(body);
  });

  it.each([
    ["the one of the outer `if`", "\n  if a then\n    if b then n := 0\n  ▸else n := 1"],
    [
      "the one of an `if` two levels out",
      "\n  if a then for e in events if b then n := 0\n  ▸else n := 1",
    ],
    [
      "the one of the outer `if`, on the line of `do=`",
      " if a then\n                               if b then n := 0\n                            ▸else n := 1",
    ],
  ])("is warned of for an `else` laid out as %s", (_, body) => {
    expectWarnedAtMarks(body);
  });

  it.each([
    ["under its own `if`", "\n  if a then\n    if b then n := 0\n    else n := 1"],
    ["under its own `if`, which ends a line", "\n  if a then if b then n := 0\n    else n := 1"],
    ["after an `if` that has one", "\n  if a then n := 0\n  else if b then n := 1\n  else n := 2"],
    ["after a body in braces", "\n  if a then {\n    if b then n := 0\n  } else n := 1"],
  ])("is not warned of for an `else` %s", (_, body) => {
    expectWarnedAtMarks(body);
  });

  it.each([
    ["if", "\n  if a then n := 0\n  ▸m := 1", "its `then`", "then { … }"],
    ["if", "\n  if a then { n := 0 } else n := 1\n  ▸m := 1", "its `else`", "else { … }"],
    ["for", "\n  for e in events n := 0\n  ▸m := 1", "its body", "for … in … { … }"],
    ["match", "\n  match o with | _ -> n := 0\n  ▸m := 1", "its last arm", "| … -> { … }"],
  ])("says which `%s` takes it, and both ways to write what is meant", (keyword, body, part, braced) => {
    const [message] = expectWarnedAtMarks(body);
    expect(message).toBe(
      `This statement is laid out after the \`${keyword}\` at 10:3, but ${part} has no braces and ` +
        `takes it. To end the \`${keyword}\` before it, write \`${braced}\`. To keep it in the ` +
        `\`${keyword}\`, indent it deeper than the \`${keyword}\``,
    );
  });

  it("says which `if` an `else` is laid out for, and which one takes it", () => {
    expect(expectWarnedAtMarks("\n  if a then\n    if b then n := 0\n  ▸else n := 1")).toEqual([
      "This `else` is laid out as that of the `if` at 10:3, but the `if` at 11:5 takes it. To give " +
        "it to the `if` at 10:3, write that one as `then { … }`",
    ]);
  });
});
