import { findReferences, load } from "@kumikijs/cli";
import { describe, expect, it } from "vitest";
import { errorsOf } from "./helpers/diagnostics.ts";
import { renamed, seed } from "./helpers/files.ts";

const program = (decls: string, read: string): string => `type Color = Red | Blue
type Total = nominal Int
slot n : Int = 0
${decls}
reducer r on=ui.click(B) do= n := n + 1
tile B = button(text="x")
tile App = column(B, ${read})
app A
    caps   = []
    routes = {"/" -> App, "/404" -> App}
    init   = []
`;

const referrers = (file: string, qname: string): string[] =>
  findReferences(load(file), qname).map((r) => r.qname);

describe("a read of a value declared under a capitalised name", () => {
  it.each([
    ["slot.Red", "slot Red : Int = 0", "text(Red.show)", "text(red.show)"],
    ["slot.Sum", "slot Sum : Int = 0", "text(Sum.show)", "text(red.show)"],
    [
      "slot.Sum",
      "slot Sum : Option(Int) = None",
      "text(Sum.get-or(0).show)",
      "text(red.get-or(0).show)",
    ],
    ["slot.Sum", 'slot Sum : Text = ""', "text(Sum)", "text(red)"],
    ["slot.Sum", 'slot Sum : Text = ""', "input(bind=Sum)", "input(bind=red)"],
    ["fn.Red", "fn Red(x: Int) -> Int = x", "text(Red(n).show)", "text(red(n).show)"],
    ["fn.Sum", "fn Sum() -> Int = 1", "text(Sum().show)", "text(red().show)"],
  ])("is a reference to %s, declared as %s and read in %s", (qname, decl, read, after) => {
    const file = seed(program(decl, read), "app.kumiki");
    expect(referrers(file, qname)).toEqual(["tile.App"]);

    const source = renamed(file, qname, "red");
    expect(source).toContain(`tile App = column(B, ${after})`);
    expect(errorsOf(source)).toEqual([]);
  });

  it("is a local's where one has the name, and a type's where the member is the type's", () => {
    const file = seed(
      program(
        "slot Sum : Int = 0\nslot Total : Int = 0\nfn f(Sum: Int) -> Int = Sum + 1\nfn g(t: Total) -> Text = Total.show(t)",
        "text(f(1).show)",
      ),
      "app.kumiki",
    );
    expect(referrers(file, "slot.Sum")).toEqual([]);
    expect(referrers(file, "slot.Total")).toEqual([]);
    expect(referrers(file, "type.Total")).toEqual(["fn.g"]);
  });
});
