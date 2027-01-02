import { findReferences, load, testFile } from "@kumikijs/cli";
import { regression } from "@kumikijs/examples";
import { beforeEach, describe, expect, it } from "vitest";
import { errorsOf } from "./helpers/diagnostics.ts";
import { renamed, seed, seedCopy } from "./helpers/files.ts";

const EXAMPLE = regression("capitalised-effect-references");

/** The example's definitions from its first test on; the header comment spells the renames. */
function tests(source: string): string {
  return source.slice(source.indexOf("\ntest "));
}

const referrers = (path: string, qname: string): string[] =>
  findReferences(load(path), qname).map((r) => r.qname);

describe("an expect.effects entry that names a capitalised effect", () => {
  let path: string;
  beforeEach(() => {
    path = seedCopy(EXAMPLE, "app.kumiki");
  });

  it.each([
    {
      qname: "effect.Archive",
      to: "Stash",
      naming: ["clearing-archives-the-list", "clearing-nothing-archives-it"],
      written: ['effects: [Stash(["Buy"])]', "effects: [Stash]"],
    },
    {
      qname: "effect.Archive",
      to: "stash",
      naming: ["clearing-archives-the-list", "clearing-nothing-archives-it"],
      written: ['effects: [stash(["Buy"])]', "effects: [stash]"],
    },
    {
      qname: "effect.persist",
      to: "Store",
      naming: ["adding-persists-the-list"],
      written: ['effects: [Store(["Buy"])]'],
    },
  ])("$qname -> $to: refs lists the tests before and after, and rename rewrites them", {
    timeout: 30_000,
  }, async ({ qname, to, naming, written }) => {
    const named = naming.map((t) => `test.${t}`);
    expect(referrers(path, qname)).toEqual(expect.arrayContaining(named));

    const source = renamed(path, qname, to);
    for (const entry of written) expect(tests(source)).toContain(entry);
    expect(errorsOf(source)).toEqual([]);
    expect((await testFile(path)).filter((r) => !r.pass)).toEqual([]);
    expect(referrers(path, `effect.${to}`)).toEqual(expect.arrayContaining(named));
  });

  it("renames a no-input effect written with empty parentheses to a lowercase name", {
    timeout: 30_000,
  }, async () => {
    // An `in=Unit` effect takes no argument, so `restore()` checks as `Restore()` did.
    const file = seed(`slot items : List(Text) = []

effect Restore cap=storage.read
               in=Unit
               out=Result(Option(Text), Text)
               map-request={key: "items", decode: Decoder.Text}

reducer restoreAll on=ui.click(RestoreBtn) do= emit Restore()

tile RestoreBtn = button(text="Restore") {id: "restore"}
tile App = column(RestoreBtn)

app NoInputEffect
    caps   = [storage.read]
    routes = {"/" -> App, "/404" -> App}
    init   = []

test restoring-reads-the-list =
    reducer-test restoreAll
        given  = {event: {type: ui.click, target: RestoreBtn}}
        expect = {effects: [Restore()]}
`);
    expect(referrers(file, "effect.Restore")).toContain("test.restoring-reads-the-list");

    const source = renamed(file, "effect.Restore", "restore");
    expect(tests(source)).toContain("effects: [restore()]");
    expect(errorsOf(source)).toEqual([]);
    expect((await testFile(file)).filter((r) => !r.pass)).toEqual([]);
  });
});
