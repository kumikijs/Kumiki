import { type AppShape, mount, renderToString, type TileNode } from "@kumikijs/runtime";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { appOf } from "./helpers/app.ts";
import { control, freshRoot } from "./helpers/dom.ts";

let root: HTMLElement;
let dispose = (): void => {};

beforeEach(() => {
  root = freshRoot();
});

afterEach(() => {
  dispose();
  root.remove();
});

const tooltip = (children: TileNode[], text = "More about it", props = {}): TileNode => ({
  kind: "tooltip",
  text,
  children,
  props,
});
const button = (id: string, props = {}): TileNode => ({
  kind: "button",
  text: id,
  props: { id, ...props },
});
const column = (...children: TileNode[]): TileNode => ({ kind: "column", children });

/** Draws what `drawn` answers, and hands back what draws it again. */
function show(drawn: () => TileNode): () => void {
  const app: AppShape & { _rerender?: () => void } = appOf(drawn);
  dispose = mount(app, root).dispose;
  return () => app._rerender?.();
}

/** The text of what the attribute `name` of `el` names. */
const told = (el: Element, name = "aria-describedby"): string[] =>
  (el.getAttribute(name) ?? "")
    .split(" ")
    .filter(Boolean)
    .map((id) => el.ownerDocument.getElementById(id)?.textContent ?? "nothing");

describe("the text of a tooltip", () => {
  it("describes the control in it, whose name it leaves alone", () => {
    show(() => tooltip([button("help")]));
    const help = control(root, "#help");
    expect(told(help)).toEqual(["More about it"]);
    expect(help.hasAttribute("aria-label")).toBe(false);
    expect(control(root, "[role=tooltip]").textContent).toBe("More about it");
    expect(control(root, "[data-kumiki-tile=tooltip]").tabIndex).toBe(-1);
  });

  it("describes each control, however deep, beside what describes it already", () => {
    show(() =>
      column(
        { kind: "text", text: "Said before", props: { id: "said" } },
        tooltip([column(button("a", { aria: { describedby: "said" } }), button("b"))]),
      ),
    );
    expect(told(control(root, "#a"))).toEqual(["Said before", "More about it"]);
    expect(told(control(root, "#b"))).toEqual(["More about it"]);
  });

  it.each<[what: string, child: TileNode, attribute: string]>([
    ["describes a text", { kind: "text", text: "VAT" }, "aria-describedby"],
    ["names an icon", { kind: "icon", name: "info" }, "aria-labelledby"],
    [
      "describes an icon with a name",
      { kind: "icon", name: "info", props: { aria: { label: "Info" } } },
      "aria-describedby",
    ],
  ])("%s, for which the tooltip takes the focus itself", (_, child, attribute) => {
    show(() => tooltip([child]));
    const at = control(root, "[data-kumiki-tile=tooltip]");
    expect(at.tabIndex).toBe(0);
    expect(told(at, attribute)).toEqual(["More about it"]);
  });

  it("follows the program, as the controls do that it describes", () => {
    let text = "One";
    let ids = ["a"];
    const redraw = show(() =>
      column(
        tooltip(
          ids.map((id) => button(id)),
          text,
        ),
        tooltip([button("z")], "Last"),
      ),
    );
    text = "Two";
    ids = ["a", "b"];
    redraw();
    expect(told(control(root, "#b"))).toEqual(["Two"]);
    text = "";
    redraw();
    expect(control(root, "#a").hasAttribute("aria-describedby")).toBe(false);
    expect(root.querySelectorAll("[role=tooltip]")).toHaveLength(1);
    expect(told(control(root, "#z"))).toEqual(["Last"]);
  });

  it("is in the served page, with what it describes", async () => {
    const { html } = await renderToString(appOf(() => tooltip([button("help")])));
    root.innerHTML = html;
    expect(told(control(root, "#help"))).toEqual(["More about it"]);
  });
});
