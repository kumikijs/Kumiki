import { describe, expect, it } from "vitest";
import { compileOrFail, LOADABLE, loadApp, type ReducerShape } from "./helpers/module.ts";
import { withButtonApp } from "./helpers/programs.ts";

const SLOTS = `type Todo = {done: Bool}
slot a : Int = 1
slot b : Int = 0
slot xs : List(Int) = []
slot todos : Map(Text, Todo) = {}`;

/** A loop whose every pass reads `a` before it writes it. */
const LOOP = "for x in xs { b := a + x\n    a := b }";

const program = (body: string): string =>
  withButtonApp(`${SLOTS}\nreducer r on=ui.click(B) do=\n    ${body}`);

/** How the reducer `r` running `body` reads `slot`: through its own pending write, or live. */
function readOf(slot: string, body: string): "pending" | "live" | "both" | "none" {
  const js = compileOrFail(program(body), LOADABLE);
  const reducer = js.slice(js.indexOf('name: "r"'), js.indexOf("return { slots: _next"));
  const through = `Object.hasOwn(_next, "${slot}") ? _next["${slot}"] : _live["${slot}"]`;
  const pending = reducer.includes(through);
  const direct = reducer.replaceAll(through, "").includes(`_live["${slot}"]`);
  return pending ? (direct ? "both" : "pending") : direct ? "live" : "none";
}

/** The slots one run of the reducer `r` running `body` writes, over `live`. */
async function written(
  body: string,
  live: Record<string, unknown> = {},
): Promise<Record<string, unknown>> {
  const app = await loadApp<{ reducers: ReducerShape[]; live: object }>(program(body), "slot-read");
  Object.assign(app.live, live);
  const reducer = app.reducers.find((r) => r.name === "r");
  if (!reducer) expect.fail("the compiled module has no reducer named r");
  return reducer.apply({}, {}).slots;
}

describe("how a reducer reads a slot", () => {
  it("is off the live table, for a slot it nowhere writes", () => {
    expect(readOf("a", "b := a + 1")).toBe("live");
  });

  it.each([
    ["before the read", "a", "a := 2\n    b := a + 1"],
    ["after the read", "a", "b := a + 1\n    a := 2"],
    ["under a condition", "a", "if b > 0 then a := 2\n    b := a + 1"],
    ["in a loop's body", "a", LOOP],
    ["through a path into it", "todos", 'b := todos.size\n    todos["k"].done := true'],
  ])("is through its pending write, for a slot it writes %s", (_, slot, body) => {
    expect(readOf(slot, body)).toBe("pending");
  });

  it("is of what an earlier statement wrote", async () => {
    expect(await written("a := 2\n    b := a + 1")).toEqual({ a: 2, b: 3 });
  });

  it("is of the live value until the write, though the write comes later in the body", async () => {
    expect(await written("b := a + 1\n    a := 5", { a: 10 })).toEqual({ a: 5, b: 11 });
  });

  it("is of what the pass before wrote, in a loop that writes after it reads", async () => {
    expect(await written(LOOP, { a: 1, xs: [1, 2, 3] })).toEqual({ a: 7, b: 7 });
  });

  it("is of the live value, for a slot it nowhere writes", async () => {
    expect(await written("b := a + 1", { a: 41 })).toEqual({ b: 42 });
  });
});
