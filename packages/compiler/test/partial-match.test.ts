import { describe, expect, it } from "vitest";
import {
  builtSummariesOf,
  checkSource,
  codesOf,
  partialMatchMessage,
  pointedDiagnosticsOf,
} from "./helpers/diagnostics.ts";
import { renderedRoot } from "./helpers/module.ts";
import { withApp, withButtonApp, withReducer, withRoot } from "./helpers/programs.ts";

const NINE = Array.from({ length: 9 }, (_, i) => `V${i}`);

const DEFS = `type State = Idle | Busy | Failed(Text)
type Wide = ${NINE.join(" | ")} | Last
slot s : State       = Failed("offline")
slot o : Option(Int) = None
slot w : Wide        = Last
slot b : Bool        = true
slot n : Int         = 0`;

const inReducer = (body: string): string => withReducer(DEFS, body);
const inTile = (body: string): string => withButtonApp(`${DEFS}\ntile T = ${body}`);

describe("a tile or statement match whose arms leave a value out", () => {
  it.each([
    [
      "statement",
      inReducer("match s with | Idle -> n := 1 | Busy -> n := 2"),
      "State",
      ["Failed(_)"],
    ],
    ["tile", inTile('match s with | Idle -> text("idle")'), "State", ["Busy", "Failed(_)"]],
    ["statement", inReducer("match o with | Some(v) -> n := v"), "Option(Int)", ["None"]],
    [
      "tile",
      inTile('match (o, s) with | (Some(_), _) -> text("x") | (None, Idle) -> text("y")'),
      "Tuple(Option(Int), State)",
      ["(None, Busy)", "(None, Failed(_))"],
    ],
  ] as const)("is a warning at a %s match that names them", (form, src, type, values) => {
    expect(pointedDiagnosticsOf(src)).toEqual([
      {
        code: "W0232",
        message: partialMatchMessage(form, type, values.join(", ")),
        text: expect.stringMatching(/^match /),
      },
    ]);
    expect(checkSource(src)).toEqual([
      expect.objectContaining({ severity: "warning", missingArms: values }),
    ]);
    expect(builtSummariesOf(src)).toEqual([]);
  });

  it("names up to eight values, and then carries no list a repair could be complete from", () => {
    const [warning, ...rest] = checkSource(inReducer("match w with | Last -> n := 1"));
    expect(rest).toEqual([]);
    expect(warning?.message).toBe(
      partialMatchMessage("statement", "Wide", `${NINE.slice(0, 8).join(", ")}, among others`),
    );
    expect(warning).not.toHaveProperty("missingArms");
  });

  it.each([
    [
      "an arm for each",
      inTile("match s with | Idle -> () | Busy -> () | Failed(why) -> text(why)"),
    ],
    ["`_` that shows nothing", inTile('match s with | Idle -> text("idle") | _ -> ()')],
    ["`_` that does nothing", inReducer("match s with | Idle -> n := 1 | _ -> ()")],
    ["a name for the rest", inReducer("match s with | Idle -> n := 1 | other -> s := other")],
  ])("says nothing of a match with %s", (_, src) => {
    expect(codesOf(src)).toEqual([]);
  });

  it("says nothing where the type of what is matched cannot be decided", () => {
    const src = inReducer('match {v: o.get}["v" + ""] with | Idle -> n := 1');
    expect(codesOf(src)).toEqual([]);
  });
});

describe("`()` where a tile is written", () => {
  type Node = { kind: string; children?: Node[] };
  const kindsIn = async (src: string): Promise<(string | undefined)[] | undefined> =>
    (await renderedRoot<Node>(src, { prefix: "tile-nothing" })).children?.map((c) => c?.kind);

  it.each([
    ["a match arm", 'match s with | Idle -> text("idle") | _ -> ()', 0],
    ["the `else` of an `if`", 'if n > 0 then text("some") else ()', 0],
    ["the `then` of an `if`", 'if n > 0 then () else text("none")', 1],
  ])("is no node in %s", async (_, child, texts) => {
    expect(await kindsIn(withRoot(`text("before"), ${child}`, DEFS))).toEqual(
      Array.from({ length: 1 + texts }, () => "text"),
    );
  });

  it("is a tile's whole body, placed anywhere one is", async () => {
    const defs = `${DEFS}\ntile None-yet = ()`;
    expect(await kindsIn(withRoot('text("before"), None-yet', defs))).toEqual(["text"]);
    expect(await kindsIn(withApp(`${defs}\ntile App = None-yet`))).toEqual([]);
  });
});
