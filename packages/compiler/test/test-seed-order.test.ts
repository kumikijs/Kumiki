// Each case runs the named tests in order on one module: what one test leaves in the slot table
// only shows in the test after it.

import type { TestResult } from "@kumikijs/runtime";
import { describe, expect, it } from "vitest";
import { loadTests, runTest } from "./helpers/module.ts";

const SRC = `slot at : Text = ""
slot n  : Int  = 0

reducer plen on=ui.click(LenBtn)  do= n := at.length
reducer grow on=ui.click(GrowBtn) do= at := at + "y"

tile LenBtn  = button(text="len")
tile GrowBtn = button(text="grow")
tile Shown   = text(at)
tile Echo    = text(at + "y")
tile App     = column(LenBtn, GrowBtn, Shown, Echo)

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
    reducer-test grow
        given  = {slots: {at: "a"}, event: {type: ui.click, target: GrowBtn}}
        expect = {slots: {at: at + "y"}}
test mocked-expect-reads-the-seed =
    reducer-test grow
        given  = {slots: {at: "a"}, event: {type: ui.click, target: GrowBtn}, mocks: {}}
        expect = {slots: {at: at + "y"}}
test tile-expect-reads-the-seed =
    tile-test Echo
        given  = {slots: {at: "a"}}
        expect = text(at + "y")`;

/** Runs the tests named in `names` in order, on one fresh app, and returns the last one's result. */
async function runInOrder(names: string[]): Promise<TestResult> {
  const tests = await loadTests(SRC, "test-seed-order");
  let last: TestResult | undefined;
  for (const name of names) last = runTest(tests, name);
  if (!last) throw new Error("no test run");
  return last;
}

describe("a test's given.slots seed", () => {
  it.each([
    ["a reducer-test", "seed-reads-at"],
    ["a reducer-test with mocks", "mocked-seed-reads-at"],
    ["a tile-test", "tile-seed-reads-at"],
  ])("in %s reads a slot's declared value, not what the previous test left", async (_, name) => {
    expect(await runInOrder(["leaves-at", name])).toMatchObject({ name, pass: true });
  });

  it("reads the empty route when it is the first test the app runs", async () => {
    expect(await runInOrder(["seed-reads-route"])).toMatchObject({
      name: "seed-reads-route",
      pass: true,
    });
  });

  // `grow` writes the slot `expect` reads, so `at + "y"` is "ay" only when `expect` reads the
  // seeded table: "ayy" after the reducer's write, "abcdefy" before the reset.
  it.each([
    ["a reducer-test", "expect-reads-the-seed"],
    ["a reducer-test with mocks", "mocked-expect-reads-the-seed"],
    ["a tile-test", "tile-expect-reads-the-seed"],
  ])("in %s is what expect reads, before anything the test runs writes", async (_, name) => {
    expect(await runInOrder(["leaves-at", name])).toMatchObject({ name, pass: true });
  });
});
