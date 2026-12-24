import { runScenario } from "@kumikijs/runtime";
import { describe, expect, it } from "vitest";
import {
  byText,
  find,
  hydrateSource,
  mountFeature,
  mountSource,
  navigate,
  press,
  texts,
  withRoot,
} from "./helpers/dom.ts";
import { loadSource } from "./helpers/load.ts";
import { failureDetail } from "./helpers/scenario.ts";
import { withApp } from "./helpers/source.ts";

/** Slots, a tile whose body is a `for`, and a tile whose fallback is that tile, for the bodies below to read. */
const DEFS = `type Mode = Many | One
slot xs   : List(Text) = ["a", "b"]
slot none : List(Text) = []
slot yes  : Bool = true
slot no   : Bool = false
slot mode : Mode = Many
fn first(ys: List(Text)) -> Text = ys.get(0).get
tile Items = for x in xs text("item " + x)
tile Broken error-boundary=Items = text(first([]))`;

/** The page's one element: its tile kind, and the text of each leaf under it. */
function pageOf(root: HTMLElement): { kind: string | undefined; leaves: string[] } {
  expect(root.childElementCount).toBe(1);
  const el = root.firstElementChild as HTMLElement;
  return { kind: el.dataset.kumikiTile, leaves: texts(root) };
}

/** What `renderToString` sent, as elements. */
function parsed(html: string): HTMLElement {
  const page = document.createElement("div");
  page.innerHTML = html;
  return page;
}

const LIST = { kind: "box", leaves: ["item a", "item b"] };
const NOTHING = { kind: "box", leaves: [""] };

describe("a route target whose body comes to a list, or to nothing", () => {
  it.each([
    ["a for", `for x in xs text("item " + x)`, LIST],
    ["a for over an empty list", `for x in none text("item " + x)`, NOTHING],
    ["a call of a for-bodied tile", "Items", LIST],
    ["an if whose taken arm is a for", `if yes then Items else text("none")`, LIST],
    [
      "an if whose other arm is a for",
      `if no then Items else text("none")`,
      {
        kind: "box",
        leaves: ["none"],
      },
    ],
    ["a match with a for arm", `match mode with | Many -> Items | One -> text("one")`, LIST],
    ["a when that holds", `when(yes, text("shown"))`, { kind: "box", leaves: ["shown"] }],
    ["a when that does not", `when(no, text("shown"))`, NOTHING],
    ["a tile whose fallback is a for", "Broken", LIST],
  ])("renders %s in a box", async (_what, body, page) => {
    const src = withApp(`${DEFS}\ntile App = ${body}`);
    expect(pageOf((await mountSource(src)).root)).toEqual(page);
    const { root, html } = await hydrateSource(src);
    expect(pageOf(parsed(html))).toEqual(page);
    expect(pageOf(root)).toEqual(page);
  });

  it("puts no box around a target that is one node whichever way its body goes", async () => {
    const { root } = await mountSource(
      withApp(`${DEFS}
tile Page = column(Items)
tile App = if yes then Page else match mode with | Many -> Page | One -> text("one")`),
    );
    expect(pageOf(root)).toEqual({ kind: "column", leaves: ["item a", "item b"] });
  });

  it("keeps the box, and each node by its key, as the list changes", async () => {
    const { root } = await mountSource(
      withApp(`slot xs : List(Text) = ["a", "b"]
reducer swap on=ui.click(Row) do= xs := if xs.head == Some("a") then ["b", "a"] else []
tile Row in=Text = button(text=$1)
tile App = for x in xs Row(x)`),
    );
    const page = root.firstElementChild;
    const a = byText(root, "a");
    await press(root, "a");
    expect(texts(root)).toEqual(["b", "a"]);
    expect(byText(root, "a")).toBe(a);
    await press(root, "a");
    expect(pageOf(root)).toEqual(NOTHING);
    expect(root.firstElementChild).toBe(page);
  });

  it("fires tile.mount once for a list, and tile.unmount when it empties", async () => {
    const { app, root } = await mountSource(
      withApp(`slot log : List(Text) = []
slot xs  : List(Text) = ["a", "b"]
reducer came on=tile.mount(App) do= log := log.push("+App")
reducer left on=tile.unmount(App) do= log := log.push("-App")
reducer drop on=ui.click(Row) do= xs := []
tile Row in=Text = button(text=$1)
tile App = for x in xs Row(x)`),
    );
    expect(app.live?.log).toEqual(["+App"]);
    await press(root, "a");
    expect(app.live?.log).toEqual(["+App", "-App"]);
  });
});

describe("a sub-route under a body that comes to a list", () => {
  const shell = (body: string): string => `${DEFS}
tile Home = text("home")
tile Maybe = when(no, text("shown"))
tile Shell sub-routes={"/items" -> Items, "/maybe" -> Maybe, "/" -> Home} = ${body}
tile Missing = text("missing")
app A
    caps   = []
    routes = {"/*" -> Shell, "/404" -> Missing}
    init   = []
`;

  it("renders the matched target's list in the outlet, and nothing for a when that does not hold", async () => {
    const app = await loadSource(shell(`column(heading("shell"), route-outlet())`));
    const report = await withRoot((root) =>
      runScenario(
        app,
        root,
        {
          steps: [
            { expect: { noErrors: true, domIncludes: ["shell", "home"] } },
            {
              do: { navigate: "/items" },
              expect: { noErrors: true, domIncludes: ["shell", "item a", "item b"] },
            },
            {
              do: { navigate: "/maybe" },
              expect: { noErrors: true, domIncludes: ["shell"], domExcludes: ["item", "shown"] },
            },
          ],
        },
        { router: "memory" },
      ),
    );
    expect(report.ok, failureDetail(report)).toBe(true);
  });

  it("fills the outlet of a parent whose own body is a list", async () => {
    const { app, root } = await mountSource(
      shell("for x in [1] row(text(x.show), route-outlet())"),
    );
    await navigate(app, "/items");
    expect(texts(root)).toEqual(["1", "item a", "item b"]);
  });

  it.each([
    ["one node", `column(heading("shell"), route-outlet())`, "shell"],
    ["a list", "for x in [1] row(text(x.show), route-outlet())", "1"],
  ])("fills the outlet of a parent that is %s, served and hydrated", async (_what, body, frame) => {
    const { root, html } = await hydrateSource(shell(body), "/items");
    for (const page of [parsed(html), root]) {
      expect(texts(page)).toEqual([frame, "item a", "item b"]);
      expect(pageOf(find(page, '[data-kumiki-tile="route-outlet"]'))).toEqual(LIST);
    }
  });
});

it("the example renders its list as the whole page, and again in the outlet", async () => {
  const { app, root, errors } = await mountFeature("106-route-target-list", {
    router: "memory",
    initialPath: "/list",
  });
  const list = { kind: "box", leaves: ["milk", "eggs"] };
  expect(pageOf(root)).toEqual(list);
  await navigate(app, "/shell/list");
  expect(pageOf(find(root, '[data-kumiki-tile="route-outlet"]'))).toEqual(list);
  expect(errors).toEqual([]);
});
