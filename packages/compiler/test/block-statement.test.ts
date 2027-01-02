import { describe, expect, it } from "vitest";
import { codesOf } from "./helpers/diagnostics.ts";
import { loadReducer } from "./helpers/module.ts";
import { withReducer } from "./helpers/programs.ts";

const SLOTS = `slot n : Int = 0
slot m : Int = 0
slot flag : Bool = true
slot xs : List(Int) = []`;

/** What the slots a reducer wrote hold after it ran once with `body` as its `do=`. */
async function writes(body: string): Promise<Record<string, unknown>> {
  const src = withReducer(SLOTS, body);
  expect(codesOf(src)).toEqual([]);
  const { slots } = (await loadReducer(src, "r")).apply({ n: 0, m: 0, flag: true, xs: [] }, {});
  return slots;
}

describe("a block where a statement stands", () => {
  it.each<[where: string, body: string, slots: Record<string, unknown>]>([
    ["as the whole body", "{ n := 1\n  m := 2 }", { n: 1, m: 2 }],
    ["as the whole body, on lines of its own", "{\n  n := 1\n  m := 2\n}", { n: 1, m: 2 }],
    ["as the whole body, in one line", "{ n := 1; m := 2; }", { n: 1, m: 2 }],
    ["after another statement", "n := 1\n{ m := 2 }", { n: 1, m: 2 }],
    ["after another statement and a `;`", "n := 1; { m := 2 }", { n: 1, m: 2 }],
    ["before another statement", "{ n := 1 }\nm := 2", { n: 1, m: 2 }],
    ["beside another one", "{ n := 1 } { m := 2 }", { n: 1, m: 2 }],
    ["in a block", "{ { n := 1 }\n  { { m := 2 } } }", { n: 1, m: 2 }],
    [
      "after the braces of an `if`",
      "if flag then { n := 1 } else { n := 2 }\n{ m := 2 }",
      { n: 1, m: 2 },
    ],
    [
      "in a branch without braces",
      "\n  if flag then n := 1\n    { m := 2 }\n  else n := 3",
      { n: 1, m: 2 },
    ],
    [
      "in an arm",
      "match Some(1) with\n| Some(v) -> n := v; { m := 2 }\n| None -> n := 3",
      { n: 1, m: 2 },
    ],
    [
      "around a match, whose last arm it ends",
      "{ match Some(1) with | Some(v) -> n := v | None -> () }\nm := 2",
      { n: 1, m: 2 },
    ],
    [
      "in a loop",
      "for x in [1, 2, 3] { { xs := xs.push(x) } { let y = x; n := y } }",
      { xs: [1, 2, 3], n: 3 },
    ],
    ["with nothing in it", "{ }\nn := 1", { n: 1 }],
  ])("runs in order %s", async (_, body, slots) => {
    expect(await writes(body)).toMatchObject(slots);
  });

  it("keeps a `let` of the same name apart from the one around it", async () => {
    const body = "let v = 1\n{ let v = 2\n  n := v }\nm := v";
    expect(await writes(body)).toMatchObject({ n: 2, m: 1 });
  });
});
