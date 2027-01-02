import { describe, expect, it } from "vitest";
import { click, find, hydrateSource, mountSource, served } from "./helpers/dom.ts";
import { loadSource } from "./helpers/load.ts";
import { withApp } from "./helpers/source.ts";

/** Each tile, with the element in it that the Tab key stops at. */
const TILES: [tile: string, at: string][] = [
  [`box(text("x"))`, "#it"],
  [`heading("x")`, "#it"],
  [`scroll(text("x"))`, "#it"],
  [`progress(value=1, max=2)`, "#it"],
  [`icon(name="info")`, "#it"],
  [`button(text="x")`, "#it"],
  [`link("x", to="/")`, "#it"],
  [`editable("x")`, "#it"],
  // The `id` of a control in a label is the control's, and that of `details` is not its heading's.
  [`check(label="x")`, "input#it"],
  [`details(text("x"), summary="Q")`, "#it > summary"],
];

const stopAt = (root: ParentNode, at: string) => find(root, at).getAttribute("tabindex");

describe("tab-stop", () => {
  it.each(TILES)("is the tabindex of %s, in the page and as it is served", async (tile, at) => {
    const src = withApp(`slot open : Bool = true
tile Flip = button(text="flip")
reducer flip on=ui.click(Flip) do= open := not open
tile App = column(Flip, ${tile} {id: "it", tab-stop: open})`);
    const html = await served(await loadSource(src));
    expect(stopAt(html, at)).toBe("0");
    expect(html.querySelectorAll("[tabindex]")).toHaveLength(1);

    const { root } = await mountSource(src);
    expect(stopAt(root, at)).toBe("0");
    click(root, "flip");
    expect(stopAt(root, at)).toBe("-1");
    expect(root.querySelectorAll("[tabindex]")).toHaveLength(1);
  });

  it("is merged onto a tile from where it is called", async () => {
    const { root } = await mountSource(
      withApp(
        `tile Area = box(text("x")) {id: "it"}\ntile App = column(Area {tab-stop: true, auto-focus: true})`,
      ),
    );
    expect(stopAt(root, "#it")).toBe("0");
    expect(document.activeElement?.id).toBe("it");
  });

  it("has a tile take the focus that the program gives it", async () => {
    const { app, root } = await mountSource(
      withApp(`slot done : Bool = false
slot came : Int = 0
slot went : Int = 0
tile Finish = button(text="finish")
tile Thanks = heading("Thank you") {id: "thanks", tab-stop: false, auto-focus: done}
reducer finish on=ui.click(Finish) do= done := not done
reducer come on=ui.focus(Thanks) do= came := came + 1
reducer go on=ui.blur(Thanks) do= went := went + 1
tile App = column(Finish, Thanks)`),
    );
    expect(document.activeElement?.id).not.toBe("thanks");
    click(root, "finish");
    expect(document.activeElement?.id).toBe("thanks");
    expect(app.live).toMatchObject({ came: 1, went: 0 });
    find(root, "button").focus();
    expect(app.live).toMatchObject({ came: 1, went: 1 });
  });

  it("leaves a tooltip around such a tile out of the way of the Tab key", async () => {
    const { root } = await mountSource(
      withApp(`tile App = column(
    tooltip(box(text("x")) {id: "stop", tab-stop: true}, text="a") {id: "around-a-stop"},
    tooltip(text("x"), text="b") {id: "around-a-text"})`),
    );
    expect(find(root, "#around-a-stop").hasAttribute("tabindex")).toBe(false);
    expect(find(root, "#stop").getAttribute("aria-describedby")).toBe(
      find(root, "#around-a-stop [role=tooltip]").id,
    );
    expect(stopAt(root, "#around-a-text")).toBe("0");
  });

  it("leaves a field for reading only in reach of the focus once it is gone", async () => {
    const { root } = await mountSource(
      withApp(`slot over : Bool = true
slot at   : Bool = true
tile Flip = button(text="flip")
reducer flip on=ui.click(Flip) do= over := not over
tile App = column(Flip,
  if over then editable("x", readonly=true) {id: "it", tab-stop: at}
          else editable("x", readonly=true) {id: "it"})`),
    );
    const field = find(root, "#it");
    expect(stopAt(root, "#it")).toBe("0");
    click(root, "flip");
    expect(stopAt(root, "#it")).toBe("0");
    expect(find(root, "#it")).toBe(field);
  });

  it("is taken over with the page that was served", async () => {
    const src = withApp(`tile App = box(text("x")) {id: "it", tab-stop: true, auto-focus: true}`);
    const { root } = await hydrateSource(src);
    expect(stopAt(root, "#it")).toBe("0");
    expect(document.activeElement?.id).toBe("it");
  });
});

describe("a key pressed in a tile that has a tab-stop", () => {
  const press = (el: HTMLElement, key: string): boolean =>
    el.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));

  const TREE = withApp(`slot heard : List(Text) = []
slot sent : List(Text) = []
tile Leaf in=Text = box(text($1)) {id: $1, name: $1, role: "treeitem", tab-stop: false}
tile Branch = box(text("fruit"), Leaf("apple"), input(aria-label="Find") {id: "find"}) {
  id: "fruit", name: "fruit", role: "treeitem", tab-stop: true}
tile Tree = box(Branch, onKeyDown=send) {name: "tree", role: "tree"}
reducer leaf on=ui.key(Leaf, "ArrowDown") do= heard := heard.push("leaf " + $el.name)
reducer item on=ui.key(Branch, "ArrowDown") do= heard := heard.push("item " + $el.key)
reducer send on=app.start do= sent := sent.push("tree")
tile App = column(Tree)`);

  it("is heard for the tile it is pressed in, and not again for one around it", async () => {
    const { app, root } = await mountSource(TREE);
    const sent = () => (app.live?.sent as string[]).length;
    const start = sent();

    expect(press(find(root, "#fruit"), "ArrowDown")).toBe(false);
    expect(app.live?.heard).toEqual(["item ArrowDown"]);
    press(find(root, "#apple"), "ArrowDown");
    // `Branch` holds the leaf, so its subscription is of the leaf as well, and runs once there.
    expect(app.live?.heard).toEqual(["item ArrowDown", "leaf apple", "item ArrowDown"]);
    press(find(root, "#find"), "ArrowDown");
    expect(app.live?.heard).toHaveLength(4);
    // A handler hears the keys of all that is in its tile.
    expect(sent()).toBe(start + 3);
  });

  it.each([
    "summary",
    "#long",
    "a",
  ])("is heard from %s in it, which hears none itself", async (at) => {
    const { app, root } = await mountSource(
      withApp(`slot heard : Int = 0
tile Panel = box(details(text("a"), summary="Q"), scroll(text("b")) {id: "long"}, link("c", to="/"))
  {tab-stop: true}
reducer hear on=ui.key(Panel, "ArrowDown") do= heard := heard + 1
tile App = column(Panel)`),
    );
    press(find(root, at), "ArrowDown");
    expect(app.live?.heard).toBe(1);
  });

  it("is heard by each of two apps, one of which is in the other", async () => {
    const pad = `slot heard : Int = 0
tile Pad = box(text("x")) {id: "pad", tab-stop: true}
reducer hear on=ui.key(Pad, "ArrowDown") do= heard := heard + 1
tile App = column(Pad)`;
    const outer = await mountSource(withApp(pad));
    const inner = await mountSource(withApp(pad));
    find(outer.root, "#pad").append(inner.root);
    press(find(inner.root, "#pad"), "ArrowDown");
    expect(inner.app.live?.heard).toBe(1);
    expect(outer.app.live?.heard).toBe(1);
  });

  it("does what the browser does with it where no reducer takes it", async () => {
    const { app, root } = await mountSource(TREE);
    expect(press(find(root, "#fruit"), "ArrowUp")).toBe(true);
    expect(app.live?.heard).toEqual([]);
  });
});
