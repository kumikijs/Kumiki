import {
  BUILTIN_TILES,
  COMMON_PROPS,
  isBuiltinProp,
  ownBuiltinProps,
  UI_LIFTS,
} from "@kumikijs/compiler";
import {
  type AppShape,
  mount,
  renderTileToString,
  type TileNode,
  type TileRenderer,
} from "@kumikijs/runtime";
import { describe, expect, it } from "vitest";
import { freshRoot } from "./helpers/dom.ts";
import { loadSource } from "./helpers/load.ts";
import { withApp } from "./helpers/source.ts";

const HANDLERS: ReadonlySet<string> = new Set(UI_LIFTS.map((lift) => lift.handler));

/** What each read of a prop answers. A renderer reads some props only where another holds a value. */
const ANSWERS = [undefined, "x", true, { base: "x" }];

/** The props drawing a `kind` reads, on the client and on the server, by the names a source writes. */
function readsOf(kind: string): string[] {
  const names = new Set<string>();
  for (const answer of ANSWERS) {
    const props = new Proxy<Record<string, unknown>>(
      {},
      {
        get(_, name) {
          if (typeof name !== "string") return undefined;
          names.add(name);
          // A control the mount focuses calls its handler, which is a function or absent.
          return HANDLERS.has(name) ? undefined : answer;
        },
      },
    );
    const node = {
      kind,
      text: "x",
      to: "/",
      summary: "x",
      // A tooltip with no control in it is described itself, which copies its props out of the proxy.
      children: [{ kind: "button", text: "x" }],
      options: [],
      props,
    } as unknown as TileNode;
    renderTileToString(node);
    const app: AppShape = {
      slots: {},
      live: {},
      caps: [],
      effects: {},
      init: [],
      reducers: [],
      root: () => node,
    };
    const root = freshRoot();
    const { dispose } = mount(app, root);
    expect(root.childElementCount, `what a ${kind} renders`).toBeGreaterThan(0);
    dispose();
    root.remove();
  }
  return [...names].map((name) => name.replaceAll("_", "-")).filter((name) => !HANDED.has(name));
}

// What a mount reads beside the props a source names: the handlers, the data they are handed, the
// markers of the tile a node came from and of one whose text goes to a `volatile` slot, and the map
// codegen gathers every `data-*` into.
const HANDED = new Set([...HANDLERS, "onClose", "el", "-tile", "-volatile", "data-*"]);

// Codegen lifts a `key` out of the props and writes an `aria-label` into the `aria` map.
const LIFTED = ["key", "aria-label"];

/** The states that are no more than a style, which codegen names with a `:`. */
const STATES = ["hover", "focus", "active", "checked"];
/** The states a control has a prop of its own for as well. */
const BOOL_STATES = ["disabled", "selected"];

/** Written on every element, and a prop of those that can have the focus. */
const OF_FOCUS = ["auto-focus", "tab-stop"];

describe("the props a renderer reads off its element's props", () => {
  it.each([...BUILTIN_TILES])("are the ones the compiler takes on a %s", (kind) => {
    const gaps = [...LIFTED, ...STATES];
    const ofKind = [...COMMON_PROPS, ...ownBuiltinProps(kind, "props")];
    const taken = ofKind.filter((prop) => isBuiltinProp(kind, prop) && !gaps.includes(prop));
    const read = readsOf(kind);
    expect(read.filter((name) => !name.startsWith(":")).sort()).toEqual(
      [...new Set([...taken, ...OF_FOCUS])].sort(),
    );
    expect(read.filter((name) => name.startsWith(":")).sort()).toEqual(
      [...STATES, ...BOOL_STATES].map((state) => `:${state}`).sort(),
    );
  });
});

describe("a host renderer in the place of an overlay", () => {
  it.each([
    "modal",
    "drawer",
    "popover",
  ])("is handed the side and placement of a %s", async (kind) => {
    const app = await loadSource(
      withApp(`tile App = ${kind}(text("b"), side="right", placement="top", title="t")`),
    );
    const root = freshRoot();
    const drawn: unknown[] = [];
    const host: TileRenderer = (node) => {
      drawn.push(node);
      return document.createElement("div");
    };
    mount(app, root, { tiles: { [kind]: host } }).dispose();
    root.remove();
    expect(drawn).toMatchObject([{ title: "t", side: "right", placement: "top" }]);
  });
});
