import { readFileSync } from "node:fs";
import { fixCmd, lockDef } from "@kumikijs/cli";
import { check, lex, parse } from "@kumikijs/compiler";
import { describe, expect, it } from "vitest";
import { applyFixPlan, planFix } from "../src/fix.ts";
import { printed } from "./helpers/console.ts";
import { APP_A, seed } from "./helpers/files.ts";

const TYPES = `type State = Idle | Busy | Failed(Text)
slot s : State       = Idle
slot o : Option(Int) = None
slot n : Int         = 0
tile Go = button(text="go")
`;

const withTile = (body: string): string => `${TYPES}tile App =${body}\n${APP_A}`;
const withBody = (body: string): string =>
  `${TYPES}reducer go on=ui.click(Go) do= ${body}\ntile App = column(Go)\n${APP_A}`;

const PARTIAL_TILE = withTile(` match s with
  | Idle -> text("idle")`);

const codesIn = (source: string): string[] => check(parse(lex(source))).map((d) => d.code);

describe("the arms `kumiki fix` adds to a match that leaves values out", () => {
  it.each([
    [
      "on lines of their own, above a first arm that has one",
      PARTIAL_TILE,
      withTile(` match s with
  | Busy -> ()
  | Failed(_) -> ()
  | Idle -> text("idle")`),
    ],
    [
      "beside a first arm that does not",
      withBody("match o with | Some(v) -> n := v"),
      withBody("match o with | None -> () | Some(v) -> n := v"),
    ],
    [
      "past the match its scrutinee holds",
      withBody(
        "match match o with | Some(_) -> Idle | None -> s with | Idle -> n := 1 | Busy -> ()",
      ),
      withBody(
        "match match o with | Some(_) -> Idle | None -> s with | Failed(_) -> () | Idle -> n := 1 | Busy -> ()",
      ),
    ],
    [
      "to a match in an arm of another, and to that one",
      withBody(`match o with
        | Some(v) -> match s with
          | Busy -> n := v`),
      withBody(`match o with
        | None -> ()
        | Some(v) -> match s with
          | Idle -> ()
          | Failed(_) -> ()
          | Busy -> n := v`),
    ],
    [
      "as patterns of a tuple",
      withBody("match (o, s) with | (Some(v), _) -> n := v | (_, Idle) -> n := 0"),
      withBody(
        "match (o, s) with | (None, Busy) -> () | (None, Failed(_)) -> () | (Some(v), _) -> n := v | (_, Idle) -> n := 0",
      ),
    ],
  ])("go %s", (_, source, repaired) => {
    const file = seed(source);
    expect(applyFixPlan(file, "W0232").blocked).toBeUndefined();
    expect(readFileSync(file, "utf8")).toBe(repaired);
    expect(codesIn(repaired)).toEqual([]);
  });

  it("keep the line breaks the file has", () => {
    const file = seed(PARTIAL_TILE.replaceAll("\n", "\r\n"));
    applyFixPlan(file, "W0232");
    expect(readFileSync(file, "utf8")).toContain("\r\n  | Busy -> ()\r\n  | Failed(_) -> ()\r\n");
  });

  it("are not planned where there are more values than the message names", () => {
    const tags = Array.from({ length: 10 }, (_, i) => `V${i}`);
    const file = seed(`type Wide = ${tags.join(" | ")}
slot w : Wide = V0
tile App = match w with | V0 -> text("first")
${APP_A}`);
    const plan = planFix(file, "W0232");
    expect(plan.patches).toEqual([]);
    expect(plan.skipped.map((s) => s.reason)).toEqual(["w0232-more-values-than-named"]);
  });
});

describe("the repair of a warning", () => {
  it("is not planned unless its code is named, and is then said to be there", async () => {
    const file = seed(PARTIAL_TILE);
    expect(planFix(file, undefined).patches).toEqual([]);
    const { result, out, err } = await printed(() => fixCmd(file, true));
    expect([result, out]).toEqual([0, "no errors (1 warning)"]);
    expect(err).toContain(`repair W0232: kumiki fix ${file} W0232`);
    expect(readFileSync(file, "utf8")).toBe(PARTIAL_TILE);
  });

  it("is proposed once its code is, under the warning alone, and passes", async () => {
    const file = seed(PARTIAL_TILE);
    const { result, lines } = await printed(() => fixCmd(file, false, "W0232"));
    expect(result).toBe(0);
    expect(lines).toEqual([
      expect.stringContaining("warning W0232"),
      "  fix: add `| Busy -> ()` `| Failed(_) -> ()` to the match at 6:12 in tile.App",
    ]);
  });

  it("is written beside an error it has nothing to do with, which is still what fails", async () => {
    const source = withTile(` column(Missing, match s with | Idle -> text("idle"))`);
    const file = seed(source);
    const dry = await printed(() => fixCmd(file, false, "W0232"));
    expect([dry.result, dry.err]).toEqual([1, expect.stringContaining("E0105")]);
    const { result, err } = await printed(() => fixCmd(file, true, "W0232"));
    expect([result, err]).toEqual([1, expect.stringContaining("E0105")]);
    expect(readFileSync(file, "utf8")).toContain("| Failed(_) -> () | Idle");
  });

  it("is held to another agent's lock, and the refusal fails the run", async () => {
    const file = seed(PARTIAL_TILE);
    lockDef(file, "agent:a", "tile.App");
    const { result, out, err } = await printed(() => fixCmd(file, true, "W0232"));
    expect([result, out]).toEqual([1, expect.stringContaining("auto-patch refused")]);
    expect(err).toContain("locked by agent:a");
    expect(readFileSync(file, "utf8")).toBe(PARTIAL_TILE);
  });
});
