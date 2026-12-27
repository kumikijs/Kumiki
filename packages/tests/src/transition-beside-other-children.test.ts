import { describe, expect, it, onTestFinished } from "vitest";
import { followLink, mountApp } from "./helpers/dom.ts";
import { edited, program } from "./helpers/held-column.ts";
import { loadSource } from "./helpers/load.ts";

const FADE = `{transition: "fade"}`;
const PANEL = `tile Panel in=Text = box(text($1)) ${FADE}`;

describe("a child with a transition that comes and goes", () => {
  it.each<[string, string, string, number[]]>([
    [
      "one a `when` takes away",
      `heading("h"), when(not open, text("t") ${FADE}), text("end")`,
      "",
      [0, 2],
    ],
    [
      "one a `when` brings in",
      `heading("h"), when(open, text("t") ${FADE}), text("end")`,
      "",
      [0, -1, 1],
    ],
    ["the only child, taken away", `when(not open, text("t") ${FADE})`, "", []],
    [
      "one whose own tile writes the transition",
      `heading("h"), when(open, Panel("p")), text("end")`,
      PANEL,
      [0, -1, 1],
    ],
    [
      "one whose own tile writes the condition",
      `heading("h"), Shown() ${FADE}, text("end")`,
      `tile Shown = when(open, text("t"))`,
      [0, -1, 1],
    ],
    [
      "one of an `if` whose branches are of one kind",
      `if open then text("a") ${FADE} else text("b") ${FADE}, text("end")`,
      "",
      [-1, 1],
    ],
    [
      "one of an `if` whose branches call one tile",
      `if open then Panel("a") else Panel("b"), text("end")`,
      PANEL,
      [-1, 1],
    ],
    [
      "one of a tile that chooses between two",
      `Either(), text("end")`,
      `tile Either = if open then text("a") ${FADE} else text("b") ${FADE}`,
      [-1, 1],
    ],
    [
      "one of an `if` whose other branch has none",
      `if open then text("a") else text("b") ${FADE}, text("end")`,
      "",
      [-1, 1],
    ],
    [
      "one that stays while another goes",
      `text("a") ${FADE}, when(not open, text("b")), text("end")`,
      "",
      [0, 2],
    ],
  ])("%s leaves the others their elements", async (_, children, defs, from) => {
    const result = await edited(program(children, "open := true", defs));
    expect(result).toMatchObject({ from, sameColumn: true, diagnostics: [], errors: [] });
  });

  it("is drawn anew only where the branches differ, not where one call shows another value", async () => {
    const source = program(`Panel(if open then "a" else "b"), text("end")`, "open := true", PANEL);
    expect(await edited(source)).toMatchObject({ from: [0, 1], texts: ["a", "end"] });
  });

  it("leaves the branches of an `if` with no transition their one element", async () => {
    const source = program(`if open then text("a") else text("b"), text("end")`, "open := true");
    expect(await edited(source)).toMatchObject({ from: [0, 1], texts: ["a", "end"] });
  });

  it("is one tile on two routes of one page, though written as its bare name", async () => {
    const app = await loadSource(`
tile panel = box(input(aria-label="Name")) ${FADE}
tile Page = column(panel, link(to="/b", text="b"))
app A caps=[] routes={"/" -> Page, "/b" -> Page} init=[]
`);
    const { root, handle } = mountApp(app, { router: "memory" });
    onTestFinished(() => {
      handle.dispose();
      root.remove();
    });
    const input = root.querySelector("input");
    followLink(root, "b");
    expect(root.querySelector("input")).toBe(input);
  });
});
