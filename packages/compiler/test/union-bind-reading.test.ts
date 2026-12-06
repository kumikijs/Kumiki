import type { TileNode } from "@kumikijs/runtime";
import { describe, expect, it } from "vitest";
import { renderedRoot } from "./helpers/module.ts";
import { withApp } from "./helpers/programs.ts";

const DEFS = `type Pick = Some(Int) | Skip
type Maybe(T) = Some(T) | Gone
type Outcome = Ok(Float) | Fail
type Day = Some(Time) | Unset
type Order = {pick: Pick}
type Mixed = Some(Int) | Ok(Int) | Neither
slot p : Pick = Some(1)
slot q : Maybe(Int) = Gone
slot r : Outcome = Fail
slot d : Day = Unset
slot o : Order = {pick: Skip}
slot m : Mixed = Neither`;

type InputNode = Extract<TileNode, { kind: "input" }>;

const inputOn = (bind: string, type: string) =>
  renderedRoot<InputNode>(withApp(`${DEFS}\ntile App = input(type="${type}", bind=${bind})`));

describe("an input bound through .get on a program's own union", () => {
  it.each([
    ["p.get", "number", "Int", "4", 4],
    ["q.get", "number", "Int", "4", 4],
    ["r.get", "number", "Float", "2.5", 2.5],
    ["o.pick.get", "number", "Int", "4", 4],
    ["d.get", "date", "Time", "2026-03-04", new Date(2026, 2, 4).getTime()],
  ])("reads %s on a %s field as the %s its payload is", async (bind, type, as, text, value) => {
    const { parse } = await inputOn(bind, type);
    expect(parse?.as).toBe(as);
    expect(parse?.read(text)).toEqual({ _tag: "Some", _0: value });
  });

  it("reads nothing through a union that names Some and Ok both", async () => {
    expect((await inputOn("m.get", "number")).parse).toBeUndefined();
  });
});
