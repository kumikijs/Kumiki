// A test's `given.slots` seed is evaluated against the declared slot values, not against what the
// test run before it left. The generated tests are run in order, because the bug is in the order.

import type { TestResult } from "@kumikijs/runtime";
import { describe, expect, it } from "vitest";
import { compileOrFail, importModule, LOADABLE } from "./helpers/module.ts";

const SRC = `slot at : Text = ""
slot n  : Int  = 0

reducer plen on=ui.click(LenBtn) do= n := at.length

tile LenBtn = button(text="len")
tile Shown  = text(at)
tile App    = column(LenBtn, Shown)

app P
    caps   = []
    routes = {"/" -> App, "/404" -> App}
    init   = []

test leaves-at =
    reducer-test plen
        given  = {slots: {at: "abcdef"}, event: {type: ui.click, target: LenBtn}}
        expect = {slots: {n: 6}}
test seed-reads-at =
    reducer-test plen
        given  = {slots: {at: at + "x"}, event: {type: ui.click, target: LenBtn}}
        expect = {slots: {n: 1}}
test mocked-seed-reads-at =
    reducer-test plen
        given  = {slots: {at: at + "x"}, event: {type: ui.click, target: LenBtn}, mocks: {}}
        expect = {slots: {n: 1}}
test tile-seed-reads-at =
    tile-test Shown
        given  = {slots: {at: at + "x"}}
        expect = text("x")
test seed-reads-route =
    reducer-test plen
        given  = {slots: {at: route.hash.get-or("x")}, event: {type: ui.click, target: LenBtn}}
        expect = {slots: {n: 1}}
test expect-reads-the-seed =
    reducer-test plen
        given  = {slots: {at: "abcd"}, event: {type: ui.click, target: LenBtn}}
        expect = {slots: {n: at.length}}`;

type GeneratedTest = { name: string; run: () => TestResult };

/** Runs the tests named in `names` in order, on one fresh app, and returns the last one's result. */
async function runInOrder(names: string[]): Promise<TestResult> {
  const mod = await importModule<{ default: { _tests: GeneratedTest[] } }>(
    compileOrFail(SRC, { ...LOADABLE, includeTests: true }),
    "test-seed-order",
  );
  const tests = new Map(mod.default._tests.map((t) => [t.name, t]));
  let last: TestResult | undefined;
  for (const name of names) {
    const t = tests.get(name);
    if (!t) throw new Error(`no test ${name}`);
    last = t.run();
  }
  if (!last) throw new Error("no test run");
  return last;
}

describe("a test's given.slots seed", () => {
  it.each([
    ["a reducer-test", "seed-reads-at"],
    ["a reducer-test with mocks", "mocked-seed-reads-at"],
    ["a tile-test", "tile-seed-reads-at"],
  ])("in %s reads a slot's declared value, not what the test before it left", async (_, name) => {
    expect(await runInOrder(["leaves-at", name])).toMatchObject({ name, pass: true });
  });

  it("reads the empty route when it is the first test the app runs", async () => {
    expect(await runInOrder(["seed-reads-route"])).toMatchObject({
      name: "seed-reads-route",
      pass: true,
    });
  });

  it("is what the rest of the test reads: expect sees the seeded value", async () => {
    expect(await runInOrder(["leaves-at", "expect-reads-the-seed"])).toMatchObject({
      name: "expect-reads-the-seed",
      pass: true,
    });
  });
});
