import { describe, expect, it } from "vitest";
import { checkSource } from "./helpers/diagnostics.ts";
import { withApp } from "./helpers/programs.ts";

const warned = (defs: string): string[] =>
  checkSource(withApp(defs))
    .filter((e) => e.code === "W0227")
    .map((e) => `${e.severity} ${e.pos.line}:${e.pos.col}`);

const over = (type: string, row: string, defs = ""): string => `type Item = {id: Int, name: Text}
type Shape = Dot | Circle(Int)
type Plain = On | Off
slot xs : List(${type}) = []
${defs}
tile App = column(for x in xs ${row})`;

describe("a transition on the rows of a `for`", () => {
  it("is reported at the `for` when a record is all that tells the rows apart", () => {
    const [found] = checkSource(withApp(over("Item", 'text(x.name) {transition: "fade"}'))).filter(
      (e) => e.code === "W0227",
    );
    expect(found).toMatchObject({
      kind: "transition-without-key",
      severity: "warning",
      pos: { line: 6, col: 19 },
    });
    expect(found?.message).toContain("{key: x.id.show}");
  });

  it.each([
    ["a variant with a payload", "Shape"],
    ["an option", "Option(Int)"],
    ["a list of records", "List(Item)"],
    ["a map", "Map(Text, Int)"],
  ])("is reported for %s, which shows a part of itself", (_, type) => {
    expect(warned(over(type, 'text("row") {transition: "fade"}'))).toHaveLength(1);
  });

  it.each([
    [
      "the tile the row calls",
      "Row(x)",
      'tile Row in=Item = card(text($1.name)) {transition: "fade"}',
    ],
    ["a branch of the row", 'when(x.id > 0, text(x.name) {transition: "fade"})', ""],
  ])("is reported where %s has it", (_, row, defs) => {
    expect(warned(over("Item", row, defs))).toHaveLength(1);
  });

  it.each([
    ["the row has a key", over("Item", 'text(x.name) {transition: "fade", key: x.id.show}')],
    ["the element shows all of itself", over("Text", 'text(x) {transition: "fade"}')],
    ["a variant has no payload", over("Plain", 'text(x.show) {transition: "fade"}')],
    ["the row has no transition", over("Item", "text(x.name)")],
    [
      "only a tile inside the row has one",
      over("Item", 'card(when(x.id > 0, text(x.name) {transition: "fade"}))'),
    ],
    [
      "the list is written out",
      'tile App = column(for x in [{id: 1}, {id: 2}] text(x.id.show) {transition: "fade"})',
    ],
  ])("is not reported when %s", (_, defs) => {
    expect(warned(defs)).toEqual([]);
  });
});
