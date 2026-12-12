import type { TileNode } from "@kumikijs/runtime";
import { describe, expect, it } from "vitest";
import { codesOf } from "./helpers/diagnostics.ts";
import { renderedRoot } from "./helpers/module.ts";
import { withApp } from "./helpers/programs.ts";

// Rendering `.get` panics on a `None` or an `Err`, so each slot bound below holds a `Some` or an `Ok`.
const DEFS = `type Pick = Some(Int) | None
type Maybe(T) = Some(T) | None
type Outcome = Ok(Float) | Err(Text)
type Day = Some(Time) | None
type Order = {pick: Pick}
type Skipped = Some(Int) | Skip
slot p : Pick = Some(1)
slot q : Maybe(Int) = Some(1)
slot r : Outcome = Ok(0.5)
slot d : Day = Some(Time.now)
slot o : Order = {pick: Some(1)}
slot s : Skipped = Skip`;

type InputNode = Extract<TileNode, { kind: "input" }>;

const inputTile = (bind: string, type: string) =>
  withApp(`${DEFS}\ntile App = input(type="${type}", bind=${bind})`);

describe("an input bound through .get on a program's own union that reads as an Option or a Result", () => {
  it.each([
    ["p.get", "number", "Int", "4", 4],
    ["q.get", "number", "Int", "4", 4],
    ["r.get", "number", "Float", "2.5", 2.5],
    ["o.pick.get", "number", "Int", "4", 4],
    ["d.get", "date", "Time", "2026-03-04", new Date(2026, 2, 4).getTime()],
  ])("reads %s on a %s field as the %s its payload is", async (bind, type, as, text, value) => {
    const { parse } = await renderedRoot<InputNode>(inputTile(bind, type));
    expect(parse?.as).toBe(as);
    expect(parse?.read(text)).toEqual({ _tag: "Some", _0: value });
  });

  // A union that reads as neither has no `.get` to bind through.
  it("leaves a bind through .get on a union that reads as neither to E0108", () => {
    expect(codesOf(inputTile("s.get", "number"))).toEqual(["E0108"]);
  });
});
