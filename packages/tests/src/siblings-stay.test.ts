import { describe, expect, it } from "vitest";
import { mountSource } from "./helpers/dom.ts";
import { withApp } from "./helpers/source.ts";

/** The program of `body`, whose `flip` turns `up` over and hands `xs` one more element. */
const page = (body: string): string =>
  withApp(`type Mode = On | Off
slot up : Bool = false
slot mode : Mode = Off
slot xs : List(Int) = [1]
slot name : Text = "Ada"
reducer flip on=ui.click(Flip) do=
    mode := if up then Off else On
    up := not up
    xs := xs.push(xs.length + 1)
tile Flip = button(text="flip")
tile Hint = when(up, text("hint"))
tile Beside = input(bind=name) {id: "beside"}
tile App = column(Flip, ${body})`);

/** Mounts `body` and flips it twice, answering whether each kept the element of `#beside`. */
async function keptTwice(body: string): Promise<{ kept: boolean[]; texts: string[] }> {
  const { root } = await mountSource(page(body));
  const beside = root.querySelector("#beside");
  expect(beside).not.toBeNull();
  const kept: boolean[] = [];
  const texts: string[] = [];
  for (let i = 0; i < 2; i++) {
    root.querySelector("button")?.click();
    kept.push(root.querySelector("#beside") === beside && beside?.isConnected === true);
    texts.push(root.textContent ?? "");
  }
  return { kept, texts };
}

describe("a child that comes or goes leaves the elements of its siblings", () => {
  it.each([
    ["a when before it", 'when(up, text("hint")), Beside'],
    ["a when after it", 'Beside, when(up, text("hint"))'],
    [
      "one when that comes as another goes",
      'when(up, text("hint")), when(not up, text("-")), Beside',
    ],
    [
      "an if with a when in a branch",
      'if up then text("hint") else when(false, text("-")), Beside',
    ],
    [
      "a match with a when in an arm",
      'match mode with | On -> text("hint") | Off -> when(false, text("-")), Beside',
    ],
    ["a tile that draws a when", "Hint, Beside"],
    ["a for", 'for x in xs text("hint"), Beside'],
  ])("beside %s", async (_, children) => {
    const { kept, texts } = await keptTwice(`box(${children})`);
    expect(kept).toEqual([true, true]);
    expect(texts[0]).toContain("hint");
  });

  it.each([
    "page",
    "column",
    "row",
    "card",
    "box",
    "grid",
    "stack",
    "region",
    "scroll",
    "panel",
    "fieldset",
    "form",
    "list",
    "list-item",
    "overlay",
  ])("in a %s", async (container) => {
    const { kept, texts } = await keptTwice(`${container}(when(up, text("hint")), Beside)`);
    expect(kept).toEqual([true, true]);
    expect(texts[0]).toContain("hint");
    expect(texts[1]).not.toContain("hint");
  });

  it.each([
    ["modal", "open=true"],
    ["drawer", "open=true"],
    ["popover", "open=true"],
    ["details", 'summary="more", open=true'],
    ["tooltip", 'text="tip"'],
  ])("in a %s", async (container, props) => {
    const { kept } = await keptTwice(`${container}(when(up, text("hint")), Beside, ${props})`);
    expect(kept).toEqual([true, true]);
  });

  it("in the rows and cells of a table", async () => {
    const { kept } = await keptTwice(
      `table(table-body(when(up, table-row(table-cell(text("hint")))),
         table-row(when(up, table-cell(text("hint"))), table-cell(when(up, text("hint")), Beside))))`,
    );
    expect(kept).toEqual([true, true]);
  });
});
