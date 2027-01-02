import { readFileSync } from "node:fs";
import { runFixFromTest, testFile } from "@kumikijs/cli";
import { regression } from "@kumikijs/examples";
import { beforeAll, describe, expect, it } from "vitest";
import { writeSource } from "./helpers/load.ts";
import { editedIn } from "./helpers/source.ts";

const EXAMPLE = regression("tile-test-content-fields");
const SOURCE = readFileSync(EXAMPLE, "utf8");

/** Write `source` to a scratch file and run its test named `test`. */
async function runSource(test: string, source: string) {
  const path = writeSource(`tile-test-content-fields/${test}`, source);
  const results = await testFile(path);
  const result = results.find((r) => r.name === test);
  if (!result) throw new Error(`no result for ${test}`);
  return { path, result };
}

/** The example with the first `from` in the definition `at` starts replaced by `to`. */
const edited = (at: string, from: string, to: string): string =>
  editedIn(SOURCE, [at], from, to).source;

/** The example with one literal of one test's `expect` replaced. */
async function runWith(test: string, from: string, to: string) {
  // Anchored at the test's own `expect =`, so neither another test's identical line nor this test's `given` is the one edited.
  const source = editedIn(SOURCE, [`test ${test} =`, "expect ="], from, to).source;
  return (await runSource(test, source)).result;
}

describe("a tile-test compares the fields its expected node states", () => {
  // Each case below starts from a test that passes as written: the example states only what its tiles render, and what it leaves out (the placeholder `Name` renders, `Go`'s `{variant: …}`, `People`'s keys) is not compared.
  let asWritten: Map<string, boolean>;
  beforeAll(async () => {
    asWritten = new Map((await testFile(EXAMPLE)).map((r) => [r.name, r.pass]));
  });

  it.each([
    ["pic-src", '"/avatar.png"', '"/WRONG.png"', "image.src", "/WRONG.png", "/avatar.png"],
    ["nav-to", '"/home"', '"/WRONG"', "link.to", "/WRONG", "/home"],
    ["agree-checked", "value=true", "value=false", "check.value", false, true],
    ["name-field", '"Grace"', '"WRONG"', "input.value", "WRONG", "Grace"],
    [
      "size-options",
      ', {label: "L", value: "l"}]',
      "]",
      "select.options",
      [{ label: "S", value: "s" }],
      [
        { label: "S", value: "s" },
        { label: "L", value: "l" },
      ],
    ],
    ["card-children", 'to="/home"', 'to="/WRONG"', "column[1].to", "/WRONG", "/home"],
    ["pic-src", 'alt="avatar"', 'alt="WRONG"', "image.alt", "WRONG", "avatar"],
    ["card-children", 'alt="avatar"', 'alt="WRONG"', "column[0].alt", "WRONG", "avatar"],
    ["go-disabled", "disabled=true", "disabled=false", "button.disabled", false, true],
    ["close-aria", '"Close"', '"WRONG"', "button.aria-label", "WRONG", "Close"],
    ["close-block-aria", '"Close"', '"WRONG"', "button.aria-label", "WRONG", "Close"],
    ["label-block", '"Name"', '"WRONG"', "label.text", "WRONG", "Name"],
  ])("fails %s when %s is written %s, at %s", async (test, from, to, diffAt, exp, act) => {
    expect(asWritten.get(test)).toBe(true);
    const r = await runWith(test, from, to);
    expect(r.pass).toBe(false);
    expect(r.diffAt).toBe(diffAt);
    expect(r.leaf).toEqual({ expected: exp, actual: act });
  });

  it.each([
    ["check()", "check(value=lit)", "value"],
    ["switch()", "switch(value=lit)", "value"],
    ["editable()", 'editable(text=if lit then "x" else "")', "text"],
  ])("takes %s for the state the tile has when it is given none", async (bare, given, field) => {
    const source = `slot lit : Bool = false
tile Bare  = ${bare}
tile Given = ${given}
test none  = tile-test Bare given={slots: {}} expect=${given.replace("lit", "false")}
test off   = tile-test Given given={slots: {lit: false}} expect=${bare}
test is-lit = tile-test Given given={slots: {lit: true}} expect=${bare}
app A
  caps = []
  routes = {"/" -> Bare}
  init = []
`;
    const path = writeSource(`tile-test-content-fields/${bare}`, source);
    const results = await testFile(path);
    expect(results.map((r) => [r.name, r.pass])).toEqual([
      ["none", true],
      ["off", true],
      ["is-lit", false],
    ]);
    expect(results[2]?.diffAt).toBe(`${bare.slice(0, -2)}.${field}`);
  });

  it("fails a disabled expectation against an enabled button, past the {…} block", async () => {
    // `go-disabled` states `{variant: "primary"}` where `Go` renders "ghost"; the block is styling, so the first difference is the argument.
    const source = edited("tile Go", "disabled=true", "disabled=false");
    const { result } = await runSource("go-disabled", source);
    expect(result.pass).toBe(false);
    expect(result.diffAt).toBe("button.disabled");
    expect(result.leaf).toEqual({ expected: true, actual: false });
    const { result: unstated } = await runSource(
      "go-disabled",
      edited("tile Go", ", disabled=true)", ")"),
    );
    expect(unstated.diffAt).toBe("button.disabled");
    expect(unstated.leaf).toEqual({ expected: true, actual: undefined });
  });

  it("passes a for with an implicit key against rows keyed by id", () => {
    expect(asWritten.get("people-list")).toBe(true);
  });

  it.each([
    [
      "the compared fields",
      "nav-to",
      '"/home"',
      '"/WRONG"',
      'link("Home", to="/WRONG")',
      'link("Home", to="/home")',
    ],
    [
      "an aria attribute the way the source spells it",
      "close-aria",
      '"Close"',
      '"WRONG"',
      'button("x", aria-label="WRONG")',
      'button("x", aria-label="Close")',
    ],
    [
      "a toggle's checked state as its value argument",
      "agree-checked",
      "value=true",
      "value=false",
      "check(value=false)",
      "check(value=true)",
    ],
    [
      "only the stated fields of a node that carries more",
      "name-field",
      '"Grace"',
      '"WRONG"',
      'input(value="WRONG")',
      'input(value="Grace")',
    ],
  ])("prints %s on the expected / actual lines", async (_what, test, from, to, expected, actual) => {
    const r = await runWith(test, from, to);
    expect(r.expected).toBe(expected);
    expect(r.actual).toBe(actual);
  });
});

describe("kumiki fix --auto-patch on a tile-test field", () => {
  it("proposes nothing for a non-text leaf", async () => {
    const { path } = await runSource(
      "agree-checked",
      edited("test agree-checked =", "value=true", "value=false"),
    );
    const out = await runFixFromTest(path, "agree-checked", false);
    expect(out).toMatchObject({ status: "no-patch", reason: "tile-leaf-not-text" });
  });

  it("proposes the tile's literal for a text leaf", async () => {
    const { path } = await runSource("nav-to", edited("tile Nav", 'to="/home"', 'to="/hom"'));
    const out = await runFixFromTest(path, "nav-to", false);
    if (out.status !== "proposed") throw new Error(`no proposal: ${JSON.stringify(out)}`);
    expect(out.patch.apply(readFileSync(path, "utf8"))).toContain(
      'tile Nav   = link(text="Home", to="/home")',
    );
  });
});
