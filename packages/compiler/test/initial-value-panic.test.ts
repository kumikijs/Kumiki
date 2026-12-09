import type { AppShape } from "@kumikijs/runtime";
import { describe, expect, it } from "vitest";
import { compileOrFail, loadApp } from "./helpers/module.ts";
import { LOAD_EFFECT, withApp } from "./helpers/programs.ts";

/** A program with the slot `n : <slot>` and `init = [<init>]`, over the effect `load`. */
const program = (slot: string, init = ""): string =>
  withApp(`${LOAD_EFFECT}\nslot n : ${slot}\ntile App = column(text(n.show))`, {
    caps: "storage.read",
    init,
  });

describe("a slot's initial value in the compiled module", () => {
  it("is the slot's value once the app object is built", async () => {
    const app = await loadApp<AppShape>(program("Int = [1, 2][1]"));

    expect(app.slots.n).toEqual({ value: 2 });
  });

  it("that panics leaves the app object built, and the slot holding the panic in its value's place", async () => {
    const app = await loadApp<AppShape>(program("Int = [1, 2][5]"));

    expect(app.slots.n).toEqual({ value: undefined, thrown: expect.any(Error) });
    expect(app.slots.n).toMatchObject({
      thrown: {
        message: "Index 5 is out of range for a List of length 2",
        location: 'slot "n"',
      },
    });
  });

  it.each([
    ["Int = [1, 2][1]", { n: 2 }],
    ["Int = [1, 2][5]", {}],
  ])("leaves the app's live values holding the slot only when it has a value: %s", async (slot, live) => {
    const app = await loadApp<AppShape>(program(slot));

    expect(app.live).toStrictEqual(live);
  });

  it.each([
    "Int = -1",
    'Text = "x"',
    "Bool = true",
    "List(Int) = [1, 2]",
    "Set(Int) = [1]",
    'Map(Text, Int) = {"a": 1}',
    '{a: Int, b: Text} = {a: 1, b: "x"}',
    'Tuple(Int, Text) = (1, "x")',
    "Option(Int) = Some(1)",
  ])("is written as its value when it is built of literals alone: %s", (slot) => {
    expect(compileOrFail(program(slot))).not.toContain("_s.slotInitial(");
  });
});

describe("an app.init entry's arguments in the compiled module", () => {
  it("are the entry's once the app object is built", async () => {
    const app = await loadApp<AppShape>(program("Int = 0", 'load(["a", "b"][1])'));

    expect(app.init).toEqual([{ effect: "load", args: ["b"] }]);
  });

  it("that panic leave the app object built, and the entry holding the panic in their place", async () => {
    const app = await loadApp<AppShape>(program("Int = 0", 'load(["a"][3])'));

    expect(app.init).toEqual([
      {
        effect: "load",
        thrown: expect.objectContaining({
          message: "Index 3 is out of range for a List of length 1",
        }),
      },
    ]);
  });

  it.each([
    ['load("a")', '{ effect: "load", args: ["a"] }'],
    ["load(n)", '{ effect: "load", args: [_live["n"]] }'],
  ])("are written as they are when they are built of literals and names alone: %s", (init, js) => {
    expect(compileOrFail(program('Text = "a"', init))).toContain(js);
  });
});
