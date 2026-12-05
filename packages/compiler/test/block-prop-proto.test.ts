import type { TileNode } from "@kumikijs/runtime";
import { describe, expect, it } from "vitest";
import { loadApp } from "./helpers/module.ts";

/** An app whose `/` route renders `call` inside a column, with a user tile `Card` to call. */
const program = (call: string): string => `tile Card = text("c")
tile App = column(${call})
app P caps=[] routes={"/" -> App, "/404" -> App} init=[]
`;

/** The props of the tile `call` renders, and of the element payload it carries. */
async function propsOf(call: string): Promise<{ props: object; el: object }> {
  const app = await loadApp<{ routes: { tile: () => TileNode }[] }>(program(call), "block-proto");
  const column = app.routes[0]?.tile() as { children: { props: { el: object } }[] };
  const props = column.children[0]?.props;
  if (!props) throw new Error(`no props on the tile ${call} renders`);
  return { props, el: props.el };
}

/** The `__proto__` prop `props` holds as its own, and the prototype it was built with. */
const protoProp = (props: object): { own: unknown; prototype: unknown } => ({
  own: Object.getOwnPropertyDescriptor(props, "__proto__")?.value ?? "no own prop",
  prototype: Object.getPrototypeOf(props),
});

// A record value, unlike a Text, is one a plain `__proto__:` key would make the prototype, and the
// tile would then read its fields as props of its own.
describe.each<[string, string, unknown]>([
  ["a Text", '"x"', "x"],
  ["a record", '{pad: "lg"}', { pad: "lg" }],
])("a prop named __proto__ of %s is a prop like any other", (_, value, held) => {
  it.each<[string, string]>([
    ["in a built-in tile's block", `text("k") {__proto__: ${value}}`],
    ["as a built-in tile's named argument", `text("k", __proto__=${value})`],
    ["in a user tile's block", `Card {__proto__: ${value}}`],
    ["as a user tile's named argument", `Card(__proto__=${value})`],
  ])("%s", async (_, call) => {
    const { props, el } = await propsOf(call);
    const asProp = { own: held, prototype: Object.prototype };
    expect({ props: protoProp(props), el: protoProp(el) }).toEqual({ props: asProp, el: asProp });
  });
});
